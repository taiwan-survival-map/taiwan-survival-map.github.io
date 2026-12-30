// 畫面：情境、四個面板、搜尋、定位。所有外來文字都先跳脫再放進畫面。
import * as card from './card.js';
import * as data from './data.js';
import * as english from './english.js';
import { findGuide } from './find.js';
import { applyStatic, en, locale, meters, setLang, t, zh } from './i18n.js';
import * as view from './map.js';
import * as mine from './mine.js';
import * as store from './store.js';
import * as tour from './tour.js';
import { direction, distance, esc, nearest, norm, parseLatLng, toTWD97 } from './util.js';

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
let moves = 0; // 換過幾次畫面。定位晚到時，拿來判斷人是不是已經去看別的了

/* ---------- 共用 ---------- */
const townName = (lat, lng) => { const at = data.townAt(lat, lng); return at ? at.county + at.name : ''; };
// 給人看的地名：英文介面用官方英文譯名，旁邊保留中文，報案時才對得上
const townHtml = (lat, lng) => data.townHtml(data.townAt(lat, lng));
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
    return { name: plain && r[3] ? r[3] : r[2] || t('防空避難處所'), where: plain ? t(r[2]) : r[3], more: [r[4] && t('地下 {floor}', { floor: r[4] }), r[5] ? t('可容納 {n} 人', { n: r[5].toLocaleString() }) : ''], rough: r[6] === 1, note: r[7] ? t(r[7]) : '', unlisted: r[8] === 1 };
  }
  if (kind === 'shelter') return { name: r[2], where: r[3] + r[4], more: [r[7] & 1 ? t('室內') : '', r[7] & 2 ? t('室外') : '', r[7] & 4 ? t('適合行動不便者') : '', r[5] ? t('可收容 {n} 人', { n: r[5].toLocaleString() }) : ''], rough: r[8] === 1, hazards: r[6] && r[6].split('、').map((x) => t(x)).join(t('、')) };
  if (kind === 'signal') return { name: r[2], where: [r[4], r[3]].filter(Boolean).join(' '), more: [r[5] ? t('可通{who}', { who: r[5].split('、').map((x) => t(x)).join(t('、')) }) : t('沒有標示電信業者'), r[6] && t('位在{place}', { place: t(r[6]) })], rough: false };
  return { name: r[2] || t('會合點 {i}', { i: r[3] + 1 }), where: en() ? '' : townName(r[0], r[1]), more: [], rough: false };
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
  const { kind, r } = detail, d = describe(kind, r), label = kind === 'meet' ? t('家人會合點') : t(view.KINDS[kind].label);
  const far = here ? t(here.source === 'gps' ? '從你的位置往{way} {far}（直線）' : '從你選的位置往{way} {far}（直線）', { way: t(direction(here.lat, here.lng, r[0], r[1]).name), far: meters(distance(here.lat, here.lng, r[0], r[1])) }) : '';
  const more = d.more.filter(Boolean);
  return `<h2>${zh(d.name)}</h2><p class="quiet">${label}</p>
    ${en() ? `<p>${townHtml(r[0], r[1])}</p>` : ''}${d.where ? `<p>${zh(d.where)}</p>` : ''}${more.length ? `<p>${more.map(esc).join(kind === 'signal' ? '</p><p>' : t('、'))}</p>` : ''}${far ? `<p>${far}</p>` : ''}
    ${d.hazards ? `<p>${t('適用：{list}', { list: esc(d.hazards) })}</p>` : ''}${d.note ? `<p class="${d.unlisted ? 'warn' : 'quiet'}">${zh(d.note)}${t('。')}</p>` : ''}
    <div class="row"><a class="btn main" target="_blank" rel="noopener" href="${mapLink(r[0], r[1])}">${t('導航')}</a>${kind === 'meet' ? '' : `<button class="btn" type="button" data-do="meet">${t('設為會合點')}</button>`}<button class="btn" type="button" data-do="back">${t('返回')}</button></div>
    ${d.rough ? `<p class="warn">${t('位置是概略的，請對照地址。')}</p>` : ''}
    ${kind === 'airraid' ? `<p class="quiet">${t('平時可能上鎖，請先實地看過。')}</p>` : ''}${kind === 'shelter' ? `<p class="quiet">${t('不一定有開設，以縣市公告為準。空襲時不要因為要去收容處所而離開掩蔽。')}</p>` : ''}${kind === 'signal' ? `<p class="quiet">${t('天氣、地形和電力都會影響，到點也不保證打得通。')}</p>` : ''}
    ${en() ? `<p class="quiet">${t('地圖上的名稱和地址是中文，可以直接給人看。')}</p>` : ''}
    ${kind === 'meet' ? '' : `<p class="quiet">${d.unlisted ? data.originHtml('airraid', NaN, NaN, '2025-06-19') : data.originHtml(kind, r[0], r[1])}</p>`}
    <p class="quiet">${t('導航要有網路。沒有網路時，照方向和地址找。')}</p>`;
}

/* ---------- 參考位置 ---------- */
function setHere(lat, lng, source, accuracy = 0, go = true, time = new Date()) {
  here = { lat, lng, source, accuracy, time };
  view.setHere(lat, lng, accuracy);
  frameNext = source !== 'tap';
  if (go) view.go(lat, lng, source === 'gps' ? 15 : undefined);
  drawLocate();
  if (tab === 'near' || tab === 'report' || tab === 'mine') render();
}

// 顯示時才翻譯
const POSITION_ERRORS = { 1: '手機沒有允許定位。可以在地圖上點你的位置。', 2: '收不到定位訊號。到空曠處再試，或在地圖上點你的位置。', 3: '定位太久沒有回應。請再試一次，或在地圖上點你的位置。' };
const position = (options) => new Promise((ok, fail) => navigator.geolocation.getCurrentPosition(ok, fail, options));
// 演練中不動真實地圖，等演練結束再補上位置
const afterDrill = [];
// toNear：在「做法」這類沒有用到位置的畫面按定位，定位好就打開「附近」。
// 等的時候人已經換到別的畫面（例如打 119 後按了返回），就只更新位置，不把人帶走
async function locate(toNear = ['guide', 'detail', 'drill'].includes(tab)) {
  if (!navigator.geolocation) return notice(t('這個瀏覽器不能定位。請在地圖上點你的位置。'));
  const button = $('#locate');
  button.setAttribute('aria-busy', 'true');
  notice(t('正在定位…'), true);
  const from = moves;
  try {
    // 山區沒有網路時只剩衛星，第一次定位會比較久
    const p = await position({ enableHighAccuracy: true, timeout: 30000, maximumAge: 15000 })
      .catch((e) => (e.code === 1 ? Promise.reject(e) : position({ enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 })));
    const { latitude: lat, longitude: lng, accuracy } = p.coords, time = new Date();
    if (drill?.active()) await new Promise((ok) => { afterDrill.push(ok); });
    const stayed = moves === from;
    if (lat < 21.5 || lat > 26.6 || lng < 118 || lng > 122.3) return notice(t('你的位置不在台灣範圍內。可以在地圖上點一個地方。'));
    setHere(lat, lng, 'gps', accuracy, stayed || (tab !== 'detail' && picking === null), time);
    notice(t('已定位，誤差約 {n} 公尺。', { n: Math.round(accuracy) }));
    if (toNear && stayed) show('near');
  } catch (e) { notice(t(POSITION_ERRORS[e.code] || '沒辦法定位。請在地圖上點你的位置。')); } finally { button.removeAttribute('aria-busy'); }
}

const askPlace = (why) => `<h2>${t('先告訴地圖你在哪裡')}</h2><p>${why}</p><div class="row"><button class="btn main" type="button" data-do="locate">${t('用手機定位')}</button></div><p class="quiet">${t('也可以直接在地圖上點一個地方，或搜尋地名。位置不會存下來，也不會傳給這個網站。看線上底圖時，國土測繪中心會知道你在看哪一帶。')}</p>`;

// 允許過定位的人，打開「附近」「報位置」就直接定位，少按一次
async function locateIfAllowed() {
  if (here) return;
  try { if ((await navigator.permissions.query({ name: 'geolocation' })).state === 'granted') locate(false); } catch { /* 舊瀏覽器不能查，照樣可以自己按 */ }
}
const NEAREST = { war: '找最近避難點', quake: '搖完找收容所', mountain: '找最近通訊點', river: '找最近收容所', coast: '找最近收容所' };
function drawLocate() {
  const label = $('#locate span').textContent = here?.source === 'gps' ? '' : t(NEAREST[store.get().scenario]);
  $('#locate').setAttribute('aria-label', t('定位到我的位置') + (en() && label ? `: ${label}` : ''));
}
// 已經定位過，點到地圖時先問，不直接換掉：要念給 119 的座標不能因為誤觸就變
function tapMap(lat, lng) {
  if (drill?.active()) return drill.tap(lat, lng);
  $('#results').hidden = true;
  if (picking !== null) {
    if (view.zoom() >= 15) return pickedPlace(lat, lng);
    // 看全台灣的時候點一下，誤差有好幾公里，先放大再選
    view.go(lat, lng, Math.min(view.zoom() + 4, 16));
    return askPick(t('再點一次，選準確的位置。'));
  }
  const use = () => { if (['guide', 'detail', 'read', 'drill'].includes(tab)) show('near'); view.mark(); setHere(lat, lng, 'tap', 0, false); };
  if (here?.source === 'gps') return notice(t('目前用的是手機定位。'), false, [t('改看我點的地方'), use]);
  use();
}
/* 會合點：直接在地圖上點 */
function pickPlace(slot) {
  picking = slot;
  if (snapTo === 'full') snap('half');
  askPick(t('在地圖上點會合點 {i} 的位置。', { i: slot + 1 }));
}
function askPick(text) {
  const now = here && [t('用現在的位置'), () => pickedPlace(here.lat, here.lng)];
  notice(text, true, ...(now ? [now] : []), [t('取消'), () => { picking = null; }]);
}
function pickedPlace(lat, lng, name = mine.placeName(lat, lng)) {
  const slot = picking;
  picking = null; notice('');
  mine.addPlace(lat, lng, name, slot);
}

/* ---------- 面板 ---------- */
// 手冊「打雷」那一節附計時
const extra = (s) => (s?.title === '打雷' ? `<div class="row"><button class="btn" type="button" data-kit="thunder">${t('雷雨計時：等滿 30 分鐘')}</button></div>` : '');
const chapterHtml = (c) => `<details lang="zh-Hant"><summary>${esc(c.title)}</summary>${c.html}${c.sections.map((s) => `<h3>${esc(s.title)}</h3>${s.html}${extra(s)}`).join('')}</details>`;

function guide() {
  const hb = db.handbook, s = hb.scenarios[store.get().scenario];
  const pick = (ids) => ids.map((id) => chapterHtml(hb.chapters.find((c) => c.id === id))).join('');
  const large = store.get().text_size === 'large', key = store.get().scenario;
  const top = `<div class="head"><h2>${t('{scene}：第一個動作', { scene: t(s.label) })}</h2><button class="btn" type="button" data-size="${large ? 'standard' : 'large'}">${t(large ? '字縮小' : '字放大')}</button></div>
    ${urgent ? `<div class="row"><a class="btn sos" href="tel:119">${t('打 119')}</a><button class="btn" type="button" data-do="report">${t('報位置')}</button></div>` : ''}`;
  if (en()) return `${top}${english.guideHtml(key, s.first)}
    <h3>${t('完整做法')}</h3><p class="warn">${t('完整手冊目前只有中文。')}</p>${pick(s.chapters)}<h3>${t('查證與限制')}</h3>${pick(hb.reference)}
    <div class="row"><button class="btn" type="button" data-do="drill">${t('演練：平時練習第一個動作')}</button></div>`;
  return `${top}
    <ul class="first">${s.first.map(([a, b]) => `<li><b>${esc(a)}</b>${esc(b)}</li>`).join('')}</ul>
    <p class="warn">每條後面的括號是來源，2026 年 12 月 29、30 日對照過原句，有 8 條當天讀不到原頁。沒有括號的是整理或補充，沒有單獨來源。沒有通讀全部原文，現場以 119 執勤員的指示為準。</p>
    <div class="row"><button class="btn" type="button" data-do="drill">演練：平時練習第一個動作</button></div>
    <h3>完整做法</h3>${pick(s.chapters)}<h3>查證與限制</h3>${pick(hb.reference)}`;
}

// 搜尋到的手冊段落單獨一頁，按返回回到原本的地方
function readPanel() {
  if (en() && reading.card) return english.cardHtml(reading.card);
  const c = db.handbook.chapters.find((x) => x.id === reading.chapter), part = c.sections[reading.section];
  const rest = c.sections.map((s, i) => [s.title, i]).filter(([, i]) => i !== reading.section);
  const debate = db.handbook.chapters.find((x) => x.title === '來源互相矛盾');
  const see = debate && debate !== c && (part ?? c).html.includes(debate.title) ? `<div class="row"><button class="btn" type="button" data-read="${debate.id}" data-section="-1">看「${esc(debate.title)}」</button></div>` : '';
  const card = en() && english.forSection(c.title, part?.title);
  return `<div class="head"><h2>${zh(part ? part.title : c.title)}</h2><button class="btn" type="button" data-do="back">${t('返回')}</button></div>
    ${en() ? `<p class="warn">${t('這一頁目前只有中文。')}</p>${card ? `<div class="row"><button class="btn main" type="button" data-card="${card}">${t('看英文版')}</button></div>` : ''}<div lang="zh-Hant">` : ''}${part ? `<p class="quiet">手冊：${esc(c.title)}</p>` : ''}${(part ?? c).html}${extra(part)}${see}
    ${rest.length ? `<h3>${esc(c.title)}的其他段落</h3><div class="row">${rest.map(([t, i]) => `<button class="btn" type="button" data-read="${c.id}" data-section="${i}">${esc(t)}</button>`).join('')}</div>` : ''}
    ${en() ? '</div>' : ''}<p class="quiet">${t('現場以 119 執勤員的指示為準。')}</p>`;
}
function openRead(chapter, section, card = null) {
  reading = { chapter, section, card, back: tab === 'read' ? reading.back : tab === 'detail' ? 'near' : tab };
  snap('full');
  return show('read');
}

const QUAKE = '還在搖就地躲，不要跑去這些地方。搖完以後房子不能住再去，先確認有沒有開設。';
const far = () => `<p class="quiet">${t('距離是直線，不是步行路程。山區不要為了抄近路離開步道。')}</p>`;
const arrow = (deg) => `<svg class="arrow" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(deg)}deg)"><path d="M12 3l6 17-6-4-6 4z"/></svg>`;
async function near() {
  if (!here) return askPlace(t('有了位置，才能算出最近的避難點和方向。'));
  const lists = [];
  const { lat, lng } = here;
  let numbered = null; // 第一份清單編號，地圖上標同樣的號碼
  const add = (title, kind, rows, empty, main = false) => { if (main) numbered = { kind, rows: rows.map((x) => x.r) }; lists.push(`<h3>${title}</h3>${rows.length ? `<ul class="near">${rows.map(({ d, r }, i) => {
    const x = describe(kind, r), way = direction(lat, lng, r[0], r[1]);
    return `<li><button type="button" data-kind="${kind}" data-lat="${r[0]}" data-lng="${r[1]}">${main ? `<i class="num ${kind}">${i + 1}</i>` : `<i class="dot ${kind}${x.unlisted ? ' unsure' : ''}"></i>`}<b>${zh(x.name)}</b><span>${meters(d)}<br>${arrow(way.deg)}${t('{way}方', { way: t(way.name) })}</span><small>${en() ? `${data.townHtml(data.townAt(r[0], r[1]), false)}${x.where ? '<br>' : ''}` : ''}${zh(x.where)}${x.rough ? t('（位置概略）') : ''}${x.note && !x.unlisted ? t('（依 8 月清冊）') : ''}</small></button></li>`;
  }).join('')}</ul>` : `<p class="quiet">${empty}</p>`}`); };
  const air = async () => {
    const pad = 0.05, codes = data.countiesNear(lat - pad, lng - pad, lat + pad, lng + pad);
    const got = await Promise.allSettled(codes.map((c) => data.loadCounty(c.code)));
    const town = data.townAt(lat, lng), held = db.index.find((c) => c.county === town?.county && !c.bbox);
    const all = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
    const rows = nearest(all.filter((r) => r[8] !== 1), lat, lng, 6, 20000);
    const unsure = nearest(all.filter((r) => r[8] === 1), lat, lng, 2, 1000);
    const missing = got.some((g) => g.status === 'rejected');
    add(t('防空避難設施'), 'airraid', rows, held ? t('{county}的資料授權還沒確認，請到{link}查。', { county: data.countyHtml(held.county), link: `<a href="https://adr.npa.gov.tw/" target="_blank" rel="noopener">${t('警政署防空避難專區')}</a>` })
      : missing ? t('這一帶的資料還沒下載。連上網後，到「我的」下載這個縣市。') : t('20 公里內沒有資料。照手冊找涵洞、地下道或橋墩。'), true);
    const code = db.index.find((c) => c.county === town?.county && c.bbox)?.code;
    if (rows.length && code && data.canKeepOffline() && !(await data.keptCounties()).has(code)) lists.push(`<div class="keep"><span>${t('沒有網路時，這裡會是空的。')}</span><button class="btn" type="button" data-keep="${code}">${t('存下{county}', { county: esc(en() ? town.countyEn : town.county) })}</button></div>`);
    if (rows.length) {
      const c = db.index.find((x) => x.county === town?.county && x.bbox);
      if (c) lists.push(`<p class="quiet">${data.originHtml('airraid', lat, lng)}${t('。')}${c.fresh ? '' : t('這一帶的資料比較舊，去之前先到警政服務 APP 確認。')}</p>${c.alert ? `<p class="warn">${zh(c.alert)}</p>` : ''}`);
    }
    if (unsure.length) add(t('現行清冊沒列的地點'), 'airraid', unsure, '');
    if (unsure.length) lists.push(`<p class="warn">${t('上面這幾處只在 2025 年 6 月的舊資料裡，可能已經撤除。去之前先確認，不要當成第一選擇。')}</p>`);
    if (missing && rows.length) lists.push(`<p class="quiet">${t('隔壁縣市的資料還沒下載，可能有更近的。')}</p>`);
  };
  // 地震只列官方註明適用震災的；其他情境照舊
  const quake = store.get().scenario === 'quake';
  const shelters = () => add(t(quake ? '避難收容處所（適用震災）' : '避難收容處所'), 'shelter', nearest(quake ? db.shelters.filter((r) => r[6].includes('震災')) : db.shelters, lat, lng, 5, 50000), t('50 公里內沒有收容處所。'), ['quake', 'river', 'coast'].includes(store.get().scenario));
  const signals = () => add(t('山區可通訊點'), 'signal', nearest(db.signals, lat, lng, 5, 30000), db.signals.length ? t('30 公里內沒有標示的可通訊點。') : t('這一版還沒有可通訊點。出發前請先到{link}下載。', { link: `<a href="https://data.gov.tw/dataset/106640" target="_blank" rel="noopener">${t('林業保育署的開放資料')}</a>` }), store.get().scenario === 'mountain');
  const order = { war: [air, shelters], quake: [shelters], mountain: [signals, shelters], river: [shelters, signals], coast: [shelters] }[store.get().scenario];
  const id = renderId;
  for (const f of order) await f();
  if (id === renderId && numbered) {
    view.setNear(numbered.kind, numbered.rows);
    if (frameNext && here?.lat === lat) { frameNext = false; view.frame([lat, lng], numbered.rows.slice(0, 3)); }
  }
  return `<h2>${t('{place}附近', { place: townHtml(lat, lng) || t('選的位置') })}</h2>${quake ? `<p class="warn">${t(QUAKE)}</p>` : ''}${store.get().scenario === 'mountain' ? far() : ''}${lists.join('')}${store.get().scenario === 'mountain' ? '' : far()}`;
}

const kitHtml = () => `<h3>${t('求救和認方向')}</h3><div class="row"><button class="btn" type="button" data-kit="lamp">${t('求救信號燈')}</button><button class="btn" type="button" data-kit="compass">${t('指南針')}</button></div>`;
function report() {
  const calls = `<div class="row"><a class="btn sos" href="tel:119">${t('打 119')}</a><a class="btn" href="tel:118">${t('海上 118')}</a><a class="btn" href="tel:112">112</a></div>${en() ? english.callsHtml() : '<p class="quiet">先打 119，海邊和海上也可以打 118。119 打不通再打 112，按 9 轉消防、按 0 轉警察。完全沒有基地台訊號時，112 也打不出去。</p>'}`;
  if (!here) return askPlace(t('定位後會列出可以念給 119 的座標。')) + calls + (en() ? english.phrasesHtml() : '') + kitHtml();
  const grid = toTWD97(here.lat, here.lng), old = Date.now() - here.time > 6e5, gps = here.source === 'gps';
  const time = here.time.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return `<h2>${t('念給 119 聽')}</h2>
    <p class="big">${t('北緯')} ${here.lat.toFixed(5)}<br>${t('東經')} ${here.lng.toFixed(5)}</p>
    ${gps ? '' : `<p class="warn"><b>${t('這是你在地圖上選的位置，不是手機定位。')}</b></p>`}
    <p>${townHtml(here.lat, here.lng)}${gps ? t('，誤差約 {n} 公尺', { n: Math.round(here.accuracy) }) : ''}<br>${t('TWD97（{zone} 分帶）', { zone: grid.zone })}X ${grid.x}　Y ${grid.y}</p>
    <p class="${old ? 'warn' : 'quiet'}">${t('{time} 取得。', { time })}${t(old ? '已經超過 10 分鐘，請重新定位。' : '走動之後要重新定位。')}</p>
    ${en() ? english.showHtml(townName(here.lat, here.lng), here) : ''}
    <div class="row"><button class="btn main" type="button" data-do="copy">${t('複製')}</button><button class="btn" type="button" data-do="locate">${t('重新定位')}</button></div>${calls}
    ${en() ? english.phrasesHtml() : '<h3>接著說</h3><ul><li>步道名稱、里程，或路標上的文字</li><li>人數、傷勢，和有沒有失溫</li><li>手機剩多少電，下次什麼時候開機</li></ul>'}${kitHtml()}`;
}

/* ---------- 演練 ---------- */
let drillTry = 0;
let drillFrom = 'guide'; // 從哪個分頁開始的，結束後回到那裡
async function loadDrill() {
  // 網址加次數：有些瀏覽器會記住上一次載入失敗
  try { drill ??= await import(`../drill/drill.js${drillTry ? `?${drillTry}` : ''}`); } catch (e) { drillTry++; throw e; }
}
// 「演練」分頁：烽火台和今天該複習的。程式和題目第一次打開才下載
async function drillPanel() {
  if (!drill) panel.innerHTML = `<p>${t('正在載入演練。')}</p>`;
  try {
    await loadDrill();
    return `<div class="drill-tab">${await drill.overview({ scenarios: db.handbook.scenarios, version: db.handbook.version })}</div>`;
  } catch { return `<h2>${t('演練')}</h2><p>${t('演練還沒下載。連上網路再按一次「演練」，之後沒有網路也能練。')}</p>`; }
}
async function startDrill(b) {
  b.disabled = true;
  try {
    await loadDrill();
    drillFrom = tab === 'drill' ? 'drill' : 'guide';
    // 從分頁開始的，烽火台已經看過了，說明頁之後直接出題
    await drill.open({ begin: tab === 'drill' ? { only: b.dataset.only || null } : null, view, data, db, scenarios: db.handbook.scenarios, version: db.handbook.version, onExit: endDrill, openKit });
    try { history.pushState({ d: (history.state?.d ?? 0) + 1 }, ''); } catch { /* 同 remember */ } // 按返回鍵先結束演練
  } catch { notice(t('演練沒有載入。連上網路再試一次。')); } finally { b.disabled = false; }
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
  } catch { kitTry++; notice(t('工具沒有載入。連上網路再試一次。')); }
}
// 翻過幾張小卡，只決定指南針有哪些盤面
function practiced() { try { return JSON.parse(localStorage.getItem('survival-drill.v1'))?.cards?.length ?? 0; } catch { return 0; } }
/* ---------- 操作教學 ---------- */
// 網站載入完之前就已經在按的人，不再跳出教學蓋住他
let touched = false;
for (const x of ['pointerdown', 'keydown']) addEventListener(x, () => { touched = true; }, { once: true, capture: true });
const foreign = () => !en() && !(navigator.languages ?? [navigator.language]).some((x) => /^zh/i.test(x));
const toEnglish = ['English', () => switchLang('en')];
// 手機沒有設中文的人，第一次打開先告訴他有英文版。不直接換，免得把手機設成英文的台灣人帶走
const offerEnglish = () => { if (foreign()) notice('This map is also in English.', false, toEnglish); };
function openTour(first = false) {
  picking = null; notice('');
  $('#results').hidden = true; $('#layer-box').hidden = true; $('#layers').setAttribute('aria-expanded', 'false');
  if (snapTo !== 'half') snap('half'); // 面板拉滿時，119 和定位鍵是收起來的
  let pushed = false;
  tour.open({
    lang: () => switchLang(en() ? 'zh' : 'en'),
    close: (reason, byBack) => {
      // 打 119 時不退回上一頁，多出來的那一筆留給「報位置」用，見 afterCall
      if (reason !== 'call' && pushed && !byBack) stepBack(1);
      if (reason === 'call') afterCall();
      else if (reason === 'urgent') { realEmergency(); notice(t('先在上面選你遇到的情況，或直接搜尋。')); } else if (first && reason !== 'use') { if (foreign()) offerEnglish(); else if (reason === 'skip') notice(t('要看操作教學，到「我的」。')); }
    },
  });
  try { history.pushState({ d: (history.state?.d ?? 0) + 1 }, ''); pushed = true; } catch { /* 同 remember */ }
}
// 撥號交給手機；同時把座標準備好，撥號時切回來就能念。
// 這時退回上一頁會把正在叫出的撥號畫面取消，所以「報位置」直接用現在的深度，按一次返回就回「做法」
function afterCall() { if (snapTo === 'low') snap('half'); show('report', Math.max(1, history.state?.d ?? 0)); locateIfAllowed(); }
function realEmergency() { urgent = true; snap('full'); show('guide'); panel.focus(); }
function endDrill(reason, target) {
  afterDrill.splice(0).forEach((ok) => ok());
  view.setMine(store.get().places);
  urgent = reason === 'real';
  if (reason === 'real') return realEmergency();
  if (reason === 'timeout') notice(t('離開超過 5 分鐘，已結束演練。現在是真實地圖。'));
  if (reason !== 'chapter') { show(reason === 'quit' ? drillFrom : 'guide'); return; }
  setScenario(target.scenario); snap('full'); show('guide').then(() => {
    const chapter = db.handbook.chapters.find((c) => c.title === target.chapter);
    const box = [...panel.querySelectorAll('details')].find((d) => d.querySelector('summary').textContent === chapter?.title);
    if (!box) return;
    box.open = true;
    ([...box.querySelectorAll('h3')].find((h) => h.textContent === target.section) || box).scrollIntoView();
  });
}

// 複製出來的永遠有中文，英文介面再附上英文
function reportText() {
  const grid = toTWD97(here.lat, here.lng);
  const text = `我在 ${townName(here.lat, here.lng)}，北緯 ${here.lat.toFixed(5)}、東經 ${here.lng.toFixed(5)}，TWD97（${grid.zone} 分帶）X ${grid.x} Y ${grid.y}${here.accuracy ? `，誤差約 ${Math.round(here.accuracy)} 公尺` : ''}，${here.time.toLocaleString('zh-TW', { hour12: false })} 取得。`;
  return en() ? `${text}\n${english.shareText(data.townAt(here.lat, here.lng), here)}` : text;
}

const PANELS = { guide, near, report, mine: mine.html, drill: drillPanel, detail: detailPanel, read: readPanel };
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
let reportDepth = 1;
const depth = (name) => (name === 'report' ? reportDepth : name === 'detail' ? (detail.back === 'guide' ? 1 : 2) : name === 'read' ? (reading.back === 'guide' ? 1 : 2) : name === 'guide' ? Number(opened) : 1);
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
  if (tour.active()) return tour.close('skip', true);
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

function show(name, at = 1) {
  moves++; reportDepth = at;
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
  else if (b.dataset.card) openCard(b.dataset.card);
  else if (b.dataset.do === 'chinese') openRead(reading.chapter, reading.section);
  else if (b.dataset.keep && tab === 'near') await mine.onClick(b);
  else if (b.dataset.do === 'meet') { mine.addPlace(detail.r[0], detail.r[1], describe(detail.kind, detail.r).name); b.disabled = true; }
  else if (b.dataset.do === 'copy') {
    try { await navigator.clipboard.writeText(reportText()); b.textContent = t('已複製'); } catch { notice(t('不能複製，請照著念。')); }
  } else if (b.dataset.do === 'tour') openTour();
  else if (tab === 'mine') await mine.onClick(b);
  else if (tab === 'drill' && drill.press(b)) await render();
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
  const coord = xy ? [{ title: t('這個座標'), sub: en() ? data.townText(data.townAt(...xy)) : townName(...xy), lat: xy[0], lng: xy[1] }] : [];
  // 英文介面打英文時，做法和地名都用英文找；打中文照樣找得到
  const latin = en() && !/[\u3400-\u9fff]/.test(text);
  const towns = (latin ? english.towns(text) : db.towns.filter((x) => (x.county + x.name).includes(q)).slice(0, 6)).map((x) => ({ title: en() ? data.townText(x) : x.county + x.name, sub: t('鄉鎮市區'), lat: x.center[0], lng: x.center[1], zoom: 13 }));
  const guide = xy ? { hits: [], absent: false, sure: false } : latin ? english.find(text, sectionAt) : findGuide(db.handbook, text, towns.length ? 2 : 4);
  const how = guide.hits.map((h) => { const x = en() && h.type === 'first' && db.english.first[h.title]; return x ? { type: 'card', card: `when:${h.title}`, title: x.title, sub: x.lines.map((l) => l.en ?? l.zh).join(' ') } : h; });
  // 防空避難點只找已經載入的縣市，名字開頭符合的排前面
  const air = q.length < 2 ? [] : [...db.air.values()].flat().filter((r) => !GENERIC.test(r[2]) && norm(r[2]).includes(q)).sort((a, b) => norm(a[2]).indexOf(q) - norm(b[2]).indexOf(q) || b[5] - a[5]).slice(0, 6);
  hits = [...coord, ...(latin ? [...how, ...towns] : [...towns, ...how]), ...air.map((r) => ({ title: r[2], sub: `${t('防空避難，')}${r[3]}`, lat: r[0], lng: r[1], zoom: 16, air: r }))];
  for (const r of db.shelters) { if (hits.length >= 24) break; if (norm(r[2] + r[3] + r[4]).includes(q)) hits.push({ title: r[2], sub: `${t('收容處所，')}${r[3]}${r[4]}`, lat: r[0], lng: r[1], zoom: 16, row: r }); }
  const lost = q.length > 1 ? db.noloc.filter((r) => norm(r[0] + r[1] + r[2]).includes(q)).slice(0, 5) : [];
  direct = latin ? !!coord.length || guide.sure || (!!towns.length && !how.length && !guide.known)
    : !!(coord.length || towns.length) || (!guide.absent && (guide.sure || !how.length));
  // 打的是避難點或收容所的名稱，手冊只是剛好有同樣的字：地點排前面，按送出就去那裡
  const spots = hits.filter((h) => h.air || h.row);
  if (!direct && !guide.absent && q.length > 2 && spots.length) { hits = [...spots, ...how]; direct = true; }
  if (q.length < 2) direct = false; // 一個字太含糊，讓人自己選
  // 手冊沒有的急症，或什麼都找不到：第一眼就要看到 119
  const none = !hits.length && !lost.length, said = esc(text.trim());
  const why = latin && !how.length ? (hits.length && !guide.known ? '' : t('還沒有「{q}」的英文做法。', { q: said })) : !guide.absent ? (none ? t('找不到。') : '') : how.length ? t('手冊沒有專門寫「{q}」，下面是最接近的。', { q: said }) : t('手冊沒有「{q}」的做法。', { q: said });
  const sos = why ? `<div class="none" tabindex="-1"><p>${why}${t('緊急時打 119。')}</p><a class="btn sos" href="tel:119">${t('打 119')}</a></div>` : '';
  box.innerHTML = sos + hits.map((h, i) => `<button type="button" data-hit="${i}" class="${h.type === 'first' || (h.card ?? '').startsWith('when:') ? 'act' : ''}">${mixed(h.title)}<small>${mixed(h.sub)}</small></button>`).join('')
    + lost.map((r) => `<p>${zh(r[0])}<br><small>${t('收容處所，')}${zh(r[1] + r[2])}${t('。官方座標有誤，請用地址找。')}</small></p>`).join('')
    + (none && !guide.absent || (latin && none) ? `<p><small>${t(db.air.size ? '避難點只找得到附近縣市的。' : '要找避難點的名稱，先定位或搜尋鄉鎮，再搜尋一次。')}</small></p>` : '')
    + (none && !en() && /^[a-z][a-z' -]+$/i.test(text.trim()) ? '<p lang="en"><button type="button" class="toen" data-lang="en">Search in English</button></p>' : '');
}
// 英文裡夾著中文地名或地址時，只把中文那幾段標成中文
const mixed = (text) => (en() ? String(text ?? '').split(/([\u3400-\u9fff][^A-Za-z]*)/).map((x, i) => (i % 2 ? zh(x) : esc(x))).join('') : esc(text));
/** 「章/節」在手冊的位置，沒有這一節就回傳 null */
function sectionAt(chapter, section) {
  const c = db.handbook.chapters.find((x) => x.title === chapter), i = c && section ? c.sections.findIndex((x) => x.title === section) : -1;
  return !c || (section && i < 0) ? null : [c.id, i];
}
function openCard(id) {
  const at = english.sectionOf(id);
  const [chapter, section] = (at && sectionAt(...at.split('/'))) || firstChapter(id.slice(5));
  return openRead(chapter, section, id);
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
    if (h.type === 'card') return openCard(h.card);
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
  $('#layer-box').innerHTML = `<legend>${t('地圖上的點位')}</legend>${Object.entries(view.KINDS).map(([k, v]) => `<label><input type="checkbox" id="l-${k}" data-layer="${k}" ${now[k] ? 'checked' : ''} ${k === 'signal' && !db.signals.length ? 'disabled' : ''}><i class="dot ${k}"></i>${t(v.label)}${k === 'signal' && !db.signals.length ? t('（還沒有）') : ''}</label>`).join('')}`;
}
function setScenario(key) {
  store.set({ scenario: key });
  document.querySelectorAll('#scenarios button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === key)));
  view.setLayers(LAYERS_BY_SCENARIO[key]);
  drawLayerBox(); drawLocate(); view.setNear();
  if (tab === 'detail') tab = detail.back;
  if (tab === 'guide' || tab === 'near') show(tab); else if (tab === 'drill') show('guide'); // 選情境就是要看真的做法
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
function drawScenarios() {
  $('#scenarios').innerHTML = Object.entries(db.handbook.scenarios).map(([k, v]) => `<button type="button" data-key="${k}" aria-pressed="${k === store.get().scenario}">${t(v.label)}</button>`).join('');
}
/* ---------- 語言 ---------- */
const TITLE = document.title;
let failed = null; // 資料沒載入時的說明，換語言要重寫
// 資料還沒載入、或載入失敗時也要能換，所以只動寫死在 HTML 裡的字
function applyLang() {
  setLang(store.get().lang);
  document.documentElement.lang = en() ? 'en' : 'zh-Hant';
  document.title = t(TITLE);
  document.querySelector('meta[name=description]').content = t('沒有網路也能開的台灣求生地圖：避難點、手冊做法、報位置和家人會合點。');
  applyStatic();
  document.querySelectorAll('#lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === (en() ? 'en' : 'zh'))));
}
function switchLang(next) {
  if (drill?.active() || kit?.active()) return;
  store.set({ lang: next === 'en' ? 'en' : undefined });
  showLang();
}
function showLang() {
  const before = en();
  applyLang(); failed?.(); tour.draw();
  if (before === en() || !db.handbook || !db.english) return;
  notice(''); picking = null;
  drawScenarios(); drawLayerBox(); drawLocate(); view.setMine(store.get().places); view.relabel();
  if (!$('#results').hidden) search($('#q').value);
  // 正在看的手冊段落有另一個語言的版本就換過去
  if (tab === 'read' && en() && !reading.card) { const c = db.handbook.chapters.find((x) => x.id === reading.chapter); reading.card = english.forSection(c.title, c.sections[reading.section]?.title); }
  panel.scrollTop = 0;
  if (document.querySelector('#card').open) $('#card').close();
  render('reset');
}
async function start() {
  const visit = tour.visit(), s = store.load(); // visit 要在第一次寫入設定之前問
  applySize(); applyLang();
  $('#lang').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) switchLang(b.dataset.lang); });
  try { await data.loadCore(); } catch (e) {
    failed = () => { panel.innerHTML = `<h2>${t('資料沒有載入')}</h2><p>${esc(e.message)}${t('。請確認網路後重新整理。緊急時直接打 119。')}</p>`; };
    failed();
    return;
  }
  if (!db.handbook.scenarios[s.scenario]) store.set({ scenario: 'war' });
  drawScenarios();
  view.init($('#map'), { onPick: openPoint, onNotice: (t) => { if (t) notice(t); }, onTap: tapMap });
  mine.init({ notice, townName, townHtml, getHere: () => here, pickPlace, showPlaces: () => view.setMine(store.get().places), redraw: (mode) => (tab === 'mine' ? render(mode) : undefined) });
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
    if (step) { const next = all[(all.indexOf(document.activeElement) + step + all.length) % all.length]; next.focus(); show(next.id.slice(2)); }
  });
  panel.addEventListener('click', onPanelClick);
  // 打開章節就把面板拉高，不用在半個畫面裡捲
  panel.addEventListener('toggle', (e) => {
    if (tab !== 'guide' || !e.target.matches('details')) return;
    opened = !!panel.querySelector('details[open]');
    if (e.target.open) moves++;
    if (e.target.open && snapTo !== 'full') { snap('full'); e.target.scrollIntoView(); }
    remember();
  }, true);
  addEventListener('popstate', onBack);
  panel.addEventListener('input', (e) => { if (tab === 'mine') mine.onInput(e.target); });
  panel.addEventListener('change', (e) => { if (tab === 'mine') mine.onChange(e.target); });
  addEventListener('storage', (e) => {
    if (e.key && !e.key.startsWith(store.PREFIX)) return;
    store.load(); if (!drill?.active()) view.setMine(store.get().places); applySize(); if (!drill?.active() && !kit?.active()) showLang(); // 另一個分頁改過約定
    if (tab === 'mine') render(document.activeElement.matches('input, textarea') ? undefined : 'reset');
  });
  $('#locate').addEventListener('click', () => locate());
  $('#sos').addEventListener('click', () => setTimeout(afterCall));
  $('#layers').addEventListener('click', () => { const box = $('#layer-box'); box.hidden = !box.hidden; $('#layers').setAttribute('aria-expanded', String(!box.hidden)); });
  $('#layer-box').addEventListener('change', (e) => setLayer(e.target.dataset.layer, e.target.checked));
  $('#q').addEventListener('input', (e) => search(e.target.value));
  $('#search').addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  $('#results').addEventListener('click', (e) => { if (e.target.closest('[data-lang]')) return switchLang('en'); const b = e.target.closest('[data-hit]'); if (b) choose(Number(b.dataset.hit)); });
  addEventListener('resize', () => { snap(snapTo); tour.place(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', view.recolor);
  if (store.broken()) notice(t('之前存的約定讀不出來，原始內容還留著。請到「我的」看。'), true);
  else if (visit === 'show' && !touched) try { openTour(true); } catch { /* 教學打不開，地圖照樣要能用 */ }
  else if (visit !== 'no') notice(t('第一次用這張地圖？'), false, ...(foreign() ? [toEnglish] : []), [t('看操作教學'), openTour]);
  else offerEnglish();
  document.documentElement.dataset.ready = '1';
}

function worker() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) notice(t('地圖有新版本，下次打開就會更新。')); else if (tab === 'mine') render(); });
  navigator.serviceWorker.register('sw.js').catch(() => { /* 試用畫面不允許離線，其他功能照常 */ });
}

start().then(worker);
