"""把第二份清冊比對出來的點分成「補上地圖」和「同一棟，不補」。人工看過比對結果後才跑，跑完要再看一次排除清單。

用法：python3 01_src/review_second_list.py 臺北市

同一棟在兩份清冊的門牌常常不同（社區前後門、不同棟號），但容納人數有固定倍數：
8 月清冊 = 12 月清冊 × 2.0517，誤差 2 人以內。790 處裡 100 公尺內有 203 處符合，
換成別的倍數只會碰巧符合 4 處左右，所以這個倍數可以當指紋。
少一個避難點比多一個重複的點危險，所以門檻從嚴：100 公尺內、倍數相符、最深樓層也相同，才算同一棟。
"""

import csv
import re
import sys

from build_data import ROOT, SNAP, SUPPLEMENT, AirRaid, add_missing, load, metres
from fetch_data import SECOND_URLS
from snapshot import write_csv

RATIO = 2.0517
VERIFY = ROOT / "02_data" / "verify"


def depth(floor: str) -> int:
    return max((int(n) for n in re.findall(r"\d+", floor)), default=0)


def same_building(e: AirRaid, r: AirRaid) -> bool:
    return (
        r.capacity >= 100
        and abs(e.capacity - RATIO * r.capacity) <= 2
        and depth(e.floor) == depth(r.floor)
        and metres(e, r) < 100
    )


def split(found: list[AirRaid], now: list[AirRaid]) -> tuple[list[AirRaid], list[tuple[AirRaid, AirRaid]]]:
    """回傳（要補的，[(不補的, 對應到的現有點)]）。"""
    cells: dict[tuple[int, int], list[AirRaid]] = {}
    for r in now:
        if r.lat and r.lng:
            cells.setdefault((int(r.lat * 1000), int(r.lng * 1000)), []).append(r)
    add, same = [], []
    for e in found:
        y, x = int(e.lat * 1000), int(e.lng * 1000)
        near = [r for i in (-1, 0, 1) for j in (-1, 0, 1) for r in cells.get((y + i, x + j), []) if same_building(e, r)]
        if near:
            same.append((e, min(near, key=lambda r: metres(e, r))))
        else:
            add.append(e)
    return add, same


def main(county: str) -> None:
    path = SUPPLEMENT / f"{county}.csv"
    official = load(AirRaid, SNAP / "airraid" / f"{county}.csv")
    add, same = split(load(AirRaid, VERIFY / f"第二份清冊有現行沒有_{county}.csv"), official)
    old = load(AirRaid, path)
    note = SECOND_URLS[county][1]
    write_csv(path, [r.model_copy(update={"note": note}) for r in old + add])
    write_csv(VERIFY / f"第二份清冊_同一棟不補_{county}.csv", [e for e, _ in same])
    with (VERIFY / f"第二份清冊_同一棟對照_{county}.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(["8月清冊名稱", "8月地址", "樓層", "8月容納人數", "距離公尺", "地圖上現有的點", "現有地址", "現有容納人數"])
        w.writerows([e.name, e.address, e.floor, e.capacity, round(metres(e, r)), r.name, r.address, r.capacity] for e, r in same)
    print(f"{county}：補 {len(add)} 處，同一棟不補 {len(same)} 處，補充檔共 {len(old) + len(add)} 筆，會上地圖 {len(add_missing(official, path)) - len(official)} 處")


if __name__ == "__main__":
    main(sys.argv[1])
