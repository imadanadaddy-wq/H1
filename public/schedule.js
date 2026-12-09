// V1 하루 트랙 스케줄: 서버(server.js, /api/schedule)와 화면(dash.js, PART 운영탭)이 같은 파일을 써요.
// 허브(HERV DASH)는 /api/schedule을 읽어서 그 차례대로 RACER를 트랙에 올리고 내려요. 스케줄 규칙은 여기만 고치면 돼요.
(function (root) {
  const H = 3600 * 1000;
  function stageOf(c, now) {
    if (c.perf < 15) return 'NEWBIE';
    const readyAt = c.ready_at ? new Date(c.ready_at).getTime() : now;
    if (now - readyAt < 72 * H) return 'READY';
    /* FINAL DAY: 세 기량 모두 20 + 기량마다 임무 2개 (모두 6개). 여기서부터는 더 달리지 않아요 */
    if (c.speed >= 20 && c.safety >= 20 && c.perf >= 20 && c.missions_done >= 6) return 'FINAL DAY';
    return 'CHALLENGE WEEK';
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
      /* FINAL DAY: 다 마친 RACER는 더 달리지 않아요 (트랙에 올리지 않음) */
      o.want = o.c.stage === 'FINAL DAY' ? 0 : Math.min(MAX_H, o.c.stage === 'READY' ? bell(3 + 3 * boost, 6.5 + 2 * boost) : bell(5 + 2.5 * boost, 9.5));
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
      let left = Math.max(0, between(1, 4) - 2 * boost);
      newbies.forEach((nb) => { const room = MAX_H - nb.want - nb.recv.reduce((s, x) => s + x.hours, 0); const x = q(Math.max(0, Math.min(room, left, between(0.2, 2.5)))); if (x > 0) { nb.recv.push({ from: rd, hours: x, why: 'READY가 넘겨줌' }); left -= x; rd.gave += x; } });
    });
    const out = []; let t = startAt; const end = startAt + 24;
    const push = (o, s, e2, kind, extra) => { if (e2 - s >= 1 / 12) out.push({ entry, car: o.c.car, letter: o.letter, start: s, end: e2, kind, ...extra }); };
    order.forEach((o, i) => {
      if (i > 0 && o.c.stage !== 'FINAL DAY') t += q(R() < 0.35 ? 0 : between(0.05, 0.9)); /* 교대 사이 빈자리 */
      const recvH = o.recv.reduce((s, x) => s + x.hours, 0);
      if (o.c.stage === 'FINAL DAY') { o.ran = 0; o.breaks = 0; return; }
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

  /* 오늘(UTC) 스케줄 전체: 정규 크루(A·B·C) + SPARE. PART 운영탭과 같은 결과 */
  function build(rawCars, rawEntries, now) {
    const day = new Date(now).toISOString().slice(0, 10); /* 하루 기준 UTC+0 */
    const cars = (rawCars || []).map((c) => ({ car: c.name, spare: !!c.spare, stage: c.spare ? 'SPARE' : stageOf(c, now), preferred_start: c.preferred_start }));
    const carMap = new Map(cars.map((c) => [c.car, c]));
    const schedule = [];
    rawEntries = rawEntries || [];
    rawEntries.forEach((e) => { const cs = (e.cars || []).map((n) => carMap.get(n)).filter(Boolean); if (cs.length === 3) schedule.push(...buildSchedule(e.name, cs, day)); });
    /* SPARE CAR: ENTRY 트랙의 빈자리를 같은 COMPONENTS로 채움 (SPARE 1대 하루 최대 8시간 30분) */
    const pool = cars.filter((c) => c.spare).map((c) => ({ car: c.car, left: MAX_H }));
    if (pool.length) { const rot = seeded('spare|' + day)(); const k = Math.floor(rot * pool.length); pool.push(...pool.splice(0, k)); }
    let pi = 0;
    rawEntries.forEach((e) => {
      const mine = schedule.filter((s) => s.entry === e.name); if (!mine.length) return;
      const cov = [];
      mine.forEach((s) => { const a = ((s.start % 24) + 24) % 24, len = s.end - s.start; if (a + len <= 24) cov.push([a, a + len]); else { cov.push([a, 24]); cov.push([0, a + len - 24]); } });
      cov.sort((x, y) => x[0] - y[0]); let c0 = 0; const gaps = [];
      cov.forEach(([a, b]) => { if (a - c0 >= 1 / 12) gaps.push([c0, a]); c0 = Math.max(c0, b); }); if (24 - c0 >= 1 / 12) gaps.push([c0, 24]);
      let entryLeft = MAX_H; /* SPARE도 ENTRY당 하루 8시간 30분까지 */
      gaps.forEach(([a, b]) => {
        let t = a;
        while (b - t >= 1 / 12) {
          let tries = 0; while (pool.length && pool[pi % pool.length].left < 1 / 12 && tries < pool.length) { pi++; tries++; }
          const sp = pool.length ? pool[pi % pool.length] : null;
          if (entryLeft < 1 / 12) break;
          if (!sp || sp.left < 1 / 12) { schedule.push({ entry: e.name, car: null, letter: 'S', start: t, end: b, kind: 'SPARE 부족', hours: q(b - t) }); break; }
          const h = Math.min(b - t, sp.left, entryLeft); sp.left -= h; entryLeft -= h;
          schedule.push({ entry: e.name, car: sp.car, letter: 'S', start: t, end: t + h, kind: 'SPARE', hours: q(h), why: '같은 COMPONENTS로 출격' }); t += h;
        }
      });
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
  const api = { stageOf, compStatus, build, blocks, MAX_H };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.V1Schedule = api;
})(this);
