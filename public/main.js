// MAIN: 지금 숫자 · 할 일 · PC · 최근 일. 봇 상태 읽기(botPlace), 할 일 모으기(todos), 캐릭터 카드(carCard)는 다른 탭도 같이 써요
const botFresh = (c, now) => !!(c.seen_at && now - new Date(c.seen_at).getTime() < 120000);
const playing = (v, t) => { const r = v.runningNow.get(t.name), c = r && v.carBy.get(r.car); return !!(c && botFresh(c, v.now) && !c.lost_at); };   // 이 TRACK의 게임이 켜져서 움직이는 중 (응답 없이 멈춘 것은 빼요). MAIN · PC 탭이 같은 수를 쓰게
const profs = (v) => v.profs || (v.profs = new Map(((v.raw.violet || {}).profiles || []).map((p) => [p.id, p])));   // Violet 프로필 (타워가 보낸 것)
const isOn = (v, c) => { const p = profs(v).get(c.violet_id); return !!(p && p.running) && !halted(v); };
const SLOW_WHY = (no) => '끄기가 10분 넘게 안 통해요. PC ' + no + ' 작업 관리자에서 그 게임을 꺼 주세요';
function offText(c, on) {
  if (S.stuckOff(c)) return ['안 꺼짐', 'bad', SLOW_WHY((c.off || c.kill).slow)];
  if (c.off) return on ? ['끄는 중', 'warn', '형이 꺼 둠'] : ['꺼 둠', 'muted', '「켜기」를 누를 때까지 안 켜요' + (c.track ? '. 이 캐릭터 차례에는 그 TRACK이 쉬어요' : '')];
  return ['껐다 켜는 중', 'warn', c.kill.why + '. 꺼지고 1분 30초 뒤 다시 켜요'];
}
// hyeong AIO가 보고한 하는 일(doing)과 로그인을 미루는 까닭(hold)의 이름
const DOES = { hunt: '사냥', kpq_runner: 'KPQ', meso_farm: '메소 모으기', fm_buyer: '자유시장', frame: '준비 중', paused: '멈춤 (F8)', off: '사냥 꺼짐', errors: '오류로 멈춤' };
const HOLDS = { gm_evade: 'GM 피하는 중', stay_logged_out: '로그아웃 유지', break: '쉬는 시간', sleep: '자는 시간', daily_cap: '하루 시간 다 씀', stopped: '멈추는 레벨에 닿음' };
const doesOf = (c) => (c.doing ? DOES[c.doing] || c.doing : '준비 중');
const working = (v, c) => botFresh(c, v.now) && !c.lost_at && c.stage === 'field' && !['paused', 'off', 'errors'].includes(c.doing);   // 지금 게임 안에서 일하는 봇
// hyeong AIO 상태 상자의 값 (c.live, 서버 liveSeen). 15초마다 새로 오고, 끊기거나 멈춘 봇의 것은 안 보여요
const liveOf = (v, c) => (c.live && botFresh(c, v.now) && !c.lost_at ? c.live : null);
const HOW = ['hyeong AIO', 'hyeong AIO + Kite', '바이올렛 기본'], GODS = ['끔', '항상 켬', '아무도 없을 때만', '켰다 껐다'], MARKS = { O: '완료', '-': '하는 중', X: '아직', N: '끔' };
const kilo = (n) => (Math.abs(n) >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : Math.abs(n) >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(Math.round(n)));
const soon = (v, t) => { const s = Math.ceil((new Date(t).getTime() - v.now) / 1000), m = Math.ceil(s / 60); return s <= 0 ? '곧' : s < 60 ? s + '초 뒤' : m < 60 ? m + '분 뒤' : Math.floor(m / 60) + '시간 ' + m % 60 + '분 뒤'; };
const statusOf = (v, c) => { const L = liveOf(v, c); return L && L.s ? L.s + (L.due && new Date(L.due).getTime() > v.now ? ' (' + soon(v, L.due) + ')' : '') : ''; };   // 상태 문구
const perHour = (r, k) => (r && r[k] != null ? r[k] * 60 / r.n : null), low = (b) => b.hp < 10 || b.mp < 10;
// [이름, 짧은 글 (MAIN 줄), 긴 글 (카드), 색]. 값이 없는 것은 빠져요
function liveRows(v, c) {
  const L = liveOf(v, c); if (!L) return [];
  const r = L.rate, b = L.bag, q = L.q, s = L.set, out = [], add = (t, a, z, k) => { if (a || z) out.push([t, a, z || a, k || '']); }, join = (...x) => x.filter(Boolean).join(' · ');
  if (L.kpq) add('KPQ', L.kpq, join(L.kpq, L.kpq_last));
  if (L.gfa) add('장공', /^(완료|꺼짐)/.test(L.gfa) ? '' : L.gfa.split(' · ')[0], L.gfa, /필요|쉬는/.test(L.gfa) ? 'warn' : '');
  if (q && q.all) add('퀘스트', q.done < q.all ? q.done + '/' + q.all : '', join(q.done + '/' + q.all + ' 완료', q.on.length ? '하는 중: ' + q.on.join(', ') : ''));
  if (r) add('시간당', '메소 ' + kilo(perHour(r, 'm')) + ' · 경험치 ' + kilo(perHour(r, 'x')), '메소 ' + kilo(perHour(r, 'm')) + ' · 경험치 ' + kilo(perHour(r, 'x')) + (r.n < 60 ? ' (최근 ' + r.n + '분으로 계산)' : ''));
  if (b) add('물약', 'HP ' + num(b.hp) + ' · MP ' + num(b.mp), join('HP ' + num(b.hp), 'MP ' + num(b.mp), b.star ? '표창 ' + num(b.star) : '', '귀환 주문서 ' + num(b.scroll), b.food ? '펫 먹이 ' + num(b.food) : ''), low(b) ? 'warn' : '');
  if (L.hop || L.mv) add('이동', join(L.hop ? '채널 ' + soon(v, L.hop) : '', L.mv ? '맵 ' + soon(v, L.mv) : '').replace(/ 뒤(?= )/, ''), join(L.hop ? '채널 ' + soon(v, L.hop) : '', L.mv ? '사냥터 ' + soon(v, L.mv) : ''));
  if (L.hp != null) add('몸 상태', '', join('HP ' + L.hp + '%', L.mp != null ? 'MP ' + L.mp + '%' : '', L.xp != null ? '경험치 ' + Math.floor(L.xp) + '%' : ''), L.hp < 20 ? 'warn' : '');
  if (L.dumb && window.dumbText) add('덤브액션', '', dumbText(L.dumb));
  if (s) add('켜 둔 설정', '', join(HOW[s.by] || '', 'KPQ ' + (s.kpq ? '켬' : '끔'), '갓모드 ' + (GODS[s.god || 0] || s.god), s.max ? s.max + '레벨에서 멈춤' : '멈추는 레벨 없음'), s.max ? 'warn' : '');
  return out;
}
/* 목표 퀘스트 (형 2026-12-26): 한 계정이 끝내야 하는 KPQ · 넬라 · 제인, 장공은 선택. c.goal은 서버에 남아서 게임이 꺼져도 보여요 */
const gfaAll = (v) => !!v.raw.terms.gfa, goalN = (v, c) => { const all = S.needs(c, gfaAll(v)).length; return [all - S.goalLeft(c, gfaAll(v)).length, all]; };
const goalMark = (c, k) => { const g = c.goal || {}, m = g[k]; return k === 'nella' && g.n && m !== 'O' ? g.n + '/3' + (m === 'N' ? ', 꺼짐' : '') : m ? MARKS[m] : '모름'; };
const kpqLate = (c) => (c.level || 0) > S.KPQ_LV[1] && !!c.goal && c.goal.kpq !== 'O';   // KPQ 레벨(21~30)을 넘겨 버림
const kpqReady = (v, c) => botFresh(c, v.now) && !c.lost_at && c.stage === 'field' && !!c.goal && ['X', '-'].includes(c.goal.kpq) && c.level >= S.KPQ_LV[0] && c.level <= S.KPQ_LV[1];
function goalCell(v, c) {   // 2/3, 다 끝내면 초록
  if (!c.goal) return el('span', 'muted', '—');
  const [n, all] = goalN(v, c), s = el('span', n === all ? 'good' : kpqLate(c) ? 'warn' : '', n + '/' + all); s.title = goalText(v, c); return s;
}
const goalText = (v, c) => { const need = new Set(S.needs(c, gfaAll(v)).map(([k]) => k)); return S.QUESTS.map(([k, t]) => t + (need.has(k) ? '' : ' (선택)') + ' ' + goalMark(c, k)).join(' · ') + (kpqLate(c) ? '. KPQ 레벨(21~30)을 넘겼어요' : ''); };
// 지금 어디서 무엇을 하는지: [글, 색, 자세히]. 무엇을 할지는 hyeong AIO가 정하고, 여기는 보고 온 것을 보여 주기만 해요
function botPlace(v, c) {
  if (c.off || c.kill) return offText(c, isOn(v, c));
  if (c.attention) { const w = c.attention.why || '', t = /(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d) UTC/.exec(w); return [t ? '정지됨, ' + when(Date.UTC(t[3], t[1] - 1, t[2], t[4], t[5])) + '에 풀림' : /^켜기/.test(w) ? '안 켜짐 (' + w.split(' (')[0] + ')' : '확인 필요', 'bad', w]; }
  if (!botFresh(c, v.now)) {
    if (halted(v)) return ['꺼져 있음', 'muted', '타워가 꺼져 있어서 아무것도 안 켜요'];
    if (c.gone_at && !c.run_since && v.now - new Date(c.gone_at).getTime() < 100000) return ['곧 다시 켜요', 'muted', '게임이 꺼져서 1분 30초 뒤 다시 켜요'];
    if (c.launch && c.launch.ok !== false && v.now - new Date(c.launch.at).getTime() < 180000) return ['켜는 중', 'muted'];
    const fresh = !c.level && c.track && (v.raw.fresh_at || {})[c.track.pc];
    if (fresh && new Date(fresh).getTime() > v.now) return ['새 캐릭터 순서 기다림', 'muted', '새 캐릭터는 한 맵에 몰리지 않게 PC마다 1분~2분 30초에 하나씩 켜요'];
    return ['연락 없음', 'bad'];
  }
  const lost = c.lost_at ? Math.round((v.now - new Date(c.lost_at).getTime()) / 60000) : 0;
  if (lost) return ['멈춤 ' + (lost >= 60 ? Math.floor(lost / 60) + '시간 ' : '') + lost % 60 + '분째', 'bad', '게임은 켜져 있는데 응답이 없어요. VCW가 저절로 껐다 켜요 (한 PC에 여럿이 같이 멈추면 40분까지 기다려요)'];
  const say = (c.say || []).join(' · ');
  if (c.stage !== 'field') return c.hold ? [HOLDS[c.hold.why] || '로그인 기다림', 'warn', 'hyeong AIO가 로그인을 미루고 있어요' + (c.hold.until ? ', ' + when(c.hold.until) + '까지' : '')] : ['로그인 중', say ? 'warn' : 'muted', say || undefined];
  const now = c.map_name || '맵 ' + c.map;
  if (c.doing === 'paused') return ['멈춤 (F8)', 'warn', '게임에서 F8로 멈춘 것이에요. 다시 F8을 누르면 이어서 해요. 지금 ' + now];
  if (c.doing === 'off') return ['사냥 꺼짐', 'bad', 'hyeong AIO 메뉴에서 사냥이 꺼져 있어요. 지금 ' + now];
  if (c.doing === 'errors') return ['오류로 쉬는 중', 'bad', 'hyeong AIO가 오류가 이어져서 쉬고 있어요. 20분 넘게 그대로면 껐다 켜요'];
  if (say) return [now, 'warn', say];
  const st = statusOf(v, c);
  return c.doing === 'hunt' ? [now, 'good', st || '사냥 중'] : [doesOf(c) + ' · ' + now, 'muted', st || doesOf(c)];
}
// 봇 수는 숫자만, 색으로: 초록 사냥 중 · 주황 봐 줄 것 · 회색 그 밖 (형 12-18 "봇10 보단 그냥 숫자만 컬러 바꿔서")
function botNums(hunt, warn, idle) {
  const out = [[hunt, 'go', '사냥 중'], [warn, 'way', '봐 주세요'], [idle, 'idle', '다른 일']].filter(([n]) => n).map(([n, c, t]) => { const b = el('b', c, String(n)); b.title = t + ' ' + n; b.setAttribute('aria-label', b.title); return b; });
  return out.length ? out : [el('b', 'idle', '0')];
}
const numsOf = (v, cs) => { const k = cs.map((c) => botPlace(v, c)[1]); return botNums(k.filter((x) => x === 'good').length, k.filter((x) => x === 'warn' || x === 'bad').length, k.filter((x) => x === 'muted').length); };
// 혼잡도: 같은 채널에서 본 다른 사람 평균 (형 12-18 "붐빔? 용어 이쁜 걸로, 사람이 많은 정도"). 색과 글자를 같이
function crowdTag(avg) {
  if (avg == null) return el('span', 'muted', '아직 모름');
  const [t, c] = avg < .4 ? ['한산', '#3FB950'] : avg < 1 ? ['보통', '#E3A33B'] : ['붐빔', '#F05252'], s = el('span', 'crowd', t); s.style.setProperty('--c', c); s.title = '다른 사람 평균 ' + avg.toFixed(1) + '명'; return s;
}

/* ---------- 할 일: 형이 봐야 하는 것을 한 줄씩 (MAIN · 고장 탭이 같이 씀). { t 이름표, c 색, who, text, at, acts } ---------- */
const RED = '#F05252', ORANGE = '#E3A33B', GREY = '#8B95A5';
const faultMsg = (j) => { const f = j.fault; return '고장 기록: ' + (f.out ? f.out + ' 영구 격리 · ' : '') + (f.stopped.length ? '허가 대기 ' + f.stopped.length + ' · ' : '') + (f.track ? f.track + ' 새로 시작 (' + (f.new_component || 'COMPONENTS 없음') + ')' : ''); };
function attnBtns(c) {
  return [btn('다시', '', () => act('cars/retry', { names: [c.name], what: 'launch' }, nm(c) + ' 다시 켜요 (차례면 다음 타워 연락 때)')),
    btn('격리', 'danger', () => { if (confirm(nm(c) + '를 격리할까요?\nCAR는 OUT(영구), COMPONENTS는 7일 격리, 같은 TRACK 나머지는 허가 대기, TRACK은 다른 COMPONENTS와 쉬는 CAR로 다시 채워요.')) act('cars/quarantine', { names: [c.name], why: '격리: ' + c.attention.why.slice(0, 80) }, faultMsg); })];
}
function rcBtns(c) {   // 격리 해제일 확인에서 정해 줘야 하는 것
  const r = c.rc || {}, again = btn('다시 확인', '', () => act('cars/recheck', { name: c.name, what: 'again' }, nm(c) + ' 다시 확인해요'));
  return r.end === 'ask' ? [btn('영구정지 맞음, 지우기', 'danger', () => { if (confirm(nm(c) + '를 VCW와 Violet에서 모두 지울까요?\nViolet 프로필은 되돌릴 수 없어요.' + (r.text ? '\n앞으로 같은 글이 나오는 계정은 묻지 않고 지워요.' : ''))) act('cars/recheck', { name: c.name, what: 'delete' }, nm(c) + ' 지워요'); }), again] : r.end === 'unclear' ? [again] : [];
}
const link = (c) => { const b = el('button', 'lk', nm(c)); b.type = 'button'; b.addEventListener('click', () => carCard(c.name)); return b; };
function oldLua(v, p) {   // 이 PC에서 지금 도는 루아가 리포와 다르면 (꺼진 CAR의 옛 버전은 빼요)
  const { raw } = v, L = raw.lua || {}, ts = raw.tracks.filter((t) => String(t.pc) === p.name), tn = new Set(ts.map((t) => t.name)), seated = new Set(ts.flatMap((t) => t.cars).filter(Boolean)), out = [];
  const mine = raw.cars.filter((c) => (tn.has(c.home) || seated.has(c.name)) && botFresh(c, v.now));
  if (L.tower && p.driver && p.tower_v && p.tower_v !== L.tower) out.push('타워 ' + p.tower_v + ' → ' + L.tower);
  const lo = [...new Set(mine.map((c) => c.check_v).filter((x) => x && L.check && x !== L.check))]; if (lo.length) out.push('체크 (VCW 체크) ' + lo.join(', ') + ' → ' + L.check);
  return out;
}
const OFFQ = { kpq: 'KPQ가 꺼져 있어요. 21~30레벨에만 하는 퀘스트라, hyeong AIO 메뉴의 KPQ 탭에서 「커닝시티 파티 퀘스트 (KPQ)」를 켜거나 VCW의 KPQ 탭에서 자동을 켜 주세요', nella: '넬라 퀘스트가 꺼져 있어요. hyeong AIO 메뉴의 「Lv17 커닝시티 의뢰」를 켜 주세요', jane: '제인 퀘스트가 꺼져 있어요. hyeong AIO 메뉴의 「Lv20 제인」을 켜 주세요', gfa: '장공이 꺼져 있어요. hyeong AIO 메뉴의 퀘스트에서 장공을 켜 주세요' };
function todos(v) {
  const { raw } = v, out = [], add = (t, c, who, text, at, acts, box) => out.push({ t, c, who, text, at, acts: acts || [], box });
  v.cars.filter((c) => S.asks(c)).forEach((c) => {
    const r = c.rc || {};
    if (c.state === 'OUT') add('격리 확인', RED, link(c), r.end === 'ask' ? '영구정지인지 봐 주세요' : r.why, r.due, rcBtns(c), r.end === 'ask' ? r.text || r.why : null);
    else if (!c.attention) add('안 꺼짐', RED, link(c), SLOW_WHY((c.off || c.kill).slow) + (c.kill ? '. 꺼지면 저절로 다시 켜요' : ''), (c.off || c.kill).at);
    else add('확인 필요', RED, link(c), c.attention.why, c.attention.at, attnBtns(c));
  });
  raw.pcs.forEach((p) => {
    const ag = (raw.agents || []).find((x) => String(x.pc) === p.name), hp = (raw.helpers || []).find((x) => String(x.pc) === p.name), who = 'PC ' + p.name, pc = (t) => btn(t, '', () => go('pc')), w = (text, acts, c) => add('PC', c || ORANGE, who, text, null, acts);
    if (p.held) w('에이전트가 없어서 켜기를 기다려요. 이 PC에 설치 키트를 깔아 주세요', [pc('PC 탭')]);
    if (ag && ag.dup) w('PC ' + p.name + '번으로 연락하는 에이전트가 둘이에요. 다른 PC에 이 번호의 키트가 깔린 거예요. 그 PC에 맞는 키트로 다시 깔고 재부팅해 주세요', [pc('PC 탭')], RED);
    if (ag && !ag.lost && !halted(v)) {
      if (ag.care && ag.care.low) w('메모리가 거의 찼어요 (' + ag.care.used + '/' + ag.care.limit + 'GB). 안 쓰는 프로그램을 꺼 주세요');
      if (ag.note && ag.note !== 'firefox') w('에이전트: ' + (/^login/.test(ag.note) ? 'Violet 로그인이 필요해요 (그 PC의 Firefox 창에서)' + (ag.note.length > 7 ? '. 자동 로그인: ' + ag.note.slice(7) : '') : ag.note));
    } else if (ag && ag.lost && !halted(v)) w('에이전트 연락이 끊겼어요 (마지막 ' + when(ag.at) + ')', [pc('PC 탭')]);
    if (hp && !hp.lost && hp.bad) w('헬퍼가 새 버전으로 못 바꿨어요: ' + hp.bad, [pc('PC 탭')]);
    const old = oldLua(v, p); if (old.length) w('루아를 다시 올려 주세요: ' + old.join(' · ') + ' (리포의 lua 폴더)', [], GREY);
  });
  // hyeong AIO가 형에게 하는 말: 같은 말은 한 줄로 묶어요
  const min = (t) => (t ? (v.now - new Date(t).getTime()) / 60000 : 0), says = new Map(), tell = (c, k, text, color) => { const x = says.get(text) || { k, color, cs: [] }; x.cs.push(c); says.set(text, x); };
  v.cars.filter((c) => botFresh(c, v.now) && !c.off && !c.kill).forEach((c) => {
    const game = c.stage === 'field';
    if (c.worker_v && !c.by) tell(c, '옛 워커', 'hyeong AIO 말고 옛 VCW WORKER가 돌고 있어요. Violet 설정 프로필에서 VCW WORKER와 디유를 끄고 hyeong AIO를 켜 주세요', RED);
    else if (c.hold && c.hold.why === 'stopped') tell(c, '설정', 'Violet 설정의 멈추는 레벨에 닿아서 로그인을 안 해요. 계속하려면 Violet 설정에서 그 레벨을 바꿔 주세요', ORANGE);
    else if (game && c.doing === 'off' && min(c.doing_at) > 5) tell(c, '사냥 꺼짐', 'hyeong AIO 메뉴에서 사냥이 꺼져 있어요. 켜 주세요', ORANGE);
    else if (game && min(c.err_at) > 5) tell(c, '오류', 'hyeong AIO가 오류로 쉬고 있어요. 20분 넘게 그대로면 VCW가 껐다 켜요', ORANGE);
    (c.say || []).forEach((t) => tell(c, '설정', t, ORANGE));
    // 해야 할 퀘스트의 스위치가 꺼져 있으면 (15 전에는 아직 할 것이 아니라 안 말해요)
    if (game && c.goal && ['RUN', 'KEEP GOING'].includes(c.state)) S.needs(c, gfaAll(v)).filter(([k]) => c.goal[k] === 'N' && !(k === 'kpq' && kpqLate(c))).forEach(([k]) => tell(c, '퀘스트', OFFQ[k], ORANGE));
  });
  says.forEach((x, text) => { x.cs.sort((a, b) => cmp(nm(a), nm(b))); add(x.k, x.color, x.cs.length > 3 ? x.cs.length + '개' : x.cs.flatMap((c, i) => [i ? ', ' : '', link(c)]), text, null, x.cs.length > 3 ? [btn('첫 번째 보기', '', () => carCard(x.cs[0].name))] : []); });
  const g = new Map(); v.cars.filter((c) => c.stopped_at).forEach((c) => { const k = c.stopped_why || '고장'; if (!g.has(k)) g.set(k, []); g.get(k).push(c); });
  [...g].sort((a, b) => cmp(a[0], b[0])).forEach(([why, cs]) => { cs.sort((a, b) => cmp(nm(a), nm(b))); add('허가 대기', ORANGE, why, cs.flatMap((c, i) => [i ? ', ' : '', link(c)]), cs[0].stopped_at, [btn(cs.length + '개 허가', '', () => act('cars/permit', { names: cs.map((c) => c.name) }, (j) => j.permitted + '개 허가했어요'))]); });
  const many = (cs) => { cs.sort((a, b) => cmp(nm(a), nm(b))); return cs.length > 3 ? cs.length + '개' : cs.flatMap((c, i) => [i ? ', ' : '', link(c)]); }, seeQ = (k) => btn('보기', '', () => { ui.filter = k; go('racer/car'); });
  const fin = v.cars.filter(CF.goal[1]), late = v.cars.filter(CF.kpqlate[1]);
  if (fin.length) add('퀘스트 끝', '#A371F7', many(fin), '목표 퀘스트를 다 끝냈어요. FINISH로 바꾸면 게임을 끄고 자리를 비워요', null, [btn('FINISH로', '', () => { if (confirm(fin.length + '개를 FINISH로 바꿀까요?\n' + fin.map(nm).join(', ') + '\n게임을 끄고 TRACK 자리를 비워요.')) act('cars/state', { names: fin.map((c) => c.name), state: 'FINISH' }, fin.length + '개 → FINISH'); }), seeQ('goal')]);
  if (late.length) add('KPQ 놓침', ORANGE, many(late), 'KPQ를 못 하고 30레벨을 넘겼어요. KPQ는 21~30레벨에만 해요', null, [seeQ('kpqlate')]);
  const due = v.cars.filter((c) => c.state === 'WAIT' && c.left72 != null && c.left72 <= 0);
  const freed = due.filter((c) => c.trade && c.trade.s === 'open').length, held = due.filter((c) => c.trade && c.trade.until && new Date(c.trade.until).getTime() > v.now).length;
  if (due.length) add('RUN 확인', ORANGE, due.length + '개', '72시간이 지나서 거래 제한이 풀렸는지 볼 차례예요' + (freed || held ? '. hyeong AIO 기록으로는 ' + [freed ? freed + '개 풀림' : '', held ? held + '개 아직' : ''].filter(Boolean).join(', ') : ''), null, [btn('보기', '', () => { ui.filter = 'due'; go('racer/car'); })]);
  return out;
}
function todoRow(x) {
  const r = el('div', 'todo'), mid = el('div'), p = el('span', 'tx'), who = el('b'); p.append(...kids(x.text)); who.append(...kids(x.who)); mid.append(who, p); if (x.box) mid.append(el('p', 'box', x.box));
  r.append(tag(x.t, x.c), mid, el('span', 'sub', when(x.at)), row(...x.acts)); return r;
}

/* ---------- 캐릭터 카드: 끄기 · 켜기 · 고치기 · 자세한 것을 한 창에 ---------- */
// 격리된 계정의 해제일 확인 (형 2026-12-18): 지금 어디까지 왔는지 [글, 색]
function rcText(v, c) {
  const r = c.rc, by = v.comps.find((p) => r && p.name === r.comp), due = r ? Math.max(new Date(r.due).getTime(), by && by.quarantine_until ? new Date(by.quarantine_until).getTime() : 0) : 0;
  if (c.violet_id == null) return ['Violet에 프로필이 없어요', 'sub'];
  if (!r) return ['그때 쓰던 COMPONENTS를 몰라서 확인 못 해요', 'sub'];
  if (r.at) return ['지금 로그인해 보는 중', 'warn'];
  if (r.end === 'delete') return [r.wait || '지우는 중', 'warn'];
  if (r.end === 'ask') return ['영구정지인지 봐 주세요', 'bad'];
  if (r.end) return [r.why, 'bad'];
  return due > v.now ? [(r.still ? '아직 정지, ' : '') + when(due) + '에 확인' + (r.miss ? ' (' + r.miss + '번 못 켬)' : ''), 'sub'] : [r.wait || '곧 확인해요', 'warn'];
}
function rest(c) {   // 남은 시간 하나로: WAIT · SPARE는 72시간, HOLD는 파란 창 시간. [정렬 값, 글, 색]
  if (['WAIT', 'SPARE'].includes(c.state) && c.left72 != null) return c.left72 > 0 ? [c.left72, left(c.left72) + ' 남음', ''] : [0, c.state === 'WAIT' ? '확인 차례' : '72시간 지남', 'warn'];
  if (c.state === 'HOLD' && c.holdLeft != null) return c.holdLeft > 0 ? [c.holdLeft, left(c.holdLeft) + ' 남음', ''] : [0, '다시 확인', 'warn'];
  return [null, '', ''];
}
// 거래 제한: hyeong AIO가 게임 서버의 기록에서 읽은 것 (게임에 들어가 있을 때만 새로 읽어요). [정렬 값, 글, 색, 설명]
const TRADE = { fixed: '확정 · ', longer: '연장 · ', wait: '', review: '심사 중 · 최소 ' };
function tradeOf(v, c) {
  const t = c.trade; if (!t) return [null, '', '', ''];
  const why = 'hyeong AIO가 ' + when(t.at) + '에 읽음', ms = t.until ? new Date(t.until).getTime() - v.now : 0;
  if (t.s === 'open') return [0, '거래 가능', 'good', why];
  if (t.s === 'bad') return [null, '기록을 못 읽음', 'muted', why];
  if (ms > 0) return [ms, (TRADE[t.s] || '') + left(ms) + ' 남음', t.s === 'longer' ? 'warn' : '', why];
  return [1, t.s === 'review' ? '심사 대기' : '시간 끝남, 서버 확인 전', 'warn', why];
}
function flags(v, c) {   // 눈여겨볼 것만
  const out = [], f = (t, cls, title) => { const s = el('span', 'flag ' + (cls || ''), t); if (title) s.title = title; out.push(s); };
  if (c.attention && c.state !== 'OUT') f('확인 필요', 'bad', c.attention.why);
  if (c.stopped_at) f('허가 대기', '', c.stopped_why);
  if (c.off || c.kill) { const [t, , w] = offText(c, isOn(v, c)); f(t, '', w); }
  if (c.make && c.make.ok === false) f('프로필 못 만듦', 'bad', c.make.error); else if (c.violet_id == null && c.make) f('프로필 만드는 중');
  if (c.launch && c.launch.ok === false) f('켜기 안 됨', 'bad', c.launch.error);
  if (c.stop && c.stop.ok === false) f('끄기 안 됨', 'bad', c.stop.error);
  if (c.ext_run) f('따로 켜져 있음', '', '형이 따로 켠 게임이라 TRACK에 안 넣어요');
  if (c.state === 'OUT' && S.asks(c)) f('격리 확인', 'bad', rcText(v, c)[0]);
  if (!c.has_secret && c.violet_id == null) f('비밀값 없음');
  return out;
}
function tagState(v, c) {   // 이름표 = Violet 프로필 이름인지 [글, 색]
  const p = profs(v).get(c.violet_id); if (!c.label) return ['', ''];
  if (!p) return [c.violet_id != null ? '프로필이 안 보여요' : c.make ? '만드는 중' : '프로필 없음', 'muted'];
  return String(p.name || '').trim() === c.label ? (p.auto_relaunch ? ['맞음 · 자동 다시 켜기 켜짐', 'warn'] : ['맞음', 'good']) : p.running ? ['켜져 있어 나중에', 'warn'] : ['맞추는 중', 'warn'];
}
const overText = (c) => '차례는 ' + when(c.kpq_over.at) + '에 끝났어요. 묶어 보낸 KPQ 퀘스트를 마칠 때까지 켜 두고, 다음 캐릭터는 그 뒤에 켜요';
function carCard(name) { const v = V.view(); if (!v || !v.carBy.get(name)) return; ui.card = name; drawCard(v); if (!$('dlg-car').open) $('dlg-car').showModal(); }
function drawCard(v) {
  const c = v.carBy.get(ui.card), d = $('dlg-car'); if (!c) return d.close();
  const on = isOn(v, c), [t, cls, why] = botPlace(v, c), run = c.track && v.runningNow.get(c.track.name), turn = !!(run && run.car === c.name) || !!c.now, say = on || c.off || c.attention || c.kill || turn;
  $('car-head').replaceChildren(el('h2', '', nm(c)), pill(c.state), el('span', 'sub', '레벨 ' + (c.level || 0) + (c.job_k ? ' · ' + c.job_k : '')), ...flags(v, c));
  $('car-now').replaceChildren(on ? '켜져 있음 · ' : '꺼져 있음 · ', el('b', say ? cls : 'muted', say ? t : c.track ? '차례가 아니에요' : 'TRACK에 없어요'), ...(say && why ? [el('span', 'sub', ' ' + why)] : []), ...(run && run.over && run.car === c.name ? [el('span', 'sub', ' ' + overText(c))] : []));
  const go2 = (what, ok) => async () => { d.close(); await act('cars/power', { name: c.name, what }, ok); };
  const line = (label, klass, f, text) => { const r = el('div', 'pline'); r.append(btn(label, klass, f), el('span', 'sub', text)); return r; }, acts = [];
  if (c.violet_id != null && c.state !== 'OUT') {
    if (on && !c.off && !c.kill) acts.push(line('껐다 켜기', '', go2('restart', nm(c) + ' 껐다 켜요'), '1~2분 안에 끄고, 꺼지면 1분 30초 뒤 다시 켜요'));
    if (!on || c.off) acts.push(line('켜기', '', go2('on', (j) => nm(c) + (j.turn ? ' 곧 켜요' : ' 차례가 되면 켜요')), halted(v) ? '지금은 타워가 꺼져 있어서 안 켜져요. 타워가 켜진 뒤 차례가 되면 켜요' : turn ? (c.level ? '지금 차례라 1~2분 안에 켜요' : '지금 차례예요. 새 캐릭터는 PC마다 1분~2분 30초에 하나씩이라 순서가 오면 켜요') : '이 캐릭터 차례가 되면 켜요. 순서는 안 바뀌어요'));
    if (!c.off) acts.push(line('끄기', 'danger', go2('off', nm(c) + ' 꺼 둬요'), '「켜기」를 누를 때까지 꺼 둬요' + (c.track ? '. 이 캐릭터 차례에는 그 TRACK이 쉬어요' : '')));
  }
  if (c.attention && c.state !== 'OUT') acts.push(row(el('span', 'bad', c.attention.why), ...attnBtns(c)));
  if (c.stopped_at) acts.push(row(el('span', 'warn', '허가 대기: ' + (c.stopped_why || '')), btn('허가', '', () => act('cars/permit', { names: [c.name] }, nm(c) + ' 허가했어요'))));
  if (c.make && c.make.ok === false) acts.push(row(el('span', 'bad', '프로필 만들기 안 됨: ' + (c.make.error || '')), btn('다시 만들기', '', () => act('cars/retry', { names: [c.name], what: 'make' }, '다음 타워 연락 때 다시 만들어요'))));
  if (c.launch && c.launch.ok === false && !c.attention) acts.push(row(el('span', 'bad', (c.launch.check ? '체크 ' : '') + '켜기 안 됨: ' + (c.launch.error || '')), btn('다시 켜기', '', () => act('cars/retry', { names: [c.name], what: 'launch' }, '다음 타워 연락 때 다시 켜요'))));
  if (c.state === 'OUT') { const [x, k] = rcText(v, c); acts.push(row(el('span', k, '격리 ' + when(c.out_at) + ' · ' + x), ...rcBtns(c))); if (c.rc && c.rc.end === 'ask') acts.push(el('p', 'box', c.rc.text || c.rc.why)); }
  $('car-acts').replaceChildren(...acts);
  const [, r72, r72c] = rest(c), [ts, tc] = tagState(v, c), L = c.launch, [, tr, trc] = tradeOf(v, c);
  $('car-facts').replaceChildren(...[
    ['자리', c.track ? c.track.code + '-' + c.seat + (c.track.forming ? ' (모이는 중)' : '') : '쉬는 중'],
    ['오늘 시간', c.shift ? hhmm(c.shift.start) + '~' + hhmm(c.shift.end) + ' (' + dur(c.shift.hours) + ')' : '-'],
    ['남은 시간', r72 ? el('span', r72c, r72) : c.at15 ? '15 찍음 ' + when(c.at15) : '-'],
    ...(tr ? [['거래 제한', [el('span', trc, tr + ' '), el('small', 'muted', ago(c.trade.at, v.now) + ' 읽음')]]] : []),
    ...(c.goal ? [['목표 퀘스트', [goalN(v, c).join('/') + ' ', el('small', 'muted', goalText(v, c))]]] : []),
    ['하는 일', botFresh(c, v.now) ? statusOf(v, c) || (c.stage === 'field' ? doesOf(c) : '로그인') : '-'], ['루아', c.by || (c.worker_v ? el('span', 'warn', '옛 워커 ' + c.worker_v) : '-')], ['마지막 소식', c.seen_at ? ago(c.seen_at, v.now) : '-'], ['맵', c.map != null ? (c.map_name || c.map) + (c.ch != null ? ' · ch' + c.ch : '') + (c.pt > 1 ? ' · 파티 ' + c.pt + '명' : '') : '-'], ['메소', c.meso != null ? num(c.meso) : '-'],
    ['Violet 프로필', c.violet_id != null ? [String(c.violet_id) + ' ', el('small', tc, ts)] : '없음'], ['설정 프로필', c.pf || '-'], ['마지막 켜기', L ? when(L.at) + (L.n > 1 ? ' (' + L.n + '번째)' : '') : '-'],
    ...(c.check || c.checked_at ? [['RUN 확인', (c.check ? c.check.result + ' ' : '') + when((c.check || {}).at || c.checked_at)]] : [])].map(([a, b]) => { const f = el('div'), x = el('b'); x.append(...kids(b)); f.append(el('span', '', a), x); return f; }));
  const L2 = liveRows(v, c); $('car-live-h').hidden = !L2.length;
  $('car-live').replaceChildren(...L2.map(([t, , z, k]) => { const f = el('div'); f.append(el('span', '', t), el('b', k, z)); return f; }));
  if ($('car-edit').contains(document.activeElement) && document.activeElement.matches('input,select')) return;   // 쓰는 중이면 그대로
  const lv = el('input', 'input lv'); lv.type = 'number'; lv.min = 0; lv.max = 300; lv.value = c.level || 0; lv.setAttribute('aria-label', '레벨');
  const st = el('select', 'input sm'); fill(st, S.STATES.map((s) => [s, s + (S.LABEL[s] ? ' · ' + S.LABEL[s] : '')])); st.value = c.state; st.setAttribute('aria-label', '상태');
  const ed = [row(el('span', 'lb', '레벨'), lv, btn('저장', '', () => act('cars/level', { name: c.name, level: lv.value }, (j) => nm(c) + ' 레벨 ' + j.level + (j.state !== c.state ? ' → ' + j.state + (j.track && j.state !== 'KEEP GOING' ? ', ' + j.track + ' 자리는 ' + (j.replaced_by ? cn(j.replaced_by) : '비었어요 (쉬는 NEW 없음)') : '') : ''))), el('span', 'sub', c.track && c.track.does === 'keep' ? '15 이상이면 KEEP GOING이 되고 자리는 그대로예요 (계속 키우기 TRACK)' : '15 이상이면 NEW는 WAIT 또는 SPARE가 되고, 자리는 쉬는 NEW가 이어받아요 (15작)')),
    row(el('span', 'lb', '상태'), st, btn('바꾸기', '', () => { if (st.value !== c.state && confirm(nm(c) + '를 ' + st.value + '로 바꿀까요?')) act('cars/state', { names: [c.name], state: st.value }, nm(c) + ' → ' + st.value); }), el('span', 'sub', '달리지 않는 상태로 바꾸면 TRACK 자리는 비워요'))];
  const gs = el('select', 'input sm'); fill(gs, [['', '전체 설정대로 (' + (gfaAll(v) ? '함' : '안 함') + ')'], ['1', '장공까지 함'], ['0', '장공은 안 함']]); gs.value = c.want_gfa == null ? '' : c.want_gfa ? '1' : '0'; gs.setAttribute('aria-label', '장공');
  gs.addEventListener('change', () => { const x = gs.value; gs.blur(); act('cars/gfa', { names: [c.name], on: x === '' ? null : x === '1' }, nm(c) + ' 장공: ' + gs.selectedOptions[0].textContent); });
  ed.push(row(el('span', 'lb', '장공'), gs, el('span', 'sub', '선택 퀘스트예요. 38레벨까지 가야 해요. KPQ · 넬라 · 제인은 꼭 해요')));
  if (['WAIT', 'HOLD'].includes(c.state)) ed.push(row(el('span', 'lb', 'RUN 확인'),
    btn(c.check_req ? '체크 대기' : '체크', '', () => { if (c.check_req) { if (confirm(nm(c) + ' 체크 요청을 거둘까요?')) act('cars/retry', { names: [c.name], what: 'check' }, '거뒀어요'); } else if (confirm(nm(c) + '를 체크 프로필로 켤까요?\n같은 COMPONENTS로 다른 CAR가 달리는 중이면 심장이 겹쳐요.')) act('cars/checkrun', { names: [c.name] }, '다음 타워 연락 때 켜요'); }),
    btn('RUN', '', () => act('cars/check', { name: c.name, result: 'RUN' }, nm(c) + ' → RUN')), btn('HOLD', '', () => { const x = prompt(nm(c) + ': 파란 창의 남은 시간 (예: 167:48:04)'); if (x) act('cars/check', { name: c.name, result: 'HOLD', left: x }, nm(c) + ' → HOLD'); }), el('span', 'sub', 'RUN · HOLD는 체크 프로필이 보낼 결과를 손으로 넣는 거예요')));
  $('car-edit').replaceChildren(...ed);
}

/* ---------- MAIN ---------- */
const EVC = { bad: 'bad', attn: 'bad', fault: 'bad', tower: 'warn', agent: 'warn', helper: 'warn', gone: 'warn', fix: 'warn', eva: 'warn', lv15: 'good', finish: 'good' };   // 색은 문제(빨강 · 주황)와 15레벨(초록)에만
const EVN = { bad: '문제', attn: '확인', fault: '정지', tower: '타워', agent: '에이전트', helper: '헬퍼', gone: '꺼짐', fix: '자동', eva: '회피', lv15: '15레벨', launch: '켜기', stop: '끄기', hunt: '맵', check: '체크', track: 'TRACK', make: '프로필', quest: '퀘스트', finish: 'FINISH', kpq: 'KPQ', guest: '등록 안 함', bug: '리포트' };
const EVG = [['전체'], ['문제', 'bad', 'attn', 'fault', 'gone', 'eva'], ['켜고 끄기', 'launch', 'stop', 'gone', 'fix'], ['15레벨', 'lv15'], ['퀘스트', 'quest', 'finish', 'kpq'], ['PC', 'tower', 'agent', 'helper'], ['그 밖', 'track', 'make', 'check', 'guest', 'bug']];
function tile(label, big, small, go2, o = {}) { const b = el(go2 ? 'button' : 'div', 'stat' + (go2 ? ' hit' : '')); if (go2) { b.type = 'button'; b.addEventListener('click', go2); } if (o.title) b.title = o.title; const n = el('b', o.cls || ''); n.append(...kids(big)); b.append(el('span', '', label), n, ...kids(o.node), el('small', '', small || '')); return b; }
function drawMain(v) {
  const { raw, count } = v, ts = raw.tracks, off = halted(v);
  const bots = v.cars.filter((c) => botFresh(c, v.now)), up = ts.filter((t) => playing(v, t)).length, on = bots.filter((c) => working(v, c)), hunting = on.filter((c) => c.doing === 'hunt').length, keep = ts.filter((t) => t.does === 'keep').length;
  const last = Math.max(0, ...raw.cars.map((c) => (c.seen_at ? new Date(c.seen_at).getTime() : 0)));
  $('halt').hidden = !off || (!raw.pcs.length && !!(raw.guests || []).length); $('halt').replaceChildren(el('b', '', '멈춰 있어요'), el('span', '', '타워가 꺼져 있어서 VCW가 게임을 켜지 않아요.' + (last ? ' 마지막 게임 소식 ' + when(last) + '.' : '')));
  const day0 = Math.floor((v.now + KST) / 864e5) * 864e5 - KST, got = v.cars.filter((c) => c.at15 && new Date(c.at15).getTime() >= day0).length, list = todos(v), spare = freeNew(v).length;
  $('main-stats').replaceChildren(
    tile('켜진 게임', [String(up), el('i', '', ' / ' + ts.length)], off ? '멈춤' : up >= ts.length ? '모두 켜짐' : ts.length - up + '개 꺼짐 · 멈춤', () => go('track'), { node: meter(ts.length ? up / ts.length : 0, '', up >= ts.length ? '#3FB950' : '#E3A33B'), title: '지금 차례인 캐릭터가 2분 안에 소식을 보낸 TRACK / 전체 TRACK' }),
    tile('사냥 중', String(hunting), [on.length > hunting ? '다른 일 ' + (on.length - hunting) : '', bots.length > on.length ? '로그인 · 멈춤 ' + (bots.length - on.length) : ''].filter(Boolean).join(' · ') || '무엇을 할지는 hyeong AIO가 정해요', () => go('map'), { cls: hunting ? 'go' : '' }),
    tile('오늘 15레벨', String(got), '지금까지 ' + v.cars.filter((c) => c.at15).length + '개', () => go('report'), { title: '오늘(한국 0시부터) 15레벨을 찍은 캐릭터' }),
    tile('쉬는 새 캐릭터', String(spare), '쉬는 COMPONENTS ' + freeComps(v).length, () => { ui.filter = 'free'; go('racer/car'); }, { cls: spare < ts.length ? 'warn' : '', title: '빈자리를 이어받을 수 있는 NEW 캐릭터' }),
    tile('할 일', String(list.length), list.length ? [...new Set(list.map((x) => x.t))].slice(0, 3).join(' · ') : '없어요', () => go('fault'), { cls: list.length ? 'warn' : 'go' }));
  // 캐릭터가 지나가는 길: NEW → WAIT → RUN → FINISH. 0인 칸은 숨겨요 (형 12-18 "간략하게")
  const step = (key, label, n, note, color) => { const b = el('button', 'kchip', label); b.type = 'button'; b.style.setProperty('--k', color); b.title = note + '\n누르면 RACER 탭에서 보여요'; b.append(el('b', '', String(n))); b.addEventListener('click', () => { ui.filter = key; go('racer/car'); }); return b; };
  const path = S.STATES.filter((s) => s !== 'OUT' && count[s]).flatMap((s, i) => [...(i ? [el('i', 'arr', '→')] : []), step(s, s, count[s], NOTE[s], COL[s])]);
  $('main-path').replaceChildren(el('b', '', 'CAR'), ...path, ...(count.OUT ? [step('OUT', '영구 격리', count.OUT, NOTE.OUT, COL.OUT)] : []));
  const chipOf = (label, nums, color, title, on2) => { const b = el('button', 'kchip', label); b.type = 'button'; b.title = title; b.style.setProperty('--k', color); b.append(...kids(nums)); b.addEventListener('click', on2); return b; };
  $('main-mode').replaceChildren(el('b', '', 'TRACK'), ...['15', 'keep'].map((m) => [m, m === 'keep' ? keep : ts.length - keep]).filter(([, n]) => n).map(([m, n]) => chipOf(MODE[m], el('b', '', String(n)), MODEC[m], m === 'keep' ? '15를 찍어도 같은 자리에서 계속 키워요' : '15를 찍으면 멈추고 72시간을 기다려요. 자리는 새 캐릭터가 이어받아요', () => go('track/set'))));
  // 목표 퀘스트마다 끝낸 캐릭터 수 / 해야 하는 캐릭터 수
  const alive = v.cars.filter((c) => c.state !== 'OUT'), read = alive.filter((c) => c.goal), team = v.cars.filter((c) => kpqReady(v, c)); $('main-goal').hidden = !read.length;
  $('main-goal').replaceChildren(el('b', '', '퀘스트'), ...S.QUESTS.map(([k, t]) => [k, t, alive.filter((c) => S.needs(c, gfaAll(v)).some(([x]) => x === k))]).filter(([, , cs]) => cs.length).map(([k, t, cs]) => chipOf(t, el('b', '', cs.filter((c) => c.goal && c.goal[k] === 'O').length + '/' + cs.length), COL.FINISH, t + '을(를) 끝낸 캐릭터 / 해야 하는 캐릭터 (영구 격리 빼고)', () => go(k === 'kpq' ? 'kpq' : 'racer/car'))),
    chipOf('다 끝냄', el('b', '', String(alive.filter((c) => S.goalDone(c, gfaAll(v))).length)), COL.RUN, '21레벨이 넘고 목표 퀘스트를 다 끝낸 캐릭터', () => { ui.filter = 'goaldone'; go('racer/car'); }),
    ...(team.length ? [el('span', 'sub', 'KPQ 할 캐릭터 ' + team.length + '개 켜져 있음 (넷이 모여야 시작)')] : []));
  // 하는 일마다 · 맵마다 봇 수 (많은 것부터 8곳)
  const by = (cs, k) => { const m = new Map(); cs.forEach((c) => { const x = k(c); if (!m.has(x)) m.set(x, []); m.get(x).push(c); }); return [...m].sort((a, b) => b[1].length - a[1].length || cmp(a[0], b[0])); };
  const maps = by(bots.filter((c) => c.stage === 'field'), (c) => c.map_name || '맵 ' + c.map);
  $('main-hunt').replaceChildren(el('b', '', '지금 맵'), ...(maps.length ? [...maps.slice(0, 8).map(([m, cs]) => chipOf(m, numsOf(v, cs), GREY, cs.map((c) => nm(c) + ' · ' + botPlace(v, c)[2]).join('\n'), () => go('map'))), ...(maps.length > 8 ? [el('span', 'sub', '그 밖 ' + (maps.length - 8) + '곳')] : [])] : [el('span', 'sub', off ? '멈춰 있어요' : '켜진 봇이 없어요')]));
  const ns = !!raw.nostop;
  $('nostop-line').textContent = ns ? '자동 끄기 멈춤: 차례가 끝나도 게임을 안 꺼요' : ''; $('nostop-line').className = ns ? 'warn' : 'sub';
  $('nostop-toggle').textContent = ns ? '자동 끄기 다시 켜기' : '자동 끄기 멈춤'; $('nostop-toggle').classList.toggle('danger', ns); $('nostop-toggle').title = '차례가 끝난 게임은 저절로 꺼요. 멈추면 끄지 않고 그대로 둬요';
  $('main-todo').hidden = !list.length; $('todo-more').hidden = list.length <= 6; $('todo-more').textContent = '모두 보기 (' + list.length + ')';
  $('main-todos').replaceChildren(...list.slice(0, 6).map(todoRow));
  drawGuests(v); drawBugs(v); drawPcCards(v); drawEvents(v);
}
/* 등록 안 한 캐릭터 (형 2026-12-27 "한 10개 테스트", "VCW에 보이게"): Violet에서 그냥 켠 게임이 보고해 온 것. 하나라도 있을 때만 나와요. VCW는 켜고 끄지 않아요 */
const linkOf = (c) => (c.guest ? el('b', '', c.char) : link(c));   // 등록 안 한 캐릭터는 카드가 없어요 (MAIN 표에서 줄을 눌러요)
const guestOpen = new Set(), playMin = (m) => (m >= 60 ? Math.floor(m / 60) + '시간 ' : '') + m % 60 + '분';
function guestDoes(v, c) {   // [글, 색]
  if (!botFresh(c, v.now)) return ['연락 없음 (' + ago(c.seen_at, v.now) + ')', 'bad'];
  const h = c.hold && (HOLDS[c.hold.why] || '로그인 기다림');
  if (h) return [h, 'muted']; if (c.stage !== 'field') return ['로그인 화면', 'muted'];
  return [statusOf(v, c) || doesOf(c), ['paused', 'off', 'errors'].includes(c.doing) ? 'warn' : ''];
}
function drawGuests(v) {
  const list = v.raw.guests || [], up = list.filter((c) => botFresh(c, v.now)), L = (c) => liveOf(v, c) || {}, xh = (c) => perHour(L(c).rate, 'x');
  $('main-guests').hidden = !list.length; if (!list.length) return;
  const died = list.reduce((a, c) => a + c.died, 0), still = up.filter((c) => c.still).length;
  $('guest-sum').textContent = '켜진 것 ' + up.length + ' / ' + list.length + ' · 죽음 모두 ' + died + '번' + (still ? ' · 경험치 멈춤 ' + still + '개' : '');
  grid($('guest-rows'), { id: 'guests', key: (c) => c.name, rows: list, sort: ['lab', 1], page: 50, open: guestOpen, cols: [
    { k: 'lab', t: '캐릭터', get: (c) => c.char, cell: (c) => el('b', '', c.char) },
    { k: 'lv', t: '레벨', get: (c) => c.level ?? null, n: 1, d: -1, cell: (c) => (c.lv0 != null && c.lv0 !== c.level ? c.lv0 + ' → ' + c.level : String(c.level ?? '')), hint: '처음 보고한 레벨 → 지금' },
    { k: 'map', t: '맵', get: (c) => c.map_name || null, cell: (c) => [el('span', '', c.map_name || ''), el('small', 'muted', c.ch != null ? '채널 ' + c.ch : '')], c: 'two' },
    { k: 'does', t: '하는 일', get: (c) => guestDoes(v, c)[0], cell: (c) => { const [x, k] = guestDoes(v, c), out = [el('span', k, x)]; if (c.still && botFresh(c, v.now)) out.push(el('small', 'warn', '경험치 ' + playMin(c.still) + '째 그대로')); return out; }, c: 'two' },
    { k: 'die', t: '죽음', get: (c) => c.died, n: 1, d: -1, cell: (c) => el('span', c.died ? 'bad' : 'muted', c.died + '번'), hint: '처음 보고한 때부터. 줄을 누르면 어디서 죽었는지 나와요' },
    { k: 'xh', t: '경험치/시간', get: xh, n: 1, d: -1, cell: (c) => (xh(c) == null ? '' : kilo(xh(c))) },
    { k: 'pot', t: '물약 HP / MP', get: (c) => (L(c).bag ? Math.min(L(c).bag.hp, L(c).bag.mp) : null), n: 1, cell: (c) => { const b = L(c).bag; return b ? el('span', low(b) ? 'warn' : '', num(b.hp) + ' / ' + num(b.mp)) : ''; } },
    { k: 'min', t: '오늘 게임', get: (c) => (c.today ? c.today.min : null), n: 1, d: -1, cell: (c) => (c.today ? playMin(c.today.min) : '') }],
    expand: (c) => {
      const box = el('div'), line = (t, x, k) => { const p = el('p', 'sub ' + (k || '')); p.append(el('b', '', t), ' ' + x); box.append(p); };
      line('죽은 곳', c.dies.length ? '' : '아직 안 죽었어요');
      c.dies.forEach((d) => { const p = el('p', 'sub'); p.append(when(d.at) + ' · ' + (d.lv ? d.lv + '레벨 · ' : '')); if (d.map != null) { const b = el('button', 'lk', d.name); b.type = 'button'; b.addEventListener('click', () => openMap(d.map)); p.append(b); } else p.append(d.name); box.append(p); });
      if (c.died > c.dies.length) line('', '그 전에 ' + (c.died - c.dies.length) + '번 더 (최근 것만 적어 둬요)');
      liveRows(v, c).forEach(([t, , z, k]) => line(t, z, k)); if (c.say) line('알림', c.say.join(' · '), 'warn');
      const x = btn('목록에서 빼기', '', () => act('guests/delete', { names: [c.name] }, '목록에서 뺐어요')); x.title = '죽은 곳 기록을 지워요. 아직 켜져 있으면 15초 뒤 처음부터 다시 적어요. 통계는 남아요'; box.append(row(x)); return box;
    } });
}
/* 버그 리포트 (형 2026-12-27 "버그 보내는 칸 이런 거 다 이제 vcw로"): 게임 메뉴에서 보낸 글 + 그때의 최근 5분 기록 · 설정. 하나라도 있을 때만 나와요 */
const STAGES = { FIELD: '게임 안', LOGIN: '로그인 화면', LOGO: '로고', LOADING: '불러오는 중', CASH_SHOP: '캐시샵', AUCTION_HOUSE: '경매장', INTER_STAGE: '넘어가는 중', GATEWAY: '입구', UNKNOWN: '모름' };
const KINDS = { stuck: '막힘', death: '죽음', error: '오류' };   // 스스로 보낸 것 (막힘 사진)
const NOSHOT = { minimized: '게임 창이 내려가 있어서', no_window: '게임 창을 못 찾아서', capture_failed: '화면이 안 찍혀서', off: '사진은 꺼 둬서' };
async function bugCard(x) {
  const fact = (t, val) => { const d = el('div'); d.append(el('span', 'sub', t), el('b', '', val)); return d; }, c = x.car && V.view().carBy.get(x.car);
  $('bug-title').textContent = (x.kind ? '막힘 사진 ' : '버그 리포트 ') + x.no + '번'; $('bug-text').textContent = x.text || '(적은 글 없음)';
  $('bug-shot').replaceChildren(...(x.kind && !x.shot ? [el('p', 'sub', (NOSHOT[x.noshot] || '사진이 안 와서') + ' 사진 없이 기록만 왔어요')] : []));
  $('bug-facts').replaceChildren(...[['무엇', KINDS[x.kind]], ['보낸 때', when(x.at)], ['누가', x.who], ['레벨', x.lv], ['맵', x.map_name && x.map_name + (x.ch != null ? ' · 채널 ' + x.ch : '')], ['화면', STAGES[x.stage] || x.stage], ['스크립트', [x.version, x.build].filter(Boolean).join(' · ')], ['크기', kb(x.bytes)]].filter(([, val]) => val != null && val !== '').map(([t, val]) => fact(t, String(val))));
  $('bug-log').textContent = '읽는 중…'; $('bug-set').textContent = ''; $('bug-log-n').textContent = ''; $('bug-rows-n').textContent = '설정';
  const del = btn('지우기', 'danger', async () => { if (await act('bugs/delete', { nos: [x.no] }, x.no + '번을 지웠어요')) $('dlg-bug').close(); });
  $('bug-acts').replaceChildren(del, ...(c ? [link(c)] : []));   // 글을 못 읽어도 지울 수는 있게 먼저 달아요
  $('dlg-bug').dataset.no = x.no; if (!$('dlg-bug').open) $('dlg-bug').showModal();
  const get = (p) => { const tok = A.token(); return fetch(p, { cache: 'no-store', headers: tok ? { Authorization: 'Bearer ' + tok } : {} }); };
  if (x.shot) get('/api/shots/' + x.no).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('HTTP ' + r.status)))).then((b) => {   // 로그인 토큰이 있어야 할 때도 보이게 주소 대신 받아서 넣어요
    if ($('dlg-bug').dataset.no !== String(x.no)) return;
    const u = URL.createObjectURL(b), a = el('a'), img = el('img'); img.src = u; img.alt = '그때의 게임 화면'; a.href = u; a.target = '_blank'; a.title = '크게 보기'; a.append(img); $('bug-shot').replaceChildren(a);
    $('dlg-bug').addEventListener('close', () => URL.revokeObjectURL(u), { once: true });
  }).catch((e) => { if ($('dlg-bug').dataset.no === String(x.no)) $('bug-shot').replaceChildren(el('p', 'sub', '사진을 읽지 못했어요 (' + e.message + ')')); });
  let text = null;
  try { const r = await get('/api/bugs/' + x.no); if (!r.ok) throw new Error('HTTP ' + r.status); text = await r.text(); }
  catch (e) { if ($('dlg-bug').dataset.no === String(x.no)) $('bug-log').textContent = '읽지 못했어요 (' + e.message + ')'; return; }
  if ($('dlg-bug').dataset.no !== String(x.no)) return;   // 그사이 다른 리포트를 열었어요
  const L = text.split('\n'), logs = L.filter((l) => l.startsWith('log=')), rows = L.filter((l) => l.startsWith('row=')), full = L.find((l) => l.startsWith('text='));
  if (full && full.length > 5) $('bug-text').textContent = full.slice(5).replace(/\\n/g, '\n');   // 목록에는 앞 300자만 있어요. 여기서는 적은 글 전부, 줄바꿈도 그대로
  $('bug-log').textContent = logs.map((l) => { const m = /^log=(\d+)\t(.*)$/.exec(l); return m ? (m[1] / 1000).toFixed(1).padStart(6) + '초 전  ' + m[2].replace(/\\n/g, '\n            ') : l; }).join('\n') || '(기록 없음)';
  $('bug-log-n').textContent = logs.length + '줄 · 맨 아래가 보내기 바로 전'; $('bug-set').textContent = rows.map((l) => l.slice(4).replace('\t', ' = ')).join('\n'); $('bug-rows-n').textContent = '설정 ' + rows.length + '줄';
  requestAnimationFrame(() => { $('bug-log').scrollTop = $('bug-log').scrollHeight; });
  const save = btn('글 전체 받기', '', () => { const a = el('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); a.download = 'vcw-bug-' + x.no + '.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });
  $('bug-acts').prepend(save);
}
function drawBugs(v) {
  const list = v.raw.bugs || []; $('main-bugs').hidden = !list.length; if (!list.length) return;
  $('bug-sum').textContent = list.length + '개 · 마지막 ' + ago(list[0].at, v.now);
  grid($('bug-rows'), { id: 'bugs', key: (x) => x.no, rows: list, sort: ['no', -1], page: 10, onRow: bugCard, cols: [
    { k: 'no', t: '번호', get: (x) => x.no, n: 1, d: -1 }, { k: 'at', t: '보낸 때', get: (x) => x.at, cell: (x) => when(x.at), d: -1 }, { k: 'who', t: '누가', get: (x) => x.who, cell: (x) => el('b', '', x.who) },
    { k: 'kind', t: '무엇', get: (x) => KINDS[x.kind] || '적은 글', cell: (x) => (KINDS[x.kind] || '적은 글') + (x.shot ? ' · 사진' : '') },
    { k: 'lv', t: '레벨', get: (x) => x.lv ?? null, n: 1, d: -1 }, { k: 'map', t: '맵', get: (x) => x.map_name || null }, { k: 'text', t: '적은 글', get: (x) => x.text, cell: (x) => (x.text.length > 120 ? x.text.slice(0, 120) + '…' : x.text), c: 'two' }] });
}
function drawPcCards(v) {
  const { raw } = v, byPc = new Map(), off = halted(v), nowH = new Date(v.now).getUTCHours() + new Date(v.now).getUTCMinutes() / 60;
  [...raw.tracks].sort(trackOrder).forEach((t) => { const k = t.pc == null ? '' : String(t.pc); if (!byPc.has(k)) byPc.set(k, []); byPc.get(k).push(t); });
  const pcs = raw.pcs.map((p) => p.name); if (byPc.has('')) pcs.push('');
  if (!pcs.length) return $('main-pcs').replaceChildren(el('div', 'empty', 'PC가 아직 없어요. PC 탭에서 번호를 넣고, RACER 탭에서 CAR · COMPONENTS를 넣은 뒤 TRACK을 만들어 주세요.'));
  $('main-pcs').replaceChildren(...pcs.map((no) => {
    const card = el('div', 'card'), p = raw.pcs.find((x) => x.name === no), list = byPc.get(no) || [], ag = (raw.agents || []).find((x) => String(x.pc) === no), hp = (raw.helpers || []).find((x) => String(x.pc) === no);
    const n = list.filter((t) => playing(v, t)).length, gn = el('span', 'sub', '켜진 게임 ');
    gn.append(el('b', off ? 'idle' : n === list.length ? 'good' : n ? 'warn' : 'idle', String(n)), ' / ' + list.length);
    const tags = [towerTag(p, '타워 '), agentTag(ag, hp), ...(hp ? [helperTag(hp)] : [])], bad = tags.filter((x) => x.className !== 'good'), st = el('button', 'lk sub'); st.type = 'button'; st.addEventListener('click', () => go('pc'));
    st.title = tags.map((x) => x.textContent).join('\n') + '\n누르면 PC 탭';
    if (off) st.append('멈춤'); else if (bad.length) bad.forEach((x, i) => st.append(...(i ? [' · '] : []), x)); else st.append(el('span', 'good', hp ? '타워 · 에이전트 · 헬퍼 정상' : '타워 · 에이전트 정상'));
    const h = el('div', 'head'); h.append(row(el('span', 'pcno', no || '?'), el('h3', '', no ? 'PC ' + no : 'PC 없음'), p && p.memo ? el('span', 'sub', p.memo) : null, gn), st); card.append(h);
    if (!list.length) card.append(el('p', 'sub', 'TRACK이 없어요'));
    list.forEach((t) => {
      const r = el('div', 'trow'), run = v.runningNow.get(t.name), comp = v.comps.find((x) => x.name === t.component), rc = run && run.car ? v.carBy.get(run.car) : null, code = el('button', 'lk tcode', t.code); code.type = 'button';
      code.title = 'COMPONENTS ' + (t.component || '없음') + (comp && comp.b_mark ? ' (' + comp.b_mark + ')' : '') + ' · WAIT ' + t.waits.length + '/4\n누르면 TRACK 탭에서 고쳐요'; code.addEventListener('click', () => { ui.openTracks.add(t.name); go('track'); }); r.append(code);
      t.cars.forEach((name, i) => {
        const c = name ? v.carBy.get(name) : null, rest = i >= S.seatsOf(t), s = el(c ? 'button' : 'div', 'seat' + (c ? '' : ' empty') + (rest ? ' rest' : '') + (rc && rc === c ? (playing(v, t) ? ' now' : ' turn') : ''));
        if (c) { s.type = 'button'; s.addEventListener('click', () => carCard(c.name)); s.style.setProperty('--t', S.asks(c) && c.state !== 'OUT' ? RED : c.off ? GREY : COL[c.state]); }
        s.append(el('small', '', S.SEATS[i]), el('span', '', c ? String(c.level || 0) : '-'));
        s.title = c ? nm(c) + ' · ' + c.state + ' · 레벨 ' + (c.level || 0) + (c.stopped_at ? ' · 허가 대기' : '') + (c.off ? ' · 꺼 둠' : '') + (c.attention ? ' · 확인 필요: ' + c.attention.why : '') + (rest ? ' · 대기 (3교대라 A~C 자리가 비면 들어가요)' : '') + ' (누르면 자세히)' : rest ? '3교대라 안 쓰는 자리예요' : S.SEATS[i] + ': 이 자리에 앉힐 캐릭터가 없어요'; r.append(s);
      });
      // 캐릭터 4개(3교대는 3개)가 다 모여야 TRACK이 돌아요. 일부만 비면 빈자리 시간에만 쉬어요
      const next = v.sched.filter((x) => x.track === t.name && x.car).map((x) => [(x.start - nowH + 48) % 24, x.start]).sort((a, b) => a[0] - b[0])[0], lack = t.cars.slice(0, S.seatsOf(t)).filter((x) => !x).length, more = rc && run.min;
      const [txt, cls, why] = t.forming ? ['캐릭터 ' + lack + '개 부족', 'warn', S.seatsOf(t) + '개가 모이면 시작해요'] : rc ? botPlace(v, rc) : ['여분 캐릭터 없음' + (next ? ', 다음 차례 ' + hhmm(next[1]) : ''), off ? 'muted' : 'warn', '15를 찍고 빠진 자리를 이어받을 새 캐릭터(NEW)가 없어서 다음 차례까지 게임을 안 켜요. RACER 탭에서 새 캐릭터를 가져올 수 있어요'];
      const tend = el('div', 'tend', run && run.car ? (run.over ? 'KPQ까지' : '~' + hhmm(run.end)) : ''); if (run && run.over) tend.title = overText(rc);
      const w = el('div', 'tnow ' + cls, (more ? nm(rc) + ' 추가 · ' : '') + txt); w.title = (more ? '15레벨을 찍은 ' + nm(rc) + '의 하루 추가 플레이 ' + run.min + '분 · ' : '') + txt + (why ? ': ' + why : '');
      const pw = el(rc ? 'button' : 'span', rc ? 'pwr' : ''); if (rc) { pw.type = 'button'; pw.title = nm(rc) + ' 끄기 · 켜기'; pw.setAttribute('aria-label', pw.title); pw.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 1.8v6M4.3 4.2a5.4 5.4 0 1 0 7.4 0"/></svg>'; pw.addEventListener('click', () => carCard(rc.name)); }
      r.append(w, tend, pw); card.append(r);
      // 둘째 줄: hyeong AIO 상태 상자 그대로 (상태 문구 + 한 줄 요약). 긴 것은 캐릭터 카드에
      const st = rc && statusOf(v, rc), more2 = st ? liveRows(v, rc) : [];
      if (st) { const x = el('button', 'tlive'); x.type = 'button'; x.title = more2.map(([t, , z]) => t + ': ' + z).join('\n'); x.append(el('b', '', st), ...more2.filter(([, a]) => a).map(([t, a, , k]) => { const s = el('span', k); s.append(el('i', '', t), ' ' + a); return s; })); x.addEventListener('click', () => carCard(rc.name)); r.append(x); }
    });
    return card;
  }));
}
function drawEvents(v) {
  const evs = v.raw.events || [], gi = ui.evg || 0, q = (ui.evq || '').toLowerCase(), byLabel = new Map(v.cars.filter((c) => c.label).map((c) => [c.label, c]));
  $('ev-chips').replaceChildren(...EVG.map(([t, ...k], i) => [t, k.length ? evs.filter((e) => k.includes(e.kind)).length : evs.length, i]).filter(([, n, i]) => n || !i || i === gi).map(([t, n, i]) => chip(t, n, () => { ui.evg = i; drawEvents(V.view()); }, i === gi)));
  const list = evs.filter((e) => (!gi || EVG[gi].includes(e.kind)) && (!q || e.text.toLowerCase().includes(q)));
  $('main-events').replaceChildren(...(list.length ? list.slice(0, 150).map((e) => {
    const d = el('div', 'ev'), m = /^(\d+-\d+-[A-Z]+)(?= )/.exec(e.text), c = m && byLabel.get(m[1]), x = el('span', EVC[e.kind] || '');
    if (c) x.append(link(c), e.text.slice(m[1].length)); else x.append(e.text);
    d.append(el('span', 'sub', when(e.at)), el('span', 'evk', EVN[e.kind] || e.kind), x);
    if (e.trail && e.trail.length) { const det = el('details', 'trail'), k = e.at + e.text; det.open = ui.trails.has(k); det.addEventListener('toggle', () => { if (det.open) ui.trails.add(k); else ui.trails.delete(k); }); det.append(el('summary', 'sub', '꺼지기 전 2분 (' + e.trail.length + '줄)'), ...e.trail.map((t) => el('div', 'sub', t))); d.append(det); }
    return d; }) : [el('p', 'sub', evs.length ? '조건에 맞는 기록이 없어요' : '아직 기록이 없어요')]));
}
$('ev-q').addEventListener('input', (e) => { ui.evq = e.target.value.trim(); drawEvents(V.view()); });
$('nostop-toggle').addEventListener('click', () => { const on = !((V.view() || {}).raw || {}).nostop; act('worker/nostop', { on }, on ? '자동 끄기를 멈췄어요' : '자동 끄기를 다시 켰어요'); });
