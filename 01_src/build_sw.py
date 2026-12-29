"""列出網站檔案、算版本號，產生 site/sw.js。任何檔案變了，版本就會變。

用法：python 01_src/build_sw.py
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"


def main() -> None:
    # 兩張 png 圖示只有加到主畫面那一刻會用到，不放進首次下載
    files = sorted(
        p for p in SITE.rglob("*")
        if p.is_file() and p.name not in {"sw.js", ".nojekyll", "icon-192.png", "icon-512.png"} and not {"airraid", "drill"} & set(p.relative_to(SITE).parts) and not p.name.endswith("LICENSE.txt")
    )
    digest = hashlib.sha256()
    for p in files:
        digest.update(p.relative_to(SITE).as_posix().encode())
        digest.update(p.read_bytes())
    names = ["./"] + [p.relative_to(SITE).as_posix() for p in files if p.name != "index.html"]
    text = (ROOT / "01_src" / "sw.template.js").read_text(encoding="utf-8")
    text = text.replace("__VERSION__", digest.hexdigest()[:12]).replace("__FILES__", json.dumps(names, ensure_ascii=False))
    (SITE / "sw.js").write_text(text, encoding="utf-8")
    size = sum(p.stat().st_size for p in files)
    print(f"離線必備 {len(files)} 個檔案，{size / 1024:.0f} KB，版本 {digest.hexdigest()[:12]}")


if __name__ == "__main__":
    main()
