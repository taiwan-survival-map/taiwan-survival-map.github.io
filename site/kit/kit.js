// 手機小工具：求救信號燈、指南針、雷雨計時。第一次打開才載入，但檔案先存進離線資料，沒有網路也能用。
// 感測器的讀數只用來畫畫面，不存下來，也不送出去。工具一開始就能用，練習的獎勵只影響指南針的外觀。
import { en, locale, t } from '../js/i18n.js';

export const PULSE = 1000; // 亮 1 秒、暗 1 秒，每秒遠低於 3 次，減少光敏感的風險
export const GAP = 3000; // 連續三次後停 3 秒。手冊：任何信號連續三次，在美國國家公園視為求救
export const WAIT = 30 * 60e3; // 手冊：最後一次雷聲後等 30 分鐘再出發
const THUNDER = 'survival-map.thunder'; // 和約定同一個開頭，「只清約定」和「全部清除」都會刪掉
export const DIALS = [{ id: 'plain', name: '標準盤', cards: 0 }, { id: 'wood', name: '木盤', cards: 3 }, { id: 'bronze', name: '銅盤', cards: 6 }, { id: 'beacon', name: '烽火盤', cards: 12 }];
const NAMES = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];

export const wrap = (deg) => ((deg % 360) + 360) % 360;
export const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
export const name = (deg) => NAMES[Math.round(wrap(deg) / 45) % 8];
// 手機上緣指的方向。只收有對準地磁的讀數，不然「北」會是假的
export function heading(e, screenAngle = 0) {
  if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
    return e.webkitCompassAccuracy < 0 ? null : wrap(e.webkitCompassHeading + screenAngle);
  }
  if (!(e.type === 'deviceorientationabsolute' || e.absolute === true) || typeof e.alpha !== 'number') return null;
  return wrap(360 - e.alpha + screenAngle);
}
export const flat = (e) => Math.abs(e.beta ?? 0) < 45 && Math.abs(e.gamma ?? 0) < 45;
// 信號燈在第 t 毫秒是不是亮的
export const lit = (t) => { const at = t % (6 * PULSE + GAP - PULSE); return at < 6 * PULSE && Math.floor(at / PULSE) % 2 === 0; };
export const left = (start, now = Date.now()) => Math.max(0, WAIT - Math.max(0, now - start));

let box, body, done, stop = () => {};
export const active = () => !!box?.open;
const clean = (html) => { body.innerHTML = html; body.scrollTop = 0; };
const $ = (s) => body.querySelector(s);

function style() {
  if (document.querySelector('#kit-css')) return Promise.resolve();
  return new Promise((ok, fail) => {
    const link = Object.assign(document.createElement('link'), { id: 'kit-css', rel: 'stylesheet', href: 'kit/kit.css' });
    link.onload = ok;
    link.onerror = () => { link.remove(); fail(new Error('工具畫面沒有載入')); };
    document.head.append(link);
  });
}
export async function open(tool, { cards = 0, practice = false, onClose } = {}) {
  await style();
  if (!box) {
    box = Object.assign(document.createElement('dialog'), { id: 'kit' });
    box.innerHTML = '<div class="bar"><h2></h2><button class="btn" type="button" data-kit-close>關閉</button></div><div class="body"></div>';
    body = box.querySelector('.body');
    box.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    box.querySelector('[data-kit-close]').addEventListener('click', () => close());
    document.body.append(box);
  }
  done = onClose;
  box.className = tool;
  box.querySelector('[data-kit-close]').textContent = t('關閉');
  box.querySelector('h2').textContent = t({ lamp: '求救信號燈', compass: '指南針', thunder: '雷雨計時' }[tool]);
  box.showModal();
  ({ lamp, compass, thunder })[tool]({ cards, practice });
}
export function close(byBack = false) {
  if (!active()) return;
  stop(); stop = () => {};
  box.close(); body.innerHTML = '';
  done?.(byBack);
}

/* ---------- 求救信號燈 ---------- */
function lamp() {
  let timer, lock;
  const start = () => {
    clean(`<div class="flash" role="img" aria-label="${t('信號燈正在閃')}"></div><div class="hold"><button class="halt" type="button">${t('停止')}</button><a href="tel:119">${t('打 119')}</a></div>`);
    box.classList.add('on');
    const face = $('.flash'), from = performance.now();
    const beat = () => face.classList.toggle('white', lit(performance.now() - from));
    beat(); timer = setInterval(beat, 50);
    navigator.wakeLock?.request('screen').then((l) => { if (timer) lock = l; else l.release(); }).catch(() => { /* 電量太低時手機會拒絕，照樣能閃 */ });
    $('.halt').addEventListener('click', ready); $('.halt').focus();
  };
  const halt = () => { clearInterval(timer); timer = null; lock?.release().catch(() => {}); lock = null; box.classList.remove('on'); };
  const hidden = () => { if (document.hidden && timer) ready(); };
  function ready() {
    halt();
    clean(`<p class="lead">${t('整個螢幕連閃三次，停一下再重複。')}</p>
      <p class="warn"><b>${t('畫面會閃白光。')}</b>${t('對閃光敏感或有癲癇的人不要看著螢幕。')}</p>
      <ol><li>${t('先打 119。信號燈是讓搜救的人找得到你。')}</li><li>${t('把螢幕亮度調到最亮，螢幕朝外。')}</li><li>${t('手機內建的手電筒更亮，有另一支手機時一起用。')}</li></ol>
      <p class="quiet">${t('亮白色很耗電，剩不到兩成電時，留給電話。白天幾乎看不到。')}</p>
      <div class="row"><button class="btn main big" type="button" data-go>${t('開始閃')}</button></div>`);
    $('[data-go]').addEventListener('click', start);
  }
  document.addEventListener('visibilitychange', hidden);
  stop = () => { halt(); document.removeEventListener('visibilitychange', hidden); };
  ready();
}

/* ---------- 指南針 ---------- */
const CARE = ['只用來認大方向，可能差 10 度以上。迷路時留在原地，不要靠它找路下山。', '遠離汽車、鐵欄杆、磁吸手機殼和磁鐵，不然會指錯。', '這是磁北，台灣約比地圖正北偏西 4 到 5 度。', '用太陽核對：早上在東邊，傍晚在西邊。'];
const care = () => `<ul class="quiet">${CARE.map((x) => `<li>${t(x)}</li>`).join('')}</ul>`;
function compass({ cards, practice }) {
  let on = false, seen = false, shown = null, wait, goal = null, since = null, found = false;
  const own = DIALS.filter((d) => cards >= d.cards);
  let dial = own.at(-1);
  const spin = (deg) => (shown === null ? deg : shown + (((deg - shown + 540) % 360) - 180) * 0.25); // 慢慢跟上，不會一直抖
  const event = (e) => {
    const deg = heading(e, screen.orientation?.angle ?? 0);
    if (deg === null) { if (e.webkitCompassAccuracy < 0) say(t('還沒校正好。拿著手機在空中畫幾次 8 字。')); return; }
    if (!seen) { seen = true; clearTimeout(wait); face(); }
    shown = spin(deg);
    const now = wrap(shown);
    $('.dial').style.transform = `rotate(${-shown}deg)`;
    $('.way').textContent = t('{way}方', { way: t(name(now)) });
    $('.deg').textContent = t('約 {n} 度', { n: (Math.round(now / 10) * 10) % 360 });
    if (goal) hunt(now, flat(e)); else if (!found) say(flat(e) ? '' : t('把手機放平，讀數才準。'));
  };
  const say = (t) => { const p = $('.say'); if (p && p.textContent !== t) p.textContent = t; };
  const hunt = (now, level) => {
    if (!level) { since = null; return say(t('把手機放平，讀數才準。')); }
    if (apart(now, goal.deg) > 20) { since = null; return say(t('原地慢慢轉，讓手機上緣朝{way}方。', { way: t(goal.name) })); }
    since ??= performance.now();
    if (performance.now() - since < 1000) return say(t('快到了，停在這裡。'));
    const was = goal.name; goal = null;
    say(t('找到了，前面就是{way}方。看看那邊有什麼，記住它。', { way: t(was) })); $('.next').hidden = false; $('.next').focus();
    found = true;
  };
  const pick = (i = 1 + Math.floor(Math.random() * 7)) => { goal = { name: NAMES[i], deg: i * 45 }; since = null; found = false; $('.next').hidden = true; };
  const face = () => {
    const ticks = Array.from({ length: 24 }, (_, i) => `<path${i % 6 ? '' : ' class="main"'} d="M100 11v${i % 6 ? 5 : 7}" transform="rotate(${i * 15} 100 100)"/>`).join('');
    clean(`<div class="scope ${dial.id}"><i class="lubber" aria-hidden="true"></i><div class="turn"><svg class="dial" viewBox="0 0 200 200" aria-hidden="true"><circle class="plate" cx="100" cy="100" r="94"/><g class="ticks">${ticks}</g><path class="north" d="M100 50L111 100H89Z"/><path class="south" d="M100 150L111 100H89Z"/>${[['北', 100, 41, 'n'], ['東', 167, 107], ['南', 100, 174], ['西', 33, 107]].map(([dir, x, y, c = '']) => `<text class="${c}" x="${x}" y="${y}">${en() ? { 北: 'N', 東: 'E', 南: 'S', 西: 'W' }[dir] : dir}</text>`).join('')}</svg></div></div>
      <p class="way" aria-live="off"></p><p class="deg quiet"></p><p class="say" role="status"></p>
      <div class="row"><button class="btn main next" type="button" hidden>${t('再找一個方向')}</button></div>
      ${own.length > 1 ? `<div class="row dials" role="group" aria-label="${t('盤面')}">${own.map((d) => `<button class="btn" type="button" data-dial="${d.id}" aria-pressed="${d === dial}">${t(d.name)}</button>`).join('')}</div>` : ''}${care()}`);
    $('.next').addEventListener('click', () => pick());
    body.querySelectorAll('[data-dial]').forEach((b) => b.addEventListener('click', () => {
      dial = own.find((d) => d.id === b.dataset.dial); $('.scope').className = `scope ${dial.id}`;
      body.querySelectorAll('[data-dial]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    if (practice) pick(0);
  };
  const none = (why) => {
    clean(`<p class="lead"><b>${t(why)}</b></p><p>${t('改用紙本指北針。沒有的話，看太陽認大方向：早上在東邊，傍晚在西邊。')}</p><p>${t('迷路時留在原地，打 119 報位置。')}</p><div class="row"><button class="btn" type="button" data-go>${t('再試一次')}</button></div>`);
    $('[data-go]').addEventListener('click', start);
  };
  const off = () => { clearTimeout(wait); ['deviceorientationabsolute', 'deviceorientation'].forEach((t) => removeEventListener(t, event)); on = false; };
  async function start() {
    off(); seen = false; shown = null;
    let said = 'granted';
    // iPhone 一定要問；新版 Chrome 也有這個方法。沒答應也先聽聽看，真的沒有讀數才說
    try { said = (await globalThis.DeviceOrientationEvent?.requestPermission?.()) ?? 'granted'; } catch { said = 'denied'; }
    if (!active() || on) return;
    on = true;
    clean(`<p class="lead">${t('正在讀取方向，把手機放平。')}</p><p class="say" role="status"></p>`);
    ['deviceorientationabsolute', 'deviceorientation'].forEach((t) => addEventListener(t, event));
    wait = setTimeout(() => { if (!seen) { off(); none(said === 'granted' ? '讀不到方向。這支手機可能沒有磁力計，或瀏覽器不支援。' : '沒有允許讀取方向。關掉網頁再開一次，問的時候按允許。'); } }, said === 'granted' ? 4000 : 1500);
  }
  stop = off;
  clean(`<p class="lead">${t(practice ? '在室內站著，原地轉身就能練。' : '把手機放平，看上緣指哪個方向。')}</p>${care()}<div class="row"><button class="btn main big" type="button" data-go>${t('開始')}</button></div><p class="quiet">${t('手機可能會先問能不能讀取方向，要按允許。方向只用來畫這個畫面，不會存下來。')}</p>`);
  $('[data-go]').addEventListener('click', start);
}

/* ---------- 雷雨計時 ---------- */
let kept = null; // 存不了的瀏覽器，至少在這一頁有效
const read = () => { try { const n = Number(localStorage.getItem(THUNDER)); return n > 0 ? n : null; } catch { return kept; } };
const write = (n) => { kept = n; try { if (n) localStorage.setItem(THUNDER, String(n)); else localStorage.removeItem(THUNDER); } catch { /* 用 kept */ } };
const clock = (at) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false });
function thunder() {
  let timer;
  const heard = () => { write(Date.now()); draw(); $('[data-heard]').focus(); };
  const tips = `<ul><li>${t('聽到雷聲就下撤，離開山頂、稜線與孤立大樹。')}</li><li>${t('最後一次雷聲後等 30 分鐘再出發。')}</li></ul><p class="quiet">${t('以上是手冊「避難 &gt; 打雷」的原句。沒有鬧鈴，要自己回來看。關掉網頁再開，時間還在。')}</p>`;
  function draw() {
    clearInterval(timer);
    let from = read();
    if (from && from > Date.now() + 60e3) from = null; // 手機時間被往回調，舊的起點不能用
    if (!from) {
      clean(`<p class="lead">${t('每聽到一次雷聲就按一下，從頭算 30 分鐘。')}</p><div class="row"><button class="btn main big" type="button" data-heard>${t('剛剛聽到雷聲')}</button></div>${tips}`);
    } else {
      clean(`<p class="count" role="timer"></p><p class="lead"></p><progress max="${WAIT}" aria-label="${t('已經等了多久')}"></progress><div class="row"><button class="btn main big" type="button" data-heard>${t('又聽到雷聲，重新算')}</button><button class="btn" type="button" data-end>${t('結束計時')}</button></div>${tips}`);
      const tick = () => {
        const ms = left(from), min = Math.ceil(ms / 60e3);
        $('.count').textContent = ms ? t('還要等 {min} 分鐘', { min }) : t('已經滿 30 分鐘');
        $('.lead').textContent = ms ? t('最後一次雷聲 {from}，最早 {until} 再出發。', { from: clock(from), until: clock(from + WAIT) }) : t('從 {from} 到現在，你沒有再按過雷聲。出發前再聽一次、看一下天空。', { from: clock(from) });
        $('progress').value = WAIT - ms;
        if (!ms) clearInterval(timer);
      };
      tick(); timer = setInterval(tick, 1000);
      $('[data-end]').addEventListener('click', () => { write(null); draw(); });
    }
    $('[data-heard]').addEventListener('click', heard);
  }
  stop = () => clearInterval(timer);
  draw();
}
