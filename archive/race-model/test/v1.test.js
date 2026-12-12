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

test('이상한 주소나 중간에 끊긴 요청에도 V1 서버는 계속 떠 있어요', async () => {
  const net = require('net');
  const { port } = new URL(base);
  const raw = (txt, hang) => new Promise((done) => {
    const s = net.connect(+port, '127.0.0.1', () => { s.write(txt); if (hang) setTimeout(() => s.destroy(), 100); });
    let got = ''; s.on('data', (d) => { got += d; }); s.on('close', () => done(got.split('\r\n')[0])); s.on('error', () => done('socket error'));
  });
  assert.strictEqual(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), 'HTTP/1.1 400 Bad Request');
  assert.strictEqual(await raw('GET /%E0%A4%A HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), 'HTTP/1.1 400 Bad Request');
  await raw('POST /api/feed HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 5000\r\n\r\n{"rows":[', true);   // 허브 전송이 중간에 끊김
  await new Promise((r) => setTimeout(r, 300));
  assert.strictEqual((await fetch(base + '/health')).status, 200);
});

/* 형 규칙 (2026-12-09 23:22 KST): READY는 정해진 하루 시간 없이 ENTRY의 남는 시간만 채워요. READY 전 RACER(SPARE 포함)가 먼저 */
const H = 3600e3, DAY = Date.UTC(2026, 11, 10, 1);
const racer = (name, stage, extra) => Object.assign({ name, perf: 1, speed: 1, safety: 1, preferred_start: 0 },
  stage === 'READY' ? { perf: 15, ready_at: new Date(DAY - 10 * H).toISOString() } : {},
  stage === 'FINISH' ? { perf: 22, speed: 22, safety: 22, perf_missions: 2, speed_missions: 2, safety_missions: 2, ready_at: new Date(DAY - 300 * H).toISOString() } : {}, extra);
const hoursOf = (stages, spare) => {
  const cars = stages.map((s, i) => racer('r' + i, s)).concat(spare ? [racer('sp', spare, { spare: true })] : []);
  const s = V1Schedule.build(cars, [{ name: 'E', cars: ['r0', 'r1', 'r2'], spare: spare ? 'sp' : undefined }], DAY);
  const h = { A: 0, B: 0, C: 0, S: 0, short: 0 };
  s.forEach((b) => { if (b.car) h[b.letter] += b.end - b.start; else if (b.kind === 'SPARE 부족') h.short += b.end - b.start; });
  return { h, s };
};
test('READY는 고정 시간이 없고, NEWBIE와 SPARE가 먼저 달려요', () => {
  const { h, s } = hoursOf(['NEWBIE', 'NEWBIE', 'READY'], 'NEWBIE');
  assert.ok(h.A >= 8.4 && h.B >= 8.4, JSON.stringify(h));
  assert.ok(h.S >= 6, 'SPARE가 READY보다 먼저: ' + JSON.stringify(h));
  assert.ok(s.filter((b) => b.car === 'r2').every((b) => b.why === 'READY가 빈 시간을 채움'), 'READY는 남는 시간만');
  assert.ok(h.A + h.B + h.C + h.S <= 24 + 1e-9);
});
test('READY가 여럿이면 남는 시간을 똑같이 나눠요', () => {
  const { h } = hoursOf(['READY', 'READY', 'READY'], 'NEWBIE');
  assert.ok(h.S >= 8.4, JSON.stringify(h));
  assert.ok(Math.max(h.A, h.B, h.C) - Math.min(h.A, h.B, h.C) < 0.2, JSON.stringify(h));
  assert.ok(h.A > 4, JSON.stringify(h));
});
test('CAR 3대가 모두 FINISH여도 SPARE는 자기 ENTRY 트랙을 달려요, 모두 FINISH면 SPARE 부족 없음', () => {
  const a = hoursOf(['FINISH', 'FINISH', 'FINISH'], 'NEWBIE');
  assert.ok(a.h.S >= 8.4 && a.h.short === 0, JSON.stringify(a.h));
  const b = hoursOf(['FINISH', 'FINISH', 'FINISH'], 'FINISH');
  assert.deepStrictEqual(b.s, []);
  const c = hoursOf(['FINISH', 'FINISH', 'NEWBIE']);   // SPARE 없는 ENTRY: 빈 시간은 SPARE 부족으로 보여요
  assert.ok(c.h.C >= 8.4 && c.h.short > 0, JSON.stringify(c.h));
});
test('READY도 FINISH도 없는 ENTRY는 예전 스케줄 그대로예요', () => {
  const { h } = hoursOf(['NEWBIE', 'NEWBIE', 'NEWBIE'], 'NEWBIE');
  assert.ok(h.A > 5 && h.B > 5 && h.C > 5 && h.S > 0, JSON.stringify(h));
});
