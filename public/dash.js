// VCW 화면의 자료 · 로그인 · 쓰기 도우미. /api/all을 읽고, 바뀌면 그리기 함수들을 다시 불러요.
(function () {
  const TOKEN_KEY = 'v1-admin-token', GATE_KEY = 'v1-gate';
  let raw = null, status = 'loading';
  const listeners = [];
  const fire = () => listeners.forEach((f) => { try { f(); } catch (e) { console.error(e); } });

  function reload() {
    if (!sessionStorage.getItem(GATE_KEY)) { status = 'gate'; fire(); return Promise.resolve(); }
    const tok = localStorage.getItem(TOKEN_KEY) || '';
    return fetch('/api/all', { cache: 'no-store', headers: tok ? { Authorization: 'Bearer ' + tok } : {} })
      .then((r) => {
        if (r.status === 401) { localStorage.removeItem(TOKEN_KEY); status = 'login'; raw = null; fire(); throw new Error('login'); }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then((d) => { raw = d; if (d.terms) window.VCWSchedule.setTerms(d.terms); status = 'ok'; fire(); })
      .catch((e) => { if (e.message !== 'login') { console.error(e); if (!raw) status = 'error'; fire(); } });
  }

  const admin = {
    token() { return localStorage.getItem(TOKEN_KEY) || ''; },
    async login(t) {
      const r = await fetch('/api/login', { method: 'POST', headers: { Authorization: 'Bearer ' + t } });
      if (!r.ok) throw new Error('토큰이 맞지 않아요');
      localStorage.setItem(TOKEN_KEY, t); await reload();
    },
    logout() { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(GATE_KEY); reload(); },
    enter() { sessionStorage.setItem(GATE_KEY, '1'); return reload(); },
    async call(p, body) {   // 쓰기: 성공하면 자료를 다시 읽고 서버 답을 돌려줘요

      const h = { 'Content-Type': 'application/json' }; if (admin.token()) h.Authorization = 'Bearer ' + admin.token();
      const r = await fetch('/api/' + p, { method: 'POST', headers: h, body: JSON.stringify(body || {}) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { localStorage.removeItem(TOKEN_KEY); reload(); }
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      await reload();
      return j;
    },
  };

  // 한 번 읽은 자료로 화면이 쓰는 모양을 만들어요 (지금 달리는 자리, 72시간, HOLD 남은 시간)
  function view() {
    if (!raw) return null;
    const S = window.VCWSchedule, now = Date.now();
    const carBy = new Map(raw.cars.map((c) => [c.name, c]));
    const seatBy = new Map();
    raw.tracks.forEach((t) => t.cars.forEach((n, i) => { if (n) seatBy.set(n, { track: t, seat: S.SEATS[i] }); }));
    const sched = raw.schedule || [];
    const runningNow = new Map();
    raw.tracks.forEach((t) => { const c = S.running(sched, t, now, (n) => carBy.get(n)); if (c && c.car) runningNow.set(t.name, c); });
    const pn = new Map(raw.violet && raw.violet.profiles ? raw.violet.profiles.map((p) => [p.id, p.name]) : []);   // Violet 프로필 이름 (화면에 보이는 CAR 이름)
    const cars = raw.cars.map((c) => {
      const s = seatBy.get(c.name);
      const end72 = c.at15 ? new Date(c.at15).getTime() + S.WAIT_MS : null;
      const shift = sched.find((x) => x.car === c.name) || null;
      return { ...c, pname: c.violet_id != null ? pn.get(c.violet_id) || null : null, track: s ? s.track : null, seat: s ? s.seat : null, end72, left72: end72 ? end72 - now : null,
        holdLeft: c.hold_until ? new Date(c.hold_until).getTime() - now : null, shift,
        now: !!(s && runningNow.get(s.track.name) && runningNow.get(s.track.name).car === c.name) };
    });
    const count = {}; S.STATES.forEach((k) => { count[k] = 0; });
    cars.forEach((c) => { count[c.state] = (count[c.state] || 0) + 1; });
    count.stopped = cars.filter((c) => c.stopped_at).length;
    count.due = cars.filter((c) => c.state === 'WAIT' && c.left72 != null && c.left72 <= 0).length;
    count.attn = cars.filter(S.asks).length;
    const trackOfComp = new Map(raw.tracks.map((t) => [t.component, t]));
    const comps = raw.components.map((p) => ({ ...p, track: trackOfComp.get(p.name) || null,
      quarLeft: p.quarantine_until ? new Date(p.quarantine_until).getTime() - now : 0 }));
    return { now, raw, cars, carBy: new Map(cars.map((c) => [c.name, c])), comps, count, runningNow, sched };
  }

  window.vcw = { admin, reload, view, status: () => status, onData: (f) => { listeners.push(f); } };
  // 표 안의 칸에 뭔가 쓰는 중이면 다시 그리지 않아요 (쓰던 값이 날아가지 않게)
  const typing = () => { const a = document.activeElement; return !!(a && a.matches('input:not([type=checkbox]),select,textarea') && a.closest('[data-live]')); };
  // 15초마다: 켜진 캐릭터만 가볍게 (hyeong AIO도 15초마다 보고해요). 네 번에 한 번은 전부. 못 읽어도 남은 시간은 다시 그려요
  function soft() {
    const was = raw, tok = admin.token();
    return fetch('/api/live', { cache: 'no-store', headers: tok ? { Authorization: 'Bearer ' + tok } : {} }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then((d) => { if (raw !== was) return; const by = new Map(d.cars.map((c) => [c.name, c])); raw.cars = raw.cars.map((c) => by.get(c.name) || c); if (d.kpq) raw.kpq = d.kpq; if (d.guests) raw.guests = d.guests; }).catch((e) => console.error(e)).then(() => { if (raw === was && !typing()) fire(); });
  }
  let beat = 0;
  setInterval(() => { beat++; if (document.hidden || typing()) return; if (beat % 4 === 0 || status !== 'ok') reload(); else soft(); }, 15000);
  reload();
})();
