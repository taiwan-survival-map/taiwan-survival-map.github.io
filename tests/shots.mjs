// 只給測試分支用：「煙霧迎面飄來」那一題在各種螢幕的樣子，順便檢查沒有超出畫面、每個選項都按得到。不進 main。
import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { launch } from './browser.mjs';
import { open, serve } from './site.mjs';
await mkdir('shots', { recursive: true });
const browser = await launch(), site = await serve({ full: false }), origin = new URL(site.url).origin, sheets = { zh: [], en: [] };
for (const lang of ['zh', 'en']) for (const [name, o, large] of [['320', { width: 320, height: 568 }, 1], ['390', { width: 390, height: 844 }, 0], ['390-dark', { width: 390, height: 844, colorScheme: 'dark' }, 1], ['844', { width: 844, height: 390 }, 1], ['1280', { width: 1280, height: 800 }, 0]]) {
  for (const pick of [0, 1, 2]) {
    const past = { step: 1, last: '2026-12-29', due: '2026-12-30', kept: false };
    const { ctx, page, errors } = await open(browser, site.url, { ...o, storageState: { cookies: [], origins: [{ origin, localStorage: [{ name: 'survival-tour.v1', value: 'seen' }, { name: 'survival-map.v2', value: JSON.stringify({ text_size: large ? 'large' : 'standard', lang }) },
      { name: 'survival-drill.v1', value: JSON.stringify({ schema_version: 1, cards: [], day: null, rounds: 0, skills: { 'war-alarm': { ...past, last_variant: 'war-01' }, 'war-gas': { ...past, last_variant: 'war-02' } } }) }] }] } });
    const day = (await page.evaluate(() => new Date().getFullYear())); assert.ok(day >= 2026);
    const fits = async (what) => { const w = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, document.querySelector('#drill-body').scrollWidth - document.querySelector('#drill-body').clientWidth]); assert.ok(w.every((x) => x <= 1), `${lang} ${name} ${what} 超出 ${w}`); };
    const snap = async () => { await page.waitForTimeout(900); if (pick === 1) sheets[lang].push({ w: o.width, b: (await page.screenshot({ type: 'jpeg', quality: 70 })).toString('base64') }); };
    await page.click('#t-drill'); await page.click('#panel [data-do=drill][data-only=war]'); await page.click('[data-act=safe]');
    await page.waitForFunction(() => document.querySelector('#drill-q') || document.querySelector('#drill .setup'));
    if (await page.locator('#drill-q').count()) await page.click('[data-act=nomap]');
    await page.waitForSelector('#drill .setup'); await page.click('[data-act=think]'); await page.locator('[data-option]').first().click(); await page.click('[data-act=next]');
    assert.match(await page.locator('.setup').innerText(), lang === 'zh' ? /風迎面吹來/ : /wind is in your face/); await fits('題目'); await snap();
    await page.click('[data-act=think]'); assert.equal(await page.locator('[data-option]').count(), 3); await fits('選項'); await snap();
    const text = await page.locator('[data-option]').nth(pick).innerText(), good = /往樓上去|go upstairs/.test(text);
    await page.locator('[data-option]').nth(pick).click(); await fits('說明'); await snap();
    assert.equal(await page.locator('.verdict.right').count(), good ? 1 : 0);
    const said = await page.locator('.ifthen').innerText(); assert.match(said, lang === 'zh' ? /不要迎著走。進最近的建築/ : /walk into it\. Go into the nearest building/); assert.ok(!/往上風處離開|into the wind/.test(said));
    await page.click('#drill-body details > summary'); await fits('來源'); assert.ok(await page.locator('#drill-body .why li').count() === 2); await snap();
    await page.click('[data-act=next]'); assert.deepEqual(errors, []); await ctx.close();
  }
  console.log(`ok ${lang} ${name}`);
}
for (const lang of ['zh', 'en']) {
  const sheet = await browser.newPage({ viewport: { width: 1640, height: 600 } });
  await sheet.setContent(`<body style="margin:0;background:#888;display:flex;flex-wrap:wrap;gap:8px;align-items:flex-start">${sheets[lang].map(({ w, b }) => `<img style="width:${Math.min(w, 400)}px" src="data:image/jpeg;base64,${b}">`).join('')}`);
  await sheet.waitForTimeout(300); await sheet.screenshot({ path: `shots/${lang}.jpg`, type: 'jpeg', quality: 60, fullPage: true }); await sheet.close();
}
await browser.close(); await site.stop();
for (const f of process.env.SHOW.split(' ')) console.log(`SHOT ${f} ${(await readFile(`shots/${f}.jpg`)).toString('base64')}`);
