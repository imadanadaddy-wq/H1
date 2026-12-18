// 사냥터: 맵 · 채널 나눠 주기와 CC (형 2026-12-17 규칙, 12-18 번호 · 레벨 · 채널 배분). 서버가 판단하고 워커 0.6.0이 실행해요.
// - 표의 레벨은 최소 입장 조건일 뿐 (형 12-18): 레벨이 맞는 맵은 모두 같은 후보. 범위 끝을 넘으면 그 맵은 빠지고, 맞는 맵이 없으면 디유 원래 경로로.
// - 사냥 중에 설정 프로필을 안 바꿔요 (형 12-18: 디유가 무거워서 껐다 켜면 죽어요). TRACK마다 자기 프로필(육성 1-1)을 쓰고, 맵은 워커가 디유 경로 칸만 바꾸고(route), CC도 디유가 켜진 채로 해요.
// - 서버가 보는 것: 봇마다 붐빔(그 맵 · 채널의 다른 사람 수), 봇들이 본 (맵, 채널) 붐빔 30분, 우리 봇이 있거나 가기로 한 채널.
// - 맵을 정할 때 채널도 정해요: 우리 봇이 없는 채널 중 최근에 비었던 곳 → 안 본 곳(무작위) → 남이 있어도 자리가 있는 곳. 최근에 넘쳤던 곳은 빼요.
//   지금 채널에 자리가 있으면 그대로 (CC 안 함). 없으면 우리 봇이 있는 채널로 가서 파티. 우리 봇끼리 겹치면 나중에 온 봇이 빈 채널로 옮겨요.
// - 맵이 최대 인원(내 봇 포함)을 넘으면 나중에 온 우리 봇이 CC: 낯선 사람이 있으면 2분(빈 집 10분) 기다린 뒤. CC를 다 쓰면 가장 가까운 맵.
// 맵 번호는 meowdb로 확인. 칸 수(HOPS)는 GCW가 모은 실제 포탈 연결로 셈 (같은 게임 자료, 형 2026-12-18 "자료는 공유하세요").
// 15 이후 구간: MAPS에 줄을 더하고 HOPS에 그 맵의 칸 수를 더하면 같은 규칙으로 돌아요.
const MAPS = [
  { key: '15-1', id: 10001021, name: 'Mushroom Garden', lo: 10, hi: 15, max: 2, cc: 2 },
  { key: '15-2', id: 10002031, name: 'Dungeon, Southern Forest I', lo: 10, hi: 15, max: 2, cc: 2 },
  { key: '15-3', id: 10001020, name: 'A Hill West of Henesys', lo: 10, hi: 15, max: 5, cc: 2 },
  { key: '15-4', id: 10003050, name: 'Kerning City Middle Forest I', lo: 10, hi: 15, max: 2, cc: 2 },
  { key: '15-5', id: 10002050, name: 'The Field Up North of Ellinia', lo: 10, hi: 15, max: 4, cc: 2 },
  { key: '15-6', id: 10001002, name: 'An Empty House', lo: 13, hi: 17, max: 2, cc: 3, wait: 10 },   // 누가 오면 10분 기다린 뒤 CC, 3번
  { key: '15-7', id: 10003051, name: 'Kerning City Middle Forest II', lo: 13, hi: 17, max: 2, cc: 2, next: '15-8' },
  { key: '15-8', id: 10003052, name: 'Kerning City Middle Forest III', lo: 13, hi: 17, max: 2, cc: 2, next: '15-7' },
];
const HOPS = {   // HOPS[a][b] = 맵 a에서 b까지 맵 칸 수 (없으면 99로 봐요)
  10001021: { 10002031: 8, 10001020: 1, 10003050: 4, 10002050: 11, 10001002: 4, 10003051: 5, 10003052: 6 },
  10002031: { 10001021: 8, 10001020: 7, 10003050: 10, 10002050: 5, 10001002: 6, 10003051: 11, 10003052: 12 },
  10001020: { 10001021: 1, 10002031: 7, 10003050: 3, 10002050: 10, 10001002: 3, 10003051: 4, 10003052: 5 },
  10003050: { 10001021: 4, 10002031: 10, 10001020: 3, 10002050: 13, 10001002: 6, 10003051: 1, 10003052: 2 },
  10002050: { 10001021: 11, 10002031: 5, 10001020: 10, 10003050: 13, 10001002: 9, 10003051: 14, 10003052: 15 },
  10001002: { 10001021: 4, 10002031: 6, 10001020: 3, 10003050: 6, 10002050: 9, 10003051: 7, 10003052: 8 },
  10003051: { 10001021: 5, 10002031: 11, 10001020: 4, 10003050: 1, 10002050: 14, 10001002: 7, 10003052: 1 },
  10003052: { 10001021: 6, 10002031: 12, 10001020: 5, 10003050: 2, 10002050: 15, 10001002: 8, 10003051: 1 },
};
const WAIT_MIN = 2;      // 형: 빈 집이 아닌 맵은 넘친 상태가 2분 이어지면 CC
const FULL_MIN = 30;     // 우리 봇이 CC를 다 쓰고 떠난 맵은 30분 동안 "포화"로 보고 안 감 (내 기본값)
const LAND_MIN = 2;      // 정한 채널에 2분 안에 안 닿으면 (전투 중 · 막힘) 다른 채널로
const OBS_MIN = 30;      // 봇들이 본 (맵, 채널) 붐빔은 30분 동안 써요 (서버 메모리)
// 디유 경로 칸에 넣을 글 (형 15-7 JSON의 "13-17: 10003051" 꼴). 레벨은 표 전체 범위: 맵마다 자르면 레벨이 오른 순간 갈 곳이 없어져요
const BAND = Math.min(...MAPS.map((m) => m.lo)) + '-' + Math.max(...MAPS.map((m) => m.hi));
const routeOf = (m) => BAND + ': ' + m.id;

const byKey = (k) => MAPS.find((m) => m.key === k) || null;
const byId = (id) => MAPS.find((m) => m.id === id) || null;
const fits = (m, lv) => lv >= m.lo && lv <= m.hi;
const hops = (a, b) => (a === b ? 0 : (HOPS[a] && HOPS[a][b]) ?? (HOPS[b] && HOPS[b][a]) ?? 99);
const pickOne = (a, rnd) => (a.length ? a[Math.floor(rnd() * a.length) % a.length] : null);

// 붐빔 기록: obs['맵|채널'] = { at, sx(우리 봇이 아닌 사람 수), pl(보고한 봇 말고 전부) }. 표에 있는 맵만, 30분 지난 것은 지워요
function observe(obs, map, ch, x, now, U = 60000) {
  if (!byId(map) || !(ch >= 1) || typeof x.sx !== 'number') return;
  obs[map + '|' + ch] = { at: now, sx: x.sx, pl: typeof x.pl === 'number' ? x.pl : null };
  for (const k of Object.keys(obs)) if (now - obs[k].at > OBS_MIN * U) delete obs[k];
}
const seen = (obs, m, ch, now, U) => { const x = obs && obs[m.id + '|' + ch]; return x && now - x.at <= OBS_MIN * U ? x : null; };
const overOf = (m, x) => x.sx + 1 > m.max;   // 우리 봇 하나가 들어가면 최대를 넘는 채널
// 맵마다 본 채널 수 · 넘친 채널 수 · 붐빔률 · 채널마다 최근 인원 (맵 고르기 · 화면)
function crowd(obs, now, U = 60000) {
  const out = {};
  for (const m of MAPS) {
    const chs = [];
    for (const k of Object.keys(obs || {})) {
      const [map, ch] = k.split('|').map(Number), x = obs[k];
      if (map === m.id && now - x.at <= OBS_MIN * U) chs.push({ ch, sx: x.sx, pl: x.pl, ago: now - x.at, over: overOf(m, x) });
    }
    chs.sort((a, b) => a.ch - b.ch);
    const over = chs.filter((x) => x.over).length;
    out[m.key] = { seen: chs.length, over, rate: chs.length ? over / chs.length : 0, chs };
  }
  return out;
}

// 채널 고르기 (맵 m): 우리 봇이 그 맵에 있거나 가기로 한 채널 · 해 본 채널 · 최근에 넘친 채널은 빼고,
// 최근에 빈 곳 → 안 본 곳(무작위) → 남이 있어도 자리가 있는 곳(적은 순). stay = 지금 채널에 자리가 있으면 그대로.
// join = 그래도 없으면 우리 봇 채널 중 들어가도 최대를 안 넘는 곳 → 파티. 답: { ch, join } | null
function pickCh(m, c, bots, o, now, { stay = false, join = true, tried = [] } = {}) {
  const U = o.unit || 60000, rnd = o.rnd || Math.random, N = o.chs || 40;
  const ours = new Map();
  for (const b of bots) {
    const chs = new Set();
    if (b.map === m.id && b.ch != null) chs.add(b.ch);
    if (b.hunt && b.hunt.key === m.key && b.hunt.ch != null) chs.add(b.hunt.ch);
    chs.forEach((ch) => ours.set(ch, [...(ours.get(ch) || []), b]));
  }
  const look = (ch) => (c.map === m.id && ch === c.ch && typeof c.sx === 'number' ? { sx: c.sx } : seen(o.obs, m, ch, now, U));   // 지금 채널은 이 봇의 보고로
  const empty = [], unknown = [], some = [];
  for (let ch = 1; ch <= N; ch++) {
    if (ours.has(ch) || tried.includes(ch) || (!stay && ch === c.ch)) continue;
    const x = look(ch);
    if (!x) unknown.push(ch); else if (!overOf(m, x)) (x.sx === 0 ? empty : some).push(ch);
  }
  if (stay && c.ch != null && (empty.includes(c.ch) || unknown.includes(c.ch))) return { ch: c.ch, join: false };
  some.sort((a, b) => look(a).sx - look(b).sx || a - b);
  const ch = pickOne(empty, rnd) ?? pickOne(unknown, rnd) ?? (some.length ? some[0] : null);
  if (ch != null) return { ch, join: false };
  if (!join) return null;
  const room = [...ours].filter(([ch, bs]) => {
    if (ch === c.ch || tried.includes(ch)) return false;
    const there = bs.filter((b) => b.map === m.id && b.ch === ch);   // 그 채널에 있는 봇의 보고: 그 봇 + 다른 사람
    const x = look(ch);
    const people = there.length ? Math.max(...there.map((b) => 1 + (b.pl || 0))) : bs.length + (x ? x.sx : 0);
    return people + 1 <= m.max;
  }).map(([ch]) => ch);
  const j = pickOne(room, rnd);
  return j != null ? { ch: j, join: true } : null;
}

// c = 이 봇 { name, char, level, job, map, ch, pl(맵의 다른 사람 수), sx(그중 우리 봇이 아닌 수), hunt }
// bots = 최근에 보고한 다른 우리 봇들 (같은 꼴), o = { chs, full: { key: 시각 }, obs, unit(1분 ms), rnd }
// 답: { hunt: 이 봇의 새 상태(null = 지움), ans: 워커에 줄 것 { route, key, map, ch, lead, group, why } | null, full: 포화로 표시할 맵 key, ev: 최근 일에 남길 글 }
// hunt = { key, at, ch(정한 채널), ch_at, cc(넘쳐서 쓴 CC 수), tried, got(맵에 닿음), here, arr, over, why }
function plan(c, bots, o, now) {
  const U = o.unit || 60000, lv = c.level || 0;
  const ok = MAPS.filter((m) => fits(m, lv));
  if (!(c.job >= 100) || !ok.length) return { hunt: null, ans: null, why: '사냥터 레벨 밖 (' + lv + '레벨, 직업 ' + (c.job || 0) + ')' };   // 디유 원래 경로로
  const full = (k) => o.full[k] != null && now - o.full[k] < FULL_MIN * U;
  const count = (k) => bots.filter((b) => b.hunt && b.hunt.key === k).length;
  const rate = (m) => { let n = 0, over = 0; for (let ch = 1; ch <= (o.chs || 40); ch++) { const x = seen(o.obs, m, ch, now, U); if (x) { n++; if (overOf(m, x)) over++; } } return n ? over / n : 0; };
  const order = (a, b) => MAPS.indexOf(a) - MAPS.indexOf(b);
  const assign = (m, x) => { const p = pickCh(m, c, bots, o, now, { stay: true }); return { key: m.key, at: now, cc: 0, tried: [], ch: p ? p.ch : null, ch_at: now, ...(p && p.join ? { why: '우리 봇과 파티' } : {}), ...x }; };
  const cur = c.hunt ? byKey(c.hunt.key) : null;
  let h = cur && fits(cur, lv) ? { ...c.hunt, tried: [...(c.hunt.tried || [])] } : null;
  let ev = null;
  if (!h) {   // 맵 고르기: 레벨이 맞고 포화가 아닌 맵 중 붐빔률 → 우리 봇 수 / 최대 → 지금 맵에서 가까운 곳 → 표 순서
    const pool = ok.filter((m) => !full(m.key)).length ? ok.filter((m) => !full(m.key)) : ok;
    const m = [...pool].sort((a, b) => rate(a) - rate(b) || count(a.key) / a.max - count(b.key) / b.max || hops(c.map, a.id) - hops(c.map, b.id) || order(a, b))[0];
    h = assign(m);
    ev = m.key + ' ' + m.name + '로 (' + lv + '레벨' + (cur ? ', ' + cur.key + ' 레벨 범위 밖' : '') + (h.ch != null ? ', ch' + h.ch : '') + ')';
  }
  const m = byKey(h.key);
  const ans = { route: routeOf(m), key: m.key, map: m.id };
  // 정한 채널로: 워커가 디유가 켜진 채로 CC (싸우는 중이면 거절돼서 20초마다 다시, 맵으로 걷는 동안에도). 2분 넘게 안 닿으면 다른 채널로
  if (h.ch != null && c.ch !== h.ch && now - (h.ch_at || now) > LAND_MIN * U) {
    const old = h.ch;
    if (!h.tried.includes(old)) h.tried.push(old);
    const p = pickCh(m, c, bots, o, now, { stay: true, tried: h.tried });
    h.ch = p ? p.ch : null; h.ch_at = now; h.why = p && p.join ? '우리 봇과 파티' : '안 닿아서 다른 채널';
    ev = (ev ? ev + ' · ' : '') + m.key + ' ch' + old + ' 안 닿음 → ' + (h.ch != null ? 'ch' + h.ch : '지금 채널 그대로');
  }
  if (h.ch != null && c.ch !== h.ch) return { hunt: h, ans: { ...ans, ch: h.ch, why: 'CC ' + h.ch + '로' + (h.why ? ' (' + h.why + ')' : '') }, ev };
  if (h.ch != null) ans.ch = h.ch;
  if (c.map !== m.id) { delete h.here; return { hunt: h, ans: { ...ans, why: m.key + '로 가는 중' }, ev }; }
  if (h.ch == null) h.ch = c.ch;   // 채널을 못 정했으면 닿은 채널 그대로
  if (!h.got) { h.got = now; ev = (ev ? ev + ' · ' : '') + m.key + ' 도착 ch' + c.ch + ' (' + Math.round((now - h.at) / U) + '분)'; }   // 디유가 바뀐 경로를 따랐다는 증거
  ans.ch = c.ch;
  if (h.here !== c.ch) { h.here = c.ch; h.arr = now; delete h.over; }
  const mine = bots.filter((b) => b.map === m.id && b.ch === c.ch && b.hunt && b.hunt.key === m.key && b.hunt.here === c.ch);
  const team = [{ name: c.name, char: c.char, arr: h.arr }, ...mine.map((b) => ({ name: b.name, char: b.char, arr: b.hunt.arr || 0 }))]
    .sort((a, b) => a.arr - b.arr || (a.name < b.name ? -1 : 1));
  ans.lead = team[0].char || null;   // 먼저 온 봇이 파티장
  ans.group = team.filter((x) => x.name !== c.name && x.char).map((x) => x.char);
  const last = team[team.length - 1].name === c.name;
  const move = (p, why, text, count) => {
    h.ch = p.ch; h.ch_at = now; h.why = why + (p.join ? ', 우리 봇과 파티' : '');
    if (count && !h.tried.includes(p.ch)) h.tried.push(p.ch);
    return { hunt: h, ans: { ...ans, ch: p.ch, why: 'CC ' + p.ch + '로 (' + h.why + ')' }, ev: text };
  };
  const total = 1 + (c.pl || 0);
  if (total <= m.max) {
    delete h.over;
    if (team.length > 1 && last) {   // 우리 봇끼리 겹침: 빈 채널이 있으면 나중에 온 봇이 옮겨요 (CC 횟수는 안 셈)
      const p = pickCh(m, c, bots, o, now, { join: false, tried: h.tried });
      if (p) return move(p, '우리 봇과 겹침', m.key + ' ch' + c.ch + ' 우리 봇끼리 겹침 → ch' + p.ch, false);
    }
    return { hunt: h, ans: { ...ans, why: '사냥 ' + total + '/' + m.max }, ev };
  }
  if (h.over == null) h.over = now;
  const stay = (why) => ({ hunt: h, ans: { ...ans, why: '넘침 ' + total + '/' + m.max + ', ' + why }, ev });
  if (!last) return stay('나중에 온 봇이 CC');
  const wait = (c.sx || 0) > 0 ? (m.wait || WAIT_MIN) * U : 0;   // 우리 봇끼리만 넘치면 바로
  if (now - h.over < wait) return stay(Math.ceil((wait - (now - h.over)) / U) + '분 기다림');
  if (h.cc < m.cc) {
    const p = pickCh(m, c, bots, o, now, { tried: h.tried });
    if (p) {
      h.cc++;
      return move(p, 'CC ' + h.cc + '/' + m.cc, m.key + ' 넘침 ' + total + '/' + m.max + ' → CC ' + h.cc + '/' + m.cc + ' ch' + p.ch + (p.join ? ' (우리 봇 채널)' : ''), true);
    }
  }
  // CC를 다 써도 넘침 → 가장 가까운 맵 (15-7 ↔ 15-8은 형이 정한 대로 먼저). 거리가 같으면 붐빔률 → 우리 봇 수 → 표 순서
  const near = MAPS.filter((x) => x !== m && fits(x, lv) && !full(x.key))
    .sort((a, b) => (b.key === m.next) - (a.key === m.next) || hops(m.id, a.id) - hops(m.id, b.id) || rate(a) - rate(b) || count(a.key) - count(b.key) || order(a, b))[0];
  if (!near) { h.cc = 0; h.tried = []; return { hunt: h, full: m.key, ans: { ...ans, why: '갈 맵이 없어 여기서 CC 다시' }, ev: m.key + ' CC ' + m.cc + '번 써도 넘침, 갈 맵이 없어 CC 다시' }; }
  const nh = assign(near, { from: m.key });
  return { hunt: nh, full: m.key, ans: { route: routeOf(near), key: near.key, map: near.id, ...(nh.ch != null ? { ch: nh.ch } : {}), why: m.key + ' → ' + near.key },
    ev: m.key + ' CC ' + m.cc + '번 써도 넘침 → ' + near.key + ' ' + near.name + ' (' + hops(m.id, near.id) + '칸' + (nh.ch != null ? ', ch' + nh.ch : '') + ')' };
}

module.exports = { MAPS, HOPS, routeOf, WAIT_MIN, FULL_MIN, LAND_MIN, OBS_MIN, hops, observe, crowd, pickCh, plan };
