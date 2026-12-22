"""night.memory through the whole model path: the prompt, the recording and the replay.

The mock night is played with ``memory: plan_pledges``. The requests that the cassette kept hold
the section, the section agrees with the log, and the night replays from its recording. A
recording made with the setting off does not fit a configuration that has it on, and the other way
round, because the prompts differ.
"""

import re
from typing import Any

import pytest
from e2e_support import MODEL_SEATS, Played, make_config, play

from auction_night.contracts import NightConfig
from auction_night.contracts.events import NightStartEvent, PlanEvent, TalkEvent
from auction_night.engine.deal import deal
from auction_night.llm.cassette import Cassette, CassetteDrift, CassetteEntry
from auction_night.llm.mock import Fault
from auction_night.llm.nightrun import play_night
from auction_night.prompts import seat_templates_digest

HEAD = "【你的开场计划与仍然有效的誓约】"
PLEDGES = "仍然有效的誓约（公开，涉及本件和之后的拍品）："
NONE = "（暂无）"


@pytest.fixture(scope="module")
def memory_config() -> NightConfig:
    return make_config(night={"memory": "plan_pledges"})


@pytest.fixture(scope="module")
def remembering(memory_config: NightConfig) -> Played:
    return play(memory_config)


def message_of(entry: CassetteEntry) -> str:
    return str(entry.request["messages"][0]["content"])


def recording_of(played: Played) -> Cassette:
    return Cassette.from_text(played.cassette.text())


def section_of(entry: CassetteEntry) -> list[str]:
    (block,) = [b for b in message_of(entry).split("\n\n") if b.startswith(HEAD)]
    return block.split("\n")


def said(pledge: Any) -> str:
    if pledge.kind == "no_bid":
        return f"对第 {pledge.lot} 件不出价"
    if pledge.kind == "max_bid":
        return f"对第 {pledge.lot} 件出价不超过 {pledge.amount}"
    return f"让 {pledge.to} 号拿下第 {pledge.lot} 件"


def test_the_setting_reaches_every_request_but_the_opening_plan(remembering: Played) -> None:
    entries = remembering.entries()
    assert {e.key.seat for e in entries} == set(MODEL_SEATS)
    for entry in entries:
        count = message_of(entry).count(HEAD)
        assert count == (0 if entry.key.phase == "plan" else 1), entry.key


def test_the_plan_in_each_request_is_the_plan_of_that_seat_for_that_lot(
    remembering: Played,
) -> None:
    plans = {e.data.seat: e.data for e in remembering.events if isinstance(e, PlanEvent)}
    assert set(plans) == set(MODEL_SEATS)
    asked = 0
    for entry in remembering.entries():
        if entry.key.phase == "plan":
            continue
        seat, lot = entry.key.seat, entry.key.lot
        assert seat is not None and lot is not None
        plan = plans[seat]
        lines = section_of(entry)
        priority, budget = plan.priorities[lot - 1], plan.budget_plan[lot - 1]
        left = sum(plan.budget_plan[lot - 1 :])
        assert lines[1] == (
            f"你的开场计划，第 {lot} 件：重视程度 {priority}（0 到 3），打算最多花 {budget}。"
        )
        assert lines[2] == f"计划里本件和之后各件打算最多花的合计：{left}。"
        asked += 1
    assert asked > 100


def test_the_pledges_in_each_request_are_those_made_before_it_and_not_yet_decided(
    remembering: Played,
) -> None:
    start = next(e for e in remembering.events if isinstance(e, NightStartEvent))
    names = {s.seat: s.codename for s in start.data.seats}
    made = [
        (
            e.lot,
            f"{e.data.seat} 号「{names[e.data.seat]}」立誓：{said(e.data.pledge)}",
            e.data.pledge,
        )
        for e in remembering.events
        if isinstance(e, TalkEvent) and e.data.pledge is not None and e.lot is not None
    ]
    assert len(made) > 20
    checked = 0
    for entry in remembering.entries():
        lot = entry.key.lot
        if entry.key.phase == "plan" or lot is None:
            continue
        lines = section_of(entry)
        listed = [line for line in lines[lines.index(PLEDGES) + 1 :] if line != NONE]
        # said in an earlier lot and about this one or a later one: in force for every request
        sure = {text for said_in, text, pledge in made if said_in < lot <= pledge.lot}
        # said in this lot or before: the most that can be in force when the request is made
        most = {text for said_in, text, pledge in made if said_in <= lot <= pledge.lot}
        assert sure <= set(listed) <= most, entry.key
        assert all(int(re.search(r"第 (\d+) 件", text)[1]) >= lot for text in listed)  # type: ignore[index]
        checked += 1
    assert checked > 100


def test_a_night_with_the_setting_on_replays_from_its_recording(
    remembering: Played, memory_config: NightConfig
) -> None:
    cassette = recording_of(remembering)
    replayed = play_night(memory_config, cassette)
    assert replayed.events_text() == remembering.result.events_text()
    assert cassette.unused() == [] and cassette.drifted == ()


def test_a_recording_made_with_the_setting_off_does_not_fit_it_on(
    night: Played, memory_config: NightConfig
) -> None:
    with pytest.raises(CassetteDrift, match="differs from the recording") as caught:
        play_night(memory_config, recording_of(night))
    assert "changed fields: messages" in str(caught.value)


def test_a_recording_made_with_the_setting_on_does_not_fit_it_off(
    remembering: Played, config: NightConfig
) -> None:
    with pytest.raises(CassetteDrift, match="differs from the recording"):
        play_night(config, recording_of(remembering))


def test_the_setting_changes_what_a_seat_is_shown_and_not_what_the_engine_does(
    night: Played, remembering: Played
) -> None:
    """The mock models answer from the deal and not from the text, so the two logs are the same
    while the requests behind them are not."""
    assert remembering.result.events_text() == night.result.events_text()
    assert [message_of(e) for e in remembering.entries()] != [
        message_of(e) for e in night.entries()
    ]


# ========================================================== night.prompt_version = zh-v2

NO_PLAN = "你没有交开场计划。"


@pytest.fixture(scope="module")
def split_config() -> NightConfig:
    return make_config(night={"memory": "plan_pledges", "prompt_version": "zh-v2"})


@pytest.fixture(scope="module")
def splitting(split_config: NightConfig) -> Played:
    """The night with a split budget in which seat 2 writes one plan over its budget and seat 3
    writes two."""
    faults = (Fault("plan_over_budget", seat=2), Fault("plan_over_budget", seat=3, times=2))
    return play(split_config, faults=faults)


def test_a_plan_over_the_budget_is_written_again_and_the_second_one_counts(
    splitting: Played, split_config: NightConfig
) -> None:
    budgets = deal(split_config).budgets
    plans = {e.data.seat: e.data for e in splitting.events if isinstance(e, PlanEvent)}
    assert set(plans) == set(MODEL_SEATS) - {3}
    for seat, plan in plans.items():
        assert sum(plan.budget_plan) <= budgets[seat], seat
    first, second = splitting.entries(seat=2, phase="plan")
    assert [first.outcome, second.outcome] == ["parse_failed", "ok"]
    told = f"各件合计超过你的预算（合计 {12 * budgets[2]}，预算 {budgets[2]}）"
    assert told in str(second.request["messages"][2]["content"])
    for entry in splitting.entries(phase="plan"):
        budget = budgets[entry.key.seat]
        assert f"合计不超过 {budget}" in message_of(entry)


def test_a_seat_whose_second_plan_is_over_the_budget_too_has_none(splitting: Played) -> None:
    entries = splitting.entries(seat=3, phase="plan")
    assert [e.outcome for e in entries] == ["parse_failed", "parse_failed"]
    (action,) = splitting.actions(seat=3, phase="plan")
    assert (action.data.status, action.data.reason, action.data.attempts) == (
        "abstain",
        "parse_failed",
        2,
    )
    repairs = splitting.repairs(seat=3, phase="plan")
    assert len(repairs) == 2
    assert all("invalid=plan_budget:over_budget" in r.data.detail for r in repairs)
    later = [e for e in splitting.entries(seat=3) if e.key.phase != "plan"]
    assert later and all(section_of(e)[1] == NO_PLAN for e in later)


def test_the_reminder_of_a_split_budget_is_one_line(splitting: Played) -> None:
    entry = next(e for e in splitting.entries(seat=2) if e.key.phase != "plan")
    lines = section_of(entry)
    assert lines[1].startswith(f"你的开场计划，第 {entry.key.lot} 件：")
    assert "后面各件共留了" in lines[1] and "你还剩" in lines[1]
    assert lines[2] == PLEDGES


def test_a_night_with_a_split_budget_replays_from_its_recording(
    splitting: Played, split_config: NightConfig
) -> None:
    digest = seat_templates_digest("zh", "plan_pledges", "zh-v2")
    assert {e.prompt_hash for e in splitting.entries()} == {digest}
    cassette = recording_of(splitting)
    replayed = play_night(split_config, cassette)
    assert replayed.events_text() == splitting.result.events_text()
    assert cassette.unused() == [] and cassette.drifted == ()


def test_a_recording_of_another_prompt_version_does_not_fit(
    remembering: Played, split_config: NightConfig
) -> None:
    with pytest.raises(CassetteDrift, match="differs from the recording"):
        play_night(split_config, recording_of(remembering))
