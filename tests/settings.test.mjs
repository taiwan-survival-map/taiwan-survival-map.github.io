// 第 1 期：備份、聯絡人、隱私、清除。會把結果寫到 02_data。
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import test, { after, before } from 'node:test';
import { launch } from './browser.mjs';
import { open as openIn, section, serve } from './site.mjs';

const ROOT = new URL('../', import.meta.url);
const SECRET = { phone: '0912555001', names: ['測試聯絡人甲', '測試聯絡人乙'], phones: ['02-5550-0100', '+886 912 555 002'], note: '測試備註：盤尼西林過敏' };
const PASSWORD = '測試密碼 2026';
const report = (name, body) => writeFile(new URL(`02_data/${name}`, ROOT), `${JSON.stringify({ 說明: '由 tests/settings.test.mjs 產生，內容都是假資料', ...body }, null, 1)}\n`);
let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const open = (options, url = site.url) => openIn(browser, url, options);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('survival-map.v2')));
const agreement = ({ places, phone, contacts, note }) => ({ places, phone, contacts, note });

async function fill(page) {
  for (const [i, x] of [[0, 330], [1, 310], [2, 290]]) {
    await page.mouse.click(x, 200);
    await page.click('#t-mine');
    await page.click(`[data-set="${i}"]`);
    await page.waitForSelector(`#p-${i}`);
  }
  await page.fill('#p-1', '國小門口');
  await page.fill('#f-phone', SECRET.phone); await page.fill('#f-note', SECRET.note);
  await page.click('[data-do=more]');
  for (const i of [0, 1]) { await page.fill(`#c-${i}-name`, SECRET.names[i]); await page.fill(`#c-${i}-phone`, SECRET.phones[i]); }
}
async function exportFile(page) {
  await section(page, 'backup');
  await page.fill('#b-new', PASSWORD); await page.click('[data-do=export]');
  const [d] = await Promise.all([page.waitForEvent('download'), page.click('#download')]);
  return { name: d.suggestedFilename(), text: await readFile(await d.path(), 'utf8') };
}
const choose = (page, text) => page.setInputFiles('#b-file', { name: 'backup.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });

test('匯出、清除、匯入以後，所有約定都相同；全程沒有送出個資', async () => {
  const { ctx, page, requests, errors } = await open();
  await fill(page);
  const want = agreement(await stored(page));
  assert.equal(want.places.filter(Boolean).length, 3); assert.equal(want.places[1].name, '國小門口'); assert.equal(want.contacts.length, 2);
  const file = await exportFile(page);
  assert.match(file.name, /^survival-map-backup_\d{8}\.txt$/);
  for (const s of [SECRET.phone, SECRET.note, '盤尼西林', '國小門口', ...SECRET.names, ...SECRET.phones, PASSWORD]) assert.ok(!file.text.includes(s) && !file.text.includes(Buffer.from(s).toString('base64').slice(0, 12)), `備份檔看得到「${s}」`);
  await page.waitForFunction(() => /上次備份/.test(document.querySelector('[data-part=backup-state]').textContent));

  await section(page, 'privacy');
  await page.click('[data-wipe=family]'); await page.click('[data-wipe=family]');
  await page.waitForFunction(() => document.querySelector('#f-phone').value === '');
  await section(page, 'backup');
  await choose(page, file.text);
  await page.fill('#b-open', PASSWORD); await page.click('[data-do=open]');
  await page.waitForSelector('[data-do=restore]');
  assert.match(await page.locator('#backup-box').innerText(), /國小門口[\s\S]*測試聯絡人乙/);
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'survival-tour.v1').length), 0, '還沒按「用這份取代」就先寫入了');
  await page.click('[data-do=restore]');
  await page.waitForFunction(() => document.querySelector('#c-1-name').value !== '');
  const got = agreement(await stored(page));
  assert.deepEqual(got, want);
  assert.equal(await page.inputValue('#p-1'), '國小門口');

  const outside = [...new Set(requests.map((r) => new URL(r.url)).filter((u) => u.origin !== new URL(site.url).origin && u.protocol !== 'blob:').map((u) => u.host))];
  const secrets = [SECRET.phone, SECRET.note, PASSWORD, ...SECRET.names, ...SECRET.phones];
  const leaks = requests.filter((r) => r.method !== 'GET' || r.body || secrets.some((s) => decodeURIComponent(r.url).includes(s)));
  assert.deepEqual(outside.filter((h) => h !== 'wmts.nlsc.gov.tw'), []);
  assert.deepEqual(leaks, []); assert.deepEqual(errors, []);
  await report('backup_roundtrip.json', { 比對欄位: Object.keys(want), 會合點: 3, 聯絡人: 2, 一致: true, 備份檔位元組: file.text.length });
  await report('privacy_audit.json', { 操作: '填約定、匯出、清除、匯入', 網路請求數: requests.length, 自動連線的外部主機: outside, 含個資的請求數: leaks.length });
  await ctx.close();
});

test('密碼錯、檔案被改過、不是備份檔，都不會動到原本的約定', async () => {
  const { ctx, page } = await open();
  await page.click('#t-mine'); await page.fill('#f-phone', SECRET.phone);
  const { text } = await exportFile(page);
  await page.fill('#f-phone', '0912555009');
  const before = agreement(await stored(page));
  const flip = (field) => { const f = JSON.parse(text), b = Buffer.from(f[field], 'base64'); b[0] ^= 1; f[field] = b.toString('base64'); return JSON.stringify(f); };
  await page.click('[data-do=backup-reset]');
  for (const [content, password] of [[text, '錯的密碼 0000'], [flip('data'), PASSWORD], [flip('iv'), PASSWORD], [flip('salt'), PASSWORD]]) {
    await choose(page, content);
    await page.fill('#b-open', password); await page.click('[data-do=open]');
    await page.waitForFunction(() => /打不開/.test(document.querySelector('#backup-error').textContent));
    assert.equal(await page.locator('[data-do=restore]').count(), 0);
    await page.click('[data-do=backup-reset]');
  }
  for (const [content, message] of [['隨便一段文字', /不是求生地圖的備份檔/], ['{"format":"survival-map-backup","version":9}', /版本不同/]]) {
    await choose(page, content);
    await page.waitForSelector('#backup-error:not([hidden])');
    assert.match(await page.locator('#backup-error').innerText(), message);
  }
  assert.deepEqual(agreement(await stored(page)), before);
  await page.fill('#b-new', '短'); await page.click('[data-do=export]');
  assert.match(await page.locator('#backup-error').innerText(), /至少要 8 個字/);
  await ctx.close();
});

test('惡意的備份內容只會當文字顯示', async () => {
  const { ctx, page } = await open();
  await page.click('#t-mine');
  const text = await page.evaluate(async (password) => {
    const { pack } = await import('/js/backup.js');
    return pack({ places: [{ lat: 25, lng: 121, name: '<img src=x onerror="window.hit=1">' }, null, null], phone: '"><script>window.hit=1</script>', contacts: [{ name: '<b>粗</b>', phone: 'javascript:alert(1)' }], note: '</textarea><img src=x onerror="window.hit=1">', scenario: 'war' }, password);
  }, PASSWORD);
  await section(page, 'backup');
  await choose(page, text); await page.fill('#b-open', PASSWORD); await page.click('[data-do=open]'); await page.click('[data-do=restore]');
  await page.waitForSelector('#p-0');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.hit), undefined);
  assert.equal(await page.locator('#panel img, #panel script').count(), 0);
  assert.equal(await page.locator('#call-0').getAttribute('href'), null);
  await ctx.close();
});

test('打開「我的」就能撥給聯絡人，號碼正確', async () => {
  const { ctx, page } = await open();
  await fill(page);
  await page.reload(); await page.waitForSelector('html[data-ready]'); await page.click('#t-mine'); await page.waitForSelector('#call-1');
  assert.ok(await page.locator('#call-0').isVisible() && await page.locator('#call-1').isVisible());
  assert.equal(await page.locator('#call-0').getAttribute('href'), 'tel:0255500100');
  assert.equal(await page.locator('#call-1').getAttribute('href'), 'tel:+886912555002');
  assert.ok(!(await page.locator('#c-2-name').isVisible()));
  await page.fill('#c-0-phone', '');
  assert.equal(await page.locator('#call-0').getAttribute('href'), null);
  await ctx.close();
});

test('兩個分頁各改一個欄位，兩邊都留下，另一頁會跟著更新', async () => {
  const { ctx, page } = await open();
  const other = await ctx.newPage();
  await other.goto(site.url); await other.waitForSelector('html[data-ready]');
  await page.click('#t-mine'); await other.click('#t-mine');
  await page.fill('#f-phone', SECRET.phone); await other.fill('#f-note', '另一頁');
  // 另一個分頁寫的內容要一點時間才讀得到；真的弄丟的話，這裡會等到逾時而失敗
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('survival-map.v2')).note === '另一頁');
  const s = await stored(page);
  assert.equal(s.phone, SECRET.phone); assert.equal(s.note, '另一頁');
  await other.locator('#f-note').blur();
  await page.fill('#f-phone', '0912555003');
  await other.waitForFunction(() => document.querySelector('#f-phone').value === '0912555003');
  await ctx.close();
});

test('存檔壞掉時會提示，原始內容可以複製', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => localStorage.setItem('survival-map.v2', '{"phone":"0912555001"'));
  await page.reload(); await page.waitForSelector('html[data-ready]');
  assert.match(await page.locator('#notice').innerText(), /原始內容還留著/);
  await page.click('#t-mine');
  assert.equal(await page.evaluate(() => localStorage.getItem('survival-map.broken')), '{"phone":"0912555001"');
  await page.click('[data-do=drop-broken]'); await page.click('[data-do=drop-broken]');
  await page.waitForFunction(() => !document.querySelector('#broken'));
  await ctx.close();
});

test('CSP：程式向其他主機連線、插入的指令碼都會被擋下', async () => {
  const { ctx, page } = await open();
  await ctx.route('https://example.com/**', (r) => r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: 'ok' }));
  const got = await page.evaluate(async () => {
    const blocked = [];
    document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.effectiveDirective));
    const fetched = await fetch('https://example.com/?x=1').then(() => '送出去了', () => '擋下');
    const img = new Image(); img.src = 'https://example.com/a.png';
    const s = document.createElement('script'); s.textContent = 'window.hit = 1'; document.body.append(s);
    await new Promise((ok) => { setTimeout(ok, 300); });
    return { fetched, hit: window.hit, blocked: blocked.sort() };
  });
  assert.equal(got.fetched, '擋下'); assert.equal(got.hit, undefined);
  assert.deepEqual(got.blocked, ['connect-src', 'img-src', 'script-src-elem']);
  await ctx.close();
});

test('三種清除各自只刪該刪的；全部清除後什麼都不剩', async () => {
  const s = await serve();
  const { ctx, page } = await open({ sw: 'allow' }, s.url);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const left = () => page.evaluate(async () => ({ keys: Object.keys(localStorage).filter((k) => k !== 'other-site'), caches: (await caches.keys()).map((k) => k.replace(/-[0-9a-f]{12}$/, '')).sort() }));
  const wipe = async (what, words) => { await section(page, 'privacy'); await page.click(`[data-wipe=${what}]`); await page.click(`[data-wipe=${what}]`); await page.waitForFunction((w) => document.querySelector('#notice').textContent === w, words); };
  const prepare = async () => {
    await page.click('#t-mine'); await page.fill('#f-phone', SECRET.phone);
    await section(page, 'offline');
    if (await page.locator('[data-keep="10020"]').isEnabled()) await page.click('[data-keep="10020"]');
    await page.waitForFunction(() => document.querySelector('[data-keep="10020"]').textContent === '已下載');
  };
  await page.evaluate(() => localStorage.setItem('other-site', '1'));
  await prepare();
  const full = await left();
  await wipe('offline', '離線資料已清除。');
  assert.deepEqual((await left()).keys, full.keys);
  assert.ok(!(await left()).caches.includes('survival-county') && (await left()).caches.includes('survival-shell'));
  await prepare();
  await wipe('family', '約定已清除。');
  assert.deepEqual((await left()).keys, ['survival-tour.v1']); assert.ok((await left()).caches.includes('survival-county'));
  await prepare();
  await wipe('all', '全部清除了。');
  assert.deepEqual((await left()).keys, []);
  assert.deepEqual((await left()).caches, []);
  assert.equal(await page.evaluate(() => localStorage.getItem('other-site')), '1');
  // 有網路時重開，離線資料會重新存好
  await page.reload(); await page.waitForSelector('html[data-ready]');
  await page.waitForFunction(async () => (await caches.keys()).some((k) => k.startsWith('survival-shell')));
  await ctx.close(); await s.stop();
});

test('伺服器關掉後，設定、匯出、匯入和隱私說明都能用', async () => {
  const s = await serve();
  const { ctx, page, errors } = await open({ sw: 'allow' }, s.url);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await s.stop();
  await page.reload(); await page.waitForSelector('html[data-ready]');
  await fill(page);
  const want = agreement(await stored(page)), file = await exportFile(page);
  await section(page, 'privacy');
  assert.match(await page.locator('[data-sec=privacy]').innerText(), /國土測繪中心會收到/);
  await page.click('[data-wipe=family]'); await page.click('[data-wipe=family]');
  await page.waitForFunction(() => document.querySelector('#f-phone').value === '');
  await choose(page, file.text);
  await page.fill('#b-open', PASSWORD); await page.click('[data-do=open]'); await page.click('[data-do=restore]');
  await page.waitForFunction(() => document.querySelector('#f-phone').value !== '');
  assert.deepEqual(agreement(await stored(page)), want); assert.deepEqual(errors, []);
  await ctx.close();
});

test('LINE 和 iPhone 會先提醒填在哪裡', async () => {
  const line = await open({ userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36 Line/15.0.0/IAB' });
  await line.page.click('#t-mine');
  assert.match(await line.page.locator('#panel a.btn').first().getAttribute('href'), /[?&]openExternalBrowser=1/);
  await line.ctx.close();
  const phone = await open({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
  await phone.page.click('#t-mine'); await phone.page.waitForSelector('#f-phone');
  assert.match(await phone.page.locator('#panel').innerText(), /加入主畫面/);
  await phone.ctx.close();
});

test('正在改會合點名稱時，背景重畫不會打斷', async () => {
  const { ctx, page } = await open();
  await fill(page);
  await page.focus('#p-0'); await page.keyboard.press('End'); await page.keyboard.type('甲');
  await page.evaluate(() => { window.kept = document.activeElement; document.querySelector('#locate').click(); });
  await page.waitForTimeout(400);
  await page.keyboard.type('乙');
  assert.ok(await page.evaluate(() => window.kept.isConnected));
  assert.match((await stored(page)).places[0].name, /甲乙$/);
  await ctx.close();
});
