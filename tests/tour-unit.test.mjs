// 操作教學的規則：誰算第一次進站、卡片放哪裡。不用開瀏覽器。
import assert from 'node:assert/strict';
import test from 'node:test';
import { KEY, layout, seen, visit } from '../site/js/tour.js';

const phone = (items = {}, { read = false, write = false } = {}) => {
  const box = { ...items };
  const api = { getItem: (k) => { if (read) throw new Error('SecurityError'); return box[k] ?? null; }, setItem: (k, v) => { if (read || write) throw new Error('QuotaExceededError'); box[k] = v; } };
  globalThis.localStorage = new Proxy(api, { ownKeys: () => Object.keys(box), getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }), get: (o, k) => o[k] });
  return box;
};

test('第一次進站跳出來；沒看完就離開，下次還會跳；看完或跳過就不再跳', () => {
  const box = phone();
  assert.equal(visit(), 'show'); assert.equal(box[KEY], 'new');
  box['survival-map.v2'] = '{}'; // 網站一打開就會寫設定，不能因此當成用過的人
  assert.equal(visit(), 'show');
  seen(); assert.equal(visit(), 'no');
});
test('教學上線前就用過的人不跳，只清約定以後也不會跳', () => {
  for (const key of ['survival-map.v2', 'survival-map.v1', 'survival-map.broken', 'survival-drill.v1']) {
    const box = phone({ [key]: '{}' });
    assert.equal(visit(), 'no', key);
    delete box[key]; assert.equal(visit(), 'no', key);
  }
  phone({ 'other-site': '1' }); assert.equal(visit(), 'show');
});
test('手機不讓存資料：不跳出來擋人；用過的人存滿了也不跳', () => {
  phone({}, { read: true }); assert.equal(visit(), 'ask'); seen();
  phone({}, { write: true }); assert.equal(visit(), 'ask');
  phone({ 'survival-map.v2': '{}' }, { write: true }); assert.equal(visit(), 'no');
});

// 按 style.css 和 app.js 的尺寸算出按鈕位置，字的高度用估的（每行 14 個全形字）
const rects = (w, h) => {
  const wide = w >= 900, sheet = wide ? 0 : Math.min(h - 172, Math.max(h * 0.56, 380)), top = h - sheet;
  const r = (left, y, width, height) => ({ left: left - 4, top: y - 4, right: left + width + 4, bottom: y + height + 4 });
  if (wide) return { sos: r(416, h - 72, 90, 48), head: r(416, 10, 420, 100), locate: r(w - 160, h - 128, 148, 48), tabs: r(240, 0, 160, 46) };
  return { sos: r(12, top - 56, 90, 48), head: r(12, 10, w - 24, 100), locate: r(w - 160, top - (h <= 620 ? 56 : 112), 148, 48), tabs: r(w * 0.6, top + 26, w * 0.4, 46) };
};
test('卡片不蓋住正在說明的按鈕，也不超出畫面', () => {
  for (const [w, h] of [[320, 568], [360, 640], [390, 844], [430, 932], [568, 320], [844, 390], [932, 430], [768, 1024], [1280, 800]]) for (const font of [16, 20]) for (const [name, hole] of Object.entries(rects(w, h))) for (const chars of [45, 90]) {
    const measure = (width) => { const lines = Math.ceil((chars * font) / (width - 28)); return 28 + 44 + 46 + 20 + font * 1.25 * 1.35 + 4 + lines * font * 1.55; };
    const p = layout({ width: w, height: h, hole, measure }), say = `${w}×${h} 字 ${font} ${name} ${chars} 字：${JSON.stringify(p)}`;
    assert.ok(p.left >= 0 && p.top >= 0 && p.left + p.width <= w && p.top + p.height <= h, say);
    assert.ok(p.height >= 190, say); // 放得下按鈕和至少兩行字
    if (p.hole) assert.ok(p.left >= hole.right || p.left + p.width <= hole.left || p.top >= hole.bottom || p.top + p.height <= hole.top, say);
    if (h >= 568 || name === 'sos') assert.ok(p.hole, say);
  }
});
