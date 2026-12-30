"""把 02_data/snapshot 的整理後資料轉成網站用的 JSON，並寫出資料品質報告。

用法：python 01_src/build_data.py        公開版，不含授權還沒查到的縣市
      python 01_src/build_data.py --all  自己用，連 02_data/held 的縣市一起放，不可以公開
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import re
import shutil
from collections import Counter
from pathlib import Path
from typing import Any

from geo import norm
from models import AirRaid, Quality, Shelter, Signal, SourceMeta
from normalize import strip_town

ROOT = Path(__file__).resolve().parents[1]
SNAP = ROOT / "02_data" / "snapshot"
SUPPLEMENT = ROOT / "02_data" / "supplement"
HELD = ROOT / "02_data" / "held" / "airraid"  # 授權未確認的縣市放這裡，.gitignore 擋著不進 repo
OUT = ROOT / "site" / "data"
UNLISTED = ROOT / "02_data" / "unlisted"  # 2025-06 的舊檔有、現行清冊沒有的大型或公共場所
UNLISTED_NOTE = "現行清冊沒有列，依 2025 年 6 月的舊資料，去之前先確認"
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


FULLWIDTH = str.maketrans("０１２３４５６７８９－", "0123456789-")
DIGITS = str.maketrans("一二三四五六七八九", "123456789")


def key(r: AirRaid) -> str:
    """比對地址用：鄉鎮市區＋路段巷弄＋第一個門牌號。各清冊的里名、一段或 1 段、連號寫法都不同。"""
    text = re.sub(r"^\d{3,6}", "", norm(r.address).translate(FULLWIDTH))
    text = text.removeprefix(norm(r.county))
    town = norm(r.town) or (m.group() if (m := re.match(r"[\u4e00-\u9fff]{1,3}?[鄉鎮市區]", text)) else "")
    text = text.removeprefix(town)
    text = re.sub(r"^[\u4e00-\u9fff]{1,3}[里村](?=[\u4e00-\u9fff])", "", text)
    text = re.sub(r"[一二三四五六七八九](?=段)", lambda m: m.group().translate(DIGITS), text)
    m = re.match(r"(.*?[路街道段巷弄])(\d+)(?=[-之、,.~至號])", text)
    return f"{town}{m.group(1)}{m.group(2)}" if m else f"{town}{text}"


def keys(r: AirRaid) -> set[str]:
    """「205-207號」「107號至167號」這種範圍，頭尾兩個門牌都算。"""
    first = key(r)
    m = re.search(r"\d+號?[-~至、](\d+)號", norm(r.address).translate(FULLWIDTH))
    return {first, re.sub(r"\d+$", m.group(1), first)} if m else {first}


GENERIC = re.compile(r"^(一般住宅|私人住宅.*|住宅.*|民宅公寓|公寓.*|大樓|大廈|華廈|社區大樓|一般建築|公有.*|供公眾使用.*|公司|工廠.*|學校|地下街|地下停車場)$")


class Listed:
    """現行清冊的索引：同地址、30 公尺內，或同一座捷運站，就當成已經列了。"""

    def __init__(self, rows: list[AirRaid]) -> None:
        self.keys = {k for r in rows if r.address for k in keys(r)}
        self.names: dict[str, list[AirRaid]] = {}
        for r in rows:
            if r.name and r.lat:
                self.names.setdefault(r.name, []).append(r)
        self.cells: dict[tuple[int, int], list[AirRaid]] = {}
        self.stations = [r for r in rows if "捷運" in r.name and "站" in r.name and r.lat]
        for r in rows:
            if r.lat and r.lng and r.quality != Quality.BAD:
                self.cells.setdefault((int(r.lat * 1000), int(r.lng * 1000)), []).append(r)

    def has(self, e: AirRaid) -> bool:
        if not (e.lat and e.lng):
            return True  # 沒有座標的不補
        if e.name.startswith("捷運") and e.name.endswith("站"):
            core = e.name.removeprefix("捷運").removesuffix("站")
            return any(f"{core}站" in r.name or f"{core}捷運站" in r.name or metres(r, e) < 200 for r in self.stations)
        if keys(e) & self.keys:
            return True
        if e.name and not GENERIC.match(e.name) and any(metres(r, e) < 500 for r in self.names.get(e.name, [])):
            return True  # 醫院、學校這種有名字的，門牌寫法不同也認得
        y, x = int(e.lat * 1000), int(e.lng * 1000)
        near = [r for i in (-1, 0, 1) for j in (-1, 0, 1) for r in self.cells.get((y + i, x + j), []) if metres(r, e) < 30]
        # 大型場所旁邊剛好有一間小地下室，不能算同一個地方；寧可多標一點，不要漏掉
        return any(e.capacity < 1000 or r.capacity >= e.capacity * 0.3 for r in near)


def metres(a: AirRaid, b: AirRaid) -> float:
    return math.hypot((a.lat - b.lat) * 111_000, (a.lng - b.lng) * 100_800)


def add_missing(rows: list[AirRaid], path: Path, known: Path | None = None) -> list[AirRaid]:
    """補上現行清冊漏列的點，註明依據；同一個地址有好幾列時，只補容量最大的一列。

    臺北市警局 2026-12 的清冊少了 35 座捷運站，2026-08 的「北市警政APP_防空避難設備位置」還列著。
    known 是另一份已經核對過的清單，裡面有的也算列過（同一棟樓在各清冊的門牌寫法不同）。
    """
    if not path.exists():
        return rows
    listed, best = Listed(rows + (load(AirRaid, known) if known and known.exists() else [])), {}
    for e in load(AirRaid, path):
        k = e.name if e.name.startswith("捷運") else key(e)
        if not listed.has(e) and (k not in best or e.capacity > best[k].capacity):
            best[k] = e
    return rows + list(best.values())


def load(model: type[Any], path: Path) -> list[Any]:
    return [model.model_validate({k: (v if v != "" else None) if k in ("lat", "lng") else v for k, v in r.items()}) for r in read_rows(path)]


def near(degree: float) -> float:
    """小數 5 位，誤差不到 1 公尺。收容處所和可通訊點在首次下載裡，省約 4 KB。"""
    return round(degree, 5)


def dump(path: Path, data: Any) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))


def main(public: bool = True) -> None:
    info: dict[str, Any] = json.loads((SNAP / "sources.json").read_text(encoding="utf-8"))
    if (OUT / "airraid").exists():
        shutil.rmtree(OUT / "airraid")
    log_path = SNAP / "update_log.json"
    log: dict[str, Any] = json.loads(log_path.read_text(encoding="utf-8")) if log_path.exists() else {}
    status = lambda k: {"checked": log.get(k, {}).get("checked", ""), "alert": log.get(k, {}).get("alert", "")}  # noqa: E731
    metas: dict[str, SourceMeta] = {}
    report: dict[str, Any] = {"產生自": info}

    shelters: list[Shelter] = load(Shelter, SNAP / "shelters.csv")
    good = [s for s in shelters if s.quality != Quality.BAD]
    bad = [s for s in shelters if s.quality == Quality.BAD]
    metas["shelter"] = SourceMeta(
        title="避難收容處所點位檔", agency="內政部消防署", url="https://data.gov.tw/dataset/73242", license=OGDL,
        as_of=info["shelter"]["as_of"], total=info["shelter"]["raw"], shown=len(good), excluded=info["shelter"]["raw"] - len(good),
        note=f"{len(bad)} 筆座標有誤，沒有畫在地圖上，但搜尋得到地址。軍事營區不顯示。實際開設與否以縣市政府公告為準。",
        **status("shelter"),
    )
    # 同一鄉鎮、相近的點排在一起，內容不變，壓縮後的首次下載量比較小
    dump(OUT / "shelters.json", {
        "rows": [[near(s.lat), near(s.lng), s.name, s.town, strip_town(s.address, s.town), s.capacity, s.hazards.replace(",", "、"),
                  int(s.indoor) + 2 * int(s.outdoor) + 4 * int(s.weak), int(s.quality)] for s in sorted(good, key=lambda s: (s.town, s.address, s.name))],
        "noloc": [[s.name, s.town, strip_town(s.address, s.town), s.reason] for s in bad],
    })
    report["避難收容處所"] = {
        "官方筆數": info["shelter"]["raw"], "顯示": len(good), "不顯示原因": Counter(s.reason for s in bad) | Counter(info["shelter"]["dropped"]),
        "座標粗略": sum(s.quality == Quality.APPROX for s in good), "座標有誤清單": [[s.sid, s.town, s.name, s.reason] for s in bad],
    }

    index: list[dict[str, Any]] = []
    totals: Counter[str] = Counter()
    by_county: dict[str, Any] = {}
    added = 0
    fresh: dict[str, Any] = info["airraid"].get("counties", {})
    for county in sorted(CODES):
        path = (HELD if county in UNCONFIRMED else SNAP / "airraid") / f"{county}.csv"
        if county in UNCONFIRMED and (public or not path.exists()):
            index.append({"county": county, "code": CODES[county], "n": 0, "kb": 0, "bbox": None})
            continue
        official: list[AirRaid] = load(AirRaid, path)
        rows = add_missing(official, SUPPLEMENT / f"{county}.csv")
        extra = add_missing(rows, UNLISTED / f"{county}.csv", SUPPLEMENT / f"{county}.csv")[len(rows):] if county in fresh else []
        added += len(rows) - len(official)
        ok = [r for r in rows if r.quality != Quality.BAD]
        size = dump(OUT / "airraid" / f"{CODES[county]}.json", [
            [r.lat, r.lng, r.name, r.address.removeprefix(county), r.floor, r.capacity, int(r.quality), *([r.note] if r.note else [])] for r in ok
        ] + [[r.lat, r.lng, r.name, r.address.removeprefix(county), r.floor, r.capacity, int(r.quality), UNLISTED_NOTE, 1] for r in extra])
        lats, lngs = [r.lat for r in ok], [r.lng for r in ok]
        index.append({"county": county, "code": CODES[county], "n": len(ok), "kb": round(size / 1024), "bbox": [min(lats), min(lngs), max(lats), max(lngs)],
                      "as_of": fresh[county]["as_of"] if county in fresh else info["airraid"]["as_of"], "fresh": county in fresh,
                      "alert": log.get(county, {}).get("alert", "")})
        by_county[county] = {"顯示": len(ok), "不顯示": len(rows) - len(ok), "座標由地址換算": sum(r.quality == Quality.APPROX for r in ok),
                             "依第二份清冊補回": len(rows) - len(official), "現行清冊沒列的舊點": len(extra)}
        totals.update({"shown": len(ok), "bad": len(rows) - len(ok)})
    raw = info["airraid"]["raw"] + sum(c["raw"] - c["base"] for c in fresh.values()) + added
    metas["airraid"] = SourceMeta(
        title="防空疏散避難設施", agency="內政部警政署與各縣市警察局", url="https://adr.npa.gov.tw/",
        license=f"{OGDL}（20 個縣市在開放平臺有同類資料集；臺東、金門未查到）",
        as_of=info["airraid"]["as_of"], total=raw, shown=totals["shown"], excluded=raw - totals["shown"],
        checked=max((v["checked"] for k, v in log.items() if k in fresh), default=""),
        alert="".join(f"{k}：{log[k]['alert']}" for k in sorted(fresh) if log.get(k, {}).get("alert")),
        note="".join(f"{k}改用警察局的新檔（{c['as_of']}）。" for k, c in sorted(fresh.items()))
        + (f"臺北市有 {by_county['臺北市']['依第二份清冊補回']} 處依市警局 2026 年 8 月清冊補回，包括捷運站、臺大醫院和台北地下街，因為 12 月清冊沒有列。這些點的容納人數是 8 月清冊的數字，同一棟常是 12 月清冊的兩倍。" if by_county["臺北市"]["依第二份清冊補回"] else "")
        + (f"另有 {sum(c['現行清冊沒列的舊點'] for c in by_county.values())} 處只在 2025 年 6 月的舊資料裡，地圖用空心圓表示，去之前先確認。" if any(c["現行清冊沒列的舊點"] for c in by_county.values()) else "")
        + "其他縣市是 2025 年 6 月的資料。"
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
        **status("signal"),
    )
    dump(OUT / "signals.json", {"rows": [[near(s.lat), near(s.lng), s.name, s.place, s.county, s.carriers, s.note] for s in sorted(signals, key=lambda s: (s.lat, s.lng))]})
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
