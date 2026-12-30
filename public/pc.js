// PC: PC마다 타워 · 에이전트 · 헬퍼 · 메모리 (누르면 펼쳐서 할 일과 기록) · 새 PC 설치 · 받기 (예전 DOWNLOAD 탭)
// 타워 (형 2026-12-17: 총괄 타워 하나만): 자기 타워가 1분 안에 연락했으면 그 타워, 아니면 총괄 타워(가장 작은 번호)가 맡아요
function towerTag(p, pre) {
  const live = p && p.tower_at && Date.now() - new Date(p.tower_at).getTime() < 60000;
  if (live) return el('span', 'good', pre + 'v' + (p.tower_v || '?') + ' · ' + ago(p.tower_at, Date.now()));
  if (p && p.driver) return el('span', 'good', '총괄 타워(PC ' + p.driver + ')가 맡음');
  return el('span', 'muted', p && p.tower_at ? pre + '꺼짐 · ' + ago(p.tower_at, Date.now()) : '타워 없음');
}
// 헬퍼 (형 2026-12-17: PC마다 서포터, 정말 문제가 있을 때만 깨어남): 1분마다 연락, 에이전트를 지키고, 서포터가 깨어나 있으면 표시
function helperTag(h) {
  if (!h) return el('span', 'muted', '헬퍼 없음');
  const t = '헬퍼 v' + (h.v || '?') + ' · ' + ago(h.at, Date.now());
  if (h.lost || Date.now() - new Date(h.at).getTime() > 180000) return el('span', 'bad', t + ' · 끊김');
  if (h.updating) return el('span', 'warn', t + ' · 새 버전으로 바꾸는 중 (' + h.updating + ')');
  if (h.bad) return el('span', 'bad', t + ' · 새 버전으로 못 바꿈: ' + h.bad);
  if (h.restarting || !h.alive) return el('span', 'warn', t + ' · 에이전트 다시 켜는 중');
  if (h.waking || h.asked) return el('span', 'warn', t + ' · 서포터 ' + (h.waking ? '살펴보는 중' : '깨우는 중'));
  return el('span', 'good', t + (h.claude ? '' : ' · Claude 없음'));
}
// 에이전트 (형 2026-12-17: 켜기 담당): 켜기를 받을 수 있으면 초록, 연락은 되는데 로그인 · 컴퓨터가 안 되면 주황, 끊겼으면 빨강
function agentTag(a, h) {
  if (!a) return el('span', 'muted', '에이전트 없음');
  const t = '에이전트 v' + (a.v || '?') + ' · ' + ago(a.at, Date.now());
  if (a.lost || Date.now() - new Date(a.at).getTime() > 60000) return el('span', 'bad', t + ' · 끊김');
  if (a.dup) return el('span', 'bad', t + ' · 같은 번호 에이전트가 둘');
  if (a.note === 'firefox') return el('span', 'warn', t + ' · Firefox 다시 여는 중');
  if (!a.login) return el('span', 'warn', t + ' · Violet 로그인 필요' + (/^login: /.test(a.note || '') ? ' (' + a.note.slice(7) + ')' : ''));
  if (!a.online) return el('span', 'warn', t + ' · 컴퓨터 ' + (a.computer || '?') + ' 오프라인');
  if (a.old) return el('span', 'warn', t + (h && h.bad ? ' · 새 버전 ' + a.old + '은 안 됨, 예전 것으로 도는 중' : h && h.auto ? ' · 새 버전 ' + a.old + ': 저절로 바뀌어요' : ' · 새 버전 ' + a.old + '으로 바꿔 주세요'));
  return el('span', 'good', t + ' · 켜기 담당' + (a.queue ? ' (' + a.queue + '개 처리 중)' : ''));
}
const short = (x) => { x.title = x.textContent; x.textContent = x.textContent.replace(/^(에이전트|헬퍼) /, ''); return x; };   // 표에서는 칸 이름이 있으니 앞말을 빼요
const rank = (x) => ['bad', 'warn', 'muted', 'good'].indexOf(x.className);   // 정렬: 문제 있는 것부터
const heat = (x) => (x > .9 ? '#F05252' : x > .75 ? '#E3A33B' : '#4C8DFF');
const careOfPc = (v, p) => { const a = (v.raw.agents || []).find((x) => String(x.pc) === p.name); return a && a.care && a.care.limit != null ? a.care : null; };

function pcEdit(v, p) {
  const { raw } = v, box = el('div', 'tedit'), hp = (raw.helpers || []).find((x) => String(x.pc) === p.name), ag = (raw.agents || []).find((x) => String(x.pc) === p.name), live = hp && !hp.lost, ts = raw.tracks.filter((t) => String(t.pc) === p.name).sort(trackOrder), c = careOfPc(v, p);
  const down = (text, href, title) => { const a = el('a', 'btn sm', text); a.href = href + encodeURIComponent(p.name); a.setAttribute('download', ''); if (title) a.title = title; return a; };
  const wake = btn('서포터 깨우기', '', () => { const why = prompt('PC ' + p.name + ' 서포터에게 무엇을 살펴 달라고 할까요?', '상태 확인'); if (why) act('helpers/wake', { pc: Number(p.name), why }, '다음 헬퍼 연락 때(1분 안) 깨어나요'); }); wake.disabled = !live; wake.title = '그 PC의 Claude Code가 깨어나 살펴보고 보고해요';
  box.append(row(down('설치 키트 받기', '/api/kit?pc='), down('타워 루아 받기', '/api/tower?pc=', 'PC ' + p.name + '번과 토큰이 채워진 vcw_tower.lua (v' + ((raw.lua || {}).tower || '?') + '). Violet 스크립트 폴더에 넣고, 타워용 게임 프로필에서 켜 주세요. 타워는 한 PC(보통 PC 1)에만 둬요'),
    // 헬퍼 0.2.0부터는 새 버전이 저절로 들어가요. 그 전 헬퍼가 있는 PC는 업데이트 파일 한 번, 헬퍼가 없는 PC는 에이전트만
    !hp || !hp.auto ? down(hp ? '업데이트 받기' : '에이전트만 받기', hp ? '/api/update?pc=' : '/api/agent?pc=', hp ? '그 PC에서 받아 더블클릭 한 번. 게임과 Violet 로그인은 그대로예요. 그 뒤로는 새 버전이 저절로 들어가요' : '') : null,
    live && hp.auto ? btn('에이전트 다시 켜기', '', () => { if (confirm('PC ' + p.name + ' 에이전트를 껐다 켤까요? 게임은 안 꺼져요.')) act('helpers/restart', { pc: Number(p.name) }, '1분 안에 다시 켜요'); }) : null,
    live && hp.auto && hp.bad ? btn('다시 업데이트', '', () => act('helpers/update', { pc: Number(p.name) }, '1분 안에 다시 해 봐요')) : null, wake, el('i', 'sep'),
    btn('번호 바꾸기', '', () => { const n = prompt('PC ' + p.name + '의 새 번호'); if (n) act('pcs/upsert', { rows: [{ no: n, _from: p.no, memo: p.memo }] }, 'PC ' + n + '번으로 바꿨어요'); }),
    btn('메모', '', () => { const m = prompt('PC ' + p.name + ' 메모', p.memo || ''); if (m != null) act('pcs/upsert', { rows: [{ no: p.no, memo: m }] }); }),
    btn('지우기', 'danger', () => { if (confirm('PC ' + p.name + '를 지울까요?')) act('pcs/delete', { names: [p.name] }, '지웠어요'); })));
  box.append(el('p', 'sub', 'TRACK: ' + (ts.map((t) => t.code).join(', ') || '없음')));
  if (c) box.append(el('p', 'sub', '남은 램 ' + c.free + '/' + c.ram + 'GB · 메이플 ' + c.games + '개 · 에이전트가 켜진 뒤 최소화한 창 ' + c.min + '개, 끈 시험 브라우저 ' + c.closed + '개' + (c.note === 'admin' ? ' · 창 최소화 안 됨 (관리자 권한 없음)' : '') + ' · ' + ago(c.at, v.now)));
  const rep = hp && hp.reports && hp.reports[hp.reports.length - 1], log = (title, list) => { const d = el('details', 'trail'); d.open = true; d.append(el('summary', 'sub', title), ...list.map((x) => el('div', '', x))); return d; };
  if (rep) box.append(log('서포터 보고 · ' + when(rep.at) + (rep.why ? ' · ' + rep.why : ''), rep.text.split('\n')));
  if (ag && ag.log && ag.log.length) box.append(log('에이전트 기록', ag.log));
  return box;
}
function drawPc(v) {
  // VCW에 없는 PC 번호로 연락하는 타워: 바로 넣을 수 있게 (넣기 전에는 타워가 아무 일도 못 받아요)
  let kn = $('pc-knocks'); if (!kn) { kn = el('div', ''); kn.id = 'pc-knocks'; $('pc-rows').before(kn); }
  kn.replaceChildren(...(v.raw.knocks || []).map((k) => row(el('span', 'warn', 'PC ' + k.pc + ' 타워(v' + (k.v || '?') + ')가 연락하고 있는데 VCW에 PC ' + k.pc + '번이 없어요 · ' + ago(k.at, v.now)), btn('PC ' + k.pc + ' 넣기', '', () => act('pcs/upsert', { rows: [{ no: k.pc }] }, 'PC ' + k.pc + '번을 넣었어요. 다음 타워 연락(10초)부터 일을 줘요')))));
  const { raw } = v, of = (p) => raw.tracks.filter((t) => String(t.pc) === p.name), ag = (p) => (raw.agents || []).find((x) => String(x.pc) === p.name), hp = (p) => (raw.helpers || []).find((x) => String(x.pc) === p.name), on = (p) => of(p).filter((t) => playing(v, t)).length;
  grid($('pc-rows'), { id: 'pc', key: (p) => p.name, rows: raw.pcs, sort: ['no', 1], empty: 'PC가 아직 없어요. 「+ PC 넣기」로 넣고, 그 줄을 눌러 「타워 루아 받기」로 받은 루아를 Violet에 올려 주세요.', open: ui.openPcs, expand: (p) => pcEdit(v, p), cols: [
    { k: 'no', t: 'PC', get: (p) => p.no, cell: (p) => [el('span', 'pcno', p.name), p.memo ? el('span', 'sub', ' ' + p.memo) : null] },
    { k: 'on', t: '켜진 게임', get: on, d: -1, cell: (p) => { const n = on(p), t = of(p).length; return meter(t ? n / t : 0, n + ' / ' + t, n >= t ? '#3FB950' : '#E3A33B', 'TRACK ' + t + '개 중 지금 게임이 켜진 수'); } },
    { k: 'mem', t: '메모리', get: (p) => { const c = careOfPc(v, p); return c ? c.used / c.limit : null; }, d: -1, hint: '예약된 메모리 / 쓸 수 있는 전부 (램 + 가상 메모리)', cell: (p) => { const c = careOfPc(v, p); return c ? meter(c.used / c.limit, Math.round(c.used) + '/' + Math.round(c.limit) + 'GB', c.low ? '#F05252' : heat(c.used / c.limit)) : el('span', 'muted', '—'); } },
    { k: 'cpu', t: 'CPU', get: (p) => { const c = careOfPc(v, p); return c ? c.cpu ?? null : null; }, d: -1, cell: (p) => { const c = careOfPc(v, p); return c && c.cpu != null ? meter(c.cpu / 100, Math.round(c.cpu) + '%', heat(c.cpu / 100)) : el('span', 'muted', '—'); } },
    { k: 'tower', t: '타워', get: (p) => rank(towerTag(p, '')), cell: (p) => towerTag(p, '') }, { k: 'agent', t: '에이전트', get: (p) => rank(agentTag(ag(p), hp(p))), cell: (p) => short(agentTag(ag(p), hp(p))) }, { k: 'helper', t: '헬퍼', get: (p) => rank(helperTag(hp(p))), cell: (p) => short(helperTag(hp(p))) }] });

  /* 받기 */
  const L = raw.logs || { rec: true, days: [] };
  $('log-toggle').textContent = L.rec ? '기록 끄기' : '기록 켜기'; $('log-toggle').classList.toggle('danger', L.rec);
  grid($('log-days'), { id: 'logs', key: (d) => d.day, rows: L.days, sort: ['day', -1], page: 10, empty: L.rec ? '아직 기록이 없어요' : '행동 기록이 꺼져 있어요', cols: [{ k: 'day', t: '날짜', get: (d) => d.day, d: -1, cell: (d) => el('b', '', d.day) }, { k: 'size', t: '크기', get: (d) => d.size, d: -1, n: 1, cell: (d) => kb(d.size) }, { k: 'st', cell: (d) => el('span', 'muted', d.gz ? '압축' : '오늘 쌓는 중') }, { k: 'get', n: 1, cell: (d) => btn('받기', '', () => getLog(d.day)) }] });
  grid($('dl-rows'), { id: 'dl', key: (d) => d.n, rows: DL, sort: null, cols: [{ k: 'n', t: '이름', get: (d) => d.n, cell: (d) => el('b', '', d.n) }, { k: 'for', t: '쓰는 곳', get: (d) => d.g, cell: (d) => d.g }, { k: 'd', t: '설명', get: (d) => d.d, c: 'wrap' }, { k: 'src', t: '받는 곳', get: (d) => (d.out ? '공식 사이트' : '여기'), cell: (d) => (d.out ? el('span', 'muted', '공식 사이트') : '여기') },
    { k: 'get', n: 1, cell: (d) => { const a = el('a', 'btn sm', d.out && !d.file ? '사이트 열기' : '받기'); a.href = d.h; if (d.out) { a.target = '_blank'; a.rel = 'noopener noreferrer'; } else a.setAttribute('download', ''); return a; } }] });
}
// 받기 목록. out = 공식 사이트(새 창), file = 공식 설치파일이 바로 받아짐, all = 「전체 받기」에 들어감
const DL = [
  { n: 'Nexon 런처', g: '게임', d: '설치 파일 (NEXON 서명)', h: '/dl/NexonLauncherSetup.exe', all: 1 }, { n: 'Nexon 런처 사이트', g: '게임', d: '새 버전이 필요할 때', h: 'https://www.nexon.com/mscw/landing', out: 1 },
  { n: 'MapleTile', g: '게임', d: '창 자동 배치', h: '/dl/MapleTile.zip', all: 1 }, { n: 'battlement', g: '게임', d: '형이 올린 파일 (battlement.exe)', h: '/dl/battlement.zip', all: 1 },
  { n: 'FixPing', g: 'PC', d: '핑 최적화', h: 'https://fixping.com/download/FixPingSetup.exe', out: 1, file: 1 }, { n: '24122024', g: 'PC', d: '보안 프로그램, 형이 올린 파일', h: '/dl/24122024.rar', all: 1 },
  { n: '리모트티', g: 'PC', d: '원격 접속, 형이 올린 파일', h: '/dl/RemoteT_install.exe', all: 1 }, { n: 'Discord', g: 'PC', d: '음성 채팅, Violet 로그인에도 써요', h: 'https://discord.com/api/download?platform=win', out: 1, file: 1 },
  { n: 'WinRAR', g: 'PC', d: '압축 프로그램', h: 'https://www.win-rar.com/download.html', out: 1 }, { n: '에이전트 (예전 허브용)', g: '옛것', d: '받을 때 서버 토큰이 들어가요', h: '/api/agent/hub' }];
async function getLog(day) {   // 토큰을 실어 받아서 파일로 저장 (링크로는 토큰을 못 실어서)
  try {
    const r = await fetch('/api/logs/' + day, { headers: A.token() ? { Authorization: 'Bearer ' + A.token() } : {}, cache: 'no-store' });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'HTTP ' + r.status);
    const name = (/filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '') || [])[1] || 'vcw-log-' + day + '.jsonl', a = el('a'); a.href = URL.createObjectURL(await r.blob()); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  } catch (e) { toast('받기 안 됨: ' + e.message, true); }
}
$('log-toggle').addEventListener('click', () => { const on = !((V.view() || {}).raw || {}).logs?.rec; if (on || confirm('행동 기록을 끌까요?\nhyeong AIO가 기록을 보내지 않고, 쌓인 파일은 그대로 남아요.')) act('logs/set', { on }, on ? '행동 기록 켬' : '행동 기록 끔'); });
$('dl-all').addEventListener('click', () => { DL.filter((d) => d.all).forEach((d, i) => setTimeout(() => { const a = el('a'); a.href = d.h; a.setAttribute('download', ''); document.body.append(a); a.click(); a.remove(); }, i * 500)); toast('받기 시작했어요'); });
$('pc-form').addEventListener('submit', async (ev) => { ev.preventDefault(); const f = ev.target.elements; if (await act('pcs/upsert', { rows: [{ no: f.no.value, memo: f.memo.value }] }, 'PC ' + f.no.value + ' 저장')) { ev.target.reset(); $('dlg-pc').close(); } });

/* 실시간 기록 (형 2026-12-29 "바이올렛 로그를 실시간으로"): 캐릭터를 고르면 3초마다 새 줄만 받아 붙여요 */
(() => {
  let id = null, last = 0, busy = false, st = null;
  const box = $('raw-log'), get = async (q) => { const r = await fetch('/api/raw' + q, { cache: 'no-store', headers: A.token() ? { Authorization: 'Bearer ' + A.token() } : {} }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  const BAD = /error|failed|attempt to|died|death|stuck|\[!\]/i, clock = (t) => new Date(t + 9 * 3600e3).toISOString().slice(11, 19);
  function head() {
    $('raw-toggle').textContent = st.on ? '끄기' : '켜기'; $('raw-toggle').classList.toggle('danger', st.on);
    $('raw-sum').textContent = st.on ? (st.cars.length ? '받는 중 ' + st.cars.length + '명' : '켜짐, 아직 온 기록이 없어요') : '꺼짐';
    $('raw-cars').replaceChildren(...st.cars.map((c) => chip(c.name, null, () => { id = c.id; last = 0; box.replaceChildren(); box.hidden = false; tick(); }, c.id === id)));
  }
  async function tick() {
    if (busy || document.hidden || !box.closest('.panel').offsetParent) return; busy = true;
    try {
      st = await get(''); if (id && !st.cars.some((c) => c.id === id)) { id = null; box.hidden = true; } head();
      if (id) {
        const want = id, j = await get('?id=' + id + '&after=' + last + '&n=300'); if (want !== id) return;
        const low = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        box.append(...j.rows.map((r) => el('div', BAD.test(r.s) ? 'bad' : '', clock(r.at) + '  ' + r.s))); last = j.last; while (box.childElementCount > 800) box.firstChild.remove(); if (low) box.scrollTop = box.scrollHeight;
      }
    } catch (e) { $('raw-sum').textContent = '못 읽었어요 (' + e.message + ')'; } finally { busy = false; }
  }
  $('raw-toggle').addEventListener('click', () => act('raw/set', { on: !(st && st.on) }, (j) => (j.on ? '켰어요. 켜져 있는 게임은 15초 안에 보내기 시작해요' : '껐어요')).then(tick));
  setInterval(tick, 3000);
})();
