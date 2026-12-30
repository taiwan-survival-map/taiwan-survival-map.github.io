// 英文版：每個字都有兩種語言、切換後整個畫面跟著換、切回來和原本一樣、斷網也能換。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { EN } from '../site/js/en.js';
import { launch } from './browser.mjs';
import { SITE, open as openIn, section, serve } from './site.mjs';

const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const open = (options) => openIn(browser, site.url, options);
const json = async (name) => JSON.parse(await readFile(join(SITE, 'data', name), 'utf8'));
const english = async (page) => { await page.click('#lang [data-lang=en]'); await page.waitForFunction(() => document.documentElement.lang === 'en'); };
const panel = (page) => page.locator('#panel').innerText();
const HAN = /[\u3400-\u9fff]/;
const holes = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();

/* ---------- 文字 ---------- */
// 不經過 t() 的中文：手冊裡的章節名稱、固定印中文的家庭卡、給人看的中文、只在中文介面用的整段
const SKIP = new Set(['en.js', 'english.js', 'find.js']);
const NOT_UI = ['打雷', '來源互相矛盾', '和家人失散', '臺', '公尺', '公里', '假設你在這裡', 'A 點', '四', '三', '工具畫面沒有載入', ' 下載', '連線時即時取得', '中文', '內政部國土測繪中心', '關閉'];
test('程式和網頁裡的介面文字都有英文，填空一樣，英文裡沒有夾中文，也沒有多餘的項目', async () => {
  const js = [...(await readdir(join(SITE, 'js'))).filter((f) => !SKIP.has(f)).map((f) => join(SITE, 'js', f)), join(SITE, 'kit/kit.js')];
  const used = new Set(), missing = [];
  for (const f of js) {
    const code = (await readFile(f, 'utf8')).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, s] of code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) {
      if (!/[\u3000-\u9fff\uff00-\uffef]/.test(s) || /[<>=]|\$\{/.test(s.replace('&gt;', ''))) continue;
      used.add(s);
      if (!(s in EN) && !NOT_UI.includes(s)) missing.push(s);
    }
  }
  const html = await readFile(join(SITE, 'index.html'), 'utf8');
  const fixed = [...html.matchAll(/data-t>([^<]+)</g), ...html.matchAll(/aria-label="([^"]+)" data-t-label/g), ...html.matchAll(/placeholder="([^"]+)" data-t-placeholder/g), ...html.matchAll(/<title>([^<]+)</g)].map((m) => m[1]);
  assert.ok(fixed.length > 18, `只找到 ${fixed.length} 個`);
  fixed.forEach((s) => { used.add(s); if (!(s in EN)) missing.push(s); });
  // 資料裡的類型、災害、電信、單位和固定備註
  const shelters = await json('shelters.json'), signals = await json('signals.json'), sources = await json('sources.json');
  const values = [...shelters.rows.flatMap((r) => r[6].split('、')), ...signals.rows.flatMap((r) => [...r[5].split('、'), r[6]]), ...Object.values(sources).map((x) => x.agency), ...(await json('handbook.json').then((h) => Object.values(h.scenarios).map((s) => s.label)))];
  const generic = (await readFile(join(SITE, 'js/app.js'), 'utf8')).match(/const GENERIC = (\/.*\/);/)[1], plain = new RegExp(generic.slice(1, -1));
  for (const f of await readdir(join(SITE, 'data/airraid'))) for (const r of await json(`airraid/${f}`)) { if (plain.test(r[2])) values.push(r[2]); if (r[7]) values.push(r[7]); }
  for (const s of new Set(values.filter(Boolean))) { used.add(s); if (!(s in EN)) missing.push(s); }
  assert.deepEqual([...new Set(missing)], []);
  assert.deepEqual(Object.keys(EN).filter((k) => !used.has(k) && !plain.test(k)), [], '沒有用到的英文');
  for (const [k, v] of Object.entries(EN)) { assert.equal(holes(v), holes(k), k); assert.ok(!HAN.test(v), v); }
});
test('HTML 裡看得到的中文都掛了 data-t，不會漏換', async () => {
  const body = (await readFile(join(SITE, 'index.html'), 'utf8')).split('<body>')[1];
  const left = body.split('\n').flatMap((l) => l.match(/<[a-z][^>]*>[^<]*/g) ?? []).filter((x) => HAN.test(x) && !/data-t|lang="zh-Hant"|id="lang"/.test(x));
  assert.deepEqual(left, []);
});

/* ---------- 畫面 ---------- */
// 沒有標成中文的地方不能出現中文：看得到的字、給螢幕閱讀器的字都算
const stray = (page) => page.evaluate(() => {
  const han = /[\u3400-\u9fff]/, bad = [];
  const inChinese = (el) => !!el.closest('[lang^="zh"], #lang');
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const el = walk.currentNode.parentElement; if (han.test(walk.currentNode.data) && !inChinese(el) && !el.closest('script, #notice, #print')) bad.push(walk.currentNode.data.trim().slice(0, 60)); }
  // 地圖標記的說明帶著中文的地點名稱，用標記本身的名稱，不算
  for (const el of document.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) for (const a of ['aria-label', 'title', 'placeholder', 'alt']) if (han.test(el.getAttribute(a) ?? '') && !inChinese(el) && !el.matches('.leaflet-marker-icon.num, .leaflet-marker-icon.meet')) bad.push(`${a}=${el.getAttribute(a).slice(0, 60)}`);
  if (han.test(document.title)) bad.push(document.title);
  return bad;
});
const settle = (page) => page.waitForTimeout(250);

test('切到英文後，每個情境、分頁、地點、搜尋和工具都沒有漏翻的中文', async () => {
  const { ctx, page, errors } = await open();
  await english(page);
  assert.equal(await page.title(), 'Taiwan Survival Map');
  const seen = async (where) => { await settle(page); assert.deepEqual(await stray(page), [], where); };
  await page.click('#layers'); await seen('圖層'); await page.click('#layers');
  await page.click('#t-report'); await seen('還沒定位的報位置');
  await page.click('#t-near'); await page.waitForSelector('.near button');
  for (const s of ['war', 'quake', 'mountain', 'river', 'coast']) {
    await page.click(`#scenarios [data-key=${s}]`);
    for (const x of ['guide', 'near', 'report', 'mine', 'drill']) {
      await page.click(`#t-${x}`); await settle(page);
      await page.evaluate(() => document.querySelectorAll('#panel details').forEach((d) => { d.open = true; }));
      await seen(`${s} ${x}`);
    }
  }
  for (const kind of ['airraid', 'shelter', 'signal']) {
    await page.click(`#scenarios [data-key=${kind === 'airraid' ? 'war' : 'mountain'}]`); await page.click('#t-near'); await page.waitForSelector(`.near button[data-kind=${kind}]`);
    await page.locator(`.near button[data-kind=${kind}]`).first().click(); await page.waitForSelector('#panel a.main'); await seen(kind);
    assert.match(await panel(page), /Directions[\s\S]*Data: /);
  }
  for (const q of ['snake bite', 'broken leg', 'daan', 'taipei city', 'drinking water', '25.04, 121.54', '蛇咬', '臺大醫院', '五峰活動中心']) { await page.fill('#q', q); await seen(`搜尋 ${q}`); }
  await page.fill('#q', 'snake bite'); await page.locator('#results button').first().click(); await seen('蛇咬卡片');
  await page.click('[data-card=snake]'); await seen('蛇咬主題');
  await page.click('[data-do=chinese]'); await seen('中文手冊頁'); assert.match(await panel(page), /only in Chinese/); assert.match(await panel(page), /拿掉戒指/);
  await page.click('[data-card=snake]'); assert.match(await panel(page), /below the level of the heart/);
  await page.click('#t-report');
  for (const k of ['lamp', 'compass']) { await page.click(`[data-kit=${k}]`); await page.waitForSelector('#kit[open]'); await seen(k); await page.click('[data-kit-close]'); }
  await page.fill('#q', 'lightning'); await page.locator('#results button').first().click(); await page.click('[data-kit=thunder]'); await page.click('[data-heard]'); await seen('thunder'); await page.click('[data-kit-close]');
  await section(page, 'card'); await page.click('[data-do=card]'); await seen('家庭卡');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('中文、英文、再切回中文：每個畫面和原本一字不差，存檔不留語言', async () => {
  const { ctx, page } = await open();
  await page.click('#t-near'); await page.waitForSelector('.near button'); await page.waitForTimeout(400);
  const look = async () => {
    const got = {};
    for (const s of ['war', 'quake', 'mountain']) for (const x of ['guide', 'near', 'report', 'mine', 'drill']) { await page.click(`#scenarios [data-key=${s}]`); await page.click(`#t-${x}`); await settle(page); got[`${s} ${x}`] = await page.evaluate(() => [document.documentElement.lang, document.title, document.querySelector('#panel').innerHTML, document.querySelector('#scenarios').innerText, document.querySelector('#tabs').innerText, document.querySelector('#layer-box').innerHTML, document.querySelector('#q').placeholder, document.querySelector('#sos').textContent, document.querySelector('.leaflet-control-attribution').textContent].join('\n')); }
    return got;
  };
  const was = await look();
  await english(page); await settle(page);
  await page.click('#lang [data-lang=zh]'); await settle(page);
  assert.deepEqual(await look(), was);
  assert.ok(!(await page.evaluate(() => localStorage.getItem('survival-map.v2'))).includes('lang'));
  await ctx.close();
});

test('語言存在手機，重新打開還是英文；換語言不送出任何資料', async () => {
  const { ctx, page, requests } = await open({ tiles: true });
  await page.click('#t-report'); await page.waitForSelector('.big');
  const before = requests.length;
  await english(page); await page.waitForTimeout(500);
  const sent = requests.slice(before).filter((r) => !r.url.startsWith('https://wmts.nlsc.gov.tw/'));
  assert.deepEqual(sent, []);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('survival-map.v2')).lang), 'en');
  await page.reload(); await page.waitForSelector('html[data-ready]');
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
  assert.match(await panel(page), /War: what to do first/);
  await ctx.close();
});

test('報位置：座標、中文句子和拼音一致，複製出來中英都有', async () => {
  const { ctx, page } = await open({ permissions: ['geolocation', 'clipboard-read', 'clipboard-write'] });
  await english(page); await page.click('#t-report'); await page.waitForSelector('.show');
  const text = await panel(page);
  assert.match(text, /N 25\.04180\nE 121\.54360/);
  assert.match(text, /Da'an District, Taipei City 臺北市大安區/);
  assert.match(text, /我在臺北市大安區，北緯 25\.04180，東經 121\.54360。/);
  assert.match(text, /Běi wěi èr wǔ diǎn líng sì yī bā líng\. Dōng jīng yī èr yī diǎn wǔ sì sān liù líng\./);
  assert.match(text, /Press 9 for fire and ambulance, or 0 for police/);
  await page.click('[data-do=copy]');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /^我在 臺北市大安區，北緯 25\.04180[\s\S]*\nI am in Da'an District, Taipei City, at latitude 25\.04180, longitude 121\.54360, accurate to about 20 m\.$/);
  await ctx.close();
});

// [打的字, 第一條的標題, 內容, 要不要先給 119]
const ASK = [
  ['snake bite', 'Snake bite', /rings and bracelets/], ['I was bitten by a snake', 'Snake bite', /hospital/], ['Snakebite', 'Snake bite', /hospital/], ['bleeding', 'Heavy bleeding', /Press firmly/], ['dog bite', 'Animal bites and scratches', /Wash the wound/], ['bee sting', 'Bee, wasp and hornet stings', /slowly/],
  ['jellyfish sting', 'Jellyfish stings', /seawater/], ['heat stroke', 'Heat stroke and heat exhaustion', /119/], ['hypothermia', 'Shivering, slurred speech, unsteady walking', /wind/], ['altitude sickness', 'High on a mountain: unsteady walking, or out of breath even at rest', /Go down/],
  ['drowning', "A drowned person isn't breathing", /CPR/], ['rip current', 'A rip current is carrying you out', /parallel/], ['tsunami', 'On the coast: a strong earthquake, or the sea suddenly pulls back', /high ground/], ['air raid siren', 'Siren: 1 long and 2 short, or you see a flash or hear an explosion', /basement/], ['missile', 'Siren: 1 long and 2 short, or you see a flash or hear an explosion', /basement/],
  ['lost', 'You are lost', /stay where you are/], ['flash flood', 'The stream turns muddy or carries leaves and branches', /high ground/], ['lightning', 'Lightning', /building or a car/], ['poison gas', 'Poison gas or chemicals', /upwind/],
  ['earthquake', 'Earthquake: you are indoors', /sturdy table/], ['the building is shaking', 'Earthquake: you are indoors', /Don't run outside/], ['aftershock', 'Earthquake: you are indoors', /sturdy table/], ['earthquake at the beach', 'On the coast: a strong earthquake, or the sea suddenly pulls back', /high ground/],
  ['earthquake in elevator', 'Earthquake: you are in a lift (elevator)', /all floors/], ['earthquake while driving', 'Earthquake: you are driving', /hazard lights/], ['earthquake in bed', 'Earthquake: you are in bed', /pillow/], ['earthquake bathroom', 'Earthquake: you are in the toilet or bathroom', /Don't rush out/], ['earthquake kitchen', 'Earthquake: you are in the kitchen', /only if you can reach/], ['earthquake while hiking', 'Earthquake: you are in the mountains', /cliffs/], ['earthquake outside', 'Earthquake: you are outdoors', /Don't run indoors/],
  ['earthquake wheelchair', 'Earthquake: you use a wheelchair', /Lock the wheels/], ['earthquake alert', 'You get an earthquake alert on your phone', /Drop, cover/], ['trapped after earthquake', 'Earthquake: you are trapped', /Call 119/], ['after an earthquake', 'Earthquake: the shaking has stopped', /stairs/], ['earthquake gas smell', 'After an earthquake', /./], ['earthquake bleeding', 'Heavy bleeding', /Press firmly/], ['emergency alert on phone', 'You get an earthquake alert on your phone', /./, true], ['shaking and very cold', 'Shivering, slurred speech, unsteady walking', /wind/],
  ['CPR', 'Drowning and CPR', /./, true], ['allergic reaction', 'Trouble breathing after a bee or wasp sting', /epinephrine/, true], ['gas leak', '出門前', /only in Chinese/, true], ['bear', '台灣黑熊', /only in Chinese/, true],
  ['drinking water', '處理', /only in Chinese/],
  ...['earthquake broken leg', 'earthquake fire', 'broken leg', 'burn', 'choking', 'heart attack', 'stroke', 'unconscious', 'fire', 'asthma', 'seizure', 'aaaa'].map((q) => [q, null, null, true]),
];
test('用英文搜尋：常見說法先給對的做法；沒有的，第一眼是可以直接撥的 119', async () => {
  const { ctx, page } = await open();
  await english(page);
  for (const [q, title, body, sos] of ASK) {
    await page.fill('#q', q);
    const first = page.locator('#results [data-hit]').first(), said = await page.locator('#results').innerText();
    if (title) { const text = await first.innerText(); assert.equal(text.split('\n')[0], title, q); assert.match(text, body, q); } else assert.equal(await page.locator('#results .act').count(), 0, q);
    assert.equal(await page.locator('#results .none a[href="tel:119"]').count(), sos ? 1 : 0, `${q}：${said.slice(0, 80)}`);
  }
  for (const [q, want] of [['daan', "Da'an District, Taipei City 臺北市大安區"], ["Da'an District", "Da'an District, Taipei City 臺北市大安區"], ['hualien city', 'Hualien City, Hualien County 花蓮縣花蓮市']]) {
    await page.fill('#q', q); assert.match(await page.locator('#results').innerText(), new RegExp(want), q);
  }
  await page.locator('#results button').first().click(); await page.click('#t-near'); await page.waitForSelector('.near button');
  assert.match(await panel(page), /Near Hualien City, Hualien County 花蓮縣花蓮市/);
  await ctx.close();
});

test('英文按送出：有做法和地名就打開；沒有的停在 119，不打開別的做法', async () => {
  const { ctx, page } = await open();
  await english(page);
  for (const q of ['stroke', 'earthquake broken leg', 'emergency alert on phone', 'heart attack', 'burn', 'CPR', 'allergic reaction', 'gas leak', 'altitud', 'aaaa']) {
    await page.fill('#q', q); await page.press('#q', 'Enter'); await settle(page);
    assert.ok(await page.locator('#results .none a[href="tel:119"]').isVisible(), q);
    assert.match(await panel(page), /^War: what to do first/, q);
  }
  await page.fill('#q', 'stroke'); assert.doesNotMatch(await page.locator('#results').innerText(), /heat/i);
  await page.fill('#q', 'snake bite'); await page.press('#q', 'Enter'); await settle(page); assert.match(await panel(page), /^Snake bite/);
  await page.fill('#q', 'earthquake'); await page.press('#q', 'Enter'); await settle(page); assert.match(await panel(page), /^Earthquake: you are indoors[\s\S]*Don't run outside/);
  await page.fill('#q', 'Daan'); await page.press('#q', 'Enter'); await page.click('#t-near'); await page.waitForSelector('.near button'); assert.match(await panel(page), /Near Da'an District/);
  await ctx.close();
});

test('每個第一個動作和主題在英文裡都打得開，來源連結都是 https', async () => {
  const { ctx, page, errors } = await open();
  await english(page);
  const data = await json('en.json'), hb = await json('handbook.json');
  assert.deepEqual(Object.keys(data.first).sort(), [...new Set(Object.values(hb.scenarios).flatMap((s) => s.first.map(([w]) => w)))].sort());
  const bad = await page.evaluate(async () => {
    const e = await import('/js/english.js'), { db } = await import('/js/data.js');
    return [...Object.keys(db.english.first).map((w) => `when:${w}`), ...db.english.topics.map((t) => t.id)].filter((id) => { const d = document.createElement('div'); d.innerHTML = e.cardHtml(id); return !d.querySelector('li') || !d.querySelector('a[href="tel:119"]') || [...d.querySelectorAll('.src a')].some((a) => a.protocol !== 'https:' || a.rel !== 'noopener'); });
  });
  assert.deepEqual(bad, []); assert.deepEqual(errors, []);
  await ctx.close();
});

test('地震：按鈕、第一個動作和附近都是英文，附近先寫還在搖不要跑，只列適用震災的', async () => {
  const { ctx, page } = await open();
  await english(page); await page.click('#scenarios [data-key=quake]');
  const guide = await panel(page);
  assert.match(guide, /^Earthquake: what to do first/); assert.equal(await page.locator('.first li').count(), 13);
  assert.doesNotMatch(await page.locator('.first').innerText(), /Chinese only/);
  assert.match(guide, /After an earthquake/);
  await page.click('#t-near'); await page.waitForSelector('.near button');
  assert.match(await panel(page), /still shaking, take cover where you are[\s\S]*listed for earthquakes/);
  assert.equal(await page.locator('.near button[data-kind=airraid]').count(), 0);
  await ctx.close();
});

test('手冊改過、英文收起來的條目，改顯示中文並標明', async () => {
  const { ctx, page } = await open({ patch: { 'en.json': (d) => { delete d.first['正在開車']; return d; } } });
  await english(page);
  const row = page.locator('.first li', { hasText: '正在開車' });
  assert.match(await row.innerText(), /靠邊停[\s\S]*Chinese only/);
  assert.deepEqual(await stray(page), []);
  await ctx.close();
});

test('英文介面的演練：分頁、整輪題目、小卡和結果都是英文，「真的出事」回到英文的做法和 119', async () => {
  const { ctx, page, errors } = await open();
  await english(page);
  const clean = async (where) => assert.deepEqual(await stray(page), [], where);
  await page.click('#t-drill'); await page.waitForSelector('.drill-tab .board'); await clean('演練分頁');
  assert.match(await panel(page), /Light the beacons|Drill: light the beacons/i); assert.match(await panel(page), /No first aid or rescue professional/);
  await page.click('.drill-tab .dock .btn'); await page.waitForSelector('#drill h2');
  assert.match(await page.locator('#drill-bar').innerText(), /DRILL[\s\S]*Leave[\s\S]*Real emergency/); assert.equal(await page.locator('#drill').getAttribute('lang'), 'en');
  await clean('說明頁'); assert.ok(!(await page.locator('#lang').isVisible()));
  await page.click('[data-act=safe]');
  for (let n = 1; n <= 3; n++) {
    assert.match(await page.locator('#drill h2').innerText(), new RegExp(`^Drill question ${n} of 3`)); await page.click('[data-act=think]'); await clean(`第 ${n} 題`);
    await page.locator('[data-option]').first().click(); await page.evaluate(() => document.querySelectorAll('#drill details').forEach((d) => { d.open = true; }));
    await clean(`第 ${n} 題的說明`); assert.ok(await page.locator('#drill-body a[href^="https://"]').count() >= 1); await page.click('[data-act=next]');
  }
  await clean('小卡'); await page.click('[data-act=flip]'); await clean('翻開小卡'); await page.click('[data-act=result]'); await clean('結果');
  assert.match(await page.locator('#drill h2').innerText(), /^Drill over: \d right out of \d/);
  // 答應記住後，切回中文還是同一份進度
  await page.click('[data-act=keep]'); const lit = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('survival-drill.v1')).skills).sort().join());
  await page.click('#drill-body .dock [data-act=quit]'); await page.click('#lang [data-lang=zh]'); await page.waitForSelector('.drill-tab .board');
  assert.match(await panel(page), /演練：點亮烽火台/); assert.equal(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('survival-drill.v1')).skills).sort().join()), lit);
  await english(page); await page.click('#t-guide'); await page.click('[data-do=drill]'); await page.waitForSelector('#drill-bar');
  await page.click('#drill-bar [data-act=real]'); await settle(page);
  assert.match(await panel(page), /what to do first[\s\S]*Call 119[\s\S]*Location/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]]) for (const large of [false, true]) for (const wide of [false, true]) {
  test(`英文演練 ${width}×${height}${large ? ' 大字' : ''}${wide ? ' 寬字型' : ''}：每一步都不超出畫面，按鈕按得到、字沒切到`, async () => {
    const { ctx, page } = await open({ width, height });
    if (large) await page.click('#panel [data-size=large]');
    await english(page);
    if (wide) await page.addStyleTag({ content: '*{font-family:"DejaVu Sans",Verdana,sans-serif!important}' });
    const fits = async (where) => assert.deepEqual(await page.evaluate(() => {
      // 上排的字和按鈕：量字真正的範圍，不能疊到，也不能超出畫面
      const bar = [...document.querySelectorAll('#drill-bar b, #drill-bar button')].map((e) => { const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(), x = e.getBoundingClientRect(); return [Math.min(t.left, x.left), Math.max(t.right, x.right)]; });
      const box = document.querySelector('#drill-body') ?? document.querySelector('#panel');
      return { over: Math.max(0, document.documentElement.scrollWidth - innerWidth, box.scrollWidth - box.clientWidth), bad: [...box.querySelectorAll('button'), ...document.querySelectorAll('#drill-bar button')].filter((b) => b.offsetParent && (b.offsetHeight < 43.5 || b.scrollWidth > b.clientWidth + 1)).map((b) => b.textContent), hit: bar.some(([, r], i) => r > (bar[i + 1]?.[0] ?? innerWidth) + 0.5) };
    }), { over: 0, bad: [], hit: false }, where);
    await page.click('#t-drill'); await page.waitForSelector('.drill-tab .board'); await fits('分頁');
    await page.click('.drill-tab .one button >> nth=0'); await page.waitForSelector('#drill h2'); await fits('說明'); await page.click('[data-act=safe]');
    if (await page.locator('[data-act=nomap]').count()) { await fits('選地點'); await page.click('[data-act=nomap]'); }
    for (let n = 1; n <= 3; n++) { await page.click('[data-act=think]'); await fits(`第 ${n} 題`); await page.locator('[data-option]').first().click(); await page.evaluate(() => document.querySelectorAll('#drill details').forEach((d) => { d.open = true; })); await fits(`說明 ${n}`); await page.click('[data-act=next]'); }
    await fits('小卡'); await page.click('[data-act=flip]'); await fits('翻開'); await page.click('[data-act=result]'); await fits('結果');
    await ctx.close();
  });
}

test('英文演練：只用中文開過一次，斷網後切英文也練得到；返回鍵先結束演練', async () => {
  const { ctx, page, errors } = await open({ sw: 'allow' });
  await page.waitForFunction(() => navigator.serviceWorker.controller); await page.reload(); await page.waitForSelector('html[data-ready]');
  await page.click('#t-drill'); await page.waitForSelector('.drill-tab .board'); await settle(page);
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector('html[data-ready]');
  await english(page); await page.click('#t-drill'); await page.waitForSelector('.drill-tab .board');
  assert.match(await panel(page), /light the beacons/i); assert.deepEqual(await stray(page), []);
  await page.click('.drill-tab .dock .btn'); await page.click('[data-act=safe]'); assert.match(await page.locator('#drill h2').innerText(), /^Drill question 1 of/);
  await page.goBack(); await page.waitForSelector('#drill', { state: 'detached' }); assert.equal(await page.locator('#t-drill').getAttribute('aria-selected'), 'true');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('手機沒有設中文：先看到英文提示，按了就換；設中文的人看不到', async () => {
  const other = await open({ locale: 'en-US' });
  assert.equal(await other.page.evaluate(() => document.documentElement.lang), 'zh-Hant');
  await other.page.click('#notice button:has-text("English")');
  assert.equal(await other.page.evaluate(() => document.documentElement.lang), 'en');
  await other.ctx.close();
  const local = await open();
  assert.ok(await local.page.locator('#notice').isHidden());
  await local.page.fill('#q', 'snake bite'); await local.page.click('#results .toen');
  assert.match(await local.page.locator('#results button').first().innerText(), /^Snake bite/);
  await local.ctx.close();
});

test('資料載入失敗時也能換語言，說明跟著換，119 還按得到', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-TW', serviceWorkers: 'block' });
  await ctx.route('**/data/handbook.json', (r) => r.fulfill({ status: 500 }));
  const page = await ctx.newPage();
  await page.goto(site.url); await page.waitForFunction(() => /資料沒有載入/.test(document.querySelector('#panel').textContent));
  await page.click('#lang [data-lang=en]');
  assert.match(await panel(page), /The data didn't load[\s\S]*call 119/);
  assert.equal(await page.locator('#sos').innerText(), 'Call 119');
  await ctx.close();
});

test('斷網：第一次打開後沒有網路，還是能切成英文、重開還是英文', async () => {
  const own = await serve();
  const { ctx, page } = await openIn(browser, own.url, { sw: 'allow' });
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await own.stop();
  await english(page); assert.match(await panel(page), /what to do first/);
  await page.reload(); await page.waitForSelector('html[data-ready]');
  assert.match(await panel(page), /what to do first/);
  await page.click('#t-report'); await page.waitForSelector('.show');
  await page.click('[data-kit=lamp]'); assert.match(await page.locator('#kit').innerText(), /SOS light/);
  await ctx.close();
});

/* ---------- 版面 ---------- */
for (const [width, height] of [[320, 568], [360, 640], [390, 844], [844, 390], [1280, 800]]) {
  for (const large of [false, true]) {
    test(`${width}×${height}${large ? ' 大字' : ''}：英文沒有被切掉，119 和切換鍵按得到`, async () => {
      const { ctx, page } = await open({ width, height });
      if (large) { await page.click('#panel [data-size=large]'); }
      await english(page); await settle(page);
      const hit = (sel) => page.evaluate((s) => { const el = document.querySelector(s), r = el.getBoundingClientRect(); return [[.5, .5], [.1, .5], [.9, .5]].every(([x, y]) => el.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))); }, sel);
      for (const sel of ['#sos', '#lang [data-lang=zh]', '#lang [data-lang=en]', '#locate', '#layers', '#q']) assert.ok(await hit(sel), `${sel} 被蓋住`);
      const cut = () => page.evaluate(() => [...document.querySelectorAll('#scenarios button, #tabs button, #lang button, #sos, #panel .btn, #panel h2, #panel summary')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
      await page.click('#scenarios [data-key=quake]');
      for (const x of ['guide', 'near', 'report', 'mine', 'drill']) {
        await page.click(`#t-${x}`); await settle(page);
        await page.evaluate(() => document.querySelectorAll('#panel details').forEach((d) => { d.open = true; }));
        assert.deepEqual(await cut(), [], x);
        const r = await page.evaluate(() => { const p = document.querySelector('#panel'); return { page: document.documentElement.scrollWidth - innerWidth, panel: p.scrollWidth - p.clientWidth, small: [...document.querySelectorAll('header button, #tools > button, #sheet button:not(#grip), #sheet .btn, summary')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.textContent) }; });
        assert.ok(r.page <= 0 && r.panel <= 0, `${x} 超出 ${r.page}/${r.panel}`); assert.deepEqual(r.small, [], x);
      }
      await ctx.close();
    });
  }
}

test('無障礙檢查：英文的四個分頁沒有嚴重問題', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const { ctx, page } = await open({ colorScheme, bypassCSP: true });
    await english(page); await page.addScriptTag({ path: AXE });
    for (const x of ['guide', 'near', 'report', 'mine', 'drill']) {
      await page.click(`#t-${x}`); await settle(page);
      const found = await page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id}: ${v.nodes[0].html.slice(0, 120)}`));
      assert.deepEqual(found, [], `${colorScheme} ${x}`);
    }
    await ctx.close();
  }
});
