// KPQ 탭 (형 2026-12-26 "KPQ 했는지 안 했는지 표기하고, 했으면 빼고, 안 한 애들끼리 묶어서 내가 시키면 하게. 자동은 현재 하던 대로"):
// 21~30레벨에서 KPQ 퀘스트를 안 끝낸 캐릭터만 보여요. 모이고 도는 방법은 hyeong AIO의 자동 파티 그대로고, 여기서는 누구를 보낼지만 정해요
(() => {
  const AUTO = [['on', '자동 켬', '21~30레벨 캐릭터가 알아서 네 명씩 모여서 가요. 게임마다 KPQ를 안 켜도 돼요'], ['off', '자동 끔', '여기서 시킨 네 명만 가요'], ['aio', '게임마다 설정대로', '게임 안 hyeong AIO의 KPQ 스위치를 켠 캐릭터만 알아서 모여요']];
  const ver = (x) => String(x || '0').split('.').map(Number).reduce((a, n) => a * 1000 + (n || 0), 0), did = (c) => !!(c.goal && c.goal.kpq === 'O'), inLv = (c) => c.level >= S.KPQ_LV[0] && c.level <= S.KPQ_LV[1];
  const K = (v) => v.raw.kpq || { auto: 'aio', ch: 5, teams: [] }, teamOf = (v, c) => K(v).teams.find((t) => t.cars.includes(c.name)), old = (v, c) => ver(c.worker_v) < ver(K(v).v);
  const mark = (c) => (did(c) ? el('span', 'good', '끝냄') : !c.goal || !c.goal.kpq ? el('span', 'muted', '모름') : el('span', c.goal.kpq === '-' ? '' : 'muted', c.goal.kpq === '-' ? '하는 중' : '안 함'));
  // 지금 보낼 수 있으면 null, 아니면 [글, 색] (서버의 kpqWhy와 같은 규칙)
  function why(v, c) {
    if (teamOf(v, c)) return ['팀에 있음', 'good'];
    if (!botFresh(c, v.now) || c.lost_at || c.stage !== 'field' || !c.char || c.off || c.kill) { const [t, k] = botPlace(v, c); return [t, k === 'good' ? 'muted' : k]; }
    if (old(v, c)) return ['옛 루아 파일', 'warn'];
    if (['paused', 'off', 'errors'].includes(c.doing)) return [doesOf(c), 'warn'];
    return null;
  }
  const says = (v, c) => { const L = liveOf(v, c); return L ? L.kpq || statusOf(v, c) : ''; };
  // 안 끝낸 캐릭터를 레벨이 높은 순서로 네 명씩 (30을 넘기면 못 하니까). 모자란 자리는 끝낸 캐릭터가 도와요. 월드가 다르면 따로
  function groups(v, list) {
    const by = new Map(); list.forEach((c) => { const w = c.world ?? ''; if (!by.has(w)) by.set(w, []); by.get(w).push(c); });
    return [...by].flatMap(([w, cs]) => {
      cs.sort((a, b) => b.level - a.level || cmp(nm(a), nm(b))); const out = []; for (let i = 0; i < cs.length; i += 4) out.push({ cs: cs.slice(i, i + 4), help: 0, lack: 0 });
      const last = out[out.length - 1], need = 4 - last.cs.length, free = v.cars.filter((c) => did(c) && inLv(c) && !why(v, c) && (w === '' || c.world == null || c.world === w)).length;
      last.help = Math.min(need, free); last.lack = need - last.help; return out;
    });
  }
  const send = (cs) => act('kpq/send', { names: cs.map((c) => c.name) }, (j) => 'KPQ로 보냈어요' + (j.help.length ? ' (도우미 ' + j.help.map(cn).join(', ') + ')' : '') + '. 15초 안에 움직여요');
  const people = (cs) => cs.flatMap((c, i) => [i ? ', ' : '', link(c), el('small', 'muted', ' ' + c.level)]);
  ui.kpick = new Set();

  function drawTeams(v) {
    const ts = K(v).teams; $('kpq-teams').hidden = !ts.length;
    $('kpq-teams').replaceChildren(...ts.map((t, i) => {
      const cs = t.cars.map((n) => v.carBy.get(n)).filter(Boolean), at = cs.filter((c) => working(v, c) && c.doing === 'kpq_runner').length, young = v.now - new Date(t.at).getTime() < 45000;
      const card = el('div', 'card'), h = el('div', 'head'), st = at === 4 ? ['KPQ 하는 중', COL.RUN] : young ? ['보내는 중', GREY] : at ? [at + '명이 KPQ로 감', ORANGE] : ['기다리는 중', ORANGE];
      h.append(row(el('h2', '', '팀 ' + (i + 1)), tag(...st), el('span', 'sub', t.ch + '번 채널 · ' + when(t.at) + '에 보냄')), row(
        btn('다시 모으기', '', () => act('kpq/again', { id: t.id }, '같은 네 명을 다시 모아요. 판 안이면 마치고 나와서 모여요')), btn('그만', 'danger', () => { if (confirm('팀 ' + (i + 1) + '을 그만둘까요?\n' + cs.map(nm).join(', ') + '\nKPQ 안이면 파티를 나와서 사냥으로 돌아가요.')) act('kpq/stop', { id: t.id }, '그만뒀어요'); })));
      card.append(h, ...cs.map((c) => {
        const r = el('div', 'kpqm'), [pt, pk, pw] = botPlace(v, c), here = working(v, c), s = el('span', here ? '' : pk, here ? says(v, c) || pt : pt); if (pw) s.title = pw;
        const m = mark(c); if (did(c) && t.help.includes(c.name)) m.textContent = '도우미'; r.append(link(c), el('span', 'sub', c.level + '레벨'), m, s); return r;
      }));
      return card;
    }));
  }
  function drawGroups(v, ready) {
    const gs = groups(v, ready), full = gs.filter((g) => !g.lack), box = $('kpq-groups');
    $('kpq-all').hidden = full.length < 2; $('kpq-all').textContent = full.length + '팀 모두 보내기'; $('kpq-all').onclick = async () => { if (!confirm(full.length + '팀을 모두 KPQ로 보낼까요?')) return; for (const g of full) if (!await send(g.cs)) break; };
    box.replaceChildren(...(gs.length ? gs.map((g) => {
      const r = el('div', 'todo'), mid = el('div'), x = el('div', 'kpqn'); x.append(...people(g.cs)); mid.append(x);
      if (g.help && !g.lack) mid.append(el('p', 'sub', '모자란 ' + g.help + '명은 끝낸 캐릭터가 도와요'));
      if (g.lack) mid.append(el('p', 'sub', g.lack + '명이 모자라요. 안 끝낸 캐릭터나 도와줄 끝낸 캐릭터(21~30레벨)가 더 켜지면 보낼 수 있어요'));
      const b = btn('KPQ 보내기', g.lack ? '' : 'primary', () => send(g.cs)); b.disabled = g.lack > 0; r.append(tag(g.cs.length + '명', g.lack ? GREY : COL.RUN), mid, b); return r;
    }) : [el('p', 'sub', '지금 보낼 수 있는 캐릭터가 없어요. 안 끝낸 캐릭터가 게임에 들어오면 여기에 네 명씩 묶여서 나와요')]));
  }
  function drawPick(v, ready) {
    const ok = new Set(ready.map((c) => c.name)); [...ui.kpick].forEach((n) => { if (!ok.has(n)) ui.kpick.delete(n); });
    const cs = [...ui.kpick].map((n) => v.carBy.get(n)), n = cs.length, bar = $('kpq-pick'); bar.hidden = !n; if (!n) return;
    const go = btn('고른 ' + n + '명 KPQ 보내기', 'primary', async () => { if (await send(cs)) { ui.kpick.clear(); drawKpq(V.view()); } }); go.disabled = n > 4;
    bar.replaceChildren(el('span', n > 4 ? 'warn' : 'sub', n > 4 ? '네 명까지만 고를 수 있어요' : n < 4 ? '모자란 ' + (4 - n) + '명은 끝낸 캐릭터가 도와요' : ''), go, btn('고른 것 풀기', '', () => { ui.kpick.clear(); drawKpq(V.view()); }));
  }
  window.drawKpq = (v) => {
    const k = K(v), alive = v.cars.filter((c) => c.state !== 'OUT'), list = alive.filter((c) => inLv(c) && !did(c)), ready = list.filter((c) => !why(v, c));
    $('kpq-auto').replaceChildren(...AUTO.map(([a, t, tip]) => { const b = chip(t, null, () => { if (a !== k.auto && (a !== 'off' || confirm('KPQ 자동을 끌까요?\n알아서 모인 캐릭터는 KPQ 안이어도 나와서 사냥으로 돌아가요. 여기서 묶어 보낸 팀은 그대로 해요.'))) act('kpq/set', { auto: a }, t); }, a === k.auto); b.title = tip; return b; }));
    $('kpq-auto-tip').textContent = AUTO.find((x) => x[0] === k.auto)[2] + '.' + (k.auto === 'off' ? '' : ' 묶어서 보낸 팀은 자동이 안 데려가요.'); if (document.activeElement !== $('kpq-ch')) $('kpq-ch').value = String(k.ch);
    const n = (t, x, color, title, f) => { const b = el('button', 'kchip', t); b.type = 'button'; b.style.setProperty('--k', color); b.title = title; b.append(el('b', '', String(x))); if (f) b.addEventListener('click', f); return b; }, see = (f) => () => { ui.filter = f; go('racer/car'); };
    const late = alive.filter(CF.kpqlate[1]), low = alive.filter((c) => (c.level || 0) < S.KPQ_LV[0] && !did(c));
    $('kpq-count').replaceChildren(n('안 끝냄', list.length, ORANGE, '21~30레벨인데 KPQ 퀘스트를 아직 안 끝낸 캐릭터'), n('지금 갈 수 있음', ready.length, COL.RUN, '게임에 들어와 있고 팀에 없는 캐릭터'), n('끝냄', alive.filter(did).length, COL.FINISH, 'KPQ 퀘스트를 끝내서 이 탭에서 빠진 캐릭터. 누르면 RACER 탭에서 보여요', see('kpqdid')),
      n('21레벨 전', low.length, COL.NEW, '21레벨이 되면 이 탭에 나와요'), ...(late.length ? [n('30레벨 넘김', late.length, GREY, 'KPQ를 못 하고 30레벨을 넘긴 캐릭터. 누르면 RACER 탭에서 보여요', see('kpqlate'))] : []));
    drawTeams(v); drawGroups(v, ready); drawPick(v, ready);
    const turn = (c) => { const r = c.track && v.runningNow.get(c.track.name); return r && r.car === c.name ? (r.over ? -1 : r.end) : null; };
    grid($('kpq-list'), { id: 'kpq', key: (c) => c.name, rows: list, sort: ['go', 1], empty: '21~30레벨에서 KPQ를 안 끝낸 캐릭터가 없어요', cols: [
      { k: 'pick', t: '', c: 'ck', cell: (c) => { if (why(v, c)) return ''; const b = el('input'); b.type = 'checkbox'; b.checked = ui.kpick.has(c.name); b.setAttribute('aria-label', nm(c) + ' 고르기'); b.addEventListener('change', () => { if (b.checked) ui.kpick.add(c.name); else ui.kpick.delete(c.name); drawPick(V.view(), ready); }); return b; } },
      { k: 'name', t: '캐릭터', get: (c) => nm(c), cell: (c) => link(c) }, { k: 'lv', t: '레벨', get: (c) => c.level, n: 1, d: -1, hint: '30을 넘기면 KPQ를 못 해요' }, { k: 'did', t: 'KPQ', get: (c) => (c.goal && c.goal.kpq === '-' ? 0 : 1), cell: mark, hint: '끝내면 이 탭에서 빠져요' },
      { k: 'go', t: '보낼 수 있나', get: (c) => { const w = why(v, c); return !w ? 0 : w[0] === '팀에 있음' ? 1 : 2; }, cell: (c) => { const w = why(v, c), t = teamOf(v, c); return w ? el('span', w[1], t ? '팀 ' + (K(v).teams.indexOf(t) + 1) : w[0]) : el('span', 'good', '갈 수 있음'); } },
      { k: 'does', t: '지금 하는 일', get: (c) => says(v, c) || null, cell: (c) => says(v, c), c: 'wrap', hint: '게임 화면의 hyeong AIO 상태 그대로 (15초마다)' },
      { k: 'end', t: '차례 끝', get: turn, cell: (c) => { const x = turn(c); return x == null ? '' : x < 0 ? 'KPQ까지' : '~' + hhmm(x); }, n: 1, hint: '이 시각에 다음 캐릭터로 바뀌어요. 여기서 묶어 보낸 네 명은 KPQ 퀘스트를 마칠 때까지, 알아서 모인 KPQ는 길어도 30분까지 기다려요' }] });
    const ev = (v.raw.events || []).filter((e) => e.kind === 'kpq').slice(0, 20); $('kpq-log-card').hidden = !ev.length;
    $('kpq-log').replaceChildren(...ev.map((e) => { const d = el('div', 'ev'); d.append(el('span', 'sub', when(e.at)), el('span', 'evk', 'KPQ'), el('span', '', e.text)); return d; }));
  };
  $('kpq-ch').replaceChildren(...[3, 4, 5, 6, 7, 8, 9].map((c) => new Option(c + '번', c))); $('kpq-ch').addEventListener('change', (e) => { const ch = Number(e.target.value); e.target.blur(); act('kpq/set', { ch }, '이제 보내는 팀은 ' + ch + '번 채널에 모여요'); });
})();
