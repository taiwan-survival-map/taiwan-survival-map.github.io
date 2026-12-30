// 演練的進度：哪天該再練、出哪一題。只有使用者答應「記住進度」後才寫進這支手機，程式沒有上傳的路徑。
// 存的是每座烽火台練到第幾級、下次日期、上次出的題號，以及翻過的小卡。不含位置，也不含選了什麼答案。
export const KEY = 'survival-drill.v1'; // 不用約定的 survival-map. 開頭，「只清約定」才不會刪到
export const STEPS = [1, 7, 21, 60]; // 答對後隔幾天再考。依間隔複習研究的比例取整數
export const ROUNDS = 2; // 一天兩輪，之後可以玩但不加進度
const DAY = 864e5, RETEST = 21;

const utc = (iso) => Date.parse(`${iso}T00:00:00Z`);
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const plus = (iso, days) => new Date(utc(iso) + days * DAY).toISOString().slice(0, 10);
export const between = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(utc(v)) ? v : null);

export const empty = () => ({ schema_version: 1, skills: {}, cards: [], day: null, rounds: 0 });
// 讀進來的內容一律檢查。手機日期往回調時，把「未來」的紀錄拉回今天，才不會等到天荒地老
export function normalize(raw, now) {
  const out = empty();
  for (const [id, p] of Object.entries(raw?.skills ?? {})) {
    const step = Math.min(STEPS.length, Math.max(0, Math.trunc(Number(p?.step)) || 0));
    let last = date(p?.last), due = date(p?.due);
    if (!last || !due) continue;
    if (last > now) { last = now; due = plus(now, 1); }
    if (between(now, due) > STEPS.at(-1)) due = plus(now, STEPS.at(-1));
    out.skills[id] = { step, due, last, last_variant: String(p.last_variant ?? ''), kept: p.kept === true };
  }
  out.cards = [...new Set((Array.isArray(raw?.cards) ? raw.cards : []).filter((c) => /^card-\d{2}$/.test(c)))];
  if (raw?.day === now) { out.day = now; out.rounds = Math.max(0, Math.trunc(Number(raw.rounds)) || 0); }
  return out;
}
export function read(now) {
  try { const t = localStorage.getItem(KEY); return t ? normalize(JSON.parse(t), now) : null; } catch { return null; }
}
export function write(save) { try { localStorage.setItem(KEY, JSON.stringify(save)); return true; } catch { return false; } }
export function forget() { try { localStorage.removeItem(KEY); } catch { /* 沒有東西可刪 */ } }
export function canStore() { try { localStorage.setItem(`${KEY}.try`, '1'); localStorage.removeItem(`${KEY}.try`); return true; } catch { return false; } }

// 答完一題後的新進度。提早重玩不加速；答錯退一級，但點亮過就不會熄；一天最多升降一次
export function answer(p, skill, variant, right, now) {
  const was = p ?? { step: 0, due: null, last: null, last_variant: '', kept: false };
  const next = { ...was, last: now, last_variant: variant };
  if (!right) return { ...next, due: plus(now, 1), step: was.last === now ? was.step : Math.max(was.step - 1, Math.min(was.step, 1)) };
  if (was.due && now < was.due) return next;
  const step = Math.min(was.step + 1, STEPS.length);
  return { ...next, step, due: plus(now, STEPS[step - 1]), kept: was.kept || (variant === skill.test && !!was.last && between(was.last, now) >= RETEST) };
}
// 重測題平時不出，隔 21 天以上才拿出來；平時的題目照順序輪流
export function variant(skill, p, now) {
  if (p?.last && between(p.last, now) >= RETEST && p.last_variant !== skill.test) return skill.test;
  return skill.practice[(skill.practice.indexOf(p?.last_variant) + 1) % skill.practice.length];
}
export const isDue = (p, now) => !!p?.due && p.due <= now;
export const LEVELS = ['還沒點亮', '點燃了', '記得了', '換情境也會', '隔一個月還會'];
export const level = (p) => (!p ? 0 : p.kept ? 4 : Math.min(p.step, 3));

const shuffle = (list, random) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};
export { shuffle };
// 一輪最多三題。先出到期的，再出沒練過的，最後才是還沒到期的。動作相反的兩座一定連著出
export function makeRound(bank, save, now, scenario = null, random = Math.random) {
  const at = (s) => save.skills[s.id], mine = (s) => scenario && s.id.startsWith(`${scenario}-`);
  // 正在等 21 天重測的最後才拿來湊數，免得提早看到就測不出「隔一個月還會」
  const rank = (s) => (isDue(at(s), now) ? 0 : !at(s) ? 1 : at(s).step === 3 ? 3 : 2);
  const order = bank.skills.map((s, i) => ({ s, i })).sort((a, b) => !!mine(b.s) - !!mine(a.s) || rank(a.s) - rank(b.s)
    || (at(a.s)?.due ?? '').localeCompare(at(b.s)?.due ?? '') || a.i - b.i).map((x) => x.s);
  const drill = (id) => bank.drills.find((d) => d.id === id), out = [];
  const add = (s) => { if (!out.some((r) => r.skill === s)) out.push({ skill: s, d: drill(variant(s, at(s), now)) }); };
  const talk = scenario ? shuffle(bank.drills.filter((d) => d.scenario === scenario && d.kind === 'discuss'), random)[0] : null;
  const room = talk ? 2 : 3;
  for (const s of order) {
    if (out.length >= room || (!scenario && out.length && rank(s) === 3)) break; // 寧可少出一兩題，也不提早用掉等重測的
    const other = bank.skills.find((x) => x.id === s.opposite);
    if (!other) add(s);
    else if (out.length + 2 <= room) { const [a, b] = bank.skills.indexOf(s) < bank.skills.indexOf(other) ? [s, other] : [other, s]; add(a); add(b); }
  }
  if (talk) out.push({ skill: null, d: talk });
  return out;
}
// 下一次要回來的日子：幾天後、有幾座
export function nextVisit(save, now) {
  const dues = Object.values(save.skills).map((p) => (p.due < now ? now : p.due)).sort();
  return dues.length ? { days: between(now, dues[0]), n: dues.filter((d) => d === dues[0]).length } : null;
}
