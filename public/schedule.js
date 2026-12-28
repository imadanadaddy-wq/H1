// VCW 하루 TRACK 스케줄: 서버(server.js)와 화면(dash.js)이 같은 파일을 써요. 스케줄 규칙은 여기만 고치면 돼요.
//
// 형 (2026-12-16):
// - TRACK = CAR 4개 + COMPONENTS 1개(심장). 심장은 한 시간대에 CAR 하나에게만 가요 → CAR 4개가 차례로 달려요.
// - CAR 하나의 하루 러닝은 5시간 30분~6시간 30분 사이 랜덤, 넷의 합은 늘 24시간 (TRACK은 쉬지 않아요).
// - 「계속 키우기」 TRACK은 3교대 (형 2026-12-26 "8시간 3교대로, 7~9시간 사이 랜덤으로 24시간, 15작 할 땐 별개"): A · B · C가 7~9시간씩, 합 24시간. D는 대기. SHIFTS · seatsOf.
// - TRACK의 하루는 UTC 0시 ~ 다음 날 0시 (TERMS.start, 화면에서 바꿀 수 있음). A 시작은 TRACK마다 같은 시각이라 자정에도 끊기지 않아요.
// - NEW가 15를 찍고 빠지면 새 CAR가 그 자리(A~D)를 이어받아 그 칸의 남은 시간을 달려요: 스케줄은 자리 기준이라 따로 할 일이 없어요.
// 형 (2026-12-18) "15레벨 달성 후에도 그다음 날 UTC 이후에는 하루에 10분에서 60분 사이로 플레이를 더하세요" · "72시간이 될 때까지만": EXTRA · addExtras.
// 예전 3교대(ENTRY, 7~9시간) 규칙은 archive/hub-era-2026-12-16/public/schedule.js 에 그대로 있어요.
(function (root) {
  const H = 3600 * 1000;
  const SHIFT = { n: 4, base: 6, min: 5.5, max: 6.5 };    /* 15작 TRACK: 한 자리의 하루 (시간). 넷의 합은 24시간 */
  const SHIFT3 = { n: 3, base: 8, min: 7, max: 9 };       /* 계속 키우기 TRACK: 셋의 합이 24시간 */
  const shiftFor = (tr) => ((tr.does || tr.mode) === 'keep' ? SHIFT3 : SHIFT), seatsOf = (tr) => shiftFor(tr).n;   /* does = 전체 설정까지 따진 할 일 (서버가 붙여요) */
  const SEATS = ['A', 'B', 'C', 'D'];
  const TERMS = { start: 0 };                              /* TRACK 하루 시작 (UTC 시) */
  /* PC 하나에서 같은 5분 칸에 교대 시작이 15개 넘게 몰리지 않게 TRACK 시작을 5분씩 밀어요 (예전 LEAGUE 규칙 그대로) */
  const STARTS = { max: 15, slotMin: 5 };
  /* CAR 상태 (형 2026-12-16). OUT = 영구 격리 (고장 난 순간 달리던 CAR) */
  const STATES = ['NEW', 'WAIT', 'SPARE', 'RUN', 'HOLD', 'FINISH', 'R.FINISH', 'KEEP GOING', 'OUT'];
  const LABEL = { OUT: '영구 격리' };
  const RUNNING = ['NEW', 'RUN', 'KEEP GOING'];            /* TRACK에서 달리는 상태 */
  const WAIT_MS = 72 * H;                                  /* 15를 찍고 72시간 */
  /* 15를 찍은 CAR의 하루 추가 플레이: min~max분 랜덤, login = 켜고 들어가는 시간(분), cap = 한 교대에서 추가 플레이가 쓰는 최대 시간 (교대의 절반쯤) */
  const EXTRA = { min: 10, max: 60, login: 3, cap: 3, states: ['WAIT', 'SPARE', 'HOLD'] };

  /* 형이 봐야 하는 CAR: 확인 필요, 또는 격리 해제일 확인에서 정해 줘야 하는 것 */
  const stuckOff = (c) => !!((c.off && c.off.slow) || (c.kill && c.kill.slow));   // 끄기가 10분 넘게 안 통함
  const asks = (c) => (c.state === 'OUT' ? !!c.rc && ['ask', 'unclear'].includes(c.rc.end) : !!c.attention || stuckOff(c));

  /* 한 계정이 끝내야 하는 퀘스트 (형 2026-12-26 "한 계정이 결국 세 가지 퀘스트를 해야 하는데"): KPQ · 넬라 · 제인. 장공은 38레벨까지 가야 해서 선택.
     c.goal = hyeong AIO가 읽은 것 { kpq, nella, n(넬라 3개 중 끝낸 수), jane, gfa }: O 끝 · - 하는 중 · X 아직 · N 스위치 끔 */
  const QUESTS = [['kpq', 'KPQ'], ['nella', '넬라'], ['jane', '제인'], ['gfa', '장공']], GOAL_LV = 21, KPQ_LV = [21, 30];
  const needs = (c, gfa) => QUESTS.filter(([k]) => k !== 'gfa' || (c.want_gfa == null ? !!gfa : c.want_gfa));   // 장공: 캐릭터에 정한 것이 없으면 전체 설정
  const goalLeft = (c, gfa) => needs(c, gfa).filter(([k]) => (c.goal || {})[k] !== 'O').map(([, t]) => t);
  const goalDone = (c, gfa) => (c.level || 0) >= GOAL_LV && !!c.goal && !goalLeft(c, gfa).length;

  function setTerms(t) {
    if (!t) return;
    const s = Number(t.start);
    if (t.start != null && t.start !== '' && Number.isInteger(s) && s >= 0 && s <= 23) TERMS.start = s;
  }
  function terms() { return { start: TERMS.start, shift: { ...SHIFT }, seats: SEATS.slice() }; }

  /* 하루 랜덤: TRACK + 날짜로 정해져요 (서버와 화면이 같은 값, 날마다 바뀜) */
  function seeded(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return function () { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }
  const q = (h) => Math.round(h * 12) / 12; /* 5분 단위 */

  /* 자리 길이: 하나하나 min~max, 합 24. 가운데(6시간 · 3교대는 8시간)가 많이 나오는 랜덤 */
  function lengths(R, K = SHIFT) {
    const bell = () => K.min + (K.max - K.min) * ((R() + R()) / 2);
    for (let k = 0; k < 60; k++) {
      const out = Array.from({ length: K.n - 1 }, () => q(bell())), last = q(24 - out.reduce((x, y) => x + y, 0));
      if (last >= K.min - 1e-9 && last <= K.max + 1e-9) return [...out, last];
    }
    return Array(K.n).fill(K.base);
  }

  /* A 자리 시작 시각: TRACK마다 하나로 정해져 날마다 같아요 (TERMS.start쯤, TRACK마다 ±30분). 길이만 날마다 랜덤.
     2026-12-17 고침: 예전엔 날마다 시작이 달라서 자정에 A → D → A처럼 몇 분씩 바뀌며 껐다 켰다 했어요.
     2026-12-16에 뽑힌 값 그대로라 그날 스케줄은 그대로예요 */
  const FIXED_DAY = '2026-12-16';
  function startOf(name) { const R = seeded(name + '|' + FIXED_DAY); lengths(R); return q(((TERMS.start + (R() - 0.5)) % 24 + 24) % 24); }

  /* 한 TRACK의 하루: crew = 자리마다 CAR 이름 (null이면 그 자리는 빈자리: 아무도 안 달려요) */
  function buildTrack(name, crew, day, used, K) {
    const len = lengths(seeded(name + '|' + day), K);
    let t = startOf(name);
    if (used) {   /* 이 TRACK의 교대 시작(CAR가 있는 자리만)이 들어갈 5분 칸에 이미 15개면, 빈 칸이 나올 때까지 5분씩 앞뒤로 밀어요 */
      const per = 60 / STARTS.slotMin, slots = 24 * per;
      const startsAt = (t0) => { const out = []; let x = t0; len.forEach((h, i) => { if (crew[i]) out.push(((Math.round(x * per) % slots) + slots) % slots); x += h; }); return out; };
      for (let k = 0; k <= slots; k++) {
        const d = (k % 2 ? 1 : -1) * Math.ceil(k / 2) / per, at = startsAt(t + d);
        const fits = at.every((a, j) => (used.get(a) || 0) + at.filter((b, m) => m < j && b === a).length < STARTS.max);
        if (fits || k === slots) { t = q((((t + d) % 24) + 24) % 24); at.forEach((a) => used.set(a, (used.get(a) || 0) + 1)); break; }
      }
    }
    return len.map((h, i) => {
      const s0 = q(((t % 24) + 24) % 24) % 24;
      t += h;
      return { track: name, seat: SEATS[i], shift: i + 1, start: s0, end: q(s0 + h), hours: h, car: crew[i] || null, kind: crew[i] ? '러닝' : '빈자리' };
    });
  }

  /* 추가 플레이를 교대 첫머리에 끼워요: 그때는 어차피 게임이 바뀌고, 심장은 한 번에 CAR 하나라 겹치지 않아요. 그 자리 CAR는 그만큼 늦게 시작해요.
     언제 · 몇 분은 TRACK + 날짜 + CAR로 정해져서 하루에 한 번뿐이고, UTC 자정을 넘을 수 있는 교대에는 안 넣어요.
     names = CAR 이름, 또는 { car, until }: until = 72시간이 되는 때(오늘 UTC 몇 시). 그 전에 다 끝나는 교대에만 넣고, 없으면 그날은 쉬어요 */
  function addExtras(rows, names, day) {
    const all = rows.filter((r) => r.start + EXTRA.cap <= 24);
    const list = names.map((x) => {
      const car = x.car || x, spots = x.until == null ? all : all.filter((r) => r.start + EXTRA.cap <= x.until);
      const R = seeded(rows[0].track + '|' + day + '|' + car);
      return { car, at: spots[Math.floor(R() * spots.length)], min: EXTRA.min + Math.floor(R() * (EXTRA.max - EXTRA.min + 1)), k: R() };
    }).sort((a, b) => a.k - b.k);
    return rows.flatMap((r) => {
      const out = []; let t = r.start;
      for (const x of list) {
        const h = (x.min + EXTRA.login) / 60;
        if (x.at !== r || t + h > r.start + EXTRA.cap) continue;
        out.push({ track: r.track, seat: '+', shift: 0, start: t, end: t + h, hours: h, car: x.car, kind: '추가', min: x.min });
        t += h;
      }
      return [...out, out.length ? { ...r, start: t, hours: r.end - t } : r];
    });
  }

  /* 오늘(UTC) 스케줄 전체. canRun(name) = 지금 달릴 수 있는 CAR인지 (서버 · 화면이 같은 규칙으로 넘겨요), extras(track) = 오늘 추가 플레이할 CAR들 (이름 또는 { car, until }) */
  function build(tracks, canRun, now, extras) {
    const day = new Date(now).toISOString().slice(0, 10);
    const out = [], used = new Map();   /* PC마다 5분 칸별 교대 시작 수 */
    (tracks || []).forEach((tr) => {
      if (!tr.component) return;          /* 심장 없는 TRACK은 달리지 않아요 */
      const K = shiftFor(tr), crew = SEATS.slice(0, K.n).map((_, i) => { const c = (tr.cars || [])[i]; return c && canRun(c) ? c : null; });
      const more = extras ? extras(tr) : [];
      if (!crew.some(Boolean) && !more.length) return;
      const pc = String(tr.pc == null ? '' : tr.pc); if (!used.has(pc)) used.set(pc, new Map());
      const rows = buildTrack(tr.name, crew, day, used.get(pc), K);
      out.push(...(more.length ? addExtras(rows, more, day) : rows));
    });
    return out;
  }

  /* 하루 시각(0~24시, UTC)으로 접어서 ms 구간으로 (자정을 넘는 칸은 둘로 나눠요) */
  function blocks(schedule, now) {
    const day0 = Math.floor(now / (24 * H)) * 24 * H, out = [];
    schedule.forEach((s) => {
      if (!s.car) return;
      const a = ((s.start % 24) + 24) % 24, len = s.end - s.start;
      const add = (x, y) => { if (y - x >= 1 / 12) out.push({ track: s.track, seat: s.seat, car: s.car, start: Math.round(day0 + x * H), end: Math.round(day0 + y * H) }); };
      if (a + len <= 24) add(a, a + len); else { add(a, 24); add(0, a + len - 24); }
    });
    return out.sort((x, y) => x.start - y.start);
  }

  /* 지금 그 TRACK에서 달리는 칸 (없으면 null) */
  function current(schedule, track, now) {
    const h = (now % (24 * H)) / H;
    return schedule.find((s) => s.track === track && [h, h + 24, h - 24].some((x) => s.start <= x && x < s.end)) || null;
  }

  /* 지금 정말 달리는 칸: 차례가 끝났어도 묶어 보낸 KPQ를 마치는 CAR(kpq_over)가 있으면 그 CAR가 이어서 달려요. 없으면 시간표대로 */
  function running(schedule, tr, now, carOf) {
    const cur = current(schedule, tr.name, now), i = (tr.cars || []).findIndex((n) => n && (carOf(n) || {}).kpq_over);
    if (i < 0 || (cur && cur.car === tr.cars[i])) return cur;
    return { ...(schedule.find((s) => s.track === tr.name && s.car === tr.cars[i] && !s.min) || { track: tr.name, seat: SEATS[i], car: tr.cars[i] }), over: true };
  }

  /* 그 칸이 끝날 때까지 남은 시간 (초). 퇴근 버릇 (형 2026-12-28): hyeong AIO가 끝나기 조금 전에 마무리해요.
     KPQ를 마치느라 이어 달리는 칸(over)은 끝이 정해져 있지 않아서 null */
  function left(row, now) {
    if (!row || row.over || row.start == null || row.end == null) return null;
    const h = (now % (24 * H)) / H, x = [h, h + 24, h - 24].find((y) => row.start <= y && y < row.end);
    return x == null ? null : Math.max(0, Math.round((row.end - x) * 3600));
  }

  const api = { setTerms, terms, build, blocks, current, running, left, lengths, seeded, SHIFT, SHIFT3, seatsOf, SEATS, STARTS, STATES, LABEL, RUNNING, WAIT_MS, EXTRA, asks, stuckOff, QUESTS, GOAL_LV, KPQ_LV, needs, goalLeft, goalDone };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VCWSchedule = api;
})(this);
