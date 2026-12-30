"""英文版的內容：每句都有來源、保留的中文和手冊一致、手冊改過就自動收起來。"""
from __future__ import annotations

import copy
import json
import re
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "01_src"))
from build_english import CHECK, HANDBOOK, OUT, REVIEWED, SOURCE, Advice, build  # noqa: E402

CJK = re.compile(r"[\u3400-\u9fff]")


@pytest.fixture(scope="module")
def raw() -> dict:
    return json.loads(SOURCE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def handbook() -> dict:
    return json.loads(HANDBOOK.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def reviewed() -> dict:
    return json.loads(REVIEWED.read_text(encoding="utf-8"))


def every_line(raw: dict) -> list[dict]:
    return [*raw["calls"], *raw["say"], *(x for k in ("first", "topics") for g in raw[k] for x in g["lines"])]


def test_every_english_line_has_a_source_and_a_quote(raw: dict) -> None:
    Advice.model_validate(raw)
    for x in every_line(raw):
        assert x.get("zh") or x.get("differs") or x["basis"], x
        for b in x.get("basis", []):
            assert raw["sources"][b["src"]]["url"].startswith("https://") and b["quote"].strip()


@pytest.mark.parametrize("bad", [{"en": "Do this."}, {"en": "喝水。", "basis": [{"src": "aha", "quote": "abc"}]}, {"en": "a", "zh": "b"}, {}])
def test_lines_without_a_basis_are_rejected(raw: dict, bad: dict) -> None:
    broken = copy.deepcopy(raw)
    broken["topics"][0]["lines"].append(bad)
    with pytest.raises(ValidationError):
        Advice.model_validate(broken)


def test_site_file_is_up_to_date(raw: dict, handbook: dict, reviewed: dict) -> None:
    site, _, held = build(Advice.model_validate(raw), handbook, reviewed)
    assert json.loads(OUT.read_text(encoding="utf-8")) == json.loads(json.dumps(site))
    assert json.loads(CHECK.read_text(encoding="utf-8"))["收起來的條目"] == held


def test_changed_handbook_hides_the_english(raw: dict, handbook: dict, reviewed: dict) -> None:
    changed = copy.deepcopy(handbook)
    row = next(r for r in changed["scenarios"]["mountain"]["first"] if r[0] == "蛇咬")
    row[1] += "。新的一句"
    chapter = next(c for c in changed["chapters"] if c["title"] == "失溫")
    next(s for s in chapter["sections"] if s["title"] == "不要做")["html"] += "<p>新的一句</p>"
    site, _, held = build(Advice.model_validate(raw), changed, reviewed)
    assert "蛇咬" not in site["first"] and "迷路" in site["first"]
    assert "hypothermia" not in {t["id"] for t in site["topics"]}
    assert site["first"]["發抖、口齒不清、走不穩"]["topic"] is None
    assert len(held) == 2, held


def test_sources_differing_are_not_decided_for_the_reader(raw: dict) -> None:
    """手冊列為「來源互相矛盾」的急救主題，英文要說來源不同，不能只給一種說法。"""
    said = {x["differs"] for x in every_line(raw) if x.get("differs")}
    assert {"蛇咬包紮", "止血帶什麼時候用", "溺水 CPR 先吹氣或先按壓", "水母用醋", "海邊先躲還是先跑", "往外跑還是就地躲"} <= said


def test_every_township_has_an_official_english_name() -> None:
    towns = json.loads((ROOT / "site" / "data" / "towns-10t.json").read_text(encoding="utf-8"))["objects"]["towns"]["geometries"]
    for t in towns:
        p = t["properties"]
        assert p["TOWNENG"] and p["COUNTYENG"] and not CJK.search(p["TOWNENG"] + p["COUNTYENG"]), p


def test_no_claim_about_english_service_on_119() -> None:
    """查不到 119 有英語服務的官方說法，不能寫有，也不能寫沒有。"""
    text = " ".join(p.read_text(encoding="utf-8") for p in [OUT, ROOT / "site/js/en.js", ROOT / "site/js/english.js"])
    assert not re.search(r"119[^.]{0,60}(speak|answer|service|available)s? (in )?English|English[- ]speaking", text, re.I)


@pytest.mark.parametrize("name", ["pages.yml", "update-data.yml"])
def test_workflows_build_english_before_the_offline_list(name: str) -> None:
    text = (ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8")
    assert text.index("build_handbook.py") < text.index("build_english.py") < text.index("build_drills.py") < text.index("build_english_drills.py") < text.index("build_sw.py")


def test_gas_drifting_towards_you_is_covered_everywhere(handbook: dict) -> None:
    """往上風處離開只適用於煙不在迎面方向。速查、內文和英文都要寫迎面來時怎麼辦。"""
    row = next(act for when, act in handbook["scenarios"]["war"]["first"] if when == "化學物質")
    body = next(s["html"] for c in handbook["chapters"] for s in c["sections"] if s["title"] == "化學與核災害")
    for text in (row, body):
        assert "煙或氣味朝你飄來時，不要迎著走。" in text and "進不去就往側邊離開" in text
    english = " ".join(x["en"] for x in json.loads(OUT.read_text(encoding="utf-8"))["first"]["化學物質"]["lines"])
    assert "don't walk into it" in english and "move sideways" in english
