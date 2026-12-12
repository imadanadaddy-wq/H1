// V1 하루 트랙 스케줄: 서버(server.js, /api/schedule)와 화면(dash.js, PART)이 같은 파일을 써요.
// 허브(HERV DASH)는 /api/schedule을 읽어서 그 차례대로 RACER를 트랙에 올리고 내려요. 스케줄 규칙은 여기만 고치면 돼요.
//
// 레벨링 모델 (형, 2026-12-12): 경주 구조(단계 · 목표 레벨 · 임무)는 끝. CAR마다 기량 하나를 계속 키우기만 해요.
// ENTRY의 CAR 3대(3계정)가 하루 24시간을 3교대로 나눠 달려요. 8시간이 기준이지만 날마다 7~9시간 안에서 자유롭게 나누고,
// 셋의 합은 늘 24시간이에요 (트랙이 비지 않아요). 예전 경주 모델은 archive/race-model/ 에 그대로 보관돼 있어요.
(function (root) {
  const H = 3600 * 1000;
  const SKILLS = ['perf', 'speed', 'safety'];
  /* SHIFT: 한 교대의 기준 · 최소 · 최대 (시간). 셋의 합은 24시간 */
  const SHIFT = { base: 8, min: 7, max: 9 };
  /* skill = 계속 키우는 기량 하나 (PART에서 바꿀 수 있어요, terms.json에 저장).
     missionsEach는 허브가 알려 주는 값이라 받아만 둬요 (레벨링 모델에서는 쓰지 않음) */
  const TERMS = { skill: 'perf', missionsEach: 2 };
  function setTerms(t) {
    if (!t) return;
    const n = Number(t.missions_each); if (Number.isInteger(n) && n >= 0 && n <= 9) TERMS.missionsEach = n;
    if (SKILLS.includes(t.skill)) TERMS.skill = t.skill;
  }
  function terms() { return { mode: 'leveling', skill: TERMS.skill, shift: { ...SHIFT }, missions_each: TERMS.missionsEach }; }
  /* 단계는 없어요: ENTRY의 CAR는 모두 LEVELING, SPARE CAR는 SPARE */
  function stageOf(c) { return c && c.spare ? 'SPARE' : 'LEVELING'; }
  /* 허브에 보내는 할 일: 정해진 기량 하나를 목표 레벨 없이 계속 키워요 */
  function goalOf(c) { return { stage: 'LEVELING', skill: TERMS.skill, level: null, missions: 0 }; }
  function compStatus(cond) { return cond < 50 ? '교체 필요' : cond < 65 ? '점검 필요' : '정상'; }

  /* 하루 랜덤: ENTRY + 날짜로 정해져요 (모두 같은 화면, 날마다 바뀜) */
  function seeded(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return function () { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }
  const q = (h) => Math.round(h * 12) / 12; /* 5분 단위 */
  const dist = (a, b) => { const d = Math.abs(a - b) % 24; return Math.min(d, 24 - d); };

  /* 세 교대 길이: 하나하나 SHIFT.min~max, 합 24. 가운데(8시간)가 많이 나오는 랜덤 */
  function lengths(R) {
    const bell = () => SHIFT.min + (SHIFT.max - SHIFT.min) * ((R() + R()) / 2);
    for (let k = 0; k < 40; k++) {
      const a = q(bell()), b = q(bell()), c = q(24 - a - b);
      if (c >= SHIFT.min - 1e-9 && c <= SHIFT.max + 1e-9) return [a, b, c];
    }
    return [SHIFT.base, SHIFT.base, 24 - 2 * SHIFT.base];
  }

  /* 한 ENTRY의 하루: crew = [{c, letter}] 3자리 (c가 없으면 그 자리는 비어 있음 → SPARE 또는 SPARE 부족) */
  function buildEntry(entry, crew, spare, day) {
    const R = seeded(entry + '|' + day);
    /* 선호 시작 시각(UTC)에 가장 가깝게 교대 순서를 정해요 */
    const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    const len = lengths(R);
    let best = perms[0], bestCost = Infinity;
    for (const p of perms) {
      /* 첫 교대는 첫 RACER의 선호 시각에 시작해요. 나머지 RACER가 자기 선호 시각에서 얼마나 먼지 더해서 비교 */
      const first = crew[p[0]].c;
      let t = first ? first.preferred_start || 0 : 0, cost = 0;
      p.forEach((i) => { const o = crew[i]; if (o.c) cost += dist(t, o.c.preferred_start || 0); t += len[i]; });
      if (cost < bestCost) { bestCost = cost; best = p; }
    }
    const lead = crew[best[0]].c;
    let t = q((((lead ? lead.preferred_start || 0 : 0) + (R() - 0.5)) % 24 + 24) % 24);
    const out = []; let spareUsed = false;
    best.forEach((i, k) => {
      const o = crew[i], h = len[i], s0 = q(((t % 24) + 24) % 24) % 24, row = { entry, start: s0, end: s0 + h, hours: h, shift: k + 1, slot: o.letter };
      if (o.c) out.push({ ...row, car: o.c.car, letter: o.letter, kind: '러닝', why: '교대 ' + (k + 1) });
      else if (spare && !spareUsed) { spareUsed = true; out.push({ ...row, car: spare.car, letter: 'S', kind: 'SPARE', why: o.letter + ' 자리를 자기 ENTRY의 COMPONENTS로 대신' }); }
      else out.push({ ...row, car: null, letter: 'S', kind: 'SPARE 부족', why: o.letter + ' 자리가 비어 있어요' });
      t += h;
    });
    out.forEach((r) => { r.day_total = r.hours; });
    return out;
  }

  /* 오늘(UTC) 스케줄 전체. rawCars에는 지금 달릴 수 있는 CAR만 들어와요 (REPAIR 중인 CAR는 서버 · 화면이 빼고 넘겨요) */
  function build(rawCars, rawEntries, now) {
    const day = new Date(now).toISOString().slice(0, 10); /* 하루 기준 UTC+0 */
    const carMap = new Map((rawCars || []).map((c) => [c.name, { car: c.name, spare: !!c.spare, preferred_start: c.preferred_start }]));
    const schedule = [];
    (rawEntries || []).forEach((e) => {
      const crew = (e.cars || []).slice(0, 3).map((n, i) => ({ c: carMap.get(n) || null, letter: 'ABC'[i] }));
      while (crew.length < 3) crew.push({ c: null, letter: 'ABC'[crew.length] });
      const sp = e.spare ? carMap.get(e.spare) || null : null;
      if (!crew.some((o) => o.c) && !sp) return;   /* 달릴 RACER가 하나도 없는 ENTRY: 비워 둠 */
      schedule.push(...buildEntry(e.name, crew, sp, day));
    });
    return schedule;
  }
  /* 시각으로: 오늘 스케줄을 하루 시각(0~24시, UTC)으로 접어서 ms 구간으로. PART 화면과 같은 읽기 */
  function blocks(schedule, now) {
    const day0 = Math.floor(now / (24 * H)) * 24 * H, out = [];
    schedule.forEach((s) => {
      if (!s.car) return;
      const a = ((s.start % 24) + 24) % 24, len = s.end - s.start;
      const add = (x, y) => { if (y - x >= 1 / 12) out.push({ entry: s.entry, car: s.car, letter: s.letter, kind: s.kind, start: Math.round(day0 + x * H), end: Math.round(day0 + y * H) }); };
      if (a + len <= 24) add(a, a + len); else { add(a, 24); add(0, a + len - 24); }
    });
    return out.sort((x, y) => x.start - y.start);
  }
  const api = { stageOf, goalOf, setTerms, terms, compStatus, build, blocks, SHIFT, SKILLS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.V1Schedule = api;
})(this);
