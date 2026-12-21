"""Verify published leaderboards and replays against their event logs.

A published season is a directory ``seasons/<name>/`` that holds ``leaderboard.json`` and, below
it, the night directories: the ``events.jsonl`` of each night and the ``config.yaml`` it was run
with. The board is rebuilt from those logs with the fixed method of ``auction_night.season`` (its
default seed and number of resamples) and written the way ``auction-night season --out`` writes
it. Any difference from the committed file is a failure: a log or a score that was changed after
the board was made, a night that was added or removed, a board made with other settings, or a
board that was edited by hand. For seasons listed in ``index.json``, also verify each replay
at the path used by the site and compare its settlement and scores with the log. Any published
seed commitments are checked as well.

Without a season directory there is nothing to check; the script says so in one line and exits
with status 0.

Usage: python tools/check_leaderboard.py [--seasons DIR] [--resamples N] [--seed TEXT]
Exit status: 0 every board matches (or there is no season), 1 a board differs or is missing,
2 usage error, or a log that cannot be read. It needs the package: run it with ``uv run``.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

TOOLS_DIR = Path(__file__).resolve().parent
REPO = TOOLS_DIR.parent
DEFAULT_SEASONS = "seasons"
BOARD_FILE = "leaderboard.json"
EVENTS_FILE = "events.jsonl"
INDEX_FILE = "index.json"
INDEX_SCHEMA = "auction-night/season-index@1"
IDENTIFIER = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")


def find_seasons(root: Path) -> list[Path]:
    """The season directories under ``root``: its subdirectories that hold a leaderboard or logs."""
    if not root.is_dir():
        return []
    return sorted(
        child
        for child in root.iterdir()
        if child.is_dir() and ((child / BOARD_FILE).is_file() or any(child.rglob(EVENTS_FILE)))
    )


def _indexed_seasons(root: Path) -> set[str]:
    path = root / INDEX_FILE
    if not path.exists():
        return set()
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict) or raw.get("schema") != INDEX_SCHEMA:
        raise ValueError(f"{path} must have schema {INDEX_SCHEMA}")
    names = raw.get("seasons")
    if not isinstance(names, list) or not all(
        isinstance(name, str) and IDENTIFIER.fullmatch(name) for name in names
    ):
        raise ValueError(f"{path} must list valid season ids")
    if len(set(names)) != len(names) or raw.get("default") not in names:
        raise ValueError(f"{path} must have distinct season ids and a listed default")
    return set(names)


def _replay_problem(season_dir: Path, board: Mapping[str, Any]) -> str | None:
    from auction_night.contracts.events import (
        HammerEvent,
        NightEndEvent,
        loads_events,
        sha256_digest,
    )
    from auction_night.contracts.replay import Replay
    from auction_night.engine.deal import recorded_deal_hash

    season_id = season_dir.name
    if board["season"]["id"] != season_id:
        return f"{BOARD_FILE} names another season"
    for row in board["nights"]:
        night = row["night"]
        if not IDENTIFIER.fullmatch(night):
            return f"{BOARD_FILE} lists a night id that cannot be linked: {night!r}"
        directory = season_dir / night
        target = directory / "replay.json"
        log = directory / EVENTS_FILE
        for path in (target, log):
            if not path.is_file():
                return f"missing {path.relative_to(season_dir)} for the published night"
        try:
            replay = Replay.model_validate_json(target.read_bytes())
            data = log.read_bytes()
            events = loads_events(data.decode("utf-8"))
        except (OSError, ValueError):
            return f"{night}: cannot read replay.json and {EVENTS_FILE}"
        if board["season"]["format"] == "rotation" and recorded_deal_hash(events) is None:
            return f"{night}: {EVENTS_FILE} lacks the full recorded deal"
        metadata = replay.night
        shown = (metadata.id, metadata.season_id, metadata.deck_id, metadata.rotation)
        if shown != (night, season_id, row["deck"], row["rotation"]):
            return f"{night}: replay night, season, deck or rotation differs from the board"
        digest = replay.manifest.events_hash
        if digest is not None and digest != sha256_digest(data):
            return f"{night}: replay events_hash differs from {EVENTS_FILE}"
        hammers = {event.lot: event.data for event in events if isinstance(event, HammerEvent)}
        for lot in replay.timeline:
            if hammers.pop(lot.lot, None) != lot.hammer:
                return f"{night}: replay settlement of lot {lot.lot} differs from {EVENTS_FILE}"
        if hammers:
            return f"{night}: replay lacks the settlement of lot {min(hammers)}"
        end = next((event for event in events if isinstance(event, NightEndEvent)), None)
        if end is None or metadata.status != end.data.status:
            return f"{night}: replay status differs from {EVENTS_FILE}"
        scores = {score.seat: score.model_dump() for score in end.data.scores}
        replay_scores = {score.seat: score.model_dump(exclude={"stats"}) for score in replay.scores}
        if replay_scores != scores:
            return f"{night}: replay scores differ from {EVENTS_FILE}"
    return None


def _seed_problem(season_dir: Path) -> str | None:
    from auction_night.seeds import COMMITMENTS_FILE, SeedsError, verify_season_dir

    if not (season_dir / COMMITMENTS_FILE).is_file():
        return None
    try:
        report = verify_season_dir(season_dir)
    except SeedsError as exc:
        return str(exc)
    for heading, checks in report.groups:
        for check in checks:
            if check.status == "fail":
                return f"{heading}: {check.text}"
    return None


def first_difference(committed: str, recomputed: str) -> str:
    """Where two texts part, as a short sentence."""
    old, new = committed.splitlines(), recomputed.splitlines()
    for number, (a, b) in enumerate(zip(old, new, strict=False), start=1):
        if a != b:
            return f"line {number} is {a.strip()!r} in the file and {b.strip()!r} from the logs"
    if len(old) != len(new):
        return f"the file has {len(old)} lines and the logs give {len(new)}"
    return "the lines agree, but the line endings or the final newline do not"


def check_season(
    season_dir: Path,
    *,
    resamples: int | None = None,
    seed: str | None = None,
    verify_replays: bool = False,
) -> tuple[int, str]:
    """Check one season. Returns an exit status (0, 1 or 2) and a one-line message."""
    from auction_night import season

    published = season_dir / BOARD_FILE
    if not published.is_file():
        return 1, f"the logs have no {BOARD_FILE}: write it with `auction-night season --out`"
    try:
        board = season.leaderboard_for(
            [season_dir],
            resamples=season.DEFAULT_RESAMPLES if resamples is None else resamples,
            seed=season.DEFAULT_SEED if seed is None else seed,
        )
    except season.SeasonError as exc:
        return 2, f"cannot rebuild the board from the logs: {exc}"
    recomputed = season.leaderboard_json(board)
    committed = published.read_bytes()
    if committed == recomputed.encode("utf-8"):
        nights = board["season"]["nights"]
        message = f"{BOARD_FILE} matches the {nights} nights counted in its logs"
        if verify_replays:
            if problem := _replay_problem(season_dir, board) or _seed_problem(season_dir):
                return 1, problem
            message += ", and all indexed replays match"
        return 0, message
    text = committed.decode("utf-8", errors="replace")
    return 1, f"{BOARD_FILE} differs from the logs: {first_difference(text, recomputed)}"


def main(argv: Sequence[str] | None = None) -> int:
    """Check every published season and return the exit status."""
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument(
        "--seasons", default=DEFAULT_SEASONS, help="directory of the seasons (default: seasons)"
    )
    parser.add_argument("--resamples", type=int, help="number of resamples (default: the module's)")
    parser.add_argument("--seed", help="seed of the resamples (default: the module's)")
    args = parser.parse_args(argv)

    root = Path(args.seasons)
    root = root if root.is_absolute() else REPO / root
    try:
        indexed = _indexed_seasons(root)
    except (OSError, ValueError) as exc:
        print(f"check_leaderboard: cannot read the season index: {exc}", file=sys.stderr)
        return 2
    seasons = sorted(set(find_seasons(root)) | {root / name for name in indexed})
    if not seasons:
        print(f"check_leaderboard: no season directory under {args.seasons}, nothing to check")
        return 0
    try:
        import auction_night  # noqa: F401
    except ImportError:
        print(
            "check_leaderboard: the auction_night package is not importable; "
            "run `uv run python tools/check_leaderboard.py`",
            file=sys.stderr,
        )
        return 2

    worst = 0
    for season_dir in seasons:
        status, message = check_season(
            season_dir,
            resamples=args.resamples,
            seed=args.seed,
            verify_replays=season_dir.name in indexed,
        )
        label = f"{args.seasons}/{season_dir.name}"
        stream = sys.stdout if status == 0 else sys.stderr
        print(f"check_leaderboard: {label}: {message}", file=stream)
        worst = max(worst, status)
    return worst


if __name__ == "__main__":
    sys.exit(main())
