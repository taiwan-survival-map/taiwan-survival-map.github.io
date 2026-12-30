// 演練的英文，不開瀏覽器：文字沒有漏、兩種語言同一套題目、整輪走完每個畫面都沒有夾到中文、來源都列得出來。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { DRILL_EN } from '../site/drill/en.js';
import { LEVELS } from '../site/drill/progress.js';
import { EN } from '../site/js/en.js';
import { setLang } from '../site/js/i18n.js';
import { FULL_BANK, SITE } from './site.mjs';

const HAN = /[\u3400-\u9fff]/, holes = (s) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort().join();
const json = async (f) => JSON.parse(await readFile(f, 'utf8'));
const ZH = await json(FULL_BANK), ENG = await json(`${SITE}/drill/bank.en.json`), HANDBOOK = await json(`${SITE}/data/handbook.json`);
const RECENT = new Date(Date.now() - 5 * 864e5).toISOString().slice(0, 10);
const base = { ...EN }; // drill.js 載入後會把演練的英文加進 EN

test('演練畫面的每一句中文都有英文，填空一樣，沒有夾中文，也沒有多餘的', async () => {
  const code = (await readFile(`${SITE}/drill/drill.js`, 'utf8')).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const used = new Set([...code.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]));
  [...LEVELS, '✓ 對', '△ 少一步', '✕ 會出事', '木盤', '銅盤', '烽火盤', '假設你在這裡', 'A 點'].forEach((x) => used.add(x));
  assert.deepEqual([...used].filter((x) => !(x in DRILL_EN) && !(x in base)), [], '沒有英文');
  assert.deepEqual(Object.keys(DRILL_EN).filter((x) => !used.has(x)), [], '沒有用到');
  assert.deepEqual(Object.keys(DRILL_EN).filter((x) => x in base), [], '和 js/en.js 重複');
  for (const [k, v] of Object.entries(DRILL_EN)) { if (k !== '英文題目的說明') assert.equal(holes(v), holes(k), k); assert.ok(!HAN.test(v), v); }
});

// 只夠 drill.js 用的假網頁：記住每次畫了什麼，按鈕用 dataset 直接觸發
function fakePage(files) {
  const drawn = [], handlers = {};
  const node = () => new Proxy({ dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, style: {}, set innerHTML(v) { drawn.push(v); this.html = v; }, get innerHTML() { return this.html ?? ''; } }, {
    get: (o, k) => (k in o ? o[k] : k === 'firstChild' ? node() : k === 'querySelector' || k === 'closest' ? () => node() : k === 'querySelectorAll' ? () => [] : k === 'insertAdjacentHTML' ? (_, v) => drawn.push(v) : k === 'setAttribute' ? (a, v) => { if (a === 'aria-label') drawn.push(v); } : k === 'addEventListener' ? (e, f) => { handlers[e] = f; } : () => {}),
  });
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  globalThis.document = { title: 'map', body: node(), head: node(), createElement: node, querySelector: () => node(), addEventListener() {}, removeEventListener() {} };
  globalThis.addEventListener = () => {}; globalThis.removeEventListener = () => {};
  globalThis.fetch = async (url) => { const f = files[url.split('/').at(-1)]; if (!f) throw new Error('offline'); return { ok: true, json: async () => structuredClone(f) }; };
  return { drawn, store, last: () => drawn.at(-1), press: (dataset) => handlers.click({ target: { closest: () => ({ dataset, textContent: '' }) } }) };
}
const api = (more = {}) => ({ scenarios: HANDBOOK.scenarios, version: HANDBOOK.version, view: { stage: () => ({ show() {}, end() {} }) }, db: { towns: [] }, data: {}, onExit() {}, openKit() {}, ...more });
let n = 0;
const fresh = () => import(`../site/drill/drill.js?${++n}`);
const words = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ');

for (const lang of ['en', 'zh']) {
  test(`${lang}：每題每個選項都畫得出來，烽火台、小卡、結果都在；英文畫面沒有中文`, async () => {
    setLang(lang);
    const page = fakePage({ 'bank.json': ZH, 'bank.en.json': ENG }), seen = new Set();
    const drill = await fresh();
    const tab = await drill.overview(api()); page.drawn.push(tab);
    assert.equal(tab.match(/<li class/g).length, ZH.skills.length); assert.match(tab, lang === 'en' ? /Start a round/ : /開始一輪（3 題）/);
    const setups = new Map(ZH.drills.map((d) => [lang === 'en' ? ENG.drills[d.id].setup : d.setup, d]));
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    await drill.open(api()); page.press({ act: 'safe' });
    for (let k = 0; k < 3000 && seen.size < ZH.drills.reduce((a, d) => a + d.options.length, 0); k++) {
      if (k % 7 === 0) page.store.clear(); else if (k % 7 < 5) { // 隔很久再回來，重測題才會出
        page.store.set('survival-drill.v1', JSON.stringify({ schema_version: 1, cards: [], day: null, rounds: 0, skills: Object.fromEntries(ZH.skills.map((s) => [s.id, { step: k % 3 ? 3 : 1, last: k % 3 ? '2026-01-01' : RECENT, due: '2026-02-01', last_variant: [...s.practice, ...(s.extra ?? [])][k % (s.extra ? 3 : 2)], kept: false }])) }));
      }
      page.press({ act: 'again' }); page.press(k % 6 ? { scenario: ['war', 'quake', 'mountain', 'river', 'coast'][k % 5] } : { act: 'go' });
      if (/drill-q/.test(page.last())) page.press({ act: 'nomap' });
      for (let i = 0; i < 3 && !/class="card"|data-act="again"/.test(page.last()); i++) {
        const shown = page.last(), d = [...setups].find(([s]) => shown.includes(esc(s)) || shown.includes(s))?.[1];
        assert.ok(d, words(shown).slice(0, 120));
        page.press({ act: 'think' });
        const order = [...page.last().matchAll(/data-option="(\d)">([^<]*)</g)], unseen = order.findIndex((o) => !seen.has(`${d.id}:${o[2]}`)), pick = Math.max(0, unseen);
        seen.add(`${d.id}:${order[pick][2]}`); page.press({ option: String(pick) });
        if (lang === 'en') {
          assert.ok(/Checked against|What each source says/.test(page.last()), d.id);
          for (const [, url] of page.last().matchAll(/href="([^"]+)"/g)) assert.match(url, /^https:\/\//);
          assert.ok(!/undefined|\[object/.test(page.last()), d.id);
        }
        if (d.id === 'war-23') { // 煙迎面飄來：要記住的那句不能是同一座的「往上風處離開」
          const said = page.last().match(/<div class="ifthen">[\s\S]*?<\/div>/)[0];
          assert.match(said, lang === 'en' ? /drifting towards you[\s\S]*walk into it\. Go into the nearest building/ : /朝你飄來[\s\S]*不要迎著走。進最近的建築/);
          assert.ok(!/往上風處離開|into the wind/.test(said));
        }
        page.press({ act: 'next' });
      }
      if (/class="card"/.test(page.last())) { page.press({ act: 'flip' }); page.press({ act: 'result' }); }
      assert.match(page.last(), lang === 'en' ? /Drill over: \d right out of \d scored/ : /演練結束：計分的 \d 題對了 \d 題/);
      page.press({ act: k % 2 ? 'keep' : 'nokeep' });
    }
    assert.equal(seen.size, ZH.drills.reduce((a, d) => a + d.options.length, 0), '有選項沒出過');
    assert.ok(!page.drawn.some((h) => /undefined|\[object/.test(h)));
    if (lang === 'en') assert.deepEqual([...new Set(page.drawn.map(words).filter((x) => HAN.test(x)).map((x) => x.match(/.{0,20}[\u3400-\u9fff]+.{0,20}/)[0]))], []);
    else assert.ok(page.drawn.some((h) => /手冊「[^」]+」原句/.test(h)));
  });
}

test('兩種語言共用進度；英文沒下載到時中文照樣能練；中文收起來或改過的，英文也不出', async () => {
  setLang('zh');
  let page = fakePage({ 'bank.json': ZH });
  let drill = await fresh();
  assert.match(await drill.overview(api()), /點亮烽火台/);
  setLang('en'); await assert.rejects(drill.overview(api()));
  // 同一份進度，換語言還在
  page = fakePage({ 'bank.json': ZH, 'bank.en.json': ENG }); drill = await fresh();
  page.store.set('survival-drill.v1', JSON.stringify({ schema_version: 1, cards: ['card-01'], day: null, rounds: 0, skills: { 'coast-rip': { step: 2, last: '2026-12-01', due: '2099-01-01', last_variant: 'coast-02', kept: false } } }));
  assert.match(await drill.overview(api()), /Lit: 1 of 11/); setLang('zh'); assert.match(await drill.overview(api()), /亮了 1 座，共 11 座/);
  // 中文先收起來的，英文寫明哪幾座不出
  const part = { ...ZH, paused: ['毒氣'], skills: ZH.skills.filter((s) => s.id !== 'war-gas'), drills: ZH.drills.filter((d) => !['war-02', 'war-21', 'war-22', 'war-23'].includes(d.id)) };
  setLang('en'); fakePage({ 'bank.json': part, 'bank.en.json': ENG }); drill = await fresh();
  const text = words(await drill.overview(api())); assert.match(text, /Not available in English at the moment: Poison gas\./); assert.match(text, /each beacon is one action/i);
  // 手冊版本不同就不出題
  fakePage({ 'bank.json': ZH, 'bank.en.json': { ...ENG, handbook: 'old' } }); drill = await fresh();
  assert.match(await drill.overview(api()), /The questions need an update/);
  setLang('zh');
});
