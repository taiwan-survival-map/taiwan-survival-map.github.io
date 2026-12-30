// 按 119 之後的返回鍵：定位晚到、失敗、連按、從教學和演練進來，都不把人帶到別的畫面
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { launch } from './browser.mjs';
import { open as openIn, section, serve } from './site.mjs';

let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });

// 定位什麼時候回來由測試決定；不真的叫出撥號，並記下撥號當下有沒有動到上一頁
async function open(options = {}) {
  const got = await openIn(browser, site.url, options), { page } = got;
  await page.evaluate(() => {
    window.asks = []; window.dialed = 0; window.goes = 0;
    navigator.geolocation.getCurrentPosition = (ok, fail) => { window.asks.push({ ok, fail }); };
    document.addEventListener('click', (e) => { if (e.target.closest('a[href^="tel:"]')) { e.preventDefault(); window.dialed++; window.goes = 0; } }, true);
    const go = history.go.bind(history); history.go = (n) => { window.goes++; go(n); };
  });
  return got;
}
const asked = (page, n = 1) => page.waitForFunction((x) => window.asks.length >= x, n);
const arrive = async (page, i = 0) => { await page.evaluate((x) => window.asks[x].ok({ coords: { latitude: 25.0418, longitude: 121.5436, accuracy: 18 } }), i); await page.waitForTimeout(300); };
const fail = (page, i, code) => page.evaluate(([x, c]) => window.asks[x].fail({ code: c }), [i, code]);
const tab = (page) => page.evaluate(() => document.querySelector('#tabs [aria-selected=true]').id);
const text = (page) => page.locator('#panel').innerText();
const depth = (page) => page.evaluate(() => history.state?.d ?? 0);
async function home(page, say) { // 「做法」首頁，而且沒有多餘的紀錄
  await page.waitForFunction(() => document.querySelector('#t-guide').getAttribute('aria-selected') === 'true' && /第一個動作/.test(document.querySelector('#panel h2')?.innerText), null, { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(150);
  assert.equal(await tab(page), 't-guide', say); assert.match(await text(page), /第一個動作/, say); assert.equal(await depth(page), 0, say); assert.ok(page.url().startsWith(site.url), say);
}
const call = async (page, on = '#sos') => { await page.click(on); await page.waitForFunction(() => document.querySelector('#t-report').getAttribute('aria-selected') === 'true'); await page.waitForTimeout(100); assert.equal(await page.evaluate(() => window.goes), 0, '撥號時不能退回上一頁'); };

test('按 119，定位還沒好就按返回：回到「做法」，定位晚到也留在那裡，座標照樣準備好', async () => {
  const { ctx, page, errors } = await open();
  await call(page); await asked(page); assert.match(await text(page), /先告訴地圖你在哪裡/);
  await page.goBack(); await home(page, '按返回');
  await arrive(page); await home(page, '定位晚到'); assert.match(await page.locator('#notice').innerText(), /已定位/);
  await page.click('#t-report'); assert.match(await text(page), /念給 119 聽[\s\S]*25\.04180/);
  assert.equal(await page.evaluate(() => window.dialed), 1); assert.deepEqual(errors, []);
  await ctx.close();
});

test('定位先好再按返回；第一次定位失敗、第二次才好；兩次都逾時：都回到「做法」', async () => {
  const a = await open(); await call(a.page); await asked(a.page); await arrive(a.page);
  assert.equal(await tab(a.page), 't-report'); assert.match(await text(a.page), /25\.04180/); await a.page.goBack(); await home(a.page, '定位先好'); await a.ctx.close();
  const b = await open(); await call(b.page); await asked(b.page); await b.page.goBack(); await fail(b.page, 0, 3); await asked(b.page, 2); await arrive(b.page, 1); await home(b.page, '第二次才好'); await b.ctx.close();
  const c = await open(); await call(c.page); await asked(c.page); await c.page.goBack(); await fail(c.page, 0, 3); await asked(c.page, 2); await fail(c.page, 1, 3); await home(c.page, '逾時'); assert.match(await c.page.locator('#notice').innerText(), /定位太久沒有回應/); await c.ctx.close();
});

test('還沒允許或拒絕定位：119 照樣能撥，返回到「做法」', async () => {
  const { ctx, page, errors } = await open({ permissions: [] });
  await call(page); assert.match(await text(page), /先告訴地圖你在哪裡/); assert.equal(await page.evaluate(() => window.asks.length), 0);
  await page.goBack(); await home(page, '沒按定位');
  await call(page); await page.click('#panel [data-do=locate]'); await asked(page); await page.goBack(); await fail(page, 0, 1); await home(page, '拒絕'); assert.match(await page.locator('#notice').innerText(), /手機沒有允許定位/);
  await call(page); await page.click('#panel [data-do=locate]'); await asked(page, 2); await page.goBack(); await arrive(page, 1); await home(page, '晚允許');
  assert.equal(await page.evaluate(() => window.dialed), 3); assert.deepEqual(errors, []);
  await ctx.close();
});

test('連按 119、撥號回來再按返回，都只要按一次', async () => {
  const { ctx, page } = await open();
  await call(page); await call(page, '#panel a[href="tel:119"]'); await page.goBack(); await home(page, '連按兩次');
  await call(page); await page.goBack(); await home(page, '再打一次');
  const n = await page.evaluate(() => window.asks.length); assert.ok(n >= 2);
  for (let i = 0; i < n; i++) await arrive(page, i);
  await home(page, '每一次定位都晚到');
  await page.goBack().catch(() => {}); await page.waitForTimeout(200); assert.ok(!page.url().startsWith(site.url)); // 沒有卡住人的多餘紀錄
  await ctx.close();
});

test('從「我的」再看教學時打 119、從避難點頁打 119：撥號不被取消，按一次返回就回「做法」', async () => {
  const a = await open(); await section(a.page, 'tour'); await a.page.click('[data-do=tour]'); assert.equal(await depth(a.page), 2);
  await call(a.page, '#tour a[href="tel:119"]'); await a.page.goBack(); await home(a.page, '教學'); await asked(a.page); await arrive(a.page); await home(a.page, '教學，定位晚到'); await a.ctx.close();
  const b = await open(); await b.page.click('#t-near'); await asked(b.page); await arrive(b.page); await b.page.click('.near button >> nth=0'); await b.page.waitForSelector('#panel a.main'); assert.equal(await depth(b.page), 2);
  await call(b.page); assert.match(await text(b.page), /25\.04180/); await b.page.goBack(); await home(b.page, '避難點'); await b.ctx.close();
});

test('演練中定位才好：不動演練的地圖；按「真的出事」後位置已經準備好', async () => {
  const { ctx, page, errors } = await open();
  await page.click('#locate'); await asked(page); await page.click('#panel [data-do=drill]'); await page.waitForSelector('#drill');
  await arrive(page); assert.equal(await page.locator('.leaflet-marker-icon.here').count(), 0);
  await page.click('#drill-bar [data-act=real]'); await page.waitForSelector('#panel a[href="tel:119"]'); await home(page, '真的出事');
  assert.equal(await page.locator('.leaflet-marker-icon.here').count(), 1);
  await page.click('#panel [data-do=report]'); assert.match(await text(page), /25\.04180/); await page.goBack(); await home(page, '報位置後返回');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('等定位時去看別的，不被帶走；留在原地等的，照舊打開「附近」', async () => {
  const a = await open(); await a.page.click('#t-near'); await asked(a.page); await a.page.click('#t-guide'); await arrive(a.page); await home(a.page, '從附近回來'); await a.ctx.close();
  const b = await open(); await b.page.click('#locate'); await asked(b.page); await b.page.click('summary:has-text("戰時求生")'); await b.page.waitForTimeout(200); await arrive(b.page); assert.equal(await tab(b.page), 't-guide'); assert.equal(await b.page.locator('#panel details[open]').count(), 1); await b.ctx.close();
  const c = await open(); await c.page.click('#locate'); await asked(c.page); await arrive(c.page); await c.page.waitForSelector('.near button'); assert.equal(await tab(c.page), 't-near'); await c.ctx.close();
});
