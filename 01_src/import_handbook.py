"""把手冊匯出的 Markdown 存成快照：去掉署名、日期和目錄，內文不改。

用法：python 01_src/import_handbook.py 匯出檔.md
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "02_data" / "snapshot" / "handbook.md"


def clean(text: str) -> str:
    text = re.sub(r"^20\d\d年\d+月\d+日 · @.*\n\n?", "", text, count=1, flags=re.M)
    text = re.sub(r"(?:^ *- \[[^\]]+\]\(#[^)]*\)\n)+", "", text, flags=re.M)
    if "](#" in text or "· @" in text.split("\n## ", 1)[0]:
        raise ValueError("署名或目錄沒有清乾淨，匯出格式可能變了")
    return text


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    OUT.write_text(clean(Path(sys.argv[1]).read_text(encoding="utf-8")), encoding="utf-8")
    print(f"已匯入 {OUT.stat().st_size // 1024} KB")
