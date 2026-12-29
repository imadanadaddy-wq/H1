// 덤브액션 (형 2026-12-26 "대사를 vcw에 저장해 놓고 불러오는 건 어때요", "그런 채팅을 학습하고"): 대사 나눠 주기 · 형 대사 · 배운 말 · 덤브 일지 · 지금 모드 시키기 · 주간 순위.
// 무슨 말을 언제 할지는 hyeong AIO가 정해요. 여기서는 말을 모아 두고, 누가 무엇을 했는지 적어 두기만 해요.
// 마을에서 노는 것 (형 2026-12-27 "절대 마을에서 20% 이상 안 일어나게끔 이건 절대값으로, 그 안에서 내가 더 조절"): 여기서도 게임에서도 20%를 넘는 값은 안 받아요
// 모두 합쳐 8시간에 몇 번까지 (형 2026-12-27 "8시간에 한 3번 정도 일어날까 말까"): 세고 막는 것은 게임(hyeong AIO 060_budget.lua)이 하고, 여기서는 그 숫자만 정해요
// talk.json = 형 대사 · 배운 말 · 빈도 (작음). talk/YYYY-MM-DD.jsonl = 덤브 일지 (한국 날짜, 한 줄에 하나, 14일)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const B = require('./bank.js'), Names = require('./names.js');

const RATES = ['low', 'normal', 'high'], MODES = ['show', 'talk', 'hunt'], KEEP_DAYS = 14, SAID_MS = 30 * 60000, KST = 9 * 3600e3, TZ = { east: 'America/New_York', west: 'America/Los_Angeles', eu: 'Europe/London', kr: 'Asia/Seoul' }, SAID_MAX = 20, LEARN_MS = 3600000, POOL_MAX = 3000, OLD_MS = 45 * 864e5;
const TOWN_MAX = 20, COUNT = 3, COUNT_MAX = 10, LEVELS = { off: 0, low: 0.35, normal: 1, high: 2.2 };
// 따로 조절하는 행동. 마을은 [관종모드, 수다모드]일 때 뽑힐 몫 (hyeong AIO 060_town.lua의 WHO), 사냥은 차례가 왔을 때 뽑힐 몫 (060_budget.lua의 ACTS).
// 게임과 같은 숫자이고, 화면에 몇 %인지 보여 줄 때만 써요
const ACTS = [
  ['sit', 'town', '앉아서 쉬기', 10, 18], ['crowd', 'town', '이야기하는 데 끼기', 12, 18], ['beside', 'town', '남 옆에 앉기', 9, 17], ['poke', 'town', '엎드려서 남의 뒤 치기', 17, 3], ['high', 'town', '높은 데서 구경', 12, 7], ['flap', 'town', '파닥파닥', 11, 5],
  ['follow', 'town', '졸졸 따라가기', 11, 5], ['fm', 'town', '자유시장에서 점프점프', 9, 7], ['forgot', 'town', '가게로 되돌아가기', 5, 11], ['broke', 'town', '돈 없다고 하기', 4, 9], ['again', 'town', '상점 닫았다가 다시 열기', 6, 6], ['train', 'town', '기차놀이', 0, 0, null, 2.5],
  ['slip', 'hunt', '한 대 더 치기', 16], ['lvup', 'hunt', '레벨업 액션', 14], ['face', 'hunt', '표정', 12], ['rope', 'hunt', '괜히 줄 타기', 12], ['shy', 'hunt', '떨어지고 민망해하기', 8], ['miss', 'hunt', '점프 놓치고 민망해하기', 8], ['hi', 'hunt', '들어와서 인사', 8], ['bye', 'hunt', '떠나기 전 인사', 8], ['ks', 'hunt', '몬스터를 뺏겼을 때', 8], ['solo', 'hunt', '혼잣말', 6], ['chat', 'hunt', '내 캐릭터끼리 대화', 20],
].map(([k, at, ko, a, b, , own]) => ({ k, at, ko, ...(at === 'town' ? { show: a, talk: b, ...(own ? { pct: own } : {}) } : { part: a }) })), ACT = new Set(ACTS.map((x) => x.k));
// 배운 말을 넣을 곳: 앞에서부터 맞는 것 하나. 여기에 없고 낱말이 둘 넘으면 이야깃거리(꺼내는 말)로
const SPOT = [['gratz', /^(gz|gratz|grats|congrats|congratz)\b/, 4], ['thanks', /^(ty|thx|thanks|tyvm)\b/, 4], ['wb', /^(wb|welcome back)\b/, 3], ['brb', /^(brb|bbl|bbs)\b/, 4], ['back', /^(back|im back|re)$/, 3],
  ['cya', /^(bye|cya|gn|later|peace|good night|gotta go|gtg)\b/, 5], ['hi', /^(hi|hey|hello|heya|yo|sup)\b/, 3], ['rip', /^(rip|oof|f)\b/, 3], ['gj', /^(gj|gg|good run|nice run)\b/, 4], ['gogo', /^(gogo|lets go|ready)\b/, 4],
  ['omg', /^(omg|wow|woah|whoa)\b/, 3], ['filler', /^(lol|haha|lmao|xd|hehe|same|true|nice|yea|yeah|yep|ikr|i know|fr)\b/, 3]];
// 남의 말에서 버리는 것 (hyeong AIO가 한 번 거르고, 여기서 한 번 더): 채널 · 자리 부탁, 사고팔기, 봇 이야기, 욕, 주소
const NEVER = /\b(cc|ch|chan|ks\w*|map|mine|gm|kys)\b|channel|leave|\bbot|macro|hack|cheat|script|\bauto|report|\bban|\b[bs]\s*>|\bwt[sb]|sell|buy|trade|meso|price|offer|fuck|shit|bitch|\bass\b|asshole|nigg|\bfag|retard|cunt|\bdick|pussy|\bsex|\brap[ei]|kill urself|whore|slut|nazi|hitler|\bgay|porn|suicide|http|www|\.com|discord|@/i;
const MINE_NO = /\b(cc|ch|chan|ks\w*)\b|channel|http|www|\.com|@/i;   // 형 대사에 들어가면 다른 내 캐릭터가 채널 부탁으로 알아듣거나 광고로 보일 말

module.exports = (dataDir, opt = {}) => {
  const Bad = opt.Bad || Error, names = opt.names || (() => []), F = path.join(dataDir, 'talk.json'), DIR = path.join(dataDir, 'talk');
  const base = B.parse(fs.readFileSync(path.join(__dirname, 'lines.txt'), 'utf8')), old = { say: base.say, talk: base.talk.filter((t) => !t.at) }, baseV = B.verOf(base), total = B.count(base);
  let st = { rate: 'normal', count: COUNT, learn: true, mine: [], pool: {}, pairs: {}, drop: [], go: [], mix: { all: null, cars: {} }, catch: {}, tz: 'east', town: { all: null, cars: {} }, acts: {} }, dirty = false;
  try { st = { ...st, ...JSON.parse(fs.readFileSync(F, 'utf8')) }; } catch { /* 처음 */ }
  const Nm = Names({ Bad, taken: opt.taken || names }); st.names = Nm.fix(st.names);
  const times = (n) => (Number.isInteger(n) && n >= 0 && n <= COUNT_MAX ? n : COUNT); st.count = times(st.count);
  const save = () => { fs.writeFileSync(F + '.tmp', JSON.stringify(st)); fs.renameSync(F + '.tmp', F); dirty = false; };
  const day = (t) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10), id = () => Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const hourOf = (now) => Number(new Intl.DateTimeFormat('en-US', { timeZone: TZ[st.tz] || TZ.east, hour: 'numeric', hourCycle: 'h23' }).format(now)), midnight = (now) => (Math.floor((now + KST) / 864e5) + 1) * 864e5 - KST;
  const words = (t) => B.norm(t).split(' ').filter(Boolean), short = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);

  /* ---------- 덤브 일지 ---------- */
  const last = new Map(), week = new Map(), recent = new Map(); let buf = new Map(), timer = null, said = [];   // last: CAR → 받은 데까지, week: 날짜 → CAR → 개수, recent: CAR → 최근 40줄
  const kindOf = (ko) => (/^“/.test(ko) ? 'say' : / 시작$/.test(ko) ? 'mode' : /^(마을|기차놀이|상점)/.test(ko) ? 'town' : /^표정/.test(ko) ? 'face' : 'act');
  function count(o) {
    const d = day(o.at); if (!week.has(d)) week.set(d, new Map()); const m = week.get(d), c = m.get(o.car) || { char: '', say: 0, face: 0, town: 0, act: 0, mode: 0 };
    c.char = o.char || c.char; c[kindOf(o.ko)]++; m.set(o.car, c);
    const r = recent.get(o.car) || []; r.push({ at: o.at, ko: o.ko, map: o.map }); recent.set(o.car, r.slice(-40));
  }
  function readDay(d) { try { return fs.readFileSync(path.join(DIR, d + '.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } }
  for (let k = 6; k >= 0; k--) for (const o of readDay(day(Date.now() - k * 864e5))) { count(o); last.set(o.car, { run: o.run, n: o.n }); }
  function flush() {
    timer = null; const b = buf; buf = new Map();
    try { fs.mkdirSync(DIR, { recursive: true }); for (const [d, rows] of b) fs.appendFileSync(path.join(DIR, d + '.jsonl'), rows.join('\n') + '\n'); } catch (e) { console.error('talk:', e.message); }
  }
  function note(car, char, map, ch, card, now) {
    const run = String(card.run ?? '').slice(0, 24), was = last.get(car), from = was && was.run === run ? was.n : 0; let top = from;
    for (const x of (Array.isArray(card.notes) ? card.notes : []).slice(-40)) {
      const n = Number(x && x.n), ko = x && typeof x.ko === 'string' ? x.ko.slice(0, 90) : ''; if (!(n > from) || !ko) continue;
      const o = { at: now - Math.max(0, Math.min(Number(x.ago) || 0, 86400)) * 1000, car, char, map: Number.isFinite(x.m) ? x.m : map ?? undefined, ...(ch != null ? { ch } : {}), ko, run, n }; top = Math.max(top, n); count(o);
      const d = day(o.at); if (!buf.has(d)) buf.set(d, []); buf.get(d).push(JSON.stringify(o));
      const m = /^“(.*)”$/.exec(ko); if (m) said.push({ at: o.at, car, t: m[1], k: B.norm(m[1]) });
    }
    last.set(car, { run, n: top }); if (buf.size && !timer) timer = setTimeout(flush, opt.flushMs || 3000);
    said = said.filter((x) => now - x.at < 2 * 3600e3).slice(-2000);
  }
  function tidy(now = Date.now()) {
    for (const [c, m] of Object.entries(st.mix.cars)) if (m.till != null && now >= m.till) { delete st.mix.cars[c]; dirty = true; }
    const cut = day(now - KEEP_DAYS * 864e5), old = day(now - 7 * 864e5); for (const d of week.keys()) if (d <= old) week.delete(d);
    try { for (const f of fs.readdirSync(DIR)) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) < cut) fs.rmSync(path.join(DIR, f), { force: true }); } catch { /* 아직 없음 */ }
  }

  /* ---------- 오늘 비율 (형 2026-12-27 "내가 그날의 %를 조율하면 변경되도록") ---------- */
  // 정한 것: 고른 캐릭터 것이 먼저, 없으면 모두의 것. till이 지나면 자동(랜덤)으로 돌아가요
  // 모두에게 정한 %는 상한이에요 (형 2026-12-27 "80:10:10으로 일괄 적용시 90:5:5같이 10을 넘지 않게끔 랜덤 조정"): 캐릭터마다, 날마다 0부터 그 %까지 하나를 뽑아요. 고른 캐릭터에게 정한 것은 그대로
  const dice = (key, cap) => crypto.createHash('sha1').update(key).digest().readUInt32BE(0) % (cap + 1);
  function mixOf(car, now) {
    for (const m of [st.mix.cars[car], st.mix.all]) if (m && (m.till == null || now < m.till)) {
      if (m.auto) return null; if (m !== st.mix.all) return m;
      const d = day(now), k = m.id + '/' + d + '/' + car; return { id: m.id + '/' + d, talk: dice(k + '/talk', m.talk), show: dice(k + '/show', m.show), till: m.till, cap: true };
    }
    return null;
  }
  // 장을 보고 나서 놀 확률 (0~20%). 모두에게 정한 것은 상한이라 캐릭터마다 · 날마다 0부터 그 %까지 뽑고, 고른 캐릭터에게 정한 것은 그대로. 안 정했으면 게임이 알아서 (그래도 20%까지)
  const cap = (n) => Math.max(0, Math.min(TOWN_MAX, Math.round(Number(n)) || 0));
  function townOf(car, now) {
    const m = st.town.cars[car] || st.town.all; if (!m || m.auto) return null; if (m !== st.town.all) return { pct: cap(m.pct) };
    return { pct: dice(m.id + '/' + day(now) + '/' + car + '/town', cap(m.pct)), cap: true };
  }
  // 실제로 그렇게 지냈는지: 보고 사이의 시간을 그때 모드에 더해요 (한국 날짜 하루치)
  const SHARE = path.join(DIR, 'today.json'), seenAt = new Map(); let share = { d: '', cars: {} }, shareDirty = false;
  try { const x = JSON.parse(fs.readFileSync(SHARE, 'utf8')); if (x && x.d && x.cars) share = x; } catch { /* 처음 */ }
  const saveShare = () => { if (!shareDirty) return; fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(SHARE + '.tmp', JSON.stringify(share)); fs.renameSync(SHARE + '.tmp', SHARE); shareDirty = false; };
  function spend(car, mode, now) {
    const i = ['hunt', 'talk', 'show'].indexOf(mode); if (i < 0) return; const was = seenAt.get(car), d = day(now); seenAt.set(car, now); if (share.d !== d) share = { d, cars: {} };
    const s = share.cars[car] = share.cars[car] || [0, 0, 0]; if (was && now > was) { s[i] += Math.min(60, (now - was) / 1000); shareDirty = true; }
  }

  /* ---------- 유행어: 캐릭터 이름마다 하나, 서로 안 겹치게 ---------- */
  const catchKey = (char) => String(char || '').trim().toLowerCase().slice(0, 24);
  function catchOf(char) {
    const k = catchKey(char), all = base.say.catch || []; if (!k || !all.length) return null; if (st.catch[k]) return st.catch[k].t;
    if (Object.keys(st.catch).length >= all.length) { const here = new Set(names().map(catchKey)); for (const [o, x] of Object.entries(st.catch)) if (!x.mine && !here.has(o)) delete st.catch[o]; }   // 다 나눠 줬으면 이제 없는 캐릭터 것부터 돌려받아요
    const used = new Set(Object.values(st.catch).map((x) => B.norm(x.t))), from = B.hash(k, 21) % all.length; let t = all[from];   // 게임이 혼자 고르는 것과 같은 자리에서 시작해요
    for (let i = 0; i < all.length; i++) { const x = all[(from + i) % all.length]; if (!used.has(B.norm(x))) { t = x; break; } }
    st.catch[k] = { t }; dirty = true; return t;
  }

  /* ---------- 오늘의 명대사: 여럿이 주고받은 것 가운데 재미있는 것부터 ---------- */
  const FUN = /mushroom|slime|snail|mushmom|pig|stump|potato|noodle|pizza|pancake|cake|soup|jelly|joke|secret|knock|dream|mom|nap|boo\b|rude|grandma|homework|bench|ghost|blob|moo|oink|boing|coat|legs|eyes|balrog|bald|wind|legend|hero|jail|crime|trust|betray|would u rather|would you rather/i, DULL = /^(lol|haha|lmao|xd|hehe|ok|k|ya|yea|yeah|same|true|nice|mhm|yup|hey|hi|busy|too busy|hello|anyone|anybody)\b.{0,14}$/i;
  function best(rows) {
    const says = rows.filter((x) => /^“/.test(x.ko)).map((x) => ({ at: x.at, car: x.car, char: x.char, map: x.map, ch: x.ch, t: x.ko.slice(1, -1) })).sort((a, b) => a.at - b.at), open = new Map(), chains = [], own = new Set(Object.values(st.catch).map((x) => B.norm(x.t)));
    for (const x of says) { const k = x.map + '/' + (x.ch ?? ''), c = open.get(k); if (c && x.at - c[c.length - 1].at <= 40000) c.push(x); else { const n = [x]; open.set(k, n); chains.push(n); } }
    const worth = (x) => (x.t[0] === '*' ? 0.6 : 0) + (FUN.test(x.t) ? 3 : 0) + (own.has(B.norm(x.t)) ? 2 : 0) + (DULL.test(x.t) ? -0.7 : x.t.length > 11 ? 0.8 : 0), out = [];
    for (const c of chains) {
      let top = null; for (let i = 0; i < c.length; i++) for (let n = 1; n <= 8 && i + n <= c.length; n++) {
        const w = c.slice(i, i + n), who = new Set(w.map((x) => x.car)).size; if (n > 1 && who < 2) continue;
        const v = w.reduce((s, x) => s + worth(x), 0) + (who > 1 ? 2 + who + Math.min(n, 6) * 0.5 : 0) - (w[0].t[0] === '*' ? 3 : 0) - (/^(hello|anyone|anybody|ok ignored|just me)/i.test(w[n - 1].t) ? 1.5 : 0); if (!top || v > top.v) top = { v, w };
      }
      if (top) out.push(top);
    }
    const had = new Set(); return out.sort((a, b) => b.v - a.v).filter((x) => { const k = B.norm(x.w[0].t); if (had.has(k)) return false; had.add(k); return true; }).slice(0, 8).map((x) => x.w);
  }
  let bestAt = 0, bestIs = null;
  function bestNow(now) {   // 오늘 것. 아직 없으면 가장 가까운 날 것
    if (bestIs && Math.abs(now - bestAt) < (bestIs.list.length ? 60000 : 10000)) return bestIs; bestAt = now; if (buf.size) flush();
    for (let k = 0; k < 4; k++) { const d = day(now - k * 864e5), list = best(readDay(d)); if (list.length) return (bestIs = { day: d, list }); }
    return (bestIs = { day: day(now), list: [] });
  }

  /* ---------- 배운 말 ---------- */
  function plain(t) {
    if (typeof t !== 'string') return null; const s = t.toLowerCase().replace(/\s+/g, ' ').trim(); if (s.length < 2 || s.length > 40 || !/^[\x20-\x7e]+$/.test(s) || !/[a-z]/.test(s) || /\d\d/.test(s) || /[{}|$]/.test(s) || NEVER.test(s)) return null;
    return names().some((n) => { const x = /^[a-z]{3,}/.exec(String(n).toLowerCase()); return x && s.includes(x[0]); }) ? null : s;
  }
  const add = (list, by) => { if (list.includes(by) || list.length >= 6) return false; list.push(by); return true; };
  function hear(list, now) {
    if (!st.learn) return; const own = new Set(said.map((x) => x.k));
    for (const x of list.slice(0, 12)) {
      const t = plain(x && x.t), by = Number(x && x.by); if (!t || !Number.isFinite(by)) continue;
      const k = B.norm(t); if (own.has(k)) continue;
      const p = st.pool[k] = st.pool[k] || { t, n: 0, by: [] }; p.n++; p.at = now; add(p.by, by); dirty = true;
      const a = plain(x.a), ka = a && B.norm(a); if (!a || ka === k || own.has(ka)) continue;
      const q = st.pairs[ka + '>' + k] = st.pairs[ka + '>' + k] || { a, t, by: [] }; q.at = now; add(q.by, by);
    }
    for (const m of [st.pool, st.pairs]) { const ks = Object.keys(m); if (ks.length > POOL_MAX) ks.sort((a, b) => (m[a].by.length > 1) - (m[b].by.length > 1) || m[a].at - m[b].at).slice(0, ks.length - POOL_MAX + 200).forEach((k) => delete m[k]); }
  }
  // 두 사람 넘게 한 말만 써요. 지운 말(drop)은 다시 안 배워요
  function learned() {
    const out = [], gone = new Set(st.drop), next = new Map(), reply = new Set();   // next: 꺼낸 말 → 두 사람 넘게 한 대답, reply: 대답으로 나온 적이 있는 말
    for (const [x, q] of Object.entries(st.pairs)) { const [a, k] = x.split('>'); reply.add(k); if (q.by.length >= 2 && !gone.has(k)) { if (!next.has(a)) next.set(a, []); next.get(a).push(q.t); } }
    for (const [k, p] of Object.entries(st.pool)) {
      if (p.by.length < 2 || gone.has(k)) continue;
      const w = words(p.t), at = SPOT.find(([, re, most]) => re.test(p.t) && w.length <= most);
      const say = !!at; if (!say && (w.length < 2 || w.length > 8)) continue;
      const answers = (next.get(k) || []).slice(0, 8);
      if (!say && (B.topic(base, p.t) || (!answers.length && reply.has(k)))) continue;   // 이미 있는 이야깃거리 · 대답으로만 나온 말은 먼저 꺼내지 않아요
      out.push({ k, t: p.t, n: p.n, who: p.by.length, say: say ? at[0] : null, answers: say ? [] : answers, at: p.at });
    }
    return out.sort((a, b) => b.who - a.who || b.n - a.n).slice(0, 400);
  }

  /* ---------- 나눠 주기 ---------- */
  let pack = null, packAt = 0;
  function build(now = Date.now()) {
    const say = {}, talk = []; const put = (k, t) => { (say[k] = say[k] || []).push(t); };
    for (const x of Object.values(st.catch)) if (x.mine) put('catch', x.t);   // 형이 지은 유행어도 다른 캐릭터가 알아들어요
    for (const m of st.mine) { if (m.at) put(m.at, m.t); else talk.push({ id: 'my-' + m.id, hear: [words(m.open)], open: [m.open], ...(m.answers.length ? { answer: m.answers } : {}) }); }
    if (st.learn) for (const x of learned()) { if (x.say) { if (!say[x.say] || say[x.say].length < 40) put(x.say, x.t); } else if (talk.length < 120) talk.push({ id: 'ln-' + short(x.k), hear: [words(x.t)], open: [x.t], ...(x.answers.length ? { answer: x.answers } : {}) }); }
    const any = talk.length || Object.keys(say).length; pack = { v: baseV + (any ? '/' + short(JSON.stringify([say, talk])) : ''), extra: { say, talk } }; packAt = now; return pack;
  }
  build();
  const now2 = (now) => (Math.abs(now - packAt) > LEARN_MS ? build(now) : pack);
  const goFor = (car, now) => { for (let i = st.go.length - 1; i >= 0; i--) { const g = st.go[i], end = g.at + g.min * 60000; if (now < end && (!g.cars || g.cars.includes(car))) return { id: g.id, mode: g.mode, min: Math.max(1, Math.ceil((end - now) / 60000)) }; } };
  // 보고 하나에 대한 답. tv = 그 게임이 지금 쓰는 판 ("은행/덧붙인 말"). 은행이 같으면 덧붙인 말만 보내요
  function tick(b, c, now) {
    const tv = typeof b.tv === 'string' ? b.tv.slice(0, 60) : null; if (!tv) return {};
    const d = b.dumb && typeof b.dumb === 'object' && !Array.isArray(b.dumb) ? b.dumb : null; if (d) { note(c.name, c.char || '', c.map, c.ch, d, now); spend(c.name, d.mode, now); }
    if (Array.isArray(b.heard)) hear(b.heard, now);
    const p = now2(now), out = {}, go = goFor(c.name, now), full = b.tf >= 2, m = full ? mixOf(c.name, now) : null, my = full ? catchOf(c.char) : null, tw = b.tf >= 3 ? townOf(c.name, now) : null;   // tf 2 = 시각 · 유행어 · 비율을 아는 파일, tf 3 = 마을 확률 · 행동마다 조절도
    if (tv !== p.v) out.talk = { v: p.v, ...(tv.split('/')[0] !== baseV ? { base: { say: base.say, talk: full ? base.talk : old.talk } } : {}), extra: p.extra };
    out.dumb = { rate: st.rate, ...(b.tf >= 3 ? { count: st.count } : {}), ...(go ? { go } : {}), ...(full ? { hour: hourOf(now) } : {}), ...(my ? { catch: my } : {}), ...(m ? { mix: { id: m.id, talk: m.talk, show: m.show, ...(m.till ? { left: Math.max(1, Math.ceil((m.till - now) / 60000)) } : {}) } } : {}), ...(tw ? { town: tw.pct } : {}), ...(b.tf >= 3 && Object.keys(st.acts).length ? { acts: st.acts } : {}) };
    if (d && d.mode && d.mode !== 'hunt') { const l = []; for (let i = said.length - 1; i >= 0 && l.length < SAID_MAX; i--) if (said[i].car !== c.name && now - said[i].at < SAID_MS) l.push(said[i].t); out.said = l; }
    return out;
  }
  // 새 캐릭터를 만드는 중인 게임에 줄 이름. by 는 게임 프로필, tried 는 이미 써 본 이름
  function name(by, tried, now = Date.now()) { const g = Nm.give(st.names, by, tried, now); if (g.changed) save(); return g.names; }
  // 캐릭터 카드 (화면용, 보고마다 새로)
  function card(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return undefined; const s = (v, n = 20) => (v == null ? undefined : String(v).slice(0, n)), i = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1e6, Math.round(v))) : undefined);
    return { who: s(d.who), mode: ['hunt', ...MODES].includes(d.mode) ? d.mode : undefined, left: i(d.left), day: s(d.day), lol: s(d.lol), catch: s(d.catch, 50), emo: s(d.emo), key: i(d.key), town: s(d.town), pal: d.pal && typeof d.pal === 'object' ? { n: s(d.pal.n), m: i(d.pal.m) } : undefined, chat: d.chat === 1, tp: i(d.tp), trips: i(d.trips), plays: i(d.plays), top: i(d.top), n8: i(d.n8) };
  }

  /* ---------- 형이 누르는 것 ---------- */
  function text(t, what) {
    const s = String(t || '').replace(/\s+/g, ' ').trim(); if (!s) throw new Bad((what || '대사') + '를 적어 주세요');
    if (s.length > 50) throw new Bad('50자까지 돼요: ' + s.slice(0, 50) + '…');
    if (!/^[\x20-\x7e]+$/.test(s)) throw new Bad('게임 채팅은 한 글자씩 자판으로 쳐서, 영어 · 숫자 · 기호만 돼요');
    if (/[{}|$]/.test(s)) throw new Bad('{ } | $ 기호는 못 써요');
    if (MINE_NO.test(s)) throw new Bad('cc · channel · ks · 주소가 들어간 말은 못 넣어요 (다른 캐릭터가 채널 부탁으로 알아들어요)'); return s;
  }
  const act = {
    set(b) { if (b.rate != null) { if (!RATES.includes(b.rate)) throw new Bad('빈도는 low · normal · high'); st.rate = b.rate; } if (b.count != null) { if (times(b.count) !== b.count) throw new Bad('8시간에 0번에서 ' + COUNT_MAX + '번까지예요'); st.count = b.count; } if (b.tz != null) { if (!TZ[b.tz]) throw new Bad('모르는 시간대예요'); st.tz = b.tz; } if (b.learn != null) st.learn = !!b.learn; save(); build(); return { ok: true, rate: st.rate, count: st.count, learn: st.learn, tz: st.tz }; },
    add(b) {
      if (st.mine.length >= 500) throw new Bad('500개까지 넣을 수 있어요'); let m;
      if (b.at) { if (!base.say[b.at] || b.at === 'catch') throw new Bad('모르는 상황이에요'); m = { id: id(), at: String(b.at), t: text(b.t) }; }
      else { const answers = (Array.isArray(b.answers) ? b.answers : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8).map((x) => text(x, '대답')); m = { id: id(), open: text(b.open, '꺼내는 말'), answers }; if (words(m.open).length < 2) throw new Bad('꺼내는 말은 두 단어 넘게 적어 주세요 (알아들어야 해서)'); }
      const key = JSON.stringify([m.at, B.norm(m.t || m.open)]); if (st.mine.some((x) => JSON.stringify([x.at, B.norm(x.t || x.open)]) === key)) throw new Bad('이미 넣은 말이에요', 409);
      st.mine.push(m); save(); build(); return { ok: true, id: m.id };
    },
    drop(b) { const n = st.mine.length; st.mine = st.mine.filter((x) => x.id !== b.id); if (st.mine.length === n) throw new Bad('이미 지운 말이에요', 404); save(); build(); return { ok: true }; },
    forget(b) { const k = String(b.k || '').slice(0, 80); if (!st.pool[k]) throw new Bad('이미 지운 말이에요', 404); delete st.pool[k]; for (const x of Object.keys(st.pairs)) if (x.startsWith(k + '>') || x.endsWith('>' + k)) delete st.pairs[x]; st.drop = [...st.drop.filter((x) => x !== k), k].slice(-2000); save(); build(); return { ok: true }; },
    go(b, cars, now = Date.now()) {
      if (!MODES.includes(b.mode)) throw new Bad('모드는 show · talk · hunt'); const min = Math.max(1, Math.min(120, Math.round(Number(b.min) || 15)));
      st.go = st.go.filter((g) => now < g.at + g.min * 60000).slice(-50); const g = { id: id(), mode: b.mode, min, at: now, cars }; st.go.push(g); save(); return { ok: true, id: g.id, min };
    },
    stop() { st.go = []; save(); return { ok: true }; },
    names(b) { const m = Nm.mine(st.names, b.t); save(); return { ok: true, ...m }; },
    // 비율: { talk, show } 는 퍼센트, keep 이면 내일도 그대로, auto 면 하루마다 뽑기로. cars 가 없으면 모두 (고른 캐릭터마다 정한 것도 지워요)
    mix(b, cars, now = Date.now()) {
      const n = (v) => { const x = Math.round(Number(v)); if (v == null || v === '' || !(x >= 0 && x <= 100)) throw new Bad('비율은 0에서 100까지'); return x; };
      let m = null; if (!b.auto) { m = { id: id(), talk: n(b.talk), show: n(b.show), at: now, till: b.keep ? null : midnight(now) }; if (m.talk + m.show > 100) throw new Bad('수다와 관종을 더해서 100%까지예요'); }
      if (!cars) st.mix = { all: m, cars: {} }; else for (const c of cars) { if (m) st.mix.cars[c] = m; else if (st.mix.all) st.mix.cars[c] = { auto: true, at: now, till: st.mix.all.till }; else delete st.mix.cars[c]; }
      save(); return { ok: true, mix: m };
    },
    // 마을: { pct } 는 0~20, auto 면 게임이 알아서. cars 가 없으면 모두 (고른 캐릭터마다 정한 것도 지워요). 바꿀 때까지 그대로예요
    town(b, cars, now = Date.now()) {
      let m = null; if (!b.auto) { const x = Math.round(Number(b.pct)); if (b.pct == null || b.pct === '' || !(x >= 0 && x <= TOWN_MAX)) throw new Bad('마을에서 노는 것은 0에서 ' + TOWN_MAX + '%까지예요'); m = { id: id(), pct: x, at: now }; }
      if (!cars) st.town = { all: m, cars: {} }; else for (const c of cars) { if (m) st.town.cars[c] = m; else if (st.town.all) st.town.cars[c] = { auto: true, at: now }; else delete st.town.cars[c]; }
      save(); return { ok: true, town: m };
    },
    // 행동 하나를 얼마나: off · low · normal · high. reset 이면 모두 보통으로
    level(b) {
      if (b.reset) st.acts = {}; else { if (!ACT.has(b.k)) throw new Bad('모르는 행동이에요'); if (!Object.hasOwn(LEVELS, b.v)) throw new Bad('off · low · normal · high 가운데 하나예요'); const a = { ...st.acts }; delete a[b.k]; if (b.v !== 'normal') a[b.k] = b.v; st.acts = a; }
      save(); return { ok: true, acts: st.acts };
    },
    say(b) {   // 유행어 바꾸기. 비우면 다시 뽑아요
      const k = catchKey(b.char); if (!k) throw new Bad('캐릭터를 골라 주세요');
      if (!String(b.t || '').trim()) { const was = st.catch[k]; delete st.catch[k]; const all = base.say.catch, used = new Set(Object.values(st.catch).map((x) => B.norm(x.t)).concat(was ? B.norm(was.t) : [])), free = all.filter((x) => !used.has(B.norm(x))); st.catch[k] = { t: free.length ? free[crypto.randomInt(free.length)] : all[0] }; }
      else { const t = text(b.t, '유행어'); if (Object.entries(st.catch).some(([o, x]) => o !== k && B.norm(x.t) === B.norm(t))) throw new Bad('다른 캐릭터가 쓰는 유행어예요', 409); st.catch[k] = { t, mine: true }; }
      save(); build(); return { ok: true, t: st.catch[k].t };
    },
  };
  function rank(now = Date.now()) {
    const by = new Map(), from = day(now - 7 * 864e5);
    for (const [d, m] of week) if (d > from) for (const [car, c] of m) { const s = by.get(car) || { car, char: '', say: 0, face: 0, town: 0, act: 0 }; s.char = c.char || s.char; for (const k of ['say', 'face', 'town', 'act']) s[k] += c[k]; by.set(car, s); }
    return [...by.values()].map((s) => ({ ...s, n: s.say + s.face + s.town + s.act })).filter((s) => s.n).sort((a, b) => b.n - a.n).slice(0, 20);
  }
  const live = (m, now) => (m && (m.till == null || now < m.till) ? m : null);
  function view(now = Date.now()) {
    const all = [...recent].flatMap(([car, r]) => r.map((x) => ({ ...x, car }))).sort((a, b) => b.at - a.at).slice(0, 300), wait = Object.values(st.pool).filter((p) => p.by.length < 2).length;
    return { now, names: Nm.view(st.names), v: now2(now).v, lines: total, talks: base.talk.length, says: Object.keys(base.say).length, rate: st.rate, count: st.count, learn: st.learn, mine: st.mine, learned: learned(), wait, go: st.go.filter((g) => now < g.at + g.min * 60000), diary: all, rank: rank(now), best: bestNow(now), tz: st.tz, hour: hourOf(now), catches: st.catch, mix: { all: live(st.mix.all, now), cars: Object.fromEntries(Object.entries(st.mix.cars).filter(([, m]) => live(m, now))), got: Object.fromEntries((opt.cars ? opt.cars() : []).map((c) => [c, mixOf(c, now)]).filter(([, m]) => m).map(([c, m]) => [c, { talk: m.talk, show: m.show, cap: !!m.cap }])) }, town: { max: TOWN_MAX, all: st.town.all, cars: st.town.cars, got: Object.fromEntries((opt.cars ? opt.cars() : []).map((c) => [c, townOf(c, now)]).filter(([, m]) => m)) }, acts: { list: ACTS, levels: LEVELS, set: st.acts }, share: share.d === day(now) ? share.cars : {}, days: [...Array(KEEP_DAYS)].map((_, i) => day(now - i * 864e5)).filter((d) => fs.existsSync(path.join(DIR, d + '.jsonl'))) };
  }
  setInterval(() => { try { if (dirty) save(); saveShare(); } catch (e) { console.error('talk:', e.message); } }, opt.saveMs || 60000).unref();
  setInterval(() => tidy(), 3600e3).unref(); tidy();
  return { tick, name, card, act, view, sample: Nm.sample, bank: () => ({ v: baseV, say: base.say, talk: base.talk }), day: (d) => { if (buf.size) flush(); return readDay(d); }, best: (d) => best(readDay(d)), close: () => { if (buf.size) flush(); if (dirty) save(); saveShare(); }, baseV };
};
