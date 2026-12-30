"""烽火台和小卡：引文對得上手冊、三題缺一整座收起來、手冊改了只影響用到的。"""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path
from typing import Any, Callable

import pytest
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "01_src"))
import build_drills  # noqa: E402
import build_handbook  # noqa: E402
from drill_models import DrillFile  # noqa: E402

MD = (ROOT / "02_data" / "snapshot" / "handbook.md").read_text(encoding="utf-8")
SHIPPED = build_drills.load()  # 網站真正用的，可能有先收起來的題目
SOURCE = SHIPPED.model_copy(update={"held": {}})  # 完整題庫，用來測規則
RAW: dict[str, Any] = json.loads(build_drills.SRC.read_text(encoding="utf-8"))


def test_memory_refs_match_handbook() -> None:
    bank, report = build_drills.build(MD, SOURCE)
    sections = build_drills.split_sections(MD)
    refs = [s["then"] for s in bank["skills"]] + [c["answer"] for c in bank["cards"]]
    for r in refs:
        assert r["cited"] and build_drills.plain(r["quote"]) in build_drills.plain(sections[(r["chapter"], r["section"])])
    assert len(bank["skills"]) == 11 and len(bank["cards"]) == 12
    assert report["收起來的烽火台"] == {} and report["下架的小卡"] == {}
    ids = {d["id"] for d in bank["drills"]}
    for s in bank["skills"]:
        assert len(s["practice"]) == 2 and {*s["practice"], s["test"]} <= ids
    bank = build_drills.build(MD, SHIPPED)[0]  # 報告寫網站真正有的數量
    out = {"說明": "由 tests/test_memory.py 產生", "手冊版本": bank["handbook"], "烽火台": len(bank["skills"]), "練習題": sum(len(s["practice"]) for s in bank["skills"]),
           "重測題": len(bank["skills"]), "小卡": len(bank["cards"]), "逐字對過的烽火台和小卡引文": len(bank["skills"]) + len(bank["cards"])}
    (ROOT / "02_data" / "memory_check.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def test_memory_refs_every_scored_question_has_one_right_answer_from_the_skill() -> None:
    bank, _ = build_drills.build(MD, SOURCE)
    by = {d["id"]: d for d in bank["drills"]}
    for s in bank["skills"]:
        for i in (*s["practice"], s["test"]):
            right = [o for o in by[i]["options"] if o["result"] == "right"]
            assert len(right) == 1 and right[0]["ref"]["quote"] in s["then"]["quote"]
            assert all(o["breaks"] for o in by[i]["options"] if o["result"] != "right")


@pytest.mark.parametrize("change", [
    lambda t: t["skills"][1].update(practice=["war-01"]),
    lambda t: t["skills"][1].update(test="war-11"),
    lambda t: t["skills"][1].update(opposite=None),
    lambda t: t["skills"][7].update(practice=["river-01", "river-21"]),
    lambda t: t["cards"][0].update(question="沒有問號"),
    lambda t: t["cards"][0].update(rare=True),
])
def test_memory_refs_reject_malformed_skills(change: Callable[[dict[str, Any]], Any]) -> None:
    t = copy.deepcopy(RAW)
    change(t)
    with pytest.raises(ValidationError):
        DrillFile.model_validate(t)


def test_memory_stale_question_puts_the_whole_beacon_away() -> None:
    changed = MD.replace("立刻離水，往兩側高處走", "馬上離開水面，往高處走")
    bank, report = build_drills.build(changed, SOURCE)
    assert set(report["收起來的烽火台"]) == {"river-rise"} and len(bank["skills"]) == 10 and len(bank["cards"]) == 12
    build_handbook.build(changed)


def test_memory_stale_wrong_option_quote_also_counts() -> None:
    """錯的選項引用的句子不見了，那一題也不能用；同一座的另外兩題跟著收。"""
    _, report = build_drills.build(MD.replace("沒收到不代表安全", "沒收到也要小心"), SOURCE)
    assert set(report["收起來的烽火台"]) == {"river-rise"} and "river-12" in report["下架"]


def test_memory_stale_card_drops_alone() -> None:
    bank, report = build_drills.build(MD.replace("一長聲 90 秒", "一長聲"), SOURCE)
    assert set(report["下架的小卡"]) == {"card-09"} and len(bank["cards"]) == 11 and len(bank["skills"]) == 11
