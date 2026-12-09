// V1 하루 트랙 스케줄: 서버(server.js, /api/schedule)와 화면(dash.js, PART 운영탭)이 같은 파일을 써요.
// 허브(HERV DASH)는 /api/schedule을 읽어서 그 차례대로 RACER를 트랙에 올리고 내려요. 스케줄 규칙은 여기만 고치면 돼요.
(function (root) {
  const H = 3600 * 1000;
  /* 단계 규칙은 여기 한 곳뿐이에요 (형, 2026-12-09). 허브는 이 숫자를 갖지 않고, V1이 CAR마다 보내는 단계와 목표(goalOf)를 그대로 전달만 해요.
     NEWBIE: 퍼포먼스 first까지 → READY: waitH 시간 → CHALLENGE WEEK: order 순서(기량 2 → 3 → 1)로 기량마다 target + 임무 확인 → FINAL DAY (FINISH: 더 달리지 않음)
     missionsEach = 기량마다 확인할 임무 수. 허브가 가진 임무 번호의 개수를 허브가 알려 줘요 (번호가 비어 있으면 0 = 레벨만 봄). 허브가 아직 안 알려 줬으면 2 */
  const TERMS = { first: 15, waitH: 72, target: 22, order: ['speed', 'safety', 'perf'], missionsEach: 2 };
  function setTerms(t) { const n = t && Number(t.missions_each); if (Number.isInteger(n) && n >= 0 && n <= 9) TERMS.missionsEach = n; }
  function terms() { return { first: TERMS.first, wait_h: TERMS.waitH, target: TERMS.target, order: TERMS.order.slice(), missions_each: TERMS.missionsEach }; }
  function skillDone(c, k) { return (c[k] || 0) >= TERMS.target && (c[k + '_missions'] || 0) >= TERMS.missionsEach; }
  function stageOf(c, now) {
    if (c.perf < TERMS.first) return 'NEWBIE';
    const readyAt = c.ready_at ? new Date(c.ready_at).getTime() : now;
    if (now - readyAt < TERMS.waitH * H) return 'READY';
    /* FINAL DAY: 세 기량 모두 target + 기량마다 임무 확인. 여기서부터는 더 달리지 않아요 */
    if (TERMS.order.every((k) => skillDone(c, k))) return 'FINAL DAY';
    return 'CHALLENGE WEEK';
  }
  /* 지금 이 CAR가 할 일: { stage, skill: 키울 기량, level: 목표 레벨, missions: 확인할 임무 수 }. READY는 퍼포먼스 기량으로 쉬엄쉬엄, FINAL DAY는 없음 */
  function goalOf(c, now) {
    const stage = stageOf(c, now);
    if (stage === 'NEWBIE') return { stage, skill: 'perf', level: TERMS.first, missions: 0 };
    if (stage === 'READY') return { stage, skill: 'perf', level: null, missions: 0 };
    if (stage === 'FINAL DAY') return { stage, skill: null, level: null, missions: 0 };
    return { stage, skill: TERMS.order.find((k) => !skillDone(c, k)), level: TERMS.target, missions: TERMS.missionsEach };
  }
  function compStatus(cond) { return cond < 50 ? '교체 필요' : cond < 65 ? '점검 필요' : '정상'; }

  // 같은 ENTRY 3대가 트랙 하나를 8시간씩 나눠 쓰고, READY는 2.5시간만 달린 뒤 나머지를 NEWBIE에게 넘김
  /* 하루 트랙 스케줄: ENTRY + 날짜로 정해지는 랜덤 (모두 같은 화면, 날마다 바뀜) */
  function seeded(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    return function () { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  }
  const MAX_H = 8.5;
  const q = (h) => Math.round(h * 12) / 12; /* 5분 단위 */
  /* 한 ENTRY의 난조(빈자리) 합계는 8시간을 넘지 않게: 넘으면 그날 랜덤을 다시 굴림 */
  function buildSchedule(entry, cars, day) {
    const R = seeded(entry + '|' + day); let best = null, bestGap = Infinity;
    for (let k = 0; k < 25; k++) {
      const out = buildOnce(entry, cars, R, Math.min(1, k / 10)); const gap = 24 - out.reduce((s, r) => s + r.hours, 0);
      if (gap <= 8) return out; if (gap < bestGap) { bestGap = gap; best = out; }
    }
    return best;
  }
  function buildOnce(entry, cars, R, boost) {
    const between = (a, b) => a + (b - a) * R();
    const bell = (a, b) => a + (b - a) * ((R() + R() + R()) / 3); /* 가운데가 많이 나오는 랜덤 */
    const dist = (a, b) => { const d = Math.abs(a - b) % 24; return Math.min(d, 24 - d); };
    const perms = [[0, 8, 16], [0, 16, 8], [8, 0, 16], [8, 16, 0], [16, 0, 8], [16, 8, 0]];
    let best = perms[0], bestCost = Infinity;
    for (const p of perms) { const cost = cars.reduce((s, c, i) => s + dist(p[i], c.preferred_start || 0), 0); if (cost < bestCost) { bestCost = cost; best = p; } }
    const order = cars.map((c, i) => ({ c, letter: 'ABC'[i], slot: best[i] })).sort((a, b) => a.slot - b.slot);
    const startAt = (((order[0].c.preferred_start || 0) - order[0].slot + between(-0.75, 0.75)) % 24 + 24) % 24;
    /* 그날 컨디션: 레이서마다 연속적인 랜덤 */
    order.forEach((o) => {
      o.recv = []; o.gave = 0;
      /* 정규 크루가 먼저 많이 달리게: 빈자리가 크면 다시 굴릴 때마다 더 달림 */
      /* FINAL DAY: 다 마친 RACER는 더 달리지 않아요 (트랙에 올리지 않음).
         READY: 정해진 시간이 없어요 (형, 2026-12-09). 교대에는 안 들어가고, 아직 READY에 못 간 RACER(SPARE 포함)가 다 달린 뒤 남는 빈 시간만 채워요 (build) */
      o.want = o.c.stage === 'FINAL DAY' || o.c.stage === 'READY' ? 0 : Math.min(MAX_H, bell(5 + 2.5 * boost, 9.5));
    });
    const newbies = order.filter((o) => o.c.stage === 'NEWBIE');
    /* NEWBIE끼리 시간 주고받기: 할지, 얼마나 줄지도 랜덤 */
    newbies.forEach((g) => {
      if (newbies.length < 2 || R() > 0.3) return;
      const others = newbies.filter((x) => x !== g); const rc = others[Math.floor(R() * others.length)];
      const x = q(Math.min(between(0.15, 1.5), g.want - 1)); if (x <= 0) return;
      g.want -= x; g.gave += x; rc.recv.push({ from: g, hours: x, why: 'NEWBIE끼리 주고받음' });
    });
    /* READY가 남는 시간을 NEWBIE에게 (한도 8시간 30분 안에서) */
    order.filter((o) => o.c.stage === 'READY').forEach((rd) => {
      /* 형 (2026-12-09): 아직 READY에 못 간 RACER가 먼저. READY는 NEWBIE가 하루 한도까지 달리도록 넘겨줘요 */
      let left = MAX_H;
      newbies.forEach((nb) => { const room = MAX_H - nb.want - nb.recv.reduce((s, x) => s + x.hours, 0); const x = q(Math.max(0, Math.min(room, left))); if (x > 0) { nb.recv.push({ from: rd, hours: x, why: 'READY가 넘겨줌' }); left -= x; rd.gave += x; } });
    });
    const out = []; let t = startAt; const end = startAt + 24;
    const push = (o, s, e2, kind, extra) => { if (e2 - s >= 1 / 12) out.push({ entry, car: o.c.car, letter: o.letter, start: s, end: e2, kind, ...extra }); };
    const rests = (o) => o.c.stage === 'FINAL DAY' || o.c.stage === 'READY';   /* 교대에 안 들어가는 RACER */
    order.forEach((o, i) => {
      if (i > 0 && !rests(o)) t += q(R() < 0.35 ? 0 : between(0.05, 0.9)); /* 교대 사이 빈자리 */
      const recvH = o.recv.reduce((s, x) => s + x.hours, 0);
      if (rests(o)) { o.ran = 0; o.breaks = 0; return; }
      let own = q(Math.max(0.5, Math.min(o.want, MAX_H - recvH)));
      /* 달리다 쉬는 횟수와 길이도 랜덤 */
      const nBreaks = own < 2 ? 0 : R() < 0.45 ? 0 : R() < 0.75 ? 1 : 2;
      const cuts = Array.from({ length: nBreaks }, () => between(0.2, 0.8)).sort((a, b) => a - b);
      let done = 0; o.breaks = 0;
      [...cuts, 1].forEach((cut, k) => {
        const run = Math.min(q(own * cut) - done, Math.max(0, end - t)); push(o, t, t + run, '러닝'); t += run; done += run;
        if (k < cuts.length) { const br = q(between(0.15, 1.2)); t += br; o.breaks++; }
      });
      o.ran = done;
      o.recv.forEach((x) => { const h = Math.min(x.hours, Math.max(0, end - t)); push(o, t, t + h, '이양받은 시간', { from_car: x.from.c.car, from_letter: x.from.letter, why: x.why }); t += h; o.ran += h; });
    });
    out.forEach((r) => { const o = order.find((x) => x.c.car === r.car); r.hours = q(r.end - r.start); r.day_total = q(o.ran); r.breaks = o.breaks; });
    return out;
  }

  /* 오늘(UTC) 스케줄 전체: 정규 크루(A·B·C) + 그 ENTRY의 SPARE. PART 운영탭과 같은 결과 */
  function build(rawCars, rawEntries, now) {
    const day = new Date(now).toISOString().slice(0, 10); /* 하루 기준 UTC+0 */
    /* done: 세 기량을 다 마친 CAR (FINAL DAY). SPARE CAR도 FINISH되면 더 달리지 않아요 (형: FINISH되면 정지) */
    const cars = (rawCars || []).map((c) => { const st = stageOf(c, now); return { car: c.name, spare: !!c.spare, stage: c.spare ? 'SPARE' : st, done: st === 'FINAL DAY', preferred_start: c.preferred_start }; });
    const carMap = new Map(cars.map((c) => [c.car, c]));
    const schedule = [];
    rawEntries = rawEntries || [];
    const full = new Set();   /* CAR 3대가 다 있는 ENTRY (REPAIR 중인 CAR가 없음): 트랙이 있어요 */
    rawEntries.forEach((e) => { const cs = (e.cars || []).map((n) => carMap.get(n)).filter(Boolean); if (cs.length === 3) { full.add(e.name); schedule.push(...buildSchedule(e.name, cs, day)); } });
    /* SPARE CAR: ENTRY마다 전용 1대 (형, 2026-12-09). 자기 ENTRY 트랙의 빈자리만, 자기 ENTRY의 COMPONENTS로 채워요 (하루 최대 8시간 30분).
       SPARE가 없거나 REPAIR 중이면 그 빈자리는 SPARE 부족으로 남아요.
       CAR 3대가 모두 FINISH(또는 READY)라 교대가 비어 있어도 트랙은 그대로예요: SPARE가 그 빈 트랙을 달려요 (예전엔 SPARE도 멈췄어요) */
    rawEntries.forEach((e) => {
      if (!full.has(e.name)) return;
      const mine = schedule.filter((s) => s.entry === e.name);
      const sp0 = e.spare ? carMap.get(e.spare) : null, sp = sp0 && !sp0.done ? sp0 : null;   /* FINISH된 SPARE = SPARE 없음과 같아요 (SPARE 부족) */
      const ready = (e.cars || []).map((n, i) => ({ c: carMap.get(n), letter: 'ABC'[i] })).filter((o) => o.c && o.c.stage === 'READY');
      if (!mine.length && !sp && !ready.length) return;   /* 아무도 달릴 RACER가 없는 ENTRY (모두 FINISH): 비워 둠, SPARE 부족도 아님 */
      const cov = [];
      mine.forEach((s) => { const a = ((s.start % 24) + 24) % 24, len = s.end - s.start; if (a + len <= 24) cov.push([a, a + len]); else { cov.push([a, 24]); cov.push([0, a + len - 24]); } });
      cov.sort((x, y) => x[0] - y[0]); let c0 = 0; const gaps = [];
      cov.forEach(([a, b]) => { if (a - c0 >= 1 / 12) gaps.push([c0, a]); c0 = Math.max(c0, b); }); if (24 - c0 >= 1 / 12) gaps.push([c0, 24]);
      let left = sp ? MAX_H : 0; const rest = [];
      gaps.forEach(([a, b]) => {
        if (b - a < 1 / 12) return;
        const h = left < 1 / 12 ? 0 : Math.min(b - a, left); left -= h;
        if (h > 0) schedule.push({ entry: e.name, car: sp.car, letter: 'S', start: a, end: a + h, kind: 'SPARE', hours: q(h), why: '자기 ENTRY의 COMPONENTS로 출격' });
        if (b - (a + h) >= 1 / 12) rest.push([a + h, b]);
      });
      /* 형 (2026-12-09): SPARE까지 달리고도 남는 빈 시간은 READY RACER가 채워요 (정해진 시간 없이, 하루 한도 8시간 30분 안에서).
         남는 시간을 READY RACER끼리 똑같이 나눠요 (예전엔 앞 RACER가 한도까지 다 가져가서 뒤 RACER는 하루 종일 못 달릴 수 있었어요) */
      ready.forEach((o) => { o.ran = mine.filter((s) => s.car === o.c.car).reduce((x, s) => x + (s.end - s.start), 0); o.share = 0; });
      let pool = rest.reduce((x, [a, b]) => x + (b - a), 0), open = ready.filter((o) => MAX_H - o.ran >= 1 / 12);
      while (open.length && pool >= 1 / 12) {
        const each = pool / open.length; let used = 0;
        open.forEach((o) => { const x = Math.min(each, MAX_H - o.ran - o.share); o.share += x; used += x; });
        pool -= used; open = open.filter((o) => MAX_H - o.ran - o.share >= 1 / 12);
        if (used < 1e-9) break;
      }
      let k = 0;
      rest.forEach(([a, b]) => {
        while (b - a >= 1 / 12 && k < ready.length) {
          const o = ready[k]; const h = Math.min(b - a, o.share);
          if (h >= 1 / 12) { schedule.push({ entry: e.name, car: o.c.car, letter: o.letter, start: a, end: a + h, kind: '러닝', hours: q(h), why: 'READY가 빈 시간을 채움' }); o.ran += h; a += h; }
          o.share -= h; if (o.share < 1 / 12) k++;
        }
        if (!sp && b - a >= 1 / 12) schedule.push({ entry: e.name, car: null, letter: 'S', start: a, end: b, kind: 'SPARE 부족', hours: q(b - a) });
      });
      ready.forEach((o) => { schedule.forEach((r) => { if (r.entry === e.name && r.car === o.c.car) r.day_total = q(o.ran); }); });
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
  const api = { stageOf, goalOf, skillDone, setTerms, terms, compStatus, build, blocks, MAX_H };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.V1Schedule = api;
})(this);
