// VCW 화면: 탭 여덟 개 (현황 · 통계 · 72시간 · 격리·밴 · 계정 · 아이템 · 프록시 · 기록). 주소 뒤 #이름으로 탭을 기억해요. 10초마다 /api/all을 다시 읽어요.
const $ = (id) => document.getElementById(id);
function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids.flat()) if (k != null && k !== false) e.append(k); return e; }
function btn(text, on, cls) { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.addEventListener('click', on); return b; }
// 그림은 모두 메이플 안의 아이콘이에요. /img/icons.png 한 장에 10칸씩 아래 차례로 들어 있어요 (w_ 무기, s_ 주문서, z_ 마을 로고). 말뜻에 맞는 그림이 없는 자리에는 안 넣어요
const ICONS = 'w_sword1 w_sword2 w_axe1 w_axe2 w_mace1 w_mace2 w_spear w_pole w_dagger w_claw w_wand w_staff w_bow w_xbow hat top bottom overall shoes gloves shield cape earring pet s_lo s_mid s_hi s_chaos laptop tv watch tomb id bag rock diary sand chair trophy medal lie slot stop plug key alarm scope robot binocular paper exp map coin meso z_henesys z_ellinia z_perion z_kerning z_lith z_sleepy z_isle z_south'.split(' ');
function paint(i, name, px) { const n = Math.max(0, ICONS.indexOf(name)); i.classList.add('ic'); i.style.cssText = '--c:' + n % 10 + ';--r:' + Math.floor(n / 10) + (px ? ';--px:' + px + 'px' : ''); return i; }
for (const i of document.querySelectorAll('[data-ic]')) paint(i, i.dataset.ic);
const ic = (name, px) => { const i = paint(el('i'), name, px); i.setAttribute('aria-hidden', 'true'); return i; };
// 글 속의 {이름}을 아이콘으로: tx('{medal} 22레벨')
const tx = (t, px) => String(t).split(/\{(\w+)\}/).map((x, i) => (i % 2 ? ic(x, px || 18) : x)).filter((x) => x !== ''), plainText = (t) => t.replace(/\{\w+\}\s*/g, '');
const tag = (cls, text, title) => { const t = el('span', 'tag ' + cls, text); if (title) t.title = title; return t; };
let token = localStorage.getItem('vcw-token') || '', V = null, filter = 'run', pxFilter = 'all', evFilter = 'all', lvFilter = 'count', itemFilter = 'all', band = 'all', hatDay = 'd0', showGone = false, showCheap = false, scKind = '', zoneNow = '', menu = null, checkPc = 1;
function toast(text, bad) { const t = $('toast'); t.textContent = text; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3500); }
async function api(path, body) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 && !i) { const t = prompt('VCW 토큰'); if (!t) throw new Error('로그인이 필요해요'); token = t.trim(); localStorage.setItem('vcw-token', token); continue; }
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || '서버 답 ' + r.status); return j;
  }
}
const tileShow = async (no, on) => { await act('tile/show', { ...(no ? { no } : {}), on }, on ? '켜 달라고 했어요. 5초쯤 걸려요' : '꺼 달라고 했어요. 5초쯤 걸려요'); setTimeout(load, 6500); };
const tileBtn = (p) => { const b = btn(p.tile.wait ? '기다리는 중…' : p.tile.shown ? '미리보기 끄기' : '미리보기 켜기', () => tileShow(p.no, !p.tile.shown), 'small'); b.disabled = p.tile.wait; return b; };
async function act(path, body, done) { try { await api(path, body); if (done) toast(done); await load(); } catch (e) { toast(e.message, true); } }
const kst = (t) => new Date(new Date(t).getTime() + 9 * 3600000).toISOString();
const when = (t) => (t ? kst(t).slice(5, 16).replace('T', ' ') : '');
function ago(t, now) { if (!t) return ''; const s = Math.max(0, Math.round((now - new Date(t).getTime()) / 1000)); return s < 60 ? s + '초 전' : s < 3600 ? Math.floor(s / 60) + '분 전' : s < 172800 ? Math.floor(s / 3600) + '시간 전' : Math.floor(s / 86400) + '일 전'; }
function left(t, now) { const m = Math.round((new Date(t).getTime() - now) / 60000); return m <= 0 ? null : m < 60 ? m + '분' : Math.floor(m / 60) + '시간 ' + (m % 60) + '분'; }
const STATE = { new: ['muted', '대기'], run: ['info', '진행 중'], done: ['good', '완료'], rest: ['info', '쉬는 중'], ban: ['bad', '밴 의심'] };
// 정렬: 표의 머리글을 누르면 내림차순 → 오름차순 → 원래대로. 칸에 key()로 붙인 값(data-s)이 있으면 그것으로, 없으면 보이는 글로 줄을 세워요
let sorts = {}; try { sorts = JSON.parse(localStorage.getItem('vcw-sort')) || {}; } catch { /* 처음 */ }
const key = (td, v) => { td.dataset.s = v == null ? '' : typeof v === 'boolean' ? Number(v) : v; return td; }, time = (t) => (t ? new Date(t).getTime() : null);
const none = (x) => x === '' || x === '—', numeric = (l) => l.some((x) => !none(x)) && l.every((x) => none(x) || Number.isFinite(Number(x)));
function ordered(list, keys, up) {   // 값이 없는 것은 늘 맨 뒤
  const n = numeric(keys), at = list.map((x, i) => [x, keys[i], i]);
  return at.sort(([, x, i], [, y, j]) => (none(x) || none(y) ? none(x) - none(y) : (n ? Number(x) - Number(y) : x.localeCompare(y, 'ko', { numeric: true })) * (up ? 1 : -1)) || i - j).map(([x]) => x);
}
function sortBtn(id, i, text, first) {   // first: 처음 눌렀을 때 오름차순인지 (글은 가나다, 숫자는 큰 것부터)
  const now = sorts[id] && sorts[id].i === i ? sorts[id] : null, b = el('button', 'sort', tx(text), el('i', '', now ? (now.up ? '▲' : '▼') : '⇅')); b.type = 'button'; b.setAttribute('aria-pressed', String(!!now)); b.title = now ? (now.up ? '오름차순' : '내림차순') : '눌러서 정렬';
  b.addEventListener('click', () => { if (!now) sorts[id] = { i, up: first }; else if (now.up === first) sorts[id] = { i, up: !first }; else delete sorts[id]; try { localStorage.setItem('vcw-sort', JSON.stringify(sorts)); } catch { /* 못 적어도 돼요 */ } draw(); });
  return b;
}
// 캐릭터마다 레벨: 만든 차례로 ①②③, 다 키운 것은 초록
const SLOT = '①②③④⑤⑥', slots = (a, goal) => el('span', 'chars', a.chars.length ? a.chars.map((c, i) => hint(el('span', c.max >= goal ? 'ok' : '', el('i', '', SLOT[(c.slot || i + 1) - 1] || '·'), String(c.max)), c.name + ' Lv.' + c.max, c.done_at ? when(c.done_at) + '에 다 키움' : '')) : el('span', 'muted', '아직 없음'));
const LIMIT = 30, opened = new Set();   // 긴 표는 30줄만 먼저 보여 주고, 「더 보기」를 누른 표는 다 보여요
function table(t, heads, rows, empty, limit = LIMIT) {
  const keys = (i) => rows.map((r) => { const td = r.children[i]; return td ? td.dataset.s ?? td.textContent.trim() : ''; }), by = sorts[t.id];
  if (by && typeof heads[by.i] === 'string' && heads[by.i]) rows = ordered(rows, keys(by.i), by.up);
  const long = rows.length > limit + 5, show = long && !opened.has(t.id) ? rows.slice(0, limit) : rows;
  for (const r of show) [...r.children].forEach((td, i) => { if (typeof heads[i] === 'string' && heads[i]) td.dataset.h = plainText(heads[i]); });   // 전화기에서는 머리줄이 없어서 칸마다 이름을 붙여요
  t.replaceChildren(el('thead', '', el('tr', '', heads.map((h, i) => { const th = el('th', '', typeof h === 'string' && h && rows.length > 1 ? sortBtn(t.id, i, h, !numeric(keys(i))) : typeof h === 'string' ? tx(h) : h); if (by && by.i === i) th.setAttribute('aria-sort', by.up ? 'ascending' : 'descending'); return th; }))), el('tbody', '', rows.length ? show : el('tr', '', (() => { const td = el('td', 'empty', empty); td.colSpan = heads.length; return td; })())));
  if (!t.nextElementSibling) t.after(el('div', 'more-row'));
  t.nextElementSibling.replaceChildren(...(long ? [btn(opened.has(t.id) ? '처음 ' + limit + '개만 보기' : rows.length - limit + '개 더 보기', () => { if (!opened.delete(t.id)) opened.add(t.id); draw(); })] : []));
}
const name = (a) => [el('b', '', a.name || '이름 없음'), el('span', 'sub id', ' #' + a.id + (a.orig && a.orig !== a.name ? ' · ' + a.orig : ''))];

// 갖고 있는 계정: 처음 셋만 보여 주고, 나머지는 누르면 펼쳐요 (한둘 남을 때는 그냥 다 보여 줘요)
function whoList(id, who) {
  const long = who.length > 4, all = opened.has(id), show = long && !all ? who.slice(0, 3) : who, out = show.flatMap(([t, n], i) => [i ? ', ' : '', el('span', 'nb', t + (n > 1 ? ' ×' + n : ''))]);
  if (long) { const b = btn(all ? '접기' : '+' + (who.length - 3), () => { if (!opened.delete(id)) opened.add(id); draw(); }, 'mini'); b.setAttribute('aria-expanded', String(all)); if (!all) b.setAttribute('aria-label', who.length - 3 + '개 계정 더 보기'); out.push(' ', b); }
  return out;
}
// 묻는 창: 할 일을 버튼으로 골라요. choices는 [글, 누르면 할 일]
function ask(title, lines, choices) {
  const d = $('ask'), h = el('h2', '', title); h.id = 'ask-t';
  d.replaceChildren(h, el('ul', '', lines.filter(Boolean).map((t) => el('li', '', t))), el('div', 'choices', choices.map(([t, on], i) => btn(t, () => { d.close(); on(); }, i ? '' : 'main')), btn('취소', () => d.close())));
  d.showModal();
}
// 묶어서 켜기: 아이템을 가진 계정을 한 번에 켜요. 쉬는 중인 것이 섞여 있으면 어떻게 할지 물어봐요 (보관 · 밴 계정은 못 켜요)
const canCall = (a) => !a.gone && !a.call && !a.kept && (a.state === 'run' || (!a.running && ['new', 'rest', 'done'].includes(a.state)));
function callBtn(what, list, text, cls = 'main') {
  const go = [...new Set(list)].filter(canCall), off = go.filter((a) => a.state !== 'run'), on = go.filter((a) => a.state === 'run'); if (!off.length) return null;
  return btn((text || 'N개 묶어서 켜기').replace('N', off.length), () => {
    const live = V.pcs.filter((p) => p.live), free = Math.max(0, live.reduce((s, p) => s + Math.max(0, p.seats - V.accounts.filter((a) => a.pc === p.no).length), 0) - V.accounts.filter((a) => a.call && a.state === 'new').length);
    const sleep = off.filter((a) => a.state === 'rest' && left(a.trade_at, V.now)), up = off.filter((a) => !sleep.includes(a)), run = (l) => () => act('accounts/call', { ids: [...on, ...l].map((a) => a.id) }, l.length + '개를 켜요. 자리가 나는 대로 하나씩 들어가요');
    ask(what + ' ' + off.length + '개를 켤까요?', [
      sleep.length ? (sleep.length === off.length ? '모두 ' : sleep.length + '개는 ') + '아직 ' + V.rule.trade_h + '시간이 안 지나서 거래가 안 풀렸어요. 켜면 남은 시간을 안 쉬고 바로 들어가요.' : '',
      on.length ? '이미 켜져 있는 ' + on.length + '개는 그대로 두고, ' + V.rule.rest_level + '레벨이 돼도 안 닫아요.' : '',
      live.length ? '지금 빈 자리는 ' + free + '개예요.' + (off.length > free ? ' 넘치는 것은 자리가 나야 켜져요.' : '') : '지금 연락하는 PC가 없어요. PC에서 첫 게임을 켜야 시작해요.',
      '「닫기」를 누를 때까지 안 꺼지고, 켜지면 봇도 같이 돌아요.',
    ], [
      ...(free && off.length > free ? [['빈 자리만큼 ' + free + '개 켜기', run(off.slice(0, free))]] : []),
      [(off.length > free && free ? '모두 맡기기 ' : '모두 켜기 ') + off.length + '개', run(off)],
      ...(sleep.length && up.length ? [['쉬는 것 빼고 ' + up.length + '개 켜기', run(up)]] : []),
    ]);
  }, cls);
}
const closeCall = (list) => { if (confirm('묶어서 켠 ' + list.length + '개를 닫을까요?\n\n쉬던 계정은 꺼져서 마저 쉬고, 키우던 계정은 안 꺼지고 보통 규칙으로 돌아가요.')) act('accounts/call', { ids: list.map((a) => a.id), on: false }, '닫았어요'); };

// 끊기기 직전에 본 것: 거탐 · GM 의심 · 마지막으로 옮긴 맵 (타워 루아 0.11.0부터)
const span = (s) => (s < 60 ? s + '초' : s < 3600 ? Math.floor(s / 60) + '분' : Math.floor(s / 3600) + '시간');
function beforeCell(b) {
  if (!b) return el('span', 'muted', '기록 없음');
  const l = b.lie, [m, was] = b.trail;
  return [
    el('div', '', l ? [tag(l.ago < 600 ? 'bad' : 'warn', '거탐 ' + span(l.ago) + ' 전'), el('span', 'sub', l.len == null ? ' 떠 있는 채로 끊김' : ' ' + span(l.len) + ' 만에 끝남')] : tag('muted', '거탐 안 뜸')),
    b.gm != null && b.gm < 3600 ? el('div', '', tag('bad', 'GM 의심 ' + span(b.gm) + ' 전')) : null,
    m && was ? el('div', 'sub', '맵 옮김 ' + span(m.ago) + ' 전: ' + was.map + (was.channel == null ? '' : ' (' + was.channel + ')') + ' → ' + m.map + (m.channel == null ? '' : ' (' + m.channel + ')')) : null,
  ];
}

const DEAR = 100000;   // 주문서 모아 보기에서 처음에는 한 장에 이 값(메소)부터만 보여 줘요
// 여러 개 중 하나 고르기 (계정 · 프록시 · 기록 거르기)
function seg(box, items, now, pick) { box.replaceChildren(...items.map(([k, t]) => { const b = el('button', '', t); b.type = 'button'; b.setAttribute('aria-pressed', String(now === k)); b.addEventListener('click', () => { pick(k); draw(); }); return b; })); }
// 그림들. 손을 올리면 (전화기에서는 누르면) data-t의 글이 떠요: 첫 줄은 크게, 나머지는 작게
const hint = (e, ...lines) => { e.dataset.t = lines.filter(Boolean).join('\n'); return e; };
// 세로 막대. data = [{ n, x: 축 글, t: 손 올리면 뜨는 글 }]. 값은 적으면 다, 많으면 가장 큰 것만 적어요
function cols(box, data, cls = '', unit = '개') {
  const max = Math.max(1, ...data.map((d) => d.n)), big = data.findIndex((d) => d.n === max), few = data.length <= 12; box.className = 'cols ' + cls; box.setAttribute('role', 'img'); box.setAttribute('aria-label', data.filter((d) => d.n).map((d) => d.t + ' ' + d.n).join(', ') || '없음');
  box.replaceChildren(...data.map((d, i) => { const bar = el('i', d.cls || ''), c = hint(el('div', 'col', el('div', 'up', d.n && (few || i === big) ? el('b', '', num(d.n)) : null, bar), el('span', '', d.x || '')), num(d.n) + unit, d.t); bar.style.height = d.n ? Math.max(3, d.n / max * 100) + '%' : '0'; return c; }));
}
// 가로 막대 하나와 숫자
const meter = (n, max, text, cls) => { const i = el('i'), e = el('div', 'meter ' + (cls || ''), el('div', 'track', i), el('b', '', text)); i.style.width = (n && max ? Math.max(3, Math.min(100, n / max * 100)) : 0) + '%'; return e; };
// 이어 붙인 막대와 그 설명. parts = [[색, 이름, 개수]]
function stack(box, legend, parts) {
  const all = parts.reduce((s, x) => s + x[2], 0) || 1; box.setAttribute('role', 'img'); box.setAttribute('aria-label', parts.map(([, t, n]) => t + ' ' + n + '개').join(', '));
  box.replaceChildren(...parts.filter((x) => x[2]).map(([k, t, n]) => { const p = Math.round(n / all * 100), i = hint(el('i', k, p >= 8 ? p + '%' : ''), n + '개 · ' + p + '%', t); i.style.flexGrow = n; return i; }));
  legend.replaceChildren(...parts.map(([k, t, n]) => el('span', '', el('i', 'key ' + k), t + ' ', el('b', '', num(n)))));
}
const ZONE = { henesys: '헤네시스', ellinia: '엘리니아', perion: '페리온', kerning: '커닝시티', lith: '리스항구', sleepy: '슬리피우드', isle: '메이플 아일랜드', south: '사우스페리' };   // 서버가 맵 번호로 알려 주는 마을
const logo = (z, px) => (ZONE[z] ? hint(ic('z_' + z, px || 24), ZONE[z]) : null);

const TABS = ['pc', 'stat', 'map', 'lv15', 'ban', 'accounts', 'items', 'proxy', 'log'];
function showTab() {
  const now = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'pc';
  for (const t of TABS) { const b = $('t-' + t), on = t === now; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; $('v-' + t).hidden = !on; if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}
function goTab(t) { if (location.hash !== '#' + t) location.hash = t; window.scrollTo(0, 0); }

// 주문서 이름을 한국어로: 「Gloves Crit. Rate Scroll: Greater」 → 「장갑 크리티컬 주문서 (상급)」. 모르는 말이 섞였으면 영어 그대로 둬요
const SC_ON = { hat: '투구', helmet: '투구', topwear: '상의', bottomwear: '하의', overall: '전신 갑옷', 'overall armor': '전신 갑옷', shoes: '신발', gloves: '장갑', shield: '방패', cape: '망토', earring: '귀고리', earrings: '귀고리', 'one-handed sword': '한손검', 'one-handed axe': '한손도끼', 'one-handed blunt weapon': '한손둔기', dagger: '단검', wand: '완드', staff: '스태프', 'two-handed sword': '두손검', 'two-handed axe': '두손도끼', 'two-handed blunt weapon': '두손둔기', spear: '창', polearm: '폴암', bow: '활', crossbow: '석궁', claw: '아대', knuckle: '너클', gun: '건', 'pet equip': '펫장비' };
const SC_ST = { accuracy: '명중률', hp: '체력', mp: '마나', def: '방어력', 'weapon def': '물리 방어력', 'magic def': '마법 방어력', attack: '공격력', 'weapon attack': '공격력', 'magic attack': '마력', speed: '이동속도', jump: '점프력', 'crit rate': '크리티컬', 'crit damage': '크리티컬 데미지', str: '힘', dex: '민첩', int: '지력', luk: '행운', avoidability: '회피율', evasion: '회피율' };
const SC_LV = { lesser: '하급', intermediate: '중급', greater: '상급' };
const SC_PIC = { 한손검: 'w_sword1', 두손검: 'w_sword2', 한손도끼: 'w_axe1', 두손도끼: 'w_axe2', 한손둔기: 'w_mace1', 두손둔기: 'w_mace2', 창: 'w_spear', 폴암: 'w_pole', 단검: 'w_dagger', 아대: 'w_claw', 완드: 'w_wand', 스태프: 'w_staff', 활: 'w_bow', 석궁: 'w_xbow', 투구: 'hat', 상의: 'top', 하의: 'bottom', '전신 갑옷': 'overall', 신발: 'shoes', 장갑: 'gloves', 방패: 'shield', 망토: 'cape', 귀고리: 'earring', 펫장비: 'pet' };
const SC_ARMS = 14;   // 앞의 14개가 무기
const SC_PAPER = { 하급: 's_lo', 중급: 's_mid', 상급: 's_hi' };   // 게임에서 주문서 색이 등급마다 달라요: 하급 파랑 · 중급 빨강 · 상급 금색
function scrollParts(en) {
  const m = String(en).match(/^(.+) Scroll: (\w+)$/i), lv = m && SC_LV[m[2].toLowerCase()]; if (!lv) return null;
  const w = m[1].toLowerCase().replace(/\./g, ''), on = Object.keys(SC_ON).filter((k) => w.startsWith(k + ' ')).sort((x, y) => y.length - x.length)[0], st = on && SC_ST[w.slice(on.length + 1)];
  return st ? { on: SC_ON[on], st, lv } : null;
}
const scrollKo = (en) => { const p = scrollParts(en); return p ? p.on + ' ' + p.st + ' 주문서 (' + p.lv + ')' : en; };
// 주문서 그림: 붙이는 장비 + 오른쪽 아래에 그 등급의 주문서
function scrollPic(k, px) { const p = scrollParts(k), on = p && SC_PIC[p.on], w = px || 30; return on ? el('span', 'duo', ic(on, w), ic(SC_PAPER[p.lv], Math.round(w * .62))) : ic(p ? SC_PAPER[p.lv] : 's_hi', w); }
// 주문서 하나를 칩으로: [장갑+주문서] 공격력 상 ×2. 테두리 색이 값이에요 (금색 100만부터, 파랑 10만부터)
function scrollChip(k, n) {
  const p = scrollParts(k), c = price(k), e = el('span', 'sc' + (c && c.p >= 1000000 ? ' gold' : c && c.p >= DEAR ? ' blue' : ''), [scrollPic(k, 26), p ? p.st + ' ' + p.lv[0] : scrollKo(k)], n > 1 ? el('b', '', ' ×' + n) : null);
  e.dataset.tip = k; e.dataset.n = n; return e;
}

// 손을 올리면 (전화기에서는 누르면) 바로 위에 시세가 떠요. 표를 새로 그려도 되게 문서 전체에서 들어요
const num = (n) => Number(n || 0).toLocaleString('ko-KR');
const price = (k) => (V && V.prices && V.prices.list[k]) || null;
const tipKey = (at) => (at.dataset.t ? at.dataset.t.split('\n').slice(1).join() : ((at.closest('tr') || at).innerText || '').split('\n')[0]) + '|' + (at.dataset.tip || '');   // 표를 새로 그리면 칸이 바뀌니 줄 이름으로 기억해요
function tipOn(t) {
  const box = $('tip'), at = t.closest && t.closest('[data-tip], [data-t]'); if (!at || !V) { box.hidden = true; box.key = null; return; }
  if (at.dataset.t) { const [big, ...rest] = at.dataset.t.split('\n'); box.replaceChildren(el('b', 'num', big), ...rest.map((x) => el('div', 'sub', x))); return tipAt(box, at); }
  const k = at.dataset.tip, n = Number(at.dataset.n) || 1, p = price(k), glove = k === 'Work Gloves';
  box.replaceChildren(...[el('div', 'sub', glove ? '노가다 목장갑 (보통 것)' : scrollKo(k)), p ? el('b', 'num', num(p.p) + ' 메소') : el('b', '', '시세 없음'),
    p && p.lo != null && p.hi != null ? el('div', 'sub num', '보통 ' + num(p.lo) + ' ~ ' + num(p.hi)) : null, p && n > 1 ? el('div', 'num', n + '장이면 ' + num(p.p * n)) : null, p && p.few ? el('div', 'warn', '팔린 것이 적어서 대략이에요') : null,
    glove ? el('div', 'warn', '크리 2인 것의 시세는 따로 없어요') : el('div', 'sub', k)].filter(Boolean));
  tipAt(box, at);
}
function tipAt(box, at) {
  box.hidden = false; box.key = tipKey(at); const r = at.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, top = r.top - h - 8;
  box.style.left = Math.max(8, Math.min(r.left, document.documentElement.clientWidth - w - 8)) + 'px'; box.style.top = (top >= 8 ? top : r.bottom + 8) + 'px';
}
document.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') tipOn(e.target); });
document.addEventListener('click', (e) => { const at = e.target.closest('[data-tip], [data-t]'); tipOn(at && $('tip').key === tipKey(at) && e.pointerType !== 'mouse' ? document.body : e.target); });
document.addEventListener('scroll', () => tipOn(document.body), true); document.addEventListener('keydown', (e) => { if (e.key === 'Escape') tipOn(document.body); });

function draw() {
  const v = V, now = v.now, A = v.accounts, by = (s) => s === 'kept' ? A.filter((a) => a.kept) : A.filter((a) => a.state === s && !a.kept);   // kept: 형이 보관한 계정
  drawStat(v); drawHat(v); drawMap(v); drawTime(v);
  const free = v.proxies.filter((x) => x.state === 'free').length, held = v.proxies.filter((x) => x.state === 'hold').length;
  const two = v.more[0].found !== false, R = v.rule, MO = (n) => v.more.find((m) => m.n === n), has = v.more.filter((m) => m.found !== false), ro = (x) => '「' + x + '」' + (/[036]$/.test(x) ? '으로' : '로'), books = [R.settings, ...(two ? has.map((m) => m.profile) : [])].map((x) => '「' + x + '」').join(' · ');   // two: 슬롯 규칙인지 (Violet에 「형22」가 없으면 예전 규칙)
  $('rule').replaceChildren(...[...(two ? ['설정 프로필마다 들어가는 슬롯이 정해져 있어요: ' + ['「' + R.settings + '」 1번', ...v.more.map((m) => '「' + m.profile + '」 ' + m.n + '번')].join(' · ') + '. 아직 ' + R.level + '레벨이 아닌 가장 앞 슬롯의 프로필로 켜고, 그 캐릭터가 ' + R.level + '레벨이 되면 닫아요.',
    '자리에는 ' + R.trade_level + '레벨을 찍고 덜 키운 계정, 새 계정, 2번 슬롯, 3번 슬롯 순서로 넣어요. 슬롯 ' + R.chars + '개가 모두 ' + R.level + '레벨이면 완료예요.',
    ro(v.more[0].profile) + ' 켰는데 ' + R.old_min + '분 동안 이미 ' + R.level + '레벨인 캐릭터로만 돌면 닫아요. 「' + v.more[1].profile + '」도 같아요.', R.trade_h + '시간은 첫 캐릭터가 ' + R.trade_level + '레벨이 된 때부터 세서 보여 주기만 해요. 켜고 닫는 데는 안 써요.'] :
    ['첫 캐릭터가 ' + R.rest_level + '레벨이 되면 닫고, ' + R.trade_level + '레벨을 찍은 때부터 ' + R.trade_h + '시간이 될 때까지 재워요. 자리에는 ' + R.trade_level + '레벨을 찍고 덜 키운 계정, 새 계정 순서로 넣고, 둘 다 없으면 다 쉰 계정을 이어서 켜요.', '캐릭터 ' + R.chars + '개가 ' + R.level + '레벨이 된 뒤 마을에서 ' + R.afk_min + '분 가만히 있으면 완료예요.']),
    '켜고 ' + R.login_min + '분 안에 못 들어가면 프록시만 격리하고 바꿔서 다시 켜요. 프록시 ' + R.proxies + '개로 다 안 되거나, 켜도 게임이 안 나타나면 밴 의심이에요.', '타워 루아는 모든 PC가 같은 파일 하나예요. 설정 프로필 ' + books + '에서 켜 두고, PC마다 첫 게임 하나만 직접 켜면 나머지는 그 게임이 켜요.'].map((t) => el('li', '', t)));
  const liveCount = v.pcs.filter((p) => p.live).length, al = $('alert');
  $('clock').replaceChildren(el('i', 'dot ' + (liveCount ? 'on' : 'off')), 'PC ' + liveCount + '대 연결 · ' + kst(now).slice(11, 16));
  const stale = v.pcs.filter((p) => p.live && p.tower_v !== v.tower_v); $('old-line').hidden = !stale.length;
  if (stale.length) $('old-line').firstChild.textContent = (stale.length === liveCount ? '타워 루아가' : 'PC ' + stale.map((p) => p.no).join(' · ') + '의 타워 루아가') + ' v' + [...new Set(stale.map((p) => p.tower_v))].join(' · v') + '이에요. 새 v' + v.tower_v + '을 받아 ' + books + '에 바꿔 넣어 주세요.';
  const msg = !v.pcs.length ? 'PC가 아직 없어요. 아래에서 PC 번호와 자리 수를 넣고, 「타워 루아 받기」로 받은 파일을 Violet 설정 프로필 「' + v.rule.settings + '」에서 켜 주세요.' : v.old && !liveCount ? '예전 타워 루아(v' + v.old.v + ')가 연락하고 있어서 멈춰 있어요. 「타워 루아 받기」로 새로 받아 「' + v.rule.settings + '」에 넣어 주세요.' : !liveCount ? '연락하는 게임이 없어요. PC마다 첫 게임을 하나 켜 주세요. 그 게임이 프록시를 붙이고 나머지를 켜요.' : A.some((a) => a.noshow >= 2) ? v.pcs.filter((p) => A.some((a) => a.pc === p.no && a.noshow >= 2)).map((p) => 'PC ' + p.no + ' ' + A.filter((a) => a.pc === p.no && a.noshow >= 2).length + '개').join(' · ') + ': 켜기는 보냈는데 게임이 안 나타나요. 그 PC에서 Violet 런처에 뜬 문구와 멈춰 있는 게임 창이 있는지 봐 주세요.' : v.pcs.some((p) => p.nolua.length) ? v.pcs.filter((p) => p.nolua.length).map((p) => 'PC ' + p.no + '의 ' + p.nolua.join(' · ')).join(', ') + '에서 루아 스크립트가 안 켜졌어요. 5분이 지나면 저절로 껐다 켜요. 계속 이러면 그 게임의 Violet 창에서 「' + v.rule.settings + '」이 불러와졌는지 봐 주세요.' : v.pcs.some((p) => p.stuck) ? 'PC ' + v.pcs.filter((p) => p.stuck).map((p) => p.no).join(' · ') + '에서 여러 계정이 줄줄이 못 들어가고 있어요. PC 렉이나 설정 문제일 수 있어서 그 PC는 밴 의심을 멈추고 다시 켜기만 해요. 하나라도 들어가면 저절로 풀려요.' : v.pcs.some((p) => /남은 프록시가 없어요/.test(p.wait || '')) || A.some((a) => a.state === 'run' && !a.running && /남은 프록시가 없어요/.test(a.wait || '')) ? '쉬는 프록시가 없어서 빈 자리를 못 채우고 있어요. 격리를 풀거나 Violet에 프록시를 더 넣어 주세요.' : '';
  al.hidden = !msg; al.textContent = msg;
  const pause = (on) => act('tower/pause', { on }, on ? '자동 켜기를 멈췄어요' : '자동 켜기를 다시 시작했어요');
  $('pause').hidden = !v.paused || v.check.on; if (v.paused) $('pause').replaceChildren(el('span', '', el('b', '', '자동 켜기를 멈춰 뒀어요'), ' (' + ago(v.paused, now) + '부터). 새 계정을 넣거나 꺼진 게임을 다시 켜지 않아요. 돌던 게임은 그대로예요.'), btn('다시 시작', () => pause(false), 'main'));
  $('pause-op').replaceChildren(...(v.paused || !v.pcs.length ? [] : [btn('자동 켜기 멈추기', () => pause(true), 'small')]));
  // 새 계정 확인: 한 PC에서 켜 보고 뜨면 됨. 그 PC에 켜진 게임이 하나 있어야 나머지를 켤 수 있어요
  const ck = v.check, cp = v.pcs.find((p) => p.no === (ck.on ? ck.pc : checkPc)) || v.pcs[0], start = (max) => ask('PC ' + cp.no + '에서 새 계정 ' + (max ? max : ck.left || ck.fresh) + '개를 확인할까요?', ['하나씩 켜 보고, 뜨면 「됨」으로 적고 꺼요. 안 뜨면 나중에 다른 프록시로 한 번 더 봐요.', '지금 PC ' + cp.no + '에 켜 둔 게임이 나머지를 켜니까 끄지 말아 주세요. 그 게임까지 한 번에 ' + ck.sessions + '개까지 켜요.', '그동안 자동 켜기는 멈춰 둬요. 다른 PC에서 돌던 게임은 그대로예요.'], [['확인 시작', () => act('check/run', { pc: cp.no, max }, '확인을 시작했어요')]]);
  $('check-line').textContent = ck.on ? 'PC ' + ck.pc + '에서 확인 중 · 지금 ' + ck.now.length + '개 · 남은 것 ' + ck.left + '개' + (ck.took_sec ? ' · 하나 뜨는 데 평균 ' + (ck.took_sec < 90 ? ck.took_sec + '초' : Math.round(ck.took_sec / 60) + '분') : '') + (ck.eta_min ? ' · 약 ' + (ck.eta_min < 90 ? ck.eta_min + '분' : Math.round(ck.eta_min / 60) + '시간') + ' 남음' : '') : ck.fresh + ck.again ? '아직 안 본 새 계정 ' + (ck.fresh + ck.again) + '개' : '확인할 새 계정이 없어요. Violet에 계정을 넣으면 여기에 나와요.';
  const seenN = ck.ok + ck.no, bars = [['run', '됨', ck.ok], ['new', '남은 것', ck.on ? ck.left + ck.now.length : ck.fresh], ['no', '안 됨', ck.no]];
  $('check-bar').hidden = !seenN && !ck.on; $('check-bar').setAttribute('aria-label', bars.map(([, t, n]) => t + ' ' + n + '개').join(', ')); $('check-bar').replaceChildren(...bars.filter((x) => x[2]).map(([k, t, n]) => { const i = el('i', k); i.style.flexGrow = n; i.title = t + ' ' + n + '개'; return i; }));
  const sel = el('select', ''); sel.setAttribute('aria-label', '확인할 PC'); for (const p of v.pcs) { const o = el('option', '', 'PC ' + p.no); o.value = p.no; o.selected = cp && p.no === cp.no; sel.append(o); } sel.addEventListener('change', () => { checkPc = Number(sel.value); draw(); });
  const can = !ck.on && cp && cp.live && ck.fresh + ck.again > 0;
  if (document.activeElement !== $('check-ops').querySelector('select')) $('check-ops').replaceChildren(...(ck.on ? [btn('멈추기', () => act('check/run', { on: false }, '확인을 멈췄어요'))] : ck.fresh + ck.again && cp ? [sel, ...(can ? [ck.fresh > ck.sessions ? btn('먼저 ' + ck.sessions + '개만', () => start(ck.sessions), 'main') : null, btn(ck.fresh > ck.sessions ? '모두 확인' : (ck.fresh + ck.again) + '개 확인', () => start(null), ck.fresh > ck.sessions ? '' : 'main')].filter(Boolean) : [])] : []), ...(!ck.on && ck.no - ck.again > 0 ? [btn('안 됨 ' + (ck.no - ck.again) + '개 다시 확인', () => act('check/redo', {}, '처음부터 다시 볼 수 있게 했어요'))] : []));
  $('check-note').replaceChildren(...[
    v.drop ? el('div', '', '고른 계정을 Violet에서 지우는 중이에요 · ' + v.drop + '개 남음') : null,
    seenN ? el('span', '', el('i', 'dot run'), '됨 ' + ck.ok + '개   ', el('i', 'dot no'), '안 됨 ' + ck.no + '개' + (ck.again ? ' (한 번 더 볼 것 ' + ck.again + '개)' : '') + (ck.no ? '. Violet에서 「NO」로 찾으면 안 되는 계정만 나와요. 밴인지 2단계 인증인지는 Violet 화면에서 봐야 알아요.' : '')) : null,
    !ck.on && ck.why ? el('div', 'warn', ck.why) : null,
    !ck.on && ck.fresh + ck.again && cp && !cp.live ? el('div', '', 'PC ' + cp.no + '에서 아무 계정이나 하나를 직접 켜 주세요 (설정 프로필 「' + v.rule.settings + '」, 쉬는 프록시). 그 게임이 나머지를 켜요.') : null,
    ...(!ck.on && cp && !cp.live ? v.lost.filter((g) => g.state !== 'ban' && (v.paused || g.more || !['done', 'rest'].includes(g.state))).map((g) => btn((g.name || '#' + g.id) + ' 게임이 PC ' + cp.no + '에 켜져 있어요', () => act('accounts/pc', { id: g.id, pc: cp.no }, 'PC ' + cp.no + '로 정했어요'), 'main')) : []),
  ].filter(Boolean));
  const sw = v.swap || { left: 0 }; $('swap').hidden = !sw.left; $('swap').textContent = sw.held ? v.rule.trade_level + '레벨 찍은 계정이 30분 안에 여러 개 밴 의심이 돼서 바꾸기를 멈췄어요. ' + sw.left + '개가 기다려요.' : v.rule.trade_level + '레벨 찍은 계정으로 바꾸는 중이에요 · ' + sw.left + '개 남음. PC마다 하나씩, 레벨이 낮은 게임부터 바꿔요.';
  // 슬롯: 1번(형1) · 2번(형22) · 3번(형3)이 얼마나 찼는지. 2번 · 3번은 따로 끄고 켤 수 있어요
  const LIVE = A.filter((a) => !a.gone && !a.kept && a.state !== 'ban'), one = LIVE.filter((a) => a.done).length, moreOn = (m, on) => act('more/on', { n: m.n, on }, m.n + '번째 캐릭터를 ' + (on ? '키워요' : '새로 안 켜요'));
  const slotRow = (n, prof, done, bits, op, cls) => { const bar = el('div', 'gauge', el('i', cls || '')); bar.firstChild.style.width = (LIVE.length ? done / LIVE.length * 100 : 0) + '%'; return el('div', 'slot', el('b', 'no', SLOT[n - 1]), el('span', 'prof', prof), el('span', 'num', el('b', '', String(done)), ' / ' + LIVE.length), bar, el('span', 'sub wrap', bits.filter(Boolean).join(' · ')), op || el('span', '')); };
  const mute = v.more.filter((m) => (m.mute || []).length); $('more-note').hidden = !mute.length; $('more-note').textContent = mute.map((m) => '「' + m.profile + '」에 타워 루아가 안 켜져 있어요. Violet에서 「' + m.profile + '」에 타워 루아를 켜고 저장해 주세요 (연락 없는 게임 ' + m.mute.length + '개: ' + m.mute.slice(0, 5).join(', ') + (m.mute.length > 5 ? ' …' : '') + ')').join(' ');
  $('more').hidden = !two || !LIVE.length; $('more').replaceChildren(slotRow(1, v.rule.settings, one, [A.filter((a) => a.state === 'run' && !a.more && !a.call).length + '개 키우는 중', by('new').length ? '대기 ' + by('new').length : '']),
    ...v.more.map((m) => slotRow(m.n, m.profile, m.done, m.found === false ? ['Violet에 「' + m.profile + '」 설정 프로필이 없어요. 만들면 이어서 키워요'] : [!m.on ? '꺼 뒀어요 (' + (m.why || '') + ')' : '', m.run + '개 키우는 중' + (m.run > m.play ? ' (만드는 중 ' + (m.run - m.play) + ')' : ''), m.left ? '남은 계정 ' + m.left : '', m.no ? '안 된 계정 ' + m.no : ''],
      m.found === false ? null : m.on ? btn('끄기', () => { if (confirm(m.n + '번째 캐릭터를 새로 켜지 않을까요? 지금 키우는 ' + m.run + '개는 ' + v.rule.level + '레벨까지 그대로 가요.')) moreOn(m, false); }, 'small') : btn('켜기', () => moreOn(m, true), 'main small'), m.on && m.found !== false ? '' : 'off')));
  const st = (k) => by(k).length, sus = by('ban').filter((a) => !a.ban_ok).sort((x, y) => new Date(y.ban_at) - new Date(x.ban_at)), playing = A.filter((a) => a.state === 'run' && a.in_game).length, seats = v.pcs.reduce((s, p) => s + p.seats, 0);
  const tile = (n, t, go, { dot, cls, of, pic } = {}) => { const b = el('button', 'tile', pic ? el('i', 'pic', ic(pic, 44)) : null, el('b', cls || '', String(n), of ? el('small', '', of) : null), el('span', '', dot ? el('i', 'dot ' + dot) : null, t)); b.type = 'button'; b.addEventListener('click', go); return b; };
  const toAcc = (k) => () => { filter = k; $('q').value = ''; draw(); goTab('accounts'); };
  // 맨 위 막대: 지금 키우는 계정이 어느 단계에 몇 개 있는지. 아래 숫자판의 점 색이 막대 색이에요 (보관 · 밴은 빼요)
  const MIX = [['run', '게임 중', st('run')], ['new', '대기', st('new')], ['rest', v.rule.rest_level + '레벨 쉬는 중', st('rest')], ['done', '완료', st('done')]], whole = MIX.reduce((s, x) => s + x[2], 0);
  $('mix').hidden = !whole; $('mix').setAttribute('role', 'img'); $('mix').setAttribute('aria-label', MIX.map(([, t, n]) => t + ' ' + n + '개').join(', '));
  $('mix').replaceChildren(...MIX.filter((x) => x[2]).map(([k, t, n]) => { const i = el('i', k); i.style.flexGrow = n; i.title = t + ' ' + n + '개 · ' + Math.round(n / whole * 100) + '%'; return i; }));
  $('tiles').replaceChildren(tile(playing, '게임 중', toAcc('run'), { dot: 'run', of: ' / ' + seats, pic: 'w_sword1' }), tile(st('new'), '대기', toAcc('new'), { dot: 'new', pic: 'sand' }), tile(st('rest'), v.rule.rest_level + '레벨 쉬는 중', () => goTab('lv15'), { dot: 'rest', pic: 'chair' }), tile(st('done'), '완료', toAcc('done'), { dot: 'done', pic: 'trophy' }),
    tile(sus.length, '밴 의심 (확정 ' + (st('ban') - sus.length) + ')', () => goTab('ban'), { cls: sus.length ? 'bad' : '', pic: 'lie' }), tile(free, '쉬는 프록시 (격리 ' + held + ')', () => goTab(free ? 'proxy' : 'ban'), { cls: free ? '' : 'warn', pic: 'rock' }));
  const badge = (id, n, cls) => { $(id).textContent = n || ''; $(id).className = 'n ' + (n ? cls : ''); };
  badge('n-accounts', st('run'), ''); badge('n-ban', sus.length, 'hot'); badge('n-items', A.filter((a) => a.call).length, 'on'); badge('n-lv15', A.filter((a) => !a.kept && a.first15_at && new Date(a.trade_at).getTime() > now && ['new', 'run', 'rest'].includes(a.state)).length, ''); badge('n-proxy', free ? 0 : '부족', 'hot');

  const sus1 = (a) => btn('일시 정지', () => { const t = prompt('Violet에 적힌 「해제 예정」을 그대로 붙여 넣어 주세요 (UTC)', ''); if (t) act('accounts/sus', { id: a.id, text: t }, '풀릴 때까지 쉬게 했어요'); });
  const sure = (a) => btn('밴 확정', () => act('accounts/state', { id: a.id, state: 'ban' }, '밴으로 확정했어요'), 'danger');
  const undo = (a) => btn('되돌리기', () => { if (confirm((a.name || '#' + a.id) + '를 대기로 되돌릴까요?' + (a.state === 'ban' ? ' 격리한 프록시도 풀려요.' : ''))) act('accounts/state', { id: a.id, state: 'new' }, '대기로 되돌렸어요'); });
  const canSkip = (a) => a.state === 'rest' && !a.kept && (two ? a.next > 1 && MO(a.next).on && MO(a.next).found !== false : !!left(a.trade_at, now));
  const skip = (a) => btn(two ? '먼저 키우기' : '바로 이어 하기', () => { if (confirm((a.name || '#' + a.id) + (two ? '의 ' + a.next + '번째 캐릭터를 쉬는 계정 중에 먼저 키울까요? 빈 자리가 나면 ' + ro(MO(a.next).profile) + ' 켜요.' : '를 ' + v.rule.trade_h + '시간을 안 기다리고 대기에 넣을까요?'))) act('accounts/state', { id: a.id, state: 'new' }, '대기에 넣었어요'); });
  $('knocks').replaceChildren(...v.lost.map((g) => el('div', 'knock', (g.name || '#' + g.id) + (g.char ? ' (' + g.char + ')' : '') + ' 게임이 켜져 있는데 몇 번 PC인지 몰라요' + (g.more ? ' (' + g.more + '번째 캐릭터)' : ['done', 'ban', 'rest'].includes(g.state) ? ' (' + STATE[g.state][1] + ' 계정)' : ''),
    !g.more && ['done', 'ban', 'rest'].includes(g.state) ? null : v.pcs.map((p) => btn('PC ' + p.no, () => act('accounts/pc', { id: g.id, pc: p.no }, 'PC ' + p.no + '로 정했어요'))))));
  $('sus-all').replaceChildren(...(sus.length > 1 ? [btn(sus.length + '개 모두 밴 확정', () => { if (confirm('밴 의심 ' + sus.length + '개를 모두 밴으로 확정할까요?')) act('accounts/banall', { ids: sus.map((a) => a.id) }, '모두 밴으로 확정했어요'); }, 'danger')] : []));
  table($('sus'), ['계정', 'PC', '왜', '끊기기 직전', '언제', ''], sus.map((a) => el('tr', '', el('td', '', name(a)), el('td', 'num', String(a.was_pc || '')), el('td', 'wrap', a.ban_why || '', time(a.web_at) > time(a.ban_at) && !a.vban ? el('span', 'sub', ' · Violet에는 정지 표시가 없어요 (' + ago(a.web_at, now) + ')') : null), el('td', 'wrap pre', beforeCell(a.before)), key(el('td', '', ago(a.ban_at, now)), time(a.ban_at)), el('td', '', el('div', 'row', sure(a), sus1(a), undo(a))))), '확인할 밴 의심이 없어요.');
  const nap = A.filter((a) => a.sus && !a.gone); $('pause-box').hidden = !nap.length;
  table($('paused-acc'), ['계정', '캐릭터', '풀리는 때', '남은 시간', ''], nap.map((a) => el('tr', '', el('td', '', name(a)), el('td', '', a.chars.map((c) => c.name + ' Lv.' + c.max).join(' · ')), key(el('td', 'num', when(a.sus)), time(a.sus)), key(el('td', 'num', left(a.sus, now) || '곧'), time(a.sus)), el('td', '', btn('지금 풀기', () => { if (confirm((a.tag || a.name) + '의 일시 정지를 지울까요? 바로 다시 켤 수 있어요.')) act('accounts/sus', { id: a.id }, '일시 정지를 지웠어요'); })))), '');

  // 에이전트가 Violet 계정 목록을 보고 「영구 정지」로 나온 계정을 찾아요
  const w = v.web || {}, many = (w.many || []).map((id) => A.find((a) => a.id === id)).filter((a) => a && a.state !== 'ban');
  $('web-line').replaceChildren(...[el('span', w.why ? 'warn' : 'sub', ic('scope', 24), ' ', w.on ? (w.busy ? '에이전트가 Violet에서 보는 중이에요' : w.at ? 'Violet에서 확인 · ' + ago(w.at, now) + ' · ' + (w.why || (w.total || w.n) + '개 중 ' + (w.n < w.total ? w.n + '개를 보고 ' : '') + '정지 ' + w.bans + '개') : '에이전트가 곧 Violet에서 확인해요') : v.agent && v.agent.live && v.agent.v === v.agent_v ? '에이전트의 「정지 확인」이 꺼져 있어요' : '에이전트 ' + v.agent_v + '부터 Violet에서 정지된 계정을 저절로 찾아요. 현황 탭 아래에서 새로 받아 주세요'),
    w.on && !w.busy ? btn('지금 확인', () => act('agent/look', {}, '에이전트에 맡겼어요. 1분쯤 걸려요'), 'small') : null, many.length ? btn('Violet에 정지로 나온 ' + many.length + '개 밴 확정', () => { if (confirm(many.length + '개를 밴으로 확정할까요?\n' + many.map((a) => a.tag || a.name).join(', '))) act('agent/ban', {}, '밴으로 확정했어요'); }, 'danger') : null].filter(Boolean));
  const heldPx = v.proxies.filter((x) => x.state === 'hold').sort((x, y) => new Date(y.hold.at) - new Date(x.hold.at)), banned = by('ban').filter((a) => a.ban_ok).sort((x, y) => new Date(y.ban_at) - new Date(x.ban_at));
  const release = (x) => btn('격리 풀기', () => { if (confirm(x.key + ' 격리를 풀까요? 다시 계정에 붙일 수 있게 돼요.')) act('proxies/release', { key: x.key }, '격리를 풀었어요'); });
  $('held-line').textContent = heldPx.length ? heldPx.length + '개 · 쉬는 프록시 ' + free + '개' : '';
  table($('held'), ['프록시', '왜', '언제', ''], heldPx.map((x) => el('tr', '', el('td', 'num', x.key, x.id == null ? el('span', 'sub', ' · Violet에 없음') : null), el('td', 'wrap', x.hold.why), key(el('td', '', when(x.hold.at), el('span', 'sub', ' · ' + ago(x.hold.at, now))), time(x.hold.at)), el('td', '', release(x)))), '격리한 프록시가 없어요.');
  const gone = banned.filter((a) => a.gone).length, safe = banned.filter((a) => a.can_del && !a.del && (a.vban || /안 나타남|banned/.test(a.ban_why || ''))), unsure = banned.filter((a) => a.can_del && !a.del && !safe.includes(a)).length;
  $('banned-line').textContent = banned.length ? '모두 ' + banned.length + '개' + (gone ? ' · Violet에서 이미 지운 ' + gone + '개는 ' + (showGone ? '같이 보여 줘요' : '숨겼어요') : '') : '';
  const wipe = (list) => { if (confirm(list.length + '개를 Violet에서 지울까요?\n' + list.map((a) => a.tag || a.id).join(', ') + '\n\nViolet에 저장된 이메일 · 비번도 같이 없어지고 되돌릴 수 없어요.')) act('accounts/delete', { ids: list.map((a) => a.id) }, '지우기를 맡겼어요. 하나씩 지워요'); };
  $('ban-del').replaceChildren(...(safe.length ? [btn(safe.length + '개 Violet에서 삭제' + (unsure ? ' (확실하지 않은 ' + unsure + '개 빼고)' : ''), () => wipe(safe), 'danger')] : []), ...(gone ? [btn(showGone ? '지운 계정 숨기기' : '지운 계정 보기', () => { showGone = !showGone; draw(); })] : []));
  const delCell = (a) => a.gone ? tag('muted', 'Violet에서 지움') : a.del ? tag('warn', '지우는 중', '타워 루아 0.9.1부터 돼요') : el('div', 'row', undo(a), a.can_del ? btn('삭제', () => wipe([a]), 'danger') : null, a.del_err ? el('span', 'sub', '못 지움: ' + a.del_err) : null);
  table($('banned'), ['계정', 'PC', '레벨', '왜', '끊기기 직전', '밴 된 때', ''], banned.filter((a) => showGone || !a.gone).map((a) => el('tr', '', el('td', '', name(a)), el('td', 'num', String(a.was_pc || '')), key(el('td', 'num', a.level ? 'Lv.' + a.level : '—'), a.level), el('td', 'wrap', a.ban_why || '', a.vban ? el('span', 'sub', ' · Violet에도 정지로 나와요') : v.probe && v.probe.ok && v.probe.n ? el('span', 'warn', ' · Violet에는 정지 표시가 없어요. 밴이 아니면 되돌려 주세요') : null), el('td', 'wrap pre', beforeCell(a.before)), key(el('td', '', when(a.ban_at)), time(a.ban_at)), el('td', '', delCell(a)))), gone ? 'Violet에 남아 있는 밴 계정이 없어요.' : '확정한 밴이 없어요.');

  // 72시간 탭: 15레벨을 찍은 때부터 72시간을 세요. 22레벨이 되면 닫고 남은 시간만큼 재워요
  const lv = A.filter((a) => a.first15_at).sort((x, y) => new Date(x.trade_at) - new Date(y.trade_at)), over = (a) => new Date(a.trade_at).getTime() <= now, hours = v.rule.trade_h, live = (a) => ['new', 'run', 'rest'].includes(a.state);
  const LV = { count: lv.filter((a) => live(a) && !a.kept && !over(a)), wait: lv.filter((a) => a.state === 'rest' && !a.kept), over: lv.filter((a) => live(a) && !a.kept && over(a)), kept: lv.filter((a) => a.kept), all: lv };   // 보관한 것은 안 켜니까 따로 둬요
  const next = LV.count[0];
  const plain = (n, t, cls, pic) => el('div', 'tile', el('i', 'pic', ic(pic, 44)), el('b', cls || '', String(n)), el('span', '', t));
  $('lv15-tiles').replaceChildren(plain(LV.count.length, hours + '시간 세는 중', LV.count.length ? 'info' : '', 'watch'), plain(LV.wait.length, v.rule.rest_level + '레벨 찍고 쉬는 중', '', 'chair'), plain(LV.over.length, hours + '시간 지남', LV.over.length ? 'good' : '', 'alarm'), plain(next ? left(next.trade_at, now) : '—', next ? '다음 풀림 · ' + next.tag + ' · ' + when(next.trade_at) : '다음 풀림', '', 'key'));
  const wakes = LV.count, slot = 3 * 3600000, wake0 = Math.floor((now + 9 * 3600000) / slot) * slot - 9 * 3600000;
  cols($('wake'), Array.from({ length: 25 }, (_, i) => { const s = wake0 + i * slot, h = Number(kst(s).slice(11, 13)); return { n: wakes.filter((a) => { const t = Math.max(now, time(a.trade_at)); return t >= s && t < s + slot; }).length, x: h === 0 ? Number(kst(s).slice(8, 10)) + '일' : h === 12 ? '낮' : '', t: when(s) + '부터 3시간 · 풀릴 계정' }; }));
  $('lv15-line').textContent = '첫 캐릭터가 ' + v.rule.trade_level + '레벨이 된 때부터 ' + hours + '시간을 세요. ' + v.rule.rest_level + '레벨이 되면 닫아요.' + (two ? ' 2번째 · 3번째 캐릭터는 ' + hours + '시간을 안 기다리고 키워요.' : '');
  seg($('lv15-filter'), [['count', '세는 중 ' + LV.count.length], ['wait', '쉬는 중 ' + LV.wait.length], ['over', hours + '시간 지남 ' + LV.over.length], ['kept', '보관 ' + LV.kept.length], ['all', '전체 ' + lv.length]], lvFilter, (k) => { lvFilter = k; });
  table($('lv15'), ['계정', '상태', '캐릭터', v.rule.trade_level + '레벨 찍은 때', hours + '시간이 되는 때', '남은 시간', ''], LV[lvFilter].map((a) => {
    const rest = left(a.trade_at, now), pct = Math.max(0, Math.min(100, Math.round((now - new Date(a.first15_at).getTime()) / (hours * 36000)))), bar = el('div', 'bar15' + (rest ? '' : ' full'), el('i')); bar.firstChild.style.width = pct + '%'; bar.title = pct + '%';
    const [cls, text] = a.state === 'ban' ? (a.ban_ok ? ['bad', '밴'] : ['warn', '밴 의심']) : a.kept ? ['muted', '보관'] : a.state === 'rest' ? (!two ? (rest ? ['info', '쉬는 중'] : ['good', '다 쉼 · 자리 기다림']) : a.more_no ? ['warn', a.next + '번째 안 됨'] : ['info', a.next + '번째 기다림']) : STATE[a.state], c0 = a.chars.slice().sort((x, y) => y.max - x.max)[0];
    return el('tr', '', el('td', '', name(a)), el('td', '', tag(cls, text)), key(el('td', '', a.chars.length > 1 ? slots(a, v.rule.level) : c0 ? c0.name + ' Lv.' + c0.max : '—'), a.chars.reduce((s, c) => s + c.max, 0)), key(el('td', 'num', when(a.first15_at)), time(a.first15_at)), key(el('td', 'num', when(a.trade_at)), time(a.trade_at)), key(el('td', 'num', el('b', rest ? '' : 'good', rest ? rest + ' 남음' : '지남'), bar), time(a.trade_at)), el('td', '', canSkip(a) ? skip(a) : ''));
  }), lvFilter === 'wait' ? '쉬는 계정이 없어요. 첫 캐릭터가 ' + v.rule.rest_level + '레벨이 되면 여기로 와요.' : lvFilter === 'over' ? '아직 ' + hours + '시간이 지난 계정이 없어요.' : '아직 ' + v.rule.trade_level + '레벨을 찍은 계정이 없어요.');

  // 한 컴퓨터에 두 PC 자리의 게임이 섞여 있으면 (타워 루아 0.15.1부터 알아요): 알리고, 형이 한 번에 정리해요
  const M = v.mach || { mixed: [], astray: [] };
  $('mach-box').replaceChildren(...(M.mixed || []).map((g) => {
    const [home, ...rest] = g.pcs, names = g.pcs.map(([pc, n]) => 'PC ' + pc + ' 자리 ' + n + '개').join(' + '), up = g.up ? ' 이 컴퓨터는 켜진 지 ' + (g.up >= 1440 ? Math.floor(g.up / 1440) + '일 ' : '') + Math.floor(g.up % 1440 / 60) + '시간 ' + g.up % 60 + '분 됐어요.' : '';
    return el('div', 'alert', el('span', '', el('b', '', '한 컴퓨터에 게임 ' + g.n + '개가 같이 떠 있어요: '), names + '.' + (M.auto ? ' 이 컴퓨터에서는 더 안 켜요.' : '') + up + ' 잘못 떠 있는 쪽을 꺼 주세요.'),
      el('span', 'row tools', ...g.pcs.map(([pc, n]) => btn('PC ' + pc + ' 자리 ' + n + '개 끄기', () => { if (confirm('PC ' + pc + ' 자리 게임 ' + n + '개를 끌까요? 끈 계정은 다시 차례를 기다렸다가 제 컴퓨터에서 켜져요')) act('machines/fix', { pc }, 'PC ' + pc + ' 자리 게임을 꺼요'); })),
        ...rest.map(([pc]) => btn('PC ' + home[0] + ' · ' + pc + '는 다른 컴퓨터예요', () => { if (confirm('PC ' + home[0] + '와 PC ' + pc + '가 정말 서로 다른 컴퓨터에서 잘 돌고 있나요? 그러면 이 알림을 끄고 따로 봐요')) act('machines/apart', { pcs: [home[0], pc] }, '따로 볼게요'); }))));
  }), ...(M.astray || []).map((x) => el('div', 'alert', el('span', '', el('b', '', 'PC ' + x.pc + '를 켜면 PC ' + x.to + ' 컴퓨터에 켜져요. '), '에이전트에서 PC ' + x.pc + ' 고르는 방법을 다시 가르친 뒤 눌러 주세요.'), el('span', 'row tools', btn('다시 해 보기', () => act('agent/retry', {}, '다시 해 볼게요'))))));
  // 에이전트(크롬 확장): 게임이 하나도 없는 PC의 첫 게임을 대신 켜요
  const g = v.agent, gOn = !!(g && g.live && g.on);
  $('agent-tag').replaceChildren(tag(gOn ? 'good' : g && g.live ? 'warn' : 'muted', gOn ? '켜짐' : g && g.live ? '자동 켜기 꺼짐' : g ? '끊김 · ' + ago(g.at, now) : '설치 안 됨'));
  $('agent-act').hidden = !(g && g.live && (g.fails.length || /기다리는 중|준비하는 중/.test(g.note || '')));
  $('agent-line').textContent = (g && g.live ? g.note + (g.fails.length ? ' · ' + g.fails.map((f) => 'PC ' + f.pc + ': ' + f.why).join(' / ') : '') + (g.v !== v.agent_v ? ' · 새 버전 ' + v.agent_v + '이 있어요. 다시 받아 주세요' : '') : '게임이 모두 꺼진 PC의 첫 게임을 Violet 웹에서 대신 켜 줘요. 크롬 하나에만 설치하면 돼요.');
  // MapleTile: 숨어서 기다리는 PC의 미리보기를 켜고 꺼요
  const T = v.pcs.filter((p) => p.tile), noT = v.pcs.filter((p) => !p.tile && p.seats), dupT = T.filter((p) => p.tile.dup);
  $('tile-tag').replaceChildren(tag(T.length ? 'good' : 'muted', T.length ? 'PC ' + T.length + '대 연결됨 · ' + T.filter((p) => p.tile.shown).length + '대 켜짐' : '연결된 PC 없음'));
  $('tile-ops').replaceChildren(...(T.length ? [btn('전부 켜기', () => tileShow(null, true)), btn('전부 끄기', () => tileShow(null, false))] : []));
  $('tile-pcs').replaceChildren(...T.map((p) => el('div', 'row tilepc', el('b', '', 'PC ' + p.no), tag(p.tile.shown ? 'good' : 'muted', p.tile.shown ? '켜짐 · 창 ' + p.tile.games + '개' : '숨어 있음'), tileBtn(p), p.tile.dup ? el('span', 'warn', '같은 번호로 두 대가 연락해요. 한 대의 번호를 바꿔 주세요') : null)));
  $('tile-no').textContent = T.length && noT.length ? '연결 안 된 PC: ' + noT.map((p) => p.no).join(', ') + ' (그 PC에서 MapleTile을 한 번 켜면 나와요)' : '';
  // PC 카드: 자리마다 칸 하나. 색으로 게임 중 · 로그인 중 · 꺼짐을 구분해요
  $('pc-line').textContent = v.pcs.length ? '자리 ' + seats + '개 중 빈 자리 ' + Math.max(0, seats - A.filter((a) => a.pc).length) + '개' : '';
  const crewOf = (p) => A.filter((a) => a.pc === p.no), avgLv = (p) => { const l = crewOf(p).filter((a) => a.in_game); return l.length ? l.reduce((s, a) => s + (a.level || 0), 0) / l.length : ''; }, PCS = [['번호', (p) => p.no, true], ['게임 수', (p) => crewOf(p).filter((a) => a.in_game).length, false], ['평균 레벨', avgLv, false]], ps = sorts.pcs;
  $('pc-sort').replaceChildren(...(v.pcs.length > 1 ? PCS.map(([t, , up], i) => sortBtn('pcs', i, t, up)) : []));
  let pcs = v.pcs.slice().sort((x, y) => !x.seats - !y.seats || x.no - y.no); if (ps && PCS[ps.i]) pcs = ordered(pcs, pcs.map((p) => (p.seats ? String(PCS[ps.i][1](p)) : '')), ps.up);
  $('pcs').replaceChildren(...(v.pcs.length ? pcs.map((p) => {
    const on = A.filter((a) => a.pc === p.no).sort((x, y) => String(x.tag).localeCompare(String(y.tag), undefined, { numeric: true })), good = on.filter((a) => a.in_game).length, empty = p.seats - on.length;
    const seat = (a) => { const [cls, text] = a.in_game ? ['good', 'Lv.' + (a.level || '?')] : a.running ? ['warn', '로그인 중'] : a.noshow >= 2 ? ['bad', '안 켜짐 ' + a.noshow + '번'] : a.launching ? ['warn', '켜는 중'] : ['muted', '꺼짐']; const s = el('div', 'seat ' + cls + (a.in_game && a.level >= v.rule.trade_level ? ' hi' : ''), el('span', '', a.tag || a.name || '#' + a.id), a.in_game ? el('b', '', a.more ? el('small', 'nth', SLOT[a.more.n - 1] + ' ') : null, String(a.level || '?'), a.done && !a.more ? el('small', '', ' ' + a.done + '/' + v.rule.chars) : null) : el('b', 'pic', ic(a.running ? 'key' : a.noshow >= 2 ? 'stop' : a.launching ? 'sand' : 'plug', 28))); s.style.setProperty('--p', (a.in_game ? Math.min(100, Math.round((a.level || 0) / v.rule.level * 100)) : 0) + '%'); return hint(s, (a.tag || a.name || '#' + a.id) + ' · ' + text, a.more ? a.more.n + '번째 캐릭터' + (a.more.char ? ' ' + a.more.char : ' 만드는 중') + ' · 먼저 키운 것 ' + a.chars.filter((c) => c.max >= v.rule.level).map((c) => c.name + ' Lv.' + c.max).join(', ') : a.char, a.map_name && a.map_name + (a.channel != null ? ' · 채널 ' + a.channel : ''), a.proxy, a.wait, a.call ? '묶어서 켬' : ''); };
    const dots = btn('⋯', () => { menu = menu === p.no ? null : p.no; draw(); }, 'small'); dots.setAttribute('aria-label', 'PC ' + p.no + ' 설정'); dots.setAttribute('aria-expanded', String(menu === p.no));
    return el('article', 'card pc' + (p.seats || on.length ? '' : ' off'),
      el('div', 'head', el('div', 'row', el('h3', '', 'PC ' + p.no), !p.live ? tag(p.tower_at ? 'bad' : 'muted', p.tower_at ? '끊김 · ' + ago(p.tower_at, now) : '연락 없음') : null, p.memo ? el('span', 'sub', p.memo) : null), el('div', 'row', el('span', 'num count', p.seats || on.length ? [el('b', good >= p.seats ? 'good' : '', String(good)), ' / ' + p.seats] : '자리 0'), p.tile ? tileBtn(p) : null, dots)),
      menu === p.no ? el('div', 'row tools', btn('자리 수', () => { const n = prompt('PC ' + p.no + ' 자리 수 (0~99)', p.seats); if (n != null && n !== '') act('pcs/save', { no: p.no, seats: Number(n) }, '자리 수를 바꿨어요'); }), btn('메모', () => { const m = prompt('PC ' + p.no + ' 메모', p.memo); if (m != null) act('pcs/save', { no: p.no, memo: m }); }), btn('지우기', () => { if (confirm('PC ' + p.no + '를 지울까요? 앉아 있던 계정은 대기로 돌아가고 게임은 꺼져요.')) act('pcs/delete', { no: p.no }, '지웠어요'); }, 'danger')) : null,
      p.first ? el('p', p.first.ready ? 'note warn' : 'note sub', p.first.ready ? '이 PC에서 ' + p.first.name + ' 켜기' + (gOn ? ' · 에이전트가 켜요' : '') : p.first.name + ' 준비 중' + (p.first.wait ? ' · ' + p.first.wait : '')) : p.wait ? el('p', 'note warn', p.wait) : null,
      p.seats || on.length ? el('div', 'seats', on.map(seat), empty > 0 ? el('div', 'seat emptyseat', '빈 자리 ' + empty) : null) : null);
  }) : [el('p', 'empty', 'PC가 아직 없어요.')]));

  const shown = (a) => showGone || !(a.gone && a.ban_ok);   // Violet에서 이미 지운 밴 계정은 숨겨요 (찾기에는 나와요)
  const counts = { all: A.filter(shown).length, run: by('run').length, new: by('new').length, done: by('done').length, ban: by('ban').filter(shown).length, rest: by('rest').length, kept: by('kept').length, no: v.check.no };
  seg($('filter'), [['run', '진행 중'], ['new', '대기'], ['rest', v.rule.rest_level + '레벨 쉬는 중'], ['done', '완료'], ['ban', '밴 의심 · 밴'], ...(counts.no ? [['no', '안 됨']] : []), ['kept', '보관'], ['all', '전체']].map(([k, t]) => [k, t + ' ' + counts[k]]), filter, (k) => { filter = k; });
  const q = $('q').value.trim().toLowerCase();
  const grown = by('new').concat(by('rest'), by('run')).filter((a) => a.chars.length);
  $('keep-ops').replaceChildren(...(filter === 'kept' && counts.kept ? [btn(counts.kept + '개 모두 꺼내기', () => { if (confirm('보관한 ' + counts.kept + '개를 모두 대기에 넣을까요? 15레벨을 넘은 것부터 자리에 들어가요.')) act('accounts/keep', { ids: by('kept').map((a) => a.id), on: false }, '모두 꺼냈어요'); })] : filter === 'new' && grown.length ? [btn('키운 계정 ' + grown.length + '개 모두 보관', () => { if (confirm('게임에 들어가 본 계정 ' + grown.length + '개를 보관할까요?' + (by('run').length ? '\n켜져 있는 게임도 꺼져요.' : '') + '\n꺼낼 때까지 안 켜고, 새 계정만 자리에 넣어요. 레벨과 ' + v.rule.trade_h + '시간 기록은 남아요.')) act('accounts/keep', { grown: true }, '보관했어요. 이제 새 계정만 넣어요'); })] : []));
  const rows = A.filter((a) => (filter === 'all' || (filter === 'no' ? a.check && a.check.ok === false && !a.gone : filter === 'kept' ? a.kept : a.state === filter && !a.kept)) && (q || shown(a)) && (!q || [a.name, a.orig, a.tag, a.t && 'T-' + a.t, a.id, a.proxy, a.char].some((x) => x != null && String(x).toLowerCase().includes(q))));
  if (filter === 'run') rows.sort((x, y) => (x.pc || 0) - (y.pc || 0) || String(x.tag).localeCompare(String(y.tag), undefined, { numeric: true }));
  if (filter === 'rest') rows.sort((x, y) => new Date(x.trade_at) - new Date(y.trade_at));
  table($('accounts'), ['계정', '상태', '지금', '캐릭터 (' + v.rule.level + '레벨)', v.rule.trade_h + '시간', '프록시', ''], rows.map((a) => {
    const [cls, text] = a.state === 'ban' ? (a.ban_ok ? ['bad', '밴'] : ['warn', '밴 의심']) : a.state === 'done' && a.vban ? ['bad', '완료 · 정지됨'] : a.sus ? ['warn', '일시 정지'] : a.kept ? ['muted', '보관'] : a.state === 'new' && a.check ? (a.check.s ? ['warn', '확인 중'] : a.check.ok ? ['good', '됨'] : a.check.ok === false ? ['bad', '안 됨'] : STATE.new) : STATE[a.state], trade = a.trade_at && left(a.trade_at, now), afk = a.afk_since ? Math.floor((now - new Date(a.afk_since).getTime()) / 60000) : null;
    const nowCell = a.kept && a.del ? el('span', 'muted', 'Violet에서 지우는 중') : a.sus ? el('span', 'warn', when(a.sus) + '에 풀려요') : a.state === 'new' && a.check && !a.check.s && a.check.why ? el('span', 'muted', a.check.why) : a.kept && !a.running ? el('span', 'muted', '꺼낼 때까지 안 켜요') : a.state === 'rest' ? el('span', two || trade ? 'muted' : 'good', two || trade ? (two ? (a.more_no ? a.next + '번째가 안 됐어요' : MO(a.next).found === false ? '「' + MO(a.next).profile + '」을 기다려요' : MO(a.next).on ? '자리가 나면 ' + a.next + '번째 캐릭터' : a.next + '번째 캐릭터를 꺼 뒀어요') : trade + ' 뒤에 다시 켜요') : v.rule.trade_h + '시간 지남 · 자리를 기다려요') : a.state === 'done' ? '완료 ' + when(a.done_at) : a.state === 'ban' ? [el('span', 'bad', a.ban_why || ''), el('span', 'sub', ' ' + when(a.ban_at))] : a.in_game ? [el('b', '', (a.char || '?') + ' Lv.' + (a.level || '?')), el('span', 'sub', ' ' + (a.map_name || '')), afk != null && a.done >= v.rule.chars ? el('span', 'good', ' · 마을 대기 ' + afk + '/' + v.rule.afk_min + '분') : null] : a.running ? el('span', 'warn', '로그인 중' + (a.tries ? ' (켜기 ' + a.tries + '/' + v.rule.tries + ')' : '')) : a.state === 'run' ? el('span', 'muted', a.launch_err ? '켜기 안 됨: ' + a.launch_err : '켜기를 기다려요' + (a.tries ? ' (' + a.tries + '/' + v.rule.tries + ')' : '')) : el('span', a.wait ? 'warn' : 'muted', a.wait || (a.call ? '묶어서 켜기 · 맨 먼저 자리를 기다려요' : '자리를 기다려요'));
    const ops = el('div', 'row');
    if (a.kept && a.del) { /* 지우는 중 */ }
    else if (a.kept) ops.append(btn('꺼내기', () => act('accounts/keep', { ids: [a.id], on: false }, '대기에 넣었어요')));
    else if (a.call) ops.append(btn('닫기', () => closeCall([a])));
    else if (canSkip(a)) ops.append(skip(a));
    else if (a.gone) { /* Violet에 없는 계정이라 할 수 있는 일이 없어요 */ }
    else if (a.state === 'ban' || a.state === 'done') ops.append(...(a.state === 'ban' && !a.ban_ok ? [sure(a)] : []), undo(a));
    else ops.append(btn('완료', () => { if (confirm((a.name || '#' + a.id) + '를 완료로 표시할까요? 켜져 있으면 꺼요.')) act('accounts/state', { id: a.id, state: 'done' }, '완료로 표시했어요'); }), btn('밴', () => { if (confirm((a.name || '#' + a.id) + (a.check && !a.tag ? '를 밴으로 표시할까요? 확인하던 계정이라 프록시는 격리하지 않아요.' : '를 밴으로 표시하고 프록시를 격리할까요?'))) act('accounts/state', { id: a.id, state: 'ban' }, '밴으로 표시했어요'); }, 'danger'));
    return el('tr', '', el('td', '', name(a), a.gone ? el('span', 'sub', ' · Violet에서 없어짐') : null), el('td', '', tag(cls, text), a.call ? tag('info', '묶음') : null, a.more ? hint(tag('info', SLOT[a.more.n - 1]), a.more.n + '번째 캐릭터를 키우는 중') : null), key(el('td', 'wrap', nowCell), a.state === 'run' ? (a.in_game ? a.level : 0) : a.state === 'rest' ? time(a.trade_at) : a.state === 'ban' ? time(a.ban_at) : a.state === 'done' ? time(a.done_at) : ''),
      key(el('td', '', slots(a, v.rule.level), el('span', 'sub', ' ' + a.done + '/' + v.rule.chars)), a.chars.reduce((s, c) => s + c.max, 0)),
      key(el('td', 'num', a.first15_at ? [el('span', trade ? '' : 'good', trade ? trade + ' 남음' : '지남'), el('span', 'sub', ' ' + when(a.trade_at))] : el('span', 'muted', '—')), time(a.trade_at)),
      el('td', 'num', a.state === 'run' || a.running || a.state === 'ban' ? a.proxy || el('span', 'muted', a.proxy_id ? 'Violet 프록시' : '없음') : el('span', 'muted', '—')), el('td', '', ops));
  }), A.length ? '맞는 계정이 없어요.' : '타워가 Violet 계정 목록을 보내면 여기에 나와요.');

  // 아이템: 캐릭터마다 메소 · 크리 2인 노가다 목장갑(Work Gloves) · 주문서 (타워 루아 0.10.0부터 1분에 한 번)
  const mine = A.filter((a) => !a.gone && a.state !== 'ban' && !a.kept);   // 밴 · 밴 의심 · 보관한 계정은 안 보여요
  const have = mine.flatMap((a) => a.bags.map((b) => ({ a, ...b, n: Object.values(b.scrolls).reduce((s, x) => s + x, 0), crit: b.gloves.filter((g) => g.crit >= 2), blind: b.gloves.filter((g) => g.crit == null).length })));   // 노목은 기본 크리 1에 +1이 붙어 2가 된 것만 보여요. 안 끼고 가방에 든 것은 크리를 알 수 없어요 (blind)
  const wait = mine.filter((a) => (a.state === 'run' || a.running) && !a.bags.some((b) => b.char === a.char)).map((a) => ({ a, char: a.char, level: a.level, at: null, meso: null, n: 0, scrolls: {}, crit: [], blind: 0 }));   // 켜져 있는데 가방을 아직 못 읽은 계정도 줄은 보여요
  const crits = have.reduce((s, h) => s + h.crit.length, 0), blind = have.reduce((s, h) => s + h.blind, 0);
  const box = (n, t, cls, pic) => el('div', 'tile', el('i', 'pic', ic(pic, 44)), el('b', cls || '', String(n)), el('span', '', t));
  $('item-tiles').replaceChildren(box(num(have.reduce((s, h) => s + (h.meso || 0), 0)), '모두 합친 메소', '', 'meso'), box(blind && !crits ? '?' : crits, '크2상노목', crits ? 'good' : '', 'gloves'), box(num(have.reduce((s, h) => s + h.n, 0)), '주문서', '', 's_hi'), box(have.length, '읽은 캐릭터', '', 'slot'));
  const inote = !have.length ? '아직 읽은 가방이 없어요. 타워 루아 ' + v.tower_v + '을 받아 「' + v.rule.settings + '」에 바꿔 넣으면 1~2분 안에 채워져요.' : blind ? '노목 ' + blind + '개는 크리를 알 수 없어서 「?」로 보여요. 끼고 게임에 들어와 있으면 나와요.' : '';
  $('item-note').hidden = !inote; $('item-note').textContent = inote;
  seg($('item-filter'), [['all', '전체 ' + (have.length + wait.length)], ['crit', '크2상노목 ' + have.filter((h) => h.crit.length).length], ['scroll', '주문서 ' + have.filter((h) => h.n).length]], itemFilter, (k) => { itemFilter = k; });
  const iq = $('iq').value.trim().toLowerCase(), list = have.concat(wait).filter((h) => (itemFilter === 'all' || (itemFilter === 'crit' ? h.crit.length : h.n)) && (!iq || [h.a.tag, h.a.name, h.a.id, h.char, ...Object.keys(h.scrolls).flatMap((k) => [k, scrollKo(k)])].some((x) => x != null && String(x).toLowerCase().includes(iq))));
  const worth = (k, n) => (price(k) ? price(k).p * n : 0), dear = (x, y) => worth(y[0], 1) - worth(x[0], 1) || scrollKo(x[0]).localeCompare(scrollKo(y[0]), 'ko'), rich = (h) => Object.entries(h.scrolls).reduce((s, [k, n]) => s + worth(k, n), 0);   // 비싼 주문서부터
  const no = (h) => String(h.a.tag || h.a.name || h.a.id), byNo = (x, y) => no(x).localeCompare(no(y), undefined, { numeric: true });
  list.sort(byNo);
  const stateOf = (a) => a.in_game ? ['good', '게임 중'] : a.running ? ['warn', '로그인 중'] : a.call && a.state === 'new' ? ['warn', '기다림'] : a.state === 'run' ? (a.launching ? ['warn', '켜는 중'] : ['bad', '꺼짐']) : a.kept ? ['muted', '보관'] : STATE[a.state];
  const tip = (e, k, n) => { e.dataset.tip = k; e.dataset.n = n; return e; };
  const gloveCell = (g) => el('div', 'glove', ic('gloves', 24), tip(tag('good', '크리 ' + g.crit + (g.up ? ' (+' + g.up + ')' : '')), 'Work Gloves', 1), g.left != null ? el('span', 'sub more', ' 업글 ' + g.left + '번 남음') : null);
  table($('items'), ['넘버', 'IGN', '{coin}메소', '상태', '{gloves}크2상노목', '{s_hi}보유 주문서'], list.map((h) => { const old = h.at && now - new Date(h.at).getTime() > 300000, playing = h.char === h.a.char; return el('tr', '',
    el('td', 'num', no(h)), el('td', '', h.char || '—', h.level ? el('span', 'sub', ' Lv.' + h.level) : null), key(el('td', 'num', h.meso == null ? el('span', 'muted', '아직') : num(h.meso)), h.meso),
    el('td', '', playing || !h.a.running ? tag(...stateOf(h.a)) : tag('muted', '다른 캐릭'), old ? el('span', 'sub more', ' ' + ago(h.at, now) + ' 기준') : null),
    key(el('td', '', h.crit.length ? h.crit.map(gloveCell) : el('span', 'muted', h.blind ? '?' : h.at ? '—' : '')), h.crit.length),
    key(el('td', 'wrap', h.n ? el('div', 'chips', Object.entries(h.scrolls).sort(dear).map(([k, n]) => scrollChip(k, n))) : el('span', 'muted', h.at ? '—' : '')), rich(h))); }), A.length ? '맞는 캐릭터가 없어요.' : '아직 없어요.');
  const called = A.filter((a) => a.call), cb = $('call-bar'), pick = list.length && (itemFilter !== 'all' || iq) ? callBtn('지금 보이는 계정', list.map((h) => h.a), '보이는 N개 묶어서 켜기') : null; $('item-call').replaceChildren(...(pick ? [pick] : []));
  cb.hidden = !called.length; cb.replaceChildren(...(called.length ? [el('span', '', '묶어서 켠 계정 ' + called.length + '개 · 게임 중 ' + called.filter((a) => a.in_game).length + '개 · 기다리는 중 ' + called.filter((a) => !a.in_game).length + '개'), btn('모두 닫기', () => closeCall(called))] : []));
  const kinds = new Map(); for (const h of have) for (const [k, n] of Object.entries(h.scrolls)) { const x = kinds.get(k) || { n: 0, who: [] }; x.n += n; x.who.push([h.a.tag || h.a.name, n, h.a]); kinds.set(k, x); }
  const pr = v.prices, sum = [...kinds].reduce((s, [k, x]) => s + worth(k, x.n), 0), day = pr && new Date(new Date(pr.of).getTime() + 9 * 3600000), phone = (t) => el('span', 'sub ph', t);
  const from = () => { const l = el('a', '', pr.from); l.href = pr.url; l.target = '_blank'; l.rel = 'noopener noreferrer'; return l; };
  $('price-line').hidden = !pr; if (pr) $('price-line').replaceChildren('주문서에 손을 올리면 (전화기에서는 누르면) 시세가 떠요. 출처 ', from(), ' · ' + (day.getUTCMonth() + 1) + '월 ' + day.getUTCDate() + '일까지 팔린 값의 가운데 값');
  $('scroll-line').textContent = pr ? '시세대로 모두 ' + num(sum) + ' 메소' : '종류마다 몇 장이 어느 계정에 있는지예요.';
  // 장비 종류 칩: 누르면 그 장비에 붙이는 주문서만 (싼 것도 다) 보여요
  const onOf = (k) => (scrollParts(k) || {}).on || '', byOn = new Map(); for (const [k, x] of kinds) byOn.set(onOf(k), (byOn.get(onOf(k)) || 0) + x.n);
  if (scKind && !byOn.has(scKind)) scKind = '';
  const names = Object.keys(SC_PIC), chip = (t) => { const b = el('button', 'kind', ic(SC_PIC[t], 30), el('span', '', t), el('b', '', num(byOn.get(t)))); b.type = 'button'; b.setAttribute('aria-pressed', String(scKind === t)); b.addEventListener('click', () => { scKind = scKind === t ? '' : t; draw(); }); return b; };
  $('scroll-kind').replaceChildren(...[['무기', names.slice(0, SC_ARMS)], ['방어구 · 기타', names.slice(SC_ARMS)]].map(([t, l]) => [t, l.filter((x) => byOn.has(x))]).filter(([, l]) => l.length).map(([t, l]) => el('div', 'kinds', el('span', 'sub', t), l.map(chip))));
  const cheap = [...kinds].filter(([k]) => price(k) && price(k).p < DEAR), some = !scKind && cheap.length > 0 && cheap.length < kinds.size, hide = some && !showCheap;   // 시세를 모르는 것은 안 숨겨요
  const dearest = Math.max(0, ...[...kinds].map(([k, x]) => worth(k, x.n)));
  table($('scrolls'), ['주문서', '모두', '한 장 시세', '합계', '갖고 있는 계정', ''], [...kinds].filter(([k]) => !scKind || onOf(k) === scKind).filter(([k]) => !hide || !price(k) || price(k).p >= DEAR).sort(dear).map(([k, x]) => el('tr', '', key(el('td', 'wrap', tip(el('span', 'scname', el('span', 'box', scrollPic(k, 34)), scrollKo(k)), k, x.n)), scrollKo(k)), key(el('td', 'num', num(x.n), phone('장')), x.n), key(el('td', 'num', phone('한 장 '), price(k) ? num(price(k).p) : '—'), price(k) && price(k).p), key(el('td', 'num', phone('합계 '), price(k) ? meter(worth(k, x.n), dearest, num(worth(k, x.n)), 'gold') : '—'), price(k) && worth(k, x.n)), key(el('td', 'wrap who', whoList('who:' + k, x.who.sort((p, q) => q[1] - p[1]))), x.who.length), el('td', '', callBtn(scrollKo(k) + ' 가진 계정', x.who.map((w) => w[2]), 'N개 켜기', 'small')))), '아직 없어요.');
  const lux = have.filter((h) => Object.keys(h.scrolls).some((k) => worth(k, 1) >= DEAR)).sort((x, y) => rich(y) - rich(x)), luxBtn = callBtn('비싼 주문서 가진 계정', lux.map((h) => h.a), '비싼 것 가진 N개 켜기'); $('scroll-call').replaceChildren(...(luxBtn ? [luxBtn] : []));
  const more = some && btn(showCheap ? '비싼 것만 보기' : '한 장에 ' + DEAR / 10000 + '만 메소 아래 ' + cheap.length + '가지 더 보기 (모두 ' + num(cheap.reduce((s, [k, x]) => s + worth(k, x.n), 0)) + ')', () => { showCheap = !showCheap; draw(); }); $('scroll-more').replaceChildren(...(more ? [more] : []));
  // 크2상노목: 몇 개를 누가 갖고 있는지
  const crit = have.filter((h) => h.crit.length).sort(byNo); const showCrit = crit.length > 0 && opened.has('crits'), cb2 = $('crit-open');
  $('crit-n').textContent = crits + '개'; $('crit-line').textContent = crit.length ? (showCrit ? '접기' : '누가 갖고 있는지 보기') : blind ? '크리를 모르는 것 ' + blind + '개' : ''; cb2.disabled = !crit.length; cb2.setAttribute('aria-expanded', String(showCrit)); cb2.onclick = () => { if (!opened.delete('crits')) opened.add('crits'); draw(); }; $('crits').hidden = !showCrit;
  const critBtn = callBtn('크2상노목 가진 계정', crit.map((h) => h.a)); $('crit-call').replaceChildren(...(critBtn ? [critBtn] : []));
  $('crits').replaceChildren(...(crit.length ? crit.map((h) => { const [c, t] = h.char === h.a.char || !h.a.running ? stateOf(h.a) : ['muted', '다른 캐릭'], up = h.crit.map((g) => (g.left == null ? '?' : g.left + '번')).join(', ');
    return hint(el('div', 'inv', el('span', 'box', ic('gloves', 34), h.crit.length > 1 ? el('b', '', String(h.crit.length)) : null), el('div', '', el('b', 'num', no(h)), ' ', h.char, el('div', 'sub', el('span', 'w', '업글 '), up + ' · ', el('span', c, t)))), no(h) + ' ' + h.char + (h.level ? ' Lv.' + h.level : ''), '크2상노목 ' + h.crit.length + '개', '남은 업글 ' + up); }) : [el('p', 'empty', '아직 없어요.')]));

  const PX = { hold: ['bad', '격리'], dup: ['warn', '겹침'], used: ['info', '쓰는 중'], free: ['good', '쉬는 중'], managed: ['muted', 'Violet 프록시'] }, order = ['hold', 'dup', 'free', 'used', 'managed'], nameOf = new Map(A.map((a) => [a.id, a.name || '#' + a.id]));
  seg($('px-filter'), [['all', '전체 ' + v.proxies.length], ['hold', '격리 ' + held], ['free', '쉬는 중 ' + free], ['used', '쓰는 중 ' + v.proxies.filter((x) => x.state === 'used' || x.state === 'dup').length]], pxFilter, (k) => { pxFilter = k; });
  $('px-line').textContent = v.violet_at ? '게임이 보낸 목록 · ' + ago(v.violet_at, now) : '게임 연락이 아직 없어요';
  $('px-grid').setAttribute('role', 'img'); $('px-grid').setAttribute('aria-label', '격리 ' + held + '개, 쉬는 중 ' + free + '개, 모두 ' + v.proxies.length + '개');
  $('px-grid').replaceChildren(...v.proxies.slice().sort((x, y) => x.key.localeCompare(y.key, undefined, { numeric: true })).map((x) => hint(el('i', PX[x.state][0]), x.key, PX[x.state][1] + (x.hold ? ' · ' + x.hold.why : ''), x.accounts.map((id) => nameOf.get(id) || '#' + id).join(', '))));
  table($('proxies'), ['프록시', '상태', '쓰는 계정', '격리', ''], v.proxies.filter((x) => pxFilter === 'all' || x.state === pxFilter || (pxFilter === 'used' && x.state === 'dup')).sort((x, y) => order.indexOf(x.state) - order.indexOf(y.state) || x.key.localeCompare(y.key, undefined, { numeric: true })).map((x) => el('tr', '',
    el('td', 'num', x.key, x.id == null ? el('span', 'sub', ' · Violet에 없음') : null), el('td', '', tag(...PX[x.state])), el('td', '', x.accounts.map((id) => nameOf.get(id) || '#' + id).join(', ')),
    el('td', 'wrap', x.hold ? [x.hold.why, el('span', 'sub', ' · ' + when(x.hold.at))] : ''),
    el('td', '', x.hold ? release(x) : x.managed ? '' : btn('격리', () => { if (confirm(x.key + '를 격리할까요? 새 계정에 붙이지 않아요.')) act('proxies/hold', { key: x.key }, '격리했어요'); }, 'danger')))), v.proxies.length ? '여기에 맞는 프록시가 없어요.' : '타워가 Violet 프록시 목록을 보내면 여기에 나와요.');

  const EV = { ban: ['bad', '밴', 'tomb'], done: ['good', '완료', 'trophy'], level: ['info', '레벨', 'exp'], seat: ['muted', '자리', 'chair'], launch: ['warn', '켜기', 'sand'], hat: ['info', '모자', 'hat'], tower: ['warn', '타워'], pc: ['muted', 'PC', 'laptop'] };
  // 꺼진 기록: 10분 안에 이어서 꺼진 것끼리 묶어서, 겹치는 맵 · 채널을 보여 줘요
  const offs = v.offs.slice().sort((x, y) => new Date(y.at) - new Date(x.at)), waves = [];
  for (const o of offs) { const w = waves[waves.length - 1]; if (w && new Date(w[w.length - 1].at) - new Date(o.at) <= 600000) w.push(o); else waves.push([o]); }
  const most = (w, k, pre = '') => { const c = new Map(); for (const o of w) if (o[k] != null) c.set(o[k], (c.get(o[k]) || 0) + 1); return [...c].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([n, m]) => pre + n + ' (' + m + '개)').join(', ') || '모름'; };
  table($('waves'), ['언제', '몇 개', 'PC', '채널', '맵', '그 뒤'], waves.filter((w) => w.length > 1).slice(0, 12).map((w) => el('tr', '', key(el('td', '', when(w[w.length - 1].at) + ' ~ ' + when(w[0].at).slice(6)), time(w[0].at)), key(el('td', '', el('b', 'bad', w.length + '개')), w.length), el('td', 'wrap', most(w, 'pc', 'PC ')), el('td', 'wrap', most(w, 'channel', '채널 ')), el('td', 'wrap', most(w, 'map')), el('td', '', '밴 의심 ' + w.filter((o) => o.end === 'ban').length + ' · 돌아옴 ' + w.filter((o) => o.end === 'back').length))), '아직 없어요.');
  table($('offs'), ['꺼진 때', '계정', 'PC', '캐릭터', '맵', '채널', '프록시', '켜져 있던 시간', '끊기기 직전', '그 뒤'], offs.slice(0, 100).map((o) => el('tr', '', key(el('td', '', when(o.at)), time(o.at)), el('td', '', o.tag), el('td', '', o.pc || ''), key(el('td', '', (o.char || '') + ' Lv.' + (o.level || '?')), o.level), el('td', 'wrap', o.map || '모름'), el('td', '', o.channel == null ? '모름' : String(o.channel)), el('td', '', o.proxy || '—'), key(el('td', '', o.up == null ? '모름' : o.up < 60 ? o.up + '분' : Math.floor(o.up / 60) + '시간 ' + (o.up % 60) + '분'), o.up), el('td', 'wrap pre', beforeCell(o.before)), el('td', '', o.end === 'back' ? tag('good', '다시 들어감') : o.end === 'ban' ? tag('bad', '밴 의심') : o.end === 'sus' ? tag('warn', '일시 정지') : tag('muted', '확인 중')))), '아직 없어요.');

  const wat = A.filter((a) => a.watch), lied = wat.filter((a) => a.lies), bad = (l) => l.filter((a) => a.state === 'ban').length;   // 밴 안 된 계정에도 거탐이 얼마나 뜨는지 같이 봐야 거탐 탓인지 알 수 있어요
  $('lie-line').textContent = wat.length ? '거탐이 뜬 계정 ' + lied.length + '개 중 밴 ' + bad(lied) + '개, 안 뜬 계정 ' + (wat.length - lied.length) + '개 중 밴 ' + (bad(wat) - bad(lied)) + '개예요 (밴 의심까지).' : '거탐은 타워 루아 ' + v.tower_v + '을 「' + v.rule.settings + '」에 넣으면 기록돼요.';

  const JOB = { set: '맞추기', launch: '켜기', terminate: '끄기', norelaunch: '자동 다시 켜기 끔', delete: '지우기' };
  table($('jobs'), ['언제', '일', '계정', '결과'], (v.jobs || []).map((x) => el('tr', '', key(el('td', 'num', when(x.at)), time(x.at)), el('td', '', JOB[x.op] || x.op), el('td', 'wrap', x.label), el('td', 'wrap', x.ok ? tag('good', '됨') : x.ok === false ? [tag('bad', '안 됨'), ' ' + x.why] : now - new Date(x.at).getTime() > 60000 ? tag('warn', '답 없음') : tag('muted', '기다리는 중')))), '아직 맡긴 일이 없어요.');
  seg($('ev-filter'), [['all', '전체'], ['ban', '밴'], ['level', '레벨'], ['done', '완료'], ['launch', '켜기'], ['seat', '자리'], ['hat', '모자']], evFilter, (k) => { evFilter = k; });
  const evs = v.events.filter((e) => evFilter === 'all' || e.kind === evFilter);
  $('events').replaceChildren(...(evs.length ? evs.map((e) => { const [c, t, pic] = EV[e.kind] || ['muted', e.kind]; return el('div', '', el('time', '', when(e.at)), el('span', 'k ' + c, pic ? ic(pic, 20) : el('i', 'ic none'), ' ', t), el('span', '', e.text)); }) : [el('p', 'empty', '아직 없어요.')]));
  const url = v.log_path ? location.origin + v.log_path : '';
  $('log-url').textContent = url || '서버에 루아 토큰이 없어서 받을 수 없어요'; $('log-copy').hidden = !url; $('log-copy').onclick = async () => { try { await navigator.clipboard.writeText(url); toast('주소를 복사했어요'); } catch { prompt('이 주소를 복사해 주세요', url); } };
  $('log-line').textContent = v.logs.length ? '마지막 ' + ago(v.logs[0].at, now) : ''; $('log-clear').hidden = !v.logs.length;
  $('logs').replaceChildren(...(v.logs.length ? v.logs.map((l) => el('div', '', el('time', '', when(l.at) + kst(l.at).slice(16, 19)), el('span', '', l.text))) : [el('p', 'empty', '아직 받은 로그가 없어요. 주소를 넣고 「시험 전송」을 눌러 보세요.')]));
}
// 통계 탭: 진행도 · 정지 · 남은 계정 · 사냥터를 한곳에
const BAND = { all: ['전체', 1, 999], a: ['1→10', 1, 9], b: ['10→15', 10, 14], c: ['15→22', 15, 21] };
function drawStat(v) {
  const now = v.now, A = v.accounts, H = 3600000, goal = v.rule.rest_level, mid = v.rule.trade_level, top = (a) => Math.max(0, ...a.chars.map((c) => c.max)), pace = v.stat.pace;
  const on = A.filter((a) => !a.gone && !a.kept && a.state !== 'ban'), did = on.filter((a) => top(a) >= goal), mids = on.filter((a) => top(a) >= mid && top(a) < goal), lows = on.filter((a) => top(a) < mid && (a.state === 'run' || a.chars.length)), fresh = on.length - did.length - mids.length - lows.length;
  const bans = A.filter((a) => a.state === 'ban'), day = bans.filter((a) => now - time(a.ban_at) < 24 * H).length, left = on.length - did.length, clock = (t) => (kst(t).slice(5, 10) === kst(now).slice(5, 10) ? '' : Number(kst(t).slice(8, 10)) + '일 ') + kst(t).slice(11, 16);
  const box = (pic, n, t, of, cls) => el('div', 'tile', el('i', 'pic', ic(pic, 44)), el('b', cls || '', String(n), of ? el('small', '', of) : null), el('span', '', t));
  $('st-tiles').replaceChildren(...[box('medal', did.length, goal + '레벨 찍음', ' / ' + on.length, 'good'), ...v.more.map((m) => (m.run || m.done ? box('slot', m.done, m.n + '번째도 ' + goal + ' · 키우는 중 ' + m.run, ' / ' + did.length, 'good') : null)), box('w_sword1', mids.length + lows.length, '키우는 중'), box('sand', fresh, '아직 안 켠 계정'), box('tomb', bans.length, '정지 · 24시간 안 ' + day, '', day ? 'bad' : ''), box('watch', pace.end ? clock(pace.end) : '—', left ? '남은 ' + left + '개가 다 끝나는 때 (어림)' : '모두 끝났어요')].filter(Boolean));
  const hour = (m) => Math.round(m / 6) / 10 + '시간'; $('st-pace').textContent = pace.full_min ? '켜고 보통 ' + hour(pace.full_min) + ' · ' + mid + '레벨부터 ' + hour(pace.from15_min) : '';
  stack($('st-bar'), $('st-key'), [['p3', goal + '레벨 찍음', did.length], ['p2', mid + '~' + (goal - 1), mids.length], ['p1', '1~' + (mid - 1), lows.length], ['p0', '안 켬', fresh]]);
  const h0 = Math.floor(now / H) * H - 23 * H, per = (l, cls) => Array.from({ length: 24 }, (_, i) => { const s = h0 + i * H, h = Number(kst(s).slice(11, 13)); return { n: l.filter((t) => t >= s && t < s + H).length, x: h % 6 ? '' : h + '시', t: when(s).slice(6) + '부터 1시간', cls }; });
  cols($('st-22'), per(A.flatMap((a) => a.chars.filter((c) => c.done_at).map((c) => time(c.done_at))))); cols($('st-ban'), per(bans.map((a) => time(a.ban_at)), 'red'), 'low');
  const live = A.filter((a) => a.in_game && a.level); cols($('st-lv'), Array.from({ length: Math.max(goal, ...live.map((a) => a.level)) }, (_, i) => ({ n: live.filter((a) => a.level === i + 1).length, x: (i + 1) % 5 && i ? '' : String(i + 1), t: 'Lv.' + (i + 1) })), 'tall');

  // 밴 탭 위쪽 그림
  const sure = bans.filter((a) => a.ban_ok), lvs = sure.filter((a) => a.level);
  $('ban-tiles').replaceChildren(box('lie', bans.length - sure.length, '밴 의심', '', bans.length - sure.length ? 'bad' : ''), box('tomb', sure.length, '확정한 밴'), box('watch', day, '24시간 안', '', day ? 'bad' : ''), box('stop', v.proxies.filter((x) => x.state === 'hold').length, '격리한 프록시'));
  cols($('ban-lv'), Array.from({ length: Math.max(goal, ...lvs.map((a) => a.level)) }, (_, i) => ({ n: lvs.filter((a) => a.level === i + 1).length, x: (i + 1) % 5 && i ? '' : String(i + 1), t: 'Lv.' + (i + 1) + '에서 정지', cls: 'red' })));
}
// 모자 쓴 사람: 고른 날에 누가 몇 시 몇 분에 어디로 와서 얼마나 있었는지. 여러 게임이 같이 본 것은 서버가 한 번으로 묶어서 줘요
function drawHat(v) {
  const h = v.hats; if (!h) return;
  const D = 86400000, H = 3600000, t0 = Math.floor((v.now + 9 * H) / D) * D - 9 * H, [from, to, word] = { d0: [t0, t0 + D, '오늘'], d1: [t0 - D, t0, '어제'], d7: [t0 - 6 * D, t0 + D, '7일 동안'] }[hatDay];
  const L = h.list.filter((x) => x.at >= from && x.at < to), sec = (x) => Math.round((x.last - x.at) / 1000), stay = (s) => (s < 60 ? Math.max(1, s) + '초' : dur(s)), hm = (t) => (hatDay === 'd7' ? when(t) : kst(t).slice(11, 16)), ppl = (l) => new Set(l.map((x) => x.name)).size, seen = (x) => '본 계정 ' + x.by.slice(0, 6).join(', ') + (x.by.length > 6 ? ' 외 ' + (x.by.length - 6) : '');
  const place = (x) => [logo(x.zone, 22), ' ' + x.map + (x.ch == null ? '' : ' · ' + x.ch + '채널')], who = {};
  for (const x of L) { const w = who[x.name] = who[x.name] || { name: x.name, n: 0, sec: 0, at: {}, last: 0, on: false }; w.n++; w.sec += sec(x); w.at[x.map] = (w.at[x.map] || 0) + 1; if (x.last > w.last) { w.last = x.last; w.zone = x.zone; } w.on = w.on || x.on; }
  seg($('hat-day'), [['d0', '오늘'], ['d1', '어제'], ['d7', '7일']], hatDay, (k) => { hatDay = k; });
  $('hat-line').textContent = L.length ? word + ' ' + L.length + '번 · ' + ppl(L) + '명 · 모두 ' + stay(L.reduce((s, x) => s + sec(x), 0)) : h.since ? word + ' 온 사람이 없어요' : '';
  $('hat-note').hidden = !(h.broken || !h.eyes); $('hat-note').textContent = h.broken ? '들어오는 사람을 못 읽고 있어요. 게임이 패치돼서 패킷 번호가 바뀐 것 같아요. 타워를 고쳐야 해요.' : h.eyes ? '' : '타워 루아 ' + v.tower_v + '을 넣으면 쌓이기 시작해요.';
  // 오면 무엇을 할지 (타워 루아 0.15.0부터)와 시험
  const can = h.can || 0, T = h.test; $('hat-act').hidden = !h.mode; if (h.mode) seg($('hat-mode'), [['log', '적기만'], ['greet', '인사하기'], ['leave', '인사하고 채널 옮기기']], h.mode, (k) => act('hats/mode', { mode: k }, '바꿨어요'));
  const how = (o) => (o.ok ? [o.held == null ? '' : (o.held / 1000).toFixed(1) + '초 만에 멈춤', o.faces ? '표정 ' + o.faces : '', o.ducks ? '덕킹 ' + o.ducks : '', o.said ? '“' + o.said + '”' : '', o.left ? '채널 옮김' : ''].filter(Boolean).join(' · ') : '못 함: ' + (o.why || o.err || '?'));
  $('hat-try').replaceChildren(...(!h.mode ? [] : can ? [btn('한 게임에서 시험', () => act('hats/try', {}, '한 게임에 시험을 맡겼어요'), 'small'), T ? el('span', T.out ? (T.out.ok ? 'good' : 'bad') : 'sub', T.tag + ' ' + (T.out ? how(T.out) : '하는 중')) : el('span', 'sub', can + '개 게임이 할 수 있어요')] : [el('span', 'sub', '인사는 타워 루아 0.15.0부터 해요')]));
  $('hat-body').hidden = !h.since; if (!h.since) return;
  const on = h.list.filter((x) => x.on); $('hat-now').replaceChildren(...on.map((x) => tag('warn', '지금 · ' + x.name + ' · ' + x.map + (x.ch == null ? '' : ' ' + x.ch + '채널') + ' · ' + stay(Math.round((v.now - x.at) / 1000)) + '째')));
  // 인사한 것과 그 사람이 한 말, 새것부터
  const talk = L.flatMap((x) => [...(x.did || []).map((o) => [o.at, o.ok ? 'sub' : 'bad', o.tag + ' → ' + x.name + ' ' + how(o)]), ...(x.said || []).map((s) => [s.at, 'warn', x.name + ' “' + s.text + '” (' + s.to + ' 옆)'])]).sort((x, y) => y[0] - x[0]).slice(0, 10);
  $('hat-talk').hidden = !talk.length; $('hat-talk').replaceChildren(el('h3', 'under', '인사와 대화'), ...talk.map(([at, cls, t]) => el('p', cls, hm(at) + ' · ' + t)));
  const step = hatDay === 'd7' ? D : H; cols($('hat-cols'), Array.from({ length: (to - from) / step }, (_, i) => { const s = from + i * step, l = L.filter((x) => x.at >= s && x.at < s + step); return { n: l.length, x: step === D ? Number(kst(s).slice(8, 10)) + '일' : i % 3 ? '' : i + '시', t: (step === D ? kst(s).slice(5, 10) : i + '시부터 1시간') + (l.length ? ' · ' + ppl(l) + '명 · ' + stay(l.reduce((a, x) => a + sec(x), 0)) : '') }; }), '', '번');
  const W = Object.values(who).sort((x, y) => y.n - x.n || y.sec - x.sec), most = Math.max(0, ...W.map((w) => w.n)), best = (w) => Object.entries(w.at).sort((x, y) => y[1] - x[1]);
  table($('hat-who'), ['이름', '온 횟수', '있던 시간', '자주 온 곳', '마지막'], W.map((w) => el('tr', '', key(el('td', '', el('b', '', w.name)), w.name), key(el('td', '', meter(w.n, most, w.n + '번')), w.n), key(el('td', 'num', stay(w.sec)), w.sec), el('td', 'wrap', hint(el('span', '', best(w)[0][0] + (best(w).length > 1 ? ' 외 ' + (best(w).length - 1) + '곳' : '')), best(w)[0][0], best(w).slice(0, 6).map(([m, n]) => m + ' ' + n + '번').join(' · '))), key(el('td', 'nowrap', w.on ? tag('warn', '지금 있음') : hm(w.last)), w.last))), word + ' 온 사람이 없어요');
  table($('hat-log'), ['언제', '누가', '어디에', '있던 시간'], L.map((x) => el('tr', '', key(el('td', 'nowrap', el('b', '', hm(x.at)), el('span', 'sub', x.on ? ' ~ 지금' : ' ~ ' + kst(x.last).slice(11, 16))), x.at), key(el('td', '', hint(el('span', '', x.name), x.name, '모자 번호 ' + x.item)), x.name), key(el('td', 'wrap', hint(el('span', '', place(x)), x.map, seen(x))), x.map), key(el('td', 'nowrap', hint(el('span', '', stay(sec(x)) + (x.on || (x.left && !x.was) ? '' : ' 넘게')), stay(sec(x)), x.was ? '우리 캐릭터가 갔을 때 이미 있었어요' : '', x.left || x.on ? '' : '우리 캐릭터가 먼저 떠나서 그 뒤는 몰라요')), sec(x)))), word + ' 온 사람이 없어요', 10);
}
// 사냥터마다, 고른 레벨(lo~hi)에서: 머문 시간 · 빠르기(같은 레벨의 전체 평균과 견준 배수: 레벨마다 걸리는 시간이 달라서) · 지금 있는 계정 · 정지
function huntBy(v, lo, hi) {
  const goal = v.rule.rest_level, inside = (l) => l >= lo && l <= hi, fields = v.stat.maps.filter((m) => !m.town), rate = {};
  for (const m of fields) for (const [l, [s, up]] of Object.entries(m.lv)) { const r = rate[l] = rate[l] || [0, 0]; r[0] += s; r[1] += up; }
  return fields.map((m) => {
    const lv = Object.entries(m.lv).filter(([l]) => inside(Number(l))), sec = lv.reduce((s, [, x]) => s + x[0], 0), up = lv.reduce((s, [, x]) => s + x[1], 0), want = lv.reduce((s, [l, [t]]) => s + (rate[l][0] ? t * rate[l][1] / rate[l][0] : 0), 0);
    const here = m.now.filter(inside), worth = Object.entries(m.drop).reduce((s, [k, n]) => s + n * (price(k) ? price(k).p : 0), 0), all = Object.values(m.lv).reduce((s, x) => s + x[0], 0), heat = {}; for (const [l, [t]] of lv) heat[l] = t; if (!sec) for (const l of here) heat[l] = (heat[l] || 0) + 1;
    return { m, sec, up, fast: up >= 5 && want ? up / want : null, here: here.length, ban: m.ban.filter(inside).length, top: hi >= goal - 1 ? m.top : 0, worth: all >= 3600 ? worth / all * 3600 : null, heat };
  }).filter((x) => x.sec || x.here || x.ban || x.top).sort((x, y) => y.sec - x.sec || y.here - x.here || y.top - x.top || y.ban - x.ban);
}
// 맵 탭: 어디서 빨리 크고, 메소를 벌고, 정지되는지
function drawMap(v) {
  seg($('st-band'), Object.entries(BAND).map(([k, [t]]) => [k, t]), band, (k) => { band = k; });
  const every = huntBy(v, BAND[band][1], BAND[band][2]), goal = v.rule.rest_level;
  // 마을 칩: 누르면 그 마을 쪽 사냥터만. 숫자는 사냥터 수
  const zones = new Map(); for (const x of every) if (ZONE[x.m.zone]) { const z = zones.get(x.m.zone) || { n: 0, here: 0, sec: 0, top: 0, ban: 0 }; z.n++; for (const k of ['here', 'sec', 'top', 'ban']) z[k] += x[k]; zones.set(x.m.zone, z); }
  if (!zones.has(zoneNow)) zoneNow = '';
  $('st-zone').replaceChildren(...[...zones].sort((x, y) => y[1].sec - x[1].sec).map(([k, z]) => { const b = hint(el('button', 'kind', ic('z_' + k, 28), el('span', '', ZONE[k]), el('b', '', String(z.n))), ZONE[k], '사냥터 ' + z.n + '곳 · 지금 ' + z.here + '개 계정', '머문 시간 ' + num(Math.round(z.sec / 3600)) + '시간', '22레벨 ' + z.top + ' · 정지 ' + z.ban); b.type = 'button'; b.setAttribute('aria-pressed', String(zoneNow === k)); b.addEventListener('click', () => { zoneNow = zoneNow === k ? '' : k; draw(); }); return b; }));
  const L = every.filter((x) => !zoneNow || x.m.zone === zoneNow);
  const most = (f) => Math.max(0, ...L.map(f)), M = { here: most((x) => x.here), sec: most((x) => x.sec), meso: most((x) => x.m.meso || 0), ppl: most((x) => x.m.ppl || 0) }, dash = () => el('span', 'muted', '—');
  // 고른 레벨 · 마을에서 가장 나은 곳들. 잰 시간이 짧은 곳은 우연일 수 있어서 뺐어요
  const best = (id, list, val, text, cls) => { const l = list.filter((x) => val(x)).sort((x, y) => val(y) - val(x)).slice(0, 5); $(id).replaceChildren(...(l.length ? l.flatMap((x) => [el('span', 'nmap', logo(x.m.zone), hint(el('span', '', x.m.n), x.m.n)), meter(val(x), val(l[0]), text(x), cls)]) : [el('p', 'empty', '아직 없어요.')])); };
  best('map-fast', L.filter((x) => x.sec >= 3600), (x) => x.fast, (x) => '×' + x.fast.toFixed(1)); best('map-meso', L.filter((x) => x.sec >= 3600), (x) => x.m.meso, (x) => num(x.m.meso), 'gold'); best('map-ban', L, (x) => x.ban, (x) => x.ban, 'red');
  const strip = (h) => { const big = Math.max(...Object.values(h)), ls = Object.keys(h).map(Number), e = el('div', 'strip', Array.from({ length: goal }, (_, i) => { const c = el('i'); if (h[i + 1]) c.style.opacity = .25 + .75 * h[i + 1] / big; else c.className = 'off'; return c; })); return ls.length ? hint(e, 'Lv.' + Math.min(...ls) + (ls.length > 1 ? ' ~ ' + Math.max(...ls) : ''), '진할수록 오래 있었어요') : dash(); };
  const spent = (s) => (s < 3600 ? Math.round(s / 60) + '분' : num(Math.round(s / 3600)) + '시간'), avg = (h) => { const e = Object.entries(h), s = e.reduce((x, [, n]) => x + n, 0); return s ? e.reduce((x, [l, n]) => x + l * n, 0) / s : null; };
  const crowdTip = (m) => Object.entries(m.crowd).map(([k, x]) => crowdName(Number(k)) + ' ' + num(x)).join(' · ');
  table($('hunt'), ['사냥터', '지금', '레벨', '머문 시간', '메소/시간', '주문서', '유저 수', '레벨업', '{medal}22', '{tomb}정지'], L.map((x) => el('tr', '',
    key(el('td', '', el('span', 'spot', logo(x.m.zone, 26)), el('b', '', x.m.n)), x.m.n), key(el('td', '', x.here ? meter(x.here, M.here, x.here, 'green') : dash()), x.here || null), key(el('td', '', strip(x.heat)), avg(x.heat)),
    key(el('td', '', x.sec ? meter(x.sec, M.sec, spent(x.sec)) : dash()), x.sec || null), key(el('td', '', x.m.meso == null ? dash() : hint(meter(x.m.meso, M.meso, num(x.m.meso), 'gold'), num(x.m.meso) + ' 메소', '한 계정이 1시간에 버는 평균', crowdTip(x.m))), x.m.meso),
    key(el('td', '', Object.keys(x.m.drop).length ? el('div', 'chips', Object.entries(x.m.drop).sort((p, q) => (price(q[0]) ? price(q[0]).p : 0) - (price(p[0]) ? price(p[0]).p : 0)).map(([k, n], i) => { const c = scrollChip(k, n); if (i > 1) c.classList.add('extra'); return c; }), Object.keys(x.m.drop).length > 2 ? hint(el('span', 'sub plus', '+' + (Object.keys(x.m.drop).length - 2)), '주문서 ' + Object.keys(x.m.drop).length + '가지', ...Object.entries(x.m.drop).map(([k, n]) => scrollKo(k) + ' ×' + n)) : null) : dash()), Object.keys(x.m.drop).length ? x.worth ?? 0 : null),
    key(el('td', '', x.m.ppl == null ? dash() : hint(el('span', 'crowd' + (x.m.ppl >= 6 ? ' c3' : x.m.ppl >= 3 ? ' c2' : x.m.ppl >= 1 ? ' c1' : ''), x.m.ppl + '명'), '평균 ' + x.m.ppl + '명', '같은 맵에 있던 다른 유저 (우리 계정도 들어가요)')), x.m.ppl),
    key(el('td', '', x.fast == null ? dash() : hint(el('b', x.fast >= 1.1 ? 'good' : x.fast <= .9 ? 'warn' : '', '×' + x.fast.toFixed(1)), '×' + x.fast.toFixed(2), '같은 레벨의 평균보다 몇 배 빨리 오르는지', x.up + '번 올랐어요')), x.fast), key(el('td', 'num', x.top ? String(x.top) : dash()), x.top || null), key(el('td', 'num', x.ban ? el('b', 'bad', String(x.ban)) : dash()), x.ban || null))), '아직 사냥터 기록이 없어요.');
  $('st-since').replaceChildren(...(v.stat.since ? tx(when(v.stat.since) + '부터 쌓는 중 · {medal}22레벨 찍은 곳 · {tomb}정지 전 마지막 곳') : []));
  const C = v.stat.crowd, has = C.some((c) => c.rate != null); $('st-crowd').hidden = !has; if (has) cols($('st-crowd'), C.map((c) => ({ n: c.rate == null ? 0 : Math.round(c.rate * 100), x: crowdName(c.n), t: '같은 맵 평균을 100으로 · ' + c.hours + '시간 잼' })), 'pct');
  $('st-crowd-no').textContent = has ? '' : v.pcs.some((p) => p.live && p.tower_v === v.tower_v) ? '쌓는 중이에요. 묶음마다 30분은 재야 나와요.' : '타워 루아 ' + v.tower_v + '을 넣으면 쌓이기 시작해요.';
}
// 시간 탭 위쪽: 1→10 · 10→15 · 15→22레벨에 걸리는 시간과 퀘스트. 시간은 게임 안에 있던 것만 세요
const dur = (sec) => (sec == null ? '—' : sec < 5400 ? Math.max(1, Math.round(sec / 60)) + '분' : sec < 36 * 3600 ? (Math.round(sec / 360) / 10) + '시간' : (Math.round(sec / 8640) / 10) + '일');
function drawTime(v) {
  const T = v.stat.time, now = v.now, A = v.accounts.filter((a) => !a.gone && !a.kept && a.state !== 'ban'), total = T.seg.every((s) => s.sec) ? T.seg.reduce((n, s) => n + s.sec, 0) : null, seats = v.pcs.reduce((n, p) => n + p.seats, 0), dash = () => el('span', 'muted', '—');
  const box = (pic, n, t, of, cls) => el('div', 'tile', el('i', 'pic', ic(pic, 44)), el('b', cls || '', String(n), of ? el('small', '', of) : null), el('span', '', t));
  const made = v.accounts.flatMap((a) => a.chars).filter((c) => c.done_at && now - time(c.done_at) < 24 * 3600000).length, can = total ? Math.round(seats * 86400 / total) : null;
  const todo = [[1, v.rule.settings, A.filter((a) => !a.done).length], ...v.more.map((m) => [m.n, m.profile, A.length - m.done])].filter(([, , n]) => n), q = T.quests.filter((x) => x.n), qn = q.reduce((n, x) => n + x.n, 0);
  $('tm-tiles').replaceChildren(...[box('watch', dur(total), '한 캐릭터를 22레벨까지'), box('medal', made, '24시간 동안 찍은 22레벨', can ? ' / ' + can : '', can && made < can / 2 ? 'warn' : ''), ...todo.map(([n, p, k]) => box('slot', total && seats ? dur(k * total / seats) : '—', n + '번 슬롯 ' + k + '개 남음 (어림) · 「' + p + '」')), box('paper', qn ? dur(q.reduce((n, x) => n + x.sec * x.n, 0) / qn) : '—', qn ? '퀘스트 하나에 · 끝낸 ' + num(qn) + '개' : '퀘스트 하나에 걸리는 시간')].filter(Boolean));
  hint($('tm-tiles').children[1], can ? '자리 ' + seats + '개가 쉬지 않으면 하루에 ' + can + '개를 찍을 수 있어요' : '');
  const name = (s) => s.from + '→' + s.to + '레벨';
  $('tm-bar').replaceChildren(...T.seg.map((s, i) => { const e = el('i', 'p' + (i + 1), total ? el('b', '', dur(s.sec)) : null); e.style.flexGrow = s.sec || 1; return hint(e, name(s) + ' ' + dur(s.sec), total ? '전체의 ' + Math.round(s.sec / total * 100) + '%' : ''); }));
  const inSeg = (s) => A.filter((a) => a.in_game && a.level >= s.from && a.level < s.to).length, most = Math.max(...T.seg.map((s) => s.sec || 0));
  table($('tm-seg'), ['구간', '걸리는 시간', '빠른 ~ 느린 캐릭터', '마을에 있는 시간', '지금', '제일 빨리 크는 곳'], T.seg.map((s, i) => { const f = huntBy(v, s.from, s.to - 1).filter((x) => x.fast && x.sec >= 3600).sort((x, y) => y.fast - x.fast)[0], g = s.got; return el('tr', '',
    key(el('td', '', el('span', 'key p' + (i + 1)), el('b', '', name(s))), i), key(el('td', '', s.sec ? meter(s.sec, most, dur(s.sec)) : dash()), s.sec), key(el('td', 'num', g ? hint(el('span', '', dur(g.lo) + ' ~ ' + dur(g.hi)), '가운데 ' + dur(g.mid), '캐릭터 ' + g.n + '개로 잼') : dash()), g ? g.mid : null),
    key(el('td', 'num', s.sec ? hint(el('span', '', dur(s.town), el('span', 'sub', ' ' + Math.round(s.town / s.sec * 100) + '%')), '상점 · 퀘스트 · 이동') : dash()), s.town), key(el('td', 'num', inSeg(s) ? inSeg(s) + '개' : dash()), inSeg(s)), key(el('td', '', f ? [el('span', 'spot', logo(f.m.zone, 26)), f.m.n, el('b', 'good', ' ×' + f.fast.toFixed(1))] : dash()), f ? f.fast : null)); }));
  cols($('tm-lv'), Array.from({ length: v.rule.rest_level - 1 }, (_, i) => { const x = T.lv[i + 1], ok = x && x[1], sec = ok ? x[0] / x[1] : 0; return { n: Math.round(sec / 60), x: (i + 1) % 5 && i ? '' : String(i + 1), t: 'Lv.' + (i + 1) + '→' + (i + 2) + (ok ? ' · 마을 ' + Math.round(x[2] / x[0] * 100) + '%' : ''), cls: i < 9 ? 'p1' : i < 14 ? 'p2' : 'p3' }; }), 'tall', '분');
  const QL = T.quests.slice().sort((x, y) => y.now - x.now || (y.sec || 0) * y.n - (x.sec || 0) * x.n), slow = Math.max(0, ...q.map((x) => x.sec)), ready = v.pcs.some((p) => p.live && p.tower_v === v.tower_v);
  table($('tm-quest'), ['퀘스트', '걸리는 시간', '끝냄', '레벨', '지금'], QL.map((x) => el('tr', '', key(el('td', '', hint(el('b', '', x.name || '퀘스트 #' + x.id), x.name || '', '퀘스트 번호 ' + x.id)), x.name || String(x.id)), key(el('td', '', x.sec != null ? meter(x.sec, slow, dur(x.sec)) : dash()), x.sec), key(el('td', 'num', x.n + x.u ? hint(el('span', '', num(x.n + x.u)), x.u ? '시작을 못 봐서 시간을 못 잰 것 ' + x.u + '번' : '') : dash()), x.n + x.u), key(el('td', 'num', x.lv ? 'Lv.' + x.lv : dash()), x.lv), key(el('td', 'num', x.now ? x.now + '개' : dash()), x.now))),
    ready ? '쌓는 중이에요. 게임을 켜고 5분쯤 지나면 나오기 시작해요.' : '타워 루아 ' + v.tower_v + '을 넣으면 퀘스트마다 걸린 시간이 쌓여요.');
}
const crowdName = (n) => (n === 0 ? '혼자' : n === 4 ? '4~5명' : n === 6 ? '6명+' : n + '명');
// 배포로 화면이 바뀌었으면 새로고침해요. 글자를 넣는 중이면 기다리고, 같은 버전으로는 한 번만 해요
const MY_UI = (document.currentScript && new URL(document.currentScript.src).searchParams.get('v')) || '';
function renew(ui) {
  if (!MY_UI || !ui || ui === MY_UI || (/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') && document.activeElement.value)) return false;
  try { if (sessionStorage.getItem('vcw-ui') === ui) return false; sessionStorage.setItem('vcw-ui', ui); } catch { return false; }
  location.reload(); return true;
}
async function load() { try { const v = await api('all'); if (renew(v.ui)) return; const first = !V; V = v; draw(); if (first) showTab(); /* 숫자가 붙어 탭 폭이 바뀌니 고른 탭을 다시 보이게 */ } catch (e) { toast(e.message, true); } }
async function getFile(url, as) { try { const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } }); if (!r.ok) throw new Error('받기 안 됨 ' + r.status); const u = URL.createObjectURL(await r.blob()), a = el('a'); a.href = u; a.download = as; a.click(); URL.revokeObjectURL(u); } catch (x) { toast(x.message, true); } }
for (const a of document.querySelectorAll('a.lua')) a.addEventListener('click', (e) => { if (token) { e.preventDefault(); getFile('/api/tower', 'vcw_tower.lua'); } });
$('tile-zip').addEventListener('click', (e) => { if (token) { e.preventDefault(); getFile('/api/mapletile.zip', 'MapleTile.zip'); } });
$('agent-zip').addEventListener('click', (e) => { if (token) { e.preventDefault(); getFile('/api/agent.zip', 'vcw-agent.zip'); } });
$('agent-retry').addEventListener('click', () => act('agent/retry', {}, '에이전트가 지금 바로 다시 해 봐요'));
$('pc-add').addEventListener('submit', (e) => { e.preventDefault(); const no = Number($('pc-no').value), s = $('pc-seats').value.trim(); if (!no) return toast('PC 번호를 넣어 주세요', true); act('pcs/save', { no, ...(s ? { seats: Number(s) } : {}) }, 'PC ' + no + '번을 넣었어요'); $('pc-no').value = ''; $('pc-seats').value = ''; });
$('log-clear').addEventListener('click', () => { if (confirm('받은 봇 로그를 모두 비울까요?')) act('logs/clear', {}, '비웠어요'); });
for (const q of ['q', 'iq']) $(q).addEventListener('input', () => V && draw());
for (const t of TABS) $('t-' + t).addEventListener('click', () => goTab(t));
document.querySelector('.tabs').addEventListener('keydown', (e) => { const i = TABS.findIndex((t) => $('t-' + t) === e.target), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (i < 0 || !d) return; e.preventDefault(); const t = TABS[(i + d + TABS.length) % TABS.length]; goTab(t); $('t-' + t).focus(); });
window.addEventListener('hashchange', showTab); showTab();
load(); setInterval(load, 10000);
