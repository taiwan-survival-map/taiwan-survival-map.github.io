// 演練模式：坐著練第一個動作。第一次按「演練」才載入，不存紀錄、不定位、沒有聲音和撥號連結。
// 狀態只放在記憶體，所以重新整理或關掉重開，一定回到真實地圖。
import { distance, esc, formatDistance, nearest, norm } from '../js/util.js';

const AWAY = 5 * 60 * 1000;
const PER_MINUTE = 5000 / 60 / 1.3; // 平路時速 5 公里，路線比直線長 1.3 倍（假設值，還沒實測）
const RESULT = { right: '✓ 對', partial: '△ 少一步', harm: '✕ 會出事' };
export const minutes = (m) => Math.ceil(m / PER_MINUTE);

const shuffle = (list, random) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
// 一輪三題：這個情境兩題計分，加一題討論；沒有討論題就用別的情境補。答案相反的配對題照順序一起出。
export function makeRound(drills, scenario, random = Math.random) {
  const own = drills.filter((d) => d.scenario === scenario), scored = own.filter((d) => d.kind === 'choose');
  const pair = scored.find((d) => d.pair);
  const two = pair ? [pair, scored.find((d) => d.id === pair.pair)] : shuffle(scored, random).slice(0, 2);
  const talk = shuffle(own.filter((d) => d.kind === 'discuss'), random).slice(0, 1);
  const rest = shuffle(drills.filter((d) => d.scenario !== scenario && d.kind === 'choose' && !d.pair), random);
  return [...two, ...talk, ...rest].slice(0, 3);
}

let api, root, body, stage, bank, scenario, round, at, picks, options, spot, hiddenAt, title;
export const active = () => !!root;

export async function open(given) {
  if (root) return;
  api = given;
  const res = await fetch('drill/bank.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`題目讀取失敗（${res.status}）`);
  bank = await res.json();
  await style();
  root = document.createElement('section');
  root.id = 'drill';
  root.setAttribute('aria-label', '演練');
  root.innerHTML = '<div id="drill-bar"><b>演練中</b><button type="button" data-act="quit">離開</button><button type="button" class="sos" data-act="real">真的出事</button></div><div id="drill-body" tabindex="-1"></div>';
  body = root.querySelector('#drill-body');
  root.addEventListener('click', onClick);
  root.addEventListener('input', (e) => { if (e.target.id === 'drill-q') towns(e.target.value); });
  root.addEventListener('submit', (e) => e.preventDefault());
  document.body.append(root);
  document.body.classList.add('drilling');
  stage = api.view.stage();
  title = document.title;
  document.title = `演練｜${title}`;
  document.addEventListener('visibilitychange', onHide);
  addEventListener('pageshow', onShow);
  intro();
}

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
function intro() {
  const wrong = bank.handbook !== api.version;
  if (bank.closed || wrong) {
    return draw(`<h2>${bank.closed ? '題目核對中' : '題目要更新'}</h2><p>${bank.closed ? '手冊剛更新，題目還在對照新的寫法。對完之前先不出題，免得練到舊的做法。' : '這支手機裡的題目和手冊版本不同，先不出題，免得練到舊的做法。連上網路，關掉地圖再開一次就會更新。'}</p>
      <div class="row"><button class="btn main" type="button" data-act="quit">回到真實地圖</button></div>`);
  }
  draw(`<h2>這是演練，不是真的</h2>
    <p>一輪三題，練習出事時的第一個動作。沒有計時，不會用到你的定位，也不留紀錄。</p>
    <ul><li>坐著再開始。不要在溪邊、海邊、山路上或開車時玩。</li>
    <li>聽到真的警報，馬上放下手機去避難。</li>
    <li>要看真實資訊，隨時按右上角的「真的出事」。</li></ul>
    <div class="row"><button class="btn main" type="button" data-act="safe">我坐著，現在安全</button></div>`);
}
function choose() {
  draw(`<h2>演練哪一種情境？</h2><div class="choices four">${Object.entries(api.scenarios).map(([k, v]) => `<button type="button" data-scenario="${k}">${esc(v.label)}</button>`).join('')}</div>`);
}
function place() {
  spot = null;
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
  round = makeRound(bank.drills, scenario);
  at = 0; picks = [];
  const need = round.find((d) => d.map)?.map, mine = root;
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
function question() {
  const d = round[at], map = !!d.map && !!spot?.to;
  options = shuffle(d.options, Math.random).map((o) => ({ ...o,
    text: map ? fill(o.text) : o.text_plain || o.text, breaks: map ? fill(o.breaks) : o.breaks_plain || o.breaks }));
  stage.show(map ? spot : null);
  draw(`<h2>演練第 ${at + 1} 題，共 ${round.length} 題</h2><p class="setup">${esc(d.setup)}</p>
    ${d.map && spot?.none ? '<p class="quiet">這一帶找不到合適的避難點，或資料還沒下載，這題不看地圖。</p>' : ''}
    <p>${d.kind === 'discuss' ? '你會怎麼做？這題官方說法不同，沒有對錯。' : '第一個動作選哪個？'}</p>
    <div class="choices">${options.map((o, i) => `<button type="button" data-option="${i}">${esc(o.text)}</button>`).join('')}</div>
    ${map ? '<p class="quiet">黑點是假設你在的地方。距離是直線，時間是估計，實際路線可能更久，避難點也不一定有開。</p>' : ''}`, { map });
}
const where = (r) => `${r.chapter}${r.section ? ` > ${r.section}` : ''}`;
const quote = (r) => `<p class="quiet">手冊「${esc(where(r))}」：「${esc(r.quote)}」${r.cited ? '' : '（手冊整理，沒有單獨來源）'}</p>`;
const sources = (d) => `<h3>官方來源</h3><ul>${d.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a></li>`).join('')}</ul>`;

function answer(i) {
  const d = round[at], picked = options[i];
  picks.push({ d, picked });
  const next = `<div class="row"><button class="btn main" type="button" data-act="next">${at + 1 < round.length ? '下一題' : '看結果'}</button></div>`;
  if (d.kind === 'discuss') {
    return draw(`<h2>演練第 ${at + 1} 題：沒有標準答案</h2><p>你選的是「${esc(picked.text)}」。</p>
      <h3>各方怎麼說</h3>${d.conflict.map((c) => `<p>${esc(c)}</p>`).join('')}
      <h3>沒有分歧的部分</h3><ul>${d.agree.map((r) => `<li>${esc(r.quote)}</li>`).join('')}</ul>
      <p><b>現場照 119 執勤員說的做。</b></p>${sources(d)}${next}`);
  }
  const order = [picked, ...options.filter((o) => o !== picked).sort((a, b) => (b.result === 'right') - (a.result === 'right'))];
  draw(`<h2>演練第 ${at + 1} 題：${RESULT[picked.result].slice(2)}</h2><p>${esc(d.setup)}</p>
    <ul class="answer">${order.map((o) => `<li class="${o === picked ? 'picked' : ''}"><strong>${RESULT[o.result]}${o === picked ? '（你選的）' : ''}</strong>${esc(o.text)}${o.breaks ? `<p>${esc(o.breaks)}</p>` : ''}${o.result === 'right' ? `<p class="quiet">手冊「${esc(where(o.ref))}」原句${o.ref.cited ? '' : '（沒有單獨來源）'}</p>` : quote(o.ref)}</li>`).join('')}</ul>
    ${sources(d)}<p class="quiet">錯誤選項的說明是編寫的，不是官方原文。</p>${next}`);
}

function end() {
  stage.show();
  const scored = picks.filter((p) => p.d.kind === 'choose'), right = scored.filter((p) => p.picked.result === 'right').length;
  const worst = scored.find((p) => p.picked.result === 'harm') || scored.find((p) => p.picked.result === 'partial');
  const learn = (worst || scored[0] || picks[0]).d, ref = learn.options.find((o) => o.result === 'right')?.ref ?? learn.agree[0];
  draw(`<h2>演練結束：計分的 ${scored.length} 題對了 ${right} 題</h2>
    ${worst ? `<h3>最危險的一步</h3><p>${esc(worst.d.title)}：你選了「${esc(worst.picked.text)}」。${esc(worst.picked.breaks)}</p><p>要做的是：<b>${esc(ref.quote)}</b></p>` : '<p>這一輪沒有選到危險的動作。</p>'}
    <h3>平時功課</h3><p>${esc(bank.homework[scenario])}</p>
    <div class="row"><button class="btn main" type="button" data-act="again">再練一輪</button><button class="btn" type="button" data-act="chapter">離開演練，看手冊「${esc(where(ref))}」</button><button class="btn" type="button" data-act="quit">回到真實地圖</button></div>`);
  body.dataset.target = JSON.stringify({ scenario: learn.scenario, chapter: ref.chapter, section: ref.section });
}

function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.scenario) { scenario = b.dataset.scenario; spot = null; if (bank.drills.some((d) => d.scenario === scenario && d.map)) place(); else begin(); } else if (b.dataset.lat) begin([Number(b.dataset.lat), Number(b.dataset.lng)]);
  else if (b.dataset.option) answer(Number(b.dataset.option));
  else ({ quit: () => exit('quit'), real: () => exit('real'), safe: choose, again: choose, nomap: () => begin(),
    next: () => { at++; if (at < round.length) question(); else end(); }, chapter: () => exit('chapter', JSON.parse(body.dataset.target)) })[b.dataset.act]?.();
}
