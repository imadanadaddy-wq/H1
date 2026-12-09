// V1 회귀 시험: node --test test/   (서버를 빈 데이터 폴더로 띄워서 실제 API로 확인해요)
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const V1Schedule = require('../public/schedule.js');

let srv, base;
const call = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* 빈 답 */ }
  return { status: r.status, j };
};
before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1test-'));
  const port = 4100 + Math.floor(Math.random() * 800);
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, OPEN_ACCESS: '1' }, stdio: 'ignore' });
  base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) { try { await fetch(base + '/health'); return; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  throw new Error('V1 서버가 안 떠요');
});
after(() => srv && srv.kill());

test('고장 뒤에도 허브가 보낸 레벨과 V1 수정이 들어가요 (다른 ENTRY의 SPARE가 함께 REPAIR여도)', async () => {
  await call('POST', '/api/leagues/upsert', { rows: [{ no: 1 }] });
  await call('POST', '/api/cars/upsert', { rows: ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'c1', 'c2', 'c3'].map((name) => ({ name })).concat([{ name: 's1', spare: true }, { name: 's2', spare: true }, { name: 's3', spare: true }]) });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.0.0.1:80:u:p' }, { line: '10.0.0.2:80:u:p' }, { line: '10.0.0.3:80:u:p' }] });
  const ent = await call('POST', '/api/entries/upsert', { rows: [
    { name: 'E1', league: '1', cars: ['a1', 'a2', 'a3'], spare: 's1', component: '10.0.0.1:80:u:p' },
    { name: 'E2', league: '1', cars: ['b1', 'b2', 'b3'], spare: 's2', component: '10.0.0.2:80:u:p' }] });
  assert.strictEqual(ent.status, 200);
  // s2가 예전에 E1의 COMPONENTS로 달린 적이 있어요 (SPARE가 한 ENTRY에 묶이기 전)
  assert.strictEqual((await call('POST', '/api/feed', { rows: [{ name: 's2', level: 3, level_to: 'perf', component: '10.0.0.1:80' }] })).status, 200);
  const fault = await call('POST', '/api/feed', { rows: [], faults: [{ car: 'a1', t: Date.now(), why: '고장' }] });
  assert.deepStrictEqual(fault.j.repairs, ['E1']);
  const lv = await call('POST', '/api/feed', { rows: [{ name: 'b1', level: 9, level_to: 'perf', trait: '승부사' }] });
  assert.strictEqual(lv.status, 200, JSON.stringify(lv.j));
  assert.strictEqual((await call('POST', '/api/cars/upsert', { rows: [{ name: 'b2', preferred_start: 5 }] })).status, 200);
  const all = (await call('GET', '/api/all')).j;
  const car = (n) => all.cars.find((c) => c.name === n);
  assert.strictEqual(car('b1').perf, 9);
  assert.strictEqual(car('b1').perf_trait, '승부사');
  assert.ok(car('s2').repair_until, 's2는 7일 REPAIR');
  assert.strictEqual(all.entries.find((e) => e.name === 'E2').spare, 's2', 'E2 자리는 그대로');
  // REPAIR 중인 s2는 E2 빈자리를 달리지 않아요 (SPARE 부족)
  assert.ok(!all.schedule.blocks.some((b) => b.car === 's2'));
  // REPAIR 중인 CAR를 새로 넣는 것은 여전히 막아요
  const put = await call('POST', '/api/entries/upsert', { rows: [{ name: 'E3', league: '1', cars: ['c1', 'c2', 'c3'], spare: 'a2', component: '10.0.0.3:80:u:p' }] });
  assert.strictEqual(put.status, 400);
});

test('고장 신호는 RACER 줄이 잘못돼도 처리돼요', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'd1' }, { name: 'd2' }, { name: 'd3' }] });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.0.0.4:80:u:p' }] });
  await call('POST', '/api/entries/upsert', { rows: [{ name: 'E4', league: '1', cars: ['d1', 'd2', 'd3'], component: '10.0.0.4:80:u:p' }] });
  const r = await call('POST', '/api/feed', { rows: 'nope', faults: [{ car: 'd2', t: Date.now() }] });
  assert.deepStrictEqual(r.j.repairs, ['E4']);
});

test('고장은 꺼짐 신호를 끈 RACER도 멈춰요, REPAIR 중인 CAR는 다시 못 꺼요', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'f1' }, { name: 'f2' }, { name: 'f3' }, { name: 'fs', spare: true }] });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.0.0.5:80:u:p' }] });
  await call('POST', '/api/entries/upsert', { rows: [{ name: 'E5', league: '1', cars: ['f1', 'f2', 'f3'], spare: 'fs', component: '10.0.0.5:80:u:p' }] });
  assert.deepStrictEqual((await call('POST', '/api/cars/free', { names: ['fs', 'f1'], minutes: 60 })).j.cars, ['fs', 'f1']);
  await call('POST', '/api/feed', { rows: [], faults: [{ car: 'f2', t: Date.now() }] });
  let all = (await call('GET', '/api/all')).j;
  assert.ok(['f1', 'fs'].every((n) => !all.cars.find((c) => c.name === n).free_until));
  const again = (await call('POST', '/api/cars/free', { names: ['fs'], minutes: 60 })).j;
  assert.deepStrictEqual([again.cars, again.refused], [[], ['fs']]);
  assert.deepStrictEqual((await call('POST', '/api/cars/free', { names: ['fs'], minutes: 0 })).j.cars, ['fs']);   // 끄기는 언제나
});

test('FINISH된 SPARE CAR는 스케줄에 안 들어가요 (SPARE 부족)', () => {
  const now = Date.UTC(2026, 11, 10, 12);
  const done = { name: 'sp', spare: true, perf: 22, speed: 22, safety: 22, perf_missions: 2, speed_missions: 2, safety_missions: 2, ready_at: '2026-12-01T00:00:00Z' };
  const cars = [{ name: 'x1', perf: 3 }, { name: 'x2', perf: 3 }, { name: 'x3', perf: 3 }, done];
  const s = V1Schedule.build(cars, [{ name: 'E', cars: ['x1', 'x2', 'x3'], spare: 'sp' }], now);
  assert.ok(!s.some((b) => b.car === 'sp'));
  const fresh = V1Schedule.build(cars.slice(0, 3).concat([{ ...done, perf: 3, speed: 1, safety: 1 }]), [{ name: 'E', cars: ['x1', 'x2', 'x3'], spare: 'sp' }], now);
  assert.ok(fresh.some((b) => b.car === 'sp' && b.kind === 'SPARE') || !fresh.some((b) => b.kind === 'SPARE 부족'));
});

test('허브용 읽기: CAR마다 goal, 같은 내용이면 304', async () => {
  const r1 = await fetch(base + '/api/all?hub=1');
  assert.strictEqual(r1.status, 200);
  const j = await r1.json();
  assert.ok(j.cars.every((c) => c.goal && c.goal.stage));
  const r2 = await fetch(base + '/api/all?hub=1', { headers: { 'If-None-Match': r1.headers.get('etag') } });
  assert.strictEqual(r2.status, 304);
});
