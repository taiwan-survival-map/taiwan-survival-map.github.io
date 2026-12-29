"""把手冊每一條和來源原句對起來，寫成可以逐條比對的清單。

用法：python 01_src/ledger.py
讀 02_data/snapshot/handbook.md 和 02_data/verify/來源原句.json，
寫 02_data/verify/手冊逐條核對.csv。手冊改了就重跑，沒有登記原句的新來源會讓程式失敗。
"""

from __future__ import annotations

import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HANDBOOK = ROOT / "02_data/snapshot/handbook.md"
QUOTES = ROOT / "02_data/verify/來源原句.json"
OUT = ROOT / "02_data/verify/手冊逐條核對.csv"

LINK = re.compile(r"\[([^\]]*)\]\((https?://(?:[^()\s]|\([^()]*\))+)\)")
# 來源只支持一部分的句子：關鍵字 → 哪一部分沒有依據
PARTIAL: dict[str, str] = {
    "112 不是衛星電話": "原頁寫要有其他電信的訊號，沒有提衛星電話",
    "333 原則": "擷取到的原句只有失溫 3 小時",
    "救人：** 大聲呼救": "原頁沒有「不要貿然下水」這句，是國際通用建議",
    "呼吸困難或暈眩": "原文說抗組織胺可減輕症狀；「不能因此延誤」是手冊的話",
    "很髒的傷口不要封死": "指引說嚴重髒汙的傷口敞開；動物咬傷不一定不能縫，由醫師決定",
    "乾襪子：** 留一雙": "原頁只寫穿乾淨的乾襪子",
    "投降訊息": "原文指台灣遭受軍事侵略時",
    "確定對方不在附近": "原頁寫事先約定會合點，順序是手冊整理",
    "停下，雙手放在看得見的地方": "原頁寫雙手要看得見、不做突然動作",
    "先離開危險區，再就醫": "原頁談的是受攻擊後留紀錄，不是獲釋後",
    "每個房間先看好躲哪裡": "原頁只寫一起練習三步驟、檢查避難場所，「每個房間」是手冊的話",
    "能用手機就打 119": "原頁寫傳訊息、敲管線或牆壁、吹哨子，沒有提 119",
}
# 帶出整節來源的開場句
INTRO = re.compile(r"以下|分級取自|做法依|數字取自|稱為浸水足")
TABLE_HEADS = ("| 表現 |", "| 用途 |", "| 情況 |", "| 主題 |", "| 說法 |")
OWN_CHAPTERS = {"戰時一頁速查", "出事先做這五件事", "常見但錯誤的做法"}
OWN_SECTIONS = {"地震的第一個動作"}
CONFLICTS = {"來源互相矛盾", "地震的官方說法不同"}  # 章或節


def find_quote(url: str, quotes: dict[str, str | None]) -> tuple[bool, str | None]:
    for key, quote in quotes.items():
        if key in url:
            return True, quote
    return False, None


def main() -> int:
    quotes: dict[str, str | None] = json.loads(QUOTES.read_text(encoding="utf-8"))
    chapter = section = ""
    inherited: list[tuple[str, str]] = []
    rows: list[dict[str, str | int]] = []
    missing: set[str] = set()
    for number, raw in enumerate(HANDBOOK.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if line.startswith("## "):
            chapter, section, inherited = line[3:].strip(), "", []
            continue
        if line.startswith("### "):
            section, inherited = line[4:].strip(), []
            continue
        if not chapter or not line or line.startswith("#") or re.fullmatch(r"\|[\s:|-]+\|", line):
            continue
        if line.startswith(TABLE_HEADS):
            continue
        links = [(m[0], m[1]) for m in LINK.findall(line)]
        # 「以下依…」的那一句，來源管到整節；自己有連結的條目用自己的
        if links and INTRO.search(line) and not re.match(r"^(\d+\.|-|\|)", line):
            inherited = links
        is_item = bool(re.match(r"^(\d+\.|-|\|)", line))
        used = links or (inherited if is_item else [])
        text = LINK.sub(r"\1", line)
        found: list[str] = []
        unread: list[str] = []
        for name, url in used:
            known, quote = find_quote(url, quotes)
            if not known:
                missing.add(url)
            elif quote is None:
                unread.append(name)
            else:
                found.append(f"{name}：{quote}")
        note = next((why for key, why in PARTIAL.items() if key in line), "")
        if chapter == "尚未查證" or section == "地震一章沒有查到的":
            verdict = "手冊自己列為未查證"
        elif CONFLICTS & {chapter, section}:
            verdict = "來源不同，兩種並列"
        elif not used:
            verdict = "整理或重複前文" if chapter in OWN_CHAPTERS or section in OWN_SECTIONS else "手冊的整理，沒有單獨來源"
        elif note:
            verdict = "只有部分支持"
        elif not found:
            verdict = "當天讀不到原頁"
        elif unread:
            verdict = "相符，另有來源讀不到"
        else:
            verdict = "相符" if links else "相符（依該節來源）"
        rows.append({
            "行": number, "章": chapter, "節": section, "內容": text.replace("**", ""),
            "來源": " ; ".join(url for _, url in used), "判定": verdict,
            "說明": note or ("讀不到：" + "、".join(unread) if unread else ""),
            "來源原句": " ｜ ".join(found),
        })
    if missing:
        print("這些來源沒有登記原句：", *sorted(missing), sep="\n  ", file=sys.stderr)
        return 1
    with OUT.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(rows)} 條", dict(Counter(str(r["判定"]) for r in rows)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
