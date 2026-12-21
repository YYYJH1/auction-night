"""A comparison uses the same pairs for both means and the difference."""

from pathlib import Path

import pytest

import exp_memory
from auction_night.contracts.events import DealPrivateEvent, dumps_events, loads_events

REPO = Path(__file__).resolve().parents[1]


def test_an_incomplete_pair_does_not_contribute_to_either_mean(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    values = {
        ("off", "d01"): 0.0,
        ("memory", "d01"): 0.5,
        ("off", "d02"): 1.0,
        ("memory", "d02"): None,
    }
    for condition, deck in values:
        night = tmp_path / condition / deck
        night.mkdir(parents=True)
        (night / "events.jsonl").touch()

    def measures(night: Path) -> tuple[dict[str, float | str | None], str]:
        return {
            **dict.fromkeys(exp_memory.MEASURES),
            "status": "completed",
            "overspend_rate": values[night.parent.name, night.name],
        }, night.name

    monkeypatch.setattr(exp_memory, "night_measures", measures)
    report = exp_memory.summarise(tmp_path)

    assert report["paired_decks"] == 2
    assert report["differences"]["overspend_rate"] == {
        "n": 1,
        "mean_off": 0.0,
        "mean_memory": 0.5,
        "mean_difference": 0.5,
        "interval_95": [0.5, 0.5],
    }
    assert report["differences"]["keep_rate"] == {"n": 0}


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
    for mode, log in (("off", events), ("memory", other)):
        night = tmp_path / mode / "d01"
        night.mkdir(parents=True)
        (night / "events.jsonl").write_text(dumps_events(log), encoding="utf-8")
        (night / "config.yaml").write_bytes((published / "config.yaml").read_bytes())
        (night / "calls.jsonl").touch()

    report = exp_memory.summarise(tmp_path)
    assert report["paired_decks"] == 0
    assert report["unpaired_decks"] == ["d01"]
    assert report["pairing_issues"] == {"d01": "the logs record different deals"}
    assert report["differences"]["tokens_out"] == {"n": 0}
