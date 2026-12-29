// 搜尋「怎麼做」：查手冊的第一個動作和各節。只負責找到地方，文字一律用手冊原句。
import { norm } from './util.js';

// 常用說法對到手冊用字。只用來找，不會顯示
const SAME = [[/流血|失血|止血/g, '大量出血'], [/中暑|熱衰竭/g, '熱傷害'], [/心肺復甦|CPR/gi, '按壓加吹氣'], [/凍僵|好冷|著涼/g, '失溫'], [/狗咬|貓咬|猴子|狂犬病?/g, '動物抓咬'], [/炸彈|手榴彈/g, '未爆彈'], [/空襲|飛彈/g, '空襲'], [/毒氣|化武/g, '化學物質'], [/迷路|走失/g, '迷路'], [/虎頭蜂|蜂叮|蜜蜂/g, '虎頭蜂'], [/瓦斯/g, '瓦斯'], [/喝水|飲水|水.{0,4}喝|生水/g, '找水'], [/蛇/g, '毒蛇'], [/毒菇|香菇|野菇|蘑菇/g, '菇'], [/拉肚子/g, '腹瀉'], [/高山病/g, '高山症'], [/落水/g, '落海'], [/輻射|核彈/g, '核爆']];
const FILLER = /有人|如果|怎麼辦|怎麼做|怎麼|如何|處理|急救|被|了|我|的|？|\?|，|。/g;

const plain = (html) => { const t = document.createElement('template'); t.innerHTML = html.replace(/<\/(td|th|li|p|h3)>/g, '。$&'); return norm(t.content.textContent); };
const MINOR = /^(來源互相矛盾|尚未查證|法規界線|常見但錯誤的做法)$/; // 查證資料排最後，先給做法
// 字在內文裡時，附上那一句，不然只看標題不知道有沒有找對
function excerpt(body, q) {
  const at = body.indexOf(q);
  if (at < 0) return '';
  const from = Math.max(body.lastIndexOf('。', at) + 1, at - 16);
  return `${body.slice(from, from + 42).replace(/^[，、：。）]+/, '').replace(/。。+/g, '。')}…`;
}
let index = null;
function build(hb) {
  const first = new Map();
  for (const s of Object.values(hb.scenarios)) for (const [when, act] of s.first) first.set(when, { type: 'first', title: when, sub: act, head: norm(when), body: norm(act) });
  const parts = hb.chapters.flatMap((c) => [
    { type: 'read', chapter: c.id, section: -1, title: c.title, sub: '手冊', head: norm(c.title), body: plain(c.html) },
    ...c.sections.map((s, i) => ({ type: 'read', chapter: c.id, section: i, title: s.title, sub: `手冊：${c.title}`, head: norm(s.title), body: plain(s.html) })),
  ]);
  return { first: [...first.values()], parts };
}
const pairs = (q) => (q.length < 3 ? [q] : Array.from({ length: q.length - 1 }, (_, i) => q.slice(i, i + 2)));

export function findGuide(hb, text, limit = 4) {
  index ??= build(hb);
  const bare = norm(text).replace(FILLER, '');
  if (!bare) return [];
  const words = [bare, ...SAME.filter(([re]) => { re.lastIndex = 0; return re.test(bare); }).map(([, w]) => w)];
  const score = (x) => (MINOR.test(x.title) ? -45 : 0) + Math.max(...words.map((q) => {
    if (x.head.includes(q)) return 100 + q.length / x.head.length;
    // 標題的字全在問句裡，例如「虎頭蜂螫到」找「虎頭蜂」
    if (x.head.length > 1 && q.includes(x.head)) return 90;
    if (q.length > 1 && x.body.includes(q)) return 50 + Math.min(20, x.body.split(q).length);
    const two = pairs(q), hit = (s) => two.filter((p) => s.includes(p)).length / two.length;
    return q.length > 2 && hit(x.head) >= 0.5 ? 40 + hit(x.head) * 10 : 0;
  }));
  const rank = (list) => list.map((x) => ({ x, s: score(x) })).filter((h) => h.s > 0).sort((a, b) => b.s - a.s).map((h) => h.x);
  const first = rank(index.first).slice(0, 2);
  const tables = /^(出事先做這五件事|遇襲當下)$/; // 已經直接列出那一條，不用再列整張表
  const parts = rank(index.parts.filter((x) => !(first.length && tables.test(x.title)))).slice(0, limit - first.length).map((x) => {
    // 「常見但錯誤的做法」只給標題：摘一句出來會被當成該做的事
    const said = MINOR.test(x.title) || words.some((q) => x.head.includes(q) || q.includes(x.head)) ? '' : words.map((q) => excerpt(x.body, q)).find(Boolean);
    return said ? { ...x, sub: `${x.sub}。${said}` } : x;
  });
  return [...first, ...parts];
}
