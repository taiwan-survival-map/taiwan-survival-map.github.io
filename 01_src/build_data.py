"""把 02_data/snapshot 的整理後資料轉成網站用的 JSON，並寫出資料品質報告。

用法：python 01_src/build_data.py        公開版，不含授權還沒查到的縣市
      python 01_src/build_data.py --all  自己用，連 02_data/held 的縣市一起放，不可以公開
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import shutil
from collections import Counter
from pathlib import Path
from typing import Any

from models import AirRaid, Quality, Shelter, Signal, SourceMeta

ROOT = Path(__file__).resolve().parents[1]
SNAP = ROOT / "02_data" / "snapshot"
SUPPLEMENT = ROOT / "02_data" / "supplement"
HELD = ROOT / "02_data" / "held" / "airraid"  # 授權未確認的縣市放這裡，.gitignore 擋著不進 repo
OUT = ROOT / "site" / "data"
OGDL = "政府資料開放授權條款-第1版"
# 政府資料開放平臺上，這兩個縣市查不到防空避難設施資料集，授權未確認
UNCONFIRMED = {"臺東縣", "金門縣"}
CODES: dict[str, str] = {
    "臺北市": "63000", "高雄市": "64000", "新北市": "65000", "臺中市": "66000", "臺南市": "67000", "桃園市": "68000",
    "宜蘭縣": "10002", "新竹縣": "10004", "苗栗縣": "10005", "彰化縣": "10007", "南投縣": "10008", "雲林縣": "10009",
    "嘉義縣": "10010", "屏東縣": "10013", "臺東縣": "10014", "花蓮縣": "10015", "澎湖縣": "10016", "基隆市": "10017",
    "新竹市": "10018", "嘉義市": "10020", "連江縣": "09007", "金門縣": "09020",
}


def read_rows(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def add_supplement(county: str, rows: list[AirRaid]) -> list[AirRaid]:
    """縣市新檔漏列、但同一機關另一份清冊仍列管的避難點，補回來並註明依據。新檔已有同一站就不重複加。

    臺北市警局 2026-12 的清冊少了 35 座捷運站，2026-08 的「北市警政APP_防空避難設備位置」還列著。
    """
    path = SUPPLEMENT / f"{county}.csv"
    if not path.exists():
        return rows

    def listed(e: AirRaid) -> bool:
        core = e.name.removeprefix("捷運").removesuffix("站")
        for r in rows:
            if "捷運" not in r.name or "站" not in r.name or not (r.lat and r.lng and e.lat and e.lng):
                continue
            if f"{core}站" in r.name or f"{core}捷運站" in r.name or math.hypot((r.lat - e.lat) * 111_000, (r.lng - e.lng) * 100_800) < 200:
                return True
        return False

    return rows + [e for e in load(AirRaid, path) if not listed(e)]


def load(model: type[Any], path: Path) -> list[Any]:
    return [model.model_validate({k: (v if v != "" else None) if k in ("lat", "lng") else v for k, v in r.items()}) for r in read_rows(path)]


def dump(path: Path, data: Any) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))


def main(public: bool = True) -> None:
    info: dict[str, Any] = json.loads((SNAP / "sources.json").read_text(encoding="utf-8"))
    if (OUT / "airraid").exists():
        shutil.rmtree(OUT / "airraid")
    metas: dict[str, SourceMeta] = {}
    report: dict[str, Any] = {"產生自": info}

    shelters: list[Shelter] = load(Shelter, SNAP / "shelters.csv")
    good = [s for s in shelters if s.quality != Quality.BAD]
    bad = [s for s in shelters if s.quality == Quality.BAD]
    metas["shelter"] = SourceMeta(
        title="避難收容處所點位檔", agency="內政部消防署", url="https://data.gov.tw/dataset/73242", license=OGDL,
        as_of=info["shelter"]["as_of"], total=info["shelter"]["raw"], shown=len(good), excluded=info["shelter"]["raw"] - len(good),
        note=f"{len(bad)} 筆座標有誤，沒有畫在地圖上，但搜尋得到地址。軍事營區不顯示。實際開設與否以縣市政府公告為準。",
    )
    dump(OUT / "shelters.json", {
        "rows": [[s.lat, s.lng, s.name, s.town, s.address, s.capacity, s.hazards.replace(",", "、"),
                  int(s.indoor) + 2 * int(s.outdoor) + 4 * int(s.weak), int(s.quality)] for s in good],
        "noloc": [[s.name, s.town, s.address, s.reason] for s in bad],
    })
    report["避難收容處所"] = {
        "官方筆數": info["shelter"]["raw"], "顯示": len(good), "不顯示原因": Counter(s.reason for s in bad) | Counter(info["shelter"]["dropped"]),
        "座標粗略": sum(s.quality == Quality.APPROX for s in good), "座標有誤清單": [[s.sid, s.town, s.name, s.reason] for s in bad],
    }

    index: list[dict[str, Any]] = []
    totals: Counter[str] = Counter()
    by_county: dict[str, Any] = {}
    added = 0
    for county in sorted(CODES):
        path = (HELD if county in UNCONFIRMED else SNAP / "airraid") / f"{county}.csv"
        if county in UNCONFIRMED and (public or not path.exists()):
            index.append({"county": county, "code": CODES[county], "n": 0, "kb": 0, "bbox": None})
            continue
        official: list[AirRaid] = load(AirRaid, path)
        rows = add_supplement(county, official)
        added += len(rows) - len(official)
        ok = [r for r in rows if r.quality != Quality.BAD]
        size = dump(OUT / "airraid" / f"{CODES[county]}.json", [
            [r.lat, r.lng, r.name, r.address.removeprefix(county), r.floor, r.capacity, int(r.quality), *([r.note] if r.note else [])] for r in ok
        ])
        lats, lngs = [r.lat for r in ok], [r.lng for r in ok]
        index.append({"county": county, "code": CODES[county], "n": len(ok), "kb": round(size / 1024), "bbox": [min(lats), min(lngs), max(lats), max(lngs)]})
        by_county[county] = {"顯示": len(ok), "不顯示": len(rows) - len(ok), "座標由地址換算": sum(r.quality == Quality.APPROX for r in ok)}
        totals.update({"shown": len(ok), "bad": len(rows) - len(ok)})
    fresh: dict[str, Any] = info["airraid"].get("counties", {})
    raw = info["airraid"]["raw"] + sum(c["raw"] - c["base"] for c in fresh.values()) + added
    metas["airraid"] = SourceMeta(
        title="防空疏散避難設施", agency="內政部警政署與各縣市警察局", url="https://adr.npa.gov.tw/",
        license=f"{OGDL}（20 個縣市在開放平臺有同類資料集；臺東、金門未查到）",
        as_of=info["airraid"]["as_of"], total=raw, shown=totals["shown"], excluded=raw - totals["shown"],
        note="".join(f"{k}改用警察局的新檔（{c['as_of']}）。" for k, c in sorted(fresh.items()))
        + "多半是民宅或大樓的地下室，平時可能上鎖。出發前請到警政署網站或警政服務 APP 確認最新位置。"
        + ("臺東縣和金門縣的授權還沒確認，這裡先不放。" if public else ""),
    )
    dump(OUT / "airraid-index.json", index)
    report["防空避難設施"] = {"官方圖釘數": raw, "顯示": totals["shown"], "座標有誤": totals["bad"],
                       "略過": info["airraid"]["dropped"], "各縣市": by_county}

    sig_path = SNAP / "signals.csv"
    signals: list[Signal] = load(Signal, sig_path) if sig_path.exists() else []
    metas["signal"] = SourceMeta(
        title="山區手機可通訊點標示", agency="農業部林業及自然保育署", url="https://data.gov.tw/dataset/106640", license=OGDL,
        as_of=info.get("signal", {}).get("as_of", ""), total=len(signals), shown=len(signals),
        note="通訊受地形、氣候和電力影響，到點也不保證打得通。" if signals else "這一版還沒匯入，請先到官方網頁下載。",
    )
    dump(OUT / "signals.json", {"rows": [[s.lat, s.lng, s.name, s.place, s.county, s.carriers, s.note] for s in signals]})
    metas["base"] = SourceMeta(
        title="鄉鎮市區界線（taiwan-atlas 2021.9.20 簡化版）", agency="內政部國土測繪中心", url="https://data.gov.tw/dataset/7441",
        license=OGDL, as_of="2021-09-20", note="離線時的底圖，只有行政區界，沒有道路和地形。",
    )
    metas["tiles"] = SourceMeta(
        title="臺灣通用電子地圖（套疊等高線）OpenData", agency="內政部國土測繪中心", url="https://maps.nlsc.gov.tw/", license=OGDL,
        as_of="連線時即時取得", note="有網路才會載入；看過的範圍會留在手機裡，離線還看得到。",
    )
    dump(OUT / "sources.json", {k: v.model_dump() for k, v in metas.items()})
    (ROOT / "02_data" / "data_quality.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"收容處所 {len(good)}、防空避難 {totals['shown']}、可通訊點 {len(signals)}；縣市 {len(index)}；{'公開版' if public else '自用版'}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--all", action="store_true", help="連授權未確認的縣市一起放，只能自己用")
    main(public=not parser.parse_args().all)
