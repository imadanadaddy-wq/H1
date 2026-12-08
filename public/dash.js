// Small runtime that gives the page the same data/draw helpers it used as a dashboard artifact.
(function () {
  const SOURCES = { leagues: '/api/leagues', entries: '/api/entries', cars: '/api/cars', components: '/api/components', schedule: '/api/schedule' };
  const state = {}, calcs = {}, draws = [], listeners = [];
  let scheduled = false;

  function load(id) {
    state[id] = { status: 'loading', data: [] };
    fetch(SOURCES[id], { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((rows) => { state[id] = { status: 'ok', data: rows }; schedule(); })
      .catch((e) => { state[id] = { status: 'error', data: [], message: String(e) }; schedule(); });
  }
  function data(id) {
    const calc = calcs[id];
    if (calc) {
      const ins = calc.inputs.map(data);
      const bad = ins.find((d) => d.status !== 'ok');
      if (bad) return { status: bad.status, data: null };
      try { return { status: 'ok', data: calc.fn(...ins.map((d) => d.data)) }; }
      catch (e) { console.error(e); return { status: 'error', data: null }; }
    }
    if (!state[id]) { if (SOURCES[id]) load(id); else return { status: 'missing', data: [] }; }
    return state[id];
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

  window.dash = {
    data,
    calc(id, def) { calcs[id] = def; },
    draw(name, def) {
      if (def === undefined) { draws.filter((d) => d.name === name).forEach(runDraw); return; }
      draws.push({ name, def }); schedule();
    },
    onData(fn) { listeners.push(fn); schedule(); },
    refresh(id) { if (SOURCES[id]) load(id); },
    setLink(name) { history.replaceState(null, '', '#' + name); schedule(); },
    colors: ['var(--v1-accent)', '#C39BF2', '#34d399', '#f5b041', '#5aa9ff'],
  };
  let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(schedule, 150); });
  setInterval(() => { Object.keys(state).forEach(load); }, 60000); // refresh data every minute
})();
