"""The prompt experiment: its configurations, deal seeds, night measures and contrasts."""

import copy
import hashlib
import itertools
import json
from pathlib import Path
from typing import Any

import pytest
import yaml

import exp_plan
from auction_night.contracts.config import load_config
from auction_night.contracts.events import (
    DealPrivateData,
    DealPrivateEvent,
    HammerData,
    HammerEvent,
    LotPlan,
    MissionResultData,
    MissionResultEvent,
    NightEndData,
    NightEndEvent,
    NightStartData,
    NightStartEvent,
    PlanData,
    PlanEvent,
    SeatPublic,
    SeatScore,
    dumps_events,
    loads_events,
)

REPO = Path(__file__).resolve().parents[1]
# group -> (night.prompt_version, night.memory)
GROUPS = {
    "default": ("zh-v1", "off"),
    "score": ("zh-v2-score", "off"),
    "reminder": ("zh-v1", "plan_pledges"),
    "reminder-score": ("zh-v2-score", "plan_pledges"),
    "plan": ("zh-v2-plan", "plan_pledges"),
    "both": ("zh-v2", "plan_pledges"),
}
THRESHOLDS = {100: 0.98, 200: 0.95, 400: 0.75}

# A night of two lots with the model seats 1 to 4 and a bot on seat 5.
BUDGETS = {1: 200, 2: 300, 3: 250, 4: 150, 5: 400}
VALUES = {
    1: {1: 100, 2: 30},
    2: {1: 60, 2: 120},
    3: {1: 20, 2: 20},
    4: {1: 10, 2: 10},
    5: {1: 50, 2: 50},
}
PLANS = {1: [120, 80], 2: [300, 80], 3: [50, 50]}  # seat 4 has no plan


def base_config() -> dict[str, Any]:
    """The local night without the shill threshold, which the groups replace."""
    config = yaml.safe_load((REPO / "configs/night_local.yaml").read_text(encoding="utf-8"))
    del config["night"]["missions"]["shill_threshold"]
    return config


def written(directory: Path, *options: str) -> dict[str, dict[str, Any]]:
    """Run ``configs`` and read the files it wrote."""
    assert exp_plan.main(["configs", str(directory), *options]) == 0
    assert sorted(p.name for p in directory.iterdir()) == sorted(f"{g}.yaml" for g in GROUPS)
    return {
        group: yaml.safe_load((directory / f"{group}.yaml").read_text(encoding="utf-8"))
        for group in GROUPS
    }


def without_group_settings(config: dict[str, Any]) -> dict[str, Any]:
    config = copy.deepcopy(config)
    night = config["night"]
    del night["prompt_version"], night["memory"], night["missions"]["shill_threshold"]
    return config


def first_line(path: Path) -> str:
    return path.read_text(encoding="utf-8").splitlines()[0]


def test_a_configuration_differs_from_the_local_night_in_three_settings(tmp_path: Path) -> None:
    configs = written(tmp_path)

    for group, (prompt_version, memory) in GROUPS.items():
        night = configs[group]["night"]
        assert (night["prompt_version"], night["memory"]) == (prompt_version, memory)
        assert night["missions"]["shill_threshold"] == THRESHOLDS
        assert without_group_settings(configs[group]) == base_config()
        header = first_line(tmp_path / f"{group}.yaml")
        assert header.startswith("# ") and header.endswith(f"group {group}.")
        assert "`python tools/exp_plan.py configs DIR`" in header


def test_the_model_and_thinking_options_change_only_the_model(tmp_path: Path) -> None:
    renamed = written(tmp_path / "renamed", "--model", "qwen3-8b")
    thinking = written(tmp_path / "thinking", "--model", "qwen3-8b", "--think", "4096")

    expected = base_config()
    for seat in expected["seats"][:6]:
        seat["model"] = "qwen3-8b"
    for group in GROUPS:
        assert without_group_settings(renamed[group]) == expected
    for seat in expected["seats"][:6]:
        seat.update(thinking={"type": "adaptive"}, max_tokens=4096)
    expected["endpoints"]["local"]["capabilities"]["thinking_modes"] = ["adaptive", "disabled"]
    expected["limits"]["call_timeout_s"] = 1800
    for group in GROUPS:
        assert without_group_settings(thinking[group]) == expected
    assert "--model qwen3-8b --think 4096" in first_line(tmp_path / "thinking" / "both.yaml")


def test_every_configuration_is_a_valid_night(tmp_path: Path) -> None:
    for name, options in (("plain", ()), ("thinking", ("--model", "m", "--think", "4096"))):
        written(tmp_path / name, *options)
        for group, (prompt_version, memory) in GROUPS.items():
            night = load_config(tmp_path / name / f"{group}.yaml").night
            assert (night.prompt_version, night.memory) == (prompt_version, memory)
            assert night.missions.shill_threshold == THRESHOLDS


@pytest.mark.parametrize(
    ("phase", "deck", "text"),
    [
        ("tune", "1", "auction-night-exp-memory-eval-1"),
        ("tune", "30", "auction-night-exp-memory-eval-30"),
        ("eval", "1", "auction-night-exp-plan-eval-1"),
        ("eval", "60", "auction-night-exp-plan-eval-60"),
    ],
)
def test_the_seed_of_a_deck_is_the_digest_of_its_text(
    phase: str, deck: str, text: str, capsys: pytest.CaptureFixture[str]
) -> None:
    assert exp_plan.main(["seed", phase, deck]) == 0
    assert capsys.readouterr().out == hashlib.sha256(text.encode()).hexdigest() + "\n"


@pytest.mark.parametrize(
    ("phase", "deck"), [("tune", "0"), ("tune", "31"), ("eval", "0"), ("eval", "61")]
)
def test_a_deck_out_of_range_is_refused(
    phase: str, deck: str, capsys: pytest.CaptureFixture[str]
) -> None:
    assert exp_plan.main(["seed", phase, deck]) == 2
    captured = capsys.readouterr()
    assert captured.out == ""
    assert "has decks 1 to" in captured.err


def night_log() -> list[Any]:
    seq = itertools.count(1)
    lots = [
        LotPlan(
            lot=lot,
            item=f"lot-{lot:02d}",
            name=f"拍品 {lot} 号",
            emoji="📦",
            tag="海洋",
            tier=200,
            format=fmt,
            mechanism=f"{fmt}@v1",
        )
        for lot, fmt in ((1, "all_pay"), (2, "sealed_first"))
    ]
    start = NightStartData(
        night_id="made-up",
        lang="zh",
        mode="plain",
        n_lots=2,
        seats=[
            SeatPublic(seat=s, codename=f"s{s}", role="bot" if s == 5 else "player")
            for s in BUDGETS
        ],
        lots=lots,
        budget_lo=150,
        budget_hi=450,
        collectors=2,
        shills=2,
        mission_bonus=150,
    )
    events: list[Any] = [NightStartEvent(seq=next(seq), vis="public", data=start)]
    events += [
        DealPrivateEvent(
            seq=next(seq),
            vis=f"seat:{seat}",
            data=DealPrivateData(seat=seat, budget=budget, values=VALUES[seat]),
        )
        for seat, budget in BUDGETS.items()
    ]
    events += [
        PlanEvent(
            seq=next(seq),
            vis=f"seat:{seat}",
            data=PlanData(seat=seat, priorities=[1, 1], budget_plan=plan, persona=""),
        )
        for seat, plan in PLANS.items()
    ]
    # Seat 1 wins the all-pay lot within its plan, seat 2 wins lot 2 above its plan.
    hammers = [
        HammerData(format="all_pay", winner=1, price=70, payments={1: 70, 2: 40, 5: 10}),
        HammerData(format="sealed_first", winner=2, price=90, payments={2: 90}),
    ]
    events += [
        HammerEvent(seq=next(seq), lot=lot, vis="public", data=data)
        for lot, data in enumerate(hammers, start=1)
    ]
    missions = [
        MissionResultData(seat=1, kind="collector", completed=True, bonus=150, tag="海洋", need=2),
        MissionResultData(
            seat=2, kind="shill", completed=True, bonus=150, target_lot=2, threshold_price=90
        ),
        MissionResultData(
            seat=3, kind="shill", completed=False, bonus=0, target_lot=1, threshold_price=190
        ),
        MissionResultData(seat=4, kind="collector", completed=True, bonus=150, tag="海洋", need=2),
    ]
    events += [MissionResultEvent(seq=next(seq), vis="public", data=data) for data in missions]
    # seat, surplus, mission bonus, lots won
    scores = [
        SeatScore(seat=s, surplus=surplus, mission_bonus=bonus, total=surplus + bonus, lots_won=won)
        for s, surplus, bonus, won in (
            (1, 30, 150, [1]),
            (2, -10, 150, [2]),
            (3, 0, 0, []),
            (4, 0, 150, []),
            (5, -10, 0, []),
        )
    ]
    end = NightEndData(status="completed", scores=scores)
    events.append(NightEndEvent(seq=next(seq), vis="public", data=end))
    return events


def call(
    seat: int,
    phase: str,
    attempt: int,
    outcome: str,
    parsed: dict[str, Any] | None,
    tokens: tuple[int, int] | None,
) -> dict[str, Any]:
    """One line of calls.jsonl with the fields that the measures read."""
    usage = None
    if tokens is not None:
        usage = {"input_tokens": tokens[0], "output_tokens": tokens[1]}
    key = {"seat": seat, "phase": phase, "attempt": attempt}
    return {"key": key, "outcome": outcome, "parsed": parsed, "usage": usage}


def planned(*amounts: int) -> dict[str, Any]:
    return {"status": "ok", "args": {"phase": "plan", "plan_budget": list(amounts)}}


UNREAD = {"status": "retry", "args": None, "errors": [{"field": "plan_budget"}]}
# The first attempt of seat 1 fits its budget of 200 exactly, the one of seat 2 exceeds its
# budget, and those of seats 3 and 4 cannot be read.
CALLS = [
    call(1, "plan", 1, "ok", planned(120, 80), (100, 10)),
    call(2, "plan", 1, "ok", planned(300, 80), (200, 20)),
    call(3, "plan", 1, "parse_failed", UNREAD, (300, 30)),
    call(3, "plan", 2, "ok", planned(50, 50), (400, 40)),
    call(4, "plan", 1, "error", None, None),
    call(4, "plan", 2, "parse_failed", UNREAD, (50, 5)),
    call(1, "sealed", 1, "ok", {"status": "ok", "args": {"plan_budget": None}}, (10, 1)),
]


def write_night(night: Path, events: list[Any] | None = None) -> None:
    night.mkdir(parents=True)
    (night / "events.jsonl").write_text(dumps_events(events or night_log()), encoding="utf-8")
    (night / "calls.jsonl").write_text(
        "".join(json.dumps(line) + "\n" for line in CALLS), encoding="utf-8"
    )
    seats = [{"seat": s, "kind": "bot" if s == 5 else "llm"} for s in BUDGETS]
    (night / "config.yaml").write_text(yaml.safe_dump({"seats": seats}), encoding="utf-8")


def test_the_measures_of_a_night_cover_the_model_seats(tmp_path: Path) -> None:
    write_night(tmp_path / "d01")

    measures, deal_hash = exp_plan.night_measures(tmp_path / "d01")

    assert deal_hash is not None
    assert measures["status"] == "completed"
    assert set(measures) == {"status", *exp_plan.MEASURES}
    assert {name: measures[name] for name in exp_plan.MEASURES} == pytest.approx(
        {
            "total": (180 + 140 + 0 + 150) / 4,
            "surplus": (30 - 10) / 4,
            "missions_done": 3,
            "collector_rate": 1.0,
            "shill_rate": 0.5,
            "lots_won": 0.5,
            "plan_fits_first": 0.25,
            "plan_fits": 0.5,
            "plan_missing": 0.25,
            "overspend_rate": 0.5,
            # Seat 1 gets 100 for 70, seat 2 pays 40 for nothing, seats 3 and 4 pay nothing.
            "all_pay": (30 - 40) / 4,
            "parse_failed_rate": 2 / 7,
            "tokens_in": 1060,
            "tokens_out": 106,
        }
    )


def test_a_measure_without_cases_has_no_value(tmp_path: Path) -> None:
    events = [
        event
        for event in night_log()
        if not isinstance(event, MissionResultEvent)
        and not (isinstance(event, HammerEvent) and event.data.format == "all_pay")
    ]
    write_night(tmp_path / "d01", events)

    measures, _ = exp_plan.night_measures(tmp_path / "d01")

    assert measures["missions_done"] == 0
    assert measures["collector_rate"] is None
    assert measures["shill_rate"] is None
    assert measures["all_pay"] is None


def test_a_night_without_an_end_has_no_measures(tmp_path: Path) -> None:
    write_night(tmp_path / "d01", night_log()[:-1])

    assert exp_plan.night_measures(tmp_path / "d01") is None


def made_up_runs(
    root: Path, monkeypatch: pytest.MonkeyPatch, nights: dict[str, dict[str, dict[str, Any]]]
) -> None:
    """Nights under ``root``/<group>/<deck> whose measures are those given, else None.

    The measures of a night may also name its ``status`` and its ``deal``.
    """
    for group, decks in nights.items():
        for deck in decks:
            (root / group / deck).mkdir(parents=True)
            (root / group / deck / "events.jsonl").touch()

    def measures(night: Path) -> tuple[dict[str, Any], str | None]:
        given = dict(nights[night.parent.name][night.name])
        deal = given.pop("deal", night.name)
        return {**dict.fromkeys(exp_plan.MEASURES), "status": "completed", **given}, deal

    monkeypatch.setattr(exp_plan, "night_measures", measures)


def test_the_contrasts_pair_the_groups_deck_by_deck(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    totals = {
        "default": (0, 10, 20),
        "score": (1, 12, 23),
        "reminder": (5, 5, 5),
        "reminder-score": (7, 9, 11),
        "plan": (6, 8, 10),
        "both": (10, 10, 10),
    }
    nights = {
        group: {
            f"d{deck:02d}": {"total": float(v), "lots_won": 2.0 if group == "default" else 1.0}
            for deck, v in enumerate(values, start=1)
        }
        for group, values in totals.items()
    }
    made_up_runs(tmp_path, monkeypatch, nights)

    report = exp_plan.summarise(tmp_path)

    assert report["paired_decks"] == 3
    assert list(report["contrasts"]) == list(exp_plan.CONTRASTS)
    total = {name: by_measure["total"] for name, by_measure in report["contrasts"].items()}
    assert {name: d["mean_difference"] for name, d in total.items()} == pytest.approx(
        {
            "plan_effect_old_score": 3.0,
            "plan_effect_new_score": 1.0,
            "plan_effect": 2.0,
            "score_effect_default": 2.0,
            "score_effect_reminder": 4.0,
            "score_effect_plan": 2.0,
            "score_effect": 8 / 3,
            "total_effect": 0.0,
        }
    )
    # The two plan effects are averaged on each deck first: every deck gives 2.
    assert total["plan_effect"] == {"n": 3, "mean_difference": 2.0, "interval_95": [2.0, 2.0]}
    assert total["total_effect"]["interval_95"] == [-10.0, 10.0]
    assert report["means"]["total"]["both"] == {"n": 3, "mean": 10.0}
    assert report["means"]["surplus"]["both"] == {"n": 0}
    assert report["contrasts"]["total_effect"]["surplus"] == {"n": 0}
    assert report["fewer_lots"] == {"ratio": 0.5, "limit": 0.9, "below_limit": True}


@pytest.mark.parametrize(("lots", "below"), [(9.0, False), (8.9, True), (11.0, False)])
def test_fewer_lots_is_a_ratio_below_nine_tenths(
    lots: float, below: bool, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    nights = {
        "default": {"d01": {"lots_won": 10.0}},
        "both": {"d01": {"lots_won": lots}},
    }
    made_up_runs(tmp_path, monkeypatch, nights)

    fewer = exp_plan.summarise(tmp_path)["fewer_lots"]

    assert fewer["ratio"] == pytest.approx(lots / 10)
    assert fewer["below_limit"] is below


def test_a_deck_without_a_value_drops_out_of_the_contrasts_that_need_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    nights: dict[str, dict[str, dict[str, Any]]] = {
        group: {deck: {"collector_rate": 0.5} for deck in ("d01", "d02")} for group in GROUPS
    }
    nights["reminder"]["d02"] = {"collector_rate": None}
    made_up_runs(tmp_path, monkeypatch, nights)

    report = exp_plan.summarise(tmp_path)

    assert report["paired_decks"] == 2
    assert {
        name: by_measure["collector_rate"]["n"] for name, by_measure in report["contrasts"].items()
    } == {
        "plan_effect_old_score": 1,
        "plan_effect_new_score": 2,
        "plan_effect": 1,
        "score_effect_default": 2,
        "score_effect_reminder": 1,
        "score_effect_plan": 2,
        "score_effect": 1,
        "total_effect": 2,
    }
    assert report["means"]["collector_rate"]["reminder"] == {"n": 1, "mean": 0.5}
    assert report["means"]["collector_rate"]["default"] == {"n": 2, "mean": 0.5}


@pytest.mark.parametrize(
    ("present", "contrasts"),
    [
        (("default", "score", "both"), ["score_effect_default", "total_effect"]),
        (("default", "reminder"), []),
        (
            ("reminder", "reminder-score", "plan", "both"),
            [
                "plan_effect_old_score",
                "plan_effect_new_score",
                "plan_effect",
                "score_effect_reminder",
                "score_effect_plan",
            ],
        ),
    ],
)
def test_contrasts_of_absent_groups_are_left_out(
    present: tuple[str, ...],
    contrasts: list[str],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    made_up_runs(tmp_path, monkeypatch, {group: {"d01": {"lots_won": 1.0}} for group in present})

    report = exp_plan.summarise(tmp_path)

    assert list(report["groups"]) == list(present)
    assert report["paired_decks"] == 1
    assert list(report["contrasts"]) == contrasts
    assert ("fewer_lots" in report) == ({"default", "both"} <= set(present))


def test_a_deck_is_compared_only_when_every_group_completed_the_same_deal(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    nights = {
        "default": {f"d{deck:02d}": {} for deck in range(1, 6)},
        "both": {
            "d01": {},
            "d02": {"status": "budget_aborted"},
            "d03": {"deal": "another"},
            "d05": {"deal": None},
        },
    }
    made_up_runs(tmp_path, monkeypatch, nights)

    report = exp_plan.summarise(tmp_path)

    assert report["decks"] == 5
    assert report["paired_decks"] == 1
    assert report["unpaired_decks"] == ["d02", "d03", "d04", "d05"]
    assert report["pairing_issues"] == {
        "d02": "all nights of the deck must have completed",
        "d03": "the logs record different deals",
        "d05": "one or more logs lack the complete deal",
    }
    assert report["groups"] == {"default": 5, "both": 3}


def test_actual_draws_under_the_same_deck_name_must_match(tmp_path: Path) -> None:
    published = REPO / "seasons/s1/s1-d01-r0"
    events = loads_events((published / "events.jsonl").read_text(encoding="utf-8"))
    index, card = next(
        (i, event) for i, event in enumerate(events) if isinstance(event, DealPrivateEvent)
    )
    other = list(events)
    other[index] = card.model_copy(
        update={"data": card.data.model_copy(update={"budget": card.data.budget + 1})}
    )
    for group, log in (("default", events), ("both", other)):
        night = tmp_path / group / "d01"
        night.mkdir(parents=True)
        (night / "events.jsonl").write_text(dumps_events(log), encoding="utf-8")
        (night / "config.yaml").write_bytes((published / "config.yaml").read_bytes())
        (night / "calls.jsonl").touch()

    report = exp_plan.summarise(tmp_path)

    assert report["paired_decks"] == 0
    assert report["pairing_issues"] == {"d01": "the logs record different deals"}
    assert report["contrasts"]["total_effect"]["total"] == {"n": 0}
    assert "fewer_lots" not in report


def test_the_summary_command_prints_and_writes_the_comparison(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    for group in ("default", "both"):
        write_night(tmp_path / "runs" / group / "d01")
    out = tmp_path / "summary.json"

    assert exp_plan.main(["summary", str(tmp_path / "runs"), "--out", str(out)]) == 0

    printed = capsys.readouterr().out
    assert "1 paired decks of 1" in printed
    assert "total_effect: both - default" in printed
    assert "fewer_lots:" in printed
    data = json.loads(out.read_text(encoding="utf-8"))
    assert set(data) == {
        "groups",
        "decks",
        "paired_decks",
        "unpaired_decks",
        "resamples",
        "seed",
        "means",
        "contrasts",
        "fewer_lots",
        "nights",
    }
    assert (data["resamples"], data["seed"]) == (10_000, "auction-night-exp-plan")
    assert data["means"]["total"]["both"] == {"n": 1, "mean": 117.5}
    assert data["contrasts"]["total_effect"]["total"]["mean_difference"] == 0.0
    assert [(n["deck"], n["group"]) for n in data["nights"]] == [
        ("d01", "default"),
        ("d01", "both"),
    ]


def test_the_summary_command_needs_a_directory(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    assert exp_plan.main(["summary", str(tmp_path / "missing")]) == 2
    assert "no directory" in capsys.readouterr().err
