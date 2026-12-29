// 搜尋「怎麼做」：查手冊的第一個動作和各節。只負責找到地方，顯示的文字一律是手冊原句。
import { norm } from './util.js';

const read = (path, item) => ({ path, item }); // 手冊的「章/節」；item 是要先給看的那一條裡的字
const act = (when) => ({ when }); // 「第一個動作」表格的那一列
/* 常用說法對到手冊的哪裡，由上往下第一個符合的為準。答非所問比找不到更危險，所以常見的說法都明寫，不靠字面比對。
   第三個值 true：手冊只有沾到邊的內容，要同時說明沒有這一項並給 119。 */
export const ROUTES = [
  [/海嘯|海水.{0,6}退|海邊.*搖/, [act('海邊強烈搖晃、海水急退'), read('海岸/海嘯')]],
  [/地震/, [act('海邊強烈搖晃、海水急退')], true],
  [/未爆彈|炸彈|手榴彈|可疑物/, [act('看到未爆彈'), read('戰時求生/未爆彈與地雷')]],
  [/地雷|雷區/, [act('懷疑站在雷區'), read('戰時求生/未爆彈與地雷')]],
  [/毒氣|化武|化學|毒瓦斯/, [act('化學物質'), read('戰時求生/化學與核災害')]],
  [/核爆|核彈|核災|輻射|落塵/, [act('核爆或輻射落塵'), read('戰時求生/化學與核災害')]],
  [/爆炸|炮擊|砲擊/, [act('附近正在爆炸'), act('警報 1 長 2 短，或看到閃光、聽到爆炸'), read('戰時求生/空襲時')]],
  [/空襲|飛彈|轟炸|警報|導彈|戰機/, [act('警報 1 長 2 短，或看到閃光、聽到爆炸'), act('附近正在爆炸'), read('戰時求生/警報怎麼聽'), read('戰時求生/空襲時')]],
  [/軍隊|士兵|軍人|坦克/, [act('看到軍隊'), read('戰時求生/遇到軍隊')]],
  [/盤查|拘留|臨檢|檢查哨|被抓(走|去|$)/, [act('被攔下盤查或拘留'), read('被盤查或拘留/被攔下時')]],
  [/雷打|打到雷|雷擊|雷劈/, [read('避難/打雷', '能進建築')], true], // 只有怎麼躲，沒有被擊中後的處理
  [/打雷|落雷|閃電|雷聲|雷雨/, [read('避難/打雷', '能進建築')]],
  [/蛇/, [act('蛇咬'), read('山區/毒蛇')]],
  [/蜂/, [act('蜂螫後呼吸困難'), read('山區/虎頭蜂')]],
  [/熊/, [read('山區/台灣黑熊')]],
  [/水母/, [read('海岸/水母')]],
  [/(狗|貓|猴|動物).*(咬|抓)|(咬|抓).*(狗|貓|猴)|^(野|流浪)?狗$|猴子|狂犬/, [read('山區/動物抓咬', '馬上沖洗')]],
  [/割傷|刀傷|擦傷|割到/, [act('大量出血'), read('戰時長期野外生活/傷口', '沖洗')]],
  [/流血|失血|止血|出血|噴血/, [act('大量出血'), read('戰時求生/大量出血')]],
  [/一氧化碳|燒炭/, [read('避難/火', '一氧化碳')]],
  [/瓦斯|漏氣/, [read('戰時撤離與移動/出門前', '聞到瓦斯味')]],
  [/菇|野菜|吃錯|誤食/, [read('食物：不採、不食', '已經吃下')]],
  [/中毒/, [read('食物：不採、不食', '已經吃下'), read('避難/火', '一氧化碳'), act('化學物質')], true],
  [/中暑|熱衰竭|熱傷害/, [read('山區/熱傷害')]],
  [/溺水/, [act('溺水者沒有呼吸'), read('溪谷/溺水')]],
  [/心肺復甦|cpr|(沒有?|停止)(呼吸|心跳)/i, [act('溺水者沒有呼吸'), read('溪谷/溺水')], true],
  [/落水|落海|掉到海|掉進海/, [read('海岸/落海'), act('溺水者沒有呼吸')]],
  [/離岸流|沖走|海流/, [act('被離岸流帶走'), read('海岸/離岸流')]],
  [/尿|海水|喝酒/, [read('找水與淨水/不能喝')]],
  [/(喝|飲).*(水|溪|河)|水.*(喝|飲)|淨水|口渴|缺水|沒水|漂白水|濾水/, [read('找水與淨水/處理', '煮沸最可靠'), read('找水與淨水/不能喝'), read('找水與淨水/先後順序')]],
  [/溪水|暴漲|山洪/, [act('溪水變濁、漂來枝葉'), read('溪谷/溪水暴漲')]],
  [/失溫|凍僵|凍傷|好冷|很冷|發抖/, [act('發抖、口齒不清、走不穩'), read('失溫/處置'), read('失溫/判斷')]],
  [/高山症|高山病/, [act('高山上走路不穩、休息時仍喘'), read('山區/高山症')]],
  [/失散|走失|走散|走丟|找不到家人/, [read('戰時撤離與移動/和家人失散'), act('迷路')]],
  [/迷路|迷失/, [act('迷路'), read('山區/迷路')]],
  [/拉肚子|腹瀉/, [read('戰時長期野外生活/腹瀉')]],
  [/斷網|沒有?訊號|沒有?網路|收不到/, [read('求救/沒有訊號時'), read('戰時求生/平時先做')]],
];
// 手冊沒有教的急症和災害：不管字面上碰到什麼，都先說沒有並給 119
const ABSENT = /骨折|扭傷|脫臼|燒燙傷|燒傷|燙傷|燙到|觸電|電到|昏|暈|火災|失火|起火|著火|噎|哽|抽搐|癲癇|中風|心臟|胸痛|過敏|氣喘|撞傷|車禍|墜落|摔/;
const FILLER = /有人|如果|怎麼辦|怎麼做|怎麼|如何|處理|急救|被|了|我|的|？|\?|，|。/g;
const MINOR = /^(來源互相矛盾|尚未查證|法規界線|常見但錯誤的做法)$/; // 查證資料排最後，先給做法

const parse = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.content; };
let index = null;
function build(hb) {
  const first = new Map();
  for (const s of Object.values(hb.scenarios)) for (const [when, what] of s.first) first.set(when, { type: 'first', title: when, sub: what, head: norm(when) });
  const part = (c, i, title, html) => {
    const items = [...parse(html).querySelectorAll('li, tr, p')].filter((e) => !e.querySelector('li')).map((e) => (e.matches('tr') ? [...e.cells].map((x) => x.textContent.trim()).join('：') : e.textContent.trim()));
    return { type: 'read', chapter: c.id, section: i, title, from: i < 0 ? '手冊' : `手冊：${c.title}`, head: norm(title), items, body: norm(items.join('\n')) };
  };
  const parts = hb.chapters.flatMap((c) => [part(c, -1, c.title, c.html), ...c.sections.map((s, i) => part(c, i, s.title, s.html))]);
  const at = new Map(hb.chapters.flatMap((c) => [[c.title, `${c.id}/-1`], ...c.sections.map((s, i) => [`${c.title}/${s.title}`, `${c.id}/${i}`])]));
  const byId = new Map(parts.map((p) => [`${p.chapter}/${p.section}`, p]));
  return { first, parts, path: (p) => byId.get(at.get(p)) };
}

// 摘整條的開頭，在句號斷開：從中間切會把「不要」切掉
function quote(text) {
  if (text.length <= 64) return text;
  const stop = text.lastIndexOf('。', 64);
  return stop > 8 ? text.slice(0, stop + 1) : `${text.slice(0, 62)}…`;
}
// 對照表指到的那一條整條給，只拿掉句尾的來源名稱
const full = (text) => text.replace(/（[^（）]*(署|局|中心|部|公園|步道|組織|處|會|指引|Ready\.gov)[^（）]*）/g, '');
function card(x, said, whole = false) {
  // 「常見但錯誤的做法」只給標題：摘一句出來會被當成該做的事
  const item = MINOR.test(x.title) ? null : said;
  return { type: x.type, title: x.title, chapter: x.chapter, section: x.section, sub: item ? `${x.from}。${whole ? full(item) : quote(item)}` : x.from };
}

const pairs = (q) => (q.length < 3 ? [q] : Array.from({ length: q.length - 1 }, (_, i) => q.slice(i, i + 2)));
function score(x, q) {
  const less = MINOR.test(x.title) ? 45 : 0;
  if (x.head.includes(q)) return 100 + q.length / x.head.length - less;
  if (x.head.length > 1 && q.includes(x.head)) return 90 - less; // 標題的字全在問句裡
  if (q.length > 1 && x.body?.includes(q)) return 50 + Math.min(20, x.body.split(q).length) - less;
  const two = pairs(q), hit = two.filter((p) => x.head.includes(p)).length / two.length;
  return q.length > 2 && hit >= 0.5 ? 40 + hit * 10 - less : 0;
}
const rank = (list, q) => list.map((x) => ({ x, s: score(x, q) })).filter((h) => h.s > 0).sort((a, b) => b.s - a.s).map((h) => h.x);

/** 回傳 { hits, absent }。absent 是 true 時，手冊沒有這一項，畫面要先給 119。 */
export function findGuide(hb, text, limit = 4) {
  index ??= build(hb);
  const whole = norm(text), q = whole.replace(FILLER, '');
  if (!q) return { hits: [], absent: false };
  const route = ROUTES.find(([re]) => re.test(whole));
  let hits;
  if (route) {
    hits = route[1].map((t) => {
      if (t.when) return index.first.get(t.when);
      const x = index.path(t.path);
      return card(x, t.item && x.items.find((i) => i.includes(t.item)), true);
    });
  } else hits = rank([...index.first.values()], q).slice(0, 2);
  const same = [...index.first.values()].find((x) => x.head === whole); // 照打標題就先給那一條
  if (same) hits = [same, ...hits.filter((h) => h !== same)];
  const seen = (x) => hits.some((h) => h.type === 'read' && h.chapter === x.chapter && h.section === x.section);
  const tables = /^(出事先做這五件事|遇襲當下)$/; // 已經直接列出那一條，不用再列整張表
  for (const x of rank(index.parts, q)) {
    if (hits.length >= limit) break;
    if (seen(x) || (hits.length && tables.test(x.title))) continue;
    hits.push(card(x, x.head.includes(q) ? null : x.items.find((i) => norm(i).includes(q))));
  }
  return { hits, absent: (route ? !!route[2] : ABSENT.test(whole)) || (hits.length > 0 && hits.every((h) => MINOR.test(h.title))) };
}
