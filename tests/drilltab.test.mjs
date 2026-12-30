// 「演練」分頁：五個分頁放得下、119 照樣按得到、沒進度也看得懂、舊進度接得上、斷網和返回鍵。
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { KEY, empty, plus } from '../site/drill/progress.js';
import { launch } from './browser.mjs';
import { FULL_BANK, open as openIn, serve } from './site.mjs';

const BANK = JSON.parse(await readFile(FULL_BANK, 'utf8'));
const D0 = '2027-01-05', OLD = BANK.skills.filter((s) => !s.id.startsWith('quake-'));
let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const open = (options, url = site.url) => openIn(browser, url, options);
const tabs = (page) => page.click('#t-drill').then(() => page.waitForSelector('.drill-tab .board'));
const panel = (page) => page.locator('#panel').innerText();
const put = (page, save) => page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(save)]);
const kept = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
// 改版前的存檔：只有 8 座
const before15 = () => ({ ...empty(), skills: Object.fromEntries(OLD.map((s, i) => [s.id, { step: 1 + (i % 3), last: plus(D0, -10), due: plus(D0, i < 2 ? -1 : 5), last_variant: s.practice[0], kept: false }])), cards: ['card-01', 'card-02'] });

const rows = [];
for (const [width, height] of [[320, 568], [360, 640], [390, 844], [568, 320], [844, 390], [1280, 800]]) {
  for (const large of [false, true]) for (const lang of ['zh', 'en']) {
    test(`${width}×${height}${large ? ' 大字' : ''} ${lang}：五個分頁一排、字沒切到，119 沒被蓋住`, async () => {
      const { ctx, page, errors } = await open({ width, height });
      if (large) await page.click('#panel [data-size=large]');
      if (lang === 'en') { await page.click('#lang [data-lang=en]'); await page.waitForFunction(() => document.documentElement.lang === 'en'); }
      const sos = () => page.evaluate(() => { const e = document.querySelector('#sos'), r = e.getBoundingClientRect(); return [[.5, .5], [.1, .5], [.9, .5]].every(([x, y]) => e.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))); });
      assert.ok(await sos(), '第一個畫面的 119');
      await tabs(page); assert.ok(await sos(), '演練分頁的 119');
      const got = await page.evaluate(() => {
        const list = [...document.querySelectorAll('#tabs button')], box = list.map((b) => b.getBoundingClientRect()), p = document.querySelector('#panel');
        // 每個字實際的寬度，和按鈕內側的空間比
        const room = list.map((b, i) => { const r = document.createRange(); r.selectNodeContents(b); return Math.round((box[i].width - r.getBoundingClientRect().width) * 10) / 10; });
        const go = document.querySelector('.drill-tab .dock .btn'), g = go.getBoundingClientRect(), v = p.getBoundingClientRect();
        return { n: list.length, row: new Set(box.map((r) => r.top)).size, lines: list.map((b) => { const r = document.createRange(); r.selectNodeContents(b); return r.getClientRects().length; }), room, cut: list.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent), small: box.filter((r) => r.width < 43.5 || r.height < 43.5 || r.left < -0.5 || r.right > innerWidth + 0.5).length,
          over: Math.max(document.documentElement.scrollWidth - innerWidth, p.scrollWidth - p.clientWidth), go: getComputedStyle(go.parentElement).display === 'none' || (g.top >= v.top && g.bottom <= innerHeight + 1),
          under: getComputedStyle(go.parentElement).display === 'none' ? 0 : Math.round(innerHeight - go.parentElement.getBoundingClientRect().bottom), one: Math.min(...[...p.querySelectorAll('.one button')].map((b) => b.offsetWidth)), fire: p.querySelector('.island').getBoundingClientRect().top - v.top,
          bad: [...p.querySelectorAll('button')].filter((b) => b.offsetParent && (b.offsetHeight < 43.5 || b.scrollWidth > b.clientWidth + 1)).map((b) => b.textContent) };
      });
      assert.deepEqual([got.n, got.row, got.cut, got.small, got.bad], [5, 1, [], 0, []], JSON.stringify(got));
      assert.ok(got.lines.every((l) => l === 1), '分頁的字折成兩行'); assert.ok(got.over <= 0, `超出 ${got.over}`); assert.ok(got.go, '開始鍵不用捲就看得到');
      assert.ok(got.under <= 0, `開始鍵下面露出 ${got.under}`); assert.ok(got.one >= 44, `只練一種的按鈕太窄：${got.one}`); if (height >= 800 && lang === 'zh' && !large) assert.ok(got.fire < 170, `一打開看不到烽火台：${got.fire}`);
      assert.ok(Math.min(...got.room) >= 3.5, `字和字太近：${got.room}`);
      rows.push({ 畫面: `${width}×${height}${large ? ' 大字' : ''} ${lang}`, 最窄的留白: Math.min(...got.room) });
      assert.deepEqual(errors, []);
      await ctx.close();
    });
  }
}
test('把量到的留白寫進 02_data', async () => { assert.equal(rows.length, 24); await writeFile(new URL('../02_data/drill_tab.json', import.meta.url), `${JSON.stringify({ 說明: '由 tests/drilltab.test.mjs 產生', 分頁數: 5, 結果: rows }, null, 1)}\n`); });

test('打開地圖先到真實的做法和 119，不載入演練，也沒有邀請或紅點', async () => {
  const { ctx, page, requests } = await open();
  await put(page, before15()); await page.reload(); await page.waitForSelector('html[data-ready]'); await page.waitForTimeout(300);
  assert.equal(await page.locator('#t-guide').getAttribute('aria-selected'), 'true'); assert.match(await panel(page), /第一個動作/);
  assert.ok(await page.locator('#sos').isVisible()); assert.ok(await page.locator('#notice').isHidden());
  assert.equal(await page.locator('#t-drill').innerText(), '演練'); assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#t-drill'), '::after').content), 'none');
  assert.ok(!requests.some((r) => r.url.includes('/drill/')));
  await ctx.close();
});

test('沒有進度也看得懂；從分頁開始，按一次「我坐著」就出題，離開後回到分頁', async () => {
  const { ctx, page, errors, requests } = await open();
  await tabs(page);
  const text = await panel(page);
  assert.match(text, /一座代表一個救命動作/); assert.match(text, /這裡是練習/); assert.match(text, /真的出事，看「做法」或打 119/); assert.match(text, /開始一輪（3 題）/);
  assert.equal(await page.locator('.drill-tab .board li').count(), BANK.skills.length); assert.equal(await page.locator('.drill-tab .tower').count(), BANK.skills.length);
  assert.ok(!/連續|排名|稀有|倒數/.test(text)); assert.equal(await page.locator('#drill').count(), 0);
  await page.click('.drill-tab .dock .btn'); await page.waitForSelector('#drill h2'); assert.match(await page.locator('#drill h2').innerText(), /這是演練，不是真的/);
  await page.click('[data-act=safe]'); assert.match(await page.locator('#drill h2').innerText(), /^演練第 1 題/);
  await page.goBack(); await page.waitForSelector('#drill', { state: 'detached' });
  assert.equal(await page.locator('#t-drill').getAttribute('aria-selected'), 'true');
  await page.waitForTimeout(150); assert.equal(await page.evaluate(() => history.state?.d), 1);
  await page.goBack(); await page.waitForFunction(() => /第一個動作/.test(document.querySelector('#panel h2').textContent)); assert.ok(page.url().startsWith(site.url));
  await tabs(page); await page.click('.drill-tab .dock .btn'); await page.click('#drill-bar [data-act=quit]'); await page.waitForSelector('.drill-tab .board');
  await page.waitForTimeout(150); assert.equal(await page.evaluate(() => history.state?.d), 1);
  // 真的出事：回到真實的做法和 119，不是回到演練分頁
  await page.click('.drill-tab .dock .btn'); await page.click('#drill-bar [data-act=real]'); await page.waitForSelector('#panel a[href="tel:119"]');
  assert.equal(await page.locator('#t-guide').getAttribute('aria-selected'), 'true');
  assert.ok(requests.every((r) => r.method === 'GET' && !r.body)); assert.deepEqual(errors, []);
  await ctx.close();
});

test('在演練分頁按情境，馬上看到真的做法；按定位，馬上看到附近', async () => {
  const { ctx, page } = await open();
  await tabs(page); await page.click('#scenarios [data-key=quake]'); await page.waitForFunction(() => /地震：第一個動作/.test(document.querySelector('#panel').textContent));
  await tabs(page); await page.click('#locate'); await page.waitForSelector('.near button');
  await ctx.close();
});

test('只練地震：兩題計分、一題討論；討論題不叫人搖晃時打 119', async () => {
  const { ctx, page } = await open();
  await tabs(page); await page.click('.drill-tab [data-only=quake]'); await page.click('[data-act=safe]');
  for (const n of [1, 2, 3]) {
    const setup = await page.locator('.setup').innerText(), d = BANK.drills.find((x) => x.setup === setup);
    assert.equal(d.scenario, 'quake'); assert.equal(d.kind, n === 3 ? 'discuss' : 'choose');
    await page.click('[data-act=think]'); await page.locator('[data-option]').first().click();
    const text = await page.locator('#drill-body').innerText();
    if (n === 3) { assert.match(text, /各方怎麼說[\s\S]*本手冊寫/); assert.match(text, /搖晃時來不及問人/); assert.ok(!/執勤員/.test(text)); } else assert.match(text, /手冊「地震 > /);
    await page.click('[data-act=next]');
  }
  await page.click('[data-act=flip]'); await page.click('[data-act=result]'); assert.match(await page.locator('#drill-body').innerText(), /平時功課[\s\S]*趴下、掩護、穩住/);
  await ctx.close();
});

test('改版前的 8 座進度都還在，新的地震三座沒點亮；該複習的先出', async () => {
  const { ctx, page, errors } = await open();
  await page.clock.setFixedTime(new Date(`${D0}T09:00:00+08:00`)); const was = before15(); await put(page, was);
  await tabs(page); const text = await panel(page);
  assert.match(text, new RegExp(`亮了 8 座，共 ${BANK.skills.length} 座。今天有 2 座該添柴火：${OLD[0].name}、${OLD[1].name}。`)); assert.match(text, /去添柴火（3 題）/); assert.match(text, /求生小卡，翻過 2 張/);
  assert.equal(await page.locator('.drill-tab .board .lit').count(), 8); assert.deepEqual(await kept(page), was); // 只看不改
  await page.click('.drill-tab .dock .btn'); await page.click('[data-act=safe]');
  const asked = []; while (await page.locator('.setup').count()) { asked.push(await page.locator('.setup').innerText()); await page.click('[data-act=think]'); await page.locator('[data-option]').first().click(); await page.click('[data-act=next]'); }
  const ids = asked.map((s) => BANK.drills.find((d) => d.setup === s).id);
  assert.ok(ids[0].startsWith('war-') && ids[1].startsWith('war-') && ids[2].startsWith('quake-'), ids.join());
  const now = await kept(page); for (const s of OLD.slice(2)) assert.deepEqual(now.skills[s.id], was.skills[s.id], s.id);
  assert.equal(now.cards.length, 3); assert.deepEqual(errors, []);
  await ctx.close();
});

test('分頁上能記住和清掉進度，清掉要按兩次', async () => {
  const { ctx, page } = await open();
  await put(page, before15()); await tabs(page);
  await page.locator('.drill-tab summary', { hasText: '練習進度' }).click();
  await page.click('.drill-tab [data-act=forget]'); assert.ok(await kept(page)); await page.click('.drill-tab [data-act=forget]');
  await page.waitForFunction(() => /一座代表一個救命動作/.test(document.querySelector('#panel').textContent)); assert.equal(await kept(page), null);
  await page.locator('.drill-tab summary', { hasText: '指南針盤面' }).click(); await page.click('.drill-tab [data-kit=compass]'); await page.waitForSelector('#kit[open]');
  await page.goBack(); await page.waitForSelector('#kit[open]', { state: 'detached' }); assert.ok(await page.locator('.drill-tab .board').count());
  await ctx.close();
});

test('斷網：沒下載過就說清楚，下載過就照樣能看能練；題目和手冊不同版就不出題', async () => {
  const s = await serve(), { ctx, page, errors } = await open({ sw: 'allow' }, s.url);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller); await s.stop();
  await page.click('#t-drill'); await page.waitForFunction(() => /演練還沒下載/.test(document.querySelector('#panel').textContent)); assert.ok(await page.locator('#sos').isVisible());
  await ctx.close();
  const o = await serve(), b = await open({ sw: 'allow' }, o.url);
  await b.page.waitForFunction(() => !!navigator.serviceWorker.controller); await tabs(b.page); await o.stop();
  await b.page.reload(); await b.page.waitForSelector('html[data-ready]'); await tabs(b.page); await b.page.click('.drill-tab .dock .btn'); await b.page.click('[data-act=safe]'); await b.page.waitForSelector('.setup');
  await b.ctx.close();
  const c = await open(); await c.page.route('**/drill/bank.json', (r) => r.fulfill({ json: { ...BANK, handbook: 'other' } }));
  await c.page.click('#t-drill'); await c.page.waitForFunction(() => /題目要更新/.test(document.querySelector('#panel').textContent)); assert.equal(await c.page.locator('.drill-tab .dock').count(), 0);
  await c.ctx.close(); assert.deepEqual(errors, []);
});
