// 畫面：情境、四個面板、搜尋、定位。所有外來文字都先跳脫再放進畫面。
import * as card from './card.js';
import * as data from './data.js';
import { findGuide } from './find.js';
import * as view from './map.js';
import * as mine from './mine.js';
import * as store from './store.js';
import { direction, distance, esc, formatDistance, nearest, norm, parseLatLng, toTWD97 } from './util.js';

const { db } = data;
const $ = (s) => document.querySelector(s);
const panel = $('#panel');
const LAYERS_BY_SCENARIO = { war: { airraid: true, shelter: false, signal: false }, quake: { airraid: false, shelter: true, signal: false }, mountain: { airraid: false, shelter: false, signal: true }, river: { airraid: false, shelter: true, signal: true }, coast: { airraid: false, shelter: true, signal: false } };
let here = null; // { lat, lng, accuracy, source, time }
let tab = 'guide';
let renderId = 0;
let drill = null; // 演練程式，按了才載入
let kit = null; // 信號燈、指南針、雷雨計時，按了才載入
let reading = null; // 從搜尋打開的手冊段落 { chapter, section, back }
let opened = false; // 「做法」裡有打開的章節
let picking = null; // 正在選第幾個會合點
let frameNext = false; // 剛定位，等最近的點算出來再調整畫面
let urgent = false; // 從演練按「真的出事」回來

/* ---------- 共用 ---------- */
const townName = (lat, lng) => { const t = data.townAt(lat, lng); return t ? t.county + t.name : ''; };
const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d; };
const mapLink = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=walking`;
let noticeTimer;
// action：[按鈕文字, 按下去做什麼]，有按鈕的提示留久一點
function notice(text, keep = false, ...actions) {
  const n = $('#notice');
  clearTimeout(noticeTimer);
  n.replaceChildren(text); n.hidden = !text;
  for (const [label, run] of actions) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = label;
    b.addEventListener('click', () => { notice(''); run(); });
    n.append(b);
  }
  if (text && !keep) noticeTimer = setTimeout(() => { n.hidden = true; }, actions.length ? 12000 : 6000);
}

const GENERIC = /^(一般住宅|私人住宅|私人住宅大樓|住宅|住宅大樓|民宅公寓|公寓|公寓大廈|大樓|華廈|社區大樓|一般建築|公有|公有建築物?|供公眾使用(建築物)?|公司|工廠|工廠行號|學校)$/;
function describe(kind, r) {
  if (kind === 'airraid') {
    // 「一般住宅」這種類別不能拿來找地方，改用地址當標題
    const plain = !r[2] || GENERIC.test(r[2]);
    return { name: plain && r[3] ? r[3] : r[2] || '防空避難處所', where: plain ? r[2] : r[3], more: [r[4] && `地下 ${r[4]}`, r[5] ? `可容納 ${r[5].toLocaleString()} 人` : ''], rough: r[6] === 1, note: r[7] || '', unlisted: r[8] === 1 };
  }
  if (kind === 'shelter') return { name: r[2], where: r[3] + r[4], more: [r[7] & 1 ? '室內' : '', r[7] & 2 ? '室外' : '', r[7] & 4 ? '適合行動不便者' : '', r[5] ? `可收容 ${r[5].toLocaleString()} 人` : ''], rough: r[8] === 1, hazards: r[6] };
  if (kind === 'signal') return { name: r[2], where: [r[4], r[3]].filter(Boolean).join(' '), more: [r[5] ? `可通${r[5]}` : '沒有標示電信業者', r[6] && `位在${r[6]}`], rough: false };
  return { name: r[2] || `會合點 ${r[3] + 1}`, where: townName(r[0], r[1]), more: [], rough: false };
}

let detail = null; // { kind, r, back }
function openPoint(kind, r) {
  if (picking !== null && kind !== 'meet') return pickedPlace(r[0], r[1], describe(kind, r).name);
  detail = { kind, r, back: tab === 'detail' ? detail.back : tab === 'read' ? 'guide' : tab };
  view.mark(r[0], r[1]);
  if (snapTo === 'low') snap('half');
  show('detail');
}
function detailPanel() {
  const { kind, r } = detail, d = describe(kind, r), label = kind === 'meet' ? '家人會合點' : view.KINDS[kind].label;
  const far = here ? `從${here.source === 'gps' ? '你的位置' : '你選的位置'}往${direction(here.lat, here.lng, r[0], r[1]).name} ${formatDistance(distance(here.lat, here.lng, r[0], r[1]))}（直線）` : '';
  const more = d.more.filter(Boolean);
  return `<h2>${esc(d.name)}</h2><p class="quiet">${label}</p>
    ${d.where ? `<p>${esc(d.where)}</p>` : ''}${more.length ? `<p>${more.map(esc).join(kind === 'signal' ? '</p><p>' : '、')}</p>` : ''}${far ? `<p>${far}</p>` : ''}
    ${d.hazards ? `<p>適用：${esc(d.hazards)}</p>` : ''}${d.note ? `<p class="${d.unlisted ? 'warn' : 'quiet'}">${esc(d.note)}。</p>` : ''}
    <div class="row"><a class="btn main" target="_blank" rel="noopener" href="${mapLink(r[0], r[1])}">導航</a>${kind === 'meet' ? '' : '<button class="btn" type="button" data-do="meet">設為會合點</button>'}<button class="btn" type="button" data-do="back">返回</button></div>
    ${d.rough ? '<p class="warn">位置是概略的，請對照地址。</p>' : ''}
    ${kind === 'airraid' ? '<p class="quiet">平時可能上鎖，請先實地看過。</p>' : ''}${kind === 'shelter' ? '<p class="quiet">不一定有開設，以縣市公告為準。空襲時不要因為要去收容處所而離開掩蔽。</p>' : ''}${kind === 'signal' ? '<p class="quiet">天氣、地形和電力都會影響，到點也不保證打得通。</p>' : ''}
    ${kind === 'meet' ? '' : `<p class="quiet">${esc(d.unlisted ? '資料：內政部警政署，2025-06-19' : data.origin(kind, r[0], r[1]))}</p>`}
    <p class="quiet">導航要有網路。沒有網路時，照方向和地址找。</p>`;
}

/* ---------- 參考位置 ---------- */
function setHere(lat, lng, source, accuracy = 0, go = true) {
  here = { lat, lng, source, accuracy, time: new Date() };
  view.setHere(lat, lng, accuracy);
  frameNext = source !== 'tap';
  if (go) view.go(lat, lng, source === 'gps' ? 15 : undefined);
  drawLocate();
  if (tab === 'near' || tab === 'report' || tab === 'mine') render();
}

const POSITION_ERRORS = { 1: '手機沒有允許定位。可以在地圖上點你的位置。', 2: '收不到定位訊號。到空曠處再試，或在地圖上點你的位置。', 3: '定位太久沒有回應。請再試一次，或在地圖上點你的位置。' };
const position = (options) => new Promise((ok, fail) => navigator.geolocation.getCurrentPosition(ok, fail, options));
async function locate() {
  if (!navigator.geolocation) return notice('這個瀏覽器不能定位。請在地圖上點你的位置。');
  const button = $('#locate');
  button.setAttribute('aria-busy', 'true');
  notice('正在定位…', true);
  try {
    // 山區沒有網路時只剩衛星，第一次定位會比較久
    const p = await position({ enableHighAccuracy: true, timeout: 30000, maximumAge: 15000 })
      .catch((e) => (e.code === 1 ? Promise.reject(e) : position({ enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 })));
    const { latitude: lat, longitude: lng, accuracy } = p.coords;
    if (lat < 21.5 || lat > 26.6 || lng < 118 || lng > 122.3) return notice('你的位置不在台灣範圍內。可以在地圖上點一個地方。');
    setHere(lat, lng, 'gps', accuracy);
    notice(`已定位，誤差約 ${Math.round(accuracy)} 公尺。`);
    if (tab === 'guide' || tab === 'detail') show('near');
  } catch (e) { notice(POSITION_ERRORS[e.code] || '沒辦法定位。請在地圖上點你的位置。'); } finally { button.removeAttribute('aria-busy'); }
}

const askPlace = (why) => `<h2>先告訴地圖你在哪裡</h2><p>${why}</p><div class="row"><button class="btn main" type="button" data-do="locate">用手機定位</button></div><p class="quiet">也可以直接在地圖上點一個地方，或搜尋地名。位置不會存下來，也不會傳給這個網站。看線上底圖時，國土測繪中心會知道你在看哪一帶。</p>`;

// 允許過定位的人，打開「附近」「報位置」就直接定位，少按一次
async function locateIfAllowed() {
  if (here) return;
  try { if ((await navigator.permissions.query({ name: 'geolocation' })).state === 'granted') locate(); } catch { /* 舊瀏覽器不能查，照樣可以自己按 */ }
}
const NEAREST = { war: '找最近避難點', quake: '搖完找收容所', mountain: '找最近通訊點', river: '找最近收容所', coast: '找最近收容所' };
function drawLocate() {
  $('#locate span').textContent = here?.source === 'gps' ? '' : NEAREST[store.get().scenario];
}
// 已經定位過，點到地圖時先問，不直接換掉：要念給 119 的座標不能因為誤觸就變
function tapMap(lat, lng) {
  if (drill?.active()) return drill.tap(lat, lng);
  $('#results').hidden = true;
  if (picking !== null) {
    if (view.zoom() >= 15) return pickedPlace(lat, lng);
    // 看全台灣的時候點一下，誤差有好幾公里，先放大再選
    view.go(lat, lng, Math.min(view.zoom() + 4, 16));
    return askPick('再點一次，選準確的位置。');
  }
  const use = () => { if (['guide', 'detail', 'read'].includes(tab)) show('near'); view.mark(); setHere(lat, lng, 'tap', 0, false); };
  if (here?.source === 'gps') return notice('目前用的是手機定位。', false, ['改看我點的地方', use]);
  use();
}
/* 會合點：直接在地圖上點 */
function pickPlace(slot) {
  picking = slot;
  if (snapTo === 'full') snap('half');
  askPick(`在地圖上點會合點 ${slot + 1} 的位置。`);
}
function askPick(text) {
  const now = here && ['用現在的位置', () => pickedPlace(here.lat, here.lng)];
  notice(text, true, ...(now ? [now] : []), ['取消', () => { picking = null; }]);
}
function pickedPlace(lat, lng, name = mine.placeName(lat, lng)) {
  const slot = picking;
  picking = null; notice('');
  mine.addPlace(lat, lng, name, slot);
}

/* ---------- 面板 ---------- */
// 手冊「打雷」那一節附計時
const extra = (s) => (s?.title === '打雷' ? '<div class="row"><button class="btn" type="button" data-kit="thunder">雷雨計時：等滿 30 分鐘</button></div>' : '');
const chapterHtml = (c) => `<details><summary>${esc(c.title)}</summary>${c.html}${c.sections.map((s) => `<h3>${esc(s.title)}</h3>${s.html}${extra(s)}`).join('')}</details>`;

function guide() {
  const hb = db.handbook, s = hb.scenarios[store.get().scenario];
  const pick = (ids) => ids.map((id) => chapterHtml(hb.chapters.find((c) => c.id === id))).join('');
  const large = store.get().text_size === 'large';
  return `<div class="head"><h2>${s.label}：第一個動作</h2><button class="btn" type="button" data-size="${large ? 'standard' : 'large'}">${large ? '字縮小' : '字放大'}</button></div>
    ${urgent ? '<div class="row"><a class="btn sos" href="tel:119">打 119</a><button class="btn" type="button" data-do="report">報位置</button></div>' : ''}
    <ul class="first">${s.first.map(([a, b]) => `<li><b>${esc(a)}</b>${esc(b)}</li>`).join('')}</ul>
    <p class="warn">每條後面的括號是來源，2026 年 12 月 29、30 日對照過原句，有 8 條當天讀不到原頁。沒有括號的是整理或補充，沒有單獨來源。沒有通讀全部原文，現場以 119 執勤員的指示為準。</p>
    <div class="row"><button class="btn" type="button" data-do="drill">演練：平時練習第一個動作</button></div>
    <h3>完整做法</h3>${pick(s.chapters)}<h3>查證與限制</h3>${pick(hb.reference)}`;
}

// 搜尋到的手冊段落單獨一頁，按返回回到原本的地方
function readPanel() {
  const c = db.handbook.chapters.find((x) => x.id === reading.chapter), part = c.sections[reading.section];
  const rest = c.sections.map((s, i) => [s.title, i]).filter(([, i]) => i !== reading.section);
  const debate = db.handbook.chapters.find((x) => x.title === '來源互相矛盾');
  const see = debate && debate !== c && (part ?? c).html.includes(debate.title) ? `<div class="row"><button class="btn" type="button" data-read="${debate.id}" data-section="-1">看「${esc(debate.title)}」</button></div>` : '';
  return `<div class="head"><h2>${esc(part ? part.title : c.title)}</h2><button class="btn" type="button" data-do="back">返回</button></div>
    ${part ? `<p class="quiet">手冊：${esc(c.title)}</p>` : ''}${(part ?? c).html}${extra(part)}${see}
    ${rest.length ? `<h3>${esc(c.title)}的其他段落</h3><div class="row">${rest.map(([t, i]) => `<button class="btn" type="button" data-read="${c.id}" data-section="${i}">${esc(t)}</button>`).join('')}</div>` : ''}
    <p class="quiet">現場以 119 執勤員的指示為準。</p>`;
}
function openRead(chapter, section) {
  reading = { chapter, section, back: tab === 'read' ? reading.back : tab === 'detail' ? 'near' : tab };
  snap('full');
  return show('read');
}

const QUAKE = '<p class="warn">還在搖就地躲，不要跑去這些地方。搖完以後房子不能住再去，先確認有沒有開設。</p>';
const FAR = '<p class="quiet">距離是直線，不是步行路程。山區不要為了抄近路離開步道。</p>';
const arrow = (deg) => `<svg class="arrow" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(deg)}deg)"><path d="M12 3l6 17-6-4-6 4z"/></svg>`;
async function near() {
  if (!here) return askPlace('有了位置，才能算出最近的避難點和方向。');
  const lists = [];
  const { lat, lng } = here;
  let numbered = null; // 第一份清單編號，地圖上標同樣的號碼
  const add = (title, kind, rows, empty, main = false) => { if (main) numbered = { kind, rows: rows.map((x) => x.r) }; lists.push(`<h3>${title}</h3>${rows.length ? `<ul class="near">${rows.map(({ d, r }, i) => {
    const x = describe(kind, r), way = direction(lat, lng, r[0], r[1]);
    return `<li><button type="button" data-kind="${kind}" data-lat="${r[0]}" data-lng="${r[1]}">${main ? `<i class="num ${kind}">${i + 1}</i>` : `<i class="dot ${kind}${x.unlisted ? ' unsure' : ''}"></i>`}<b>${esc(x.name)}</b><span>${formatDistance(d)}<br>${arrow(way.deg)}${way.name}方</span><small>${esc(x.where)}${x.rough ? '（位置概略）' : ''}${x.note && !x.unlisted ? '（依 8 月清冊）' : ''}</small></button></li>`;
  }).join('')}</ul>` : `<p class="quiet">${empty}</p>`}`); };
  const air = async () => {
    const pad = 0.05, codes = data.countiesNear(lat - pad, lng - pad, lat + pad, lng + pad);
    const got = await Promise.allSettled(codes.map((c) => data.loadCounty(c.code)));
    const town = data.townAt(lat, lng), held = db.index.find((c) => c.county === town?.county && !c.bbox);
    const all = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
    const rows = nearest(all.filter((r) => r[8] !== 1), lat, lng, 6, 20000);
    const unsure = nearest(all.filter((r) => r[8] === 1), lat, lng, 2, 1000);
    const missing = got.some((g) => g.status === 'rejected');
    add('防空避難設施', 'airraid', rows, held ? `${held.county}的資料授權還沒確認，請到<a href="https://adr.npa.gov.tw/" target="_blank" rel="noopener">警政署防空避難專區</a>查。`
      : missing ? '這一帶的資料還沒下載。連上網後，到「我的」下載這個縣市。' : '20 公里內沒有資料。照手冊找涵洞、地下道或橋墩。', true);
    const code = db.index.find((c) => c.county === town?.county && c.bbox)?.code;
    if (rows.length && code && data.canKeepOffline() && !(await data.keptCounties()).has(code)) lists.push(`<div class="keep"><span>沒有網路時，這裡會是空的。</span><button class="btn" type="button" data-keep="${code}">存下${esc(town.county)}</button></div>`);
    if (rows.length) {
      const c = db.index.find((x) => x.county === town?.county && x.bbox);
      if (c) lists.push(`<p class="quiet">${esc(data.origin('airraid', lat, lng))}。${c.fresh ? '' : '這一帶的資料比較舊，去之前先到警政服務 APP 確認。'}</p>${c.alert ? `<p class="warn">${esc(c.alert)}</p>` : ''}`);
    }
    if (unsure.length) add('現行清冊沒列的地點', 'airraid', unsure, '');
    if (unsure.length) lists.push('<p class="warn">上面這幾處只在 2025 年 6 月的舊資料裡，可能已經撤除。去之前先確認，不要當成第一選擇。</p>');
    if (missing && rows.length) lists.push('<p class="quiet">隔壁縣市的資料還沒下載，可能有更近的。</p>');
  };
  // 地震只列官方註明適用震災的；其他情境照舊
  const quake = store.get().scenario === 'quake';
  const shelters = () => add(`避難收容處所${quake ? '（適用震災）' : ''}`, 'shelter', nearest(quake ? db.shelters.filter((r) => r[6].includes('震災')) : db.shelters, lat, lng, 5, 50000), '50 公里內沒有收容處所。', ['quake', 'river', 'coast'].includes(store.get().scenario));
  const signals = () => add('山區可通訊點', 'signal', nearest(db.signals, lat, lng, 5, 30000), db.signals.length ? '30 公里內沒有標示的可通訊點。' : '這一版還沒有可通訊點。出發前請先到<a href="https://data.gov.tw/dataset/106640" target="_blank" rel="noopener">林業保育署的開放資料</a>下載。', store.get().scenario === 'mountain');
  const order = { war: [air, shelters], quake: [shelters], mountain: [signals, shelters], river: [shelters, signals], coast: [shelters] }[store.get().scenario];
  const id = renderId;
  for (const f of order) await f();
  if (id === renderId && numbered) {
    view.setNear(numbered.kind, numbered.rows);
    if (frameNext && here?.lat === lat) { frameNext = false; view.frame([lat, lng], numbered.rows.slice(0, 3)); }
  }
  return `<h2>${esc(townName(lat, lng) || '選的位置')}附近</h2>${quake ? QUAKE : ''}${store.get().scenario === 'mountain' ? FAR : ''}${lists.join('')}${store.get().scenario === 'mountain' ? '' : FAR}`;
}

const KIT = '<h3>求救和認方向</h3><div class="row"><button class="btn" type="button" data-kit="lamp">求救信號燈</button><button class="btn" type="button" data-kit="compass">指南針</button></div>';
function report() {
  const calls = '<div class="row"><a class="btn sos" href="tel:119">打 119</a><a class="btn" href="tel:118">海上 118</a><a class="btn" href="tel:112">112</a></div><p class="quiet">先打 119，海邊和海上也可以打 118。119 打不通再打 112，按 9 轉消防、按 0 轉警察。完全沒有基地台訊號時，112 也打不出去。</p>';
  if (!here) return askPlace('定位後會列出可以念給 119 的座標。') + calls + KIT;
  const t = toTWD97(here.lat, here.lng), town = townName(here.lat, here.lng), old = Date.now() - here.time > 6e5;
  return `<h2>念給 119 聽</h2>
    <p class="big">北緯 ${here.lat.toFixed(5)}<br>東經 ${here.lng.toFixed(5)}</p>
    ${here.source === 'gps' ? '' : '<p class="warn"><b>這是你在地圖上選的位置，不是手機定位。</b></p>'}
    <p>${esc(town)}${here.source === 'gps' ? `，誤差約 ${Math.round(here.accuracy)} 公尺` : ''}<br>TWD97（${t.zone} 分帶）X ${t.x}　Y ${t.y}</p>
    <p class="${old ? 'warn' : 'quiet'}">${here.time.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })} 取得。${old ? '已經超過 10 分鐘，請重新定位。' : '走動之後要重新定位。'}</p>
    <div class="row"><button class="btn main" type="button" data-do="copy">複製</button><button class="btn" type="button" data-do="locate">重新定位</button></div>${calls}
    <h3>接著說</h3><ul><li>步道名稱、里程，或路標上的文字</li><li>人數、傷勢，和有沒有失溫</li><li>手機剩多少電，下次什麼時候開機</li></ul>${KIT}`;
}

/* ---------- 演練 ---------- */
let drillTry = 0;
async function startDrill(b) {
  b.disabled = true;
  try {
    // 網址加次數：有些瀏覽器會記住上一次載入失敗
    drill ??= await import(`../drill/drill.js${drillTry ? `?${drillTry}` : ''}`);
    await drill.open({ view, data, db, scenarios: db.handbook.scenarios, version: db.handbook.version, onExit: endDrill, openKit });
    try { history.pushState({ d: (history.state?.d ?? 0) + 1 }, ''); } catch { /* 同 remember */ } // 按返回鍵先結束演練
  } catch { drillTry++; notice('演練沒有載入。連上網路再試一次。'); } finally { b.disabled = false; }
}
/* ---------- 手機小工具 ---------- */
let kitTry = 0;
async function openKit(name, options = {}) {
  if (kit?.active()) return;
  try {
    kit ??= await import(`../kit/kit.js${kitTry ? `?${kitTry}` : ''}`);
    let pushed = false;
    await kit.open(name, { cards: practiced(), ...options, onClose: (byBack) => { if (pushed && !byBack) stepBack(1); } });
    try { history.pushState({ d: (history.state?.d ?? 0) + 1 }, ''); pushed = true; } catch { /* 同 remember */ }
  } catch { kitTry++; notice('工具沒有載入。連上網路再試一次。'); }
}
// 翻過幾張小卡，只決定指南針有哪些盤面
function practiced() { try { return JSON.parse(localStorage.getItem('survival-drill.v1'))?.cards?.length ?? 0; } catch { return 0; } }
function endDrill(reason, target) {
  view.setMine(store.get().places);
  urgent = reason === 'real';
  if (reason === 'real') { snap('full'); show('guide'); $('#panel').focus(); return; }
  if (reason === 'timeout') notice('離開超過 5 分鐘，已結束演練。現在是真實地圖。');
  if (reason !== 'chapter') { show('guide'); return; }
  setScenario(target.scenario); snap('full'); show('guide').then(() => {
    const chapter = db.handbook.chapters.find((c) => c.title === target.chapter);
    const box = [...panel.querySelectorAll('details')].find((d) => d.querySelector('summary').textContent === chapter?.title);
    if (!box) return;
    box.open = true;
    ([...box.querySelectorAll('h3')].find((h) => h.textContent === target.section) || box).scrollIntoView();
  });
}

function reportText() {
  const t = toTWD97(here.lat, here.lng);
  return `我在 ${townName(here.lat, here.lng)}，北緯 ${here.lat.toFixed(5)}、東經 ${here.lng.toFixed(5)}，TWD97（${t.zone} 分帶）X ${t.x} Y ${t.y}${here.accuracy ? `，誤差約 ${Math.round(here.accuracy)} 公尺` : ''}，${here.time.toLocaleString('zh-TW', { hour12: false })} 取得。`;
}

const PANELS = { guide, near, report, mine: mine.html, detail: detailPanel, read: readPanel };
// 「我的」重畫時只換會變的區塊，不碰輸入欄位，免得正在打的字不見。
// mode：不給是背景重畫，正在打字的區塊跳過；'parts' 是使用者按了按鈕；'reset' 連欄位一起換。
async function render(mode) {
  const id = ++renderId, name = tab;
  const html = await PANELS[name]();
  if (id !== renderId) return;
  if (name !== 'mine') { panel.innerHTML = html; return; }
  if (mode !== 'reset' && panel.querySelector('#f-phone')) {
    const next = document.createElement('template');
    next.innerHTML = html;
    next.content.querySelectorAll('[data-part]').forEach((part) => {
      const old = panel.querySelector(`[data-part="${part.dataset.part}"]`);
      if (mode === 'parts' || !(document.activeElement.matches('input') && old.contains(document.activeElement))) old.innerHTML = part.innerHTML;
    });
    return;
  }
  const open = [...panel.querySelectorAll('details[data-sec][open]')].map((d) => d.dataset.sec);
  panel.innerHTML = html;
  open.forEach((k) => { panel.querySelector(`[data-sec="${k}"]`).open = true; });
  mine.drawBackup();
}
/* ---------- 手機的返回鍵 ---------- */
// 深度 0 是「做法」首頁，1 是其他分頁或打開的章節，2 是點開的地點或手冊段落
const depth = (name) => (name === 'detail' ? (detail.back === 'guide' ? 1 : 2) : name === 'read' ? (reading.back === 'guide' ? 1 : 2) : name === 'guide' ? Number(opened) : 1);
// 退回是非同步的。還沒退完就再退一次，會直接離開網站，所以等退完再對一次深度
let going = 0;
function stepBack(n) { going = setTimeout(() => { going = 0; }, 1000); history.go(-n); }
function remember() {
  if (going || drill?.active()) return;
  try {
    const want = depth(tab), have = history.state?.d ?? 0;
    if (want > have) history.pushState({ d: want }, ''); else if (want < have) stepBack(have - want);
  } catch { /* 嵌在別的網頁裡可能不能改紀錄，返回鍵就照瀏覽器原本的做法 */ }
}
function onBack(e) {
  if (going) { clearTimeout(going); going = 0; return remember(); }
  const d = e.state?.d ?? 0;
  if (kit?.active()) return kit.close(true);
  if (drill?.active()) return drill.exit('quit');
  if (d >= depth(tab)) return;
  if (tab === 'detail') { view.mark(); show(d ? detail.back : 'guide'); } else if (tab === 'read') { snap('half'); show(d ? reading.back : 'guide'); } else { if (tab === 'guide') snap('half'); show('guide'); }
}
function goBack() {
  const back = tab === 'read' ? reading.back : detail.back;
  view.mark();
  if (tab === 'read') snap('half');
  show(back);
}

function show(name) {
  if (picking !== null && name !== 'mine') { picking = null; notice(''); }
  if (tab === 'mine' && name !== 'mine') mine.leave();
  if (name !== 'guide') urgent = false;
  opened = false;
  tab = name;
  remember();
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.id === `t-${name}`)));
  panel.setAttribute('aria-labelledby', `t-${name}`);
  panel.scrollTop = 0;
  return render();
}

/* ---------- 按鈕 ---------- */
async function onPanelClick(e) {
  const a = e.target.closest('a');
  if (a) mine.onLink(a);
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.kind) {
    const lat = Number(b.dataset.lat), lng = Number(b.dataset.lng), kind = b.dataset.kind;
    const rows = kind === 'shelter' ? db.shelters : kind === 'signal' ? db.signals : [...db.air.values()].flat();
    const r = rows.find((x) => x[0] === lat && x[1] === lng);
    snap('half');
    view.go(lat, lng, 16);
    if (r) openPoint(kind, r);
  } else if (b.dataset.size) {
    store.set({ text_size: b.dataset.size }); applySize();
    if (tab === 'guide') { await render(); panel.querySelector('[data-size]').focus(); }
  } else if (b.dataset.do === 'locate') locate();
  else if (b.dataset.do === 'drill') startDrill(b);
  else if (b.dataset.do === 'report') show('report');
  else if (b.dataset.kit) openKit(b.dataset.kit);
  else if (b.dataset.do === 'back') goBack();
  else if (b.dataset.read) openRead(b.dataset.read, Number(b.dataset.section));
  else if (b.dataset.keep && tab === 'near') await mine.onClick(b);
  else if (b.dataset.do === 'meet') { mine.addPlace(detail.r[0], detail.r[1], describe(detail.kind, detail.r).name); b.disabled = true; }
  else if (b.dataset.do === 'copy') {
    try { await navigator.clipboard.writeText(reportText()); b.textContent = '已複製'; } catch { notice('不能複製，請照著念。'); }
  } else if (tab === 'mine') await mine.onClick(b);
}

/* ---------- 搜尋 ---------- */
let hits = [];
// 「第一個動作」取自手冊的表格，點了就打開那張表
function firstChapter(when) {
  for (const c of db.handbook.chapters) {
    if (c.html.includes(`<td>${when}</td>`)) return [c.id, -1];
    const i = c.sections.findIndex((x) => x.html.includes(`<td>${when}</td>`));
    if (i >= 0) return [c.id, i];
  }
  return ['c1', -1];
}
let direct = false; // 按送出時可不可以直接打開第一條
function search(text) {
  const box = $('#results'), q = norm(text.trim());
  hits = []; direct = false;
  box.hidden = !q;
  if (!q) return;
  const xy = parseLatLng(text);
  const coord = xy ? [{ title: '這個座標', sub: townName(...xy), lat: xy[0], lng: xy[1] }] : [];
  const towns = db.towns.filter((t) => (t.county + t.name).includes(q)).slice(0, 6).map((t) => ({ title: t.county + t.name, sub: '鄉鎮市區', lat: t.center[0], lng: t.center[1], zoom: 13 }));
  const guide = xy ? { hits: [], absent: false, sure: false } : findGuide(db.handbook, text, towns.length ? 2 : 4), how = guide.hits;
  // 防空避難點只找已經載入的縣市，名字開頭符合的排前面
  const air = q.length < 2 ? [] : [...db.air.values()].flat().filter((r) => !GENERIC.test(r[2]) && norm(r[2]).includes(q)).sort((a, b) => norm(a[2]).indexOf(q) - norm(b[2]).indexOf(q) || b[5] - a[5]).slice(0, 6);
  const near = air.map((r) => ({ title: r[2], sub: `防空避難，${r[3]}`, lat: r[0], lng: r[1], zoom: 16, air: r }));
  hits = [...coord, ...towns, ...how, ...near];
  for (const r of db.shelters) { if (hits.length >= 24) break; if (norm(r[2] + r[3] + r[4]).includes(q)) hits.push({ title: r[2], sub: `收容處所，${r[3]}${r[4]}`, lat: r[0], lng: r[1], zoom: 16, row: r }); }
  const lost = q.length > 1 ? db.noloc.filter((r) => norm(r[0] + r[1] + r[2]).includes(q)).slice(0, 5) : [];
  direct = !!(coord.length || towns.length) || (!guide.absent && (guide.sure || !how.length));
  // 打的是避難點或收容所的名稱，手冊只是剛好有同樣的字：地點排前面，按送出就去那裡
  const spots = hits.filter((h) => h.air || h.row);
  if (!direct && !guide.absent && q.length > 2 && spots.length) { hits = [...spots, ...how]; direct = true; }
  if (q.length < 2) direct = false; // 一個字太含糊，讓人自己選
  // 手冊沒有的急症，或什麼都找不到：第一眼就要看到 119
  const none = !hits.length && !lost.length;
  const sos = guide.absent || none ? `<div class="none" tabindex="-1"><p>${!guide.absent ? '找不到。' : how.length ? `手冊沒有專門寫「${esc(text.trim())}」，下面是最接近的。` : `手冊沒有「${esc(text.trim())}」的做法。`}緊急時打 119。</p><a class="btn sos" href="tel:119">打 119</a></div>` : '';
  box.innerHTML = sos + hits.map((h, i) => `<button type="button" data-hit="${i}" class="${h.type === 'first' ? 'act' : ''}">${esc(h.title)}<small>${esc(h.sub)}</small></button>`).join('')
    + lost.map((r) => `<p>${esc(r[0])}<br><small>收容處所，${esc(r[1] + r[2])}。官方座標有誤，請用地址找。</small></p>`).join('')
    + (none && !guide.absent ? `<p><small>${db.air.size ? '避難點只找得到附近縣市的。' : '要找避難點的名稱，先定位或搜尋鄉鎮，再搜尋一次。'}</small></p>` : '');
}
// 手冊沒有的說法，按送出停在這裡：打開沾到邊的內容，「手冊沒有」和 119 就不見了，人會照著做
function submit() {
  search($('#q').value);
  if (direct) return choose(0);
  const box = $('#results');
  if (box.hidden) return;
  box.scrollTop = 0;
  $('#q').blur(); // 收起手機鍵盤，才看得到全部
  box.querySelector('.none')?.focus();
}
function choose(i) {
  const h = hits[i];
  if (!h) return;
  $('#results').hidden = true; $('#q').blur();
  if (h.type) {
    $('#q').value = '';
    if (h.type === 'read') return openRead(h.chapter, h.section);
    const c = firstChapter(h.title);
    return Promise.resolve(openRead(c[0], c[1])).then(() => {
      // 那一列常在表格下半部，捲過去並標出來，不用自己找
      const row = [...panel.querySelectorAll('td')].find((td) => td.textContent === h.title)?.parentElement;
      row?.classList.add('found'); row?.scrollIntoView({ block: 'center' });
    });
  }
  $('#q').value = h.title;
  if (h.air) {
    if (!view.layers().airraid) setLayer('airraid', true);
    view.go(h.lat, h.lng, h.zoom);
    return openPoint('airraid', h.air);
  }
  setHere(h.lat, h.lng, 'search', 0, false);
  view.go(h.lat, h.lng, h.zoom ?? 15);
  if (h.row) { if (!view.layers().shelter) setLayer('shelter', true); openPoint('shelter', h.row); }
}

/* ---------- 情境、圖層、面板高度 ---------- */
function setLayer(kind, value) { view.setLayers({ [kind]: value }); drawLayerBox(); }
function drawLayerBox() {
  const now = view.layers();
  $('#layer-box').innerHTML = `<legend>地圖上的點位</legend>${Object.entries(view.KINDS).map(([k, v]) => `<label><input type="checkbox" id="l-${k}" data-layer="${k}" ${now[k] ? 'checked' : ''} ${k === 'signal' && !db.signals.length ? 'disabled' : ''}><i class="dot ${k}"></i>${v.label}${k === 'signal' && !db.signals.length ? '（還沒有）' : ''}</label>`).join('')}`;
}
function setScenario(key) {
  store.set({ scenario: key });
  document.querySelectorAll('#scenarios button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === key)));
  view.setLayers(LAYERS_BY_SCENARIO[key]);
  drawLayerBox(); drawLocate(); view.setNear();
  if (tab === 'detail') tab = detail.back;
  if (tab === 'guide' || tab === 'near') show(tab);
}

const HEIGHTS = { low: () => 74, half: () => Math.min(innerHeight - 172, Math.max(innerHeight * 0.56, 380)), full: () => innerHeight - 172 };
let snapTo = 'half';
function snap(name) {
  snapTo = name;
  if (innerWidth >= 900) return;
  document.documentElement.style.setProperty('--sheet', `${Math.round(HEIGHTS[name]())}px`);
  $('#sheet').dataset.snap = name;
  view.refresh();
}
function dragSheet() {
  const grip = $('#grip');
  let y0 = 0, h0 = 0, moved = false;
  grip.addEventListener('pointerdown', (e) => { y0 = e.clientY; h0 = $('#sheet').offsetHeight; moved = false; grip.setPointerCapture(e.pointerId); });
  grip.addEventListener('pointermove', (e) => {
    if (!grip.hasPointerCapture(e.pointerId)) return;
    if (Math.abs(e.clientY - y0) > 6) moved = true;
    if (moved) document.documentElement.style.setProperty('--sheet', `${Math.max(74, Math.min(innerHeight - 172, h0 + y0 - e.clientY))}px`);
  });
  grip.addEventListener('pointerup', () => {
    if (!moved) return;
    const h = $('#sheet').offsetHeight;
    snap(Object.keys(HEIGHTS).reduce((a, b) => (Math.abs(HEIGHTS[b]() - h) < Math.abs(HEIGHTS[a]() - h) ? b : a)));
  });
  grip.addEventListener('click', () => { if (!moved) snap({ low: 'half', half: 'full', full: 'low' }[snapTo]); moved = false; });
}

/* ---------- 開始 ---------- */
function applySize() {
  const size = store.get().text_size;
  document.documentElement.dataset.text = size;
  panel.querySelectorAll('[aria-pressed][data-size]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.size === size)));
}
async function start() {
  const s = store.load();
  applySize();
  try { await data.loadCore(); } catch (e) {
    panel.innerHTML = `<h2>資料沒有載入</h2><p>${esc(e.message)}。請確認網路後重新整理。緊急時直接打 119。</p>`;
    return;
  }
  if (!db.handbook.scenarios[s.scenario]) store.set({ scenario: 'war' });
  $('#scenarios').innerHTML = Object.entries(db.handbook.scenarios).map(([k, v]) => `<button type="button" data-key="${k}">${v.label}</button>`).join('');
  view.init($('#map'), { onPick: openPoint, onNotice: (t) => { if (t) notice(t); }, onTap: tapMap });
  mine.init({ notice, townName, getHere: () => here, pickPlace, showPlaces: () => view.setMine(store.get().places), redraw: (mode) => (tab === 'mine' ? render(mode) : undefined) });
  card.init();
  view.setMine(store.get().places);
  try { if (history.state?.d) history.replaceState(null, ''); } catch { /* 同上 */ }
  setScenario(store.get().scenario);
  show('guide');
  snap('half');
  dragSheet();
  $('#scenarios').addEventListener('click', (e) => { const k = e.target.closest('button')?.dataset.key; if (k) setScenario(k); });
  $('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { if (snapTo === 'low') snap('half'); const name = b.id.slice(2); show(name); if (name === 'near' || name === 'report') locateIfAllowed(); } });
  $('#tabs').addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], all = [...document.querySelectorAll('#tabs button')];
    if (step) { const next = all[(all.indexOf(document.activeElement) + step + 4) % 4]; next.focus(); show(next.id.slice(2)); }
  });
  panel.addEventListener('click', onPanelClick);
  // 打開章節就把面板拉高，不用在半個畫面裡捲
  panel.addEventListener('toggle', (e) => {
    if (tab !== 'guide' || !e.target.matches('details')) return;
    opened = !!panel.querySelector('details[open]');
    if (e.target.open && snapTo !== 'full') { snap('full'); e.target.scrollIntoView(); }
    remember();
  }, true);
  addEventListener('popstate', onBack);
  panel.addEventListener('input', (e) => { if (tab === 'mine') mine.onInput(e.target); });
  panel.addEventListener('change', (e) => { if (tab === 'mine') mine.onChange(e.target); });
  addEventListener('storage', (e) => {
    if (e.key && !e.key.startsWith(store.PREFIX)) return;
    store.load(); if (!drill?.active()) view.setMine(store.get().places); applySize(); // 另一個分頁改過約定
    if (tab === 'mine') render(document.activeElement.matches('input, textarea') ? undefined : 'reset');
  });
  $('#locate').addEventListener('click', locate);
  // 撥號交給手機；同時把座標準備好，撥號時切回來就能念
  $('#sos').addEventListener('click', () => setTimeout(() => { if (snapTo === 'low') snap('half'); show('report'); locateIfAllowed(); }));
  $('#layers').addEventListener('click', () => { const box = $('#layer-box'); box.hidden = !box.hidden; $('#layers').setAttribute('aria-expanded', String(!box.hidden)); });
  $('#layer-box').addEventListener('change', (e) => setLayer(e.target.dataset.layer, e.target.checked));
  $('#q').addEventListener('input', (e) => search(e.target.value));
  $('#search').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  $('#results').addEventListener('click', (e) => { const b = e.target.closest('[data-hit]'); if (b) choose(Number(b.dataset.hit)); });
  addEventListener('resize', () => snap(snapTo));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', view.recolor);
  if (store.broken()) notice('之前存的約定讀不出來，原始內容還留著。請到「我的」看。', true);
  document.documentElement.dataset.ready = '1';
}

function worker() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) notice('地圖有新版本，下次打開就會更新。'); else if (tab === 'mine') render(); });
  navigator.serviceWorker.register('sw.js').catch(() => { /* 試用畫面不允許離線，其他功能照常 */ });
}

start().then(worker);
