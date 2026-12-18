// 제안 · 하루 통계 탭 (형 2026-12-18 "제안 탭을 만들어서 늘 생각하고, 효율 · 사람이 많은 정도 · 15레벨이 누가 제일 빨랐는지, 그날그날 하루의 통계"). 빼기 · 넣기는 형이 눌러야만.
// 계산은 서버(stats.js), 여기서는 GET /api/report/<날짜>를 받아 그리기만. 도우미($ · el · td · btn · act · crowdTag)는 index.html 것.
(() => {
  let R = null, day = '', at = 0, busy = false;
  const n0 = (x) => Math.round(x || 0).toLocaleString('ko-KR');
  const big = (x) => (x >= 1e8 ? (x / 1e8).toFixed(1) + '억' : x >= 1e4 ? (x / 1e4).toFixed(x >= 1e6 ? 0 : 1) + '만' : n0(x));
  const hm = (m) => (m >= 60 ? Math.floor(m / 60) + '시간 ' : '') + Math.round(m % 60) + '분';
  const dayName = (d) => (d === R.today ? '오늘' : Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일');
  const KIND = { look: ['확인', '#F05252'], need: ['캐릭터', '#E3A33B'], drop: ['빼기', '#F0883E'], crowd: ['혼잡', '#E3A33B'], die: ['죽음', '#F05252'], add: ['넣기', '#3FB950'] };

  async function load(force) {
    if (busy || (!force && R && Date.now() - at < 50000)) return; busy = true;
    const want = day;
    try {
      const r = await fetch('/api/report/' + (want || 'today'), { cache: 'no-store', headers: A.token() ? { Authorization: 'Bearer ' + A.token() } : {} });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      R = await r.json(); at = Date.now(); draw();
    } catch (e) { $('tip-line').textContent = '통계를 못 읽었어요 (' + e.message + ')'; } finally { busy = false; if (want !== day) load(true); }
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
  const head = (...cs) => { const h = el('thead'); h.append(tr(cs.map(([t, c]) => el('th', c, t)))); return h; };
  const table = (id, h, rows, n, none) => { const b = el('tbody'); b.append(...(rows.length ? rows : [emptyRow(n, none)])); $(id).replaceChildren(h, b); };
  const name = (t, s) => { const b = el('b', '', t), c = td(b, 'name'); if (s) c.append(el('small', '', s)); return c; };

  function draw() {
    $('tip-line').textContent = R.tips.length ? R.tips.length + '개' : ''; $('tip-all').hidden = !R.hidden; $('tip-all').textContent = '숨긴 것 ' + R.hidden + '개 다시 보기';
    $('tip-rows').replaceChildren(...(R.tips.length ? R.tips.map(tip) : [el('p', 'sub', '지금은 제안할 것이 없어요')]));
    $('rep-days').replaceChildren(...[...new Set([R.today, ...R.days])].slice(0, 10).map((d) => { const c = el('button', 'chip', dayName(d)); c.type = 'button'; c.setAttribute('aria-pressed', String(d === R.day)); c.addEventListener('click', () => { day = d === R.today ? '' : d; load(true); }); return c; }));
    const T = R.total, P = R.prev || {}, pd = R.days.find((d) => d < R.day), prev = (x) => (pd ? (Number(pd.slice(5, 7)) + '월 ' + Number(pd.slice(8)) + '일 ') + x : '');
    $('rep-total').replaceChildren(...(T ? [['경험치', big(T.exp), prev(big(P.exp))], ['메소', big(T.meso), prev(big(P.meso))], ['게임한 시간', hm(T.min), prev(hm(P.min || 0)), '봇마다 게임한 시간을 모두 더한 것'], ['오른 레벨', n0(T.ups), prev(n0(P.ups))], ['15레벨 달성', n0(T.to15) + '개', prev(n0(P.to15) + '개')], ['죽음', n0(T.die) + '번', prev(n0(P.die) + '번')]]
      .map(([a, b, c, t]) => { const s = el('div', 'stat'); if (t) s.title = t; s.append(el('span', '', a), el('b', '', b), el('small', '', c)); return s; }) : [el('p', 'sub', '이 날은 기록이 없어요')]));
    $('rep-note').textContent = T ? '캐릭터 ' + T.cars + '개가 게임했고, 그중 ' + hm(T.pre) + '은 암허스트(10레벨 전)예요.' + (P.exp ? ' 작은 글씨는 그 전 기록이에요.' : '') + (R.rec ? '' : ' 행동 기록이 꺼져 있어서 지금은 쌓이지 않아요 (DOWNLOAD 탭에서 켜요).') : '';

    // 맵 순위: 한 색 막대 (길이 = 경험치/시간), 짧은 기록은 흐리게
    const ms = R.maps.filter((m) => m.exph).sort((a, b) => b.exph - a.exph), top = Math.max(1, ...ms.map((m) => m.exph));
    table('rep-maps', head(['맵'], ['경험치/시간'], ['메소/시간', 'n'], ['혼잡도'], ['기록', 'n']), ms.map((m) => {
      const bar = el('div', 'meter'), i = el('i', m.min < 30 ? 'low' : ''); i.style.width = Math.max(2, Math.round(m.exph / top * 110)) + 'px'; bar.append(i, el('span', '', n0(m.exph))); bar.title = Object.entries(m.bands).map(([b, [mi, e]]) => b + '레벨: ' + n0(e) + ' (' + hm(mi) + ')').join('\n');
      const r = tr([name(m.name, m.key ? m.lo + '~' + m.hi + '레벨' : '사냥터 아님'), td(bar), td(n0(m.mesoh), 'n'), td(crowdTag(m.crowd ? m.crowd.avg : null)), td(hm(m.min), 'n')], 'pick');
      r.tabIndex = 0; r.addEventListener('click', () => openMap(m.id)); r.addEventListener('keydown', (e) => { if (e.key === 'Enter') openMap(m.id); }); return r;
    }), 5, '이 날은 사냥 기록이 없어요');

    // 15레벨 최단 기록. 도중부터 기록된 캐릭터는 순위 없이 아래에
    let k = 0;
    table('rep-race', head(['순위'], ['캐릭터'], ['1 → 15', 'n'], ['10 → 15', 'n'], ['날짜', 'n']), R.race.filter((x) => x.from === 1 || x.to15 != null).slice(0, 10).map((x) => tr([td(x.from === 1 ? String(++k) : '-'), name(x.lab, x.from === 1 ? '' : x.from + '레벨부터 기록'), td(x.from === 1 ? el('b', '', hm(x.min)) : '-', 'n'), td(x.to15 != null ? hm(x.to15) : '-', 'n'), td(Number(x.day.slice(5, 7)) + '/' + Number(x.day.slice(8)), 'n')])), 5, '아직 15레벨에 닿은 캐릭터가 없어요');
    $('rep-next').textContent = R.next.length ? '지금 도전 중: ' + R.next.slice(0, 4).map((x) => x.lab + ' ' + x.lv + '레벨 ' + hm(x.min)).join(' · ') : '';
    const cs = [...R.cars].sort((a, b) => b.exp - a.exp).slice(0, 10);
    table('rep-cars', head(['캐릭터'], ['레벨', 'n'], ['경험치', 'n'], ['메소', 'n'], ['게임 시간', 'n']), cs.map((c) => tr([name(c.lab, ''), td(c.lv0 === c.lv1 ? String(c.lv1) : c.lv0 + ' → ' + c.lv1, 'n'), td(n0(c.exp), 'n'), td(n0(c.meso), 'n'), td(hm(c.min), 'n')])), 5, '이 날은 기록이 없어요');
  }
  $('tip-all').addEventListener('click', () => act('report/hide', { all: true }, '다시 보여요').then(done));
  window.drawReport = () => { if (ui.tab === 'report') load(); };
  drawReport();
})();
