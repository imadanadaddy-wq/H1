// 실시간 기록 (형 2026-12-29): 켰을 때만 받고, 새 줄만 이어서 읽고, 24시간 뒤 꺼지고, 파일은 3일
const { test, after } = require('node:test'), assert = require('node:assert'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const Raw = require('../raw.js'), tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vcwr-')), srvs = []; after(() => srvs.forEach((s) => s.kill()));
const make = (dir, box) => Raw(dir, { on: () => box.on, now: () => box.t, day: (t) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10), who: (id) => 'C' + id });

test('켰을 때만 받고, after 뒤의 줄만 주고, PC 시계가 달라도 서버 시각으로, 24시간 뒤 저절로 꺼져요', () => {
  const box = { t: Date.parse('2026-12-29T05:00:00Z'), on: null }, dir = tmp(), R = make(dir, box), L = (...s) => s.map((x, k) => ({ t: 1000 + k, s: x }));
  assert.strictEqual(R.take({ profile_id: 5, now: 2000, lines: L('a') }).on, false); assert.ok(!R.on(5)); assert.deepStrictEqual(R.lines(5).rows, []);
  box.on = { at: new Date(box.t).toISOString() }; assert.ok(R.on(5) && !R.on(0) && !R.on(NaN));
  assert.deepStrictEqual(R.take({ profile_id: 5, now: 2000, lines: [...L('a', 'b'), { t: 1, s: 7 }, null] }), { ok: true, on: true, n: 2 });
  const a = R.lines(5); assert.deepStrictEqual(a.rows.map((r) => r.s), ['a', 'b']); assert.strictEqual(a.rows[0].at, box.t - 1000);
  R.take({ profile_id: 5, now: 2000, lines: L('c') }); assert.deepStrictEqual(R.lines(5, a.last).rows.map((r) => r.s), ['c']); assert.deepStrictEqual(R.lines(5, 0, 1).rows.map((r) => r.s), ['c']);
  assert.deepStrictEqual(R.lines(5, 0, 99, '2026-12-29').rows.map((r) => r.s), ['a', 'b', 'c']); assert.deepStrictEqual(R.lines(6, 0, 99, '2026-12-29').rows, []); assert.deepStrictEqual(R.lines(5, 0, 9, '2020-01-01').rows, []);
  box.t += 1000; const Q = make(dir, box); Q.take({ profile_id: 5, now: 2000, lines: L('d') }); assert.ok(Q.lines(5).rows[0].i > a.last, '다시 켜져도 번호가 커져요');
  box.t += 25 * 3600e3; assert.ok(!R.on(5)); assert.strictEqual(R.view().on, false);
});

test('한 번에 20명까지, 줄은 최근 3000개, 파일은 3일', () => {
  const box = { t: Date.parse('2026-12-29T05:00:00Z'), on: null }, dir = tmp(), R = make(dir, box); const go = () => { box.on = { at: new Date(box.t).toISOString() }; }; go();
  for (let k = 1; k <= 20; k++) assert.ok(R.take({ profile_id: k, now: 0, lines: [{ t: 0, s: 'x' }] }).on); assert.ok(!R.on(21) && R.on(3));
  for (let k = 0; k < 4; k++) R.take({ profile_id: 1, now: 0, lines: Array.from({ length: 1000 }, (_, i) => ({ t: 0, s: k + ':' + i })) }); assert.strictEqual(R.lines(1, 0, 20000).rows.length, 3000);
  box.t += 31 * 60e3; assert.ok(R.on(21)); R.take({ profile_id: 21, now: 0, lines: [{ t: 0, s: 'new' }] }); assert.strictEqual(R.view().cars.length, 20);
  for (let d = 0; d < 5; d++) { box.t += 24 * 3600e3; go(); R.take({ profile_id: 21, now: 0, lines: [{ t: 0, s: 'd' + d }] }); } assert.strictEqual(R.days().length, 3);
});

test('서버: 토큰이 있어야 보내고, 켜야 보고 답에 raw가 붙고, 메일은 가려요', async () => {
  const port = await new Promise((ok) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }), url = 'http://127.0.0.1:' + port;
  srvs.push(spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: tmp(), OPEN_ACCESS: '1', LUA_TOKEN: 'L' }, stdio: 'ignore' }));
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/health'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  const post = async (p, b, t) => { const r = await fetch(url + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json() }; }, get = async (p) => (await fetch(url + '/api/' + p)).json();
  const me = { profile_id: 7, v: '0.8.0', by: 'hyeong AIO', stage: 'field', char: 'Tester', level: 15, map: 10005060, ch: 3 };
  assert.strictEqual((await post('lua/worker', me, 'L')).j.raw, undefined); assert.strictEqual((await post('lua/raw', { profile_id: 7, lines: [] })).s, 401);
  assert.strictEqual((await post('raw/set', { on: true })).j.on, true); assert.strictEqual((await post('lua/worker', me, 'L')).j.raw, true);
  assert.strictEqual((await post('lua/raw', { profile_id: 7, now: Date.now(), lines: [{ t: Date.now(), s: 'hello a@b.com' }] }, 'L')).j.n, 1);
  const v = await get('raw'); assert.deepStrictEqual([v.on, v.cars[0].name, v.cars[0].n], [true, 'Tester', 1]); assert.strictEqual((await get('raw?id=7')).rows[0].s, 'hello ***'); assert.strictEqual((await get('raw/' + v.days[0] + '?id=7')).rows.length, 1);
  assert.strictEqual((await post('raw/set', { on: false })).j.on, false); assert.strictEqual((await post('lua/worker', me, 'L')).j.raw, undefined);
});
