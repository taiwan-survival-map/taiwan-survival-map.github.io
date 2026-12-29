import assert from 'node:assert/strict';
import test from 'node:test';
import { direction, distance, esc, nearest, parseLatLng, toTWD97 } from '../site/js/util.js';

// 對照值由 pyproj（EPSG:4326 轉 EPSG:3826、EPSG:3825）算出
const TWD97 = [[25.0418, 121.5436, 121, 304852.9, 2770517.6], [23.47, 120.95721, 121, 245628.8, 2596329.8], [22.0, 120.75, 121, 224187.0, 2433578.2], [24.3, 121.75, 121, 326129.7, 2688453.0], [23.5642, 119.6281, 119, 314118.1, 2606901.4], [24.4284, 118.3225, 119, 181299.1, 2702636.5], [26.1578, 119.9519, 119, 345167.5, 2894376.2]];
test('TWD97 換算和 pyproj 相差不到 1 公尺', () => {
  for (const [lat, lng, zone, x, y] of TWD97) {
    const t = toTWD97(lat, lng);
    assert.equal(t.zone, zone);
    assert.ok(Math.abs(t.x - x) <= 1 && Math.abs(t.y - y) <= 1, `${lat},${lng} 得到 ${t.x},${t.y}，應為 ${x},${y}`);
  }
});
test('距離和方位', () => {
  assert.ok(Math.abs(distance(25, 121, 26, 121) - 111195) < 60);
  assert.equal(direction(25, 121, 25.1, 121).name, '北');
  assert.equal(direction(25, 121, 24.9, 121.11).name, '東南');
  assert.equal(direction(25, 121, 25, 120.9).name, '西');
});
test('最近清單和全部排序的結果相同', () => {
  const rows = Array.from({ length: 3000 }, (_, i) => [22 + ((i * 7919) % 3000) / 1000, 120 + ((i * 104729) % 1900) / 1000]);
  const want = rows.map((r) => distance(23.7, 120.9, r[0], r[1])).sort((a, b) => a - b).slice(0, 6);
  assert.deepEqual(nearest(rows, 23.7, 120.9, 6).map((x) => x.d), want);
});
test('座標輸入：順序顛倒會換回來，國外座標不接受', () => {
  assert.deepEqual(parseLatLng('121.5436, 25.0418'), [25.0418, 121.5436]);
  assert.deepEqual(parseLatLng('北緯 23.4700 東經 120.9572'), [23.47, 120.9572]);
  assert.equal(parseLatLng('35.6812, 139.7671'), null);
});
test('外來文字會跳脫', () => assert.equal(esc('<img src=x onerror="a">'), '&lt;img src=x onerror=&quot;a&quot;&gt;'));
