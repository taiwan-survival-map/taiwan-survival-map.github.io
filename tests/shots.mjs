// 只給測試分支用：拍幾張英文演練的畫面看版面，印在紀錄裡。不進 main。
import { launch } from './browser.mjs';
import { open, serve } from './site.mjs';
const browser = await launch(), site = await serve();
const shot = async (page, name) => { await page.waitForTimeout(400); console.log(`SHOT ${name} ${(await page.screenshot({ type: 'jpeg', quality: 55 })).toString('base64')}`); };
for (const [name, o, large, only] of [['390', { width: 390, height: 844 }, 0, 'war'], ['320-large', { width: 320, height: 568 }, 1, 'quake'], ['844x390', { width: 844, height: 390 }, 0, 'coast']]) {
  const { ctx, page } = await open(browser, site.url, o);
  if (large) await page.click('#panel [data-size=large]');
  await page.click('#lang [data-lang=en]'); await page.click('#t-drill'); await page.waitForSelector('.drill-tab .board'); await shot(page, `${name}-tab`);
  await page.click(`.drill-tab [data-only=${only}]`); await page.waitForSelector('[data-act=safe]'); await shot(page, `${name}-intro`); await page.click('[data-act=safe]');
  if (await page.locator('[data-act=nomap]').count()) await page.click('[data-act=nomap]');
  for (let n = 1; await page.locator('.setup').count(); n++) {
    await page.click('[data-act=think]'); if (n < 3) await shot(page, `${name}-q${n}`);
    await page.locator('[data-option]').first().click(); if (n < 4) await shot(page, `${name}-q${n}-after`); await page.click('[data-act=next]');
  }
  await page.click('[data-act=flip]'); await shot(page, `${name}-card`); await page.click('[data-act=result]'); await shot(page, `${name}-end`);
  await ctx.close();
}
await browser.close(); await site.stop();
