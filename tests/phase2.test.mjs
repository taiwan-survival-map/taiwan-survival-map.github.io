// 第 2 期：紙本家庭卡、字體大小、無障礙、下載量。會把結果寫到 02_data。
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test, { after, before } from 'node:test';
import { gzipSync } from 'node:zlib';
import { launch } from './browser.mjs';
import { support } from '../site/js/support.js';
import { SITE, open as openIn, section, serve } from './site.mjs';

const AXE = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const save = (name, body) => writeFile(new URL(`../02_data/${name}`, import.meta.url), `${JSON.stringify({ 說明: '由 tests/phase2.test.mjs 產生', ...body }, null, 1)}\n`);
let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const open = (options, url = site.url) => openIn(browser, url, options);

const FAMILY = { schema_version: 2, scenario: 'war', places: [{ lat: 25.0418, lng: 121.5436, name: '國小門口' }, { lat: 24.9, lng: 121.2, name: '<img src=x onerror="window.hit=1">' }, null], phone: '0912555001', contacts: [{ name: '測試聯絡人甲', phone: '02-5550-0100' }], note: '測試備註：盤尼西林過敏' };
async function withFamily(options, family = FAMILY) {
  const got = await open(options);
  await got.page.evaluate((v) => localStorage.setItem('survival-map.v2', JSON.stringify(v)), family);
  await got.page.reload(); await got.page.waitForSelector('html[data-ready]');
  return got;
}
async function openCard(page) { await section(page, 'card'); await page.click('[data-do=card]'); await page.waitForSelector('#card[open]'); }
// 數 PDF 有幾頁，就知道印出來是幾張
const pdfPages = async (page) => ((await page.pdf({ preferCSSPageSize: true })).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length;

test('家庭卡有全部約定，沒填的留底線；惡意內容只當文字', async () => {
  const { ctx, page, requests, errors } = await withFamily();
  const before = requests.length;
  await openCard(page);
  const text = await page.locator('#card-pages').innerText();
  for (const s of ['國小門口', '北緯 25.04180', '0912555001', '測試聯絡人甲', '02-5550-0100', '盤尼西林', '1991', '119', '警報 1 長 2 短']) assert.ok(text.includes(s), `卡片上沒有「${s}」`);
  assert.ok(await page.locator('#card-pages .blank').count() >= 5);
  assert.equal(await page.evaluate(() => window.hit), undefined);
  await page.uncheck('[data-show=note]');
  assert.ok(!(await page.locator('#card-pages').innerText()).includes('盤尼西林') && !(await page.locator('#print').textContent()).includes('盤尼西林'));
  assert.deepEqual(requests.slice(before).filter((r) => !r.url.startsWith('https://wmts.nlsc.gov.tw/')), []);
  await page.click('#card-close');
  await page.waitForFunction(() => document.querySelector('#print').textContent === '' && document.querySelector('#card-pages').textContent === ''); // 關掉後不能留著個資
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('每一張剛好是一頁 A4，欄位填到最長也一樣', async () => {
  const long = { ...FAMILY, places: [0, 1, 2].map((i) => ({ lat: 25.04 + i / 100, lng: 121.54, name: '很長的會合點名稱'.repeat(8).slice(0, 60) })), contacts: [0, 1, 2].map(() => ({ name: '名'.repeat(30), phone: '+886 912 555 001 #123' })), note: '備註'.repeat(250) };
  const empty = { ...FAMILY, places: [null, null, null], phone: '', contacts: [], note: '' };
  for (const [name, family] of [['一般', FAMILY], ['最長', long], ['空白', empty]]) {
    for (const size of ['standard', 'large']) {
      const { ctx, page } = await withFamily({}, { ...family, text_size: size });
      await openCard(page);
      assert.equal(await pdfPages(page), 2, `${name}、${size}：家庭卡加戰時速查應該是 2 頁`);
      await page.uncheck('[data-show=war]');
      assert.equal(await pdfPages(page), 1, `${name}、${size}：只印家庭卡應該是 1 頁`);
      await page.check('[data-show=wild]');
      assert.equal(await pdfPages(page), 2, `${name}、${size}：家庭卡加山野速查應該是 2 頁`);
      await ctx.close();
    }
  }
});

test('按「列印」會叫出列印，斷網也能做', async () => {
  const s = await serve();
  const { ctx, page } = await open({ sw: 'allow' }, s.url);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await s.stop();
  await page.reload(); await page.waitForSelector('html[data-ready]');
  await page.evaluate(() => { window.print = () => { window.printed = document.querySelector('#print').innerText.length || document.querySelector('#print').textContent.length; }; });
  await openCard(page); await page.click('#card-print');
  assert.ok(await page.evaluate(() => window.printed) > 300);
  await ctx.close();
});

test('大字：重開還在、清除約定後不會變小，也不會被備份帶走', async () => {
  const { ctx, page } = await open();
  const px = () => page.locator('.first li').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const small = await px();
  await page.click('.head [data-size=large]');
  assert.equal(await px(), small * 1.25);
  await page.reload(); await page.waitForSelector('html[data-ready]');
  assert.equal(await px(), small * 1.25);
  await section(page, 'display');
  assert.equal(await page.locator('[data-sec=display] [data-size=large]').getAttribute('aria-pressed'), 'true');
  await section(page, 'privacy');
  await page.click('[data-wipe=family]'); await page.click('[data-wipe=family]');
  await page.waitForFunction(() => /已清除/.test(document.querySelector('#notice').textContent));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.text), 'large');
  assert.equal(await page.locator('[data-sec=display] [data-size=large]').getAttribute('aria-pressed'), 'true');
  await page.click('[data-sec=display] [data-size=standard]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.text), 'standard');
  await ctx.close();
});

for (const width of [360, 390, 1280]) {
  test(`大字、${width} 寬：不會左右捲動，按鈕文字沒有被切掉`, async () => {
    const { ctx, page } = await withFamily({ width, height: 780 }, { ...FAMILY, text_size: 'large' });
    await page.click('#locate');
    for (const t of ['guide', 'near', 'report', 'mine', 'drill']) {
      await page.click(`#t-${t}`); await page.waitForTimeout(250);
      await page.evaluate(() => document.querySelectorAll('#panel details').forEach((d) => { d.open = true; }));
      const r = await page.evaluate(() => ({
        over: Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('#panel').scrollWidth - document.querySelector('#panel').clientWidth),
        cut: [...document.querySelectorAll('header button, #tabs button, #panel .btn')].filter((b) => b.offsetParent && (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1)).map((b) => b.textContent.trim()),
      }));
      assert.ok(r.over <= 0, `${t} 超出 ${r.over}`); assert.deepEqual(r.cut, [], `${t} 有切到字的按鈕`);
    }
    await openCard(page);
    assert.ok(await page.evaluate(() => { const c = document.querySelector('#card-pages'); return c.scrollWidth <= c.clientWidth; }), '家庭卡左右會捲動');
    await ctx.close();
  });
}

test('贊助：在「我的」最後、預設收合，按下去開新分頁，不帶任何約定內容', async () => {
  const { ctx, page, requests, errors } = await withFamily({ width: 360, height: 740 });
  const link = support();
  await page.click('#t-mine'); await page.waitForSelector('[data-sec=sources]');
  const secs = await page.locator('#panel details').evaluateAll((all) => all.map((d) => [d.dataset.sec, d.open]));
  if (!link) { assert.ok(!secs.some(([s]) => s === 'support')); await ctx.close(); return; }
  assert.deepEqual(secs.at(-1), ['support', false]);
  await section(page, 'support');
  const a = page.locator('#support');
  assert.equal(await a.getAttribute('href'), link.link);
  const box = await a.boundingBox();
  assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 360);
  await ctx.route((u) => u.host === new URL(link.link).host, (r) => r.fulfill({ contentType: 'text/html', body: 'ok' }));
  const [tab] = await Promise.all([ctx.waitForEvent('page'), a.click()]);
  await tab.waitForLoadState();
  assert.equal(tab.url(), link.link); assert.equal(await tab.evaluate(() => window.opener), null);
  const sent = requests.filter((r) => r.url.startsWith('https://') && new URL(r.url).host === new URL(link.link).host);
  assert.deepEqual(sent.map((r) => r.url), [link.link]);
  await section(page, 'privacy');
  assert.match(await page.locator('[data-sec=privacy]').innerText(), new RegExp(`有四種情況[\\s\\S]*開啟${link.name}的付款頁`));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('無障礙：每個畫面都沒有 axe 嚴重問題（淺色、深色、大字）', async () => {
  const found = [], screens = [];
  for (const [mode, options, size] of [['淺色', { colorScheme: 'light' }, 'standard'], ['深色', { colorScheme: 'dark' }, 'standard'], ['淺色大字', { colorScheme: 'light' }, 'large']]) {
    const { ctx, page } = await withFamily(options, { ...FAMILY, text_size: size });
    await page.evaluate(AXE);
    const check = async (name) => {
      screens.push(`${mode}／${name}`);
      const got = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 4).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? n.failureSummary}`) })));
      found.push(...got.map((v) => ({ 畫面: `${mode}／${name}`, ...v })));
    };
    await page.click('#locate');
    for (const t of ['guide', 'near', 'report', 'mine', 'drill']) {
      await page.click(`#t-${t}`); await page.waitForTimeout(300);
      await page.evaluate(() => document.querySelectorAll('#panel details').forEach((d) => { d.open = true; }));
      await check(t);
    }
    await page.click('#t-near'); await page.locator('.near button').first().click(); await page.waitForTimeout(200); await check('detail');
    await page.click('#layers'); await page.fill('#q', '公所'); await check('search'); await page.fill('#q', '');
    await openCard(page); await check('card'); await page.click('#card-close');
    await page.click('#t-guide'); await page.click('[data-do=drill]'); await page.waitForSelector('#drill h2'); await check('演練說明');
    await page.click('[data-act=safe]'); await check('演練烽火台');
    await page.click('[data-scenario=war]'); await page.fill('#drill-q', '臺北市大安區'); await check('演練地點');
    await page.locator('#drill-towns button').first().click();
    for (const n of [1, 2, 3]) {
      await page.waitForSelector('[data-act=think]'); await check(`演練第 ${n} 題先想`); await page.click('[data-act=think]'); await check(`演練第 ${n} 題`);
      await page.locator('[data-option]').first().click(); if (n === 1) await page.locator('#drill summary').first().click();
      await check(`演練第 ${n} 題回饋`); await page.click('[data-act=next]');
    }
    await check('求生小卡'); await page.click('[data-act=flip]'); await check('求生小卡翻開'); await page.click('[data-act=result]');
    await check('演練結束'); await page.click('[data-act=keep]'); await page.click('[data-act=again]');
    for (const s of await page.locator('#drill summary').all()) await s.click();
    await check('烽火台有進度');
    await ctx.close();
  }
  const serious = found.filter((v) => ['serious', 'critical'].includes(v.impact));
  await save('a11y.json', { 工具: 'axe-core 4.14.1', 畫面數: screens.length, 嚴重問題: serious.length, 其他問題: [...new Set(found.filter((v) => !serious.includes(v)).map((v) => v.id))] });
  assert.deepEqual(serious, []);
});

test('首次下載量不超過 500 KB（gzip 估算，不含底圖）', async () => {
  const sw = await readFile(`${SITE}/sw.js`, 'utf8');
  const files = JSON.parse(sw.match(/const FILES = (\[.*?\]);/)[1]).map((f) => (f === './' ? 'index.html' : f));
  let bytes = gzipSync(sw).length;
  for (const f of files) bytes += gzipSync(await readFile(`${SITE}/${f}`)).length;
  assert.ok(!files.some((f) => f.includes('drill/')), '演練檔案不能放進首次下載');
  let extra = 0;
  for (const f of await readdir(`${SITE}/drill`)) extra += gzipSync(await readFile(`${SITE}/drill/${f}`)).length;
  const drillKb = Math.ceil(extra / 1024);
  const kb = Math.round(bytes / 1024);
  await save('download_size.json', { 檔案數: files.length, gzip_KB: kb, 上限_KB: 500, 演練另計_KB: drillKb, 演練上限_KB: 60 });
  assert.ok(drillKb <= 60, `演練 ${drillKb} KB`);
  assert.ok(kb <= 500, `${kb} KB`);
});
