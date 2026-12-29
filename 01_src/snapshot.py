"""把原始檔整理成 02_data/snapshot；個人姓名、電話、備註在這一步就丟掉，不進 repo。"""
from __future__ import annotations

import csv
import json
from collections import Counter
from pathlib import Path
from typing import Any, Sequence

from pydantic import BaseModel

from geo import Boundaries
from build_data import HELD, SUPPLEMENT, UNCONFIRMED, add_missing, load
from models import AirRaid, Quality
from normalize import csv_marks, parse_airraid, parse_marks, parse_second_list, parse_shelters, parse_signals

ROOT = Path(__file__).resolve().parents[1]
SNAP = ROOT / "02_data" / "snapshot"
TOPO = ROOT / "site" / "data" / "towns-10t.json"
CACHE = SNAP / "geocode_cache.csv"


def write_csv(path: Path, rows: Sequence[BaseModel]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(type(rows[0]).model_fields), lineterminator="\n")
        w.writeheader()
        w.writerows(r.model_dump(mode="json") for r in rows)


def load_cache() -> dict[str, tuple[float, float]]:
    if not CACHE.exists():
        return {}
    with CACHE.open(encoding="utf-8", newline="") as f:
        return {r["address"]: (float(r["lat"]), float(r["lng"])) for r in csv.DictReader(f)}


def _update_info(key: str, value: dict[str, Any]) -> None:
    path = SNAP / "sources.json"
    info: dict[str, Any] = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    info[key] = value
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")


LOG = SNAP / "update_log.json"
SWING = 0.05  # 筆數變動超過 5% 就提醒，不自動當成正確


def count_rows(path: Path) -> int:
    if not path.exists():
        return 0
    with path.open(encoding="utf-8", newline="") as f:
        return sum(1 for _ in csv.DictReader(f))


def log_update(key: str, checked: str, before: int, after: int, error: str = "") -> str:
    """記下每個來源最近一次更新的結果，回傳要給使用者看的提醒；沒有問題就是空字串。"""
    alert = ""
    if error:
        alert = f"{checked} 的更新沒有成功，用的還是舊資料。"
    elif before and abs(after - before) / before > SWING:
        alert = f"{checked} 更新後，筆數從 {before:,} 變成 {after:,}，變動大，還沒人工核對。"
    log: dict[str, Any] = json.loads(LOG.read_text(encoding="utf-8")) if LOG.exists() else {}
    log[key] = {"checked": checked, "before": before, "after": after, "error": error, "alert": alert}
    LOG.write_text(json.dumps(log, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    return alert


def compare_second_list(county: str, text: str, note: str, minimum: int = 5000, stations: int = 30) -> int:
    """同一機關的另一份清冊：只比對，把「現行清冊沒列」的點寫進 02_data/verify，不會自動上地圖。

    人工看過以後才搬進 02_data/supplement。換檔漏掉過 35 座捷運站，所以每個月都比一次。
    """
    rows = parse_second_list(text, county, Boundaries(TOPO), note)
    if len(rows) < minimum or sum(r.name.startswith("捷運") for r in rows) < stations:
        raise ValueError(f"{county}第二份清冊只有 {len(rows)} 筆或缺捷運站，不比對")
    now = add_missing(load(AirRaid, SNAP / "airraid" / f"{county}.csv"), SUPPLEMENT / f"{county}.csv")
    path = ROOT / "02_data" / "verify" / f"第二份清冊有現行沒有_{county}.csv"
    write_csv(path, rows)
    # 人工看過、確定是同一棟而不補的，不用每個月再列一次
    extra = add_missing(now, path, ROOT / "02_data" / "verify" / f"第二份清冊_同一棟不補_{county}.csv")[len(now):]
    path.unlink()
    if extra:
        write_csv(path, sorted(extra, key=lambda r: -r.capacity))
    return len(extra)


def save_shelters(text: str, as_of: str, minimum: int = 5000) -> int:
    rows, dropped = parse_shelters(text, Boundaries(TOPO))
    if len(rows) < minimum:
        raise ValueError(f"收容處所只有 {len(rows)} 筆，少於 {minimum}，不覆蓋舊資料")
    write_csv(SNAP / "shelters.csv", rows)
    _update_info("shelter", {"as_of": as_of, "raw": len(rows) + sum(dropped.values()), "dropped": dict(dropped)})
    return len(rows)


def save_airraid(files: dict[str, list[bytes]], as_of: str, minimum: int = 70000) -> int:
    bounds, cache = Boundaries(TOPO), load_cache()
    missing = set(bounds.counties) - set(files)
    if missing:
        raise ValueError(f"缺少縣市：{'、'.join(sorted(missing))}，不覆蓋舊資料")
    dropped: Counter[str] = Counter()
    result: dict[str, list[Any]] = {}
    for county, kmls in files.items():
        for kml in kmls:
            rows, d = parse_airraid(kml, county, bounds, cache)
            result.setdefault(county, []).extend(rows)
            dropped += d
    count = sum(map(len, result.values()))
    if count < minimum:
        raise ValueError(f"防空避難設施只有 {count} 筆，少於 {minimum}，不覆蓋舊資料")
    for county, rows in result.items():
        write_csv((HELD if county in UNCONFIRMED else SNAP / "airraid") / f"{county}.csv", rows)
    _update_info("airraid", {"as_of": as_of, "raw": count + sum(dropped.values()), "dropped": dict(dropped)})
    return count


def save_airraid_county(county: str, text: str, as_of: str, write: bool = True) -> int:
    """用縣市警察局的新檔換掉一個縣市。筆數大減或座標多半不對，就不換。"""
    if county in UNCONFIRMED:
        raise ValueError(f"{county}的授權還沒確認")
    path = SNAP / "airraid" / f"{county}.csv"
    with path.open(encoding="utf-8", newline="") as f:
        old = sum(1 for _ in csv.DictReader(f))
    rows, dropped = parse_marks(csv_marks(text), county, Boundaries(TOPO), load_cache())
    good = sum(r.quality == Quality.OK and bool(r.address) for r in rows)
    if len(rows) < old * 0.7 or good < len(rows) * 0.95:
        raise ValueError(f"{county}新檔 {len(rows)} 筆、可用 {good} 筆，現有 {old} 筆，差太多，不換")
    if write:
        write_csv(path, rows)
        info: dict[str, Any] = json.loads((SNAP / "sources.json").read_text(encoding="utf-8"))["airraid"]
        counties = info.setdefault("counties", {})
        base = counties.get(county, {}).get("base", old)  # 第一次換掉的筆數，算總數時要扣掉
        counties[county] = {"as_of": as_of, "raw": len(rows) + sum(dropped.values()), "base": base}
        _update_info("airraid", info)
    return len(rows)


def save_signals(kml: bytes, as_of: str, minimum: int = 1000) -> int:
    rows = parse_signals(kml)
    if len(rows) < minimum:
        raise ValueError(f"可通訊點只有 {len(rows)} 筆，少於 {minimum}，不覆蓋舊資料")
    write_csv(SNAP / "signals.csv", rows)
    _update_info("signal", {"as_of": as_of, "raw": len(rows)})
    return len(rows)
