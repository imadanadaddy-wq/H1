// 통계: 하루 통계 · 이동과 사냥 시간 · 제안 (형 2026-12-18 "제안 탭을 만들어서 늘 생각하고, 효율 · 사람이 많은 정도 · 15레벨이 누가 제일 빨랐는지, 그날그날 하루의 통계"). 빼기 · 넣기는 형이 눌러야만.
// 계산은 서버(stats.js), 여기서는 GET /api/report/<날짜>를 받아 그리기만. 날짜별 막대는 지난 날짜를 하나씩 더 받아서 그려요.
(() => {
  let R = null, day = '', at = 0, busy = false, kind = '', trend = {};   // trend: 날짜 → 그날 합계
  const n0 = num;
  const big = (x) => (x >= 1e8 ? (x / 1e8).toFixed(1) + '억' : x >= 1e4 ? (x / 1e4).toFixed(x >= 1e6 ? 0 : 1) + '만' : n0(x));
  const hm = (x) => { const m = Math.round(x); return (m >= 60 ? Math.floor(m / 60) + '시간 ' : '') + m % 60 + '분'; };
  const car = (lab) => { const v = V.view(), c = v && v.cars.find((x) => x.label === lab); return c ? link(c) : el('b', '', lab); };
  const dayName = (d, today = R.today) => (d === today ? '오늘' : Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일');
  const KIND = { look: ['확인', '#F05252'], need: ['캐릭터', '#E3A33B'], drop: ['빼기', '#F0883E'], crowd: ['혼잡', '#E3A33B'], die: ['죽음', '#F05252'], add: ['넣기', '#3FB950'] };

  const get = async (d) => { const r = await fetch('/api/report/' + (d || 'today'), { cache: 'no-store', headers: A.token() ? { Authorization: 'Bearer ' + A.token() } : {} }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  const span = () => [...new Set([R.today, ...R.days])].slice(0, 7).reverse();   // 최근 7일, 옛날부터
  async function more() { for (const d of span()) if (d !== R.today && !trend[d]) { try { trend[d] = (await get(d)).total || {}; } catch { trend[d] = {}; } } draw(); }   // 지난 날짜는 안 바뀌니 한 번씩만
  async function load(force) {
    if (busy || (!force && R && Date.now() - at < 50000)) return; busy = true;
    const want = day;
    try {
      R = await get(want); at = Date.now(); trend[R.day] = R.total || {}; draw(); if (span().some((d) => d !== R.today && !trend[d])) more();
    } catch (e) { $('tip-line').textContent = $('rep-note').textContent = '통계를 못 읽었어요 (' + e.message + ')'; } finally { busy = false; if (want !== day) load(true); }
  }
  const done = (j) => { if (j) load(true); };

  function tip(t) {
    const r = el('div', 'tiprow'), [label, color] = KIND[t.kind] || ['알림', '#8B95A5'], k = el('span', 'k', label), mid = el('div'), acts = el('div', 'row'); k.style.setProperty('--k', color);
    mid.append(el('b', '', t.title), ...(t.range ? [el('span', '', t.range + '레벨' + (t.kind === 'drop' ? (t.real ? ' · 실제 기록' : ' · 예상') : t.kind === 'add' ? ' · 예상' : ''))] : []), el('p', '', t.why));
    if (t.kind === 'drop') acts.append(btn('맵 보기', '', () => openMap(t.map)), btn('빼기', 'danger', () => { if (confirm('사냥터에서 뺄까요?\n' + t.title + '\n거기 있던 봇은 다른 사냥터로 가요.')) act('hunt/map', { old: t.key }, '뺐어요: ' + t.title).then(done); }));
    else if (t.kind === 'add') acts.append(btn('지도 보고 넣기', '', () => openMap(t.map, t.range)));
    else if (t.map) acts.append(btn('설정 열기', '', () => openMap(t.map)));
    else if (t.tab) acts.append(btn(t.tab === 'map' ? 'MAP 탭' : 'RACER 탭', '', () => go(t.tab)));
    const hide = btn('숨기기', '', () => act('report/hide', { id: t.id }, '7일 동안 숨겨요').then(done)); hide.title = '7일 동안 안 보여요'; acts.append(hide);
    r.append(k, mid, acts); return r;
  }
  // 합계 칸마다 최근 7일 막대: 날짜를 누르면 그날로
  const COLS = [['경험치', 'exp', big], ['메소', 'meso', big], ['게임한 시간', 'min', (x) => hm(x || 0), '봇마다 게임한 시간을 모두 더한 것'], ['오른 레벨', 'ups', n0], ['15레벨 달성', 'to15', (x) => n0(x) + '개'], ['죽음', 'die', (x) => n0(x) + '번']];
  function spark(k, f) {
    const ds = span(), top = Math.max(1, ...ds.map((d) => (trend[d] || {})[k] || 0)), b = el('div', 'spark'); if (ds.length < 2) return null;
    ds.forEach((d) => { const x = (trend[d] || {})[k], c = el('button', d === R.day ? 'on' : ''), i = el('i'); c.type = 'button'; i.style.height = Math.max(2, Math.round((x || 0) / top * 34)) + 'px'; c.title = dayName(d) + ': ' + (trend[d] ? f(x) : '읽는 중'); c.setAttribute('aria-label', c.title); c.append(i); c.addEventListener('click', () => pickDay(d)); b.append(c); }); return b;
  }
  const pickDay = (d) => { day = d === R.today ? '' : d; load(true); };
  function draw() {
    const kinds = [...new Set(R.tips.map((t) => (KIND[t.kind] || ['알림'])[0]))]; if (!kinds.includes(kind)) kind = '';
    $('tip-line').textContent = R.tips.length ? '' : '지금은 제안할 것이 없어요'; $('tip-all').hidden = !R.hidden; $('tip-all').textContent = '숨긴 것 ' + R.hidden + '개 다시 보기';
    $('tip-chips').replaceChildren(...(kinds.length > 1 ? [chip('전체', R.tips.length, () => { kind = ''; draw(); }, !kind), ...kinds.map((k) => chip(k, R.tips.filter((t) => (KIND[t.kind] || ['알림'])[0] === k).length, () => { kind = kind === k ? '' : k; draw(); }, kind === k))] : []));
    $('tip-rows').replaceChildren(...R.tips.filter((t) => !kind || (KIND[t.kind] || ['알림'])[0] === kind).map(tip));
    $('rep-days').replaceChildren(...[...new Set([R.today, ...R.days])].slice(0, 10).map((d) => chip(dayName(d), null, () => pickDay(d), d === R.day)));
    const T = R.total, P = R.prev || {}, pd = R.days.find((d) => d < R.day);
    $('rep-total').replaceChildren(...(T ? COLS.map(([t, k, f, hint]) => tile(t, f(T[k]), pd ? Number(pd.slice(5, 7)) + '월 ' + Number(pd.slice(8)) + '일 ' + f(P[k]) : '', null, { title: hint, node: spark(k, f) })) : [el('p', 'sub', '이 날은 기록이 없어요')]));
    $('rep-note').textContent = T ? '캐릭터 ' + T.cars + '개가 게임했고, 그중 ' + hm(T.pre) + '은 암허스트(10레벨 전)예요. 작은 막대는 최근 7일, 작은 글씨는 그 전 기록이에요.' + (R.rec ? '' : ' 행동 기록이 꺼져 있어서 지금은 쌓이지 않아요 (PC 탭의 받기에서 켜요).') : '';
    const n = (k, t, hint) => ({ k, t, get: (m) => m[k] ?? null, n: 1, d: -1, cell: (m) => n0(m[k]), hint });

    // 맵 순위: 한 색 막대 (길이 = 경험치/시간), 짧은 기록은 흐리게
    const ms = R.maps.filter((m) => m.exph), top = Math.max(1, ...ms.map((m) => m.exph));
    grid($('rep-maps'), { id: 'repmap', key: (m) => m.id, rows: ms, sort: ['exph', -1], page: 20, empty: '이 날은 사냥 기록이 없어요', onRow: (m) => openMap(m.id), cols: [
      { k: 'name', t: '맵', get: (m) => m.name, cell: (m) => [el('b', '', m.name), el('small', 'muted', m.key ? m.lo + '~' + m.hi + '레벨' : '사냥터 아님')], c: 'two' },
      { k: 'exph', t: '경험치/시간', get: (m) => m.exph, d: -1, cell: (m) => meter(m.exph / top, n0(m.exph), m.min < 30 ? '#56657C' : '', Object.entries(m.bands).map(([b, [mi, e]]) => b + '레벨: ' + n0(e) + ' (' + hm(mi) + ')').join('\n')), hint: '10레벨 넘은 봇이 그 맵에서 한 시간에 번 경험치 (걷거나 멈춘 시간은 뺌)' },
      n('mesoh', '메소/시간'), { k: 'crowd', t: '혼잡도', get: (m) => (m.crowd ? m.crowd.avg : null), cell: (m) => crowdTag(m.crowd ? m.crowd.avg : null), hint: '같은 채널에서 본 다른 사람 평균' }, { k: 'min', t: '기록', get: (m) => m.min, d: -1, n: 1, cell: (m) => hm(m.min) }] });
    // 15레벨 최단 기록. 도중부터 기록된 캐릭터는 순위 없이 아래에
    const race = R.race.filter((x) => x.from === 1 || x.to15 != null).map((x) => ({ ...x, full: x.from === 1 ? x.min : null })), rank = new Map(race.filter((x) => x.full != null).sort((a, b) => a.full - b.full).map((x, i) => [x.lab, i + 1]));
    grid($('rep-race'), { id: 'race', key: (x) => x.lab, rows: race, sort: ['full', 1], page: 20, empty: '아직 15레벨에 닿은 캐릭터가 없어요', cols: [
      { k: 'rank', t: '순위', get: (x) => rank.get(x.lab) ?? null, cell: (x) => String(rank.get(x.lab) ?? '-') }, { k: 'lab', t: '캐릭터', get: (x) => x.lab, cell: (x) => [car(x.lab), x.full == null ? el('small', 'muted', x.from + '레벨부터 기록') : null], c: 'two' },
      { k: 'full', t: '1 → 15', get: (x) => x.full, n: 1, cell: (x) => (x.full != null ? el('b', '', hm(x.full)) : '-') }, { k: 'to15', t: '10 → 15', get: (x) => x.to15 ?? null, n: 1, cell: (x) => (x.to15 != null ? hm(x.to15) : '-') }, { k: 'day', t: '날짜', get: (x) => x.day, n: 1, d: -1, cell: (x) => Number(x.day.slice(5, 7)) + '/' + Number(x.day.slice(8)) }] });
    $('rep-next').textContent = R.next.length ? '지금 도전 중: ' + R.next.slice(0, 4).map((x) => x.lab + ' ' + x.lv + '레벨 ' + hm(x.min)).join(' · ') : '';
    grid($('rep-cars'), { id: 'repcar', key: (c) => c.lab, rows: R.cars, sort: ['exp', -1], page: 10, empty: '이 날은 기록이 없어요', cols: [
      { k: 'lab', t: '캐릭터', get: (c) => c.lab, cell: (c) => car(c.lab) }, { k: 'lv', t: '레벨', get: (c) => c.lv1, n: 1, d: -1, cell: (c) => (c.lv0 === c.lv1 ? String(c.lv1) : c.lv0 + ' → ' + c.lv1) }, n('exp', '경험치'), n('meso', '메소'), { k: 'min', t: '게임 시간', get: (c) => c.min, d: -1, n: 1, cell: (c) => hm(c.min) }] });
  }

  /* 이동 · 사냥 시간 (형 2026-12-19 "봇들이 이동 몇 분, 사냥 몇 분 했는지. 이동 = 시간 = 돈/경험치"). 넷으로 나누는 법은 stats.js의 clock */
  const PART = ['사냥', '이동', '상점 · NPC', '멈춤'], WHAT = ['몹이 있는 맵에서 경험치를 번 시간', '맵에서 맵으로 걷거나 채널을 바꾼 시간', '상점 · 창고 · NPC 대화 창이 열려 있던 시간', '경험치도 맵도 3분 넘게 그대로였던 시간'], BAND = ['1~9레벨', '10레벨', '11레벨부터'];
  const sum = (a) => a.reduce((x, y) => x + y, 0), plus = (a, b) => a.map((x, i) => x + (b ? b[i] : 0)), flat = (v) => v.reduce(plus, [0, 0, 0, 0]), long = (m) => (m >= 600 ? n0(m / 60) + '시간' : hm(m)), pct = (x, all) => (all ? Math.round((x / all) * 100) : 0) + '%';
  let W = null, wAt = 0, wBusy = false, wDay = '', wBand = -1;
  async function loadTime() {
    if (wBusy || (W && Date.now() - wAt < 50000)) { if (W) drawTime(); return; } wBusy = true;
    try { W = await get('time'); wAt = Date.now(); drawTime(); } catch (e) { $('tm-note').textContent = '시간 기록을 못 읽었어요 (' + e.message + ')'; } finally { wBusy = false; }
  }
  const strip = (v) => { const b = el('span', 'stk'), all = sum(v); v.forEach((x, i) => { if (!(x > 0)) return; const s = el('i', 'p' + i); s.style.flexGrow = x / all; b.append(s); }); b.title = PART.map((p, i) => p + ' ' + hm(v[i]) + ' (' + pct(v[i], all) + ')').join('\n'); b.setAttribute('role', 'img'); b.setAttribute('aria-label', b.title); return b; };
  const stripCol = { k: 'bar', t: '비율', cell: (x) => strip(x.s), w: 1 };
  const partCols = PART.map((p, i) => ({ k: 'tm' + i, t: p, get: (x) => x.s[i], n: 1, d: -1, hint: WHAT[i], cell: (x) => [long(x.s[i]), el('small', 'muted', pct(x.s[i], sum(x.s)))], c: 'pc' }));
  function drawTime() {
    const ds = W.days.map((d) => d.d), in7 = new Set(W.rows.map((x) => x.d)); if (wDay && !in7.has(wDay)) wDay = '';
    $('tm-days').replaceChildren(chip('최근 7일', null, () => { wDay = ''; drawTime(); }, !wDay), ...ds.filter((d) => in7.has(d)).map((d) => chip(dayName(d, W.today), null, () => { wDay = d; drawTime(); }, d === wDay)));
    const rows = W.rows.filter((x) => !wDay || x.d === wDay), all = flat(rows.map((x) => flat(x.v))), T = sum(all), bots = new Map();
    rows.forEach((x) => { const b = bots.get(x.car) || { car: x.car, lab: x.lab, lv0: x.lv0, lv1: x.lv1, v: [null, null, null] }; if (!bots.has(x.car)) bots.set(x.car, b); b.lv0 = Math.min(b.lv0 ?? 999, x.lv0 ?? 999); b.lv1 = Math.max(b.lv1 || 0, x.lv1 || 0); b.v = b.v.map((y, i) => (x.v[i] ? plus(x.v[i], y) : y)); });
    const list = [...bots.values()];
    $('tm-total').replaceChildren(...PART.map((p, i) => { const t = tile(p, pct(all[i], T), long(all[i]), null, { title: WHAT[i] }); t.firstChild.prepend(el('i', 'pd p' + i)); return t; }));
    $('tm-note').textContent = T ? '봇 ' + list.length + '개가 켜져 있던 ' + long(T) + '을 나눈 거예요.' + (W.rec ? '' : ' 행동 기록이 꺼져 있어서 지금은 쌓이지 않아요 (PC 탭의 받기에서 켜요).') : '아직 기록이 없어요';
    const lv = BAND.map((name, i) => { const has = list.filter((b) => b.v[i]); return { i, name, n: has.length, s: has.reduce((a, b) => plus(a, b.v[i]), [0, 0, 0, 0]) }; }).filter((x) => x.n);
    const each = (t) => ({ k: 'each', t: '봇 하나에 이동', get: (x) => x.s[1] / x.n, n: 1, d: -1, cell: (x) => el('b', '', hm(x.s[1] / x.n)), hint: t });
    grid($('tm-lv'), { id: 'tmlv', key: (x) => x.i, rows: lv, sort: ['lv', 1], empty: '아직 기록이 없어요', cols: [{ k: 'lv', t: '레벨', get: (x) => x.i, cell: (x) => [el('b', '', x.name), el('small', 'muted', '봇 ' + x.n + '개')], c: 'nm' }, stripCol, ...partCols, each('이동 시간을 그 레벨을 지난 봇 수로 나눈 것')] });
    grid($('tm-day'), { id: 'tmday', key: (x) => x.d, rows: W.days.map((d) => ({ d: d.d, n: d.bots, s: flat(d.v) })), sort: ['d', -1], page: 10, empty: '아직 기록이 없어요', cls: (x) => (x.d === wDay ? 'sel' : ''), cols: [{ k: 'd', t: '날짜', get: (x) => x.d, d: -1, cell: (x) => [el('b', '', dayName(x.d, W.today)), el('small', 'muted', '봇 ' + x.n + '개')], c: 'nm' }, stripCol, ...partCols, each('이동 시간을 그날 켜진 봇 수로 나눈 것')] });
    $('tm-bands').replaceChildren(...[['전체', -1], ...BAND.map((b, i) => [b, i])].map(([t, i]) => chip(t, i < 0 ? list.length : list.filter((b) => b.v[i]).length, () => { wBand = i; drawTime(); }, wBand === i)));
    grid($('tm-bots'), { id: 'tmbot', key: (x) => x.car, rows: list.filter((b) => wBand < 0 || b.v[wBand]).map((b) => ({ ...b, s: wBand < 0 ? flat(b.v) : b.v[wBand] })), sort: ['tm1', -1], page: 20, empty: '아직 기록이 없어요', cols: [
      { k: 'lab', t: '캐릭터', get: (x) => x.lab, cell: (x) => car(x.lab) }, { k: 'lv', t: '레벨', get: (x) => x.lv1, n: 1, d: -1, cell: (x) => (x.lv0 === x.lv1 ? String(x.lv1) : x.lv0 + ' → ' + x.lv1) }, stripCol, ...partCols, { k: 'on', t: '켜진 시간', get: (x) => sum(x.s), n: 1, d: -1, cell: (x) => hm(sum(x.s)) }] });
  }

  $('tip-all').addEventListener('click', () => act('report/hide', { all: true }, '다시 보여요').then(done));
  window.drawReport = () => { if (ui.tab !== 'report') return; if (ui.sub.report === 'time') loadTime(); else load(); };
})();
