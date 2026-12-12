// Data store + small draw runtime for the V1 dashboard.
// Loads /api/all, derives the joined views the page draws from, and exposes admin write helpers.
(function () {
  const H = 3600 * 1000;
  const LIVE_OK_MS = 60 * 1000;   /* 허브는 안 바뀐 RACER도 30초마다 다시 보내요: 60초 넘게 소식이 없으면 끊김 */
  let raw = null, status = 'loading', views = {}, scheduled = false;
  const calcs = {}, draws = [], listeners = [];

  const { stageOf, compStatus } = window.V1Schedule; /* 스케줄 규칙은 schedule.js (서버와 같은 파일) */

  function derive() {
    const now = Date.now();
    const inRepair = (c) => (c.repair_until ? new Date(c.repair_until).getTime() > now : !!c.repair);   /* 고장으로 REPAIR 중 */
    const leagues = new Map(raw.leagues.map((l) => [l.name, l]));
    const carEntry = new Map(), compEntry = new Map();
    raw.entries.forEach((e) => { e.cars.forEach((c) => carEntry.set(c, e)); if (e.spare) carEntry.set(e.spare, e); compEntry.set(e.component, e); });
    const codeOf = (e) => (e && e.league && e.slot ? e.league + '-' + e.slot : null);
    const liveBy = new Map((raw.live || []).map((x) => [x.name, x]));
    const sc = raw.score && raw.score.cars ? raw.score : { cars: {} };
    /* 지금 스케줄상 달려야 하는 CAR (오늘 UTC 시간으로) */
    const schedule0 = window.V1Schedule.build(raw.cars.filter((c) => !inRepair(c)), raw.entries, now);
    const hNow = (now % 86400000) / 3600000;
    const expected = new Set(schedule0.filter((s) => s.car && s.kind !== 'SPARE 부족' && [hNow, hNow + 24, hNow - 24].some((h) => s.start <= h && h < s.end)).map((s) => s.car));
    const shiftOf = new Map(); schedule0.forEach((s) => { if (s.car) shiftOf.set(s.car, s); });   /* 오늘 그 CAR의 교대 (레벨링: 하루 한 번) */
    const liveOn = (x) => !!x && now - new Date(x.at).getTime() <= LIVE_OK_MS;
    const runOf = (name) => { const x = liveBy.get(name); const on = liveOn(x);
      return on ? (x.activity === 'running' ? 'run' : 'idle') : expected.has(name) ? 'lost' : 'off'; };
    const cars = raw.cars.map((c) => {
      const e = carEntry.get(c.name);
      const code = codeOf(e) ? codeOf(e) + '-' + (e.spare === c.name ? 'S' : 'ABC'[e.cars.indexOf(c.name)]) : null;   /* SPARE CAR는 1-1-S */
      return { car: c.name, code, secret: c.secret, entry: e ? e.name : null, entry_code: codeOf(e), league: e ? e.league : null, server: c.server, spare: !!c.spare, repair: inRepair(c), repair_until: c.repair_until || null, group: e && e.spare !== c.name && e.cars.includes(c.name) ? 'ABC'[e.cars.indexOf(c.name)] : null, stage: stageOf(c), shift: shiftOf.get(c.name) || null,
        preferred_start: c.preferred_start, perf: c.perf, speed: c.speed, safety: c.safety, perf_trait: c.perf_trait || null, speed_trait: c.speed_trait || null, safety_trait: c.safety_trait || null, force: c.force || null, free_until: c.free_until || null, missions_done: c.missions_done, ready_at: c.ready_at, live: liveBy.get(c.name) || null,
        run: runOf(c.name), due: expected.has(c.name), points: sc.cars[c.name] ? sc.cars[c.name].total : null, pts: sc.cars[c.name] || null };   /* points = 세 기량의 마지막 점수 합, pts = 기량별 */
    });
    const carMap = new Map(cars.map((c) => [c.car, c]));
    const fit = new Set((raw.garage && raw.garage.fitting) || []);   /* COMPONENTS를 바꿔 다는 중: 아직 준비 끝 아님 */
    const ready = new Set(((raw.garage && raw.garage.cars) || []).filter((c) => !fit.has(c))), stuck = new Set((raw.garage && raw.garage.stuck) || []);
    const entries = raw.entries.map((e) => { const all = e.spare ? [...e.cars, e.spare] : e.cars;   /* 출전 준비: CAR 3대 + SPARE */
      return { entry: e.name, code: codeOf(e), slot: e.slot, league: e.league, component: e.component, cars: e.cars, spare: e.spare || null, members: all.length,
      register: !!e.register, ready: all.filter((c) => ready.has(c)).length, stuck: all.filter((c) => stuck.has(c)).length, fitting: all.filter((c) => fit.has(c)).length }; })
      .sort((a, b) => (Number(a.league) || 1e9) - (Number(b.league) || 1e9) || (a.slot || 0) - (b.slot || 0) || a.entry.localeCompare(b.entry));
    const components = raw.components.map((p) => {
      const e = compEntry.get(p.name);
      return { component: p.name, a: p.a, b: p.b, c: p.c, d: p.d, entry: e ? e.name : null, entry_code: codeOf(e), league: e ? e.league : null, grade: p.grade, condition: p.condition, status: compStatus(p.condition), repair: inRepair(p), repair_until: p.repair_until || null };
    });
    const schedule = schedule0;
    schedule.forEach((s) => { const c = carMap.get(s.car); s.code = c && c.code; if (s.from_car) { const f = carMap.get(s.from_car); s.from_code = f && f.code; } });
    const lv = raw.leagues.map((l) => ({ league: l.name, no: l.no, brand: l.brand || '', label: l.no + (l.brand ? ' · ' + l.brand : '') }))
      .sort((a, b) => a.no - b.no);
    const repairs = (raw.repairs || []).map((r) => ({ ...r, code: r.from_league && r.from_slot ? r.from_league + '-' + r.from_slot : null,
      reusable: new Date(r.reuse_at).getTime() <= now })).sort((a, b) => b.at.localeCompare(a.at));
    const unknown = (raw.live || []).filter((x) => !carMap.has(x.name) && liveOn(x));
    views = { leagues: lv, entries, cars, components, schedule, repairs, score: [sc], unknown, now: [{ at: now }], garage: [raw.garage || null], violet: [raw.violet || null], checks: [raw.checks || null], agents: [raw.agents || null], terms: [window.V1Schedule.terms()] };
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
      .then((d) => { raw = d; if (d && d.terms) window.V1Schedule.setTerms(d.terms); derive(); status = 'ok'; schedule(); })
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
    force(names, to) { return admin.call('cars', 'force', { names, to }); },
    free(names, minutes) { return admin.call('cars', 'free', { names, minutes }); },
    setSkill(skill) { return admin.call('terms', 'set', { skill }); },
    setStart(start) { return admin.call('terms', 'set', { start }); },
    check(names) { return admin.call('components', 'check', { names }); },
    launchLeague(league) { return admin.call('leagues', 'launch', { league }); },
    toViolet(lines) { return admin.call('components', 'violet', { lines }); },
    register(names, on) { return admin.call('entries', 'register', { names, on }); },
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
  /* 실시간 현황: 5초마다 RACER 상태 줄과 점수만 새로 읽어요 */
  function pollNow() {
    if (status !== 'ok' || !raw || document.hidden || document.querySelector('.gd-admin-busy')) return;
    const tok = localStorage.getItem('v1-admin-token') || '';
    fetch('/api/now', { cache: 'no-store', headers: tok ? { Authorization: 'Bearer ' + tok } : {} })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!d || !raw) return; raw.live = d.live; raw.score = d.score; raw.garage = d.garage; if (d.checks) raw.checks = d.checks; if (d.agents) raw.agents = d.agents; derive(); schedule(); })
      .catch(() => {});
  }
  setInterval(pollNow, 5000);
  reload();
})();
