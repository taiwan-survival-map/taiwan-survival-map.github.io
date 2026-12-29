// 個人資料只存在這支手機的瀏覽器（localStorage），程式沒有任何上傳的路徑。
// 每次寫入前都重新讀一次，兩個分頁才不會互相蓋掉。讀不出來的內容會另外留著，不會被空白覆蓋。
export const PREFIX = 'survival-map.';
const KEY = `${PREFIX}v2`, OLD = `${PREFIX}v1`, BROKEN = `${PREFIX}broken`;
export const SCENARIOS = ['war', 'quake', 'mountain', 'river', 'coast'];
export const CONTACTS = 3;

const text = (v) => (typeof v === 'string' ? v : '');
const empty = () => ({ schema_version: 2, scenario: 'war', places: [null, null, null], phone: '', contacts: [], note: '', last_backup_at: null, text_size: 'standard' });
function place(p) {
  const lat = Number(p?.lat), lng = Number(p?.lng);
  return p && lat > 19 && lat < 29 && lng > 115 && lng < 126 ? { lat, lng, name: text(p.name) } : null;
}
export function normalize(raw) {
  // 第一版只有一位聯絡人，欄位名稱也不同
  const contacts = Array.isArray(raw.contacts) ? raw.contacts : [{ name: raw.contactName, phone: raw.contactPhone }];
  const list = contacts.slice(0, CONTACTS).map((c) => ({ name: text(c?.name), phone: text(c?.phone) }));
  while (list.length && !list.at(-1).name && !list.at(-1).phone) list.pop();
  return {
    ...empty(),
    scenario: SCENARIOS.includes(raw.scenario) ? raw.scenario : 'war',
    places: [0, 1, 2].map((i) => place(raw.places?.[i])),
    phone: text(raw.phone), contacts: list, note: text(raw.note),
    text_size: raw.text_size === 'large' ? 'large' : 'standard',
    last_backup_at: Number.isNaN(Date.parse(raw.last_backup_at ?? '')) ? null : raw.last_backup_at,
    ...(raw.lang === 'en' ? { lang: 'en' } : {}), // 中文是預設，不另外存
  };
}

let state = empty();
let saved = true;

function parse(raw) {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? normalize(v) : null;
  } catch { return null; }
}
// 讀出目前存的內容。壞掉的先搬到另一格，搬成功才從原位拿掉。
function read() {
  for (const key of [KEY, OLD]) {
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    const got = parse(raw);
    if (got) return got;
    const before = localStorage.getItem(BROKEN);
    if (before !== raw) localStorage.setItem(BROKEN, before ? `${before}\n${raw}` : raw);
    localStorage.removeItem(key);
  }
  return null;
}
export function load() {
  try { state = read() ?? state; saved = true; } catch { saved = false; }
  return state;
}
export const get = () => state;
export function update(change) {
  // 上次沒存成功時，記憶體裡的比較新，不能被舊的存檔蓋掉
  if (saved) try { state = read() ?? state; } catch { /* 不能讀就用記憶體裡的 */ }
  state = { ...state, ...change(state) };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    localStorage.removeItem(OLD);
    saved = true;
  } catch { saved = false; }
  return saved;
}
export const set = (patch) => update(() => patch);
export const setPlace = (i, value) => update((s) => ({ places: s.places.map((p, n) => (n === i ? value : p)) }));
export const setContact = (i, patch) => update((s) => ({
  contacts: Array.from({ length: Math.max(s.contacts.length, i + 1) }, (_, n) => ({ name: '', phone: '', ...s.contacts[n], ...(n === i ? patch : {}) })),
}));
export function clear() {
  state = { ...empty(), scenario: state.scenario, text_size: state.text_size, ...(state.lang ? { lang: state.lang } : {}) };
  try { Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k)); } catch { /* 無痕模式沒有東西可刪 */ }
}
export const canSave = () => saved;
export function broken() { try { return localStorage.getItem(BROKEN); } catch { return null; } }
export function dropBroken() { try { localStorage.removeItem(BROKEN); } catch { /* 沒有東西可刪 */ } }
