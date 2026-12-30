"""演練題目：引文對得上手冊、官方分歧不計分、手冊改了會自動下架。"""
from __future__ import annotations

import copy
import json
import re
import sys
from pathlib import Path
from typing import Any, Callable

import pytest
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "01_src"))
import build_drills  # noqa: E402
import build_handbook  # noqa: E402
from drill_models import Drill, DrillFile  # noqa: E402

MD = (ROOT / "02_data" / "snapshot" / "handbook.md").read_text(encoding="utf-8")
SHIPPED = build_drills.load()  # 網站真正用的，可能有先收起來的題目
SOURCE = SHIPPED.model_copy(update={"held": {}})  # 完整題庫，用來測規則
RAW: dict[str, dict[str, Any]] = {d["id"]: d for d in json.loads(build_drills.SRC.read_text(encoding="utf-8"))["drills"]}


def test_drill_refs_match_handbook() -> None:
    bank, report = build_drills.build(MD, SOURCE)
    assert report["下架"] == {} and report["沒歸類的分歧主題"] == []
    shipped, shipped_report = build_drills.build(MD, SHIPPED)
    assert json.loads(build_drills.OUT.read_text(encoding="utf-8")) == shipped, "題庫不是最新的，重跑 build_drills.py"
    assert json.loads(build_drills.REPORT.read_text(encoding="utf-8")) == shipped_report
    assert json.loads(build_drills.FULL.read_text(encoding="utf-8")) == bank
    assert bank["handbook"] == json.loads((ROOT / "site/data/handbook.json").read_text(encoding="utf-8"))["version"]
    text = build_drills.plain(MD)
    for d in bank["drills"]:
        for o in d["options"]:
            assert build_drills.plain(o["ref"]["quote"]) in text
            if o["result"] == "right":  # 正確答案就是手冊原句，而且有附來源
                assert o["text"] == o["ref"]["quote"] and o["ref"]["cited"]
        assert d["sources"] and all(f"]({s['url']})" in MD for s in d["sources"])
    kinds = [(d["scenario"], d["kind"]) for d in bank["drills"]]
    assert all(kinds.count((s, "choose")) == 6 for s in ("mountain", "river", "coast")) and kinds.count(("war", "choose")) == 7 and kinds.count(("quake", "choose")) == 9 and len(kinds) == 38


def test_drill_held_questions_never_reach_the_site() -> None:
    """收起來的題目，同一座和動作相反的一座都不出，其他的照常。"""
    bank, report = build_drills.build(MD, SHIPPED)
    ids, names = {d["id"] for d in bank["drills"]}, {s["id"] for s in bank["skills"]}
    assert not set(SHIPPED.held) & ids and not bank["closed"]
    if SHIPPED.held:
        away = {i for s in SOURCE.skills if s.id in report["收起來的烽火台"] for i in (*s.practice, *s.extra, s.test)}
        assert set(SHIPPED.held) <= away and not away & ids and len(ids) == 38 - len(away)
        assert bank["paused"] == [s.name for s in SOURCE.skills if s.id not in names]
    raw = json.loads(build_drills.SRC.read_text(encoding="utf-8"))
    with pytest.raises(ValidationError):
        DrillFile.model_validate({**raw, "held": {"war-99": "沒有這一題"}})


def broken(id: str, change: Callable[[dict[str, Any]], Any]) -> dict[str, Any]:
    d = copy.deepcopy(RAW[id])
    change(d)
    return d


@pytest.mark.parametrize("id,change", [
    ("river-01", lambda d: d.update(conflicts=["蛇咬包紮"])),
    ("river-01", lambda d: d.update(basis="editorial")),
    ("river-01", lambda d: d["options"][0].update(text="自己寫的答案")),
    ("river-01", lambda d: d["options"][1].update(breaks="")),
    ("river-01", lambda d: d["options"][1].update(result="right", text=None)),
    ("river-01", lambda d: d.update(setup="溪水變濁了")),
    ("mountain-03", lambda d: d["options"][0].update(result="right", text=None)),
    ("mountain-03", lambda d: d.update(kind="choose")),
    ("mountain-03", lambda d: d.update(conflicts=[])),
    ("war-01", lambda d: d["options"][1].update(text_plain="")),
    ("quake-01", lambda d: d.update(conflicts=["往外跑還是就地躲"])),
    ("quake-03", lambda d: d.update(kind="choose")),
])
def test_drill_conflicts_cannot_be_scored(id: str, change: Callable[[dict[str, Any]], Any]) -> None:
    Drill.model_validate(RAW[id])
    with pytest.raises(ValidationError):
        Drill.model_validate(broken(id, change))


def test_drill_stale_quote_drops_only_that_drill() -> None:
    old = "立刻離水，往兩側高處走"
    assert MD.count(old) == 1
    changed = MD.replace(old, "馬上離開水面，往高處走")
    bank, report = build_drills.build(changed, SOURCE)
    assert list(report["下架"]) == ["river-01", "river-11", "river-12"] and len(bank["drills"]) == 35 and not bank["closed"]
    build_handbook.build(changed)  # 手冊本身照常建置
    assert bank["handbook"] != build_handbook.version(MD)


def test_drill_stale_pair_goes_together() -> None:
    """空襲往地下躲、毒氣不能往地下躲。只剩一題會教錯，所以兩題一起下架。"""
    _, report = build_drills.build(MD.replace("毒氣可能比空氣重", "部分毒氣比空氣重"), SOURCE)
    assert {"war-01", "war-02"} <= set(report["下架"])
    assert set(report["收起來的烽火台"]) == {"war-alarm", "war-gas"}


def test_drill_stale_when_source_link_or_citation_is_removed() -> None:
    url = "https://wrb1.tainan.gov.tw/News_Content.aspx?n=5272&s=22285"
    _, report = build_drills.build(MD.replace(f"（[臺南市水利局]({url})）", ""), SOURCE)
    assert {"river-01", "river-02"} <= set(report["下架"]) and all(i.startswith("river") for i in report["下架"])
    assert any("沒有附來源" in x for x in report["下架"]["river-01"])


def test_drill_unclassified_conflict_closes_everything() -> None:
    row = "| 蛇咬包紮 |"
    assert MD.count(row) == 1
    bank, report = build_drills.build(MD.replace(row, f"| 新的分歧 | 兩個官方說法不同。 |\n{row}"), SOURCE)
    assert bank["closed"] and bank["drills"] == [] and report["沒歸類的分歧主題"] == ["新的分歧"]


def test_drill_new_quake_conflict_also_closes_everything() -> None:
    row = "| 先開門 |"
    assert MD.count(row) == 1
    bank, report = build_drills.build(MD.replace(row, f"| 新的地震分歧 | 兩個官方說法不同。 |\n{row}"), SOURCE)
    assert bank["closed"] and report["沒歸類的分歧主題"] == ["新的地震分歧"]


def test_scored_quake_questions_stay_away_from_the_six_disputed_topics() -> None:
    """官方說法不同的六處：往外跑、開門、關火、騎樓、停車後、海邊。計分題的題目和選項都不能碰，只能在討論題出現。"""
    topics = {build_drills.plain_title(r[0]) for r in build_handbook.table_rows(build_drills.split_sections(MD)[("地震", "地震的官方說法不同")])}
    assert len(topics) == 6 and topics <= set(SOURCE.known_conflicts)
    scored = [d for d in SOURCE.drills if d.scenario == "quake" and d.kind == "choose"]
    for d in scored:
        words = d.setup + "".join(o.text or o.ref.quote for o in d.options)
        assert not re.search("往外跑|跑出去|室外|戶外|開門|打開門|關火|關瓦斯|騎樓|開車|車內|海", words), d.id
        # 人在一樓時官方說法不同，所以搖晃中的題目都寫明在高樓層，或人在床上
        assert re.search("[五六七八九十]二?樓|床上", d.setup) or "剛停" in d.setup, d.id
    talk = [t for d in SOURCE.drills if d.scenario == "quake" and d.kind == "discuss" for t in d.conflicts]
    assert set(talk) <= topics


def test_drill_text_cannot_pass_as_a_real_alert() -> None:
    files = [build_drills.SRC, *(ROOT / "site" / "drill").iterdir()]
    for f in files:
        text = f.read_text(encoding="utf-8")
        assert not [b for b in build_drills.BANNED if b in text], f
        assert not re.search(r"tel:|new Audio|<audio|vibrate|Notification|speechSynthesis|geolocation|sessionStorage", text), f
        assert f.name == "progress.js" or "localStorage" not in text, f  # 只有進度檔可以碰手機的儲存空間


def test_drill_ids_and_pairs_are_checked() -> None:
    raw = json.loads(build_drills.SRC.read_text(encoding="utf-8"))
    raw["drills"][0]["pair_with"] = None
    with pytest.raises(ValidationError):
        DrillFile.model_validate(raw)


def test_gas_wind_and_answer_agree() -> None:
    """煙往外飄才往上風處走；煙朝人飄來就進建築。每題都要寫明風向，人也要在外面。"""
    gas = next(s for s in SOURCE.skills if s.id == "war-gas")
    by = {d.id: d for d in SOURCE.drills}
    toward = []
    for i in (*gas.practice, *gas.extra, gas.test):
        d, right = by[i], next(o.ref.quote for o in by[i].options if o.result == "right")
        away, facing = "風從你背後吹" in d.setup, "風迎面吹來，煙正朝你飄" in d.setup
        assert away != facing and re.search("街上|出口外|走出地下", d.setup), i
        assert ("往上風處" in right) == away and ("進最近的建築" in right) == facing and bool(d.move) == facing, i
        toward += [i] if facing else []
    assert toward == ["war-23"]


def test_drill_own_move_is_checked_like_an_answer() -> None:
    bank, _ = build_drills.build(MD, SOURCE)
    d = next(d for d in bank["drills"] if d["id"] == "war-23")
    assert d["move"]["then"]["cited"] and next(o for o in d["options"] if o["result"] == "right")["text"] in d["move"]["then"]["quote"]
    old = "進不去就往側邊離開（"
    assert MD.count(old) == 1  # 一頁速查那句後面沒有括號
    _, report = build_drills.build(MD.replace(old, "進不去就往旁邊走（"), SOURCE)
    assert {"war-23", "war-02"} <= {*report["下架"], *(i for s in SOURCE.skills if s.id in report["收起來的烽火台"] for i in (*s.practice, *s.extra, s.test))}
    raw = json.loads(build_drills.SRC.read_text(encoding="utf-8"))
    next(x for x in raw["drills"] if x["id"] == "war-23").pop("move")  # 沒寫自己的動作，答案就和烽火台不一致
    with pytest.raises(ValidationError):
        DrillFile.model_validate(raw)
