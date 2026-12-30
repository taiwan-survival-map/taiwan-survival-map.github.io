// 用手機尺寸實際操作網站。斷網測試會真的把伺服器關掉。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { distance } from '../site/js/util.js';
import { launch } from './browser.mjs';
import { SITE, open as openIn, section, serve } from './site.mjs';

let browser;
const open = (url, options) => openIn(browser, url, options);
let site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const panel = (page) => page.locator('#panel').innerText();

test('五個情境都有第一個動作，而且沒有程式錯誤', async () => {
  const { ctx, page, errors } = await open(site.url);
  for (const [name, text] of [['戰時', '進建築往地下室'], ['地震', '抓住桌腳。不往外跑'], ['山區', '停下，不下切溪谷'], ['溪谷', '馬上往兩側高處走'], ['海岸', '不逆游']]) {
    await page.click(`#scenarios button:text-is("${name}")`);
    assert.match(await panel(page), new RegExp(text));
    assert.match(await panel(page), /沒有通讀全部原文/);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

for (const width of [360, 390, 768, 1280]) {
  test(`${width} 寬：不會左右捲動，按鈕夠大`, async () => {
    const { ctx, page } = await open(site.url, { width, height: width === 1280 ? 800 : 780 });
    await page.click('#locate');
    for (const t of ['guide', 'near', 'report', 'mine']) {
      await page.click(`#t-${t}`);
      await page.waitForTimeout(250);
      // 收合的區塊也要量，所以全部打開
      await page.evaluate(() => document.querySelectorAll('#panel details').forEach((d) => { d.open = true; }));
      const r = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - innerWidth,
        panel: document.querySelector('#panel').scrollWidth - document.querySelector('#panel').clientWidth,
        small: [...document.querySelectorAll('header button, #tools > button, #sheet button:not(#grip), #sheet .btn, #sheet input:not(.sr), summary')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.textContent.trim() || b.id),
      }));
      assert.ok(r.page <= 0 && r.panel <= 0, `${t} 超出 ${r.page}/${r.panel}`);
      assert.deepEqual(r.small, [], `${t} 有太小的按鈕`);
    }
    await ctx.close();
  });
}

test('附近清單和逐筆計算的最近距離一致', async () => {
  const { ctx, page } = await open(site.url);
  await page.click('#locate');
  await page.waitForSelector('.near button[data-kind=airraid]');
  const all = JSON.parse(await readFile(join(SITE, 'data/airraid/63000.json'), 'utf8')).concat(JSON.parse(await readFile(join(SITE, 'data/airraid/65000.json'), 'utf8')));
  const want = all.filter((r) => r[8] !== 1).map((r) => distance(25.0418, 121.5436, r[0], r[1])).sort((a, b) => a - b).slice(0, 6);
  const got = await page.locator('.near').first().locator('button').evaluateAll((bs) => bs.map((b) => [Number(b.dataset.lat), Number(b.dataset.lng)]));
  assert.deepEqual(got.map(([a, b]) => distance(25.0418, 121.5436, a, b)), want);
  await page.locator('.near button').first().click();
  assert.match(await page.locator('#panel a.main').getAttribute('href'), /destination=25\.\d+,121\.\d+/);
  await ctx.close();
});

test('點開看得到來源和日期；現行清冊沒列的地點另外列、有提醒，不混進最近清單', async () => {
  const rows = JSON.parse(await readFile(join(SITE, 'data/airraid/63000.json'), 'utf8'));
  const old = rows.filter((r) => r[8] === 1);
  assert.ok(old.length > 0 && old.every((r) => /現行清冊沒有列/.test(r[7])));
  const [lat, lng] = old[0];
  const { ctx, page } = await open(site.url, { geo: { latitude: lat, longitude: lng, accuracy: 20 } });
  await page.click('#locate');
  await page.waitForSelector('.near button[data-kind=airraid]');
  const first = await page.locator('.near').first().locator('button').evaluateAll((bs) => bs.map((b) => `${b.dataset.lat},${b.dataset.lng}`));
  assert.ok(!first.includes(`${lat},${lng}`));
  const text = await panel(page);
  assert.match(text, /資料：臺北市警察局，\d{4}-\d\d-\d\d 下載/);
  assert.match(text, /現行清冊沒列的地點[\s\S]*不要當成第一選擇/);
  await page.click(`button[data-lat="${lat}"][data-lng="${lng}"]`);
  assert.match(await page.locator('#panel .warn').first().innerText(), /去之前先確認/);
  assert.match(await panel(page), /資料：內政部警政署，2025-06-19/);
  await ctx.close();
});

test('更新失敗、筆數大幅變動、排程停掉，畫面上都看得到', async () => {
  const { ctx, page } = await open(site.url, { geo: { latitude: 25.0418, longitude: 121.5436, accuracy: 20 }, patch: {
    'airraid-index.json': (d) => { d.find((c) => c.county === '臺北市').alert = '2027-02-02 的更新沒有成功，用的還是舊資料。'; return d; },
    'sources.json': (d) => { d.shelter.alert = '筆數從 5,943 變成 5,000'; d.signal.checked = '2026-01-02'; return d; },
  } });
  await page.click('#locate');
  await page.waitForSelector('.near button[data-kind=airraid]');
  assert.match(await panel(page), /更新沒有成功，用的還是舊資料/);
  await section(page, 'sources');
  const text = await panel(page);
  assert.match(text, /筆數從 5,943 變成 5,000/);
  assert.match(text, /自動更新從 2026-01-02 之後就沒有再跑過/);
  await ctx.close();
});

test('報位置：座標、TWD97 和鄉鎮都對，點地圖選的位置會註明', async () => {
  const { ctx, page } = await open(site.url, { geo: { latitude: 23.47, longitude: 120.95721, accuracy: 25 } });
  await page.click('#locate');
  await page.click('#t-report');
  const text = await panel(page);
  assert.match(text, /北緯 23\.47000/); assert.match(text, /X 245629　Y 2596330/); assert.match(text, /南投縣信義鄉/);
  await page.mouse.click(120, 260);
  await page.waitForTimeout(300);
  assert.match(await panel(page), /北緯 23\.47000/); // 誤觸地圖不會換掉要念給 119 的座標
  await page.click('#notice button:text-is("改看我點的地方")');
  await page.waitForFunction(() => /不是手機定位/.test(document.querySelector('#panel').innerText));
  assert.doesNotMatch(await panel(page), /北緯 23\.47000/);
  await ctx.close();
});

test('山區：最近的可通訊點有步道名稱、里程，電信業者另外一行', async () => {
  const { ctx, page } = await open(site.url, { geo: { latitude: 23.251, longitude: 120.981, accuracy: 20 } });
  await page.click('#scenarios [data-key="mountain"]');
  await page.click('#locate'); await page.click('#t-near');
  await page.locator('#panel').getByText('嘉明湖國家步道').first().click();
  await page.waitForFunction(() => /不保證打得通/.test(document.querySelector('#panel').innerText));
  const text = await panel(page);
  assert.match(text, /1\.5K/); assert.match(text, /可通中華、遠傳、台灣大\n/); assert.match(text, /位在步道/);
  await ctx.close();
});

test('不允許定位時，會說可以改點地圖', async () => {
  const { ctx, page } = await open(site.url, { geo: null });
  await page.click('#locate');
  await page.waitForFunction(() => /沒有允許定位/.test(document.querySelector('#notice').textContent));
  await ctx.close();
});

test('個人約定留在手機：重開還在，而且從來沒有送出去', async () => {
  const { ctx, page, requests } = await open(site.url);
  await page.mouse.click(200, 260);
  await page.click('#t-mine');
  await page.click('[data-set="0"]');
  await page.fill('#f-phone', '0912555001'); await page.fill('#c-0-name', '測試聯絡人'); await page.fill('#f-note', '測試備註');
  await page.reload(); await page.waitForSelector('html[data-ready]'); await page.click('#t-mine');
  assert.equal(await page.inputValue('#f-phone'), '0912555001');
  assert.equal(await page.locator('[data-clear="0"]').count(), 1);
  assert.ok(requests.every((r) => r.method === 'GET' && !r.body && (r.url.startsWith(site.url) || r.url.startsWith('https://wmts.nlsc.gov.tw/'))));
  assert.ok(!requests.some((r) => /0912555001|%E6%B8%AC%E8%A9%A6/.test(r.url)));
  await section(page, 'privacy');
  await page.click('[data-wipe=family]'); await page.click('[data-wipe=family]');
  await page.waitForFunction(() => document.querySelector('#f-phone').value === '');
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), ['survival-tour.v1']);
  await ctx.close();
});

test('設好會合點、畫面重畫時，正在打的字不會不見', async () => {
  const { ctx, page } = await open(site.url);
  await page.mouse.click(200, 260);
  await page.click('#t-mine');
  await page.waitForSelector('#f-phone');
  // 同一瞬間按「設定」並打字，讓重畫一定發生在打字之後
  await page.evaluate(() => {
    const field = document.querySelector('#f-phone');
    window.kept = field;
    document.querySelector('[data-set="0"]').click();
    field.focus(); field.value = '0912';
  });
  await page.waitForSelector('[data-clear="0"]');
  assert.ok(await page.evaluate(() => window.kept.isConnected && document.activeElement === window.kept && window.kept.value === '0912'));
  await page.keyboard.type('555001');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('survival-map.v2')).phone), '0912555001');
  await ctx.close();
});

test('官方座標有誤的收容處所：搜尋看得到地址和提醒，地圖上沒有點', async () => {
  const { ctx, page } = await open(site.url);
  await page.fill('#q', '大林鎮公所');
  assert.match(await page.locator('#results').innerText(), /官方座標有誤，請用地址找/);
  await page.fill('#q', '信義鄉'); await page.keyboard.press('Enter');
  await page.click('#t-near');
  assert.match(await panel(page), /南投縣信義鄉附近/);
  await ctx.close();
});

test('有網路時用官方電子地圖，載不到就換成離線底圖', async () => {
  const a = await open(site.url, { tiles: true });
  await a.page.waitForFunction(() => !document.querySelector('#map').classList.contains('offline-base'));
  assert.match(await a.page.locator('.leaflet-control-attribution').innerText(), /國土測繪中心/);
  await a.ctx.close();
  const b = await open(site.url);
  assert.ok(await b.page.evaluate(() => document.querySelector('#map').classList.contains('offline-base')));
  await b.ctx.close();
});

test('伺服器關掉以後還能開：手冊、附近、下載過的縣市都在', async () => {
  const s = await serve();
  const { ctx, page, errors } = await open(s.url, { sw: 'allow', geo: { latitude: 23.4801, longitude: 120.4491, accuracy: 20 } });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await section(page, 'offline');
  await page.click('[data-keep="10020"]');
  await page.waitForFunction(() => document.querySelector('[data-keep="10020"]').textContent === '已下載');
  await s.stop();
  await page.reload(); await page.waitForSelector('html[data-ready]');
  assert.match(await panel(page), /進建築往地下室/);
  await page.click('#locate');
  await page.waitForSelector('.near button[data-kind=airraid]');
  assert.match(await panel(page), /嘉義市/);
  assert.ok((await page.locator('.near button[data-kind=shelter]').count()) >= 1);
  await page.fill('#q', '板橋區'); await page.keyboard.press('Enter'); await page.click('#t-near');
  await page.waitForFunction(() => /還沒下載/.test(document.querySelector('#panel').textContent));
  assert.deepEqual(errors, []);
  await ctx.close();
});
