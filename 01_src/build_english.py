"""英文版的做法：檢查每一句都有來源，和中文手冊對得上，產生 site/data/en.json。

用法：python 01_src/build_english.py（在 build_handbook.py 之後執行）

中文手冊改過的條目，英文會自動收起來，畫面改顯示中文，結果寫在 02_data/english_check.json。
看過新的中文、確認英文還成立後，用 python 01_src/build_english.py --reviewed 更新比對用的指紋。
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, model_validator

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "02_data" / "english" / "advice.json"
REVIEWED = ROOT / "02_data" / "english" / "reviewed.json"
HANDBOOK = ROOT / "site" / "data" / "handbook.json"
OUT = ROOT / "site" / "data" / "en.json"
CHECK = ROOT / "02_data" / "english_check.json"
CJK = re.compile(r"[\u3400-\u9fff]")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Source(Strict):
    label: str = Field(min_length=2, max_length=40)
    name: str = Field(min_length=5)
    url: HttpUrl
    taiwan: bool


class Basis(Strict):
    src: str
    quote: str = Field(min_length=3)


class Line(Strict):
    """一句話。en 要有來源原句；zh 是查不到英文依據、照手冊保留的中文；differs 是來源說法不同，指到手冊「來源互相矛盾」或「地震的官方說法不同」的主題。"""

    en: str = ""
    zh: str = ""
    differs: str = ""
    basis: list[Basis] = []

    @model_validator(mode="after")
    def one_kind(self) -> Line:
        if bool(self.en) == bool(self.zh):
            raise ValueError("en 和 zh 只能有一個")
        if self.en and CJK.search(self.en):
            raise ValueError(f"英文句子裡有中文：{self.en}")
        if self.en and not self.basis and not self.differs:
            raise ValueError(f"沒有來源：{self.en}")
        return self


class First(Strict):
    when: str
    title: str
    topic: str | None
    lines: list[Line] = Field(min_length=1)


class Topic(Strict):
    id: str = Field(pattern=r"^[a-z]+$")
    title: str
    section: str
    also: list[str] = []  # 同一主題也用到的其他節，改了也要重看
    scenarios: list[str]
    lines: list[Line] = Field(min_length=1)


class Advice(Strict):
    checked: str = Field(pattern=r"^\d{4}-\d\d-\d\d$")
    sources: dict[str, Source]
    calls: list[Line]
    say: list[Line]
    first: list[First]
    topics: list[Topic]

    @model_validator(mode="after")
    def linked(self) -> Advice:
        lines = [*self.calls, *self.say, *(x for f in self.first for x in f.lines), *(x for t in self.topics for x in t.lines)]
        used = {b.src for x in lines for b in x.basis}
        if used != set(self.sources):
            raise ValueError(f"來源表對不上：{used ^ set(self.sources)}")
        ids = {t.id for t in self.topics}
        if missing := {f.topic for f in self.first if f.topic} - ids:
            raise ValueError(f"沒有這個主題：{missing}")
        return self


def plain(html: str) -> str:
    return re.sub(r"\s+", "", re.sub(r"<[^>]+>", "", html))


def mark(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:12]


def build(advice: Advice, handbook: dict, reviewed: dict[str, str]) -> tuple[dict, dict[str, str], list[str]]:
    """回傳（給網站的內容, 現在的指紋, 收起來的條目）。"""
    acts = {when: act for s in handbook["scenarios"].values() for when, act in s["first"]}
    sections = {f"{c['title']}/{s['title']}": plain(s["html"]) for c in handbook["chapters"] for s in c["sections"]}
    debate = next((plain(c["html"]) for c in handbook["chapters"] if c["title"] == "來源互相矛盾"), "") + sections.get("地震/地震的官方說法不同", "")
    bodies = {t.section: "".join(sections.get(k, "") for k in [t.section, *t.also]) if t.section in sections else "" for t in advice.topics}
    now = {f.when: mark(acts[f.when]) for f in advice.first if f.when in acts} | {k: mark(v) for k, v in bodies.items() if v}

    def fits(key: str, body: str, lines: list[Line]) -> str:
        if not body:
            return "手冊沒有這一條"
        if reviewed.get(key) != now[key]:
            return "手冊改過，英文還沒重看"
        if any(x.zh and re.sub(r"\s+", "", x.zh) not in body for x in lines):
            return "保留的中文和手冊不一樣"
        return "" if all(plain(x.differs) in debate for x in lines) else "手冊沒有這個分歧主題"

    held = [f"{f.when}：{why}" for f in advice.first if (why := fits(f.when, acts.get(f.when, ""), f.lines))]
    held += [f"{t.section}：{why}" for t in advice.topics if (why := fits(t.section, bodies[t.section], t.lines))]
    off = {h.rsplit("：", 1)[0] for h in held}

    def line(x: Line) -> dict:
        return {"zh": x.zh} if x.zh else {"en": x.en, "src": list(dict.fromkeys(b.src for b in x.basis)), **({"differs": 1} if x.differs else {})}

    topics = [t for t in advice.topics if t.section not in off]
    ids = {t.id for t in topics}
    site = {
        "checked": advice.checked,
        "sources": {k: [s.label, str(s.url)] for k, s in advice.sources.items()},
        "calls": [line(x) for x in advice.calls],
        "say": [line(x) for x in advice.say],
        "first": {f.when: {"title": f.title, "topic": f.topic if f.topic in ids else None, "lines": [line(x) for x in f.lines]} for f in advice.first if f.when not in off},
        "topics": [{"id": t.id, "title": t.title, "section": t.section, "scenarios": t.scenarios, "lines": [line(x) for x in t.lines]} for t in topics],
    }
    return site, now, held


def main() -> None:
    advice = Advice.model_validate_json(SOURCE.read_text(encoding="utf-8"))
    handbook = json.loads(HANDBOOK.read_text(encoding="utf-8"))
    reviewed = json.loads(REVIEWED.read_text(encoding="utf-8")) if REVIEWED.exists() else {}
    if "--reviewed" in sys.argv:
        reviewed = build(advice, handbook, {})[1]
        REVIEWED.write_text(json.dumps(reviewed, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    site, _, held = build(advice, handbook, reviewed)
    OUT.write_text(json.dumps(site, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    lines = [(f.when, x) for f in advice.first for x in f.lines] + [(t.section, x) for t in advice.topics for x in t.lines]
    taiwan = {k for k, s in advice.sources.items() if s.taiwan}
    whens = {when for s in handbook["scenarios"].values() for when, _ in s["first"]}
    report = {
        "說明": "由 01_src/build_english.py 產生",
        "英文句子": sum(1 for _, x in lines if x.en),
        "有台灣官方來源的英文句子": sum(1 for _, x in lines if any(b.src in taiwan for b in x.basis)),
        "保留中文的句子": [f"{k}：{x.zh}" for k, x in lines if x.zh],
        "來源說法不同": [f"{k}：{x.differs}" for k, x in lines if x.differs],
        "還沒有英文的第一個動作": sorted(whens - {f.when for f in advice.first}),
        "收起來的條目": held,
    }
    CHECK.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"英文 {report['英文句子']} 句，台灣官方來源 {report['有台灣官方來源的英文句子']} 句，保留中文 {len(report['保留中文的句子'])} 句，收起 {len(held)} 條")


if __name__ == "__main__":
    main()
