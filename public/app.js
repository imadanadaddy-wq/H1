// VCW 화면: 요약 · PC(자리) · 계정 · 프록시 · 최근 일. 10초마다 /api/all을 다시 읽어요.
const $ = (id) => document.getElementById(id);
function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat()) if (k != null && k !== false) e.append(k); return e; }
function btn(text, on, cls) { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.addEventListener('click', on); return b; }
const tag = (cls, text, title) => { const t = el('span', 'tag ' + cls, text); if (title) t.title = title; return t; };
let token = localStorage.getItem('vcw-token') || '', V = null, filter = 'all';
function toast(text, bad) { const t = $('toast'); t.textContent = text; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3500); }
async function api(path, body) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 && !i) { const t = prompt('VCW 토큰'); if (!t) throw new Error('로그인이 필요해요'); token = t.trim(); localStorage.setItem('vcw-token', token); continue; }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '서버 답 ' + r.status); return j;
  }
}
async function act(path, body, done) { try { await api(path, body); if (done) toast(done); await load(); } catch (e) { toast(e.message, true); } }
const kst = (t) => new Date(new Date(t).getTime() + 9 * 3600000).toISOString();
const when = (t) => (t ? kst(t).slice(5, 16).replace('T', ' ') : '');
function ago(t, now) { if (!t) return ''; const s = Math.max(0, Math.round((now - new Date(t).getTime()) / 1000)); return s < 60 ? s + '초 전' : s < 3600 ? Math.floor(s / 60) + '분 전' : s < 172800 ? Math.floor(s / 3600) + '시간 전' : Math.floor(s / 86400) + '일 전'; }
function left(t, now) { const m = Math.round((new Date(t).getTime() - now) / 60000); return m <= 0 ? null : m < 60 ? m + '분' : Math.floor(m / 60) + '시간 ' + (m % 60) + '분'; }
const STATE = { new: ['muted', '대기'], run: ['info', '진행 중'], done: ['good', '완료'], rest: ['info', '15레벨 쉬는 중'], ban: ['bad', '밴 의심'] };
function table(t, heads, rows, empty) {
  t.replaceChildren(el('thead', '', el('tr', '', heads.map((h) => el('th', '', h)))), el('tbody', '', rows.length ? rows : el('tr', '', (() => { const td = el('td', 'empty', empty); td.colSpan = heads.length; return td; })())));
}
const name = (a) => [a.name || '이름 없음', el('span', 'sub', ' #' + a.id + (a.orig && a.orig !== a.name ? ' · ' + a.orig : ''))];

function draw() {
  const v = V, now = v.now, A = v.accounts, by = (s) => A.filter((a) => a.state === s);
  const free = v.proxies.filter((x) => x.state === 'free').length, held = v.proxies.filter((x) => x.state === 'hold').length;
  $('rule').textContent = '첫 캐릭터가 15레벨이 되면 닫고 ' + v.rule.trade_h + '시간 쉰 뒤 이어서 · 캐릭터 ' + v.rule.chars + '개가 ' + v.rule.level + '레벨이 된 뒤 마을에서 ' + v.rule.afk_min + '분 가만히 있으면 완료 · 켜고 ' + v.rule.login_min + '분 안에 못 들어가면 프록시만 격리하고 바꿔서 다시, 프록시 ' + v.rule.proxies + '개로 다 안 되면 밴 의심 · 설정 프로필 「' + v.rule.settings + '」';
  $('clock').textContent = '한국 ' + kst(now).slice(11, 19);
  const liveCount = v.pcs.filter((p) => p.live).length, al = $('alert');
  const msg = !v.pcs.length ? 'PC가 아직 없어요. 아래에서 PC 번호와 자리 수를 넣고, 「타워 루아 받기」로 받은 파일을 Violet 설정 프로필 「' + v.rule.settings + '」에서 켜 주세요.' : v.old && !liveCount ? '예전 타워 루아(v' + v.old.v + ')가 연락하고 있어서 멈춰 있어요. 「타워 루아 받기」로 새로 받아 「' + v.rule.settings + '」에 넣어 주세요.' : !liveCount ? '연락하는 게임이 없어요. PC마다 첫 게임을 하나 켜 주세요. 그 게임이 프록시를 붙이고 나머지를 켜요.' : A.some((a) => a.noshow >= 2) ? v.pcs.filter((p) => A.some((a) => a.pc === p.no && a.noshow >= 2)).map((p) => 'PC ' + p.no + ' ' + A.filter((a) => a.pc === p.no && a.noshow >= 2).length + '개').join(' · ') + ': 켜기는 보냈는데 게임이 안 나타나요. 그 PC에서 Violet 런처에 뜬 문구와 멈춰 있는 게임 창이 있는지 봐 주세요.' : v.pcs.some((p) => p.nolua.length) ? v.pcs.filter((p) => p.nolua.length).map((p) => 'PC ' + p.no + '의 ' + p.nolua.join(' · ')).join(', ') + '에서 루아 스크립트가 안 켜졌어요. 5분이 지나면 저절로 껐다 켜요. 계속 이러면 그 게임의 Violet 창에서 「' + v.rule.settings + '」이 불러와졌는지 봐 주세요.' : v.pcs.some((p) => p.stuck) ? 'PC ' + v.pcs.filter((p) => p.stuck).map((p) => p.no).join(' · ') + '에서 여러 계정이 줄줄이 못 들어가고 있어요. PC 렉이나 설정 문제일 수 있어서 그 PC는 격리와 밴 의심을 멈추고 프록시만 바꿔 가며 다시 켜 봐요. 하나라도 들어가면 저절로 풀려요.' : v.pcs.some((p) => p.wait) || A.some((a) => /남은 프록시가 없어요/.test(a.wait || '')) ? '쉬는 프록시가 없어서 빈 자리를 못 채우고 있어요. 격리를 풀거나 Violet에 프록시를 더 넣어 주세요.' : '';
  al.hidden = !msg; al.textContent = msg;
  const tile = (n, t, cls) => el('div', 'tile', el('b', cls || '', String(n)), el('span', '', t));
  $('tiles').replaceChildren(tile(by('run').length + ' / ' + v.pcs.reduce((s, p) => s + p.seats, 0), '진행 중 / 자리'), tile(by('new').length, '대기'), tile(by('rest').length, '15레벨 쉬는 중', by('rest').length ? 'info' : ''), tile(by('done').length, '완료', by('done').length ? 'good' : ''), tile(by('ban').filter((a) => !a.ban_ok).length + ' / ' + by('ban').filter((a) => a.ban_ok).length, '밴 의심 / 밴 확정', by('ban').length ? 'bad' : ''), tile(free, '쉬는 프록시', free ? '' : 'warn'), tile(held, '격리한 프록시', held ? 'bad' : ''));

  const sure = (a) => btn('밴 확정', () => act('accounts/state', { id: a.id, state: 'ban' }, '밴으로 확정했어요'), 'danger');
  const undo = (a) => btn('되돌리기', () => { if (confirm((a.name || '#' + a.id) + '를 대기로 되돌릴까요?' + (a.state === 'ban' ? ' 격리한 프록시도 풀려요.' : ''))) act('accounts/state', { id: a.id, state: 'new' }, '대기로 되돌렸어요'); });
  const sus = by('ban').filter((a) => !a.ban_ok).sort((x, y) => new Date(y.ban_at) - new Date(x.ban_at));
  $('knocks').replaceChildren(...v.lost.map((g) => el('div', 'knock', (g.name || '#' + g.id) + (g.char ? ' (' + g.char + ')' : '') + ' 게임이 켜져 있는데 몇 번 PC인지 몰라요' + (['done', 'ban', 'rest'].includes(g.state) ? ' (' + STATE[g.state][1] + ' 계정)' : ''),
    ['done', 'ban', 'rest'].includes(g.state) ? null : v.pcs.map((p) => btn('PC ' + p.no, () => act('accounts/pc', { id: g.id, pc: p.no }, 'PC ' + p.no + '로 정했어요'))))),
    ...sus.slice(0, 8).map((a) => el('div', 'knock', tag('warn', '밴 의심'), (a.tag || a.name || '#' + a.id) + ' · ' + (a.ban_why || '') + ' · ' + ago(a.ban_at, now), sure(a), undo(a))), sus.length > 1 ? el('div', 'knock', btn('밴 의심 ' + sus.length + '개 모두 확정', () => { if (confirm('밴 의심 ' + sus.length + '개를 모두 밴으로 확정할까요?')) act('accounts/banall', { ids: sus.map((a) => a.id) }, '모두 밴으로 확정했어요'); }, 'danger')) : '', sus.length > 8 ? el('div', 'knock', '밴 의심 ' + (sus.length - 8) + '개가 더 있어요. 아래 계정 목록의 「밴 의심」에서 봐 주세요') : '');
  table($('pcs'), ['PC', '연락', '자리', '앉은 계정', ''], v.pcs.map((p) => {
    const on = A.filter((a) => a.pc === p.no);
    const tw = p.live ? tag(p.tower_v === v.tower_v ? 'good' : 'warn', '게임 ' + p.games + '개 · v' + (p.tower_v || '?'), p.tower_v === v.tower_v ? '' : '새 타워 루아는 v' + v.tower_v + '이에요. 다시 받아 올려 주세요') : tag(p.tower_at ? 'bad' : 'muted', p.tower_at ? '끊김 · ' + ago(p.tower_at, now) : '연락 없음');
    return el('tr', '', el('td', 'num', el('b', '', String(p.no)), p.memo ? el('span', 'sub', ' ' + p.memo) : null, null), el('td', '', tw, p.first ? el('div', p.first.ready ? 'warn' : 'sub', p.first.ready ? '이 PC에서 ' + p.first.name + ' 켜기' : p.first.name + ' 준비 중' + (p.first.wait ? ' · ' + p.first.wait : '')) : null), el('td', 'num', on.length + ' / ' + p.seats),
      el('td', 'wrap', on.map((a) => { const s = el('span', 'seat', a.name || '#' + a.id, el('span', a.in_game ? 'good' : a.running || a.launching || a.noshow >= 2 ? 'warn' : 'muted', a.in_game ? ' Lv.' + (a.level || '?') : a.running ? ' 로그인 중' : a.noshow >= 2 ? ' 안 켜짐 (' + a.noshow + '번)' : a.launching ? ' 켜는 중' : ' 꺼짐')); s.title = '#' + a.id + (p.guard === a.id ? ' · 자동 다시 켜기' : ''); return s; }), Array.from({ length: Math.max(0, p.seats - on.length) }, () => el('span', 'seat emptyseat', '빈 자리'))),
      el('td', '', el('div', 'row', btn('자리 수', () => { const n = prompt('PC ' + p.no + ' 자리 수 (0~99)', p.seats); if (n != null && n !== '') act('pcs/save', { no: p.no, seats: Number(n) }, '자리 수를 바꿨어요'); }), btn('메모', () => { const m = prompt('PC ' + p.no + ' 메모', p.memo); if (m != null) act('pcs/save', { no: p.no, memo: m }); }), btn('지우기', () => { if (confirm('PC ' + p.no + '를 지울까요? 앉아 있던 계정은 대기로 돌아가고 게임은 꺼져요.')) act('pcs/delete', { no: p.no }, '지웠어요'); }, 'danger'))));
  }), 'PC가 아직 없어요.');

  const counts = { all: A.length, run: by('run').length, new: by('new').length, done: by('done').length, ban: by('ban').length, rest: by('rest').length };
  $('filter').replaceChildren(...[['all', '전체'], ['run', '진행 중'], ['new', '대기'], ['rest', '15레벨 쉬는 중'], ['done', '완료'], ['ban', '밴 의심 · 밴']].map(([k, t]) => { const b = el('button', '', t + ' ' + counts[k]); b.type = 'button'; b.setAttribute('aria-pressed', String(filter === k)); b.addEventListener('click', () => { filter = k; draw(); }); return b; }));
  const q = $('q').value.trim().toLowerCase();
  const rows = A.filter((a) => (filter === 'all' || a.state === filter) && (!q || [a.name, a.orig, a.tag, a.id, a.proxy, a.char].some((x) => x != null && String(x).toLowerCase().includes(q))));
  table($('accounts'), ['계정', '상태', 'PC', '프록시', v.rule.level + '레벨 캐릭터', '지금', '첫 15레벨 + ' + v.rule.trade_h + '시간', ''], rows.map((a) => {
    const [cls, text] = a.state === 'ban' ? (a.ban_ok ? ['bad', '밴'] : ['warn', '밴 의심']) : STATE[a.state], trade = a.trade_at && left(a.trade_at, now), afk = a.afk_since ? Math.floor((now - new Date(a.afk_since).getTime()) / 60000) : null;
    const nowCell = a.state === 'rest' ? el('span', trade ? 'muted' : 'good', trade ? trade + ' 뒤에 다시 켜요' : v.rule.trade_h + '시간 지남 · 자리를 기다려요') : a.state === 'done' ? '완료 ' + when(a.done_at) : a.state === 'ban' ? [el('span', 'bad', a.ban_why || ''), el('span', 'sub', ' ' + when(a.ban_at))] : a.in_game ? [(a.char || '?') + ' Lv.' + (a.level || '?') + ' · ' + (a.map_name || ''), afk != null && a.done >= v.rule.chars ? el('span', 'good', ' · 마을 대기 ' + afk + '/' + v.rule.afk_min + '분') : null] : a.running ? el('span', 'warn', '로그인 중' + (a.tries ? ' (켜기 ' + a.tries + '/' + v.rule.tries + ')' : '')) : a.state === 'run' ? el('span', 'muted', a.launch_err ? '켜기 안 됨: ' + a.launch_err : '켜기를 기다려요' + (a.tries ? ' (' + a.tries + '/' + v.rule.tries + ')' : '')) : el('span', a.wait ? 'warn' : 'muted', a.wait || '자리를 기다려요');
    const ops = el('div', 'row');
    if (a.state === 'rest') ops.append(btn('바로 이어 하기', () => { if (confirm((a.name || '#' + a.id) + '를 ' + v.rule.trade_h + '시간을 안 기다리고 대기에 넣을까요?')) act('accounts/state', { id: a.id, state: 'new' }, '대기에 넣었어요'); }));
    else if (a.state === 'ban' || a.state === 'done') ops.append(...(a.state === 'ban' && !a.ban_ok ? [sure(a)] : []), undo(a));
    else ops.append(btn('완료', () => { if (confirm((a.name || '#' + a.id) + '를 완료로 표시할까요? 켜져 있으면 꺼요.')) act('accounts/state', { id: a.id, state: 'done' }, '완료로 표시했어요'); }), btn('밴', () => { if (confirm((a.name || '#' + a.id) + '를 밴으로 표시하고 프록시를 격리할까요?')) act('accounts/state', { id: a.id, state: 'ban' }, '밴으로 표시했어요'); }, 'danger'));
    return el('tr', '', el('td', '', name(a), a.gone ? el('span', 'sub', ' · Violet에서 없어짐') : null), el('td', '', tag(cls, text)), el('td', 'num', a.pc ? String(a.pc) : a.was_pc ? el('span', 'muted', '(' + a.was_pc + ')') : ''), el('td', 'num', a.state === 'run' || a.running || a.state === 'ban' ? a.proxy || el('span', 'muted', a.proxy_id ? 'Violet 프록시' : '없음') : el('span', 'muted', '—')),
      el('td', '', el('span', 'chars', a.chars.length ? a.chars.map((c) => { const s = el('span', c.max >= v.rule.level ? 'ok' : '', String(c.max)); s.title = c.name; return s; }) : el('span', 'muted', '아직 없음')), el('span', 'sub', ' ' + a.done + '/' + v.rule.chars)),
      el('td', 'wrap', nowCell), el('td', 'num', a.first15_at ? [when(a.trade_at), el('span', trade ? 'sub' : 'good', trade ? ' · ' + trade + ' 남음' : ' · 지남')] : el('span', 'muted', '—')), el('td', '', ops));
  }), A.length ? '맞는 계정이 없어요.' : '타워가 Violet 계정 목록을 보내면 여기에 나와요.');

  const PX = { hold: ['bad', '격리'], dup: ['warn', '겹침'], used: ['info', '쓰는 중'], free: ['good', '쉬는 중'], managed: ['muted', 'Violet 프록시'] }, order = ['hold', 'dup', 'free', 'used', 'managed'], nameOf = new Map(A.map((a) => [a.id, a.name || '#' + a.id]));
  $('px-line').textContent = v.violet_at ? '게임이 보낸 목록 · ' + ago(v.violet_at, now) : '게임 연락이 아직 없어요';
  table($('proxies'), ['프록시', '상태', '쓰는 계정', '격리', ''], v.proxies.slice().sort((x, y) => order.indexOf(x.state) - order.indexOf(y.state) || x.key.localeCompare(y.key, undefined, { numeric: true })).map((x) => el('tr', '',
    el('td', 'num', x.key, x.id == null ? el('span', 'sub', ' · Violet에 없음') : null), el('td', '', tag(...PX[x.state])), el('td', '', x.accounts.map((id) => nameOf.get(id) || '#' + id).join(', ')),
    el('td', 'wrap', x.hold ? [x.hold.why, el('span', 'sub', ' · ' + when(x.hold.at))] : ''),
    el('td', '', x.hold ? btn('격리 풀기', () => { if (confirm(x.key + ' 격리를 풀까요? 다시 계정에 붙일 수 있게 돼요.')) act('proxies/release', { key: x.key }, '격리를 풀었어요'); }) : x.managed ? '' : btn('격리', () => { if (confirm(x.key + '를 격리할까요? 새 계정에 붙이지 않아요.')) act('proxies/hold', { key: x.key }, '격리했어요'); }, 'danger')))), '타워가 Violet 프록시 목록을 보내면 여기에 나와요.');

  const EV = { ban: ['bad', '밴'], done: ['good', '완료'], level: ['info', '레벨'], seat: ['muted', '자리'], launch: ['warn', '켜기'], tower: ['warn', '타워'], pc: ['muted', 'PC'] };
  // 꺼진 기록: 10분 안에 이어서 꺼진 것끼리 묶어서, 겹치는 맵 · 채널을 보여 줘요
  const offs = v.offs.slice().sort((x, y) => new Date(y.at) - new Date(x.at)), waves = [];
  for (const o of offs) { const w = waves[waves.length - 1]; if (w && new Date(w[w.length - 1].at) - new Date(o.at) <= 600000) w.push(o); else waves.push([o]); }
  const most = (w, k) => { const c = new Map(); for (const o of w) if (o[k] != null) c.set(o[k], (c.get(o[k]) || 0) + 1); return [...c].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([n, m]) => n + ' ' + m + '개').join(', ') || '모름'; };
  $('offs-line').replaceChildren(...waves.filter((w) => w.length > 1).slice(0, 5).map((w) => el('div', '', when(w[w.length - 1].at) + ' ~ ' + when(w[0].at).slice(6) + ' · 몰려서 ' + w.length + '개 · 채널: ' + most(w, 'channel') + ' · 맵: ' + most(w, 'map'))));
  table($('offs'), ['꺼진 때', '계정', 'PC', '캐릭터', '맵', '채널', '프록시', '켜져 있던 시간', '그 뒤'], offs.slice(0, 100).map((o) => el('tr', '', el('td', '', when(o.at)), el('td', '', o.tag), el('td', '', o.pc || ''), el('td', '', (o.char || '') + ' Lv.' + (o.level || '?')), el('td', 'wrap', o.map || '모름'), el('td', '', o.channel == null ? '모름' : String(o.channel)), el('td', '', o.proxy || '—'), el('td', '', o.up == null ? '모름' : o.up < 60 ? o.up + '분' : Math.floor(o.up / 60) + '시간 ' + (o.up % 60) + '분'), el('td', '', o.end === 'back' ? tag('good', '다시 들어감') : o.end === 'ban' ? tag('bad', '밴 의심') : tag('muted', '확인 중')))), '아직 없어요.');

  $('events').replaceChildren(...(v.events.length ? v.events.map((e) => { const [c, t] = EV[e.kind] || ['muted', e.kind]; return el('div', '', el('time', '', when(e.at)), el('span', 'k ' + c, t), el('span', '', e.text)); }) : [el('p', 'empty', '아직 없어요.')]));
  const url = v.log_path ? location.origin + v.log_path : '';
  $('log-url').textContent = url || '서버에 루아 토큰이 없어서 받을 수 없어요'; $('log-copy').hidden = !url; $('log-copy').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('주소를 복사했어요'); } catch { prompt('이 주소를 복사해 주세요', url); } };
  $('log-line').textContent = v.logs.length ? '마지막 ' + ago(v.logs[0].at, now) : ''; $('log-clear').hidden = !v.logs.length;
  $('logs').replaceChildren(...(v.logs.length ? v.logs.map((l) => el('div', '', el('time', '', when(l.at) + kst(l.at).slice(16, 19)), el('span', '', l.text))) : [el('p', 'empty', '아직 받은 로그가 없어요. 주소를 넣고 「시험 전송」을 눌러 보세요.')]));
}
async function load() { try { V = await api('all'); draw(); } catch (e) { toast(e.message, true); } }
$('lua').addEventListener('click', async (e) => { if (!token) return; e.preventDefault(); try { const r = await fetch('/api/tower', { headers: { Authorization: 'Bearer ' + token } }); if (!r.ok) throw new Error('받기 안 됨 ' + r.status); const u = URL.createObjectURL(await r.blob()), a = el('a'); a.href = u; a.download = 'vcw_tower.lua'; a.click(); URL.revokeObjectURL(u); } catch (x) { toast(x.message, true); } });
$('pc-add').addEventListener('submit', (e) => { e.preventDefault(); const no = Number($('pc-no').value), s = $('pc-seats').value.trim(); if (!no) return toast('PC 번호를 넣어 주세요', true); act('pcs/save', { no, ...(s ? { seats: Number(s) } : {}) }, 'PC ' + no + '번을 넣었어요'); $('pc-no').value = ''; $('pc-seats').value = ''; });
$('log-clear').addEventListener('click', () => { if (confirm('받은 봇 로그를 모두 비울까요?')) act('logs/clear', {}, '비웠어요'); });
$('q').addEventListener('input', () => V && draw());
load(); setInterval(load, 10000);
