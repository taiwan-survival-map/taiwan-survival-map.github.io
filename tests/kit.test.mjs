// 手機小工具：信號燈、指南針、雷雨計時。會把結果寫到 02_data。
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test, { after, before } from 'node:test';
import { apart, flat, heading, left, lit, name, WAIT } from '../site/kit/kit.js';
import { launch } from './browser.mjs';
import { SITE, open as openIn, serve } from './site.mjs';

const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const open = (options, url = site.url) => openIn(browser, url, options);
const kit = async (page, tool) => { await page.click('#t-report'); await page.click(`[data-kit=${tool}]`); await page.waitForSelector('#kit[open]'); };
const thunder = async (page) => {
  await page.evaluate(() => { const b = [...document.querySelectorAll('[data-kit=thunder]')][0]; b.closest('details').open = true; });
  await page.click('[data-kit=thunder] >> visible=true'); await page.waitForSelector('#kit[open]');
};
// 假裝手機在轉：Android 用 alpha（逆時針），iPhone 用 webkitCompassHeading（順時針）
const turn = async (page, deg, { beta = 0, ios = false, type = 'deviceorientationabsolute', absolute = true, times = 40 } = {}) => (await page.waitForSelector('#kit .say')) && page.evaluate((o) => {
  for (let i = 0; i < o.times; i++) {
    const e = new DeviceOrientationEvent(o.ios ? 'deviceorientation' : o.type, { alpha: o.ios ? 123 : (360 - o.deg) % 360, beta: o.beta, gamma: 0, absolute: o.ios ? false : o.absolute });
    if (o.ios) Object.defineProperties(e, { webkitCompassHeading: { value: o.deg }, webkitCompassAccuracy: { value: 10 } });
    dispatchEvent(e);
  }
}, { deg, beta, ios, type, absolute, times });

test('方位換算：兩種手機都對；沒對準地磁的讀數一律不用', () => {
  const android = (alpha, more = {}) => heading({ type: 'deviceorientationabsolute', alpha, absolute: true, ...more });
  assert.deepEqual([0, 270, 180, 90].map((a) => name(android(a))), ['北', '東', '南', '西']);
  assert.equal(heading({ type: 'deviceorientation', alpha: 10, absolute: false }), null); // 只知道相對角度，北是假的
  assert.equal(heading({ type: 'deviceorientationabsolute', alpha: null }), null);
  assert.equal(name(heading({ type: 'deviceorientation', alpha: 0, webkitCompassHeading: 90, webkitCompassAccuracy: 5 })), '東');
  assert.equal(heading({ type: 'deviceorientation', webkitCompassHeading: 90, webkitCompassAccuracy: -1 }), null);
  assert.equal(name(heading({ type: 'deviceorientationabsolute', alpha: 0, absolute: true }, 90)), '東'); // 橫著拿
  assert.equal(apart(350, 10), 20); assert.equal(name(359), '北'); assert.ok(flat({ beta: 10, gamma: -10 }) && !flat({ beta: 80, gamma: 0 }));
});
test('信號燈連閃三次再停，任何一秒都不超過 3 次', () => {
  const on = []; for (let t = 0; t < 24000; t += 10) if (lit(t) && !lit(t - 10 < 0 ? 7999 : t - 10)) on.push(t);
  assert.deepEqual(on.slice(0, 6).map((t) => t - on[0]), [0, 2000, 4000, 8000, 10000, 12000]);
  for (const t of on) assert.ok(on.filter((x) => x >= t && x < t + 1000).length <= 3);
});
test('雷雨計時：剛好 30 分鐘歸零，手機時間往回調也不會變負的', () => {
  assert.equal(left(1000, 1000), WAIT); assert.equal(left(0, WAIT), 0); assert.equal(left(0, WAIT * 5), 0); assert.equal(left(5000, 1000), WAIT);
});

test('信號燈：先看到提醒，按了才閃，按停止就停，切到背景也會停', async () => {
  const { ctx, page, errors } = await open();
  await page.evaluate(() => { window.locks = []; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { const l = { released: false, release: async () => { l.released = true; } }; window.locks.push(l); return l; } } }); });
  await kit(page, 'lamp');
  assert.match(await page.locator('#kit').innerText(), /癲癇[\s\S]*先打 119/); assert.equal(await page.locator('.flash').count(), 0);
  await page.click('[data-go]');
  const seen = await page.evaluate(async () => { const out = []; for (let i = 0; i < 60; i++) { out.push(document.querySelector('.flash').classList.contains('white')); await new Promise((r) => setTimeout(r, 50)); } return out; });
  const flips = seen.filter((v, i) => i && v !== seen[i - 1]).length; assert.ok(seen[0] && flips >= 2 && flips <= 3, `${flips}`);
  const face = await page.locator('.flash').boundingBox(); assert.ok(face.width === 390 && face.height === 844, JSON.stringify(face));
  assert.ok(await page.locator('#kit a[href="tel:119"]').isVisible()); // 閃的時候也能直接撥 119
  await page.click('.halt'); assert.equal(await page.locator('.flash').count(), 0);
  await page.click('[data-go]'); await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  assert.equal(await page.locator('.flash').count(), 0);
  assert.deepEqual(await page.evaluate(() => window.locks.map((l) => l.released)), [true, true]);
  await page.click('[data-kit-close]'); assert.equal(await page.locator('#kit[open]').count(), 0); assert.deepEqual(errors, []);
  await ctx.close();
});

test('指南針：Android 直接讀，iPhone 先問；斜著拿會提醒；不存也不送出', async () => {
  for (const ios of [false, true]) {
    const { ctx, page, requests, errors } = await open();
    if (ios) await page.evaluate(() => { window.asked = 0; DeviceOrientationEvent.requestPermission = async () => { window.asked++; return 'granted'; }; });
    await kit(page, 'compass'); await page.waitForTimeout(100); const from = requests.length, was = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    await page.click('[data-go]'); await page.waitForTimeout(50);
    for (const [deg, way] of [[0, '北'], [92, '東'], [180, '南'], [268, '西'], [45, '東北'], [350, '北']]) { await turn(page, deg, { ios }); assert.equal(await page.locator('.way').innerText(), `${way}方`); }
    const spun = await page.locator('.dial').evaluate((e) => new DOMMatrix(getComputedStyle(e).transform)); // 朝 350 度時，盤面的北要在右上方 10 度
    assert.ok(Math.abs(Math.atan2(spun.b, spun.a) * 180 / Math.PI - 10) < 2);
    await turn(page, 90, { ios, beta: 80 }); assert.match(await page.locator('.say').innerText(), /放平/);
    assert.match(await page.locator('#kit').innerText(), /差 10 度以上[\s\S]*磁吸[\s\S]*磁北/);
    if (ios) assert.equal(await page.evaluate(() => window.asked), 1);
    assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage })), was); assert.equal(requests.length, from); assert.deepEqual(errors, []);
    await ctx.close();
  }
});
test('指南針：沒有磁力計、只有相對角度、使用者不允許，都不會顯示假的北方', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => { DeviceOrientationEvent.requestPermission = async () => 'granted'; });
  await kit(page, 'compass'); await page.click('[data-go]');
  await turn(page, 0, { type: 'deviceorientation', absolute: false });
  assert.equal(await page.locator('.dial').count(), 0);
  await page.waitForFunction(() => /可能沒有磁力計/.test(document.querySelector('#kit').innerText)); assert.match(await page.locator('#kit').innerText(), /看太陽/);
  await page.evaluate(() => { DeviceOrientationEvent.requestPermission = async () => 'denied'; });
  await page.click('[data-go]'); await page.waitForFunction(() => /沒有允許/.test(document.querySelector('#kit').innerText));
  await ctx.close();
});

test('雷雨計時：重開還在，再聽到就重算，兩種清除都會刪', async () => {
  const { ctx, page } = await open(); const at = (s) => page.clock.setFixedTime(new Date(`2027-05-01T${s}+08:00`));
  await at('14:00:00'); await page.click('[data-key=mountain]'); await thunder(page);
  await page.click('[data-heard]'); assert.match(await page.locator('#kit').innerText(), /還要等 30 分鐘[\s\S]*最早 14:30/);
  await at('14:12:30'); await page.reload(); await page.waitForSelector('html[data-ready]'); await thunder(page);
  assert.match(await page.locator('.count').innerText(), /18 分鐘/);
  await page.click('[data-heard]'); assert.match(await page.locator('#kit').innerText(), /30 分鐘[\s\S]*最早 14:42/);
  await at('14:43:00'); await page.click('[data-kit-close]'); await thunder(page); assert.match(await page.locator('#kit').innerText(), /已經滿 30 分鐘[\s\S]*再聽一次/);
  await at('13:00:00'); await page.click('[data-kit-close]'); await thunder(page); assert.equal(await page.locator('.count').count(), 0); // 時間被往回調
  await page.click('[data-heard]'); await page.click('[data-kit-close]');
  await page.evaluate(async () => (await import('/js/store.js')).clear()); assert.equal(await page.evaluate(() => localStorage.getItem('survival-map.thunder')), null);
  await ctx.close();
});

test('搜尋「打雷」的段落也有計時；第一個畫面沒有多出按鈕', async () => {
  const { ctx, page } = await open();
  assert.equal(await page.locator('[data-kit]:visible').count(), 0);
  await page.fill('#q', '打雷'); await page.click('#results button >> nth=0'); await page.click('[data-kit=thunder]'); await page.waitForSelector('#kit[open]');
  await ctx.close();
});

test('返回鍵和 Esc 只關工具，不離開網站；在演練裡打開，關掉後還在演練', async () => {
  const { ctx, page, errors } = await open(); const d = () => page.evaluate(() => history.state?.d ?? 0);
  await kit(page, 'compass'); assert.equal(await d(), 2);
  await page.goBack(); await page.waitForSelector('#kit[open]', { state: 'detached' }); assert.equal(await d(), 1); assert.equal(await page.locator('#t-report').getAttribute('aria-selected'), 'true');
  await kit(page, 'lamp'); await page.keyboard.press('Escape'); await page.waitForTimeout(150); assert.equal(await page.locator('#kit[open]').count(), 0); assert.equal(await d(), 1);
  await page.click('#t-guide'); await page.waitForTimeout(150); await page.click('[data-do=drill]'); await page.click('[data-act=safe]');
  for (const how of ['button', 'back']) {
    await page.evaluate(() => { [...document.querySelectorAll('#drill details')].forEach((x) => { x.open = true; }); });
    await page.click('[data-act=compass]'); await page.waitForSelector('#kit[open]');
    if (how === 'back') await page.goBack(); else await page.click('[data-kit-close]');
    await page.waitForSelector('#kit[open]', { state: 'detached' }); await page.waitForTimeout(150); assert.equal(await page.locator('#drill').count(), 1); assert.equal(await d(), 1);
  }
  await page.goBack(); await page.waitForSelector('#drill', { state: 'detached' }); assert.ok(page.url().startsWith(site.url)); await page.waitForTimeout(150); assert.equal(await d(), 0); assert.deepEqual(errors, []);
  await ctx.close();
});

test('盤面只看翻過幾張小卡；沒練過也能用全部工具；練習能找到北方', async () => {
  const { ctx, page } = await open();
  for (const [n, dials] of [[0, 0], [3, 2], [6, 3], [12, 4]]) {
    await page.evaluate((k) => localStorage.setItem('survival-drill.v1', JSON.stringify({ schema_version: 1, skills: {}, cards: Array.from({ length: k }, (_, i) => `card-${String(i + 1).padStart(2, '0')}`), day: null, rounds: 0 })), n);
    await kit(page, 'compass'); await page.click('[data-go]'); await turn(page, 0); assert.equal(await page.locator('[data-dial]').count(), dials); assert.match(await page.locator('.way').innerText(), /北方/);
    await page.click('[data-kit-close]'); await page.waitForTimeout(100);
  }
  await page.click('#t-guide'); await page.click('[data-do=drill]'); await page.click('[data-act=safe]');
  await page.locator('#drill summary', { hasText: '指南針盤面' }).click(); assert.match(await page.locator('#drill-body').innerText(), /三種特別的盤面都有了/);
  await page.click('[data-act=compass]'); await page.click('[data-go]');
  await turn(page, 180); assert.match(await page.locator('.say').innerText(), /朝北方/);
  await turn(page, 5); await page.waitForTimeout(1100); await turn(page, 5, { times: 2 }); assert.match(await page.locator('.say').innerText(), /找到了，前面就是北方/);
  await page.click('.next'); await turn(page, 5, { times: 1 }); assert.ok(!/找到了/.test(await page.locator('.say').innerText()));
  await ctx.close();
});

// 分別拍「只有字」和「只有刻度、指針、外框」，量兩者最近差幾個像素。用真的墨跡，不用字框
const clearance = async (page) => {
  const shoot = async (hide) => {
    const tag = await page.addStyleTag({ content: `#kit .dial{transform:none!important}#kit .dial *{transition:none!important}#kit .plate{fill:none!important}#kit .scope,#kit{background:#fff!important}#kit .dial :is(text,path,circle){fill:#000!important;stroke:none}#kit .dial :is(.plate,.ticks path){stroke:#000!important}#kit .dial .plate{fill:none!important}#kit .lubber{visibility:hidden}${hide}{visibility:hidden!important}` });
    const png = (await page.locator('#kit .dial').screenshot()).toString('base64');
    await tag.evaluate((n) => n.remove());
    return png;
  };
  const words = await shoot('#kit .dial :is(path,circle)'), marks = await shoot('#kit .dial text');
  return page.evaluate(async ([a, b]) => {
    const ink = async (png) => {
      const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const { data } = x.getImageData(0, 0, c.width, c.height), out = [];
      for (let i = 0; i < data.length; i += 4) if (data[i] < 128) out.push([(i / 4) % c.width, Math.floor(i / 4 / c.width)]);
      return { out, w: c.width };
    };
    const w = await ink(a), m = await ink(b), far = 12, set = new Set(m.out.map(([x, y]) => y * m.w + x));
    let near = far;
    for (const [x, y] of w.out) for (let dy = -far; dy <= far; dy++) for (let dx = -far; dx <= far; dx++) if (set.has((y + dy) * m.w + x + dx)) near = Math.min(near, Math.hypot(dx, dy));
    return { gap: (near * 200) / w.w, words: w.out.length, marks: m.out.length };
  }, [words, marks]);
};

test('斷網也能開；360 寬、大字不會左右捲動，按鈕夠大，沒有無障礙嚴重問題', async () => {
  const s = await serve(), rows = [], gaps = [];
  for (const o of [{ width: 390 }, { width: 320, height: 568 }, { width: 360, height: 640, colorScheme: 'dark', big: true }]) {
    const { ctx, page } = await openIn(browser, s.url, { sw: 'allow', bypassCSP: true, ...o });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    if (o.big) await page.click('.head [data-size=large]');
    await page.evaluate(() => localStorage.setItem('survival-drill.v1', JSON.stringify({ schema_version: 1, skills: {}, cards: Array.from({ length: 12 }, (_, i) => `card-${String(i + 1).padStart(2, '0')}`) })));
    await ctx.setOffline(true); await page.addScriptTag({ content: axe });
    const check = async (label) => {
      const r = await page.evaluate(async () => ({ over: document.querySelector('#kit').scrollWidth - document.querySelector('#kit').clientWidth, small: [...document.querySelectorAll('#kit button')].filter((b) => b.offsetParent && (b.offsetHeight < 44 || b.scrollWidth > b.clientWidth + 1)).map((b) => b.textContent),
        axe: (await window.axe.run('#kit')).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => [v.id, v.nodes[0].html]) }));
      assert.ok(r.over <= 0, `${label} 超出 ${r.over}`); assert.deepEqual([r.small, r.axe], [[], []], label); rows.push(label);
    };
    await kit(page, 'lamp'); await check('信號燈'); await page.click('[data-go]'); await check('信號燈閃'); await page.click('.halt'); await page.click('[data-kit-close]'); await page.waitForTimeout(100);
    await kit(page, 'compass'); await check('指南針說明'); await page.click('[data-go]'); await turn(page, 40);
    for (const b of await page.locator('[data-dial]').all()) {
      await b.click(); await check(`指南針 ${await b.innerText()}`);
      const c = await clearance(page); assert.ok(c.words > 300 && c.marks > 300, JSON.stringify(c)); assert.ok(c.gap >= 3, `${await b.innerText()}：字和刻度只差 ${c.gap.toFixed(1)}`); gaps.push(c.gap);
    }
    await page.click('[data-kit-close]'); await page.waitForTimeout(100); await page.click('[data-key=mountain]'); await page.click('#t-guide'); await page.waitForTimeout(100);
    await thunder(page); await check('計時'); await page.click('[data-heard]'); await check('計時中');
    await ctx.close();
  }
  await s.stop();
  await writeFile(new URL('../02_data/kit_check.json', import.meta.url), `${JSON.stringify({ 說明: '由 tests/kit.test.mjs 產生', 斷網能開: true, 每秒最多閃: 1, 存下的方向讀數: 0, 看過的畫面: rows.length, 無障礙嚴重問題: 0, 盤面的字離刻度最近: Number(Math.min(...gaps).toFixed(1)), 沒有測的: ['實體手機的磁力計', '實體手機的螢幕常亮', '夜間多遠看得到閃光'] }, null, 1)}\n`);
});
