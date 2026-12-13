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

test('고장 뒤에도 허브가 보낸 레벨과 V1 수정이 들어가요', async () => {
  await call('POST', '/api/leagues/upsert', { rows: [{ no: 1 }] });
  await call('POST', '/api/cars/upsert', { rows: ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'c1', 'c2', 'c3'].map((name) => ({ name })) });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.0.0.1:80:u:p' }, { line: '10.0.0.2:80:u:p' }, { line: '10.0.0.3:80:u:p' }] });
  const ent = await call('POST', '/api/entries/upsert', { rows: [
    { name: 'E1', league: '1', cars: ['a1', 'a2', 'a3'], component: '10.0.0.1:80:u:p' },
    { name: 'E2', league: '1', cars: ['b1', 'b2', 'b3'], component: '10.0.0.2:80:u:p' }] });
  assert.strictEqual(ent.status, 200);
  const fault = await call('POST', '/api/feed', { rows: [], faults: [{ car: 'a1', t: Date.now(), why: '고장' }] });
  assert.deepStrictEqual(fault.j.repairs, ['E1']);
  const lv = await call('POST', '/api/feed', { rows: [{ name: 'b1', level: 9, level_to: 'perf', trait: '승부사' }] });
  assert.strictEqual(lv.status, 200, JSON.stringify(lv.j));
  assert.strictEqual((await call('POST', '/api/cars/upsert', { rows: [{ name: 'b2', preferred_start: 5 }] })).status, 200);
  const all = (await call('GET', '/api/all')).j;
  const car = (n) => all.cars.find((c) => c.name === n);
  assert.strictEqual(car('b1').perf, 9);
  assert.strictEqual(car('b1').perf_trait, null);   // 성격은 2026-12-12부터 안 씀 (레거시 칸만 남음)
  assert.ok(['a1', 'a2', 'a3'].every((n) => car(n).repair), 'E1의 CAR 3대는 REPAIR');
  assert.ok(!all.schedule.blocks.some((b) => ['a1', 'a2', 'a3'].includes(b.car)));
  const rep = all.repairs.find((r) => r.name === 'E1');
  assert.ok(rep && !('spare' in rep) && !('spares' in rep));
  // REPAIR 중인 CAR를 새로 넣는 것은 여전히 막아요
  const put = await call('POST', '/api/entries/upsert', { rows: [{ name: 'E3', league: '1', cars: ['c1', 'c2', 'a2'], component: '10.0.0.3:80:u:p' }] });
  assert.strictEqual(put.status, 400);
});

test('SPARE는 없어요: 보낸 spare 칸은 저장하지 않아요', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'g1' }, { name: 'g2' }, { name: 'g3' }, { name: 'gs', spare: true }] });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.0.0.6:80:u:p' }] });
  const r = await call('POST', '/api/entries/upsert', { rows: [{ name: 'E6', cars: ['g1', 'g2', 'g3'], spare: 'gs', component: '10.0.0.6:80:u:p' }] });
  assert.strictEqual(r.status, 200);
  const all = (await call('GET', '/api/all')).j;
  assert.ok(!('spare' in all.entries.find((e) => e.name === 'E6')));
  assert.ok(!('spare' in all.cars.find((c) => c.name === 'gs')));
});

test('고장 신호는 RACER 줄이 잘못돼도 처리돼요', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'd1' }, { name: 'd2' }, { name: 'd3' }] });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.0.0.4:80:u:p' }] });
  await call('POST', '/api/entries/upsert', { rows: [{ name: 'E4', league: '1', cars: ['d1', 'd2', 'd3'], component: '10.0.0.4:80:u:p' }] });
  const r = await call('POST', '/api/feed', { rows: 'nope', faults: [{ car: 'd2', t: Date.now() }] });
  assert.deepStrictEqual(r.j.repairs, ['E4']);
});

test('고장은 꺼짐 신호를 끈 RACER도 멈춰요, REPAIR 중인 CAR는 다시 못 꺼요', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'f1' }, { name: 'f2' }, { name: 'f3' }] });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.0.0.5:80:u:p' }] });
  await call('POST', '/api/entries/upsert', { rows: [{ name: 'E5', league: '1', cars: ['f1', 'f2', 'f3'], component: '10.0.0.5:80:u:p' }] });
  assert.deepStrictEqual((await call('POST', '/api/cars/free', { names: ['f3', 'f1'], minutes: 60 })).j.cars, ['f3', 'f1']);
  await call('POST', '/api/feed', { rows: [], faults: [{ car: 'f2', t: Date.now() }] });
  let all = (await call('GET', '/api/all')).j;
  assert.ok(['f1', 'f3'].every((n) => !all.cars.find((c) => c.name === n).free_until));
  const again = (await call('POST', '/api/cars/free', { names: ['f3'], minutes: 60 })).j;
  assert.deepStrictEqual([again.cars, again.refused], [[], ['f3']]);
  assert.deepStrictEqual((await call('POST', '/api/cars/free', { names: ['f3'], minutes: 0 })).j.cars, ['f3']);   // 끄기는 언제나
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
test('CAR가 빠지면 그 교대는 빈자리 (대신 달리는 CAR 없음)', () => {
  const cars = crewOf([0, 8, 16]);
  const a = V1Schedule.build(cars.filter((c) => c.name !== 'r1'), [{ name: 'E', cars: ['r0', 'r1', 'r2'], spare: 'r9' }], DAY);
  assert.deepStrictEqual(a.map((r) => r.kind).sort(), ['러닝', '러닝', '빈자리']);
  const gap = a.find((r) => !r.car); assert.ok(gap.slot === 'B' && gap.letter === 'B', JSON.stringify(a));
  assert.ok(Math.abs(a.reduce((t, r) => t + r.hours, 0) - 24) < 1e-6);
  const c = V1Schedule.build(cars, [{ name: 'E', cars: ['r0', 'r1', 'r2'] }], DAY);
  assert.ok(!c.some((r) => r.kind !== '러닝'));
  assert.deepStrictEqual(V1Schedule.build([], [{ name: 'E', cars: ['r0', 'r1', 'r2'] }], DAY), []);
});
test('예전 경주 단계 값이 남아 있어도 모두 레벨링이에요 (FINISH였던 CAR도 계속 달림)', () => {
  const old = racer('x', { perf: 22, speed: 22, safety: 22, perf_missions: 2, speed_missions: 2, safety_missions: 2, ready_at: '2026-11-01T00:00:00Z' });
  assert.strictEqual(V1Schedule.stageOf(old), 'LEVELING');
  assert.deepStrictEqual(V1Schedule.goalOf(old), { stage: 'LEVELING', skill: V1Schedule.terms().skill, level: null, missions: 0 });
  const s = V1Schedule.build([old, racer('y'), racer('z')], [{ name: 'E', cars: ['x', 'y', 'z'] }], DAY);
  assert.ok(s.some((r) => r.car === 'x'));
});
test('첫 번째 캐릭터(perf 칸) 하나만 키워요: 기량 바꾸기 없음, RUN · 임무 칸 안 받음. 예전 데이터 칸은 지우지 않아요', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'k1', perf: 22, perf_missions: 2, ready_at: '2026-11-01T00:00:00Z' }] });
  assert.strictEqual((await call('POST', '/api/terms/set', { skill: 'speed' })).status, 400);   // 바꿀 값 없음
  assert.strictEqual((await call('POST', '/api/terms/set', { start: 24 })).status, 400);
  assert.strictEqual((await call('POST', '/api/terms/set', { start: 6 })).status, 200);
  const hub = await (await fetch(base + '/api/all?hub=1')).json();
  const k1 = hub.cars.find((c) => c.name === 'k1');
  assert.deepStrictEqual(k1.goal, { stage: 'LEVELING', skill: 'perf', level: null, missions: 0 });
  assert.strictEqual(hub.terms.skill, 'perf'); assert.strictEqual(hub.terms.start, 6); assert.ok(!('missions_each' in hub.terms));
  assert.strictEqual(k1.perf_missions, 2); assert.strictEqual(k1.ready_at, '2026-11-01T00:00:00.000Z');
  // 허브가 다른 기량 이름을 보내도 레벨은 그 캐릭터 칸(perf)으로, RUN · 임무 칸은 버려요
  await call('POST', '/api/feed', { rows: [{ name: 'k1', level: 30, level_to: 'speed', run: 2, run_main: true, runs: 1, missions: 2, points: 7 }] });
  const all = (await call('GET', '/api/all')).j;
  const c = all.cars.find((x) => x.name === 'k1'), lv = all.live.find((x) => x.name === 'k1');
  assert.deepStrictEqual([c.perf, c.speed, lv.level_to], [30, 1, 'perf']);
  assert.ok(!['run', 'run_main', 'runs', 'missions'].some((k) => k in lv));
  assert.deepStrictEqual(all.score.cars.k1, { perf: 7, total: 7 });
  // SIMULATION "새 슬롯"(force)은 지웠어요 (형 2026-12-13): 길도 없고, CAR에 force 칸도 없어요
  assert.strictEqual((await call('POST', '/api/cars/force', { names: ['k1'], to: 'NEWBIE' })).status, 405);
  assert.ok(!('force' in (await (await fetch(base + '/api/all?hub=1')).json()).cars.find((c) => c.name === 'k1')));
  await call('POST', '/api/terms/set', { start: 0 });
});

test('끊김 원인: 허브 waits를 그대로 보여 주고, 켜진 뒤 첫 소식(since)은 소식이 이어지는 동안 그대로예요', async () => {
  const t0 = Date.now() - 10 * 60 * 1000;
  await call('POST', '/api/feed', { rows: [{ name: 'w1', level: 5, t: t0 }], waits: [{ car: 'w2', kind: 'login', why: 'Violet 로그인 풀림' }, { car: 'w3', kind: '이상한값', why: 'x' }, { kind: 'shift' }] });
  await call('POST', '/api/feed', { rows: [{ name: 'w1', level: 6, t: t0 + 60 * 1000 }] });
  let now = (await call('GET', '/api/now')).j;
  const w1 = now.live.find((x) => x.name === 'w1');
  assert.strictEqual(w1.since, new Date(t0).toISOString());                    // 1분 뒤 소식: 같은 켜짐
  assert.deepStrictEqual(now.waits.list, [{ car: 'w2', kind: 'login', why: 'Violet 로그인 풀림' }, { car: 'w3', kind: 'launch', why: 'x' }]);
  await call('POST', '/api/feed', { rows: [{ name: 'w1', level: 6, t: t0 + 5 * 60 * 1000 }] });   // 4분 끊겼다 다시: 새로 셈
  now = (await call('GET', '/api/now')).j;
  assert.strictEqual(now.live.find((x) => x.name === 'w1').since, new Date(t0 + 5 * 60 * 1000).toISOString());
});

test('LIVE: 허브가 보낸 맵·채널을 저장하고, 맵 없는 보고는 마지막 맵을 그대로 둬요 (형, 2026-12-13)', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'm1' }] });
  const t = Date.now();
  await call('POST', '/api/feed', { rows: [{ name: 'm1', t, stage: 'FIELD', stage_label: '필드', map_id: 100000000, map_name: '헤네시스', ch: 4 }] });
  await call('POST', '/api/feed', { rows: [{ name: 'm1', t: t + 1000 }] });          // 오류 알림처럼 맵·화면이 없는 보고
  let lv = (await call('GET', '/api/all')).j.live.find((x) => x.name === 'm1');
  assert.deepStrictEqual([lv.map_id, lv.map_name, lv.ch, lv.stage_label], [100000000, '헤네시스', 4, '필드']);
  await call('POST', '/api/feed', { rows: [{ name: 'm1', t: t + 2000, stage: 'LOGIN', stage_label: '로그인 화면' }] });
  lv = (await call('GET', '/api/all')).j.live.find((x) => x.name === 'm1');
  assert.deepStrictEqual([lv.map_id, lv.ch, lv.stage_label], [null, null, '로그인 화면']);
});

test('LIVE: IGN도 저장해요 (형, 2026-12-13)', async () => {
  await call('POST', '/api/cars/upsert', { rows: [{ name: 'g1' }] });
  await call('POST', '/api/feed', { rows: [{ name: 'g1', t: Date.now(), stage: 'FIELD', map_id: 1, ch: 0, ign: 'Racer01' }] });
  assert.strictEqual((await call('GET', '/api/all')).j.live.find((x) => x.name === 'g1').ign, 'Racer01');
});

test('TEST 탭: ENTRY를 CAR째 빼 두었다가 다시 등록해요', async () => {
  await call('POST', '/api/leagues/upsert', { rows: [{ no: 7 }] });
  await call('POST', '/api/cars/upsert', { rows: ['t1', 't2', 't3', 'u1'].map((name) => ({ name, secret: 'pw-' + name })) });
  await call('POST', '/api/components/upsert', { rows: [{ line: '10.9.0.1:80:u:p' }] });
  assert.strictEqual((await call('POST', '/api/entries/upsert', { rows: [{ name: 'T1', league: '7', cars: ['t1', 't2', 't3'], component: '10.9.0.1:80:u:p' }] })).status, 200);
  await call('POST', '/api/feed', { rows: [{ name: 't1', level: 12, level_to: 'perf' }] });
  const park = await call('POST', '/api/tests/park', {});
  assert.strictEqual(park.status, 200, JSON.stringify(park.j));
  let all = (await call('GET', '/api/all')).j;
  assert.strictEqual(all.entries.length, 0);
  assert.ok(!all.cars.some((c) => c.name.startsWith('t')));
  assert.ok(all.cars.some((c) => c.name === 'u1'));                       // ENTRY 없는 CAR는 그대로
  assert.ok(all.components.some((c) => c.name === '10.9.0.1:80:u:p'));    // COMPONENTS도 그대로
  const t = all.tests.find((x) => x.entry === 'T1');
  assert.ok(t); assert.strictEqual(t.cars[0].perf, 12); assert.strictEqual(t.cars[0].secret, 'pw-t1');
  assert.ok(!('tests' in (await call('GET', '/api/all?hub=1')).j));           // 허브에는 안 감
  const back = await call('POST', '/api/tests/restore', { names: [t.name] });
  assert.strictEqual(back.j.restored, 1, JSON.stringify(back.j));
  all = (await call('GET', '/api/all')).j;
  const e = all.entries.find((x) => x.name === 'T1');
  assert.deepStrictEqual(e.cars, ['t1', 't2', 't3']); assert.strictEqual(e.league, '7');
  assert.strictEqual(all.cars.find((c) => c.name === 't1').perf, 12);
  assert.ok(!all.tests.some((x) => x.entry === 'T1'));
});
