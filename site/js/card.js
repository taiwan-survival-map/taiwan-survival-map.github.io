// 紙本家庭卡：第一張是家人約定，後面接手冊速查。內容只在這支手機組出來，直接交給印表機。
import { db } from './data.js';
import { t } from './i18n.js';
import * as store from './store.js';
import { esc } from './util.js';

const $ = (s) => document.querySelector(s);
const LINE = '<span class="blank"></span>'; // 沒填的留底線，印出來可以手寫
const or = (v) => (v ? esc(v) : LINE);
const show = { note: true, war: true, wild: false };
const LABELS = { note: '印出備註', war: '加印戰時速查', wild: '加印山野速查' };
let townName;

function family() {
  const s = store.get(), steps = db.handbook.chapters.find((c) => c.id === 'c1').sections.find((x) => x.title === '和家人失散');
  const place = (p, i) => {
    if (!p) return `<tr><th scope="row">${i + 1}</th><td>${LINE}</td></tr>`;
    const at = p.name.includes(p.lat.toFixed(4)) ? '' : `<br><small>${esc(townName(p.lat, p.lng))} 北緯 ${p.lat.toFixed(5)}，東經 ${p.lng.toFixed(5)}</small>`;
    return `<tr><th scope="row">${i + 1}</th><td>${or(p.name)}${at}</td></tr>`;
  };
  const contact = (_, i) => `<tr><th scope="row">${i + 1}</th><td>${or(s.contacts[i]?.name)}</td><td class="num">${or(s.contacts[i]?.phone)}</td></tr>`;
  // 寫得多就縮小字，維持一張紙
  const words = [...s.places.map((p) => p?.name), ...s.contacts.map((c) => c.name + c.phone), show.note && s.note].filter(Boolean).join('').length;
  return `<section class="paper ${words > 200 ? 'tight' : ''}"><h2>家庭聯絡卡</h2><p class="made">${new Date().toLocaleDateString('zh-TW')} 製作。改過約定就要重印。</p>
    <h3>會合點，依序去</h3><table>${s.places.map(place).join('')}</table>
    <h3>約定電話</h3><p class="num">${or(s.phone)}</p><p>打 1991，輸入這個號碼，就能留言或聽家人的留言。</p>
    <h3>外地聯絡人</h3><table>${Array.from({ length: store.CONTACTS }, contact).join('')}</table>
    ${steps ? `<h3>和家人失散</h3>${steps.html}` : ''}
    <h3>求救</h3><p><b>119</b> 火災、受傷、受困　<b>110</b> 警察　<b>118</b> 海上　<b>112</b> 119 打不通時再打，按 9 轉消防、按 0 轉警察</p>
    ${show.note ? `<h3>備註</h3><p class="note">${s.note ? esc(s.note) : `${LINE}${LINE}`}</p>` : ''}
    <p class="made">一張放家裡，一張放避難包。上面有家人的電話，不要貼在外人看得到的地方。</p></section>`;
}
function war() {
  const c = db.handbook.chapters.find((x) => x.id === 'c1');
  return `<section class="paper dense"><h2>${esc(c.title)}</h2>${c.sections.map((s) => `<h3>${esc(s.title)}</h3>${s.html}`).join('')}</section>`;
}
function wild() {
  const all = Object.entries(db.handbook.scenarios).filter(([k]) => !['war', 'quake'].includes(k)), seen = new Set();
  return `<section class="paper dense roomy"><h2>山野速查</h2>${all.map(([, s]) => `<h3>${esc(s.label)}</h3><table>${s.first.filter(([a]) => !seen.has(a) && seen.add(a)).map(([a, b]) => `<tr><th scope="row">${esc(a)}</th><td>${esc(b)}</td></tr>`).join('')}</table>`).join('')}</section>`;
}
// 卡片是印給身邊的人看的，兩種介面都印中文
const pages = () => family() + (show.war ? war() : '') + (show.wild ? wild() : '');

function draw() { $('#card-pages').lang = $('#print').lang = 'zh-Hant'; $('#card-pages').innerHTML = $('#print').innerHTML = pages(); }
export function open(town) {
  townName = town;
  store.load();
  $('#card-options').innerHTML = Object.entries(LABELS).map(([k, v]) => `<label><input type="checkbox" data-show="${k}" ${show[k] ? 'checked' : ''}>${t(v)}</label>`).join('');
  draw();
  $('#card').showModal();
  $('#card-pages').scrollTop = 0;
}
export function init() {
  $('#card-options').addEventListener('change', (e) => { show[e.target.dataset.show] = e.target.checked; draw(); });
  $('#card-print').addEventListener('click', () => print());
  $('#card-close').addEventListener('click', () => $('#card').close());
  // 關掉就清空，之後用瀏覽器的列印不會印出家人的電話
  $('#card').addEventListener('close', () => { $('#card-pages').innerHTML = $('#print').innerHTML = ''; });
}
