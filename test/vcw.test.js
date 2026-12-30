// 새 VCW의 규칙 시험: 프록시 붙이기 · 자리 넣기 · 켜기 · 21×3 + 마을 20분 → 완료 · 밴 의심 → 프록시 격리
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-'));
const V = require('../server.js'), MIN = 60000, T0 = Date.parse('2027-01-01T00:00:00Z');
const TOWN = 10001000, FIELD = 10001010;   // 헤네시스 · 사냥터

// 가짜 Violet: 타워가 보내는 것과 같은 모양을 만들고, 받은 일을 그대로 해요
function world(n, px) {
  const W = { t: T0, profiles: [{ id: 900, name: 'tower', running: true, current: true, game: 'classic' }], proxies: [], sess: {}, results: [], login: () => true, settings: [{ id: 7, name: '형1' }, { id: 8, name: '다른 것' }] };
  for (let i = 1; i <= n; i++) W.profiles.push({ id: i, name: 'a' + i + '***', running: false, proxy_id: 0, settings_profile_id: 8, game: 'classic' });
  for (let i = 1; i <= px; i++) W.proxies.push({ id: 50 + i, ip: '10.0.0.' + i, port: 9000, managed: false });
  const prof = (id) => W.profiles.find((p) => p.id === id);
  W.prof = prof;
  W.tick = (pc = 1, dt = 10000) => {
    W.t += dt;
    const sessions = W.profiles.filter((p) => p.running && !p.current).map((p) => ({ profile_id: p.id, in_game: W.login(p.id), ...(W.sess[p.id] || { level: 1, map: FIELD, char: 'c' + p.id }) }));
    const r = V.tick({ pc, v: '0.6.0', listed: true, profiles: W.profiles, proxies: W.proxies, settings: W.settings, sessions, results: W.results }, W.t); W.results = [];
    for (const op of r.ops) {
      const p = prof(op.profile_id); let ok = true;
      if (op.op === 'set') { if (op.proxy_id) p.proxy_id = op.proxy_id; if (op.pname) p.name = op.pname; if (op.settings_id) p.settings_profile_id = op.settings_id; } else if (op.op === 'launch') { ok = !p.running; p.running = true; } else if (op.op === 'terminate') { ok = p.running; p.running = false; } else if (op.op !== 'norelaunch') ok = false;
      W.results.push({ op: op.op, key: op.key, profile_id: op.profile_id, ok, error: ok ? null : 'busy' });
    }
    return r;
  };
  W.run = (min, pc) => { for (let i = 0; i < min * 6; i++) W.tick(pc); };
  W.acc = (id) => V.view(W.t).accounts.find((a) => a.id === id);
  return W;
}
const pcSave = (b, t = T0) => V.ACTIONS['pcs/save'](b, t);

test('없는 PC 번호로 연락한 타워는 일을 못 받고 화면에 보여요', () => {
  V.reset(); const W = world(1, 1);
  assert.match(W.tick(7).note, /PC 7번이 없어요/); assert.deepStrictEqual(V.view(W.t).knocks.map((k) => k.pc), [7]);
  pcSave({ no: 7, seats: 1 }); W.tick(7); assert.deepStrictEqual(V.view(W.t).knocks, []); assert.ok(V.view(W.t).pcs[0].live);
});

test('자리에 앉은 계정에만 쉬는 프록시 · 순번 이름 · 설정 프로필 「형1」을 맞추고 켜요', () => {
  V.reset(); const W = world(4, 3); pcSave({ no: 1, seats: 2 });
  W.run(3);
  assert.deepStrictEqual([1, 2, 3, 4].map((i) => W.acc(i).state), ['run', 'run', 'new', 'new'], '자리 2개');
  assert.deepStrictEqual([1, 2].map((i) => W.prof(i).proxy_id).sort(), [51, 52]); assert.deepStrictEqual([3, 4].map((i) => W.prof(i).proxy_id), [0, 0], '기다리는 계정에는 미리 안 붙여요');
  assert.deepStrictEqual([1, 2].map((i) => W.prof(i).name), ['1-001', '1-002']); assert.strictEqual(W.prof(3).name, 'a3***', '기다리는 계정의 이름은 그대로');
  assert.deepStrictEqual([1, 2].map((i) => W.prof(i).settings_profile_id), [7, 7]); assert.strictEqual(W.acc(1).orig, 'a1***', '원래 이름은 기억해요');
  assert.ok(W.prof(1).running && W.prof(2).running && !W.prof(3).running);
  assert.ok(!W.prof(900).proxy_id && W.prof(900).name === 'tower', '타워 자기 프로필은 안 건드려요');
});

test('설정 프로필 「형1」이 Violet에 없으면 켜지 않고 알려요', () => {
  V.reset(); const W = world(1, 1); W.settings = [{ id: 8, name: '다른 것' }]; pcSave({ no: 1, seats: 1 });
  W.run(2); assert.ok(!W.prof(1).running); assert.match(W.acc(1).wait, /형1/);
});

test('프록시는 돌려 써요: 같은 때에는 한 게임만, 완료한 계정이 쓰던 것은 다음 계정이 이어 써요', () => {
  V.reset(); const W = world(3, 1); pcSave({ no: 1, seats: 2 });
  W.run(3); assert.deepStrictEqual([1, 2, 3].map((i) => W.acc(i).state), ['run', 'new', 'new'], '프록시가 하나면 자리가 둘이어도 하나만');
  assert.ok(V.view(W.t).pcs[0].wait, '쉬는 프록시가 없다고 알려요');
  V.ACTIONS['accounts/state']({ id: 1, state: 'done' }, W.t); W.run(3);
  assert.ok(!W.prof(1).running); assert.strictEqual(W.prof(1).name, 'OK 1-001', '완료는 이름 앞에 OK');
  assert.strictEqual(W.acc(2).state, 'run'); assert.strictEqual(W.prof(2).proxy_id, 51, '같은 프록시를 이어 써요'); assert.ok(W.prof(2).running); assert.strictEqual(W.prof(2).name, '1-002', '새 순번');
  assert.strictEqual(W.acc(3).state, 'new');
});

test('다른 계정에 붙어 있던 프록시라도 그 게임이 꺼져 있으면 쓰고, 켜져 있으면 안 써요', () => {
  V.reset(); const W = world(3, 2); W.prof(2).proxy_id = 51; W.prof(3).proxy_id = 52; W.prof(3).running = true; pcSave({ no: 1, seats: 1 });
  W.run(3); assert.strictEqual(W.prof(1).proxy_id, 51, '켜져 있는 3번의 52는 피해요'); assert.ok(W.prof(1).running);
});

test('오래 쉰 프록시부터 돌려 써요', () => {
  V.reset(); const W = world(3, 3); pcSave({ no: 1, seats: 1 });
  const got = [];
  for (const id of [1, 2, 3]) { W.run(3); got.push(W.prof(id).proxy_id); V.ACTIONS['accounts/state']({ id, state: 'done' }, W.t); }
  assert.deepStrictEqual(got, [51, 52, 53]);
});

test('21레벨 3개 + 마을 20분 → 완료, 자리는 다음 계정이 이어받아요. 첫 15레벨 + 72시간을 기억해요', () => {
  V.reset(); const W = world(2, 2); pcSave({ no: 1, seats: 1 });
  W.run(2); assert.strictEqual(W.acc(1).state, 'run');
  W.sess[1] = { level: 15, map: FIELD, char: 'A' }; W.tick(); const at15 = W.t;
  assert.strictEqual(Date.parse(W.acc(1).first15_at), at15); assert.strictEqual(Date.parse(W.acc(1).trade_at), at15 + 72 * 60 * MIN);
  W.sess[1] = { level: 21, map: TOWN, char: 'A' }; W.run(30); assert.strictEqual(W.acc(1).state, 'run', '하나만 21이면 마을에 있어도 완료가 아니에요');
  W.sess[1] = { level: 21, map: FIELD, char: 'B' }; W.run(1);
  W.sess[1] = { level: 3, map: FIELD, char: 'C' }; W.run(1); assert.strictEqual(W.acc(1).done, 2);
  W.sess[1] = { level: 21, map: FIELD, char: 'C' }; W.run(30); assert.strictEqual(W.acc(1).state, 'run', '사냥터에서는 완료가 아니에요');
  W.sess[1] = { level: 21, map: TOWN, char: 'C' }; W.run(19); assert.strictEqual(W.acc(1).state, 'run', '19분은 아직');
  W.run(2); assert.strictEqual(W.acc(1).state, 'done'); assert.strictEqual(Date.parse(W.acc(1).first15_at), at15, '첫 캐릭터의 15레벨 시각은 그대로');
  W.run(3); assert.ok(!W.prof(1).running, '완료 계정은 꺼요'); assert.strictEqual(W.acc(2).state, 'run'); assert.ok(W.prof(2).running, '다음 계정을 켜요');
  assert.ok(!V.view(W.t).proxies.some((x) => x.hold), '완료는 프록시를 격리하지 않아요');
});

test('마을에서 맵이 바뀌면 20분을 처음부터 다시 세요', () => {
  V.reset(); const W = world(1, 1); pcSave({ no: 1, seats: 1 }); W.run(2);
  for (const c of ['A', 'B']) { W.sess[1] = { level: 21, map: FIELD, char: c }; W.run(1); }
  W.sess[1] = { level: 21, map: TOWN, char: 'C' }; W.run(15);
  W.sess[1] = { level: 21, map: FIELD, char: 'C' }; W.run(1);
  W.sess[1] = { level: 21, map: TOWN, char: 'C' }; W.run(15); assert.strictEqual(W.acc(1).state, 'run');
  W.run(6); assert.strictEqual(W.acc(1).state, 'done');
});

test('켰는데 게임 안에 못 들어가는 일이 3번 이어지면 밴 의심: 프록시 격리, 다시 안 붙이고, 되돌릴 수 있어요', () => {
  V.reset(); const W = world(2, 3); pcSave({ no: 1, seats: 1 }); W.login = (id) => id !== 1;
  W.run(12); assert.strictEqual(W.acc(1).state, 'run', '두 번까지는 다시 켜요');
  W.run(12); assert.strictEqual(W.acc(1).state, 'ban'); assert.ok(!W.prof(1).running);
  const v = V.view(W.t), px = v.proxies.find((x) => x.id === 51);
  assert.strictEqual(px.state, 'hold'); assert.strictEqual(px.hold.account, 1); assert.ok(v.events.some((e) => e.kind === 'ban' && /10\.0\.0\.1:9000 격리/.test(e.text)));
  assert.strictEqual(W.acc(2).state, 'run', '자리는 다음 계정이'); assert.strictEqual(W.prof(2).proxy_id, 52, '격리된 프록시는 다른 계정에 안 붙여요'); assert.strictEqual(W.prof(1).name, 'BAN 1-001', '밴 의심은 이름 앞에 BAN');
  V.ACTIONS['accounts/state']({ id: 1, state: 'new' }, W.t); assert.strictEqual(W.acc(1).state, 'new'); assert.ok(!V.view(W.t).proxies.some((x) => x.hold), '되돌리면 격리도 풀려요');
});

test('게임 안에 들어간 적이 있으면 꺼져도 밴으로 세지 않고 다시 켜요', () => {
  V.reset(); const W = world(1, 1); pcSave({ no: 1, seats: 1 }); W.run(2);
  for (let i = 0; i < 6; i++) { W.prof(1).running = false; W.run(4); assert.ok(W.prof(1).running, i + '번째 다시 켜기'); }
  assert.strictEqual(W.acc(1).state, 'run');
});

test('PC가 둘이면 각자 자기 자리만 켜고, 프록시는 서로 겹치지 않아요', () => {
  V.reset(); const W = world(4, 4); pcSave({ no: 1, seats: 1 }); pcSave({ no: 2, seats: 2 });
  for (let i = 0; i < 30; i++) { W.tick(1, 5000); W.tick(2, 5000); }
  const by = (pc) => V.view(W.t).accounts.filter((a) => a.pc === pc).length;
  assert.strictEqual(by(1), 1); assert.strictEqual(by(2), 2); const on = V.view(W.t).accounts.filter((a) => a.pc); assert.strictEqual(new Set(on.map((a) => a.proxy_id)).size, 3); assert.deepStrictEqual(on.map((a) => a.name).sort(), ['1-001', '2-001', '2-002']);
  pcSave({ no: 2, seats: 1 }, W.t); assert.strictEqual(by(2), 1, '자리 수를 줄이면 대기로');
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
