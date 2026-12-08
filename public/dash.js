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
  function buildSchedule(entry, cars) {
    const dist = (a, b) => { const d = Math.abs(a - b) % 24; return Math.min(d, 24 - d); };
    const perms = [[0, 8, 16], [0, 16, 8], [8, 0, 16], [8, 16, 0], [16, 0, 8], [16, 8, 0]];
    let best = perms[0], bestCost = Infinity;
    for (const p of perms) { const cost = cars.reduce((s, c, i) => s + dist(p[i], c.preferred_start), 0); if (cost < bestCost) { bestCost = cost; best = p; } }
    const newbies = cars.filter((c) => c.stage === 'NEWBIE');
    const out = [];
    cars.forEach((c, i) => {
      const slot = best[i];
      if (c.stage === 'READY') {
        out.push({ entry, car: c.car, start: slot, end: slot + 2.5, kind: '본인 러닝', from_car: null });
        if (newbies.length) {
          const share = 5.5 / newbies.length; let t = slot + 2.5;
          newbies.forEach((nb) => { out.push({ entry, car: nb.car, start: t, end: t + share, kind: '이양받은 시간', from_car: c.car }); t += share; });
        } else out.push({ entry, car: c.car, start: slot + 2.5, end: slot + 8, kind: '정비·휴식', from_car: null });
      } else out.push({ entry, car: c.car, start: slot, end: slot + 8, kind: '본인 러닝', from_car: null });
    });
    out.forEach((r) => { r.start = Math.round(r.start * 100) / 100; r.end = Math.round(r.end * 100) / 100; r.hours = Math.round((r.end - r.start) * 100) / 100; });
    return out;
  }

  function derive() {
    const now = Date.now();
    const leagues = new Map(raw.leagues.map((l) => [l.name, l]));
    const carEntry = new Map(), compEntry = new Map();
    raw.entries.forEach((e) => { e.cars.forEach((c) => carEntry.set(c, e)); compEntry.set(e.component, e); });
    const codeOf = (e) => (e && e.league && e.slot ? e.league + '-' + e.slot : null);
    const cars = raw.cars.map((c) => {
      const e = carEntry.get(c.name);
      const code = codeOf(e) ? codeOf(e) + '-' + 'ABC'[e.cars.indexOf(c.name)] : null;
      return { car: c.name, code, secret: c.secret, entry: e ? e.name : null, entry_code: codeOf(e), league: e ? e.league : null, server: c.server, stage: stageOf(c, now),
        preferred_start: c.preferred_start, perf: c.perf, speed: c.speed, safety: c.safety, quests_done: c.quests_done, ready_at: c.ready_at };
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
    raw.entries.forEach((e) => { const cs = e.cars.map((n) => carMap.get(n)).filter(Boolean); if (cs.length === 3) schedule.push(...buildSchedule(e.name, cs)); });
    schedule.forEach((s) => { const c = carMap.get(s.car); s.code = c && c.code; if (s.from_car) { const f = carMap.get(s.from_car); s.from_code = f && f.code; } });
    const lv = raw.leagues.map((l) => ({ league: l.name, no: l.no, brand: l.brand || '', tower: l.tower, label: l.no + (l.brand ? ' · ' + l.brand : '') }))
      .sort((a, b) => a.no - b.no);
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
