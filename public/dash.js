// Data store + small draw runtime for the V1 dashboard.
// Loads /api/all, derives the joined views the page draws from, and exposes admin write helpers.
(function () {
  const H = 3600 * 1000;
  let raw = null, status = 'loading', views = {}, scheduled = false;
  const calcs = {}, draws = [], listeners = [];

  function stageOf(c, now) {
    if (c.perf < 15) return 'NEWBIE';
    const readyAt = c.ready_at ? new Date(c.ready_at).getTime() : now;
    if (now - readyAt < 72 * H) return 'READY';
    if (c.speed >= 20 && c.safety >= 20 && c.perf >= 20 && c.quests_done >= 2) return 'FINAL DAY';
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
      o.want = Math.min(MAX_H, o.c.stage === 'READY' ? bell(3 + 3 * boost, 6.5 + 2 * boost) : bell(5 + 2.5 * boost, 9.5));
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
      if (i > 0) t += q(R() < 0.35 ? 0 : between(0.05, 0.9)); /* 교대 사이 빈자리 */
      const recvH = o.recv.reduce((s, x) => s + x.hours, 0);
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

  function derive() {
    const now = Date.now();
    const leagues = new Map(raw.leagues.map((l) => [l.name, l]));
    const carEntry = new Map(), compEntry = new Map();
    raw.entries.forEach((e) => { e.cars.forEach((c) => carEntry.set(c, e)); compEntry.set(e.component, e); });
    const codeOf = (e) => (e && e.league && e.slot ? e.league + '-' + e.slot : null);
    const liveBy = new Map((raw.live || []).map((x) => [x.name, x]));
    const cars = raw.cars.map((c) => {
      const e = carEntry.get(c.name);
      const code = codeOf(e) ? codeOf(e) + '-' + 'ABC'[e.cars.indexOf(c.name)] : null;
      return { car: c.name, code, secret: c.secret, entry: e ? e.name : null, entry_code: codeOf(e), league: e ? e.league : null, server: c.server, spare: !!c.spare, stage: c.spare ? 'SPARE' : stageOf(c, now),
        preferred_start: c.preferred_start, perf: c.perf, speed: c.speed, safety: c.safety, quests_done: c.quests_done, ready_at: c.ready_at, live: liveBy.get(c.name) || null };
    });
    const carMap = new Map(cars.map((c) => [c.car, c]));
    const entries = raw.entries.map((e) => ({ entry: e.name, code: codeOf(e), slot: e.slot, league: e.league, tower: e.league && leagues.get(e.league) ? leagues.get(e.league).tower : '',
      tower_check: e.tower_check, component: e.component, cars: e.cars }))
      .sort((a, b) => (Number(a.league) || 1e9) - (Number(b.league) || 1e9) || (a.slot || 0) - (b.slot || 0) || a.entry.localeCompare(b.entry));
    const components = raw.components.map((p) => {
      const e = compEntry.get(p.name);
      return { component: p.name, a: p.a, b: p.b, c: p.c, d: p.d, entry: e ? e.name : null, entry_code: codeOf(e), league: e ? e.league : null, grade: p.grade, condition: p.condition, status: compStatus(p.condition) };
    });
    const schedule = [];
    const day = new Date(now).toISOString().slice(0, 10); /* 하루 기준 UTC+0 */
    raw.entries.forEach((e) => { const cs = e.cars.map((n) => carMap.get(n)).filter(Boolean); if (cs.length === 3) schedule.push(...buildSchedule(e.name, cs, day)); });
    schedule.forEach((s) => { const c = carMap.get(s.car); s.code = c && c.code; if (s.from_car) { const f = carMap.get(s.from_car); s.from_code = f && f.code; } });
    const lv = raw.leagues.map((l) => ({ league: l.name, no: l.no, brand: l.brand || '', tower: l.tower, label: l.no + (l.brand ? ' · ' + l.brand : '') }))
      .sort((a, b) => a.no - b.no);
    /* SPARE CAR: ENTRY 트랙의 빈자리를 같은 COMPONENTS로 채움 (SPARE 1대 하루 최대 8시간 30분) */
    const pool = cars.filter((c) => c.spare).map((c) => ({ car: c.car, left: MAX_H }));
    if (pool.length) { const rot = seeded('spare|' + day)(); const k = Math.floor(rot * pool.length); pool.push(...pool.splice(0, k)); }
    let pi = 0;
    raw.entries.forEach((e) => {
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
    views = { leagues: lv, entries, cars, components, schedule };
  }

  let build = null;
  function checkBuild() {
    fetch('/health', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      if (!j.build) return; if (build && build !== j.build) location.reload(); build = j.build;
    }).catch(() => {});
  }
  checkBuild(); setInterval(checkBuild, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkBuild(); });
  function reload() {
    if (!sessionStorage.getItem('v1-gate')) { status = 'gate'; schedule(); return Promise.resolve(); }
    const tok = localStorage.getItem('v1-admin-token') || '';
    return fetch('/api/all', { cache: 'no-store', headers: tok ? { Authorization: 'Bearer ' + tok } : {} })
      .then((r) => {
        if (r.status === 401) { localStorage.removeItem('v1-admin-token'); status = 'login'; raw = null; schedule(); throw new Error('login'); }
        if (!r.ok) throw new Error('HTTP ' + r.status); return r.json();
      })
      .then((d) => { raw = d; derive(); status = 'ok'; schedule(); })
      .catch((e) => { if (e.message !== 'login') { console.error(e); if (!raw) status = 'error'; } schedule(); });
  }

  function data(id) {
    const calc = calcs[id];
    if (calc) {
      if (status !== 'ok') return { status, data: null };
      try { return { status: 'ok', data: calc.fn(...calc.inputs.map((i) => data(i).data)) }; }
      catch (e) { console.error(e); return { status: 'error', data: null }; }
    }
    if (status !== 'ok') return { status, data: [] };
    return views[id] ? { status: 'ok', data: views[id] } : { status: 'missing', data: [] };
  }
  function runDraw(entry) {
    document.querySelectorAll('[data-draw="' + CSS.escape(entry.name) + '"]').forEach((el) => {
      if (el.closest('[hidden]')) return;
      try {
        if (typeof entry.def === 'function') entry.def(el);
        else {
          if (!el.__made) { el.replaceChildren(); el.__made = entry.def.mount ? entry.def.mount(el) : {}; }
          entry.def.update && entry.def.update(el, el.__made);
        }
      } catch (e) { console.error('draw ' + entry.name, e); }
    });
  }
  function refresh() { scheduled = false; listeners.forEach((f) => f()); draws.forEach(runDraw); }
  function schedule() { if (!scheduled) { scheduled = true; requestAnimationFrame(refresh); } }

  /* ---- admin ---- */
  const TOKEN_KEY = 'v1-admin-token';
  const admin = {
    token() { return localStorage.getItem(TOKEN_KEY) || ''; },
    isOn() { return !!admin.token(); },
    async login(t) {
      const r = await fetch('/api/login', { method: 'POST', headers: { Authorization: 'Bearer ' + t } });
      if (!r.ok) throw new Error('토큰이 맞지 않아요');
      localStorage.setItem(TOKEN_KEY, t); await reload();
    },
    logout() { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem('v1-gate'); reload(); },
    enter() { sessionStorage.setItem('v1-gate', '1'); return reload(); },
    async call(col, action, body) {
      const h = { 'Content-Type': 'application/json' }; if (admin.token()) h.Authorization = 'Bearer ' + admin.token();
      const r = await fetch('/api/' + col + '/' + action, { method: 'POST', headers: h, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { localStorage.removeItem(TOKEN_KEY); reload(); }
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      await reload();
      return j;
    },
    upsert(col, rows) { return admin.call(col, 'upsert', { rows }); },
    remove(col, names) { return admin.call(col, 'delete', { names }); },
    raw() { return raw; },
    status() { return status; },
  };

  window.dash = {
    data,
    calc(id, def) { calcs[id] = def; },
    draw(name, def) {
      if (def === undefined) { draws.filter((d) => d.name === name).forEach(runDraw); return; }
      draws.push({ name, def }); schedule();
    },
    onData(fn) { listeners.push(fn); schedule(); },
    refresh() { return reload(); },
    setLink(name) { history.replaceState(null, '', '#' + name); schedule(); },
    colors: ['var(--v1-accent)', '#C39BF2', '#34d399', '#f5b041', '#5aa9ff'],
  };
  window.v1 = { admin, reload, stageOf };
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(schedule, 150); });
  setInterval(() => { if (!document.hidden && !document.querySelector('.gd-admin-busy')) reload(); }, 60000);
  reload();
})();
