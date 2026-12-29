// 出事時的操作：找做法、找避難點、返回鍵、存離線、設會合點
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { launch } from './browser.mjs';
import { open as openIn, serve } from './site.mjs';

let browser, site;
before(async () => { browser = await launch(); site = await serve(); });
after(async () => { await browser.close(); await site.stop(); });
const open = (options) => openIn(browser, site.url, options);
const panel = (page) => page.locator('#panel').innerText();
const TAIPEI = { latitude: 25.0418, longitude: 121.5436, accuracy: 18 };
const until = (page, re) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('#panel').innerText), re.source);

test('搜尋「有人被蛇咬」直接看到第一個動作，點開看得到完整段落，情境不變', async () => {
  const { ctx, page, errors } = await open();
  for (const q of ['蛇咬', '有人被蛇咬怎麼辦']) {
    await page.fill('#q', q);
    assert.match(await page.locator('#results button').first().innerText(), /拿掉飾品[\s\S]*送醫/);
  }
  await page.click('#results button:has-text("毒蛇")');
  await until(page, /手冊：山區/);
  assert.equal(await page.locator('#panel h2').innerText(), '毒蛇');
  assert.equal(await page.locator('#scenarios [aria-pressed=true]').innerText(), '戰時');
  await page.click('#panel [data-do=back]'); await until(page, /戰時：第一個動作/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('每個「第一個動作」都搜尋得到，而且用的是手冊原句', async () => {
  const { ctx, page } = await open();
  const wrong = await page.evaluate(async () => {
    const { db } = await import('/js/data.js'), { findGuide } = await import('/js/find.js');
    return Object.values(db.handbook.scenarios).flatMap((s) => s.first).filter(([when, act]) => { const h = findGuide(db.handbook, when).hits[0]; return h?.title !== when || h.sub !== act; });
  });
  assert.deepEqual(wrong, []);
  await ctx.close();
});

test('錯誤做法只列標題，不摘句子；手冊沒有的就說找不到', async () => {
  const { ctx, page } = await open();
  const got = await page.evaluate(async () => {
    const { db } = await import('/js/data.js'), { findGuide } = await import('/js/find.js');
    return ['蛇咬', '溺水', '失溫', '酒', '112', '尿', '冰敷', '吸'].flatMap((q) => findGuide(db.handbook, q, 30).hits).filter((h) => h.title === '常見但錯誤的做法').map((h) => h.sub);
  });
  assert.ok(got.length > 2 && got.every((s) => s === '手冊'), JSON.stringify(got));
await page.fill('#q', 'aaaa'); assert.match(await page.locator('#results').innerText(), /找不到[\s\S]*打 119/);
  await ctx.close();
});

// 常見說法：第一條要對。[說法, 第一條的標題, 內容要有的字, 要不要先給 119]
const ASK = [
  ['空襲警報', '警報 1 長 2 短，或看到閃光、聽到爆炸', '進建築往地下'], ['飛彈來了', '警報 1 長 2 短，或看到閃光、聽到爆炸', '進建築往地下'],
  ['喝溪水', '處理', '煮沸'], ['溪水可以喝嗎', '處理', '煮沸'], ['海水突然退了', '海邊強烈搖晃、海水急退', '高處'], ['溪水變濁', '溪水變濁、漂來枝葉', '高處'], ['海水', '不能喝', ''],
  ['打雷', '打雷', '進建築或汽車'], ['被雷打', '打雷', '進建築或汽車', true], ['吃到毒菇', '食物：不採、不食', '儘快就醫'], ['有人被蛇咬', '蛇咬', '送醫'], ['瓦斯味', '出門前', '離開到戶外再打 119'],
  ['割傷', '大量出血', '打 119'], ['貓咬', '動物抓咬', '至少 15 分鐘'], ['海嘯警報', '海邊強烈搖晃、海水急退', '高處'],
  ['中毒', '食物：不採、不食', '儘快就醫', true], ['地震', '海邊強烈搖晃、海水急退', '高處', true], ['沒有呼吸', '溺水者沒有呼吸', '打 119', true],
  ...['骨折', '燒燙傷', '觸電', '昏倒', '火災'].map((q) => [q, undefined, '', true]),
];
test('常見說法先給對的做法；手冊沒有的，第一眼是可以直接撥的 119', async () => {
  const { ctx, page, errors } = await open();
  const box = page.locator('#results');
  for (const [q, title, has, sos] of ASK) {
    await page.fill('#q', q);
    const got = await box.evaluate((e) => ({ sos: e.firstElementChild?.querySelector('a[href="tel:119"]') ? 1 : 0, all: e.querySelectorAll('a[href="tel:119"]').length, text: e.innerText, first: e.querySelector('button')?.childNodes[0].textContent, sub: e.querySelector('button small')?.textContent ?? '' }));
    assert.equal(got.first, title, q); assert.ok(got.sub.includes(has), `${q}：${got.sub}`);
    assert.equal(got.sos, sos ? 1 : 0, `${q} 的 119`); assert.equal(got.all, got.sos, q);
    if (sos) assert.match(got.text, new RegExp(`手冊沒有.*「${q}」`));
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('對照表指到的地方手冊都有，摘出來的句子和手冊一字不差', async () => {
  const { ctx, page } = await open();
  const bad = await page.evaluate(async () => {
    const { db } = await import('/js/data.js'), { ROUTES } = await import('/js/find.js');
    const whens = new Set(Object.values(db.handbook.scenarios).flatMap((s) => s.first.map(([w]) => w)));
    return ROUTES.flatMap(([re, to]) => to.map((t) => {
      if (t.when) return whens.has(t.when) ? null : t.when;
      const [c, s] = t.path.split('/'), ch = db.handbook.chapters.find((x) => x.title === c), sec = s ? ch?.sections.find((x) => x.title === s) : ch;
      return sec && (!t.item || sec.html.replace(/<[^>]+>/g, '').includes(t.item)) ? null : `${re} ${t.path} ${t.item ?? ''}`;
    })).filter(Boolean);
  });
  assert.deepEqual(bad, []);
  await ctx.close();
});

test('一按就找到最近的避難點：清單和地圖用同樣的號碼，名稱也搜尋得到', async () => {
  const { ctx, page, errors } = await open({ geo: TAIPEI });
  assert.match(await page.locator('#locate').innerText(), /找最近避難點/);
  await page.click('#locate'); await page.waitForSelector('.near button');
  assert.deepEqual(await page.locator('.near i.num').allInnerTexts(), ['1', '2', '3', '4', '5', '6']);
  await page.waitForSelector('.leaflet-marker-icon.num');
  assert.equal(await page.locator('.leaflet-marker-icon.num').count(), 6);
  await page.fill('#q', '臺大醫院'); await page.click('#results button:has-text("臺大醫院") >> nth=0');
  await until(page, /防空避難/); assert.match(await panel(page), /臺大醫院/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('手機返回鍵一層一層退，不會直接離開網站', async () => {
  const { ctx, page } = await open({ geo: TAIPEI });
  await page.click('#locate'); await page.waitForSelector('.near button');
  await page.click('.near button >> nth=0'); await until(page, /導航/);
  await page.goBack(); await page.waitForSelector('.near button');
  await page.goBack(); await until(page, /第一個動作/);
  await page.click('summary:has-text("戰時求生")'); await page.waitForTimeout(200);
  assert.equal(await page.locator('#sheet').getAttribute('data-snap'), 'full');
  await page.goBack(); await page.waitForFunction(() => !document.querySelector('#panel details[open]'));
  assert.ok(page.url().startsWith(site.url));
  // 自己按畫面上的按鈕回去，也不會留下多餘的紀錄
  for (let i = 0; i < 4; i++) { await page.click('#t-near'); await page.click('#t-guide'); await page.waitForTimeout(80); }
  assert.equal(await page.evaluate(() => history.state?.d ?? 0), 0);
  await page.goBack().catch(() => {}); await page.waitForTimeout(200);
  assert.ok(!page.url().startsWith(site.url));
  await ctx.close();
});

test('在「附近」按一下就存好這個縣市，斷網後還查得到', async () => {
  const { ctx, page } = await open({ geo: TAIPEI, sw: 'allow' });
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.click('#locate'); await page.click('.keep button');
  await page.waitForFunction(() => document.querySelector('.keep button').textContent === '已下載');
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector('html[data-ready]');
  await page.click('#t-near'); // 允許過定位，不用再按
  await page.waitForSelector('.near i.num.airraid');
  assert.equal(await page.locator('.keep').count(), 0);
  await ctx.close();
});

test('設會合點：按設定，再點地圖；可以取消', async () => {
  const { ctx, page } = await open();
  await page.click('#t-mine'); await page.click('[data-set="1"]');
  assert.match(await page.locator('#notice').innerText(), /在地圖上點會合點 2/);
  await page.click('#notice button:text-is("取消")'); await page.mouse.click(330, 200); await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('survival-map.v2'))?.places?.[1] ?? null), null);
  await page.click('#t-mine'); await page.reload(); await page.waitForSelector('html[data-ready]');
  await page.click('#t-mine'); await page.click('[data-set="1"]');
  // 看全台灣時先放大，不會存下差好幾公里的位置
  await page.evaluate(() => import('/js/map.js').then((m) => m.go(23.9739, 120.982, 9)));
  await page.click('[data-key=river]'); await page.click('#t-mine'); await page.click('[data-set="1"]');
  for (let i = 0; i < 4 && !(await page.locator('#p-1').count()); i++) { await page.mouse.click(120, 230); await page.waitForTimeout(500); }
  const p = await page.evaluate(() => JSON.parse(localStorage.getItem('survival-map.v2')).places[1]);
  assert.ok(p.name.length > 2);
  assert.ok(await page.evaluate(() => import('/js/map.js').then((m) => m.zoom())) >= 13);
  await ctx.close();
});

for (const [name, size, text] of [['小手機加大字', { width: 360, height: 640 }, 'large'], ['一般手機', { width: 390, height: 844 }, 'standard']]) {
  test(`${name}：按鈕夠大、不超出畫面，119 不用捲就按得到`, async () => {
    const { ctx, page } = await open({ geo: TAIPEI, ...size });
    if (text === 'large') await page.click('[data-size=large]');
    await page.click('#locate'); await page.waitForSelector('.near button');
    await page.click('#t-report'); await page.waitForTimeout(200);
    const bad = await page.evaluate(() => [...document.querySelectorAll('#panel button, #panel a.btn, header button, #tools button, #tabs button')].filter((e) => e.offsetParent).map((e) => [e.textContent.trim(), e.getBoundingClientRect()]).filter(([, r]) => r.height < 43.5 || r.width < 43.5 || r.left < 0 || r.right > innerWidth).map(([t]) => t));
    assert.deepEqual(bad, []);
    if (text === 'standard') assert.ok(await page.evaluate(() => document.querySelector('a[href="tel:119"]').getBoundingClientRect().bottom <= innerHeight));
    await ctx.close();
  });
}
