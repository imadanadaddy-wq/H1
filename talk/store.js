// 덤브액션 (형 2026-12-26 "대사를 vcw에 저장해 놓고 불러오는 건 어때요", "그런 채팅을 학습하고"): 대사 나눠 주기 · 형 대사 · 배운 말 · 덤브 일지 · 지금 모드 시키기 · 주간 순위.
// 무슨 말을 언제 할지는 hyeong AIO가 정해요. 여기서는 말을 모아 두고, 누가 무엇을 했는지 적어 두기만 해요.
// talk.json = 형 대사 · 배운 말 · 빈도 (작음). talk/YYYY-MM-DD.jsonl = 덤브 일지 (한국 날짜, 한 줄에 하나, 14일)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const B = require('./bank.js');

const RATES = ['low', 'normal', 'high'], MODES = ['show', 'talk', 'hunt'], KEEP_DAYS = 14, SAID_MS = 30 * 60000, SAID_MAX = 20, LEARN_MS = 3600000, POOL_MAX = 3000, OLD_MS = 45 * 864e5;
// 배운 말을 넣을 곳: 앞에서부터 맞는 것 하나. 여기에 없고 낱말이 둘 넘으면 이야깃거리(꺼내는 말)로
const SPOT = [['gratz', /^(gz|gratz|grats|congrats|congratz)\b/, 4], ['thanks', /^(ty|thx|thanks|tyvm)\b/, 4], ['wb', /^(wb|welcome back)\b/, 3], ['brb', /^(brb|bbl|bbs)\b/, 4], ['back', /^(back|im back|re)$/, 3],
  ['cya', /^(bye|cya|gn|later|peace|good night|gotta go|gtg)\b/, 5], ['hi', /^(hi|hey|hello|heya|yo|sup)\b/, 3], ['rip', /^(rip|oof|f)\b/, 3], ['gj', /^(gj|gg|good run|nice run)\b/, 4], ['gogo', /^(gogo|lets go|ready)\b/, 4],
  ['omg', /^(omg|wow|woah|whoa)\b/, 3], ['filler', /^(lol|haha|lmao|xd|hehe|same|true|nice|yea|yeah|yep|ikr|i know|fr)\b/, 3]];
// 남의 말에서 버리는 것 (hyeong AIO가 한 번 거르고, 여기서 한 번 더): 채널 · 자리 부탁, 사고팔기, 봇 이야기, 욕, 주소
const NEVER = /\b(cc|ch|chan|ks\w*|map|mine|gm|kys)\b|channel|leave|\bbot|macro|hack|cheat|script|\bauto|report|\bban|\b[bs]\s*>|\bwt[sb]|sell|buy|trade|meso|price|offer|fuck|shit|bitch|\bass\b|asshole|nigg|\bfag|retard|cunt|\bdick|pussy|\bsex|\brap[ei]|kill urself|whore|slut|nazi|hitler|\bgay|porn|suicide|http|www|\.com|discord|@/i;
const MINE_NO = /\b(cc|ch|chan|ks\w*)\b|channel|http|www|\.com|@/i;   // 형 대사에 들어가면 다른 내 캐릭터가 채널 부탁으로 알아듣거나 광고로 보일 말

module.exports = (dataDir, opt = {}) => {
  const Bad = opt.Bad || Error, names = opt.names || (() => []), F = path.join(dataDir, 'talk.json'), DIR = path.join(dataDir, 'talk');
  const base = B.parse(fs.readFileSync(path.join(__dirname, 'lines.txt'), 'utf8')), baseV = B.verOf(base), total = B.count(base);
  let st = { rate: 'normal', learn: true, mine: [], pool: {}, pairs: {}, drop: [], go: [] }, dirty = false;
  try { st = { ...st, ...JSON.parse(fs.readFileSync(F, 'utf8')) }; } catch { /* 처음 */ }
  const save = () => { fs.writeFileSync(F + '.tmp', JSON.stringify(st)); fs.renameSync(F + '.tmp', F); dirty = false; };
  const day = (t) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10), id = () => Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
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
  function note(car, char, map, card, now) {
    const run = String(card.run ?? '').slice(0, 24), was = last.get(car), from = was && was.run === run ? was.n : 0; let top = from;
    for (const x of (Array.isArray(card.notes) ? card.notes : []).slice(-40)) {
      const n = Number(x && x.n), ko = x && typeof x.ko === 'string' ? x.ko.slice(0, 90) : ''; if (!(n > from) || !ko) continue;
      const o = { at: now - Math.max(0, Math.min(Number(x.ago) || 0, 86400)) * 1000, car, char, map: Number.isFinite(x.m) ? x.m : map ?? undefined, ko, run, n }; top = Math.max(top, n); count(o);
      const d = day(o.at); if (!buf.has(d)) buf.set(d, []); buf.get(d).push(JSON.stringify(o));
      const m = /^“(.*)”$/.exec(ko); if (m) said.push({ at: o.at, car, t: m[1], k: B.norm(m[1]) });
    }
    last.set(car, { run, n: top }); if (buf.size && !timer) timer = setTimeout(flush, opt.flushMs || 3000);
    said = said.filter((x) => now - x.at < 2 * 3600e3).slice(-2000);
  }
  function tidy(now = Date.now()) {
    const cut = day(now - KEEP_DAYS * 864e5), old = day(now - 7 * 864e5); for (const d of week.keys()) if (d <= old) week.delete(d);
    try { for (const f of fs.readdirSync(DIR)) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) < cut) fs.rmSync(path.join(DIR, f), { force: true }); } catch { /* 아직 없음 */ }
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
    const d = b.dumb && typeof b.dumb === 'object' && !Array.isArray(b.dumb) ? b.dumb : null; if (d) note(c.name, c.char || '', c.map, d, now);
    if (Array.isArray(b.heard)) hear(b.heard, now);
    const p = now2(now), out = {}, go = goFor(c.name, now);
    if (tv !== p.v) out.talk = { v: p.v, ...(tv.split('/')[0] !== baseV ? { base: { say: base.say, talk: base.talk } } : {}), extra: p.extra };
    out.dumb = { rate: st.rate, ...(go ? { go } : {}) };
    if (d && d.mode && d.mode !== 'hunt') { const l = []; for (let i = said.length - 1; i >= 0 && l.length < SAID_MAX; i--) if (said[i].car !== c.name && now - said[i].at < SAID_MS) l.push(said[i].t); out.said = l; }
    return out;
  }
  // 캐릭터 카드 (화면용, 보고마다 새로)
  function card(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return undefined; const s = (v, n = 20) => (v == null ? undefined : String(v).slice(0, n)), i = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1e6, Math.round(v))) : undefined);
    return { who: s(d.who), mode: ['hunt', ...MODES].includes(d.mode) ? d.mode : undefined, left: i(d.left), day: s(d.day), lol: s(d.lol), emo: s(d.emo), key: i(d.key), town: s(d.town), pal: d.pal && typeof d.pal === 'object' ? { n: s(d.pal.n), m: i(d.pal.m) } : undefined, chat: d.chat === 1 };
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
    set(b) { if (b.rate != null) { if (!RATES.includes(b.rate)) throw new Bad('빈도는 low · normal · high'); st.rate = b.rate; } if (b.learn != null) st.learn = !!b.learn; save(); build(); return { ok: true, rate: st.rate, learn: st.learn }; },
    add(b) {
      if (st.mine.length >= 500) throw new Bad('500개까지 넣을 수 있어요'); let m;
      if (b.at) { if (!base.say[b.at]) throw new Bad('모르는 상황이에요'); m = { id: id(), at: String(b.at), t: text(b.t) }; }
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
  };
  function rank(now = Date.now()) {
    const by = new Map(), from = day(now - 7 * 864e5);
    for (const [d, m] of week) if (d > from) for (const [car, c] of m) { const s = by.get(car) || { car, char: '', say: 0, face: 0, town: 0, act: 0 }; s.char = c.char || s.char; for (const k of ['say', 'face', 'town', 'act']) s[k] += c[k]; by.set(car, s); }
    return [...by.values()].map((s) => ({ ...s, n: s.say + s.face + s.town + s.act })).filter((s) => s.n).sort((a, b) => b.n - a.n).slice(0, 20);
  }
  function view(now = Date.now()) {
    const all = [...recent].flatMap(([car, r]) => r.map((x) => ({ ...x, car }))).sort((a, b) => b.at - a.at).slice(0, 300), wait = Object.values(st.pool).filter((p) => p.by.length < 2).length;
    return { now, v: now2(now).v, lines: total, talks: base.talk.length, says: Object.keys(base.say).length, rate: st.rate, learn: st.learn, mine: st.mine, learned: learned(), wait, go: st.go.filter((g) => now < g.at + g.min * 60000), diary: all, rank: rank(now), days: [...Array(KEEP_DAYS)].map((_, i) => day(now - i * 864e5)).filter((d) => fs.existsSync(path.join(DIR, d + '.jsonl'))) };
  }
  setInterval(() => { if (dirty) { try { save(); } catch (e) { console.error('talk:', e.message); } } }, opt.saveMs || 60000).unref();
  setInterval(() => tidy(), 3600e3).unref(); tidy();
  return { tick, card, act, view, bank: () => ({ v: baseV, say: base.say, talk: base.talk }), day: (d) => { if (buf.size) flush(); return readDay(d); }, close: () => { if (buf.size) flush(); if (dirty) save(); }, baseV };
};
