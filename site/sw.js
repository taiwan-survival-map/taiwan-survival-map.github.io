// 離線用。此檔由 01_src/build_sw.py 產生，不要直接改 site/sw.js。
const SHELL = 'survival-shell-c733f0acef08';
const COUNTY = 'survival-county';
const TILES = 'survival-tiles';
const DRILL = 'survival-drill';
const TILE_LIMIT = 400;
const FILES = ["./", "data/airraid-index.json", "data/en.json", "data/handbook.json", "data/shelters.json", "data/signals.json", "data/sources.json", "data/towns-10t.json", "icons/icon-192.png", "icons/icon.svg", "js/app.js", "js/backup.js", "js/card.js", "js/data.js", "js/en.js", "js/english.js", "js/find.js", "js/i18n.js", "js/map.js", "js/mine.js", "js/privacy.js", "js/store.js", "js/support.js", "js/util.js", "kit/kit.css", "kit/kit.js", "manifest.webmanifest", "style.css", "vendor/leaflet.css", "vendor/leaflet.js", "vendor/topojson-client.min.js"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('survival-shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function tile(req) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') {
    // 只留使用者看過的範圍，太多就從最舊的開始丟
    cache.put(req, res.clone()).then(async () => {
      const keys = await cache.keys();
      await Promise.all(keys.slice(0, Math.max(0, keys.length - TILE_LIMIT)).map((k) => cache.delete(k)));
    }).catch(() => {});
  }
  return res;
}

async function county(req) {
  const cache = await caches.open(COUNTY);
  const hit = await cache.match(req, { ignoreSearch: true });
  try {
    const res = await fetch(req, hit ? { signal: AbortSignal.timeout(4000) } : {});
    if (res.ok && hit) await cache.put(req, res.clone()); // 下載過的縣市，有網路時順便更新
    return res.ok || !hit ? res : hit;
  } catch (err) {
    if (hit) return hit;
    throw err;
  }
}

// 演練檔案用到才存。有網路就拿新的，免得手冊更正了還練舊題目
async function drill(req) {
  const cache = await caches.open(DRILL), key = new URL(req.url).pathname;
  const hit = await cache.match(key);
  try {
    const res = await fetch(req, hit ? { signal: AbortSignal.timeout(4000) } : {});
    if (res.ok) await cache.put(key, res.clone());
    return res.ok || !hit ? res : hit;
  } catch (err) {
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET') return;
  if (url.hostname === 'wmts.nlsc.gov.tw') return e.respondWith(tile(request));
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/data/airraid/')) return e.respondWith(county(request));
  if (/\/drill\/[^/]+$/.test(url.pathname)) return e.respondWith(drill(request));
  e.respondWith(caches.open(SHELL).then(async (c) => (await c.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true })) || fetch(request)));
});
