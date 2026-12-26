// MAP 탭 (형 2026-12-18 "서버가 맵을 정하게 하고, 그걸 제가 관리할 수 있게 맵 탭을"): 내 사냥터(레벨 구간 묶음) · 맵 찾기 · 봇마다 정하기, 누르면 오른쪽에 지도와 설정.
// 형 12-18 "미니맵도 너무 크고, 구간별로 모아야지 쭉 나열하면 어떡해": 구간은 index.html의 bands(), 봇도 없고 그 레벨 봇도 없는 구간은 접어 둬요.
// 맵 자료: /data/maps.json(이름 · 길 · 몹), /data/geo.json(모양, 맵을 누를 때 한 번). 만드는 법은 tools/build-maps.js. 도우미($ · el · grid · act)는 ui.js, 봇 상태 · 구간은 main.js 것.
// 2026-12-19: 내 사냥터를 표로도 보고, 모든 표는 제목을 눌러 정렬해요.
(() => {
  let D = null, G = null, rows = [], sel = null, loading = false, lv = 0, last = { lo: 10, hi: 15 };   // last: 마지막에 넣은 구간 (다음 맵의 기본값)
  const open = {}, LV = [[0, 999, '전부'], [1, 5], [6, 10], [11, 15], [16, 20], [21, 25], [26, 30], [31, 999, '31~']];   // 몹 평균 레벨 칸
  const MOB = ['#6EA0FF', '#E3A33B', '#3FB950', '#F0883E', '#A371F7', '#46BFAE', '#F778BA', '#C9A36B', '#8B95A5'];
  const n0 = num;
  const mobName = (id) => { const m = D.mobs[id]; return m ? (m.ko ? m.ko + ' ' : '') + m.n : '몹 ' + id; };
  const short = (id) => { const m = D.mobs[id]; return m ? m.ko || m.n : '몹 ' + id; };
  const H = () => { const v = V.view(); return (v && v.raw.hunt) || { maps: [], crowd: {}, people: {}, full: {}, cars: [], own: [], ownp: [] }; };
  const nm = (m) => m.name;   // 형 12-18: 번호(15-1) 말고 맵 이름으로, 이름은 영문명. memo는 설정 칸과 찾기에만
  const perfOf = (id) => (H().perf || {})[id] || {};   // 최근 7일 실제 기록 { min, exph, mesoh, crowd }
  const hours = (m) => (m >= 60 ? Math.floor(m / 60) + '시간 ' : '') + m % 60 + '분';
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
      $('map-lv').replaceChildren(...LV.map(([a, b, t], i) => { const c = el('button', 'chip', t || a + '~' + b); c.type = 'button'; c.setAttribute('aria-pressed', String(i === lv)); c.addEventListener('click', () => { lv = i; [...$('map-lv').children].forEach((x, j) => x.setAttribute('aria-pressed', String(j === i))); drawFind(); }); return c; }));
      $('map-area').replaceChildren(new Option('섬 빼고 전부', ''), ...areas.map((a) => new Option(a, a)));
      draw();
      return fetch('/data/geo.json').then((r) => r.json()).catch(() => ({})).then((g) => { G = g; draw(); if (sel) drawOne(); });
    }).catch((e) => { loading = false; $('map-count').textContent = '맵 자료를 못 읽었어요 (' + e.message + ')'; });
  }
  const steps = (a) => { const d = { [a]: 0 }, q = [a]; for (let i = 0; i < q.length; i++) for (const y of (D.maps[q[i]] || { to: [] }).to) if (d[y] == null) { d[y] = d[q[i]] + 1; q.push(y); } return d; };

  const ptOf = (m) => Math.min(m.pt || (m.max >= 3 ? 3 : 2), m.max);   // hunt.js capOf와 같음
  /* ---- 지금 사냥터 ---- */
  function drawNow(v) {
    const h = H(), fresh = v.raw.cars.filter((c) => c.hunt && c.seen_at && v.now - new Date(c.seen_at).getTime() < 120000);
    $('hunt-toggle').textContent = h.on ? '사냥터 끄기' : '사냥터 켜기'; $('hunt-toggle').classList.toggle('danger', !!h.on);
    $('party-toggle').textContent = h.party ? '파티 끄기' : '파티 켜기'; $('party-toggle').classList.toggle('danger', !!h.party);
    const put = (id, val) => { if (document.activeElement !== $(id)) $(id).value = val; };
    put('hunt-cars', h.cars.join(', ')); put('hunt-chs', h.chs); put('hunt-own', h.own.join(', '));
    const todo = h.ownp.filter((x) => !x.made);
    $('hunt-line').textContent = h.on ? '서버가 맵을 정함' + (h.cars.length ? ' (' + h.cars.join(', ') + '만)' : '') + (todo.length ? ' · TRACK 프로필 만드는 중 ' + (h.ownp.length - todo.length) + '/' + h.ownp.length : '') : '꺼짐 (디유가 고른 곳으로 가요)';
    $('hunt-line').title = todo.length ? 'TRACK마다 자기 설정 프로필이 있어야 맵을 따로 정할 수 있어요. 아직 없는 것: ' + todo.map((x) => x.name).join(', ') : '';
    $('map-n').textContent = h.maps.length;
    if (ui.sub.map === 'bots') return drawBots(v, h);
    const asTable = localStorage.getItem('vcw-map-view') === 'table';
    $('map-view').replaceChildren(...[['카드', false], ['표', true]].map(([t, x]) => chip(t, null, () => { localStorage.setItem('vcw-map-view', x ? 'table' : 'card'); drawNow(V.view()); }, asTable === x)));
    $('hunt-rows').hidden = asTable; $('hunt-table').hidden = !asTable; if (asTable) return drawTable(v, h, fresh);
    const lvs = v.raw.cars.filter((c) => c.stage === 'field' && botFresh(c, v.now) && !preJob(c)).map((c) => c.level);
    const use = h.maps.filter((m) => !m.off), rest = h.maps.filter((m) => m.off), groups = bands(use); if (rest.length) groups.push({ name: '쉬는 사냥터', lo: 0, hi: 0, maps: rest, color: '#56657C', rest: true });
    $('hunt-rows').replaceChildren(...(h.maps.length ? groups.map((g) => {
      const bots = fresh.filter((c) => g.maps.some((m) => m.key === c.hunt.key)), there = bots.filter((c) => g.maps.some((m) => m.key === c.hunt.key && m.id === c.map)).length;
      const d = el('details', 'band'), s = el('summary'), box = el('div', 'hcards'); d.style.setProperty('--k', g.color);
      d.open = open[g.name] ?? (bots.length > 0 || lvs.some((x) => x >= g.lo && x <= g.hi) || g.maps.some((m) => m.id === sel));
      const nums = el('span', 'nums'); nums.append(...(bots.length ? botNums(there, bots.length - there, 0) : []));
      s.append(el('b', '', g.name), el('span', '', (g.rest ? '' : '레벨 · ') + '맵 ' + g.maps.length + '곳'), nums, el('span', 'names', g.maps.map(nm).join(' · ')));
      s.addEventListener('click', () => { open[g.name] = !d.open; });
      box.append(...[...g.maps].sort((a, b) => (perfOf(b.id).exph || 0) - (perfOf(a.id).exph || 0)).map((m) => card(m, g, h, v, bots))); d.append(s, box); return d;   // 경험치를 많이 번 맵부터
    }) : [el('div', 'empty', '사냥터가 없어요. 위의 「맵 찾기 · 넣기」에서 골라 넣어 주세요')]));
  }
  function drawTable(v, h, fresh) {   // 내 사냥터를 한 표로: 번 경험치 · 혼잡도 순서로 바로 견줘요
    const bots = (m) => fresh.filter((c) => c.hunt.key === m.key), rest = (m) => (h.full[m.key] != null ? Math.ceil((h.full[m.key] + 30 * 60000 - v.now) / 60000) : 0), top = Math.max(1, ...h.maps.map((m) => perfOf(m.id).exph || 0)), crowd = (m) => (perfOf(m.id).crowd ? perfOf(m.id).crowd.avg : null), name = (m) => ((D && D.maps[m.id]) || { m: [] }).m.slice(0, 2).map(([k, x]) => short(k) + ' ' + x).join(', ');
    grid($('hunt-table'), { id: 'hunt', key: (m) => m.key, rows: h.maps, sort: ['exph', -1], empty: '사냥터가 없어요', onRow: (m) => pick(m.id), cls: (m) => (sel === m.id ? 'on' : m.off ? 'dim' : ''), cols: [
      { k: 'name', t: '맵', get: nm, cell: (m) => [el('b', '', nm(m)), m.off ? el('span', 'flag', '쉼') : rest(m) > 0 ? el('span', 'flag', '꽉 참, ' + rest(m) + '분 쉼') : null, el('small', 'muted', name(m))], c: 'two' },
      { k: 'lv', t: '레벨', get: (m) => m.lo * 1000 + m.hi, cell: (m) => m.lo + '~' + m.hi, hint: '입장 레벨' },
      { k: 'bots', t: '봇', get: (m) => bots(m).length, d: -1, cell: (m) => { const b = bots(m), on = b.filter((c) => c.map === m.id).length, s = el('span', 'nums'); s.append(...botNums(on, b.length - on, 0)); return s; } },
      { k: 'exph', t: '경험치/시간', get: (m) => perfOf(m.id).exph || null, d: -1, cell: (m) => { const p = perfOf(m.id); return p.exph ? meter(p.exph / top, n0(p.exph), p.min < 30 ? '#56657C' : '') : el('span', 'muted', '기록 없음'); }, hint: '우리 봇이 한 시간에 번 양 (최근 7일)' },
      { k: 'meso', t: '메소/시간', get: (m) => perfOf(m.id).mesoh || null, d: -1, n: 1, cell: (m) => (perfOf(m.id).mesoh ? n0(perfOf(m.id).mesoh) : '') },
      { k: 'crowd', t: '혼잡도', get: crowd, cell: (m) => (crowd(m) == null ? el('span', 'muted', '아직 모름') : [crowdTag(crowd(m)), el('span', 'sub', ' ' + crowd(m).toFixed(1) + '명')]), hint: '같은 채널에서 본 다른 사람 평균' },
      { k: 'max', t: '최대 인원', get: (m) => m.max, n: 1, d: -1 }, { k: 'pt', t: '파티', get: ptOf, n: 1, d: -1, cell: (m) => (ptOf(m) > 1 ? ptOf(m) + '인' : '안 함') }, { k: 'min', t: '기록', get: (m) => perfOf(m.id).min || null, d: -1, n: 1, cell: (m) => (perfOf(m.id).min ? hours(perfOf(m.id).min) : '') }] });
  }
  function card(m, g, h, v, bots) {
    const cr = h.crowd[m.key], full = h.full[m.key] != null ? Math.ceil((h.full[m.key] + 30 * 60000 - v.now) / 60000) : 0, d = D && D.maps[m.id], own = m.lo + '~' + m.hi;
    const c = el('div', 'hcard' + (sel === m.id ? ' on' : '') + (m.off ? ' off' : '')), t = el('div'), n = el('div', 'nm');
    n.append(el('b', '', nm(m)), ...(own !== g.name ? [el('span', '', own)] : []), ...(!m.off && full > 0 ? [el('span', '', '꽉 참, ' + full + '분 쉼')] : []));
    const p = perfOf(m.id), line = el('small'); if (p.exph && p.min >= 10) line.append(el('b', '', n0(p.exph)), ' 경험치/시간'); else line.append('아직 기록 없음'); if (p.crowd) line.append(' · ', crowdTag(p.crowd.avg));
    t.append(n, line, el('small', '', d ? d.m.slice(0, 2).map(([k, x]) => short(k) + ' ' + x).join(' · ') + (d.m.length > 2 ? ' 외' : '') : ''));
    c.title = nm(m) + (m.memo ? ' (' + m.memo + ')' : '') + '\n' + own + '레벨, 한 채널에 최대 ' + m.max + '명' + (p.min ? '\n기록 ' + hours(p.min) : '') + (cr && cr.chs.length ? '\n채널마다 최근 다른 사람: ' + cr.chs.map((x) => 'ch' + x.ch + ' ' + x.sx + '명' + (x.over ? '(넘침)' : '')).join(', ') : '');
    c.append(thumb(m.id, d), t);
    const mine = bots.filter((b) => b.hunt.key === m.key);
    if (mine.length) { const box = el('div', 'hbots'), team = new Map(), many = (b) => b.hunt.p && mine.filter((y) => y.hunt.p === b.hunt.p).length > 1;   // 같은 파티는 테두리로 묶어요
      [...mine].sort((p, q) => many(q) - many(p) || String(p.hunt.p).localeCompare(String(q.hunt.p))).forEach((b) => { const on = b.map === m.id, x = el('span', 'st ' + (on ? 'go' : 'way'), (on ? '' : '→ ') + (b.label || b.name)); x.title = b.level + '레벨 · ' + (on ? 'ch' + b.ch + (b.sx ? ' · 다른 사람 ' + b.sx + '명' : '') : '가는 중, 지금 ' + at(b.map)) + (b.hunt_why ? ' · ' + b.hunt_why : ''); if (!many(b)) return box.append(x); if (!team.has(b.hunt.p)) { const g = el('span', 'team'); g.title = '파티'; team.set(b.hunt.p, g); box.append(g); } team.get(b.hunt.p).append(x); }); c.append(box); }
    c.tabIndex = 0; c.setAttribute('role', 'button'); c.setAttribute('aria-label', nm(m) + ' 자세히'); c.addEventListener('click', () => pick(m.id)); c.addEventListener('keydown', (e) => { if (e.key === 'Enter') pick(m.id); });
    return c;
  }
  const thumbs = new Map();   // 카드 그림은 한 번만 그려서 다시 써요
  function thumb(id, d) { if (!d || !G || !G[id]) return el('div', 'nomap', G ? '그림 없음' : ''); if (!thumbs.has(id)) thumbs.set(id, shape(id, d, colors(id), true)); return thumbs.get(id); }
  function mobs(d, n) { const box = el('div', 'mobs'); d.m.slice(0, n).forEach(([mob, c], i) => { const s = el('span'), dot = el('i', 'mobdot'); dot.style.background = MOB[Math.min(i, MOB.length - 1)]; s.append(dot, short(mob) + ' ' + c); box.append(s); }); if (d.m.length > n) box.append(el('span', 'muted', '외 ' + (d.m.length - n) + '종')); return box; }

  // 맵 고르는 칸: 구간별로 묶어서, 이 레벨이 들어가는 구간이 먼저
  function options(s, first, maps, level) {
    const gs = bands(maps), fit = (g) => level != null && g.maps.some((m) => level >= m.lo && level <= m.hi);
    s.append(new Option(first, ''), ...[...gs.filter(fit), ...gs.filter((g) => !fit(g))].map((g) => { const o = el('optgroup'); o.label = g.name + '레벨' + (fit(g) ? ' (지금 레벨)' : ''); o.append(...g.maps.map((m) => new Option(nm(m) + (m.lo + '~' + m.hi !== g.name ? ' (' + m.lo + '~' + m.hi + ')' : ''), m.key))); return o; }));
  }
  // 봇마다: 어디 있고, 서버가 어디로 보내는지, 형이 직접 정하기 (hunt/pin은 TRACK마다). 전직 전 봇은 디유가 키우니 안 보여요
  function drawBots(v, h) {
    if ($('hunt-bots').contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;   // 고르는 중이면 안 건드려요
    const live = v.raw.cars.filter((c) => /^\d+-\d+-/.test(c.label || '') && c.stage === 'field' && botFresh(c, v.now)), on = live.filter((c) => c.hunt || !preJob(c)), tr2 = (c) => c.label.split('-').slice(0, 2).join('-'), pin = (c) => (h.pin || {})[tr2(c)] || '';
    $('bots-line').textContent = '「서버가 고름」이 기본이에요. 맵을 고르면 그 TRACK은 늘 그 맵으로 가요.' + (live.length > on.length ? ' 암허스트에 있는 ' + (live.length - on.length) + '개는 디유가 키우는 중이라 안 보여요.' : '');
    grid($('hunt-bots'), { id: 'bots', key: (c) => c.name, rows: on, sort: ['name', 1], empty: halted(v) ? '멈춰 있어서 켜진 봇이 없어요' : '맵을 정할 봇이 아직 없어요', cols: [
      { k: 'name', t: '봇', get: (c) => c.label, cell: (c) => link(c) }, { k: 'lv', t: '레벨', get: (c) => c.level ?? null, n: 1, d: -1 },
      { k: 'now', t: '지금', get: (c) => botPlace(v, c)[0].replace('→ ', ''), cell: (c) => { const [x, k] = botPlace(v, c), w = el('span', k, (c.hunt ? '' : '기다림 · ') + x); w.title = c.hunt_why || ''; return w; } }, { k: 'ch', t: '채널', get: (c) => c.ch ?? null, n: 1 }, { k: 'sx', t: '다른 사람', get: (c) => c.sx ?? null, n: 1, d: -1 },
      { k: 'pin', t: '맵 정하기', get: (c) => { const m = h.maps.find((x) => x.key === pin(c)); return m ? nm(m) : null; }, cell: (c) => { const t = tr2(c), s = el('select', 'input sm'); s.setAttribute('aria-label', c.label + ' 맵'); options(s, '서버가 고름', h.maps.filter((m) => !m.off), c.level); s.value = pin(c); s.addEventListener('change', () => { const k = s.value, x = s.selectedOptions[0].text; s.blur(); act('hunt/pin', { car: t, key: k }, t + (k ? ' → ' + x : ': 서버가 고름')); }); return s; } }] });
  }

  /* ---- 맵 찾기 ---- */
  function drawFind() {
    if (!D) return;
    const h = H(), use = new Map(h.maps.map((m) => [m.id, m])), q = $('map-q').value.trim().toLowerCase(), a = $('map-area').value, [lo, hi] = LV[lv];
    const list = rows.filter((r) => (a ? r.a === a : r.a !== '메이플 아일랜드') && Math.round(r.avg) >= lo && Math.round(r.avg) <= hi && (!q || r.find.includes(q) || ((use.get(r.id) || {}).memo || '').toLowerCase().includes(q) || ((use.get(r.id) || {}).key || '').includes(q)));
    $('map-count').textContent = list.length + '곳';
    grid($('map-rows'), { id: 'maps', key: (r) => r.id, rows: list, sort: ['lv', 1], page: 60, empty: '조건에 맞는 맵이 없어요', onRow: (r) => pick(r.id), cls: (r) => (sel === r.id ? 'on' : ''), cols: [
      { k: 'n', t: '맵', get: (r) => r.n, cell: (r) => { const u = use.get(r.id); return [el('b', u ? 'good' : '', r.n), u ? el('span', 'flag', u.lo + '~' + u.hi + (u.off ? ' 쉼' : '')) : null, el('small', 'muted', r.a)]; }, c: 'two' },
      { k: 'mob', t: '몹', get: (r) => short(r.m[0][0]), cell: (r) => r.m.slice(0, 3).map(([m, c]) => short(m) + ' ' + c).join(', ') + (r.m.length > 3 ? ' 외 ' + (r.m.length - 3) : ''), c: 'wrap' },
      { k: 'lv', t: '몹 레벨', get: (r) => r.avg, cell: (r) => (r.lo === r.hi ? String(r.lo) : r.lo + '~' + r.hi), hint: '평균 레벨 순서' }, { k: 'cnt', t: '마릿수', get: (r) => r.cnt, n: 1, d: -1 },
      { k: 'exp', t: '경험치', get: (r) => r.exp, n: 1, d: -1, cell: (r) => n0(r.exp), hint: '맵의 몹을 한 번씩 다 잡았을 때' }, { k: 'meso', t: '메소', get: (r) => r.meso, n: 1, d: -1, cell: (r) => n0(r.meso), hint: '맵의 몹을 한 번씩 다 잡았을 때' },
      { k: 'ppl', t: '다른 사람', get: (r) => (h.people[r.id] ? h.people[r.id].avg : null), n: 1, cell: (r) => (h.people[r.id] ? h.people[r.id].avg.toFixed(1) + '명' : ''), hint: '우리 봇이 최근 30분에 지나가며 본 채널 평균' }] });
  }

  /* ---- 맵 정보 ---- */
  function shape(id, m, color, mini) {
    const g = G && G[id];
    if (!g) return el('div', 'empty', G ? '이 맵은 모양 자료가 없어요' : '지도를 읽는 중이에요');
    const xs = g.f.flatMap((f) => f.filter((_, i) => i % 2 === 0)), ys = g.f.flatMap((f) => f.filter((_, i) => i % 2)).concat(g.r.map((r) => r[1]), g.s.map((s) => s[2]));
    const x0 = Math.min(...xs) - 40, x1 = Math.max(...xs) + 40, w = x1 - x0, hr = Math.max(...ys) - Math.min(...ys), u = mini ? Math.max(w / 150, hr / 90) : Math.max(w / Math.min(396, window.innerWidth - 80), hr / 150);   // u = 화면 1픽셀쯤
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
  function pick(id) {
    sel = id; $('map-cols').classList.toggle('sel', id != null); draw(); drawOne();
    if (id != null && window.innerWidth <= 1100) $('map-one').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const colors = (id) => new Map(D.maps[id].m.map(([mob], i) => [mob, MOB[Math.min(i, MOB.length - 1)]]));
  function drawOne() {
    const box = $('map-one'), m = D && D.maps[sel];
    if (!m || !m.m) return box.replaceChildren();
    const h = H(), u = h.maps.find((x) => x.id === sel) || null, color = colors(sel), r = rows.find((x) => x.id === sel), d = steps(sel), p = h.people[sel];
    const head = el('div', 'head'), ti = el('div'); ti.append(el('h2', '', m.n), el('span', 'sub', m.a + (u && u.memo ? ' · ' + u.memo : '') + ' · 맵 번호 ' + sel)); const side = el('div', 'row'), x = btn('닫기', '', () => pick(null)); side.append(u ? el('span', 'st' + (u.off ? '' : ' go'), u.lo + '~' + u.hi + (u.off ? ' · 쉼' : '')) : el('span', 'st', '사냥터 아님'), x); head.append(ti, side);
    const sh = el('div', ''); sh.id = 'map-shape'; sh.append(shape(sel, m, color));
    const legend = mobs(m, 9);
    const facts = el('div', 'facts'), pf = perfOf(sel), avg = pf.crowd ? pf.crowd.avg : p ? p.avg : null;
    [['우리 봇 경험치/시간', pf.exph ? n0(pf.exph) : '기록 없음', '우리 봇이 이 맵에서 한 시간에 번 경험치 (최근 7일)' + (pf.min ? ', 기록 ' + hours(pf.min) : '')], ['메소/시간', pf.mesoh ? n0(pf.mesoh) : '-', '우리 봇이 이 맵에서 한 시간에 번 메소 (최근 7일)'], ['혼잡도', crowdTag(avg), '같은 채널에서 본 다른 사람 평균'],
      ['몹', r.cnt + '마리', '맵에 나오는 몹 수'], ['한 바퀴 경험치', n0(r.exp), '맵의 몹을 한 번씩 다 잡았을 때'], ['한 바퀴 메소', n0(r.meso), '맵의 몹을 한 번씩 다 잡았을 때']].forEach(([a, b, t]) => { const f = el('div'), x = el('b'); x.append(b); f.title = t; f.append(el('span', '', a), x); facts.append(f); });
    const t = el('table'), th = el('thead'), tb = el('tbody');
    th.append(tr(['몹', '수', '레벨', 'HP', '경험치', '공격', '메소', '많이 주는 것'].map((x) => el('th', '', x))));
    m.m.forEach(([mob, c]) => { const x = D.mobs[mob], dot = el('i', 'mobdot'); dot.style.background = color.get(mob);
      tb.append(tr(x ? [td([dot, short(mob)]), td(String(c)), td(String(x.lv)), td(n0(x.hp)), td(n0(x.exp)), td(String(x.atk)), td(x.meso[2] ? x.meso[1] + '~' + x.meso[2] : '-'), td(x.d.slice(0, 3).map(([n, q]) => n + ' ' + q + '%').join(', ') || '-', 'wrap')] : [td([dot, short(mob)]), td(String(c)), ...Array(6).fill(0).map(() => td('-'))])); });
    t.append(th, tb); const tw = el('div', 'tablewrap'); tw.append(t);
    const ways = el('div', 'chips'); m.to.forEach((id) => { const x = D.maps[id]; if (!x) return; const b = el('button', 'chip', at(id) + (x.t ? ' (마을)' : '')); b.type = 'button'; b.disabled = !x.m; if (x.m) b.addEventListener('click', () => pick(id)); ways.append(b); });
    const near = h.maps.filter((x) => x.id !== sel && d[x.id] != null).sort((a, b) => d[a.id] - d[b.id]).slice(0, 4).map((x) => nm(x) + ' ' + d[x.id] + '칸');
    box.replaceChildren(head, legend, sh, ...(G && G[sel] && G[sel].old ? [el('p', 'sub', '옛 버전 그림이에요. 몹 자리 점은 지금과 조금 다를 수 있어요 (위의 몹 수는 최신이에요)')] : []), facts, form(u, m, d), more('몹 자세히', tw), more('이어진 맵 · 가까운 사냥터', ways, el('p', 'sub', near.length ? '가까운 사냥터: ' + near.join(', ') : '지금 사냥터에서 걸어서 이어지지 않아요')));
  }
  const opened = new Set();
  function more(title, ...kids) { const d = el('details'), s = el('summary', 'sub', title); s.style.cursor = 'pointer'; d.open = opened.has(title); s.addEventListener('click', () => { if (d.open) opened.delete(title); else opened.add(title); }); d.append(s, ...kids); return d; }

  /* ---- 넣기 · 고치기 ---- */
  // 번호: 같은 구간에서 많이 쓴 앞자리를 이어서 (15-…, 2-…, 3-…)
  function nextKey(lo, hi) {
    const hs = H().maps, g = bands([...hs, { key: '', lo, hi }]).find((x) => x.rs.has(lo + '~' + hi)), n = {}; g.maps.forEach((m) => { if (m.key) { const a = m.key.split('-')[0]; n[a] = (n[a] || 0) + 1; } });
    const pre = Object.keys(n).sort((a, b) => n[b] - n[a])[0] || String(hi), ks = new Set(hs.map((m) => m.key)); let i = 1; while (ks.has(pre + '-' + i)) i++; return pre + '-' + i;
  }
  function form(u, m, d) {
    const f = el('form', 'mapform'), hs = H().maps, x = u || { key: nextKey(last.lo, last.hi), lo: last.lo, hi: last.hi, max: 2, cc: 2 };
    const field = (label, node, hint) => { const l = el('label'); l.append(el('span', '', label), node); if (hint) l.title = hint; return l; };
    const num = (k, v, a, b) => { const i = el('input', 'input'); i.type = 'number'; i.name = k; i.value = v; i.min = a; i.max = b; i.required = true; return i; };
    const pt = el('select', 'input'); pt.name = 'pt'; [['0', '맵 크기대로'], ['1', '안 함'], ['2', '2인'], ['3', '3인'], ['4', '4인'], ['5', '5인'], ['6', '6인']].forEach(([v2, t]) => { const o = el('option', '', t); o.value = v2; pt.append(o); }); pt.value = String(x.pt || 0);
    const key = el('input', 'input'); key.name = 'key'; key.value = x.key; key.maxLength = 12; key.required = true;
    const memo = el('input', 'input'); memo.name = 'memo'; memo.value = x.memo || ''; memo.maxLength = 40; memo.placeholder = '안 적어도 돼요';
    const range = el('span', 'row'), lo = num('lo', x.lo, 1, 200), hi = num('hi', x.hi, 1, 200); let typed = !!u; key.addEventListener('input', () => { typed = true; });
    const quick = [...new Map(bands(hs).map((g) => [g.name, [g.lo, g.hi]]))].map(([r, [a, b]]) => { const c = el('button', 'chip', r); c.type = 'button'; c.addEventListener('click', () => { lo.value = a; hi.value = b; mark(); }); return c; });
    const mark = () => { quick.forEach((c) => c.setAttribute('aria-pressed', String(c.textContent === lo.value + '~' + hi.value))); if (!typed) key.value = nextKey(Number(lo.value) || 1, Number(hi.value) || 1); };
    [lo, hi].forEach((i) => i.addEventListener('input', mark)); const pair = el('span'); pair.style.whiteSpace = 'nowrap'; pair.append(lo, ' ~ ', hi); range.append(...quick, pair);
    const next = el('select', 'input'); next.name = 'next'; options(next, '가까운 곳', hs.filter((y) => y.id !== sel), x.lo); next.value = x.next || '';
    const off = el('input'); off.type = 'checkbox'; off.name = 'off'; off.checked = !!x.off;
    const line = el('div', 'fields');
    const lvf = el('div', 'wide'); lvf.append(el('span', 'sub', '입장 레벨 (이 레벨의 봇만 보내요)'), range); mark();
    line.append(lvf, field('최대 인원', num('max', x.max, 1, 20)), field('파티 인원', pt, '우리 봇끼리 몇 명까지 파티를 할지'), field('기다림 (분)', num('wait', x.wait || 2, 1, 60)), field('CC 횟수', num('cc', x.cc, 0, 10)), field('그래도 차면 갈 맵', next), field('메모', memo), field('번호', key, '서버가 맵을 구별하는 짧은 이름'));
    next.parentNode.className = memo.parentNode.className = 'memo';   // CC 횟수 옆 두 칸
    const explain = el('p', 'tip'); explain.style.margin = '0'; explain.textContent = '한 채널에 최대 인원(우리 봇 포함)을 넘으면 기다렸다가 채널을 옮겨요(CC). 횟수를 다 써도 넘치면 다른 맵으로 가요.';
    const go = el('button', 'btn primary', u ? '저장' : '사냥터로 넣기'); go.type = 'submit';
    const acts = el('div', 'row'), rest = el('label', 'sub'); rest.style.cssText = 'flex-direction:row;align-items:center;margin:0'; rest.append(off, '잠깐 쉬게'); acts.append(go);
    if (u) acts.append(btn('사냥터에서 빼기', 'danger', () => { if (confirm('사냥터에서 뺄까요?\n' + nm(u) + '\n거기 있던 봇은 다른 사냥터로 가요.')) act('hunt/map', { old: u.key }, '뺐어요: ' + nm(u)).then((j) => { if (j) drawOne(); }); }));
    acts.append(rest);
    if (!u && hs.length && !hs.some((y) => d[y.id] != null)) acts.append(el('span', 'warn', '지금 사냥터에서 걸어서 이어지지 않는 맵이에요'));
    f.append(el('h3', '', u ? '사냥터 설정' : '아직 사냥터가 아니에요'), line, explain, acts);
    f.addEventListener('submit', (ev) => { ev.preventDefault(); const e = f.elements;
      last = { lo: Number(e.lo.value), hi: Number(e.hi.value) };
      act('hunt/map', { old: u ? u.key : undefined, map: { id: sel, key: e.key.value.trim(), lo: Number(e.lo.value), hi: Number(e.hi.value), max: Number(e.max.value), pt: Number(e.pt.value), cc: Number(e.cc.value), wait: Number(e.wait.value), next: e.next.value, memo: e.memo.value.trim(), off: e.off.checked } }, (j) => (u ? '저장했어요' : '넣었어요') + ' · 사냥터 ' + j.maps.length + '곳').then((j) => { if (j) drawOne(); }); });
    return f;
  }

  function draw() { const v = V.view(); if (!v || ui.tab !== 'map') return; load(); if (ui.sub.map === 'find') drawFind(); else drawNow(v); }
  window.drawMap = draw;
  // 제안 탭에서: 이 맵을 열고, 아직 사냥터가 아니면 그 구간을 기본값으로
  window.openMap = (id, range) => { const r = /^(\d+)~(\d+)$/.exec(range || ''); if (r) last = { lo: +r[1], hi: +r[2] }; sel = id; $('map-cols').classList.add('sel'); go('map/now'); if (D) pick(id); };
  window.findMaps = (q) => rows.filter((r) => r.n.toLowerCase().includes(q)).slice(0, 20);   // 찾기 창에서 (맵 자료를 읽은 뒤에만)
  $('map-q').addEventListener('input', drawFind);
  $('map-area').addEventListener('change', drawFind);
  $('hunt-toggle').addEventListener('click', () => { const on = !H().on; if (confirm(on ? '서버가 봇들의 사냥터를 정하게 켤까요?' : '사냥터를 끌까요?\n봇들은 디유가 고른 맵으로 돌아가요.')) act('hunt/set', { on }, on ? '사냥터 켬' : '사냥터 끔'); });
  $('party-toggle').addEventListener('click', () => { const party = !H().party; if (confirm(party ? '우리 봇끼리 파티를 하게 할까요?' : '파티를 끌까요?\n봇들은 다시 하나씩 흩어져요. 이미 맺은 파티는 게임 안에 남아 있을 수 있어요.')) act('hunt/set', { party }, party ? '파티 켬' : '파티 끔'); });
  $('hunt-save').addEventListener('click', () => act('hunt/set', { cars: $('hunt-cars').value, chs: Number($('hunt-chs').value) || 40, own: $('hunt-own').value }, '저장했어요'));
})();
