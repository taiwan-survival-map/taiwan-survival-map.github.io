// 演練的進度：間隔、重測題、小卡、收工、答應才存。會把結果寫到 02_data。
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { KEY, answer, between, empty, level, makeRound, nextVisit, normalize, plus, variant } from '../site/drill/progress.js';
import { launch } from './browser.mjs';
import { FULL_BANK, open as openIn, section, serve } from './site.mjs';

const BANK = JSON.parse(await readFile(FULL_BANK, 'utf8'));
const D0 = '2027-01-05', S = BANK.skills.find((s) => s.id === 'river-rise');
let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const open = (options) => openIn(browser, site.url, options);

test('一路答對：第 0、1、8、29、89 天各考一次，第 29 天考重測題', () => {
  let p, now = D0; const days = [], ids = [];
  for (let i = 0; i < 5; i++) { const v = variant(S, p, now); days.push(between(D0, now)); ids.push(v); p = answer(p, S, v, true, now); now = p.due; }
  assert.deepEqual(days, [0, 1, 8, 29, 89]);
  assert.deepEqual(ids.slice(0, 4), ['river-01', 'river-11', 'river-01', 'river-12']);
  assert.equal(p.kept, true); assert.equal(level(p), 4);
});
test('平時的題目照順序輪流，兩題或三題都一樣', () => {
  const s = { practice: ['a', 'b', 'c'], test: 't' }, next = (last) => variant(s, last && { last: D0, last_variant: last }, D0);
  assert.deepEqual([undefined, 'a', 'b', 'c', 't', '舊題號'].map(next), ['a', 'b', 'c', 'a', 'a', 'a']);
});
test('提早重玩不加速；答錯退一級但不熄滅，同一天最多退一次', () => {
  let p = answer(null, S, 'river-01', true, D0);
  for (let i = 0; i < 10; i++) p = answer(p, S, variant(S, p, D0), true, D0);
  assert.equal(p.step, 1); assert.equal(p.due, plus(D0, 1));
  p = { ...p, step: 4, last: D0, due: plus(D0, 60) };
  const day = plus(D0, 60);
  p = answer(p, S, 'river-12', false, day); assert.equal(p.step, 3); assert.equal(p.due, plus(day, 1));
  p = answer(p, S, 'river-01', false, day); assert.equal(p.step, 3);
  for (let i = 1; i < 9; i++) p = answer(p, S, 'river-01', false, plus(day, i));
  assert.equal(p.step, 1);
  assert.equal(answer(null, S, 'river-01', false, D0).step, 0);
});
test('平時提早練過，就不算「隔一個月」', () => {
  let p = { step: 3, last: D0, due: plus(D0, 21), last_variant: 'river-01', kept: false };
  p = answer(p, S, variant(S, p, plus(D0, 15)), true, plus(D0, 15));
  const v = variant(S, p, plus(D0, 21)); assert.notEqual(v, S.test);
  assert.equal(answer(p, S, v, true, plus(D0, 21)).kept, false);
});
test('手機日期亂改、存檔壞掉，都不會卡住', () => {
  const future = { skills: { 'river-rise': { step: 4, last: '2030-01-01', due: '2030-03-02', last_variant: 'river-01' } }, day: '2030-01-01', rounds: 9, cards: ['card-01', 'card-01', 'x'] };
  const s = normalize(future, D0);
  assert.deepEqual([s.skills['river-rise'].last, s.skills['river-rise'].due, s.rounds, s.cards], [D0, plus(D0, 1), 0, ['card-01']]);
  for (const bad of [null, 1, 'x', [], { skills: 3 }, { skills: { a: null } }, { skills: { a: { step: 'x', last: '2027-99-99', due: 1 } } }]) assert.deepEqual(normalize(bad, D0), empty());
  assert.equal(normalize({ skills: { a: { step: 99, last: D0, due: '2099-01-01' } } }, D0).skills.a.due, plus(D0, 60));
});
test('連玩 120 天：每輪的題目不重複，相反的兩座一定連著出，重測題只在隔 21 天以上出現', () => {
  const save = empty(); let now = D0, tests = 0; const kept = [];
  for (let i = 0; i < 120; i++, now = plus(now, 1)) for (const only of [null, ['war', 'quake', 'mountain', 'river', 'coast'][i % 5]]) {
    const r = makeRound(BANK, save, now, only);
    assert.ok(only ? r.length === 3 : r.length >= 1 && r.length <= 3); assert.equal(new Set(r.map((x) => x.d.id)).size, r.length);
    const names = r.map((x) => x.skill?.id), a = names.indexOf('war-alarm');
    assert.equal(names.includes('war-alarm'), names.includes('war-gas')); if (a >= 0) assert.equal(names[a + 1], 'war-gas');
    if (only) assert.ok(r.filter((x) => x.d.scenario === only).length >= 2);
    for (const { skill, d } of r) if (skill) {
      const p = save.skills[skill.id];
      if (d.id === skill.test) { tests++; assert.ok(between(p.last, now) >= 21); }
      save.skills[skill.id] = answer(p, skill, d.id, true, now);
    }
    if (i > 100) kept.push(nextVisit(save, now).days);
  }
  assert.ok(kept.every((d) => d >= 0)); assert.equal(Object.keys(save.skills).length, BANK.skills.length);
});
test('照提醒回來練的人，30 天左右會遇到每一座的重測題', () => {
  const save = empty(); let now = D0; const seen = new Set();
  for (let i = 0; i < 60; i++, now = plus(now, 1)) for (let n = 0; n < 2; n++) {
    const due = Object.values(save.skills).some((p) => p.due <= now) || Object.keys(save.skills).length < BANK.skills.length;
    if (!due) break;
    for (const { skill, d } of makeRound(BANK, save, now)) { if (d.id === skill.test) seen.add(skill.id); save.skills[skill.id] = answer(save.skills[skill.id], skill, d.id, true, now); }
  }
  assert.equal(seen.size, BANK.skills.length, [...seen].join());
});

/* ---------- 畫面 ---------- */
async function start(page) { await page.click('#t-guide'); await page.click('[data-do=drill]'); await page.click('[data-act=safe]'); await page.waitForSelector('.board'); }
const RIGHT = Object.fromEntries(BANK.drills.filter((d) => d.kind === 'choose').map((d) => [d.setup, d.options.find((o) => o.result === 'right').text]));
async function round(page, right = true) {
  await page.click('[data-act=go]');
  while (await page.locator('.setup').count()) { // 一輪可能少於三題
    const good = RIGHT[await page.locator('.setup').innerText()];
    await page.click('[data-act=think]');
    const n = (await page.locator('[data-option]').allInnerTexts()).findIndex((t) => (t === good) === right);
    await page.locator('[data-option]').nth(n).click(); await page.click('[data-act=next]');
  }
  let card = null;
  if (await page.locator('[data-act=flip]').count()) { const q = await page.locator('.card b').innerText(); card = BANK.cards.find((c) => c.question === q).id; await page.click('[data-act=flip]'); assert.ok((await page.locator('.card.open').innerText()).includes(BANK.cards.find((c) => c.id === card).answer.quote)); await page.click('[data-act=result]'); }
  return { card, text: await page.locator('#drill-body').innerText() };
}
const stored = (page) => page.evaluate((k) => localStorage.getItem(k), KEY);
const day = (page, iso) => page.clock.setFixedTime(new Date(`${iso}T09:00:00+08:00`));

test('不要記住：手機儲存空間沒有變化，也能一直玩', async () => {
  const { ctx, page, errors } = await open();
  const dump = () => page.evaluate(() => JSON.stringify({ ...localStorage }));
  const was = await dump();
  await start(page);
  assert.ok(!/要記住進度嗎/.test(await page.locator('#drill-body').innerText()));
  const one = await round(page); assert.match(one.text, /要記住進度嗎/);
  await page.click('[data-act=nokeep]');
  for (let i = 0; i < 3; i++) { await page.click('[data-act=again]'); assert.ok(!/要記住進度嗎/.test((await round(page)).text)); }
  assert.equal(await dump(), was); assert.deepEqual(errors, []);
  await page.reload(); await page.waitForSelector('html[data-ready]'); await start(page);
  assert.equal(await page.locator('.board .lit').count(), 0);
  await ctx.close();
});

test('記住進度：重開還在，每輪一張新卡，第三輪不加進度', async () => {
  const { ctx, page } = await open();
  await day(page, D0); await start(page);
  const a = await round(page, false); assert.ok(a.card, '全部答錯也有卡'); assert.match(a.text, /明天有 3 座要添柴火/);
  await page.click('[data-act=keep]'); assert.match(await page.locator('#ask').innerText(), /記住了/);
  await page.click('[data-act=again]');
  const b = await round(page); assert.ok(b.card && b.card !== a.card); assert.match(b.text, /今天夠了/);
  const saved = await stored(page);
  await page.click('[data-act=again]'); assert.match(await page.locator('.dock').innerText(), /不會加進度/);
  const c = await round(page); assert.equal(c.card, null); assert.match(c.text, /沒有加進度/);
  assert.equal(await stored(page), saved);
  await page.reload(); await page.waitForSelector('html[data-ready]');
  assert.equal(await page.locator('#drill').count(), 0); // 開網站先看到真實地圖
  await day(page, plus(D0, 1)); await start(page);
  assert.match(await page.locator('.lead').innerText(), /今天有 6 座該添柴火/);
  await ctx.close();
});

test('12 張小卡翻完前不重複，翻完就不再出；畫面沒有稀有、機率、連續天數', async () => {
  const { ctx, page } = await open(); const got = [];
  for (let i = 0; i < 7; i++) {
    await day(page, plus(D0, i)); await start(page);
    for (let n = 0; n < 2; n++) {
      const r = await round(page, i % 2 === 0); if (r.card) got.push(r.card);
      assert.ok(!/稀有|機率|連續|排名|排行|分享/.test(r.text));
      if (!i && !n) await page.click('[data-act=keep]');
      await page.click('[data-act=again]');
    }
    await page.click('#drill-bar [data-act=quit]');
  }
  assert.equal(got.length, 12); assert.equal(new Set(got).size, 12);
  await start(page); await page.locator('summary', { hasText: '求生小卡' }).click();
  assert.equal(await page.locator('.deck li').count(), 12);
  await ctx.close();
});

test('存檔不含位置和答案、不送出手機；只清約定留著，全部清除會刪', async () => {
  const { ctx, page, requests } = await open();
  await start(page); await round(page); await page.click('[data-act=keep]');
  const text = await stored(page), save = JSON.parse(text);
  assert.deepEqual(Object.keys(save).sort(), ['cards', 'day', 'rounds', 'schema_version', 'skills']);
  for (const p of Object.values(save.skills)) assert.deepEqual(Object.keys(p).sort(), ['due', 'kept', 'last', 'last_variant', 'step']);
  assert.ok(!/\d{2,3}\.\d{3,}|lat|lng|選/.test(text)); assert.ok(requests.every((r) => r.method === 'GET' && !r.body && !/step|card-\d/.test(r.url)));
  await page.click('#drill-bar [data-act=quit]');
  const wipe = async (what, words) => { await section(page, 'privacy'); await page.click(`[data-wipe=${what}]`); await page.click(`[data-wipe=${what}]`); await page.waitForFunction((w) => document.querySelector('#notice').textContent === w, words); };
  await section(page, 'privacy'); assert.match(await page.locator('[data-sec=privacy]').innerText(), /演練的進度要你同意才會存/);
  await wipe('family', '約定已清除。'); assert.equal(await stored(page), text);
  await wipe('all', '全部清除了。'); assert.equal(await stored(page), null);
  await start(page); assert.equal(await page.locator('.board .lit').count(), 0); // 畫面上的進度也一起清掉
  await round(page); assert.equal(await stored(page), null);
  await page.click('[data-act=keep]'); await page.click('[data-act=again]');
  await page.locator('summary', { hasText: '練習進度' }).click(); await page.click('[data-act=forget]'); await page.click('[data-act=forget]');
  assert.equal(await stored(page), null);
  await writeFile(new URL('../02_data/memory_privacy.json', import.meta.url), `${JSON.stringify({ 說明: '由 tests/memory.test.mjs 產生', 存的欄位: Object.keys(save), 每座的欄位: Object.keys(Object.values(save.skills)[0]), 送出進度的請求: 0, 只清約定後還在: true, 全部清除後還在: false }, null, 1)}\n`);
  await ctx.close();
});

test('有該練的題目時，主地圖也沒有紅點、彈窗或提醒', async () => {
  const { ctx, page } = await open();
  const look = async () => { await page.reload(); await page.waitForSelector('html[data-ready]'); await page.click('#t-guide'); return page.evaluate(() => [document.title, document.querySelector('nav, [role=tablist]').outerHTML, document.querySelector('#notice').textContent, document.querySelector('[data-do=drill]').outerHTML]); };
  const was = await look();
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify({ schema_version: 1, skills: { 'river-rise': { step: 1, last: '2026-01-01', due: '2026-01-02', last_variant: 'river-01', kept: false } }, cards: [], day: null, rounds: 0 })]);
  assert.deepEqual(await look(), was);
  await ctx.close();
});

test('存不了的瀏覽器：照樣能玩，不問要不要記住', async () => {
  const { ctx, page, errors } = await open();
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('no'); }; Storage.prototype.getItem = () => { throw new Error('no'); }; });
  await start(page); assert.ok(!/要記住進度嗎/.test((await round(page)).text)); assert.deepEqual(errors, []);
  await ctx.close();
});

test('手機設定「減少動態效果」時沒有動畫', async () => {
  for (const [reducedMotion, name] of [['reduce', 'none'], ['no-preference', 'drill-pop']]) {
    const { ctx, page } = await open({ reducedMotion });
    await start(page); await page.click('[data-act=go]'); await page.click('[data-act=think]'); await page.locator('[data-option]').first().click();
    assert.equal(await page.locator('.verdict i').evaluate((e) => getComputedStyle(e).animationName), name);
    await ctx.close();
  }
});
