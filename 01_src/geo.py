"""行政區界與座標檢查。界線來自 taiwan-atlas（內政部開放資料）。"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from shapely.geometry import Point as GeoPoint
from shapely.geometry import Polygon
from shapely.ops import unary_union
from shapely.prepared import prep

TOLERANCE_DEG = 0.01  # 約 1 公里，容許界線簡化與河口、海岸誤差


def norm(text: str) -> str:
    return text.replace("台", "臺").replace(" ", "").replace("\u3000", "").strip()


def _rings(topo: dict[str, Any]) -> list[list[tuple[float, float]]]:
    sx, sy = topo["transform"]["scale"]
    tx, ty = topo["transform"]["translate"]
    out: list[list[tuple[float, float]]] = []
    for arc in topo["arcs"]:
        x = y = 0
        line: list[tuple[float, float]] = []
        for dx, dy in arc:
            x += dx
            y += dy
            line.append((x * sx + tx, y * sy + ty))
        out.append(line)
    return out


def _ring(ids: list[int], arcs: list[list[tuple[float, float]]]) -> list[tuple[float, float]]:
    pts: list[tuple[float, float]] = []
    for i in ids:
        seg = arcs[i] if i >= 0 else arcs[~i][::-1]
        pts.extend(seg if not pts else seg[1:])
    return pts


class Boundaries:
    def __init__(self, path: Path) -> None:
        topo: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
        arcs = _rings(topo)
        self.towns: dict[str, Any] = {}
        counties: dict[str, list[Any]] = {}
        for g in topo["objects"]["towns"]["geometries"]:
            polys = g["arcs"] if g["type"] == "MultiPolygon" else [g["arcs"]]
            shape = unary_union(
                [Polygon(_ring(p[0], arcs), [_ring(h, arcs) for h in p[1:]]).buffer(0) for p in polys]
            )
            county = norm(g["properties"]["COUNTYNAME"])
            self.towns[county + norm(g["properties"]["TOWNNAME"])] = shape
            counties.setdefault(county, []).append(shape)
        self.counties: dict[str, Any] = {k: unary_union(v) for k, v in counties.items()}
        self._near: dict[str, Any] = {
            k: prep(v.buffer(TOLERANCE_DEG)) for k, v in {**self.towns, **self.counties}.items()
        }

    def near(self, area: str, lat: float, lng: float) -> bool | None:
        """點是否在該行政區內（含約 1 公里容許）。不認得的行政區回傳 None。"""
        shape = self._near.get(area)
        return None if shape is None else bool(shape.contains(GeoPoint(lng, lat)))

    def split(self, address: str) -> tuple[str, str]:
        """從地址開頭拆出縣市與鄉鎮市區，拆不出來就回空字串。"""
        a = norm(address)
        county = next((c for c in self.counties if a.startswith(c)), "")
        rest = a[len(county):]
        town = next(
            (k[len(county):] for k in self.towns if county and k.startswith(county) and rest.startswith(k[len(county):])),
            "",
        )
        return county, town
