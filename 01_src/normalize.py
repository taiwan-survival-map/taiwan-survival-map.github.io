"""把各機關格式不一的原始檔，整理成同一種資料列。"""
from __future__ import annotations

import csv
import html
import io
import re
import unicodedata
import xml.etree.ElementTree as ET
from collections import Counter
from typing import Iterable, Iterator

from geo import Boundaries, norm
from models import AirRaid, Quality, Shelter, Signal

KML = "{http://www.opengis.net/kml/2.2}"
NAME_KEYS = ("建築物名稱", "類別")
ADDR_KEYS = ("地址", "座落", "unnamed (4)")
FLOOR_KEYS = ("地下樓層數", "地下避難樓層", "避難樓層", "避難所在之地下樓層數", "unnamed (7)")
CAP_KEYS = ("可容納人數", "容量人數", "分配容量", "新計算容量(值)", "新計算容量", "容量", "容量（自動計算）", "unnamed (8)")
# 只有像建築或機構的名稱才顯示，避免把屋主姓名放上網
PUBLIC_WORDS = re.compile(
    r"公司|工廠|廠$|大樓|大廈|華廈|社區|公寓|國小|國中|高中|高職|高工|高商|家商|大學|學院|學校|幼兒園|醫院|診所|衛生所|"
    r"公所|政府|警察|派出所|分局|消防|法院|稅|郵局|銀行|農會|漁會|信用合作社|飯店|旅館|酒店|商場|百貨|市場|賣場|超市|"
    r"車站|捷運|停車場|地下道|地下街|活動中心|圖書館|體育|教會|宮$|廟$|寺$|堂$|中心|宿舍|防空|掩體|坑道|住宅|一般建築|公有|公眾|家園|名門|國宅|電信|電力|自來水"
)
MILITARY = re.compile(r"營區|軍營|兵營|指揮部|司令部|部隊|國防部|憲兵|彈藥|兵工|軍區|飛彈|雷達站|復興崗|陸軍|海軍|空軍|聯勤|軍事")
CIVIL_OK = re.compile(r"醫院|新村|一村|二村|三村|國小|國中|高中|幼兒園|社區")


PLACE_WITH_CAMP = re.compile(r"左營區?|新營區?|柳營區?|下營區?|將軍區|童軍營")


def is_military(*texts: str) -> bool:
    """軍事設施不上地圖；軍醫院、眷村和學校屬民用。左營區、新營區等地名先拿掉，免得誤刪。"""
    joined = PLACE_WITH_CAMP.sub(" ", " ".join(texts))
    return bool(MILITARY.search(joined)) and not CIVIL_OK.search(joined)


SURNAME = "王李張劉陳楊黃趙周吳徐孫胡朱高林何郭馬羅梁宋鄭謝韓唐馮于董蕭程曹袁鄧許傅沈曾彭呂蘇盧蔣蔡賈丁魏薛葉閻余潘杜戴夏鍾汪田任姜范方石姚譚廖鄒熊金陸郝孔白崔康毛邱秦江史顧侯邵孟龍萬段雷錢湯尹黎易常武喬賀賴龔文施洪連簡游詹溫莊柯顏翁涂卓紀童歐巫阮俞倪嚴藍駱柳管鄔"
# 「張某某住宅」「李某堂」這種像人名的，寧可不顯示
PERSON = re.compile(rf"^[{SURNAME}][\u4e00-\u9fff]{{1,2}}(?:住宅|宅|公寓|寓所|住家)$|^[{SURNAME}][\u4e00-\u9fff][堂宮寺廠廟]$")


def public_name(raw: str) -> str:
    """只留建築或機構名稱；有括號或連字號時，只留看起來是機構的那一段。"""
    text = re.sub(r"無(?:管理|聯絡)人", "", re.sub(r"\s+", " ", raw)).strip(" -—－無")
    parts = [re.sub(r"\d{7,}", "", p).strip() for p in re.split(r"[()（）/、,，;；\-－—:：]", text)]
    good = [p for p in parts if PUBLIC_WORDS.search(p) and not PERSON.match(p) and not re.search(r"先生|小姐|女士|聯絡人", p)]
    return max(good, key=len)[:40] if good else ""


def to_int(raw: str) -> int:
    m = re.search(r"\d[\d,]*", raw or "")
    return min(int(m.group().replace(",", "")), 999_999) if m else 0


def to_floor(raw: str) -> str:
    """地下樓層統一成 B1、B1–B3；看不懂就留空，不猜。"""
    nums = [int(n) for n in re.findall(r"\d+", re.sub(r"\.0\b", "", raw or ""))]
    nums = [n for n in nums if 1 <= n <= 10]
    if not nums:
        return ""
    return f"B{min(nums)}" if len(set(nums)) == 1 else f"B{min(nums)}–B{max(nums)}"


def clean_address(raw: str) -> str:
    line = re.split(r"[\n\r]", raw.strip())[0]
    line = re.sub(r"\d{2,3}\.\d{4,}\s*,?\s*", "", line)  # 有些地址欄混進座標
    line = re.sub(r"[(（][^()（）]*\d{7,}[^()（）]*[)）]|\d{7,}", "", line)  # 有些地址欄混進聯絡電話
    line = re.sub(r"(?<=[里村])\d{1,3}鄰", "", line)
    return re.sub(r"\s+", "", line)[:60]


def pair(lat: float, lng: float) -> tuple[float, float] | None:
    """經緯度填反就換回來；不在台灣範圍內就放棄。"""
    if 118 <= lat <= 122.3 and 21.5 <= lng <= 26.6:
        lat, lng = lng, lat
    return (lat, lng) if 21.5 <= lat <= 26.6 and 118 <= lng <= 122.3 else None


def _floats(raw: str) -> list[float]:
    return [float(x) for x in re.findall(r"\d+\.\d+|\d+", raw or "")]


def _coords(p: ET.Element, props: dict[str, str]) -> tuple[float, float] | None:
    node = p.find(f"{KML}Point/{KML}coordinates")
    candidates: list[list[float]] = []
    if node is not None and node.text:
        candidates.append(_floats(node.text)[:2])
    candidates += [_floats(props.get(k, ""))[:2] for k in ("緯經度", "經緯度")]
    candidates.append(_floats(props.get("緯度", ""))[:1] + _floats(props.get("經度", ""))[:1])
    candidates.append(_floats(props.get("unnamed (5)", ""))[:1] + _floats(props.get("unnamed (6)", ""))[:1])
    for c in candidates:
        if len(c) == 2 and (got := pair(c[0], c[1])):
            return got
    return None


def _first(props: dict[str, str], keys: Iterable[str]) -> str:
    return next((v for k in keys if (v := props.get(k, "").strip())), "")


def html_fields(description: str) -> dict[str, str]:
    """林業保育署把欄位寫在說明的 HTML 表格裡，一列兩格：欄名、內容。"""
    pairs = re.findall(r"<td[^>]*>([^<]*)</td>\s*<td[^>]*>([^<]*)</td>", description)
    return {re.sub(r"\s+", "", k): html.unescape(v).replace("<Null>", "").strip() for k, v in pairs}


def placemarks(kml: bytes) -> Iterator[tuple[dict[str, str], str, str, tuple[float, float] | None]]:
    for p in ET.fromstring(kml).iter(f"{KML}Placemark"):
        props: dict[str, str] = {}
        for i, d in enumerate(p.iter(f"{KML}Data")):
            v = d.find(f"{KML}value")
            key = re.sub(r"\s+", "", d.get("name") or "")
            key = re.sub(r"[A-Za-z' ]{4,}.*$", "", key) or key  # 屏東欄名中英夾雜，只留中文
            key = {"緯經度latitude": "緯經度"}.get(key, key)
            props[key or f"unnamed ({i})"] = (v.text or "") if v is not None else ""
        yield props, (p.findtext(f"{KML}name") or "").strip(), (p.findtext(f"{KML}address") or "").strip(), _coords(p, props)


Mark = tuple[dict[str, str], str, str, tuple[float, float] | None]
ADDRESS_PARTS = (("縣市", ""), ("鄉鎮市區", ""), ("村里別", ""), ("地址(街道名稱)", ""), ("地址(巷)", "巷"), ("地址(弄)", "弄"), ("地址(號)", "號"))


def csv_marks(text: str) -> Iterator[Mark]:
    """縣市警察局的 CSV：地址有的是一欄，有的拆成街、巷、弄、號。"""
    for r in csv.DictReader(io.StringIO(text.lstrip("\ufeff"))):
        props = {re.sub(r"\s+", "", k or ""): (v or "").strip() for k, v in r.items() if not isinstance(v, list)}
        if "地址" not in props:
            props["地址"] = "".join(props.get(k, "") + tail for k, tail in ADDRESS_PARTS if props.get(k))
            if props.get("地址(附號)"):
                props["地址"] += f"之{props['地址(附號)'].removeprefix('之')}"
        both, single = _floats(props.get("緯經度", ""))[:2], [*_floats(props.get("緯度", ""))[:1], *_floats(props.get("經度", ""))[:1]]
        xy = next((pair(c[0], c[1]) for c in (both, single) if len(c) == 2), None)
        yield props, "", "", xy


def parse_airraid(
    kml: bytes, county: str, bounds: Boundaries, cache: dict[str, tuple[float, float]]
) -> tuple[list[AirRaid], Counter[str]]:
    return parse_marks(placemarks(kml), county, bounds, cache)


def parse_marks(
    marks: Iterable[Mark], county: str, bounds: Boundaries, cache: dict[str, tuple[float, float]]
) -> tuple[list[AirRaid], Counter[str]]:
    rows: list[AirRaid] = []
    dropped: Counter[str] = Counter()
    seen: set[tuple[str, float | None, float | None]] = set()
    for props, title, addr_tag, xy in marks:
        props = {re.sub(r"^unnamed\((\d+)\)$", r"unnamed (\1)", k): v for k, v in props.items()}
        raw_addr = next((v for v in [props.get(k, "") for k in ADDR_KEYS] + [addr_tag] if clean_address(v)), "") or (title if re.search(r"[路街巷村里].*號", title) else "")
        address = clean_address(raw_addr)
        if not props and not address:
            dropped["不是避難點的圖形"] += 1
            continue
        raw_name = " ".join(props.get(k, "") for k in NAME_KEYS)
        if is_military(raw_name, title, raw_addr, props.get("備註", "")):
            dropped["軍事相關"] += 1
            continue
        quality, reason = Quality.OK, ""
        if xy is None and (hit := cache.get(address)):
            xy, quality, reason = hit, Quality.APPROX, "官方檔沒有座標，由地址換算"
        name = next((n for k in NAME_KEYS if (n := public_name(props.get(k, "")))), "") or (
            "" if title.endswith("分局") else public_name(title)
        )  # 圖釘標題若是轄管分局，不能當成地點名稱
        a_county, a_town = bounds.split(address)
        if xy is None:
            quality, reason = Quality.BAD, "沒有座標"
        elif bounds.near(county, *xy) is False:
            quality, reason = Quality.BAD, "座標不在該縣市"
        elif a_county == county and a_town and bounds.near(county + a_town, *xy) is False:
            quality, reason = Quality.BAD, "座標不在地址的鄉鎮市區"
        key = (address or name, xy[0] if xy else None, xy[1] if xy else None)
        if key in seen:
            dropped["重複"] += 1
            continue
        seen.add(key)
        rows.append(
            AirRaid(
                county=county, town=a_town, name=name, address=address,
                floor=to_floor(_first(props, FLOOR_KEYS)), capacity=to_int(_first(props, CAP_KEYS)),
                lat=round(xy[0], 6) if xy else None, lng=round(xy[1], 6) if xy else None,
                quality=quality, reason=reason,
            )
        )
    return rows, dropped


def _decimals(raw: str) -> int:
    return len(raw.strip().rstrip("0").partition(".")[2])


def strip_town(address: str, town: str) -> str:
    """地址開頭重複的縣市、鄉鎮市區拿掉，畫面會另外接上。只拿掉和欄位一致的部分。"""
    county, district = town[:3], town[3:]
    rest = address
    # 升格前的舊名（桃園縣觀音鄉）和現在的欄位（桃園市觀音區）指同一個地方
    for stem, tails in ((county[:2], "縣市"), (district[:-1], "鄉鎮市區")):
        if len(stem) >= 2 and re.match(rf"{re.escape(stem)}[{tails}]", norm(rest)):
            rest = rest[len(stem) + 1:]
    if len(district) == 2 and norm(rest).startswith(district):  # 東區、北區這種兩個字的
        rest = rest[2:]
    return rest or address


def _second_header(name: str | None) -> str:
    """官方檔的欄名有大小寫、全形、空白的差別，先統一成「座標x」「座標y」這種寫法。"""
    text = re.sub(r"[\s\"\ufeff]", "", unicodedata.normalize("NFKC", name or "")).lower()
    if m := re.fullmatch(r".*?(?:座標|坐標)[^xy]*([xy])[^xy]*|([xy])[^xy]*(?:座標|坐標).*", text):
        return f"座標{m.group(1) or m.group(2)}"
    return text


def parse_second_list(text: str, county: str, bounds: Boundaries, note: str) -> list[AirRaid]:
    """「北市警政APP_防空避難設備位置」：名稱欄是類別，場所名稱才是名字。座標不對的不用。"""
    rows: list[AirRaid] = []
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    raw = list(reader.fieldnames or [])
    reader.fieldnames = [_second_header(h) for h in raw]
    if lost := {"行政區", "名稱", "地址", "地下層數位址", "容納人數", "座標x", "座標y", "場所名稱"} - set(reader.fieldnames):
        raise ValueError(f"缺欄位 {sorted(lost)}，官方檔的欄位是 {raw[:20]}")
    for r in reader:
        kind, place, town = r["名稱"].strip(), r["場所名稱"].strip(), r["行政區"].strip()
        address = clean_address(r["地址"])
        try:
            xy = pair(float(r["座標y"]), float(r["座標x"]))
        except ValueError:
            xy = None
        if xy is None or not address or is_military(place, address) or bounds.near(county, *xy) is False:
            continue
        name = public_name(place)
        if kind == "捷運車站":
            name = place if place.startswith("捷運") else f"捷運{place}"
        rows.append(AirRaid(
            county=county, town=town, name=name or kind, address=address, floor=to_floor(r["地下層數位址"]),
            capacity=to_int(r["容納人數"]), lat=round(xy[0], 6), lng=round(xy[1], 6), note=note,
        ))
    return rows


def parse_shelters(text: str, bounds: Boundaries) -> tuple[list[Shelter], Counter[str]]:
    rows: list[Shelter] = []
    dropped: Counter[str] = Counter()
    for r in csv.DictReader(io.StringIO(text.lstrip("\ufeff"))):
        name, town = r["避難收容處所名稱"].strip(), norm(r["縣市及鄉鎮市區"])
        address = strip_town(re.sub(r"\s+", "", r["避難收容處所地址"]), town)
        if is_military(name, address):
            dropped["軍事相關"] += 1
            continue
        lat_s, lng_s = r["緯度"].strip(), r["經度"].strip()
        try:
            xy = pair(float(lat_s), float(lng_s))
        except ValueError:
            xy = None
        quality, reason = Quality.OK, ""
        if xy is None:
            quality, reason = Quality.BAD, "座標缺漏或超出台灣"
        elif _decimals(lat_s) <= 1 or _decimals(lng_s) <= 1:
            quality, reason = Quality.BAD, "座標只填到整數或一位小數"
        elif bounds.near(town, *xy) is False:
            quality, reason = Quality.BAD, "座標不在該鄉鎮市區"
        elif lat_s.partition(".")[2] == lng_s.partition(".")[2]:
            quality, reason = Quality.BAD, "經緯度小數完全相同，疑似誤填"
        elif _decimals(lat_s) <= 3 and _decimals(lng_s) <= 3:
            quality, reason = Quality.APPROX, "座標只到百公尺級"
        rows.append(
            Shelter(
                sid=int(r["序號"]), town=town, address=address, name=name,
                capacity=to_int(r["預計收容人數"]), hazards=r["適用災害類別"].strip(),
                indoor=r["室內"] == "是", outdoor=r["室外"] == "是", weak=r["適合避難弱者安置"] == "是",
                lat=round(xy[0], 6) if xy else None, lng=round(xy[1], 6) if xy else None,
                quality=quality, reason=reason,
            )
        )
    return rows, dropped


def parse_signals(kml: bytes) -> list[Signal]:
    """林業保育署可通訊點 KML。欄位名稱依資料集說明，真檔第一次匯入時由測試把關筆數。"""
    out: list[Signal] = []
    for (props, title, _, xy), mark in zip(placemarks(kml), ET.fromstring(kml).iter(f"{KML}Placemark")):
        props = {**html_fields(mark.findtext(f"{KML}description") or ""), **props}
        if xy is None:
            xy = pair(*(_floats(props.get("北緯", "")) + _floats(props.get("東經", "")) + [0, 0])[:2])
        if xy is None:
            continue
        carriers = "、".join(
            label for label, keys in (("中華", ("中華電",)), ("遠傳", ("遠傳電", "遠傳")), ("台灣大", ("台灣大", "台哥大")))
            if _first(props, keys) not in ("", "0", "無", "X", "x", "否", "N")
        )
        out.append(
            Signal(
                name=props.get("名稱", "") or title or "可通訊點", place=props.get("標示地", ""),
                county=props.get("縣市", ""), carriers=carriers, note=props.get("備註", "")[:80],
                lat=round(xy[0], 6), lng=round(xy[1], 6),
            )
        )
    return out
