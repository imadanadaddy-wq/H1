// MAP 탭: 봇이 지금 있는 맵(지금 맵) · 봇마다 하는 일 · 맵 찾기. 맵을 누르면 오른쪽에 지도.
// 2026-12-26부터 사냥터는 hyeong AIO가 정해요. 서버가 맵 · 채널 · 파티를 정하던 화면은 archive/dieu-era-2026-12-26 에 있어요.
// 맵 자료: /data/maps.json(이름 · 길 · 몹), /data/geo.json(모양, 맵을 누를 때 한 번). 만드는 법은 tools/build-maps.js. 도우미($ · el · grid)는 ui.js, 봇 상태는 main.js 것.
(() => {
  let D = null, G = null, rows = [], sel = null, loading = false, lv = 0;
  const LV = [[0, 999, '전부'], [1, 5], [6, 10], [11, 15], [16, 20], [21, 25], [26, 30], [31, 999, '31~']];   // 몹 평균 레벨 칸
  const MOB = ['#6EA0FF', '#E3A33B', '#3FB950', '#F0883E', '#A371F7', '#46BFAE', '#F778BA', '#C9A36B', '#8B95A5'];
  const n0 = num;
  const mobName = (id) => { const m = D.mobs[id]; return m ? (m.ko ? m.ko + ' ' : '') + m.n : '몹 ' + id; };
  const short = (id) => { const m = D.mobs[id]; return m ? m.ko || m.n : '몹 ' + id; };
  const perf = () => ((V.view() || { raw: {} }).raw.perf) || {}, perfOf = (id) => perf()[id] || {};   // 최근 7일 실제 기록 { min, exph, mesoh, die, crowd }
  const hours = (m) => (m >= 60 ? Math.floor(m / 60) + '시간 ' : '') + m % 60 + '분';
  const at = (id) => (D && D.maps[id] ? D.maps[id].n : id != null ? '맵 ' + id : '-');
  const meso = (m) => m.meso[0] * (m.meso[1] + m.meso[2]) / 2;
  const svg = (t, a, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', t); for (const k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; };

  // 맵마다 마릿수 · 레벨 · 한 바퀴(자리마다 한 마리씩 다 잡기) 경험치와 메소
  function load() {
    if (D || loading) return; loading = true;
    fetch('/data/maps.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
      D = d;
      rows = Object.entries(d.maps).filter(([, m]) => m.m).map(([id, m]) => {
        const r = { id: +id, n: m.n, a: m.a, m: m.m, cnt: 0, exp: 0, meso: 0, lo: 999, hi: 0, sum: 0 };
        for (const [mob, c] of m.m) { const x = d.mobs[mob]; if (!x) continue; r.cnt += c; r.exp += c * x.exp; r.meso += c * meso(x); r.sum += c * x.lv; r.lo = Math.min(r.lo, x.lv); r.hi = Math.max(r.hi, x.lv); }
        r.avg = r.cnt ? r.sum / r.cnt : 0;
        r.find = (m.n + ' ' + id + ' ' + m.m.map(([k]) => mobName(k)).join(' ')).toLowerCase();
        return r;
      });
      const areas = [...new Set(rows.map((r) => r.a))];
      $('map-lv').replaceChildren(...LV.map(([a, b, t], i) => { const c = el('button', 'chip', t || a + '~' + b); c.type = 'button'; c.setAttribute('aria-pressed', String(i === lv)); c.addEventListener('click', () => { lv = i; [...$('map-lv').children].forEach((x, j) => x.setAttribute('aria-pressed', String(j === i))); drawFind(); }); return c; }));
      $('map-area').replaceChildren(new Option('섬 빼고 전부', ''), ...areas.map((a) => new Option(a, a)));
      draw(); document.dispatchEvent(new Event('maps'));
      return fetch('/data/geo.json').then((r) => r.json()).catch(() => ({})).then((g) => { G = g; draw(); if (sel) drawOne(); });
    }).catch((e) => { loading = false; $('map-count').textContent = '맵 자료를 못 읽었어요 (' + e.message + ')'; });
  }
  const mobsOf = (id) => ((D && D.maps[id]) || {}).m || [];

  /* ---- 지금 맵: 봇이 있는 맵 + 최근 7일에 사냥한 맵 ---- */
  function drawNow(v) {
    const P = perf(), here = new Map(); [...v.cars, ...(v.raw.guests || [])].filter((c) => botFresh(c, v.now) && c.stage === 'field' && c.map != null).forEach((c) => { if (!here.has(c.map)) here.set(c.map, []); here.get(c.map).push(c); });
    const ids = [...new Set([...here.keys(), ...Object.keys(P).map(Number)])], list = ids.map((id) => ({ id, n: at(id), bots: here.get(id) || [], p: P[id] || {} })), top = Math.max(1, ...list.map((m) => m.p.exph || 0)), crowd = (m) => (m.p.crowd ? m.p.crowd.avg : null);
    grid($('map-now'), { id: 'mapnow', key: (m) => m.id, rows: list, sort: ['bots', -1], page: 60, empty: halted(v) ? '멈춰 있어서 켜진 봇이 없고, 최근 7일 기록도 없어요' : '아직 기록이 없어요', onRow: (m) => pick(m.id), cls: (m) => (sel === m.id ? 'on' : ''), cols: [
      { k: 'name', t: '맵', get: (m) => m.n, cell: (m) => [el('b', '', m.n), el('small', 'muted', mobsOf(m.id).slice(0, 2).map(([k, x]) => short(k) + ' ' + x).join(', '))], c: 'two' },
      { k: 'bots', t: '봇', get: (m) => m.bots.length, d: -1, cell: (m) => { if (!m.bots.length) return el('span', 'muted', '—'); const s = el('span', 'nums'); s.append(...numsOf(v, m.bots)); s.title = m.bots.map((c) => nm(c) + ' ' + c.level + '레벨 · ' + (botPlace(v, c)[2] || '')).join('\n'); return s; }, hint: '초록 사냥 중 · 주황 봐 줄 것 · 회색 다른 일' },
      { k: 'who', t: '누가', cell: (m) => m.bots.slice(0, 4).flatMap((c, i) => [i ? ', ' : '', linkOf(c)]).concat(m.bots.length > 4 ? [' 외 ' + (m.bots.length - 4)] : []), c: 'wrap' },
      { k: 'exph', t: '경험치/시간', get: (m) => m.p.exph || null, d: -1, cell: (m) => (m.p.exph ? meter(m.p.exph / top, n0(m.p.exph), m.p.min < 30 ? '#56657C' : '') : el('span', 'muted', '기록 없음')), hint: '우리 봇이 한 시간에 번 양 (최근 7일)' },
      { k: 'meso', t: '메소/시간', get: (m) => m.p.mesoh || null, d: -1, n: 1, cell: (m) => (m.p.mesoh ? n0(m.p.mesoh) : '') },
      { k: 'crowd', t: '혼잡도', get: crowd, cell: (m) => (crowd(m) == null ? el('span', 'muted', '아직 모름') : [crowdTag(crowd(m)), el('span', 'sub', ' ' + crowd(m).toFixed(1) + '명')]), hint: '같은 채널에서 본 다른 사람 평균' },
      { k: 'die', t: '죽음', get: (m) => m.p.die || null, d: -1, n: 1, cell: (m) => (m.p.die ? m.p.die + '번' : '') }, { k: 'min', t: '기록', get: (m) => m.p.min || null, d: -1, n: 1, cell: (m) => (m.p.min ? hours(m.p.min) : '') }] });
  }
  /* ---- 봇마다: 어디서 무엇을 하는지 ---- */
  function drawBots(v) {
    const list = [...v.cars, ...(v.raw.guests || [])].filter((c) => botFresh(c, v.now)), does = (c) => statusOf(v, c) || (c.stage === 'field' ? doesOf(c) : '로그인'), L = (c) => liveOf(v, c) || {};
    // hyeong AIO가 보낸 값: 한 명이라도 있는 칸만
    const more = [
      { k: 'mh', t: '메소/시간', get: (c) => perHour(L(c).rate, 'm'), n: 1, d: -1, cell: (c) => (L(c).rate ? kilo(perHour(L(c).rate, 'm')) : '') }, { k: 'xh', t: '경험치/시간', get: (c) => perHour(L(c).rate, 'x'), n: 1, d: -1, cell: (c) => (L(c).rate ? kilo(perHour(L(c).rate, 'x')) : '') },
      { k: 'pot', t: '물약 HP / MP', get: (c) => (L(c).bag ? Math.min(L(c).bag.hp, L(c).bag.mp) : null), n: 1, cell: (c) => { const b = L(c).bag; return b ? el('span', low(b) ? 'warn' : '', num(b.hp) + ' / ' + num(b.mp)) : ''; }, hint: '적은 것부터' },
      { k: 'star', t: '표창', get: (c) => (L(c).bag && L(c).bag.star) || null, n: 1, cell: (c) => (L(c).bag && L(c).bag.star ? num(L(c).bag.star) : '') },
      { k: 'mv', t: '맵 바꿈', get: (c) => (L(c).mv ? new Date(L(c).mv).getTime() : null), n: 1, cell: (c) => (L(c).mv ? soon(v, L(c).mv) : '') }, { k: 'hop', t: '채널 바꿈', get: (c) => (L(c).hop ? new Date(L(c).hop).getTime() : null), n: 1, cell: (c) => (L(c).hop ? soon(v, L(c).hop) : '') },
      { k: 'q', t: '퀘스트', get: (c) => (L(c).q && L(c).q.all ? L(c).q.done / L(c).q.all : null), n: 1, d: -1, cell: (c) => { const q = L(c).q; if (!q || !q.all) return ''; const s = el('span', '', q.done + '/' + q.all); s.title = q.on.join(', '); return s; }, hint: '지금 레벨까지의 퀘스트 (장공 빼고)' },
      { k: 'goal', t: '목표', get: (c) => (c.goal ? goalN(v, c)[0] : null), n: 1, d: -1, cell: (c) => goalCell(v, c), hint: 'KPQ · 넬라 · 제인 (고르면 장공까지)' }, { k: 'gfa', t: '장공', get: (c) => L(c).gfa || null, cell: (c) => L(c).gfa || '', c: 'wrap' }, { k: 'kpq', t: 'KPQ', get: (c) => L(c).kpq || null, cell: (c) => L(c).kpq || '', c: 'wrap' }].filter((x) => list.some((c) => x.get(c) != null));
    grid($('map-bots'), { id: 'mapbots', key: (c) => c.name, rows: list, sort: ['name', 1], empty: halted(v) ? '멈춰 있어서 켜진 봇이 없어요' : '켜진 봇이 없어요', cols: [
      { k: 'name', t: '봇', get: (c) => nm(c), cell: (c) => linkOf(c) }, { k: 'lv', t: '레벨', get: (c) => c.level ?? null, n: 1, d: -1 }, { k: 'job', t: '직업', get: (c) => c.job_k || null, cell: (c) => c.job_k || '' },
      { k: 'does', t: '하는 일', get: does, cell: (c) => (c.stage === 'field' ? does(c) : el('span', 'muted', does(c))), c: 'wrap', hint: '게임 화면의 hyeong AIO 상태 그대로 (15초마다)' },
      { k: 'now', t: '지금', get: (c) => botPlace(v, c)[0], cell: (c) => { const [x, k, w] = botPlace(v, c), s = el('span', k, x); s.title = w || ''; return s; } },
      { k: 'ch', t: '채널', get: (c) => c.ch ?? null, n: 1 }, { k: 'sx', t: '다른 사람', get: (c) => c.sx ?? null, n: 1, d: -1 }, { k: 'pt', t: '파티', get: (c) => c.pt || null, n: 1, d: -1, cell: (c) => (c.pt > 1 ? c.pt + '명' : '') }, ...more,
      { k: 'say', t: '알림', get: (c) => (c.say || [])[0] || null, cell: (c) => el('span', 'warn', (c.say || []).join(' · ')), c: 'wrap' }] });
  }
  function mobs(d, n) { const box = el('div', 'mobs'); d.m.slice(0, n).forEach(([mob, c], i) => { const s = el('span'), dot = el('i', 'mobdot'); dot.style.background = MOB[Math.min(i, MOB.length - 1)]; s.append(dot, short(mob) + ' ' + c); box.append(s); }); if (d.m.length > n) box.append(el('span', 'muted', '외 ' + (d.m.length - n) + '종')); return box; }

  /* ---- 맵 찾기 ---- */
  function drawFind() {
    if (!D) return;
    const P = perf(), q = $('map-q').value.trim().toLowerCase(), a = $('map-area').value, [lo, hi] = LV[lv];
    const list = rows.filter((r) => (a ? r.a === a : r.a !== '메이플 아일랜드') && Math.round(r.avg) >= lo && Math.round(r.avg) <= hi && (!q || r.find.includes(q)));
    $('map-count').textContent = list.length + '곳';
    grid($('map-rows'), { id: 'maps', key: (r) => r.id, rows: list, sort: ['lv', 1], page: 60, empty: '조건에 맞는 맵이 없어요', onRow: (r) => pick(r.id), cls: (r) => (sel === r.id ? 'on' : ''), cols: [
      { k: 'n', t: '맵', get: (r) => r.n, cell: (r) => [el('b', P[r.id] ? 'good' : '', r.n), el('small', 'muted', r.a)], c: 'two' },
      { k: 'mob', t: '몹', get: (r) => short(r.m[0][0]), cell: (r) => r.m.slice(0, 3).map(([m, c]) => short(m) + ' ' + c).join(', ') + (r.m.length > 3 ? ' 외 ' + (r.m.length - 3) : ''), c: 'wrap' },
      { k: 'lv', t: '몹 레벨', get: (r) => r.avg, cell: (r) => (r.lo === r.hi ? String(r.lo) : r.lo + '~' + r.hi), hint: '평균 레벨 순서' }, { k: 'cnt', t: '마릿수', get: (r) => r.cnt, n: 1, d: -1 },
      { k: 'exp', t: '경험치', get: (r) => r.exp, n: 1, d: -1, cell: (r) => n0(r.exp), hint: '맵의 몹을 한 번씩 다 잡았을 때' }, { k: 'meso', t: '메소', get: (r) => r.meso, n: 1, d: -1, cell: (r) => n0(r.meso), hint: '맵의 몹을 한 번씩 다 잡았을 때' },
      { k: 'own', t: '우리 기록', get: (r) => (P[r.id] || {}).exph || null, n: 1, d: -1, cell: (r) => (P[r.id] && P[r.id].exph ? n0(P[r.id].exph) + '/시간' : ''), hint: '우리 봇이 한 시간에 번 경험치 (최근 7일)' }] });
  }

  /* ---- 맵 정보 ---- */
  function shape(id, m, color) {
    const g = G && G[id];
    if (!g) return el('div', 'empty', G ? '이 맵은 모양 자료가 없어요' : '지도를 읽는 중이에요');
    const xs = g.f.flatMap((f) => f.filter((_, i) => i % 2 === 0)), ys = g.f.flatMap((f) => f.filter((_, i) => i % 2)).concat(g.r.map((r) => r[1]), g.s.map((s) => s[2]));
    const x0 = Math.min(...xs) - 40, x1 = Math.max(...xs) + 40, w = x1 - x0, hr = Math.max(...ys) - Math.min(...ys), u = Math.max(w / Math.min(396, window.innerWidth - 80), hr / 150);   // u = 화면 1픽셀쯤
    const y0 = Math.min(...ys, ...g.p.map((p) => p[2] - 46 * u)) - 14 * u, hgt = Math.max(...ys) + 14 * u - y0;
    const s = svg('svg', { viewBox: [x0, y0, w, hgt].join(' '), class: 'mapsvg', role: 'img', 'aria-label': m.n + ' 지도' });
    g.r.forEach((r) => s.append(svg('line', { x1: r[0], y1: r[1], x2: r[0], y2: r[2], stroke: '#B98F45', 'stroke-width': 2 * u, 'stroke-dasharray': 5 * u + ' ' + 3 * u })));
    g.f.forEach((f) => { const p = []; for (let i = 0; i < f.length; i += 2) p.push(f[i] + ',' + f[i + 1]); s.append(svg('polyline', { points: p.join(' '), fill: 'none', stroke: '#A9B8D3', 'stroke-width': 4 * u, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })); });
    const r = 6.5 * u;
    g.s.forEach(([mob, x, y]) => { const c = svg('circle', { cx: x, cy: y - r, r, fill: color.get(mob) || '#8B95A5', stroke: '#0A0E14', 'stroke-width': 1.5 * u }); c.append(svg('title', {}, mobName(mob))); s.append(c); });
    const used = [];
    g.p.forEach(([to, x, y]) => { const t = D.maps[to]; if (!t) return; const e = svg('g', {}), dh = 28 * u, dw = 13 * u;
      e.append(svg('title', {}, '문 → ' + at(to)), svg('rect', { x: x - dw / 2, y: y - dh, width: dw, height: dh, rx: dw / 2, fill: 'rgba(76,141,255,.55)', stroke: '#B9D0FF', 'stroke-width': 1.5 * u }));
      // 이름은 그림 밖으로 안 나가게, 겹치면 위로 올려요
      const label = '→ ' + at(to), half = label.length * 4.6 * u, lx = Math.min(Math.max(x, x0 + half + 4 * u), x1 - half - 4 * u); let ly = y - dh - 7 * u;
      for (let k = 0; k < 3 && used.some((p) => Math.abs(p[0] - lx) < p[2] + half && Math.abs(p[1] - ly) < 15 * u); k++) ly = Math.max(ly - 16 * u, y0 + 12 * u);
      used.push([lx, ly, half]);
      e.append(svg('text', { x: lx, y: ly, 'text-anchor': 'middle', 'font-size': 13 * u, 'font-weight': 700, fill: '#D6E4FF', stroke: '#0A0E14', 'stroke-width': 4 * u, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, label));
      s.append(e); });
    return s;
  }
  function pick(id) {
    sel = id; $('map-cols').classList.toggle('sel', id != null); draw(); drawOne();
    if (id != null && window.innerWidth <= 1100) $('map-one').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const titled = (m) => { const head = el('div', 'head'), ti = el('div'); ti.append(el('h2', '', m.n), el('span', 'sub', m.a + ' · 맵 번호 ' + sel)); head.append(ti, btn('닫기', '', () => pick(null))); return head; };
  const ways = (m) => { const box = el('div', 'chips'); m.to.forEach((id) => { const x = D.maps[id]; if (!x) return; const b = el('button', 'chip', at(id) + (x.t ? ' (마을)' : '')); b.type = 'button'; b.addEventListener('click', () => pick(id)); box.append(b); }); return box; };
  const colors = (id) => new Map(D.maps[id].m.map(([mob], i) => [mob, MOB[Math.min(i, MOB.length - 1)]]));
  function drawOne() {
    const box = $('map-one'), m = D && D.maps[sel];
    if (!m) return box.replaceChildren(el('p', 'sub', '맵 ' + sel + '은 맵 자료에 없어요'), btn('닫기', '', () => pick(null)));
    if (!m.m) return box.replaceChildren(titled(m), ways(m));   // 마을처럼 몹이 없는 맵
    const color = colors(sel), r = rows.find((x) => x.id === sel);
    const sh = el('div', ''); sh.id = 'map-shape'; sh.append(shape(sel, m, color));
    const legend = mobs(m, 9);
    const facts = el('div', 'facts'), pf = perfOf(sel), avg = pf.crowd ? pf.crowd.avg : null;
    [['우리 봇 경험치/시간', pf.exph ? n0(pf.exph) : '기록 없음', '우리 봇이 이 맵에서 한 시간에 번 경험치 (최근 7일)' + (pf.min ? ', 기록 ' + hours(pf.min) : '')], ['메소/시간', pf.mesoh ? n0(pf.mesoh) : '-', '우리 봇이 이 맵에서 한 시간에 번 메소 (최근 7일)'], ['혼잡도', crowdTag(avg), '같은 채널에서 본 다른 사람 평균'],
      ['몹', r.cnt + '마리', '맵에 나오는 몹 수'], ['한 바퀴 경험치', n0(r.exp), '맵의 몹을 한 번씩 다 잡았을 때'], ['한 바퀴 메소', n0(r.meso), '맵의 몹을 한 번씩 다 잡았을 때']].forEach(([a, b, t]) => { const f = el('div'), x = el('b'); x.append(b); f.title = t; f.append(el('span', '', a), x); facts.append(f); });
    const t = el('table'), th = el('thead'), tb = el('tbody');
    th.append(tr(['몹', '수', '레벨', 'HP', '경험치', '공격', '메소', '많이 주는 것'].map((x) => el('th', '', x))));
    m.m.forEach(([mob, c]) => { const x = D.mobs[mob], dot = el('i', 'mobdot'); dot.style.background = color.get(mob);
      tb.append(tr(x ? [td([dot, short(mob)]), td(String(c)), td(String(x.lv)), td(n0(x.hp)), td(n0(x.exp)), td(String(x.atk)), td(x.meso[2] ? x.meso[1] + '~' + x.meso[2] : '-'), td(x.d.slice(0, 3).map(([n, q]) => n + ' ' + q + '%').join(', ') || '-', 'wrap')] : [td([dot, short(mob)]), td(String(c)), ...Array(6).fill(0).map(() => td('-'))])); });
    t.append(th, tb); const tw = el('div', 'tablewrap'); tw.append(t);
    box.replaceChildren(titled(m), legend, sh, ...(G && G[sel] && G[sel].old ? [el('p', 'sub', '옛 버전 그림이에요. 몹 자리 점은 지금과 조금 다를 수 있어요 (위의 몹 수는 최신이에요)')] : []), facts, more('몹 자세히', tw), more('이어진 맵', ways(m)));
  }
  const opened = new Set();
  function more(title, ...kids) { const d = el('details'), s = el('summary', 'sub', title); s.style.cursor = 'pointer'; d.open = opened.has(title); s.addEventListener('click', () => { if (d.open) opened.delete(title); else opened.add(title); }); d.append(s, ...kids); return d; }

  function draw() { const v = V.view(); if (!v || ui.tab !== 'map') return; load(); if (ui.sub.map === 'find') drawFind(); else if (ui.sub.map === 'bots') drawBots(v); else drawNow(v); }
  window.drawMap = draw;
  window.openMap = (id) => { sel = id; $('map-cols').classList.add('sel'); go('map/now'); if (D) pick(id); };
  window.mapName = (id) => { load(); return D && D.maps[id] ? D.maps[id].n : ''; };   // 덤브 일지에서 (처음 부를 때 맵 자료를 읽기 시작)
  window.findMaps = (q) => rows.filter((r) => r.n.toLowerCase().includes(q)).slice(0, 20);   // 찾기 창에서 (맵 자료를 읽은 뒤에만)
  $('map-q').addEventListener('input', drawFind);
  $('map-area').addEventListener('change', drawFind);
})();
