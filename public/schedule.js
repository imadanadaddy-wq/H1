// VCW 하루 TRACK 스케줄: 서버(server.js)와 화면(dash.js)이 같은 파일을 써요. 스케줄 규칙은 여기만 고치면 돼요.
//
// 형 (2026-12-16):
// - TRACK = CAR 4개 + COMPONENTS 1개(심장). 심장은 한 시간대에 CAR 하나에게만 가요 → CAR 4개가 차례로 달려요.
// - CAR 하나의 하루 러닝은 5시간 30분~6시간 30분 사이 랜덤, 넷의 합은 늘 24시간 (TRACK은 쉬지 않아요).
// - TRACK의 하루는 UTC 0시 ~ 다음 날 0시 (TERMS.start, 화면에서 바꿀 수 있음). A 시작은 TRACK마다 같은 시각이라 자정에도 끊기지 않아요.
// - NEW가 15를 찍고 빠지면 새 CAR가 그 자리(A~D)를 이어받아 그 칸의 남은 시간을 달려요: 스케줄은 자리 기준이라 따로 할 일이 없어요.
// 예전 3교대(ENTRY, 7~9시간) 규칙은 archive/hub-era-2026-12-16/public/schedule.js 에 그대로 있어요.
(function (root) {
  const H = 3600 * 1000;
  const SHIFT = { base: 6, min: 5.5, max: 6.5 };          /* 한 자리의 하루 (시간). 넷의 합은 24시간 */
  const SEATS = ['A', 'B', 'C', 'D'];
  const TERMS = { start: 0 };                              /* TRACK 하루 시작 (UTC 시) */
  /* PC 하나에서 같은 5분 칸에 교대 시작이 15개 넘게 몰리지 않게 TRACK 시작을 5분씩 밀어요 (예전 LEAGUE 규칙 그대로) */
  const STARTS = { max: 15, slotMin: 5 };
  /* CAR 상태 (형 2026-12-16). OUT = 영구 격리 (고장 난 순간 달리던 CAR) */
  const STATES = ['NEW', 'WAIT', 'SPARE', 'RUN', 'HOLD', 'FINISH', 'R.FINISH', 'KEEP GOING', 'OUT'];
  const LABEL = { OUT: '영구 격리' };
  const RUNNING = ['NEW', 'RUN', 'KEEP GOING'];            /* TRACK에서 달리는 상태 */
  const WAIT_MS = 72 * H;                                  /* 15를 찍고 72시간 */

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

  /* 네 자리 길이: 하나하나 SHIFT.min~max, 합 24. 가운데(6시간)가 많이 나오는 랜덤 */
  function lengths(R) {
    const bell = () => SHIFT.min + (SHIFT.max - SHIFT.min) * ((R() + R()) / 2);
    for (let k = 0; k < 60; k++) {
      const a = q(bell()), b = q(bell()), c = q(bell()), d = q(24 - a - b - c);
      if (d >= SHIFT.min - 1e-9 && d <= SHIFT.max + 1e-9) return [a, b, c, d];
    }
    return [SHIFT.base, SHIFT.base, SHIFT.base, 24 - 3 * SHIFT.base];
  }

  /* A 자리 시작 시각: TRACK마다 하나로 정해져 날마다 같아요 (TERMS.start쯤, TRACK마다 ±30분). 길이만 날마다 랜덤.
     2026-12-17 고침: 예전엔 날마다 시작이 달라서 자정에 A → D → A처럼 몇 분씩 바뀌며 껐다 켰다 했어요.
     2026-12-16에 뽑힌 값 그대로라 그날 스케줄은 그대로예요 */
  const FIXED_DAY = '2026-12-16';
  function startOf(name) { const R = seeded(name + '|' + FIXED_DAY); lengths(R); return q(((TERMS.start + (R() - 0.5)) % 24 + 24) % 24); }

  /* 한 TRACK의 하루: crew = 네 자리의 CAR 이름 (null이면 그 자리는 빈자리: 아무도 안 달려요) */
  function buildTrack(name, crew, day, used) {
    const len = lengths(seeded(name + '|' + day));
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

  /* 오늘(UTC) 스케줄 전체. canRun(name) = 지금 달릴 수 있는 CAR인지 (서버 · 화면이 같은 규칙으로 넘겨요) */
  function build(tracks, canRun, now) {
    const day = new Date(now).toISOString().slice(0, 10);
    const out = [], used = new Map();   /* PC마다 5분 칸별 교대 시작 수 */
    (tracks || []).forEach((tr) => {
      if (!tr.component) return;          /* 심장 없는 TRACK은 달리지 않아요 */
      const crew = SEATS.map((_, i) => { const c = (tr.cars || [])[i]; return c && canRun(c) ? c : null; });
      if (!crew.some(Boolean)) return;
      const pc = String(tr.pc == null ? '' : tr.pc); if (!used.has(pc)) used.set(pc, new Map());
      out.push(...buildTrack(tr.name, crew, day, used.get(pc)));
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

  const api = { setTerms, terms, build, blocks, current, lengths, seeded, SHIFT, SEATS, STARTS, STATES, LABEL, RUNNING, WAIT_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.VCWSchedule = api;
})(this);
