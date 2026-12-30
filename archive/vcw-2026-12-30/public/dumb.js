// 덤브 탭 (형 2026-12-26 "이 덤브액션이 내 스크립트의 제일 특징이 됐으면 해서요"): 캐릭터마다 성격 · 지금 모드, 덤브 일지, 대사(형이 넣은 말 · 배운 말 · 대사 창고).
// 무슨 말을 언제 할지는 hyeong AIO가 정해요. 여기서는 보고, 말을 넣고, 지금 모드를 바꾸라고 시키기만 해요. 자료는 GET /api/talk, 대사 창고는 /api/talk/bank
(() => {
  const MODE = { hunt: ['사냥모드', '#8B95A5'], show: ['관종모드', '#F0883E'], talk: ['수다모드', '#46BFAE'] }, KIND = { say: '말', face: '표정', town: '마을', act: '행동', mode: '모드' };
  const TIMES = [0, 1, 2, 3, 5, 10];   // 8시간에 몇 번까지 (형 2026-12-27 "8시간에 한 3번 정도 일어날까 말까"). 세고 막는 것은 게임이 해요
  const SAY = { yay: '레벨업했을 때', gratz: '남이 레벨업했을 때 축하', thanks: '축하에 고맙다고', lv30: '30레벨', lv50: '50레벨', lv70: '70레벨', job: '전직', omg: '장비를 주웠을 때', omgback: '남이 장비를 주웠을 때', bar: '경험치 95%가 넘었을 때', barback: '곧 레벨업이라는 말에',
    cc: '몬스터를 뺏겼을 때 부탁', oops: '그래도 안 갈 때', brb: '상점 가기 전', okbrb: '다녀오라는 대답', back: '돌아왔을 때', wb: '돌아온 친구에게', hi: '만났을 때 인사', hipal: '단짝을 만났을 때', hiback: '인사에 대답', cya: '쉬러 나갈 때', cyaback: '잘 가라는 대답', rip: '친구가 죽었을 때', dead: '내가 죽었을 때',
    gogo: 'KPQ 시작', gogoback: 'KPQ 시작에 대답', gj: 'KPQ 끝', gjback: 'KPQ 끝에 대답', exphigh: '경험치 대답을 듣고 (80% 넘음)', expmid: '경험치 대답을 듣고 (30% 넘음)', explow: '경험치 대답을 듣고 (30% 아래)', forgot: '물약을 덜 샀을 때', broke: '돈이 없을 때', crowd: '남들 이야기 사이에서', townlol: '한참 뒤 늦은 웃음', fm: '자유시장에서', train: '기차놀이', trainback: '기차놀이에 대답', noans: '아무도 대답을 안 할 때', filler: '맞장구',
    himorning: '아침 인사', hinight: '밤 인사', cyanight: '밤에 쉬러 나갈 때', catch: '유행어 (캐릭터마다 하나)', catchback: '남의 유행어를 듣고' };
  const TOPIC = { exp: '경험치 얼마', level: '레벨', tired: '피곤함', hungry: '배고픔', lag: '렉', drops: '드롭', pots: '물약', mobhurt: '몬스터가 아픔', till: '다음 레벨까지', bored: '심심함', joke: '농담', chill: '편안함', music: '배경음악', pet: '펫', slime: '슬라임', mushroom: '버섯', snail: '달팽이', town: '좋아하는 마을', henesys: '헤네시스', weather: '날씨', school: '학교 · 일', time: '몇 시', howlong: '몇 시간째', meso: '돈', gear: '장비', scroll: '주문서', boss: '보스', job2: '직업', hat: '모자', friend: '친구', plans: '주말 계획', rope: '밧줄', jumpquest: '점프 퀘스트', star: '표창', dream: '꿈', old: '옛날 이야기', quest: '퀘스트', collect: '가방 정리', coffee: '커피 · 간식', count: '몇 마리 잡았나', look: '저기 봐', guess: '맞혀 봐', would: '둘 중 하나', zoom: '빨리 걷기', view: '경치', name: '이름', scary: '무서운 것', lucky: '운', win: '내기', sing: '노래', secret: '비밀', favmob: '좋아하는 몬스터', pc: '자판 · 손', movie: '영화', ghost: '몬스터가 숨음', birthday: '기념일', afk: '잠깐 자리 비움',
    wokeup: '막 일어났어 (아침)', breakfast: '아침밥 (아침)', earlybird: '너무 이른 새벽 (새벽)', lunch: '점심 (낮)', naptime: '낮잠 자고 싶어 (오후)', dinner: '저녁밥 (저녁)', longday: '긴 하루였어 (저녁)', solate: '벌써 이 시간 (밤)', cantsleep: '잠이 안 와 (밤)', nightmap: '밤 사냥 (밤)' };
  let D = null, at = 0, busy = false, B = null, day = '', rows = null, dayBest = [], kind = '', who = '', spot = 'yay';
  const head = () => ({ cache: 'no-store', headers: A.token() ? { Authorization: 'Bearer ' + A.token() } : {} }), get = async (p) => { const r = await fetch('/api/talk' + p, head()); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  async function load(force) {
    if (busy || (!force && D && Date.now() - at < 12000)) return; busy = true;
    try { D = await get(''); at = Date.now(); if (ui.sub.dumb === 'lines' && !B) B = await get('/bank'); draw(); } catch (e) { $('dumb-note').textContent = '덤브 자료를 못 읽었어요 (' + e.message + ')'; } finally { busy = false; }
  }
  const done = (j) => { if (j) load(true); return j; };
  const dumbOf = (v, c) => { const L = liveOf(v, c); return (L && L.dumb) || null; };
  ui.dpick = new Set();

  const go1 = (mode, names) => { const min = Number($('dumb-min').value) || 15; return act('talk/go', { mode, min, ...(names ? { names } : {}) }, (j) => (names ? names.length + '명 ' : '모두 ') + MODE[mode][0] + ' ' + j.min + '분. 15초 안에 바뀌어요').then(done); };
  /* 오늘의 % (형 2026-12-27 "덤브탭에서 내가 그날의 %를 조율하면 변경되도록"). 막대를 만지는 동안에는 새로 읽어도 안 덮어써요 */
  const mx = { talk: 10, show: 10, keep: false, mine: false }, HUE = { hunt: '#8B95A5', talk: '#46BFAE', show: '#F0883E' };
  const pctOf = (car) => D.mix.got[car], mixText = (m) => '수다 ' + m.talk + '% · 관종 ' + m.show + '%';   // got = 캐릭터마다 뽑힌 값 (모두에게 정한 %는 상한)
  const realOf = (car) => { const s = D.share[car], t = s && s[0] + s[1] + s[2]; return t >= 600 ? { talk: s[1] / t * 100, show: s[2] / t * 100, t } : null; };
  function drawBar() {
    const hunt = 100 - mx.talk - mx.show; $('mix-talk').value = mx.talk; $('mix-show').value = mx.show; $('mix-talk-n').textContent = mx.talk + '%'; $('mix-show-n').textContent = mx.show + '%';
    $('mix-bar').replaceChildren(...[['hunt', hunt], ['talk', mx.talk], ['show', mx.show]].filter((x) => x[1] > 0).map(([m, n]) => { const i = el('i', '', n >= 14 ? MODE[m][0].slice(0, 2) + ' ' + n + '%' : n >= 6 ? n + '%' : ''); i.style.flex = '0 1 ' + n + '%'; i.style.background = HUE[m]; return i; }));
    $('mix-quick').replaceChildren(...[['사냥만', 0, 0], ['살짝', 5, 3], ['적당히', 10, 10], ['많이', 30, 20], ['아주 많이', 50, 50]].map(([t, a, b]) => chip(t, null, () => { mx.talk = a; mx.show = b; mx.mine = true; drawBar(); }, mx.talk === a && mx.show === b)));
    $('mix-keep').replaceChildren(...[[false, '오늘만', '한국 시간 밤 12시까지. 그 뒤에는 다시 랜덤이에요'], [true, '계속', '바꿀 때까지 날마다 이대로예요']].map(([k, t, tip]) => { const b = chip(t, null, () => { mx.keep = k; mx.mine = true; drawBar(); }, mx.keep === k); b.title = tip; return b; }));
    const send = (names) => act('talk/mix', { talk: mx.talk, show: mx.show, keep: mx.keep, ...(names ? { names } : {}) }, (names ? names.length + '명 ' + mixText(mx) : '캐릭터마다 수다 0~' + mx.talk + '% · 관종 0~' + mx.show + '% 안에서 뽑았어요') + '. 15초 안에 바뀌어요').then((j) => { if (j) mx.mine = false; return done(j); }), auto = (names) => act('talk/mix', { auto: true, ...(names ? { names } : {}) }, (names ? names.length + '명을 ' : '모두 ') + '랜덤으로 되돌렸어요').then((j) => { if (j) mx.mine = false; return done(j); }), p = [...ui.dpick];
    $('mix-go').replaceChildren(btn('모두에게 적용', 'primary', () => { const n = Object.keys(D.mix.cars).length; if (!n || confirm('따로 정해 둔 ' + n + '명도 함께 바꿀까요?')) send(); }), ...(p.length ? [btn('고른 ' + p.length + '명은 이 값 그대로', '', () => send(p)), btn('고른 ' + p.length + '명 랜덤', '', () => auto(p))] : []), ...(D.mix.all || Object.keys(D.mix.cars).length ? [btn('랜덤으로 되돌리기', '', () => auto())] : []));
  }
  function drawMix(list) {
    const a = D.mix.all, n = Object.keys(D.mix.cars).length; if (!mx.mine && a) { mx.talk = a.talk; mx.show = a.show; mx.keep = a.till == null; } drawBar();
    $('mix-now').textContent = (a ? '지금: 상한 ' + mixText(a) + (a.till ? ' (오늘만)' : ' (계속, 날마다 다시 뽑기)') : '지금: 랜덤 (하루마다 캐릭터별로 뽑기)') + (n ? ' · 따로 정한 캐릭터 ' + n + '명' : '');
    const r = list.map((c) => realOf(c.name)).filter(Boolean), old = list.filter((c) => !dumbOf(V.view(), c).catch).length, avg = (k) => Math.round(r.reduce((s, x) => s + x[k], 0) / r.length);
    $('mix-real').textContent = (r.length ? '오늘 지금까지 실제로는 평균 수다 ' + avg('talk') + '% · 관종 ' + avg('show') + '%예요 (' + r.length + '명). ' : '') + (old ? old + '명은 예전 hyeong AIO 파일이라 %와 유행어를 못 따라와요. 새 파일로 바꿔 주세요.' : '');
  }
  /* 행동마다 조절 (형 2026-12-27 "행동별 조절을 만들되 절대 마을에서 20% 이상 안 일어나게끔, 그 안에서 내가 더 조절") */
  const tw = { pct: 20, mine: false }, LV = [['off', '안 함'], ['low', '드물게'], ['normal', '보통'], ['high', '자주']], SELF = 5;   // SELF = 안 정했을 때 게임이 알아서 뽑는 확률의 평균쯤
  const ONLY = { beside: '사람이 있을 때만', poke: '사람이 있을 때만', follow: '사람이 있을 때만', crowd: '둘 넘게 모여 있을 때만', fm: '헤네시스에서만', broke: '돈이 3만 메소보다 적을 때만', train: '내 캐릭터 셋이 같은 거리에 있을 때, 10분마다 뽑기',
    slip: '몬스터를 잡고 허공에 한 번 더', face: '웃음 · 곤란 · 울음 가운데 하나', solo: '장비를 주웠을 때나 레벨업 직전에 한마디', lvup: '레벨업하고 점프 · 줄에서 스탯 찍기 · 한마디', ks: '3분 내내 뺏기면 cc plz, 가끔 우는 표정', rope: '줄에 잠깐 매달리기', shy: '맞고 떨어지면 곤란한 표정. 본 사람이 있으면 쳐다보고 등 돌리기, 10분 안에 또 떨어지면 울기', miss: '발판으로 뛰었는데 못 올라가면 굳었다가 곤란한 표정', hi: '사냥터에 막 들어왔을 때 옆 사람을 보고 웃기', bye: '옆 사람을 돌아보고 웃은 다음 출발', chat: '파티에 내 캐릭터만 있을 때. 게임 메뉴에서 「파티끼리 대화」를 켠 캐릭터만' };
  const lvOf = (k) => D.acts.set[k] || 'normal';
  // 사냥할 때: 차례가 하나 왔을 때 그 행동이 뽑힐 몫 (게임이 뽑는 식 그대로). 파티 대화는 켠 캐릭터가 있을 때만 다른 행동의 몫에 넣어요
  let talks = false; const pc = (n) => (n > 0 && n < 9.95 && n % 1 ? String(Number(n.toFixed(1))) : String(Math.round(n))) + '%';
  function part(x, lv) { let me = 0, all = 0; for (const y of D.acts.list) if (y.part && (y.k === x.k || y.k !== 'chat' || talks)) { const w = y.part * D.acts.levels[y.k === x.k ? lv : lvOf(y.k)]; all += w; if (y.k === x.k) me = w; } return all ? me / all * 100 : 0; }
  const numOf = (x, lv) => (lv === 'off' ? '0%' : x.part ? pc(part(x, lv)) : x.pct ? pc(x.pct * D.acts.levels[lv]) : pc(tally({ [x.k]: lv }).out[x.k]));
  function tally(as = {}) {   // 장 보기 100번에 몇 번쯤인지. 줄인 만큼은 아무것도 안 하는 쪽으로, 늘린 것은 다른 행동의 몫에서
    const lvOf = (k) => as[k] || D.acts.set[k] || 'normal', ts = D.acts.list.filter((x) => x.at === 'town'), p = tw.mine || D.town.all ? tw.pct / 2 : SELF, out = {}; let all = 0;
    for (const col of ['show', 'talk']) { const W = ts.reduce((s, x) => s + x[col], 0), S = ts.reduce((s, x) => s + x[col] * D.acts.levels[lvOf(x.k)], 0); for (const x of ts) out[x.k] = (out[x.k] || 0) + p * x[col] * D.acts.levels[lvOf(x.k)] / Math.max(W, S) / 2; }
    for (const k in out) all += out[k]; return { out, all };
  }
  function drawActs() {
    const { all } = tally();
    for (const at of ['town', 'hunt']) $('acts-' + at).replaceChildren(...D.acts.list.filter((x) => x.at === at).map((x) => {
      const lv = lvOf(x.k), r = el('div', 'actr' + (lv === 'off' ? ' no' : '')), t = el('div'), g = el('div', 'lvl'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', x.ko);
      t.append(el('b', '', x.ko), el('small', '', lv === 'off' ? '안 해요' : ONLY[x.k] || ''));
      g.append(...LV.map(([v, ko]) => { const b = el('button', '', ko), n = numOf(x, v); b.append(el('i', '', n)); b.type = 'button'; b.setAttribute('aria-pressed', String(v === lv)); b.setAttribute('aria-label', ko + ' ' + n); b.addEventListener('click', () => { if (v !== lv) act('talk/act', { k: x.k, v }, x.ko + ': ' + ko + '. 15초 안에 바뀌어요').then(done); }); return b; })); r.append(t, g); return r;
    }));
    $('act-reset').replaceChildren(...(Object.keys(D.acts.set).length ? [btn('모두 보통으로', '', () => act('talk/act', { reset: true }, '행동을 모두 보통으로 되돌렸어요').then(done))] : [])); return all;
  }
  function drawTown(list) {
    const a = D.town.all, n = Object.keys(D.town.cars).length, p = [...ui.dpick]; if (!tw.mine) tw.pct = a ? a.pct : D.town.max; $('town-pct').value = tw.pct; $('town-pct-n').textContent = tw.pct + '%';
    const back = (j) => { if (j) tw.mine = false; return done(j); }, send = (names) => act('talk/town', { pct: tw.pct, ...(names ? { names } : {}) }, (names ? names.length + '명은 마을에서 놀 확률 ' + tw.pct + '%' : '캐릭터마다 0~' + tw.pct + '% 안에서 뽑았어요') + '. 15초 안에 바뀌어요').then(back), auto = (names) => act('talk/town', { auto: true, ...(names ? { names } : {}) }, '게임이 알아서 뽑아요 (20%까지)').then(back);
    $('town-go').replaceChildren(btn('모두에게 적용', 'primary', () => { if (!n || confirm('따로 정해 둔 ' + n + '명도 함께 바꿀까요?')) send(); }), ...(p.length ? [btn('고른 ' + p.length + '명은 이 값 그대로', '', () => send(p)), btn('고른 ' + p.length + '명 알아서', '', () => auto(p))] : []), ...(a || n ? [btn('알아서 하게 두기', '', () => auto())] : []));
    $('town-now').textContent = (a ? '지금: 캐릭터마다 0~' + a.pct + '%에서 날마다 뽑기' : '지금: 게임이 알아서 (캐릭터마다 하루 0~' + D.town.max + '%)') + (n ? ' · 따로 정한 캐릭터 ' + n + '명' : '');
    const L = list.map((c) => dumbOf(V.view(), c)); talks = L.some((d) => d.chat); const all = drawActs(), now = L.filter((d) => d.trips != null), t = now.reduce((s, d) => s + d.trips, 0), k = now.reduce((s, d) => s + (d.plays || 0), 0), old = L.length - now.length;
    $('town-real').textContent = '모두 합치면 장보기 100번에 많아야 ' + (all >= 1 ? Math.round(all) : all.toFixed(1)) + '번쯤이에요 (8시간에 몇 번까지를 다 썼으면 안 놀아요). ' + (t ? '실제로는 지금까지 장을 ' + num(t) + '번 봤고, 그중 ' + num(k) + '번 놀았어요 (' + (k / t * 100).toFixed(1) + '%). ' : '') + (old ? old + '명은 예전 hyeong AIO 파일이라 이 조절을 못 따라와요. 새 파일로 바꿔 주세요.' : '');
  }
  /* 오늘의 명대사 */
  let bestAll = false;
  function chat1(v, w) {
    const d = el('div', 'cv'), who = [...new Set(w.map((x) => x.car))], x0 = w[0], t = new Date(x0.at + KST).toISOString().slice(11, 16); d.append(el('span', 'sub', t + (x0.map ? ' · ' + (mapName(x0.map) || '맵 ' + x0.map) : '')));
    for (const x of w) { const i = who.indexOf(x.car), b = el('span', 'bub1' + (i ? ' c' + Math.min(i, 3) : '')); b.append(el('b', '', x.char || x.car), x.t); b.title = nm(v.carBy.get(x.car)) || x.car; d.append(b); } return d;
  }
  function drawBest(v) {
    const b = D.best, md = Number(b.day.slice(5, 7)) + '월 ' + Number(b.day.slice(8)) + '일'; $('best-day').textContent = b.list.length ? md : ''; $('best-more').hidden = b.list.length <= 3; $('best-more').textContent = bestAll ? '접기' : '더 보기';
    $('dumb-best').replaceChildren(...(b.list.length ? b.list.slice(0, bestAll ? 8 : 3).map((w) => chat1(v, w)) : [el('p', 'sub', '아직 없어요. 캐릭터들이 말을 하면 그날 제일 재미있는 대화를 여기에 골라 둬요')]));
  }
  const catchOf = (v, c) => { const t = dumbOf(v, c).catch, set = D.catches[String(c.char || '').trim().toLowerCase().slice(0, 24)]; return t && set ? set.t : t; };   // 방금 바꾼 것은 게임이 알려 오기 전에도 보이게
  const catchEdit = (c, t) => { const x = prompt(nm(c) + '의 유행어 (영어 50자까지, 비우면 다시 뽑기)', t || ''); if (x != null) act('talk/catch', { char: c.char, t: x }, (j) => '유행어: ' + j.t).then(done); };

  function drawNow(v) {
    $('dumb-times').replaceChildren(...TIMES.concat(TIMES.includes(D.count) ? [] : [D.count]).sort((a, b) => a - b).map((n) => chip(n ? n + '번까지' : '안 함', null, () => { if (n !== D.count) act('talk/set', { count: n }, (n ? '8시간에 ' + n + '번까지' : '덤브액션을 안 해요') + '. 15초 안에 바뀌어요').then(done); }, n === D.count)));
    const list = v.cars.filter((c) => dumbOf(v, c)), did = list.map((c) => dumbOf(v, c)).filter((d) => d.top != null), late = list.length - did.length, n = (m) => list.filter((c) => dumbOf(v, c).mode === m).length;
    $('dumb-note').textContent = (did.length ? '지난 8시간에 한 것: 평균 ' + (did.reduce((s, d) => s + (d.n8 || 0), 0) / did.length).toFixed(1) + '번 (' + did.length + '명). ' : '') + (late ? late + '명은 예전 hyeong AIO 파일이라 이 횟수를 못 따라와요. 새 파일로 바꿔 주세요.' : '');
    $('dumb-count').replaceChildren(...['show', 'talk', 'hunt'].map((m) => { const s = el('span', 'kchip', MODE[m][0]); s.style.setProperty('--k', MODE[m][1]); s.append(el('b', '', String(n(m)))); return s; }));
    $('dumb-all').replaceChildren(btn('모두 관종모드', '', () => { if (confirm('켜져 있는 캐릭터를 모두 관종모드로 바꿀까요?')) go1('show'); }), btn('모두 수다모드', '', () => { if (confirm('켜져 있는 캐릭터를 모두 수다모드로 바꿀까요?')) go1('talk'); }), btn('모두 사냥만', '', () => go1('hunt')), ...(D.go.length ? [btn('시킨 것 거두기', 'danger', () => act('talk/stop', {}, '거뒀어요. 이미 바뀐 모드는 정한 시간이 지나면 끝나요').then(done))] : []));
    const ok = new Set(list.map((c) => c.name)); [...ui.dpick].forEach((x) => { if (!ok.has(x)) ui.dpick.delete(x); }); drawMix(list); drawTown(list); drawBest(v);
    const bar = () => { const p = [...ui.dpick]; $('dumb-pick').hidden = !p.length; $('dumb-pick').replaceChildren(el('b', '', p.length + '명'), ...['show', 'talk', 'hunt'].map((m) => btn(MODE[m][0], m === 'show' ? 'primary' : '', () => go1(m, p))), el('small', 'muted', '%는 위의 「고른 ' + p.length + '명은 이 값 그대로」')); drawBar(); drawTown(list); }; bar();
    grid($('dumb-list'), { id: 'dumb', key: (c) => c.name, rows: list, pick: ui.dpick, onPick: bar, sort: ['mode', -1], empty: '덤브액션을 알려 온 캐릭터가 없어요. 새 hyeong AIO 파일로 켜진 캐릭터가 15초마다 알려 줘요', cols: [
      { k: 'name', t: '캐릭터', get: (c) => nm(c), cell: (c) => link(c) }, { k: 'lv', t: '레벨', get: (c) => c.level, n: 1, d: -1 }, { k: 'who', t: '성격', get: (c) => dumbOf(v, c).who },
      { k: 'mode', t: '지금', d: -1, get: (c) => ['hunt', 'talk', 'show'].indexOf(dumbOf(v, c).mode), cell: (c) => { const d = dumbOf(v, c), m = MODE[d.mode] || ['', '#8B95A5']; return [tag(m[0], m[1]), d.mode !== 'hunt' && d.left ? el('small', 'muted', ' ' + d.left + '분 남음') : '']; } },
      { k: 'day', t: '오늘', get: (c) => dumbOf(v, c).day, cell: (c) => { const m = pctOf(c.name); return m ? [m.talk + m.show + '%', el('small', 'muted', ' ' + mixText(m))] : dumbOf(v, c).day; }, hint: '형이 정한 % 안에서 이 캐릭터가 뽑은 값. 안 정했으면 하루마다 뽑아요: 조용한 날에는 0번에서 두 번쯤이에요' },
      { k: 'real', t: '실제', d: -1, n: 1, get: (c) => { const r = realOf(c.name); return r ? r.talk + r.show : null; }, cell: (c) => { const r = realOf(c.name); if (!r) return ''; const s = el('span', '', Math.round(r.talk + r.show) + '%'); s.title = '수다 ' + Math.round(r.talk) + '% · 관종 ' + Math.round(r.show) + '% (켜져 있던 ' + (r.t / 3600).toFixed(1) + '시간)'; return s; }, hint: '오늘 켜져 있던 시간 가운데 수다모드와 관종모드로 지낸 만큼' },
      { k: 'n8', t: '지난 8시간', d: -1, n: 1, get: (c) => dumbOf(v, c).n8, cell: (c) => { const d = dumbOf(v, c); return d.top == null ? '' : [(d.n8 || 0) + '번', el('small', 'muted', ' / ' + d.top + '번까지')]; }, hint: '덤브액션을 한 횟수. 이어지는 대화나 마을에서 한 번 논 것은 한 번으로 쳐요' },
      { k: 'tp', t: '마을 놀기', d: -1, n: 1, get: (c) => dumbOf(v, c).tp, cell: (c) => { const d = dumbOf(v, c); return d.tp == null ? '' : [d.tp + '%', d.trips ? el('small', 'muted', ' ' + (d.plays || 0) + '/' + d.trips + '번') : '']; }, hint: '장을 보고 나서 놀 확률과, 지금까지 논 횟수 / 장 본 횟수' },
      { k: 'catch', t: '유행어', get: (c) => catchOf(v, c), cell: (c) => { const t = catchOf(v, c); if (!t) return ''; const b = el('button', 'lk', t); b.type = 'button'; b.title = '누르면 바꿔요'; b.addEventListener('click', () => catchEdit(c, t)); return b; }, hint: '이 캐릭터만 쓰는 말. 누르면 바꿔요' }, { k: 'lol', t: '말버릇', get: (c) => [dumbOf(v, c).lol, dumbOf(v, c).emo].filter(Boolean).join('  ') }, { k: 'key', t: '타자', get: (c) => dumbOf(v, c).key, cell: (c) => { const k = dumbOf(v, c).key; return k ? '글자마다 ' + (k / 1000).toFixed(2) + '초' : ''; }, n: 1 },
      { k: 'town', t: '좋아하는 마을', get: (c) => dumbOf(v, c).town }, { k: 'pal', t: '단짝', get: (c) => (dumbOf(v, c).pal || {}).n, cell: (c) => { const p = dumbOf(v, c).pal; return p ? [p.n, el('small', 'muted', ' 같이 ' + Math.round((p.m || 0) / 60) + '시간')] : ''; }, hint: '세 시간 넘게 같이 사냥한 파티원이에요' },
      { k: 'chat', t: '파티 대화', get: (c) => (dumbOf(v, c).chat ? 1 : 0), cell: (c) => el('span', dumbOf(v, c).chat ? 'good' : 'muted', dumbOf(v, c).chat ? '켬' : '끔'), hint: 'hyeong AIO 메뉴의 「파티끼리 대화」. 켜기 전에 게임 채팅창을 파티로 바꿔 두세요' }] });
    $('dumb-rank').replaceChildren(...(D.rank.length ? D.rank.slice(0, 10).map((x, i) => { const c = v.carBy.get(x.car), r = el('div', 'todo'); r.append(tag((i + 1) + '등 · ' + num(x.n) + '번', i ? '#8B95A5' : '#E3A33B'), row(c ? link(c) : el('b', '', x.char || x.car), el('span', 'sub', '말 ' + x.say + ' · 표정 ' + x.face + ' · 마을 ' + x.town + ' · 행동 ' + x.act))); return r; }) : [el('p', 'sub', '아직 일지가 없어요')]));
  }
  function drawDiary(v) {
    const days = ['', ...D.days]; if (!days.includes(day)) day = ''; $('dumb-days').replaceChildren(...days.map((d) => chip(d ? Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일' : '방금 것', null, async () => { day = d; rows = null; dayBest = []; drawDiary(V.view()); if (d) try { const j = await get('/' + d); rows = j.rows.reverse(); dayBest = j.best || []; } catch (e) { toast('못 읽었어요 (' + e.message + ')', true); } drawDiary(V.view()); }, d === day)));
    $('day-best').hidden = !(day && dayBest.length); $('day-best').replaceChildren(...(day ? dayBest.slice(0, 4).map((w) => chat1(v, w)) : []));
    const src = day ? rows || [] : D.diary, kindOf = (t) => (/^“/.test(t) ? 'say' : / 시작$/.test(t) ? 'mode' : /^(마을|기차놀이|상점)/.test(t) ? 'town' : /^표정/.test(t) ? 'face' : 'act');
    const name = (x) => { const c = v.carBy.get(x.car); return (c && nm(c)) || x.char || x.car; }, q = who.trim().toLowerCase();
    $('dumb-kinds').replaceChildren(...[['', '전체'], ...Object.entries(KIND)].map(([k, t]) => chip(t, k ? src.filter((x) => kindOf(x.ko) === k).length : src.length, () => { kind = k; drawDiary(V.view()); }, k === kind)));
    const list = src.filter((x) => (!kind || kindOf(x.ko) === kind) && (!q || (name(x) + ' ' + (x.char || '') + ' ' + x.ko).toLowerCase().includes(q))), maps = window.mapName;
    $('dumb-diary').replaceChildren(...(list.length ? list.slice(0, 500).map((x) => { const c = v.carBy.get(x.car), d = el('div', 'ev dv'), t = new Date(x.at + KST).toISOString(); d.append(el('span', 'sub', (day ? '' : Number(t.slice(5, 7)) + '.' + Number(t.slice(8, 10)) + ' ') + t.slice(11, 19)), el('span', 'evk', KIND[kindOf(x.ko)]), row(c ? link(c) : el('b', '', x.char || x.car), el('span', '', x.ko), el('small', 'muted', x.map ? maps(x.map) || '맵 ' + x.map : ''))); return d; }) : [el('p', 'sub', day && !rows ? '읽는 중' : '여기에 맞는 기록이 없어요')]));
    $('dumb-more').textContent = list.length > 500 ? '최근 500개만 보여요 (전체 ' + num(list.length) + '개)' : '';
  }

  /* 대사 창고: 게임이 뽑는 것과 같은 방법으로 { a | b }를 골라 보기를 보여요 */
  const spin = (t) => { let s = t; while (/\{[^{}]*\}/.test(s)) s = s.replace(/\{([^{}]*)\}/, (_, x) => { const o = x.split('|'); return o[Math.floor(Math.random() * o.length)]; }); return s.replace(/\s+/g, ' ').trim(); };
  const real = (t) => t.replace(/\$exp/g, '63').replace(/\$lv/g, '24').replace(/\$meso/g, '120k').replace(/\$name/g, 'kobay').replace(/\$town/g, 'ellinia');
  const some = (list, n) => { const out = new Set(); for (let k = 0; k < n * 12 && out.size < n; k++) out.add(real(spin(list[Math.floor(Math.random() * list.length)]))); return [...out]; };
  function drawBank() {
    const box = $('dumb-bank'); if (!B) return box.replaceChildren(el('p', 'sub', '읽는 중'));
    const t = B.talk.find((x) => 't:' + x.id === spot); if (!t) return box.replaceChildren(...some(B.say[spot] || B.say.yay, 16).map((x) => el('span', 'bub1', x)));
    box.replaceChildren(...[...Array(5)].map(() => { const d = el('div', 'cv'), one = (l) => (l && l.length ? some(l, 1)[0] : null), say = (me, x) => { if (x) d.append(el('span', 'bub1' + (me ? '' : ' you'), x)); }; say(1, one(t.open)); say(0, one(t.answer)); say(1, t.id === 'exp' ? one(B.say.expmid) : one(t.close)); if (Math.random() < 0.4) say(0, one(t.more)); return d; }));
  }
  function drawLines() {
    $('dumb-total').textContent = '서로 다른 말 ' + num(D.lines) + '개 · 상황 ' + D.says + '가지 · 이야깃거리 ' + D.talks + '가지'; if (!B) load(true);
    $('dumb-tz').value = D.tz; $('dumb-hour').textContent = '지금 ' + D.hour + '시';
    const sel = $('dumb-spot'); if (B && !sel.options.length) { const g = (t, xs) => { const o = el('optgroup'); o.label = t; o.append(...xs.map(([v, n]) => new Option(n, v))); return o; }; sel.append(g('상황', Object.keys(B.say).map((k) => [k, SAY[k] || k])), g('주고받는 이야기', B.talk.map((x) => ['t:' + x.id, TOPIC[x.id] || x.id]))); sel.value = spot; $('my-at').append(...Object.keys(B.say).filter((k) => k !== 'catch').map((k) => new Option(SAY[k] || k, k))); drawBank(); }
    $('my-n').textContent = D.mine.length ? D.mine.length + '개' : ''; $('my-list').replaceChildren(...(D.mine.length ? [...D.mine].reverse().map((m) => { const r = el('div', 'todo'), mid = el('div'); if (m.at) mid.append(el('b', '', m.t), el('p', 'sub', SAY[m.at] || m.at)); else mid.append(el('b', '', m.open), el('p', 'sub', m.answers.length ? '대답: ' + m.answers.join(' / ') : '대답은 맞장구로')); r.append(tag(m.at ? '한마디' : '이야기', m.at ? '#6EA0FF' : '#46BFAE'), mid, btn('빼기', 'danger', () => act('talk/drop', { id: m.id }, '뺐어요').then(done))); return r; }) : [el('p', 'sub', '아직 넣은 말이 없어요')]));
    const nm = D.names || { mine: [], gave: [], total: 0 }; $('nm-n').textContent = nm.total ? '지금까지 ' + num(nm.total) + '개 나눠 줌' : '';
    if (document.activeElement !== $('nm-t') && !$('nm-t').dataset.mine) $('nm-t').value = nm.mine.join('\n');
    $('nm-list').replaceChildren(...(nm.gave.length ? nm.gave.slice(0, 40).map((x) => { const s = el('span', 'bub1', x.n); s.title = x.by + '에 준 이름'; return s; }) : [el('p', 'sub', '아직 나눠 준 이름이 없어요')]));
    $('ln-on').replaceChildren(chip('배우기 켬', null, () => act('talk/set', { learn: true }, '배우기를 켰어요').then(done), D.learn), chip('끔', null, () => act('talk/set', { learn: false }, '배우기를 껐어요. 배운 말도 안 써요').then(done), !D.learn));
    $('ln-n').textContent = D.learned.length ? D.learned.length + '개' : ''; $('ln-wait').textContent = D.wait ? '한 사람만 한 말 ' + num(D.wait) + '개는 두 번째 사람이 할 때까지 기다려요.' : '';
    grid($('ln-list'), { id: 'learn', key: (x) => x.k, rows: D.learned, sort: ['who', -1], page: 60, empty: '아직 배운 말이 없어요. 서로 다른 두 사람이 한 말만 배워요', cols: [{ k: 't', t: '말', get: (x) => x.t, c: 'wrap' }, { k: 'say', t: '어디에 쓰나', get: (x) => (x.say ? SAY[x.say] || x.say : '이야기 꺼내기'), cell: (x) => (x.say ? SAY[x.say] || x.say : ['이야기 꺼내기', x.answers.length ? el('small', 'muted', ' 대답: ' + x.answers.join(' / ')) : '']), c: 'wrap' }, { k: 'who', t: '한 사람', get: (x) => x.who, cell: (x) => x.who + (x.who >= 6 ? '명 넘게' : '명'), n: 1, d: -1 }, { k: 'n', t: '횟수', get: (x) => x.n, n: 1, d: -1 }, { k: 'x', t: '', cell: (x) => btn('지우기', 'danger', () => act('talk/forget', { k: x.k }, '지웠어요. 다시 안 배워요').then(done)) }] });
  }
  function draw() { const v = V.view(); if (!v || !D || ui.tab !== 'dumb') return; ({ now: drawNow, diary: drawDiary, lines: drawLines })[ui.sub.dumb || 'now'](v); }
  window.drawDumb = () => { draw(); load(); };
  // 캐릭터 카드에 보이는 한 줄 (main.js liveRows)
  window.dumbText = (d) => (d ? [d.who, (MODE[d.mode] || [''])[0] + (d.mode !== 'hunt' && d.left ? ' ' + d.left + '분 남음' : ''), d.day, d.lol ? '말버릇 ' + d.lol : '', d.catch ? '유행어 ' + d.catch : '', d.pal ? '단짝 ' + d.pal.n : ''].filter(Boolean).join(' · ') : '');

  $('dumb-min').replaceChildren(...[5, 15, 30, 60, 120].map((m) => new Option(m + '분', m))); $('dumb-min').value = '15';
  for (const [k, o] of [['talk', 'show'], ['show', 'talk']]) $('mix-' + k).addEventListener('input', (e) => { mx[k] = Number(e.target.value); mx[o] = Math.min(mx[o], 100 - mx[k]); mx.mine = true; if (D) drawBar(); });
  $('town-pct').addEventListener('input', (e) => { tw.pct = Number(e.target.value); tw.mine = true; $('town-pct-n').textContent = tw.pct + '%'; if (D) drawActs(); });
  $('best-more').addEventListener('click', () => { bestAll = !bestAll; drawBest(V.view()); });
  $('dumb-tz').addEventListener('change', (e) => { act('talk/set', { tz: e.target.value }, '아침 · 밤 말의 기준을 바꿨어요').then(done); e.target.blur(); });
  $('dumb-spot').addEventListener('change', (e) => { spot = e.target.value; e.target.blur(); drawBank(); }); $('dumb-again').addEventListener('click', drawBank);
  document.addEventListener('maps', () => { if (D) { drawBest(V.view()); drawDiary(V.view()); } });   // 맵 이름을 읽은 뒤 한 번 더
  $('dumb-q').addEventListener('input', (e) => { who = e.target.value; if (D) drawDiary(V.view()); });
  $('my-say').addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target; if (done(await act('talk/add', { at: $('my-at').value, t: $('my-t').value }, '넣었어요. 켜진 캐릭터는 15초 안에 받아 가요'))) f.reset(); });
  $('nm-t').addEventListener('input', (e) => { e.target.dataset.mine = '1'; });
  $('nm-form').addEventListener('submit', async (e) => { e.preventDefault(); const r = await act('talk/names', { t: $('nm-t').value }, '저장했어요. 다음에 만드는 캐릭터부터 이 이름을 써요'); if (done(r)) { delete $('nm-t').dataset.mine; if (r.skip && r.skip.length) toast('이미 쓴 이름은 뺐어요: ' + r.skip.slice(0, 5).join(', ')); } });
  $('my-talk').addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target; if (done(await act('talk/add', { open: $('my-open').value, answers: lines('my-ans') }, '넣었어요. 켜진 캐릭터는 15초 안에 받아 가요'))) f.reset(); });
})();
