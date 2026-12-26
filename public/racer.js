// RACER = CAR + COMPONENTS (형 12-16 명칭). 칸: CAR · COMPONENTS · Violet 프로필 · 도구. 이름표 표와 Violet에서 가져오기(예전 RACER 탭)도 여기로 합쳤어요
const CF = { due: ['RUN 확인 차례', (c) => c.state === 'WAIT' && c.left72 != null && c.left72 <= 0], stopped: ['허가 대기', (c) => !!c.stopped_at], attn: ['확인 필요', (c) => S.asks(c)], seat: ['TRACK에 앉음', (c) => !!c.track], off: ['꺼 둠', (c) => !!c.off], goal: ['FINISH로 바꿀 것', (c) => c.state === 'KEEP GOING' && S.goalDone(c, gfaAll(V.view()))], goaldone: ['퀘스트 다 끝냄', (c) => c.state !== 'OUT' && S.goalDone(c, gfaAll(V.view()))], kpqlate: ['KPQ 놓침', (c) => ['RUN', 'KEEP GOING'].includes(c.state) && kpqLate(c)], kpqdid: ['KPQ 끝냄', (c) => c.state !== 'OUT' && !!c.goal && c.goal.kpq === 'O'], free: ['쉬는 NEW', (c) => c.state === 'NEW' && !c.stopped_at && !c.track] };
function drawCars(v) {
  const names = new Set(v.cars.map((c) => c.name)); [...ui.picked].forEach((n) => { if (!names.has(n)) ui.picked.delete(n); });
  const f = ui.filter, q = ui.search.toLowerCase(), set = (k) => () => { ui.filter = f === k ? '' : k; drawCars(V.view()); };
  // 0인 칸은 숨겨요 (고른 것만 남김)
  $('car-chips').replaceChildren(chip('전체', v.cars.length, set(''), !f), ...S.STATES.filter((s) => v.count[s] || f === s).map((s) => chip(s, v.count[s] || 0, set(s), f === s)), el('i', 'sep'),
    ...Object.entries(CF).map(([k, [t, is]]) => [k, t, v.cars.filter(is).length]).filter(([k, , n]) => n || f === k).map(([k, t, n]) => chip(t, n, set(k), f === k)));
  const group = new Map(v.cars.filter((c) => c.state === 'SPARE').sort((a, b) => String(a.at15).localeCompare(String(b.at15))).map((c, i) => [c.name, Math.floor(i / 4) + 1]));   // SPARE 묶음: 15 찍은 순서로 4개씩
  let rows = v.cars.filter((c) => !f || (CF[f] ? CF[f][1](c) : c.state === f)); if (q) rows = rows.filter((c) => [c.name, c.label, c.pname, c.track && c.track.code + '-' + c.seat, c.char, c.violet_id].some((x) => x != null && String(x).toLowerCase().includes(q)));
  const pickBar = () => { $('car-bulk').hidden = !ui.picked.size; $('car-picked').textContent = ui.picked.size + '개 고름'; }; pickBar();
  fill($('car-to'), S.STATES.map((s) => [s, s + (S.LABEL[s] ? ' · ' + S.LABEL[s] : '')]));
  grid($('car-rows'), { id: 'car', key: (c) => c.name, rows, sort: ['name', 1], pick: ui.picked, onPick: pickBar, onRow: (c) => carCard(c.name), empty: v.cars.length ? '조건에 맞는 CAR가 없어요' : 'CAR가 아직 없어요. 「+ CAR 넣기」로 넣어 주세요.', cols: [
    { k: 'name', t: 'CAR', get: (c) => nm(c), cell: (c) => [el('b', '', nm(c)), ...flags(v, c), group.has(c.name) ? el('span', 'flag', '묶음 ' + group.get(c.name)) : null] },
    { k: 'state', t: '상태', get: (c) => S.STATES.indexOf(c.state), cell: (c) => pill(c.state) },
    { k: 'lv', t: '레벨', get: (c) => c.level || 0, d: -1, cell: (c) => (GOAL[c.state] ? meter((c.level || 0) / GOAL[c.state], String(c.level || 0), COL[c.state], '목표 ' + GOAL[c.state]) : String(c.level || 0)) },
    { k: 'seat', t: '자리', get: (c) => (c.track ? c.track.code + '-' + c.seat : null), cell: (c) => (c.track ? [c.now ? el('i', 'dot') : null, c.track.code + '-' + c.seat] : el('span', 'muted', '—')), hint: '초록 점 = 지금 차례' },
    { k: 'shift', t: '오늘 시간', get: (c) => (c.shift ? ((c.shift.start + KST_H) % 24 + 24) % 24 : null), cell: (c) => (c.shift ? hhmm(c.shift.start) + '~' + hhmm(c.shift.end) : ''), hint: '한국 시간' },
    { k: 'rest', t: '남은 시간', get: (c) => rest(c)[0], cell: (c) => { const [, t, k] = rest(c); return el('span', k, t); }, hint: 'WAIT · SPARE는 72시간까지, HOLD는 거래 제한까지' },
    ...(v.cars.some((c) => c.trade) ? [{ k: 'trade', t: '거래 제한', get: (c) => tradeOf(v, c)[0], cell: (c) => { const [, t, k, why] = tradeOf(v, c), s = el('span', k, t); s.title = why; return s; }, hint: 'hyeong AIO가 게임에서 읽은 것. 게임이 꺼져 있으면 마지막으로 읽은 값' }] : []),
    ...(v.cars.some((c) => c.goal) ? [{ k: 'goal', t: '퀘스트', get: (c) => (c.goal ? goalN(v, c)[0] / goalN(v, c)[1] : null), d: -1, cell: (c) => goalCell(v, c), hint: '끝내야 하는 퀘스트: KPQ · 넬라 · 제인 (고르면 장공까지). 커서를 올리면 하나씩 보여요' }] : []),
    { k: 'at15', t: '15 찍은 때', get: (c) => (c.at15 ? new Date(c.at15).getTime() : null), d: -1, cell: (c) => when(c.at15) },
    { k: 'seen', t: '마지막 소식', get: (c) => (c.seen_at ? new Date(c.seen_at).getTime() : null), d: -1, cell: (c) => { if (!c.seen_at) return ''; const [t, k] = botFresh(c, v.now) ? botPlace(v, c) : [c.map_name || '', 'muted'], s = el('span', 'cut ' + k, t); s.title = t; return [el('span', 'sub', ago(c.seen_at, v.now) + ' '), s]; }, c: 'cutcell' },
    { k: 'meso', t: '메소', get: (c) => c.meso ?? null, d: -1, n: 1, cell: (c) => (c.meso != null ? num(c.meso) : '') },
    { k: 'prof', t: '프로필', get: (c) => c.violet_id ?? null, n: 1, cell: (c) => { if (c.violet_id == null) return el('span', 'muted', '없음'); const [t, k] = tagState(v, c), s = el('span', k === 'warn' ? 'warn' : '', String(c.violet_id)); s.title = t ? '이름표: ' + t : ''; return s; }, hint: 'Violet 게임 프로필 번호. 주황 = 이름표가 아직 안 맞음' }] });
}
function drawComps(v) {
  const order = new Map(freeComps(v).map((p, i) => [p.name, i + 1])), have = new Set(v.comps.map((p) => p.name)); [...ui.cpicked].forEach((n) => { if (!have.has(n)) ui.cpicked.delete(n); });
  const F = { use: ['쓰는 중', (p) => !!p.track], free: ['쉬는 중', (p) => order.has(p.name)], quar: ['격리', (p) => p.quarLeft > 0], b: ['B 표시', (p) => !!p.b_mark] }, f = ui.cfilter, q = ui.csearch.toLowerCase(), set = (k) => () => { ui.cfilter = f === k ? '' : k; drawComps(V.view()); };
  $('comp-chips').replaceChildren(chip('전체', v.comps.length, set(''), !f), ...Object.entries(F).map(([k, [t, is]]) => [k, t, v.comps.filter(is).length]).filter(([k, , n]) => n || f === k).map(([k, t, n]) => chip(t, n, set(k), f === k)));
  const pickBar = () => { $('comp-bulk').hidden = !ui.cpicked.size; $('comp-picked').textContent = ui.cpicked.size + '개 고름'; }; pickBar();
  const rows = v.comps.filter((p) => (!f || F[f][1](p)) && (!q || p.name.toLowerCase().includes(q) || (p.track && p.track.code.includes(q)) || String(p.b_mark || '').toLowerCase().includes(q)));
  grid($('comp-rows'), { id: 'comp', key: (p) => p.name, rows, sort: ['now', 1], pick: ui.cpicked, onPick: pickBar, empty: v.comps.length ? '조건에 맞는 COMPONENTS가 없어요' : 'COMPONENTS가 아직 없어요. 「+ COMPONENTS 넣기」로 넣어 주세요.', cols: [
    { k: 'name', t: 'COMPONENTS', get: (p) => p.name, cell: (p) => el('b', '', p.name) },
    { k: 'now', t: '지금', get: (p) => (p.track ? '1 ' + p.track.code : p.quarLeft > 0 ? '2 ' + p.name : p.held ? '3' : '4 ' + order.get(p.name)), cell: (p) => (p.track ? tag(p.track.code + '에서 씀', '#3FB950') : p.quarLeft > 0 ? tag('격리', RED) : p.held ? tag('격리된 계정 확인에 쓸 차례', ORANGE) : tag('쉼', GREY)) },
    { k: 'ord', t: '대체 순서', get: (p) => order.get(p.name) ?? null, n: 1, hint: '고장 나면 이 순서로 대신 들어가요. B 표시는 맨 뒤' },
    { k: 'quar', t: '격리 남음', get: (p) => (p.quarLeft > 0 ? p.quarLeft : null), cell: (p) => (p.quarLeft > 0 ? left(p.quarLeft) : ''), n: 1 },
    { k: 'b', t: 'B 표시', get: (p) => p.b_mark || null, cell: (p) => (p.b_mark ? el('span', 'warn', p.b_mark) : ''), hint: '한 번 고장 났던 COMPONENTS (B-월.일)' },
    ...(v.comps.some((p) => p.grade) ? [{ k: 'grade', t: '등급', get: (p) => p.grade || null, cell: (p) => p.grade || '' }] : []),
    { k: 'login', t: '로그인 값', get: (p) => (p.has_login ? 0 : 1), cell: (p) => (p.has_login ? '있음' : el('span', 'muted', 'Violet에 있음')) },
    { k: 'made', t: '넣은 때', get: (p) => new Date(p.made_at).getTime(), d: -1, cell: (p) => when(p.made_at) },
    { k: 'act', n: 1, cell: (p) => [p.quarLeft > 0 ? btn('격리 풀기', '', () => { if (confirm(p.name + ' 격리를 지금 풀까요? (B 표시는 그대로)')) act('components/upsert', { rows: [{ name: p.name, quarantine_until: null }] }, '격리를 풀었어요'); }) : null, p.b_mark ? btn('B 지우기', '', () => { if (confirm(p.name + '의 ' + p.b_mark + ' 표시를 지울까요? 대체 순서가 앞으로 가요.')) act('components/upsert', { rows: [{ name: p.name, b_mark: '' }] }, 'B 표시를 지웠어요'); }) : null] }] });
}
function drawViolet(v) {
  const vs = v.raw.violet, cr = v.raw.creates || { hour: 0, cap: 25 }, rc = v.raw.racer || {}, carOf = new Map(v.cars.filter((c) => c.violet_id != null).map((c) => [c.violet_id, c])), hidden = (p) => p.name.includes('***'), run = (p) => p.running && !halted(v);
  $('imp-prof').textContent = '프로필 ' + (rc.profiles || 0) + '개 → CAR'; $('imp-px').textContent = '프록시 ' + (rc.proxies || 0) + '개 → COMPONENTS'; $('imp-prof').disabled = !rc.profiles; $('imp-px').disabled = !rc.proxies;
  $('imp-why').textContent = [rc.why, rc.managed ? 'Violet 전용 프록시 ' + rc.managed + '개는 빼요' : ''].filter(Boolean).join(' · ');
  $('vi-line').textContent = vs ? 'PC ' + vs.pc + ' 타워가 보낸 것 · ' + ago(vs.at, v.now) : '타워 연락이 아직 없어요';
  const ps = vs ? vs.profiles : [], px = new Map((vs ? vs.proxies : []).map((x) => [x.id, x.ip + ':' + x.port])), sets = new Map((vs ? vs.settings : []).map((x) => [x.id, x.name]));
  const err = v.cars.filter((c) => c.make && c.make.ok === false), wait = v.cars.filter((c) => c.violet_id == null && c.state !== 'OUT' && !(c.make && c.make.ok === false));
  $('vi-kpis').replaceChildren(tile('게임 프로필', num(ps.length), 'VCW CAR에 이어짐 ' + ps.filter((p) => carOf.has(p.id)).length), tile('이름 없음', num(ps.filter(hidden).length), '이메일이 가려져 계정과 못 맞춤'), tile('켜짐', num(ps.filter(run).length), halted(v) ? '타워가 꺼져 있음' : ''), tile('프록시', num(px.size), ''),
    tile('만들 프로필', num(wait.length), '이번 1시간 ' + cr.hour + '/' + cr.cap + (err.length ? ' · 안 됨 ' + err.length : '') + (cr.hour >= cr.cap && cr.next_at ? ' · 다음 ' + when(cr.next_at) : ''), null, { cls: err.length ? 'bad' : '', title: 'Violet 한도(1시간 30개) 안에서 1시간 25개씩 타워가 만들어요' }));
  $('mk-errs').replaceChildren(...err.slice(0, 100).map((c) => todoRow({ t: '못 만듦', c: RED, who: link(c), text: c.make.error || '', at: c.make.done_at, acts: [btn('다시', '', () => act('cars/retry', { names: [c.name], what: 'make' }, '다음 타워 연락 때 다시 만들어요'))] })));
  const q = ($('vi-search').value || '').trim().toLowerCase(), tagOf = (p) => { const c = carOf.get(p.id); return c ? tagState(v, c) : ['', '']; };
  grid($('vi-rows'), { id: 'violet', key: (p) => p.id, rows: q ? ps.filter((p) => [p.name, px.get(p.proxy_id), sets.get(p.settings_profile_id), p.id].some((x) => x != null && String(x).toLowerCase().includes(q))) : ps, sort: ['name', 1], empty: vs ? '조건에 맞는 프로필이 없어요' : '타워가 켜지면 보여요', onRow: (p) => { const c = carOf.get(p.id); if (c) carCard(c.name); }, cols: [
    { k: 'name', t: '이름', get: (p) => p.name, cell: (p) => (hidden(p) ? el('span', 'muted', p.name + ' (이름 없음)') : el('b', '', p.name)) }, { k: 'id', t: '번호', get: (p) => p.id, n: 1 },
    { k: 'car', t: 'VCW CAR', get: (p) => { const c = carOf.get(p.id); return c ? S.STATES.indexOf(c.state) : null; }, cell: (p) => { const c = carOf.get(p.id); return c ? pill(c.state) : el('span', 'muted', '—'); } },
    { k: 'tag', t: '이름표', get: (p) => tagOf(p)[0] || null, cell: (p) => { const [t, k] = tagOf(p); return el('span', k, t); }, hint: 'Violet 프로필 이름이 자리 코드와 같은지. 다르면 타워가 꺼져 있을 때 맞춰요' },
    { k: 'px', t: '프록시', get: (p) => px.get(p.proxy_id) || null, cell: (p) => px.get(p.proxy_id) || el('span', 'muted', '없음') }, { k: 'set', t: '설정 프로필', get: (p) => sets.get(p.settings_profile_id) || null, cell: (p) => sets.get(p.settings_profile_id) || el('span', 'muted', p.settings_profile_id ? String(p.settings_profile_id) : '없음') },
    { k: 'on', t: '켜짐', get: (p) => (run(p) ? 1 : 0), d: -1, cell: (p) => (run(p) ? el('span', 'good', '켜짐') : '') }] });
}
const drawRacer = (v) => ({ car: drawCars, comp: drawComps, violet: drawViolet }[ui.sub.racer] || (() => {}))(v);

/* ---------- 넣기 · 고른 것 한꺼번에 ---------- */
const typed = (id, f) => { let t; $(id).addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { const v = V.view(); if (v) f(v); }, 150); }); };
typed('car-search', (v) => { ui.search = $('car-search').value.trim(); drawCars(v); }); typed('comp-search', (v) => { ui.csearch = $('comp-search').value.trim(); drawComps(v); }); typed('vi-search', drawViolet);
$('car-add').addEventListener('click', async () => { const ls = lines('car-paste'); if (ls.length && await act('cars/upsert', { rows: ls.map((line) => ({ line })) }, (j) => '새 CAR ' + j.added + '개' + (j.changed ? ', 비밀값 바꿈 ' + j.changed + '개' : ''))) { $('car-paste').value = ''; $('dlg-car-add').close(); } });
$('comp-add').addEventListener('click', async () => { const ls = lines('comp-paste'); if (ls.length && await act('components/upsert', { rows: ls.map((line) => ({ line })) }, (j) => '새 COMPONENTS ' + j.added + '개' + (j.changed ? ', 고침 ' + j.changed + '개' : ''))) { $('comp-paste').value = ''; $('dlg-comp-add').close(); } });
$('imp-prof').addEventListener('click', () => { const n = (V.view().raw.racer || {}).profiles; if (n && confirm('이름 없는 Violet 프로필 ' + n + '개를 NEW CAR로 넣을까요?')) act('racer/import', { what: 'profiles' }, (j) => 'CAR ' + j.added + '개 넣었어요'); });
$('imp-px').addEventListener('click', () => { const n = (V.view().raw.racer || {}).proxies; if (n && confirm('Violet 프록시 ' + n + '개를 COMPONENTS로 넣을까요?')) act('racer/import', { what: 'proxies' }, (j) => 'COMPONENTS ' + j.added + '개 넣었어요'); });
const delMsg = (j) => j.removed + '개 지웠어요' + (j.kept ? ' · ' + j.kept + '개는 TRACK에 있어 남김' : '');
$('car-set').addEventListener('click', () => { const ns = [...ui.picked], st = $('car-to').value; if (ns.length && confirm(ns.length + '개를 ' + st + '로 바꿀까요?')) act('cars/state', { names: ns, state: st }, ns.length + '개 → ' + st); });
$('car-permit').addEventListener('click', () => { if (ui.picked.size) act('cars/permit', { names: [...ui.picked] }, (j) => j.permitted + '개 허가했어요'); });
const powerPicked = (what, ask, ok) => async () => { const ns = [...ui.picked]; if (ns.length && confirm(ns.length + ask)) { const j = await act('cars/power', { names: ns, what }, (r) => r.count + ok + (r.count < ns.length ? ' · 영구 격리 ' + (ns.length - r.count) + '개는 빼고' : '')); if (j) { ui.picked.clear(); drawCars(V.view()); } } };
$('car-on').addEventListener('click', powerPicked('on', '개를 켤까요?\n차례가 되면 VCW가 켜요. 순서는 안 바뀌어요.', '개: 차례가 되면 켜요'));
$('car-off').addEventListener('click', powerPicked('off', '개를 꺼 둘까요?\n「켜기」를 누를 때까지 안 켜요.', '개 꺼 둬요'));
$('car-again').addEventListener('click', powerPicked('restart', '개를 껐다 켤까요?\n켜져 있는 게임만 끄고 1분 30초 뒤 다시 켜요.', '개 껐다 켜요'));
$('car-clear').addEventListener('click', () => { ui.picked.clear(); drawCars(V.view()); });
$('car-del').addEventListener('click', async () => { const ns = [...ui.picked], all = ns.length === V.view().cars.length; if (ns.length && confirm('CAR ' + (all ? '전부 ' : '') + ns.length + '개를 지울까요? TRACK에 앉은 CAR는 남겨요.\n되돌릴 수 없어요.') && await act('cars/delete', { names: ns, skip: true }, delMsg)) { ui.picked.clear(); drawCars(V.view()); } });
$('comp-clear').addEventListener('click', () => { ui.cpicked.clear(); drawComps(V.view()); });
$('comp-del').addEventListener('click', async () => { const ns = [...ui.cpicked], all = ns.length === V.view().comps.length; if (ns.length && confirm('COMPONENTS ' + (all ? '전부 ' : '') + ns.length + '개를 지울까요? TRACK에서 쓰는 것은 남겨요.\n되돌릴 수 없어요.') && await act('components/delete', { names: ns, skip: true }, delMsg)) { ui.cpicked.clear(); drawComps(V.view()); } });

/* ---------- 도구: 이 화면 안에서만 (형 2026-12-16) ---------- */
$('cmp-go').addEventListener('click', () => {
  const v = V.view(), vs = v && v.raw.violet; if (!vs) return toast('타워 연락이 아직 없어요', true);
  const ids = new Map(); lines('cmp-in').forEach((l) => { const id = l.split('|')[0].split(':')[0].trim(); if (id) ids.set(id.toLowerCase(), id); });
  const named = new Map(); vs.profiles.forEach((p) => { if (!p.name.includes('***')) named.set(p.name.trim().toLowerCase(), p); });
  const hidden = vs.profiles.filter((p) => p.name.includes('***')).length, extra = [...named.values()].filter((p) => !ids.has(p.name.trim().toLowerCase())), miss = [...ids.entries()].filter(([k]) => !named.has(k)).map(([, id]) => id);
  $('cmp-line').textContent = '리스트 ' + ids.size + ' · 이름 있는 프로필 ' + named.size + (hidden ? ' · 이름 없는 ' + hidden + '개는 비교 못 함' : '');
  const block = (title, list) => { const d = el('div'); d.style.marginTop = '10px'; const ta = el('textarea', 'input'); ta.readOnly = true; ta.value = list.join('\n'); d.append(el('b', '', title + ' (' + list.length + ')'), ta); return d; };
  $('cmp-out').replaceChildren(block('Violet에 있는데 리스트에 없음', extra.map((p) => p.name + '  (프로필 ' + p.id + ')')), block('리스트에 있는데 Violet에 없음', miss));
});
$('cut-go').addEventListener('click', () => { let cut = 0; const out = lines('cut-in').map((l) => { const i = l.indexOf('|'); if (i < 0) return l; cut++; return l.slice(0, i).trim(); }); $('cut-out').value = out.join('\n'); $('cut-line').textContent = out.length + '줄 · | 뒤 지움 ' + cut + '줄'; });
$('cut-copy').addEventListener('click', () => { if (!$('cut-out').value) return; navigator.clipboard.writeText($('cut-out').value).then(() => toast('복사했어요'), () => { $('cut-out').select(); toast('Ctrl+C로 복사해 주세요', true); }); });
$('cut-tocar').addEventListener('click', () => { if (!$('cut-out').value) return; $('car-paste').value = $('cut-out').value; $('dlg-car-add').showModal(); toast('CAR 넣기 칸에 옮겼어요. 넣기를 눌러 주세요'); });
