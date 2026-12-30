"""演練的英文題目：檢查每一句都有來源、和中文題目對得上，產生 site/drill/bank.en.json。

用法：python 01_src/build_english_drills.py（在 build_drills.py 之後執行）

英文寫在 02_data/english/drills.json，選項順序和中文題目一樣。中文題目改過，對應的英文會自動收起來，
那座烽火台在英文介面就先不出題，結果寫在 02_data/english_drills_check.json。
看過新的中文、確認英文還成立後，用 python 01_src/build_english_drills.py --reviewed 更新比對用的指紋。
"""
from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

from pydantic import Field, model_validator

from build_english import CJK, Basis, Source, Strict, mark

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "02_data" / "english" / "drills.json"
REVIEWED = ROOT / "02_data" / "english" / "drills_reviewed.json"
BANK = ROOT / "02_data" / "drill_bank_full.json"  # 含先收起來的題目；網站只出兩邊都有的
OUT = ROOT / "site" / "drill" / "bank.en.json"
CHECK = ROOT / "02_data" / "english_drills_check.json"


class Text(Strict):
    """一句英文和它的來源。basis 空白代表是編寫時的說明，不是官方說法。"""

    text: str = Field(min_length=3)
    basis: list[Basis] = []


class Option(Strict):
    text: str = Field(default="", max_length=100)  # 正確選項不寫，就用烽火台那一句
    breaks: str = Field(default="", max_length=130)
    text_plain: str = ""
    breaks_plain: str = ""
    basis: list[Basis] = []


class Skill(Strict):
    name: str = Field(max_length=16)
    if_: str = Field(alias="if", max_length=120)
    then: str = Field(max_length=200)
    basis: list[Basis] = Field(min_length=1)
    more: Text | None = None


class Move(Strict):
    """動作和烽火台那句不同的題目，自己的「如果…就…」。"""

    if_: str = Field(alias="if", max_length=120)
    then: str = Field(max_length=200)
    basis: list[Basis] = Field(min_length=1)


class Drill(Strict):
    title: str = Field(max_length=50)
    setup: str = Field(max_length=260)
    options: list[Option] = Field(min_length=2, max_length=4)
    sides: list[Text] = []
    agree: list[Text] = []
    move: Move | None = None


class Card(Strict):
    question: str = Field(max_length=120, pattern=r"\?$")
    answer: str = Field(max_length=200)
    basis: list[Basis] = Field(min_length=1)


class English(Strict):
    checked: str = Field(pattern=r"^\d{4}-\d\d-\d\d$")
    sources: dict[str, Source]
    skills: dict[str, Skill]
    drills: dict[str, Drill]
    cards: dict[str, Card]
    homework: dict[str, str]
    held: dict[str, str] = {}  # 編號對原因：查不到依據或審題沒過，英文介面先不出題

    @model_validator(mode="after")
    def linked(self) -> English:
        used = {b.src for b in every_basis(self)}
        if used != set(self.sources):
            raise ValueError(f"來源表對不上：{sorted(used ^ set(self.sources))}")
        ours = self.model_dump(exclude={"sources"})
        if bad := [s for s in strings(ours) if CJK.search(s)]:
            raise ValueError(f"英文句子裡有中文：{bad[0]}")
        return self


def strings(x: Any) -> list[str]:
    """使用者會看到的字，不含來源原句。"""
    if isinstance(x, dict):
        return [s for k, v in x.items() if k not in ("basis", "held") for s in strings(v)]
    return [s for v in x for s in strings(v)] if isinstance(x, list) else [x] if isinstance(x, str) else []


def every_basis(e: English) -> list[Basis]:
    lines = [*e.skills.values(), *(s.more for s in e.skills.values() if s.more), *e.cards.values()]
    lines += [x for d in e.drills.values() for x in (*d.options, *d.sides, *d.agree, *([d.move] if d.move else []))]
    return [b for x in lines for b in x.basis]


def prints(bank: dict[str, Any]) -> dict[str, str]:
    """每個中文項目的指紋。英文要跟著重看的內容都算進去。"""
    out = {s["id"]: mark(s["if"] + s["then"]["quote"]) for s in bank["skills"]}
    for d in bank["drills"]:
        said = [d["setup"], *(f"{o['result']}{o['text']}{o['breaks']}" for o in d["options"]), *d.get("conflict", []), *(r["quote"] for r in d.get("agree", [])), *([d["move"]["if"], d["move"]["then"]["quote"]] if "move" in d else [])]
        out[d["id"]] = mark("\n".join(said))
    out |= {c["id"]: mark(c["question"] + c["answer"]["quote"]) for c in bank["cards"]}
    return out | {f"homework-{k}": mark(v) for k, v in bank["homework"].items()}


def wrong_shape(e: Drill, zh: dict[str, Any]) -> str:
    if len(e.options) != len(zh["options"]):
        return "選項數量和中文不同"
    if ("move" in zh) != bool(e.move):
        return "題目自己的動作和中文對不上"
    if zh["kind"] == "discuss":
        return "" if e.sides and e.agree and all(o.text for o in e.options) else "討論題缺各方說法或沒有分歧的部分"
    for o, z in zip(e.options, zh["options"]):
        if (z["result"] == "right") != (not o.breaks) or (o.breaks and not (o.text and o.basis)):
            return "對錯的選項和中文對不上，或錯誤選項沒有原因、來源"
        if ("text_plain" in z) != bool(o.text_plain and o.breaks_plain):
            return "看地圖的選項要另外寫好附近沒有點時的說法"
    return ""


def build(e: English, bank: dict[str, Any], reviewed: dict[str, str]) -> tuple[dict[str, Any], dict[str, str]]:
    """回傳（給網站的內容，收起來的項目和原因）。"""
    now, held = prints(bank), dict(e.held)
    zh = {d["id"]: d for d in bank["drills"]}
    for key in now:
        table = e.homework if key.startswith("homework-") else e.cards if key.startswith("card-") else e.drills if key in zh else e.skills
        if key.removeprefix("homework-") not in table:
            held.setdefault(key, "還沒有英文")
        elif reviewed.get(key) != now[key]:
            held.setdefault(key, "中文改過，英文還沒重看")
        elif key in zh and (why := wrong_shape(e.drills[key], zh[key])):
            held.setdefault(key, why)
    # 和中文題庫同一個規則：三題缺一題，整座不出；動作相反的兩座一起收
    for s in bank["skills"]:
        if lost := [i for i in (*s["practice"], *s.get("extra", []), s["test"]) if i in held]:
            held.setdefault(s["id"], f"缺 {'、'.join(lost)}")
    for s in bank["skills"]:
        if s.get("opposite") in held:
            held.setdefault(s["id"], f"相反動作的 {s['opposite']} 收起來了")
    skills = [s for s in bank["skills"] if s["id"] not in held]
    keep = {i for s in skills for i in (*s["practice"], *s.get("extra", []), s["test"])} | {d["id"] for d in bank["drills"] if d["kind"] == "discuss" and d["id"] not in held}

    def src(basis: list[Basis]) -> dict[str, list[str]]:
        return {"src": list(dict.fromkeys(b.src for b in basis))} if basis else {}

    def text(x: Text) -> dict[str, Any]:
        return {"text": x.text, **src(x.basis)}

    def option(o: Option) -> dict[str, Any]:
        return {k: v for k, v in o.model_dump(exclude={"basis"}).items() if v} | src(o.basis)

    def drill(d: Drill) -> dict[str, Any]:
        return {"setup": d.setup, "options": [option(o) for o in d.options], **({"sides": [text(x) for x in d.sides], "agree": [text(x) for x in d.agree]} if d.sides else {}),
                **({"move": {"if": d.move.if_, "then": d.move.then, **src(d.move.basis)}} if d.move else {})}

    site = {
        "handbook": bank["handbook"], "checked": e.checked,
        "names": {s["id"]: e.skills[s["id"]].name for s in bank["skills"] if s["id"] in e.skills},
        "skills": {s["id"]: {"if": e.skills[s["id"]].if_, "then": e.skills[s["id"]].then, **src(e.skills[s["id"]].basis), **({"more": text(m)} if (m := e.skills[s["id"]].more) else {})} for s in skills},
        "drills": {i: drill(e.drills[i]) for i in zh if i in keep},
        "cards": {c["id"]: {"question": e.cards[c["id"]].question, "answer": e.cards[c["id"]].answer, **src(e.cards[c["id"]].basis)} for c in bank["cards"] if c["id"] not in held},
        "homework": {k: v for k, v in e.homework.items() if f"homework-{k}" not in held},
    }
    used = {i for x in walk(site) for i in x}
    site["sources"] = {k: [s.label, str(s.url)] for k, s in e.sources.items() if k in used}
    return site, held


def walk(x: Any) -> list[list[str]]:
    if isinstance(x, dict):
        return [y for k, v in x.items() for y in ([v] if k == "src" else walk(v))]
    return [y for v in x for y in walk(v)] if isinstance(x, list) else []


def main() -> None:
    english = English.model_validate_json(SOURCE.read_text(encoding="utf-8"))
    bank = json.loads(BANK.read_text(encoding="utf-8"))
    if "--reviewed" in sys.argv:
        REVIEWED.write_text(json.dumps(prints(bank), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    reviewed = json.loads(REVIEWED.read_text(encoding="utf-8")) if REVIEWED.exists() else {}
    site, held = build(english, bank, reviewed)
    OUT.write_text(json.dumps(site, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    basis = every_basis(english)
    report = {
        "說明": "由 01_src/build_english_drills.py 產生。英文由 AI 編寫，另外的 AI 獨立審過三輪，沒有急救、山域專業的人或英語母語者審過",
        "英文題目": len(site["drills"]), "烽火台": len(site["skills"]), "小卡": len(site["cards"]),
        "來源": len(english.sources), "其中台灣來源": sum(s.taiwan for s in english.sources.values()), "引用原句": len({(b.src, b.quote) for b in basis}),
        "英文介面收起來的": held,
    }
    CHECK.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"演練英文 {report['英文題目']} 題，{report['烽火台']} 座烽火台，{report['小卡']} 張小卡，收起 {len(held)} 項")


if __name__ == "__main__":
    main()
