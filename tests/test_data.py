"""資料正確性：讀網站實際會用的檔案，不用假資料充數。"""
from __future__ import annotations

import csv
import io
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "01_src"))

import build_data  # noqa: E402
import build_handbook  # noqa: E402
import fetch_data  # noqa: E402
from build_data import CODES, UNCONFIRMED  # noqa: E402
from geo import Boundaries  # noqa: E402
import snapshot  # noqa: E402
from review_second_list import same_building, split  # noqa: E402
from models import AirRaid
from normalize import PERSON, csv_marks, parse_marks, parse_second_list, is_military, parse_shelters, parse_signals, public_name, strip_town, to_floor  # noqa: E402

DATA = ROOT / "site" / "data"
# 2026-12-27 民眾在開放平臺回報、座標明顯有誤的官方序號
REPORTED = {5295, 5296, 5297, 5298, 5299, 5300, 5301, 5303, 5304, 5305, 5306, 5307, 5311, 5312, 1619, 1620, 1621, 1622, 1623, 388,
            1490, 1492, 1508, 2793, 3246, 3301, 3352, 4361, 4775, 5101, 5334, 5510, 693, 792, 810, 3083, 5031}


def load(name: str):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def bounds() -> Boundaries:
    return Boundaries(DATA / "towns-10t.json")


def test_reported_bad_shelters_are_not_on_map() -> None:
    report = json.loads((ROOT / "02_data" / "data_quality.json").read_text(encoding="utf-8"))
    assert REPORTED <= {row[0] for row in report["避難收容處所"]["座標有誤清單"]}


def test_every_shelter_is_in_its_town(bounds: Boundaries) -> None:
    rows = load("shelters.json")["rows"]
    assert len(rows) > 5000
    assert [r[2] for r in rows if bounds.near(r[3], r[0], r[1]) is False] == []


def test_every_airraid_point_is_in_its_county(bounds: Boundaries) -> None:
    index = load("airraid-index.json")
    assert {c["county"] for c in index} == set(bounds.counties) == set(CODES)
    for c in index:
        if not c["bbox"]:
            assert c["county"] in UNCONFIRMED
            continue
        rows = load(f"airraid/{c['code']}.json")
        assert sum(len(r) < 9 for r in rows) == c["n"]  # 現行清冊沒列的另外標，不算進數量
        assert all(bounds.near(c["county"], r[0], r[1]) for r in rows), c["county"]


def test_signals_have_name_carrier_and_right_county(bounds: Boundaries) -> None:
    rows = load("signals.json")["rows"]
    assert len(rows) >= 1000
    assert [r for r in rows if not r[2] or r[2] == "可通訊點"] == []
    assert sum(bool(r[5]) for r in rows) > len(rows) * 0.9
    assert {c for r in rows for c in r[5].split("、")} <= {"中華", "遠傳", "台灣大", ""}
    assert [r for r in rows if bounds.near(r[4], r[0], r[1]) is False] == []


def test_no_military_site_but_place_names_survive() -> None:
    names = [r[2] for r in load("shelters.json")["rows"]] + [r[0] for r in load("shelters.json")["noloc"]]
    assert not [n for n in names if is_military(n)]
    assert is_military("○○營區") and is_military("陸軍某旅")
    for ok in ("高雄市左營區公所", "臺南市新營區新營國民小學", "臺南市將軍區廣安宮", "國軍高雄總醫院", "空軍一村"):
        assert not is_military(ok), ok


def test_no_personal_data() -> None:
    for path in [*DATA.rglob("*.json"), *(ROOT / "02_data").rglob("*.csv")]:
        text = path.read_text(encoding="utf-8")
        assert "管理人" not in text, path
        if path.name not in {"towns-10t.json", "handbook.json"}:
            assert not re.search(r"(?<![\d.])09\d{2}-?\d{3}-?\d{3}(?!\d)", text), f"{path} 有手機號碼"
    for r in csv.DictReader((ROOT / "02_data/snapshot/airraid/桃園市.csv").open(encoding="utf-8")):
        assert not re.search(r"\d{7,}", r["address"] + r["name"]), r
    for path in (ROOT / "02_data/snapshot/airraid").glob("*.csv"):
        assert not [r["name"] for r in csv.DictReader(path.open(encoding="utf-8")) if PERSON.match(r["name"]) or re.search("先生|小姐|女士", r["name"])], path


def test_held_counties_never_enter_the_repo(tmp_path: Path) -> None:
    """問 git 哪些檔案會進 repo，再確認裡面沒有授權未確認的縣市。"""
    git = ["git", f"--git-dir={tmp_path / 'g'}", f"--work-tree={ROOT}"]
    subprocess.run([*git, "init", "-q"], check=True, cwd=ROOT)
    out = subprocess.run([*git, "-c", "core.quotepath=off", "ls-files", "-o", "--exclude-standard"], check=True, cwd=ROOT, capture_output=True, text=True).stdout
    files = [ROOT / f for f in out.splitlines()]
    assert ROOT / "02_data/snapshot/airraid/臺北市.csv" in files
    banned = {f"{c}.csv" for c in UNCONFIRMED} | {f"{CODES[c]}.json" for c in UNCONFIRMED}
    assert not [f for f in files if f.name in banned or "held" in f.parts]
    for f in (f for f in files if f.parent.name == "airraid" and f.suffix == ".csv"):
        rows = list(csv.DictReader(f.open(encoding="utf-8")))
        assert not [r for r in rows if r["address"].startswith(tuple(UNCONFIRMED))], f
    assert all(c["bbox"] is None for c in load("airraid-index.json") if c["county"] in UNCONFIRMED)


@pytest.mark.parametrize("raw,want", [
    ("王大明", ""), ("王大明(某某塑膠公司)", "某某塑膠公司"), ("公寓-王大明", "公寓"), ("王大明住宅", ""),
    ("一般住宅-某某漆料公司", "某某漆料公司"), ("社會住宅", "社會住宅"), ("信義國小", "信義國小"), ("王大明先生住宅", ""),
])
def test_owner_names_are_removed(raw: str, want: str) -> None:
    assert public_name(raw) == want


def test_handbook_text_matches_source() -> None:
    md = (ROOT / "02_data" / "snapshot" / "handbook.md").read_text(encoding="utf-8")
    hb = load("handbook.json")
    assert hb == build_handbook.build(md)
    # 舊版這句會讓人以為 50 公尺就安全，手冊已在 2026-12-29 更正
    assert "離開 50 公尺以上" not in md and "離開 50 公尺以上" not in json.dumps(hb, ensure_ascii=False)
    assert "50 公尺內不用手機" in dict(hb["scenarios"]["war"]["first"])["看到未爆彈"]
    assert [c["title"] for c in hb["chapters"]] == re.findall(r"^## (.+)$", md, re.M)
    links = set(re.findall(r"\]\((https?://[^)\s]+)\)", md))
    html = "".join(c["html"] + "".join(s["html"] for s in c["sections"]) for c in hb["chapters"]).replace("&amp;", "&")
    assert len(links) > 80 and [u for u in links if u not in html] == []
    assert "@" not in re.sub(r"https?://\S+", "", md)


def test_sources_have_license_and_date() -> None:
    for key, s in load("sources.json").items():
        assert "開放授權" in s["license"] and s["url"].startswith("https://"), key
        assert s["as_of"] or s["shown"] == 0, key


@pytest.mark.parametrize("raw,want", [("B01", "B1"), ("1.0", "B1"), ("B01B02B03", "B1–B3"), ("地下1層", "B1"), ("", ""), ("1、2、3", "B1–B3")])
def test_floor(raw: str, want: str) -> None:
    assert to_floor(raw) == want


def test_bad_coordinates_are_caught(bounds: Boundaries) -> None:
    head = "序號,縣市及鄉鎮市區,村里,避難收容處所地址,經度,緯度,避難收容處所名稱,預計收容村里,預計收容人數,適用災害類別,管理人姓名,管理人電話,室內,室外,適合避難弱者安置\n"
    text = head + "\n".join([
        "1,臺北市大安區,,x,121.5434,25.0264,正常,,10,水災,某人,02-1,是,否,否",
        "2,臺北市大安區,,x,25.0264,121.5434,經緯度填反,,10,水災,某人,02-1,是,否,否",
        "3,嘉義縣大林鎮,,x,121.533012,25.042385,在別的縣市,,10,水災,某人,02-1,是,否,否",
        "4,高雄市美濃區,,x,0,22.866835,缺經度,,10,水災,某人,02-1,是,否,否",
    ])
    rows, _ = parse_shelters(text, bounds)
    assert [int(r.quality) for r in rows] == [0, 0, 2, 2]


def test_signal_parser_and_file_choice() -> None:
    """真檔還沒匯入過，這裡只驗欄位說明所列的格式。"""
    kml = """<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>1</name><ExtendedData>
      <Data name="名稱"><value>測試點</value></Data><Data name="縣市"><value>南投縣</value></Data><Data name="中華電"><value>V</value></Data>
      <Data name="遠傳電"><value></value></Data></ExtendedData><Point><coordinates>120.95,23.47,0</coordinates></Point></Placemark></Document></kml>"""
    [s] = parse_signals(kml.encode())
    table = "<table><tr><td>7</td></tr><tr><td>名稱</td>\n<td>某步道</td></tr><tr bgcolor='#D4E4F3'><td>遠傳電</td><td>遠傳電信</td></tr></table>"
    [t] = parse_signals(f'<kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name></name><description><![CDATA[{table}]]></description><Point><coordinates>121,24</coordinates></Point></Placemark></kml>'.encode())
    assert (t.name, t.carriers) == ("某步道", "遠傳")
    kmz = io.BytesIO()
    with zipfile.ZipFile(kmz, "w") as z:
        z.writestr("doc.kml", kml)
    assert fetch_data.unzip_kml(kmz.getvalue()) == fetch_data.unzip_kml(kml.encode()) == kml.encode()
    assert (s.name, s.carriers, s.lat, s.lng) == ("測試點", "中華", 23.47, 120.95)
    items = [{"FileName": f"山區手機可通訊點標示{n}"} for n in ("1131", "1131_SHP", "1151_SHP", "1151", "1142")]
    assert fetch_data.newest_kml(items)["FileName"].endswith("1151")


TAIPEI_CSV = """類別,建築物名稱,電腦編號,村里別,地址,緯經度,地下樓層數,可容納人數,轄管分局,備註
一般住宅,公寓,A1,大有里,臺北市大同區涼州街116號,"25.060459,121.509074",B01,42,大同分局,
一般住宅,王大明住宅,A2,大有里,臺北市大同區環河北路一段343號,"25.060258,121.508605",B01,234,大同分局,聯絡人王大明 0912555001
"""
CHANGHUA_CSV = """電腦編號,建築物名稱,縣市,鄉鎮市區,村里別,地址(街道名稱),地址(巷),地址(弄),地址(號),地址(附號),緯度,經度,地下避難樓層,容量人數,轄管分局,備註
J1,公寓,彰化縣,彰化市,西興里,西興東路,21,,7,2,24.076185,120.534584,1,24,彰化分局,
"""


CHIAYI_CSV = """"類別","建築物名稱","編號","地址-村里","地址","緯度","經度","地下樓層數","可容納人數","轄管分局","備註"
"一般住宅","公寓","C1","某里","嘉義市西區中山路1號","23.4801","120.4491","B01","30","第一分局",""
"""


def test_county_csv_formats(bounds: Boundaries) -> None:
    """標題列照 2026-12-29 讀到的官方檔；第二列的屋主是假的，用來確認姓名電話不會留下。"""
    (a, b), _ = parse_marks(csv_marks(TAIPEI_CSV), "臺北市", bounds, {})
    assert (a.town, a.name, a.address, a.floor, a.capacity, a.lat, a.lng, int(a.quality)) == ("大同區", "公寓", "臺北市大同區涼州街116號", "B1", 42, 25.060459, 121.509074, 0)
    assert b.name == "一般住宅" and "王大明" not in b.model_dump_json() and "0912" not in b.model_dump_json()
    [c], _ = parse_marks(csv_marks(CHANGHUA_CSV), "彰化縣", bounds, {})
    assert (c.address, c.floor, c.capacity, c.lat, int(c.quality)) == ("彰化縣彰化市西興里西興東路21巷7號之2", "B1", 24, 24.076185, 0)
    [d], _ = parse_marks(csv_marks(CHIAYI_CSV), "嘉義市", bounds, {})
    assert (d.address, d.floor, d.capacity, d.lat, d.lng, int(d.quality)) == ("嘉義市西區中山路1號", "B1", 30, 23.4801, 120.4491, 0)


def test_county_file_replaces_only_when_plausible(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(snapshot, "SNAP", tmp_path)
    head, row = TAIPEI_CSV.splitlines()[:2]
    many = lambda n, xy="25.060459,121.509074": "\n".join([head] + [row.replace("116號", f"{i}號").replace("25.060459,121.509074", xy) for i in range(1, n + 1)])  # noqa: E731
    old, _ = parse_marks(csv_marks(many(100)), "臺北市", Boundaries(DATA / "towns-10t.json"), {})
    path = tmp_path / "airraid" / "臺北市.csv"
    snapshot.write_csv(path, old)
    (tmp_path / "sources.json").write_text('{"airraid": {"as_of": "2025-06-19", "raw": 100, "dropped": {}}}', encoding="utf-8")
    before = path.read_bytes()
    for bad in (many(60), many(100, "23.5,120.4"), "a,b\n1,2\n"):  # 筆數大減、座標在別的縣市、格式全變
        with pytest.raises(ValueError):
            snapshot.save_airraid_county("臺北市", bad, "x")
    with pytest.raises(ValueError):
        snapshot.save_airraid_county("金門縣", many(100), "x")
    assert snapshot.save_airraid_county("臺北市", many(90), "x", write=False) == 90 and path.read_bytes() == before
    for n in (90, 95):  # 每個月換一次，總數不會越加越多
        assert snapshot.save_airraid_county("臺北市", many(n), "2027-01-02 下載") == n
        info = json.loads((tmp_path / "sources.json").read_text(encoding="utf-8"))["airraid"]
        assert info["as_of"] == "2025-06-19" and info["counties"]["臺北市"] == {"as_of": "2027-01-02 下載", "raw": n, "base": 100}


def test_privacy_page_lists_every_external_host() -> None:
    """隱私說明、CSP 和程式實際用到的外部主機要一致，之後加服務才不會忘了寫。"""
    site = ROOT / "site"
    privacy = (site / "js" / "privacy.js").read_text(encoding="utf-8")
    listed = {k: set(re.findall(r"'([a-z0-9.-]+)'", v)) for k, v in re.findall(r"(auto|tap|link|pay): \[(.*?)\]", privacy)}
    code = "".join(p.read_text(encoding="utf-8") for p in [*sorted((site / "js").glob("*.js")), site / "sw.js"] if p.name != "privacy.js")
    code = re.sub(r'"[^"]*LICENSE[^"]*"', "", code)
    used = set(re.findall(r"https?://([a-z0-9.-]+)", code)) | set(re.findall(r"hostname === '([a-z0-9.-]+)'", code))
    assert used - listed["pay"] == listed["auto"] | listed["tap"] | listed["link"]
    csp = re.search(r'Content-Security-Policy" content="([^"]+)"', (site / "index.html").read_text(encoding="utf-8")).group(1)
    assert set(re.findall(r"https?://([a-z0-9.-]+)", csp)) == listed["auto"]
    for name in ("GitHub", "國土測繪中心", "Google"):
        assert name in privacy


def test_taipei_metro_stations_are_not_lost() -> None:
    """2026-12-29 換臺北市新檔時掉了 35 座捷運站。這些是最大的地下避難點，每次更新都要還在，並註明依據。"""
    official = build_data.load(AirRaid, ROOT / "02_data" / "snapshot" / "airraid" / "臺北市.csv")
    path = build_data.SUPPLEMENT / "臺北市.csv"
    full = build_data.add_missing(official, path)
    assert build_data.add_missing(full, path) == full  # 不會重複加
    rest = [r for r in official if not ("捷運" in r.name and "站" in r.name)]
    added = build_data.add_missing(rest, path)[len(rest):]
    assert sum(bool(re.match("捷運.*站$", r.name)) for r in added) == 42
    shown = {r[2]: r for r in load("airraid/63000.json")}
    assert {"捷運台北車站", "捷運龍山寺站", "西門捷運站", "捷運南港站"} <= shown.keys()
    assert "8 月清冊" in shown["捷運台北車站"][7] and len(shown["西門捷運站"]) == 7


def spot(**kw: Any) -> AirRaid:
    return AirRaid(**{"county": "臺北市", "town": "大安區", "name": "一般住宅", "address": "臺北市大安區信義路四段6號", "capacity": 100, "lat": 25.03, "lng": 121.54, **kw})


def test_range_address_matches_both_ends() -> None:
    """遠東大飯店舊檔寫 205-207 號、8 月清冊寫 205 號和 207 號，是同一棟。"""
    a = build_data.keys(spot(county="臺北市", town="大安區", address="臺北市大安區敦化南路二段205-207號"))
    for n in (205, 207):
        assert build_data.key(spot(county="臺北市", town="大安區", address=f"敦化南路二段{n}號")) in a
    assert build_data.key(spot(county="臺北市", town="大安區", address="敦化南路二段201號")) not in a


def test_ledger_covers_every_source() -> None:
    """手冊加了新來源卻沒有登記原句，就要失敗。"""
    import ledger

    assert ledger.main() == 0


@pytest.mark.parametrize(("a", "b", "same"), [
    ("彰化縣彰化市光南里南郭路1段326號", "彰化縣彰化市南郭路一段326號", True),
    ("鹿港鎮頂厝里長安路125號", "彰化縣鹿港鎮長安路125號", True),
    ("彰化縣員林市中山路2段51、49號", "彰化縣員林市中山路二段51號", True),
    ("彰化縣鹿港鎮中正路588號", "彰化縣員林市中正路588號", False),
    ("彰化縣彰化市中山路2段187號", "彰化縣彰化市中山路3段187號", False),
])
def test_address_key(a: str, b: str, same: bool) -> None:
    ka, kb = (build_data.key(spot(county="彰化縣", town="", address=x)) for x in (a, b))
    assert (ka == kb) is same


def test_listed_needs_similar_size_when_only_near() -> None:
    now = build_data.Listed([spot(capacity=50)])
    near = {"address": "臺北市大安區信義路四段99號", "lat": 25.03005}
    assert now.has(spot(**near)) and not now.has(spot(**near, capacity=5000))  # 大型場所旁邊的小地下室不算同一處
    assert now.has(spot(capacity=5000)) and not now.has(spot(address="臺北市大安區信義路四段99號", lat=25.04))


def test_unlisted_points_are_flagged() -> None:
    """舊檔有、現行清冊沒有的大型或公共場所要標明，不能和現行避難點混在一起。"""
    for name, code in (("臺北市", "63000"), ("彰化縣", "10007"), ("嘉義市", "10020")):
        rows = load(f"airraid/{code}.json")
        old = [r for r in rows if len(r) > 8]
        assert old and all(r[8] == 1 and "去之前先確認" in r[7] for r in old)
        now = build_data.Listed([spot(county=name, town="", name=r[2], address=name + r[3], capacity=r[5], lat=r[0], lng=r[1]) for r in rows if len(r) < 9])
        assert not [r for r in old if now.has(spot(county=name, town="", name=r[2], address=name + r[3], capacity=r[5], lat=r[0], lng=r[1]))]
        assert next(c for c in load("airraid-index.json") if c["county"] == name)["n"] == len(rows) - len(old)


def test_shelter_address_has_no_repeated_town() -> None:
    rows = load("shelters.json")["rows"]
    assert not [r[3] + r[4] for r in rows if r[4].startswith((r[3], r[3][:3]))]
    assert strip_town("臺北市大同區長安西路37之1號", "臺北市大同區") == "長安西路37之1號"
    assert strip_town("觀音鄉樹林村1號", "桃園市觀音區") == "樹林村1號"
    assert strip_town("東區東門路1號", "臺南市東區") == "東門路1號" and strip_town("牡丹路93號", "屏東縣牡丹鄉") == "牡丹路93號"


SECOND_CSV = """項次,行政區,分局,名稱,里別,地址,地下層數位址,容納人數,座標x,座標y,場所名稱
1,南港區,南港分局,捷運車站,新富里,臺北市南港區研究院路一段1號,1、2、3,27596,121.616829,25.054857,南港展覽館站
2,大安區,大安分局,供公眾使用建築物,全安里,臺北市大安區敦化南路二段205號,1,13046,121.549533,25.026107,遠東大飯店
3,大安區,大安分局,一般住宅,某里,臺北市大安區信義路四段6號,1,100,121.54,25.03,王大明0912345678
"""


@pytest.mark.parametrize("header", ["座標X,座標Y", "座標x , 座標y ", "Ｘ座標,Ｙ座標", "座標(X),座標(Y)"])
def test_second_list_header_variants(bounds: Boundaries, header: str) -> None:
    """官方檔的欄名換過寫法，比對曾經因此停掉。"""
    assert len(parse_second_list(SECOND_CSV.replace("座標x,座標y", header), "臺北市", bounds, "依據")) == 3


def test_second_list_missing_column_says_what_it_got(bounds: Boundaries) -> None:
    with pytest.raises(ValueError, match="座標y.*經度"):
        parse_second_list(SECOND_CSV.replace("座標x,座標y", "經度,緯度"), "臺北市", bounds, "依據")


def test_second_list_only_reports(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, bounds: Boundaries) -> None:
    rows = parse_second_list(SECOND_CSV, "臺北市", bounds, "依據")
    assert [(r.name, r.floor, r.capacity) for r in rows] == [("捷運南港展覽館站", "B1–B3", 27596), ("遠東大飯店", "B1", 13046), ("一般住宅", "B1", 100)]
    assert "王大明" not in "".join(r.model_dump_json() for r in rows)
    monkeypatch.setattr(snapshot, "SNAP", tmp_path)
    monkeypatch.setattr(snapshot, "SUPPLEMENT", tmp_path / "none")
    monkeypatch.setattr(snapshot, "ROOT", tmp_path)
    snapshot.write_csv(tmp_path / "airraid" / "臺北市.csv", [spot()])
    with pytest.raises(ValueError):
        snapshot.compare_second_list("臺北市", SECOND_CSV, "依據")
    assert snapshot.compare_second_list("臺北市", SECOND_CSV, "依據", minimum=1, stations=1) == 2
    out = tmp_path / "02_data" / "verify" / "第二份清冊有現行沒有_臺北市.csv"
    assert "南港展覽館" in out.read_text(encoding="utf-8")


def test_update_failures_and_swings_are_visible(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(snapshot, "LOG", tmp_path / "update_log.json")
    monkeypatch.setattr(fetch_data, "SNAP", tmp_path)
    assert snapshot.log_update("shelter", "2027-01-02", 1000, 1020) == "" and fetch_data.check() == 0
    assert "變動大" in snapshot.log_update("嘉義市", "2027-01-02", 2530, 2101) and fetch_data.check() == 1
    assert "沒有成功" in snapshot.log_update("嘉義市", "2027-02-02", 2101, 2101, "ConnectError") and fetch_data.check() == 1
    snapshot.log_update("嘉義市", "2027-03-02", 2101, 2100)
    assert fetch_data.check() == 0


def test_august_places_are_shown_and_same_building_is_not_doubled() -> None:
    """2026-12-29 整份比對後補回的大型公共地點，每次更新都要還在；同一棟換門牌的不重複放。"""
    rows = load("airraid/63000.json")
    names = {r[2]: r for r in rows}
    for name in ("府前廣場地下停車場", "南港車站_高鐵", "大安森林公園地下停車場", "臺大醫院", "台北地下街", "松山車站", "國家圖書館"):
        assert "8 月清冊" in names[name][7] and "平時先去確認" in names[name][7], name
    verify = ROOT / "02_data" / "verify"
    skipped = build_data.load(AirRaid, verify / "第二份清冊_同一棟不補_臺北市.csv")
    added = {r.address for r in build_data.load(AirRaid, build_data.SUPPLEMENT / "臺北市.csv")}
    assert skipped and not {r.address for r in skipped} & added


def test_same_building_rule_is_strict() -> None:
    now = spot(address="臺北市內湖區星雲街152號", floor="B3", capacity=3136)
    same = spot(address="臺北市內湖區星雲街158號", floor="B3", capacity=6433, lat=25.0303)
    assert same_building(same, now)
    assert not same_building(same.model_copy(update={"capacity": 6500}), now)  # 人數對不上
    assert not same_building(same.model_copy(update={"floor": "B1"}), now)  # 樓層不同
    assert not same_building(same.model_copy(update={"lat": 25.0320}), now)  # 太遠
    assert split([same], [now]) == ([], [(same, now)]) and split([same], []) == ([same], [])


def test_handbook_lists_and_tables_are_not_glued() -> None:
    """「懷疑自己站在雷區」曾經和上一段黏成一段。原稿有幾個項目、幾列表格，網頁就要有幾個。"""
    text = build_handbook.SRC.read_text(encoding="utf-8")
    book = build_handbook.build(text)
    pages = [book["intro"]] + [c["html"] for c in book["chapters"]] + [s["html"] for c in book["chapters"] for s in c["sections"]]
    joined = "\n".join(pages)
    assert joined.count("<li>") == len(re.findall(r"^\s*(?:[-*+]|\d+\.)\s", text, flags=re.M))
    assert joined.count("<tr>") == len(re.findall(r"^\|(?!\s*:?-)", text, flags=re.M))
    assert not re.search(r"(?:^|>|\n)\s*(?:[-*+]|\d+\.) |\*\*", joined)


def test_tidy_lists_changes_spacing_only() -> None:
    text = "- 甲\n\n  續段\n- 乙\n\n一般段落\n- 丙"
    assert "".join(build_handbook.tidy_lists(text).split()) == "".join(text.split())
    assert build_handbook.to_html(text).count("<li>") == 3


def test_quake_chapter_never_reuses_the_air_raid_action() -> None:
    """空襲往地下室走，地震就地躲。兩邊的第一個動作不能混用，分歧要並列。"""
    md = (ROOT / "02_data" / "snapshot" / "handbook.md").read_text(encoding="utf-8")
    quake = md.split("\n## 地震\n", 1)[1].split("\n## ", 1)[0]
    first = dict(load("handbook.json")["scenarios"]["quake"]["first"])
    assert not [k for k, v in first.items() if "地下室" in v or "避難點" in v or "收容" in v]
    assert "地震搖晃時就地躲，不往地下室跑" in quake
    assert first["海邊強烈搖晃、海水急退"] == dict(load("handbook.json")["scenarios"]["coast"]["first"])["海邊強烈搖晃、海水急退"]
    conflicts = quake.split("### 地震的官方說法不同", 1)[1].split("\n### ", 1)[0]
    for topic in ("往外跑還是就地躲", "先開門", "先關火、關瓦斯", "能不能站在騎樓下", "停車後留不留在車內", "海邊先躲還是先跑"):
        assert f"| {topic} |" in conflicts
