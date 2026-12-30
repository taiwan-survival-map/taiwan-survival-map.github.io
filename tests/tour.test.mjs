// 第一次進站的操作教學：真的瀏覽器裡走一遍，119 隨時按得到，不擋住正在出事的人
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import { launch } from './browser.mjs';
import { open as openIn, section, serve } from './site.mjs';

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const first = (options = {}) => openIn(browser, site.url, { tour: true, ...options });
const card = (page) => page.locator('#tour .card').innerText();
const shown = (page) => page.evaluate(() => !!document.querySelector('#tour')?.open);
const flag = (page) => page.evaluate(() => localStorage.getItem('survival-tour.v1'));
const again = async (page) => { await page.reload(); await page.waitForSelector('html[data-ready]'); };
const quiet = (page) => page.evaluate(() => document.addEventListener('click', (e) => { if (e.target.closest('a[href^="tel:"]')) { e.preventDefault(); window.dialed = (window.dialed ?? 0) + 1; } }, true)); // 測試裡不真的叫出撥號

test('第一次進站會跳出來，走完 4 步，重開不再跳；從「我的」可以再看一次', async () => {
  const { ctx, page, errors } = await first();
  assert.ok(await shown(page)); assert.match(await card(page), /第一次用這張地圖/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tour-title');
  for (const re of [/先選你遇到的情況/, /念出你在哪裡/, /找最近的避難點/, /平時先準備好/]) { await page.click('[data-tour=next]'); assert.match(await card(page), re); assert.equal(await page.locator('#tour a[href="tel:119"]').count(), 1); }
  await page.click('[data-tour=back]'); assert.match(await card(page), /找最近的避難點/); await page.click('[data-tour=next]');
  await page.click('[data-tour=done]'); assert.ok(!(await shown(page))); assert.equal(await flag(page), 'seen');
  await page.waitForTimeout(100); assert.equal(await page.evaluate(() => history.state?.d ?? 0), 0);
  await again(page); assert.ok(!(await shown(page)));
  await section(page, 'tour'); await page.click('[data-do=tour]'); assert.ok(await shown(page));
  await page.click('[data-tour=skip]'); await page.waitForTimeout(100);
  assert.equal(await page.locator('#t-mine').getAttribute('aria-selected'), 'true');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('沒按任何東西就離開，下次還會跳；已經用過的人不會跳', async () => {
  const a = await first(); await again(a.page); assert.ok(await shown(a.page)); await a.ctx.close();
  const b = await openIn(browser, site.url, { storageState: { cookies: [], origins: [{ origin: new URL(site.url).origin, localStorage: [{ name: 'survival-map.v2', value: '{"scenario":"river"}' }] }] } });
  assert.ok(!(await shown(b.page))); assert.equal(await flag(b.page), 'seen'); await b.ctx.close();
});

test('跳過、Esc、返回鍵都只關掉教學，不離開網站', async () => {
  for (const leave of [(p) => p.click('[data-tour=skip]'), (p) => p.keyboard.press('Escape'), (p) => p.goBack()]) {
    const { ctx, page } = await first();
    await leave(page); await page.waitForTimeout(150);
    assert.ok(!(await shown(page))); assert.ok(page.url().startsWith(site.url)); assert.equal(await flag(page), 'seen');
    assert.match(await page.locator('#notice').innerText(), /要看操作教學/);
    assert.equal(await page.evaluate(() => history.state?.d ?? 0), 0);
    await ctx.close();
  }
});

test('教學裡的 119 和後面原本的 119 都能撥，並打開「報位置」；「現在出事了」直接看做法', async () => {
  for (const how of ['card', 'behind']) {
    const { ctx, page } = await first(); await quiet(page);
    if (how === 'card') await page.click('#tour a[href="tel:119"]');
    else { const r = await page.locator('#sos').boundingBox(); await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); }
    await page.waitForFunction(() => /北緯/.test(document.querySelector('#panel').innerText));
    assert.equal(await page.evaluate(() => window.dialed), 1, how); assert.ok(!(await shown(page)));
    await page.goBack(); await page.waitForFunction(() => /第一個動作/.test(document.querySelector('#panel').innerText));
    await ctx.close();
  }
  const { ctx, page } = await first();
  await page.click('[data-tour=urgent]'); await page.waitForTimeout(150);
  assert.match(await page.locator('#panel').innerText(), /第一個動作[\s\S]*打 119[\s\S]*報位置/);
  assert.equal(await page.locator('#sheet').getAttribute('data-snap'), 'full');
  await ctx.close();
});

test('點到後面的按鈕就直接用；點空白處不動作', async () => {
  const { ctx, page } = await first();
  await page.mouse.click(200, 220); assert.ok(await shown(page));
  const r = await page.locator('#scenarios [data-key=quake]').boundingBox(); await page.mouse.click(r.x + 20, r.y + 20); await page.waitForTimeout(150);
  assert.ok(!(await shown(page))); assert.match(await page.locator('#panel').innerText(), /地震：第一個動作/);
  await ctx.close();
  const b = await first(); const q = await b.page.locator('#q').boundingBox(); await b.page.mouse.click(q.x + 40, q.y + 20);
  assert.equal(await b.page.evaluate(() => document.activeElement.id), 'q'); await b.ctx.close();
});

test('手機不讓存資料：不跳出來，只給提示，按了才看', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-TW', serviceWorkers: 'block' });
  await ctx.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } }));
  await ctx.route('https://wmts.nlsc.gov.tw/**', (r) => r.abort());
  const page = await ctx.newPage(); await page.goto(site.url); await page.waitForSelector('html[data-ready]');
  assert.ok(!(await shown(page))); await page.click('#notice button:has-text("看操作教學")'); assert.ok(await shown(page));
  await ctx.close();
});

test('英文手機：教學裡一按就換英文，每一步都沒有中文', async () => {
  const { ctx, page } = await first({ locale: 'en-US' });
  await page.click('[data-tour=lang]');
  for (let i = 0; i < 5; i++) { const text = (await card(page)).replace('中文', ''); assert.ok(!/[\u3400-\u9fff]/.test(text), text); assert.match(text, /Call 119/); if (i < 4) await page.click('[data-tour=next]'); }
  await page.click('[data-tour=done]'); assert.match(await page.locator('#panel').innerText(), /what to do first/);
  await ctx.close();
});

test('斷網後重開，教學還打得開', async () => {
  const own = await serve();
  const { ctx, page } = await openIn(browser, own.url, { sw: 'allow', tour: true });
  await page.waitForFunction(() => navigator.serviceWorker.controller); await own.stop();
  await again(page); assert.ok(await shown(page)); await page.click('[data-tour=next]'); assert.match(await card(page), /先選/);
  await ctx.close();
});

for (const [width, height] of [[320, 568], [360, 640], [390, 844], [844, 390], [1280, 800]]) for (const large of [false, true]) for (const lang of ['zh', 'en']) {
  test(`${width}×${height}${large ? ' 大字' : ''} ${lang}：卡片在畫面內，不蓋住說明的按鈕，字沒有被切掉`, async () => {
    const { ctx, page } = await openIn(browser, site.url, { width, height, storageState: { cookies: [], origins: [{ origin: new URL(site.url).origin, localStorage: [{ name: 'survival-tour.v1', value: 'new' }, { name: 'survival-map.v2', value: JSON.stringify({ text_size: large ? 'large' : 'standard', lang }) }] }] } });
    for (let i = 0; i < 5; i++) {
      const r = await page.evaluate((n) => {
        const box = (s) => document.querySelector(s).getBoundingClientRect(), c = box('#tour .card'), text = document.querySelector('#tour .text');
        const on = [['#sos'], ['#search', '#scenarios'], ['#sos'], ['#locate'], ['#t-mine', '#t-drill']][n].map(box);
        const plain = document.querySelector('#tour').classList.contains('plain');
        return { out: c.left < 0 || c.top < 0 || c.right > innerWidth + .5 || c.bottom > innerHeight + .5, over: !plain && on.some((h) => c.left < h.right && c.right > h.left && c.top < h.bottom && c.bottom > h.top), plain,
          para: Math.min(document.querySelector('#tour .text').getBoundingClientRect().bottom, document.querySelector('#tour-text').getBoundingClientRect().bottom) - document.querySelector('#tour-text').getBoundingClientRect().top, line: parseFloat(getComputedStyle(document.querySelector('#tour-text')).lineHeight), cut: [...document.querySelectorAll('#tour .btn')].filter((b) => { const q = b.getBoundingClientRect(); return b.scrollWidth > b.clientWidth + 1 || q.height < 44 || q.right > c.right || q.bottom > c.bottom; }).map((b) => b.textContent), hidden: text.scrollHeight - text.clientHeight, room: text.clientHeight };
      }, i);
      assert.ok(!r.out && !r.over, `第 ${i} 步 ${JSON.stringify(r)}`); assert.deepEqual(r.cut, [], `第 ${i} 步`);
      assert.ok(r.hidden <= 1 || r.para >= 1.9 * r.line, `第 ${i} 步字看不到 ${JSON.stringify(r)}`);
      if (height >= 568) assert.ok(!r.plain, `第 ${i} 步沒有亮起來`);
      if (i < 4) await page.click('[data-tour=next]');
    }
    await ctx.close();
  });
}

test('無障礙：每一步都沒有嚴重問題（淺色、深色）', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { ctx, page } = await first({ colorScheme }); const { readFile } = await import('node:fs/promises'); await page.evaluate(await readFile(AXE, 'utf8'));
    for (let i = 0; i < 5; i++) {
      const bad = await page.evaluate(async () => (await window.axe.run('#tour', { resultTypes: ['violations'] })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id} ${v.nodes.map((n) => n.target.join(' '))}`));
      assert.deepEqual(bad, [], `${colorScheme} 第 ${i} 步`); if (i < 4) await page.click('[data-tour=next]');
    }
    await ctx.close();
  }
});
