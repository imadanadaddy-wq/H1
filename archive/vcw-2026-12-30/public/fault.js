// 고장: 할 일(확인 필요 · 허가 대기 · 격리 확인 · PC 문제를 한 목록으로, main.js의 todos) · 격리된 계정 · 고장 기록 · 격리 문구
function drawFault(v) {
  const { raw } = v, list = todos(v), kinds = [...new Set(list.map((x) => x.t))], f = kinds.includes(ui.todo) ? ui.todo : '', stopped = v.cars.filter((c) => c.stopped_at);
  $('todo-chips').replaceChildren(...(kinds.length > 1 ? [chip('전체', list.length, () => { ui.todo = ''; drawFault(V.view()); }, !f), ...kinds.map((k) => chip(k, list.filter((x) => x.t === k).length, () => { ui.todo = f === k ? '' : k; drawFault(V.view()); }, f === k))] : []));
  $('permit-all').hidden = !stopped.length; $('permit-all').textContent = '허가 대기 ' + stopped.length + '개 전부 허가';
  $('todo-list').replaceChildren(...(list.length ? list.filter((x) => !f || x.t === f).map(todoRow) : [el('div', 'empty', '지금은 할 일이 없어요')]));

  const ln = (n) => nm(v.carBy.get(n)) || n, names = (a) => a.map(ln).join(', ');
  grid($('out-list'), { id: 'out', key: (c) => c.name, rows: v.cars.filter((c) => c.state === 'OUT'), sort: ['due', 1], empty: '격리된 계정이 없어요', onRow: (c) => carCard(c.name), cols: [
    { k: 'name', t: 'CAR', get: (c) => nm(c), cell: (c) => el('b', '', nm(c)) }, { k: 'lv', t: '레벨', get: (c) => c.level || 0, n: 1, d: -1 },
    { k: 'at', t: '격리된 때', get: (c) => (c.out_at ? new Date(c.out_at).getTime() : null), d: -1, cell: (c) => when(c.out_at) },
    { k: 'map', t: '마지막 맵', get: (c) => c.map_name || null, cell: (c) => c.map_name || el('span', 'muted', '모름'), hint: '정지 전에 마지막으로 소식이 온 맵' },
    { k: 'comp', t: 'COMPONENTS', get: (c) => (c.rc || {}).comp || null, cell: (c) => (c.rc || {}).comp || '' },
    { k: 'due', t: '확인', get: (c) => (S.asks(c) ? 0 : c.rc && c.rc.due ? new Date(c.rc.due).getTime() : null), cell: (c) => { const [t, k] = rcText(v, c); return [el('span', k, t + ' '), ...rcBtns(c)]; }, hint: 'COMPONENTS 격리가 풀리는 날 한 번 로그인해 봐요' }] });

  grid($('fault-rows'), { id: 'fault', key: (x) => x.at + x.track, rows: raw.faults || [], sort: ['at', -1], empty: '고장 기록이 없어요', cols: [
    { k: 'at', t: '때', get: (x) => new Date(x.at).getTime(), d: -1, cell: (x) => when(x.at) }, { k: 'track', t: 'TRACK', get: (x) => x.track || null, cell: (x) => el('b', '', x.track || '') },
    { k: 'out', t: '영구 격리', get: (x) => (x.out ? (v.carBy.get(x.out) ? ln(x.out) : x.out_label || x.out) : null), cell: (x) => { const c = x.out && v.carBy.get(x.out); return c ? link(c) : el('span', 'bad', x.out ? x.out_label || x.out : ''); } },
    { k: 'why', t: '이유', get: (x) => x.why || null, cell: (x) => (x.why || '') + (x.after ? ' → ' + x.after : ''), c: 'wrap' },
    { k: 'comp', t: 'COMPONENTS', get: (x) => x.component || null, cell: (x) => [x.component || '', x.b_mark ? el('span', 'flag', x.b_mark) : null] }, { k: 'new', t: '새 COMPONENTS', get: (x) => x.new_component || null, cell: (x) => x.new_component || el('span', 'muted', '없음') },
    { k: 'stop', t: '허가 대기', get: (x) => names(x.stopped), c: 'wrap' }, { k: 'cars', t: '새 CAR', get: (x) => names(x.new_cars), c: 'wrap' }] });

  const ts = [...raw.tracks].sort(trackOrder); fill($('fault-track'), ts.length ? ts.map((t) => [t.name, t.code + (t.component ? ' · ' + t.component : '')]) : [['', 'TRACK 없음']]);
  const t = raw.tracks.find((x) => x.name === $('fault-track').value), run = t ? v.runningNow.get(t.name) : null;
  fill($('fault-car'), [['', run && run.car ? '시간표대로 (' + ln(run.car) + ')' : '시간표대로'], ...(t ? t.cars.filter(Boolean).map((n) => [n, ln(n)]) : [])]);

  if (document.activeElement !== $('qwords')) $('qwords').value = (raw.qwords || []).join('\n');
  $('qwords-line').textContent = (raw.qwords || []).length ? '문구 ' + raw.qwords.length + '개' : '문구 없음 (전부 확인 필요로)';
  grid($('box-list'), { id: 'box', key: (b) => b.at, rows: raw.boxes || [], sort: ['at', -1], empty: '아직 로그인 파란 창 기록이 없어요', cols: [{ k: 'at', t: '때', get: (b) => new Date(b.at).getTime(), d: -1, cell: (b) => when(b.at) }, { k: 'car', t: 'CAR', get: (b) => b.label || ln(b.car), cell: (b) => el('b', '', b.label || ln(b.car)) }, { k: 'text', t: '파란 창 글', get: (b) => b.text, c: 'wrap' }] });
}
$('permit-all').addEventListener('click', () => { const ns = V.view().cars.filter((c) => c.stopped_at).map((c) => c.name); if (ns.length && confirm('허가 대기 ' + ns.length + '개를 전부 허가할까요?')) act('cars/permit', { names: ns }, (j) => j.permitted + '개 허가했어요'); });
$('fault-track').addEventListener('change', () => { const v = V.view(); if (v) drawFault(v); });
$('fault-form').addEventListener('submit', (ev) => {
  ev.preventDefault(); const f = ev.target.elements; if (!f.track.value) return;
  const t = V.view().raw.tracks.find((x) => x.name === f.track.value);
  if (!confirm((t ? t.code : f.track.value) + ' 고장으로 기록할까요?\n달리던 CAR(' + (f.car.value ? cn(f.car.value) : '시간표대로') + ')는 영구 격리, 나머지는 허가 대기, COMPONENTS는 7일 격리돼요.')) return;
  act('faults/report', { track: f.track.value, car: f.car.value || undefined, why: f.why.value }, faultMsg).then((j) => { if (j) { f.why.value = ''; $('dlg-fault').close(); } });
});
$('qwords-save').addEventListener('click', () => act('quarantine/words', { words: lines('qwords') }, (j) => '격리 문구 ' + j.words.length + '개 저장'));
