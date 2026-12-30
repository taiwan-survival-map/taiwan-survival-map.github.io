// 中文和英文切換。程式裡寫中文，英文對照在 en.js；英文做法的內容和來源在 data/en.json。
// 選了哪個語言只存在這支手機（store.js 的 lang），不連任何翻譯服務。
import { EN } from './en.js';
import { esc, formatDistance } from './util.js';

let now = 'zh';
/** 晚點才下載的部分（演練）把自己的英文加進來 */
export const add = (more) => Object.assign(EN, more);
export const en = () => now === 'en';
export const setLang = (v) => { now = v === 'en' ? 'en' : 'zh'; };
export const locale = () => (en() ? 'en-GB' : 'zh-TW');

/** 介面文字。{名稱} 換成 vars 裡的值；要放進 HTML 的值，呼叫的人先跳脫。 */
export function t(zh, vars) {
  const text = en() ? EN[zh] ?? zh : zh;
  return vars ? text.replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all) : text;
}

const CJK = /[\u3400-\u9fff]/;
/** 官方名稱、地址和手冊原文保留中文。英文介面裡標明是中文，螢幕閱讀器才會換成中文發音。 */
export const zh = (text) => (en() && CJK.test(text ?? '') ? `<span lang="zh-Hant">${esc(text)}</span>` : esc(text));

export const meters = (m) => (en() ? formatDistance(m).replace('公尺', 'm').replace('公里', 'km') : formatDistance(m));

/* 照念用的拼音。只用在自動產生的座標和幾句固定的話 */
const DIGITS = ['líng', 'yī', 'èr', 'sān', 'sì', 'wǔ', 'liù', 'qī', 'bā', 'jiǔ'];
export const pinyin = (n) => [...String(n)].map((c) => (c === '.' ? 'diǎn' : DIGITS[c])).join(' ');

/** 寫死在 index.html 的字。data-t 換內容，data-t-label、data-t-placeholder 換屬性；中文原文記在 WeakMap。 */
const original = new WeakMap();
export function applyStatic(root = document) {
  for (const el of root.querySelectorAll('[data-t], [data-t-label], [data-t-placeholder]')) {
    if (!original.has(el)) original.set(el, { text: el.textContent, label: el.getAttribute('aria-label'), placeholder: el.getAttribute('placeholder') });
    const was = original.get(el);
    if ('t' in el.dataset) el.textContent = t(was.text);
    if ('tLabel' in el.dataset) el.setAttribute('aria-label', t(was.label));
    if ('tPlaceholder' in el.dataset) el.setAttribute('placeholder', t(was.placeholder));
  }
}
