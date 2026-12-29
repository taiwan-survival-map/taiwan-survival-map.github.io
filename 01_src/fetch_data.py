"""從官方開放資料下載最新的收容處所和山區可通訊點，成功才覆蓋舊資料。

用法：python 01_src/fetch_data.py
防空避難設施沒有全國單一的下載檔，這一版沿用 2025-06-19 的整理，不自動更新。
"""
from __future__ import annotations

import asyncio
import datetime as dt
import io
import json
import re
import sys
import zipfile
from collections import Counter
from typing import Awaitable, Callable

import httpx

from normalize import html_fields
from snapshot import save_shelters, save_signals

SHELTER_URL = (
    "https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/"
    "ED6CF735-6C03-4573-A882-72C1BEC799CB/resource/54550E2F-4567-4C8F-BD2E-E54E9D0386B8/download"
)
SIGNAL_LIST_URL = "https://data.moa.gov.tw/api/FileToJson.ashx?DataId=G07&DataTable=OpenDataList"
TAIPEI = dt.timezone(dt.timedelta(hours=8))


def today() -> str:
    return dt.datetime.now(TAIPEI).date().isoformat()


def decode(raw: bytes) -> str:
    """官方檔有時是 UTF-8，有時是 Big5。"""
    for enc in ("utf-8-sig", "cp950"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    raise ValueError("檔案編碼不是 UTF-8，也不是 Big5")


def newest_kml(items: list[dict[str, str]]) -> dict[str, str]:
    """清單裡同時有 SHP 和 KML、不同年度；取名稱數字最大的 KML。"""
    kml = [i for i in items if "SHP" not in i["FileName"].upper()]
    if not kml:
        raise ValueError("官方清單裡沒有 KML 檔")
    return max(kml, key=lambda i: int("".join(c for c in i["FileName"] if c.isdigit()) or 0))


def unzip_kml(raw: bytes) -> bytes:
    """官方檔可能是 KMZ 或 ZIP，取裡面的 KML；本來就是 KML 就原樣回傳。"""
    if not raw.startswith(b"PK"):
        return raw
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        kml = [i for i in z.infolist() if i.filename.lower().endswith((".kml", ".kmz"))]
        if not kml:
            raise ValueError(f"壓縮檔裡沒有 KML，只有：{'、'.join(z.namelist()[:8])}")
        return unzip_kml(z.read(max(kml, key=lambda i: i.file_size)))


async def fetch_shelters(client: httpx.AsyncClient) -> str:
    res = await client.get(SHELTER_URL)
    res.raise_for_status()
    return f"收容處所 {save_shelters(decode(res.content), f'{today()} 下載')} 筆"


async def fetch_signals(client: httpx.AsyncClient) -> str:
    res = await client.get(SIGNAL_LIST_URL)
    res.raise_for_status()
    item = newest_kml(json.loads(res.text))
    file = await client.get(item["FileUrl"])
    file.raise_for_status()
    kml = unzip_kml(file.content)
    columns: dict[str, Counter[str]] = {}
    for text in re.findall(r"<description>(.*?)</description>", kml.decode("utf-8", "replace"), flags=re.S):
        for k, v in html_fields(text).items():
            columns.setdefault(k, Counter())[v[:30]] += 1
    for k, c in columns.items():  # 官方改欄位時，看這裡就知道
        print(f"欄位 {k}：{len(c)} 種，{c.most_common(6)}")
    return f"可通訊點 {save_signals(kml, item['CreateDate'])} 筆（{item['FileName']}）"


async def main() -> int:
    jobs: list[Callable[[httpx.AsyncClient], Awaitable[str]]] = [fetch_shelters, fetch_signals]
    failed = 0
    async with httpx.AsyncClient(timeout=60, follow_redirects=True) as client:
        for job in jobs:
            try:
                print("更新：", await job(client))
            except (httpx.HTTPError, ValueError, KeyError, SyntaxError, zipfile.BadZipFile) as e:
                failed += 1
                print(f"沒有更新，沿用舊資料：{job.__name__}：{type(e).__name__} {e}", file=sys.stderr)
    return 1 if failed == len(jobs) else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
