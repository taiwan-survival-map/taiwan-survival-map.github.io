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

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "01_src"))

import build_data  # noqa: E402
import build_handbook  # noqa: E402
import fetch_data  # noqa: E402
from build_data import CODES, UNCONFIRMED  # noqa: E402
from geo import Boundaries  # noqa: E402
import snapshot  # noqa: E402
from models import AirRaid
from normalize import PERSON, csv_marks, parse_marks, is_military, parse_shelters, parse_signals, public_name, to_floor  # noqa: E402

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
        assert len(rows) == c["n"]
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
    listed = {k: set(re.findall(r"'([a-z0-9.-]+)'", v)) for k, v in re.findall(r"(auto|tap|link): \[(.*?)\]", privacy)}
    code = "".join(p.read_text(encoding="utf-8") for p in [*sorted((site / "js").glob("*.js")), site / "sw.js"] if p.name != "privacy.js")
    code = re.sub(r'"[^"]*LICENSE[^"]*"', "", code)
    used = set(re.findall(r"https?://([a-z0-9.-]+)", code)) | set(re.findall(r"hostname === '([a-z0-9.-]+)'", code))
    assert used == listed["auto"] | listed["tap"] | listed["link"]
    csp = re.search(r'Content-Security-Policy" content="([^"]+)"', (site / "index.html").read_text(encoding="utf-8")).group(1)
    assert set(re.findall(r"https?://([a-z0-9.-]+)", csp)) == listed["auto"]
    for name in ("GitHub", "國土測繪中心", "Google"):
        assert name in privacy


def test_taipei_metro_stations_are_not_lost() -> None:
    """2026-12-29 換臺北市新檔時掉了 35 座捷運站。這些是最大的地下避難點，每次更新都要還在，並註明依據。"""
    official = build_data.load(AirRaid, ROOT / "02_data" / "snapshot" / "airraid" / "臺北市.csv")
    full = build_data.add_supplement("臺北市", official)
    assert build_data.add_supplement("臺北市", full) == full  # 不會重複加
    rest = [r for r in official if not ("捷運" in r.name and "站" in r.name)]
    assert len(build_data.add_supplement("臺北市", rest)) == len(rest) + 42
    shown = {r[2]: r for r in load("airraid/63000.json")}
    assert {"捷運台北車站", "捷運龍山寺站", "西門捷運站", "捷運南港站"} <= shown.keys()
    assert "8 月清冊" in shown["捷運台北車站"][7] and len(shown["西門捷運站"]) == 7
