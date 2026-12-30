"""把演練題目對照手冊原文，產生 site/drill/bank.json。

手冊改了、對不上的題目會自動下架，不會擋住手冊更正上線。哪題下架、為什麼，寫在 02_data/drill_check.json。
用法：python 01_src/build_drills.py（要在 build_handbook.py 之後、build_sw.py 之前）
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from build_handbook import table_rows, version
from drill_models import Drill, DrillFile, Ref

ROOT = Path(__file__).resolve().parents[1]
HANDBOOK = ROOT / "02_data" / "snapshot" / "handbook.md"
SRC = ROOT / "02_data" / "drills.json"
OUT = ROOT / "site" / "drill" / "bank.json"
FULL = ROOT / "02_data" / "drill_bank_full.json"  # 沒有收題目的完整版，只給測試用，不會放上網站
REPORT = ROOT / "02_data" / "drill_check.json"
# 手冊列出官方說法不同的兩張表。這些主題都不能出計分題
CONFLICTS = (("來源互相矛盾", ""), ("地震", "地震的官方說法不同"))
# 截圖單獨看會像真警報的句子，題目和畫面都不能用
BANNED = ("這不是演習", "這不是演練", "飛彈來襲", "飛彈警報", "國家級警報", "災防告警", "請立即避難", "立即疏散")
LINK = re.compile(r"\[([^\]]+)\]\((https?://[^)\s]+)\)")


def plain(text: str) -> str:
    """去掉連結、粗體和空白，只比對文字。"""
    return re.sub(r"\s+", "", LINK.sub(r"\1", text).replace("**", ""))


def split_sections(md: str) -> dict[tuple[str, str], str]:
    found: dict[tuple[str, str], str] = {}
    for block in re.split(r"^## ", md, flags=re.M)[1:]:
        chapter, _, body = block.partition("\n")
        head, *subs = re.split(r"^### ", body, flags=re.M)
        found[(chapter.strip(), "")] = head
        for sub in subs:
            name, _, content = sub.partition("\n")
            found[(chapter.strip(), name.strip())] = content
    return found


def cited(section: str, quote: str) -> bool:
    """這句話後面有沒有附來源，或該節開頭寫明「以下依」哪個來源。"""
    want = plain(quote)
    for line in section.splitlines():
        if want in plain(line):
            # 逐字往後找，引文結束以後還有沒有連結
            for m in LINK.finditer(line):
                if want in plain(line[: m.start()]):
                    return True
    lead = section.strip().split("\n\n", 1)[0]
    return bool(re.search(r"(以下|做法).{0,12}依", lead) and LINK.search(lead))


def problems(drill: Drill, sections: dict[tuple[str, str], str], topics: list[str], links: dict[str, str]) -> list[str]:
    out: list[str] = []

    def find(ref: Ref) -> bool:
        where = f"{ref.chapter}{' > ' + ref.section if ref.section else ''}"
        text = sections.get((ref.chapter, ref.section))
        if text is None:
            out.append(f"手冊沒有這一節：{where}")
        elif plain(ref.quote) not in plain(text):
            out.append(f"「{where}」找不到這句：{ref.quote}")
        else:
            return True
        return False

    for option in drill.options:
        if find(option.ref) and option.result == "right" and not cited(sections[(option.ref.chapter, option.ref.section)], option.ref.quote):
            out.append(f"正確答案沒有附來源：{option.ref.quote}")
    for ref in drill.agree:
        find(ref)
    if drill.move and find(drill.move.then) and not cited(sections[(drill.move.then.chapter, drill.move.then.section)], drill.move.then.quote):
        out.append(f"這個動作沒有附來源：{drill.move.then.quote}")
    out += [f"手冊沒有這個來源連結：{u}" for u in map(str, drill.source_urls) if u not in links]
    out += [f"手冊已經沒有這個分歧主題：{t}" for t in drill.conflicts if t not in topics]
    return out


def build(md: str, source: DrillFile) -> tuple[dict[str, Any], dict[str, Any]]:
    """回傳（題庫，檢查報告）。"""
    sections = split_sections(md)
    rows = [r for key in CONFLICTS for r in table_rows(sections.get(key, ""))]
    topics = [plain_title(r[0]) for r in rows]
    table = {plain_title(r[0]): r[1] for r in rows}
    links = {u: label for label, u in reversed(LINK.findall(md))}
    new = [t for t in topics if t not in source.known_conflicts]
    dropped = {d.id: p for d in source.drills if (p := problems(d, sections, topics, links))}
    for i, why in source.held.items():
        dropped.setdefault(i, []).append(f"先收起來：{why}")
    for d in source.drills:  # 答案相反的兩題要一起練，少一題就都不出
        if d.pair_with in dropped and d.id not in dropped:
            dropped[d.id] = [f"配對的 {d.pair_with} 下架了"]

    def ref(r: Ref) -> dict[str, Any]:
        return {"chapter": r.chapter, "section": r.section, "quote": r.quote, "cited": cited(sections[(r.chapter, r.section)], r.quote)}

    def pack(d: Drill) -> dict[str, Any]:
        options = [{"text": o.text or o.ref.quote, "result": o.result, "breaks": o.breaks, "ref": ref(o.ref),
                    **({"text_plain": o.text_plain, "breaks_plain": o.breaks_plain} if o.text_plain else {})} for o in d.options]
        return {"id": d.id, "scenario": d.scenario, "kind": d.kind, "level": d.level, "title": d.title, "setup": d.setup, "options": options,
                "sources": [{"label": links[str(u)], "url": str(u)} for u in d.source_urls],
                **({"conflict": [LINK.sub(r"\1", table[t]) for t in d.conflicts], "agree": [ref(r) for r in d.agree]} if d.kind == "discuss" else {}),
                **({"pair": d.pair_with} if d.pair_with else {}), **({"map": d.map_need.model_dump()} if d.map_need else {}), **({"move": {"if": d.move.if_, "then": ref(d.move.then)}} if d.move else {}), **({"hands_on": True} if d.hands_on else {})}

    # 三題缺一題，就練不到「換情境」，整座先不出。動作相反的兩座一起收
    weak = {s.id: [f"缺 {i}" for i in (*s.practice, *s.extra, s.test) if i in dropped] for s in source.skills}
    weak = {k: v for k, v in weak.items() if v}
    for s in source.skills:
        if s.opposite in weak and s.id not in weak:
            weak[s.id] = [f"相反動作的 {s.opposite} 收起來了"]
    cards = {c.id: [p] for c in source.cards if (p := card_problem(c.answer, sections))}
    skills = [] if new else [s for s in source.skills if s.id not in weak]
    keep = {i for s in skills for i in (*s.practice, *s.extra, s.test)}
    live = [] if new else [d for d in source.drills if d.id in keep or (d.kind == "discuss" and d.id not in dropped)]
    bank = {"handbook": version(md), "format": 2, "closed": bool(new) or not skills, "homework": source.homework, "drills": [pack(d) for d in live],
            "skills": [{"id": s.id, "name": s.name, "if": s.if_, "then": ref(s.then), "practice": s.practice, "test": s.test, **({"extra": s.extra} if s.extra else {}), **({"opposite": s.opposite} if s.opposite else {})} for s in skills],
            "cards": [{"id": c.id, "question": c.question, "answer": ref(c.answer)} for c in source.cards if not new and c.id not in cards],
            **({"paused": [s.name for s in source.skills if s.id in weak]} if source.held and weak and not new else {})}
    report = {"說明": "由 01_src/build_drills.py 產生", "手冊版本": version(md), "題目數": len(source.drills), "上架": [d.id for d in live],
              "下架": dropped, "烽火台": [s.id for s in skills], "收起來的烽火台": weak, "小卡": len(bank["cards"]), "下架的小卡": cards, "沒歸類的分歧主題": new}
    return bank, report


def card_problem(r: Ref, sections: dict[tuple[str, str], str]) -> str:
    text = sections.get((r.chapter, r.section))
    if text is None or plain(r.quote) not in plain(text):
        return f"手冊找不到這句：{r.quote}"
    return "" if cited(text, r.quote) else f"這句沒有附來源：{r.quote}"


def plain_title(cell: str) -> str:
    return LINK.sub(r"\1", cell).replace("**", "").strip()


def load() -> DrillFile:
    raw = SRC.read_text(encoding="utf-8")
    bad = [b for b in BANNED if b in raw]
    if bad:
        raise ValueError(f"題目有會被誤認成真警報的句子：{'、'.join(bad)}")
    return DrillFile.model_validate_json(raw)


if __name__ == "__main__":
    md, source = HANDBOOK.read_text(encoding="utf-8"), load()
    bank, report = build(md, source)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(bank, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    FULL.write_text(json.dumps(build(md, source.model_copy(update={"held": {}}))[0], ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"演練 {len(report['上架'])} 題上架，{len(report['下架'])} 題下架，{len(report['烽火台'])} 座烽火台，{report['小卡']} 張小卡" + ("，有沒歸類的分歧主題，演練先關閉" if report["沒歸類的分歧主題"] else ""))
