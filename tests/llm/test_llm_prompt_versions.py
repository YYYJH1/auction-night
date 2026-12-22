"""night.prompt_version: the wording of the seat prompts.

``zh-v1`` is the default and the wording of the published nights: the digests of its templates and
the bytes of its system prompts are pinned here, and test_llm_memory.py pins its observations.
``zh-v2`` defines the planned amounts as a split of the budget and ranks the night by the total of
surplus and mission bonus. ``zh-v2-plan`` takes only the first of these changes and
``zh-v2-score`` only the second.
"""

import dataclasses
import hashlib
from types import MappingProxyType
from typing import Any

import pytest
from llm_night import (
    BUDGETS,
    FORMATS,
    LLM_SEATS,
    LOTS,
    TIERS,
    Night,
    build_night,
    build_small_night,
    make_settings,
    stub_rules,
)

from auction_night.contracts import AnyEvent, NightConfig
from auction_night.contracts.config import MEMORY_MODES, PROMPT_VERSIONS
from auction_night.llm.personas import PERSONAS
from auction_night.llm.render import (
    Persona,
    RenderSettings,
    parse_context,
    render_observation,
    render_system,
)
from auction_night.prompts import (
    OPTIONAL_GROUPS,
    VERSION_GROUPS,
    TemplateError,
    load_templates,
    seat_templates_digest,
    templates_digest,
)
from auction_night.show.host import load_host_templates
from auction_night.show.judges import load_judge_templates

# The digests that zh-v1 has had since before the versions, without and with the memory section.
PLAIN_DIGEST = "sha256:efd9d9f3c050dbb50bd699e74279aaa031f2df71699550ef39bde306b93fb3fc"
MEMORY_DIGEST = "sha256:65f2fc364031a96d840156267178925fc6b90105ae04a0341db4e0c2ace1bb9d"
# The system prompts of the model seats of the fixture night, without a persona and with each of
# the three, as they were rendered before the versions.
SYSTEM_DIGEST = "sha256:dd70f203c5b40e6611de37b9200aa283762f5eb39ddf80d5babcf607b1caefb3"

SPLITS = {"zh-v2", "zh-v2-plan"}
TOTALS = {"zh-v2", "zh-v2-score"}
ALL_PAY_NOTE = "全员付费的件没拍到也要付钱，要争就把这笔钱算进去。"
MISSION_NOTE = "，任务要用的件先留够"
NO_PLAN = "你没有交开场计划。"
HEAD = "【你的开场计划与仍然有效的誓约】"
PLEDGES = "仍然有效的誓约（公开，涉及本件和之后的拍品）："


def settings_for(version: str, **overrides: Any) -> RenderSettings:
    """The settings of the fixture night with the templates of one version."""
    return make_settings(templates=load_templates("zh", version), **overrides)


def memory_settings(version: str) -> RenderSettings:
    return settings_for(version, memory="plan_pledges")


# ====================================================================== versions and groups


def test_every_version_of_the_configuration_has_its_groups() -> None:
    assert PROMPT_VERSIONS == ("zh-v1", "zh-v2", "zh-v2-plan", "zh-v2-score")
    assert set(VERSION_GROUPS) == set(PROMPT_VERSIONS)
    used = {
        version: tuple(g for g in OPTIONAL_GROUPS if load_templates("zh", version).uses(g))
        for version in PROMPT_VERSIONS
    }
    assert used == {
        "zh-v1": (),
        "zh-v2": ("split", "total"),
        "zh-v2-plan": ("split",),
        "zh-v2-score": ("total",),
    }


def test_the_texts_of_each_group_are_the_ones_of_its_prefixes() -> None:
    texts = load_templates().texts
    assert sorted(k for k in texts if k.startswith(OPTIONAL_GROUPS["split"])) == [
        "observe.split_memory_plan",
        "observe.split_memory_room",
        "observe.split_memory_short",
        "phase.split_plan",
        "phase.split_plan_mission",
        "system.split_plan",
        "system.split_plan_all_pay",
    ]
    assert sorted(k for k in texts if k.startswith(OPTIONAL_GROUPS["total"])) == [
        "system.total_persona",
        "system.total_score",
        "system.total_score_mission",
        "system.total_score_plain",
    ]


def test_a_version_is_the_label_of_its_templates_and_an_unknown_one_is_refused() -> None:
    for version in PROMPT_VERSIONS:
        templates = load_templates("zh", version)
        assert templates.version == version
        assert load_templates("zh", version) is templates
    assert load_templates() is load_templates()
    assert load_templates().version == "zh-v1"
    with pytest.raises(TemplateError, match="no prompt version 'zh-v3'"):
        load_templates("zh", "zh-v3")
    with pytest.raises(TemplateError, match="no prompt version"):
        seat_templates_digest("zh", "off", "v2")


def test_the_first_version_keeps_its_digests_and_every_version_has_its_own() -> None:
    assert templates_digest() == seat_templates_digest("zh", "off") == PLAIN_DIGEST
    assert seat_templates_digest("zh", "off", "zh-v1") == PLAIN_DIGEST
    assert seat_templates_digest("zh", "plan_pledges") == MEMORY_DIGEST
    assert seat_templates_digest("zh", "plan_pledges", "zh-v1") == MEMORY_DIGEST
    digests = [
        seat_templates_digest("zh", memory, version)
        for version in PROMPT_VERSIONS
        for memory in MEMORY_MODES
    ]
    assert len(set(digests)) == len(digests) == 8


@pytest.mark.parametrize(
    ("key", "users"),
    [
        ("system.split_plan", SPLITS),
        ("system.split_plan_all_pay", SPLITS),
        ("phase.split_plan", SPLITS),
        ("observe.split_memory_room", SPLITS),
        ("system.total_score_plain", TOTALS),
        ("system.total_persona", TOTALS),
    ],
)
def test_a_text_is_in_the_digest_of_the_versions_that_use_it(key: str, users: set[str]) -> None:
    for version in PROMPT_VERSIONS:
        base = load_templates("zh", version)
        texts = MappingProxyType({**base.texts, key: base.texts[key] + "。"})
        edited = dataclasses.replace(base, texts=texts)
        assert (edited.digest != base.digest) == (version in users), version


def test_the_templates_of_the_host_and_the_judges_use_no_group() -> None:
    for templates in (load_host_templates(), load_judge_templates()):
        assert not any(templates.uses(group) for group in OPTIONAL_GROUPS)


def test_the_render_settings_of_a_night_take_the_version_of_its_configuration(
    mock_config: NightConfig,
) -> None:
    default = RenderSettings.from_config(mock_config, stub_rules)
    assert default.templates == load_templates()
    night = mock_config.night.model_copy(update={"prompt_version": "zh-v2"})
    config = mock_config.model_copy(update={"night": night})
    settings = RenderSettings.from_config(config, stub_rules)
    assert settings.templates is load_templates("zh", "zh-v2")


# =================================================================== the first version


def test_the_first_version_renders_the_system_prompts_of_the_releases_before_it() -> None:
    events = build_night().events()
    for settings in (make_settings(), settings_for("zh-v1")):
        chunks = []
        for persona in (None, *PERSONAS.values()):
            for seat in LLM_SEATS:
                name = None if persona is None else persona.name
                text = render_system(events, seat, settings, persona=persona)
                chunks.append(f"== {seat} {name}\n{text}\n")
        digest = "sha256:" + hashlib.sha256("".join(chunks).encode("utf-8")).hexdigest()
        assert digest == SYSTEM_DIGEST


# ============================================================================ system prompt

PERSONA = Persona("铁算盘", "说话精打细算")

SURPLUS = (
    "你的盈余 = 你拍到的拍品对你的价值之和 − 你付出的全部金币。没花完的预算不计分，也不带到下一晚。"
)
SCORE_CHANGES = [
    (SURPLUS + "赛季主榜按盈余排名。", SURPLUS),
    (
        "秘密任务完成后另得 150 分，记在任务榜上，不计入主榜。",
        "今晚按总分排名，总分 = 盈余 + 任务分。完成秘密任务得 150 分，与 150 金币的盈余等值。",
    ),
]
PERSONA_CHANGE = (
    "【你的人设】铁算盘：说话精打细算。人设只影响说话的语气，目标仍然是盈余。",
    "【你的人设】铁算盘：说话精打细算。人设只影响说话的语气，目标仍然是总分。",
)
PLAN_CHANGE = (
    "开场时你要私下交一份作战计划：每件拍品的重视程度（0 到 3）、每件打算最多花多少、你在频道里打算"
    "表现成什么样。每次喊话时，系统会指定一位对手，请你猜它现在还剩多少预算。计划和猜测都只在终场后"
    "公开给观众。",
    "开场时你要私下交一份作战计划：每件拍品的重视程度（0 到 3）、给每件留多少金币、你在频道里打算表"
    "现成什么样。留给各件的金币从你的预算里分，加起来不超过预算，不争的填 0。全员付费的件没拍到也要"
    "付钱，要争就把这笔钱算进去。每次喊话时，系统会指定一位对手，请你猜它现在还剩多少预算。计划和猜"
    "测都只在终场后公开给观众。",
)


@pytest.mark.parametrize(
    ("version", "changes"),
    [
        ("zh-v1", []),
        ("zh-v2", [*SCORE_CHANGES, PERSONA_CHANGE, PLAN_CHANGE]),
        ("zh-v2-plan", [PLAN_CHANGE]),
        ("zh-v2-score", [*SCORE_CHANGES, PERSONA_CHANGE]),
    ],
)
def test_each_version_changes_exactly_its_lines_of_the_system_prompt(
    events: list[AnyEvent], version: str, changes: list[tuple[str, str]]
) -> None:
    old = render_system(events, 3, settings_for("zh-v1"), persona=PERSONA).split("\n")
    new = render_system(events, 3, settings_for(version), persona=PERSONA).split("\n")
    assert len(new) == len(old)
    assert [(a, b) for a, b in zip(old, new, strict=True) if a != b] == changes


# ===================================================================== what a night lacks


def plan_instruction(events: list[AnyEvent], seat: int, version: str) -> str:
    text = render_observation(events, seat, "plan", settings_for(version))
    return text.split("\n\n")[-1]


def test_a_night_without_all_pay_lots_or_missions_says_neither() -> None:
    events = build_small_night().events()
    for seat in (1, 2):
        system = render_system(events, seat, settings_for("zh-v2"))
        assert ALL_PAY_NOTE not in system
        assert "加起来不超过预算，不争的填 0。每次喊话时" in system
        assert "【怎么算分】\n" + SURPLUS + "\n今晚按盈余排名。\n\n" in system
        assert "总分" not in system and "任务分" not in system
        instruction = plan_instruction(events, seat, "zh-v2")
        assert MISSION_NOTE not in instruction
        assert f"把你的 {100 + 10 * seat} 金币分到想争的件上，合计不超过 {100 + 10 * seat}）" in (
            instruction
        )


def test_a_seat_without_a_mission_is_not_told_to_set_money_aside_for_one() -> None:
    night = build_night()
    for raw in night.raw:
        if raw["type"] == "deal_private" and raw["data"]["seat"] == 3:
            raw["data"]["mission"] = None
    events = night.events()
    assert MISSION_NOTE not in plan_instruction(events, 3, "zh-v2")
    assert MISSION_NOTE in plan_instruction(events, 1, "zh-v2")
    # the night has missions all the same, so the seat is told how the night is ranked
    assert "今晚按总分排名" in render_system(events, 3, settings_for("zh-v2"))


def test_the_plan_instruction_names_the_budget_and_the_mission(events: list[AnyEvent]) -> None:
    head = "【现在要做】阶段 plan：交作战计划：plan_priorities（12 个 0 到 3 的整数，按拍品顺序）、"
    tail = "plan_persona（不超过 60 字）和 thought。"
    old = head + "plan_budget（12 个整数）、" + tail
    new = (
        head
        + "plan_budget（12 个整数，把你的 342 金币分到想争的件上，合计不超过 342"
        + MISSION_NOTE
        + "）、"
        + tail
    )
    assert BUDGETS[3] == 342
    for version in PROMPT_VERSIONS:
        assert plan_instruction(events, 3, version) == (new if version in SPLITS else old)


def test_only_the_plan_context_of_a_split_budget_holds_a_limit(
    events: list[AnyEvent], night: Night
) -> None:
    mark = night.marks["lot6_talk_done"]
    for version in PROMPT_VERSIONS:
        settings = settings_for(version)
        for seat in LLM_SEATS:
            plan = parse_context(events, seat, "plan", settings)
            assert plan.act.plan_limit == (BUDGETS[seat] if version in SPLITS else None)
            for phase in ("talk", "sealed"):
                later = parse_context(events, seat, phase, settings, as_of_seq=mark)
                assert later.act.plan_limit is None


# =========================================================================== the reminder


def planned_night(amounts: list[int], *, priorities: list[int] | None = None) -> Night:
    """The fixture night in which seat 3 planned ``amounts`` (one per lot)."""
    night = build_night()
    for raw in night.raw:
        if raw["type"] == "plan" and raw["data"]["seat"] == 3:
            raw["data"]["budget_plan"] = amounts
            raw["data"]["priorities"] = priorities or [lot % 4 for lot in range(1, 13)]
    return night


def section_of(night: Night, seat: int, phase: Any, mark: str, version: str) -> list[str]:
    """The lines of the memory section of an observation."""
    text = render_observation(
        night.events(), seat, phase, memory_settings(version), as_of_seq=night.marks[mark]
    )
    (block,) = [b for b in text.split("\n\n") if b.startswith(HEAD)]
    return block.split("\n")


def amounts_of(now: int, later: list[int]) -> list[int]:
    """Amounts of a plan for lot 6 in progress: ``now`` for it and ``later`` for lots 7 to 12."""
    return [99] * 5 + [now, *later]


# Seat 3 has paid 40 for the all-pay lot 3 and 160 for the blind box lot 4: 142 of 342 is left.
@pytest.mark.parametrize(
    ("later", "tail"),
    [
        ([10] * 6, "你还剩 142，不动后面的钱，这件最多能出 82。"),
        ([50, 50, 42, 0, 0, 0], "你还剩 142，不动后面的钱，这件最多能出 0。"),
        ([50, 50, 43, 0, 0, 0], "你还剩 142，比后面各件共留的少 1。"),
        ([25] * 6, "你还剩 142，比后面各件共留的少 8。"),
    ],
    ids=["room", "just enough", "short by one", "short"],
)
def test_the_reminder_of_a_split_plan_says_what_the_lot_may_cost(
    later: list[int], tail: str
) -> None:
    night = planned_night(amounts_of(120, later))
    assert BUDGETS[3] - 40 - 160 == 142
    for version in SPLITS:
        lines = section_of(night, 3, "sealed", "lot6_talk_done", version)
        assert lines[1] == (
            f"你的开场计划，第 6 件：重视程度 2（0 到 3），留了 120。后面各件共留了 {sum(later)}。"
            + tail
        )
        assert lines[2] == PLEDGES


def test_the_reminder_is_one_line_instead_of_two_and_only_for_a_split_plan() -> None:
    night = planned_night(amounts_of(120, [10] * 6))
    old = section_of(night, 3, "sealed", "lot6_talk_done", "zh-v1")
    assert old[1] == "你的开场计划，第 6 件：重视程度 2（0 到 3），打算最多花 120。"
    assert old[2] == "计划里本件和之后各件打算最多花的合计：180。"
    assert section_of(night, 3, "sealed", "lot6_talk_done", "zh-v2-score") == old
    new = section_of(night, 3, "sealed", "lot6_talk_done", "zh-v2")
    assert len(new) == len(old) - 1
    assert new[2:] == old[3:]
    assert section_of(night, 3, "sealed", "lot6_talk_done", "zh-v2-plan") == new


def test_the_reminder_of_a_blind_box_counts_like_any_other() -> None:
    night = planned_night([10] * 12)
    assert FORMATS[4] == "blind_box"
    lines = section_of(night, 3, "sealed", "lot4_open", "zh-v2")
    # lot 3 cost seat 3 40 coins, and lots 5 to 12 were given 10 each
    assert lines[1] == (
        "你的开场计划，第 4 件：重视程度 0（0 到 3），留了 10。后面各件共留了 80。"
        "你还剩 302，不动后面的钱，这件最多能出 222。"
    )


def at_the_last_lot(night: Night) -> Night:
    """``night`` with lot 6 and lots 7 to 11 unsold and lot 12 open."""
    seats = [1, 2, 3, 4, 5, 7, 8]

    def open_lot(lot: int) -> None:
        item, tier, fmt = LOTS[lot - 1][1], TIERS[lot], FORMATS[lot]
        data = {"format": fmt, "item": item, "mechanism": f"{fmt}@v1", "tier": tier, "reserve": 0}
        data |= {"active": seats, "sitting_out": [6], "talk_order": seats}
        night.add("lot_open", "public", data, lot=lot)

    def unsold(lot: int) -> None:
        night.add("hammer", "public", {"format": FORMATS[lot], "unsold": True}, lot=lot)

    unsold(6)
    for lot in range(7, 12):
        open_lot(lot)
        unsold(lot)
    open_lot(12)
    night.marks["lot12_open"] = len(night.raw)
    return night


def test_at_the_last_lot_nothing_is_set_aside_for_later_lots() -> None:
    night = at_the_last_lot(planned_night([99] * 11 + [60]))
    lines = section_of(night, 3, "sealed", "lot12_open", "zh-v2")
    assert lines[1] == (
        "你的开场计划，第 12 件：重视程度 0（0 到 3），留了 60。后面各件共留了 0。"
        "你还剩 142，不动后面的钱，这件最多能出 142。"
    )


def test_a_seat_with_no_plan_is_told_so_with_a_split_plan_too() -> None:
    night = build_night()
    night.raw = [
        raw for raw in night.raw if not (raw["type"] == "plan" and raw["data"]["seat"] == 3)
    ]
    for version in PROMPT_VERSIONS:
        lines = section_of(night, 3, "sealed", "lot6_talk_done", version)
        assert lines[1:3] == [NO_PLAN, PLEDGES]
