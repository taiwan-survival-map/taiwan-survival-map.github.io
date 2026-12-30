// 「我的」分頁：家人約定、備份、離線資料、隱私與清除。
import * as backup from './backup.js';
import * as card from './card.js';
import * as data from './data.js';
import { en, locale, t, zh } from './i18n.js';
import { privacyHtml } from './privacy.js';
import * as store from './store.js';
import { support, supportHtml } from './support.js';
import { esc } from './util.js';

const { db } = data;
const $ = (s) => document.querySelector(s);
const NAMES = ['住家旁', '社區外', '外縣市'];
let app; // { notice, townName, townHtml, getHere, showPlaces, redraw }
export const init = (handlers) => { app = handlers; };

const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const dialable = (phone) => phone.normalize('NFKC').replace(/[^\d+*#]/g, '');
const day = (iso) => new Date(iso).toLocaleDateString(locale());
const failedText = () => t('這個瀏覽器不能存資料，關掉就會不見。');

function hints() {
  if (/\bLine\//.test(navigator.userAgent)) {
    const url = new URL(location.href);
    url.searchParams.set('openExternalBrowser', '1');
    return `<div class="warn"><p>${t('你正在 LINE 裡看這一頁。請改用瀏覽器打開再填，資料才會留在同一個地方。')}</p><a class="btn" href="${esc(url.href)}">${t('用瀏覽器打開')}</a></div>`;
  }
  if (ios() && !installed()) return `<p class="warn">${t('iPhone 請先用分享選單「加入主畫面」，再從主畫面打開來填。兩邊的資料是分開的，Safari 也可能清掉久沒開的資料。')}</p>`;
  return '';
}
const brokenBox = () => (store.broken() ? `<div class="warn" id="broken"><p>${t('之前存的約定讀不出來。原始內容還留著，可以複製出來對照重填。')}</p><div class="row"><button class="btn" type="button" data-do="copy-broken">${t('複製原始內容')}</button><button class="btn" type="button" data-do="drop-broken">${t('刪除原始內容')}</button></div></div>` : '');

const placeRow = (p, i) => `<div class="place"><b>${i + 1}</b><div>${p
  ? `<input id="p-${i}" type="text" maxlength="60" autocomplete="off" spellcheck="false" aria-label="${t('會合點 {i} 的名稱', { i: i + 1 })}" value="${esc(p.name)}"><small>${app.townHtml(p.lat, p.lng)}</small>`
  : `${t('會合點 {i}：{name}', { i: i + 1, name: t(NAMES[i]) })}<small>${t('還沒設定')}</small>`}</div>${p ? `<button class="btn" type="button" data-clear="${i}" aria-label="${t('移除會合點 {i}', { i: i + 1 })}">${t('移除')}</button>` : `<button class="btn" type="button" data-set="${i}" aria-label="${t('設定會合點 {i}', { i: i + 1 })}">${t('設定')}</button>`}</div>`;

function callLink(i, phone) {
  const n = dialable(phone);
  return n.length > 2 ? `<a class="btn main" id="call-${i}" href="tel:${esc(n)}" aria-label="${t('撥打外地聯絡人 {i}', { i: i + 1 })}">${t('撥打')}</a>` : `<a class="btn main" id="call-${i}" aria-disabled="true">${t('撥打')}</a>`;
}
const contactRow = (c, i, shown) => `<fieldset class="contact" ${shown ? '' : 'hidden'}><legend>${t('外地聯絡人 {i}', { i: i + 1 })}</legend>
  <label class="field"><span>${t('姓名')}</span><input id="c-${i}-name" type="text" maxlength="30" autocomplete="off" spellcheck="false" value="${esc(c.name)}"></label>
  <div class="call"><label class="field"><span>${t('電話')}</span><input id="c-${i}-phone" type="tel" maxlength="20" autocomplete="off" value="${esc(c.phone)}"></label>${callLink(i, c.phone)}</div></fieldset>`;

const section = (id, title, body, open = false) => `<details data-sec="${id}" ${open ? 'open' : ''}><summary>${title}</summary>${body}</details>`;

function sources() {
  const about = (x) => [t('{agency}，資料日期 {date}。', { agency: esc(t(x.agency)), date: esc(x.as_of ? data.asOf(x.as_of) : t('尚未匯入')) }), t('授權：{license}。', { license: zh(x.license) }), x.total ? t('官方 {total} 筆，地圖顯示 {shown} 筆。', { total: x.total.toLocaleString(), shown: x.shown.toLocaleString() }) : '', zh(x.note)].filter(Boolean).join(en() ? ' ' : '');
  return `${en() ? `<p class="quiet">${t('資料集的名稱和說明是中文原文。')}</p>` : ''}${Object.values(db.sources).map((x) => `<h4>${zh(x.title)}</h4><p class="quiet">${about(x)} <a href="${esc(x.url)}" target="_blank" rel="noopener">${t('官方網頁')}</a></p>${x.alert ? `<p class="warn">${zh(x.alert)}</p>` : ''}${data.overdue(x) ? `<p class="warn">${t('自動更新從 {day} 之後就沒有再跑過，資料可能過期。', { day: esc(x.checked) })}</p>` : ''}`).join('')}
    <p class="quiet">${t('沒有收錄：醫院、山屋、危險水域和海岸危險區，因為還沒找到涵蓋全台、有座標又能公開使用的官方資料。授權條款全文在{link}。', { link: `<a href="https://data.gov.tw/license" target="_blank" rel="noopener">${t('政府資料開放平臺')}</a>` })}</p>`;
}

export async function html() {
  const kept = await data.keptCounties(), can = data.canKeepOffline();
  let safe = false;
  try { safe = await navigator.storage.persisted(); } catch { /* 舊瀏覽器沒有這項功能 */ }
  const s = store.get(); // 等待之後才讀，不然會用到舊的內容
  const contacts = Array.from({ length: store.CONTACTS }, (_, i) => s.contacts[i] ?? { name: '', phone: '' });
  const shown = Math.max(1, s.contacts.length), pay = support();
  return `<h2>${t('我的')}</h2>${hints()}<div data-part="broken">${brokenBox()}</div>
    ${section('family', t('家人約定'), `<p class="quiet">${t('只存在這支手機，不會上傳。')}</p>
    <div data-part="places">${s.places.map(placeRow).join('')}<p class="quiet hint">${t('按「設定」，再到地圖上點位置。名稱可以直接改。')}</p></div>
    <label class="field"><span>${t('打 1991 留言用的約定電話')}</span><input id="f-phone" type="tel" maxlength="20" autocomplete="off" value="${esc(s.phone)}"></label>
    ${contacts.map((c, i) => contactRow(c, i, i < shown)).join('')}
    <div class="row"><button class="btn" type="button" data-do="more" ${shown >= store.CONTACTS ? 'hidden' : ''}>${t('再加一位聯絡人')}</button></div>
    <label class="field"><span>${t('備註，例如藥名、過敏、寵物。不要寫身分證字號或密碼。')}</span><textarea id="f-note" rows="3" maxlength="500" autocomplete="off" spellcheck="false">${esc(s.note)}</textarea></label>
    <p class="quiet" id="save-state" role="status">${store.canSave() ? '' : failedText()}</p>`, true)}
    ${section('card', t('紙本家庭卡'), `<p class="quiet">${t('手機沒電也能用。印成 A4，沒填的欄位會留底線，可以手寫。')}${en() ? ` ${t('卡片內容是中文，方便拿給台灣人看。')}` : ''}</p><div class="row"><button class="btn main" type="button" data-do="card">${t('看家庭卡')}</button></div>`)}
    ${section('backup', t('備份和換手機'), `<p class="quiet" data-part="backup-state">${s.last_backup_at ? t('上次備份：{day}。改過約定後要再備份一次。', { day: esc(day(s.last_backup_at)) }) : t('還沒有備份過。清除瀏覽資料或換手機，約定就會不見。')}${t(safe ? '瀏覽器已答應不會自動清掉資料。' : '手機空間不足時，瀏覽器可能會自動清掉資料。')}</p><div id="backup-box"></div>`)}
    ${section('offline', t('離線資料'), `<div data-part="offline">${can ? `<p>${t('手冊、收容處所和行政區界已經存好。防空避難點要自己選縣市下載。')}</p>` : `<p class="warn">${t('離線資料還沒存好。請用一般視窗開正式網站，等一下再回來看。')}</p>`}
    ${db.index.map((c) => `<div class="county"><div>${data.countyHtml(c.county)}<br><small>${c.bbox ? t('{n} 處，{size}', { n: c.n.toLocaleString(), size: c.kb >= 1024 ? `${(c.kb / 1024).toFixed(1)} MB` : `${c.kb} KB` }) : t('授權未確認，請到警政署網站查')}</small></div>${c.bbox ? `<button class="btn" type="button" data-keep="${c.code}" ${kept.has(c.code) || !can ? 'disabled' : ''}>${t(kept.has(c.code) ? '已下載' : '下載')}</button>` : ''}</div>`).join('')}</div>`)}
    ${section('display', t('字體大小'), `<div class="row" role="group" aria-label="${t('字體大小')}">${[['standard', '標準'], ['large', '大']].map(([k, v]) => `<button class="btn" type="button" data-size="${k}" aria-pressed="${s.text_size === k}">${t(v)}</button>`).join('')}</div>`)}
    ${section('tour', t('操作教學'), `<p class="quiet">${t('第一次進站時跳出來的說明，隨時可以再看一次。')}</p><div class="row"><button class="btn main" type="button" data-do="tour">${t('看操作教學')}</button></div>`)}
    ${section('privacy', t('隱私與清除'), `${privacyHtml()}<h3>${t('清除')}</h3>
    <div class="row"><button class="btn" type="button" data-wipe="family">${t('只清約定')}</button><button class="btn" type="button" data-wipe="offline">${t('只清離線資料')}</button><button class="btn" type="button" data-wipe="all">${t('全部清除')}</button></div>
    <p class="quiet">${t('全部清除後，下次要有網路才開得起來。沒有網路時不要按。')}</p>`)}
    ${section('sources', t('資料來源和缺漏'), sources())}
    ${pay ? section('support', t('支持這張地圖'), supportHtml(pay)) : ''}`;
}

/* ---------- 備份 ---------- */
let made = null; // { file, url }
let picked = null; // 備份檔文字
let preview = null; // 解開後的內容
function forget() {
  if (made) URL.revokeObjectURL(made.url);
  made = picked = preview = null;
}
export function leave() { forget(); }

const people = (s) => [
  ...s.places.map((p, i) => (p ? t('會合點 {i}：{name}', { i: i + 1, name: p.name || app.townName(p.lat, p.lng) || t('沒有名稱') }) : '')),
  s.phone && t('約定電話：{text}', { text: s.phone }),
  ...s.contacts.map((c, i) => `${t('外地聯絡人 {i}', { i: i + 1 })}${t('：')}${[c.name, c.phone].filter(Boolean).join(t('，'))}`),
  s.note && t('備註：{text}', { text: s.note }),
].filter(Boolean);
const passwordField = (id, label) => `<label class="field"><span>${label}</span><input id="${id}" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="100"></label>`;

export function drawBackup() {
  const box = $('#backup-box');
  if (!box) return;
  if (!backup.canEncrypt()) { box.innerHTML = `<p class="warn">${t('這個網址不能加密。請改用 https 的正式網站備份。')}</p>`; return; }
  const share = made && navigator.canShare?.({ files: [made.file] });
  box.innerHTML = `<h3>${t('匯出')}</h3>${made
    ? `<p>${t('備份檔做好了。請存到這支手機以外的地方，或傳給家人。')}</p><div class="row">${share ? `<button class="btn main" type="button" data-do="share">${t('傳送')}</button>` : ''}<a class="btn ${share ? '' : 'main'}" id="download" href="${made.url}" download="${esc(made.file.name)}">${t('下載')}</a><button class="btn" type="button" data-do="backup-reset">${t('重做')}</button></div>`
    : `${passwordField('b-new', t('設一組密碼，至少 {n} 個字', { n: backup.MIN_PASSWORD }))}<p class="quiet">${t('忘記密碼就打不開，沒有人能救回來。請把密碼另外抄在紙上。')}</p><div class="row"><button class="btn main" type="button" data-do="export">${t('產生備份檔')}</button></div>`}
    <h3>${t('匯入')}</h3>${preview
    ? `<p>${t('這份備份是 {day} 做的，內容如下：', { day: esc(day(preview.made_at)) })}</p>${people(preview.settings).length ? `<ul>${people(preview.settings).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${t('裡面沒有任何約定。')}</p>`}<p class="warn">${t('按下去會取代這支手機現在的約定。')}</p><div class="row"><button class="btn main" type="button" data-do="restore">${t('用這份取代')}</button><button class="btn" type="button" data-do="backup-reset">${t('取消')}</button></div>`
    : picked ? `${passwordField('b-open', t('輸入這份備份的密碼'))}<div class="row"><button class="btn main" type="button" data-do="open">${t('看內容')}</button><button class="btn" type="button" data-do="backup-reset">${t('取消')}</button></div>`
      : `<div class="row"><label class="btn file">${t('選備份檔')}<input id="b-file" class="sr" type="file" accept=".txt,text/plain"></label></div>`}
    <p class="warn" id="backup-error" role="alert" hidden></p>`;
}
function fail(message) { const p = $('#backup-error'); if (p) { p.textContent = message; p.hidden = false; } }
async function busy(b, label, work) {
  const before = b.textContent;
  b.disabled = true; b.textContent = label;
  try { await work(); } catch (e) { fail(e instanceof backup.BackupError ? e.message : t('沒有成功，請再試一次。')); } finally { if (b.isConnected) { b.disabled = false; b.textContent = before; } }
}
function backedUp() { store.set({ last_backup_at: new Date().toISOString() }); app.redraw(); }

async function pick(input) {
  const f = input.files[0];
  if (!f) return;
  try {
    if (f.size > backup.MAX_BYTES) throw new backup.BackupError(t('這不是求生地圖的備份檔。'));
    const content = await f.text();
    backup.check(content);
    picked = content; preview = null; drawBackup(); $('#b-open')?.focus();
  } catch (e) { input.value = ''; fail(e instanceof backup.BackupError ? e.message : t('讀不到這個檔案。')); }
}

/* ---------- 操作 ---------- */
let asked = false;
function changed(ok) {
  // 有東西要保護了，才請瀏覽器不要自動清掉
  if (ok && !asked) { asked = true; navigator.storage?.persist?.().catch(() => {}); }
  const p = $('#save-state');
  if (p) p.textContent = ok ? t('已存在這支手機。') : failedText();
}
export const placeName = (lat, lng) => `${app.townName(lat, lng) || t('地圖上的位置')}（${lat.toFixed(4)}, ${lng.toFixed(4)}）`;
export function addPlace(lat, lng, name, slot) {
  const i = slot ?? store.load().places.findIndex((p) => !p);
  if (i < 0) return app.notice(t('三個會合點都設好了。到「我的」移除一個再設。'));
  const ok = store.setPlace(i, { lat, lng, name });
  changed(ok);
  app.showPlaces();
  app.notice(ok ? t('會合點 {i} 設好了：{name}', { i: i + 1, name }) : failedText());
  app.redraw('parts');
}
export function onInput(t) {
  const contact = t.id.match(/^c-(\d)-(name|phone)$/), rename = t.id.match(/^p-(\d)$/);
  if (t.id === 'b-file') return;
  if (t.id === 'f-phone' || t.id === 'f-note') changed(store.set({ [t.id.slice(2)]: t.value }));
  else if (contact) {
    const i = Number(contact[1]);
    changed(store.setContact(i, { [contact[2]]: t.value }));
    if (contact[2] === 'phone') $(`#call-${i}`).outerHTML = callLink(i, t.value);
  } else if (rename) {
    const i = Number(rename[1]), p = store.load().places[i];
    if (p) { changed(store.setPlace(i, { ...p, name: t.value })); app.showPlaces(); }
  }
}
export function onChange(t) { if (t.id === 'b-file') pick(t); }

const WIPED = { family: '約定已清除。', offline: '離線資料已清除。', all: '全部清除了。' };
async function wipe(b) {
  const what = b.dataset.wipe;
  if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = t('再按一次就清除，不能復原'); return; }
  if (what !== 'offline') { store.clear(); forget(); app.showPlaces(); }
  if (what === 'offline') await data.dropKept();
  if (what === 'all') await data.dropAll();
  await app.redraw('reset');
  app.notice(t(WIPED[what]));
}

export async function onClick(b) {
  const act = b.dataset.do;
  if (b.dataset.set) {
    const here = app.getHere();
    if (!here || here.source === 'gps') return app.pickPlace(Number(b.dataset.set)); // 會合點通常不是現在站的地方，讓人自己點
    addPlace(here.lat, here.lng, placeName(here.lat, here.lng), Number(b.dataset.set));
  } else if (b.dataset.clear) {
    store.setPlace(Number(b.dataset.clear), null); app.showPlaces(); app.redraw('parts');
  } else if (b.dataset.keep) {
    b.disabled = true; b.textContent = t('下載中');
    try { await data.keepCounty(b.dataset.keep); b.textContent = t('已下載'); } catch { b.disabled = false; b.textContent = t('再試一次'); app.notice(t('下載沒有完成，請確認網路後再試。')); }
  } else if (b.dataset.wipe) await wipe(b);
  else if (act === 'card') card.open(app.townName);
  else if (act === 'more') {
    const next = document.querySelector('.contact[hidden]');
    if (next) { next.hidden = false; next.querySelector('input').focus(); }
    b.hidden = !document.querySelector('.contact[hidden]');
  } else if (act === 'export') {
    const password = $('#b-new').value;
    if (password.normalize('NFKC').length < backup.MIN_PASSWORD) return fail(t('密碼至少要 {n} 個字。', { n: backup.MIN_PASSWORD }));
    await busy(b, t('加密中'), async () => {
      const content = await backup.pack(store.load(), password);
      const stamp = new Date().toLocaleDateString('sv-SE').replaceAll('-', '');
      const file = new File([content], `survival-map-backup_${stamp}.txt`, { type: 'text/plain' });
      made = { file, url: URL.createObjectURL(file) };
      drawBackup();
    });
  } else if (act === 'share') {
    try { await navigator.share({ files: [made.file] }); backedUp(); } catch (e) { if (e.name !== 'AbortError') fail(t('不能傳送，請改用「下載」。')); }
  } else if (act === 'open') {
    await busy(b, t('解開中'), async () => { preview = await backup.unpack(picked, $('#b-open').value); drawBackup(); });
  } else if (act === 'restore') {
    const { places, phone, contacts, note } = preview.settings;
    const ok = store.set({ places, phone, contacts, note });
    forget(); app.showPlaces(); changed(ok);
    await app.redraw('reset');
    app.notice(ok ? t('約定已經換成備份的內容。') : failedText());
  } else if (act === 'backup-reset') { forget(); drawBackup(); }
  else if (act === 'copy-broken') {
    try { await navigator.clipboard.writeText(store.broken()); b.textContent = t('已複製'); } catch { app.notice(t('不能複製。')); }
  } else if (act === 'drop-broken') {
    if (b.dataset.sure) { store.dropBroken(); app.redraw('parts'); } else { b.dataset.sure = '1'; b.textContent = t('再按一次就刪除'); }
  }
}
export function onLink(a) { if (a.id === 'download') setTimeout(backedUp, 0); }
