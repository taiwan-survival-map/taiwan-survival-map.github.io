// 地圖：線上用國土測繪中心圖磚，離線改用內建行政區界。點太多時合併成數字。
import { db, countiesNear, loadCounty } from './data.js';
import { en, t } from './i18n.js';
import { esc } from './util.js';

const L = window.L;
export const KINDS = {
  airraid: { label: '防空避難', color: '#d9480f', split: 16 },
  shelter: { label: '收容處所', color: '#0b62a8', split: 13 },
  signal: { label: '可通訊點', color: '#7a3fb0', split: 11 },
};
const TILES = 'https://wmts.nlsc.gov.tw/wmts/EMAP5_OPENDATA/default/GoogleMapsCompatible/{z}/{y}/{x}';
const CELL = 72;
const on = { airraid: false, shelter: true, signal: false };
let near = null; // 清單上編號的點 { kind, rows }
let credit, map, canvas, points, bounds, labels, numbers, here, ring, mine, onPick, onTap, onNotice;
let tilesOk = 0, tilesBad = 0, drawId = 0;

export function init(el, handlers) {
  ({ onPick, onTap, onNotice } = handlers);
  map = L.map(el, { zoomControl: false, minZoom: 7, maxZoom: 18, attributionControl: false, preferCanvas: true });
  map.fitBounds([[21.85, 119.9], [25.35, 122.05]], { paddingTopLeft: [0, innerWidth < 900 ? 112 : 70], paddingBottomRight: [0, 16] });
  map.setMaxBounds([[19.5, 115.5], [28.5, 125]]);
  credit = L.control.attribution({ position: 'topright', prefix: false }).addTo(map);
  drawCredit();
  map.createPane('area').style.zIndex = 250;
  canvas = L.canvas({ padding: 0.3, tolerance: 8 });
  bounds = L.geoJSON(db.towns.map((t) => ({ type: 'Feature', geometry: t.geometry })), {
    pane: 'area', renderer: L.canvas({ pane: 'area', padding: 0.3 }), interactive: false,
    style: { weight: 1, fillOpacity: 1, ...landColors() },
  }).addTo(map);
  labels = L.layerGroup().addTo(map);
  points = L.layerGroup().addTo(map);
  numbers = L.layerGroup().addTo(map);
  mine = L.layerGroup().addTo(map);
  const tiles = L.tileLayer(TILES, { maxNativeZoom: 15, maxZoom: 18, minZoom: 7 });
  tiles.on('tileload', () => { tilesOk++; setOffline(false); });
  tiles.on('tileerror', () => { tilesBad++; if (!tilesOk || !navigator.onLine) setOffline(true); });
  setOffline(true);
  tiles.addTo(map);
  map.on('moveend', draw);
  map.on('click', (e) => onTap(e.latlng.lat, e.latlng.lng));
  draw();
  return map;
}

let credited = '';
function drawCredit() {
  if (credited) credit.removeAttribution(credited);
  credited = `${t('底圖')} © <a href="https://maps.nlsc.gov.tw/" target="_blank" rel="noopener">${en() ? 'NLSC, Taiwan' : '內政部國土測繪中心'}</a>`;
  credit.addAttribution(credited);
}
// 換語言時，地圖上的地名、按鈕說明和底圖來源跟著換
export function relabel() { drawCredit(); return draw(); }

// canvas 認不得 CSS 變數，先讓瀏覽器換算成實際顏色
function landColors() {
  const probe = document.body.appendChild(document.createElement('i'));
  const read = (name) => { probe.style.color = `var(${name})`; return getComputedStyle(probe).color; };
  const colors = { color: read('--line-map'), fillColor: read('--land') };
  probe.remove();
  return colors;
}
export const recolor = () => bounds.setStyle(landColors());

function setOffline(state) {
  const el = map.getContainer();
  if (el.classList.contains('offline-base') === state) return;
  el.classList.toggle('offline-base', state);
  bounds.setStyle({ fillOpacity: state ? 1 : 0, opacity: state ? 1 : 0.35 });
  drawLabels();
}
export const isOfflineBase = () => map.getContainer().classList.contains('offline-base');

function drawLabels() {
  labels.clearLayers();
  if (!isOfflineBase()) return;
  const z = map.getZoom(), view = map.getBounds();
  const item = (ll, text, cls) => L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: `area-label ${cls}`, html: text, iconSize: [90, 18] }) }).addTo(labels);
  const two = (english, chinese) => (en() ? `${esc(english)}${z >= 11 || z < 10 ? `<br><span lang="zh-Hant">${esc(chinese)}</span>` : ''}` : esc(chinese));
  if (z >= 10) db.towns.filter((x) => view.contains(x.center)).forEach((x) => item(x.center, two(x.en.replace(/ (District|Township|City)$/, ''), x.name), ''));
  else {
    const seen = new Map();
    db.towns.forEach((x) => { const s = seen.get(x.county) || [0, 0, 0]; seen.set(x.county, [s[0] + x.center[0], s[1] + x.center[1], s[2] + 1, x.countyEn]); });
    if (z >= 8) seen.forEach(([a, b, n, english], name) => item([a / n, b / n], two(english, name), 'county'));
  }
}

function bubble(lat, lng, n, kind, zoomTo) {
  const size = n > 999 ? 46 : n > 99 ? 40 : 34;
  const label = t('{kind} {n} 處，按一下放大', { kind: t(KINDS[kind].label), n });
  L.marker([lat, lng], { title: label, alt: label, icon: L.divIcon({ className: `bubble ${kind}`, html: n > 9999 ? (en() ? `${Math.round(n / 1000)}k` : `${(n / 10000).toFixed(1)}萬`) : String(n), iconSize: [size, size] }) })
    .on('click', () => go(lat, lng, Math.min(zoomTo, 18))).addTo(points);
}

function drawKind(rows, kind) {
  const z = map.getZoom(), view = map.getBounds().pad(0.05), k = KINDS[kind];
  const s = view.getSouth(), n = view.getNorth(), w = view.getWest(), e = view.getEast();
  const cells = new Map();
  for (const r of rows) {
    if (kind === 'airraid' && r[8] === 1 && z < k.split) continue; // 現行清冊沒列的，不算進合併的數字
    if (r[0] < s || r[0] > n || r[1] < w || r[1] > e) continue;
    const p = map.project([r[0], r[1]], z);
    const key = z >= k.split ? r : `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
    const c = cells.get(key);
    if (c) { c.n++; c.lat += r[0]; c.lng += r[1]; } else cells.set(key, { n: 1, lat: r[0], lng: r[1], r });
  }
  cells.forEach((c) => {
    if (c.n > 1) return bubble(c.lat / c.n, c.lng / c.n, c.n, kind, z + 2);
    const unlisted = kind === 'airraid' && c.r[8] === 1;
    L.circleMarker([c.r[0], c.r[1]], { renderer: canvas, radius: unlisted ? 7 : 8, weight: unlisted ? 3 : 2, color: unlisted ? k.color : '#fff', fillColor: unlisted ? '#fff' : k.color, fillOpacity: !unlisted && (c.r[6] === 1 || c.r[8] === 1) ? 0.55 : 1, bubblingMouseEvents: false })
      .on('click', () => onPick(kind, c.r)).addTo(points);
  });
}

export async function draw() {
  const id = ++drawId, z = map.getZoom(), b = map.getBounds();
  let air = [];
  if (on.airraid && z >= 11) {
    const got = await Promise.allSettled(countiesNear(b.getSouth(), b.getWest(), b.getNorth(), b.getEast()).map((c) => loadCounty(c.code)));
    if (id !== drawId) return;
    air = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
    onNotice(got.some((g) => g.status === 'rejected') ? t('這一帶的防空避難點還沒下載，連上網後再試。') : '');
  } else onNotice('');
  points.clearLayers(); drawNear();
  drawLabels();
  if (on.shelter) drawKind(db.shelters, 'shelter');
  if (on.signal) drawKind(db.signals, 'signal');
  if (on.airraid && z >= 11) drawKind(air, 'airraid');
  else if (on.airraid) db.index.filter((c) => c.bbox).forEach((c) => bubble((c.bbox[0] + c.bbox[2]) / 2, (c.bbox[1] + c.bbox[3]) / 2, c.n, 'airraid', 11));
}

// 「附近」清單的前幾名在地圖上標同樣的號碼。點還合併成數字時不標，免得和「幾處」混在一起
export function setNear(kind, rows) { near = kind ? { kind, rows } : null; drawNear(); }
function drawNear() {
  numbers.clearLayers();
  if (!near || !on[near.kind] || map.getZoom() < KINDS[near.kind].split) return;
  near.rows.forEach((r, i) => L.marker([r[0], r[1]], { zIndexOffset: 800 - i, title: t('最近第 {i}：{name}', { i: i + 1, name: r[2] }), icon: L.divIcon({ className: `num ${near.kind}`, html: String(i + 1), iconSize: [30, 30] }) })
    .on('click', () => onPick(near.kind, r)).addTo(numbers));
}
// 剛定位時，把自己和最近的幾處放進看得到的範圍
export function frame(from, rows) {
  if (!rows.length) return;
  const top = innerWidth < 900 ? 150 : 90;
  map.fitBounds([from, ...rows.map((r) => [r[0], r[1]])], { paddingTopLeft: [44, top], paddingBottomRight: [70, 34], maxZoom: 17, animate: false });
}

export const layers = () => ({ ...on });
export function setLayers(next) { Object.assign(on, next); return draw(); }

export function setHere(lat, lng, accuracy) {
  here?.remove(); ring?.remove();
  if (accuracy) ring = L.circle([lat, lng], { radius: accuracy, color: '#111', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map);
  here = L.marker([lat, lng], { zIndexOffset: 1000, interactive: false, keyboard: false, icon: L.divIcon({ className: 'here', html: '<i></i>', iconSize: [30, 30] }) }).addTo(map);
}
export function setMine(places) {
  mine.clearLayers();
  places.forEach((p, i) => p && L.marker([p.lat, p.lng], { zIndexOffset: 900, title: `${t('會合點 {i}', { i: i + 1 })} ${p.name}`, icon: L.divIcon({ className: 'meet', html: String(i + 1), iconSize: [30, 30] }) })
    .on('click', () => onPick('meet', [p.lat, p.lng, p.name, i])).addTo(mine));
}
// 演練用：收起真實點位和家人會合點，只畫假設的位置；結束時還原成原本的樣子
export function stage() {
  const saved = { ...on }, center = map.getCenter(), zoom = map.getZoom(), own = L.layerGroup().addTo(map);
  const real = [mine, numbers, here, ring, picked].filter((x) => x && map.hasLayer(x));
  real.forEach((x) => x.remove());
  setLayers({ airraid: false, shelter: false, signal: false });
  const pin = (lat, lng, text, title) => L.marker([lat, lng], { interactive: false, keyboard: false, title, icon: L.divIcon({ className: 'drill-pin', html: text, iconSize: [30, 30] }) }).addTo(own);
  return {
    show(spot) {
      own.clearLayers();
      refresh();
      if (!spot) return;
      pin(spot.lat, spot.lng, '', t('假設你在這裡'));
      pin(spot.to[0], spot.to[1], 'A', t('A 點'));
      map.fitBounds([[spot.lat, spot.lng], [spot.to[0], spot.to[1]]], { paddingTopLeft: [40, 110], paddingBottomRight: [40, 40], maxZoom: 17, animate: false });
    },
    end() { own.remove(); real.forEach((x) => x.addTo(map)); map.setView(center, zoom, { animate: false }); setLayers(saved); },
  };
}
let picked;
export function mark(lat, lng) {
  picked?.remove(); picked = null;
  if (lat != null) picked = L.circleMarker([lat, lng], { renderer: canvas, radius: 15, weight: 4, color: getComputedStyle(document.body).color, fill: false, interactive: false }).addTo(map);
}
export const zoom = () => map.getZoom();
export const refresh = () => map.invalidateSize({ pan: false });
// 手機上方被搜尋列蓋住，所以把目標放在看得到的那一塊正中間
export function go(lat, lng, zoom) {
  const z = zoom ?? Math.max(map.getZoom(), 14), shift = innerWidth < 900 ? 58 : 0;
  map.setView(map.unproject(map.project([lat, lng], z).subtract([0, shift]), z), z);
}
