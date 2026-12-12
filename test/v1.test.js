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

/* 레벨링 모델 (형, 2026-12-12): 단계 없음, CAR 3대가 24시간을 3교대로 (한 교대 7~9시간, 합 24시간) */
const H = 3600e3, DAY = Date.UTC(2026, 11, 10, 1);
const racer = (name, extra) => Object.assign({ name, perf: 1, speed: 1, safety: 1, preferred_start: 0 }, extra);
const crewOf = (prefs) => prefs.map((p, i) => racer('r' + i, { preferred_start: p }));
const cover = (rows) => {   /* 하루(0~24시)를 몇 시간 덮는지, 겹침 없이 */
  const segs = []; rows.forEach((r) => { const a = ((r.start % 24) + 24) % 24, len = r.end - r.start; if (a + len <= 24 + 1e-9) segs.push([a, a + len]); else { segs.push([a, 24]); segs.push([0, a + len - 24]); } });
  segs.sort((x, y) => x[0] - y[0]); let t = 0, end = 0; segs.forEach(([a, b]) => { assert.ok(a >= end - 1e-6, '교대가 겹치면 안 돼요 ' + JSON.stringify(segs)); t += b - a; end = b; }); return t;
};
test('CAR 3대가 24시간을 3교대로 빈틈없이 나눠요 (한 교대 7~9시간, 날마다 달라짐)', () => {
  const seen = new Set();
  for (let d = 0; d < 60; d++) {
    const s = V1Schedule.build(crewOf([0, 8, 16]), [{ name: 'E' + (d % 7), cars: ['r0', 'r1', 'r2'] }], DAY + d * 24 * H);
    assert.strictEqual(s.length, 3);
    assert.deepStrictEqual(s.map((r) => r.letter).sort(), ['A', 'B', 'C']);
    s.forEach((r) => { assert.ok(r.hours >= 7 - 1e-9 && r.hours <= 9 + 1e-9, 'r.hours ' + r.hours); assert.strictEqual(r.kind, '러닝'); });
    assert.ok(Math.abs(s.reduce((a, r) => a + r.hours, 0) - 24) < 1e-9);
    assert.ok(Math.abs(cover(s) - 24) < 1e-6);
    seen.add(s.map((r) => r.hours.toFixed(2)).join('/'));
  }
  assert.ok(seen.size > 10, '교대 길이가 날마다 바뀌어요');
});
test('3그룹: 그룹 A가 정한 시각쯤 시작하고 B, C가 이어 달려요 (ENTRY마다 조금씩 흩어짐)', () => {
  const near = (a, b) => { const d = Math.abs(a - b) % 24; return Math.min(d, 24 - d); };
  for (const st of [0, 13]) {
    V1Schedule.setTerms({ start: st });
    const starts = new Set();
    for (let i = 0; i < 50; i++) {
      const s = V1Schedule.build(crewOf([5, 5, 5]), [{ name: 'E' + i, cars: ['r0', 'r1', 'r2'] }], DAY);
      const r = (l) => s.find((x) => x.letter === l);
      assert.ok(near(r('A').start, st) <= 0.5 + 1e-9, 'A ' + r('A').start);
      assert.ok(near(r('B').start, (r('A').start + r('A').hours) % 24) < 1e-6 && near(r('C').start, (r('B').start + r('B').hours) % 24) < 1e-6);
      starts.add(r('B').start.toFixed(2));
    }
    assert.ok(starts.size > 10, '교대 바뀌는 시각이 ENTRY마다 흩어져요');
  }
  V1Schedule.setTerms({ start: 0 });
});
test('600대 · 200개를 넣으면 ENTRY 200개 스케줄이 나와요 (그룹마다 200대)', () => {
  const cars = Array.from({ length: 600 }, (_, i) => racer('c' + i));
  const ents = Array.from({ length: 200 }, (_, i) => ({ name: 'E' + i, cars: ['c' + 3 * i, 'c' + (3 * i + 1), 'c' + (3 * i + 2)] }));
  const s = V1Schedule.build(cars, ents, DAY);
  assert.strictEqual(s.length, 600);
  ['A', 'B', 'C'].forEach((L) => assert.strictEqual(s.filter((r) => r.letter === L).length, 200));
});
test('CAR가 빠지면 SPARE CAR가 그 교대를 대신, SPARE도 없으면 SPARE 부족', () => {
  const cars = crewOf([0, 8, 16]).concat([racer('sp', { spare: true })]);
  const a = V1Schedule.build(cars.filter((c) => c.name !== 'r1'), [{ name: 'E', cars: ['r0', 'r1', 'r2'], spare: 'sp' }], DAY);
  const sp = a.find((r) => r.car === 'sp');
  assert.ok(sp && sp.kind === 'SPARE' && sp.slot === 'B', JSON.stringify(a));
  assert.ok(Math.abs(cover(a) - 24) < 1e-6);
  const b = V1Schedule.build(cars.filter((c) => c.name !== 'r1' && c.name !== 'r2'), [{ name: 'E', cars: ['r0', 'r1', 'r2'], spare: 'sp' }], DAY);
  assert.deepStrictEqual(b.map((r) => r.kind).sort(), ['SPARE', 'SPARE 부족', '러닝']);
  const c = V1Schedule.build(cars.slice(0, 3), [{ name: 'E', cars: ['r0', 'r1', 'r2'] }], DAY);
  assert.ok(!c.some((r) => r.kind !== '러닝'), '다 있으면 SPARE는 안 나가요');
  assert.deepStrictEqual(V1Schedule.build([], [{ name: 'E', cars: ['r0', 'r1', 'r2'] }], DAY), []);
});
test('예전 경주 단계 값이 남아 있어도 모두 레벨링이에요 (FINISH였던 CAR도 계속 달림)', () => {
  const old = racer('x', { perf: 22, speed: 22, safety: 22, perf_missions: 2, speed_missions: 2, safety_missions: 2, ready_at: '2026-11-01T00:00:00Z' });
  assert.strictEqual(V1Schedule.stageOf(old), 'LEVELING');
  assert.deepStrictEqual(V1Schedule.goalOf(old), { stage: 'LEVELING', skill: V1Schedule.terms().skill, level: null, missions: 0 });
  const s = V1Schedule.build([old, racer('y'), racer('z')], [{ name: 'E', cars: ['x', 'y', 'z'] }], DAY);
  assert.ok(s.some((r) => r.car === 'x'));
});
test('키우는 기량은 PART에서 바꾸고, 허브 goal에 그대로 가요. 예전 데이터 칸은 지우지 않아요', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'k1', perf: 22, perf_missions: 2, ready_at: '2026-11-01T00:00:00Z' }] });
  assert.strictEqual((await call('POST', '/api/terms/set', { skill: 'nope' })).status, 400);
  assert.strictEqual((await call('POST', '/api/terms/set', { start: 24 })).status, 400);
  assert.strictEqual((await call('POST', '/api/terms/set', { skill: 'speed', start: 6 })).status, 200);
  const hub = await (await fetch(base + '/api/all?hub=1')).json();
  const k1 = hub.cars.find((c) => c.name === 'k1');
  assert.deepStrictEqual(k1.goal, { stage: 'LEVELING', skill: 'speed', level: null, missions: 0 });
  assert.strictEqual(hub.terms.skill, 'speed'); assert.strictEqual(hub.terms.start, 6);
  assert.strictEqual(k1.perf_missions, 2); assert.strictEqual(k1.ready_at, '2026-11-01T00:00:00.000Z');
  const f = await call('POST', '/api/cars/force', { names: ['k1'], to: 'NEWBIE' });
  assert.strictEqual(f.status, 200);
  assert.strictEqual((await call('POST', '/api/cars/force', { names: ['k1'], to: 'READY' })).status, 400);
  await call('POST', '/api/terms/set', { skill: 'perf', start: 0 });
});

test('루아용 짝 목록: CAR 이름 · 프록시 IP · 포트 · 그룹 · ENTRY (탭으로 나눔)', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'p1' }, { name: 'p2' }, { name: 'p3' }] });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.9.9.9:8080:u:p' }] });
  await call('POST', '/api/entries/upsert', { rows: [{ name: 'EP', cars: ['p1', 'p2', 'p3'], component: '10.9.9.9:8080:u:p' }] });
  const r = await fetch(base + '/api/pairs'); const t = await r.text();
  assert.strictEqual(r.status, 200);
  const lines = t.trim().split('\n').filter((l) => l.endsWith('\tEP'));
  assert.deepStrictEqual(lines, ['p1\t10.9.9.9\t8080\tA\tEP', 'p2\t10.9.9.9\t8080\tB\tEP', 'p3\t10.9.9.9\t8080\tC\tEP']);
  assert.ok(!t.includes('\tu\t') && !t.includes(':p'), '프록시 아이디 · 비밀번호는 안 보내요');
});
