// 只給測試分支用：操作教學每一步的畫面，拼成幾張大圖。不進 main。
import { mkdir, readFile } from 'node:fs/promises';
import { launch } from './browser.mjs';
import { open, serve } from './site.mjs';
await mkdir('shots', { recursive: true });
const browser = await launch(), site = await serve();
for (const [name, o, large, lang] of [['320-large', { width: 320, height: 568 }, 1, 'zh'], ['320-large-en', { width: 320, height: 568 }, 1, 'en'], ['390', { width: 390, height: 844 }, 0, 'zh'], ['390-dark-large', { width: 390, height: 844, colorScheme: 'dark' }, 1, 'zh'], ['844x390', { width: 844, height: 390 }, 0, 'zh'], ['844x390-large-en', { width: 844, height: 390 }, 1, 'en'], ['1280', { width: 1280, height: 800 }, 0, 'zh']]) {
  const { ctx, page } = await open(browser, site.url, { ...o, storageState: { cookies: [], origins: [{ origin: new URL(site.url).origin, localStorage: [{ name: 'survival-tour.v1', value: 'new' }, { name: 'survival-map.v2', value: JSON.stringify({ text_size: large ? 'large' : 'standard', lang }) }] }] } });
  const got = [];
  for (let i = 0; i < 5; i++) { await page.waitForTimeout(250); got.push((await page.screenshot({ type: 'jpeg', quality: 70 })).toString('base64')); if (i < 4) await page.click('[data-tour=next]'); }
  if (name === '390') { await page.click('[data-tour=done]'); await page.waitForTimeout(200); await page.click('#t-mine'); await page.click('[data-sec=tour] > summary'); await page.waitForTimeout(300); got.push((await page.screenshot({ type: 'jpeg', quality: 70 })).toString('base64')); }
  await ctx.close();
  const sheet = await browser.newPage({ viewport: { width: Math.min(o.width, 640) * (o.width > 800 ? 2 : got.length) + 8 * got.length, height: 600 } });
  await sheet.setContent(`<body style="margin:0;background:#888;display:flex;flex-wrap:wrap;gap:8px">${got.map((b) => `<img style="width:${Math.min(o.width, 632)}px" src="data:image/jpeg;base64,${b}">`).join('')}`);
  await sheet.waitForTimeout(200); await sheet.screenshot({ path: `shots/${name}.jpg`, type: 'jpeg', quality: 65, fullPage: true }); await sheet.close();
}
await browser.close(); await site.stop();
if (process.env.SHOW) for (const f of process.env.SHOW.split(' ')) console.log(`SHOT ${f} ${(await readFile(`shots/${f}.jpg`)).toString('base64')}`);
