// 測試共用：開本機伺服器、用手機尺寸開網站，並記下所有網路請求。
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SITE = fileURLToPath(new URL('../site', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

// 有題目先收起來時，玩法的測試改用完整題庫，才測得到戰時和地圖那幾題。網站真正用的題庫在 held.test.mjs 測
export const FULL_BANK = fileURLToPath(new URL('../02_data/drill_bank_full.json', import.meta.url));
export async function serve({ full = true } = {}) {
  const server = createServer(async (req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    try {
      const file = full && path === '/drill/bank.json' ? FULL_BANK : join(SITE, normalize(path.endsWith('/') ? `${path}index.html` : path));
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((ok) => server.listen(0, ok));
  return { url: `http://localhost:${server.address().port}/`, stop: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }) };
}
// tour：預設當作看過操作教學。要測第一次進站，用 { tour: true }
export async function open(browser, url, options = {}) {
  const { width = 390, height = 844, sw = 'block', tiles = false, geo = { latitude: 25.0418, longitude: 121.5436, accuracy: 18 }, patch = {}, tour = false, ...rest } = options;
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: width < 900, hasTouch: width < 900, locale: 'zh-TW', timezoneId: 'Asia/Taipei', serviceWorkers: sw, ...(tour ? {} : { storageState: { cookies: [], origins: [{ origin: new URL(url).origin, localStorage: [{ name: 'survival-tour.v1', value: 'seen' }] }] } }), ...(geo ? { geolocation: geo, permissions: ['geolocation'] } : {}), ...rest });
  const requests = [], errors = [];
  ctx.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() }));
  await ctx.route('https://wmts.nlsc.gov.tw/**', (r) => (tiles ? r.fulfill({ contentType: 'image/png', body: PNG }) : r.abort()));
  // 改掉某個資料檔的內容，用來看更新失敗這類平常不會出現的畫面
  for (const [name, change] of Object.entries(patch)) {
    await ctx.route(`**/data/${name}`, async (r) => r.fulfill({ json: change(JSON.parse(await readFile(join(SITE, 'data', name), 'utf8'))) }));
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForSelector('html[data-ready]');
  return { ctx, page, requests, errors };
}
// 「我的」分成幾個可收合的區塊，先打開再操作
export async function section(page, id) {
  if (await page.locator('#t-mine').getAttribute('aria-selected') !== 'true') await page.click('#t-mine');
  await page.waitForSelector(`[data-sec="${id}"]`);
  if (!(await page.locator(`[data-sec="${id}"]`).evaluate((d) => d.open))) await page.click(`[data-sec="${id}"] > summary`);
}
