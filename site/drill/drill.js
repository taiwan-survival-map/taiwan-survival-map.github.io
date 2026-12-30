// 演練模式：坐著練第一個動作。第一次按「演練」才載入，不定位、沒有聲音和撥號連結。
// 玩到哪一題只放在記憶體，所以重新整理或關掉重開，一定回到真實地圖。練習進度的規則在 progress.js。
import { distance, esc, formatDistance, nearest, norm } from '../js/util.js';
import { LEVELS, ROUNDS, answer as grade, canStore, empty, forget, isDue, level, makeRound, nextVisit, normalize, read, shuffle, today, write } from './progress.js';

const AWAY = 5 * 60 * 1000;
const PER_MINUTE = 5000 / 60 / 1.3; // 平路時速 5 公里，路線比直線長 1.3 倍（假設值，還沒實測）
const RESULT = { right: '✓ 對', partial: '△ 少一步', harm: '✕ 會出事' };
export const minutes = (m) => Math.ceil(m / PER_MINUTE);

let api, root, body, stage, bank, scenario, round, at, picks, options, spot, hiddenAt, title;
let save = empty(), keep = null, now, before, rested, card; // keep：null 還沒問、true 記住、false 不記
export const active = () => !!root;

async function load() {
  const res = await fetch('drill/bank.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`題目讀取失敗（${res.status}）`);
  bank = await res.json();
  await style();
}
export async function open(given) {
  if (root) return;
  api = given;
  await load();
  root = document.createElement('section');
  root.id = 'drill';
  root.setAttribute('aria-label', '演練');
  root.lang = 'zh-Hant'; // 題目只有中文；英文介面只換最上面一排，看不懂中文的人也離得開
  const words = api.words ?? { on: '演練中', quit: '離開', real: '真的出事' };
  root.innerHTML = `<div id="drill-bar"${api.words ? ' lang="en"' : ''}><b>${words.on}</b><button type="button" data-act="quit">${words.quit}</button><button type="button" class="sos" data-act="real">${words.real}</button></div><div id="drill-body" tabindex="-1"></div>`;
  body = root.querySelector('#drill-body');
  root.addEventListener('click', onClick);
  root.addEventListener('input', (e) => { if (e.target.id === 'drill-q') towns(e.target.value); });
  root.addEventListener('submit', (e) => e.preventDefault());
  document.body.append(root);
  document.body.classList.add('drilling');
  stage = api.view.stage();
  title = document.title;
  refreshSave();
  document.title = `${api.words ? 'DRILL ' : ''}演練｜${title}`;
  document.addEventListener('visibilitychange', onHide);
  addEventListener('pageshow', onShow);
  intro();
}

// 每次都先重讀：另一個分頁可能剛玩過，或已經按了「全部清除」
function refreshSave() {
  now = today();
  const kept = read(now);
  if (kept) { save = kept; keep = true; } else if (keep) { save = empty(); keep = null; } else save = normalize(save, now);
}
// 題目收起來的那幾座，進度留著不動，但不算進「該練的」
const live = () => ({ ...save, skills: Object.fromEntries(Object.entries(save.skills).filter(([id]) => bank.skills.some((s) => s.id === id))) });
const store = () => { if (keep && !write(save)) keep = null; };

// 樣式沒載入就沒有「演練」字樣，這時不能開始
function style() {
  if (document.querySelector('#drill-css')) return Promise.resolve();
  return new Promise((ok, fail) => {
    const link = Object.assign(document.createElement('link'), { id: 'drill-css', rel: 'stylesheet', href: 'drill/drill.css' });
    link.onload = ok;
    link.onerror = () => { link.remove(); fail(new Error('演練畫面沒有載入')); };
    document.head.append(link);
  });
}

function onHide() {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt >= AWAY) exit('timeout');
}
const onShow = (e) => { if (e.persisted) exit('timeout'); };

export function exit(reason, target) {
  if (!root) return;
  document.removeEventListener('visibilitychange', onHide);
  removeEventListener('pageshow', onShow);
  stage.end();
  root.remove();
  document.body.classList.remove('drilling');
  document.title = title;
  root = body = stage = round = spot = hiddenAt = null;
  api.onExit(reason, target);
}

function draw(html, { map = false } = {}) {
  root.classList.toggle('map', map);
  body.innerHTML = html;
  body.scrollTop = 0;
  const h = body.querySelector('h2');
  h.tabIndex = -1;
  h.focus({ preventScroll: true });
}

/* ---------- 開始前 ---------- */
// 題目和手冊版本不同、或還在核對，就不出題
const blocked = () => (bank.closed || bank.handbook !== api.version || !bank.skills ? `<h2>${bank.closed ? '題目核對中' : '題目要更新'}</h2><p>${bank.closed ? '手冊剛更新，題目還在對照新的寫法。對完之前先不出題，免得練到舊的做法。' : '這支手機裡的題目和手冊版本不同，先不出題，免得練到舊的做法。連上網路，關掉地圖再開一次就會更新。'}</p>` : '');
function intro() {
  const why = blocked();
  if (why) {
    return draw(`${why}
      <div class="row"><button class="btn main" type="button" data-act="quit">回到真實地圖</button></div>`);
  }
  draw(`<h2>這是演練，不是真的</h2>
    <p class="lead">一輪最多三題，約兩分鐘。練的是出事時的第一個動作。</p>
    <ul class="rules"><li><b>坐著玩。</b>不要在溪邊、海邊、山路上或開車時玩。</li>
    <li><b>聽到真的警報，</b>馬上放下手機去避難。</li>
    <li><b>要看真實資訊，</b>隨時按右上角「真的出事」。</li></ul>
    <p class="quiet">沒有計時，不會用到你的定位。要不要記住進度，玩完一輪再問你。</p>
    <div class="dock"><button class="btn main" type="button" data-act="safe">我坐著，現在安全</button></div>`);
}

/* ---------- 烽火台 ---------- */
const LAND = 'M134.6,129.1 127.5,153.1 129,153.8 125.2,155.9 119.3,168.4 114.3,172.8 113.5,178.8 104.7,185 101.1,192.7 95.8,208.5 96.3,228.3 92.6,233.5 94.2,237.3 87.8,233.3 85.4,236.1 82.8,228.8 84.7,223.4 79.8,209.2 75.5,204.5 60.7,194.2 59.5,195.4 58,193.4 60.1,194.5 56,188.4 56.3,182.7 51.9,175 50.5,165.3 41.7,157.7 48.2,136.1 50.2,135.5 48.3,131.5 50.6,128.8 47.5,128.5 49.4,126 48.6,119 47.2,119.1 50.6,107.3 81.6,61.1 84.7,53.1 93.5,46.2 97.1,35.9 104.3,24.5 117.5,17.5 126.6,16 130.8,8.7 138.6,5.5 143.9,11.8 146.3,11.1 146.8,14.7 152.9,15.7 153.9,17.6 160.4,17.1 160.8,23.5 165.5,25.1 158.1,30.2 154.2,36.7 155.1,49.4 157.9,53.2 157,57.9 154.9,59.2 156.4,61.3 152.6,64.5 150.8,73.2 144,80.9 144,84.9 141.2,88 143,93.5 140.5,96.8ZM131.5,184.7 134.4,184.4 134.1,187.4ZM134,224.7 138.1,224.9 139.6,230.4 134.3,227.4ZM62.6,206.9 64.3,207.2 62.2,208.5ZM45.1,126.6 43.9,129.6 40.6,130.6 41.2,132.6 40,130.1ZM34.8,-54.2 36,-52.8 37.8,-53.6 35.3,-51.7ZM37.9,-55.5 41,-57.8 40.7,-56.9ZM15.4,122.4 13.3,117.1 11.3,119.1 9.9,119.4 9.8,123.8 6.7,124 9,122.8 9.6,117.6 11.1,118.7 13.9,116.1 16.5,122.7 18.4,120.8 20.9,124.5 17.8,124.1 15.5,127.7 13.3,127.7 13.3,126.7 12.3,126.6 11.4,125 14.7,126.4 15.1,125 12.3,123.9ZM8.4,135.2 9.8,136.8 9.6,138.3 7.9,138ZM3.1,147.6 5.2,148.7 3.5,149.1Z';
const SPOTS = { 'war-alarm': [134, 24], 'war-gas': [82, 84], 'mountain-lost': [122, 66], 'mountain-sick': [101, 128], 'river-rise': [147, 48], 'river-stuck': [84, 168], 'coast-tsunami': [137, 106], 'coast-rip': [91, 229], 'quake-indoor': [60, 142], 'quake-bed': [114, 160], 'quake-after': [111, 95] };
const FLAME = 'M0,-13C5,-7 7,-4 7,0A7,7 0 0 1 -7,0C-7,-3 -5,-4 -4,-7C-2,-5 -1,-6 0,-13Z';
function tower(s, fresh) {
  const p = save.skills[s.id], n = level(p), [x, y] = SPOTS[s.id] ?? [20, 20];
  return `<g transform="translate(${x} ${y}) scale(1.45)" class="tower l${n}${isDue(p, now) ? ' due' : ''}${fresh ? ' fresh' : ''}"><path class="base" d="M-5,10L-3.5,3H3.5L5,10Z"/>${n ? `<circle class="glow" r="${8 + n * 3}" cy="-2"/><g transform="translate(0 2) scale(${0.62 + n * 0.14})"><path class="flame" d="${FLAME}"/></g>` : '<circle class="cold" r="3" cy="0"/>'}</g>`;
}
const island = (fresh = []) => `<svg class="island" viewBox="6 6 152 236" aria-hidden="true"><path class="land" d="${LAND}"/>${bank.skills.map((s) => tower(s, fresh.includes(s.id))).join('')}</svg>`;
const state = (s) => { const p = save.skills[s.id]; return `${LEVELS[level(p)]}${isDue(p, now) ? '，該添柴火' : ''}`; };
// 清單照情境排，同一個情境的放在一起
const sorted = () => { const keys = Object.keys(api.scenarios), at = (s) => keys.indexOf(s.id.split('-')[0]); return [...bank.skills].sort((a, b) => at(a) - at(b)); };
const board = (fresh, list = null) => `<div class="board${list ? ' short' : ''}">${island(fresh)}<ul>${(list ?? sorted()).map((s) => { const n = level(save.skills[s.id]); return `<li class="${n ? 'lit' : ''}${isDue(save.skills[s.id], now) ? ' due' : ''}"><b>${esc(s.name)}</b><span class="bars" aria-hidden="true">${[1, 2, 3, 4].map((k) => `<i class="${k <= n ? 'on' : ''}"></i>`).join('')}</span><small>${state(s)}</small></li>`; }).join('')}</ul></div>`;
const tired = () => save.day === now && save.rounds >= ROUNDS;

// 今天沒有該練的：說下次哪天回來
function resting() {
  const v = nextVisit(live(), now);
  return v && bank.skills.every((s) => save.skills[s.id]) ? `今天不用練，${v.days === 1 ? '明天' : `${v.days} 天後`}再來。` : '';
}

// 烽火台首頁。「演練」分頁和演練畫面共用同一份內容，只差按鈕由誰處理
function menu(inTab) {
  const count = makeRound(bank, save, now).length, due = bank.skills.filter((s) => isDue(save.skills[s.id], now));
  const lit = bank.skills.filter((s) => level(save.skills[s.id])).length, more = due.length > 3 ? `等 ${due.length} 座` : '';
  const start = `<button class="btn main" type="button" ${inTab ? 'data-do="drill" data-only=""' : 'data-act="go"'}>${due.length ? '去添柴火' : '開始一輪'}（${count} 題）</button>`;
  const only = (k) => (inTab ? `data-do="drill" data-only="${k}"` : `data-scenario="${k}"`);
  return `<h2>${inTab ? '演練：' : ''}點亮烽火台</h2>
    <p class="lead">${!lit && !due.length ? '一座代表一個救命動作。答對就點亮，隔幾天換個情境再考。' : `亮了 ${lit} 座，共 ${bank.skills.length} 座。${due.length ? `<b>今天有 ${due.length} 座該添柴火：</b>${due.slice(0, 3).map((s) => esc(s.name)).join('、')}${more}。` : resting()}`}</p>
    ${bank.paused ? `<p class="quiet"${inTab ? '' : ' id="paused"'}>${bank.paused.map(esc).join('、')}的題目正在修正，先收起來，改好再放回來。</p>` : ''}
    ${inTab ? '<p class="quiet">這裡是練習，一輪最多三題，約兩分鐘。真的出事，看「做法」或打 119。</p>' : ''}
    ${board()}
    <div class="only"><span>只練一種</span><div role="group" aria-label="只練一種">${Object.entries(api.scenarios).filter(([k]) => bank.homework[k]).map(([k, v]) => `<button type="button" ${only(k)}>${esc(v.label)}</button>`).join('')}</div></div>
    ${save.cards.length ? `<details><summary>求生小卡，翻過 ${save.cards.length} 張，共 ${bank.cards.length} 張</summary><ul class="deck">${bank.cards.filter((c) => save.cards.includes(c.id)).map((c) => `<li>${esc(c.question)}<b>${esc(c.answer.quote)}</b></li>`).join('')}</ul></details>` : ''}
    ${gear(inTab)}
    ${Object.keys(save.skills).length ? `<details><summary>練習進度${keep ? '存在這支手機' : '沒有存下來'}</summary><p class="quiet">${keep ? '只記每座練到哪裡、下次日期、上次的題號和翻過的小卡。不含位置和你選的答案，也不會送出手機。' : '重新整理或關掉網頁，進度就會不見。'}</p><div class="row">${keep ? '<button class="btn" type="button" data-act="forget">清掉進度</button>' : '<button class="btn" type="button" data-act="keep">記住進度</button>'}</div></details>` : ''}
    <div class="dock">${tired() ? '<p>今天練夠了，再玩不會加進度。</p>' : ''}${start}</div>`;
}
function home() {
  refreshSave();
  stage.show();
  draw(menu(false));
}
// 給主地圖的「演練」分頁：不進演練畫面，只看進度
export async function overview(given) {
  api = given;
  if (!bank || blocked()) await load();
  refreshSave();
  return blocked() || menu(true);
}
// 分頁上的「記住進度」「清掉進度」。回傳要不要重畫
export function press(b) {
  if (b.dataset.act === 'keep') { refreshSave(); keep = write(save); return true; }
  return b.dataset.act === 'forget' && wipe(b);
}
// 按兩次才清
function wipe(b) {
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '再按一次就清掉，不能復原'; return false; }
  forget(); save = empty(); keep = false;
  return true;
}
// 翻卡和對錯無關，所以人人都拿得到。只換指南針的樣子，工具本身一開始就能用
const DIALS = [[3, '木盤'], [6, '銅盤'], [12, '烽火盤']];
const gear = (inTab) => { const n = save.cards.length, next = DIALS.find(([k]) => n < k); return `<details><summary>道具：指南針盤面，有 ${DIALS.filter(([k]) => n >= k).length + 1} 種</summary><p>${next ? `再翻 ${next[0] - n} 張小卡，就多一種「${next[1]}」。` : '三種特別的盤面都有了。'}求救信號燈、指南針和雷雨計時平時就能用，在「報位置」和手冊「打雷」那一節。</p><div class="row"><button class="btn" type="button" ${inTab ? 'data-kit="compass"' : 'data-act="compass"'}>用指南針找北方</button></div></details>`; };
function prepare(only) {
  scenario = only;
  refreshSave();
  before = Object.fromEntries(bank.skills.map((s) => [s.id, level(save.skills[s.id])]));
  rested = tired();
  round = makeRound(bank, save, now, scenario);
  at = 0; picks = []; spot = null; card = null;
  // 只有自己選「戰時」又輪到看地圖的那題，才問要用哪裡的地圖
  if (scenario && round.some((r) => r.d.map)) place(); else question();
}
function place() {
  stage.show();
  draw(`<h2>演練要用哪裡的地圖？</h2><p>在地圖上點一下，或輸入鄉鎮。</p>
    <form><label><span>鄉鎮市區</span><input id="drill-q" type="search" autocomplete="off" placeholder="例如：西屯區"></label></form>
    <div class="choices" id="drill-towns" role="status"></div>
    <div class="row"><button class="btn" type="button" data-act="nomap">不選地點，直接開始</button></div>
    <p class="quiet">選的地點不會存下來。看線上底圖時，國土測繪中心會知道你在看哪一帶。</p>`, { map: true });
}
function towns(text) {
  const q = norm(text.trim());
  const hits = q ? api.db.towns.filter((t) => (t.county + t.name).includes(q)).slice(0, 6) : [];
  body.querySelector('#drill-towns').innerHTML = hits.map((t) => `<button type="button" data-lat="${t.center[0]}" data-lng="${t.center[1]}">${esc(t.county + t.name)}</button>`).join('') || (q ? '<p>找不到這個鄉鎮。</p>' : '');
}
export function tap(lat, lng) { if (root && body.querySelector('#drill-q')) begin([lat, lng]); }

// 找真實地圖上的 A 點。沒資料、附近沒有點，就改用不看地圖的說法，不擋人練習。
async function findSpot([lat, lng], need) {
  const pad = need.max_m / 100000 + 0.005;
  const got = await Promise.allSettled(api.data.countiesNear(lat - pad, lng - pad, lat + pad, lng + pad).map((c) => api.data.loadCounty(c.code)));
  const rows = got.flatMap((g) => (g.status === 'fulfilled' ? g.value : [])).filter((r) => r[6] !== 1 && r[8] !== 1);
  const [hit] = nearest(rows.filter((r) => distance(lat, lng, r[0], r[1]) >= need.min_m), lat, lng, 1, need.max_m);
  return hit ? { lat, lng, d: hit.d, to: hit.r } : null;
}

let busy = false;
async function begin(where) {
  if (busy) return;
  const need = round.find((r) => r.d.map)?.d.map, mine = root;
  if (where && need) {
    busy = true;
    body.querySelector('#drill-towns').innerHTML = '<p>正在找附近的避難點…</p>';
    try { spot = await findSpot(where, need); } finally { busy = false; }
    if (root !== mine) return; // 找到一半就離開了
    spot ??= { none: true };
  }
  question();
}

/* ---------- 題目 ---------- */
const fill = (text) => text.replace('{距離}', () => formatDistance(spot.d)).replace('{分鐘}', () => minutes(spot.d));
const steps = () => `<div class="steps" aria-hidden="true">${round.map((_, i) => `<i class="${i < at ? 'done' : i === at ? 'now' : ''}"></i>`).join('')}</div>`;
function question() {
  const { d } = round[at], map = !!d.map && !!spot?.to;
  options = shuffle(d.options, Math.random).map((o) => ({ ...o,
    text: map ? fill(o.text) : o.text_plain || o.text, breaks: map ? fill(o.breaks) : o.breaks_plain || o.breaks }));
  stage.show(map ? spot : null);
  draw(`${steps()}<h2 class="tag">演練第 ${at + 1} 題，共 ${round.length} 題</h2><p class="setup">${esc(d.setup)}</p>
    ${d.map && spot?.none ? '<p class="quiet">這一帶找不到合適的避難點，或資料還沒下載，這題不看地圖。</p>' : ''}
    <div class="dock think"><p>${d.kind === 'discuss' ? '你會怎麼做？先自己想一下。' : '先別看選項。你的第一個動作是什麼？'}</p><button class="btn main" type="button" data-act="think">想好了，看選項</button></div>`, { map });
}
function reveal() {
  const { d } = round[at], map = !!d.map && !!spot?.to, box = body.querySelector('.think');
  box.className = 'pick';
  box.innerHTML = `<p tabindex="-1">${d.kind === 'discuss' ? '這題官方說法不同，沒有對錯。' : '哪個最接近你想的？'}</p>
    <div class="choices">${options.map((o, i) => `<button type="button" data-option="${i}">${esc(o.text)}</button>`).join('')}</div>
    ${map ? '<p class="quiet">黑點是假設你在的地方。距離是直線，時間是估計，實際路線可能更久，避難點也不一定有開。</p>' : ''}`;
  box.querySelector('p').focus({ preventScroll: true });
  box.scrollIntoView({ block: 'nearest' });
}
const where = (r) => `${r.chapter}${r.section ? ` > ${r.section}` : ''}`;
const sources = (d) => `<h3>官方來源</h3><ul>${d.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join('')}</ul>`;
const ifThen = (s) => `<div class="ifthen"><p><span>如果</span>${esc(s.if)}</p><p><span>就</span><b>${esc(s.then.quote)}</b></p><small>手冊「${esc(where(s.then))}」原句</small></div>`;

function choose(i) {
  const { d, skill } = round[at], picked = options[i], right = picked.result === 'right';
  picks.push({ d, skill, picked });
  if (skill && !rested) { refreshSave(); save.skills[skill.id] = grade(save.skills[skill.id], skill, d.id, right, now); store(); }
  const last = at + 1 === round.length, next = `<div class="dock"><button class="btn main" type="button" data-act="next">${skill ? '在心裡做過一次了，' : ''}${last ? '看結果' : '下一題'}</button></div>`;
  if (d.kind === 'discuss') {
    return draw(`${steps()}<h2>演練第 ${at + 1} 題：沒有標準答案</h2><p>你選的是「${esc(picked.text)}」。</p>
      <h3>各方怎麼說</h3>${d.conflict.map((c) => `<p>${esc(c)}</p>`).join('')}
      <h3>沒有分歧的部分</h3><ul>${d.agree.map((r) => `<li>${esc(r.quote)}</li>`).join('')}</ul>
      <p><b>${d.scenario === 'quake' ? '搖晃時來不及問人，先記住手冊選的寫法。' : '現場照 119 執勤員說的做。'}</b></p>${d.hands_on ? '<p class="note">這要動手練，光看手機學不會。請找急救課實際綁一次。</p>' : ''}${sources(d)}${next}`);
  }
  const rest = options.filter((o) => o !== picked && o.result !== 'right');
  const line = (o) => `<li><strong>${RESULT[o.result]}</strong>${esc(o.text)}<p>${esc(o.breaks)}</p><p class="quiet">手冊「${esc(where(o.ref))}」：「${esc(o.ref.quote)}」${o.ref.cited ? '' : '（手冊整理，沒有單獨來源）'}</p></li>`;
  draw(`${steps()}<h2 class="verdict ${picked.result}"><i aria-hidden="true">${RESULT[picked.result][0]}</i><span>演練第 ${at + 1} 題：${RESULT[picked.result].slice(2)}</span></h2>
    ${right ? '' : `<div class="picked ${picked.result}"><small>你選的</small><b>${esc(picked.text)}</b><p>${esc(picked.breaks)}</p></div>`}
    <h3>${right ? '記住這一句' : '要做的是'}</h3>${ifThen(skill)}
    <p class="lead">閉上眼睛，想像自己正在做一次。</p>
    <details><summary>其他選項為什麼不行、官方來源</summary><ul class="why">${[...(right ? [] : [picked]), ...rest].map(line).join('')}</ul>${sources(d)}<p class="quiet">為什麼不行，是編寫的說明，不是官方原文。</p></details>${next}`);
}

/* ---------- 一輪結束 ---------- */
function finish() {
  stage.show();
  if (!rested) {
    refreshSave();
    save.rounds = (save.day === now ? save.rounds : 0) + 1; save.day = now;
    card = shuffle(bank.cards.filter((c) => !save.cards.includes(c.id)), Math.random)[0] ?? null;
    if (card) save.cards.push(card.id);
    store();
  }
  if (!card) return end();
  draw(`<h2>送你一張求生小卡</h2><p class="lead">先猜，再翻開。</p>
    <button type="button" class="card" data-act="flip"><span class="front"><small>猜猜看</small><b>${esc(card.question)}</b><em>按一下翻開</em></span></button>`);
}
function flip() {
  const box = body.querySelector('.card'), div = document.createElement('div');
  div.className = 'card open'; div.tabIndex = -1;
  div.innerHTML = `<span class="front"><small>${esc(card.question)}</small><b>${esc(card.answer.quote)}</b><em>手冊「${esc(where(card.answer))}」原句</em></span>`;
  box.replaceWith(div); div.focus({ preventScroll: true });
  div.insertAdjacentHTML('afterend', '<div class="dock"><button class="btn main" type="button" data-act="result">看烽火台</button></div>');
}
function end() {
  const scored = picks.filter((p) => p.skill), right = scored.filter((p) => p.picked.result === 'right').length;
  const worst = scored.find((p) => p.picked.result === 'harm') || scored.find((p) => p.picked.result === 'partial');
  const learn = worst || scored[0], ref = learn.skill.then, up = bank.skills.filter((s) => level(save.skills[s.id]) > before[s.id]);
  const visit = nextVisit(live(), now), done = tired();
  const won = card && DIALS.find(([k]) => k === save.cards.length);
  const back = visit && visit.days > 0 ? `${visit.days === 1 ? '明天' : `${visit.days} 天後`}有 ${visit.n} 座要添柴火。` : '';
  draw(`<h2>演練結束：計分的 ${scored.length} 題對了 ${right} 題</h2>
    <p class="lead">${rested ? '今天已經練夠了，這一輪沒有加進度。' : up.length ? `<b>${up.map((s) => esc(s.name)).join('、')}</b>變亮了。` : '烽火台沒有變化，答錯的明天再考一次。'}${back}${won ? `<br><b>指南針多了「${won[1]}」。</b>` : ''}</p>
    ${board(up.map((s) => s.id), scored.map((p) => p.skill))}
    <div id="ask">${keep === null && !rested && canStore() ? '<p><b>要記住進度嗎？</b>記住了，下次才知道該練哪一座。只存在這支手機，不含位置和你選的答案。</p><div class="row"><button class="btn" type="button" data-act="keep">記住</button><button class="btn" type="button" data-act="nokeep">不要</button></div>' : ''}</div>
    ${worst ? `<h3>最危險的一步</h3><div class="picked ${worst.picked.result}"><b>${esc(worst.picked.text)}</b><p>${esc(worst.picked.breaks)}</p></div>${ifThen(worst.skill)}` : ''}
    <h3>平時功課</h3><p>${esc(bank.homework[scenario ?? learn.d.scenario])}</p>
    <p><button class="link" type="button" data-act="chapter">離開演練，看手冊「${esc(where(ref))}」</button></p>
    <div class="dock two">${done ? '<p><b>今天夠了。</b>隔幾天再練，比一次練很多更記得住。</p>' : ''}<button class="btn${done ? '' : ' main'}" type="button" data-act="again">${done ? '回烽火台' : '再練一輪'}</button><button class="btn${done ? ' main' : ''}" type="button" data-act="quit">${done ? '收工' : '回到真實地圖'}</button></div>`);
  body.dataset.target = JSON.stringify({ scenario: learn.d.scenario, chapter: ref.chapter, section: ref.section });
}
function setKeep(yes) {
  if (yes) { refreshSave(); keep = write(save); } else keep = false;
  const box = body.querySelector('#ask');
  if (!box) return home();
  box.innerHTML = `<p tabindex="-1">${yes ? (keep ? '✓ 記住了。想清掉時，在烽火台那一頁按「清掉進度」。' : '這個瀏覽器存不了，關掉網頁後進度會不見。') : '好，不記。關掉網頁後進度會不見，還是可以一直玩。'}</p>`;
  box.firstChild.focus({ preventScroll: true });
}

function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.scenario) prepare(b.dataset.scenario);
  else if (b.dataset.lat) begin([Number(b.dataset.lat), Number(b.dataset.lng)]);
  else if (b.dataset.option) choose(Number(b.dataset.option));
  else ({ quit: () => exit('quit'), real: () => exit('real'), safe: () => (api.begin ? prepare(api.begin.only) : home()), again: home, go: () => prepare(null), nomap: () => begin(), think: reveal,
    next: () => { at++; if (at < round.length) question(); else finish(); }, flip, result: end, compass: () => api.openKit('compass', { cards: save.cards.length, practice: true }),
    keep: () => setKeep(true), nokeep: () => setKeep(false),
    forget: () => { if (wipe(b)) home(); },
    chapter: () => exit('chapter', JSON.parse(body.dataset.target)) })[b.dataset.act]?.();
}
