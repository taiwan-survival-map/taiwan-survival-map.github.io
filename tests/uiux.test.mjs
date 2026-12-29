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
  ['中毒', '食物：不採、不食', '儘快就醫', true], ['火災', '走還是留', '立刻離開', true], ['地震', '地震時在室內', '桌下'], ['沒有呼吸', '溺水者沒有呼吸', '打 119', true],
  ...['骨折', '燒燙傷', '觸電', '昏倒'].map((q) => [q, undefined, '', true]),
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
    if (text === 'standard') assert.ok(await page.evaluate(() => document.querySelector('#panel a[href="tel:119"]').getBoundingClientRect().bottom <= innerHeight));
    await ctx.close();
  });
}

for (const [name, size, text] of [['小手機加大字', { viewport: { width: 320, height: 568 } }, 'large'], ['一般手機', {}, 'standard'], ['矮手機', { viewport: { width: 360, height: 600 } }, 'standard'], ['小手機', { viewport: { width: 320, height: 568 } }, 'standard'], ['360x640', { viewport: { width: 360, height: 640 } }, 'large'], ['電腦', { viewport: { width: 1200, height: 800 } }, 'standard']]) {
  test(`${name}：第一個畫面就有 119，和別的按鈕隔開，按了交給手機撥號並準備好座標`, async () => {
    const { ctx, page, errors } = await open({ geo: TAIPEI, ...size });
    if (text === 'large') await page.click('[data-size=large]');
    const sos = page.locator('#sos');
    assert.equal(await sos.getAttribute('href'), 'tel:119');
    // 按得到、夠大，和其他按鈕至少隔 8 點，不會按旁邊按到
    const near = await page.evaluate(() => {
      const r = document.querySelector('#sos').getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.id;
      const gap = [...document.querySelectorAll('#tools > button, #scenarios button, #tabs button, #q, #grip')].map((e) => [e.id || e.textContent, e.getBoundingClientRect()]).filter(([, b]) => b.width).map(([t, b]) => [t, Math.max(b.left - r.right, r.left - b.right, b.top - r.bottom, r.top - b.bottom)]);
      return { hit, h: r.height, w: r.width, close: gap.filter(([, g]) => g < 8 - 0.5) };
    });
    const covered = await page.evaluate(() => [...document.querySelectorAll('#tools > button, #scenarios button')].filter((e) => { const r = e.getBoundingClientRect(); return !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) || !e.contains(document.elementFromPoint(r.x + 10, r.y + r.height / 2)); }).map((e) => e.id || e.textContent));
    assert.deepEqual(covered, []); // 每個按鈕都沒有被別的蓋住
    assert.equal(near.hit, 'sos'); assert.ok(near.h >= 48 && near.w >= 48); assert.deepEqual(near.close, []);
    // 在按鈕上拖地圖不算按
    const b = await sos.boundingBox();
    await page.evaluate(() => { window.calls = []; addEventListener('click', (e) => { const a = e.target.closest('a[href^="tel:"]'); if (a) { window.calls.push([a.href, e.defaultPrevented]); e.preventDefault(); } }); });
    await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y - 80, { steps: 4 }); await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => window.calls), []);
    await sos.click();
    await until(page, /念給 119 聽[\s\S]*25\.04180/);
    assert.deepEqual(await page.evaluate(() => window.calls), [['tel:119', false]]);
    assert.equal(await sos.isVisible(), false); // 「報位置」裡已經有一個
    await page.click('#t-guide'); assert.ok(await sos.isVisible());
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test('資料載入失敗時，119 還是按得到；演練中不會出現', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => document.body.classList.add('drilling')); assert.equal(await page.locator('#sos').isVisible(), false);
  await page.route('**/data/**', (r) => r.abort());
  await page.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); });
  await page.reload(); await until(page, /資料沒有載入/);
  assert.ok(await page.locator('#sos').isVisible()); assert.equal(await page.locator('#sos').getAttribute('href'), 'tel:119');
  await ctx.close();
});

// 手冊沒有的急症和災害。地震已經補進手冊，拿掉。其他前 32 個是 2026-12-30 用來找出問題的清單，後面是補的
const NOT_IN_BOOK = '骨折 扭傷 脫臼 燒燙傷 燒傷 燙傷 燙到 觸電 電到 昏倒 暈倒 頭暈 火災 失火 起火 著火 噎到 哽塞 抽搐 癲癇 中風 心臟病 胸痛 過敏 氣喘 撞傷 車禍 墜落 摔倒 雷擊 心肺復甦 中毒 '
  + '颱風 淹水 停電 水災 山崩 休克 窒息 嗆到 濃煙 低血糖 糖尿病 臨盆 羊水破了 失去意識 叫不醒 呼吸困難 喘不過氣 槍傷 刺傷 斷指 凍傷 瓦斯爆炸 一氧化碳中毒 喝到漂白水 喝農藥 吃錯藥 車子落水 被壓住 受困 電梯受困 跌倒 衣服著火 '
  + '燙傷喝水 被熱水燙到 觸電沒有呼吸 癲癇發抖 骨折流血 爆炸燒傷 燙傷怎麼辦 有人觸電 被電 有人被電 被電到 農藥 農藥中毒 殺蟲劑 老鼠藥 被農藥噴到';
// 會被照著做而害人的內容：這些說法的畫面上不能出現
const HARMFUL = [[/燙|燒傷/, /加熱|熱源|煮|泡 42/], [/觸電|電到/, /按壓|吹氣/], [/漂白水|農藥|錯藥/, /煮沸|每公升/], [/壓住|受困/, /用力壓/], [/抽搐|癲癇|中風|昏|暈|休克/, /加熱|失溫/]];
const SEND = { Enter: (page) => page.press('#q', 'Enter'), 數字鍵盤的Enter: (page) => page.press('#q', 'NumpadEnter'), 手機的搜尋鍵: (page) => page.evaluate(() => document.querySelector('#search').requestSubmit()) };
const shown = (page) => page.evaluate(() => { const r = document.querySelector('#results'), a = r.firstElementChild?.querySelector('a[href="tel:119"]'), b = a?.getBoundingClientRect(); return { open: !r.hidden, text: r.innerText, sos: !!b && document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2) === a, panel: document.querySelector('#panel h2').textContent, typing: document.activeElement.id === 'q', dial: document.activeElement.matches('a[href^="tel:"]') }; });
test('手冊沒有的說法：打字和按送出都停在「手冊沒有」和 119，不打開別的做法，也不列會害人的內容', async () => {
  const { ctx, page, errors } = await open();
  assert.equal(await page.getAttribute('#q', 'enterkeyhint'), 'search');
  const home = (await shown(page)).panel, keys = Object.values(SEND);
  for (const [i, q] of NOT_IN_BOOK.split(' ').entries()) {
    await page.fill('#q', q);
    const typed = await shown(page);
    assert.ok(typed.open && typed.sos, `${q}：打字後要看到 119`); assert.match(typed.text, /手冊沒有/, q);
    for (const [when, bad] of HARMFUL) if (when.test(q)) assert.doesNotMatch(typed.text, bad, q);
    await keys[i % keys.length](page);
    const sent = await shown(page);
    assert.deepEqual([sent.open, sent.sos, sent.text, sent.panel], [true, true, typed.text, home], `${q}：按送出`);
    assert.deepEqual([sent.typing, sent.dial], [false, false], `${q}：收起鍵盤，再按一次 Enter 也不會撥號`);
  }
  for (const [name, send] of Object.entries(SEND)) { await page.fill('#q', '燙傷'); await send(page); const s = await shown(page); assert.ok(s.open && s.sos && s.panel === home, name); }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('手冊有的說法、地名和座標：按送出就打開；只在內文碰到的，讓人自己選', async () => {
  const { ctx, page, errors } = await open({ geo: TAIPEI });
  for (const [q, title] of [['蛇咬', '出事先做這五件事|山區|毒蛇|遇襲當下'], ['溪水可以喝嗎', '處理'], ['溺水昏倒', ''], ['空襲警報', ''], ['打雷', '打雷'], ['瓦斯味', '出門前'], ['中暑暈倒', '熱傷害'], ['困在沙洲', '溪水暴漲'], ['土石流', '土石流'], ['水裡有農藥', '處理'], ['失溫', '']]) {
    await page.click('#t-guide'); await page.fill('#q', q); await page.press('#q', 'Enter');
    await page.waitForFunction(() => document.querySelector('#results').hidden && [...document.querySelectorAll('#panel button')].some((b) => b.textContent === '返回'));
    if (title) assert.match((await shown(page)).panel, new RegExp(title), q);
    await page.press('#q', 'Enter'); assert.equal(await page.inputValue('#q'), ''); // 空的再按一次，不會又打開上一次的結果
  }
  for (const q of ['大安區', '25.04, 121.54']) {
    await page.fill('#q', q); await page.press('#q', 'Enter');
    assert.equal((await shown(page)).open, false, q);
  }
  // 名稱裡剛好有「山區」：去那個地點，不是打開手冊的「山區」
  await page.fill('#q', '鳳山區公所大禮堂'); await page.press('#q', 'Enter'); await until(page, /鳳山區公所大禮堂/);
  await page.click('#t-guide');
  for (const q of ['頭痛', '落石', '帳篷', '電', '火', '血', '傷', '熱', '水', '被火']) {
    await page.fill('#q', q); const list = (await shown(page)).text; await page.press('#q', 'Enter');
    const s = await shown(page); assert.deepEqual([s.open, s.text], [true, list], q);
  }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('搜尋打開「第一個動作」時，那一列直接捲到眼前並標出來', async () => {
  for (const size of [{}, { viewport: { width: 320, height: 568 } }]) {
    const { ctx, page, errors } = await open(size);
    const whens = await page.evaluate(async () => { const { db } = await import('/js/data.js'); return [...new Set(Object.values(db.handbook.scenarios).flatMap((s) => s.first.map(([w]) => w)))]; });
    assert.ok(whens.length > 10);
    for (const w of whens) {
      await page.fill('#q', w); await page.press('#q', 'Enter'); await page.waitForSelector('#panel .found');
      const got = await page.evaluate(() => { const rows = document.querySelectorAll('#panel .found'), r = rows[0].getBoundingClientRect(), p = document.querySelector('#panel').getBoundingClientRect(); return [rows.length, rows[0].cells[0].textContent, r.top >= p.top && r.bottom <= innerHeight]; });
      assert.deepEqual(got, [1, w, true], w);
      await page.click('#panel [data-do=back]'); assert.equal(await page.locator('#panel .found').count(), 0);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

// 地震：[說法, 第一條的標題, 要有的字]
const QUAKE = [['地震了怎麼辦', '地震時在室內', '不往外跑'], ['地震時在電梯', '地震時在電梯裡', '所有樓層'], ['開車遇到地震', '地震時在開車', '留在車內'], ['睡覺地震', '地震時在床上', '枕頭'], ['洗澡地震', '地震時在廁所或浴室', '壓低身體'],
  ['地震要先關火嗎', '地震時在廚房', '不要衝去關火'], ['登山遇到地震', '地震時在山區', '落石'], ['海邊地震', '海邊強烈搖晃、海水急退', '高處'], ['地震在海邊', '海邊強烈搖晃、海水急退', '高處'], ['地震坐輪椅', '地震時坐輪椅', '鎖住輪子'], ['地震受困', '地震後被困住', '打 119'],
  ['地震後', '地震停了以後', '走樓梯'], ['餘震', '地震時在室內', '桌下'], ['地震後流血', '大量出血', '壓住'], ['地震瓦斯味', '搖完之後', '不開也不關電器'], ['地震可以躲地下室嗎', '和空襲不一樣', '不往地下室跑'], ['國家級警報', '收到地震的國家級警報', '趴下']];
test('地震：依人在哪裡給第一個動作；警報先讓人選；沒提到地震的不會跳出地震的做法', async () => {
  const { ctx, page, errors } = await open();
  for (const [q, title, has] of QUAKE) {
    await page.fill('#q', q);
    const got = await page.evaluate(() => { const b = document.querySelector('#results button'); return [b?.childNodes[0].textContent, b?.querySelector('small').textContent ?? '', !!document.querySelector('#results .none')]; });
    assert.equal(got[0], title, q); assert.ok(got[1].includes(has), `${q}：${got[1]}`); assert.equal(got[2], false, q);
  }
  // 空襲往地下室、地震就地躲，做法相反：按送出停在清單，兩種都看得到
  await page.fill('#q', '國家級警報'); await page.press('#q', 'Enter');
  const both = await page.locator('#results').innerText(); assert.match(both, /地震的國家級警報[\s\S]*警報 1 長 2 短/); assert.ok(await page.locator('#results').isVisible());
  for (const q of ['山區', '開車', '空襲警報', '地下室', '廁所', '廚房', '戶外']) {
    await page.fill('#q', q);
    const first = await page.evaluate(() => document.querySelector('#results button')?.childNodes[0].textContent ?? '');
    assert.ok(!first.startsWith('地震') || first === '地震的第一個動作', `${q}：${first}`); // 內文碰到可以列，標題看得出是地震
    if (!first.startsWith('地震')) continue;
    await page.press('#q', 'Enter'); assert.ok(await page.locator('#results').isVisible(), `${q}：不直接打開`);
  }
  await page.fill('#q', '地震'); await page.press('#q', 'Enter'); await page.waitForSelector('#panel .found');
  assert.match(await page.locator('#panel .found').innerText(), /地震時在室內[\s\S]*不往外跑/); assert.ok(await page.locator('#results').isHidden());
  for (const q of ['地震骨折', '地震後昏倒', '地震燙傷']) { await page.fill('#q', q); assert.match(await page.locator('#results').innerText(), /手冊沒有/, q); }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('地震情境：地圖不開防空避難點，附近只列適用震災的收容處所，先寫還在搖不要跑去', async () => {
  const { ctx, page, errors } = await open({ geo: TAIPEI });
  await page.click('#scenarios [data-key=quake]'); await until(page, /地震：第一個動作[\s\S]*趴下/);
  assert.match(await page.locator('#locate').innerText(), /搖完找收容所/);
  assert.doesNotMatch((await page.locator('#panel .first').innerText()), /往地下室走|防空/);
  await page.click('#locate'); await page.waitForSelector('.near button');
  const text = await panel(page);
  assert.match(text, /還在搖就地躲，不要跑去這些地方/); assert.doesNotMatch(text, /防空避難設施/);
  const bad = await page.evaluate(async () => { const { db } = await import('/js/data.js'); return [...document.querySelectorAll('.near button')].map((b) => db.shelters.filter((r) => String(r[0]) === b.dataset.lat && String(r[1]) === b.dataset.lng)).filter((rs) => !rs.some((r) => r[6].includes('震災'))).length; });
  assert.equal(bad, 0);
  assert.equal(await page.locator('#l-airraid').isChecked().catch(() => false), false);
  await page.click('#t-guide'); await page.click('[data-do=drill]'); await page.click('[data-act=safe]'); await page.waitForSelector('[data-scenario=war]');
  await page.click('[data-scenario=quake]'); await page.waitForSelector('#drill .setup'); assert.match(await page.locator('#drill .setup').innerText(), /搖|地震/);
  assert.deepEqual(errors, []);
  await ctx.close();
});
