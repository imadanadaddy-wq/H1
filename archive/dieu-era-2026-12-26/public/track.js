// TRACK: 시간표(한 줄에 TRACK 하나, 누르면 펼쳐서 고치기) · 만들기와 설정 (예전 RACER 탭의 자동 TRACK, 설정 프로필, 하루 시작)
const LVC = [[0, '#22365A', '#C9D8F5'], [1, '#2C559B', '#EAF1FF'], [10, '#3A6FCC', '#FFFFFF'], [13, '#8FB6FF', '#0F1A2E']];   // 레벨이 높을수록 밝은 파랑 (한 색, 어두움 → 밝음)
const lvColor = (n) => [...LVC].reverse().find(([a]) => (n || 0) >= a);
/* 자리에 넣을 수 있는 CAR: 쉬고 있는 NEW · SPARE · RUN · KEEP GOING (허가 대기 · 다른 자리 제외) */
function seatable(v, cur) {
  const order = { NEW: 0, RUN: 1, 'KEEP GOING': 2, SPARE: 3 }, list = v.cars.filter((c) => c.state in order && !c.stopped_at && !c.track).sort((a, b) => order[a.state] - order[b.state] || String(a.made_at).localeCompare(String(b.made_at)));
  return [['', '— 비우기'], ...(cur ? [[cur, nm(v.carBy.get(cur)) + ' (이 자리)']] : []), ...list.slice(0, 300).map((c) => [c.name, nm(c) + ' · ' + c.state + (c.level ? ' ' + c.level : '')])];
}
/* 쉬는 COMPONENTS (서버와 같은 순서: 깨끗한 것 먼저, B 표시는 맨 뒤) */
const freeComps = (v) => v.comps.filter((p) => !p.track && p.quarLeft <= 0 && !p.held).sort((a, b) => (a.b_mark ? 1 : 0) - (b.b_mark ? 1 : 0) || String(a.made_at).localeCompare(String(b.made_at)) || a.name.localeCompare(b.name));
const freeNew = (v) => v.cars.filter((c) => c.state === 'NEW' && !c.stopped_at && !c.track);

/* 24시간 막대 (한국 시간): 자리마다 한 칸, 색 = 레벨, 주황 = 15레벨 캐릭터의 추가 플레이 */
function bar(v, t) {
  const b = el('div', 'bar'), rows = v.sched.filter((s) => s.track === t.name);
  for (let h = 3; h < 24; h += 3) { const g = el('i', 'gl'); g.style.left = (h / 24 * 100) + '%'; b.append(g); }
  if (!rows.length) { b.append(el('div', 'off', t.forming ? '캐릭터 ' + t.cars.filter((x) => !x).length + '개가 더 모이면 시작해요' : !t.component ? 'COMPONENTS가 없어서 쉬어요' : '달릴 수 있는 CAR가 없어서 쉬어요')); return b; }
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
const endsIn = (v, t) => { const r = v.runningNow.get(t.name), h = (v.now % 864e5) / 3600e3; return r && r.car ? (r.end - h + 48) % 24 : null; };

function trackEdit(v, t) {
  const box = el('div', 'tedit'), { raw } = v, comp = v.comps.find((x) => x.name === t.component), seats = el('div', 'seatgrid');
  t.cars.forEach((n, i) => {
    const c = n ? v.carBy.get(n) : null, s = v.sched.find((x) => x.track === t.name && x.seat === S.SEATS[i]), sel = el('select', 'input sm'), info = el('span', 'row'); fill(sel, seatable(v, n)); sel.value = n || ''; sel.setAttribute('aria-label', t.code + ' ' + S.SEATS[i] + ' 자리');
    sel.addEventListener('change', () => act('tracks/seat', { track: t.name, seat: S.SEATS[i], car: sel.value }, (j) => t.code + '-' + j.seat + ' ← ' + (j.car ? cn(j.car) : '빈자리')));
    if (c) info.append(pill(c.state), el('span', 'sub', '레벨 ' + (c.level || 0)), ...flags(v, c), btn('자세히', '', () => carCard(c.name)));
    seats.append(el('b', '', S.SEATS[i]), el('span', 'when', s ? hhmm(s.start) + '~' + hhmm(s.end) : '—'), sel, info);
  });
  const pcSel = el('select', 'input sm'), cSel = el('select', 'input sm'), lab = (t2, x) => { const l = el('label', 'sub', t2 + ' '); l.append(x); return l; };
  fill(pcSel, [['', 'PC 없음'], ...raw.pcs.map((p) => [p.name, pcName(p)])]); pcSel.value = t.pc == null ? '' : String(t.pc); pcSel.addEventListener('change', () => act('tracks/edit', { name: t.name, pc: pcSel.value }, (j) => 'TRACK → ' + j.track));
  fill(cSel, [['', '없음'], ...(t.component ? [[t.component, t.component + (comp && comp.quarLeft > 0 ? ' (격리)' : comp && comp.b_mark ? ' (' + comp.b_mark + ')' : '')]] : []), ...freeComps(v).map((p) => [p.name, p.name + (p.b_mark ? ' (' + p.b_mark + ')' : '')])]); cSel.value = t.component || ''; cSel.addEventListener('change', () => act('tracks/edit', { name: t.name, component: cSel.value }, 'COMPONENTS를 바꿨어요'));
  box.append(seats, row(lab('PC', pcSel), lab('COMPONENTS', cSel),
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
    { k: 'bar', w: 1, head: axis, cell: (t) => bar(v, t), c: 'barcell' },
    { k: 'now', t: '지금', get: (t) => { const c = who(t); return c ? botPlace(v, c)[0] : null; }, cell: (t) => { const c = who(t); if (!c) return el('span', 'muted', '쉼'); const [x, k, w] = botPlace(v, c), s = el('span', 'cut ' + k, x); s.title = x + (w ? ': ' + w : ''); return [link(c), ' ', s]; }, c: 'cutcell' },
    { k: 'next', t: '교대까지', get: (t) => endsIn(v, t), cell: (t) => { const x = endsIn(v, t); return x == null ? '' : [el('span', 'muted', hhmm(v.runningNow.get(t.name).end) + '에 '), dur(x)]; }, n: 1 },
    { k: 'wait', t: 'WAIT', get: (t) => t.waits.length, cell: (t) => t.waits.length + '/4', n: 1, d: -1, hint: '15레벨을 찍고 72시간을 기다리는 캐릭터' }] });

  /* 만들기 · 설정 */
  fill($('build-pc'), raw.pcs.length ? raw.pcs.map((p) => [p.name, pcName(p)]) : [['', 'PC 없음 (PC 탭에서 넣기)']]);
  $('build-free').textContent = '쉬는 NEW ' + freeNew(v).length + '개 · 쉬는 COMPONENTS ' + freeComps(v).length + '개';
  const auto = raw.auto || {}, of = (p) => raw.tracks.filter((t) => t.pc === p.no);
  if (!$('auto-list').contains(document.activeElement) || document.activeElement.tagName !== 'INPUT') grid($('auto-list'), { id: 'auto', key: (p) => p.name, rows: raw.pcs, empty: 'PC가 아직 없어요', sort: ['no', 1], cols: [
    { k: 'no', t: 'PC', get: (p) => p.no, cell: (p) => el('b', '', pcName(p)) },
    { k: 'max', t: '최대 TRACK', get: (p) => auto[p.no] || 0, d: -1, cell: (p) => { const i = el('input', 'input lv'); i.type = 'number'; i.min = 0; i.max = 200; i.value = auto[p.no] || 0; i.setAttribute('aria-label', pcName(p) + ' 최대 TRACK'); i.addEventListener('change', () => { const n = i.value; i.blur(); act('auto/set', { pc: p.name, max: n }, (j) => 'PC ' + p.no + ' 자동 TRACK ' + (j.auto[p.no] ? '최대 ' + j.auto[p.no] : '끔')); }); return i; } },
    { k: 'n', t: '지금', get: (p) => of(p).length, n: 1, d: -1 },
    { k: 'f', t: '모이는 중', get: (p) => of(p).filter((t) => t.forming).length, d: -1, cell: (p) => of(p).filter((t) => t.forming).map((t) => t.code + ' ' + t.cars.filter(Boolean).length + '/4').join(', ') || el('span', 'muted', '없음') }] });
  fill($('terms-start'), Array.from({ length: 24 }, (_, k) => [String((k - KST_H + 24) % 24), String(k)]));
  if (!$('terms-form').contains(document.activeElement)) { $('terms-start').value = String(raw.terms.start); $('terms-grow').value = raw.profiles.grow; $('terms-check').value = raw.profiles.check; }
  drawJobs(v); drawOwn(v);
}
/* 새 캐릭터 직업 (형 2026-12-20): 직업마다 "VCW 육성 궁수" 같은 프로필이 있으면 서버가 비율대로 뽑아요 */
function drawJobs(v) {
  const J = ((v.raw.hunt || {}).jobs || []), grow = (v.raw.profiles || {}).grow || 'VCW 육성', L = (v.raw.lua || {}).worker, on = J.filter((x) => x.pf && x.w > 0), sum = on.reduce((a, x) => a + x.w, 0);
  $('job-tip').textContent = on.length ? '새 캐릭터마다 아래 비율로 직업을 한 번 뽑아요. 이미 있는 캐릭터는 그대로예요.' : '아직 "' + grow + '" 하나로만 만들어요. Violet에서 그걸 복사해 "' + grow + ' 궁수"처럼 이름 짓고 디유 직업만 바꾸면 여기서 랜덤이 시작돼요.';
  if ($('job-rows').contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  grid($('job-rows'), { id: 'jobs', key: (x) => x.k, rows: J, sort: ['o', 1], cols: [
    { k: 'o', t: '직업', get: (x) => J.indexOf(x), cell: (x) => el('b', x.pf ? '' : 'muted', x.k) },
    { k: 'pf', t: '육성 프로필', get: (x) => x.pf || null, cell: (x) => (x.pf ? el('span', '', x.pf) : el('span', 'muted', '없음')) },
    { k: 'g', t: '워커', get: (x) => x.g || null, cell: (x) => (!x.pf ? '' : x.g ? el('span', L && x.g !== L ? 'warn' : 'good', x.g) : el('span', 'muted', '아직 몰라요')) },
    { k: 'w', t: '비율', get: (x) => x.w, d: -1, cell: (x) => { if (!x.pf) return el('span', 'muted', ''); const i = el('input', 'input lv'); i.type = 'number'; i.min = 0; i.max = 100; i.value = x.w; i.setAttribute('aria-label', x.k + ' 비율'); i.addEventListener('change', () => { const n = Number(i.value) || 0; i.blur(); act('jobs/set', { jobs: { [x.k]: n } }, x.k + ' 비율 ' + n); }); return i; } },
    { k: 'p', t: '확률', get: (x) => (x.pf ? x.w : -1), d: -1, n: 1, cell: (x) => (x.pf && sum ? Math.round(x.w / sum * 100) + '%' : '') },
    { k: 'n', t: '지금 CAR', get: (x) => x.n, d: -1, n: 1 }] });
}
/* TRACK 설정 프로필 (형 2026-12-19 "VCW 육성에만 등록하면 자동화를 해 줄 수 없나요?") */
function drawOwn(v) {
  const h = v.raw.hunt || {}, L = (v.raw.lua || {}).worker, grow = (v.raw.profiles || {}).grow || 'VCW 육성', code = (x) => x.code || x.name.replace(/^\D+/, '');
  $('own-grow').textContent = grow + ((h.jobs || []).some((x) => x.pf && x.pf !== grow) ? ' · 직업별 프로필' : ''); $('own-all').disabled = !(h.ownp || []).some((x) => x.made && !x.again);
  $('own-line').replaceChildren(grow + '에 켜진 워커: ', h.grow_v ? el('b', h.grow_v.v === L ? 'good' : 'warn', h.grow_v.v) : el('span', 'muted', '아직 몰라요'), ...(h.grow_v && h.grow_v.v !== L ? [' → Violet에서 ' + grow + '의 VCW WORKER만 ' + L + '로 바꿔 주세요'] : []), h.grow_v ? el('span', 'muted', ' (' + ago(h.grow_v.at, v.now) + ')') : '');
  grid($('own-rows'), { id: 'own', key: (x) => x.name, rows: h.ownp || [], sort: ['code', 1], empty: '아직 없어요', cols: [
    { k: 'code', t: 'TRACK', get: code, cell: (x) => el('b', '', code(x)) }, { k: 'name', t: '프로필', get: (x) => x.name },
    { k: 'v', t: '워커', get: (x) => x.v || null, cell: (x) => (x.v ? el('span', L && x.v !== L ? 'warn' : 'good', x.v) : el('span', 'muted', '아직 몰라요')) },
    { k: 'a', n: 1, cell: (x) => (!x.made ? el('span', 'muted', '복사 기다림') : x.again ? el('span', 'muted', '다음에 켤 때 복사') : btn('다시 복사', '', () => { if (confirm('"' + x.name + '"을 ' + grow + '에서 다시 복사할까요? 다음에 켤 때 해요. 켜진 게임은 안 꺼져요.')) act('hunt/recopy', { names: [code(x)] }, code(x) + ': 다음에 켤 때 복사해요'); })) }] });
  const ps = h.ownp || [], n = ps.filter((x) => x.made).length, old = ps.filter((x) => x.v && L && x.v !== L).length, again = ps.filter((x) => x.again).length;
  $('own-sum').textContent = 'TRACK ' + ps.length + '개 보기 · ' + (n === ps.length ? '모두 복사됨' : '복사됨 ' + n) + (again ? ' · 다시 복사할 것 ' + again : '') + (old ? ' · 옛 워커 ' + old : '');
  const un = h.unused || []; $('own-unused').textContent = un.length ? '안 쓰는 프로필 (Violet에서 지워도 돼요): ' + un.join(', ') : '';
}
$('own-all').addEventListener('click', () => { if (confirm('모든 TRACK의 설정 프로필을 다시 복사할까요? TRACK마다 다음에 켤 때 하나씩 해요. 켜진 게임은 안 꺼져요.')) act('hunt/recopy', { all: true }, (j) => j.count + '개: 다음에 켤 때 복사해요'); });
$('build-form').addEventListener('submit', (ev) => { ev.preventDefault(); const f = ev.target.elements; act('tracks/build', { pc: f.pc.value, count: f.count.value }, (j) => (j.made.length ? 'TRACK ' + j.made.join(', ') + ' 만들었어요' : '못 만들었어요') + (j.short ? ' · ' + j.short : '')); });
$('terms-form').addEventListener('submit', (ev) => { ev.preventDefault(); const f = ev.target.elements; act('terms/set', { start: Number(f.start.value), grow: f.grow.value.trim(), check: f.check.value.trim() }, (j) => '저장: 한국 ' + ((j.terms.start + KST_H) % 24) + '시 · ' + j.profiles.grow + ' · ' + j.profiles.check); });
