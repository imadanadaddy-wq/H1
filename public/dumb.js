// 덤브 탭 (형 2026-12-26 "이 덤브액션이 내 스크립트의 제일 특징이 됐으면 해서요"): 캐릭터마다 성격 · 지금 모드, 덤브 일지, 대사(형이 넣은 말 · 배운 말 · 대사 창고).
// 무슨 말을 언제 할지는 hyeong AIO가 정해요. 여기서는 보고, 말을 넣고, 지금 모드를 바꾸라고 시키기만 해요. 자료는 GET /api/talk, 대사 창고는 /api/talk/bank
(() => {
  const MODE = { hunt: ['사냥모드', '#8B95A5'], show: ['관종모드', '#F0883E'], talk: ['수다모드', '#46BFAE'] }, KIND = { say: '말', face: '표정', town: '마을', act: '행동', mode: '모드' };
  const RATE = [['low', '조용히', '보통의 절반쯤만 나와요'], ['normal', '보통', '캐릭터마다 하루 뽑기 그대로예요'], ['high', '많이', '보통의 1.6배쯤 나와요. 사냥 시간이 조금 줄어요']];
  const SAY = { yay: '레벨업했을 때', gratz: '남이 레벨업했을 때 축하', thanks: '축하에 고맙다고', lv30: '30레벨', lv50: '50레벨', lv70: '70레벨', job: '전직', omg: '장비를 주웠을 때', omgback: '남이 장비를 주웠을 때', bar: '경험치 95%가 넘었을 때', barback: '곧 레벨업이라는 말에',
    cc: '몬스터를 뺏겼을 때 부탁', oops: '그래도 안 갈 때', brb: '상점 가기 전', okbrb: '다녀오라는 대답', back: '돌아왔을 때', wb: '돌아온 친구에게', hi: '만났을 때 인사', hipal: '단짝을 만났을 때', hiback: '인사에 대답', cya: '쉬러 나갈 때', cyaback: '잘 가라는 대답', rip: '친구가 죽었을 때', dead: '내가 죽었을 때',
    gogo: 'KPQ 시작', gogoback: 'KPQ 시작에 대답', gj: 'KPQ 끝', gjback: 'KPQ 끝에 대답', exphigh: '경험치 대답을 듣고 (80% 넘음)', expmid: '경험치 대답을 듣고 (30% 넘음)', explow: '경험치 대답을 듣고 (30% 아래)', forgot: '물약을 덜 샀을 때', broke: '돈이 없을 때', crowd: '남들 이야기 사이에서', townlol: '한참 뒤 늦은 웃음', fm: '자유시장에서', train: '기차놀이', trainback: '기차놀이에 대답', noans: '아무도 대답을 안 할 때', filler: '맞장구' };
  const TOPIC = { exp: '경험치 얼마', level: '레벨', tired: '피곤함', hungry: '배고픔', lag: '렉', drops: '드롭', pots: '물약', mobhurt: '몬스터가 아픔', till: '다음 레벨까지', bored: '심심함', joke: '농담', chill: '편안함', music: '배경음악', pet: '펫', slime: '슬라임', mushroom: '버섯', snail: '달팽이', town: '좋아하는 마을', henesys: '헤네시스', weather: '날씨', school: '학교 · 일', time: '몇 시', howlong: '몇 시간째', meso: '돈', gear: '장비', scroll: '주문서', boss: '보스', job2: '직업', hat: '모자', friend: '친구', plans: '주말 계획', rope: '밧줄', jumpquest: '점프 퀘스트', star: '표창', dream: '꿈', old: '옛날 이야기', quest: '퀘스트', collect: '가방 정리', coffee: '커피 · 간식', count: '몇 마리 잡았나', look: '저기 봐', guess: '맞혀 봐', would: '둘 중 하나', zoom: '빨리 걷기', view: '경치', name: '이름', scary: '무서운 것', lucky: '운', win: '내기', sing: '노래', secret: '비밀', favmob: '좋아하는 몬스터', pc: '자판 · 손', movie: '영화', ghost: '몬스터가 숨음', birthday: '기념일', afk: '잠깐 자리 비움' };
  let D = null, at = 0, busy = false, B = null, day = '', rows = null, kind = '', who = '', spot = 'yay';
  const head = () => ({ cache: 'no-store', headers: A.token() ? { Authorization: 'Bearer ' + A.token() } : {} }), get = async (p) => { const r = await fetch('/api/talk' + p, head()); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
  async function load(force) {
    if (busy || (!force && D && Date.now() - at < 12000)) return; busy = true;
    try { D = await get(''); at = Date.now(); if (ui.sub.dumb === 'lines' && !B) B = await get('/bank'); draw(); } catch (e) { $('dumb-note').textContent = '덤브 자료를 못 읽었어요 (' + e.message + ')'; } finally { busy = false; }
  }
  const done = (j) => { if (j) load(true); return j; };
  const dumbOf = (v, c) => { const L = liveOf(v, c); return (L && L.dumb) || null; };
  ui.dpick = new Set();

  const go1 = (mode, names) => { const min = Number($('dumb-min').value) || 15; return act('talk/go', { mode, min, ...(names ? { names } : {}) }, (j) => (names ? names.length + '명 ' : '모두 ') + MODE[mode][0] + ' ' + j.min + '분. 15초 안에 바뀌어요').then(done); };
  function drawNow(v) {
    $('dumb-rate').replaceChildren(...RATE.map(([k, t, tip]) => { const b = chip(t, null, () => { if (k !== D.rate) act('talk/set', { rate: k }, '전체 빈도: ' + t).then(done); }, k === D.rate); b.title = tip; return b; }));
    $('dumb-note').textContent = RATE.find((x) => x[0] === D.rate)[2] + '. 평소에는 사냥모드라 덤브액션이 없고, 가끔 관종모드나 수다모드가 걸려요. 하루마다 따로 뽑아서 하나도 없는 날도, 많은 날도 있어요.';
    const list = v.cars.filter((c) => dumbOf(v, c)), n = (m) => list.filter((c) => dumbOf(v, c).mode === m).length;
    $('dumb-count').replaceChildren(...['show', 'talk', 'hunt'].map((m) => { const s = el('span', 'kchip', MODE[m][0]); s.style.setProperty('--k', MODE[m][1]); s.append(el('b', '', String(n(m)))); return s; }));
    $('dumb-all').replaceChildren(btn('모두 관종모드', '', () => { if (confirm('켜져 있는 캐릭터를 모두 관종모드로 바꿀까요?')) go1('show'); }), btn('모두 수다모드', '', () => { if (confirm('켜져 있는 캐릭터를 모두 수다모드로 바꿀까요?')) go1('talk'); }), btn('모두 사냥만', '', () => go1('hunt')), ...(D.go.length ? [btn('시킨 것 거두기', 'danger', () => act('talk/stop', {}, '거뒀어요. 이미 바뀐 모드는 정한 시간이 지나면 끝나요').then(done))] : []));
    const ok = new Set(list.map((c) => c.name)); [...ui.dpick].forEach((x) => { if (!ok.has(x)) ui.dpick.delete(x); });
    const bar = () => { const p = [...ui.dpick]; $('dumb-pick').hidden = !p.length; $('dumb-pick').replaceChildren(el('b', '', p.length + '명'), ...['show', 'talk', 'hunt'].map((m) => btn(MODE[m][0], m === 'show' ? 'primary' : '', () => go1(m, p)))); }; bar();
    grid($('dumb-list'), { id: 'dumb', key: (c) => c.name, rows: list, pick: ui.dpick, onPick: bar, sort: ['mode', -1], empty: '덤브액션을 알려 온 캐릭터가 없어요. 새 hyeong AIO 파일로 켜진 캐릭터가 15초마다 알려 줘요', cols: [
      { k: 'name', t: '캐릭터', get: (c) => nm(c), cell: (c) => link(c) }, { k: 'lv', t: '레벨', get: (c) => c.level, n: 1, d: -1 }, { k: 'who', t: '성격', get: (c) => dumbOf(v, c).who },
      { k: 'mode', t: '지금', d: -1, get: (c) => ['hunt', 'talk', 'show'].indexOf(dumbOf(v, c).mode), cell: (c) => { const d = dumbOf(v, c), m = MODE[d.mode] || ['', '#8B95A5']; return [tag(m[0], m[1]), d.mode !== 'hunt' && d.left ? el('small', 'muted', ' ' + d.left + '분 남음') : '']; } },
      { k: 'day', t: '오늘', get: (c) => dumbOf(v, c).day, hint: '하루마다 뽑아요: 조용한 날에는 거의 안 해요' }, { k: 'lol', t: '말버릇', get: (c) => [dumbOf(v, c).lol, dumbOf(v, c).emo].filter(Boolean).join('  ') }, { k: 'key', t: '타자', get: (c) => dumbOf(v, c).key, cell: (c) => { const k = dumbOf(v, c).key; return k ? '글자마다 ' + (k / 1000).toFixed(2) + '초' : ''; }, n: 1 },
      { k: 'town', t: '좋아하는 마을', get: (c) => dumbOf(v, c).town }, { k: 'pal', t: '단짝', get: (c) => (dumbOf(v, c).pal || {}).n, cell: (c) => { const p = dumbOf(v, c).pal; return p ? [p.n, el('small', 'muted', ' 같이 ' + Math.round((p.m || 0) / 60) + '시간')] : ''; }, hint: '세 시간 넘게 같이 사냥한 파티원이에요' },
      { k: 'chat', t: '파티 대화', get: (c) => (dumbOf(v, c).chat ? 1 : 0), cell: (c) => el('span', dumbOf(v, c).chat ? 'good' : 'muted', dumbOf(v, c).chat ? '켬' : '끔'), hint: 'hyeong AIO 메뉴의 「파티끼리 대화」. 켜기 전에 게임 채팅창을 파티로 바꿔 두세요' }] });
    $('dumb-rank').replaceChildren(...(D.rank.length ? D.rank.slice(0, 10).map((x, i) => { const c = v.carBy.get(x.car), r = el('div', 'todo'); r.append(tag((i + 1) + '등 · ' + num(x.n) + '번', i ? '#8B95A5' : '#E3A33B'), row(c ? link(c) : el('b', '', x.char || x.car), el('span', 'sub', '말 ' + x.say + ' · 표정 ' + x.face + ' · 마을 ' + x.town + ' · 행동 ' + x.act))); return r; }) : [el('p', 'sub', '아직 일지가 없어요')]));
  }
  function drawDiary(v) {
    const days = ['', ...D.days]; if (!days.includes(day)) day = ''; $('dumb-days').replaceChildren(...days.map((d) => chip(d ? Number(d.slice(5, 7)) + '월 ' + Number(d.slice(8)) + '일' : '방금 것', null, async () => { day = d; rows = null; drawDiary(V.view()); if (d) try { rows = (await get('/' + d)).rows.reverse(); } catch (e) { toast('못 읽었어요 (' + e.message + ')', true); } drawDiary(V.view()); }, d === day)));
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
    const sel = $('dumb-spot'); if (B && !sel.options.length) { const g = (t, xs) => { const o = el('optgroup'); o.label = t; o.append(...xs.map(([v, n]) => new Option(n, v))); return o; }; sel.append(g('상황', Object.keys(B.say).map((k) => [k, SAY[k] || k])), g('주고받는 이야기', B.talk.map((x) => ['t:' + x.id, TOPIC[x.id] || x.id]))); sel.value = spot; $('my-at').append(...Object.keys(B.say).map((k) => new Option(SAY[k] || k, k))); drawBank(); }
    $('my-n').textContent = D.mine.length ? D.mine.length + '개' : ''; $('my-list').replaceChildren(...(D.mine.length ? [...D.mine].reverse().map((m) => { const r = el('div', 'todo'), mid = el('div'); if (m.at) mid.append(el('b', '', m.t), el('p', 'sub', SAY[m.at] || m.at)); else mid.append(el('b', '', m.open), el('p', 'sub', m.answers.length ? '대답: ' + m.answers.join(' / ') : '대답은 맞장구로')); r.append(tag(m.at ? '한마디' : '이야기', m.at ? '#6EA0FF' : '#46BFAE'), mid, btn('빼기', 'danger', () => act('talk/drop', { id: m.id }, '뺐어요').then(done))); return r; }) : [el('p', 'sub', '아직 넣은 말이 없어요')]));
    $('ln-on').replaceChildren(chip('배우기 켬', null, () => act('talk/set', { learn: true }, '배우기를 켰어요').then(done), D.learn), chip('끔', null, () => act('talk/set', { learn: false }, '배우기를 껐어요. 배운 말도 안 써요').then(done), !D.learn));
    $('ln-n').textContent = D.learned.length ? D.learned.length + '개' : ''; $('ln-wait').textContent = D.wait ? '한 사람만 한 말 ' + num(D.wait) + '개는 두 번째 사람이 할 때까지 기다려요.' : '';
    grid($('ln-list'), { id: 'learn', key: (x) => x.k, rows: D.learned, sort: ['who', -1], page: 60, empty: '아직 배운 말이 없어요. 서로 다른 두 사람이 한 말만 배워요', cols: [{ k: 't', t: '말', get: (x) => x.t, c: 'wrap' }, { k: 'say', t: '어디에 쓰나', get: (x) => (x.say ? SAY[x.say] || x.say : '이야기 꺼내기'), cell: (x) => (x.say ? SAY[x.say] || x.say : ['이야기 꺼내기', x.answers.length ? el('small', 'muted', ' 대답: ' + x.answers.join(' / ')) : '']), c: 'wrap' }, { k: 'who', t: '한 사람', get: (x) => x.who, cell: (x) => x.who + (x.who >= 6 ? '명 넘게' : '명'), n: 1, d: -1 }, { k: 'n', t: '횟수', get: (x) => x.n, n: 1, d: -1 }, { k: 'x', t: '', cell: (x) => btn('지우기', 'danger', () => act('talk/forget', { k: x.k }, '지웠어요. 다시 안 배워요').then(done)) }] });
  }
  function draw() { const v = V.view(); if (!v || !D || ui.tab !== 'dumb') return; ({ now: drawNow, diary: drawDiary, lines: drawLines })[ui.sub.dumb || 'now'](v); }
  window.drawDumb = () => { draw(); load(); };
  // 캐릭터 카드에 보이는 한 줄 (main.js liveRows)
  window.dumbText = (d) => (d ? [d.who, (MODE[d.mode] || [''])[0] + (d.mode !== 'hunt' && d.left ? ' ' + d.left + '분 남음' : ''), d.day, d.lol ? '말버릇 ' + d.lol : '', d.pal ? '단짝 ' + d.pal.n : ''].filter(Boolean).join(' · ') : '');

  $('dumb-min').replaceChildren(...[5, 15, 30, 60, 120].map((m) => new Option(m + '분', m))); $('dumb-min').value = '15';
  $('dumb-spot').addEventListener('change', (e) => { spot = e.target.value; e.target.blur(); drawBank(); }); $('dumb-again').addEventListener('click', drawBank);
  document.addEventListener('maps', () => { if (D) drawDiary(V.view()); });   // 맵 이름을 읽은 뒤 한 번 더
  $('dumb-q').addEventListener('input', (e) => { who = e.target.value; if (D) drawDiary(V.view()); });
  $('my-say').addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target; if (done(await act('talk/add', { at: $('my-at').value, t: $('my-t').value }, '넣었어요. 켜진 캐릭터는 15초 안에 받아 가요'))) f.reset(); });
  $('my-talk').addEventListener('submit', async (e) => { e.preventDefault(); const f = e.target; if (done(await act('talk/add', { open: $('my-open').value, answers: lines('my-ans') }, '넣었어요. 켜진 캐릭터는 15초 안에 받아 가요'))) f.reset(); });
})();
