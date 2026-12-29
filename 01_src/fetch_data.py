"""從官方開放資料下載最新的收容處所和山區可通訊點，成功才覆蓋舊資料。

用法：python 01_src/fetch_data.py
防空避難設施沒有全國單一的下載檔：讀過格式的縣市換成警察局的新檔，其他沿用 2025-06-19 的整理。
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
from snapshot import save_airraid_county, save_shelters, save_signals

SHELTER_URL = (
    "https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/"
    "ED6CF735-6C03-4573-A882-72C1BEC799CB/resource/54550E2F-4567-4C8F-BD2E-E54E9D0386B8/download"
)
SIGNAL_LIST_URL = "https://data.moa.gov.tw/api/FileToJson.ashx?DataId=G07&DataTable=OpenDataList"
# 縣市警察局的防空避難設施，都是政府資料開放授權條款第1版。
AIRRAID_URLS: dict[str, str] = {
    "臺北市": "https://data.taipei/api/dataset/70a6216e-3730-4d1d-b334-62fca2dd71cd/resource/3bd658e7-8e8a-446b-8df5-89b2b896ff97/download",
    "嘉義市": "https://data.chiayi.gov.tw/opendata/api/getResource?oid=9add82b7-bf09-42bb-88f7-5d63e0fd9c99&rid=c831e197-2884-4c32-bbcd-6bccae360727",
    "彰化縣": "https://www.chpb.gov.tw/opendata/8sGgzAHD40Kr1kYg7GSSAw/csv",
}
# 還沒看過真檔的縣市：每次只印欄位名稱和能不能用，不會換掉資料。看過以後才移到上面。
AIRRAID_TRIAL: dict[str, str] = {
    "屏東縣": "https://www-ws.pthg.gov.tw/Upload/2015pthg/0/relfile/0/0/98f91a27-2c60-4816-9eae-0074cd9497eb.csv",
}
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


async def fetch_airraid(client: httpx.AsyncClient) -> str:
    done: list[str] = []
    for county, url in {**AIRRAID_URLS, **AIRRAID_TRIAL}.items():
        try:
            res = await client.get(url)
            res.raise_for_status()
            text = decode(res.content)
            if county in AIRRAID_TRIAL:
                print(f"試讀 {county}：{text.splitlines()[0][:300]}")
            count = save_airraid_county(county, text, f"{today()} 下載", write=county in AIRRAID_URLS)
            done.append(f"{county} {count} 筆{'（試讀，沒有換）' if county in AIRRAID_TRIAL else ''}")
        except (httpx.HTTPError, ValueError, KeyError, IndexError) as e:
            print(f"沒有更新，沿用舊資料：{county}防空避難點：{type(e).__name__} {e}", file=sys.stderr)
    if not done:
        raise ValueError("防空避難點沒有任何縣市更新")
    return f"防空避難點 {'、'.join(done)}"


async def main() -> int:
    jobs: list[Callable[[httpx.AsyncClient], Awaitable[str]]] = [fetch_shelters, fetch_signals, fetch_airraid]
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
