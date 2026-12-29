// 純函式：距離、方位、座標轉換、文字處理。不碰畫面，方便測試。
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

export function distance(aLat, aLng, bLat, bLng) {
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const DIRS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
export function direction(aLat, aLng, bLat, bLng) {
  const y = Math.sin(rad(bLng - aLng)) * Math.cos(rad(bLat));
  const x = Math.cos(rad(aLat)) * Math.sin(rad(bLat)) - Math.sin(rad(aLat)) * Math.cos(rad(bLat)) * Math.cos(rad(bLng - aLng));
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { deg, name: DIRS[Math.round(deg / 45) % 8] };
}

export const formatDistance = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} 公尺` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} 公里`);

// WGS84 經緯度轉 TWD97 二度分帶。山區路標和紙本地圖常用這種座標。離島（東經 120 度以西）用 119 帶。
export function toTWD97(lat, lng) {
  const zone = lng < 120 ? 119 : 121;
  const a = 6378137, f = 1 / 298.257222101, k0 = 0.9999, x0 = 250000;
  const e2 = f * (2 - f), n = f / (2 - f);
  const A = (a / (1 + n)) * (1 + n ** 2 / 4 + n ** 4 / 64);
  const al = [n / 2 - (2 * n ** 2) / 3 + (5 * n ** 3) / 16, (13 * n ** 2) / 48 - (3 * n ** 3) / 5, (61 * n ** 3) / 240];
  const s = Math.sin(rad(lat)), e = Math.sqrt(e2), dl = rad(lng - zone);
  const t = Math.sinh(Math.atanh(s) - e * Math.atanh(e * s));
  const xi = Math.atan2(t, Math.cos(dl)), eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
  let E = eta, N = xi;
  al.forEach((c, i) => {
    const j = 2 * (i + 1);
    E += c * Math.cos(j * xi) * Math.sinh(j * eta);
    N += c * Math.sin(j * xi) * Math.cosh(j * eta);
  });
  return { zone, x: Math.round(x0 + k0 * A * E), y: Math.round(k0 * A * N) };
}

export function nearest(rows, lat, lng, count, maxMeters = Infinity) {
  const out = [];
  for (const r of rows) {
    const d = distance(lat, lng, r[0], r[1]);
    if (d > maxMeters || (out.length === count && d >= out[count - 1].d)) continue;
    let i = out.length;
    while (i > 0 && out[i - 1].d > d) i--;
    out.splice(i, 0, { d, r });
    if (out.length > count) out.pop();
  }
  return out;
}

function inRing(ring, lng, lat) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function inGeometry(g, lng, lat) {
  const polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
  return polys.some((p) => inRing(p[0], lng, lat) && !p.slice(1).some((h) => inRing(h, lng, lat)));
}

export const norm = (s) => s.replace(/台/g, '臺').replace(/\s+/g, '');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function parseLatLng(text) {
  const m = text.match(/(\d{2,3}\.\d+)[^\d.]+(\d{2,3}\.\d+)/);
  if (!m) return null;
  let [a, b] = [Number(m[1]), Number(m[2])];
  if (a > 100) [a, b] = [b, a];
  return a >= 21.5 && a <= 26.6 && b >= 118 && b <= 122.3 ? [a, b] : null;
}
