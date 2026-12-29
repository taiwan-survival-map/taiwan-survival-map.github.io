// 只在測試分支用：拍手機畫面，不併入 main
import { mkdirSync } from 'node:fs';
import { launch } from '../tests/browser.mjs';
import { open, section, serve } from '../tests/site.mjs';
mkdirSync('shots', { recursive: true });
const s = await serve(), b = await launch();
for (const [name, o] of [['light', { colorScheme: 'light' }], ['dark', { colorScheme: 'dark' }]]) {
  const { ctx, page } = await open(b, s.url, { width: 360, height: 740, ...o });
  await section(page, 'family'); await page.click('[data-sec=family] > summary'); await section(page, 'support');
  await page.locator('#support').scrollIntoViewIfNeeded(); await page.evaluate(() => { document.querySelector('#panel').scrollTop = 9999; });
  const jpg = await page.screenshot({ path: `shots/support-${name}.jpg`, type: 'jpeg', quality: 60 });
  console.log(`SHOT ${name} ${jpg.toString('base64')}`); await ctx.close();
}
await b.close(); await s.stop();
