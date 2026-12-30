// 題目先收起來時，網站真正用的題庫還玩得下去：沒有收起來的題目、進度留著、只練戰時也不會空白。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { KEY, answer, empty, makeRound, plus } from '../site/drill/progress.js';
import { launch } from './browser.mjs';
import { FULL_BANK, SITE, open as openIn, serve } from './site.mjs';

const read = async (f) => JSON.parse(await readFile(f, 'utf8'));
const BANK = await read(`${SITE}/drill/bank.json`), FULL = await read(FULL_BANK);
const AWAY = FULL.drills.filter((d) => !BANK.drills.some((x) => x.id === d.id)), GONE = FULL.skills.filter((s) => !BANK.skills.some((x) => x.id === s.id));
const skip = AWAY.length ? false : '現在沒有收起來的題目';
const D0 = '2027-01-05';

test('連玩 90 天，每一輪都有題目，不會出現收起來的', { skip }, () => {
  for (const only of [null, 'war', 'quake', 'mountain', 'river', 'coast']) {
    const save = empty();
    // 之前練過收起來的那幾座
    for (const s of GONE) save.skills[s.id] = { step: 2, last: D0, due: plus(D0, 1), last_variant: s.practice[0], kept: false };
    const kept = JSON.stringify(GONE.map((s) => save.skills[s.id]));
    for (let i = 0, now = D0; i < 90; i++, now = plus(now, 1)) {
      const r = makeRound(BANK, save, now, only);
      assert.ok(r.length >= 1 && r.length <= 3 && r.every((x) => x.d) && r.some((x) => x.skill), `${only} 第 ${i} 天`);
      assert.ok(!r.some((x) => AWAY.some((d) => d.id === x.d.id)));
      for (const { skill, d } of r) if (skill) save.skills[skill.id] = answer(save.skills[skill.id], skill, d.id, true, now);
    }
    assert.equal(JSON.stringify(GONE.map((s) => save.skills[s.id])), kept);
  }
});

let browser, site;
before(async () => { browser = await launch(); site = await serve({ full: false }); });
after(async () => { await browser.close(); await site.stop(); });

const start = async (page) => { await page.evaluate(() => document.querySelector('#t-guide').click()); await page.click('[data-do=drill]'); await page.click('[data-act=safe]'); await page.waitForSelector('.board'); };
async function round(page, button) {
  await page.click(button);
  const seen = [];
  for (let n = 1; ; n++) {
    await page.waitForFunction((k) => document.querySelector('#drill h2')?.textContent.startsWith(`演練第 ${k} 題，`), n);
    seen.push(await page.locator('.setup').innerText());
    const all = Number((await page.locator('#drill h2').innerText()).match(/共 (\d) 題/)[1]);
    await page.click('[data-act=think]'); await page.locator('[data-option]').first().click(); await page.click('[data-act=next]');
    if (n === all) break;
  }
  if (await page.locator('[data-act=flip]').count()) { await page.click('[data-act=flip]'); await page.click('[data-act=result]'); }
  assert.match(await page.locator('#drill h2').innerText(), /演練結束/);
  return seen;
}

test('畫面說明哪幾座先收起來；六種玩法都玩得完；舊進度不報錯、不算進該練的、也不會被清掉', { skip }, async () => {
  const { ctx, page, errors } = await openIn(browser, site.url);
  const old = { schema_version: 1, skills: Object.fromEntries(GONE.map((s) => [s.id, { step: 2, due: '2026-01-02', last: '2026-01-01', last_variant: s.practice[0], kept: false }])), cards: ['card-01'], day: null, rounds: 0 };
  await page.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, JSON.stringify(old)]);
  await start(page);
  const text = await page.locator('#drill-body').innerText();
  for (const s of GONE) assert.match(await page.locator('#paused').innerText(), new RegExp(s.name));
  assert.equal(await page.locator('.board li').count(), BANK.skills.length); assert.ok(!/該添柴火/.test(text));
  const bad = new Set(AWAY.map((d) => d.setup));
  for (const button of ['[data-act=go]', ...['war', 'quake', 'mountain', 'river', 'coast'].map((s) => `[data-scenario=${s}]`)]) {
    const seen = await round(page, button); assert.ok(seen.length >= 1 && !seen.some((s) => bad.has(s)), button);
    await page.click('[data-act=again]'); await page.waitForSelector('.board');
  }
  const now = JSON.parse(await page.evaluate((k) => localStorage.getItem(k), KEY));
  for (const s of GONE) assert.deepEqual(now.skills[s.id], old.skills[s.id]);
  assert.deepEqual(errors, []);
  await ctx.close();
});
