"""把手冊 Markdown 轉成網站用的 JSON。文字一律照手冊，不在這裡改寫。

用法：python 01_src/build_handbook.py
"""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

import markdown

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "02_data" / "snapshot" / "handbook.md"
OUT = ROOT / "site" / "data" / "handbook.json"

# 每個情境要看的章節；第一屏的「第一個動作」取自手冊表格，列名必須和手冊一致
SCENARIOS: dict[str, dict[str, Any]] = {
    "war": {"label": "戰時", "table": "遇襲當下", "rows": None,
            "chapters": ["戰時一頁速查", "戰時求生", "戰時撤離與移動", "被盤查或拘留", "戰時長期野外生活"]},
    "quake": {"label": "地震", "table": "地震的第一個動作", "rows": None,
              "chapters": ["地震", "求救"]},
    "mountain": {"label": "山區", "table": "出事先做這五件事",
                 "rows": ["迷路", "發抖、口齒不清、走不穩", "高山上走路不穩、休息時仍喘", "蛇咬", "蜂螫後呼吸困難"],
                 "chapters": ["出事先做這五件事", "求救", "山區", "失溫", "避難", "找水與淨水", "食物：不採、不食"]},
    "river": {"label": "溪谷", "table": "出事先做這五件事",
              "rows": ["溪水變濁、漂來枝葉", "溺水者沒有呼吸", "迷路", "發抖、口齒不清、走不穩"],
              "chapters": ["溪谷", "出事先做這五件事", "求救", "失溫", "找水與淨水"]},
    "coast": {"label": "海岸", "table": "出事先做這五件事",
              "rows": ["被離岸流帶走", "海邊強烈搖晃、海水急退", "溺水者沒有呼吸", "發抖、口齒不清、走不穩"],
              "chapters": ["海岸", "出事先做這五件事", "求救", "失溫"]},
}
REFERENCE = ["常見但錯誤的做法", "法規界線", "來源互相矛盾", "尚未查證"]


ITEM = re.compile(r"\s*(?:[-*+]|\d+\.)\s")


def tidy_lists(md: str) -> str:
    """只補排版，不動文字：清單項目裡的續段縮成 4 格、續段後面接清單時補空行。

    匯出的手冊用 2 格縮排續段，轉換器要 4 格才認得，不然後面的項目會和續段黏成一段。
    """
    out: list[str] = []
    in_list = False
    for line in md.split("\n"):
        if ITEM.match(line):
            if out and out[-1].strip() and not ITEM.match(out[-1]):
                out.append("")
            in_list = True
        elif line.startswith("  ") and in_list and line.strip():
            line = "    " + line.strip()
        elif line.strip():
            in_list = False
        out.append(line)
    return "\n".join(out)


def to_html(md: str) -> str:
    html = markdown.markdown(tidy_lists(md), extensions=["tables", "sane_lists"])
    html = html.replace("<a href=", '<a target="_blank" rel="noopener" href=')
    return html.replace("<table>", '<div class="scroll"><table>').replace("</table>", "</table></div>")


def version(text: str) -> str:
    """手冊版本碼。演練題庫帶同一個碼，兩邊不同就不出題。"""
    return hashlib.sha256(text.encode()).hexdigest()[:12]


def table_rows(md: str) -> list[list[str]]:
    rows = [[c.strip() for c in line.strip().strip("|").split("|")] for line in md.splitlines() if line.startswith("|")]
    return rows[2:]


def build(text: str) -> dict[str, Any]:
    chapters: dict[str, dict[str, Any]] = {}
    raw: dict[str, str] = {}
    intro = to_html(text.split("\n## ", 1)[0].split("\n", 1)[1])
    for i, block in enumerate(re.split(r"^## ", text, flags=re.M)[1:]):
        title, _, body = block.partition("\n")
        title = title.strip()
        head, *subs = re.split(r"^### ", body, flags=re.M)
        raw[title] = head
        sections = []
        for s in subs:
            name, _, content = s.partition("\n")
            raw.setdefault(name.strip(), content)
            sections.append({"title": name.strip(), "html": to_html(content)})
        chapters[title] = {"id": f"c{i + 1}", "title": title, "html": to_html(head), "sections": sections}
    scenarios: dict[str, Any] = {}
    for key, cfg in SCENARIOS.items():
        rows = {r[0]: r[1] for r in table_rows(raw[cfg["table"]])}
        wanted = cfg["rows"] or list(rows)
        lost = [w for w in wanted if w not in rows] + [c for c in cfg["chapters"] if c not in chapters]
        if lost:
            raise ValueError(f"手冊找不到：{'、'.join(lost)}")
        scenarios[key] = {"label": cfg["label"], "first": [[w, rows[w]] for w in wanted],
                          "chapters": [chapters[c]["id"] for c in cfg["chapters"]]}
    return {"version": version(text), "intro": intro, "scenarios": scenarios, "chapters": list(chapters.values()),
            "reference": [chapters[c]["id"] for c in REFERENCE]}


if __name__ == "__main__":
    data = build(SRC.read_text(encoding="utf-8"))
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"手冊 {len(data['chapters'])} 章，{OUT.stat().st_size // 1024} KB")
