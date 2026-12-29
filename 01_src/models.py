"""資料模型：所有點位先通過這裡的檢查，才會寫進網站。"""
from __future__ import annotations

from enum import IntEnum

from pydantic import BaseModel, Field


class Quality(IntEnum):
    """座標可信度。BAD 不會畫在地圖上，也不會列入「最近的地點」。"""

    OK = 0
    APPROX = 1
    BAD = 2


class Point(BaseModel):
    lat: float = Field(ge=21.5, le=26.6)
    lng: float = Field(ge=118.0, le=122.3)


class Shelter(BaseModel):
    """避難收容處所（天災與災民收容）。管理人姓名、電話不匯入。"""

    sid: int
    town: str
    address: str
    name: str
    capacity: int = Field(ge=0)
    hazards: str = ""
    indoor: bool = False
    outdoor: bool = False
    weak: bool = False
    lat: float | None = None
    lng: float | None = None
    quality: Quality = Quality.OK
    reason: str = ""


class AirRaid(BaseModel):
    """防空疏散避難設施。個人姓名、備註不匯入。"""

    county: str
    town: str = ""
    name: str = ""
    address: str = ""
    floor: str = ""
    capacity: int = Field(default=0, ge=0)
    lat: float | None = None
    lng: float | None = None
    quality: Quality = Quality.OK
    reason: str = ""
    note: str = ""  # 和該縣市現行清冊不一致時，寫明依據


class Signal(BaseModel):
    """山區手機可通訊點。"""

    name: str
    place: str = ""
    county: str = ""
    carriers: str = ""
    note: str = ""
    lat: float = Field(ge=21.5, le=26.6)
    lng: float = Field(ge=118.0, le=122.3)


class SourceMeta(BaseModel):
    """畫面上「資料來源」要顯示的內容。"""

    title: str
    agency: str
    url: str
    license: str
    as_of: str
    note: str = ""
    checked: str = ""  # 每月自動更新的來源：最近一次嘗試更新的日期
    alert: str = ""  # 更新失敗或筆數大幅變動，畫面要看得到
    total: int = 0
    shown: int = 0
    excluded: int = 0
