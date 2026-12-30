// 讀取點位、行政區界和手冊。防空避難點依縣市分檔，用到才載入。
import { en, t, zh } from './i18n.js';
import { esc, inGeometry, norm } from './util.js';

export const db = { shelters: [], noloc: [], signals: [], index: [], sources: {}, handbook: null, english: null, towns: [], air: new Map() };
const COUNTY_CACHE = 'survival-county';
const pending = new Map();

async function json(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(t('{path} 讀取失敗（{status}）', { path, status: res.status }));
  return res.json();
}

export async function loadCore() {
  const [s, sig, idx, src, hb, topo, eng] = await Promise.all(
    ['shelters', 'signals', 'airraid-index', 'sources', 'handbook', 'towns-10t', 'en'].map((n) => json(`data/${n}.json`)));
  Object.assign(db, { shelters: s.rows, noloc: s.noloc, signals: sig.rows, index: idx, sources: src, handbook: hb, english: eng });
  db.towns = window.topojson.feature(topo, topo.objects.towns).features.map((f) => {
    const polys = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    const big = polys.reduce((a, b) => (b[0].length > a[0].length ? b : a))[0];
    const box = (ring) => ring.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [999, 999, -999, -999]);
    const all = box(polys.flatMap((p) => p[0])), b = box(big);
    return { county: norm(f.properties.COUNTYNAME), name: norm(f.properties.TOWNNAME), en: f.properties.TOWNENG, countyEn: f.properties.COUNTYENG, code: f.properties.COUNTYCODE, geometry: f.geometry, box: all, center: [(b[1] + b[3]) / 2, (b[0] + b[2]) / 2] };
  });
}

export const townAt = (lat, lng) =>
  db.towns.find((t) => lng >= t.box[0] && lng <= t.box[2] && lat >= t.box[1] && lat <= t.box[3] && inGeometry(t.geometry, lng, lat)) || null;

// 英文地名用國土測繪中心界線檔裡的官方譯名，後面並列中文
export const townText = (at, both = true) => (!at ? '' : !en() ? at.county + at.name : `${at.en}, ${at.countyEn}${both ? ` ${at.county}${at.name}` : ''}`);
export const townHtml = (at, both = true) => (!at ? '' : esc(townText(at, false)) + (en() && both ? ` ${zh(at.county + at.name)}` : ''));
export const countyHtml = (name) => (en() ? `${esc(db.towns.find((x) => x.county === name)?.countyEn ?? '')} ${zh(name)}` : esc(name));

export function loadCounty(code) {
  if (db.air.has(code)) return Promise.resolve(db.air.get(code));
  if (!pending.has(code)) {
    pending.set(code, json(`data/airraid/${code}.json`).then((rows) => { db.air.set(code, rows); return rows; }).finally(() => pending.delete(code)));
  }
  return pending.get(code);
}

export const countiesNear = (s, w, n, e) =>
  db.index.filter((c) => c.bbox && c.bbox[0] <= n && c.bbox[2] >= s && c.bbox[1] <= e && c.bbox[3] >= w);

// 每一筆的來源和資料日期，點開和「附近」都看得到
export function originHtml(kind, lat, lng, old = '') {
  const line = (agency, date) => t('資料：{agency}，{date}', { agency, date: esc(asOf(date)) });
  if (kind !== 'airraid') { const s = db.sources[kind]; return line(esc(t(s.agency)), s.as_of); }
  const c = old ? null : db.index.find((x) => x.county === townAt(lat, lng)?.county && x.bbox);
  return c?.fresh ? line(t('{county}警察局', { county: countyHtml(c.county) }), c.as_of) : line(t('內政部警政署'), old || c?.as_of || db.sources.airraid.as_of);
}
// 「2026-12-29 下載」這類日期後面的中文
export const asOf = (text) => (en() ? text.replace(' 下載', ' (downloaded)').replace('連線時即時取得', 'live') : text);
// 每月自動更新的來源，超過 45 天沒有檢查就是排程停了
export const overdue = (s, now = Date.now()) => !!s.checked && now - Date.parse(s.checked) > 45 * 864e5;

export const canKeepOffline = () => 'caches' in window && 'serviceWorker' in navigator && !!navigator.serviceWorker.controller;
export async function keptCounties() {
  if (!('caches' in window)) return new Set();
  try {
    if (!(await caches.has(COUNTY_CACHE))) return new Set(); // open 會順手建一個空的
    const keys = await (await caches.open(COUNTY_CACHE)).keys();
    return new Set(keys.map((r) => r.url.match(/airraid\/(\d+)\.json/)?.[1]).filter(Boolean));
  } catch { return new Set(); }
}
export async function keepCounty(code) {
  const url = `data/airraid/${code}.json`;
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`下載失敗（${res.status}）`);
  await (await caches.open(COUNTY_CACHE)).put(url, res.clone());
  db.air.set(code, await res.json());
}
export async function dropKept() {
  if ('caches' in window) await Promise.all([COUNTY_CACHE, 'survival-tiles', 'survival-drill'].map((n) => caches.delete(n)));
}
// 全部清除：連離線網頁也拿掉，下次連上網會重新存
export async function dropAll() {
  try { for (const k of ['survival-drill.v1', 'survival-tour.v1']) localStorage.removeItem(k); } catch { /* 無痕模式沒有東西可刪 */ } // 演練進度、看過操作教學沒有
  if ('caches' in window) await Promise.all((await caches.keys()).filter((n) => n.startsWith('survival-')).map((n) => caches.delete(n)));
  if ('serviceWorker' in navigator) await (await navigator.serviceWorker.getRegistration())?.unregister();
}
