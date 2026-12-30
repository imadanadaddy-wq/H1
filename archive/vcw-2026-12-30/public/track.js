// TRACK: 시간표(한 줄에 TRACK 하나, 누르면 펼쳐서 고치기) · 만들기와 설정 (15작 / 계속 키우기, 자동 TRACK, 하루 시작, 직업)
const LVC = [[0, '#22365A', '#C9D8F5'], [1, '#2C559B', '#EAF1FF'], [10, '#3A6FCC', '#FFFFFF'], [13, '#8FB6FF', '#0F1A2E']];   // 레벨이 높을수록 밝은 파랑 (한 색, 어두움 → 밝음)
const lvColor = (n) => [...LVC].reverse().find(([a]) => (n || 0) >= a);
/* 자리에 넣을 수 있는 CAR: 쉬고 있는 NEW · SPARE · RUN · KEEP GOING (허가 대기 · 다른 자리 제외). 「계속 키우기」 TRACK에는 15를 찍고 쉬는 WAIT · HOLD도 */
function seatable(v, cur, t) {
  const order = { NEW: 0, RUN: 1, 'KEEP GOING': 2, SPARE: 3, ...(t && t.does === 'keep' ? { WAIT: 4, HOLD: 5 } : {}) }, list = v.cars.filter((c) => c.state in order && !c.stopped_at && !c.track).sort((a, b) => order[a.state] - order[b.state] || String(a.made_at).localeCompare(String(b.made_at)));
  return [['', '— 비우기'], ...(cur ? [[cur, nm(v.carBy.get(cur)) + ' (이 자리)']] : []), ...list.slice(0, 300).map((c) => [c.name, nm(c) + ' · ' + c.state + (c.level ? ' ' + c.level : '')])];
}
/* 쉬는 COMPONENTS (서버와 같은 순서: 깨끗한 것 먼저, B 표시는 맨 뒤) */
const freeComps = (v) => v.comps.filter((p) => !p.track && p.quarLeft <= 0 && !p.held).sort((a, b) => (a.b_mark ? 1 : 0) - (b.b_mark ? 1 : 0) || String(a.made_at).localeCompare(String(b.made_at)) || a.name.localeCompare(b.name));
const freeNew = (v) => v.cars.filter((c) => c.state === 'NEW' && !c.stopped_at && !c.track);

/* 24시간 막대 (한국 시간): 자리마다 한 칸, 색 = 레벨, 주황 = 15레벨 캐릭터의 추가 플레이 */
function bar(v, t) {
  const b = el('div', 'bar'), rows = v.sched.filter((s) => s.track === t.name);
  for (let h = 3; h < 24; h += 3) { const g = el('i', 'gl'); g.style.left = (h / 24 * 100) + '%'; b.append(g); }
  if (!rows.length) { b.append(el('div', 'off', t.forming ? '캐릭터 ' + t.cars.slice(0, S.seatsOf(t)).filter((x) => !x).length + '개가 더 모이면 시작해요' : !t.component ? 'COMPONENTS가 없어서 쉬어요' : '달릴 수 있는 CAR가 없어서 쉬어요')); return b; }
  rows.forEach((s) => {
    const c = s.car ? v.carBy.get(s.car) : null, a = (((s.start + KST_H) % 24) + 24) % 24, [, bg, fg] = s.min ? [0, COL.WAIT, '#11151F'] : lvColor(c && c.level);
    (a + s.hours <= 24 ? [[a, s.hours]] : [[a, 24 - a], [0, a + s.hours - 24]]).forEach(([x, w]) => {
      const seg = el('div', 'sg' + (c ? '' : ' gap')), name = s.min ? '추가' : s.seat;
      if (w >= 2) seg.append(el('b', '', name), c ? String(c.level || 0) : ' 빈자리'); else if (w >= .6) seg.append(s.min ? '+' : s.seat);
      seg.style.left = (x / 24 * 100) + '%'; seg.style.width = (w / 24 * 100) + '%'; if (c) { seg.style.background = bg; seg.style.color = fg; }
      seg.title = (s.min ? '추가 플레이 ' + s.min + '분' : s.seat) + ' · ' + (c ? nm(c) + ' · ' + c.state + ' · 레벨 ' + (c.level || 0) : '빈자리') + '\n' + hhmm(s.start) + '~' + hhmm(s.end) + ' (' + dur(s.hours) + ')';
      b.append(seg);
    });
  });
  const now = el('i', 'now'); now.style.left = (((v.now + KST) % 864e5) / 864e5 * 100) + '%'; b.append(now); return b;
}
function axis() { const a = el('div', 'axis'); [0, 3, 6, 9, 12, 15, 18, 21, 24].forEach((h) => { const s = el('span', '', h + '시'); s.style.left = (h / 24 * 100) + '%'; if (h === 0) s.style.transform = 'none'; if (h === 24) s.style.transform = 'translateX(-100%)'; a.append(s); }); return a; }
const endsIn = (v, t) => { const r = v.runningNow.get(t.name), h = (v.now % 864e5) / 3600e3; return r && r.car && !r.over ? (r.end - h + 48) % 24 : null; };

function trackEdit(v, t) {
  const box = el('div', 'tedit'), { raw } = v, comp = v.comps.find((x) => x.name === t.component), seats = el('div', 'seatgrid');
  t.cars.forEach((n, i) => {
    const c = n ? v.carBy.get(n) : null, s = v.sched.find((x) => x.track === t.name && x.seat === S.SEATS[i]), sel = el('select', 'input sm'), info = el('span', 'row'); fill(sel, seatable(v, n, t)); sel.value = n || ''; sel.setAttribute('aria-label', t.code + ' ' + S.SEATS[i] + ' 자리');
    sel.addEventListener('change', () => act('tracks/seat', { track: t.name, seat: S.SEATS[i], car: sel.value }, (j) => t.code + '-' + j.seat + ' ← ' + (j.car ? cn(j.car) : '빈자리')));
    if (c) info.append(pill(c.state), el('span', 'sub', '레벨 ' + (c.level || 0)), ...flags(v, c), btn('자세히', '', () => carCard(c.name)));
    seats.append(el('b', '', S.SEATS[i]), el('span', 'when', s ? hhmm(s.start) + '~' + hhmm(s.end) : i >= S.seatsOf(t) ? '대기' : '—'), sel, info);
  });
  const pcSel = el('select', 'input sm'), cSel = el('select', 'input sm'), mSel = el('select', 'input sm'), lab = (t2, x) => { const l = el('label', 'sub', t2 + ' '); l.append(x); return l; };
  fill(pcSel, [['', 'PC 없음'], ...raw.pcs.map((p) => [p.name, pcName(p)])]); pcSel.value = t.pc == null ? '' : String(t.pc); pcSel.addEventListener('change', () => act('tracks/edit', { name: t.name, pc: pcSel.value }, (j) => 'TRACK → ' + j.track));
  fill(cSel, [['', '없음'], ...(t.component ? [[t.component, t.component + (comp && comp.quarLeft > 0 ? ' (격리)' : comp && comp.b_mark ? ' (' + comp.b_mark + ')' : '')]] : []), ...freeComps(v).map((p) => [p.name, p.name + (p.b_mark ? ' (' + p.b_mark + ')' : '')])]); cSel.value = t.component || ''; cSel.addEventListener('change', () => act('tracks/edit', { name: t.name, component: cSel.value }, 'COMPONENTS를 바꿨어요'));
  fill(mSel, [['', '전체 설정대로 (' + MODE[raw.terms.mode] + ')'], ...Object.entries(MODE)]); mSel.value = t.mode || ''; mSel.addEventListener('change', () => act('tracks/edit', { name: t.name, mode: mSel.value }, t.code + ' → ' + (mSel.value ? MODE[mSel.value] : '전체 설정대로')));
  box.append(seats, row(lab('할 일', mSel), lab('PC', pcSel), lab('COMPONENTS', cSel),
    btn('고장 기록', 'danger', () => { if (confirm(t.code + ' 고장으로 기록할까요?\n지금 달리던 CAR는 영구 격리, 나머지는 허가 대기, COMPONENTS는 7일 격리돼요.')) act('faults/report', { track: t.name }, faultMsg); }),
    btn('TRACK 지우기', 'danger', () => { if (confirm(t.code + ' TRACK을 지울까요? 안의 CAR는 쉬는 CAR로 돌아가요.')) act('tracks/delete', { names: [t.name] }, '지웠어요'); }), t.restarted_at ? el('span', 'sub', '새로 시작 ' + when(t.restarted_at)) : null));
  if (t.waits.length) { const p = el('p', 'sub', 'WAIT ' + t.waits.length + '/4: '); t.waits.forEach((n, i) => { const c = v.carBy.get(n); p.append(...(i ? [', '] : []), c ? link(c) : n); }); box.append(p); }
  const more = v.sched.filter((s) => s.track === t.name && s.min); if (more.length) box.append(el('p', 'sub', '오늘 추가 플레이 (15레벨): ' + more.map((s) => nm(v.carBy.get(s.car)) + ' ' + hhmm(s.start) + '부터 ' + s.min + '분').join(', ')));
  return box;
}
function drawTrack(v) {
  const { raw } = v, pcs = [...new Set(raw.tracks.map((t) => (t.pc == null ? '' : String(t.pc))))].sort(cmp), f = ui.tpc || '';
  $('track-pcs').replaceChildren(...(pcs.length > 1 ? [chip('전체', raw.tracks.length, () => { ui.tpc = ''; drawTrack(V.view()); }, !f), ...pcs.map((p) => chip(p ? 'PC ' + p : 'PC 없음', raw.tracks.filter((t) => String(t.pc ?? '') === p).length, () => { ui.tpc = f === p ? '' : p; drawTrack(V.view()); }, f === p))] : []));
  const lg = (t, c) => { const s = el('span', 'lg', t); s.style.setProperty('--c', c); return s; };
  $('lv-legend').replaceChildren('레벨', ...LVC.map(([a, c], i) => lg(i ? a + '~' + (LVC[i + 1] ? LVC[i + 1][0] - 1 : 14) : '0', c)), lg('15레벨의 추가 플레이', COL.WAIT));
  const who = (t) => { const r = v.runningNow.get(t.name); return r && v.carBy.get(r.car); };
  grid($('track-list'), { id: 'track', key: (t) => t.name, rows: raw.tracks.filter((t) => !f || String(t.pc ?? '') === f).sort(trackOrder), sort: ['code', 1], empty: 'TRACK이 아직 없어요. 「만들기 · 설정」에서 만들어 주세요.', open: ui.openTracks, expand: (t) => trackEdit(v, t), cols: [
    { k: 'code', t: 'TRACK', get: (t) => t.code, cell: (t) => [el('b', '', t.code), t.forming ? el('span', 'flag', '모이는 중') : null] },
    { k: 'does', t: '할 일', get: (t) => t.does, cell: (t) => { const s = tag(MODE[t.does], MODEC[t.does]); s.title = t.mode ? '이 TRACK에 따로 정함' : '전체 설정대로'; return s; } },
    { k: 'bar', w: 1, head: axis, cell: (t) => bar(v, t), c: 'barcell' },
    { k: 'now', t: '지금', get: (t) => { const c = who(t); return c ? botPlace(v, c)[0] : null; }, cell: (t) => { const c = who(t); if (!c) return el('span', 'muted', '쉼'); const [x, k, w] = botPlace(v, c), s = el('span', 'cut ' + k, x); s.title = x + (w ? ': ' + w : ''); return [link(c), ' ', s]; }, c: 'cutcell' },
    { k: 'next', t: '교대까지', get: (t) => endsIn(v, t), cell: (t) => { const x = endsIn(v, t); return x == null ? ((v.runningNow.get(t.name) || {}).over ? 'KPQ까지' : '') : [el('span', 'muted', hhmm(v.runningNow.get(t.name).end) + '에 '), dur(x)]; }, n: 1 },
    { k: 'wait', t: 'WAIT', get: (t) => t.waits.length, cell: (t) => t.waits.length + '/4', n: 1, d: -1, hint: '15레벨을 찍고 72시간을 기다리는 캐릭터' }] });

  /* 만들기 · 설정 */
  fill($('build-pc'), raw.pcs.length ? raw.pcs.map((p) => [p.name, pcName(p)]) : [['', 'PC 없음 (PC 탭에서 넣기)']]);
  $('build-free').textContent = '쉬는 NEW ' + freeNew(v).length + '개 · 쉬는 COMPONENTS ' + freeComps(v).length + '개';
  const auto = raw.auto || {}, of = (p) => raw.tracks.filter((t) => t.pc === p.no);
  if (!$('auto-list').contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') grid($('auto-list'), { id: 'auto', key: (p) => p.name, rows: raw.pcs, empty: 'PC가 아직 없어요', sort: ['no', 1], cols: [
    { k: 'no', t: 'PC', get: (p) => p.no, cell: (p) => el('b', '', pcName(p)) },
    { k: 'max', t: '최대 TRACK', get: (p) => auto[p.no] || 0, d: -1, cell: (p) => { const i = el('input', 'input lv'); i.type = 'number'; i.min = 0; i.max = 200; i.value = auto[p.no] || 0; i.setAttribute('aria-label', pcName(p) + ' 최대 TRACK'); i.addEventListener('change', () => { const n = i.value; i.blur(); act('auto/set', { pc: p.name, max: n }, (j) => 'PC ' + p.no + ' 자동 TRACK ' + (j.auto[p.no] ? '최대 ' + j.auto[p.no] : '끔')); }); return i; } },
    { k: 'n', t: '지금', get: (p) => of(p).length, n: 1, d: -1 },
    { k: 'f', t: '모이는 중', get: (p) => of(p).filter((t) => t.forming).length, d: -1, cell: (p) => of(p).filter((t) => t.forming).map((t) => t.code + ' ' + t.cars.filter(Boolean).length + '/' + S.seatsOf(t)).join(', ') || el('span', 'muted', '없음') }] });
  fill($('terms-start'), Array.from({ length: 24 }, (_, k) => [String((k - KST_H + 24) % 24), String(k)]));
  if (!$('terms-form').contains(document.activeElement)) { $('terms-start').value = String(raw.terms.start); $('terms-grow').value = raw.profiles.grow; $('terms-check').value = raw.profiles.check; }
  $('mode-btns').replaceChildren(...Object.entries(MODE).map(([m, t]) => chip(t, null, () => { if (m !== raw.terms.mode && confirm(m === 'keep' ? '모든 TRACK을 계속 키우기로 바꿀까요?\n이제 15를 찍어도 멈추지 않고 같은 자리에서 이어서 키워요.\n3교대(7~9시간씩)로 바뀌고, D 자리 캐릭터는 A~C가 빌 때까지 대기해요.\n이미 15를 찍고 쉬는 CAR는 그대로예요.' : '모든 TRACK을 15작으로 바꿀까요?\n이제 15를 찍으면 멈추고 72시간을 기다려요. 4교대(5시간 반~6시간 반씩)로 바뀌어요. 이미 KEEP GOING인 CAR는 그대로 계속 달려요.')) act('terms/set', { mode: m }, '전체: ' + t); }, raw.terms.mode === m)));
  $('gfa-btns').replaceChildren(...[[false, '셋 (장공 빼고)'], [true, '장공까지 넷']].map(([on, t]) => chip(t, null, () => { if (on !== !!raw.terms.gfa && confirm(on ? '모든 계정이 장공까지 하게 바꿀까요?\n이제 KPQ · 넬라 · 제인을 끝내도 장공을 끝낼 때까지 FINISH가 안 돼요.' : '장공을 목표에서 뺄까요?\n이미 KPQ · 넬라 · 제인을 다 끝낸 RUN 캐릭터는 바로 FINISH가 돼요.')) act('terms/set', { gfa: on }, '목표 퀘스트: ' + t); }, on === !!raw.terms.gfa)));
  const own = raw.tracks.filter((t) => t.mode); $('mode-own').textContent = own.length ? '따로 정한 TRACK: ' + [...own].sort(trackOrder).map((t) => t.code + ' ' + MODE[t.mode]).join(', ') : '따로 정한 TRACK은 없어요';
  drawJobs(v);
}
/* 새 캐릭터 직업 (형 2026-12-20): 직업마다 "VCW 육성 시프" 같은 프로필이 있으면 서버가 비율대로 뽑아요. hyeong AIO가 하는 직업 넷 */
function drawJobs(v) {
  const J = v.raw.jobs || [], grow = (v.raw.profiles || {}).grow || 'VCW 육성', on = J.filter((x) => x.pf && x.w > 0), sum = on.reduce((a, x) => a + x.w, 0);
  $('job-tip').textContent = on.length ? '새 캐릭터마다 아래 비율로 직업을 한 번 뽑아요. 이미 있는 캐릭터는 그대로예요.' : '지금은 모든 캐릭터가 "' + grow + '" 설정 하나를 함께 써요. 직업을 섞으려면 Violet에서 그걸 복사해 "' + grow + ' 시프"처럼 이름 짓고 hyeong AIO의 직업만 바꿔 주세요.';
  if ($('job-rows').contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  grid($('job-rows'), { id: 'jobs', key: (x) => x.k, rows: J, sort: ['o', 1], cols: [
    { k: 'o', t: '직업', get: (x) => J.indexOf(x), cell: (x) => el('b', x.pf ? '' : 'muted', x.k) },
    { k: 'pf', t: '설정 프로필', get: (x) => x.pf || null, cell: (x) => (x.pf ? el('span', '', x.pf) : el('span', 'muted', '없음')) },
    { k: 'w', t: '비율', get: (x) => x.w, d: -1, cell: (x) => { if (!x.pf) return el('span', 'muted', ''); const i = el('input', 'input lv'); i.type = 'number'; i.min = 0; i.max = 100; i.value = x.w; i.setAttribute('aria-label', x.k + ' 비율'); i.addEventListener('change', () => { const n = Number(i.value) || 0; i.blur(); act('jobs/set', { jobs: { [x.k]: n } }, x.k + ' 비율 ' + n); }); return i; } },
    { k: 'p', t: '확률', get: (x) => (x.pf ? x.w : -1), d: -1, n: 1, cell: (x) => (x.pf && sum ? Math.round(x.w / sum * 100) + '%' : '') },
    { k: 'n', t: '지금 CAR', get: (x) => x.n, d: -1, n: 1 }] });
}
$('build-form').addEventListener('submit', (ev) => { ev.preventDefault(); const f = ev.target.elements; act('tracks/build', { pc: f.pc.value, count: f.count.value }, (j) => (j.made.length ? 'TRACK ' + j.made.join(', ') + ' 만들었어요' : '못 만들었어요') + (j.short ? ' · ' + j.short : '')); });
$('terms-form').addEventListener('submit', (ev) => { ev.preventDefault(); const f = ev.target.elements; act('terms/set', { start: Number(f.start.value), grow: f.grow.value.trim(), check: f.check.value.trim() }, (j) => '저장: 한국 ' + ((j.terms.start + KST_H) % 24) + '시 · ' + j.profiles.grow + ' · ' + j.profiles.check); });
