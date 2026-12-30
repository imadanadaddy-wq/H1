// 화면 공통 부품 (2026-12-19 통폐합): 작은 도우미 · 정렬되는 표(grid) · 펼침 설명 · 막대. 화면마다의 그리기는 main.js · track.js · racer.js · map.js · report.js · fault.js · pc.js
const V = window.vcw, A = V.admin, S = window.VCWSchedule;
/* CAR 상태 색 · 뜻 (형 2026-12-16) */
const COL = { NEW: '#6EA0FF', WAIT: '#E3A33B', SPARE: '#C9A36B', RUN: '#3FB950', HOLD: '#F0883E', FINISH: '#A371F7', 'R.FINISH': '#D2A8FF', 'KEEP GOING': '#46BFAE', OUT: '#F05252' };
const NOTE = { NEW: '15 전, 키우는 중', WAIT: '15를 찍고 72시간 기다림, 하루 10~60분 (TRACK마다 4개)', SPARE: 'WAIT 4자리에 못 든 15', RUN: '거래 제한 풀림, 21까지 키우는 중', HOLD: '거래 제한이 남음 (파란 창 시간)',
  FINISH: '21 + KPQ · 넬라 · 제인을 다 끝냄 (고르면 장공까지)', 'R.FINISH': '4개가 함께 퀘스트 1개', 'KEEP GOING': '15를 넘어 계속 키우는 중', OUT: '영구 격리' };
const GOAL = { NEW: 15, RUN: 21, HOLD: 21 };   // 레벨 막대의 끝
/* TRACK이 하는 일 (형 2026-12-26): 15작 = 15에서 멈추고 72시간, 계속 키우기 = 같은 자리에서 계속 */
const MODE = { 15: '15작 · 4교대', keep: '계속 키우기 · 3교대' }, MODEC = { 15: '#6EA0FF', keep: '#46BFAE' };
const ui = { tab: '', sub: {}, filter: '', search: '', cfilter: '', csearch: '', picked: new Set(), cpicked: new Set(), trails: new Set(), openTracks: new Set(), openPcs: new Set(), card: null };

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const kids = (x) => (Array.isArray(x) ? x : [x]).filter((y) => y != null && y !== false);
function td(x, cls) { const c = el('td', cls); c.append(...kids(x).map((y) => (y instanceof Node ? y : String(y)))); return c; }
function tr(cells, cls) { const r = el('tr', cls); r.append(...cells); return r; }
function emptyRow(n, text) { const c = td(text, 'muted'); c.colSpan = n; return tr([c]); }
function pill(state) { const p = el('span', 'st', S.LABEL[state] || state); p.style.setProperty('--t', COL[state] || '#8B95A5'); p.title = NOTE[state] || ''; return p; }
function btn(text, cls, on) { const b = el('button', 'btn sm' + (cls ? ' ' + cls : ''), text); b.type = 'button'; if (on) b.addEventListener('click', on); return b; }
function fill(sel, opts) { const was = sel.value; sel.replaceChildren(...opts.map(([v, t]) => new Option(t, v))); if (opts.some(([v]) => String(v) === was)) sel.value = was; }
function chip(label, n, on, pressed) { const b = el('button', 'chip', label); b.type = 'button'; if (n != null) b.append(el('em', '', String(n))); b.setAttribute('aria-pressed', String(!!pressed)); b.addEventListener('click', on); return b; }
function row(...xs) { const r = el('div', 'row'); r.append(...kids(xs)); return r; }
function tag(text, color, title) { const s = el('span', 'st', text); s.style.setProperty('--t', color); if (title) s.title = title; return s; }
/* 가로 막대: 채운 비율 + 숫자 */
function meter(x, text, color, title) { const m = el('span', 'mt'), b = el('i'), f = el('u'); f.style.width = Math.max(0, Math.min(100, x * 100)) + '%'; if (!(x > 0)) f.style.minWidth = 0; if (color) f.style.background = color; b.append(f); m.append(b, el('span', '', text)); if (title) m.title = title; return m; }

/* 시간: 화면은 한국 시간 (형 2026-12-17). 시간표는 UTC 하루로 계산하고 보일 때만 +9시간 */
const KST_H = 9, KST = KST_H * 3600e3;
const left = (ms) => { if (ms == null) return ''; const m = Math.max(0, Math.floor(ms / 60000)); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const hhmm = (h) => { const m = Math.round(((((h + KST_H) % 24) + 24) % 24) * 60); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
const dur = (h) => { const m = Math.round(h * 60); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const when = (t) => { if (!t) return ''; const d = new Date(new Date(t).getTime() + KST); return (d.getUTCMonth() + 1) + '.' + d.getUTCDate() + ' ' + d.toISOString().slice(11, 16); };
const ago = (t, now) => { if (!t) return ''; const m = Math.round((now - new Date(t).getTime()) / 60000); return m < 1 ? '방금' : m < 60 ? m + '분 전' : m < 2880 ? Math.floor(m / 60) + '시간 전' : Math.floor(m / 1440) + '일 전'; };
const num = (x) => Math.round(x || 0).toLocaleString('ko-KR');
const kb = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';

function toast(t, bad) { const e = $('toast'); e.textContent = t; if (e.showPopover) { if (e.matches(':popover-open')) e.hidePopover(); e.showPopover(); }   // 창(dialog)이 열려 있어도 그 위에 보이게
  e.classList.toggle('bad', !!bad); e.classList.add('on'); clearTimeout(e._h); e._h = setTimeout(() => e.classList.remove('on'), bad ? 4000 : 2200); }
async function act(path, body, ok) {
  try { const j = await A.call(path, body); toast(typeof ok === 'function' ? ok(j) : ok || '저장했어요'); return j; }
  catch (e) { toast(e.message, true); return null; }
}
const nm = (c) => (c ? c.label || c.pname || c.name : '');   // 화면에 보이는 CAR 이름 (형 2026-12-17): 자리 이름표(1-1-A) → Violet 프로필 이름 → P번호
const cn = (n) => { const v = V.view(); return (v && nm(v.carBy.get(n))) || n; };
const lines = (id) => $(id).value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const trackOrder = (a, b) => (a.pc == null) - (b.pc == null) || (a.pc || 0) - (b.pc || 0) || (a.slot || 0) - (b.slot || 0);
const pcName = (p) => 'PC ' + p.name + (p.memo ? ' · ' + p.memo : '');
const halted = (v) => !v.raw.pcs.some((p) => p.driver);   // 살아 있는 타워가 하나도 없음 = 아무것도 안 켜요

/* ---------- 정렬되는 표 (형 2026-12-19 "오름차순 · 내림차순 정렬") ----------
   grid(칸, { id, cols: [{ k, t, get, cell, n, d, hint }], rows, sort: [k, 1|-1], page, empty, pick: Set, key, onPick, onRow, cls, open: Set, expand })
   get = 정렬 값 (없으면 정렬 안 함), cell = 보이는 것 (없으면 get), n = 숫자 칸(오른쪽), d = 처음 눌렀을 때 방향. 빈 값은 늘 맨 아래. 고른 순서는 이 브라우저에 남아요 */
const coll = new Intl.Collator('ko', { numeric: true });
const cmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : coll.compare(String(a), String(b)));
function sorted(rows, get, dir) { return rows.map((r, i) => [get(r), r, i]).sort(([a, , i], [b, , j]) => (a == null || a === '') - (b == null || b === '') || (a == null || a === '' ? 0 : cmp(a, b) * dir) || i - j).map((x) => x[1]); }
function grid(host, o) {
  const g = host._g || (host._g = { n: o.page || 100, sort: JSON.parse(localStorage.getItem('vcw-sort-' + o.id) || 'null') });
  g.o = o; const col = (k) => o.cols.find((c) => c.k === k && c.get); if (!g.sort || !col(g.sort[0])) g.sort = o.sort || null;
  const sig = o.cols.map((c) => c.k).join() + !!o.pick;
  if (g.sig !== sig) {
    g.sig = sig; const hr = el('tr');
    if (o.pick) { g.all = el('input'); g.all.type = 'checkbox'; g.all.setAttribute('aria-label', '보이는 것 모두 고르기'); g.all.addEventListener('change', () => { g.o.rows.forEach((r) => { if (g.all.checked) g.o.pick.add(g.o.key(r)); else g.o.pick.delete(g.o.key(r)); }); g.o.onPick(); grid(host, g.o); }); const h = el('th', 'ck'); h.append(g.all); hr.append(h); }
    o.cols.forEach((c) => { const h = el('th', c.n ? 'n' : c.w ? 'wide' : ''); h.scope = 'col';
      if (!c.get) h.append(c.head ? c.head() : c.t || ''); else { const b = el('button', 'sortb', c.t); b.type = 'button'; b.title = (c.hint ? c.hint + '\n' : '') + '누르면 이 순서로 정렬'; b.addEventListener('click', () => { const s = g.sort; g.sort = [c.k, s && s[0] === c.k ? -s[1] : c.d || 1]; localStorage.setItem('vcw-sort-' + g.o.id, JSON.stringify(g.sort)); grid(host, g.o); }); h.append(b); }
      h.dataset.k = c.k; hr.append(h); });
    const t = el('table', 'grid'), th = el('thead'); g.body = el('tbody'); th.append(hr); t.append(th, g.body); host.replaceChildren(t); host.classList.add('tablewrap');
  }
  host.querySelectorAll('thead th[data-k]').forEach((h) => { const on = g.sort && g.sort[0] === h.dataset.k; if (on) h.setAttribute('aria-sort', g.sort[1] > 0 ? 'ascending' : 'descending'); else h.removeAttribute('aria-sort'); });
  const list = g.sort ? sorted(o.rows, col(g.sort[0]).get, g.sort[1]) : o.rows, wide = o.cols.length + !!o.pick, out = [];
  if (g.all) g.all.checked = list.length > 0 && list.every((r) => o.pick.has(o.key(r)));
  list.slice(0, g.n).forEach((r) => {
    const cells = o.cols.map((c) => td(c.cell ? c.cell(r) : c.get(r), (c.n ? 'n ' : '') + (c.c || ''))), k = o.key && o.key(r);
    if (o.pick) { const cb = el('input'); cb.type = 'checkbox'; cb.checked = o.pick.has(k); cb.setAttribute('aria-label', '고르기'); cb.addEventListener('change', () => { if (cb.checked) o.pick.add(k); else o.pick.delete(k); o.onPick(); g.all.checked = o.rows.every((x) => o.pick.has(o.key(x))); }); cells.unshift(td(cb, 'ck')); }
    const t = tr(cells, (o.onRow || o.expand ? 'pick ' : '') + (o.cls ? o.cls(r) : ''));
    const hit = o.expand ? () => { if (o.open.has(k)) o.open.delete(k); else o.open.add(k); grid(host, g.o); } : o.onRow ? () => o.onRow(r) : null;
    if (hit) { t.tabIndex = 0; if (o.expand) t.setAttribute('aria-expanded', String(o.open.has(k))); t.addEventListener('click', (e) => { if (!e.target.closest('button,input,select,a,label')) hit(); }); t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === t) hit(); }); }
    out.push(t); if (o.expand && o.open.has(k)) { const c = td(o.expand(r), 'xp'); c.colSpan = wide; out.push(tr([c], 'xprow')); }
  });
  if (!list.length) out.push(emptyRow(wide, o.empty || '없어요'));
  if (list.length > g.n) { const c = td(btn(num(list.length - g.n) + '개 더 보기', '', () => { g.n += 300; grid(host, g.o); }), 'more'); c.colSpan = wide; out.push(tr([c])); }
  g.body.replaceChildren(...out);
}

/* 같은 화면 안의 작은 탭 · 창 열기: 마크업의 data-go="탭/칸", data-open="창 id" */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go],[data-open],[data-close]'); if (!b) return;
  if (b.dataset.go) go(b.dataset.go); else if (b.dataset.open) $(b.dataset.open).showModal(); else b.closest('dialog').close();
});
document.addEventListener('mousedown', (e) => { if (e.target.tagName === 'DIALOG') e.target.close(); });   // 창 바깥을 누르면 닫기
