// MAP 탭 (형 2026-12-18 "서버가 맵을 정하게 하고, 그걸 제가 관리할 수 있게 맵 탭을"): 사냥터 표 · 맵 찾기 · 맵 정보 · 넣기/고치기/빼기.
// 맵 자료: /data/maps.json(이름 · 길 · 몹), /data/geo.json(모양, 맵을 누를 때 한 번). 만드는 법은 tools/build-maps.js. 도우미($ · el · td · btn · act)는 index.html 것.
(() => {
  let D = null, G = null, rows = [], sel = null, loading = false;
  const MOB = ['#6EA0FF', '#E3A33B', '#3FB950', '#F0883E', '#A371F7', '#46BFAE', '#F778BA', '#C9A36B', '#8B95A5'];
  const n0 = (x) => Math.round(x).toLocaleString('ko-KR');
  const mobName = (id) => { const m = D.mobs[id]; return m ? (m.ko ? m.ko + ' ' : '') + m.n : '몹 ' + id; };
  const short = (id) => { const m = D.mobs[id]; return m ? m.ko || m.n : '몹 ' + id; };
  const H = () => { const v = V.view(); return (v && v.raw.hunt) || { maps: [], crowd: {}, people: {}, full: {}, cars: [], own: [], ownp: [] }; };
  const nm = (m) => m.memo || m.name;   // 형 12-18: 번호(15-1) 말고 맵 이름으로
  const at = (id) => { const m = H().maps.find((x) => x.id === id); return m ? nm(m) : D && D.maps[id] ? D.maps[id].n : id != null ? '맵 ' + id : '-'; };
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
      $('map-area').replaceChildren(new Option('섬 빼고 전부', ''), ...areas.map((a) => new Option(a, a)));
      draw();
      return fetch('/data/geo.json').then((r) => r.json()).catch(() => ({})).then((g) => { G = g; draw(); if (sel) drawOne(); });
    }).catch((e) => { loading = false; $('map-count').textContent = '맵 자료를 못 읽었어요 (' + e.message + ')'; });
  }
  const steps = (a) => { const d = { [a]: 0 }, q = [a]; for (let i = 0; i < q.length; i++) for (const y of (D.maps[q[i]] || { to: [] }).to) if (d[y] == null) { d[y] = d[q[i]] + 1; q.push(y); } return d; };

  /* ---- 지금 사냥터 ---- */
  function drawNow(v) {
    const h = H(), fresh = v.raw.cars.filter((c) => c.hunt && c.seen_at && v.now - new Date(c.seen_at).getTime() < 120000);
    $('hunt-toggle').textContent = h.on ? '끄기' : '켜기'; $('hunt-toggle').classList.toggle('danger', !!h.on);
    const put = (id, val) => { if (document.activeElement !== $(id)) $(id).value = val; };
    put('hunt-cars', h.cars.join(', ')); put('hunt-chs', h.chs); put('hunt-own', h.own.join(', '));
    const todo = h.ownp.filter((x) => !x.made);
    $('hunt-line').textContent = (h.on ? '켜짐' + (h.cars.length ? ' · ' + h.cars.join(', ') + '만' : ' · 모든 봇') : '꺼짐 (맵을 안 정하고 디유가 고른 곳으로 가요)') + ' · 자기 프로필 ' + (h.ownp.length - todo.length) + '/' + h.ownp.length + (todo.length ? ' (아직: ' + todo.slice(0, 5).map((x) => x.name).join(', ') + ')' : '');
    drawBots(v, h);
    $('hunt-rows').replaceChildren(...(h.maps.length ? h.maps.map((m) => {
      const cr = h.crowd[m.key], full = h.full[m.key] != null ? Math.ceil((h.full[m.key] + 30 * 60000 - v.now) / 60000) : 0, nx = h.maps.find((x) => x.key === m.next), d = D && D.maps[m.id];
      const card = el('div', 'hcard' + (sel === m.id ? ' on' : '') + (m.off ? ' off' : '')), top = el('div', 'ht'), name = el('div'), info = el('div', 'info'), bots = el('div', 'hbots');
      name.append(el('b', '', nm(m)), el('small', 'muted', m.name)); top.append(name, m.off ? el('span', 'st', '쉼') : full > 0 ? el('span', 'st way', '포화 ' + full + '분') : '');
      [['레벨', m.lo + '~' + m.hi], ['최대', m.max + '명'], ['CC', m.cc + '번 (' + (m.wait || 2) + '분)'], ['다 차면', nx ? nm(nx) : '가까운 곳'], ['붐빔', cr && cr.seen ? Math.round(cr.rate * 100) + '%' : '아직 못 봄']].forEach(([k, x]) => { const i = el('span', '', k + ' '); i.append(el('b', '', x)); info.append(i); });
      fresh.filter((c) => c.hunt.key === m.key).forEach((c) => { const on = c.map === m.id, b = el('span', 'st ' + (on ? 'go' : 'way'), (c.label || c.name) + (on ? ' · ch' + c.ch + (c.sx ? ' · 남 ' + c.sx + '명' : '') : ' 가는 중')); b.title = c.hunt_why || ''; bots.append(b); });
      if (!bots.childElementCount) bots.append(el('span', 'sub', '지금 봇 없음'));
      card.append(top, thumb(m.id, d), ...(d ? [mobs(d, 3)] : []), info, bots);
      if (cr && cr.chs.length) info.title = '채널마다 최근 남 수: ' + cr.chs.map((x) => 'ch' + x.ch + ' ' + x.sx + (x.over ? '(넘침)' : '')).join(', ');
      card.tabIndex = 0; card.setAttribute('role', 'button'); card.setAttribute('aria-label', nm(m) + ' 자세히'); card.addEventListener('click', () => pick(m.id, true)); card.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(m.id, true); });
      return card;
    }) : [el('div', 'empty', '사냥터가 없어요. 아래에서 맵을 골라 넣어 주세요')]));
  }
  const thumbs = new Map();   // 카드 그림은 한 번만 그려서 다시 써요
  function thumb(id, d) { if (!d || !G) return shape(id, d || { n: '' }, new Map(), true); if (!thumbs.has(id)) thumbs.set(id, shape(id, d, colors(id), true)); return thumbs.get(id); }
  function mobs(d, n) { const box = el('div', 'mobs'); d.m.slice(0, n).forEach(([mob, c], i) => { const s = el('span'), dot = el('i', 'mobdot'); dot.style.background = MOB[Math.min(i, MOB.length - 1)]; s.append(dot, short(mob) + ' ' + c); box.append(s); }); if (d.m.length > n) box.append(el('span', 'muted', '외 ' + (d.m.length - n) + '종')); return box; }

  const state = (c, h) => { const m = c.hunt && h.maps.find((x) => x.key === c.hunt.key); return m ? (m.id === c.map ? el('span', 'st go', '사냥 중') : el('span', 'st way', '가는 중 → ' + nm(m))) : el('span', 'st', c.level < 10 || !(c.job >= 100) ? '전직 전' : h.on ? '기다림' : '서버 꺼짐'); };
  // 봇마다: 어디 있고, 서버가 어디로 보내는지, 형이 직접 정하기 (hunt/pin은 TRACK마다)
  function drawBots(v, h) {
    if ($('hunt-bots').contains(document.activeElement)) return;   // 고르는 중이면 안 건드려요
    const on = v.raw.cars.filter((c) => /^\d+-\d+-/.test(c.label || '') && c.stage === 'field' && c.seen_at && v.now - new Date(c.seen_at).getTime() < 120000).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    $('hunt-bots').replaceChildren(...(on.length ? on.map((c) => {
      const t = c.label.split('-').slice(0, 2).join('-'), s = el('select', 'input');
      s.setAttribute('aria-label', c.label + ' 맵'); s.append(new Option('서버가 고름', ''), ...h.maps.filter((m) => !m.off).map((m) => new Option(nm(m), m.key))); s.value = (h.pin || {})[t] || '';
      s.addEventListener('change', () => { const k = s.value; s.blur(); act('hunt/pin', { car: t, key: k }, t + (k ? ' → ' + s.selectedOptions[0].text : ': 서버가 고름')); });
      return tr([td(el('b', '', c.label)), td(String(c.level ?? '-')), td(at(c.map) + (c.ch ? ' · ch' + c.ch : '')), td([state(c, h), el('small', 'muted', c.hunt && /^가는 중/.test(c.hunt_why || '') ? '' : ' ' + (c.hunt_why || ''))], 'wrap'), td(s)]);
    }) : [emptyRow(5, '지금 켜진 봇이 없어요')]));
  }

  /* ---- 맵 찾기 ---- */
  function drawFind() {
    if (!D) return;
    const h = H(), use = new Map(h.maps.map((m) => [m.id, m])), q = $('map-q').value.trim().toLowerCase(), a = $('map-area').value;
    const lo = Number($('map-lo').value) || 0, hi = Number($('map-hi').value) || 999, only = $('map-only').checked, by = $('map-sort').value;
    const list = rows.filter((r) => (a ? r.a === a : r.a !== '메이플 아일랜드') && r.avg >= lo && r.avg <= hi && (!only || use.has(r.id)) && (!q || r.find.includes(q) || ((use.get(r.id) || {}).memo || '').toLowerCase().includes(q) || ((use.get(r.id) || {}).key || '').includes(q)));
    list.sort((x, y) => (by === 'exp' ? y.exp - x.exp : by === 'meso' ? y.meso - x.meso : by === 'cnt' ? y.cnt - x.cnt : x.avg - y.avg) || x.id - y.id);
    $('map-count').textContent = list.length + '곳';
    $('map-rows').replaceChildren(...(list.length ? list.map((r) => {
      const u = use.get(r.id), p = h.people[r.id];
      const name = el('div', '', r.n); if (u) name.prepend(el('b', 'good', (u.memo || '사냥터') + ' '));
      const t = tr([td([name, el('small', 'muted', r.a + ' · ' + r.id)]), td(r.m.slice(0, 3).map(([m, c]) => short(m) + ' ' + c).join(', ') + (r.m.length > 3 ? ' 외 ' + (r.m.length - 3) : ''), 'wrap'),
        td(r.lo === r.hi ? String(r.lo) : r.lo + '~' + r.hi), td(String(r.cnt)), td(n0(r.exp)), td(n0(r.meso)), td(p ? p.avg.toFixed(1) + '명' : '-')], 'pick' + (sel === r.id ? ' on' : ''));
      t.tabIndex = 0; t.addEventListener('click', () => pick(r.id)); t.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(r.id); });
      return t;
    }) : [emptyRow(7, '조건에 맞는 맵이 없어요')]));
  }

  /* ---- 맵 정보 ---- */
  function shape(id, m, color, mini) {
    const g = G && G[id];
    if (!g) return el('div', 'empty', G ? '이 맵은 모양 자료가 없어요' : '지도를 읽는 중이에요');
    const xs = g.f.flatMap((f) => f.filter((_, i) => i % 2 === 0)), ys = g.f.flatMap((f) => f.filter((_, i) => i % 2)).concat(g.r.map((r) => r[1]), g.s.map((s) => s[2]));
    const x0 = Math.min(...xs) - 40, x1 = Math.max(...xs) + 40, w = x1 - x0, hr = Math.max(...ys) - Math.min(...ys), u = mini ? Math.max(w / 300, hr / 135) : Math.max(w / Math.min(760, window.innerWidth - 80), hr / 440);   // u = 화면 1픽셀쯤
    const y0 = Math.min(...ys, ...g.p.map((p) => p[2] - (mini ? 14 : 46) * u)) - 14 * u, hgt = Math.max(...ys) + 14 * u - y0;
    const s = svg('svg', { viewBox: [x0, y0, w, hgt].join(' '), class: 'mapsvg', role: 'img', 'aria-label': m.n + ' 지도' });
    g.r.forEach((r) => s.append(svg('line', { x1: r[0], y1: r[1], x2: r[0], y2: r[2], stroke: '#B98F45', 'stroke-width': 2 * u, 'stroke-dasharray': 5 * u + ' ' + 3 * u })));
    g.f.forEach((f) => { const p = []; for (let i = 0; i < f.length; i += 2) p.push(f[i] + ',' + f[i + 1]); s.append(svg('polyline', { points: p.join(' '), fill: 'none', stroke: '#A9B8D3', 'stroke-width': (mini ? 2 : 4) * u, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })); });
    const r = (mini ? 3 : 6.5) * u;
    g.s.forEach(([mob, x, y]) => { const c = svg('circle', { cx: x, cy: y - r, r, fill: color.get(mob) || '#8B95A5', stroke: '#0A0E14', 'stroke-width': (mini ? .5 : 1.5) * u }); c.append(svg('title', {}, mobName(mob))); s.append(c); });
    const used = [];
    g.p.forEach(([to, x, y]) => { const t = D.maps[to]; if (!t) return; const e = svg('g', {}), dh = (mini ? 13 : 28) * u, dw = (mini ? 6 : 13) * u;
      e.append(svg('title', {}, '문 → ' + at(to)), svg('rect', { x: x - dw / 2, y: y - dh, width: dw, height: dh, rx: dw / 2, fill: 'rgba(76,141,255,.55)', stroke: '#B9D0FF', 'stroke-width': 1.5 * u }));
      if (!mini) {   // 이름은 그림 밖으로 안 나가게, 겹치면 위로 올려요
        const label = '→ ' + at(to), half = label.length * 4.6 * u, lx = Math.min(Math.max(x, x0 + half + 4 * u), x1 - half - 4 * u); let ly = y - dh - 7 * u;
        for (let k = 0; k < 3 && used.some((p) => Math.abs(p[0] - lx) < p[2] + half && Math.abs(p[1] - ly) < 15 * u); k++) ly = Math.max(ly - 16 * u, y0 + 12 * u);
        used.push([lx, ly, half]);
        e.append(svg('text', { x: lx, y: ly, 'text-anchor': 'middle', 'font-size': 13 * u, 'font-weight': 700, fill: '#D6E4FF', stroke: '#0A0E14', 'stroke-width': 4 * u, 'paint-order': 'stroke', 'stroke-linejoin': 'round' }, label));
      }
      s.append(e); });
    return s;
  }
  function pick(id, scroll) {
    sel = id; drawFind(); const v = V.view(); if (v) drawNow(v); drawOne();
    if (scroll || window.innerWidth < 1100) $('map-one').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const colors = (id) => new Map(D.maps[id].m.map(([mob], i) => [mob, MOB[Math.min(i, MOB.length - 1)]]));
  function drawOne() {
    const box = $('map-one'), m = D && D.maps[sel];
    if (!m || !m.m) return box.replaceChildren(el('div', 'empty', '표에서 맵을 누르면 모양과 몹, 설정이 여기에 나와요'));
    const h = H(), u = h.maps.find((x) => x.id === sel) || null, color = colors(sel), r = rows.find((x) => x.id === sel), d = steps(sel), p = h.people[sel];
    const head = el('div', 'head'), ti = el('div'); ti.append(el('h2', '', u ? nm(u) : m.n), el('span', 'sub', (u ? m.n + ' · ' : '') + m.a + ' · ' + sel)); head.append(ti, u ? el('span', 'st' + (u.off ? '' : ' go'), u.off ? '쉼' : '사냥터') : el('span', 'st', '사냥터 아님'));
    const sh = el('div', ''); sh.id = 'map-shape'; sh.append(shape(sel, m, color));
    const legend = mobs(m, 9);
    const facts = el('div', 'facts');
    [['몹 자리', r.cnt + '마리'], ['한 바퀴 경험치', n0(r.exp)], ['한 바퀴 메소', n0(r.meso)], ['요즘 본 남', p ? p.avg.toFixed(1) + '명 (' + p.seen + '채널)' : '아직 못 봄']].forEach(([a, b]) => { const f = el('div'); f.append(el('span', '', a), el('b', '', b)); facts.append(f); });
    const t = el('table'), th = el('thead'), tb = el('tbody');
    th.append(tr(['몹', '수', '레벨', 'HP', '경험치', '공격', '메소', '많이 주는 것'].map((x) => el('th', '', x))));
    m.m.forEach(([mob, c]) => { const x = D.mobs[mob], dot = el('i', 'mobdot'); dot.style.background = color.get(mob);
      tb.append(tr(x ? [td([dot, short(mob)]), td(String(c)), td(String(x.lv)), td(n0(x.hp)), td(n0(x.exp)), td(String(x.atk)), td(x.meso[2] ? x.meso[1] + '~' + x.meso[2] : '-'), td(x.d.slice(0, 3).map(([n, q]) => n + ' ' + q + '%').join(', ') || '-', 'wrap')] : [td([dot, short(mob)]), td(String(c)), ...Array(6).fill(0).map(() => td('-'))])); });
    t.append(th, tb); const tw = el('div', 'tablewrap'); tw.append(t);
    const ways = el('div', 'chips'); m.to.forEach((id) => { const x = D.maps[id]; if (!x) return; const b = el('button', 'chip', at(id) + (x.t ? ' (마을)' : '')); b.type = 'button'; b.disabled = !x.m; if (x.m) b.addEventListener('click', () => pick(id)); ways.append(b); });
    const near = h.maps.filter((x) => x.id !== sel && d[x.id] != null).sort((a, b) => d[a.id] - d[b.id]).slice(0, 4).map((x) => nm(x) + ' ' + d[x.id] + '칸');
    box.replaceChildren(head, legend, sh, ...(G && G[sel] && G[sel].old ? [el('p', 'sub', '옛 버전 그림이에요. 몹 자리 점은 지금과 조금 다를 수 있어요 (위의 몹 수는 최신이에요)')] : []), facts, form(u, m, d), tw, el('h3', '', '이어진 맵'), ways, el('p', 'sub', near.length ? '가까운 사냥터: ' + near.join(', ') : '지금 사냥터에서 걸어서 이어지지 않아요'));
  }

  /* ---- 넣기 · 고치기 ---- */
  function nextKey(hi) { const ks = new Set(H().maps.map((m) => m.key)); let n = 1; while (ks.has(hi + '-' + n)) n++; return hi + '-' + n; }
  function form(u, m, d) {
    const f = el('form', 'mapform'), hs = H().maps, x = u || { key: nextKey(15), lo: 10, hi: 15, max: 2, cc: 2 };
    const field = (label, node, hint) => { const l = el('label'); l.append(el('span', '', label), node); if (hint) l.title = hint; return l; };
    const num = (k, v, a, b) => { const i = el('input', 'input'); i.type = 'number'; i.name = k; i.value = v; i.min = a; i.max = b; i.required = true; return i; };
    const key = el('input', 'input'); key.name = 'key'; key.value = x.key; key.maxLength = 12; key.required = true; key.style.width = '84px';
    const memo = el('input', 'input'); memo.name = 'memo'; memo.value = x.memo || ''; memo.maxLength = 40; memo.placeholder = '예: 헤네 서쪽 언덕'; memo.style.width = '170px';
    const lv = el('span', 'row'); lv.append(num('lo', x.lo, 1, 200), document.createTextNode('~'), num('hi', x.hi, 1, 200));
    const next = el('select', 'input'); next.name = 'next'; next.append(new Option('가까운 곳', ''), ...hs.filter((y) => y.id !== sel).map((y) => new Option(nm(y), y.key))); next.value = x.next || '';
    const off = el('input'); off.type = 'checkbox'; off.name = 'off'; off.checked = !!x.off;
    const line = el('div', 'fields');
    line.append(field('번호', key), field('입장 레벨', lv, '이 레벨부터 이 레벨까지의 봇만 보내요'), field('최대 인원', num('max', x.max, 1, 20), '우리 봇까지 더한 수. 넘으면 채널을 옮겨요'), field('CC 횟수', num('cc', x.cc, 0, 10), '이만큼 옮겨도 붐비면 다른 맵으로'), field('CC 전 기다림(분)', num('wait', x.wait || 2, 1, 60)), field('다 차면 갈 맵', next), field('맵 이름', memo), field('잠깐 쉬게', off));
    const go = el('button', 'btn primary', u ? '저장' : '사냥터로 넣기'); go.type = 'submit';
    const acts = el('div', 'row'); acts.append(go);
    if (u) acts.append(btn('사냥터에서 빼기', 'danger', () => { if (confirm(nm(u) + '을(를) 뺄까요?\n거기 있던 봇은 다른 사냥터로 가요.')) act('hunt/map', { old: u.key }, nm(u) + ' 뺐어요').then((j) => { if (j) drawOne(); }); }));
    if (!u && hs.length && !hs.some((y) => d[y.id] != null)) acts.append(el('span', 'warn', '지금 사냥터에서 걸어서 이어지지 않는 맵이에요'));
    f.append(el('h3', '', u ? '사냥터 설정' : '아직 사냥터가 아니에요'), line, acts);
    f.addEventListener('submit', (ev) => { ev.preventDefault(); const e = f.elements;
      act('hunt/map', { old: u ? u.key : undefined, map: { id: sel, key: e.key.value.trim(), lo: Number(e.lo.value), hi: Number(e.hi.value), max: Number(e.max.value), cc: Number(e.cc.value), wait: Number(e.wait.value), next: e.next.value, memo: e.memo.value.trim(), off: e.off.checked } }, (j) => (u ? '저장했어요' : '넣었어요') + ' · 사냥터 ' + j.maps.length + '곳').then((j) => { if (j) drawOne(); }); });
    return f;
  }

  function draw() { const v = V.view(); if (!v) return; drawNow(v); if (ui.tab === 'map') { load(); if (D) { drawFind(); if (!$('map-one').contains(document.activeElement) && !$('map-one').dataset.on) { $('map-one').dataset.on = '1'; drawOne(); } } } }
  window.drawMap = draw;
  ['map-q', 'map-lo', 'map-hi'].forEach((id) => $(id).addEventListener('input', drawFind));
  ['map-area', 'map-only', 'map-sort'].forEach((id) => $(id).addEventListener('change', drawFind));
  $('hunt-toggle').addEventListener('click', () => { const on = !H().on; if (confirm(on ? '서버가 봇들의 사냥터를 정하게 켤까요?' : '사냥터를 끌까요?\n봇들은 디유가 고른 맵으로 돌아가요.')) act('hunt/set', { on }, on ? '사냥터 켬' : '사냥터 끔'); });
  $('hunt-save').addEventListener('click', () => act('hunt/set', { cars: $('hunt-cars').value, chs: Number($('hunt-chs').value) || 40, own: $('hunt-own').value }, '저장했어요'));
  draw();
})();
