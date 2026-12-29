// 英文版的做法、報案用語和搜尋。內容在 data/en.json，由 01_src/build_english.py 檢查過來源才放進來。
// 查不到英文依據的句子保留中文，並用英文標明還沒有核對過的英文版。
import { db } from './data.js';
import { meters, pinyin } from './i18n.js';
import { esc } from './util.js';

const eng = () => db.english;
const han = (text) => `<span lang="zh-Hant">${esc(text)}</span>`;
const day = () => new Date(`${eng().checked}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const cites = (ids) => (ids.length ? ` <span class="src">(${ids.map((id) => { const [label, url] = eng().sources[id]; return `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`; }).join(', ')})</span>` : '');
// 同一個單位的兩個頁面，名稱相同時只列一次
const labels = (lines) => [...new Set(lines.flatMap((x) => x.src ?? []).map((id) => eng().sources[id][0]))].join(', ');
const only = (text) => `${han(text)} <span class="only">Chinese only: we found no English source to check this against yet.</span>`;
const line = (x) => (x.zh ? only(x.zh) : `${esc(x.en)}${cites(x.src)}`);
const list = (lines) => `<ul>${lines.map((x) => `<li>${line(x)}</li>`).join('')}</ul>`;
const notice = () => `<p class="warn">The English wording is ours, checked on ${day()} against the pages named with each line. It is not an official translation. No native English speaker or medical professional has reviewed it yet. In an emergency, do what the 119 dispatcher tells you.</p>`;

/* ---------- 做法 ---------- */
export function guideHtml(scenario, first) {
  const { topics } = eng();
  const near = [...topics.filter((x) => x.scenarios.includes(scenario)), ...topics.filter((x) => !x.scenarios.includes(scenario))];
  return `<ul class="first">${first.map(([when, act]) => {
    const x = eng().first[when];
    if (!x) return `<li><b>${han(when)}</b>${only(act)}</li>`;
    return `<li><b>${esc(x.title)}</b>${x.lines.map((l) => (l.zh ? only(l.zh) : esc(l.en))).join(' ')}<small class="src">Checked against: ${esc(labels(x.lines))}</small></li>`;
  }).join('')}</ul>
    ${notice()}
    <h3>First aid and other dangers</h3>${near.map((x) => `<details><summary>${esc(x.title)}</summary>${list(x.lines)}${timer(x.id)}</details>`).join('')}`;
}

/** 卡片編號：急救主題是 id，第一個動作是「when:」加中文列名。 */
const first = (id) => (id.startsWith('when:') ? eng().first[id.slice(5)] : null);
const topic = (id) => eng().topics.find((x) => x.id === id);
export const has = (id) => !!(first(id) ?? topic(id));
/** 卡片對應的中文手冊位置，切回中文或按「中文手冊」時打開 */
export const sectionOf = (id) => topic(id)?.section ?? topic(first(id)?.topic)?.section ?? null;
export const forSection = (chapter, section) => eng().topics.find((x) => x.section === `${chapter}/${section}`)?.id ?? null;
const timer = (id) => (id === 'lightning' ? '<div class="row"><button class="btn" type="button" data-kit="thunder">Thunder timer: wait the full 30 minutes</button></div>' : '');
export function cardHtml(id) {
  const x = first(id) ?? topic(id), more = first(id)?.topic;
  return `<div class="head"><h2>${esc(x.title)}</h2><button class="btn" type="button" data-do="back">Back</button></div>
    ${list(x.lines)}${timer(id)}
    <div class="row"><a class="btn sos" href="tel:119">Call 119</a><button class="btn" type="button" data-do="report">Give your location</button></div>
    ${more ? `<div class="row"><button class="btn" type="button" data-card="${more}">More: ${esc(topic(more).title)}</button></div>` : ''}
    <div class="row"><button class="btn" type="button" data-do="chinese">Handbook page in Chinese</button></div>${notice()}`;
}

/* ---------- 報位置 ---------- */
export const callsHtml = () => `<ul class="quiet calls">${eng().calls.map((x) => `<li>${line(x)}</li>`).join('')}</ul>`;

const spoken = (at) => [`北緯 ${at.lat.toFixed(5)}，東經 ${at.lng.toFixed(5)}。`, `Běi wěi ${pinyin(at.lat.toFixed(5))}. Dōng jīng ${pinyin(at.lng.toFixed(5))}.`];
export function showHtml(place, at) {
  const [text, sound] = spoken(at), town = db.towns.find((x) => x.county + x.name === place);
  return `<div class="show"><h3>Show this, or read it to 119</h3>
    <p class="say" lang="zh-Hant">${esc(`我在${place ? `${place}，` : ''}${text}`)}</p>
    <p class="quiet">Say it: <span lang="zh-Latn">Wǒ zài${town ? ` ${esc(town.countyEn)}, ${esc(town.en)}` : ''}. ${sound}</span></p>
    <p class="quiet">It means: I am ${town ? `in ${esc(town.en)}, ${esc(town.countyEn)}, ` : ''}at the latitude and longitude above.</p></div>`;
}
// 我們自己寫的短句，不是引用
const PHRASES = [
  ["I don't speak Chinese.", '我不會說中文。', 'Wǒ bú huì shuō Zhōngwén.'],
  ['Please call 119 for me.', '請幫我打 119。', 'Qǐng bāng wǒ dǎ yī yī jiǔ.'],
  ['Someone is hurt.', '有人受傷。', 'Yǒu rén shòu shāng.'],
  ["Someone isn't breathing.", '有人沒有呼吸。', 'Yǒu rén méi yǒu hū xī.'],
  ['Someone was bitten by a snake.', '有人被蛇咬。', 'Yǒu rén bèi shé yǎo.'],
  ['Someone is drowning.', '有人溺水。', 'Yǒu rén nì shuǐ.'],
  ["I'm lost in the mountains.", '我在山上迷路了。', 'Wǒ zài shān shàng mí lù le.'],
  ["There's a fire.", '失火了。', 'Shī huǒ le.'],
];
export const phrasesHtml = () => `<h3>Then tell them</h3><ul>${eng().say.map((x) => `<li>${line(x)}</li>`).join('')}<li>On a trail: its name, and the number on the last distance marker</li></ul>
    <h3>Phrases to show or read aloud</h3><ul class="phrases">${PHRASES.map(([a, b, c]) => `<li>${esc(a)}<b lang="zh-Hant">${b}</b><span class="quiet" lang="zh-Latn">${c}</span></li>`).join('')}</ul>`;
export const shareText = (town, at) => `I am ${town ? `in ${town.en}, ${town.countyEn}, ` : ''}at latitude ${at.lat.toFixed(5)}, longitude ${at.lng.toFixed(5)}${at.accuracy ? `, accurate to about ${meters(at.accuracy)}` : ''}.`;

/* ---------- 搜尋 ---------- */
const act = (when) => `when:${when}`;
const NONE = /broken|fractur|sprain|dislocat|\bburn|scald|chok|\bstroke|heart|chest|seizure|epilep|unconscious|faint|collaps|passed out|asthma|electr|\bfire\b|smoke|overdos|suicid|pregnan|\bfell\b|\bfall|crash|accident|head injur|concuss/;
// 地震：和 find.js 一樣，先看傷勢和瓦斯，再看人在哪裡，沒說就給室內的做法
const SHAKE = /earth ?quake|after ?shock|tremor|\bquake|(ground|house|building|room|floor).*\bshak|\bshak.*(ground|house|building|room|floor)/;
const TRAPPED = /trapped|stuck|buried|rubble|collaps|pinned/;
// q 同時提到地震和 re；test 給 ROUTES.find 用
const quake = (re) => ({ test: (q) => SHAKE.test(q) && re.test(q.replace(new RegExp(SHAKE, 'g'), ' ')) });
/* 由上往下第一個符合的為準。寫法和 find.js 的 ROUTES 一樣：常見說法都明寫，不靠字面猜。
   字串是英文卡片，陣列是只有中文的手冊段落。第三個值 true：只沾到邊，要先給 119。 */
export const ROUTES = [
  [quake(/bleed|blood/), [act('大量出血'), act('地震停了以後')]],
  [{ test: (q) => SHAKE.test(q) && NONE.test(q.replace(TRAPPED, '')) }, [], true],
  [quake(/\bgas\b/), ['quake']],
  [quake(/coast|beach|shore|\bsea\b|seaside|ocean|harbou?r|tsunami/), [act('海邊強烈搖晃、海水急退')]],
  [quake(/elevator|\blift\b/), [act('地震時在電梯裡'), act('地震後被困住')]],
  [quake(/shelter|basement|air ?raid/), [act('地震時在室內'), 'quake']],
  [quake(/alert|warning|alarm/), [act('收到地震的國家級警報')]],
  [quake(/driv|\bcar\b|highway|motorway|scooter/), [act('地震時在開車')]],
  [quake(/\bbed\b|sleep|asleep/), [act('地震時在床上')]],
  [quake(/toilet|bathroom|shower|\bbath\b/), [act('地震時在廁所或浴室')]],
  [quake(/kitchen|stove|cooking/), [act('地震時在廚房')]],
  [quake(/mountain|hik(e|ing)|trail|cliff|slope|landslide|rock ?fall/), [act('地震時在山區')]],
  [quake(/wheel ?chair|disab|mobility/), [act('地震時坐輪椅')]],
  [quake(TRAPPED), [act('地震後被困住')]],
  [quake(/out ?doors?|\boutside\b|street/), [act('地震時在戶外'), act('地震時在室內')]],
  [quake(/\bafter\b|stopped|\bover\b/), [act('地震停了以後'), 'quake']],
  [SHAKE, [act('地震時在室內'), 'quake']],
  [/(phone|emergency|presidential|national) .*alert|alert .*phone/, [act('收到地震的國家級警報'), act('警報 1 長 2 短，或看到閃光、聽到爆炸')], true],
  [/tsunami|(sea|ocean|water) (is |has )?(suddenly )?(pull|reced|went|going|goes) ?(back|out|ing)?/, [act('海邊強烈搖晃、海水急退')]],
  [/unexploded|\buxo\b|\bbombs?\b|grenade/, [act('看到未爆彈')]],
  [/mine ?field|land ?mine/, [act('懷疑站在雷區')]],
  [/gas leak|smell(s|ing)? (of )?gas|natural gas/, [['戰時撤離與移動/出門前']], true],
  [/poison(ous)? gas|chemical|tear gas|nerve (gas|agent)|toxic/, [act('化學物質')]],
  [/nuclear|radiation|radioactive|fall ?out/, [act('核爆或輻射落塵')]],
  [/air ?raid|missile|siren|bombing|rocket|\bdrones?\b|\bwar\b|air strike/, [act('警報 1 長 2 短，或看到閃光、聽到爆炸'), act('附近正在爆炸')]],
  [/explo|shelling|blast|artillery/, [act('附近正在爆炸'), act('警報 1 長 2 短，或看到閃光、聽到爆炸')]],
  [/soldier|military|\barmy\b|troops|\btanks?\b/, [act('看到軍隊')]],
  [/detain|arrest|check ?point|interrogat|stopped by/, [act('被攔下盤查或拘留')]],
  [/struck by lightning|lightning str(ike|uck)/, ['lightning'], true],
  [/lightning|thunder/, ['lightning']],
  [/jelly ?fish|man o.? ?war|bluebottle/, ['jellyfish']],
  [/snake|viper|cobra|krait|venom/, [act('蛇咬'), 'snake']],
  [/anaphyla|epi ?pen|epinephrine|allerg/, [act('蜂螫後呼吸困難'), 'sting'], true],
  [/\bbees?\b|wasp|hornet|\bst(ing|ung|ings)\b/, ['sting', act('蜂螫後呼吸困難')]],
  [/\bbears?\b/, [['山區/台灣黑熊']], true],
  [/\b(dog|cat|monkey|animal|bat|macaque|ferret)s?\b|rabies|\bbit(e|es|ten)?\b|scratch/, ['bite']],
  [/bleed|blood|\bcuts?\b|wound|tourniquet|stab/, [act('大量出血'), 'bleeding']],
  [/heat ?-?(stroke|exhaustion|cramp|illness)|sun ?stroke|over ?heat/, ['heat']],
  [/altitude|mountain sick|\b(hace|hape|ams)\b/, [act('高山上走路不穩、休息時仍喘'), 'altitude']],
  [/hypotherm|freezing|frozen|shiver|(very|too|so) cold|\bcold\b/, [act('發抖、口齒不清、走不穩'), 'hypothermia']],
  [/drown/, [act('溺水者沒有呼吸'), 'drowning']],
  [/\bcpr\b|(not|isn.?t|stopped) breath|no (pulse|breath)|rescue breath|cardiac|heart ?beat/, ['drowning'], true],
  [/rip ?(current|tide)|under ?tow|swept (away|out)/, [act('被離岸流帶走')]],
  [/flood|(river|stream|creek)|rising water|muddy/, [act('溪水變濁、漂來枝葉')]],
  [/\blost\b|can.?t find (the|my) (way|trail)/, [act('迷路')]],
  [/driving|\bin (a|the|my) car\b/, [act('正在開車')]],
  // 還沒有英文做法的急症：不拿字面接近的來充數，例如 stroke 不能帶到中暑
  [NONE, [], true],
  [/(drink|safe|clean|purify|boil|filter)\w* .*water|water .*(drink|safe|purif|filter)|thirst|dehydrat/, [['找水與淨水/處理']]],
  [/mushroom|(ate|eaten|eat) .*(plant|berr|poison)/, [['食物：不採、不食/']], true],
];
const norm = (s) => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
/** 回傳 { hits, absent, sure, known }。absent 是 true 時，畫面先給 119；sure 是按送出可以直接打開；known 是對照表有寫。chapterAt 把「章/節」換成手冊位置。 */
export function find(text, chapterAt) {
  const q = norm(text), route = ROUTES.find(([re]) => re.test(q));
  const card = (id) => {
    const x = first(id) ?? topic(id);
    return x && { type: 'card', card: id, title: x.title, sub: first(id) ? x.lines.map((l) => l.en ?? l.zh).join(' ') : `First aid and other dangers. ${x.lines[0].en ?? ''}` };
  };
  const chinese = ([path]) => {
    const [chapter, section] = path.split('/'), at = chapterAt(chapter, section);
    return at && { type: 'read', chapter: at[0], section: at[1], title: section || chapter, sub: 'Handbook page, only in Chinese so far' };
  };
  let hits = route ? route[1].map((x) => (Array.isArray(x) ? chinese(x) : card(x))).filter(Boolean) : [];
  const guessed = !route && q.length > 2;
  if (guessed) hits = eng().topics.filter((x) => norm(x.title).includes(q)).map((x) => card(x.id));
  return { hits, known: !!route, sure: !!route && !route[2] && hits.length > 0, absent: !hits.length || guessed || !!route?.[2] };
}
/** 英文地名：「Daan」「taipei city」都找得到，只比字首，免得急救用字碰巧對到地名 */
const flat = (s) => s.toLowerCase().replace(/[’'\s-]/g, '');
export function towns(text) {
  const q = flat(text);
  if (q.length < 3) return [];
  return db.towns.filter((x) => flat(x.en).startsWith(q) || flat(x.countyEn).startsWith(q) || flat(`${x.en}${x.countyEn}`).startsWith(q)).slice(0, 6);
}
