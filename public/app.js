// 탭 이동 · 그리기 · 찾기 · 접속 화면. 마지막에 불러요 (화면마다의 그리기가 다 있어야 해서)
const PAGES = { main: drawMain, track: drawTrack, racer: drawRacer, map: () => drawMap(), report: () => drawReport(), fault: drawFault, pc: drawPc };
const SUBS = { track: ['time', 'set'], racer: ['car', 'comp', 'violet', 'tool'], map: ['now', 'find', 'bots'], report: ['day', 'time', 'tips'], fault: ['todo', 'out', 'log', 'word'], pc: ['list', 'kit', 'dl'] };
const OLD = { car: 'racer/car', comp: 'racer/comp', dl: 'pc/dl' };   // 예전 주소(#car 등)로 와도 열리게

/* 주소 = #탭/칸. 뒤로 가기 단추도 돼요 */
function show(path) {
  let [tab, sub] = String(path || '').split('/'); if (OLD[tab]) [tab, sub] = OLD[tab].split('/'); if (!PAGES[tab]) tab = 'main';
  const subs = SUBS[tab]; if (subs) ui.sub[tab] = subs.includes(sub) ? sub : ui.sub[tab] || subs[0];
  ui.tab = tab;
  document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.go === tab)));
  document.querySelectorAll('.page').forEach((p) => { p.hidden = p.id !== 'p-' + tab; });
  if (subs) { document.querySelectorAll('#p-' + tab + ' .seg button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.go === tab + '/' + ui.sub[tab]))); document.querySelectorAll('#p-' + tab + ' [data-sub]').forEach((x) => { x.hidden = !x.dataset.sub.split(' ').includes(ui.sub[tab]); }); }
  render();
}
function go(path) { const was = location.hash; show(path); const now = '#' + ui.tab + (ui.sub[ui.tab] ? '/' + ui.sub[ui.tab] : ''); if (now !== was) { history.pushState(null, '', now); scrollTo(0, 0); } }
window.addEventListener('popstate', () => show(location.hash.slice(1)));

function render() {
  const root = document.querySelector('.gd'); root.classList.toggle('need-login', V.status() === 'login'); root.classList.toggle('need-gate', V.status() === 'gate');
  const v = V.view(); if (!v) { if (V.status() === 'error') toast('서버에서 자료를 못 읽었어요', true); return; }
  const n = todos(v).length; $('todo-n').textContent = n || ''; $('tip-n').textContent = v.raw.tips || ''; document.title = (n ? '(' + n + ') ' : '') + 'VCW';
  document.querySelectorAll('[data-tips]').forEach((e) => { e.textContent = v.raw.tips || ''; });
  try { PAGES[ui.tab](v); } catch (e) { console.error(ui.tab, e); }   // 보이는 탭만 그려요
  if ($('dlg-car').open) drawCard(v);
}
V.onData(render);

/* ---------- 찾기: / 또는 Ctrl+K. 캐릭터 · TRACK · 맵 · COMPONENTS · PC · 화면 ---------- */
const SPOTS = [['MAIN', 'main'], ['TRACK 시간표', 'track/time'], ['TRACK 만들기 · 설정 · 자동', 'track/set'], ['CAR', 'racer/car'], ['COMPONENTS', 'racer/comp'], ['Violet 프로필', 'racer/violet'], ['도구: 리스트 비교 · 정리', 'racer/tool'], ['내 사냥터', 'map/now'], ['맵 찾기 · 넣기', 'map/find'], ['봇마다 맵 정하기', 'map/bots'],
  ['하루 통계', 'report/day'], ['이동 · 사냥 시간', 'report/time'], ['제안', 'report/tips'], ['할 일 · 허가 대기 · 확인 필요', 'fault/todo'], ['격리된 계정', 'fault/out'], ['고장 기록', 'fault/log'], ['격리 문구', 'fault/word'], ['PC', 'pc/list'], ['새 PC 설치', 'pc/kit'], ['받기 · DOWNLOAD · 행동 기록', 'pc/dl']];
let found = [], at = 0;
function search() {
  const v = V.view(), q = $('find-q').value.trim().toLowerCase(), has = (...xs) => xs.some((x) => x != null && String(x).toLowerCase().includes(q)); if (!v) return;
  const put = (list, kind, name, sub, run) => list.map((x) => ({ kind, name: name(x), sub: sub(x), run: () => run(x) })), first = (a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || cmp(a.name, b.name);
  const maps = new Map(((v.raw.hunt || {}).maps || []).map((m) => [m.id, m])), more = q.length > 1 && window.findMaps ? findMaps(q).filter((m) => !maps.has(m.id)) : [];
  found = !q ? put(SPOTS, '화면', (x) => x[0], () => '', (x) => go(x[1])) : [
    ...put(v.cars.filter((c) => has(nm(c), c.name, c.char, c.track && c.track.code + '-' + c.seat)), 'CAR', nm, (c) => c.state + ' · 레벨 ' + (c.level || 0) + (c.track ? ' · ' + c.track.code + '-' + c.seat + ' 자리' : ''), (c) => carCard(c.name)).sort(first).slice(0, 8),
    ...put(v.raw.tracks.filter((t) => has(t.code)), 'TRACK', (t) => t.code, (t) => t.component || '', (t) => { ui.openTracks.add(t.name); ui.tpc = ''; go('track/time'); }).sort(first).slice(0, 4),
    ...put([...maps.values()].filter((m) => has(m.name, m.memo)), '맵', (m) => m.name, (m) => m.lo + '~' + m.hi + '레벨', (m) => openMap(m.id)).sort(first).slice(0, 6), ...put(more, '맵', (m) => m.n, () => '사냥터 아님', (m) => openMap(m.id)).slice(0, 4),
    ...put(v.comps.filter((p) => has(p.name, p.b_mark)), 'COMPONENTS', (p) => p.name, (p) => (p.track ? p.track.code : p.quarLeft > 0 ? '격리' : '쉼'), (p) => { ui.cfilter = ''; ui.csearch = $('comp-search').value = p.name; go('racer/comp'); }).slice(0, 4),
    ...put(v.raw.pcs.filter((p) => has('pc ' + p.name, p.memo)), 'PC', pcName, () => '', (p) => { ui.openPcs.add(p.name); go('pc/list'); }).slice(0, 4), ...put(SPOTS.filter((x) => has(x[0])), '화면', (x) => x[0], () => '', (x) => go(x[1]))];
  at = 0; paintFound();
}
function paintFound() {
  $('find-list').replaceChildren(...(found.length ? found.map((x, i) => { const b = el('button', 'fd' + (i === at ? ' on' : '')); b.type = 'button'; b.append(el('span', 'evk', x.kind), el('b', '', x.name), el('span', 'sub', x.sub)); b.addEventListener('click', () => pickFound(i)); return b; }) : [el('p', 'sub', '없어요')]));
  const on = $('find-list').children[at]; if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
}
function pickFound(i) { const x = found[i]; if (!x) return; $('dlg-find').close(); x.run(); }
function openFind() { $('find-q').value = ''; search(); if (!$('dlg-find').open) $('dlg-find').showModal(); $('find-q').focus(); }
$('find-open').addEventListener('click', openFind); $('find-q').addEventListener('input', search);
$('find-q').addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % (found.length || 1); paintFound(); } else if (e.key === 'Enter') { e.preventDefault(); pickFound(at); } });
document.addEventListener('keydown', (e) => { if (V.status() !== 'ok' || document.querySelector('dialog[open]')) return; if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !e.target.closest('input,textarea,select'))) { e.preventDefault(); openFind(); } });

/* ---------- 접속 화면 · 로그인 (허브 시절 그대로: 로고 다섯 번) ---------- */
(() => { const box = $('gate-dust'); for (let k = 0; k < 42; k++) { const i = document.createElement('i'), z = 1 + Math.random() * 2.2;
  i.style.cssText = 'left:' + (Math.random() * 100).toFixed(1) + '%;width:' + z.toFixed(1) + 'px;height:' + z.toFixed(1) + 'px;animation-duration:' + (14 + Math.random() * 22).toFixed(1) + 's;animation-delay:-' + (Math.random() * 36).toFixed(1) + 's;--dx:' + Math.round(Math.random() * 120 - 60) + 'px;--o:' + (.25 + Math.random() * .55).toFixed(2); box.append(i); } })();
(() => { let n = 0, t; const logo = $('gate-logo');
  logo.addEventListener('click', () => { n++; clearTimeout(t); t = setTimeout(() => { n = 0; }, 2500); logo.classList.remove('is-tap'); void logo.offsetWidth; logo.classList.add('is-tap'); if (n >= 5) { n = 0; A.enter(); } }); })();
$('login-form').addEventListener('submit', async (ev) => { ev.preventDefault(); const t = ev.target.elements.token.value.trim(); try { await A.login(t); ev.target.reset(); $('login-msg').textContent = ''; } catch (e) { $('login-msg').textContent = e.message; } });
$('logout-btn').addEventListener('click', () => A.logout());
(() => { const e = $('clock'), tick = () => { e.textContent = '한국 ' + new Date(Date.now() + KST).toISOString().slice(11, 19); }; tick(); setInterval(tick, 1000); })();
show(location.hash.slice(1));
