// 새 VCW의 규칙 시험: 프록시 붙이기 · 자리 넣기 · 켜기 · 22×3 + 마을 20분 → 완료 · 밴 의심 → 프록시 격리
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-'));
const V = require('../server.js'), MIN = 60000, T0 = Date.parse('2027-01-01T00:00:00Z');
const TOWN = 10001000, FIELD = 10001010;   // 헤네시스 · 사냥터

// 가짜 Violet: 켜진 게임마다 루아가 돌아요. 켜기는 그 일을 받은 게임이 있는 PC에서만 돼요. 형이 켜는 것은 W.open
function world(n, px) {
  const W = { t: T0, profiles: [], proxies: [], at: {}, sess: {}, results: {}, login: () => true, dead: new Set(), broken: new Set(), sticky: new Set(), unseen: new Set(), launches: 0, fulls: 0, max: {}, settings: [{ id: 7, name: '형1' }, { id: 8, name: '다른 것' }] };
  for (let i = 1; i <= n; i++) W.profiles.push({ id: i, name: 'a' + i + '***', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' });
  for (let i = 1; i <= px; i++) W.proxies.push({ id: 50 + i, ip: '10.0.' + (i >> 8) + '.' + (i & 255), port: 9000, managed: false });
  const prof = W.prof = (id) => W.profiles.find((p) => p.id === id);
  W.on = (pc) => W.profiles.filter((p) => p.running && W.at[p.id] === pc).map((p) => p.id);
  W.open = (id, pc) => { prof(id).running = true; W.at[id] = pc; };
  W.close = (id) => { prof(id).running = false; delete W.at[id]; };
  const send = (id, full) => {
    const live = W.profiles.filter((p) => p.running), shown = new Set(live.filter((p) => !W.unseen.has(p.id)).slice(0, W.blink ? 2 : V.RULE.cap).map((p) => p.id));   // Violet 목록은 cap개에서 잘려요
    const b = { me: id, uid: '1', v: W.v || '0.7.0', results: W.results[id] || [] }; if (W.boots) { const f = W.boots[W.at[id]] + (id % 7) * 5; b.mt = [Math.floor(f / 1e6), f % 1e6, 100]; }   // boots: 그 컴퓨터가 켜진 때 (실제로 떠 있는 PC 기준)
    if (W.self) b.self = { in_game: W.login(id), ...(W.sess[id] || { level: 1, map: FIELD, char: 'c' + id }) }; W.results[id] = [];
    if (full) { W.fulls++; Object.assign(b, { listed: true, ...(W.marks ? { fields: ['ban_status:string'] } : {}), profiles: W.profiles.map((p) => ({ ...p, running: shown.has(p.id), ...(W.marks && W.marks[p.id] ? { marks: W.marks[p.id] } : {}) })), proxies: W.proxies, settings: W.settings, sessions: W.profiles.filter((p) => shown.has(p.id)).map((p) => ({ profile_id: p.id, in_game: W.login(p.id), ...(W.sess[p.id] || { level: 1, map: FIELD, char: 'c' + p.id }) })) }); }
    const r = V.tick(b, W.t), pc = W.at[id];
    for (const op of r.ops) {
      const p = prof(op.profile_id); let ok = true;
      if (op.op === 'set' && W.refuse && W.refuse.has(p.id)) ok = false; else if (op.op === 'set') { if (op.proxy_id) p.proxy_id = op.proxy_id; if (op.pname) p.name = op.pname; if (op.settings_id) p.settings_profile_id = op.settings_id; if (op.relaunch != null) p.relaunch = op.relaunch; }
      else if (op.op === 'launch' && W.slow) { const q = W.queue = W.queue || []; if (q.some((x) => x.id === p.id)) { ok = false; W.busy = (W.busy || 0) + 1; } else { q.push({ id: p.id, pc }); W.most = Math.max(W.most || 0, q.length); } }
      else if (op.op === 'launch') { ok = !p.running; if (ok) { W.launches++; if (!W.broken.has(p.id)) W.open(p.id, pc); assert.ok(op.label.startsWith(pc + '-') || op.label.endsWith(' 확인'), '그 PC에 앉은 계정만 켜요: ' + op.label + ' / PC ' + pc); } }
      else if (op.op === 'terminate') { ok = p.running; if (ok && !W.sticky.delete(p.id)) W.close(p.id); } else if (op.op === 'norelaunch') p.relaunch = false; else if (op.op === 'delete') { assert.ok(p.name.startsWith('BAN') && !p.running); ok = !(W.refuse && W.refuse.has(p.id)); if (ok) W.profiles.splice(W.profiles.indexOf(p), 1); } else ok = false;
      (W.results[id] = W.results[id] || []).push({ op: op.op, key: op.key, profile_id: op.profile_id, ok, error: ok ? null : op.op === 'launch' && !W.slow ? 'running' : 'busy' });
    }
    const used = W.profiles.filter((p) => p.running && p.proxy_id).map((p) => p.proxy_id); assert.strictEqual(new Set(used).size, used.length, '한 프록시는 한 게임만');
    return r;
  };
  W.beat = (id) => { const r = send(id, false); return r.full ? send(id, true) : r; };
  W.tick = (dt = 10000) => {
    W.t += dt;
    for (const p of W.profiles.filter((x) => x.running)) if (p.running && !W.dead.has(p.id)) W.beat(p.id);
    for (const pc of new Set(Object.values(W.at))) W.max[pc] = Math.max(W.max[pc] || 0, W.on(pc).length);
  };
  W.run = (min) => { for (let i = 0; i < min * 6; i++) W.tick(); };
  W.acc = (id) => V.view(W.t).accounts.find((a) => a.id === id);
  W.pc = (no) => V.view(W.t).pcs.find((p) => p.no === no);
  W.seat = (id, pc) => { W.open(id, pc); W.tick(); V.ACTIONS['accounts/pc']({ id, pc }, W.t); };   // 형이 켜고 PC를 정해 줘요
  return W;
}
const pcSave = (b, t = T0) => V.ACTIONS['pcs/save'](b, t);
const HELP = 99;   // 다른 PC(9)에서 늘 게임 안에 있는 계정: 시험에서 연락을 맡아요
function helped(n, px, seats) { const W = world(n, px + 1), rest = W.profiles.splice(0); W.profiles.push({ id: HELP, name: 'help', running: false, relaunch: false, proxy_id: 50 + px + 1, settings_profile_id: 7, game: 'classic' }); W.open(HELP, 9); W.tick(); pcSave({ no: 9, seats: 1 }, W.t); V.ACTIONS['accounts/pc']({ id: HELP, pc: 9 }, W.t); W.profiles.push(...rest); pcSave({ no: 1, seats }, W.t); return W; }

test('PC를 모르는 게임은 화면에 보이고, PC를 골라 주면 그 게임이 나머지 자리를 채워요', () => {
  V.reset(); const W = world(20, 20); pcSave({ no: 1, seats: 10 });
  W.open(3, 1); W.prof(3).proxy_id = 60; W.tick(); assert.deepStrictEqual(V.view(W.t).lost.map((g) => g.id), [3]); W.run(5); assert.strictEqual(W.launches, 0, 'PC를 모르면 아무것도 안 켜요');
  assert.strictEqual(W.pc(1).first.name, '1-001', '형이 켤 첫 계정은 준비돼 있어요');
  V.ACTIONS['accounts/pc']({ id: 3, pc: 1 }, W.t); W.run(8);
  assert.strictEqual(W.on(1).length, 10); assert.strictEqual(W.max[1], 10); assert.deepStrictEqual(V.view(W.t).lost, []); assert.ok(W.pc(1).live); assert.strictEqual(W.pc(1).games, 10);
});

test('PC 10대 × 10개: 첫 게임만 켜면 각 PC에서 10개씩, 프록시는 안 겹치고, 목록은 게임 하나만 보내요', () => {
  V.reset(); const W = world(130, 110); for (let i = 1; i <= 10; i++) pcSave({ no: i, seats: 10 });
  W.seat(1, 1); W.run(6);
  for (let i = 2; i <= 10; i++) { const f = W.pc(i).first; assert.ok(f.ready && f.name === i + '-001', 'PC ' + i + ' 첫 계정'); assert.strictEqual(V.view(W.t).accounts.filter((a) => a.pc === i).length, 1, '안 켠 PC에는 하나만 맡아 둬요'); W.open(f.id, i); }
  const f0 = W.fulls, t0 = W.t; W.run(15);
  for (let i = 1; i <= 10; i++) { assert.strictEqual(W.on(i).length, 10, 'PC ' + i); assert.ok(W.max[i] <= 10); assert.ok(W.on(i).every((id) => W.prof(id).name.startsWith(i + '-') && W.prof(id).settings_profile_id === (id === 1 ? 8 : 7))); }
  assert.ok(W.fulls - f0 <= (W.t - t0) / 10000 + 1, '게임이 100개여도 목록 전체는 10초에 한 번');
  assert.ok(!W.profiles.some((x) => x.relaunch), 'Violet 자동 다시 켜기는 아무도 안 켜요 (아무 컴퓨터에서나 다시 켜져서)');
});

test('한 PC가 모두 꺼지면 다른 PC가 대신 켜지 않고, 첫 게임이 살아나면 나머지를 다시 켜요', () => {
  V.reset(); const W = world(20, 20); pcSave({ no: 1, seats: 3 }); pcSave({ no: 2, seats: 3 }); W.seat(1, 1); W.run(4); W.open(W.pc(2).first.id, 2); W.run(4);
  assert.strictEqual(W.on(2).length, 3); const ids = W.on(2), guard = ids[1]; for (const id of ids) W.close(id);
  W.run(20); assert.deepStrictEqual([W.on(1).length, W.on(2).length], [3, 0]); assert.ok(!W.pc(2).live && W.pc(2).first); V.lostCheck(W.t); assert.ok(V.view(W.t).events.some((e) => /PC 2 연락 끊김/.test(e.text)));
  W.open(guard, 2); W.run(5); assert.deepStrictEqual(W.on(2).sort(), ids.sort());
});

test('PC에 살아 있는 게임이 끝난 계정뿐이면 다음 게임을 켠 뒤에 꺼요', () => {
  V.reset(); const W = world(3, 3); pcSave({ no: 1, seats: 1 }); W.seat(1, 1); W.run(1);
  V.ACTIONS['accounts/state']({ id: 1, state: 'done' }, W.t); W.run(4);
  assert.deepStrictEqual(W.on(1), [2]); assert.strictEqual(W.max[1], 2, '넘겨줄 때만 잠깐 둘');
  V.ACTIONS['accounts/state']({ id: 2, state: 'done' }, W.t); W.run(4); V.ACTIONS['accounts/state']({ id: 3, state: 'done' }, W.t); W.run(2);
  assert.deepStrictEqual(W.on(1), [], '남은 계정이 없으면 그냥 꺼요');
});

test('점검처럼 모두 게임 밖이면 끄지도 밴으로 보지도 않고, 끝난 뒤에도 기다려 줘요', () => {
  V.reset(); const W = world(6, 6); pcSave({ no: 1, seats: 4 }); W.seat(1, 1); W.run(5); assert.strictEqual(W.on(1).length, 4); const n = W.launches;
  W.login = () => false; W.run(60); assert.strictEqual(W.on(1).length, 4); assert.strictEqual(W.launches, n);
  W.login = (id) => id === 1; W.run(3); assert.strictEqual(W.on(1).length, 4, '하나가 먼저 들어가도 나머지를 바로 안 꺼요'); W.login = () => true; W.run(3);
  assert.strictEqual(W.launches, n); assert.ok(!V.view(W.t).accounts.some((a) => a.state === 'ban'));
});

test('맵 로딩처럼 잠깐 게임 밖이면 안 꺼요', () => {
  V.reset(); const W = helped(1, 1, 1); W.open(1, 1); W.run(10); const n = W.launches;
  W.login = (id) => id !== 1; W.run(2); W.login = () => true; W.run(1); assert.ok(W.prof(1).running); assert.strictEqual(W.launches, n);
});

test('예전 루아 · 다른 Violet 계정의 게임은 일을 안 받아요', () => {
  V.reset(); const W = world(2, 2); pcSave({ no: 1, seats: 1 }); W.seat(1, 1); W.run(1);
  const old = V.tick({ pc: 1, v: '0.6.0', listed: true, profiles: [], proxies: [], sessions: [], results: [] }, W.t); assert.deepStrictEqual(old.ops, []); assert.match(old.note, /예전/); assert.ok(V.view(W.t).old);
  const other = V.tick({ me: 5, uid: '2', v: '0.7.0', listed: true, profiles: [], proxies: [], sessions: [], results: [] }, W.t); assert.match(other.note, /다른 Violet 계정/);
  assert.strictEqual(V.view(W.t).accounts.length, 2, '계정이 안 지워져요');
});

test('켤 계정에만 쉬는 프록시 · 순번 이름 · 설정 프로필 「형1」을 맞춰요', () => {
  V.reset(); const W = helped(4, 3, 2); W.run(2); W.open(W.pc(1).first.id, 1); W.run(3);
  assert.deepStrictEqual([1, 2, 3, 4].map((i) => W.acc(i).state), ['run', 'run', 'new', 'new']);
  assert.deepStrictEqual([1, 2].map((i) => W.prof(i).proxy_id), [51, 52]); assert.deepStrictEqual([3, 4].map((i) => W.prof(i).proxy_id), [0, 0], '기다리는 계정에는 미리 안 붙여요');
  assert.deepStrictEqual([1, 2].map((i) => W.prof(i).name), ['1-001', '1-002']); assert.strictEqual(W.prof(3).name, 'a3***');
  assert.deepStrictEqual([1, 2].map((i) => W.prof(i).settings_profile_id), [7, 7]); assert.strictEqual(W.acc(1).orig, 'a1***'); assert.deepStrictEqual(W.on(1), [1, 2]);
});

test('설정 프로필 「형1」이 Violet에 없으면 켜지 않고 알려요', () => {
  V.reset(); const W = helped(1, 1, 1); W.settings = [{ id: 8, name: '다른 것' }]; W.run(2); assert.ok(!W.pc(1).first.ready); assert.match(W.acc(1).wait, /「형1」 설정 프로필이 없어요 \(있는 이름: 「다른 것」\)/);
  W.settings = [{ id: 7, name: ' 형 1'.normalize('NFD') }]; W.run(2); assert.ok(W.pc(1).first.ready, '띄어쓰기만 달라도 찾아요');
});

test('프록시는 돌려 써요: 모자라면 자리를 비워 두고, 완료한 계정이 쓰던 것은 다음 계정이 이어 써요', () => {
  V.reset(); const W = helped(4, 2, 3); W.run(2); W.open(1, 1); W.run(4);
  assert.deepStrictEqual([1, 2, 3].map((i) => W.acc(i).state), ['run', 'run', 'new']); assert.ok(W.pc(1).wait);
  V.ACTIONS['accounts/state']({ id: 1, state: 'done' }, W.t); W.run(4);
  assert.strictEqual(W.prof(1).name, 'OK 1-001'); assert.deepStrictEqual(W.on(1), [2, 3]); assert.strictEqual(W.prof(3).proxy_id, 51); assert.strictEqual(W.prof(3).name, '1-003'); assert.strictEqual(W.acc(4).state, 'new');
});

test('켜져 있는 다른 게임의 프록시는 피하고, 오래 쉰 것부터 써요', () => {
  V.reset(); const W = helped(5, 4, 1); W.prof(5).proxy_id = 51; W.prof(5).running = true; W.dead.add(5); V.ACTIONS['pcs/delete']({ no: 1 }, W.t); W.run(2); pcSave({ no: 1, seats: 1 }, W.t); W.run(2); W.open(1, 1); for (let i = 0; i < 40 && W.on(1).length < 2; i++) W.tick();
  const got = [W.prof(1).proxy_id]; for (const id of [1, 2]) { V.ACTIONS['accounts/state']({ id, state: 'done' }, W.t); W.run(4); got.push(W.prof(id + 1).proxy_id); }
  assert.deepStrictEqual(got, [52, 53, 54]);
});

const held = (W) => V.view(W.t).proxies.filter((x) => x.hold).map((x) => x.id);
// 72시간 쉬기를 끄고 22레벨까지 이어서 보는 시험용
const noRest = (fn) => { const t = V.RULE.trade; V.RULE.trade = 0; try { fn(); } finally { V.RULE.trade = t; } };
// 바꾸기를 끄고 넣는 순서만 보는 시험용
const noSwap = (fn) => { V.RULE.swap = false; try { fn(); } finally { V.RULE.swap = true; } };
test('첫 캐릭터 22레벨 → 닫고 15레벨부터 72시간이 될 때까지 쉬고, 새 계정을 먼저 넣고, 72시간이 지나면 다시 켜서 이어 해요', () => {
  V.reset(); const W = helped(4, 9, 2); W.run(2); W.open(1, 1); W.run(3); assert.deepStrictEqual(W.on(1), [1, 2]);
  W.sess[1] = { level: 15, map: FIELD, char: 'A' }; W.run(120); assert.strictEqual(W.acc(1).state, 'run', '15레벨에서는 안 닫아요'); const at15 = W.acc(1).first15_at; assert.ok(W.t - Date.parse(at15) >= 119 * MIN);
  W.sess[1] = { level: 21, map: FIELD, char: 'A' }; W.run(5); assert.strictEqual(W.acc(1).state, 'run'); W.sess[1] = { level: 22, map: FIELD, char: 'A' }; W.run(0.5); assert.strictEqual(W.acc(1).first15_at, at15, '시간은 15레벨부터'); assert.strictEqual(W.acc(1).state, 'rest'); W.run(4); assert.deepStrictEqual(W.on(1), [2, 3]); assert.strictEqual(W.prof(1).name, '22 1-001'); assert.ok(W.max[1] <= 2);
  assert.deepStrictEqual(held(W), []); assert.deepStrictEqual(V.view(W.t).offs, []); assert.strictEqual(Date.parse(W.acc(1).trade_at) - Date.parse(W.acc(1).first15_at), 72 * 60 * MIN);
  W.sess[2] = { level: 22, map: FIELD, char: 'B' }; W.run(5); assert.deepStrictEqual(W.on(1), [3, 4]);
  W.sess[3] = { level: 22, map: FIELD, char: 'C' }; W.run(5); assert.strictEqual(W.acc(3).state, 'rest'); assert.deepStrictEqual(W.on(1), [4]);
  W.sess[4] = { level: 22, map: FIELD, char: 'D' }; W.run(5); assert.deepStrictEqual(W.on(1), [], '넣을 계정이 없으면 마지막 하나도 22레벨에서 꺼요'); assert.strictEqual(W.acc(4).state, 'rest'); assert.ok(!W.prof(4).relaunch, 'Violet이 도로 켜지 않게'); assert.ok(W.on(9).length, '다른 PC는 그대로');
  W.t = Date.parse(at15) + 72 * 60 * MIN - 10 * MIN; W.run(5); assert.strictEqual(W.pc(1).first, null, '72시간 전에는 안 켜요'); W.run(15); assert.strictEqual(W.pc(1).first.id, 1, '15레벨부터 72시간이 지난 계정부터, 첫 하나는 형이 켜요'); W.open(1, 1); W.run(180); assert.strictEqual(W.on(1).length, 2);
  W.sess[1] = { level: 22, map: FIELD, char: 'A' }; W.run(5); assert.strictEqual(W.acc(1).state, 'run', '다시 켠 뒤에는 안 닫아요');
});

// 형22로 켜면 첫 캐릭터로 잠깐 들어갔다가 새 캐릭터를 만들어 그것으로 놀아요
const M = (W, n = 2) => V.view(W.t).more.find((m) => m.n === n);
const MORE22 = (W, three) => {   // 형22는 늘 2슬롯(two…), 형3은 늘 3슬롯(tri…)으로 들어가요
  W.settings.push({ id: 9, name: '형 22' }); if (three) W.settings.push({ id: 10, name: '형3' }); W.two = {}; W.tri = {}; W.born = {}; const run = W.tick;
  W.tick = (dt) => { for (const p of W.profiles) { const k = { 9: 'two', 10: 'tri' }[p.settings_profile_id]; if (!p.running || !k || W.stay === true || W.stay === k) continue; const b = W.born[k + p.id] = W.born[k + p.id] || W.t; if (W.t - b > 60000) W.sess[p.id] = W[k][p.id] = W[k][p.id] || { char: k + p.id, level: 1, map: FIELD }; } run(dt); };
};

test('2번째 캐릭터: 새 계정이 다 떨어지고 자리가 비면 쉬는 계정을 형22로 켜고, 첫 캐릭터가 22여도 안 끄고, 2번째도 22가 되면 꺼요', () => {
  V.reset(); const W = world(6, 20); W.self = true; MORE22(W); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; pcSave({ no: 1, seats: 3 }); W.seat(1, 1); W.run(6); assert.deepStrictEqual(W.on(1).sort(), [1, 2, 3]);
  for (const id of [1, 2, 3, 4, 5, 6]) W.sess[id] = { char: 'one' + id, level: 15, map: FIELD }; W.run(1);
  for (const id of [1, 2, 3]) W.sess[id].level = 22; W.run(12);
  assert.ok([4, 5, 6].every((id) => W.acc(id).running), '새 계정이 먼저예요'); assert.ok(W.prof(4).settings_profile_id === 7);
  assert.ok([1, 2, 3].every((id) => W.acc(id).state === 'rest' && !W.acc(id).more)); assert.deepStrictEqual([M(W).left, M(W).run, M(W).found], [3, 0, true]);
  for (const id of [4, 5, 6]) W.sess[id].level = 22; W.run(15);
  const on = W.on(1); assert.strictEqual(on.length, 3); assert.ok(on.every((id) => W.prof(id).settings_profile_id === 9 && W.acc(id).state === 'run' && W.acc(id).more.char === 'two' + id), '형22로 켜고 새 캐릭터를 알아봐요');
  const a = W.acc(on[0]); assert.deepStrictEqual(a.chars.map((c) => [c.name, c.max]), [['one' + a.id, 22], ['two' + a.id, 1]], '캐릭터마다 레벨을 따로 기억해요'); assert.match(a.name, /^1-00\d$/, '그 PC에서 켜서 번호가 그대로예요');
  W.run(60); assert.deepStrictEqual(W.on(1).sort(), on.slice().sort(), '첫 캐릭터가 22여도 안 꺼요');
  W.two[a.id].level = 21; W.run(3); assert.ok(W.acc(a.id).running); W.two[a.id].level = 22; W.run(3);
  assert.strictEqual(W.acc(a.id).running, false); assert.strictEqual(W.acc(a.id).state, 'rest'); assert.strictEqual(W.acc(a.id).done, 2); assert.strictEqual(W.prof(a.id).name, '22x2 ' + a.name); assert.ok(V.view(W.t).events.some((e) => e.text.includes('2번째 캐릭터 two' + a.id + ' 22레벨 → 닫았어요. Violet에 「형3」을 만들면')));
  W.run(20); assert.strictEqual(W.on(1).length, 3, '빈자리에는 다음 쉬는 계정'); assert.ok(!W.on(1).includes(a.id), '2개를 키운 계정은 72시간까지 쉬어요');
  // 다 키우면 멈춰요
  for (let i = 0; i < 8; i++) { for (const id of Object.keys(W.two)) W.two[id].level = 22; W.run(15); }
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map((id) => W.acc(id).done), Array(6).fill(2)); assert.deepStrictEqual(W.on(1), []); assert.deepStrictEqual([M(W).done, M(W).left], [6, 0]);
  // 둘 다 키운 계정은 72시간이 지나도 다시 안 켜요 (형1은 늘 이미 22인 1슬롯으로 들어가요)
  W.t += 73 * 60 * MIN; W.run(3); assert.throws(() => V.ACTIONS['accounts/state']({ id: 1, state: 'new' }, W.t), /「형3」 설정 프로필이 없어요/); W.profiles.push({ id: 7, name: 'new7', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 0, game: 'classic' }); W.sess[7] = { char: 'one7', level: 1, map: FIELD };
  W.open(7, 1); W.run(5); V.ACTIONS['accounts/pc']({ id: 7, pc: 1 }, W.t); W.run(30); assert.deepStrictEqual(W.on(1), [7], '새 계정만 돌아요: ' + W.on(1));
});
test('2번째 캐릭터: 새 계정이 들어오면 다음 빈자리는 새 계정이 먼저, 쓰던 프록시가 다른 게임에 있으면 바꿔서 켜요', () => {
  V.reset(); const W = world(3, 20); W.self = true; MORE22(W); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; pcSave({ no: 1, seats: 2 }); W.seat(1, 1); W.run(5); for (const id of [1, 2, 3]) W.sess[id] = { char: 'one' + id, level: 15, map: FIELD }; W.run(1);
  W.sess[1].level = 22; W.run(8); W.sess[2].level = 22; W.run(10); assert.ok(W.acc(1).more && W.acc(1).running && W.acc(3).running);
  W.profiles.push({ id: 4, name: 'n4***', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' }); W.sess[3].level = 22; W.run(8);
  assert.ok(W.acc(4).running && !W.acc(2).running, '쉬는 2번보다 새 계정 4번'); assert.strictEqual(W.prof(4).settings_profile_id, 7);
});
test('2번째 캐릭터: 형이 직접 형22로 켠 쉬는 계정도 알아보고, PC를 정해 줄 수 있고, 2번째가 22면 꺼요. 형1로 켠 것은 안 건드려요', () => {
  for (const pick of [false, true]) {
    V.reset(); const W = helped(3, 20, 1); W.self = true; MORE22(W); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; V.ACTIONS['more/on']({ on: false }, W.t); W.open(1, 1); W.run(1); V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t);
    W.sess[1] = { char: 'one1', level: 15, map: FIELD }; W.run(1); W.sess[1].level = 22; W.run(15); assert.strictEqual(W.acc(1).state, 'rest'); assert.ok(W.acc(2).running);
    pcSave({ no: 2, seats: 2 }, W.t); W.prof(1).settings_profile_id = 9; W.open(1, 2); W.run(5); assert.ok(W.acc(1).running && W.acc(1).more && W.acc(1).more.char === 'two1', '형이 켠 것');
    assert.strictEqual(V.view(W.t).lost.find((g) => g.id === 1).more, 2); if (pick) { V.ACTIONS['accounts/pc']({ id: 1, pc: 2 }, W.t); assert.deepStrictEqual([W.acc(1).state, W.acc(1).pc, W.acc(1).call], ['run', 2, false]); }
    W.run(60); assert.ok(W.acc(1).running); W.two[1].level = 22; W.run(pick ? 20 : 4); assert.strictEqual(W.acc(1).running, false, '2번째가 22면 꺼요 ' + pick); assert.strictEqual(W.acc(1).state, 'rest');
    W.born[1] = 0; W.prof(1).settings_profile_id = 7; W.sess[1] = { char: 'one1', level: 22, map: FIELD }; W.open(1, 2); W.run(30); assert.ok(W.acc(1).running, '형1로 직접 켠 쉬는 계정은 그대로 둬요');
  }
});
test('2번째 캐릭터: 처음에는 5개만 켜 보고, 새 캐릭터가 안 나오면 5분 뒤 닫고, 3개가 그러면 멈추고 알려요', () => {
  V.reset(); const W = world(12, 30); W.self = true; MORE22(W); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; pcSave({ no: 1, seats: 10 }); V.ACTIONS['more/on']({ on: false }, W.t); W.seat(1, 1); W.run(8); for (let i = 1; i <= 12; i++) W.sess[i] = { char: 'one' + i, level: 15, map: FIELD }; W.run(1);
  for (let i = 1; i <= 10; i++) W.sess[i].level = 22; W.run(15); assert.ok(W.acc(11).running && W.acc(12).running && W.on(1).length === 2, '꺼 두면 쉬는 계정은 안 켜요');
  W.stay = true; V.ACTIONS['more/on']({ on: true }, W.t); let peak = 0; for (let i = 0; i < 24; i++) { W.tick(); peak = Math.max(peak, W.on(1).length); } assert.strictEqual(peak, 7, '5개만 먼저'); assert.match(W.pc(1).wait, /5개가 잘 들어가는지/);
  W.run(25); const m = M(W); assert.strictEqual(m.on, false); assert.match(m.why, /새 캐릭터가 안 나와서/); W.run(15); assert.strictEqual(W.on(1).length, 2, '잘못 켠 것은 모두 닫고 더 안 켜요: ' + W.on(1)); assert.ok(W.acc(11).running && W.acc(12).running, '첫 캐릭터를 키우는 것은 그대로');
  W.stay = false; V.ACTIONS['more/on']({ on: true }, W.t); W.run(40); assert.strictEqual(W.on(1).length, 10, '다시 켜면 안 됐던 것도 다시 해 보고, 5개가 잘되면 모두 켜요'); assert.strictEqual(M(W).play, 8);
});
test('시간: 1→10 · 10→15 · 15→22레벨에 게임 안에서 보낸 시간을 캐릭터마다 재고, 마을에 있던 시간도 나눠 봐요', () => {
  V.reset(); let t = T0; V.ACTIONS['pcs/save']({ no: 1, seats: 9 }, t); const W = world(6, 9); W.seat(1, 1); W.run(8); t = W.t; const S = () => V.view(t).stat.time;
  const go = (id, level, min, map = FIELD) => { for (let i = 0; i < min * 3; i++) { t += 20000; V.tick({ me: id, uid: '1', v: '0.13.0', self: { in_game: true, char: 'fast' + id, level, map, channel: 1 } }, t); } };
  for (const id of [1, 2, 3, 4, 5]) { for (let l = 1; l < 10; l++) go(id, l, 2); for (let l = 10; l < 15; l++) { go(id, l, 6); go(id, l, 3, TOWN); } for (let l = 15; l < 22; l++) go(id, l, 10 * id); go(id, 22, 1); }
  const [a, b, c] = S().seg; assert.deepStrictEqual([a.from, a.to, b.to, c.to], [1, 10, 15, 22]); const near = (x, m) => assert.ok(Math.abs(x - m * 60) <= 90, x / 60 + ' ≠ ' + m);
  near(a.got.mid, 18); near(b.got.mid, 45); near(c.got.mid, 210); near(c.got.lo, 140); near(c.got.hi, 280); near(b.sec, 45); near(b.town, 15); near(c.sec, 210); assert.strictEqual(a.got.n, 5); assert.strictEqual(c.town, 0);
});
const shut = (W, id, min) => { for (let i = 0; i < min * 6; i++) { W.tick(); if (!W.acc(id).running) return true; } return false; };   // 그 사이에 한 번이라도 꺼지는지
const three = (n, seats, slot3 = true) => {   // 계정 n개, PC 1대. 1번 슬롯을 모두 22로 만들어요
  V.reset(); const W = world(n, 20); W.self = true; MORE22(W, slot3); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; pcSave({ no: 1, seats }); W.seat(1, 1); W.run(6);
  for (let k = 0; k < 6 && W.profiles.some((p) => !W.acc(p.id).done); k++) { for (const p of W.profiles) if (W.sess[p.id].char === 'one' + p.id) W.sess[p.id].level = 22; W.run(12); } return W;
};
test('세 슬롯: 형22에 타워 루아가 안 켜져 있어도 22레벨이면 닫고, 화면에 알려요. 그 PC에서 켜 줄 게임이 없을 때는 안 닫아요', () => {
  V.reset(); const W = world(3, 20); W.self = true; MORE22(W); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; pcSave({ no: 1, seats: 2 }); W.seat(1, 1); W.run(6); assert.deepStrictEqual(W.on(1).sort(), [1, 2]);
  W.sess[3] = { char: 'one3', level: 22, map: FIELD }; W.sess[2].level = 22; const t = W.tick; W.tick = (dt) => { for (const p of W.profiles) p.settings_profile_id === 9 ? W.dead.add(p.id) : W.dead.delete(p.id); t(dt); };
  W.run(6); W.sess[3].level = 22; W.run(25); const on = W.on(1).filter((id) => id !== 1); assert.strictEqual(on.length, 1); const id = on[0]; assert.strictEqual(W.acc(id).more.char, 'two' + id, '연락이 없어도 목록에서 2번째 캐릭터를 알아봐요'); assert.deepStrictEqual(M(W).mute, [W.acc(id).tag]); assert.ok(W.acc(id).running);
  W.two[id].level = 22; W.run(3); assert.strictEqual(W.acc(id).running, false); assert.strictEqual(W.acc(id).done, 2); W.run(20);
  const two = W.on(1).filter((x) => x !== 1)[0]; assert.ok(two && two !== id); W.dead.add(1); W.tick = t; W.sess[two].level = 21; W.run(4); W.two[two].level = 22; W.run(6); assert.ok(W.acc(two).running && W.acc(1).running, '켜 줄 게임이 없으면 그대로 둬요');
});
test('세 슬롯: 2번을 모두 키운 다음 형3으로 3번을 키우고, 3번도 22레벨이면 바로 닫고 완료예요', () => {
  const W = three(4, 2); assert.deepStrictEqual([M(W).found, M(W, 3).found, M(W, 3).left], [true, true, 0]);
  let early = false; for (let k = 0; k < 6 && M(W).done < 4; k++) { for (const id of Object.keys(W.two)) W.two[id].level = 22; for (let i = 0; i < 90; i++) { W.tick(); if (M(W, 3).run && M(W).left) early = true; } } assert.strictEqual(M(W).done, 4); assert.ok(!early, '2번 슬롯이 남았으면 3번은 기다려요');
  W.run(12); const on = W.on(1); assert.strictEqual(on.length, 2); assert.ok(on.every((id) => W.prof(id).settings_profile_id === 10 && W.acc(id).more.n === 3 && W.acc(id).more.char === 'tri' + id), '형3으로 켜요');
  const a = W.acc(on[0]); assert.deepStrictEqual(a.chars.map((c) => [c.name, c.max, c.slot]), [['one' + a.id, 22, null], ['two' + a.id, 22, 2], ['tri' + a.id, 1, 3]]); W.run(60); assert.ok(W.acc(a.id).running, '앞의 둘이 22여도 안 꺼요');
  W.tri[a.id].level = 22; assert.ok(shut(W, a.id, 2)); assert.deepStrictEqual([W.acc(a.id).state, W.acc(a.id).next, W.acc(a.id).done], ['done', 0, 3]); assert.ok(V.view(W.t).events.some((e) => e.kind === 'done' && e.text.includes('3번째 캐릭터 tri' + a.id + ' 22레벨 → 캐릭터 3개를 다 키워서 완료')));
  W.run(3); assert.match(W.prof(a.id).name, /^OK /); assert.throws(() => V.ACTIONS['accounts/state']({ id: a.id, state: 'new' }, W.t), /모두 22레벨/);
  for (let k = 0; k < 6; k++) { for (const id of Object.keys(W.tri)) W.tri[id].level = 22; W.run(15); } assert.deepStrictEqual([1, 2, 3, 4].map((id) => W.acc(id).state), Array(4).fill('done')); assert.deepStrictEqual(W.on(1), []); assert.strictEqual(M(W, 3).done, 4);
});
test('세 슬롯: 형3이 아직 없으면 2번까지 하고 기다리다가, Violet에 만들면 저절로 이어서 3번을 키워요', () => {
  const W = three(3, 2, false); W.run(5); W.two[W.on(1)[0]].level = 22; W.run(20); const a = [1, 2, 3].map((id) => W.acc(id)).find((x) => x.done === 2); assert.deepStrictEqual([a.state, a.next, a.running], ['rest', 3, false]); assert.deepStrictEqual([M(W, 3).found, M(W, 3).left], [false, 1]);
  W.settings.push({ id: 10, name: '형3' }); const b = W.on(1)[0]; W.two[b].level = 22; W.run(25); assert.deepStrictEqual(W.on(1).map((id) => [W.acc(id).more.n, W.prof(id).settings_profile_id]).sort(), [[2, 9], [3, 10]]);
});
test('세 슬롯: 형3만 잘못돼 있으면 3번만 멈추고 2번은 그대로 키워요. 따로 끄고 켤 수 있어요', () => {
  const W = three(8, 4); W.stay = 'tri'; for (let k = 0; k < 3; k++) { for (const id of Object.keys(W.two)) W.two[id].level = 22; W.run(15); } for (let k = 0; k < 4 && M(W, 3).on; k++) { for (const id of Object.keys(W.two)) W.two[id].level = 22; W.run(20); }
  assert.deepStrictEqual([M(W).on, M(W, 3).on], [true, false]); assert.match(M(W, 3).why, /「형3」으로 켰는데/); assert.throws(() => V.ACTIONS['more/on']({ n: 4, on: true }, W.t), /2 · 3/);
  V.ACTIONS['more/on']({ n: 2, on: false }, W.t); V.ACTIONS['more/on']({ n: 3, on: true }, W.t); assert.deepStrictEqual([M(W).on, M(W, 3).on, M(W, 3).no], [false, true, 0]);
});
test('세 슬롯: 형이 형3을 먼저 켜서 3번부터 키웠으면 다음은 2번이에요', () => {
  const W = three(3, 2); V.ACTIONS['more/on']({ on: false }, W.t); W.run(3); const a = [1, 2, 3].map((id) => W.acc(id)).find((x) => !x.running); pcSave({ no: 2, seats: 1 }, W.t); W.prof(a.id).settings_profile_id = 10; W.open(a.id, 2); W.run(4); assert.strictEqual(W.acc(a.id).more.n, 3);
  W.tri[a.id].level = 22; assert.ok(shut(W, a.id, 4)); assert.deepStrictEqual([W.acc(a.id).state, W.acc(a.id).done, W.acc(a.id).next], ['rest', 2, 2]); assert.deepStrictEqual([M(W, 2).done, M(W, 3).done], [0, 1]);
});
test('2번째 캐릭터: 첫 캐릭터가 22가 되면 72시간이 벌써 지났어도 형1에서는 꼭 닫고, 형22로 다시 켜요', () => {
  V.reset(); const W = world(3, 20); W.self = true; MORE22(W); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; pcSave({ no: 1, seats: 3 }); W.seat(1, 1); W.run(6); for (const id of [1, 2, 3]) W.sess[id].level = 15; W.run(1);
  W.t += 73 * 60 * MIN; W.run(6); assert.ok(W.acc(1).running && !W.acc(1).more, '22 전에는 그대로'); W.sess[1].level = 22; assert.ok(shut(W, 1, 2), '72시간이 지났어도 닫아요');
  W.run(12); assert.ok(W.acc(1).running && W.acc(1).more.char === 'two1'); assert.strictEqual(W.prof(1).settings_profile_id, 9); assert.strictEqual(W.acc(1).level, 1);
});
test('2번째 캐릭터: 튕겨서 이미 22인 첫 캐릭터로 돌아가 눌러앉으면 5분 뒤 닫고 다시 켜요. 잠깐 들른 것은 안 닫고, 3번째면 그 계정은 그만둬요', () => {
  V.reset(); const W = world(3, 20); W.self = true; MORE22(W); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; pcSave({ no: 1, seats: 3 }); W.seat(1, 1); W.run(6); for (const id of [1, 2, 3]) W.sess[id].level = 15; W.run(1); W.sess[1].level = 22; W.run(15);
  assert.strictEqual(W.acc(1).more.char, 'two1'); W.two[1].level = 9; W.run(1); const two = W.two[1], one = { char: 'one1', level: 22, map: FIELD };
  W.two[1] = one; W.run(4); W.two[1] = two; W.run(15); assert.ok(W.acc(1).running && !W.acc(1).more.old, '잠깐이면 그대로');
  for (const n of [1, 2]) { W.two[1] = one; assert.ok(!shut(W, 1, 4)); assert.ok(shut(W, 1, 3) && !W.acc(1).more_no, n + '번째는 다시 해 봐요'); W.two[1] = two; W.run(12); assert.ok(W.acc(1).running && W.acc(1).char === 'two1', '다시 켜서 이어 해요'); assert.strictEqual(W.acc(1).chars.find((c) => c.name === 'two1').max, 9); }
  W.two[1] = one; W.run(40); assert.ok(!W.acc(1).running && W.acc(1).more_no); assert.ok(W.acc(2).running && W.acc(3).running); assert.strictEqual(M(W).on, true);
});
test('2번째 캐릭터: 켤 때마다 새로 만들어서 덜 키운 캐릭터가 늘면 알려 주고, 3개가 그러면 더 안 켜요', () => {
  V.reset(); const W = world(3, 20); W.self = true; MORE22(W); for (const p of W.profiles) W.sess[p.id] = { char: 'one' + p.id, level: 1, map: FIELD }; pcSave({ no: 1, seats: 3 }); W.seat(1, 1); W.run(6); for (const id of [1, 2, 3]) W.sess[id] = { char: 'one' + id, level: 15, map: FIELD }; W.run(1); for (const id of [1, 2, 3]) W.sess[id].level = 22; W.run(25);
  assert.strictEqual(M(W).play, 3); for (const id of [1, 2, 3]) { W.two[id] = { char: 'again' + id, level: 1, map: FIELD }; } W.run(2);
  const m = M(W); assert.strictEqual(m.on, false); assert.match(m.why, /덜 키운 캐릭터가 둘/); assert.strictEqual(W.on(1).length, 3, '키우던 것은 그대로');
});

test('새 계정이 떨어지면 다 키운 PC부터 모두 꺼지고, 아직 켜야 할 계정이 있는 PC의 마지막 게임은 남아요', () => {
  V.reset(); const W = world(4, 9); pcSave({ no: 1, seats: 2 }); pcSave({ no: 2, seats: 2 }); W.seat(1, 1); W.run(6); W.open(W.pc(2).first.id, 2); W.run(6); const [a, b] = W.on(1), [c, e] = W.on(2); assert.ok(a && b && c && e);
  W.broken.add(b); W.close(b); W.run(2); W.sess[a] = { level: 22, map: FIELD, char: 'A' }; W.run(3); assert.deepStrictEqual(W.on(1), [a], '꺼진 자리 계정을 켜 줄 게임은 남겨요');
  W.broken.delete(b); W.run(12); assert.deepStrictEqual(W.on(1), [b]); W.sess[b] = { level: 22, map: FIELD, char: 'B' }; W.run(5); assert.deepStrictEqual(W.on(1), []); assert.deepStrictEqual(W.on(2).sort(), [c, e].sort(), '덜 키운 것은 이어 해요');
  for (const id of [c, e]) W.sess[id] = { level: 22, map: FIELD, char: 'c' + id }; W.run(8); assert.ok(!W.profiles.some((x) => x.running), '모두 멈춰요'); assert.ok(!W.profiles.some((x) => x.relaunch)); assert.deepStrictEqual([1, 2, 3, 4].map((id) => W.acc(id).state), ['rest', 'rest', 'rest', 'rest']);
});

test('계정 확인: 한 PC에서 새 계정을 켜 보고 꺼요. 뜨면 됨, 두 번 안 뜨면 안 됨, 한 PC 15개 · 프록시 하나에 한 게임', () => {
  V.reset(); const W = helped(31, 30, 0); W.self = true; W.run(1); const dead = new Set([5, 9, 17, 30]); for (const id of dead) W.broken.add(id);
  const go = (b) => V.ACTIONS['check/run']({ pc: 1, ...b }, W.t), C = () => V.view(W.t).check; assert.throws(() => go(), /먼저 켜/);
  V.ACTIONS['tower/pause']({ on: true }, W.t); W.prof(1).proxy_id = 51; W.open(1, 1); W.tick(); V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t); assert.strictEqual(W.pc(1).seats, 1, '자리 0이던 PC는 그 게임 하나만'); W.tick();
  W.sess[1] = { level: 22, map: FIELD, char: 'host' }; V.ACTIONS['tower/pause']({ on: false }, W.t);
  go({ max: 6 }); assert.ok(V.view(W.t).paused, '자동 켜기는 멈춰요'); assert.throws(() => V.ACTIONS['tower/pause']({ on: false }, W.t), /확인하는 중/);
  const pxs = new Set(); let most = 0; const due = new Map(); W.slow = true;   // 게임은 켠 지 3분 뒤에 떠요. 안 되는 계정은 안 떠요
  const pop = () => { for (const q of W.queue || []) if (!due.has(q.id)) due.set(q.id, W.t + 3 * MIN); W.queue = (W.queue || []).filter((q) => { if (W.t < due.get(q.id)) return true; due.delete(q.id); if (!dead.has(q.id)) W.open(q.id, q.pc); return false; }); };
  const run = (min) => { for (let i = 0; i < min * 6 && C().on; i++) { W.tick(); pop(); most = Math.max(most, C().now.length + 1); for (const id of W.on(1)) if (id !== 1) pxs.add(W.prof(id).proxy_id); } };
  run(60); assert.ok(!C().on && C().end, '6개만 보고 끝나요'); assert.deepStrictEqual([C().ok, C().no], [5, 1]); assert.strictEqual(W.acc(5).check.ok, false); assert.deepStrictEqual(W.on(1), [1], '켠 것은 다 꺼요');
  go(); run(240); assert.ok(C().end); assert.deepStrictEqual([C().ok, C().no, C().left], [26, 4, 0]); assert.deepStrictEqual(V.view(W.t).accounts.filter((a) => a.check && a.check.ok === false).map((a) => a.id).sort((x, y) => x - y), [...dead].sort((x, y) => x - y));
  assert.ok(most > 10 && most <= 15, '한 PC에 15개까지: ' + most); assert.ok(pxs.size <= 28 && !pxs.has(51)); assert.ok(W.acc(1).in_game, '켜 주는 게임은 22레벨이어도 안 닫아요');
  W.run(3); assert.ok(W.prof(5).name.startsWith('NO ') && !W.prof(6).name.startsWith('NO ')); pcSave({ no: 1, seats: 10 }, W.t); V.ACTIONS['tower/pause']({ on: false }, W.t); W.slow = false; W.run(40);
  assert.ok(W.on(1).length > 5 && !W.on(1).some((id) => dead.has(id)), '안 되는 계정은 자리에 안 넣어요'); assert.strictEqual(V.ACTIONS['check/redo']({}, W.t).n, 4);
});

test('자동 켜기를 멈춘 동안 들어온 계정은 T-1부터 이름을 붙이고, 안 되면 NO, 자리에 앉아도 T 번호가 남아요', () => {
  V.reset(); const W = helped(3, 30, 0), mail = (i) => 'ab***@example.com', add = (id, name) => W.profiles.push({ id, name, running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' }); W.self = true; W.run(1);
  V.ACTIONS['tower/pause']({ on: true }, W.t); add(203, mail()); add(201, mail()); add(202, mail()); add(300, 'temp'); W.run(2); add(150, mail()); W.run(2);
  assert.deepStrictEqual([201, 202, 203, 150, 300, 1].map((id) => W.prof(id).name), ['T-1', 'T-2', 'T-3', 'T-4', 'temp', W.prof(1).name]); assert.ok(!/^T-/.test(W.prof(1).name), '전에 있던 계정은 그대로'); assert.strictEqual(W.acc(201).orig, mail());
  W.prof(150).proxy_id = 51; W.open(150, 1); W.tick(); V.ACTIONS['accounts/pc']({ id: 150, pc: 1 }, W.t); W.run(2); assert.strictEqual(W.prof(150).name, W.acc(150).tag + ' T-4'); for (const id of [1, 2, 3, 300]) W.profiles.splice(W.profiles.indexOf(W.prof(id)), 1); W.run(1);
  W.broken.add(202); V.ACTIONS['check/run']({ pc: 1 }, W.t); for (let i = 0; i < 400 && V.view(W.t).check.on; i++) W.tick(); W.run(2); assert.deepStrictEqual([201, 202, 203].map((id) => W.prof(id).name), ['T-1', 'NO T-2', 'T-3']);
  V.ACTIONS['tower/pause']({ on: false }, W.t); pcSave({ no: 1, seats: 3 }, W.t); W.run(20); assert.ok(/^1-\d+ T-1$/.test(W.prof(201).name), W.prof(201).name); assert.strictEqual(W.prof(202).name, 'NO T-2'); add(400, mail()); W.run(1); assert.strictEqual(W.acc(400).t, null, '다시 시작한 뒤에 들어온 것은 T가 아니에요');
});

test('계정 확인에서 나온 밴은 프록시를 격리하지 않아요. 자리에 앉아 돌던 계정의 밴은 그대로 격리해요', () => {
  V.reset(); const W = helped(1, 30, 1), held = () => Object.keys(V.view(W.t).proxies.filter((x) => x.hold)).length; W.self = true; W.run(1); V.ACTIONS['tower/pause']({ on: true }, W.t);
  for (let i = 201; i <= 206; i++) W.profiles.push({ id: i, name: 'ab***@example.com', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' });
  W.prof(1).proxy_id = 51; W.open(1, 1); W.tick(); if (W.acc(1).pc !== 1) V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t); W.run(2); for (const id of [201, 202, 203]) W.broken.add(id);
  V.ACTIONS['check/run']({ pc: 1 }, W.t); W.run(3); W.v = '0.9.0'; W.marks = { 202: { ban_status: 'banned' } }; W.run(1); assert.strictEqual(W.acc(202).state, 'ban', 'Violet이 정지라고 알려 준 것'); assert.ok(W.acc(202).proxy);
  for (let i = 0; i < 400 && V.view(W.t).check.on; i++) W.tick(); assert.strictEqual(W.acc(201).check.ok, false); V.ACTIONS['accounts/state']({ id: 201, state: 'ban' }, W.t); W.run(2); assert.ok(W.acc(201).proxy); assert.strictEqual(held(), 0, '격리 없음'); assert.deepStrictEqual([201, 202].map((id) => W.prof(id).name), ['BAN T-1', 'BAN T-2']);
  V.ACTIONS['accounts/state']({ id: 1, state: 'ban' }, W.t); assert.strictEqual(held(), 1, '자리에 있던 계정은 격리');
});

test('겹쳐서 들어온 T 계정만 Violet에서 지워요. 다른 계정이 섞이면 아무것도 안 하고, 나머지는 그대로', () => {
  V.reset(); const W = helped(6, 30, 2), drop = (ids) => V.ACTIONS['accounts/drop']({ ids }, W.t); W.v = '0.10.0'; W.self = true; W.run(1); V.ACTIONS['tower/pause']({ on: true }, W.t);
  for (let i = 201; i <= 240; i++) W.profiles.push({ id: i, name: 'ab***@example.com', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' });
  W.run(1); const dup = Array.from({ length: 30 }, (_, i) => 206 + i), rest = () => W.profiles.map((p) => p.id).filter((id) => !dup.includes(id)), before = rest(); assert.throws(() => drop([206, 1]), /지울 수 없는/); assert.throws(() => drop([206, 9999]), /지울 수 없는/);
  W.open(207, 1); W.tick(); assert.throws(() => drop(dup), /지울 수 없는/, '켜져 있는 것'); W.close(207); W.run(2); W.sess[207] = undefined; const ok = dup.filter((id) => !W.acc(id).chars.length); assert.ok(ok.length >= 29);
  assert.strictEqual(drop(ok).n, ok.length); assert.throws(() => V.ACTIONS['accounts/keep']({ ids: [ok[0]], on: false }, W.t), /꺼낼/); const n = W.profiles.length; W.run(6);
  assert.strictEqual(W.profiles.length, n - ok.length); assert.ok(ok.every((id) => !W.prof(id) && !W.acc(id))); assert.deepStrictEqual(rest(), before); assert.strictEqual(V.view(W.t).drop, 0); assert.ok(V.view(W.t).events.some((e) => /모두 지웠어요/.test(e.text)));
  // 늦게 온 목록에 지운 계정이 남아 있어도 새 계정으로 보지 않아요
  W.profiles.push({ id: ok[0], name: 'BAN DUP T-6', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' }); W.run(1); assert.ok(!W.acc(ok[0]));
});

test('자동 켜기를 멈춘 동안에는 쉬는 계정을 켜서 PC를 정하고 계정 확인을 시작할 수 있어요. 안 닫히고, 닫으면 다시 쉬어요', () => {
  V.reset(); const W = helped(8, 30, 1); W.self = true; W.run(2); W.open(1, 1); W.tick(); if (W.acc(1).pc !== 1) V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t); W.sess[1] = { level: 22, map: FIELD, char: 'A' }; W.run(3); assert.strictEqual(W.acc(1).state, 'rest'); const at = W.acc(1).first15_at;
  V.ACTIONS['tower/pause']({ on: true }, W.t); for (const id of W.on(1)) W.close(id); W.run(2); pcSave({ no: 1, seats: 0 }, W.t); W.run(2); W.open(1, 1); W.run(3); assert.ok(W.prof(1).running, '형이 켠 쉬는 계정을 안 꺼요'); assert.deepStrictEqual(V.view(W.t).lost.map((g) => g.id), [1]);
  V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t); W.run(5); assert.ok(W.acc(1).in_game && W.acc(1).pc === 1, '22레벨이어도 안 닫아요'); assert.ok(V.ACTIONS['check/run']({ pc: 1 }, W.t).ok); for (let i = 0; i < 600 && V.view(W.t).check.on; i++) W.tick(); assert.ok(V.view(W.t).check.ok >= 5); W.run(5); assert.ok(W.acc(1).in_game);
  V.ACTIONS['accounts/call']({ ids: [1], on: false }, W.t); W.run(12); assert.ok(!W.acc(1).running); assert.strictEqual(W.acc(1).state, 'rest'); assert.strictEqual(W.acc(1).first15_at, at, '72시간은 그대로');
});

test('보관한 계정은 old를 줘야 지워지고, 돌던 계정은 안 지워요. 다른 계정이 3개 없어지면 저절로 멈춰요', () => {
  V.reset(); const W = helped(30, 30, 3), drop = (b) => V.ACTIONS['accounts/drop'](b, W.t); W.v = '0.10.0'; W.self = true; W.run(1); W.open(1, 1); W.tick(); if (W.acc(1).pc !== 1) V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t); W.run(8); V.ACTIONS['tower/pause']({ on: true }, W.t); W.run(1);
  const run = W.on(1), off = W.profiles.map((p) => p.id).filter((id) => id !== HELP && !run.includes(id)), old = off.slice(0, 20); assert.throws(() => drop({ ids: old, old: true }), /지울 수 없는/, '보관 안 한 계정'); V.ACTIONS['accounts/keep']({ ids: old }, W.t); assert.throws(() => drop({ ids: old }), /지울 수 없는/); assert.throws(() => drop({ ids: [...old, run[0]], old: true }), /지울 수 없는/);
  assert.strictEqual(drop({ ids: old.slice(0, 5), old: true }).n, 5); W.run(4); assert.ok(old.slice(0, 5).every((id) => !W.prof(id) && !W.acc(id))); assert.ok(run.every((id) => W.acc(id).in_game)); assert.strictEqual(V.view(W.t).drop, 0);
  drop({ ids: old.slice(5), old: true }); for (const id of off.slice(20, 23)) W.profiles.splice(W.profiles.indexOf(W.prof(id)), 1); W.tick(); W.tick(); assert.strictEqual(V.view(W.t).drop, 0, '멈춤'); const n = W.profiles.length; W.run(5); assert.strictEqual(W.profiles.length, n); assert.ok(V.view(W.t).events.some((e) => /멈췄어요/.test(e.text)));
  const left = old.filter((id) => W.acc(id)); drop({ ids: left, old: true }); W.tick(); drop({ on: false }); assert.strictEqual(V.view(W.t).drop, 0); drop({ ids: left.filter((id) => W.acc(id)), old: true }); W.run(5); assert.ok(left.every((id) => !W.prof(id))); assert.ok(run.every((id) => W.prof(id)));
  // 완료로 바꿔서 멈춰 둔 겹치는 계정도 이어서 지워요
  W.profiles.push({ id: 400, name: 'ab***@example.com', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' }); W.run(1); drop({ ids: [400] }); V.ACTIONS['accounts/state']({ id: 400, state: 'done' }, W.t); W.run(3); assert.ok(W.prof(400)); drop({ ids: [400] }); W.run(3); assert.ok(!W.prof(400) && !W.acc(400));
});

test('계정 확인: 런처가 더 못 켠다고 하면 한 번에 10개로 낮춰요', () => {
  V.reset(); const W = helped(40, 30, 1); W.self = true; W.run(1); V.ACTIONS['tower/pause']({ on: true }, W.t); W.prof(1).proxy_id = 51; W.open(1, 1); W.tick(); if (W.acc(1).pc !== 1) V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t); W.tick();
  for (let i = 2; i <= 40; i++) W.broken.add(i); V.ACTIONS['check/run']({ pc: 1 }, W.t); assert.strictEqual(V.view(W.t).check.sessions, 15); const go = () => W.profiles.find((p) => p.id > 1 && p.id !== HELP && W.acc(p.id).check && W.acc(p.id).check.s === 'go'); while (!go()) W.tick(); const x = go().id;
  (W.results[1] = W.results[1] || []).push({ op: 'launch', key: 'k', profile_id: x, ok: false, error: 'failed', message: 'Session limit reached' }); W.tick(); assert.strictEqual(V.view(W.t).check.sessions, 10); assert.ok(W.acc(x).check.ok !== false, '계정 탓이 아니에요');
});

test('계정 확인: 이어서 많이 안 뜨면 PC 문제로 보고 멈추고, 2단계 인증이라고 알려 주면 바로 안 됨', () => {
  V.reset(); const W = helped(40, 30, 1); W.self = true; W.run(1); V.ACTIONS['tower/pause']({ on: true }, W.t); W.prof(1).proxy_id = 51; W.open(1, 1); W.tick(); if (W.acc(1).pc !== 1) V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t); W.tick();
  for (let i = 2; i <= 40; i++) W.broken.add(i); V.ACTIONS['check/run']({ pc: 1 }, W.t);
  while (!W.profiles.some((p) => p.id > 1 && W.acc(p.id).check && W.acc(p.id).check.s === 'go')) W.tick(); const x = W.profiles.find((p) => p.id > 1 && p.id !== HELP && W.acc(p.id).check && W.acc(p.id).check.s === 'go').id;
  (W.results[1] = W.results[1] || []).push({ op: 'launch', key: 'k', profile_id: x, ok: false, error: 'failed', message: '2FA code required' }); W.tick(); assert.ok(W.acc(x).check.end && /2단계/.test(W.acc(x).check.why));
  let y; while (!y) { W.tick(); y = (W.profiles.find((p) => p.id > 1 && p.id !== HELP && p.id !== x && W.acc(p.id).check && W.acc(p.id).check.s === 'go') || {}).id; }
  (W.results[1] = W.results[1] || []).push({ op: 'launch', key: 'k2', profile_id: y, ok: false, error: 'failed', message: 'MFA cancelled' }); W.tick(); assert.ok(W.acc(y).check.end && /2단계/.test(W.acc(y).check.why), 'Violet 기록에 나오는 말');
  W.run(120); const c = V.view(W.t).check; assert.ok(!c.on && /이어서 \d+개가 안 떴어요/.test(c.why)); assert.ok(c.no >= 20 && c.no <= 34, String(c.no));
});

test('자동 켜기 멈추기: 새 계정도 꺼진 게임도 안 켜고, 밖에서 켠 게임은 안 건드리고, 풀면 이어서 해요', () => {
  V.reset(); const W = helped(8, 20, 4), pause = (on) => V.ACTIONS['tower/pause']({ on }, W.t); W.run(2); W.open(1, 1); for (let i = 0; i < 40 && W.on(1).length < 2; i++) W.tick();
  const before = W.on(1).length; assert.ok(before >= 1 && before < 4, '아직 채우는 중: ' + before); pause(true); assert.ok(V.view(W.t).paused); const n = W.launches; W.run(20);
  assert.strictEqual(W.launches, n, '하나도 안 켜요'); assert.strictEqual(W.on(1).length, before, '돌던 것은 그대로');
  const x = W.on(1)[0]; W.close(x); W.run(60); assert.ok(!W.on(1).includes(x)); assert.strictEqual(W.acc(x).state, 'run', '밴 의심으로 안 봐요'); assert.strictEqual(W.launches, n);
  // 시험으로 만든 계정: 22레벨 캐릭터로 밖에서 켜도 이름 · 프록시를 안 바꾸고 안 꺼요
  W.profiles.push({ id: 50, name: 'temp', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' }); W.run(1); W.open(50, 1); W.sess[50] = { level: 30, map: FIELD, char: 'temp' }; W.run(30);
  assert.ok(W.prof(50).running && W.prof(50).name === 'temp' && W.prof(50).proxy_id === 0); W.close(50); W.profiles.pop();
  pause(false); assert.strictEqual(V.view(W.t).paused, null); W.run(25); assert.strictEqual(W.on(1).length, 4, '풀면 자리를 채워요'); assert.ok(W.on(1).includes(x));
});

test('묶어서 켜기: 쉬는 계정도 맨 먼저 자리에 넣고, 형이 닫을 때까지 안 닫고, 닫으면 다시 쉬어요', () => {
  V.reset(); const W = helped(12, 20, 4); W.run(2); W.open(1, 1); W.run(6); const old = W.on(1); assert.strictEqual(old.length, 4);
  for (const id of old) W.sess[id] = { level: 22, map: FIELD, char: 'c' + id }; W.run(25); assert.ok(old.every((id) => W.acc(id).state === 'rest')); const at = W.acc(old[0]).first15_at;
  const call = (ids, on) => V.ACTIONS['accounts/call']({ ids, on }, W.t), run = W.on(1); V.ACTIONS['accounts/keep']({ ids: [old[3]] }, W.t);
  assert.strictEqual(call([...old, 999]).n, 3, '보관한 것 · 없는 것은 빼요'); assert.throws(() => call([old[0]]), /켤 수 있는/);
  W.run(5); assert.deepStrictEqual(W.on(1).sort(), run.sort(), '돌던 게임은 안 밀어내요'); assert.ok(old.slice(0, 3).every((id) => W.acc(id).call && W.acc(id).state === 'new'), '자리가 날 때까지 기다려요');
  for (const id of run) W.sess[id] = { level: 22, map: FIELD, char: 'c' + id }; W.run(40); assert.ok(old.slice(0, 3).every((id) => W.on(1).includes(id)), '자리가 나면 새 계정보다 먼저'); assert.ok(W.max[1] <= 5);
  W.run(60); assert.ok(old.slice(0, 3).every((id) => W.acc(id).in_game), '22레벨이어도 안 닫아요'); assert.strictEqual(W.acc(old[0]).first15_at, at);
  assert.strictEqual(call(old.slice(0, 3), false).n, 3); W.run(15); assert.ok(old.slice(0, 3).every((id) => W.acc(id).state === 'rest' && !W.acc(id).running && !W.acc(id).call)); assert.throws(() => call([old[0]], false), /닫을 계정/);
  // 이미 켜져 있는 것을 묶으면 그대로 두고, 22레벨이 돼도 안 닫아요. 닫기를 누르면 보통 규칙으로 돌아가요
  W.run(10); const [x] = W.on(1); assert.strictEqual(call([x]).n, 1); assert.ok(W.acc(x).in_game, '끄지 않아요'); W.sess[x] = { level: 22, map: FIELD, char: 'c' + x }; W.run(30); assert.ok(W.acc(x).in_game && W.acc(x).call);
  call([x], false); W.run(10); assert.strictEqual(W.acc(x).state, 'rest');
});

test('22레벨로 쉬는 계정은 「바로 이어 하기」로 72시간을 건너뛰어요', () => {
  V.reset(); const W = helped(2, 9, 2); W.run(2); W.open(1, 1); W.run(3); W.sess[1] = { level: 22, map: FIELD, char: 'A' }; W.run(5); assert.strictEqual(W.acc(1).state, 'rest'); assert.deepStrictEqual(W.on(1), [2]);
  V.ACTIONS['accounts/state']({ id: 1, state: 'new' }, W.t); W.run(8); assert.deepStrictEqual(W.on(1), [1, 2]); assert.strictEqual(W.acc(1).state, 'run');
});

test('PC의 모든 게임이 한꺼번에 22레벨이고 쉬는 프록시가 없어도 PC가 죽지 않고 모두 넘어가요', () => {
  V.reset(); const W = world(20, 4); pcSave({ no: 1, seats: 4 }); W.seat(1, 1); W.run(6); assert.strictEqual(W.on(1).length, 4); const old = W.on(1);
  for (const id of old) W.sess[id] = { level: 22, map: FIELD, char: 'c' + id }; for (let i = 0; i < 90; i++) { W.tick(); assert.ok(W.on(1).length >= 1, '하나는 늘 켜져 있어요'); }
  assert.strictEqual(W.on(1).length, 4); assert.ok(old.every((id) => W.acc(id).state === 'rest' && !W.prof(id).running)); assert.ok(W.max[1] <= 5);
});

test('서버가 다시 켜진 직후에도 22레벨 게임을 한꺼번에 꺼서 PC를 죽이지 않아요', () => {
  V.reset(); const W = world(30, 30); for (const no of [1, 2]) pcSave({ no, seats: 4 }); W.seat(1, 1); W.run(5); W.open(W.pc(2).first.id, 2); W.run(6); const old = W.on(2); assert.strictEqual(old.length, 4);
  V.flush(); V.reset(); V.load(); for (const id of old) W.sess[id] = { level: 22, map: FIELD, char: 'c' + id };
  for (let i = 0; i < 90; i++) { W.tick(); assert.ok(W.on(2).length >= 1); } assert.strictEqual(W.on(2).length, 4); assert.ok(old.every((id) => W.acc(id).state === 'rest'));
  fs.unlinkSync(path.join(process.env.DATA_DIR, 'vcw.json'));
});

test('15레벨에 닫아 둔 계정은 대기로 돌아와서, 새 계정보다 먼저 22레벨까지 이어 해요. 센 시간은 그대로예요', () => noSwap(() => {
  V.reset(); const W = helped(5, 9, 2); W.run(2); W.open(1, 1); W.run(3); assert.deepStrictEqual(W.on(1), [1, 2]);
  W.sess[1] = { level: 15, map: FIELD, char: 'A' }; W.run(1); const at15 = W.acc(1).first15_at;
  V.RULE.restLevel = 15; W.run(5); V.RULE.restLevel = 22; assert.deepStrictEqual(W.on(1), [2, 3]); W.run(3); assert.strictEqual(W.acc(1).state, 'new'); assert.strictEqual(W.prof(1).name, '1-001');
  W.sess[2] = { level: 22, map: FIELD, char: 'B' }; W.run(6); assert.strictEqual(W.acc(2).state, 'rest'); assert.deepStrictEqual(W.on(1), [1, 3]); assert.strictEqual(W.acc(1).first15_at, at15);
  W.sess[1] = { level: 22, map: FIELD, char: 'A' }; W.run(6); assert.strictEqual(W.acc(1).state, 'rest'); assert.deepStrictEqual(W.on(1), [3, 4]);
}));

test('목록에서 뒤에 있어도 이미 15레벨을 찍은 계정이 새 계정보다 먼저, 그중에서는 먼저 찍은 것부터 들어가요', () => noSwap(() => {
  V.reset(); const W = helped(8, 12, 4); W.run(2); W.open(1, 1); W.run(6); assert.deepStrictEqual(W.on(1), [1, 2, 3, 4]);
  W.sess[4] = { level: 16, map: FIELD, char: 'D' }; W.run(1); W.sess[3] = { level: 15, map: FIELD, char: 'C' }; W.run(1); pcSave({ no: 1, seats: 2 }, W.t); W.run(6);
  for (const id of [3, 4]) assert.strictEqual(W.acc(id).state, 'new'); W.profiles.push(...W.profiles.splice(W.profiles.findIndex((p) => p.id === 3), 2)); W.run(2);   // 목록 맨 뒤로
  W.sess[1] = { level: 22, map: FIELD, char: 'A' }; W.run(5); assert.deepStrictEqual(W.on(1).sort(), [2, 4]); W.sess[2] = { level: 22, map: FIELD, char: 'B' }; W.run(5); assert.deepStrictEqual(W.on(1).sort(), [3, 4]);
}));

// PC 2대에 4개씩 켜고, 앞의 k개를 15레벨에 닫힌 채 기다리게 만들어요 (쉬는 프록시는 없음)
const swapWorld = (k) => {
  V.reset(); const W = world(30, 8); for (const no of [1, 2]) pcSave({ no, seats: 4 }); W.seat(1, 1); W.run(6); W.open(W.pc(2).first.id, 2); W.run(8);
  const old = [...W.on(1).slice(1), ...W.on(2).slice(1)].slice(0, k); V.RULE.swap = false; V.RULE.restLevel = 15; for (const id of old) W.sess[id] = { level: 16, map: FIELD, char: 'c' + id }; W.run(15); V.RULE.restLevel = 22; W.run(1);
  assert.ok(old.every((id) => W.acc(id).state === 'new' && !W.prof(id).running)); assert.deepStrictEqual([W.on(1).length, W.on(2).length], [4, 4]); V.RULE.swap = true; return { W, old };
};
test('끄기가 됐다는데 게임이 안 꺼지고 Violet 목록에도 없으면, 진짜 꺼질 때까지 다시 끄고 프록시를 안 넘겨요', () => {
  V.reset(); const W = world(9, 2); W.self = true; pcSave({ no: 1, seats: 3 }); W.seat(1, 1); W.run(6); const id = W.on(1)[1], px = W.prof(id).proxy_id; assert.strictEqual(W.on(1).length, 3);
  W.sticky.add(id); W.unseen.add(id); W.sess[id] = { level: 22, map: FIELD, char: 'A' }; W.run(8);
  assert.ok(!W.prof(id).running); assert.strictEqual(W.acc(id).state, 'rest'); assert.strictEqual(W.on(1).length, 3); assert.ok(W.on(1).some((x) => W.prof(x).proxy_id === px), '꺼진 뒤에는 다음 계정이 이어 써요'); assert.deepStrictEqual(V.view(W.t).lost, []);
});

test('끈 게임이 자동 다시 켜기로 살아나면 또 꺼요', () => {
  V.reset(); const W = helped(4, 9, 2); W.run(2); W.open(1, 1); W.run(3); W.sess[1] = { level: 22, map: FIELD, char: 'A' }; while (W.prof(1).running) W.tick(); W.run(1.5); assert.deepStrictEqual(V.view(W.t).accounts.filter((a) => a.id === 1).map((a) => a.state), ['rest']);
  const px = W.prof(1).proxy_id; W.prof(1).proxy_id = 0; W.open(1, 1); W.run(2); assert.ok(!W.prof(1).running); assert.ok(px); W.t += 10 * MIN; W.open(1, 1); W.run(5); assert.ok(W.prof(1).running, '한참 뒤에 형이 직접 켠 것은 안 건드려요');
});

const PERM = { ban_status: 'permanent', ban_at: 1767139200 };
test('Violet 정지 표시: 정지로 나온 계정은 켜 보지 않고 바로 밴 확정, 자리는 다음 계정에, 쉬는 계정 · 의심 계정도 확정, 남이 쓰는 프록시는 격리 안 해요', () => {
  V.reset(); const W = helped(8, 12, 3); W.run(2); W.open(1, 1); W.run(5); assert.deepStrictEqual(W.on(1), [1, 2, 3]); W.marks = { 4: PERM, 5: { ban_status: 'none', banned: false, status: 'active' } };
  W.run(1); assert.deepStrictEqual([W.acc(4).state, W.acc(4).ban_ok, W.acc(5).state], ['ban', true, 'new']); assert.deepStrictEqual(held(W), []); W.launches = 0;
  const px = W.prof(2).proxy_id; W.close(2); W.marks[2] = PERM; W.run(6); assert.strictEqual(W.acc(2).state, 'ban'); assert.ok(W.acc(2).ban_ok); assert.match(W.acc(2).ban_why, /permanent/); assert.deepStrictEqual(held(W), [px]);
  assert.deepStrictEqual(W.on(1), [1, 3, 5]); assert.strictEqual(W.launches, 1, '밴된 계정은 한 번도 안 켜 봐요'); assert.strictEqual(W.prof(2).name, 'BAN 1-002'); assert.ok(!W.prof(2).relaunch);
  V.ACTIONS['accounts/state']({ id: 5, state: 'done' }, W.t); W.marks[5] = PERM; W.run(4); assert.strictEqual(W.acc(5).state, 'done', '완료는 완료로 둬요'); assert.ok(W.acc(5).vban);
  assert.strictEqual(V.view(W.t).probe.n, 3); W.marks = null; W.run(2); assert.ok(W.acc(2).vban, '예전 루아가 보낸 목록으로는 안 바꿔요');
});

test('Violet 정지 표시: 게임 안에 있는 계정이 여럿 정지로 읽히면 잘못 읽은 것이라 아무것도 안 해요', () => {
  V.reset(); const W = helped(8, 12, 4); W.run(2); W.open(1, 1); W.run(6); W.marks = {}; for (let i = 1; i <= 8; i++) W.marks[i] = { ban_ready: true, message: 'x' };
  W.run(3); assert.ok(!V.view(W.t).probe.ok); assert.strictEqual(W.on(1).length, 4); assert.ok(!V.view(W.t).accounts.some((a) => a.state === 'ban'));
});

test('Violet 정지 표시: 한꺼번에 20개 넘게 새로 정지로 읽히면 확정하지 않아요', () => {
  V.reset(); const W = helped(40, 12, 2); W.run(2); W.open(1, 1); W.run(4); W.marks = {}; for (let i = 5; i <= 30; i++) W.marks[i] = PERM; W.run(2);
  assert.ok(!V.view(W.t).probe.ok); assert.strictEqual(V.view(W.t).probe.n, 26); assert.ok(!V.view(W.t).accounts.some((a) => a.state === 'ban'));
});

test('밴 계정 지우기: 타워가 알아챈 밴을 확정한 것만, 새 루아가 하나씩 지우고, 기록과 격리는 남아요', () => {
  V.reset(); const W = helped(8, 12, 3); W.broken.add(2); W.broken.add(3); W.run(2); W.open(1, 1); W.run(26); assert.deepStrictEqual([2, 3].map((i) => W.acc(i).state), ['ban', 'ban']); const h = held(W).length; assert.strictEqual(h, 2);
  const del = (...ids) => V.ACTIONS['accounts/delete']({ ids }, W.t); assert.throws(() => del(2, 3), /지울 수 있는/, '의심은 안 돼요'); V.ACTIONS['accounts/banall']({ ids: [2, 3] }, W.t); V.ACTIONS['accounts/state']({ id: 8, state: 'ban' }, W.t);
  assert.throws(() => del(1, 4, 8), /지울 수 있는/, '켜진 계정 · 대기 계정 · 손으로 표시한 밴은 안 돼요'); assert.strictEqual(del(1, 2, 8).n, 1); W.run(3); assert.ok(W.prof(2), '예전 루아로는 안 지워요');
  W.v = '0.9.1'; W.prof(2).relaunch = true; W.run(3); assert.ok(!W.prof(2)); const no = () => V.view(W.t).jobs.filter((x) => x.op === 'norelaunch' && /^1-002/.test(x.label)).length, n = no(); W.run(4); assert.strictEqual(no(), n, '없는 계정에는 일을 안 맡겨요'); assert.ok(W.prof(3) && W.prof(8) && W.prof(1)); const a = W.acc(2); assert.ok(a.gone && !a.del && a.state === 'ban' && !a.can_del); assert.strictEqual(held(W).length, h);
  W.refuse = new Set([3]); del(3); W.run(8); assert.ok(W.prof(3)); assert.ok(!W.acc(3).del && W.acc(3).del_err, '3번 안 되면 멈추고 이유를 남겨요'); assert.strictEqual(V.view(W.t).jobs.filter((x) => x.op === 'delete' && !x.ok).length, 3);
});

test('맡긴 일과 그 결과를 남겨서, Violet이 거절한 이유를 볼 수 있어요', () => {
  V.reset(); const W = helped(3, 9, 2); W.run(2); W.open(1, 1); W.run(4); const J = V.view(W.t).jobs; assert.ok(!J.some((x) => /자동 다시 켜기/.test(x.label))); assert.ok(J.length >= 3 && J.every((x) => !('key' in x))); assert.ok(J.some((x) => x.op === 'launch' && x.ok && /^1-002/.test(x.label)));
  W.refuse = new Set([3]); V.ACTIONS['accounts/state']({ id: 1, state: 'done' }, W.t); W.run(5);   // 3번이 자리에 앉는데 Violet이 맞추기를 거절
  const bad = V.view(W.t).jobs.filter((x) => x.ok === false); assert.ok(bad.some((x) => x.op === 'set' && /^1-003/.test(x.label) && x.why === 'busy'), JSON.stringify(bad)); assert.ok(!W.prof(3).running);
});

test('켜기가 「This account is banned」로 안 되면 바로 밴 확정하고, 바꾸기는 안 멈춰요', () => {
  V.reset(); const W = helped(3, 9, 2); W.run(2); W.open(1, 1); while (!W.prof(2).running) W.tick(); W.close(2); W.run(1);
  V.tick({ me: 1, uid: '1', v: '0.9.0', results: [{ op: 'launch', key: 'x', profile_id: 2, ok: false, error: 'failed', message: "This account is banned. Change the profile's email or password to launch it again." }] }, W.t);
  assert.strictEqual(W.acc(2).state, 'ban'); assert.ok(W.acc(2).ban_ok && W.acc(2).vban); assert.ok(!V.view(W.t).swap.held); W.run(5); assert.deepStrictEqual(W.on(1), [1, 3]);
});

test('바꾸기: 15레벨 찍은 계정이 기다리면 레벨이 낮은 게임부터 PC마다 하나씩 내리고 넣어요. 내린 계정은 대기로 남아요', () => {
  const { W, old } = swapWorld(5), was = [...W.on(1), ...W.on(2)]; was.forEach((id, i) => { W.sess[id] = { level: 5 + i, map: FIELD, char: 'c' + id }; }); W.launches = 0;
  for (let i = 0; i < 40 * 6; i++) { W.tick(); for (const pc of [1, 2]) assert.ok(W.on(pc).length >= 3 && W.on(pc).length <= 4, 'PC마다 하나씩만'); }
  const now = [...W.on(1), ...W.on(2)]; assert.strictEqual(now.length, 8); assert.ok(old.every((id) => now.includes(id))); assert.deepStrictEqual(was.filter((id) => now.includes(id)), was.slice(5), '높은 레벨은 그대로');
  for (const id of was.slice(0, 5)) assert.strictEqual(W.acc(id).state, 'new'); assert.strictEqual(W.launches, 5, '다 바꾸면 멈춰요'); assert.deepStrictEqual(held(W), []); assert.strictEqual(V.view(W.t).swap.left, 0); assert.deepStrictEqual(V.view(W.t).offs, []);
});

test('바꾸기: 새로 넣은 15레벨 계정이 여러 개 밴 의심이면 멈춰서 잘 돌던 게임을 지켜요', () => {
  const { W, old } = swapWorld(6); for (const id of old) W.broken.add(id); W.run(50); const left = W.on(1).length + W.on(2).length;
  assert.ok(old.filter((id) => W.acc(id).state === 'ban').length >= 3); assert.ok(V.view(W.t).swap.held); assert.ok(left >= 3, '남은 게임 ' + left); assert.ok(W.on(1).length >= 1 && W.on(2).length >= 1);
});

test('22레벨을 찍었을 때 15레벨부터 72시간이 이미 지났으면 안 닫고 이어 해요', () => {
  V.reset(); const W = helped(3, 9, 1); W.run(2); W.open(1, 1); W.run(1); W.sess[1] = { level: 15, map: FIELD, char: 'A' }; W.run(1);
  W.t += 73 * 60 * MIN; W.run(3); W.sess[1] = { level: 22, map: FIELD, char: 'A' }; W.run(6); assert.strictEqual(W.acc(1).state, 'run'); assert.deepStrictEqual(W.on(1), [1]);
});

test('22레벨 3개 + 마을 20분 → 완료, 자리는 다음 계정이 이어받아요. 첫 15레벨을 기억해요', () => noRest(() => {
  V.reset(); const W = helped(2, 2, 1); W.run(2); W.open(1, 1); W.run(1);
  W.sess[1] = { level: 15, map: FIELD, char: 'A' }; W.tick(); const at15 = Date.parse(W.acc(1).first15_at);
  assert.ok(Math.abs(at15 - W.t) <= 10000); 
  W.sess[1] = { level: 22, map: TOWN, char: 'A' }; W.run(30); assert.strictEqual(W.acc(1).state, 'run', '하나만 22면 마을에 있어도 완료가 아니에요');
  W.sess[1] = { level: 22, map: FIELD, char: 'B' }; W.run(1);
  W.sess[1] = { level: 22, map: FIELD, char: 'C' }; W.run(30); assert.strictEqual(W.acc(1).state, 'run', '사냥터에서는 완료가 아니에요');
  W.sess[1] = { level: 22, map: TOWN, char: 'C' }; W.run(15); W.sess[1] = { level: 22, map: FIELD, char: 'C' }; W.run(1);
  W.sess[1] = { level: 22, map: TOWN, char: 'C' }; W.run(19); assert.strictEqual(W.acc(1).state, 'run', '맵이 바뀌면 처음부터 다시 세요');
  W.run(2); assert.strictEqual(W.acc(1).state, 'done'); W.run(4); assert.deepStrictEqual(W.on(1), [2]); assert.strictEqual(Date.parse(W.acc(1).first15_at), at15);
  assert.ok(!V.view(W.t).proxies.some((x) => x.hold), '완료는 프록시를 격리하지 않아요');
}));

test('정지 확인: 볼 이름을 같이 알려 주고, 밴 의심이 생기면 그 계정만 봐요', () => {
  V.reset(); let t = T0; const tag = (i) => '1-' + String(i).padStart(3, '0'), db = Object.fromEntries([1, 2, 3, 4].map((i) => [i, { id: i, order: i, name: '22 ' + tag(i), tag: tag(i), chars: {}, state: 'rest' }])), f = path.join(process.env.DATA_DIR, 'vcw.json'), put = (o) => { fs.writeFileSync(f, JSON.stringify({ pcs: [{ no: 1, seats: 2 }], accounts: db, strays: true, offs: [], hunt: { since: 1, m: {} }, ...o })); V.load(); };
  db[4].state = 'ban'; db[4].ban_ok = true; put({}); const ask = (x) => V.ACTIONS.agent({ v: '1.1.2', on: false, look: true, ...x }, t), web = () => V.view(t).web;
  let j = ask(); assert.deepStrictEqual([j.look, !!j.part, j.names], [true, false, ['22 1-001', '22 1-002', '22 1-003']], '확정한 밴은 안 물어봐요'); ask({ marks: { seen: ['22 1-001', '22 1-002', '22 1-003'], bans: [], total: 4 } });
  t += 4 * MIN; assert.strictEqual(ask().look, false); Object.assign(db[2], { state: 'ban', name: 'BAN? 1-002', ban_at: new Date(t - 1000).toISOString(), ban_why: '켜기를 3번 보냈는데 게임이 안 나타남' }); put({});
  j = ask(); assert.deepStrictEqual([j.look, j.part, j.names], [true, true, ['BAN? 1-002']]); ask({ marks: { part: true, seen: ['BAN? 1-002'], bans: [['BAN? 1-002', '영구 정지 · 1월 2일']], total: 4 } });
  assert.ok(V.view(t).accounts.find((a) => a.id === 2).ban_ok); assert.deepStrictEqual([web().n, web().total], [3, 4], '다 본 숫자는 그대로'); t += 4 * MIN; assert.strictEqual(ask().look, false); t += 23 * MIN; j = ask(); assert.deepStrictEqual([j.look, j.part], [true, false], '다 보는 것은 그대로 30분마다'); V.reset();
});

test('에이전트를 새로 설치하면 기다리지 않고 바로 정지 확인을 해 봐요', () => {
  const W = world(6, 6); V.ACTIONS['pcs/save']({ no: 1, seats: 2 }, W.t); W.open(1, 1); W.run(3); let t = W.t; const ask = (v, x) => V.ACTIONS.agent({ v, on: false, look: true, ...x }, t);
  ask('1.1.0'); t += 31000; ask('1.1.0', { marks: { why: '계정 목록이 안 보여요' } }); t += 31000; assert.ok(!ask('1.1.0').look, '방금 실패했으면 쉬어요'); t += 31000; assert.ok(ask('1.1.1').look); t += 31000; assert.ok(!ask('1.1.1').look);
});

test('5분 안에 못 들어가면 같은 프록시로 껐다 켜요. 프록시를 바꾸거나 격리하지 않아요', () => {
  V.reset(); const W = helped(4, 6, 2); W.run(2); W.open(1, 1); W.login = (id) => id !== 2; while (!W.prof(2).running) W.tick(); const px = W.prof(2).proxy_id, n = W.launches;
  W.run(4.5); assert.strictEqual(W.launches, n, '5분은 기다려요'); W.run(4); assert.strictEqual(W.acc(2).state, 'run'); assert.ok(W.launches === n + 1 && W.prof(2).running); assert.strictEqual(W.prof(2).proxy_id, px); assert.deepStrictEqual(held(W), []);
  W.login = () => true; W.run(20); assert.ok(W.acc(2).in_game); assert.deepStrictEqual(held(W), []); assert.strictEqual(W.prof(2).proxy_id, px); assert.ok(!W.pc(1).stuck);
});

test('같은 프록시로 3번 못 들어가면 밴 의심: 그 프록시만 격리, 자리는 다음 계정, 확정하거나 되돌려요', () => {
  V.reset(); const W = helped(4, 9, 2); W.run(2); W.open(1, 1); W.login = (id) => id !== 2; const used = new Set();
  for (let i = 0; i < 240 && W.acc(2).state !== 'ban'; i++) { W.tick(); if (W.prof(2).running) used.add(W.prof(2).proxy_id); }
  assert.strictEqual(W.acc(2).state, 'ban'); assert.strictEqual(used.size, 1); assert.deepStrictEqual(held(W), [...used]); W.run(2); assert.deepStrictEqual(W.on(1), [1, 3]); assert.strictEqual(W.prof(2).name, 'BAN? 1-002');
  V.ACTIONS['accounts/state']({ id: 2, state: 'ban' }, W.t); W.run(2); assert.ok(W.acc(2).ban_ok); assert.strictEqual(W.prof(2).name, 'BAN 1-002'); assert.match(V.view(W.t).proxies.find((x) => x.hold).hold.why, /^밴: /); assert.deepStrictEqual(W.on(1), [1, 3]);
  V.ACTIONS['accounts/state']({ id: 2, state: 'new' }, W.t); assert.strictEqual(W.acc(2).state, 'new'); assert.ok(!W.acc(2).ban_ok); assert.deepStrictEqual(held(W), []);
});

test('창이 자꾸 꺼져도 끝없이 다시 켜지 않고, 두 번씩 세 차례만 켜 봐요', () => {
  V.reset(); const W = helped(3, 8, 2); W.run(2); W.open(1, 1); W.login = (id) => id !== 2; let n = 0;
  for (let i = 0; i < 1500 && W.acc(2).state !== 'ban'; i++) { W.tick(3000); if (W.prof(2).running) { n++; W.beat(2); W.tick(10000); W.close(2); } }
  assert.strictEqual(W.acc(2).state, 'ban'); assert.strictEqual(n, 6); W.run(2); assert.deepStrictEqual(W.on(1), [1, 3]);
});

test('Violet 목록이 잘려도 연락하는 게임은 켜진 걸로 보고, 나머지 자리를 채우고, 완료도 알아봐요', () => noRest(() => {
  const cap = V.RULE.cap; V.RULE.cap = 6;
  try {
    for (const self of [false, true]) {
      V.reset(); const W = world(40, 40); W.self = self; for (const no of [1, 2, 3]) pcSave({ no, seats: 4 }); W.seat(1, 1); W.run(5); for (const no of [2, 3]) { W.open(W.pc(no).first.id, no); W.run(5); }
      for (const no of [1, 2, 3]) { assert.strictEqual(W.on(no).length, 4, 'PC ' + no); assert.ok(W.max[no] <= 4); assert.ok(W.pc(no).live); assert.strictEqual(W.pc(no).games, 4); }
      const n = W.launches; W.run(20); assert.strictEqual(W.launches, n, '켜진 게임을 또 켜려 하지 않아요'); assert.deepStrictEqual(held(W), []);
      if (!self) continue;
      const id = W.on(3)[3]; for (const c of ['A', 'B', 'C']) { W.sess[id] = { level: 22, map: FIELD, char: c }; W.run(1); } W.sess[id].map = TOWN; W.run(24); assert.strictEqual(W.acc(id).state, 'done'); assert.ok(!W.on(3).includes(id)); assert.strictEqual(W.on(3).length, 4);
      const z = W.on(3)[1]; W.dead.add(z); W.run(12); W.dead.clear(); W.run(6); assert.ok(W.on(3).includes(z)); assert.strictEqual(W.pc(3).games, 4, '목록에 없고 루아도 멈춘 게임은 껐다 켜요'); assert.ok(W.launches > n + 1);
    }
  } finally { V.RULE.cap = cap; }
}));

test('놀던 계정이 꺼지고 켜도 안 나타나면 밴 의심, 자리는 다음 계정 (여러 개가 한꺼번에 그래도), 한꺼번에 확정해요', () => {
  V.reset(); const W = helped(16, 30, 6); W.run(2); W.open(1, 1); W.run(6); assert.strictEqual(W.on(1).length, 6); const gone = W.on(1).slice(1, 6);
  for (const id of gone) { W.broken.add(id); W.close(id); } const wait = new Set();
  for (let i = 0; i < 40 * 6; i++) { W.tick(); for (const id of gone) if (W.acc(id).state === 'run' && W.acc(id).noshow === 2 && /한 번 더/.test(W.acc(id).wait)) wait.add(id); } assert.strictEqual(wait.size, 5, '2번 뒤에는 쉬었다가 한 번 더');
  for (const id of gone) { assert.strictEqual(W.acc(id).state, 'ban'); assert.match(W.acc(id).ban_why, /안 나타남/); } assert.strictEqual(W.on(1).length, 6); assert.strictEqual(held(W).length, 5); assert.ok(!W.pc(1).stuck);
  assert.strictEqual(V.ACTIONS['accounts/banall']({ ids: [...gone, 1] }, W.t).n, 5); assert.ok(gone.every((id) => W.acc(id).ban_ok)); assert.strictEqual(W.acc(1).state, 'run');
});

test('켜기는 2번 이어서, 안 나타나면 10분 뒤 한 번 더. 그때 켜지면 밴 의심이 아니에요', () => {
  V.reset(); const W = helped(6, 12, 2); W.run(2); W.open(1, 1); W.run(6); assert.deepStrictEqual(W.on(1), [1, 2]);
  const at = []; let n = W.launches; W.broken.add(2); W.close(2); const watch = (m) => { for (let i = 0; i < m * 6; i++) { W.tick(); while (n < W.launches) { n++; at.push(W.t); } } };
  watch(12); assert.strictEqual(at.length, 2, '10분이 되기 전에는 2번만'); assert.strictEqual(W.acc(2).state, 'run'); assert.ok(at[1] - at[0] >= 5 * MIN && at[1] - at[0] < 6 * MIN); V.flush(); V.reset(); V.load();   // 서버가 다시 켜져도 기억해요
  W.broken.clear(); watch(6); assert.strictEqual(at.length, 3); assert.ok(at[2] - at[1] >= 10 * MIN && at[2] - at[1] < 11.5 * MIN, String((at[2] - at[1]) / MIN)); assert.strictEqual(W.acc(2).state, 'run'); assert.ok(W.acc(2).in_game && !W.acc(2).noshow); assert.deepStrictEqual(held(W), []);
  W.broken.add(2); W.close(2); watch(26); assert.strictEqual(at.length - 3 >= 3, true); assert.strictEqual(W.acc(2).state, 'ban'); assert.match(W.acc(2).ban_why, /3번 보냈는데/);
});

test('밴 의심이 된 뒤에 늦게라도 게임이 뜨면 저절로 풀어요: 자리가 있으면 그 자리로, 없으면 대기로. 형이 확정한 밴은 그대로', () => {
  V.reset(); const W = helped(8, 20, 3); W.broken.add(2); W.broken.add(3); W.run(2); W.open(1, 1); W.run(26); const sus = () => V.view(W.t).accounts.filter((a) => a.state === 'ban').map((a) => a.id);
  assert.deepStrictEqual(sus(), [2, 3]); assert.strictEqual(held(W).length, 2); assert.strictEqual(W.on(1).length, 3); const stay = W.on(1);
  W.broken.clear(); W.open(2, 1); W.self = true; W.sess[2] = { level: 5, map: FIELD, char: 'x' }; W.tick(); assert.deepStrictEqual(sus(), [3]); assert.strictEqual(held(W).length, 1, '그 프록시 격리도 풀어요'); assert.strictEqual(W.acc(2).state, 'new', '자리가 다 찼으면 대기로');
  W.run(4); assert.deepStrictEqual(W.on(1), stay, '돌고 있던 게임은 그대로'); assert.strictEqual(W.max[1] <= 4, true); assert.strictEqual(W.acc(2).running, false);
  pcSave({ no: 1, seats: 5 }, W.t); W.open(3, 1); W.tick(); assert.deepStrictEqual([W.acc(3).state, W.acc(3).pc, W.acc(3).ban_why], ['run', 1, null]); assert.deepStrictEqual(held(W), []); W.run(6); assert.ok(W.on(1).includes(3)); assert.strictEqual(W.on(1).length, 5);
  V.ACTIONS['accounts/state']({ id: 3, state: 'ban' }, W.t); W.tick(); assert.deepStrictEqual([W.acc(3).state, W.acc(3).ban_ok], ['ban', true], '형이 확정한 밴은 안 풀어요');
});

test('에이전트: 이름 뒤에 T 번호가 붙은 새 계정도 맡겨요', () => {
  V.reset(); const W = helped(1, 14, 1), ask = (b) => V.ACTIONS.agent({ v: '1', on: true, ...b }, W.t), go = (m) => { for (let i = 0; i < m * 2; i++) { W.run(0.5); ask({ on: false }); } }; V.ACTIONS['tower/pause']({ on: true }, W.t);
  W.profiles.push({ id: 500, name: 'ab***@example.com', running: false, relaunch: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' }); W.run(1); V.ACTIONS['accounts/keep']({ ids: [1] }, W.t); V.ACTIONS['tower/pause']({ on: false }, W.t); go(6);
  const j = ask(); assert.ok(j.todo, j.note); assert.match(j.todo.name, /^1-\d{3} T-\d+$/); assert.strictEqual(j.todo.name, W.prof(500).name); assert.strictEqual(j.pcs[0].sample, j.todo.name);
});

test('에이전트: 게임이 없는 PC의 준비된 첫 계정을 하나씩 맡기고, 켜지면 그만. 안 되면 쉬었다가 다시', () => {
  V.reset(); const W = helped(8, 14, 2), ask = (b) => V.ACTIONS.agent({ v: '1', on: true, ...b }, W.t); const go = (m) => { for (let i = 0; i < m * 2; i++) { W.run(0.5); ask({ on: false }); } }; pcSave({ no: 2, seats: 2 }, W.t); W.run(1);
  assert.strictEqual(ask().todo, null, '처음 2분은 기다려요'); go(1); assert.strictEqual(ask({ on: false }).todo, null); go(1.5); const a = ask().todo;
  assert.deepStrictEqual([a.pc, a.name], [1, '1-001']); assert.strictEqual(a.proxy, W.acc(1).proxy); const b = ask().todo; assert.deepStrictEqual([b.pc, b.name], [2, '2-001'], '맡긴 일은 또 안 줘요'); assert.strictEqual(ask().todo, null);
  W.open(1, 1); assert.strictEqual(ask({ done: { key: a.key, state: 'ok' } }).todo, null); ask({ done: { key: b.key, state: 'fail', why: '못 찾음' } }); assert.deepStrictEqual(V.view(W.t).agent.fails, [{ pc: 2, why: '못 찾음' }]);
  go(4); assert.strictEqual(W.on(1).length, 2, '첫 게임이 들어가면 나머지는 타워가'); assert.strictEqual(ask().todo, null, '5분은 쉬어요'); go(1.5); const c = ask().todo; assert.deepStrictEqual([c.pc, c.name], [2, '2-001']); W.open(2, 2); ask({ done: { key: c.key, state: 'ok' } });
  go(4); assert.strictEqual(W.on(2).length, 2); assert.match(ask().note, /모든 PC가 켜져/); { const q = V.ACTIONS['accounts/state']({ id: 1, state: 'done' }, W.t); assert.ok(q.ok); W.run(4); const s = ask().pcs; for (const x of s) { const a = V.view(W.t).accounts.find((y) => y.name === x.sample); assert.ok(a && !a.running, x.no + ' ' + x.sample + ': 시험은 꺼진 계정으로'); } } assert.deepStrictEqual(V.view(W.t).agent.fails, []); assert.deepStrictEqual(V.view(W.t).accounts.filter((x) => x.state === 'ban'), []);
});

test('에이전트: 살아 있는 게임이 하나도 없으면 프록시가 붙은 완료 계정으로 준비하고, 첫 게임들이 들어가면 꺼요', () => {
  V.reset(); const W = world(8, 14); W.prof(1).proxy_id = 51; W.prof(1).name = '1-901'; W.open(1, 1); W.tick(); V.ACTIONS['accounts/state']({ id: 1, state: 'done' }, W.t); W.run(3); W.close(1); W.tick(); assert.strictEqual(W.acc(1).running, true, '연락할 게임이 없으면 꺼진 줄 몰라요');
  pcSave({ no: 1, seats: 2 }, W.t); pcSave({ no: 2, seats: 2 }, W.t); const ask = (b) => V.ACTIONS.agent({ v: '1', on: true, ...b }, W.t); const go = (m) => { for (let i = 0; i < m * 2; i++) { W.run(0.5); ask({ on: false }); } }; go(4); let j = ask();
  assert.deepStrictEqual([j.todo.pc, W.acc(1).state], [1, 'done']); assert.match(j.todo.name, /1-901$/); W.open(1, 1); assert.strictEqual(ask({ done: { key: j.todo.key, state: 'ok' } }).todo, null); W.run(1); assert.deepStrictEqual(V.view(W.t).lost, []);
  const got = {}; for (let i = 0; i < 12 * 6; i++) { W.tick(); if (i % 3) continue; j = ask(); while (j.todo) { got[j.todo.pc] = j.todo.name; W.open(W.profiles.find((p) => p.name === j.todo.name).id, j.todo.pc); j = ask({ done: { key: j.todo.key, state: 'ok' } }); } }
  assert.deepStrictEqual(got, { 1: '1-001', 2: '2-001' }); assert.strictEqual(W.acc(1).running, false, '준비용은 껐어요'); assert.strictEqual(W.acc(1).state, 'done'); assert.strictEqual(W.on(1).length, 2); assert.strictEqual(W.on(2).length, 2);
});

test('통계: 사냥터마다 머문 시간 · 레벨업 · 메소 · 주운 주문서 · 다른 유저 수를 쌓고, 마을과 맵을 옮긴 사이는 안 세요', () => {
  V.reset(); let t = T0; V.ACTIONS['pcs/save']({ no: 1, seats: 2 }, t); const W = world(2, 2); W.open(1, 1); W.run(1); t = W.t; const H = 20 * 1000, CAVE = 105040303;
  const beat = (self, bag) => { t += H; V.tick({ me: 1, uid: '1', v: '0.12.0', self: { in_game: true, char: 'c1', channel: 1, ...self }, ...(bag ? { bag: { char: 'c1', ...bag } } : {}) }, t); }, sc = (n) => ({ tab: 2, id: 2040000, name: 'Gloves Crit. Rate Scroll: Greater', n });
  const map = (n) => V.view(t).stat.maps.find((x) => x.n === n), name = V.view(t).accounts.find((a) => a.id === 1).map_name; assert.ok(name);
  const t0 = Object.values(map(name).lv).reduce((s, x) => s + x[0], 0);
  beat({ level: 15, map: FIELD, ppl: 0 }, { meso: 1000, items: [sc(1)] }); for (let i = 0; i < 5; i++) beat({ level: 15, map: FIELD, ppl: 0 }); beat({ level: 16, map: FIELD, ppl: 0 }, { meso: 4000, items: [sc(3)] });
  let m = map(name); assert.deepStrictEqual(m.lv[15], [120, 1]); assert.ok(m.lv[15][0] + t0 > 0); assert.deepStrictEqual(m.drop, { 'Gloves Crit. Rate Scroll: Greater': 2 }); assert.strictEqual(m.meso, null, '10분은 재야 보여요'); assert.strictEqual(m.ppl, 0);
  const go = (ppl, gain, n) => { let meso = 1e6; beat({ level: 16, map: FIELD, ppl }, { meso, items: [] }); for (let i = 0; i < n; i++) { beat({ level: 16, map: FIELD, ppl }); beat({ level: 16, map: FIELD, ppl }); meso += gain; beat({ level: 16, map: FIELD, ppl }, { meso, items: [] }); } };
  go(0, 300, 40); go(7, 100, 40); m = map(name); assert.ok(m.meso > 11000 && m.meso < 14500, String(m.meso)); assert.ok(m.crowd[0] > 17500 && m.crowd[6] === 6000, JSON.stringify(m.crowd)); const c = V.view(t).stat.crowd; assert.ok(c[0].rate > 1.3 && c[5].rate < 0.6, JSON.stringify(c)); assert.strictEqual(c[2].rate, null);
  const was = JSON.stringify(m.meso); beat({ level: 16, map: TOWN, ppl: 30 }, { meso: 9e6, items: [sc(5)] }); beat({ level: 16, map: TOWN, ppl: 30 }, { meso: 99e6, items: [sc(9)] }); beat({ level: 16, map: FIELD, ppl: 0 }, { meso: 199e6, items: [sc(9)] });
  assert.strictEqual(JSON.stringify(map(name).meso), was); assert.strictEqual(map(name).drop['Gloves Crit. Rate Scroll: Greater'], 2); assert.ok(V.view(t).stat.maps.some((x) => x.town && x.lv[16]));
  beat({ level: 21, map: FIELD }); const top = map(name).top; beat({ level: 22, map: FIELD }); assert.strictEqual(map(name).top, top + 1);
});

test('통계: 남은 계정이 모두 22레벨이 되는 때를 어림해요', () => {
  V.reset(); const W = world(30, 40); for (const n of [1, 2]) V.ACTIONS['pcs/save']({ no: n, seats: 5 }, W.t); assert.deepStrictEqual(V.view(W.t).stat.pace, { n: 0 });
  const t = W.t, db = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, { id: i + 1, order: i, name: 'x', chars: {}, state: 'new' }])), iso = (x) => new Date(x).toISOString(), H = 3600000;
  for (let i = 1; i <= 10; i++) Object.assign(db[i], { state: 'rest', started_at: iso(t - 20 * H), first15_at: iso(t - 17 * H), chars: { a: { max: 22, done_at: iso(t - 10 * H) } } });   // 켜고 10시간, 15레벨부터 7시간
  for (let i = 11; i <= 20; i++) Object.assign(db[i], { state: 'run', pc: i % 2 + 1, started_at: iso(t - 4 * H), chars: { a: { max: 12 } } });
  fs.writeFileSync(path.join(process.env.DATA_DIR, 'vcw.json'), JSON.stringify({ pcs: [{ no: 1, seats: 5 }, { no: 2, seats: 5 }], accounts: db, strays: true, offs: [] })); V.load();
  const p = V.view(t).stat.pace; assert.deepStrictEqual([p.full_min, p.from15_min, p.run_end, p.end], [600, 420, iso(t + 6 * H), iso(t + 16 * H)]); V.reset();
});

test('통계: 처음 켤 때 쉬는 계정이 마지막으로 있던 사냥터를 22레벨 찍은 곳으로 넣고, 다시 켜도 또 세지 않아요', () => {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'vcw-hunt-')), file = path.join(dir, 'vcw.json'), acc = (id, state, map) => ({ id, order: id, name: 'x', chars: { a: { max: 22 } }, state, map });
  fs.writeFileSync(file, JSON.stringify({ strays: true, offs: [], accounts: { 1: acc(1, 'rest', FIELD), 2: acc(2, 'rest', FIELD), 3: acc(3, 'rest', TOWN), 4: acc(4, 'new', FIELD) } }));
  const run = () => JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', "const V=require(" + JSON.stringify(path.join(__dirname, '..', 'server.js')) + ");V.flush&&V.flush();console.log(JSON.stringify(V.statView(Date.now())));process.exit(0)"], { env: { ...process.env, DATA_DIR: dir } }).toString());
  const one = run(); assert.deepStrictEqual(one.maps.map((m) => m.top), [2]); assert.ok(one.since); if (fs.readFileSync(file, 'utf8').includes('"hunt"')) assert.deepStrictEqual(run().maps.map((m) => m.top), [2]); else assert.fail('적어 둬야 해요');
});

test('MapleTile: 숨어서 기다리는 PC만 켜고 끌 수 있고, 한 번 받아 가면 되풀이하지 않고, 1분이 지난 것은 버려요', () => {
  V.reset(); let t = T0; for (const no of [1, 2, 3]) V.ACTIONS['pcs/save']({ no, seats: 2 }, t); const ask = (pc, o = {}) => V.tilePoll(new URLSearchParams({ pc, id: 'a' + pc, shown: 0, games: 0, done: 0, ...o }).toString(), t), tile = (no) => V.view(t).pcs.find((p) => p.no === no).tile;
  assert.throws(() => V.ACTIONS['tile/show']({ on: true }, t), /기다리는 MapleTile이 없어요/); assert.strictEqual(ask(9), 'nopc'); assert.strictEqual(ask('x'), 'nopc'); assert.strictEqual(ask(1), 'ok'); assert.strictEqual(ask(2), 'ok'); assert.strictEqual(tile(3), null);
  assert.throws(() => V.ACTIONS['tile/show']({ no: 3 }, t), /PC 3의 MapleTile이 꺼져 있어요/); V.ACTIONS['tile/show']({ no: 1, on: true }, t); assert.strictEqual(tile(1).wait, true); assert.strictEqual(ask(2), 'ok', '다른 PC는 안 켜져요');
  const r = ask(1); assert.match(r, /^show \d+$/); assert.strictEqual(ask(1), r, '했다고 할 때까지 같은 번호'); assert.strictEqual(ask(1, { done: r.split(' ')[1], shown: 1, games: 9 }), 'ok'); assert.deepStrictEqual(tile(1), { shown: true, games: 9, dup: false, wait: false });
  assert.strictEqual(V.ACTIONS['tile/show']({ on: false }, t).n, 2); const h = ask(1); assert.match(h, /^hide \d+$/); assert.notStrictEqual(h.split(' ')[1], r.split(' ')[1]); t += 61000; assert.strictEqual(tile(2), null, '연락이 끊기면 안 보여요'); assert.strictEqual(ask(2), 'ok', '오래된 버튼은 버려요');
  ask(3); t += 3000; ask(3, { id: 'b' }); assert.strictEqual(tile(3).dup, false, '껐다 다시 켠 것'); t += 2000; ask(3); t += 1000; ask(3, { id: 'b' }); assert.strictEqual(tile(3).dup, true, '두 대'); t += 16000; ask(3); assert.strictEqual(tile(3).dup, false);
  const z = V.tileZip('https://x.example'); assert.ok(z.includes('MapleTile/MapleTile.exe') && z.includes(fs.readFileSync(path.join(__dirname, '../mapletile/MapleTile.exe'))));
});

test('에이전트 정지 확인: Violet에 영구 정지로 나온 계정을 확정해요. 평소 30분마다, 밴 의심이 새로 생기면 바로, 안 되면 10분 뒤', () => {
  const W = world(6, 6); V.ACTIONS['pcs/save']({ no: 1, seats: 2 }, W.t); W.open(1, 1); W.run(3); let t = W.t; const ask = (x) => V.ACTIONS.agent({ v: '1.1.0', on: false, look: true, ...x }, t), acc = (id) => V.view(t).accounts.find((a) => a.id === id), nm = (id) => acc(id).name, all = () => V.view(t).accounts.map((a) => a.name);
  assert.strictEqual(V.ACTIONS.agent({ v: '1.0.2', on: false }, t).look, false, '예전 에이전트에는 안 시켜요'); assert.throws(() => V.ACTIONS['agent/look']({}, t), /1\.1\.0/);
  assert.strictEqual(ask().look, true); assert.strictEqual(ask().look, false, '보는 동안은 또 안 시켜요'); const r = ask({ marks: { seen: [...all(), 'X 9-999'], bans: [['X 9-999', '영구 정지']], total: 6 } }); assert.strictEqual(r.look, false); assert.deepStrictEqual([V.view(t).web.ok, V.view(t).web.bans, V.view(t).web.on], [true, 1, true]);
  t += 29 * MIN; assert.strictEqual(ask().look, false); t += 2 * MIN; assert.strictEqual(ask().look, true); ask({ marks: { why: 'Violet 화면이 달라요', seen: [], bans: [] } }); assert.match(V.view(t).web.why, /달라요/); t += 9 * MIN; assert.strictEqual(ask().look, false); t += 2 * MIN; assert.strictEqual(ask().look, true); ask({ marks: { seen: all(), bans: [] } });
  const play = V.view(t).accounts.find((a) => a.in_game), idle = V.view(t).accounts.find((a) => a.state === 'new' && !a.running); V.ACTIONS['agent/look']({}, t); assert.strictEqual(ask().look, true);
  ask({ marks: { seen: all(), bans: [[play.name, '영구 정지 · 1월 1일'], [idle.name, '영구 정지 · 1월 1일']] } }); assert.strictEqual(acc(play.id).state, play.state, '게임 중인 계정은 그대로'); assert.deepStrictEqual([acc(idle.id).state, acc(idle.id).ban_ok], ['ban', true]); assert.match(acc(idle.id).ban_why, /영구 정지 · 1월 1일/);
});

test('에이전트 정지 확인: 밴 의심은 바로 봐서 확정하고, 루아 목록에 표시가 없어도 안 지워져요. 20개 넘게 나오면 형이 눌러야 확정돼요', () => {
  V.reset(); let t = T0; const iso = (x) => new Date(x).toISOString(), db = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, { id: i + 1, order: i, name: (i ? '22 ' : 'BAN? ') + '1-' + String(i + 1).padStart(3, '0'), tag: '1-' + String(i + 1).padStart(3, '0'), chars: {}, state: 'rest' }]));
  fs.writeFileSync(path.join(process.env.DATA_DIR, 'vcw.json'), JSON.stringify({ pcs: [{ no: 1, seats: 2 }], accounts: db, strays: true, offs: [], holds: { '1.1.1.1:80': { at: iso(t), why: '밴 의심: 1-001', account: 1 } }, hunt: { since: 1, m: {} } })); V.load();
  const ask = (x) => V.ACTIONS.agent({ v: '1.1.0', on: false, look: true, ...x }, t), acc = (id) => V.view(t).accounts.find((a) => a.id === id), all = () => V.view(t).accounts.map((a) => a.name); ask(); ask({ marks: { seen: all(), bans: [] } });
  t += 4 * MIN; Object.assign(db[1], { state: 'ban', ban_at: iso(t - MIN), ban_why: '켜기를 3번 보냈는데 게임이 안 나타남' }); fs.writeFileSync(path.join(process.env.DATA_DIR, 'vcw.json'), JSON.stringify({ accounts: db })); V.load();
  assert.strictEqual(ask().look, true, '30분을 안 기다려요'); ask({ marks: { seen: all(), bans: [['BAN? 1-001', '영구 정지']] } }); assert.deepStrictEqual([acc(1).ban_ok, acc(1).vban], [true, '영구 정지']);
  t += 4 * MIN; assert.strictEqual(ask().look, false); const many = all().slice(1, 25); V.ACTIONS['agent/look']({}, t); ask(); ask({ marks: { seen: all(), bans: many.map((n) => [n, '영구 정지']) } }); assert.strictEqual(acc(2).state, 'rest'); assert.strictEqual(V.view(t).web.many.length, 24);
  assert.strictEqual(V.ACTIONS['agent/ban']({}, t).n, 24); assert.deepStrictEqual([acc(2).state, acc(2).ban_ok, V.view(t).web.many.length, acc(30).state], ['ban', true, 0, 'rest']); V.reset();
});

test('에이전트 파일: 서버 주소를 채운 압축 파일', () => {
  const z = require('../zip')({ 'a/한글.txt': '안녕', 'b.txt': '' }), f = path.join(process.env.DATA_DIR, 'z.zip'); fs.writeFileSync(f, z);
  const r = require('child_process').spawnSync('python3', ['-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),z.namelist(),z.read("a/한글.txt").decode())', f], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf8' } }); if (!r.error) assert.strictEqual(r.stdout.trim(), "None ['a/한글.txt', 'b.txt'] 안녕", r.stderr);
});

test('꺼져서 안 나타나던 계정을 형이 Violet에서 지우면 밴으로 남기고 프록시를 격리해요', () => {
  V.reset(); const W = helped(8, 14, 3); W.run(2); W.open(1, 1); W.run(8); assert.deepStrictEqual(W.on(1), [1, 2, 3]); const px = W.acc(2).proxy_id; assert.ok(px);
  W.broken.add(2); W.close(2); W.run(1.5); assert.strictEqual(W.acc(2).state, 'run'); W.profiles.splice(W.profiles.findIndex((p) => p.id === 2), 1); W.run(8);
  assert.deepStrictEqual([W.acc(2).state, W.acc(2).ban_ok, W.acc(2).gone], ['ban', true, true]); assert.deepStrictEqual(held(W), [px]); assert.strictEqual(W.on(1).length, 3);
  W.profiles.splice(W.profiles.findIndex((p) => p.id === 8), 1); W.run(1); assert.ok(!V.view(W.t).accounts.some((a) => a.id === 8)); assert.strictEqual(held(W).length, 1, '그냥 대기 중인 계정을 지운 것은 밴이 아니에요');
});

test('보관: 키운 계정은 꺼내기 전까지 안 넣고, 새 계정만 넣어요. 기록은 남아요', () => {
  V.reset(); const W = helped(8, 14, 3); W.run(2); W.open(1, 1); W.run(8); assert.deepStrictEqual(W.on(1), [1, 2, 3]); W.sess[2] = { level: 16, map: FIELD, char: 'B' }; W.run(1); const t15 = W.acc(2).first15_at; assert.ok(t15);
  for (const no of [1, 9]) V.ACTIONS['pcs/save']({ no, seats: 0 }, W.t); W.run(3); assert.deepStrictEqual(W.on(1), []); assert.ok(!W.profiles.some((p) => p.running), '자리를 0으로 하면 마지막 게임까지 다 꺼요');
  assert.strictEqual(V.ACTIONS['accounts/keep']({ grown: true }, W.t).n, 4, '도우미 게임 하나까지'); assert.throws(() => V.ACTIONS['accounts/keep']({ grown: true }, W.t), /보관할 계정이 없어요/); V.ACTIONS['pcs/save']({ no: 1, seats: 3 }, W.t);
  W.open(1, 1); W.run(3); const f = V.view(W.t).pcs[0].first; assert.ok(!f || f.id === 4); assert.ok(W.acc(1).kept && W.acc(4).pc === 1, '보관한 계정을 도우미로 켜면 새 계정을 준비해요'); assert.ok(W.prof(4).proxy_id && W.prof(4).settings_profile_id === 7 && W.prof(4).name === '1-004');
  W.open(4, 1); W.run(1); W.close(1); W.run(10); assert.deepStrictEqual(W.on(1), [4, 5, 6]); assert.deepStrictEqual([2, 3].map((id) => W.prof(id).running), [false, false]); assert.strictEqual(W.acc(2).first15_at, t15); assert.strictEqual(V.view(W.t).swap.left, 0);
  assert.throws(() => V.ACTIONS['accounts/pc']({ id: 1, pc: 1 }, W.t)); assert.strictEqual(V.ACTIONS['accounts/keep']({ ids: [2], on: false }, W.t).n, 1); assert.ok(!W.acc(2).kept && W.acc(3).kept);
  W.run(6); assert.strictEqual(W.acc(2).state, 'run', '꺼내면 15레벨을 넘은 계정부터 다시 들어가요');
});

test('보관한 계정이 저절로 켜지면 바로 끄고, 그 게임에는 켜기를 안 맡겨요. 자리 밖에서 22레벨을 넘긴 계정도 재워요', () => {
  V.reset(); const W = helped(9, 14, 2); W.run(2); W.open(1, 1); W.run(8); assert.deepStrictEqual(W.on(1), [1, 2]);
  V.ACTIONS['accounts/keep']({ ids: [1, 2] }, W.t); W.run(12); W.open(3, 1); W.run(6); assert.deepStrictEqual(W.on(1), [3, 4]); assert.ok(W.acc(1).kept && !W.prof(1).running);
  for (const id of W.on(1)) W.close(id); V.ACTIONS['pcs/save']({ no: 1, seats: 3 }, W.t); W.prof(1).relaunch = true; W.run(0.5); assert.strictEqual(W.prof(1).relaunch, false, 'Violet이 다시 켜지 않게 해 둬요');
  const n = W.launches; W.open(1, 5); W.run(1); assert.ok(!W.prof(1).running, '보관한 계정은 꺼요'); assert.strictEqual(W.launches, n, '다른 PC(5)에서 켜진 게임에게 PC 1 켜기를 안 맡겨요'); assert.ok(V.view(W.t).events.some((e) => /보관한 계정이 켜져 있어서 꺼요/.test(e.text)));
  W.run(3); W.open(1, 5); W.run(1); assert.ok(!W.prof(1).running, '나중에 또 켜져도 꺼요'); assert.ok(W.acc(1).kept);
  W.open(9, 6); W.sess[9] = { level: 21, map: FIELD, char: 'Z' }; W.run(2); assert.ok(W.prof(9).running && !W.acc(9).pc, '22레벨 전에는 안 건드려요');
  W.sess[9].level = 22; W.run(1); assert.deepStrictEqual([W.prof(9).running, W.acc(9).state], [false, 'rest']);
});

test('런처가 밀려서 늦게 뜨는 새 계정은 밴 의심이 아니에요. 한 PC에서 4개까지만 줄 세워요', () => {
  V.reset(); const W = helped(12, 20, 10); W.run(2); W.open(1, 1); W.slow = true; let next = 0;   // 런처가 4분에 하나씩만 켜요
  for (let i = 0; i < 70 * 6; i++) { W.tick(); if (W.queue && W.queue.length && W.t >= next) { if (next) { const x = W.queue.shift(); W.open(x.id, x.pc); } next = W.t + 4 * MIN; } }
  assert.deepStrictEqual(V.view(W.t).accounts.filter((a) => a.state === 'ban').map((a) => a.ban_why), []); assert.ok(W.busy >= 1, '줄 서 있는 계정에 다시 보내면 busy'); assert.ok(W.most <= 5, '줄 ' + W.most); assert.strictEqual(W.on(1).length, 10); assert.deepStrictEqual(held(W), []);
});

test('런처가 고장 나 새 계정이 줄줄이 안 나타나면 3개에서 멈추고 15분마다만 켜 봐요', () => {
  V.reset(); const W = helped(20, 30, 4); W.run(2); W.open(1, 1); for (let i = 2; i <= 20; i++) W.broken.add(i); W.run(90);
  const bans = () => V.view(W.t).accounts.filter((a) => a.state === 'ban').length; assert.strictEqual(bans(), 3); assert.ok(W.pc(1).stuck); const n = W.launches; W.run(60); assert.ok(W.launches - n <= 15, String(W.launches - n)); assert.strictEqual(bans(), 3);
  W.broken.clear(); W.run(25); assert.strictEqual(W.on(1).length, 4); assert.ok(!W.pc(1).stuck);
});

test('꺼진 기록: 저절로 꺼진 것만 직전 맵 · 채널과 함께 남기고, 그 뒤 어떻게 됐는지도 적어요', () => {
  V.reset(); const W = helped(8, 20, 4); W.run(2); W.open(1, 1); W.sess[2] = { level: 11, map: FIELD, char: 'M', channel: 5 }; W.sess[3] = { level: 12, map: TOWN, char: 'N', channel: 5 }; W.run(30); assert.deepStrictEqual(V.view(W.t).offs, []);
  W.broken.add(2); W.close(2); W.close(3); W.run(1); let o = V.view(W.t).offs; assert.strictEqual(o.length, 2); const m2 = o.find((x) => x.id === 2);
  assert.deepStrictEqual([m2.level, m2.channel, m2.pc, m2.char, !!m2.proxy, m2.end], [11, 5, 1, 'M', true, undefined]); assert.ok(m2.up >= 25);
  W.run(25); o = V.view(W.t).offs; assert.strictEqual(o.length, 2); assert.strictEqual(o.find((x) => x.id === 2).end, 'ban'); assert.strictEqual(o.find((x) => x.id === 3).end, 'back');
  V.ACTIONS['accounts/state']({ id: 3, state: 'done' }, W.t); W.run(5); assert.strictEqual(V.view(W.t).offs.length, 2, '타워가 끈 것은 안 남겨요');
});

test('끊기기 직전: 거탐 · 맵 바뀜을 꺼진 기록과 밴에 같이 남기고, 예전 루아는 모르는 것으로 둬요', () => {
  V.reset(); const W = helped(8, 20, 4); W.run(2); W.open(1, 1); W.run(30);
  const saw = (id, ...list) => V.tick({ me: id, uid: '1', v: '0.11.0', self: { in_game: true, level: 9, map: FIELD, channel: 3, char: 'c' + id }, saw: list }, W.t), off = (id) => V.view(W.t).offs.find((x) => x.id === id);
  saw(2, { e: 'map', map: TOWN, ch: 3, ago: 90000 }, { e: 'map', map: TOWN, ch: 3, ago: 89000 }, { e: 'map', map: 999999, ch: 3, ago: 4000 }, { e: 'appeared', ago: 60000 }, { e: 'appeared', ago: 60000 }, { e: 'started', ago: 59000 }, { e: 'ended', ago: 50000 }, { e: 'closed', ago: 49000 }, { e: 'x', ago: 1 }, null);
  saw(3, { e: 'appeared', ago: 5000 }); saw(4);
  for (const id of [2, 3, 4]) { W.broken.add(id); W.close(id); } W.run(1);
  assert.deepStrictEqual(off(2).before, { lie: { ago: 60, len: 11, tried: true }, lies: 1, gm: null, trail: [{ ago: 4, map: '맵 999999', channel: 3 }, { ago: 90, map: 'Henesys', channel: 3 }] });
  assert.deepStrictEqual(off(3).before.lie, { ago: 5, len: null, tried: false }, '떠 있는 채로 끊김'); assert.strictEqual(off(4).before.lie, null);
  W.run(25); assert.strictEqual(W.acc(2).state, 'ban'); assert.strictEqual(W.acc(2).before.lie.ago, 60); assert.strictEqual(W.acc(2).watch, true);
  assert.strictEqual(W.acc(1).watch, false); W.close(1); W.run(1); assert.strictEqual(off(1).before, null, '예전 루아는 거탐을 몰라요');
});

test('Violet 목록이 잠깐 깜빡여도 연락하는 게임은 꺼진 걸로 안 보고 기록도 안 남겨요', () => {
  V.reset(); const W = helped(6, 20, 4); W.run(2); W.open(1, 1); W.run(10); const cap = V.RULE.cap, n = W.launches;
  W.blink = true; W.run(0.5); W.blink = false; W.run(5); assert.strictEqual(V.RULE.cap, cap); assert.deepStrictEqual(V.view(W.t).offs, []); assert.strictEqual(W.launches, n); assert.strictEqual(W.on(1).length, 4);
});

test('루아가 안 켜진 게임은 격리도 밴 의심도 없이 다시 켜고, 켜지면 이어서 해요', () => {
  V.reset(); const W = helped(4, 9, 2); W.run(2); W.open(1, 1); W.login = (id) => id !== 2; W.dead.add(2); W.run(4); assert.deepStrictEqual(W.pc(1).nolua, ['1-002']); const n = W.launches; W.run(60);
  assert.strictEqual(W.acc(2).state, 'run'); assert.deepStrictEqual(held(W), []); assert.ok(!W.pc(1).stuck); assert.ok(W.launches - n >= 5, '계속 다시 켜요');
  W.dead.clear(); W.login = () => true; W.run(8); assert.ok(W.acc(2).in_game); assert.deepStrictEqual(W.pc(1).nolua, []);
});

test('들어간 적이 있는 게임은 밖에 오래 있으면 같은 프록시로 다시 켜요', () => {
  V.reset(); const W = helped(3, 8, 2); W.run(2); W.open(1, 1); W.run(3); const n = W.launches, px = W.prof(2).proxy_id; W.login = (id) => id !== 2;
  W.run(7); assert.strictEqual(W.launches, n + 1); W.run(7); assert.ok(W.launches >= n + 2); assert.deepStrictEqual(held(W), []); assert.strictEqual(W.prof(2).proxy_id, px); W.login = () => true; W.run(7); assert.ok(W.acc(2).in_game);
});

test('한 PC가 통째로 못 들어가도 격리도 밴 의심도 안 하고, 다른 PC는 계속하고, 나아지면 저절로 채워요', () => {
  V.reset(); const W = helped(40, 45, 6); pcSave({ no: 2, seats: 6 }, W.t); W.run(3); const f1 = W.pc(1).first.id; W.open(f1, 1); W.open(W.pc(2).first.id, 2);
  W.login = (id) => W.at[id] !== 1 || id === f1; W.run(60);
  assert.ok(V.view(W.t).accounts.every((a) => a.state !== 'ban')); assert.ok(W.pc(1).stuck && !W.pc(2).stuck); assert.deepStrictEqual(held(W), []); assert.strictEqual(W.on(2).length, 6);
  W.login = () => true; W.run(12); assert.strictEqual(W.on(1).length, 6); assert.ok(!W.pc(1).stuck);
});

test('막힌 PC의 자리가 비어 있어도 하나씩 넣어 보고, 들어가면 다시 다 채워요', () => {
  V.reset(); const W = helped(30, 40, 2); W.run(2); W.open(1, 1); W.login = (id) => id === 1 || id === HELP; W.run(120);
  assert.ok(W.pc(1).stuck); assert.ok(V.view(W.t).accounts.filter((a) => a.state === 'ban').length <= 3); W.login = () => true; W.run(12); assert.strictEqual(W.on(1).length, 2); assert.ok(!W.pc(1).stuck);
});

test('5분 한 번으로 밴 의심이 됐던 하루 규칙의 밴 의심은 대기로 되돌려요', () => {
  V.reset(); fs.writeFileSync(path.join(process.env.DATA_DIR, 'vcw.json'), JSON.stringify({ accounts: { 5: { id: 5, state: 'ban', chars: {}, tag: '2-005', ban_why: '켜고 5분 동안 게임 안에 못 들어감' }, 6: { id: 6, state: 'ban', ban_ok: true, chars: {}, ban_why: '켜고 5분 동안 게임 안에 못 들어감' }, 7: { id: 7, state: 'ban', chars: {}, ban_why: '형이 표시' } }, holds: { '1.1.1.1:1': { at: '2026-12-31T01:00:00Z', why: '밴 의심: 2-005 (#5)', account: 5 } } }));
  V.load(); const v = V.view(T0), st = (id) => v.accounts.find((a) => a.id === id).state; assert.deepStrictEqual([st(5), st(6), st(7)], ['new', 'ban', 'ban']); assert.ok(!v.proxies.some((x) => x.hold), '프록시 격리도 풀어요');
  fs.unlinkSync(path.join(process.env.DATA_DIR, 'vcw.json'));
});

test('게임 안에 들어간 적이 있으면 꺼져도 밴으로 세지 않고 다시 켜요. 자리 수를 줄이면 대기로', () => {
  V.reset(); const W = helped(2, 2, 2); W.run(2); W.open(1, 1); W.run(3);
  for (let i = 0; i < 6; i++) { W.close(2); W.run(5); assert.ok(W.prof(2).running, i + '번째 다시 켜기'); }
  assert.strictEqual(W.acc(2).state, 'run'); pcSave({ no: 1, seats: 1 }, W.t); W.run(2); assert.deepStrictEqual(W.on(1), [1]);
});

test('순번 없이 앉아 있던 예전 계정도 켜진 채로 이름을 받고, 꺼지면 다시 켜져요', () => {
  fs.writeFileSync(path.join(process.env.DATA_DIR, 'vcw.json'), JSON.stringify({ pcs: [{ no: 1, seats: 3 }], accounts: Object.fromEntries([1, 2].map((id) => [id, { id, state: 'run', pc: 1, chars: {}, order: id }])), holds: {}, last: {}, events: [], logs: [] }));
  V.reset(); V.load(); const W = world(3, 4); for (const id of [1, 2]) { W.open(id, 1); W.prof(id).proxy_id = 50 + id; }
  W.run(3); assert.deepStrictEqual([1, 2, 3].map((i) => W.prof(i).name).sort(), ['1-001', '1-002', '1-003']);
  W.close(2); W.run(6); assert.deepStrictEqual(W.on(1), [1, 2, 3]);
});

test('아이템: 캐릭터마다 메소 · 주문서 · 노가다 목장갑을 남기고, 게임이 꺼져도 마지막 것이 보여요. 귀환 주문서 · 기타 창 종이는 빼요', () => {
  V.reset(); const W = world(1, 1); pcSave({ no: 1, seats: 1 }); W.seat(1, 1); W.run(1);
  const bag = (char, items, meso = 10) => V.tick({ me: 1, uid: '1', v: '0.10.0', self: { in_game: true, level: 5, map: FIELD, char }, bag: { char, meso, items } }, W.t);
  bag('One', [{ id: 2040804, name: 'Scroll A', n: 2, tab: 2 }, { id: 2040804, name: 'Scroll A', n: 1, tab: 2 }, { id: 2030000, name: 'Return Scroll to Henesys', n: 5, tab: 2 }, { id: 4031000, name: 'Old Scroll', n: 1, tab: 4 }, { id: 1082002, name: 'Work Gloves', n: 1, tab: 1, left: 4, up: 1 }, { id: 1002001, name: 'Cap', n: 1, tab: 1 }, null, { id: 'x' }], 777);
  bag('Two', [{ id: 2000000, name: 'Potion', n: 50, tab: 2 }]);
  const got = Object.fromEntries(W.acc(1).bags.map((b) => [b.char, b]));
  assert.deepStrictEqual([got.One.meso, got.One.scrolls, got.One.gloves], [777, { 'Scroll A': 3 }, [{ worn: false, left: 4, up: 1, crit: null }]]);
  assert.deepStrictEqual([got.Two.meso, got.Two.scrolls, got.Two.gloves], [10, {}, []]);
  W.close(1); W.t += 5 * MIN; assert.strictEqual(W.acc(1).bags.length, 2);
});
test('노가다 목장갑의 크리: 캐릭터 크리에서 계산하고, 나중에 크리 붙은 무기를 껴도 목장갑 것으로 안 세요', () => {
  V.reset(); const W = world(1, 1); pcSave({ no: 1, seats: 1 }); W.seat(1, 1);
  const wear = (char, crit, ...names) => { V.tick({ me: 1, uid: '1', v: '0.10.0', self: { in_game: true, level: 5, map: FIELD, char }, bag: { char, meso: 1, crit, items: names.map((name, i) => ({ id: i + 1, name, n: 1, tab: 1, worn: true })) } }, W.t += MIN); const g = W.acc(1).bags.find((b) => b.char === char).gloves[0]; return g ? g.crit : '없음'; };
  assert.strictEqual(wear('A', 7, 'Work Gloves', 'Steel Titans'), 2); assert.strictEqual(wear('B', 6, 'Work Gloves'), 1); assert.strictEqual(wear('C', 5, 'Work Gloves'), 0);
  assert.strictEqual(wear('D', 7, 'Work Gloves', 'Steel Igor'), 1, 'Steel Igor에 크리 1이 있어요'); assert.strictEqual(wear('D', 27, 'Work Gloves', 'Steel Igor'), null, '스킬로 크게 오른 것은 몰라요');
  assert.strictEqual(wear('A', 8, 'Work Gloves', 'Steel Igor'), 2); assert.strictEqual(wear('B', 8, 'Work Gloves', 'New Claw'), 1, '모르는 크리 무기로 바꿔도 그대로');
  assert.strictEqual(wear('B', 9, 'Work Gloves', 'New Claw'), 2, '다른 건 그대로인데 크리가 늘었으면 목장갑을 더 좋은 것으로 바꾼 것');
  assert.strictEqual(wear('E', 8, 'New Claw'), '없음'); assert.strictEqual(wear('E', 10, 'New Claw', 'Work Gloves'), 2, '목장갑을 새로 낀 만큼'); assert.strictEqual(wear('F', null, 'Work Gloves'), null);
});
test('아이템 탭 첫 판에서 읽은 목장갑은 캐릭터 크리가 6까지면 그대로 알고, 7이면 모름', () => {
  V.reset(); const W = world(3, 3); pcSave({ no: 1, seats: 3 }); for (const id of [1, 2, 3]) W.seat(id, 1); V.flush();
  const f = path.join(process.env.DATA_DIR, 'vcw.json'), d = JSON.parse(fs.readFileSync(f, 'utf8')), old = (crit) => ({ c: { at: '2027-01-01T00:00:00Z', meso: 5, crit, scrolls: {}, gloves: [{ name: 'Work Gloves', worn: true, left: 5, up: 0, opt: null, pot: [] }] } });
  d.accounts[1].bags = old(6); d.accounts[2].bags = old(7); d.accounts[3].bags = { c: { ...old(8).c, gloves: [{ worn: true, left: 5, up: 0, crit: 2 }] } };
  fs.writeFileSync(f, JSON.stringify(d)); V.load(); assert.deepStrictEqual([1, 2, 3].map((id) => W.acc(id).bags[0].gloves), [[{ worn: true, left: 5, up: 0, crit: 1 }], [{ worn: true, left: 5, up: 0, crit: null }], [{ worn: true, left: 5, up: 0, crit: 2 }]]);
});
test('시세: 하루에 한 번만 읽고, 못 읽으면 예전 값을 두고 1시간 뒤에 다시. 갖고 있는 주문서 것만 화면에 보내요', async () => {
  V.reset(); const W = world(1, 1); pcSave({ no: 1, seats: 1 }); W.seat(1, 1);
  V.tick({ me: 1, uid: '1', v: '0.10.0', self: { in_game: true, level: 5, map: FIELD, char: 'A' }, bag: { char: 'A', meso: 1, items: [{ id: 2040000, name: 'Hat HP Scroll: Lesser', n: 2, tab: 2 }, { id: 2040001, name: 'Hat Odd Scroll: Lesser', n: 1, tab: 2 }] } }, W.t);
  const row = (item, price, more = {}) => JSON.stringify({ item, slug: 'x', price, p25: price - 1.4, p75: price + 1, sold: 9, lowData: false, ...more }).replace(/"/g, '\\"');
  const page = (p, n = 60) => '<p>Updated <!-- -->December 30, 2026, 12:00 UTC</p>' + [row('Hat HP Scroll: Lesser', p), row('Work Gloves', 2000), row('Iron Ore', 119), row('Bad Scroll: Lesser', 'x'), ...Array.from({ length: n }, (_, i) => row('T' + i + ' Scroll: Greater', 5, { lowData: true }))].join(',');
  let calls = 0; const site = (body, ok = true) => async () => { calls++; if (!ok) throw new Error('끊김'); return { ok: true, text: async () => body }; };
  assert.strictEqual(V.view(W.t).prices, null);
  assert.strictEqual(await V.priceCheck(W.t, site(page(700.6))), true);
  const p = V.view(W.t).prices; assert.deepStrictEqual(p.list, { 'Work Gloves': { p: 2000, lo: 1999, hi: 2001, few: false }, 'Hat HP Scroll: Lesser': { p: 701, lo: 699, hi: 702, few: false } }); assert.strictEqual(p.of, '2026-12-30T12:00:00.000Z');
  const H = 60 * MIN; await V.priceCheck(W.t + 23 * H, site(page(1))); assert.strictEqual(calls, 1, '하루 안에는 다시 안 읽어요');
  assert.strictEqual(await V.priceCheck(W.t + 25 * H, site('', false)), false); assert.strictEqual(await V.priceCheck(W.t + 25.5 * H, site(page(1))), false); assert.strictEqual(calls, 2, '못 읽으면 1시간 쉬어요');
  assert.strictEqual(await V.priceCheck(W.t + 26 * H, site(page(1, 3))), false, '표가 거의 비었으면 안 믿어요'); assert.strictEqual(V.view(W.t).prices.list['Work Gloves'].p, 2000);
  assert.strictEqual(await V.priceCheck(W.t + 28 * H, site(page(900))), true); assert.strictEqual(V.view(W.t).prices.list['Hat HP Scroll: Lesser'].p, 900);
});
test('봇 로그 받기: 디스코드 웹훅 모양이면 글만 뽑고, 아니면 온 그대로', () => {
  V.reset();
  V.logIn(JSON.stringify({ username: 'Beaver', content: 'hello', embeds: [{ title: 'Level up', description: 'now 21', fields: [{ name: 'Char', value: 'Mango' }] }] }), T0);
  V.logIn('plain line', T0 + 1000); assert.strictEqual(V.logIn('   ', T0), false);
  { const b = '--XX', mk = (h, t) => b + '\r\nContent-Disposition: form-data; ' + h + '\r\n\r\n' + t + '\r\n';
    V.logIn(mk('name="payload_json"', '{"content":"multi"}') + mk('name="file"; filename="a.log"', 'line1\nline2') + b + '--\r\n', T0 - 1000);
    assert.deepStrictEqual(V.view(T0).logs.slice(0, 2).map((l) => l.text), ['multi', 'line1\nline2'], '파일로 보내도 글만'); }
  assert.strictEqual(V.view(T0).logs.length, 4);
  const L = V.view(T0 + 2000).logs; assert.strictEqual(L[2].text, 'plain line'); assert.strictEqual(L[3].text, '[Beaver]\nhello\nLevel up\nnow 21\nChar: Mango');
});

test('모자 쓴 사람: 여러 게임이 같이 봐도 한 번으로 묶고, 패킷 번호가 바뀐 것 같으면 알려요', () => {
  const W = world(8, 8); V.ACTIONS['pcs/save']({ no: 1, seats: 8 }, W.t); for (let i = 1; i <= 6; i++) { W.open(i, 1); } W.run(3); const t = W.t, say = (id, o, at = t) => V.tick({ me: id, v: '0.14.0', self: { in_game: true, char: 'C' + id, level: 9, map: 10001010, channel: 3, ppl: 2 }, enter: { n: 5, ok: 5 }, ...o }, at), hats = (at = t) => V.view(at).hats;
  const x = (name, ago, last, o) => ({ name, item: 1002995, map: 10001010, ch: 3, x: 1, y: 2, ago, last, ...o });
  assert.deepStrictEqual(say(1, { hats: [x('Hat', 60000, 0, { was: true })] }).hat.ids, V.HAT.ids); say(2, { hats: [x('Hat', 90000, 0)] }); let l = hats().list; assert.strictEqual(l.length, 1); assert.deepStrictEqual([l[0].at, l[0].was, l[0].by.length, l[0].on], [t - 90000, false, 2, true]);
  say(1, { hats: [x('Hat', 70000, 0, { ch: 4 }), x('C2', 1000, 0)] }); assert.strictEqual(hats().n, 2, '채널이 다르면 따로, 우리 캐릭터는 안 세요');
  say(1, { hats: [x('Hat', 0, 0)] }, t + 30 * MIN); assert.strictEqual(hats(t + 30 * MIN).n, 3, '한참 뒤에 다시 오면 새로 한 번');
  for (const m of [0, 1, 11]) for (let i = 1; i <= 6; i++) for (const s of [0, 30, 59]) say(i, { enter: { n: 0, ok: 0 } }, t + 40 * MIN + m * MIN + s * 1000); assert.strictEqual(hats(t + 52 * MIN).broken, false, '중간에 끊겼으면 다시 재요');
  for (let m = 0; m <= 12; m++) for (let i = 1; i <= 6; i++) say(i, { enter: { n: 0, ok: 0 } }, t + 60 * MIN + m * MIN); assert.strictEqual(hats(t + 72 * MIN).broken, true); for (let i = 1; i <= 6; i++) say(i, { enter: { n: 9, ok: 9 } }, t + 73 * MIN); assert.strictEqual(hats(t + 73 * MIN).broken, false); V.reset();
});

test('에이전트: 정지 확인을 3분 하고 와도 다시 기다리지 않고 꺼진 PC를 바로 켜요', () => {
  const W = world(2, 2); V.ACTIONS['pcs/save']({ no: 1, seats: 2 }, W.t); W.run(6); const t = W.t, ask = (at, o) => V.ACTIONS.agent({ v: '1.1.2', on: true, look: true, ...o }, at);
  const wait = /잠깐/; ask(t); for (let s = 30; s <= 150; s += 30) ask(t + s * 1000); const a = t + 150000, b = a + 3 * MIN;
  assert.ok(!wait.test(ask(b, { marks: { seen: ['1-001'], bans: [], total: 2 } }).note), '확인하고 온 것'); assert.ok(wait.test(ask(b + 3 * MIN).note), '그냥 끊겼다 온 것은 2분 기다려요'); V.reset();
});

test('일시 정지는 밴이 아니에요: 풀릴 때까지 쉬고, 프록시는 안 격리하고, 풀리면 다시 차례를 기다려요', () => {
  const W = world(6, 8); V.ACTIONS['pcs/save']({ no: 1, seats: 2 }, W.t); W.seat(1, 1); W.run(4); const acc = (id) => V.view(W.t).accounts.find((a) => a.id === id), who = W.on(1).find((id) => id !== 1), tagged = acc(who), px = tagged.proxy, until = new Date(W.t + 12 * 60 * MIN).toISOString();
  W.close(who); W.broken.add(who); W.run(3); const text = '일시 정지 · 해제 예정: ' + until.slice(0, 10) + ' ' + until.slice(11, 19) + ' UTC';
  V.ACTIONS.agent({ v: '1.1.3', on: false, look: true }, W.t); V.ACTIONS.agent({ v: '1.1.3', on: false, look: true, marks: { seen: [tagged.name], bans: [[tagged.name, text]], total: 6 } }, W.t);
  let a = acc(who); assert.deepStrictEqual([a.state, a.pc, !!a.sus, a.ban_ok], ['new', null, true, false]); assert.ok(Math.abs(Date.parse(a.sus) - Date.parse(until)) < MIN); assert.ok(!V.view(W.t).proxies.find((p) => p.key === px).hold, '프록시는 그대로'); W.broken.clear(); W.run(30); assert.ok(!acc(who).pc, '풀리기 전에는 안 켜요');
  // 밴 의심이 먼저 됐어도 글을 붙여 넣으면 되돌려요
  const two = W.on(1).find((id) => id !== 1); W.close(two); W.broken.add(two); W.run(40); assert.strictEqual(acc(two).state, 'ban'); const p2 = acc(two).proxy; assert.ok(V.view(W.t).proxies.find((p) => p.key === p2).hold);
  assert.throws(() => V.ACTIONS['accounts/sus']({ id: two, text: '내일' }, W.t)); assert.throws(() => V.ACTIONS['accounts/sus']({ id: two, text: '2020-01-01 00:00' }, W.t)); V.ACTIONS['accounts/sus']({ id: two, text }, W.t); a = acc(two); assert.deepStrictEqual([a.state, !!a.sus], ['new', true]); assert.ok(!V.view(W.t).proxies.find((p) => p.key === p2).hold);
  W.broken.clear(); W.t += 13 * 60 * MIN; W.run(3); assert.deepStrictEqual([acc(who).sus, acc(two).sus], [null, null], '때가 지나면 풀려요'); V.reset();
});

test('에이전트: 「실행」이 안 눌리는 계정에서 멈추지 않고 바로 그 PC의 다음 계정으로 넘어가요. 다시 해 보기 버튼', () => {
  V.reset(); const W = helped(8, 14, 3), ask = (b) => V.ACTIONS.agent({ v: '1', on: true, ...b }, W.t); const go = (m) => { for (let i = 0; i < m * 2; i++) { W.run(0.5); ask({ on: false }); } }; W.run(1); W.seat(1, 1); W.run(8);
  assert.strictEqual(W.on(1).length, 3); for (const id of W.on(1)) { W.close(id); W.broken.add(id); } go(6);   // PC 1의 게임 3개가 한꺼번에 꺼졌어요
  const a = ask().todo; assert.strictEqual(a.pc, 1); const b = ask({ done: { key: a.key, state: 'fail', why: '「실행」이 눌리지 않는 상태예요 (' + a.name + ')' } }).todo; assert.ok(b && b.pc === 1 && b.name !== a.name, '쉬지 않고 바로 다음 계정'); 
  const c = ask({ done: { key: b.key, state: 'fail', why: '「실행」이 눌리지 않는 상태예요 (' + b.name + ')' } }).todo; assert.ok(c && ![a.name, b.name].includes(c.name)); assert.strictEqual(ask({ done: { key: c.key, state: 'fail', why: '「실행」이 눌리지 않는 상태예요 (' + c.name + ')' } }).todo, null, '한 바퀴를 다 돌면 1분 쉬어요'); W.t += 5000;
  W.run(1); assert.ok(W.acc(W.profiles.find((p) => p.name === a.name).id) && V.view(W.t).events.some((e) => /연락이 없어서 꺼요/.test(e.text)), 'Violet에 남아 있는 게임은 꺼요'); W.t += 10000; { const d = ask().todo; assert.ok(d && d.pc === 1, '1분 뒤 다시'); ask({ done: { key: d.key, state: 'fail', why: '못 찾음' } }); W.t += 70000; assert.strictEqual(ask().todo, null, '다른 이유면 5분'); V.ACTIONS['agent/retry']({}, W.t); assert.ok(ask().todo, '다시 해 보기를 누르면 바로'); V.reset(); return; }
  assert.strictEqual(ask().todo, null, '한 바퀴를 다 돌면 1분 쉬어요'); W.t += 70000; const d = ask().todo; assert.ok(d && d.pc === 1);
  ask({ done: { key: d.key, state: 'fail', why: '못 찾음' } }); W.t += 70000; assert.strictEqual(ask().todo, null, '다른 이유면 5분'); V.ACTIONS['agent/retry']({}, W.t); assert.ok(ask().todo, '다시 해 보기를 누르면 바로'); V.reset();
});

test('컴퓨터 확인: 남의 PC 컴퓨터에 켜진 게임은 바로 끄고, 이미 섞여 있으면 그 컴퓨터에서 더 안 켜요. 형이 한 번에 정리', () => {
  V.reset(); const W = helped(30, 40, 3); W.boots = { 1: 1798000000000, 2: 1798000090000, 9: 1798000500000 }; pcSave({ no: 2, seats: 3 }, W.t); W.run(1); V.ACTIONS['machines/auto']({}, W.t);
  W.seat(1, 1); W.seat(2, 2); W.run(12); assert.deepStrictEqual([W.on(1).length, W.on(2).length], [3, 3]); const m0 = V.view(W.t).mach; assert.ok(m0.ok); assert.deepStrictEqual(m0.mixed, []); assert.strictEqual(m0.list.filter((g) => g.n === 3).length, 2);
  // PC 2의 게임이 다 꺼지고, 첫 게임이 PC 1 컴퓨터에 잘못 켜졌어요 (에이전트가 PC를 잘못 골랐을 때)
  const two = W.profiles.filter((p) => W.acc(p.id).pc === 2).map((p) => p.id); for (const id of two) { W.close(id); W.broken.add(id); } W.run(3); W.open(two[0], 1); W.run(1.5);
  assert.ok(!W.profiles.find((p) => p.id === two[0]).running, '남의 컴퓨터에 뜬 게임은 꺼요'); assert.notStrictEqual(W.acc(two[0]).pc, 2); assert.strictEqual(W.on(1).length, 3, 'PC 1에는 PC 1 게임만'); assert.ok(V.view(W.t).events.some((e) => /PC 2 자리인데 PC 1 컴퓨터에 켜졌어요/.test(e.text)));
  // 한 번 더 그러면 에이전트가 PC 2를 더 안 켜요
  const next = W.profiles.filter((p) => W.acc(p.id).pc === 2 && !p.running).map((p) => p.id)[0]; W.open(next, 1); W.run(1.5); assert.ok(!W.profiles.find((p) => p.id === next).running); assert.deepStrictEqual(V.view(W.t).mach.astray.map((x) => [x.pc, x.to]), [[2, 1]]);
  for (let i = 0; i < 12; i++) { W.run(0.5); V.ACTIONS.agent({ v: '1', on: true }, W.t); } const j = V.ACTIONS.agent({ v: '1', on: true }, W.t); assert.strictEqual(j.todo, null); assert.match(j.note, /PC 2를 고르면 다른 컴퓨터에 켜져요/);
  V.ACTIONS['agent/retry']({}, W.t); assert.deepStrictEqual(V.view(W.t).mach.astray, []); assert.strictEqual(W.max[1], 3 + 1, 'PC 1 컴퓨터에 쌓이지 않았어요'); V.reset();
});
test('컴퓨터 확인: 서버가 다시 켜졌을 때 이미 섞여 있으면 알리고 더 안 켜요. 정리 버튼 · 다른 컴퓨터라고 표시', () => {
  V.reset(); const W = helped(30, 40, 4); pcSave({ no: 2, seats: 2 }, W.t); W.run(1); W.seat(1, 1); W.seat(2, 2); W.run(12); assert.deepStrictEqual([W.on(1).length, W.on(2).length], [4, 2]);
  // PC 2 자리 게임 2개가 실제로는 PC 1 컴퓨터에 떠 있어요 (새 루아로 바꾸기 전에 이미 몰려 있던 것)
  for (const id of W.on(2)) W.at[id] = 1; W.boots = { 1: 1798000000000, 2: 1798000090000, 9: 1798000500000 }; W.run(2);
  let m = V.view(W.t).mach; assert.deepStrictEqual(m.mixed.map((g) => [g.n, g.pcs]), [[6, [[1, 4], [2, 2]]]]); assert.strictEqual(m.auto, false, '처음에는 알리기만'); V.ACTIONS['machines/auto']({}, W.t);
  const one = W.on(1).find((id) => W.acc(id).pc === 1); W.close(one); W.broken.add(one); const l0 = W.launches; W.run(6); assert.strictEqual(W.launches, l0, '섞여 있는 컴퓨터에서는 더 안 켜요'); assert.ok(V.view(W.t).events.some((e) => /PC 2 자리 게임이 같이 떠 있어서 더 안 켜요/.test(e.text)));
  assert.throws(() => V.ACTIONS['machines/fix']({ pc: 9 }, W.t)); assert.strictEqual(V.ACTIONS['machines/fix']({ pc: 2 }, W.t).n, 2); W.broken.clear(); W.run(8);
  m = V.view(W.t).mach; assert.deepStrictEqual(m.mixed, []); assert.strictEqual(W.on(1).filter((id) => W.acc(id).pc === 1).length, 4, '정리하면 PC 1이 다시 채워져요'); assert.ok(W.on(1).every((id) => W.acc(id).pc === 1));
  // 서로 다른 컴퓨터인데 값이 같을 때: 형이 표시하면 따로 봐요
  V.reset(); const X = helped(30, 40, 3); pcSave({ no: 2, seats: 3 }, X.t); X.boots = { 1: 1798000000000, 2: 1798000000040, 9: 1798000500000 }; V.ACTIONS['machines/auto']({}, X.t); X.run(1); X.seat(1, 1); X.seat(2, 2); X.run(3);
  assert.strictEqual(V.view(X.t).mach.mixed.length, 1); V.ACTIONS['machines/apart']({ pcs: [1, 2] }, X.t); X.run(12); assert.deepStrictEqual(V.view(X.t).mach.mixed, []); assert.deepStrictEqual([X.on(1).length, X.on(2).length], [3, 3]);
  // 값이 게임마다 다 다르면 (이 방법을 못 쓰는 경우) 아무것도 막지 않아요
  V.reset(); const Y = helped(12, 20, 3); Y.boots = new Proxy({}, { get: () => 1798000000000 + Math.floor(Math.random() * 1e9) }); V.ACTIONS['machines/auto']({}, Y.t); Y.run(1); Y.seat(1, 1); Y.run(10); assert.strictEqual(Y.on(1).length, 3);
  // 모든 PC가 한 덩어리로 묶여도 (값이 컴퓨터와 상관없을 때) 아무것도 막지 않아요
  V.reset(); const Z = helped(30, 40, 3); Z.boots = new Proxy({}, { get: () => 1798000000000 }); V.ACTIONS['machines/auto']({}, Z.t); pcSave({ no: 2, seats: 3 }, Z.t); pcSave({ no: 3, seats: 3 }, Z.t); pcSave({ no: 4, seats: 3 }, Z.t); pcSave({ no: 5, seats: 3 }, Z.t); Z.run(1); for (const i of [1, 2, 3, 4, 5]) Z.seat(i, i); Z.run(12);
  assert.deepStrictEqual([1, 2, 3, 4, 5].map((i) => Z.on(i).length), [3, 3, 3, 3, 3]); assert.strictEqual(V.view(Z.t).mach.ok, false); assert.deepStrictEqual(V.view(Z.t).mach.mixed, []); V.reset();
});
test('Violet이 스스로 다시 켠 게임 (자동 다시 켜기): 다른 컴퓨터에 떠도 그 PC 자리를 거기에 채우지 않고, 자동 다시 켜기를 끄고 게임도 꺼요', () => {
  V.reset(); const W = world(8, 10); pcSave({ no: 1, seats: 3 }, W.t); pcSave({ no: 2, seats: 3 }, W.t); W.seat(1, 1); W.seat(2, 2); W.run(8); const one = W.on(1).sort(), two = W.on(2), g = two[1]; assert.deepStrictEqual([one.length, two.length], [3, 3]);
  Object.defineProperty(W.prof(g), 'relaunch', { get: () => true, set() {}, configurable: true, enumerable: true }); W.run(1);   // 예전에 켜 둔 지킴이: Violet에는 아직 켜져 있어요
  assert.ok(V.view(W.t).jobs.some((j) => j.op === 'norelaunch' && j.label.startsWith(W.acc(g).tag)), '끄라고 먼저 보내요');
  for (const id of two) W.close(id); W.run(25); assert.strictEqual(W.on(2).length, 0);   // PC 2가 꺼졌어요
  W.open(g, 1); W.run(2);   // Violet이 PC 1(아무 컴퓨터)에서 다시 켰어요. 예전에는 타워가 PC 2 자리 3개를 PC 1에 채웠어요
  assert.ok(!W.prof(g).running, '꺼요'); assert.deepStrictEqual(W.on(1).sort(), one, 'PC 1에는 PC 1 게임만'); assert.ok(V.view(W.t).events.some((e) => /Violet이 스스로 다시 켠 게임/.test(e.text))); assert.strictEqual(W.acc(g).pc, 2, '자리는 그대로');
  Object.defineProperty(W.prof(g), 'relaunch', { value: false, writable: true, configurable: true, enumerable: true }); W.open(two[0], 2); W.run(6); assert.deepStrictEqual(W.on(2).sort(), two.slice().sort(), '제 컴퓨터에서 첫 게임이 켜지면 나머지도 돌아와요'); assert.deepStrictEqual(W.on(1).sort(), one); V.reset();
});
