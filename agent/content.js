// Violet 화면을 읽고 누르는 쪽 + 화면 오른쪽 아래의 작은 창. 한 번에 한 가지만 하고, 기다리기는 background.js가 해요
(() => {
  const host = document.createElement('div'); host.id = 'vcw-agent';
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const ours = (e) => host === e || host.contains(e);
  const seen = (e) => !!e && !ours(e) && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const label = (e) => norm(e.innerText) || norm(e.getAttribute('aria-label')) || norm(e.title);
  const hide = (s) => norm(s).replace(/[\w.+*-]+@[\w.-]+/g, '(이메일)');
  const NAME = /^(?:(?:OK|NO|BAN\??(?: (?:DUP|OLD))?|\d{2}) )?(?:\d+-\d{3}(?: T-\d+)?|T-\d+)$/, LAUNCH = /^(실행|시작|켜기|launch|start|play|run)$/i;
  const BUSY = /^(종료|중지|정지|끄기|닫기|실행 ?중|시작 ?중|켜는 ?중|대기 ?중|stop|close|terminate|kill|running|launching|starting|queued)/i;
  const IP = /\b\d{1,3}(?:\.\d{1,3}){3}:\d{2,5}\b/g;

  /* ---------- 누르기 ---------- */
  function press(e) {
    e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: window };
    const p = { ...at, pointerId: 1, isPrimary: true, pointerType: 'mouse' };
    for (const t of ['pointerover', 'pointermove']) e.dispatchEvent(new PointerEvent(t, p));
    e.dispatchEvent(new PointerEvent('pointerdown', { ...p, buttons: 1 })); e.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1, detail: 1 })); if (e.focus) e.focus({ preventScroll: true });
    e.dispatchEvent(new PointerEvent('pointerup', p)); e.dispatchEvent(new MouseEvent('mouseup', { ...at, detail: 1 })); if (e.isConnected) e.click();
  }

  /* ---------- 계정 카드: 이름이 똑같은 글자를 찾고, 「실행」 버튼 하나와 이름 하나만 들어 있는 가장 작은 칸. 프록시가 그 칸 밖(아랫줄)에 있으면 다른 계정이 안 들어오는 데까지만 넓혀요 ---------- */
  function* texts(root) { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (w.nextNode()) if (!ours(w.currentNode.parentElement)) yield w.currentNode; }
  // 칸 안의 프록시. 옆 글자와 붙어서 틀리게 읽지 않게(「형1」 + 「10.0…」) 글자를 칸마다 따로 읽고, 주소와 포트가 다른 칸에 나뉘어 있을 때만 통째로 읽어요
  function ips(box) {
    const own = [...new Set([...texts(box)].map((x) => x.parentElement))].filter(seen).flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').match(IP) || []);
    return [...new Set(own.length ? own : box.innerText.match(IP) || [])];
  }
  // 정지된 계정은 카드에 「영구 정지 · 1월 1일」이 나와요 (영어 화면은 Banned · Permanent ban). 글자 하나하나를 보고, 정지라고 적힌 칸의 글만 가져와요
  // 일시 정지(「일시 정지 · 해제 예정: 2027-01-02 23:04:00 UTC」)도 같이 읽어요. 밴인지 아닌지는 서버가 글을 보고 정해요 (1.1.3부터)
  const BANNED = /(영구|일시) ?정지|permanent(ly)? ban|\bbanned\b|temporar(y|ily)|\bsuspended\b/i;
  function marks() {
    const out = new Map();
    for (const t of texts(document.body)) {
      const name = norm(t.data); if (!NAME.test(name) || out.has(name) || !seen(t.parentElement)) continue;
      const c = cardAt(t, name), row = c.box || t.parentElement.closest('tr,[role=row]'); if (!row || new Set([...texts(row)].map((y) => norm(y.data)).filter((y) => NAME.test(y))).size !== 1) continue;
      const hit = [...texts(row)].find((y) => BANNED.test(y.data) && seen(y.parentElement)) || [...texts(row)].find((y) => seen(y.parentElement) && y.parentElement !== row && BANNED.test(norm(y.parentElement.innerText)));
      out.set(name, hit ? hide(hit.parentElement.innerText).slice(0, 60) : '');
    }
    const n = document.body.innerText.match(/프로필\s*([\d,]+)\s*개|([\d,]+)\s*profiles?\b/i);
    return { list: [...out], total: n ? Number((n[1] || n[2]).replace(/,/g, '')) : null, search: !!finder(), eye: (document.visibilityState === 'visible' ? '보이는' : '안 보이는') + ' 화면, 「실행」 ' + [...document.querySelectorAll('button,a,[role=button]')].filter((b) => seen(b) && LAUNCH.test(label(b))).length + '개' };
  }
  function card(name) {
    let why = null;
    for (const t of texts(document.body)) { if (norm(t.data) !== name || !seen(t.parentElement)) continue; const c = cardAt(t, name); if (c.box) return c; why = c.why || why; }
    return { why };
  }
  function cardAt(t, name) {
    for (let e = t.parentElement, i = 0; e && e !== document.body && i < 12; e = e.parentElement, i++) {
      const b = [...e.querySelectorAll('button,a,[role=button]')].filter(seen), go = b.filter((x) => LAUNCH.test(label(x))), on = b.filter((x) => BUSY.test(label(x))); if (!go.length && !on.length) continue;
      const names = (x) => new Set([...texts(x)].map((y) => norm(y.data)).filter((y) => NAME.test(y))).size;
      if (names(e) !== 1 || go.length > 1) return { why: name + ' 옆의 「실행」이 어느 것인지 확실하지 않아서 안 눌렀어요' };
      let box = e; for (let u = e, k = 0; !ips(box).length && k < 4; k++) { u = u.parentElement; if (!u || u === document.body || names(u) !== 1 || [...u.querySelectorAll('button,a,[role=button]')].filter((x) => seen(x) && (LAUNCH.test(label(x)) || BUSY.test(label(x)))).length !== 1) break; if (ips(u).length) box = u; }
      return { box, go: go[0] || null, proxies: ips(box) };
    }
    return {};
  }

  /* ---------- PC 고르기를 배우고 따라 하기 ---------- */
  const CLICK = 'button,a,li,label,summary,[role=button],[role=option],[role=menuitem],[role=menuitemradio],[role=combobox],[role=tab],[role=link],[role=radio],[role=row],[role=treeitem]';
  const pathOf = (e) => { const out = []; for (; e && e !== document.body; e = e.parentElement) out.unshift(e.tagName.toLowerCase() + ':nth-of-type(' + ([...e.parentElement.children].filter((x) => x.tagName === e.tagName).indexOf(e) + 1) + ')'); return 'body>' + out.join('>'); };
  const describe = (e) => ({ tag: e.tagName.toLowerCase(), role: e.getAttribute('role') || '', text: label(e).slice(0, 80), path: pathOf(e) });
  const byPath = (s) => { const e = s.path && document.querySelector(s.path); return e && seen(e) && e.tagName.toLowerCase() === s.tag ? e : null; };
  function findStep(s, last) {
    const same = s.text ? [...document.querySelectorAll(s.tag)].filter((e) => (e.getAttribute('role') || '') === s.role && seen(e) && label(e).slice(0, 80) === s.text) : [];
    return same.find((e) => s.path && pathOf(e) === s.path) || same.at(-1) || (last ? null : byPath(s));   // 마지막(고르는 것)은 글자가 꼭 같아야 해요
  }
  let teach = null;   // { pc, start, steps }
  document.addEventListener('pointerdown', (ev) => {
    if (!teach || !ev.isTrusted || ev.button || ev.composedPath().includes(host)) return;
    let e = ev.target.closest(CLICK) || (getComputedStyle(ev.target).cursor === 'pointer' ? ev.target : null); if (!e) return;
    teach.steps.push(describe(e)); chrome.storage.local.set({ teach }); draw();
  }, true);
  async function learned() {
    const { pcs = {} } = await chrome.storage.local.get('pcs'), url = location.href, moved = url !== teach.start, steps = moved ? [] : teach.steps;
    if (!moved && !steps.length) return note('PC ' + teach.pc + '가 이미 골라져 있어도, 한 번 더 골라 주세요');
    const same = Object.entries(pcs).filter(([no, w]) => Number(no) !== teach.pc && w.url === url && !w.steps.length); if (moved && same.length) return note('PC ' + same[0][0] + '와 주소가 같아요. 이 화면에서 바로 PC를 바꾸는 순서로 다시 해 주세요');
    const first = steps[0] && byPath(steps[0]); pcs[teach.pc] = { url, steps, shown: steps.length ? (first ? label(first) : '') : null };
    note('PC ' + teach.pc + ' 배웠어요. 「시험」을 눌러 보세요'); teach = null; await chrome.storage.local.set({ pcs, teach: null });
  }

  /* ---------- background.js가 시키는 일 ---------- */
  let scroller = null;
  // Violet의 계정 찾기 칸. 안내 글이 「이름, 이메일, 캐릭터」뿐이에요 (2027-01-02 형 화면). 로그인 화면의 이메일 칸은 아니어야 해요
  const finder = () => { const l = [...document.querySelectorAll('input')].filter((e) => seen(e) && !/^(email|password|checkbox|radio)$/.test(e.type)), says = (e) => e.placeholder + ' ' + (e.getAttribute('aria-label') || ''); return l.find((e) => e.type === 'search' || /검색|찾기|search|find|filter/i.test(says(e))) || l.find((e) => /이름.*(이메일|캐릭터)|name.*(e-?mail|character)/i.test(says(e))); };
  const OPS = {
    where: () => ({ url: location.href, ready: document.readyState === 'complete' }),
    step: (m) => { const e = findStep(m.step, m.last); if (!e) return { ok: false }; press(e); return { ok: true }; },
    shown: (m) => { const e = byPath(m.step); return { text: e ? label(e) : null }; },
    card: (m) => { const c = card(m.name); return c.box ? { found: true, launch: !!c.go, proxies: c.proxies } : { found: false, why: c.why, names: [...texts(document.body)].filter((x) => NAME.test(norm(x.data))).length, search: !!finder() }; },
    mark: (m) => { const c = card(m.name); if (c.box) { c.box.scrollIntoView({ block: 'center' }); const o = c.box.style.outline; c.box.style.outline = '3px solid #a855f7'; setTimeout(() => { c.box.style.outline = o; }, 6000); } return {}; },
    marks: () => marks(),
    press: (m) => {
      const c = card(m.name); if (!c.go) return { why: c.why || m.name + ' 카드가 없어졌어요' };
      if (!m.proxy || !c.proxies.length) return { why: '카드에 프록시가 안 보여서 안 눌렀어요 (' + m.name + ')' };
      if (c.proxies.length !== 1 || c.proxies[0] !== m.proxy) return { why: '프록시가 달라서 안 눌렀어요 (Violet ' + c.proxies.join(', ') + ' · VCW ' + m.proxy + ')' };
      if (c.go.disabled || c.go.getAttribute('aria-disabled') === 'true') {   // 왜 안 눌리는지 알 수 있게: 이 화면의 「실행」 중 몇 개가 꺼져 있는지와 버튼에 적힌 설명 (1.1.4)
        const off = (b) => b.disabled || b.getAttribute('aria-disabled') === 'true', all = [...document.querySelectorAll('button,a,[role=button]')].filter((b) => seen(b) && LAUNCH.test(label(b))), tip = hide(c.go.title || (c.go.closest('[title]') || {}).title || c.go.getAttribute('data-tooltip') || '').slice(0, 60);
        return { why: '「실행」이 눌리지 않는 상태예요 (' + m.name + ') · 이 화면의 「실행」 ' + all.length + '개 중 ' + all.filter(off).length + '개가 안 눌려요' + (tip ? ' · ' + tip : '') };
      }
      press(c.go); return { ok: true };
    },
    dialog: () => { const d = [...document.querySelectorAll('[role=dialog],[role=alertdialog],dialog[open]')].find(seen); return { text: d ? hide(d.innerText).slice(0, 120) : null }; },
    search: (m) => {
      const i = finder(); if (!i) return { ok: false }; i.focus({ preventScroll: true });
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, m.text); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return { ok: true };
    },
    scroll: (m) => {
      if (m.first || !scroller || !scroller.isConnected) { scroller = [document.scrollingElement, ...document.querySelectorAll('main,div,section,ul')].filter((e) => e && !ours(e) && e.scrollHeight > e.clientHeight + 50 && (e === document.scrollingElement || /auto|scroll/.test(getComputedStyle(e).overflowY))).sort((a, b) => b.scrollHeight - a.scrollHeight)[0] || document.scrollingElement; scroller.scrollTop = 0; (scroller === document.scrollingElement ? document : scroller).dispatchEvent(new Event('scroll')); return { end: false }; }
      const was = scroller.scrollTop; scroller.scrollTop += scroller.clientHeight * 0.8; (scroller === document.scrollingElement ? document : scroller).dispatchEvent(new Event('scroll'));   /* 가려진 창에서는 크롬이 스크롤 신호를 안 보내요 */ return { end: scroller.scrollTop <= was };
    },
  };
  chrome.runtime.onMessage.addListener((m, _from, reply) => { if (OPS[m.op]) reply(OPS[m.op](m)); });

  /* ---------- 화면 구조 (안 될 때 형이 복사해서 보내 줘요): 글자는 짧게, 이메일은 가리고, 입력한 값은 안 넣어요 ---------- */
  function outline() {
    const out = ['VCW 에이전트 ' + chrome.runtime.getManifest().version + ' · ' + location.pathname.replace(/[\w-]{16,}/g, '(번호)')];
    (function walk(e, d) {
      if (out.length > 500 || !seen(e)) return; const own = hide([...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(' ')).slice(0, 40), a = ['role', 'aria-label', 'aria-haspopup', 'placeholder', 'type'].map((k) => e.getAttribute(k) && k + '=' + hide(e.getAttribute(k)).slice(0, 40)).filter(Boolean).join(' ');
      const keep = own || a || /^(BUTTON|A|INPUT|TABLE|TR|LI|MAIN|NAV)$/.test(e.tagName); if (keep) out.push(' '.repeat(Math.min(d, 20)) + e.tagName.toLowerCase() + (a ? ' [' + a + ']' : '') + (own ? ' ' + own : ''));
      if (e.tagName !== 'svg') for (const c of e.children) walk(c, keep ? d + 1 : d);
    })(document.body, 0);
    return out.join('\n');
  }

  /* ---------- 작은 창 ---------- */
  const root = host.attachShadow({ mode: 'open' }), css = document.createElement('style'), box = document.createElement('div'); let open = sessionStorage.getItem('vcw-agent') === '1', pick = null, msg = '', S = {};
  const show = (x) => { open = x; sessionStorage.setItem('vcw-agent', x ? '1' : ''); draw(); };   // 화면이 바뀌어도 펼친 채로
  css.textContent = ':host{all:initial}*{box-sizing:border-box;font:13px/1.45 system-ui,sans-serif}.w{position:fixed;right:12px;bottom:12px;z-index:2147483647;max-width:calc(100vw - 24px);background:#17171c;color:#eee;border:1px solid #3b3b46;border-radius:12px;box-shadow:0 6px 24px #0008}.p{width:300px;padding:12px;display:grid;gap:8px}.r{display:flex;gap:6px;flex-wrap:wrap;align-items:center}b{font-weight:600}button{background:#26262e;color:#eee;border:1px solid #444;border-radius:8px;padding:4px 9px;cursor:pointer}button:focus-visible{outline:2px solid #a855f7}.on{background:#7c3aed;border-color:#7c3aed}.ok{border-color:#22c55e}.sub{color:#a5a5b2;font-size:12px}.bad{color:#fca5a5}.pill{border:0;border-radius:12px;padding:7px 12px}';
  root.append(css, box);
  const h = (t, c, ...k) => { const e = document.createElement(t); if (c) e.className = c; e.append(...k.filter((x) => x != null)); return e; };
  const b = (t, f, c) => { const e = h('button', c, t); e.type = 'button'; e.addEventListener('click', f); return e; };
  function note(t) { msg = t; draw(); }
  function draw() {
    const { on, nolook, looked, status, pcs = {}, list = [], trouble, latest } = S, nums = list.map((p) => p.no), focus = root.activeElement && root.activeElement.textContent; box.className = 'w';
    if (!open && !teach) return box.replaceChildren(b('VCW 에이전트 · ' + (trouble ? '확인 필요' : on ? '켜짐' : nolook ? '꺼짐' : '정지 확인만'), () => show(true), 'pill'));
    const p = h('div', 'p', h('div', 'r', h('b', '', 'VCW 에이전트'), h('span', 'sub', 'v' + chrome.runtime.getManifest().version), b('접기', () => show(false))));
    if (teach) p.append(h('div', '', 'Violet에서 ', h('b', '', 'PC ' + teach.pc), '를 골라 주세요. 그 PC의 계정 목록이 보이면 「다 골랐어요」를 눌러요. (누른 것 ' + teach.steps.length + '번)'), h('div', 'r', b('다 골랐어요', learned, 'on'), b('그만', () => { teach = null; chrome.storage.local.set({ teach: null }); note(''); })));
    else {
      p.append(h('div', 'r', b(on ? '자동 켜기 켜짐' : '자동 켜기 꺼짐', async () => { await chrome.storage.local.set({ on: !on }); chrome.runtime.sendMessage({ cmd: 'now' }); }, on ? 'on' : ''), b(nolook ? '정지 확인 꺼짐' : '정지 확인 켜짐', async () => { await chrome.storage.local.set({ nolook: !nolook }); chrome.runtime.sendMessage({ cmd: 'now' }); }, nolook ? '' : 'on')), h('div', 'sub', status ? status.text : 'VCW에 물어보는 중'));
      if (looked) p.append(h('div', looked.why ? 'bad' : 'sub', '정지 확인 · ' + new Date(looked.at).toTimeString().slice(0, 5) + ' · ' + (looked.why || looked.n + '개 중 정지 ' + looked.bans + '개')));
      if (trouble) p.append(h('div', 'bad', 'PC ' + trouble.pc + ' · ' + trouble.why));
      if (on) p.append(h('div', 'r', b('지금 다시 해 보기', async () => { note('다시 해 보는 중'); await chrome.runtime.sendMessage({ cmd: 'retry' }); note(''); })));
      if (latest && latest !== chrome.runtime.getManifest().version) p.append(h('div', 'bad', '새 버전 ' + latest + '이 있어요. VCW에서 다시 받아 주세요'));
      p.append(h('div', '', 'PC 고르는 방법'), h('div', 'r', ...nums.map((n) => b('PC ' + n + (pcs[n] ? ' ✓' : ''), () => { pick = pick === n ? null : n; msg = ''; draw(); }, pick === n ? 'on' : pcs[n] ? 'ok' : ''))));
      if (pick) p.append(h('div', 'r', b('가르치기', () => { teach = { pc: pick, start: location.href, steps: [] }; msg = ''; chrome.storage.local.set({ teach }); draw(); }), b('시험', async () => { note('PC ' + pick + ' 시험 중 (누르지는 않아요)'); const r = await chrome.runtime.sendMessage({ cmd: 'test', pc: pick }); note('PC ' + pick + ': ' + ((r && r.why) || '답이 없어요')); }), pcs[pick] ? b('잊기', async () => { delete pcs[pick]; await chrome.storage.local.set({ pcs }); }) : null));
      p.append(h('div', 'r', b('화면 구조 복사', async () => { try { await navigator.clipboard.writeText(outline()); note('복사했어요. 채팅에 붙여 넣어 주세요'); } catch { note('복사가 막혔어요'); } })));
    }
    if (msg) p.append(h('div', 'sub', msg)); box.replaceChildren(p); if (focus) { const f = [...box.querySelectorAll('button')].find((x) => x.textContent === focus); if (f) f.focus(); }
  }
  const KEYS = ['on', 'nolook', 'looked', 'status', 'pcs', 'list', 'trouble', 'latest', 'teach'], read = async () => { S = await chrome.storage.local.get(KEYS); teach = S.teach || null; draw(); };
  chrome.storage.onChanged.addListener((_c, area) => { if (area === 'local') read(); });
  document.documentElement.append(host); read();
})();
