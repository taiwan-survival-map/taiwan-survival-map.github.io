"""演練英文題目的資料：每句有來源、和中文題目對得上，中文改過英文就收起來。"""
from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "01_src"))
from build_english import CJK  # noqa: E402
from build_english_drills import BANK, OUT, REVIEWED, SOURCE, English, build, every_basis, prints  # noqa: E402

RAW = json.loads(SOURCE.read_text(encoding="utf-8"))
ZH = json.loads(BANK.read_text(encoding="utf-8"))
SEEN = json.loads(REVIEWED.read_text(encoding="utf-8"))


def english(change=None) -> English:
    raw = copy.deepcopy(RAW)
    if change:
        change(raw)
    return English.model_validate(raw)


def test_site_file_is_current() -> None:
    assert json.loads(OUT.read_text(encoding="utf-8")) == build(english(), ZH, SEEN)[0]


def test_every_claim_has_a_source_and_ours_is_marked() -> None:
    e = english()
    ours = [x.text for d in e.drills.values() for x in (*d.sides, *d.agree) if not x.basis]
    # 沒有附來源的只能是在講手冊怎麼選
    assert all("handbook" in x or "Ask 119" in x for x in ours), ours
    for key, d in e.drills.items():
        assert all(o.basis for o in d.options if o.breaks), key
    assert all(str(s.url).startswith("https://") for s in e.sources.values())
    assert all(len(b.quote) >= 5 for b in every_basis(e))


def test_chinese_sources_are_labelled() -> None:
    quotes = {b.src for b in every_basis(english()) if CJK.search(b.quote)}
    assert all("(in Chinese)" in RAW["sources"][s]["label"] for s in quotes), quotes


def test_right_choice_has_no_reason_and_order_matches() -> None:
    site, held = build(english(), ZH, SEEN)
    for d in ZH["drills"]:
        if d["id"] in site["drills"] and d["kind"] == "choose":
            for z, o in zip(d["options"], site["drills"][d["id"]]["options"]):
                assert (z["result"] == "right") == ("breaks" not in o), d["id"]


@pytest.mark.parametrize("field", ["setup", "quote", "breaks"])
def test_chinese_change_hides_the_beacon(field: str) -> None:
    bank = copy.deepcopy(ZH)
    d = next(d for d in bank["drills"] if d["id"] == "coast-02")
    if field == "setup":
        d["setup"] += "改"
    elif field == "breaks":
        next(o for o in d["options"] if o["result"] != "right")["breaks"] += "改"
    else:
        next(s for s in bank["skills"] if s["id"] == "coast-rip")["then"]["quote"] += "改"
    site, held = build(english(), bank, SEEN)
    assert "coast-rip" in held and "coast-rip" not in site["skills"]
    assert not {"coast-02", "coast-21", "coast-22"} & set(site["drills"])
    assert "coast-tsunami" in site["skills"]


def test_opposite_beacons_go_together() -> None:
    site, held = build(english(lambda r: r["held"].update({"war-02": "審題沒過"})), ZH, SEEN)
    assert {"war-gas", "war-alarm"} <= set(held) and not {"war-01", "war-02", "war-21", "war-23"} & set(site["drills"])
    assert "war-gas" in site["names"]  # 名稱留著，畫面才說得出哪幾座不出


def test_missing_english_or_wrong_shape_is_held() -> None:
    assert build(english(lambda r: r["cards"].pop("card-02") and r["sources"].pop("forest-sign")), ZH, SEEN)[1] == {"card-02": "還沒有英文"}
    assert "coast-02" in build(english(lambda r: r["drills"]["coast-02"]["options"].reverse()), ZH, SEEN)[1]
    assert "war-03" in build(english(lambda r: r["drills"]["war-03"].update(options=r["drills"]["war-03"]["options"][:2])), ZH, SEEN)[1]


def test_no_chinese_or_unused_source_allowed() -> None:
    with pytest.raises(ValueError, match="中文"):
        english(lambda r: r["drills"]["coast-02"].update(setup="假設 you swim"))
    with pytest.raises(ValueError, match="來源表"):
        english(lambda r: r["sources"].update(extra={"label": "Extra", "name": "Extra source", "url": "https://example.org/", "taiwan": False}))


def test_nothing_that_reads_as_a_real_alert() -> None:
    text = OUT.read_text(encoding="utf-8").lower()
    assert not [w for w in ("this is not a drill", "missile", "evacuate immediately", "take shelter immediately") if w in text]


def test_fingerprints_cover_every_item() -> None:
    assert set(prints(ZH)) == set(SEEN)
