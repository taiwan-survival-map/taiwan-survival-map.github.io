// 只給測試分支用：拍幾張畫面看版面。不進 main。
import { mkdir } from 'node:fs/promises';
import { launch } from './browser.mjs';
import { open, serve } from './site.mjs';
await mkdir('shots', { recursive: true });
const browser = await launch(), site = await serve();
const save = { schema_version: 1, day: null, rounds: 0, cards: ['card-01', 'card-02'], skills: Object.fromEntries([['war-alarm', 2, '2026-12-01'], ['war-gas', 1, '2026-12-01'], ['mountain-lost', 3, '2027-02-01'], ['quake-indoor', 1, '2026-12-05']].map(([k, step, due]) => [k, { step, due, last: '2026-11-20', last_variant: '', kept: false }])) };
{ // 試用版：不撥號、有橫幅、演練玩得完一輪
  const { ctx, page, errors } = await open(browser, site.url, { geo: null });
  await page.click('#sos'); await page.waitForTimeout(100); const said = await page.locator('#notice').innerText(); await page.waitForTimeout(600);
  await page.click('#t-drill'); await page.waitForSelector('.drill-tab .board'); await page.screenshot({ path: 'shots/trial.jpg', type: 'jpeg', quality: 60 });
  const lit = await page.locator('.drill-tab .board li').count();
  await page.click('.drill-tab .dock .btn'); await page.click('[data-act=safe]'); let n = 0;
  while (await page.locator('.setup').count()) { n++; await page.click('[data-act=think]'); await page.locator('[data-option]').first().click(); await page.click('[data-act=next]'); }
  await page.click('[data-act=flip]'); await page.click('[data-act=result]'); await page.screenshot({ path: 'shots/trial-end.jpg', type: 'jpeg', quality: 60 });
  await page.click('[data-act=keep]'); await page.click('#drill-body [data-act=quit]'); await page.waitForSelector('.drill-tab .board'); await page.screenshot({ path: 'shots/trial-after.jpg', type: 'jpeg', quality: 60 });
  console.log('TRIAL', JSON.stringify({ said, lit, n, errors })); await ctx.close();
}
for (const [name, o, large, en, kept] of [['390', { width: 390, height: 844 }, 0, 0, 0], ['390-kept', { width: 390, height: 844 }, 0, 0, 1], ['320-large', { width: 320, height: 568 }, 1, 0, 1], ['320-large-en', { width: 320, height: 568 }, 1, 1, 0], ['360-large-dark', { width: 360, height: 640, colorScheme: 'dark' }, 1, 0, 1], ['844x390', { width: 844, height: 390 }, 0, 0, 1], ['1280', { width: 1280, height: 800 }, 0, 0, 1]]) {
  const { ctx, page } = await open(browser, site.url, o);
  if (kept) await page.evaluate((v) => localStorage.setItem('survival-drill.v1', v), JSON.stringify(save));
  if (large) await page.click('#panel [data-size=large]');
  if (en) await page.click('#lang [data-lang=en]');
  await page.waitForTimeout(300); await page.screenshot({ path: `shots/${name}-0home.jpg`, type: 'jpeg', quality: 60 });
  await page.click('#t-drill'); await page.waitForSelector('.drill-tab .board'); await page.waitForTimeout(300); await page.screenshot({ path: `shots/${name}-1tab.jpg`, type: 'jpeg', quality: 60 });
  await page.evaluate(() => { document.querySelector('#panel').scrollTop = 1e4; }); await page.screenshot({ path: `shots/${name}-2end.jpg`, type: 'jpeg', quality: 60 });
  if (name === '390') {
    await page.click('.drill-tab [data-only=quake]'); await page.click('[data-act=safe]');
    for (let n = 1; n < 4; n++) { await page.click('[data-act=think]'); await page.waitForTimeout(400); await page.screenshot({ path: `shots/q${n}.jpg`, type: 'jpeg', quality: 60 }); await page.locator('[data-option]').last().click(); await page.waitForTimeout(400); await page.screenshot({ path: `shots/q${n}-after.jpg`, type: 'jpeg', quality: 60 }); await page.click('[data-act=next]'); }
  }
  await ctx.close();
}
await browser.close(); await site.stop();
if (process.env.SHOW) for (const f of process.env.SHOW.split(' ')) console.log(`SHOT ${f} ${(await (await import('node:fs/promises')).readFile(`shots/${f}.jpg`)).toString('base64')}`);
