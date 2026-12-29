// 搜尋「怎麼做」：查手冊的第一個動作和各節。只負責找到地方，顯示的文字一律是手冊原句。
import { norm } from './util.js';

const read = (path, item) => ({ path, item }); // 手冊的「章/節」；item 是要先給看的那一條裡的字
const act = (when) => ({ when }); // 「第一個動作」表格的那一列
/* 常用說法對到手冊的哪裡，由上往下第一個符合的為準。答非所問比找不到更危險，所以常見的說法都明寫，不靠字面比對。
   第四個值 true：兩種情況的做法相反，按送出不直接打開第一條。
   第三個值 true：手冊只有沾到邊的內容，要同時說明沒有這一項並給 119。這時只列明寫的那幾條，按送出也不打開。 */
export const ROUTES = [
  [/海嘯|海水.{0,6}退|海邊.*(搖|地震)|地震.*(海邊|海灘|港口)/, [act('海邊強烈搖晃、海水急退'), read('海岸/海嘯')]],
  // 地震：先看傷勢和瓦斯，再看人在哪裡，沒說就給室內的做法
  [/(地震|餘震).*(流血|出血|失血)/, [act('大量出血'), act('地震停了以後'), read('地震/搖完之後')]],
  [/(地震|餘震).*瓦斯|瓦斯.*(地震|餘震)/, [read('地震/搖完之後', '聞到瓦斯味'), read('戰時撤離與移動/出門前', '聞到瓦斯味')]],
  [/(地震|餘震).*(空襲|地下室|防空|避難|收容)|(空襲|地下室|防空|避難|收容).*(地震|餘震)/, [read('地震/和空襲不一樣', '地下室'), act('地震時在室內')]],
  ...[[/電梯/, '地震時在電梯裡'], [/開車|車上|車內/, '地震時在開車'], [/床|睡/, '地震時在床上'], [/廁所|浴室|洗澡/, '地震時在廁所或浴室'], [/廚房|煮|爐|關火/, '地震時在廚房'], [/山上|山區|登山|爬山|步道|落石/, '地震時在山區'],
    [/戶外|室外|路上|騎樓/, '地震時在戶外'], [/輪椅|行動不便/, '地震時坐輪椅'], [/受困|被困|困住|壓住|倒塌/, '地震後被困住'], [/後(?!龍|壁)|停了|搖完/, '地震停了以後']]
    .map(([re, when]) => [new RegExp(`(地震|餘震).*(${re.source})|(${re.source}).*(地震|餘震)`), [act(when), read('地震/搖晃的時候'), read('地震/搖完之後')]]),
  [/國家級警報/, [act('收到地震的國家級警報'), act('警報 1 長 2 短，或看到閃光、聽到爆炸'), read('地震/收到地震的國家級警報')], false, true], // 地震和空襲都可能，讓人自己選
  [/地震|餘震|房子.*搖|搖晃/, [act('地震時在室內'), read('地震/地震的第一個動作'), read('地震/搖晃的時候'), read('地震/搖完之後')]],
  [/未爆彈|炸彈|手榴彈|可疑物/, [act('看到未爆彈'), read('戰時求生/未爆彈與地雷')]],
  [/地雷|雷區/, [act('懷疑站在雷區'), read('戰時求生/未爆彈與地雷')]],
  [/毒氣|化武|化學|毒瓦斯/, [act('化學物質'), read('戰時求生/化學與核災害')]],
  [/核爆|核彈|核災|輻射|落塵/, [act('核爆或輻射落塵'), read('戰時求生/化學與核災害')]],
  [/瓦斯.*爆|氣爆/, [read('戰時撤離與移動/出門前', '聞到瓦斯味')], true],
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
  [/槍傷|中彈|刺傷|砍|斷(手(?!機)|腳|指|掌|肢)|截肢/, [act('大量出血')], true],
  [/割傷|刀傷|擦傷|割到/, [act('大量出血'), read('戰時長期野外生活/傷口', '沖洗')]],
  [/流血|失血|止血|出血|噴血/, [act('大量出血'), read('戰時求生/大量出血')]],
  [/一氧化碳|燒炭/, [read('避難/火', '一氧化碳')], true], // 只有怎麼避免，沒有中毒後的處理
  [/瓦斯|漏氣/, [read('戰時撤離與移動/出門前', '聞到瓦斯味')]],
  [/菇|野菜/, [read('食物：不採、不食', '已經吃下')]],
  [/吃錯|誤食/, [read('食物：不採、不食', '已經吃下')], true],
  [/中毒/, [read('食物：不採、不食', '已經吃下'), read('避難/火', '一氧化碳'), act('化學物質')], true],
  [/中暑|熱衰竭|熱傷害/, [read('山區/熱傷害')]],
  [/溺水/, [act('溺水者沒有呼吸'), read('溪谷/溺水')]],
  [/心肺復甦|cpr|(沒有?|停止)(呼吸|心跳)/i, [act('溺水者沒有呼吸'), read('溪谷/溺水')], true],
  [/落水|落海|掉到海|掉進海/, [read('海岸/落海'), act('溺水者沒有呼吸')]],
  [/離岸流|沖走|海流/, [act('被離岸流帶走'), read('海岸/離岸流')]],
  [/火災|失火|起火|著火|火燒/, [read('戰時撤離與移動/走還是留', '起火')], true],
  [/颱風/, [read('海岸/瘋狗浪', '颱風'), read('溪谷/溪水暴漲'), read('溪谷/土石流')], true],
  [/停電/, [read('戰時撤離與移動/出門前', '停電')], true],
  [/淹水|水災|洪水/, [read('戰時撤離與移動/走還是留', '淹水')], true],
  [/(水|溪|井).*(農藥|污染|汙染|油)/, [read('找水與淨水/處理', '煮沸去不掉')]],
  [/尿|海水|喝酒/, [read('找水與淨水/不能喝')]],
  [/(喝|飲).*(水|溪|河)|水.*(喝|飲)|淨水|口渴|缺水|沒水|漂白水|濾水/, [read('找水與淨水/處理', '煮沸最可靠'), read('找水與淨水/不能喝'), read('找水與淨水/先後順序')]],
  [/沙洲|困.*(岩石|石頭|溪|河)|(溪|河).*困/, [read('溪谷/溪水暴漲', '困在岩石')]],
  [/溪水|暴漲|山洪/, [act('溪水變濁、漂來枝葉'), read('溪谷/溪水暴漲')]],
  [/凍傷/, [act('發抖、口齒不清、走不穩')], true],
  [/失溫|凍僵|好冷|很冷|發抖/, [act('發抖、口齒不清、走不穩'), read('失溫/處置'), read('失溫/判斷')]],
  [/高山症|高山病|高山.*(暈|痛|喘|吐|累)/, [act('高山上走路不穩、休息時仍喘'), read('山區/高山症')]],
  [/呼吸困難|喘/, [act('蜂螫後呼吸困難'), act('高山上走路不穩、休息時仍喘')], true],
  [/失散|走失|走散|走丟|找不到家人/, [read('戰時撤離與移動/和家人失散'), act('迷路')]],
  [/迷路|迷失/, [act('迷路'), read('山區/迷路')]],
  [/拉肚子|腹瀉/, [read('戰時長期野外生活/腹瀉')]],
  [/斷網|沒有?訊號|沒有?網路|收不到/, [read('求救/沒有訊號時'), read('戰時求生/平時先做')]],
];
/* 手冊沒有教的急症和災害：先說沒有並給 119，而且不列字面上剛好碰到的內容。
   搜「燙傷」列出失溫的「加熱軀幹」、搜「被壓住」列出止血的「用力壓住」，都會害人。 */
const ABSENT = /骨折|扭傷|脫臼|昏|暈|(失去|沒有?|無)意識|叫不醒|休克|噎|哽|嗆|窒息|勒(住|到|頸|脖)|濃煙|抽搐|癲癇|中風|心臟病|心肌|胸痛|過敏|氣喘|糖尿病|低血糖|臨盆|分娩|羊水|生小孩|^生產$|撞傷|車禍|墜|摔|跌|壓(住|到|傷)|受困|被困|困在|電梯|山崩|倒塌|翻船|沉船|車.*(落水|掉.*水|泡水)|(身|衣服|頭髮).*(著火|起火)/;
// 這幾種連「沒有呼吸」「發抖」這類做法都不能套：觸電要先斷電，燙傷不能加熱，喝下毒物不能照淨水的做法
const NEVER = /燒傷|燙(傷|到)|燒燙|(水|油|湯).*燙|灼傷|水泡|觸電|觸到電|電到|被電(?!話)|漏電|電擊|^(農藥|殺蟲劑|除草劑|老鼠藥)|(農藥|殺蟲劑|除草劑|老鼠藥)中毒|(被|噴|潑|沾|誤).*(農藥|殺蟲劑|除草劑|老鼠藥)|(喝|吞|吃).*(漂白水|消毒水|農藥|清潔劑|洗碗精|洗衣|鹽酸|酒精|汽油|電池)|(喝|吞|吃錯|誤食).*藥/;
// 說的是手冊有教的情況，例如「溺水昏倒」「中暑暈倒」「蜂螫過敏」
const COVERED = /蜂|中暑|熱衰竭|熱傷害|高山|溺水|失溫|水母|沙洲|困.*(岩石|石頭|溪|河)|(溪|河).*困/;
// 手冊的地震一章有寫這幾種，前面有「地震」時不算手冊沒有。骨折、昏倒這些還是算
const QUAKE = /受困|被困|困(在|住)|電梯|山崩|倒塌|壓住/g;
const missing = (q) => ABSENT.test(/地震|餘震/.test(q) ? q.replace(QUAKE, '') : q);
// 同時還有這些情況時，那一條照樣給
const ALSO = [[/流血|失血|止血|出血|噴血/, '大量出血'], [/爆炸|空襲|飛彈|轟炸/, '附近正在爆炸'], [/(沒有?|停止)(呼吸|心跳)/, '溺水者沒有呼吸']];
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

/** 回傳 { hits, absent, sure }。
 *  absent：手冊沒有這一項，畫面要先給 119。sure：第一條就是在講這件事，按送出可以直接打開。 */
export function findGuide(hb, text, limit = 4) {
  index ??= build(hb);
  const whole = norm(text).replace(/黃昏/g, ''), q = whole.replace(FILLER, '');
  if (!q) return { hits: [], absent: false, sure: false };
  const same = [...index.first.values()].find((x) => x.head === whole); // 照打標題就先給那一條
  const never = NEVER.test(whole);
  if (!same && (never || (missing(whole) && !COVERED.test(whole)))) {
    const also = ALSO.filter(([re, when]) => re.test(whole) && !(never && when === '溺水者沒有呼吸'));
    return { hits: also.map(([, when]) => index.first.get(when)), absent: true, sure: false };
  }
  const route = ROUTES.find(([re]) => re.test(whole));
  let hits, sure = !!route && !route[3];
  if (route) {
    hits = route[1].map((t) => {
      if (t.when) return index.first.get(t.when);
      const x = index.path(t.path);
      return card(x, t.item && x.items.find((i) => i.includes(t.item)), true);
    });
  } else hits = rank([...index.first.values()].filter((x) => !x.head.startsWith('地震')), q).slice(0, 2); // 只打「廚房」「山區」的人不一定在問地震
  if (same) { hits = [same, ...hits.filter((h) => h !== same)]; sure = true; }
  else if (route?.[2]) return { hits, absent: true, sure: false };
  const seen = (x) => hits.some((h) => h.type === 'read' && h.chapter === x.chapter && h.section === x.section);
  const tables = /^(出事先做這五件事|遇襲當下)$/; // 已經直接列出那一條，不用再列整張表
  const parts = rank(index.parts, q);
  // 沒有對照的說法，標題就是這幾個字才算在講這件事。只在內文碰到，或像「鳳山區公所」剛好含有「山區」，都讓人自己選
  // 只剩一個字太含糊：「被電」去掉「被」會對到「電話怎麼打」
  if (!route) { const top = hits[0] ?? parts[0]; sure = !!same || (q.length > 1 && !!top && (top.head.includes(q) || (q.includes(top.head) && q.length - top.head.length <= 2))); }
  for (const x of parts) {
    if (hits.length >= limit) break;
    if (seen(x) || (hits.length && tables.test(x.title))) continue;
    hits.push(card(x, x.head.includes(q) ? null : x.items.find((i) => norm(i).includes(q))));
  }
  const minor = hits.length > 0 && hits.every((h) => MINOR.test(h.title));
  return { hits, absent: minor, sure: sure && !minor };
}
