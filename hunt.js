// 사냥터: 맵 · 채널 나눠 주기와 CC (형 2026-12-17 규칙, 12-18 번호 · 레벨 · 채널 배분). 서버가 판단하고 워커 0.6.0이 실행해요.
// - 표의 레벨은 최소 입장 조건일 뿐 (형 12-18): 레벨이 맞는 맵은 모두 같은 후보. 범위 끝을 넘으면 그 맵은 빠지고, 맞는 맵이 없으면 디유 원래 경로로.
// - 사냥 중에 설정 프로필을 안 바꿔요 (형 12-18: 디유가 무거워서 껐다 켜면 죽어요). TRACK마다 자기 프로필(육성 1-1)을 쓰고, 맵은 워커가 디유 경로 칸만 바꾸고(route), CC도 디유가 켜진 채로 해요.
// - 서버가 보는 것: 봇마다 붐빔(그 맵 · 채널의 다른 사람 수), 봇들이 본 (맵, 채널) 붐빔 30분, 우리 봇이 있거나 가기로 한 채널.
// - 맵을 정할 때 채널도 정해요: 우리 봇이 없는 채널 중 최근에 비었던 곳 → 안 본 곳(무작위) → 남이 있어도 자리가 있는 곳. 최근에 넘쳤던 곳은 빼요.
//   지금 채널에 자리가 있으면 그대로 (CC 안 함). 없으면 우리 봇이 있는 채널로 가서 파티. 우리 봇끼리 겹치면 나중에 온 봇이 빈 채널로 옮겨요.
// - 맵이 최대 인원(내 봇 포함)을 넘으면 나중에 온 우리 봇이 CC: 낯선 사람이 있으면 2분(빈 집 10분) 기다린 뒤. CC를 다 쓰면 가장 가까운 맵.
// - 파티 (형 2026-12-20 "내 봇들끼리 파티를 최소 2~3인 맵 크기에 맞춰", "자꾸 탈퇴하고 서로 파티를 만들고 충돌하는 일은 없었으면"): o.party면 파티마다 파티장이 하나(hunt.p = 파티장 CAR 이름).
//   맵 · 채널은 파티장만 정하고 파티원은 그대로 따라가요(따로 CC 안 함). 한 채널에 한 파티. 상점에 가거나 잠깐 끊겨도 자리는 그대로, 파티장이 8분 넘게 없으면 한 봇만 이어받아요.
//   혼자면 5분 뒤부터 자리 있는 파티로 합쳐요 (둘이 서로 옮기지 않게 나중에 온 쪽만).
// 맵 표는 형이 MAP 탭에서 바꿔요 (형 12-18 "제가 맵을 세팅하게끔"): settings.hunt.maps를 서버가 use()로 넣고, 없으면 아래 처음 표.
// 칸 수는 맵 자료(public/data/maps.json, GCW가 모은 실제 포탈 연결)로 셈 (같은 게임 자료, 형 2026-12-18 "자료는 공유하세요").
const DATA = require('./public/data/maps.json');
const FIRST = [
  { key: '15-1', id: 10001021, name: 'Mushroom Garden', memo: '머쉬룸 가든', lo: 10, hi: 15, max: 2, cc: 2 },
  { key: '15-2', id: 10002031, name: 'Dungeon, Southern Forest I', memo: '남던', lo: 10, hi: 15, max: 2, cc: 2 },
  { key: '15-3', id: 10001020, name: 'A Hill West of Henesys', memo: '헤네시스 서쪽 언덕', lo: 10, hi: 15, max: 5, cc: 2 },
  { key: '15-4', id: 10003050, name: 'Kerning City Middle Forest I', memo: '커닝 중간숲 1', lo: 10, hi: 15, max: 2, cc: 2 },
  { key: '15-5', id: 10002050, name: 'The Field Up North of Ellinia', memo: '엘리니아 북쪽 필드', lo: 10, hi: 15, max: 4, cc: 2 },
  { key: '15-6', id: 10001002, name: 'An Empty House', memo: '빈 집', lo: 13, hi: 17, max: 2, cc: 3, wait: 10 },   // 누가 오면 10분 기다린 뒤 CC, 3번
  { key: '15-7', id: 10003051, name: 'Kerning City Middle Forest II', memo: '커닝 중간숲 2', lo: 13, hi: 17, max: 2, cc: 2, next: '15-8' },
  { key: '15-8', id: 10003052, name: 'Kerning City Middle Forest III', memo: '커닝 중간숲 3', lo: 13, hi: 17, max: 2, cc: 2, next: '15-7' },
];
let MAPS = FIRST;
const use = (list) => { MAPS = Array.isArray(list) ? list : FIRST; };
const live = () => MAPS.filter((m) => !m.off);   // 쉬게 한 맵은 안 골라요
const WAIT_MIN = 2;      // 형: 빈 집이 아닌 맵은 넘친 상태가 2분 이어지면 CC
const FULL_MIN = 30;     // 우리 봇이 CC를 다 쓰고 떠난 맵은 30분 동안 "포화"로 보고 안 감 (내 기본값)
const LAND_MIN = 2;      // 정한 채널에 2분 안에 안 닿으면 (전투 중 · 막힘) 다른 채널로
const JOIN_MIN = 5, GRACE_MIN = 8;      // 파티: 혼자 이만큼 있으면 합칠 파티를 찾음 / 짝이나 파티장이 안 보여도 이만큼은 그대로 기다림 (튕겨서 다시 켜지는 시간)
const STRAY_MIN = 10, AVOID_MIN = 30, JOIN_HOPS = 8;   // 파티 채널에 이만큼 못 닿으면 그 파티는 그만 / 그만둔 파티에 다시 안 가는 시간 / 혼자인 봇이 합치러 가는 최대 칸 수
const OBS_MIN = 30;      // 봇들이 본 (맵, 채널) 붐빔은 30분 동안 써요 (서버 메모리)
// 디유 경로 칸에 넣을 글 (형 15-7 JSON의 "13-17: 10003051" 꼴). 레벨은 표 전체 범위: 맵마다 자르면 레벨이 오른 순간 갈 곳이 없어져요
const routeOf = (m) => { const L = live(); return Math.min(m.lo, ...L.map((x) => x.lo)) + '-' + Math.max(m.hi, ...L.map((x) => x.hi)) + ': ' + m.id; };

const nm = (m) => m.name;   // 형 12-18: 최근 일 · 화면 글에는 번호(15-1) 말고 맵 이름, 이름은 영문명으로 (memo는 형이 적어 두는 글일 뿐)
const byKey = (k) => live().find((m) => m.key === k) || null;
const fits = (m, lv) => lv >= m.lo && lv <= m.hi;
const far = new Map();   // 맵 → { 맵: 칸 수 } (한 번 세면 기억)
function steps(a) {
  if (far.has(a)) return far.get(a);
  const d = { [a]: 0 }, q = [a];
  for (let i = 0; i < q.length; i++) for (const y of (DATA.maps[q[i]] || { to: [] }).to) if (d[y] == null) { d[y] = d[q[i]] + 1; q.push(y); }
  far.set(a, d); return d;
}
const hops = (a, b) => steps(a)[b] ?? steps(b)[a] ?? 99;   // 길이 없거나 모르는 맵은 99
const pickOne = (a, rnd) => (a.length ? a[Math.floor(rnd() * a.length) % a.length] : null);

// 붐빔 기록: obs['맵|채널'] = { at, sx(우리 봇이 아닌 사람 수), pl(보고한 봇 말고 전부) }. 몹이 있는 맵은 모두 (표에 넣기 전에도 MAP 탭에서 보이게), 30분 지난 것은 지워요
function observe(obs, map, ch, x, now, U = 60000) {
  if (!(DATA.maps[map] || {}).m || !(ch >= 1) || typeof x.sx !== 'number') return;
  obs[map + '|' + ch] = { at: now, sx: x.sx, pl: typeof x.pl === 'number' ? x.pl : null };
  for (const k of Object.keys(obs)) if (now - obs[k].at > OBS_MIN * U) delete obs[k];
}
const seen = (obs, m, ch, now, U) => { const x = obs && obs[m.id + '|' + ch]; return x && now - x.at <= OBS_MIN * U ? x : null; };
const overOf = (m, x, n = 1) => x.sx + n > m.max;   // 우리 봇 n개(보통 하나, 파티면 파티 전체)가 들어가면 최대를 넘는 채널
const capOf = (m) => Math.min(m.pt || (m.max >= 3 ? 3 : 2), m.max);   // 파티 인원: 형이 MAP 탭에서 정한 수, 없으면 최대 3명부터 3인 · 아니면 2인 (1 = 파티 안 함)
const leads = (b) => !!(b && b.hunt && b.hunt.p === b.name);
const matesOf = (name, bots) => bots.filter((b) => b.name !== name && b.hunt && b.hunt.p === name);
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

// 봇들이 30분 안에 지나가며 본 맵마다 { seen: 채널 수, avg: 우리 봇이 아닌 사람 평균 } (MAP 탭)
function people(obs, now, U = 60000) {
  const out = {};
  for (const k of Object.keys(obs || {})) if (now - obs[k].at <= OBS_MIN * U) { const o = out[k.split('|')[0]] ||= { seen: 0, avg: 0 }; o.avg = (o.avg * o.seen + obs[k].sx) / ++o.seen; }
  return out;
}

// 채널 고르기 (맵 m): 우리 봇이 그 맵에 있거나 가기로 한 채널 · 해 본 채널 · 최근에 넘친 채널은 빼고,
// 최근에 빈 곳 → 안 본 곳(무작위) → 남이 있어도 자리가 있는 곳(적은 순). stay = 지금 채널에 자리가 있으면 그대로.
// join = 그래도 없으면 우리 봇 채널 중 들어가도 최대를 안 넘는 곳 → 파티. 답: { ch, join } | null
function pickCh(m, c, bots, o, now, { stay = false, join = true, tried = [], n = 1 } = {}) {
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
    if (!x) unknown.push(ch); else if (!overOf(m, x, n)) (x.sx === 0 ? empty : some).push(ch);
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

// 파티에서 이 봇이 할 일. 답: 파티원이면 { hunt, ans, ev } (파티장을 따라감), 파티장이거나 혼자면 { hunt: 이어 갈 상태 | null(새로 정함), say, no }
function crew(c, bots, o, now, ok, pin, full) {
  const U = o.unit || 60000, h = c.hunt ? { ...c.hunt, tried: [...(c.hunt.tried || [])] } : null;
  const can = (L) => { const m = byKey(L.hunt.key); return m && ok.includes(m) && capOf(m) > 1 && (!pin || pin === m) ? m : null; };   // 그 파티 맵에 갈 수 있는지 (레벨 · 형이 정한 맵)
  const there = (L, m) => [L, ...matesOf(L.name, bots)].filter((b) => b !== c && b.map === m.id && b.ch === L.hunt.ch);
  const strangers = (L, m) => { const t = there(L, m), x = t.length ? null : seen(o.obs, m, L.hunt.ch, now, U); return t.length ? Math.max(...t.map((b) => b.sx || 0)) : x ? x.sx : 0; };
  const room = (L, m) => { const n = 1 + matesOf(L.name, bots).filter((b) => b !== c).length; return n < capOf(m) && strangers(L, m) + n + 1 <= m.max; };
  const no = h && h.no ? h.no : {}, avoid = (L) => no[L.name] != null && now - no[L.name] < AVOID_MIN * U;
  const join = (L, m, x) => member(c, { key: m.key, at: now, j: now, cc: 0, tried: [], no, ...x, p: L.name }, L, m, bots, o, now, nm(m) + ' 파티에 합침');
  const mine = h && byKey(h.key), keep = !!mine && ok.includes(mine) && (!pin || pin === mine);
  if (h) { if (h.t != null && now - h.t > 2 * U) h.j = now; h.t = now; }   // 한동안 없다가 돌아옴: 그사이 들어온 봇을 밀어내지 않게 맨 뒤로
  if (h && h.p && h.p !== c.name) {   // 파티원
    const L = bots.find((b) => b.name === h.p), m = leads(L) ? can(L) : null;
    if (m && bots.filter((b) => b !== L && b.hunt && b.hunt.p === L.name && (b.hunt.j - h.j || (b.name < c.name ? -1 : 1)) < 0).length + 2 <= capOf(m)) return member(c, h, L, m, bots, o, now);
    if (h.lost == null) h.lost = L ? now - GRACE_MIN * U : now;   // 파티장이 안 보이면 기다리고, 보이는데 파티가 안 맞으면(맵 레벨 · 파티 인원) 바로 정리
    const rest = bots.filter((b) => b.hunt && b.hunt.p === h.p), wait = now - h.lost;
    const s = bots.find((b) => leads(b) && b.hunt.prev === h.p && now - b.hunt.suc < 2 * GRACE_MIN * U && can(b) && room(b, can(b)));
    if (s) return join(s, can(s), { ...h, lost: undefined });
    if (keep && (wait < GRACE_MIN * U || (!c.pb && rest.some((b) => b.pb) && wait < (GRACE_MIN + 1) * U)))   // 게임 안 파티장인 봇이 있으면 그 봇이 먼저 이어받게 1분 더
      return { hunt: h, ans: { route: routeOf(mine), key: mine.key, map: mine.id, ...(h.ch != null ? { ch: h.ch } : {}), lead: h.pc || null, group: [h.pc, ...rest.map((b) => b.char)].filter(Boolean), why: '파티장을 기다림' } };
    if (keep) { const { lost, ...x } = h; return { hunt: { ...x, p: c.name, prev: h.p, suc: now, at: now, ch_at: now, cc: 0, tried: [] }, say: nm(mine) + ' 파티장 이어받음' }; }
    return lookFor(null);
  }
  if (h && !h.p) h.p = c.name;
  if (!h) return lookFor(null);
  if (matesOf(c.name, bots).length) { h.mt = now; return { hunt: h, no }; }
  const heir = keep && h.mt != null ? bots.find((L) => leads(L) && L.hunt.prev === c.name && now - L.hunt.suc < 30 * U && can(L) && room(L, can(L))) : null;
  if (heir) return join(heir, can(heir), { ...h });   // 튕겼다 돌아온 파티장: 이어받은 봇에게 바로 (게임 안에서는 아직 같은 파티예요)
  if (keep && h.mt != null && now - h.mt < GRACE_MIN * U) return { hunt: h, no };   // 짝이 방금 안 보임: 돌아올 때까지 자리 지킴
  return lookFor(keep ? h : null);

  function lookFor(h0) {   // 혼자: 자리 있는 파티 찾기. h0 = 지금 맵(있으면 5분 뒤부터, 가까운 곳만)
    if (h0 && now - h0.at < JOIN_MIN * U) return { hunt: h0, no };
    const soon = (L) => (Math.abs((L.level || 0) - c.level) > 2 || c.level >= can(L).hi ? 1 : 0);   // 레벨 차가 크거나 곧 맵 레벨을 넘으면 금방 갈라져서 뒤로
    const older = (L) => h0.at - L.hunt.at || (c.name < L.name ? -1 : 1);
    const list = bots.filter((L) => leads(L) && L.hunt.ch != null && !avoid(L) && can(L) && !full(L.hunt.key) && room(L, can(L))).filter((L) => {
      if (!h0) return true;
      if (hops(mine.id, can(L).id) > JOIN_HOPS) return false;
      const cameToMe = !matesOf(L.name, bots).length && fits(mine, L.level || 0) && capOf(mine) > 1 && (c.sx || 0) + 2 <= mine.max;   // 저쪽도 혼자이고 나에게 올 수 있으면 나중에 온 쪽만 옮겨요
      return !cameToMe || older(L) > 0;
    }).sort((a, b) => soon(a) - soon(b) || matesOf(a.name, bots).length - matesOf(b.name, bots).length || hops(c.map, can(a).id) - hops(c.map, can(b).id) || a.hunt.at - b.hunt.at || (a.name < b.name ? -1 : 1));
    return list.length ? join(list[0], can(list[0])) : { hunt: h0, no };
  }
}
// 파티원의 답: 파티장의 맵 · 채널 그대로
function member(c, h, L, m, bots, o, now, ev = null) {
  const U = o.unit || 60000, ch = L.hunt.ch ?? (L.map === m.id ? L.ch : null);
  if (h.key !== m.key) { h = { key: m.key, at: now, j: h.j, p: h.p, cc: 0, tried: [], no: h.no }; ev = '파티장 따라 → ' + nm(m); }
  delete h.lost; delete h.prev; delete h.suc; h.pc = L.char || h.pc;
  if (h.ch !== ch) { h.ch = ch; h.ch_at = now; }
  const all = [L, ...matesOf(L.name, bots).filter((b) => b !== c && b.name !== c.name)], n = all.length + 1;
  const ans = { route: routeOf(m), key: m.key, map: m.id, ...(ch != null ? { ch } : {}), lead: L.char || null, group: all.map((b) => b.char).filter(Boolean) };
  if (ch != null && c.ch !== ch) {
    if (now - h.ch_at > STRAY_MIN * U) return { hunt: null, no: { ...h.no, [L.name]: now }, say: nm(m) + ' ch' + ch + '에 못 닿아 파티를 그만둠' };
    return { hunt: h, ans: { ...ans, why: '파티 채널 ' + ch + '로' }, ev };
  }
  if (c.map !== m.id) { delete h.here; return { hunt: h, ans: { ...ans, why: '파티로 가는 중: ' + nm(m) }, ev }; }
  if (!h.got) { h.got = now; ev = (ev ? ev + ' · ' : '') + nm(m) + ' 도착 ch' + c.ch + ' (' + Math.round((now - h.at) / U) + '분)'; }
  if (h.here !== c.ch) { h.here = c.ch; h.arr = now; }
  return { hunt: h, ans: { ...ans, why: '파티 ' + n + '/' + capOf(m) + (c.pt > 1 ? '' : ', 초대 기다림') }, ev };
}

// c = 이 봇 { name, char, level, job, map, ch, pl(맵의 다른 사람 수), sx(그중 우리 봇이 아닌 수), hunt }
// bots = 최근에 보고한 다른 우리 봇들 (같은 꼴), o = { chs, full: { key: 시각 }, obs, unit(1분 ms), rnd, pin(형이 이 봇에 정한 맵 key: 레벨이 맞고 쉬지 않으면 늘 그 맵), party(우리 봇끼리 파티) }
// 답: { hunt: 이 봇의 새 상태(null = 지움), ans: 워커에 줄 것 { route, key, map, ch, lead(파티장), group(파티의 다른 봇), inv(지금 초대할 봇), why } | null, full: 포화로 표시할 맵 key, ev: 최근 일에 남길 글 }
// hunt = { key, at, ch(정한 채널), ch_at, cc(넘쳐서 쓴 CC 수), tried, got(맵에 닿음), here, arr, over, why, p(파티장), j(파티에 들어온 때), lost(파티장이 안 보인 때), prev · suc(누구를 언제 이어받았는지), mt(짝이 마지막으로 보인 때), t(마지막 보고), no(그만둔 파티) }
function plan(c, bots, o, now) {
  const U = o.unit || 60000, lv = c.level || 0;
  const ok = live().filter((m) => fits(m, lv));
  if (!(c.job >= 100) || !ok.length) return { hunt: null, ans: null, why: '사냥터 레벨 밖 (' + lv + '레벨, 직업 ' + (c.job || 0) + ')' };   // 디유 원래 경로로
  const full = (k) => o.full[k] != null && now - o.full[k] < FULL_MIN * U;
  const count = (k) => bots.filter((b) => b.hunt && b.hunt.key === k).length;
  const rate = (m) => { let n = 0, over = 0; for (let ch = 1; ch <= (o.chs || 40); ch++) { const x = seen(o.obs, m, ch, now, U); if (x) { n++; if (overOf(m, x)) over++; } } return n ? over / n : 0; };
  const order = (a, b) => MAPS.indexOf(a) - MAPS.indexOf(b);
  const pin = o.pin ? ok.find((m) => m.key === o.pin) : null;
  let was = c.hunt, say = null, no = null;
  if (o.party) { const r = crew(c, bots, o, now, ok, pin, full); if (r.ans) return r; was = r.hunt; say = r.say || null; no = r.no; }
  const mates = o.party ? matesOf(c.name, bots) : [], size = 1 + mates.length, others = bots.filter((b) => !mates.includes(b));   // others: 다른 파티 · 혼자인 우리 봇
  const suits = (m) => !mates.length || (capOf(m) >= size && mates.every((b) => fits(m, b.level || 0)));   // 파티 전체가 갈 수 있는 맵 먼저
  const assign = (m, x) => { const p = pickCh(m, c, others, o, now, { stay: true, n: size, join: !o.party }); return { ...(o.party ? { p: c.name, pc: c.char, j: now, ...(no && Object.keys(no).length ? { no } : {}) } : {}), key: m.key, at: now, cc: 0, tried: [], ch: p ? p.ch : null, ch_at: now, ...(p && p.join ? { why: '우리 봇과 파티' } : {}), ...x }; };
  const cur = was ? byKey(was.key) : null;
  let h = cur && fits(cur, lv) && (!pin || pin === cur) ? { ...was, tried: [...(was.tried || [])] } : null;
  let ev = say;
  if (!h) {   // 맵 고르기: 레벨이 맞고 포화가 아닌 맵 중 붐빔률 → 우리 봇 수 / 최대 → 지금 맵에서 가까운 곳 → 표 순서
    const pool = ok.filter((m) => !full(m.key)).length ? ok.filter((m) => !full(m.key)) : ok;
    const m = pin || [...pool].sort((a, b) => suits(b) - suits(a) || rate(a) - rate(b) || count(a.key) / a.max - count(b.key) / b.max || hops(c.map, a.id) - hops(c.map, b.id) || order(a, b))[0];
    h = assign(m);
    ev = (say ? say + ' · ' : '') + '→ ' + nm(m) + ' (' + (pin ? '형이 정함, ' : '') + lv + '레벨' + (pin ? '' : cur ? ', ' + nm(cur) + ' 레벨 범위 밖' : was ? ', 있던 맵은 뺐거나 쉼' : '') + (h.ch != null ? ', ch' + h.ch : '') + ')';
  }
  const m = byKey(h.key);
  const ans = { route: routeOf(m), key: m.key, map: m.id };
  if (o.party) { h.pc = c.char || h.pc; ans.lead = c.char || null; ans.group = mates.map((b) => b.char).filter(Boolean); ans.inv = []; }
  // 정한 채널로: 워커가 디유가 켜진 채로 CC (싸우는 중이면 거절돼서 20초마다 다시, 맵으로 걷는 동안에도). 2분 넘게 안 닿으면 다른 채널로
  if (h.ch != null && c.ch !== h.ch && now - (h.ch_at || now) > LAND_MIN * U) {
    const old = h.ch;
    if (!h.tried.includes(old)) h.tried.push(old);
    const p = pickCh(m, c, others, o, now, { stay: true, tried: h.tried, n: size, join: !o.party });
    h.ch = p ? p.ch : null; h.ch_at = now; h.why = p && p.join ? '우리 봇과 파티' : '안 닿아서 다른 채널';
    ev = (ev ? ev + ' · ' : '') + nm(m) + ' ch' + old + ' 안 닿음 → ' + (h.ch != null ? 'ch' + h.ch : '지금 채널 그대로');
  }
  if (h.ch != null && c.ch !== h.ch) return { hunt: h, ans: { ...ans, ch: h.ch, why: 'CC ' + h.ch + '로' + (h.why ? ' (' + h.why + ')' : '') }, ev };
  if (h.ch != null) ans.ch = h.ch;
  if (c.map !== m.id) { delete h.here; return { hunt: h, ans: { ...ans, why: '가는 중: ' + nm(m) }, ev }; }
  if (h.ch == null) h.ch = c.ch;   // 채널을 못 정했으면 닿은 채널 그대로
  if (!h.got) { h.got = now; ev = (ev ? ev + ' · ' : '') + nm(m) + ' 도착 ch' + c.ch + ' (' + Math.round((now - h.at) / U) + '분)'; }   // 디유가 바뀐 경로를 따랐다는 증거
  ans.ch = c.ch;
  if (h.here !== c.ch) { h.here = c.ch; h.arr = now; delete h.over; }
  const mine = others.filter((b) => b.map === m.id && b.ch === c.ch && b.hunt && b.hunt.key === m.key && b.hunt.here === c.ch && (!o.party || leads(b)));   // 파티면 다른 파티의 파티장만 (옮기는 건 파티장끼리 정함)
  const team = [{ name: c.name, char: c.char, arr: h.arr }, ...mine.map((b) => ({ name: b.name, char: b.char, arr: b.hunt.arr || 0 }))]
    .sort((a, b) => a.arr - b.arr || (a.name < b.name ? -1 : 1));
  if (o.party) ans.inv = mates.filter((b) => b.char && b.map === m.id && b.ch === c.ch && b.pt === 0).map((b) => b.char);   // 같은 맵 · 채널에 와 있고 아직 파티가 없는 봇만
  else {
    ans.lead = team[0].char || null;   // 먼저 온 봇이 파티장
    ans.group = team.filter((x) => x.name !== c.name && x.char).map((x) => x.char);
  }
  const last = team[team.length - 1].name === c.name;
  const move = (p, why, text, count) => {
    h.ch = p.ch; h.ch_at = now; h.why = why + (p.join ? ', 우리 봇과 파티' : '');
    if (count && !h.tried.includes(p.ch)) h.tried.push(p.ch);
    return { hunt: h, ans: { ...ans, ch: p.ch, why: 'CC ' + p.ch + '로 (' + h.why + ')' }, ev: text };
  };
  const total = Math.max(1 + (c.pl || 0), (c.sx || 0) + size);   // 상점에 간 파티원 자리도 셈
  if (total <= m.max) {
    delete h.over;
    if (o.party && size === 1 && capOf(m) > 1 && (c.sx || 0) + 2 > m.max && now - h.at >= JOIN_MIN * U && !(h.rm != null && now - h.rm < 2 * JOIN_MIN * U) && bots.some((b) => leads(b) && !matesOf(b.name, bots).length && fits(m, b.level || 0))) {
      const p = pickCh(m, c, others, o, now, { join: false, tried: h.tried, n: 2 }); h.rm = now;   // 모르는 사람 때문에 짝이 들어올 자리가 없음 → 혼자인 우리 봇이 또 있으면 빈 채널로
      if (p) return move(p, '짝이 들어올 빈 채널', nm(m) + ' ch' + c.ch + ' 짝 자리 없음 → ch' + p.ch, false);
    }
    if (team.length > 1 && last) {   // 우리 봇끼리 겹침: 빈 채널이 있으면 나중에 온 봇이 옮겨요 (CC 횟수는 안 셈)
      const p = pickCh(m, c, others, o, now, { join: false, tried: h.tried, n: size });
      if (p) return move(p, '우리 봇과 겹침', nm(m) + ' ch' + c.ch + ' 우리 봇끼리 겹침 → ch' + p.ch, false);
    }
    return { hunt: h, ans: { ...ans, why: '사냥 ' + total + '/' + m.max + (o.party && capOf(m) > 1 ? (size > 1 ? ' · 파티장 ' + size + '/' + capOf(m) : ' · 짝 기다림') : '') }, ev };
  }
  if (h.over == null) h.over = now;
  const stay = (why) => ({ hunt: h, ans: { ...ans, why: '넘침 ' + total + '/' + m.max + ', ' + why }, ev });
  if (!last) return stay('나중에 온 봇이 CC');
  const wait = (c.sx || 0) > 0 ? (m.wait || WAIT_MIN) * U : 0;   // 우리 봇끼리만 넘치면 바로
  if (now - h.over < wait) return stay(Math.ceil((wait - (now - h.over)) / U) + '분 기다림');
  if (h.cc < m.cc) {
    const p = pickCh(m, c, others, o, now, { tried: h.tried, n: size, join: !o.party });
    if (p) {
      h.cc++;
      return move(p, 'CC ' + h.cc + '/' + m.cc, nm(m) + ' 넘침 ' + total + '/' + m.max + ' → CC ' + h.cc + '/' + m.cc + ' ch' + p.ch + (p.join ? ' (우리 봇 채널)' : ''), true);
    }
  }
  // CC를 다 써도 넘침 → 가장 가까운 맵 (15-7 ↔ 15-8은 형이 정한 대로 먼저). 거리가 같으면 붐빔률 → 우리 봇 수 → 표 순서
  const near = pin ? null : live().filter((x) => x !== m && fits(x, lv) && !full(x.key))
    .sort((a, b) => suits(b) - suits(a) || (b.key === m.next) - (a.key === m.next) || hops(m.id, a.id) - hops(m.id, b.id) || rate(a) - rate(b) || count(a.key) - count(b.key) || order(a, b))[0];
  if (!near) { h.cc = 0; h.tried = []; return { hunt: h, full: m.key, ans: { ...ans, why: '갈 맵이 없어 여기서 CC 다시' }, ev: nm(m) + ' CC ' + m.cc + '번 써도 넘침, 갈 맵이 없어 CC 다시' }; }
  const nh = assign(near, { from: m.key });
  return { hunt: nh, full: m.key, ans: { route: routeOf(near), key: near.key, map: near.id, ...(nh.ch != null ? { ch: nh.ch } : {}), why: nm(m) + ' → ' + nm(near) },
    ev: nm(m) + ' CC ' + m.cc + '번 써도 넘침 → ' + nm(near) + ' (' + hops(m.id, near.id) + '칸' + (nh.ch != null ? ', ch' + nh.ch : '') + ')' };
}

module.exports = { get MAPS() { return MAPS; }, FIRST, DATA, use, routeOf, WAIT_MIN, FULL_MIN, LAND_MIN, OBS_MIN, capOf, leads, matesOf, hops, steps, observe, crowd, people, pickCh, plan };
