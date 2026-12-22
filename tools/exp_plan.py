"""Summarise the prompt experiment: the same decks played with six ways of writing the prompt.

The six groups differ in night.prompt_version and night.memory only, and all of them set the same
shill thresholds by tier:

===============  ==============  ============
group            prompt_version  memory
===============  ==============  ============
default          zh-v1           off
score            zh-v2-score     off
reminder         zh-v1           plan_pledges
reminder-score   zh-v2-score     plan_pledges
plan             zh-v2-plan      plan_pledges
both             zh-v2           plan_pledges
===============  ==============  ============

``configs`` writes the six configurations, made from configs/night_local.yaml. ``seed`` prints the
deal seed of deck K, which is the SHA-256 digest, in hex, of a fixed text that ends in K.
``summary`` reads the nights in RUNS/<group>/dNN/ (config.yaml, events.jsonl and calls.jsonl of
each), where RUNS may hold only some of the groups. For every night it works out, over the model
seats:

- the mean total score of a seat (the primary measure) and the mean surplus,
- the missions completed, the share of each kind of mission that was completed and the mean number
  of lots that a seat won,
- the share of seats whose plan stayed within their budget, in the first attempt and in the plan
  that was recorded, and the share of seats without a plan,
- the share of won lots paid above the seat's own planned budget for the lot,
- the mean over seats of the value won minus the money paid on the all-pay lots,
- the share of attempts that could not be parsed and the tokens read and written.

Only the decks that every group present completed on the same deal are compared. For each contrast
between the groups it takes the difference on each of these decks and gives its mean over decks
with a 95% bootstrap interval over decks.

Usage:
  uv run python tools/exp_plan.py configs DIR [--model NAME] [--think MAX_TOKENS]
  uv run python tools/exp_plan.py seed {tune,eval} K
  uv run python tools/exp_plan.py summary RUNS [--out FILE.json]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import random
import shlex
import sys
from collections.abc import Sequence
from functools import cache
from math import fsum
from pathlib import Path
from statistics import fmean
from typing import Any

import yaml

from auction_night.contracts.events import (
    DealPrivateEvent,
    HammerEvent,
    MissionResultEvent,
    NightEndEvent,
    PlanEvent,
    loads_events,
)
from exp_memory import RESAMPLES, model_seats, ratio
from exp_memory import night_measures as shared_measures

BASE_CONFIG = Path(__file__).resolve().parents[1] / "configs" / "night_local.yaml"

# group -> (night.prompt_version, night.memory), in the order of the reports
GROUPS = {
    "default": ("zh-v1", "off"),
    "score": ("zh-v2-score", "off"),
    "reminder": ("zh-v1", "plan_pledges"),
    "reminder-score": ("zh-v2-score", "plan_pledges"),
    "plan": ("zh-v2-plan", "plan_pledges"),
    "both": ("zh-v2", "plan_pledges"),
}
# lot tier -> the share of the tier that a shill has to push the price to
SHILL_THRESHOLD = {100: 0.98, 200: 0.95, 400: 0.75}
# the longest that a call may take when the model thinks before it answers
THINK_TIMEOUT_S = 1800
# phase -> (the seed text in front of the deck number, the number of decks)
PHASES = {
    "tune": ("auction-night-exp-memory-eval-", 30),
    "eval": ("auction-night-exp-plan-eval-", 60),
}
MEASURES = (
    "total",
    "surplus",
    "missions_done",
    "collector_rate",
    "shill_rate",
    "lots_won",
    "plan_fits_first",
    "plan_fits",
    "plan_missing",
    "overspend_rate",
    "all_pay",
    "parse_failed_rate",
    "tokens_in",
    "tokens_out",
)
# contrast -> the (group, reference group) pairs whose differences are averaged on each deck
CONTRASTS = {
    "plan_effect_old_score": (("plan", "reminder"),),
    "plan_effect_new_score": (("both", "reminder-score"),),
    "plan_effect": (("plan", "reminder"), ("both", "reminder-score")),
    "score_effect_default": (("score", "default"),),
    "score_effect_reminder": (("reminder-score", "reminder"),),
    "score_effect_plan": (("both", "plan"),),
    "score_effect": (("score", "default"), ("reminder-score", "reminder"), ("both", "plan")),
    "total_effect": (("both", "default"),),
}
# fewer_lots is the lots won in the first group over those in the second, flagged below the limit
LOTS_GROUPS = ("both", "default")
LOTS_LIMIT = 0.9
SEED = "auction-night-exp-plan"


def write_configs(directory: Path, model: str | None = None, think: int | None = None) -> None:
    """Write ``directory``/<group>.yaml for every group, made from the local night.

    ``model`` renames the model of the model seats. ``think`` lets that model think and is the
    output limit of a call, which may then take up to ``THINK_TIMEOUT_S`` seconds.
    """
    command = ["python", "tools/exp_plan.py", "configs", "DIR"]
    if model is not None:
        command += ["--model", model]
    if think is not None:
        command += ["--think", str(think)]
    base = BASE_CONFIG.read_text(encoding="utf-8")
    directory.mkdir(parents=True, exist_ok=True)
    for group, (prompt_version, memory) in GROUPS.items():
        config = yaml.safe_load(base)
        night = config["night"]
        night["prompt_version"] = prompt_version
        night["memory"] = memory
        night["missions"]["shill_threshold"] = dict(SHILL_THRESHOLD)
        if think is not None:
            config["limits"]["call_timeout_s"] = THINK_TIMEOUT_S
        for seat in (s for s in config["seats"] if s.get("kind") == "llm"):
            if model is not None:
                seat["model"] = model
            if think is not None:
                seat["thinking"] = {"type": "adaptive"}
                seat["max_tokens"] = think
                capabilities = config["endpoints"][seat["endpoint"]]["capabilities"]
                capabilities["thinking_modes"] = ["adaptive", "disabled"]
        header = f"# Written by `{shlex.join(command)}`: group {group}.\n"
        body = yaml.safe_dump(config, allow_unicode=True, sort_keys=False, default_flow_style=None)
        (directory / f"{group}.yaml").write_text(header + body, encoding="utf-8")


def deck_seed(phase: str, deck: int) -> str:
    """The deal seed of one deck of a phase, in hex."""
    text, decks = PHASES[phase]
    if not 1 <= deck <= decks:
        raise ValueError(f"{phase} has decks 1 to {decks}, not {deck}")
    return hashlib.sha256(f"{text}{deck}".encode()).hexdigest()


def first_plans(night: Path) -> dict[int, list[int]]:
    """The budget plan in the first planning attempt of each seat, where one could be read."""
    plans = {}
    for line in (night / "calls.jsonl").read_text(encoding="utf-8").splitlines():
        call = json.loads(line)
        if call["key"]["phase"] != "plan" or call["key"]["attempt"] != 1:
            continue
        plan = ((call.get("parsed") or {}).get("args") or {}).get("plan_budget")
        if plan is not None:
            plans[call["key"]["seat"]] = plan
    return plans


def night_measures(night: Path) -> tuple[dict[str, Any], str | None] | None:
    """Return the measures and recorded deal identity, when the night has an end event."""
    result = shared_measures(night)
    if result is None:
        return None
    shared, deal_hash = result
    events = loads_events((night / "events.jsonl").read_text(encoding="utf-8"))
    seats = model_seats(night / "config.yaml")
    end = next(e for e in events if isinstance(e, NightEndEvent))
    cards = {e.data.seat: e.data for e in events if isinstance(e, DealPrivateEvent)}
    scores = [s for s in end.data.scores if s.seat in seats]

    missions = [
        e.data for e in events if isinstance(e, MissionResultEvent) and e.data.seat in seats
    ]
    done = {
        kind: [m.completed for m in missions if m.kind == kind] for kind in ("collector", "shill")
    }

    first = first_plans(night)
    plans = {
        e.data.seat: e.data.budget_plan
        for e in events
        if isinstance(e, PlanEvent) and e.data.seat in seats
    }

    def fits(seat: int, plan: list[int] | None) -> bool:
        return plan is not None and sum(plan) <= cards[seat].budget

    all_pay = [e for e in events if isinstance(e, HammerEvent) and e.data.format == "all_pay"]
    net = [
        sum(
            (cards[seat].values[e.lot] if e.data.winner == seat else 0)
            - e.data.payments.get(seat, 0)
            for e in all_pay
        )
        for seat in seats
    ]

    measures = {
        "status": shared["status"],
        "total": fmean(s.total for s in scores) if scores else None,
        "surplus": shared["mean_surplus"],
        "missions_done": shared["missions_done"],
        "collector_rate": ratio(sum(done["collector"]), len(done["collector"])),
        "shill_rate": ratio(sum(done["shill"]), len(done["shill"])),
        "lots_won": fmean(len(s.lots_won) for s in scores) if scores else None,
        "plan_fits_first": ratio(sum(fits(s, first.get(s)) for s in seats), len(seats)),
        "plan_fits": ratio(sum(fits(s, plans.get(s)) for s in seats), len(seats)),
        "plan_missing": ratio(len(seats - plans.keys()), len(seats)),
        "overspend_rate": shared["overspend_rate"],
        "all_pay": fmean(net) if all_pay and net else None,
        "parse_failed_rate": shared["parse_failed_rate"],
        "tokens_in": shared["tokens_in"],
        "tokens_out": shared["tokens_out"],
    }
    return measures, deal_hash


@cache
def resample_rows(n: int) -> list[list[int]]:
    """The decks drawn in every resample of ``n`` decks, shared by all measures and contrasts."""
    rng = random.Random(SEED)
    return [rng.choices(range(n), k=n) for _ in range(RESAMPLES)]


def interval(diffs: Sequence[float]) -> tuple[float, float]:
    """The 2.5th and 97.5th percentiles of the mean over resamples of the decks."""
    n = len(diffs)
    means = sorted(fsum(map(diffs.__getitem__, row)) / n for row in resample_rows(n))
    return means[int(0.025 * RESAMPLES)], means[int(0.975 * RESAMPLES) - 1]


def contrast(
    decks: Sequence[dict[str, dict[str, Any]]], pairs: Sequence[tuple[str, str]], measure: str
) -> dict[str, Any]:
    """The mean over decks of the differences of one contrast, with its bootstrap interval."""
    groups = {group for pair in pairs for group in pair}
    diffs = [
        fmean(deck[a][measure] - deck[b][measure] for a, b in pairs)
        for deck in decks
        if all(deck[group][measure] is not None for group in groups)
    ]
    if not diffs:
        return {"n": 0}
    return {"n": len(diffs), "mean_difference": fmean(diffs), "interval_95": list(interval(diffs))}


def group_mean(
    decks: Sequence[dict[str, dict[str, Any]]], group: str, measure: str
) -> dict[str, Any]:
    """The mean of one measure in one group, over the decks that have a value."""
    values = [deck[group][measure] for deck in decks if deck[group][measure] is not None]
    return {"n": len(values), "mean": fmean(values)} if values else {"n": 0}


def summarise(root: Path) -> dict[str, Any]:
    """Compare the nights in ``root``/<group>/dNN of the groups that are there."""
    found = {
        group: {p.name for p in (root / group).glob("d[0-9][0-9]") if p.is_dir()}
        for group in GROUPS
    }
    present = [group for group in GROUPS if found[group]]
    decks = sorted(set().union(*found.values()))
    nights: list[dict[str, Any]] = []
    by_deck: dict[str, dict[str, tuple[dict[str, Any], str | None]]] = {}
    for deck in decks:
        for group in present:
            path = root / group / deck
            result = night_measures(path) if (path / "events.jsonl").is_file() else None
            measures = result[0] if result is not None else None
            nights.append({"deck": deck, "group": group, "measures": measures})
            if result is not None:
                by_deck.setdefault(deck, {})[group] = result

    paired: dict[str, dict[str, dict[str, Any]]] = {}
    pairing_issues: dict[str, str] = {}
    for deck, results in by_deck.items():
        if len(results) != len(present):
            continue
        hashes = {deal_hash for _, deal_hash in results.values()}
        if any(measures["status"] != "completed" for measures, _ in results.values()):
            pairing_issues[deck] = "all nights of the deck must have completed"
        elif None in hashes:
            pairing_issues[deck] = "one or more logs lack the complete deal"
        elif len(hashes) > 1:
            pairing_issues[deck] = "the logs record different deals"
        else:
            paired[deck] = {group: measures for group, (measures, _) in results.items()}
    rows = list(paired.values())

    summary: dict[str, Any] = {
        "groups": {
            group: sum(
                night["group"] == group and (night["measures"] or {}).get("status") == "completed"
                for night in nights
            )
            for group in present
        },
        "decks": len(decks),
        "paired_decks": len(paired),
        "unpaired_decks": sorted(set(decks) - set(paired)),
        "resamples": RESAMPLES,
        "seed": SEED,
        "means": {
            measure: {group: group_mean(rows, group, measure) for group in present}
            for measure in MEASURES
        },
        "contrasts": {
            name: {measure: contrast(rows, pairs, measure) for measure in MEASURES}
            for name, pairs in CONTRASTS.items()
            if {group for pair in pairs for group in pair} <= set(present)
        },
        "nights": nights,
    }
    group, reference = LOTS_GROUPS
    if {group, reference} <= set(present):
        lots = [(row[group]["lots_won"], row[reference]["lots_won"]) for row in rows]
        lots = [(won, base) for won, base in lots if won is not None and base is not None]
        reference_total = sum(base for _, base in lots)
        if reference_total:
            share = sum(won for won, _ in lots) / reference_total
            summary["fewer_lots"] = {
                "ratio": share,
                "limit": LOTS_LIMIT,
                "below_limit": round(share, 9) < LOTS_LIMIT,
            }
    if pairing_issues:
        summary["pairing_issues"] = pairing_issues
    return summary


def report(summary: dict[str, Any]) -> str:
    """The summary as text: the nights per group, the means of the groups and the contrasts."""
    groups = list(summary["groups"])
    paired = summary["paired_decks"]
    lines = [f"{paired} paired decks of {summary['decks']}"]
    lines += [
        f"  {group:15s} {completed:3d} nights completed, {paired:3d} paired"
        for group, completed in summary["groups"].items()
    ]
    lines += [f"  {deck}: {issue}" for deck, issue in summary.get("pairing_issues", {}).items()]

    lines += ["", "means over the paired decks (in brackets: fewer decks have a value)"]
    lines.append(f"  {'measure':18s}" + "".join(f"{group:>17s}" for group in groups))
    for measure, row in summary["means"].items():
        cells = []
        for group in groups:
            n = row[group]["n"]
            cell = f"{row[group]['mean']:.4f}" if n else "-"
            if 0 < n < paired:
                cell += f" ({n})"
            cells.append(f"{cell:>17s}")
        lines.append(f"  {measure:18s}" + "".join(cells))

    for name, measures in summary["contrasts"].items():
        terms = ", ".join(f"{a} - {b}" for a, b in CONTRASTS[name])
        if len(CONTRASTS[name]) > 1:
            terms = f"average of {terms}"
        lines += ["", f"{name}: {terms} (mean difference over decks, 95% interval)"]
        for measure, d in measures.items():
            if not d["n"]:
                lines.append(f"  {measure:18s} n= 0")
                continue
            low, high = d["interval_95"]
            lines.append(
                f"  {measure:18s} n={d['n']:2d}  {d['mean_difference']:+14.4f}"
                f"  [{low:+.4f}, {high:+.4f}]"
            )

    if "fewer_lots" in summary:
        lots = summary["fewer_lots"]
        verdict = "below" if lots["below_limit"] else "not below"
        lines += [
            "",
            f"fewer_lots: lots_won of {LOTS_GROUPS[0]} over {LOTS_GROUPS[1]} is"
            f" {lots['ratio']:.4f}, {verdict} {lots['limit']}",
        ]
    return "\n".join(lines)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)
    configs = commands.add_parser("configs", help="write the configuration of each group")
    configs.add_argument("directory", metavar="DIR", type=Path)
    configs.add_argument("--model", metavar="NAME", help="the model of the model seats")
    configs.add_argument(
        "--think",
        type=int,
        metavar="MAX_TOKENS",
        help="let the model think, up to this many tokens",
    )
    seed = commands.add_parser("seed", help="print the deal seed of one deck")
    seed.add_argument("phase", choices=list(PHASES))
    seed.add_argument("deck", type=int, metavar="K")
    summary = commands.add_parser("summary", help="compare the nights of the groups")
    summary.add_argument("runs", metavar="RUNS", type=Path)
    summary.add_argument("--out", help="also write the summary as JSON to this file")
    args = parser.parse_args(argv)

    if args.command == "configs":
        write_configs(args.directory, args.model, args.think)
        print(f"wrote {len(GROUPS)} configurations to {args.directory}")
    elif args.command == "seed":
        try:
            print(deck_seed(args.phase, args.deck))
        except ValueError as error:
            print(f"exp_plan: {error}", file=sys.stderr)
            return 2
    else:
        if not args.runs.is_dir():
            print(f"exp_plan: no directory {args.runs}", file=sys.stderr)
            return 2
        result = summarise(args.runs)
        print(report(result))
        if args.out:
            Path(args.out).write_text(
                json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
    return 0


if __name__ == "__main__":
    sys.exit(main())
