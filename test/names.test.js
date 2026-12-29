// 새 캐릭터 이름 창고 (형 2026-12-29): 안 겹치게 나눠 주기 · 형이 적은 이름 먼저 · 써 본 이름은 다시 안 주기
const { test, after } = require('node:test'), assert = require('node:assert'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const Names = require('../talk/names.js'), Store = require('../talk/store.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vcwn-')), T0 = Date.parse('2026-12-29T05:00:00Z'), srvs = []; after(() => srvs.forEach((s) => s.kill()));

test('이름: 영어와 숫자 4~12자, 500명에게 셋씩 나눠 줘도 하나도 안 겹치고, 있는 캐릭터 이름은 안 줘요', () => {
  const N = Names({ taken: () => ['GamjaSakura'] }), st = N.fix(null), seen = new Set();
  for (let k = 1; k <= 500; k++) { const g = N.give(st, 'P' + k, [], T0 + k); assert.strictEqual(g.names.length, 3); for (const n of g.names) { assert.ok(Names.OK.test(n), n); assert.ok(!seen.has(n.toLowerCase()), n); seen.add(n.toLowerCase()); } }
  assert.ok(!seen.has('gamjasakura')); assert.ok(new Set([...seen].map((n) => n.slice(0, 3))).size > 200, '첫머리도 여러 가지'); assert.ok(st.used.length <= 220);
});

test('같은 게임이 다시 물으면 같은 이름, 써 본 이름은 빼고, 다 써 보면 새 이름, 한 시간 뒤에는 새로', () => {
  const N = Names(), st = N.fix({}), a = N.give(st, 'P1', [], T0), b = N.give(st, 'P1', {}, T0 + 15000); assert.ok(a.changed && !b.changed); assert.deepStrictEqual(b.names, a.names);
  assert.deepStrictEqual(N.give(st, 'P1', [a.names[0]], T0 + 30000).names, a.names.slice(1));
  const c = N.give(st, 'P1', a.names, T0 + 45000).names; assert.ok(c.length === 3 && c.every((n) => !a.names.includes(n))); assert.ok(N.give(st, 'P1', [], T0 + 3 * 3600e3).names.every((n) => !a.names.includes(n) && !c.includes(n)));
});

test('형이 적은 이름: 먼저 하나씩 나가고, 칠 수 없는 이름은 안 받고, 이미 쓴 이름은 빼고 알려 줘요. 다시 켜도 남아요', () => {
  const dir = tmp(); let S = Store(dir, { taken: () => ['Already1'] });
  assert.throws(() => S.act.names({ t: '감자' })); assert.throws(() => S.act.names({ t: 'abc' })); assert.throws(() => S.act.names({ t: 'a'.repeat(13) }));
  assert.deepStrictEqual(S.act.names({ t: 'KimchiGoku\nkimchigoku\nTteokLuffy\nAlready1' }), { ok: true, n: 2, skip: ['Already1'] });
  const a = S.name('P1', [], T0); assert.strictEqual(a[0], 'KimchiGoku'); assert.strictEqual(S.name('P2', [], T0)[0], 'TteokLuffy'); assert.deepStrictEqual(S.view(T0).names.mine, []);
  S.close(); S = Store(dir); assert.deepStrictEqual(S.name('P1', [], T0 + 1000), a); assert.deepStrictEqual(S.act.names({ t: 'KimchiGoku' }).skip, ['KimchiGoku']);
});

test('서버: 이름을 달라고 한 보고에만 붙고, 등록 안 한 프로필도 받고, 게임 안이거나 자료가 이상하면 안 줘요', async () => {
  const port = await new Promise((ok) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }), url = 'http://127.0.0.1:' + port;
  srvs.push(spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: tmp(), OPEN_ACCESS: '1', LUA_TOKEN: 'L' }, stdio: 'ignore' }));
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/health'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  const post = async (p, b, t) => { const r = await fetch(url + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };
  const say = async (b) => (await post('lua/worker', { profile_id: 7, v: '0.8.0', by: 'hyeong AIO', stage: 'login', ...b }, 'L')).body;
  const plain = await say({}); assert.ok(plain.cmd && !('names' in plain)); const a = await say({ nm: [] }), b = await say({ nm: {} }); assert.ok(a.cmd === plain.cmd && a.names.length === 3); assert.deepStrictEqual(b.names, a.names);
  assert.ok(!('names' in await say({ nm: 5 })) && !('names' in await say({ nm: [], stage: 'field', char: 'Aa', level: 3, map: 1 })) && !('names' in await say({ nm: [], profile_id: 'x' })));
  assert.strictEqual((await post('talk/names', { t: '한글' })).status, 400); assert.strictEqual((await post('talk/names', { t: 'MyName77' })).body.n, 1); assert.strictEqual((await say({ nm: [], profile_id: 8 })).names[0], 'MyName77');
  const v = (await (await fetch(url + '/api/talk')).json()).names; assert.ok(v.total === 6 && v.gave[0].n && v.mine.length === 0, JSON.stringify(v));
});
