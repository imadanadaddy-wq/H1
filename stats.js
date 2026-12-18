// 하루 통계 · 제안 (형 2026-12-18 "제안 탭을 만들어서 늘 생각하고, 효율 · 붐빔 · 15레벨이 누가 제일 빨랐는지, 그날그날 하루의 통계").
// 워커의 행동 기록(1분마다 레벨 · 경험치 · 메소)을 날마다 맵별 · 캐릭터별로 더해요. 자료는 stats.json, 처음 한 번은 쌓여 있는 행동 기록에서 되살려요.
// 맵 효율 = 같은 맵에 이어 있던 시간만. 경험치가 3분 넘게 안 오른 시간은 빼요 (디유가 멈춘 것은 맵 탓이 아니라서)
const KST = 9 * 3600 * 1000, KEEP = 60;
const BANDS = [[1, 9], [10, 12], [13, 15], [16, 20], [21, 25], [26, 30], [31, 200]].map(([a, b]) => ({ a, b, n: a + '~' + b }));
const bandOf = (lv) => (BANDS.find((b) => lv >= b.a && lv <= b.b) || BANDS[BANDS.length - 1]).n;
const dayOf = (t) => new Date(t + KST).toISOString().slice(0, 10);
const fresh = () => ({ v: 1, tv: 1, days: {}, life: {}, tries: {} });   // tv = 이동 · 사냥 시간을 세기 시작한 자료 (없으면 서버가 행동 기록으로 한 번 채움)
const MAPS = require('./public/data/maps.json').maps;

/* ---- 이동 · 사냥 시간 (형 2026-12-19 "봇들이 이동 몇 분, 사냥 몇 분. 이동 = 시간 = 돈/경험치") ----
   맵 하나에 머문 시간을 넷으로 나눠서 날짜 · 캐릭터 · 레벨 묶음(1~9 · 10 · 11~)마다 더해요: [사냥, 이동, 상점 · NPC, 멈춤] (분)
   사냥 = 몹이 있는 맵에 1분 30초 넘게 있으면서 경험치가 오른 머묾 · 멈춤 = 경험치도 맵도 3분 넘게 그대로 · 상점 · NPC = 사냥하지 않은 맵에서 대화 · 상점 · 창고 창이 열린 시간 · 이동 = 나머지 (채널 바꾸기 포함)
   1분 기록이 와야 사냥인지 알 수 있어서, 모르는 시간은 wait에 들고 있다가 알게 되면 더해요 */
const STAY = 90000, IDLE = 180000, GAP = 95000, TALK = new Set(['shop', 'npc_chat', 'storage']);
const part = (lv) => (lv < 10 ? 0 : lv === 10 ? 1 : 2);
function clock(put, lvOf) {   // put(car, 날짜, 묶음, 칸, ms)
  const on = new Map();
  const pour = (a, b) => { for (const k in a) { const x = b[k] || (b[k] = [0, 0]); x[0] += a[k][0]; x[1] += a[k][1]; } return {}; };   // [그냥 시간, 창이 열린 시간]
  const pay = (car, a, kind) => { for (const k in a) { const [d, b] = k.split('|'); if (kind == null) { put(car, d, +b, 1, a[k][0]); put(car, d, +b, 2, a[k][1]); } else put(car, d, +b, kind, a[k][0] + a[k][1]); } return {}; };
  function leave(car, p) {   // 맵을 떠남 · 게임이 꺼짐
    const c = p.cur; if (!c) return; p.cur = null;
    if (c.still + (p.t - c.mark) > IDLE) { pay(car, c.zero, 3); pay(car, c.part, 3); } else { pour(c.zero, c.wait); pour(c.part, c.wait); }
    pay(car, c.wait, c.gain && p.t - c.a >= STAY ? 0 : null);
  }
  function tick(o, car) {
    let p = on.get(car); if (!p) on.set(car, p = { t: o.at, cur: null, eg: null, egAt: 0, lv: lvOf(car) });
    if (o.at - p.t > GAP) { leave(car, p); p.eg = null; p.t = o.at; }
    const t = Math.max(o.at, p.t), c = p.cur, dt = t - p.t;
    if (c && dt) { const d = dayOf(p.t), b = part(p.lv || o.lv || 1), k = d + '|' + b; if (c.out) put(car, d, b, 1, dt); else (c.part[k] || (c.part[k] = [0, 0]))[c.talk ? 1 : 0] += dt; }
    p.t = t; if (o.lv >= 1) p.lv = o.lv;
    if (o.k === 'st') { if (o.s === 'login') { leave(car, p); p.eg = null; } else if (c) c.out = o.s !== 'field'; return; }
    if ((o.k === 'map' || o.k === 's') && o.m != null && !(p.cur && p.cur.map === o.m)) { leave(car, p); p.cur = { map: o.m, mob: !!(MAPS[o.m] || {}).m, a: t, mark: t, still: 0, part: {}, zero: {}, wait: {} }; }
    const x = p.cur; if (!x) return;
    if (o.k === 'win' && TALK.has(o.w)) x.talk = true; else if (o.k === 'winx' && TALK.has(o.w)) x.talk = false;
    if (o.k !== 's') return;
    const up = p.eg != null && o.eg > p.eg;
    if (up) { if (x.mob && p.egAt >= x.a) x.gain = true; x.zero = pour(x.zero, x.wait); x.part = pour(x.part, x.wait); x.still = 0; }
    else { x.part = pour(x.part, x.zero); x.still += t - x.mark; if (x.still > IDLE) x.zero = pay(car, x.zero, 3); }
    x.mark = t; if (o.eg != null) { p.eg = o.eg; p.egAt = t; }
    if (x.gain && t - x.a >= STAY) x.wait = pay(car, x.wait, 0);
  }
  // 소식이 끊긴 봇(게임이 꺼짐)의 남은 시간도 더하기. now가 없으면 모두 (서버가 꺼질 때)
  const sweep = (now) => { for (const [car, p] of on) if (now == null || now - p.t > 2 * GAP) { leave(car, p); on.delete(car); } };
  return { tick, sweep };
}

function make(saved) {
  const S = saved && saved.v === 1 ? saved : fresh(), last = new Map(), sent = new Map(), seenAt = new Map();
  let dirty = false;
  const day = (t) => dayK(dayOf(t)), dayK = (d) => { if (!S.days[d]) { S.days[d] = { maps: {}, cars: {}, crowd: {} }; Object.keys(S.days).sort().slice(0, -KEEP).forEach((k) => delete S.days[k]); } return S.days[d]; };
  const cell = (t, map, lv) => { const m = day(t).maps, x = m[map] || (m[map] = {}), b = bandOf(lv); return x[b] || (x[b] = [0, 0, 0, 0, 0]); };   // [분, 경험치, 메소, 큰 피해, 죽음]
  const watch = clock((car, d, b, i, ms) => { if (!ms) return; const D = dayK(d), T = D.time || (D.time = {}), x = T[car] || (T[car] = {}), a = x[b] || (x[b] = [0, 0, 0, 0]); a[i] = Math.round((a[i] + ms / 60000) * 1000) / 1000; dirty = true; }, (car) => (S.life[car] || {}).lv);
  // 레벨이 오른 때: 10레벨 · 15레벨까지 걸린 게임 시간 (more = 마지막 1분 기록 뒤로 지난 시간)
  function reach(L, lv, t, more = 0) {
    L.lv = Math.max(L.lv || 0, lv);
    if (lv >= 10 && L.m10 == null && L.lv0 <= 10) L.m10 = L.lv0 === 10 ? 0 : L.min + more;
    if (lv >= 15 && !L.at15) { L.min += more; L.at15 = t; if (L.lv0 >= 15) L.late = true; }   // late: 기록을 시작했을 때 이미 15
  }
  // 행동 기록 한 줄
  function add(o, car, lab) {
    const t = o.at, p = last.get(car); watch.tick(o, car);
    if (o.k === 'lv') {   // 15레벨이 되면 봇을 바로 멈춰서 1분 기록에는 15가 안 남아요 → 레벨 업 기록으로
      const L = S.life[car], c = day(t).cars[car]; if (!L || !(o.lv >= 1)) return;
      if (c) c.lv1 = Math.max(c.lv1 || 0, o.lv);
      reach(L, o.lv, t, p ? Math.min(95000, Math.max(0, t - p.at)) / 60000 : 0); dirty = true; return;
    }
    if (o.k === 'map' || o.k === 'st') { if (p) p.moved = true; if (o.k === 'map' && sent.get(car) === o.m) { (S.tries[o.m] || (S.tries[o.m] = [0, 0]))[1]++; sent.delete(car); dirty = true; } return; }
    if (o.k === 'route') { if (o.ok !== false && sent.get(car) !== o.m) { sent.set(car, o.m); (S.tries[o.m] || (S.tries[o.m] = [0, 0]))[0]++; dirty = true; } return; }   // 서버가 보낸 맵 → 실제로 들어갔는지
    if (o.k === 'hit' || o.k === 'die') { if (!p || t - p.at > 95000) return; cell(t, p.m, p.lv)[o.k === 'hit' ? 3 : 4]++; const c = day(t).cars[car]; if (c) c[o.k] = (c[o.k] || 0) + 1; dirty = true; return; }
    if (o.k !== 's' || !(o.lv >= 1) || o.m == null) return;
    dirty = true;
    const q = { at: t, m: o.m, lv: o.lv, eg: o.eg, mg: o.mg, up: p && o.eg != null && t - p.at < 300000 && o.eg === p.eg ? p.up : t, hold: null }, d = day(t), L = S.life[car] || (S.life[car] = { lv0: o.lv, at0: t, min: 0 });
    const c = d.cars[car] || (d.cars[car] = { min: 0, exp: 0, meso: 0, lv0: o.lv }); c.lab = L.lab = lab || c.lab; c.lv1 = o.lv;
    last.set(car, q);
    const dt = p ? t - p.at : 0;
    if (p && dt > 20000 && dt < 95000) {
      const ok = o.eg != null && p.eg != null && o.eg >= p.eg, de = ok ? o.eg - p.eg : 0, dm = ok && o.mg != null && p.mg != null ? Math.max(0, o.mg - p.mg) : 0, mi = dt / 60000;
      c.min += mi; c.exp += de; c.meso += dm;
      if (!L.at15) L.min += mi;
      if (ok && p.m === o.m && !p.moved) {
        if (de > 0) { const x = cell(t, o.m, p.lv), h = p.hold && p.hold.n <= 2 ? p.hold : { min: 0, meso: 0 }; x[0] += mi + h.min; x[1] += de; x[2] += dm + h.meso; }
        else q.hold = { n: (p.hold ? p.hold.n : 0) + 1, min: (p.hold ? p.hold.min : 0) + mi, meso: (p.hold ? p.hold.meso : 0) + dm };
      }
    }
    reach(L, o.lv, t);
  }
  // 서버가 본 15레벨: 15가 되면 게임을 바로 꺼서 레벨 업 줄이 안 오기도 해요
  function done(car, t) {
    const L = S.life[car], p = last.get(car), c = L && (S.days[dayOf(t)] || { cars: {} }).cars[car]; if (!L || L.at15) return;
    if (c) c.lv1 = Math.max(c.lv1 || 0, 15);
    reach(L, 15, t, p ? Math.min(95000, Math.max(0, t - p.at)) / 60000 : 0); dirty = true;
  }
  // 워커 보고마다: 그 사냥터 채널에서 본 다른 사람 수 (봇마다 1분에 한 번). max = 그 사냥터의 최대 인원
  function crowd(car, map, sx, max, t) {
    if (t - (seenAt.get(car) || 0) < 55000) return; seenAt.set(car, t);
    const m = day(t).crowd, x = m[map] || (m[map] = [0, 0, 0]); x[0]++; x[1] += sx; if (sx + 1 > max) x[2]++; dirty = true;
  }
  const sum = (n, now = Date.now()) => {   // 최근 n일을 더한 맵 자료
    const out = { maps: {}, crowd: {} }; for (let i = 0; i < n; i++) { const d = S.days[dayOf(now - i * 864e5)]; if (!d) continue;
      for (const id in d.maps) { const o = out.maps[id] || (out.maps[id] = {}); for (const b in d.maps[id]) { const a = o[b] || (o[b] = [0, 0, 0, 0, 0]); d.maps[id][b].forEach((v, k) => { a[k] += v; }); } }
      for (const id in d.crowd) { const a = out.crowd[id] || (out.crowd[id] = [0, 0, 0]); d.crowd[id].forEach((v, k) => { a[k] += v; }); } }
    return out;
  };
  return { S, add, done, crowd, sum, last, tick: watch.tick, sweep: watch.sweep, take: () => { const x = dirty; dirty = false; return x; } };
}

/* ---- 계산 ---- */
// 맵 성적표: 시간당 경험치 · 메소(10레벨부터), 점수 = 같은 레벨대에서 제일 좋은 맵과 견준 비율 (레벨이 높으면 많이 버니까 레벨대끼리만)
function perf(sum, ids) {
  const best = {}, rows = {}, use = (id) => Object.entries(sum.maps[id] || {}).filter(([b]) => b !== '1~9');
  for (const id of ids) for (const [b, x] of use(id)) if (x[0] >= 20) { const v = x[1] / x[0] * 60; if (!best[b] || v > best[b].v) best[b] = { v, id: +id }; }
  for (const id of ids) {
    const r = { id: +id, min: 0, exp: 0, meso: 0, hit: 0, die: 0, bands: {} }; let w = 0, sc = 0;
    for (const [b, x] of use(id)) { r.min += x[0]; r.exp += x[1]; r.meso += x[2]; r.hit += x[3]; r.die += x[4]; if (x[0] >= 5) r.bands[b] = [Math.round(x[0]), Math.round(x[1] / x[0] * 60)]; if (x[0] >= 10 && best[b]) { w += x[0]; sc += x[0] * (x[1] / x[0] * 60) / best[b].v; } }
    if (r.min) { r.exph = Math.round(r.exp / r.min * 60); r.mesoh = Math.round(r.meso / r.min * 60); }
    if (w >= 30) r.score = Math.min(1, sc / w);
    const c = sum.crowd[id]; if (c && c[0] >= 5) r.crowd = { n: c[0], avg: +(c[1] / c[0]).toFixed(2), over: +(c[2] / c[0]).toFixed(2) };
    r.min = Math.round(r.min); r.exp = Math.round(r.exp); r.meso = Math.round(r.meso); rows[id] = r;
  }
  return { rows, best };
}
const num = (n) => Math.round(n).toLocaleString('ko-KR'), hm = (m) => (m >= 60 ? Math.floor(m / 60) + '시간 ' : '') + Math.round(m % 60) + '분';
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

// 제안: 실제 기록이 먼저, 기록이 없으면 맵 자료(발판 길이에 견준 몹 경험치)로 "예상"이라고 밝혀요. 아무것도 저절로 바꾸지 않아요
// x = { maps: 사냥터, data: maps.json, dens: 맵 → 발판 1000칸마다 경험치, tracks: [[코드, 빈자리 수]], stuck: [{ lab, lv, map, min }], steps(맵) → { 맵: 칸 수 } }
function suggest(st, x, now = Date.now()) {
  const out = [], on = x.maps.filter((m) => !m.off), { rows, best } = perf(st.sum(7, now), x.maps.map((m) => m.id)), nm = (id) => (x.data.maps[id] || {}).n || '맵 ' + id;
  const like = (m) => on.filter((y) => Math.min(y.hi, m.hi) - Math.max(y.lo, m.lo) + 1 >= .7 * (Math.max(y.hi, m.hi) - Math.min(y.lo, m.lo) + 1));
  if (x.stuck.length) out.push({ id: 'stuck|' + x.stuck.map((b) => b.lab).join(), kind: 'look', title: '멈춘 것 같은 봇 ' + x.stuck.length + '개', why: x.stuck.map((b) => b.lab + ' (' + b.lv + '레벨, ' + (b.map ? nm(b.map) : '로그인 화면') + ', ' + hm(b.min) + '째 ' + (b.lost ? '응답 없음' : '경험치가 안 오름') + ')').join(' · ') + '. 응답 없는 게임은 VCW가 저절로 껐다 켜요. 경험치만 안 오르는 것은 게임 화면을 한 번 봐 주세요', tab: 'map' });
  const lack = x.tracks.reduce((a, [, n]) => a + n, 0);
  if (lack) out.push({ id: 'lack|' + lack, kind: 'need', title: '캐릭터 ' + lack + '개가 모자라요', why: '15를 찍고 빠진 자리를 이어받을 새 캐릭터(NEW)가 없어요. 빈자리: ' + x.tracks.map(([c, n]) => c + '에 ' + n + '개').join(', ') + '. 그 시간에는 게임이 안 돌아요' + (x.free ? '. 쉬는 새 캐릭터 ' + x.free + '개가 있으니 RACER 자동을 켜면 채워져요' : '. Violet에 새 프로필이 있으면 RACER 탭에서 가져올 수 있어요'), tab: 'racer' });
  for (const m of on) {
    const r = rows[m.id], why = [], tr = st.S.tries[m.id] || [0, 0], peers = like(m), med = median(peers.map((y) => x.dens[y.id]).filter(Boolean)), d = x.dens[m.id]; let real = false;
    if (r.score != null && r.score < .72 && r.min >= 40) { real = true; const b = Object.entries(r.bands).sort((a, c) => c[1][0] - a[1][0]).find(([k]) => best[k] && best[k].id !== m.id); if (b) why.push(b[0] + '레벨에서 한 시간에 경험치 ' + num(b[1][1]) + '. 같은 레벨 1등 ' + nm(best[b[0]].id) + ': ' + num(best[b[0]].v) + ' (기록 ' + hm(r.min) + ')'); }
    else if (r.score == null && d && med && peers.length > 2 && d < .7 * med) why.push('아직 기록은 없지만, 같은 구간 맵보다 몹이 드문드문해서 효율이 ' + Math.round((1 - d / med) * 100) + '% 낮을 것으로 예상해요');
    if (!tr[1] && tr[0] > 0 && !r.min) why.push(tr[0] + '번 보냈는데 들어간 봇이 아직 없어요');
    if (why.length) out.push({ id: 'drop|' + m.id, kind: 'drop', title: m.name, why: why.join('. '), map: m.id, key: m.key, real, range: m.lo + '~' + m.hi });
    if (r.crowd && r.crowd.n >= 30 && r.crowd.over >= .5) out.push({ id: 'crowd|' + m.id, kind: 'crowd', title: m.name, why: '본 시간의 ' + Math.round(r.crowd.over * 100) + '%가 최대 ' + m.max + '명을 넘었어요 (다른 사람 평균 ' + r.crowd.avg + '명). 최대 인원을 올리거나 쉬게 하는 걸 생각해 보세요', map: m.id, range: m.lo + '~' + m.hi });
    if (r.die >= 2) out.push({ id: 'die|' + m.id + '|' + r.die, kind: 'die', title: m.name, why: '최근 7일 동안 ' + r.die + '번 죽었어요. 들어가는 레벨을 올리는 걸 생각해 보세요', map: m.id, range: m.lo + '~' + m.hi });
  }
  // 넣기: 같은 구간의 사냥터와 몹 레벨 · 공격력이 비슷하고, 걸어서 이어지고, 몹이 더 촘촘한 맵
  const inUse = new Set(x.maps.map((m) => m.id)), lvl = (id) => { const d = x.data.maps[id]; let n = 0, s = 0, atk = 0, hp = 0, e = 0; for (const [k, c] of d.m) { const b = x.data.mobs[k]; if (!b) continue; n += c; s += c * b.lv; hp += c * b.hp; e += c * b.exp; atk = Math.max(atk, b.atk); } return { n, lv: s / n, atk, eff: e / hp }; }, done = new Set();
  for (const m of on) {
    const g = like(m), k = g.map((y) => y.id).sort().join(); if (g.length < 3 || done.has(k)) continue; done.add(k);
    const ls = g.map((y) => lvl(y.id)), a = Math.min(...ls.map((l) => l.lv)), b = Math.max(...ls.map((l) => l.lv)), atk = Math.max(...ls.map((l) => l.atk)), ds = g.map((y) => x.dens[y.id]).filter(Boolean).sort((p, q) => q - p), med = median(ds), top = ds[Math.floor(g.length / 3)], far = x.steps(m.id);
    Object.keys(x.data.maps).map(Number).filter((id) => x.data.maps[id].m && !inUse.has(id) && x.dens[id] > Math.max(top, 1.2 * med) && far[id] != null && far[id] <= 15).map((id) => ({ id, l: lvl(id) })).filter((c) => c.l.lv >= a && c.l.lv <= b && c.l.atk <= atk && c.l.n >= 15)
      .sort((p, q) => x.dens[q.id] - x.dens[p.id]).slice(0, 2).forEach((c) => { if (out.some((o) => o.id === 'add|' + c.id)) return; out.push({ id: 'add|' + c.id, kind: 'add', title: nm(c.id), why: '경험치가 같은 구간 맵보다 ' + Math.round((x.dens[c.id] / med - 1) * 100) + '% 촘촘해요. 몹 ' + c.l.n + '마리 (' + x.data.maps[c.id].m.slice(0, 3).map(([q, n]) => (x.data.mobs[q].ko || x.data.mobs[q].n) + ' ' + n).join(', ') + '). 맵 자료로만 본 예상이라 한두 봇으로 먼저 시험해 보세요', map: c.id, range: m.lo + '~' + m.hi }); });
  }
  return out;
}

// 하루 합계. pre = 10레벨 전(암허스트)에 쓴 시간
// to15(날짜) = 서버가 아는 그날 15레벨 찍은 수 (행동 기록을 켜기 전 것까지)
function total(st, d, to15) {
  const D = st.S.days[d]; if (!D) return null;
  const cs = Object.values(D.cars), t = (k) => Math.round(cs.reduce((a, c) => a + (c[k] || 0), 0));
  return { cars: cs.length, min: t('min'), exp: t('exp'), meso: t('meso'), hit: t('hit'), die: t('die'), ups: cs.reduce((a, c) => a + Math.max(0, c.lv1 - c.lv0), 0), to15: to15 ? to15(d) : Object.values(st.S.life).filter((L) => L.at15 && !L.late && dayOf(L.at15) === d).length, pre: Math.round(Object.values(D.maps).reduce((a, m) => a + ((m['1~9'] || [0])[0]), 0)) };
}
// 하루 보고서: 합계 · 맵 성적 · 캐릭터 순위 · 15레벨 최단 기록
function report(st, d, to15) {
  const D = st.S.days[d] || { maps: {}, cars: {}, crowd: {} }, cars = Object.entries(D.cars).map(([car, c]) => ({ car, lab: c.lab || car, lv0: c.lv0, lv1: c.lv1, min: Math.round(c.min), exp: Math.round(c.exp), meso: Math.round(c.meso), hit: c.hit || 0, die: c.die || 0, exph: c.min >= 10 ? Math.round(c.exp / c.min * 60) : null }));
  const p = perf({ maps: D.maps, crowd: D.crowd }, [...new Set([...Object.keys(D.maps), ...Object.keys(D.crowd)])]), days = Object.keys(st.S.days).sort().reverse();
  // 15레벨 최단 기록: 처음부터 기록된 캐릭터끼리 게임 시간으로. 도중부터 기록된 캐릭터는 from 레벨을 붙여 뒤에
  const run = ([car, L]) => ({ car, lab: L.lab || car, lv: L.lv || L.lv0, from: L.lv0 <= 3 ? 1 : L.lv0, min: Math.round(L.min), m10: L.m10 != null && L.lv0 <= 3 ? Math.round(L.m10) : null, to15: L.m10 != null ? Math.round(L.min - L.m10) : null, day: L.at15 ? dayOf(L.at15) : null }), life = Object.entries(st.S.life);
  const race = life.filter(([, L]) => L.at15 && !L.late).map(run).sort((a, b) => (a.from > 1) - (b.from > 1) || a.min - b.min);
  const next = life.filter(([car, L]) => !L.at15 && L.lv0 <= 3 && L.lv >= 10).map(run).sort((a, b) => b.lv - a.lv || a.min - b.min).slice(0, 5);
  return { day: d, days, total: total(st, d, to15), prev: total(st, days.find((x) => x < d), to15), maps: Object.values(p.rows).filter((r) => r.min >= 5), cars, race, next };
}
// 이동 · 사냥 시간: 날마다 합계(모두)와, 최근 n일의 캐릭터별 줄. v = [1~9, 10, 11~] 묶음마다 [사냥, 이동, 상점 · NPC, 멈춤] 분, bots = 그날 켜진 봇 수
function times(st, n = 7) {
  const r1 = (a) => (a ? a.map((x) => Math.round(x * 10) / 10) : null), ds = Object.keys(st.S.days).filter((d) => st.S.days[d].time).sort().reverse(), days = [], rows = [];
  ds.forEach((d, i) => {
    const D = st.S.days[d], v = [0, 1, 2].map(() => [0, 0, 0, 0]);
    for (const [car, x] of Object.entries(D.time)) {
      for (const b in x) x[b].forEach((y, k) => { v[b][k] += y; });
      if (i < n) { const q = D.cars[car] || {}, L = st.S.life[car] || {}; rows.push({ d, car, lab: q.lab || L.lab || car, lv0: q.lv0 ?? L.lv0 ?? null, lv1: q.lv1 ?? L.lv ?? null, v: [0, 1, 2].map((b) => r1(x[b])) }); }
    }
    days.push({ d, v: v.map(r1), bots: Object.keys(D.time).length });
  });
  return { days, rows };
}
// 맵마다 발판 1000칸에 있는 몹 경험치 (실제 기록이 없는 맵의 "예상"에만). geo = public/data/geo.json
function density(data, geo) {
  const out = {};
  for (const id in geo) { const d = data.maps[id]; if (!d || !d.m) continue; let len = 0, e = 0; for (const f of geo[id].f) for (let i = 0; i + 3 < f.length; i += 2) len += Math.abs(f[i + 2] - f[i]); for (const [k, c] of d.m) if (data.mobs[k]) e += c * data.mobs[k].exp; if (len) out[id] = e / len * 1000; }
  return out;
}
module.exports = { density, make, perf, suggest, report, times, dayOf, BANDS };
