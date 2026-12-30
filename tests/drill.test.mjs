// 演練模式：玩法、離開、防止誤認。進度在 memory.test.mjs。會把結果寫到 02_data。
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { launch } from './browser.mjs';
import { FULL_BANK, open as openIn, serve } from './site.mjs';

const save = (name, body) => writeFile(new URL(`../02_data/${name}`, import.meta.url), `${JSON.stringify({ 說明: '由 tests/drill.test.mjs 產生', ...body }, null, 1)}\n`);
const BANK = JSON.parse(await readFile(FULL_BANK, 'utf8'));
const BANNED = (await readFile(new URL('../01_src/build_drills.py', import.meta.url), 'utf8')).match(/BANNED = \((.*?)\)/)[1].match(/"([^"]+)"/g).map((s) => s.slice(1, -1));
let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const open = (options, url = site.url) => openIn(browser, url, options);

async function start(page) {
  if (await page.locator('#t-guide').getAttribute('aria-selected') !== 'true') await page.click('#t-guide');
  await page.click('[data-do=drill]');
  await page.waitForSelector('#drill h2');
}
// 重新整理，進度歸零，才會從每座的第一題開始
const fresh = async (page) => { await page.reload(); await page.waitForSelector('html[data-ready]'); };
const head = (page) => page.locator('#drill h2').innerText();
// 從頭玩一輪，每到一個畫面就呼叫 see(名稱)
async function play(page, scenario, { town, pick = 0, see = async () => {} } = {}) {
  await see('說明'); await page.click('[data-act=safe]');
  await see('烽火台'); await page.click(`[data-scenario=${scenario}]`);
  await page.waitForFunction(() => document.querySelector('#drill-q') || /^演練第/.test(document.querySelector('#drill h2')?.textContent));
  if (await page.locator('#drill-q').count()) {
    await see('選地點');
    if (town) { await page.fill('#drill-q', town); await page.locator('#drill-towns button').first().click(); } else await page.click('[data-act=nomap]');
  }
  const seen = [];
  for (let n = 1; n <= 3; n++) {
    await page.waitForFunction((k) => document.querySelector('#drill h2')?.textContent.startsWith(`演練第 ${k} 題，`), n);
    seen.push(await page.locator('#drill .setup').innerText());
    assert.equal(await page.locator('[data-option]').count(), 0); // 先想，再看選項
    await see(`第 ${n} 題先想`);
    await page.click('[data-act=think]');
    await see(`第 ${n} 題`);
    await page.locator('[data-option]').nth(pick).click();
    await see(`第 ${n} 題回饋`);
    await page.click('[data-act=next]');
  }
  if (await page.locator('[data-act=flip]').count()) { await see('小卡'); await page.click('[data-act=flip]'); await see('小卡翻開'); await page.click('[data-act=result]'); }
  assert.match(await head(page), /演練結束/); await see('結束');
  return seen;
}
const real = async (page) => {
  assert.equal(await page.locator('#drill').count(), 0);
  assert.ok(await page.locator('#sheet').isVisible() && await page.locator('#scenarios').isVisible());
  assert.ok(!(await page.title()).includes('演練'));
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#map')).filter), 'none');
};

test('五個情境都能玩完一輪，每題有回饋、手冊原句和來源', async () => {
  const { ctx, page, errors } = await open();
  for (const [i, s] of ['war', 'quake', 'mountain', 'river', 'coast'].entries()) {
    await start(page);
    const seen = await play(page, s, { pick: i % 3, see: async (name) => {
      if (!name.endsWith('回饋')) return;
      const text = await page.locator('#drill-body').evaluate((e) => e.textContent);
      assert.match(text, /沒有標準答案|手冊「.+」/); assert.match(text, /官方來源/);
      assert.ok(await page.locator('#drill-body a[href^=https]').count() >= 1);
    } });
    assert.equal(new Set(seen).size, 3);
    if (s === 'war') { assert.match(seen[0], /空襲警報/); assert.match(seen[1], /不明煙霧/); } // 答案相反的兩題同一輪
    await page.click('#drill-body [data-act=quit]');
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('討論題不判對錯，也不算進分數', async () => {
  const { ctx, page } = await open();
  await start(page);
  await play(page, 'mountain', { see: async (name) => {
    const text = await page.locator('#drill-body').innerText();
    if (name === '第 3 題') assert.match(text, /沒有對錯/);
    if (name === '第 3 題回饋') { assert.ok(!/✓|△|✕|少一步|會出事/.test(text)); assert.match(text, /臺北榮總說不綑綁/); assert.match(text, /現場照 119 執勤員說的做/); }
    if (name === '結束') assert.match(text, /計分的 2 題/);
  } });
  await ctx.close();
});

test('重新整理、關掉重開、離開 5 分鐘，都回到真實地圖', async () => {
  const { ctx, page } = await open();
  await start(page); await page.click('[data-act=safe]');
  await page.reload(); await page.waitForSelector('html[data-ready]'); await real(page);
  await start(page);
  const again = await ctx.newPage(); await again.goto(page.url()); await again.waitForSelector('html[data-ready]'); await real(again); await again.close();
  const away = (ms) => page.evaluate((v) => {
    const set = (h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); };
    const now = Date.now; set(true); const t = now(); Date.now = () => t + v; set(false); Date.now = now;
  }, ms);
  await away(4 * 60e3); assert.equal(await page.locator('#drill').count(), 1);
  await away(5 * 60e3); await real(page);
  assert.match(await page.locator('#notice').innerText(), /真實地圖/);
  await ctx.close();
});

test('每個畫面按一下「真的出事」，就看到真實的第一個動作和 119', async () => {
  const { ctx, page } = await open();
  const screens = [];
  await start(page); await play(page, 'war', { town: '臺北市大安區', see: async (n) => { screens.push(n); } });
  await page.click('#drill-body [data-act=quit]');
  for (const stop of screens) {
    await fresh(page); await start(page);
    await play(page, 'war', { town: '臺北市大安區', see: async (n) => {
      if (n !== stop) return;
      await page.click('#drill-bar [data-act=real]');
      await real(page);
      assert.ok(await page.locator('#panel a[href="tel:119"]').isVisible(), n);
      const seen = await page.locator('.first li').first().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
      assert.ok(seen, `${n}：第一個動作不在畫面上`);
      throw new Error('stop');
    } }).catch((e) => { if (e.message !== 'stop') throw e; });
  }
  assert.equal(screens.length, 15);
  await ctx.close();
});

// 比較有字樣和沒字樣的截圖。字樣每 116 像素重複一次，所以每一格都看得到字，任何 240×240 的範圍就至少有一個完整的字樣。
const visibleTiles = (page, a, b, size) => page.evaluate(async ([x, y, s]) => {
  const px = async (d) => { const i = new Image(); i.src = `data:image/png;base64,${d}`; await i.decode(); const c = Object.assign(document.createElement('canvas'), { width: i.width, height: i.height }); const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height); };
  const [p, q] = [await px(x), await px(y)];
  const out = { tiles: 0, least: Infinity };
  for (let ty = 0; ty + s <= p.height; ty += s) for (let tx = 0; tx + s <= p.width; tx += s) {
    let n = 0;
    for (let j = ty; j < ty + s; j++) for (let i = tx; i < tx + s; i++) { const k = (j * p.width + i) * 4; if (Math.abs(p.data[k] - q.data[k]) + Math.abs(p.data[k + 1] - q.data[k + 1]) + Math.abs(p.data[k + 2] - q.data[k + 2]) > 24) n++; }
    out.tiles++; out.least = Math.min(out.least, n);
  }
  return out;
}, [a, b, size]);

test('任何 240×240 像素的範圍都有完整的「演練」字樣', async () => {
  const rows = [];
  const blank = await (await browser.newContext()).newPage();
  for (const [width, colorScheme] of [[360, 'light'], [390, 'dark'], [1280, 'light']]) {
    const { ctx, page } = await open({ width, height: 780, colorScheme });
    await start(page);
    await play(page, 'war', { town: '臺北市大安區', see: async (name) => {
      const mark = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('#drill'), '::after'); return { size: parseFloat(c.backgroundSize), pos: c.position, z: Number(c.zIndex), hit: c.pointerEvents, w: parseFloat(c.width), h: parseFloat(c.height) }; });
      assert.ok(mark.size * 2 - 1 <= 240 && mark.pos === 'fixed' && mark.hit === 'none' && mark.w === width && mark.h === 780);
      await page.evaluate(() => document.activeElement?.blur()); // 游標閃爍會影響比較
      const on = (await page.screenshot()).toString('base64');
      const off = await page.addStyleTag({ content: '#drill::after{visibility:hidden!important}' });
      const bare = (await page.screenshot()).toString('base64');
      await off.evaluate((e) => e.remove());
      const r = await visibleTiles(blank, on, bare, mark.size);
      rows.push({ 畫面: `${width}／${name}`, 格數: r.tiles, 最少變化像素: r.least });
      assert.ok(r.least > 400, `${width}／${name} 有一格看不到「演練」（${r.least}）`);
    } });
    await ctx.close();
  }
  await blank.context().close();
  await save('drill_watermark.json', { 字樣間距: 116, 畫面數: rows.length, 結果: rows });
});

test('沒有撥號、聲音、震動、通知，也沒有像真警報的句子', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => {
    window.hits = [];
    navigator.vibrate = () => window.hits.push('vibrate');
    window.Notification = class { constructor() { window.hits.push('notification'); } static requestPermission() { window.hits.push('permission'); } };
    window.Audio = class { constructor() { window.hits.push('audio'); } };
    window.AudioContext = class { constructor() { window.hits.push('audio'); } };
    HTMLMediaElement.prototype.play = () => window.hits.push('play');
  });
  for (const s of ['war', 'quake', 'mountain', 'river', 'coast']) {
    await start(page);
    await play(page, s, { town: '臺北市大安區', see: async (name) => {
      assert.equal(await page.locator('#drill a[href^="tel:"], #drill audio, #drill video').count(), 0);
      assert.equal(await page.locator('a[href^="tel:"]:visible').count(), 0);
      const text = await page.locator('#drill').innerText();
      assert.deepEqual(BANNED.filter((b) => text.includes(b)), [], name);
      if (/題(先想)?$/.test(name)) assert.match(await page.locator('#drill .setup').innerText(), /^假設/);
    } });
    await page.click('#drill-body [data-act=quit]');
  }
  assert.deepEqual(await page.evaluate(() => window.hits), []);
  await ctx.close();
});

test('沒答應就不留紀錄、不定位，選的地點不會送出去；家人會合點不會出現在演練地圖', async () => {
  const { ctx, page, requests } = await open({ tiles: true });
  await page.evaluate(() => localStorage.setItem('survival-map.v2', JSON.stringify({ schema_version: 2, scenario: 'coast', places: [{ lat: 25.03, lng: 121.54, name: '家' }, null, null], phone: '0912555001', contacts: [], note: '' })));
  await page.reload(); await page.waitForSelector('html[data-ready]');
  await page.evaluate(() => { window.located = 0; for (const k of ['getCurrentPosition', 'watchPosition']) navigator.geolocation[k] = () => { window.located++; }; });
  const dump = () => page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
  const before = await dump(), from = requests.length;
  assert.equal(await page.locator('.meet').count(), 1);
  await start(page);
  await play(page, 'war', { town: '臺北市大安區', see: async () => { assert.equal(await page.locator('.meet').count(), 0); } });
  await page.click('#drill-body [data-act=quit]');
  assert.equal(await page.locator('.meet').count(), 1);
  assert.equal(await dump(), before);
  assert.equal(await page.evaluate(() => window.located), 0);
  const sent = requests.slice(from).filter((r) => !r.url.startsWith('data:'));
  const kinds = sent.map((r) => (r.url.startsWith('https://wmts.nlsc.gov.tw/') ? '線上底圖' : new URL(r.url).pathname.replace(/\d{5}/, '縣市')));
  assert.deepEqual([...new Set(kinds)].filter((k) => !['線上底圖', '/drill/drill.js', '/drill/progress.js', '/drill/drill.css', '/drill/bank.json', '/drill/en.js', '/drill/bank.en.json', '/data/airraid/縣市.json'].includes(k)), []);
  assert.ok(sent.every((r) => r.method === 'GET' && !r.body && !new URL(r.url).search && !/\d{2,3}\.\d{3,}/.test(r.url)));
  await save('drill_privacy.json', { 儲存變化: 0, 要求定位次數: 0, 網路請求種類: [...new Set(kinds)], 帶座標的請求: 0 });
  await ctx.close();
});

const first = async (page, at) => {
  await fresh(page); await start(page); await page.click('[data-act=safe]'); await page.click('[data-scenario=war]'); await page.waitForSelector('#drill-q');
  await page.evaluate((s) => s, 0);
  if (typeof at === 'string') { await page.fill('#drill-q', at); await page.locator('#drill-towns button').first().click(); } else await page.mouse.click(...at);
  await page.click('[data-act=think]'); await page.waitForSelector('[data-option]');
  return page.locator('#drill-body').innerText();
};
test('附近有、沒有、還沒下載避難點，第一題都能正常出', async () => {
  const { ctx, page } = await open();
  const has = await first(page, '臺北市大安區');
  assert.match(has, /走去地圖上的 A 點，直線 .+(公尺|公里)/); assert.match(has, /不一定有開/);
  assert.equal(await page.locator('.drill-pin').count(), 2);
  const m = Number(has.match(/直線 ([\d.]+) (公尺|公里)/)[1]) * (has.includes('公里') ? 1000 : 1);
  assert.ok(m >= 390 && m <= 1500, `${m}`);
  await page.locator('[data-option]').filter({ hasText: 'A 點' }).click();
  assert.match(await page.locator('#drill-body').innerText(), /會出事[\s\S]*你選的[\s\S]*約 \d+ 分鐘/);
  await page.click('#drill-bar [data-act=quit]');
  const none = await first(page, '蘭嶼鄉');
  assert.match(none, /走去平時記下的避難點/); assert.match(none, /不看地圖/); assert.ok(!/[{}]/.test(none));
  assert.equal(await page.locator('.drill-pin').count(), 0);
  await ctx.close();
  const cut = await open();
  await cut.page.route('**/data/airraid/*.json', (r) => r.abort());
  assert.match(await first(cut.page, '臺北市大安區'), /不看地圖/);
  await cut.page.click('#drill-bar [data-act=quit]');
  assert.match(await first(cut.page, [200, 200]), /走去平時記下的避難點/); // 直接點地圖也能開始
  await cut.ctx.close();
});

test('開過一次後斷網，還能玩完一輪；題目和手冊版本不同就不出題', async () => {
  const s = await serve();
  const { ctx, page } = await open({ sw: 'allow' }, s.url);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await start(page); await play(page, 'river'); await page.click('#drill-body [data-act=quit]');
  await s.stop();
  await page.reload(); await page.waitForSelector('html[data-ready]');
  await start(page); await play(page, 'coast'); await page.click('#drill-body [data-act=quit]');
  await page.evaluate(async () => { const c = await caches.open('survival-drill'); const b = await (await c.match('/drill/bank.json')).json(); await c.put('/drill/bank.json', new Response(JSON.stringify({ ...b, handbook: 'old' }))); });
  await start(page);
  assert.equal(await head(page), '題目要更新');
  assert.equal(await page.locator('[data-act=safe]').count(), 0);
  await ctx.close();
});

test('有網路時版本不同、題目核對中，都不出題；樣式沒載入就不能開始', async () => {
  for (const [patch, title] of [[{ handbook: 'other' }, '題目要更新'], [{ closed: true, drills: [] }, '題目核對中']]) {
    const { ctx, page } = await open();
    await page.route('**/drill/bank.json', (r) => r.fulfill({ json: { ...BANK, ...patch } }));
    await start(page);
    assert.equal(await head(page), title);
    assert.equal(await page.locator('[data-act=safe]').count(), 0);
    await page.click('#drill-body [data-act=quit]'); await real(page);
    await ctx.close();
  }
  const { ctx, page } = await open();
  await page.route('**/drill/drill.css', (r) => r.abort());
  await page.click('[data-do=drill]');
  await page.waitForFunction(() => /演練沒有載入/.test(document.querySelector('#notice').textContent));
  await real(page);
  await page.unroute('**/drill/drill.css'); await start(page); // 再按一次就好
  await ctx.close();
});

test('離開演練後，地圖圖層和位置都還原，也能直接看手冊那一節', async () => {
  const { ctx, page } = await open();
  const layers = () => page.evaluate(() => [...document.querySelectorAll('#layer-box input')].map((i) => i.checked).join());
  const bubbles = () => page.locator('.bubble').evaluateAll((l) => l.map((b) => b.textContent + b.style.transform).sort().join('|'));
  const was = [await layers(), await bubbles()];
  await start(page); await play(page, 'war', { town: '臺北市大安區' });
  await page.click('[data-act=chapter]'); await real(page);
  assert.ok(await page.locator('#panel h3', { hasText: /^(空襲時|化學與核災害)$/ }).first().isVisible());
  await start(page); await page.click('#drill-bar [data-act=quit]');
  await page.waitForTimeout(300);
  assert.deepEqual([await layers(), await bubbles()], was);
  await ctx.close();
});

test('演練開著時按手機返回鍵：先結束演練，不會離開網站，也不留下多餘的紀錄', async () => {
  const { ctx, page, errors } = await open();
  const here = () => page.url().startsWith(site.url), d = () => page.evaluate(() => history.state?.d ?? 0);
  // 說明頁、烽火台、題目、回饋，各按一次返回
  const steps = [[], ['[data-act=safe]'], ['[data-act=safe]', '[data-act=go]'], ['[data-act=safe]', '[data-act=go]', '[data-act=think]', '[data-option="0"]']];
  for (const list of steps) {
    await start(page); for (const s of list) await page.click(s);
    await page.goBack(); await page.waitForSelector('#drill', { state: 'detached' }); await real(page); assert.ok(here()); await page.waitForTimeout(100); assert.equal(await d(), 0);
  }
  // 從畫面上的按鈕離開
  for (const act of ['quit', 'real']) { await start(page); await page.click(`#drill-bar [data-act=${act}]`); await page.waitForTimeout(150); await real(page); assert.equal(await d(), 0); }
  // 打開章節時進演練，返回後還在網站裡
  await page.click('summary:has-text("戰時求生")'); await page.waitForTimeout(150);
  await start(page); await page.goBack(); await page.waitForSelector('#drill', { state: 'detached' }); await page.waitForTimeout(150); assert.ok(here()); assert.equal(await d(), 0);
  // 離開演練去看手冊，再按返回，只會收起章節
  await start(page); await play(page, 'river'); await page.click('[data-act=chapter]');
  await page.waitForFunction(() => document.querySelector('#panel details[open]')); await page.waitForTimeout(500);
  assert.ok(await page.locator('#panel details[open]').count()); assert.equal(await d(), 1);
  await page.goBack(); await page.waitForFunction(() => !document.querySelector('#panel details[open]')); assert.ok(here());
  await page.goBack().catch(() => {}); await page.waitForTimeout(200); assert.ok(!here()); // 真的要離開時，一次就能離開
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('大字、360 寬不會左右捲動，按鈕至少 44 像素高', async () => {
  const { ctx, page } = await open({ width: 360, height: 640 });
  await page.click('.head [data-size=large]');
  for (const s of ['war', 'river']) {
    await start(page);
    await play(page, s, { town: '臺北市大安區', see: async (name) => {
      const r = await page.evaluate(() => { const b = document.querySelector('#drill-body'); return { over: Math.max(document.documentElement.scrollWidth - innerWidth, b.scrollWidth - b.clientWidth),
        bad: [...document.querySelectorAll('#drill button, #drill input')].filter((e) => e.offsetHeight < 44 || e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent) }; });
      assert.ok(r.over <= 0, `${name} 超出 ${r.over}`); assert.deepEqual(r.bad, [], name);
    } });
    await page.click('#drill-body [data-act=quit]');
  }
  await ctx.close();
});
