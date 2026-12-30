// 第一次進站的操作教學。只教怎麼操作，不寫急救和避難做法，做法一律看手冊。
// 有人第一次打開就是正在出事，所以每一步都能打 119、跳過；點到卡片外面的按鈕，就收起教學、直接用那個按鈕。
import { en, t } from './i18n.js';

export const KEY = 'survival-tour.v1'; // 只記 new（還沒看完或跳過）或 seen，不記時間和次數
/** 這次打開要怎麼做：show 跳出教學、ask 只給一個不擋畫面的提示、no 什麼都不做。要在 store 寫入之前呼叫。 */
export function visit() {
  try {
    const flag = localStorage.getItem(KEY);
    if (flag) return flag === 'new' ? 'show' : 'no';
    // 教學上線以前就用過的人，手機裡已經有設定或演練進度，不算第一次
    const known = Object.keys(localStorage).some((k) => /^survival-(map|drill)\./.test(k));
    if (known) { seen(); return 'no'; }
    localStorage.setItem(KEY, 'new');
    return 'show';
  } catch { return 'ask'; } // 不能存資料，記不住看過沒有。每次都跳出來會擋到人
}
export function seen() { try { localStorage.setItem(KEY, 'seen'); } catch { /* 不能存就算了 */ } }

const GAP = 12;
/** 卡片放哪裡：不蓋住正在說明的按鈕，也不超出畫面。hole 是要亮起來的範圍，measure(寬) 回傳卡片高度。 */
export function layout({ width, height, hole, measure }) {
  const wide = width >= 900, most = height - 2 * GAP, w = Math.min(400, width - 2 * GAP);
  const left = (x) => Math.max(GAP, Math.min(x, width - w - GAP)), h = Math.min(measure(w), most);
  const x = left(wide && hole ? hole.left : (width - w) / 2), low = height - GAP - h;
  if (!hole) return { left: x, top: wide ? (height - h) / 2 : low, width: w, height: h, hole };
  const below = height - hole.bottom - 2 * GAP, above = hole.top - 2 * GAP;
  if (below >= h) return { left: x, top: wide ? hole.bottom + GAP : low, width: w, height: h, hole };
  if (above >= h) return { left: x, top: hole.top - GAP - h, width: w, height: h, hole };
  // 橫拿手機：上下都放不下，放旁邊
  const right = width - hole.right > hole.left, side = Math.min(400, Math.max(width - hole.right, hole.left) - 2 * GAP);
  if (side >= 260) { const tall = Math.min(measure(side), most); return { left: right ? hole.right + GAP : hole.left - GAP - side, top: height - GAP - tall, width: side, height: tall, hole }; }
  // 小螢幕加大字：矮一點，文字在卡片裡捲
  if (below >= 200) return { left: x, top: hole.bottom + GAP, width: w, height: below, hole };
  return { left: x, top: low, width: w, height: h, hole: null };
}

// 亮起來的是真正的按鈕，字和位置都不用另外維護
const STEPS = [
  { on: ['#sos'], title: () => t('第一次用這張地圖？'), text: () => t('正在出事，就按「打 119」，或按「現在出事了」看第一個動作。沒事的話，用 4 步看怎麼操作。') },
  { on: ['#search', '#scenarios'], title: () => t('先選你遇到的情況'), text: () => t('選戰時、地震、山區、溪谷或海岸，下面就會換成那個情況的第一個動作。也可以直接搜尋，例如「蛇咬」或地名。') },
  { on: ['#sos'], title: () => t('打 119，念出你在哪裡'), text: () => t('按「打 119」會叫出撥號畫面，同時打開「報位置」。手機定位以後，那裡有可以照著念的座標。') },
  { on: ['#locate'], title: () => t('找最近的避難點'), text: () => t('按這顆，會列出附近的地點、距離和方向。手機會先問能不能用你的位置。不想給，就在地圖上點你的位置。') },
  { on: ['#t-mine', '#t-drill'], title: () => t('平時先準備好'), text: () => t('「我的」可以設家人會合點，也能先下載你住的縣市，沒有網路時才查得到防空避難點。「演練」用來練習第一個動作。要再看這份教學，到「我的」打開「操作教學」。') },
];
export const COUNT = STEPS.length;

const $ = (s) => document.querySelector(s);
let box, at = 0, on = null; // on：{ close(原因, 是不是按返回鍵), lang() }，有值就是開著
export const active = () => !!on;

function build() {
  box = Object.assign(document.createElement('dialog'), { id: 'tour' });
  box.setAttribute('aria-labelledby', 'tour-title'); box.setAttribute('aria-describedby', 'tour-text');
  box.innerHTML = '<i class="hole"></i><div class="card"></div>';
  box.addEventListener('click', (e) => {
    if (!on) return;
    const b = e.target.closest('[data-tour]')?.dataset.tour;
    if (b === 'next') go(at + 1);
    else if (b === 'back') go(at - 1);
    else if (b === 'lang') on.lang();
    else if (b === 'call') setTimeout(() => close('call')); // 先讓手機叫出撥號畫面
    else if (b) close(b);
    else if (!e.target.closest('.card')) through(e.clientX, e.clientY);
  });
  // 按 Esc，或 Android 的返回鍵由瀏覽器直接關掉
  box.addEventListener('close', () => close('skip'));
  document.body.append(box);
}
// 教學開著時，後面的按鈕被瀏覽器鎖住。點到哪個就替人按哪個，空白處不動作，免得誤觸就不見
function through(x, y) {
  const under = [...document.querySelectorAll('#sos, header button, #q, #tools > button, #tabs button')].find((el) => { const r = el.getBoundingClientRect(); return r.width && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; });
  if (!under) return;
  close(under.id === 'sos' ? 'call' : 'use');
  if (under.id === 'q') under.focus(); else under.click();
}
function go(n) { at = Math.max(0, Math.min(COUNT - 1, n)); draw(); }
/** 換語言時也會重畫 */
export function draw() {
  if (!on) return;
  const step = STEPS[at], last = at === COUNT - 1;
  const button = (act, text, main) => `<button class="btn${main ? ' main' : ''}" type="button" data-tour="${act}"${act === 'lang' ? ` lang="${en() ? 'zh-Hant' : 'en'}"` : ''}>${text}</button>`;
  box.querySelector('.card').innerHTML = `<div class="bar"><a class="btn sos" href="tel:119" data-tour="call">${t('打 119')}</a>${at ? `<span>${at}/${COUNT - 1}</span>` : button('lang', en() ? '中文' : 'English')}${last ? '' : button('skip', t('跳過'))}</div>
    <div class="text"><h2 id="tour-title" tabindex="-1">${step.title()}</h2><p id="tour-text">${step.text()}</p></div>
    <div class="foot">${at ? button('back', t('上一步')) : button('urgent', t('現在出事了'))}${last ? button('done', t('開始使用'), true) : button('next', at ? t('下一步') : t('看怎麼用'), true)}</div>`;
  place();
  $('#tour-title').focus({ preventScroll: true }); // 螢幕閱讀器會念新的一步；也不會一打開就停在 119，誤按 Enter 就撥出去
}
export function place() {
  if (!on) return;
  const card = box.querySelector('.card'), rects = STEPS[at].on.map((s) => $(s)?.getBoundingClientRect()).filter((r) => r?.width);
  const pad = 4, hole = rects.length ? { left: Math.min(...rects.map((r) => r.left)) - pad, top: Math.min(...rects.map((r) => r.top)) - pad, right: Math.max(...rects.map((r) => r.right)) + pad, bottom: Math.max(...rects.map((r) => r.bottom)) + pad } : null;
  const put = layout({ width: innerWidth, height: innerHeight, hole, measure: (w) => { card.style.width = `${w}px`; card.style.height = 'auto'; return Math.ceil(card.getBoundingClientRect().height); } });
  Object.assign(card.style, { left: `${put.left}px`, top: `${put.top}px`, width: `${put.width}px`, height: `${put.height}px` });
  box.classList.toggle('plain', !put.hole);
  if (put.hole) Object.assign(box.querySelector('.hole').style, { left: `${hole.left}px`, top: `${hole.top}px`, width: `${hole.right - hole.left}px`, height: `${hole.bottom - hole.top}px` });
}
export function open(handlers) {
  if (on) return;
  if (!box) build();
  box.showModal();
  on = handlers; at = 0;
  draw();
}
export function close(reason = 'skip', byBack = false) {
  if (!on) return;
  const done = on.close;
  on = null; seen();
  box.close();
  done(reason, byBack);
}
