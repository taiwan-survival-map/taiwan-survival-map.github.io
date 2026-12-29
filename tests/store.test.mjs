// 約定的存放：升級、壞檔、兩個分頁。每次匯入模組都帶不同參數，等於開一個新分頁。
import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';

const V1 = 'survival-map.v1', V2 = 'survival-map.v2', BROKEN = 'survival-map.broken';
let blocked = false, n = 0;
class Storage {
  getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }
  setItem(k, v) { if (blocked) throw new Error('QuotaExceededError'); this[k] = String(v); }
  removeItem(k) { delete this[k]; }
}
beforeEach(() => { blocked = false; globalThis.localStorage = new Storage(); });
const tab = async () => { const s = await import(`../site/js/store.js?tab=${++n}`); s.load(); return s; };
const stored = () => JSON.parse(localStorage.getItem(V2));

test('從 v1 升級到 v2，欄位沒有遺失', async () => {
  const places = [{ lat: 25.04, lng: 121.54, name: '公園' }, null, { lat: 23.5, lng: 120.4, name: '外婆家' }];
  const note = '備'.repeat(900); // 舊版沒有字數上限，升級不能截掉
  localStorage.setItem(V1, JSON.stringify({ scenario: 'river', places, phone: '0912555001', contactName: '測試聯絡人', contactPhone: '02-5550-0100', note }));
  const s = await tab();
  s.set({ scenario: 'coast' });
  assert.deepEqual(stored(), { schema_version: 2, scenario: 'coast', places, phone: '0912555001', contacts: [{ name: '測試聯絡人', phone: '02-5550-0100' }], note, last_backup_at: null, text_size: 'standard' });
  assert.equal(localStorage.getItem(V1), null);
});

for (const [name, key] of [['v1', V1], ['v2', V2]]) {
  test(`${name} 壞掉時保留原始內容，不會被空白覆蓋`, async () => {
    const raw = '{"phone":"0912555001","note":"x"';
    localStorage.setItem(key, raw);
    const s = await tab();
    s.set({ scenario: 'war' });
    assert.equal(s.broken(), raw);
    assert.equal((await tab()).broken(), raw);
    s.dropBroken();
    assert.equal(s.broken(), null);
  });
}

test('連續壞兩次，兩份原始內容都留著', async () => {
  localStorage.setItem(V2, '{壞一'); await tab();
  localStorage.setItem(V2, '{壞二');
  assert.equal((await tab()).broken(), '{壞一\n{壞二');
});

test('兩個分頁各改一個欄位，兩個都留下', async () => {
  const a = await tab(), b = await tab();
  a.set({ phone: '0912555001' }); b.set({ note: 'B' });
  a.setPlace(0, { lat: 25, lng: 121, name: '甲' }); b.setPlace(2, { lat: 24, lng: 121, name: '乙' });
  a.setContact(0, { name: '一' }); b.setContact(1, { phone: '119' }); a.setContact(0, { phone: '02' });
  const s = stored();
  assert.equal(s.phone, '0912555001'); assert.equal(s.note, 'B');
  assert.deepEqual(s.places.map((p) => p?.name), ['甲', undefined, '乙']);
  assert.deepEqual(s.contacts, [{ name: '一', phone: '02' }, { name: '', phone: '119' }]);
});

test('不能存的時候會說，而且打過的字還在畫面上', async () => {
  localStorage.setItem(V2, JSON.stringify({ phone: '舊電話', note: '' }));
  const s = await tab();
  blocked = true;
  assert.equal(s.set({ phone: '0912555001' }), false);
  assert.equal(s.set({ note: '備註' }), false);
  assert.equal(s.canSave(), false);
  assert.equal(s.get().phone, '0912555001');
  blocked = false;
  assert.equal(s.set({ scenario: 'coast' }), true);
  assert.equal(stored().phone, '0912555001'); assert.equal(stored().note, '備註');
});

test('清除約定只刪本站的內容', async () => {
  const s = await tab();
  s.set({ phone: '0912555001' }); localStorage.setItem(BROKEN, 'x'); localStorage.setItem('other-site', '1');
  s.clear();
  assert.deepEqual(Object.keys(localStorage), ['other-site']);
  assert.equal(s.get().phone, '');
});
