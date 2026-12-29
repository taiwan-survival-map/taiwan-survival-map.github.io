"""換過新檔的縣市，找出舊檔有、現行清冊沒有的大型或公共場所，寫進 02_data/unlisted。

用法：python 01_src/find_unlisted.py 舊檔資料夾   （裡面是「縣市.csv」，換檔前的 02_data/snapshot/airraid）
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

from build_data import SNAP, SUPPLEMENT, UNLISTED, add_missing, load
from models import AirRaid, Quality
from snapshot import write_csv

LARGE = 1000
PUBLIC = re.compile(r"公有|公眾|醫院|衛生所|國小|國中|高中|高職|大學|學校|車站|捷運|地下街|地下道|停車場|公所|市場|圖書館|活動中心|體育|運動中心")


def main(folder: Path) -> None:
    UNLISTED.mkdir(parents=True, exist_ok=True)
    for old_path in sorted(folder.glob("*.csv")):
        county = old_path.stem
        now = add_missing(load(AirRaid, SNAP / "airraid" / f"{county}.csv"), SUPPLEMENT / f"{county}.csv")
        old = [r for r in load(AirRaid, old_path) if r.quality != Quality.BAD and (r.capacity >= LARGE or PUBLIC.search(r.name))]
        (UNLISTED / "_old.csv").unlink(missing_ok=True)
        if not old:
            continue
        write_csv(UNLISTED / "_old.csv", old)
        extra = add_missing(now, UNLISTED / "_old.csv", SUPPLEMENT / f"{county}.csv")[len(now):]
        (UNLISTED / "_old.csv").unlink()
        if extra:
            write_csv(UNLISTED / f"{county}.csv", sorted(extra, key=lambda r: -r.capacity))
        print(f"{county}：舊檔大型或公共場所 {len(old)} 處，現行清冊沒有 {len(extra)} 處")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
