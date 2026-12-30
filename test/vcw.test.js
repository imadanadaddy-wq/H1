// VCW 개편 (2026-12-16) 시험: PC · TRACK · CAR 상태 · 고장 규칙 · 스케줄 · 로그인
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const S = require('../public/schedule.js');

const servers = [];
// 빈 포트는 OS가 골라요 (12-18: 무작위 5000~5899는 앞 시험의 서버와 겹치면 새 서버가 못 뜨고, 시험이 옛 서버에 말을 걸었어요)
const freePort = () => new Promise((ok) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
async function start(env, dir) {
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-'));
  const port = await freePort();
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, VCW_FRESH_MS: '0', ...env }, stdio: 'ignore' });   // 새 캐릭터 간격은 그 시험에서만
  servers.push(srv);
  const base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) { try { await fetch(base + '/health'); return { base, dir, srv }; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  throw new Error('서버가 안 떠요');
}
after(() => servers.forEach((s) => s.kill()));

let B;
before(async () => { B = (await start({ OPEN_ACCESS: '1' })).base; });
const post = async (p, body, base = B, tok) => {
  const r = await fetch(base + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body || {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const all = async (base = B) => (await fetch(base + '/api/all')).json();
const car = (v, n) => v.cars.find((c) => c.name === n);
const tr = (v, code) => v.tracks.find((t) => t.code === code);

test('스케줄: 네 자리 하나하나 5시간 30분~6시간 30분, 합은 늘 24시간', () => {
  for (let k = 0; k < 3000; k++) {
    const len = S.lengths(S.seeded('T' + k + '|2026-12-' + (k % 28)));
    assert.strictEqual(len.length, 4);
    len.forEach((h) => assert.ok(h >= 5.5 - 1e-9 && h <= 6.5 + 1e-9, 'length ' + h));
    assert.ok(Math.abs(len.reduce((a, b) => a + b, 0) - 24) < 1e-9);
  }
  const rows = S.build([{ name: 'T1', pc: 1, cars: ['a', 'b', '', 'd'], component: 'x:1' }], (n) => n !== 'zzz', Date.UTC(2026, 11, 16));
  assert.deepStrictEqual(rows.map((r) => r.seat), ['A', 'B', 'C', 'D']);
  assert.strictEqual(rows[2].kind, '빈자리');
  assert.strictEqual(rows[2].car, null);
  assert.strictEqual(S.build([{ name: 'T2', pc: 1, cars: ['a', 'b', 'c', 'd'], component: '' }], () => true, Date.now()).length, 0, '심장 없는 TRACK은 안 달려요');
});

test('스케줄: 자정에도 끊기지 않아요 (A → D → A처럼 몇 분씩 바뀌지 않음), 2026-12-16 스케줄은 그대로', () => {
  const H = 3600e3;
  const at = (iso, name) => { const now = Date.parse(iso); return (S.current(S.build([{ name, pc: 1, component: 'x', cars: ['a', 'b', 'c', 'd'] }], () => true, now), name, now) || {}).seat; };
  assert.strictEqual(at('2026-12-16T16:00:00Z', 'T1'), 'C');
  assert.strictEqual(at('2026-12-16T17:20:00Z', 'T1'), 'D', '그날 C → D는 17:15 그대로');
  assert.strictEqual(at('2026-12-16T23:50:00Z', 'T1'), 'A');
  for (const name of ['T1', 'T2', 'T3', 'T7', 'T12', 'T40']) {
    for (let d = 0; d < 20; d++) {
      const mid = Date.parse('2026-12-17T00:00:00Z') + d * 24 * H;
      const seq = [];
      for (let m = -90; m <= 90; m += 5) { const s = at(new Date(mid + m * 60e3).toISOString(), name); if (seq[seq.length - 1] !== s) seq.push(s); }
      assert.ok(seq.length <= 2 && (seq.length === 1 || seq.join('') === 'DA'), name + ' ' + new Date(mid).toISOString().slice(0, 10) + ' 자정 앞뒤: ' + seq.join(' → '));
    }
  }
});

test('스케줄: 15레벨 하루 추가 플레이 (형 2026-12-18): 하루 한 번 10~60분, 교대 첫머리, 겹치지 않고 UTC 자정을 안 넘음, 없으면 예전 그대로', () => {
  const H = 3600e3, mins = new Set(); let full = 0;
  for (let d = 0; d < 30; d++) for (const name of ['T1', 'T2', 'T9']) for (const n of [1, 4, 25]) {
    const now = Date.parse('2026-12-19T05:00:00Z') + d * 24 * H, T = [{ name, pc: 1, component: 'x', cars: ['a', 'b', 'c', 'd'] }], who = Array.from({ length: n }, (_, i) => 'w' + i);
    const base = S.build(T, () => true, now), s = S.build(T, () => true, now, () => who), ex = s.filter((x) => x.min);
    assert.deepStrictEqual(S.build(T, () => true, now, () => []), base);
    assert.deepStrictEqual(S.build(T, () => true, now + 3 * H, () => who), s, '그날 안에서는 늘 같아요');
    assert.ok(Math.abs(s.reduce((a, x) => a + x.hours, 0) - 24) < 1e-9, '합은 24시간');
    assert.strictEqual(new Set(ex.map((x) => x.car)).size, ex.length, '하루 한 번');
    if (n < 5) assert.strictEqual(ex.length, n, '모두'); else full += ex.length;
    ex.forEach((x) => { mins.add(x.min); assert.ok(x.min >= 10 && x.min <= 60 && Math.abs(x.hours * 60 - x.min - 3) < 1e-6 && x.start >= 0 && x.end <= 24); });
    for (let i = 0; i < 4; i++) { const r = s.find((x) => x.seat === 'ABCD'[i]); assert.ok(r.end === base[i].end && r.start >= base[i].start && r.start - base[i].start <= 3 + 1e-9, '자리 CAR는 늦게 시작할 뿐, 3시간까지'); }
    for (let m = 0; m < 24 * 60; m += 7) { const t = Date.parse(new Date(now).toISOString().slice(0, 10)) + m * 60e3, h = m / 60; assert.strictEqual(s.filter((x) => [h, h + 24, h - 24].some((y) => x.start <= y && y < x.end)).length, 1, '한 번에 하나'); assert.ok(S.current(s, name, t)); }
  }
  assert.ok(mins.size > 45 && Math.min(...mins) <= 11 && Math.max(...mins) >= 59, '10~60분이 고루');
  assert.ok(full > 0 && full < 25 * 90, '너무 많으면 넘치는 만큼은 그날 쉬어요');
  // 72시간까지만 (형 2026-12-18): 마지막 날은 그 전에 다 끝나는 교대에만, 다른 날은 시간표가 그대로
  for (let k = 0; k < 40; k++) { const t = Date.parse('2026-12-19T05:00:00Z') + k * 24 * H, T = [{ name: 'T1', pc: 1, component: 'x', cars: ['a', 'b', 'c', 'd'] }], f = (until) => S.build(T, () => true, t, () => [{ car: 'w', until }]), x = (s) => s.find((r) => r.min);
    assert.deepStrictEqual(f(72), S.build(T, () => true, t, () => ['w'])); assert.ok(!x(f(0.5)) && !x(f(2.9)), '남은 시간이 없으면 그날은 쉬어요'); const y = x(f(13)); assert.ok(y && y.end <= 13, '13시가 72시간이면 그 전에 끝나요'); }
  const now = Date.parse('2026-12-19T05:00:00Z'), only = S.build([{ name: 'T1', pc: 1, component: 'x', cars: ['', '', '', ''] }], () => true, now, () => ['w']);
  assert.ok(only.filter((x) => x.car).length === 1 && only.find((x) => x.car).min, '새 캐릭터가 없어도 추가 플레이는 해요');
});

test('스케줄: 한 PC에서 같은 5분 칸에 교대 시작은 15개까지', () => {
  const tracks = Array.from({ length: 60 }, (_, i) => ({ name: 'T' + i, pc: 7, cars: ['a' + i, 'b' + i, 'c' + i, 'd' + i], component: 'p' + i }));
  const rows = S.build(tracks, () => true, Date.UTC(2026, 11, 16));
  const per = new Map();
  rows.forEach((r) => { const k = Math.round(r.start * 12) % 288; per.set(k, (per.get(k) || 0) + 1); });
  assert.ok(Math.max(...per.values()) <= 15);
});

test('PC 번호는 직접 붙이고, 바꾸면 TRACK도 따라가요', async () => {
  assert.strictEqual((await post('pcs/upsert', { rows: [{ no: 3, memo: '책상 왼쪽' }, { no: 1 }] })).status, 200);
  assert.strictEqual((await post('pcs/upsert', { rows: [{ memo: '번호 없음' }] })).status, 400);
  const v = await all();
  assert.deepStrictEqual(v.pcs.map((p) => p.no), [1, 3]);
  assert.strictEqual(v.pcs[1].memo, '책상 왼쪽');
});

test('CAR · COMPONENTS 붙여넣기: 비밀값과 프록시 아이디·비번은 화면에 안 가요', async () => {
  const lines = Array.from({ length: 14 }, (_, i) => ({ line: 'car' + String(i + 1).padStart(2, '0') + ':pw' + i + ':x:y' }));
  const r = await post('cars/upsert', { rows: lines });
  assert.deepStrictEqual(r.body, { ok: true, added: 14, changed: 0 });
  await post('components/upsert', { rows: [{ line: '10.0.0.1:1000:u1:p1' }, { line: '10.0.0.2:1000:u2:p2' }, { line: '10.0.0.3:1000:u3:p3' }] });
  assert.strictEqual((await post('components/upsert', { rows: [{ line: '10.0.0.9:1000:u9' }] })).status, 400);
  const v = await all();
  assert.strictEqual(car(v, 'car01').state, 'NEW');
  assert.strictEqual(car(v, 'car01').has_secret, true);
  assert.ok(!JSON.stringify(v).includes('pw0'), '비밀값이 화면 자료에 없어요');
  assert.ok(!JSON.stringify(v).includes('u1') && !JSON.stringify(v).includes('p1"'), '프록시 아이디·비번이 화면 자료에 없어요');
  assert.strictEqual(v.components[0].name, '10.0.0.1:1000');
});

test('B 표시 COMPONENTS는 맨 뒤, 격리 중인 것은 안 씀', async () => {
  // 10.0.0.1은 예전에 고장 났던 것(B 표시), 10.0.0.2는 아직 격리 중 → 첫 TRACK은 10.0.0.3
  await post('components/upsert', { rows: [{ name: '10.0.0.1:1000', b_mark: 'B-12.1' }, { name: '10.0.0.2:1000', quarantine_until: Date.now() + 3600e3 }] });
  const r = await post('tracks/build', { pc: 1, count: 1 });
  assert.deepStrictEqual(r.body.made, ['1-1']);
  let v = await all();
  assert.strictEqual(tr(v, '1-1').component, '10.0.0.3:1000');
  assert.deepStrictEqual(tr(v, '1-1').cars, ['car01', 'car02', 'car03', 'car04']);
  const r2 = await post('tracks/build', { pc: 1, count: 5 });
  assert.deepStrictEqual(r2.body.made, ['1-2'], 'B 표시도 남은 게 그것뿐이면 써요');
  assert.strictEqual(r2.body.short, '쉬는 COMPONENTS가 없어요');
  v = await all();
  assert.strictEqual(tr(v, '1-2').component, '10.0.0.1:1000');
  assert.strictEqual(v.schedule.filter((s) => s.track === tr(v, '1-1').name).length, 4);
});

test('NEW가 15를 찍으면: 먼저 4개는 WAIT, 그 뒤는 SPARE, 자리는 쉬는 NEW가 이어받아요', async () => {
  let v = await all();
  const t = tr(v, '1-1');
  const r = await post('cars/level', { name: 'car01', level: 15 });
  assert.strictEqual(r.body.state, 'WAIT');
  assert.strictEqual(r.body.replaced_by, 'car09');
  v = await all();
  assert.ok(car(v, 'car01').at15);
  assert.strictEqual(car(v, 'car01').wait_track, t.name);
  assert.deepStrictEqual(tr(v, '1-1').cars, ['car09', 'car02', 'car03', 'car04']);
  await post('cars/level', { name: 'car02', level: 16 });
  await post('cars/level', { name: 'car03', level: 15 });
  await post('cars/level', { name: 'car09', level: 15 });
  v = await all();
  assert.deepStrictEqual(tr(v, '1-1').waits, ['car01', 'car02', 'car03', 'car09']);
  const r5 = await post('cars/level', { name: 'car04', level: 15 });
  assert.strictEqual(r5.body.state, 'SPARE', '다섯 번째부터 SPARE');
  assert.strictEqual((await post('cars/level', { name: 'car10', level: 14 })).body.state, 'NEW');
});

test('확인 결과: RUN, 또는 HOLD + 파란 창 남은 시간', async () => {
  const before = Date.now();
  const h = await post('cars/check', { name: 'car02', result: 'HOLD', left: '167:48:04' });
  assert.strictEqual(h.body.state, 'HOLD');
  const left = new Date(h.body.hold_until).getTime() - before;
  assert.ok(Math.abs(left - (167 * 3600 + 48 * 60 + 4) * 1000) < 5000);
  assert.strictEqual((await post('cars/check', { name: 'car02', result: 'HOLD', left: '내일' })).status, 400);
  assert.strictEqual((await post('cars/check', { name: 'car01', result: 'RUN' })).body.state, 'RUN');
});

test('SPARE를 TRACK에 손으로 넣으면 RUN으로 달려요, WAIT · HOLD는 못 넣어요', async () => {
  let v = await all();
  const t2 = tr(v, '1-2');
  assert.strictEqual((await post('tracks/seat', { track: t2.name, seat: 'D', car: 'car02' })).status, 400, 'HOLD');
  assert.strictEqual((await post('tracks/seat', { track: t2.name, seat: 'D', car: 'car03' })).status, 400, 'WAIT');
  const ok = await post('tracks/seat', { track: t2.name, seat: 'D', car: 'car04' });
  assert.strictEqual(ok.status, 200);
  v = await all();
  assert.strictEqual(car(v, 'car04').state, 'RUN');
  assert.strictEqual(tr(v, '1-2').cars[3], 'car04');
  assert.strictEqual((await post('tracks/seat', { track: tr(v, '1-1').name, seat: 'A', car: 'car04' })).status, 400, '한 CAR는 한 자리만');
});

test('고장: 달리던 CAR는 영구 격리, 나머지는 허가 대기, COMPONENTS 7일 + B 표시, TRACK은 새로 짜요', async () => {
  await post('components/upsert', { rows: [{ line: '10.0.0.4:1000:u4:p4' }] });
  let v = await all();
  const t = tr(v, '1-1');
  const crew = t.cars.filter(Boolean);
  const r = await post('faults/report', { track: '1-1', car: crew[1], why: '시험' });
  assert.strictEqual(r.status, 200);
  const f = r.body.fault;
  assert.strictEqual(f.out, crew[1]);
  assert.deepStrictEqual(f.stopped.sort(), crew.filter((n) => n !== crew[1]).sort());
  assert.strictEqual(f.new_component, '10.0.0.4:1000');
  assert.match(f.b_mark, /^B-\d{1,2}\.\d{1,2}$/);
  v = await all();
  const comp = v.components.find((p) => p.name === t.component);
  const q = new Date(comp.quarantine_until).getTime() - Date.now();
  assert.ok(q > 6.9 * 864e5 && q <= 7 * 864e5);
  assert.strictEqual(car(v, crew[1]).state, 'OUT');
  crew.filter((n) => n !== crew[1]).forEach((n) => assert.ok(car(v, n).stopped_at, n + ' 허가 대기'));
  const nt = tr(v, '1-1');
  assert.strictEqual(nt.component, '10.0.0.4:1000');
  assert.deepStrictEqual(nt.waits, []);
  nt.cars.filter(Boolean).forEach((n) => { assert.strictEqual(car(v, n).state, 'NEW'); assert.ok(!crew.includes(n)); });
  // 허가 대기 CAR는 허가 전에는 자리에 못 넣고, 허가하면 다시 쉬는 NEW
  const stopped = crew.find((n) => n !== crew[1] && car(v, n).state === 'NEW');
  if (stopped) {
    assert.strictEqual((await post('tracks/seat', { track: nt.name, seat: 'A', car: stopped })).status, 400);
    assert.strictEqual((await post('cars/permit', { names: [stopped] })).body.permitted, 1);
  }
  assert.strictEqual((await post('cars/delete', { names: [nt.cars.find(Boolean)] })).status, 409, 'TRACK에 있는 CAR는 못 지워요');
  { // 고르기 · 전체 지우기: skip이면 TRACK에 있는 것만 남기고 나머지는 지워요
    const v0 = await all();
    const inTrack = new Set(v0.tracks.flatMap((t) => t.cars).filter(Boolean)), usedComp = new Set(v0.tracks.map((t) => t.component).filter(Boolean));
    const free = v0.cars.filter((c) => !inTrack.has(c.name)).length;
    const r1 = (await post('cars/delete', { names: v0.cars.map((c) => c.name), skip: true })).body;
    assert.deepStrictEqual([r1.removed, r1.kept], [free, inTrack.size]);
    const r2 = (await post('components/delete', { names: v0.components.map((p) => p.name), skip: true })).body;
    assert.deepStrictEqual([r2.removed, r2.kept], [v0.components.length - usedComp.size, usedComp.size]);
    const v1 = await all();
    assert.strictEqual(v1.cars.length, inTrack.size); assert.strictEqual(v1.components.length, usedComp.size);
  }
  assert.strictEqual((await post('pcs/delete', { names: ['1'] })).status, 409, 'TRACK 있는 PC는 못 지워요');
});

test('상태 손으로 바꾸기: 달리지 않는 상태가 되면 자리는 비워요', async () => {
  let v = await all();
  const t = tr(v, '1-2');
  const n = t.cars.find(Boolean);
  assert.strictEqual((await post('cars/state', { names: [n], state: 'FINISH' })).status, 200);
  assert.strictEqual((await post('cars/state', { names: [n], state: 'DONE' })).status, 400);
  v = await all();
  assert.strictEqual(car(v, n).state, 'FINISH');
  assert.ok(!tr(v, '1-2').cars.includes(n));
});

test('예전 데이터는 지우지 않고 legacy 폴더로 옮긴 뒤 빈 상태로 시작해요', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-old-'));
  fs.writeFileSync(path.join(dir, '_schema'), '2');
  fs.writeFileSync(path.join(dir, 'cars.json'), JSON.stringify([{ name: 'old', secret: 's' }]));
  fs.writeFileSync(path.join(dir, 'entries.json'), '[]');
  const s = await start({ OPEN_ACCESS: '1' }, dir);
  const v = await all(s.base);
  assert.deepStrictEqual(v.cars, []);
  const legacy = fs.readdirSync(dir).filter((f) => f.startsWith('legacy-v2-'));
  assert.strictEqual(legacy.length, 1);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, legacy[0])).sort(), ['_schema', 'cars.json', 'entries.json']);
  assert.strictEqual(fs.readFileSync(path.join(dir, '_schema'), 'utf8'), '3');
});

test('로그인: 토큰 없으면 401, API_TOKEN이면 열려요', async () => {
  const s = await start({ API_TOKEN: 'vcw-login' });
  assert.strictEqual((await fetch(s.base + '/api/all')).status, 401); assert.strictEqual((await fetch(s.base + '/api/live')).status, 401);
  assert.strictEqual((await post('login', {}, s.base, 'wrong')).status, 401);
  assert.strictEqual((await post('login', {}, s.base, 'vcw-login')).status, 200);
  assert.strictEqual((await fetch(s.base + '/api/all', { headers: { Authorization: 'Bearer vcw-login' } })).status, 200);
  assert.strictEqual((await fetch(s.base + '/api/hubtoken')).status, 401, '허브 토큰 복사는 없어졌어요 (보관)');
  assert.strictEqual((await fetch(s.base + '/api/%zz')).status, 400, '깨진 주소는 그 요청만 400, 서버는 그대로');
  assert.strictEqual((await fetch(s.base + '/health')).status, 200);
  assert.strictEqual((await fetch(s.base + '/health')).status, 200);
});

test('루아: 토큰 없이는 막히고, 타워는 프로필 만들기 · 켜기를 한 번씩만, 워커는 차례 끝 · 15에 멈춤, 체크는 HOLD', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  assert.strictEqual((await post('lua/tower', { pc: 1 }, L)).status, 401, 'OPEN_ACCESS여도 루아는 토큰이 필요해요');
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  await post('cars/upsert', { rows: ['c1:p1', 'c2:p2', 'c3:p3', 'c4:p4', 'c5:p5'].map((line) => ({ line })) }, L);
  await post('components/upsert', { rows: [{ line: '10.1.1.1:9000:u:pw' }] }, L);
  await post('tracks/build', { pc: 1, count: 1 }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }, { id: 2, name: 'VCW 체크' }];
  const base = { pc: 1, v: '0.3.0', listed: true, settings, proxies: [], profiles: [{ id: 900, name: 'tower', running: true }] };
  assert.ok(!(await lua('tower', { ...base, v: '0.2.0' })).body.ops.some((o) => o.op === 'create'), '0.2.0 타워에는 만들기를 안 보내요 (이름이 가린 이메일로 들어가서)');
  let r = (await lua('tower', base)).body;
  const creates = r.ops.filter((o) => o.op === 'create');
  assert.strictEqual(creates.length, 5, '자리와 상관없이 CAR마다 (한 번에 5개까지)');
  assert.strictEqual(creates[4].car, 'c5', '자리에 앉은 CAR 먼저');
  assert.deepStrictEqual([...creates.slice(0, 4).map((o) => o.pname).sort(), creates[4].pname], ['1-1-A', '1-1-B', '1-1-C', '1-1-D', undefined], '프로필 이름 = 자리 코드, TRACK에 안 들어간 CAR는 이름 없이');
  assert.ok(creates.every((o) => o.email === o.car && o.password), '계정 · 비번은 CAR 그대로');
  assert.ok(creates.slice(0, 4).every((o) => o.ip === '10.1.1.1' && o.port === 9000 && o.user === 'u' && o.settings === 'VCW 육성'), 'TRACK의 COMPONENTS 프록시');
  assert.ok(!creates[4].ip, '자리 없는 CAR는 프록시 없이');
  assert.ok(creates.every((o) => !o.label.includes(o.car) || o.car.length <= 3), '로그용 이름은 가림');
  assert.strictEqual((await lua('tower', base)).body.ops.length, 0, '만들기는 한 번만');
  const v0 = await all(L);
  assert.ok(!JSON.stringify(v0).includes('"p1"'), '비밀값은 화면에 안 나가요');
  const ids = { c1: 101, c2: 102, c3: 103, c4: 104, c5: 105 };
  const results = creates.map((o) => ({ op: 'create', key: o.key, car: o.car, ok: true, profile_id: ids[o.car] }));
  const lbl = { c1: '1-1-A', c2: '1-1-B', c3: '1-1-C', c4: '1-1-D', c5: 'kin***@yahoo.com' };
  const prof = (running = {}) => [{ id: 900, running: true }, ...Object.entries(ids).map(([n, id]) => ({ id, name: lbl[n], running: !!running[n], proxy_id: 50, settings_profile_id: 1 }))];
  const withPx = { ...base, proxies: [{ id: 50, ip: '10.1.1.1', port: 9000 }] };
  r = (await lua('tower', { ...withPx, results, profiles: prof() })).body;
  const launches = r.ops.filter((o) => o.op === 'launch');
  assert.strictEqual(launches.length, 1, '차례인 CAR 하나만 켜요');
  assert.strictEqual(r.ops.length, 1, '프록시 · 설정이 맞으면 고치기 없음');
  const runner = launches[0].car;
  assert.strictEqual((await lua('tower', { ...withPx, profiles: prof() })).body.ops.length, 0, '켜기는 교대마다 한 번만 (안 켜져도 다시 안 보냄)');
  { const w = (await lua('worker', { profile_id: ids[runner], level: 3, map: 10000, meso: 50, v: '0.1.0' })).body; assert.strictEqual(w.cmd, 'run');
    assert.ok(Number.isInteger(w.left) && w.left >= 0 && w.left <= 6.5 * 3600, '퇴근 버릇: 차례가 몇 초 남았는지 알려 줘요 (' + w.left + ')'); }
  { const v0 = await all(L); assert.strictEqual(car(v0, runner).worker_v, '0.1.0', '보고 형식 번호를 기억해요'); assert.match(v0.lua.tower, /^\d+\.\d+\.\d+$/, '리포 루아 버전을 화면에 줘요'); assert.ok(v0.lua.check && !v0.lua.worker); }
  const other = Object.keys(ids).find((n) => n !== runner);
  { const w = (await lua('worker', { profile_id: ids[other], level: 1 })).body; assert.strictEqual(w.cmd, 'stop', '차례가 아니면 멈춤'); assert.strictEqual(w.left, undefined, '멈추라는 답에는 남은 시간이 없어요'); }
  r = (await lua('tower', { ...withPx, profiles: prof({ [runner]: true, [other]: true }) })).body;
  assert.deepStrictEqual(r.ops.map((o) => o.op + ':' + o.car), ['terminate:' + other], '차례 아닌 CAR는 끄고, 차례인 CAR는 이미 켜져 있음');
  // 끄기 멈춤 (형 2026-12-18, 프로필 작업용): 워커는 늘 계속, 타워도 끄기를 안 보내요. 풀면 다시 꺼요
  await post('worker/nostop', { on: true }, L);
  assert.strictEqual((await lua('worker', { profile_id: ids[other], level: 1 })).body.cmd, 'run', '끄기 멈춤: 차례가 아니어도 계속');
  assert.ok(!(await lua('tower', { ...withPx, profiles: prof({ [runner]: true, [other]: true }) })).body.ops.some((o) => o.op === 'terminate'), '끄기 멈춤: 타워도 안 꺼요');
  assert.strictEqual((await all(L)).nostop, true, '화면에 멈춤 표시');
  await post('worker/nostop', { on: false }, L);
  assert.strictEqual((await lua('worker', { profile_id: ids[other], level: 1 })).body.cmd, 'stop', '풀면 다시 멈춤');
  // 15를 찍으면 WAIT, 자리는 c5가 이어받고, 워커는 멈춤, 타워는 끄기 + c5 만들기
  const w = (await lua('worker', { profile_id: ids[runner], level: 15 })).body;
  let v = await all(L);
  assert.strictEqual(car(v, runner).state, 'WAIT');
  assert.ok(tr(v, '1-1').cars.includes('c5'));
  assert.strictEqual(w.cmd, 'stop');
  assert.strictEqual(car(v, runner).level, 15);
  assert.strictEqual(car(v, runner).meso, 50);
  r = (await lua('tower', { ...withPx, profiles: prof({ [runner]: true }).map((p) => (p.id === ids.c5 ? { ...p, proxy_id: 0 } : p)) })).body;
  assert.ok(r.ops.some((o) => o.op === 'terminate' && o.car === runner), '자리를 떠난 CAR는 꺼요');
  assert.ok(!r.ops.some((o) => o.op === 'launch'), '떠난 CAR가 꺼지기 전에는 이어받은 CAR를 안 켜요 (심장은 한 번에 하나)');
  assert.ok(!r.ops.some((o) => o.op === 'create' && o.car === 'c5'), '이어받은 CAR는 이미 프로필이 있어 다시 안 만들어요');
  assert.ok(r.ops.some((o) => o.op === 'update' && o.car === 'c5' && o.ip === '10.1.1.1' && o.pname === '1-1-E'), '이어받은 CAR 프로필에 TRACK 프록시 · 이름 1-1-E (그 TRACK에 다섯 번째로 들어옴)');
  assert.strictEqual(car(await all(L), runner).label, lbl[runner], '자리를 떠난 CAR는 이름표 그대로');
  lbl.c5 = '1-1-E';   // 타워가 c5를 맞춤 (프록시 50 · 설정 1 · 이름)
  r = (await lua('tower', { ...withPx, profiles: prof({ [runner]: true }) })).body;
  assert.ok(!r.ops.some((o) => o.op === 'launch'), '맞춰졌어도 떠난 CAR가 아직 켜져 있으면 기다려요');
  r = (await lua('tower', { ...withPx, profiles: prof() })).body;
  assert.ok(r.ops.some((o) => o.op === 'launch' && o.car === 'c5'), '떠난 CAR가 꺼지면 이어받은 CAR를 켜요');
  // 체크: 형이 누르면 체크 설정 프로필로 한 번 켜고, 결과 HOLD + 남은 시간
  await post('cars/checkrun', { names: [runner] }, L);
  r = (await lua('tower', { ...withPx, profiles: prof() })).body;
  const ck = r.ops.find((o) => o.op === 'launch' && o.car === runner);
  assert.ok(ck && ck.settings === 'VCW 체크');
  assert.strictEqual((await lua('worker', { profile_id: ids[runner], level: 15 })).body.cmd, 'run', '체크 중에는 멈추지 않아요');
  assert.strictEqual((await lua('check', { profile_id: ids[runner], result: 'HOLD', left: '167:48:04', text: 'Time remaining: 167:48:04', v: '0.2.0' })).body.state, 'HOLD');
  v = await all(L);
  assert.strictEqual(car(v, runner).check_v, '0.2.0', '체크 버전을 기억해요');
  assert.ok(car(v, runner).hold_until && !car(v, runner).check_req);
  assert.strictEqual((await lua('check', { profile_id: 999, result: 'RUN' })).status, 404);
  // 다시: 켜기가 안 됐으면 형이 눌러야 한 번 더
  r = (await lua('tower', { ...withPx, profiles: prof(), results: [{ op: 'launch', key: launches[0].key, car: runner, ok: false, error: 'computer_offline' }] })).body;
  v = await all(L);
  assert.strictEqual(car(v, runner).launch.key.startsWith('check|') ? 'check' : car(v, runner).launch.error, 'check', '지난 결과는 그 켜기 key에만 붙어요');
});

test('루아: 이름이 계정 ID인 프로필은 새로 만들지 않고 잇고, 가려진 이름은 안 이음, 만들기는 1시간 25개까지', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const names = Array.from({ length: 40 }, (_, i) => 'kin' + String(i).padStart(3, '0') + '@yahoo.com');
  await post('cars/upsert', { rows: names.map((n) => ({ line: n + ':pw' })) }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }];
  const profiles = [{ id: 900, name: 'tower', running: true }, { id: 7, name: 'KIN000@yahoo.com ' }, { id: 8, name: 'kin***@yahoo.com' }];
  let made = 0;
  for (let k = 0; k < 10; k++) {
    const r = (await lua('tower', { pc: 1, v: '0.3.0', listed: true, settings, proxies: [], profiles })).body;
    made += r.ops.filter((o) => o.op === 'create').length;
    assert.ok(!r.ops.some((o) => o.car === names[0]), '이름이 같은 프로필이 있으면 안 만들어요');
  }
  assert.strictEqual(made, 25, '1시간에 25개까지');
  const v = await all(L);
  assert.strictEqual(car(v, names[0]).violet_id, 7, '대소문자 · 앞뒤 칸은 무시하고 이어요');
  assert.ok(!v.cars.some((c) => c.violet_id === 8), '가려진 이름(이름 없음)은 안 이어요');
  assert.strictEqual(v.creates.hour, 25);
  assert.ok(v.violet && v.violet.profiles.length === 3, '화면에 Violet 현황');
});

test('RACER 자동: Violet 프로필 · 프록시 가져오기, 4개가 모이면 TRACK, 이름 = 자리 코드(E는 다섯 번째), 맞지 않으면 안 켬', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }, { id: 3, name: '타워' }];
  const masked = Array.from({ length: 7 }, (_, i) => ({ id: 201 + i, name: 'ab' + i + '***@yahoo.com', game: 'classic', proxy_id: 0, settings_profile_id: 0 }));
  let profiles = [{ id: 900, name: 'VCW tower', running: true, current: true, game: 'classic' }, ...masked, { id: 300, name: 'zz***@x.com', game: 'gms' }];
  const proxies = [{ id: 61, ip: '67.0.0.1', port: 8000, managed: false }, { id: 62, ip: '67.0.0.2', port: 8000, managed: false }, { id: 63, ip: '9.9.9.9', port: 1, managed: true }];
  const tick = async (v = '0.3.0') => (await lua('tower', { pc: 1, v, listed: true, settings, proxies, profiles })).body;
  await tick('0.2.0');
  let v = await all(L);
  assert.ok(/0\.3\.0/.test(v.racer.why), '가져오기는 타워 0.3.0부터');
  assert.strictEqual((await post('racer/import', { what: 'profiles' }, L)).status, 400);
  await tick();
  v = await all(L);
  assert.deepStrictEqual([v.racer.profiles, v.racer.proxies, v.racer.managed], [7, 2, 1], '타워 자기 프로필 · 다른 게임 · Violet 프록시는 빼요');
  assert.strictEqual((await post('racer/import', { what: 'profiles' }, L)).body.added, 7);
  assert.strictEqual((await post('racer/import', { what: 'profiles' }, L)).body.added, 0, '두 번 넣지 않아요');
  assert.strictEqual((await post('racer/import', { what: 'proxies' }, L)).body.added, 2);
  // 자동 끔: TRACK 안 생김
  let r = await tick();
  assert.strictEqual((await all(L)).tracks.length, 0);
  assert.strictEqual((await post('auto/set', { pc: 1, max: 1 }, L)).status, 200);
  r = await tick();
  v = await all(L);
  assert.strictEqual(v.tracks.length, 1);
  const t = v.tracks[0];
  assert.strictEqual(t.code, '1-1');
  assert.deepStrictEqual(t.cars, ['P201', 'P202', 'P203', 'P204'], 'Violet 목록 순서대로 A~D');
  assert.ok(!t.forming, '4개 다 프로필이 있어 바로 TRACK');
  assert.strictEqual(t.component, '67.0.0.1:8000');
  assert.deepStrictEqual(['P201', 'P202', 'P203', 'P204'].map((n) => car(v, n).label), ['1-1-A', '1-1-B', '1-1-C', '1-1-D']);
  const ups = r.ops.filter((o) => o.op === 'update');
  assert.deepStrictEqual(ups.map((o) => o.pname), ['1-1-A', '1-1-B', '1-1-C', '1-1-D'], '타워가 이름 · 프록시 · 설정을 맞춰요');
  assert.ok(ups.every((o) => o.ip === '67.0.0.1' && o.settings === 'VCW 육성' && !o.user));
  assert.ok(!r.ops.some((o) => o.op === 'launch'), '프록시가 아직 안 맞으면 안 켜요');
  // 타워가 고친 뒤: 차례인 CAR 하나를 켜요
  const fixed = new Map([[201, '1-1-A'], [202, '1-1-B'], [203, '1-1-C'], [204, '1-1-D']]);
  profiles = profiles.map((p) => (fixed.has(p.id) ? { ...p, name: fixed.get(p.id), proxy_id: 61, settings_profile_id: 1 } : p));
  r = await tick();
  const launch = r.ops.find((o) => o.op === 'launch');
  assert.ok(launch && r.ops.length === 1, '맞춰진 뒤에 켜요');
  // 15 → WAIT, 자리는 다섯 번째로 들어온 P205 = 1-1-E
  await post('cars/level', { name: launch.car, level: 15 }, L);
  v = await all(L);
  assert.strictEqual(car(v, 'P205').label, '1-1-E');
  assert.strictEqual(car(v, launch.car).label, fixed.get(car(v, launch.car).violet_id), '떠난 CAR는 이름표 그대로');
  // 최대 2개: 남은 2개로 1-2가 모이는 중 (4개가 안 돼 아직 안 달림)
  await post('auto/set', { pc: 1, max: 2 }, L);
  r = await tick();
  v = await all(L);
  const t2 = tr(v, '1-2');
  assert.ok(t2 && t2.forming, '1-2는 모이는 중');
  assert.deepStrictEqual(t2.cars, ['P206', 'P207', '', '']);
  assert.deepStrictEqual(['P206', 'P207'].map((n) => car(v, n).label), ['1-2-A', '1-2-B']);
  assert.ok(!v.schedule.some((x) => x.track === t2.name), '모이는 중인 TRACK은 시간표에 없어요');
  assert.ok(!r.ops.some((o) => o.op === 'launch' && ['P206', 'P207'].includes(o.car)));
  // Violet에서 이름이 바뀌어도(형이 손으로 등) 서버가 기억한 이름으로 되돌려요: 자리를 떠난 CAR는 rename
  const gone = car(v, launch.car);
  profiles = profiles.map((p) => (p.id === gone.violet_id ? { ...p, name: 'oops', running: false } : p));
  r = await tick();
  assert.ok(r.ops.some((o) => o.op === 'rename' && o.car === launch.car && o.pname === gone.label));
  assert.ok(!(await tick('0.2.0')).ops.some((o) => o.op === 'rename'), '0.2.0에는 rename을 안 보내요');
  // TRACK을 지우면 이름표를 떼요
  await post('auto/set', { pc: 1, max: 0 }, L);
  await post('tracks/delete', { names: [t2.name] }, L);
  v = await all(L);
  assert.ok(!car(v, 'P206').label && !car(v, 'P206').home);
});

test('켜기 재시도 · 확인 필요 · 격리 (형 2026-12-17): 5분마다 3번, 그래도 안 되면 확인 필요, 로그인 파란 창, 격리 = OUT + 7일 + 허가 대기 + 새로 채움', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_RETRY_MS: '400', VCW_OK_RUN_MS: '900', VCW_GONE_WAIT_MS: '200' })).base;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }];
  const ids = Array.from({ length: 10 }, (_, i) => 301 + i);
  let profiles = [{ id: 900, name: 'tower', running: true, current: true, game: 'classic' }, ...ids.map((id) => ({ id, name: 'q' + id + '***@x.com', game: 'classic', proxy_id: 0, settings_profile_id: 0 }))];
  profiles[10].running = true;   // 형이 따로 돌리는 게임 (P310)
  const proxies = [{ id: 71, ip: '70.0.0.1', port: 8000, managed: false }, { id: 72, ip: '70.0.0.2', port: 8000, managed: false }];
  const tick = async () => (await lua('tower', { pc: 1, v: '0.3.0', listed: true, settings, proxies, profiles })).body;
  await tick();
  await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L);
  await tick();   // 따로 켜진 P310을 알아봐요
  await post('auto/set', { pc: 1, max: 1 }, L);
  await tick();
  let v = await all(L);
  const t = v.tracks[0];
  assert.ok(!t.cars.includes('P310') && car(v, 'P310').ext_run, '따로 켜진 프로필은 TRACK에 안 넣어요');
  const fix = () => { const m = new Map(t.cars.map((n, i) => [Number(n.slice(1)), '1-1-' + 'ABCD'[i]])); profiles = profiles.map((p) => (m.has(p.id) ? { ...p, name: m.get(p.id), proxy_id: 71, settings_profile_id: 1 } : p)); };
  fix();
  let r = await tick();
  const l1 = r.ops.find((o) => o.op === 'launch');
  assert.ok(l1, '맞춰진 뒤 켜요');
  const runner = l1.car;
  assert.strictEqual((await tick()).ops.filter((o) => o.op === 'launch').length, 0, '5분(시험은 0.4초) 안에는 다시 안 켜요');
  await wait(450);
  const l2 = (await tick()).ops.find((o) => o.op === 'launch');
  assert.ok(l2 && l2.car === runner && l2.key !== l1.key, '안 켜졌으면 다시 (새 key)');
  await wait(450);
  const l3 = (await tick()).ops.find((o) => o.op === 'launch');
  assert.ok(l3 && l3.key !== l2.key, '세 번째');
  await wait(450);
  r = await tick();
  assert.ok(!r.ops.some((o) => o.op === 'launch'), '세 번 하고 멈춰요');
  v = await all(L);
  assert.ok(/3번/.test(car(v, runner).attention.why), '확인 필요');
  assert.strictEqual((await lua('worker', { profile_id: Number(runner.slice(1)), stage: 'login' })).body.cmd, 'stop', '확인 필요면 워커도 멈춤');
  // 다시: 횟수를 처음부터
  await post('cars/retry', { names: [runner], what: 'launch' }, L);
  const l4 = (await tick()).ops.find((o) => o.op === 'launch');
  assert.ok(l4 && ![l1.key, l2.key, l3.key].includes(l4.key), '다시 누르면 새 key로 켜요');
  // 10분(시험 0.9초) 넘게 켜져 있으면 잘 된 것 → 나중에 꺼지면 다시 3번
  profiles = profiles.map((p) => (p.id === Number(runner.slice(1)) ? { ...p, running: true } : p));
  await tick(); await wait(950); await tick();
  v = await all(L);
  assert.strictEqual(car(v, runner).tries.n, 0);
  profiles = profiles.map((p) => (p.id === Number(runner.slice(1)) ? { ...p, running: false } : p));
  assert.ok(!(await tick()).ops.some((o) => o.op === 'launch'), '켜져 있다 꺼지면 바로는 안 켜고');
  await wait(250);
  assert.ok((await tick()).ops.some((o) => o.op === 'launch' && o.car === runner), '1분 30초(시험 0.2초) 뒤 다시');
  // 로그인 파란 창: 격리 문구가 없으면 확인 필요 + 기록
  const other = t.cars.find((n) => n !== runner);
  let w = (await lua('worker', { profile_id: Number(other.slice(1)), stage: 'login', box: 'ZZTEST notice: account locked until 2027' })).body;
  assert.strictEqual(w.cmd, 'stop');
  v = await all(L);
  assert.ok(/파란 창/.test(car(v, other).attention.why) && v.boxes[0].text.includes('ZZTEST'));
  // 격리 문구를 넣으면 다음부터 바로 격리
  await post('quarantine/words', { words: ['account locked', 'ab'] }, L);
  assert.deepStrictEqual((await all(L)).qwords, ['account locked'], '3글자 미만은 버려요');
  const third = t.cars.find((n) => n !== runner && n !== other);
  w = (await lua('worker', { profile_id: Number(third.slice(1)), stage: 'login', box: 'ZZTEST notice: Account Locked until 2027' })).body;
  assert.strictEqual(w.cmd, 'stop');
  v = await all(L);
  assert.strictEqual(car(v, third).state, 'OUT', '격리 = OUT');
  const f = v.faults[0];
  assert.strictEqual(f.out, third);
  assert.ok(f.stopped.includes(runner) && f.stopped.includes(other), '같은 TRACK 나머지는 허가 대기');
  assert.ok(v.components.find((p) => p.name === '70.0.0.1:8000').quarantine_until, 'COMPONENTS 7일 격리');
  const t2 = tr(v, '1-1');
  assert.strictEqual(t2.component, '70.0.0.2:8000', '다른 COMPONENTS로');
  assert.ok(t2.cars.filter(Boolean).every((n) => !t.cars.includes(n) && n !== 'P310'), '쉬는 CAR로 다시 채움 (따로 켜진 것은 빼고)');
  assert.strictEqual(t2.cars.filter(Boolean).length, 4, '쉬는 CAR 4개로 꽉 채움');
  r = await tick();
  assert.ok(r.ops.filter((o) => o.op === 'update').every((o) => o.ip === '70.0.0.2') && r.ops.some((o) => o.op === 'update'), '새 COMPONENTS 프록시로 맞추고');
  assert.ok(!r.ops.some((o) => o.op === 'launch' && t2.cars.includes(o.car)), '맞추기 전에는 안 켜요');
  // 자리에 없는 CAR(WAIT 등)도 격리하면 그 CAR가 OUT, 자기 TRACK은 고장 규칙
  await post('cars/permit', { names: [runner] }, L);
  const q = (await post('cars/quarantine', { names: [runner], why: '시험' }, L)).body;
  v = await all(L);
  assert.strictEqual(car(v, runner).state, 'OUT');
  assert.strictEqual(q.faults[0].out, runner, '자리에 없어도 이름 준 CAR가 OUT (지금 달리던 CAR가 아니라)');
  // 최근 일: 켜기 · 다시 · 확인 필요 · 격리가 남고, 이메일은 안 나와요
  const evs = (await all(L)).events.map((e) => e.kind + ':' + e.text);
  for (const k of ['launch:', 'attn:', 'fault:']) assert.ok(evs.some((e) => e.startsWith(k)), '최근 일에 ' + k);
  assert.ok(evs.some((e) => /다시 2\/3/.test(e)), '다시 켜기 횟수');
  assert.ok(!evs.some((e) => e.includes('@')), '이메일 없음');
});

const AGENT_V = /^VER = "([\d.]+)"/m.exec(require('fs').readFileSync(require('path').join(__dirname, '..', 'agent', 'vcw_agent.py'), 'utf8'))[1];
test('Violet 웹에 정지로 나온 계정 (2026-12-18 2-3-B): 바로 격리하고 새 COMPONENTS · 새 CAR로, 새로 짠 TRACK은 안 건드림, 한꺼번에 많으면 형에게', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base, lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }], proxies = Array.from({ length: 9 }, (_, i) => ({ id: 70 + i, ip: '71.0.0.' + (i + 1), port: 8000, managed: false }));
  let profiles = [{ id: 900, name: 'tower', running: true, current: true, game: 'classic' }, ...Array.from({ length: 40 }, (_, i) => ({ id: 601 + i, name: 'g***@x.com', game: 'classic', proxy_id: 0, settings_profile_id: 0 }))];
  const tick = async () => (await lua('tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles })).body;
  const given = [], agent = async (body) => { const r = (await post('agent/tick', { pc: 1, id: 'a', v: AGENT_V, computer: '1', login: true, online: true, ...body }, L, 'luatok')).body; given.push(...r.ops); return r; };
  // 타워가 하는 일을 흉내: 이름표 · 프록시 · 설정을 맞춘 목록
  const settle = async () => { const v = await all(L); profiles = profiles.map((p) => { const c = car(v, 'P' + p.id), t = c && v.tracks.find((x) => x.cars.includes(c.name)); return t ? { ...p, name: c.label, proxy_id: proxies.find((x) => x.ip + ':8000' === t.component).id, settings_profile_id: 1 } : c && c.label ? { ...p, name: c.label } : p; }); await agent({}); return tick(); };
  await tick(); await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L); await post('auto/set', { pc: 1, max: 2 }, L);
  await tick(); await settle(); await settle();
  const lab = (v, l) => v.cars.find((c) => c.label === l), far = '2099-12-18 18:57:00';
  let v = await all(L); const first = tr(v, '1-1');
  // 지나간 정지 · 없는 이름 · 이름 없는 줄은 아무 일 없음
  await agent({ rows: 41, stopped: [{ name: '1-1-B', until: '2020-01-01 00:00:00' }, { name: '9-9-A', until: far }, { name: 'g***@x.com', until: far }] });
  v = await all(L); assert.ok(v.faults.length === 0 && v.agents[0].rows === 41 && v.agents[0].old === undefined);
  // 목록에서 본 정지: 자리에 있던 TRACK은 새 COMPONENTS · 새 CAR 4개, 나머지 셋은 허가 대기. 두 번 보내도 한 번만
  await agent({ stopped: [{ name: '1-1-B', until: far }] }); await agent({ stopped: [{ name: '1-1-B', until: far }] });
  v = await all(L); assert.ok(v.faults.length === 1 && lab(v, '1-1-B').state === 'OUT' && v.faults[0].stopped.length === 3 && v.faults[0].why === '정지 (Violet, 12.19 03:57에 풀림)', JSON.stringify(v.faults));
  const second = tr(v, '1-1'); assert.ok(second.component !== first.component && second.cars.every((n) => n && !first.cars.includes(n)) && v.components.find((x) => x.name === first.component).quarantine_until);
  // 허가 대기인 옛 CAR가 정지로 나와도 새로 짠 1-1은 그대로
  await settle(); await agent({ stopped: [{ name: '1-1-C', until: far }] }); v = await all(L);
  assert.ok(lab(v, '1-1-C').state === 'OUT' && tr(v, '1-1').component === second.component && tr(v, '1-1').cars.join() === second.cars.join(), '새 TRACK은 그대로');
  // 켜려다 본 정지: 켜기 횟수를 안 쓰고 바로 격리
  await post('quarantine/words', { words: ['account zztest', 'zzt'] }, L);
  await settle(); assert.deepStrictEqual((await agent({})).words, ['account zztest'], '짧은 문구는 안 보내요'); v = await all(L);
  const op = given.filter((o) => o.op === 'launch' && car(v, o.car).state === 'NEW' && car(v, o.car).launch.key === o.key).pop(); assert.ok(op, '켜기가 나옴'); await agent({ results: [{ key: op.key, car: op.car, ok: false, error: 'stopped unknown' }] });
  v = await all(L); assert.ok(car(v, op.car).state === 'OUT' && car(v, op.car).launch.error === '정지됨' && /풀리는 때 모름/.test(v.faults[0].why) && !v.events.some((e) => e.kind === 'bad'), JSON.stringify(v.faults[0]));
  // 10분에 5개까지만 저절로: 그 뒤로는 확인 필요로 두고 형에게 (켜지도 않음)
  await settle(); v = await all(L); const names = v.tracks.flatMap((t) => t.cars).filter(Boolean).map((n) => car(v, n).label); assert.ok(names.length === 8);
  await agent({ stopped: names.map((name) => ({ name, until: far })) });
  v = await all(L); const left = names.map((n) => lab(v, n)).filter((c) => c.state !== 'OUT'); assert.strictEqual(names.length - left.length, 2, '3 + 2 = 5개까지');
  assert.ok(left.every((c) => /자동 격리는 멈췄어요 12\/18\/2099 18:57 UTC$/.test(c.attention.why))); assert.ok(!v.events.some((e) => e.text.includes('@')), '이메일 없음');
});

test('끄기 · 맞추기를 다시 보내요: 안 됐거나 그대로면 1분 · 2분 … 간격으로 새 key, 필요 없어지면 멈춤', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_OP_RETRY_MS: '600' })).base;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }];
  const ids = [401, 402, 403, 404];
  let profiles = [{ id: 900, name: 'tower', running: true, current: true, game: 'classic' }, ...ids.map((id) => ({ id, name: 'r' + id + '***@x.com', game: 'classic', proxy_id: 0, settings_profile_id: 0 }))];
  const proxies = [{ id: 81, ip: '80.0.0.1', port: 8000, managed: false }];
  const tick = async (results) => (await lua('tower', { pc: 1, v: '0.3.0', listed: true, settings, proxies, profiles, results })).body;
  await tick();
  await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L);
  await post('auto/set', { pc: 1, max: 1 }, L);
  let r = await tick();
  const t = (await all(L)).tracks[0];
  const u1 = r.ops.filter((o) => o.op === 'update');
  assert.strictEqual(u1.length, 4, '네 CAR 맞추기');
  const x = u1[0];
  r = await tick([{ op: 'update', key: x.key, car: x.car, ok: false, error: 'busy' }]);
  assert.ok(!r.ops.some((o) => o.op === 'update'), '바로는 다시 안 보내요');
  await wait(700);
  r = await tick();
  const u2 = r.ops.find((o) => o.op === 'update' && o.car === x.car);
  assert.ok(u2 && u2.key === x.key + '#2', '안 됐으면 새 key로 다시');
  // 맞춰지면 켜고, 차례 아닌데 켜진 CAR는 끄기가 안 되면 다시
  const m = new Map(t.cars.map((n, i) => [Number(n.slice(1)), '1-1-' + 'ABCD'[i]]));
  profiles = profiles.map((p) => (m.has(p.id) ? { ...p, name: m.get(p.id), proxy_id: 81, settings_profile_id: 1 } : p));
  r = await tick();
  const l = r.ops.find((o) => o.op === 'launch');
  assert.ok(l);
  const other = t.cars.find((n) => n !== l.car);
  profiles = profiles.map((p) => (p.id === Number(l.car.slice(1)) || p.id === Number(other.slice(1)) ? { ...p, running: true } : p));
  r = await tick();
  const s1 = r.ops.find((o) => o.op === 'terminate' && o.car === other);
  assert.ok(s1, '차례 아닌 CAR 끄기');
  r = await tick([{ op: 'terminate', key: s1.key, car: other, ok: true }]);
  assert.ok(!r.ops.some((o) => o.op === 'terminate'), '바로는 다시 안 보내요');
  await wait(700);
  const s2 = (await tick()).ops.find((o) => o.op === 'terminate' && o.car === other);
  assert.ok(s2 && s2.key === s1.key + '#2', '했는데도 켜져 있으면 다시');
  await wait(700);
  assert.ok(!(await tick()).ops.some((o) => o.op === 'terminate'), '두 번째 뒤엔 간격이 2배');
  await wait(600);
  assert.strictEqual((await tick()).ops.find((o) => o.op === 'terminate').key, s1.key + '#3');
  r = await tick([{ op: 'terminate', key: s1.key + '#3', car: other, ok: false, error: 'not_running' }]);
  assert.ok(!(await all(L)).events.some((e) => /not_running/.test(e.text)), '이미 꺼져 있었으면(not_running) 된 것으로');
  // Violet 자동 다시 켜기 (hyeong AIO 「바이올렛 자동 재실행」): 차례인 CAR는 그대로 두고, 차례가 아닌 CAR는 끄기보다 먼저 꺼요. 타워 0.3.1부터
  profiles = profiles.map((p) => (p.running && p.id !== 900 ? { ...p, auto_relaunch: true } : p));
  assert.ok(!(await tick()).ops.some((o) => o.op === 'norelaunch'), '0.3.0 타워에는 안 보내요');
  await wait(2500);
  const n1 = (await lua('tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles })).body.ops;
  assert.deepStrictEqual(n1.map((o) => o.op + ' ' + o.car), ['norelaunch ' + other, 'terminate ' + other], '차례가 아닌 CAR만, 끄기보다 먼저');
  profiles = profiles.map((p) => ({ ...p, auto_relaunch: false }));
  // 켜져 있던 게임이 VCW가 끄지 않았는데 꺼지면 최근 일에 (VCW가 끈 것은 안 남김)
  profiles = profiles.map((p) => (p.id === Number(l.car.slice(1)) ? { ...p, running: false } : p));
  await tick();
  const gone = (await all(L)).events.filter((e) => e.kind === 'gone').map((e) => e.text);
  const lab = (n) => '1-1-' + 'ABCD'[t.cars.indexOf(n)];
  assert.ok(gone.some((e) => e.startsWith(lab(l.car) + ' 게임이 꺼짐')), '스스로 꺼짐: ' + gone.join(' / '));
  assert.ok(!gone.some((e) => e.startsWith(lab(other) + ' ')), 'VCW가 끈 것은 안 남겨요');
  profiles = profiles.map((p) => (p.id === Number(other.slice(1)) ? { ...p, running: false } : p));
  await wait(1000);
  assert.ok(!(await tick()).ops.some((o) => o.op === 'terminate'), '꺼지면 더 안 보내요');
  const evs = (await all(L)).events.map((e) => e.text);
  assert.ok(evs.some((e) => /끄기 \(다시 2\)/.test(e)), '최근 일에 다시 끄기');
});

test('격리 해제일 확인 (형 2026-12-18): 그때 쓰던 COMPONENTS로 한 번, 로그인되면 허가 대기, 기간 정지면 그때 다시, 영구정지면 Violet · VCW에서 지움, 애매하면 안 지움', async () => {
  const first = await start({ OPEN_ACCESS: '1' }), { dir } = first; first.srv.kill();
  const D = 864e5, N = Date.now(), iso = (t) => new Date(t).toISOString(), ids = [1, 2, 3, 4, 5, 6, 7], put = (f, x) => fs.writeFileSync(path.join(dir, f + '.json'), JSON.stringify(x));
  put('pcs', [{ name: '1', no: 1 }]);
  // P1~P6은 격리된 지 8일(해제일 지남), P7은 하루. 예전 서버가 격리한 것이라 rc가 없고, COMPONENTS는 고장 기록에서
  const quar = (n) => iso(N - (8 - n / 100) * D);
  put('cars', [...ids.map((n) => ({ name: 'P' + n, violet_id: n, secret: '', state: 'OUT', level: 9, made_at: iso(N - 9 * D), home: 'T1', letter: 'ABCDEFG'[n - 1], out_at: n === 7 ? iso(N - D) : quar(n), char: 'Hero' + n })), { name: 'P8', violet_id: 8, secret: '', state: 'NEW', level: 3, made_at: iso(N), home: 'T1', letter: 'H' }]);
  put('components', ids.map((n) => ({ name: '20.0.0.' + n + ':8000', a: '20.0.0.' + n, b: '8000', b_mark: 'B-12.18', quarantine_until: iso(n === 7 ? N + 6 * D : N - D) })).concat({ name: '20.0.0.9:8000', a: '20.0.0.9', b: '8000' }));
  put('faults', ids.map((n) => ({ at: iso(N - 8 * D), track: '1-1', component: '20.0.0.' + n + ':8000', why: '정지', out: 'P' + n, stopped: [], new_cars: [], new_component: null })));
  put('tracks', [{ name: 'T1', pc: 1, slot: 1, cars: ['P8', '', '', ''], component: '20.0.0.9:8000', waits: [], entered: 8, forming: true }]);
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_RC_GAP_MS: '1', VCW_OP_RETRY_MS: '1', VCW_RC_RUN_MS: '700' }, dir)).base, lua = (p, b) => post('lua/' + p, b, L, 'luatok').then((r) => r.body);
  const proxies = [...ids, 9].map((n) => ({ id: 70 + n, ip: '20.0.0.' + n, port: 8000 })), on = new Set(); let tv = '0.3.1';
  // 프로필은 다른 프록시 · 자기 설정 프로필에 붙어 있던 채로 → 그때 쓰던 COMPONENTS와 육성 프로필로 맞춘 뒤에 켜요
  let profiles = [...ids, 8].map((n) => ({ id: n, name: '1-1-' + 'ABCDEFGH'[n - 1], proxy_id: n === 8 ? 79 : n === 1 ? 79 : 70 + n, settings_profile_id: 2 })); const deleted = [];
  const tower = async (results) => { const r = await lua('tower', { pc: 1, v: tv, listed: true, settings: [{ id: 1, name: 'VCW 육성' }, { id: 2, name: '육성 1-1' }], proxies, profiles: profiles.map((p) => ({ ...p, running: on.has(p.id) })), results });
    for (const o of r.ops) { if (o.op === 'update') profiles = profiles.map((p) => (p.id === o.profile_id ? { ...p, name: o.pname, proxy_id: proxies.find((x) => x.ip === o.ip).id, settings_profile_id: 1 } : p)); if (o.op === 'terminate') on.delete(o.profile_id); if (o.op === 'delete') { deleted.push(o); profiles = profiles.filter((p) => p.id !== o.profile_id); } } return r.ops; };
  const agent = async (b) => (await post('agent/tick', { pc: 1, id: 'a', v: AGENT_V, computer: '1', login: true, online: true, ...b }, L, 'luatok')).body.ops;
  const turn = async () => { for (let i = 0; i < 6; i++) { await tower(); const o = await agent(); if (o.length) { assert.strictEqual(o.length, 1, '한 번에 하나'); return o[0]; } } return null; };
  const press = async (o) => { on.add(o.profile_id); await agent({ results: [{ key: o.key, car: o.car, ok: true }] }); await tower(); };
  const work = (id, x) => lua('worker', { profile_id: id, v: '0.6.7', stage: 'login', ...x }), C = async (n) => car(await all(L), 'P' + n), comp = async (n) => (await all(L)).components.find((p) => p.name === '20.0.0.' + n + ':8000');
  // 에이전트가 아직 없으면 안 켜고 기다려요
  let ops = await tower(); assert.ok(ops.some((o) => o.op === 'update' && o.car === 'P1' && o.ip === '20.0.0.1' && o.settings === 'VCW 육성'), '그때 쓰던 COMPONENTS로 맞추기'); ops = await tower();
  assert.ok(/에이전트/.test((await C(1)).rc.wait) && (await comp(1)).held && !(await comp(9)).held, '해제일이 지나도 확인이 끝날 때까지 COMPONENTS는 안 줘요');
  // P1: 로그인됨 → 워커는 로그인 화면에서는 계속, 필드에 들어가면 바로 멈춤 → 허가 대기
  let o = await turn(); assert.ok(o.car === 'P1' && o.recheck === true && o.profile === '1-1-A', JSON.stringify(o)); await press(o);
  assert.strictEqual((await tower()).filter((x) => x.op === 'terminate').length, 0, '로그인하는 동안은 안 꺼요'); assert.strictEqual((await work(1)).cmd, 'run'); assert.strictEqual((await agent()).length, 0, '하나가 끝날 때까지 다음 것은 안 켜요');
  assert.strictEqual((await work(1, { stage: 'field', level: 9, map: 10000 })).cmd, 'stop'); let c = await C(1);
  assert.ok(c.state === 'NEW' && c.stopped_at && /로그인돼요/.test(c.stopped_why) && !c.rc && !(await comp(1)).held, JSON.stringify(c)); assert.ok((await tower()).some((x) => x.op === 'terminate' && x.car === 'P1'), '바로 꺼요');
  // P2: 아직 기간 정지 (파란 창) → 풀리고 5분 뒤 다시, 안 지움
  o = await turn(); assert.strictEqual(o.car, 'P2'); await press(o); assert.strictEqual((await work(2, { box: 'ZZTEST stop. You can log in after\n12/18/2099 18:53 UTC.' })).cmd, 'stop'); await tower();
  c = await C(2); assert.ok(c.state === 'OUT' && c.rc.due === '2099-12-18T18:58:00.000Z' && !c.rc.at && (await comp(2)).held && /아직 정지/.test((await all(L)).faults.find((f) => f.out === 'P2').after), JSON.stringify(c.rc));
  // P3: 처음 보는 글 → 안 지우고 물어봄. 형이 맞다고 하면 지우는데, 옛 타워면 기다림
  o = await turn(); assert.strictEqual(o.car, 'P3'); await press(o); await work(3, { box: 'ZZTEST: your account Hero3 is closed forever (case 1234) a@b.com' }); await tower(); await tower();
  let v = await all(L); c = car(v, 'P3'); assert.ok(c.rc.end === 'ask' && /closed forever/.test(c.rc.text) && !c.rc.text.includes('@') && !deleted.length && S.asks(c), JSON.stringify(c.rc)); assert.ok(!on.has(3), '꺼 둠');
  await tower(); assert.ok(!deleted.length, '형이 누르기 전에는 안 지워요'); assert.strictEqual((await post('cars/recheck', { name: 'P2', what: 'delete' }, L)).status, 409, '물어본 것이 아니면 못 지워요');
  assert.strictEqual((await post('cars/recheck', { name: 'P3', what: 'delete' }, L)).status, 200); await tower(); assert.ok(!deleted.length && /0\.4\.0/.test((await C(3)).rc.wait), '옛 타워로는 안 지워요');
  tv = '0.4.0'; ops = await tower(); assert.deepStrictEqual(deleted.map((x) => [x.car, x.profile_id, x.pname]), [['P3', 3, '1-1-C']]); await tower(); v = await all(L);
  assert.ok(!car(v, 'P3') && /지움/.test(v.faults.find((f) => f.out === 'P3').after) && v.faults.find((f) => f.out === 'P3').out_label === '1-1-C' && !v.components.find((p) => p.name === '20.0.0.3:8000').held, 'VCW에서도 지우고 기록은 남아요');
  // P4: 같은 글(이름 · 번호만 다름) → 묻지 않고 지움
  o = await turn(); assert.strictEqual(o.car, 'P4'); await press(o); await work(4, { box: 'ZZTEST: your account Hero4 is closed forever (case 99) c@d.com' }); for (let i = 0; i < 4; i++) await tower();
  assert.ok(deleted.length === 2 && deleted[1].car === 'P4' && !(await C(4)), JSON.stringify(deleted));
  // P5: 아무 답이 없으면(점검 · 접속 오류) 안 지우고 확인 필요, 「다시 확인」
  for (let i = 0; i < 12 && !(o && o.car === 'P5'); i++) o = await turn(); assert.strictEqual(o.car, 'P5'); await press(o); await new Promise((r) => setTimeout(r, 750)); await tower(); await tower(); c = await C(5);
  assert.ok(c.rc.end === 'unclear' && S.asks(c) && !on.has(5), JSON.stringify(c.rc)); assert.strictEqual((await post('cars/recheck', { name: 'P5', what: 'delete' }, L)).status, 400, '정지 글을 못 봤으면 지우지 못해요');
  // P6: Violet 목록에 켜기 버튼이 없음 → 세 번 보고 그 줄의 글을 보여 줌
  for (let k = 0; k < 3; k++) { o = await turn(); assert.strictEqual(o.car, 'P6', 'P5는 형을 기다려요'); await agent({ results: [{ key: o.key, car: 'P6', ok: false, error: 'nolaunch', text: '1-1-F Hero6 ZZTEST gone' }] }); await new Promise((r) => setTimeout(r, 5)); }
  c = await C(6); assert.ok(c.rc.end === 'ask' && c.rc.text === '1-1-F Hero6 ZZTEST gone', JSON.stringify(c.rc));
  await post('cars/recheck', { name: 'P5', what: 'again' }, L); o = await turn(); assert.strictEqual(o.car, 'P5'); await agent({ results: [{ key: o.key, car: 'P5', ok: false, error: 'stopped 2099-01-02 03:04:05' }] }); assert.strictEqual((await C(5)).rc.due, '2099-01-02T03:09:00.000Z', '에이전트가 목록에서 본 기간 정지');
  // P7은 아직 격리 중, 새 TRACK 봇은 아무 일 없음, 다시 격리되면 새로 7일
  assert.ok(await turn() === null && !(await C(7)).rc.at && new Date((await C(7)).rc.due) > N + 5.9 * D); assert.ok(deleted.length === 2 && (await C(8)).state === 'NEW');
  await post('cars/permit', { names: ['P1'] }, L); await post('cars/state', { names: ['P1'], state: 'OUT' }, L); await tower(); c = await C(1); assert.ok(c.rc && !c.rc.at && new Date(c.rc.due) > N + 6.9 * D, '손으로 OUT: 7일 뒤');
  assert.ok(!(await all(L)).events.some((e) => e.text.includes('@')), '이메일 없음');
});

test('15레벨 하루 추가 플레이 서버 (형 2026-12-18): 다음 UTC 날부터, 심장은 하나만, 시간이 되면 끄고 그다음 자리 CAR, 워커는 시간에만 계속', async () => {
  const first = await start({ OPEN_ACCESS: '1' }), { dir } = first; first.srv.kill();
  const H = 3600e3, D = Date.parse('2026-12-20T00:00:00Z'), iso = (t) => new Date(t).toISOString(), names = ['P1', 'P2', 'P3', 'P4'];
  const C = (n, x) => ({ name: 'P' + n, violet_id: n, secret: '', state: 'NEW', level: 5, made_at: iso(D), home: 'T1', letter: 'ABCDEFGHIJK'[n - 1], ...x }), w = { state: 'WAIT', level: 15, wait_track: 'T1' };
  const cars = [1, 2, 3, 4].map((n) => C(n)).concat(C(5, { ...w, at15: iso(D - 1 * H) }), C(6, { ...w, at15: iso(D + 1 * H) }), C(7, { ...w, at15: iso(D - 50 * H) }), C(8, { ...w, at15: iso(D - 2 * H), stopped_at: iso(D) }), C(9, { ...w, at15: iso(D - 2 * H), attention: { at: iso(D), why: 'x' } }), C(10, { ...w, at15: iso(D - 72 * H) }));
  // 새로 짠(고장) 때가 P7이 15를 찍은 뒤 → P7은 쉬어요. P6은 오늘 찍어서 내일부터
  const put = (f, x) => fs.writeFileSync(path.join(dir, f + '.json'), JSON.stringify(x));
  put('pcs', [{ name: '1', no: 1 }]); put('components', [{ name: '10.1.1.1:9000', a: '10.1.1.1', b: '9000' }]);
  put('tracks', [{ name: 'T1', pc: 1, slot: 1, cars: names, component: '10.1.1.1:9000', waits: ['P5', 'P6'], entered: 9, restarted_at: iso(D - 30 * H) }]); put('cars', cars);
  const plan = S.build([{ name: 'T1', pc: 1, component: 'x', cars: names }], () => true, D + H, () => ['P5']), x = plan.find((r) => r.min), after = plan.find((r) => r.seat !== '+' && Math.abs(r.start - x.end) < 1e-9);
  const clock = (t) => ({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', NODE_OPTIONS: '--require "' + path.join(__dirname, 'tools', 'clock.js').replace(/\\/g, '/') + '"', FAKE_NOW: String(Math.round(t)) });
  const on = new Set([Number(after.car.slice(1))]);   // 그 자리 CAR가 켜져 있던 채로 시작
  const tick = async (L) => (await post('lua/tower', { pc: 1, v: '0.3.1', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies: [{ id: 71, ip: '10.1.1.1', port: 9000 }], profiles: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: '1-1-' + 'ABCDEFGHIJ'[i], running: on.has(i + 1), proxy_id: 71, settings_profile_id: 1 })) }, L, 'luatok')).body.ops.map((o) => o.op + ' ' + o.car);
  const ask = async (L, id, x) => (await post('lua/worker', { profile_id: id, v: '0.6.7', stage: 'field', level: 15, job: 100, map: 10001021, ch: 3, sx: 0, pl: 0, pf: '육성 1-1', ...x }, L, 'luatok')).body;
  const s1 = await start(clock(D + x.start * H + 60e3), dir), A = s1.base;
  assert.deepStrictEqual((await all(A)).schedule.filter((r) => r.min).map((r) => [r.car, r.min]), [['P5', x.min]], '오늘은 P5만 (P6은 내일부터, P7 고장 전, P8 허가 대기, P9 확인 필요, P10은 72시간 지남)');
  assert.deepStrictEqual(await tick(A), ['terminate ' + after.car], '켜져 있는 자리 CAR부터 끄고, 꺼질 때까지 안 켜요');
  on.clear();
  assert.deepStrictEqual(await tick(A), ['launch P5']); on.add(5);
  assert.deepStrictEqual(await tick(A), [], '켜진 뒤에는 그대로');
  let r = await ask(A, 5); assert.ok(r.cmd === 'run' && new RegExp('추가 플레이 ' + x.min + '분').test(r.note), JSON.stringify(r));
  assert.ok(['hunt', 'mk', 'sw', 'dch'].every((k) => r[k] === undefined), '맵 · 채널 · 설정은 hyeong AIO가 정해서 답은 켜 둘지 끌지뿐');
  assert.strictEqual((await ask(A, Number(after.car.slice(1)), { level: 5 })).cmd, 'stop', '자리 CAR는 기다려요');
  assert.strictEqual((await ask(A, 6)).cmd, 'stop', '오늘 15를 찍은 CAR는 안 달려요');
  const ev1 = (await all(A)).events.map((e) => e.text); assert.ok(ev1.some((e) => /^1-1-E 켜기 · 15레벨 추가 플레이 \d+분$/.test(e)), ev1.join('\n'));
  assert.ok(car(await all(A), 'P5').state === 'WAIT' && car(await all(A), 'P5').run_since && !car(await all(A), 'P5').ext_run);
  // 추가 플레이 중에 체크를 누르면: 그 게임부터 끄고, 꺼지면 체크로
  await post('cars/checkrun', { names: ['P5'] }, A); assert.strictEqual((await ask(A, 5)).cmd, 'stop', '체크를 누르면 추가 플레이는 멈춰요');
  assert.deepStrictEqual(await tick(A), ['terminate P5']); await post('cars/retry', { names: ['P5'], what: 'check' }, A); assert.strictEqual((await ask(A, 5)).cmd, 'run', '거두면 다시');
  await new Promise((ok) => setTimeout(ok, 150)); s1.srv.kill(); await new Promise((ok) => s1.srv.once('exit', ok));
  // 시간이 지남: P5를 끄고, 꺼진 뒤 그 자리 CAR
  const B2 = (await start(clock(D + x.end * H + 60e3), dir)).base;
  assert.strictEqual((await ask(B2, 5)).cmd, 'stop');
  assert.deepStrictEqual(await tick(B2), ['terminate P5']); on.clear();
  assert.deepStrictEqual(await tick(B2), ['launch ' + after.car]);
  assert.ok(!(await all(B2)).events.some((e) => e.kind === 'gone'), 'VCW가 끈 것이라 "꺼짐"이 아니에요');
});

test('새 캐릭터는 PC마다 1분~2분 30초에 하나씩 (형 2026-12-19, 12-18에는 5분): 다른 PC는 안 기다리고, 키우던 캐릭터는 바로', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_FRESH_MS: '700' })).base, N = 12, ids = Array.from({ length: N }, (_, i) => i + 1);
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  await post('components/upsert', { rows: [1, 2, 3].map((i) => ({ line: '10.1.1.' + i + ':9000:u:pw' })) }, L);
  let profiles = ids.map((id) => ({ id, name: 'g' + id + '***@x.com', running: false, game: 'classic', proxy_id: 0, settings_profile_id: 1 })); const proxies = [1, 2, 3].map((i) => ({ id: 70 + i, ip: '10.1.1.' + i, port: 9000 }));
  const tick = async () => (await post('lua/tower', { pc: 1, v: '0.3.1', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies, profiles }, L, 'luatok')).body.ops, launches = async () => (await tick()).filter((o) => o.op === 'launch').map((o) => o.car);
  await tick(); await post('racer/import', { what: 'profiles' }, L); await post('tracks/build', { pc: 1, count: 3 }, L);
  const v = await all(L), now3 = v.tracks.map((t) => S.current(v.schedule, t.name, Date.now()).car);
  await post('cars/level', { name: now3[2], level: 7 }, L);
  profiles = profiles.map((p) => { const c = car(v, 'P' + p.id), t = v.tracks.find((y) => y.name === c.home); return { ...p, name: c.label, proxy_id: proxies.find((y) => t.component.startsWith(y.ip)).id }; });
  assert.deepStrictEqual((await launches()).sort(), [now3[0], now3[2]].sort(), '새 캐릭터는 하나, 키우던 캐릭터는 바로');
  assert.ok(Date.parse((await all(L)).fresh_at[1]) > Date.now());
  assert.deepStrictEqual(await launches(), []);
  await new Promise((r) => setTimeout(r, 750));
  assert.deepStrictEqual(await launches(), [now3[1]], '간격이 지나면 다음 새 캐릭터');
  assert.ok(!(await all(L)).cars.some((c) => c.attention));
  // 오래 기다린 것부터 (12-18 1-8-H가 TRACK 번호순에 밀림): 앞 번호 TRACK에 새 캐릭터가 들어와도 먼저 기다리던 쪽이 먼저
  const m1 = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_FRESH_MS: '500' }); let M = m1.base; const w = (t) => new Promise((r) => setTimeout(r, t));
  await post('pcs/upsert', { rows: [{ no: 1 }] }, M); await post('components/upsert', { rows: [1, 2].map((i) => ({ line: '10.1.1.' + i + ':9000:u:pw' })) }, M);
  profiles = ids.slice(0, 9).map((id) => ({ id, name: 'g' + id + '***@x.com', running: false, game: 'classic', proxy_id: 0, settings_profile_id: 1 }));
  const go = async () => (await post('lua/tower', { pc: 1, v: '0.3.1', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies, profiles }, M, 'luatok')).body.ops.filter((o) => o.op === 'launch').map((o) => o.car);
  const fit = async () => { const x = await all(M); profiles = profiles.map((p) => { const c = car(x, 'P' + p.id), t = x.tracks.find((y) => y.name === c.home); return t ? { ...p, name: c.label, proxy_id: proxies.find((y) => t.component.startsWith(y.ip)).id } : p; }); return x.tracks.map((t) => S.current(x.schedule, t.name, Date.now()).car); };
  await go(); await post('racer/import', { what: 'profiles' }, M); await post('tracks/build', { pc: 1, count: 2 }, M);
  const [a, b] = await fit(); assert.deepStrictEqual(await go(), [a]);
  await post('cars/level', { name: a, level: 15 }, M); const [a2, b2] = await fit(); assert.ok(a2 !== a && b2 === b);
  await w(550); assert.deepStrictEqual(await go(), [b], '먼저 기다리던 새 캐릭터'); await w(550); assert.deepStrictEqual(await go(), [a2]);
  // 기본 간격: 켤 때마다 1분~2분 30초 사이 랜덤
  await w(550); m1.srv.kill(); M = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_FRESH_MS: '' }, m1.dir)).base;
  await post('cars/power', { name: b, what: 'on' }, M); assert.deepStrictEqual(await go(), [b]);
  const gap = Date.parse((await all(M)).fresh_at[1]) - Date.now(); assert.ok(gap > 55000 && gap <= 150000, '간격 ' + gap);
  await post('cars/power', { name: a2, what: 'on' }, M); assert.deepStrictEqual(await go(), [], '1분 안에는 다음 새 캐릭터를 안 켜요');
  // PC마다 따로: PC 2로 옮긴 TRACK은 PC 1의 간격을 안 기다려요 (PC 2 타워가 켬)
  await post('pcs/upsert', { rows: [{ no: 2 }] }, M); await post('tracks/edit', { name: (await all(M)).tracks[0].name, pc: 2 }, M); await fit();
  const two = (await post('lua/tower', { pc: 2, v: '0.3.1', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies, profiles }, M, 'luatok')).body.ops.filter((o) => o.op === 'launch').map((o) => o.car);
  assert.deepStrictEqual(two, [a2]); assert.deepStrictEqual(Object.keys((await all(M)).fresh_at), ['1', '2']);
});

test('스스로 꺼지면 기다렸다(형: 1분 30초) 다시 켜요', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_OK_RUN_MS: '100', VCW_GONE_WAIT_MS: '600' })).base;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }];
  let profiles = [{ id: 900, name: 'tower', running: true, current: true, game: 'classic' }, ...[501, 502, 503, 504].map((id) => ({ id, name: 'g' + id + '***@x.com', game: 'classic', proxy_id: 0, settings_profile_id: 0 }))];
  const proxies = [{ id: 82, ip: '80.0.0.2', port: 8000, managed: false }];
  const tick = async () => (await lua('tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles })).body;
  await tick();
  await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L);
  await post('auto/set', { pc: 1, max: 1 }, L);
  await tick();
  const t = (await all(L)).tracks[0];
  const m = new Map(t.cars.map((n, i) => [Number(n.slice(1)), '1-1-' + 'ABCD'[i]]));
  profiles = profiles.map((p) => (m.has(p.id) ? { ...p, name: m.get(p.id), proxy_id: 82, settings_profile_id: 1 } : p));
  const l = (await tick()).ops.find((o) => o.op === 'launch');
  assert.ok(l);
  const id = Number(l.car.slice(1));
  profiles = profiles.map((p) => (p.id === id ? { ...p, running: true } : p));
  await tick(); await wait(150); await tick();   // 오래 켜져 있었음 → 켜기 횟수 0
  profiles = profiles.map((p) => (p.id === id ? { ...p, running: false } : p));
  assert.ok(!(await tick()).ops.some((o) => o.op === 'launch'), '꺼진 바로 그때는 안 켜요');
  const g = (await all(L)).events.find((e) => e.kind === 'gone');
  assert.ok(g && / → 1초 뒤 다시 켜요$/.test(g.text), g && g.text);
  await wait(200);
  assert.ok(!(await tick()).ops.some((o) => o.op === 'launch'), '기다리는 동안은 안 켜요');
  await wait(500);
  const l2 = (await tick()).ops.find((o) => o.op === 'launch');
  assert.ok(l2 && l2.car === l.car && l2.key !== l.key, '기다린 뒤 새 key로 다시 켜요');
});

test('에이전트 (형 2026-12-17): 살아 있고 로그인 · 온라인이면 켜기는 에이전트로, 아니면 타워로, 답이 없으면 안 된 것, 받기 zip에 토큰 · PC 번호', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_RETRY_MS: '200', VCW_AGENT_OK_MS: '500', VCW_AGENT_ANSWER_MS: '300' })).base;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }];
  let profiles = [{ id: 900, name: 'tower', running: true, current: true, game: 'classic' }, ...[501, 502, 503, 504].map((id) => ({ id, name: 'g' + id + '***@x.com', game: 'classic', proxy_id: 0, settings_profile_id: 0 }))];
  const proxies = [{ id: 82, ip: '80.0.0.2', port: 8000, managed: false }];
  const tick = async () => (await lua('tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles })).body;
  const agent = async (body) => (await lua('../agent/tick', { pc: 1, v: '0.1.0', computer: '1', login: true, online: true, ...body }));
  await tick();
  await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L);
  await post('auto/set', { pc: 1, max: 1 }, L);
  await tick();
  const t = (await all(L)).tracks[0];
  const m = new Map(t.cars.map((n, i) => [Number(n.slice(1)), '1-1-' + 'ABCD'[i]]));
  profiles = profiles.map((p) => (m.has(p.id) ? { ...p, name: m.get(p.id), proxy_id: 82, settings_profile_id: 1 } : p));

  assert.strictEqual((await post('agent/tick', { pc: 1 }, L)).status, 401, '에이전트 연락도 루아 토큰이 필요해요 (OPEN_ACCESS여도)');
  assert.match((await agent({ pc: 9 })).body.note, /PC 9번이 없어요/);
  assert.deepStrictEqual((await agent({})).body.ops, []);
  let v = await all(L);
  assert.ok(v.events.some((e) => e.kind === 'agent' && /PC 1 에이전트 연락 · v0\.1\.0/.test(e.text)));
  assert.ok(v.agents[0].ready && v.agents[0].computer === '1');

  // 1) 에이전트가 살아 있으면 타워는 켜기를 안 받고, 에이전트가 프로필 이름으로 받아요
  assert.ok(!(await tick()).ops.some((o) => o.op === 'launch'), '켜기는 타워로 안 가요');
  v = await all(L);
  const runner = v.cars.find((c) => c.launch && c.launch.by === 'agent');
  assert.ok(runner, '에이전트가 켜는 CAR');
  assert.ok(v.events.some((e) => e.kind === 'launch' && / · 에이전트$/.test(e.text)));
  const got = (await agent({})).body.ops;
  assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].car, runner.name);
  assert.strictEqual(got[0].profile, m.get(Number(runner.name.slice(1))), 'Violet 프로필 이름 (카드 이름)');
  assert.deepStrictEqual((await agent({})).body.ops, [], '한 번 준 켜기는 다시 안 줘요');
  await agent({ results: [{ key: got[0].key, car: got[0].car, ok: true }] });
  assert.strictEqual(car(await all(L), runner.name).launch.ok, true);

  // 2) Violet 로그인이 풀리면 최근 일에 남기고, 다음 켜기는 타워로
  await agent({ login: false });
  assert.ok((await all(L)).events.some((e) => e.kind === 'agent' && /로그인 풀림/.test(e.text)));
  await wait(250);
  assert.ok((await tick()).ops.some((o) => o.op === 'launch' && o.car === runner.name), '로그인이 없으면 타워가 켜요');

  // 3) 못 누르면 안 된 것 (이유가 최근 일에), 4) 받고 답이 없으면 안 된 것
  await post('cars/retry', { names: [runner.name], what: 'launch' }, L);
  await agent({});
  await tick();
  const g2 = (await agent({})).body.ops[0];
  assert.ok(g2);
  await agent({ results: [{ key: g2.key, car: g2.car, ok: false, error: 'nocard' }] });
  v = await all(L);
  assert.strictEqual(car(v, runner.name).launch.error, '에이전트: nocard');
  assert.ok(v.events.some((e) => e.kind === 'bad' && /켜기 안 됨: 에이전트: nocard/.test(e.text)));
  await wait(250);
  await agent({});
  await tick();
  const g3 = (await agent({})).body.ops[0];
  assert.ok(g3 && g3.key !== g2.key, '새 key');
  await wait(350);
  await agent({});
  assert.strictEqual(car(await all(L), runner.name).launch.error, '에이전트 답 없음');

  // 4-2) Launch 버튼이 아직 없음(꺼지는 중): 누른 적이 없으니 횟수에 안 세고 금방 다시
  await post('cars/retry', { names: [runner.name], what: 'launch' }, L);
  await agent({}); await tick();
  const g4 = (await agent({})).body.ops[0];
  await agent({ results: [{ key: g4.key, car: g4.car, ok: false, error: 'nolaunch' }] });
  v = await all(L);
  assert.ok(car(v, runner.name).tries.n === 0 && !car(v, runner.name).attention, '켜기 횟수에 안 세요');
  assert.ok(v.events.some((e) => e.kind === 'launch' && /켜기 버튼이 아직 없어요/.test(e.text)) && !v.events.some((e) => /안 됨: 에이전트: nolaunch/.test(e.text)));
  await wait(250); await agent({}); await tick();
  const g5 = (await agent({})).body.ops[0];
  assert.ok(g5 && g5.key !== g4.key, '금방 다시');

  // 5) 연락이 끊기면(30초, 시험은 0.5초) 타워로
  await wait(600);
  await tick();
  assert.ok(!(await all(L)).agents[0].ready);

  // 받기: zip 안 vcw_agent.py에 루아 토큰, vcw_agent.json에 PC 번호 (형: 받을 때 묻지 않게, 토큰 없이 받음)
  const r = await fetch(L + '/api/agent?pc=3');
  assert.strictEqual(r.status, 200);
  const AdmZip = require('adm-zip');
  const zip = new AdmZip(Buffer.from(await r.arrayBuffer()));
  assert.deepStrictEqual(JSON.parse(zip.readAsText('vcw-agent/vcw_agent.json')), { pc: 3 });
  const py = zip.readAsText('vcw-agent/vcw_agent.py');
  assert.ok(py.includes('TOKEN = "luatok"') && !py.includes('__VCW_LUA_TOKEN__'));
  assert.ok(zip.getEntry('vcw-agent/violet_web.py') && zip.getEntry('vcw-agent/start_agent.cmd'));
  assert.strictEqual((await fetch(L + '/api/worker')).status, 404, '옛 워커 루아는 이제 안 줘요 (hyeong AIO가 대신)');
});

test('같은 번호 에이전트 (12-18: PC 2에 PC 1용 키트): 번갈아 오면 경고 한 번, 상태 · 켜기는 먼저 쪽에만, 다시 켠 것은 경고 없음, 번호 없는 받기는 거절', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_AGENT_OK_MS: '500' })).base;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await post('pcs/upsert', { rows: [{ no: 1 }, { no: 2 }] }, L);
  const agent = async (pc, id, body) => (await post('agent/tick', { pc, id, v: '0.1.5', computer: String(pc), login: true, online: true, ...body }, L, 'luatok')).body;
  const ag = async (pc) => (await all(L)).agents.find((a) => a.pc === pc);
  const warns = async (pc) => (await all(L)).events.filter((e) => e.text.startsWith('PC ' + pc + '번으로 연락하는 에이전트가 둘')).length;

  // 다시 켠 에이전트 (앞의 것은 안 돌아옴): 경고 없고, 앞의 것이 조용해지면 담당이 됨
  await agent(2, 'old1'); await agent(2, 'new1', { login: false, online: false, note: 'login' });
  assert.ok((await ag(2)).login, '앞의 것이 방금까지 있었으면 아직 그 상태');
  await wait(600);
  assert.ok(!(await agent(2, 'new1', { login: false, online: false, note: 'login' })).dup);
  assert.ok(!(await ag(2)).login && !(await ag(2)).dup); assert.strictEqual(await warns(2), 0);
  // 로그인 안 된 쪽만 있다가 켤 수 있는 쪽이 오면 바로 그쪽
  await agent(2, 'new2'); assert.ok((await ag(2)).ready && !(await ag(2)).dup);

  // 둘이 함께 돌면: 앞의 것이 다시 온 순간부터 경고 (한 번만), 상태는 먼저 쪽 것 그대로
  await agent(1, 'a'); assert.ok(!(await agent(1, 'b', { login: false, online: false, note: 'login', log: ['hi'] })).dup);
  assert.ok((await agent(1, 'a')).dup);
  for (let i = 0; i < 3; i++) { assert.ok((await agent(1, 'b', { login: false, online: false, note: 'login', log: ['b' + i] })).dup); await agent(1, 'a'); }
  const a1 = await ag(1);
  assert.ok(a1.dup && a1.ready && a1.login && a1.note === ''); assert.ok(a1.log.includes('(다른 에이전트) b2'));
  assert.strictEqual(await warns(1), 1);
  assert.ok(!(await all(L)).events.some((e) => /PC 1 에이전트: Violet 로그인 풀림/.test(e.text)), '로그인이 깜빡이는 줄이 쌓이지 않음');
  assert.ok(!(await ag(2)).dup, 'PC 2는 상관없음');

  for (const p of ['/api/kit', '/api/agent', '/api/kit?pc=']) assert.strictEqual((await fetch(L + p)).status, 400, p + ' 번호 없이는 안 줘요');
});

test('총괄 타워 (형 2026-12-17): 타워가 없는 PC의 TRACK도 PC 1 타워가 맡고, 켜기는 그 PC 에이전트로만, 에이전트가 없으면 횟수 안 세고 기다려요', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_AGENT_OK_MS: '500' })).base;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  await post('pcs/upsert', { rows: [{ no: 1 }, { no: 2 }] }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }];
  let profiles = [{ id: 900, name: 'tower', running: true, current: true, game: 'classic' }, ...[701, 702, 703, 704].map((id) => ({ id, name: 'k' + id + '***@x.com', game: 'classic', proxy_id: 0, settings_profile_id: 0 }))];
  const proxies = [{ id: 84, ip: '80.0.0.4', port: 8000, managed: false }];
  const tick = async () => (await lua('tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles })).body;
  const agent = async (pc, body) => (await lua('../agent/tick', { pc, v: '0.1.3', computer: String(pc), login: true, online: true, ...body })).body;
  await tick();
  await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L);
  await post('auto/set', { pc: 2, max: 1 }, L);
  let r = await tick();
  let v = await all(L);
  const t = tr(v, '2-1');
  assert.ok(t && t.pc === 2 && !t.forming, 'PC 2 TRACK을 PC 1 타워가 모아요 (PC 2에는 타워가 없음)');
  assert.ok(r.ops.some((o) => o.op === 'update' && /^2-1-/.test(o.pname)), '이름 · 프록시 맞추기도 총괄 타워가');
  assert.deepStrictEqual(v.pcs.map((p) => p.driver), [1, 1], 'PC 2를 맡는 타워 = 1');
  const m = new Map(t.cars.map((n, i) => [Number(n.slice(1)), '2-1-' + 'ABCD'[i]]));
  profiles = profiles.map((p) => (m.has(p.id) ? { ...p, name: m.get(p.id), proxy_id: 84, settings_profile_id: 1 } : p));

  // 1) PC 2에 에이전트가 없으면: 타워는 켜지 않고(그 PC에서 못 켜니까), 횟수도 안 세고, 최근 일에 한 번만
  for (let i = 0; i < 3; i++) assert.ok(!(await tick()).ops.some((o) => o.op === 'launch'), '다른 PC는 타워가 안 켜요');
  v = await all(L);
  assert.strictEqual(v.events.filter((e) => /PC 2 에이전트가 없어서 켜기를 기다려요/.test(e.text)).length, 1);
  assert.ok(v.pcs.find((p) => p.name === '2').held);
  assert.ok(!v.cars.some((c) => c.launch || c.attention), '켜기 기록 · 확인 필요가 안 생겨요');

  // 2) PC 1 에이전트는 PC 2 것을 받지 않고, PC 2 에이전트가 오면 그쪽으로
  await agent(1, {});
  await agent(2, {});
  assert.ok(!(await tick()).ops.some((o) => o.op === 'launch'));
  assert.deepStrictEqual((await agent(1, {})).ops, [], 'PC 1 에이전트는 PC 2 켜기를 안 받아요');
  const got = (await agent(2, {})).ops;
  assert.strictEqual(got.length, 1);
  assert.ok(/^2-1-[ABCD]$/.test(got[0].profile));
  v = await all(L);
  assert.ok(!v.pcs.find((p) => p.name === '2').held);
  assert.strictEqual(car(v, got[0].car).launch.pc, 2);
  await agent(2, { results: [{ key: got[0].key, car: got[0].car, ok: true }] });
  assert.strictEqual(car(await all(L), got[0].car).launch.ok, true);
});

test('헬퍼 (형 2026-12-17): 1분 연락 · 에이전트 상태를 돌려줌, 총괄이 깨우면 다음 연락 때 한 번, 보고는 최근 일, 설치 키트 zip', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base;
  const lua = (p, body) => post(p, body, L, 'luatok');
  await post('pcs/upsert', { rows: [{ no: 1 }, { no: 2 }] }, L);
  assert.strictEqual((await post('helper/tick', { pc: 2 }, L)).status, 401, '헬퍼도 토큰이 필요해요');
  let r = (await lua('helper/tick', { pc: 2, v: '0.1.0', alive: true, starts_30m: 1, claude: false })).body;
  assert.strictEqual(r.agent, null, '에이전트 연락이 아직 없음');
  assert.ok(!r.wake);
  await lua('agent/tick', { pc: 2, v: '0.1.3', computer: '2', login: false, online: false, note: 'login' });
  r = (await lua('helper/tick', { pc: 2, v: '0.1.0', alive: true })).body;
  assert.deepStrictEqual([r.agent.login, r.agent.ready, r.agent.note], [false, false, 'login']);
  let v = await all(L);
  assert.ok(v.events.some((e) => e.kind === 'helper' && /PC 2 헬퍼 연락 · v0\.1\.0 · Claude Code 없음/.test(e.text)));
  // 깨우기: 다음 연락 때 한 번만
  assert.strictEqual((await post('helpers/wake', { pc: 2, why: '1-2 켜기가 안 돼요' }, L)).status, 200);
  assert.ok((await all(L)).helpers.find((h) => h.pc === 2).asked);
  assert.strictEqual((await lua('helper/tick', { pc: 2, v: '0.1.0', alive: true })).body.wake, '1-2 켜기가 안 돼요');
  assert.ok(!(await lua('helper/tick', { pc: 2, v: '0.1.0', alive: true })).body.wake);
  assert.ok((await lua('helper/tick', { pc: 2, peek: true })).body.agent, 'status 보기');
  await lua('helper/report', { pc: 2, why: '1-2 켜기가 안 돼요', text: '에이전트는 켜져 있음\nViolet 로그인이 풀려서 형이 로그인해야 함' });
  v = await all(L);
  const h = v.helpers.find((x) => x.pc === 2);
  assert.strictEqual(h.reports.length, 1);
  assert.ok(!h.waking);
  assert.ok(v.events.some((e) => e.kind === 'helper' && /PC 2 서포터 보고 \(1-2 켜기가 안 돼요\): 에이전트는 켜져 있음/.test(e.text)));

  // 설치 키트: 서버 주소 · PC 번호가 들어가고, 헬퍼에는 토큰이 없음 (에이전트 것을 씀)
  const k = await fetch(L + '/api/kit?pc=2');
  assert.strictEqual(k.status, 200);
  const AdmZip = require('adm-zip');
  const zip = new AdmZip(Buffer.from(await k.arrayBuffer()));
  const names = zip.getEntries().map((e) => e.entryName);
  for (const f of ['INSTALL.cmd', 'setup.ps1', 'README.txt', 'agent/vcw_agent.py', 'agent/violet_web.py', 'agent/vcw_agent.json', 'agent/discord_approve.ps1', 'agent/pc_care.py', 'agent/minimize.ps1', 'helper/helper_watch.py', 'helper/helper_ctl.py', 'helper/CLAUDE.md', 'helper/.claude/settings.json', 'helper/helper.json']) assert.ok(names.includes('vcw-kit-pc2/' + f), f);
  const ps = zip.readAsText('vcw-kit-pc2/setup.ps1');
  assert.ok(ps.includes("$Server = '" + L + "'") && ps.includes("$Pc = '2'") && !ps.includes('__'));
  const raw = zip.getEntry('vcw-kit-pc2/INSTALL.cmd').getData().toString('latin1');
  assert.ok(raw.includes('\r\n') && !/[^\r]\n/.test(raw), 'INSTALL.cmd는 CRLF');
  assert.strictEqual(zip.getEntry('vcw-kit-pc2/setup.ps1').getData().subarray(0, 3).toString('hex'), 'efbbbf', 'setup.ps1은 BOM (PowerShell 5.1이 한글을 읽게)');
  assert.ok(zip.readAsText('vcw-kit-pc2/agent/vcw_agent.py').includes('TOKEN = "luatok"'));
  assert.ok(!names.filter((n) => n.includes('/helper/')).some((n) => zip.readAsText(n).includes('luatok')), '헬퍼 파일에는 토큰이 없어요');
  assert.deepStrictEqual(JSON.parse(zip.readAsText('vcw-kit-pc2/helper/.claude/settings.json')).permissions.deny.includes('Edit'), true);
});

test('저절로 새 버전 (형 2026-12-18): 헬퍼 0.2.0부터, 한 번에 한 PC, 실패하면 다 멈추고 버튼으로만 다시, 다시 켜기 버튼, 업데이트 파일', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_AGENT_OK_MS: '200', VCW_SETTLE_MS: '300' })).base;
  const lua = async (p, body) => (await post(p, body, L, 'luatok')).body;
  await post('pcs/upsert', { rows: [{ no: 1 }, { no: 2 }, { no: 3 }] }, L);
  const f = await lua('helper/files', { pc: 2 }), txt = (b) => Buffer.from(b, 'base64').toString('utf8');
  const AV = /^VER = "([\d.]+)"/m.exec(txt(f.agent['vcw_agent.py']))[1], HV = /^VER = "([\d.]+)"/m.exec(txt(f.helper['helper_ctl.py']))[1];
  assert.ok(txt(f.agent['vcw_agent.py']).includes('TOKEN = "luatok"') && f.agent['discord_approve.ps1'] && f.helper['.claude/settings.json']);
  assert.ok(!f.agent['vcw_agent.json'] && !f.helper['helper.json'], '그 PC의 설정은 안 보내요');
  assert.strictEqual((await post('helper/files', { pc: 2 }, L)).status, 401, '토큰 없이는 안 줘요');
  const tick = (pc, v, agent_v) => lua('helper/tick', { pc, v, agent_v, alive: true });
  const hp = async (pc) => (await all(L)).helpers.find((h) => h.pc === pc);
  assert.ok(!(await tick(1, '0.1.0', '')).update, '예전 헬퍼는 못 해요');
  assert.strictEqual((await hp(1)).auto, false);
  assert.strictEqual((await post('helpers/restart', { pc: 1 }, L)).status, 400, '예전 헬퍼는 버튼도 안 돼요');
  // 한 번에 한 PC: 2번이 끝나야 3번
  assert.deepStrictEqual((await tick(2, '0.2.0', '0.1.6')).update.agent, AV);
  assert.ok(!(await tick(3, '0.2.0', '0.1.6')).update, '2번이 바꾸는 동안 3번은 기다려요');
  assert.ok((await hp(2)).updating);
  assert.ok(!(await tick(2, HV, AV)).update);
  assert.ok((await all(L)).events.some((e) => e.kind === 'helper' && /PC 2 새 버전으로 바뀜/.test(e.text)));
  assert.ok((await tick(3, '0.2.0', '0.1.6')).update);
  // 안 되면 모두 멈추고, 버튼을 눌러야 다시 (again)
  await lua('helper/done', { pc: 3, what: 'update', ok: false, text: '되돌렸어요' });
  assert.ok(!(await tick(3, '0.2.0', '0.1.6')).update && !(await tick(2, HV, '0.1.6')).update);
  assert.strictEqual((await hp(3)).bad, '되돌렸어요');
  assert.strictEqual((await post('helpers/update', { pc: 3 }, L)).status, 200);
  const again = await tick(3, '0.2.0', '0.1.6');
  assert.ok(again.update && again.again && !(await hp(3)).bad);
  assert.ok(!(await tick(3, HV, AV)).update);
  // 디스크는 새것인데 돌고 있는 것이 예전이면 그것도 바꿔요
  await lua('agent/tick', { pc: 1, id: 'z', v: '0.1.4', computer: '1', login: true, online: true });
  assert.ok(!(await tick(1, HV, AV)).update, '막 켠 헬퍼: 앞 에이전트의 마지막 연락일 수 있어 기다려요');
  await new Promise((r) => setTimeout(r, 350));
  await lua('agent/tick', { pc: 2, id: 'x', v: '0.1.4', computer: '2', login: true, online: true });
  assert.strictEqual((await tick(2, HV, AV)).update.agent, AV);
  await new Promise((r) => setTimeout(r, 250));   // 새로 켠 에이전트는 앞의 것이 조용해진 뒤에 자리를 넘겨받아요
  await lua('agent/tick', { pc: 2, id: 'y', v: AV, computer: '2', login: true, online: true });
  assert.ok(!(await tick(2, HV, AV)).update);
  // 다시 켜기: 다음 연락 때 한 번
  assert.strictEqual((await post('helpers/restart', { pc: 2 }, L)).status, 200);
  assert.ok((await hp(2)).restarting);
  assert.ok((await tick(2, HV, AV)).restart && !(await tick(2, HV, AV)).restart);
  await lua('helper/done', { pc: 2, what: 'restart', ok: true, text: 'ended; started' });
  assert.ok((await all(L)).events.some((e) => /PC 2 에이전트 다시 켰어요/.test(e.text)));
  // 자동 로그인이 안 되면 까닭을 최근 일에
  await lua('agent/tick', { pc: 2, id: 'y', v: AV, computer: '2', login: false, online: false, note: 'login: Discord 앱에 승인 창이 안 뜸' });
  assert.ok((await all(L)).events.some((e) => /자동 로그인 안 됨 \(Discord 앱에 승인 창이 안 뜸\)/.test(e.text)));
  // 업데이트 파일: 그 PC 번호 · 서버 주소, CRLF, 토큰 없음
  const u = await fetch(L + '/api/update?pc=2'), cmd = await u.text();
  assert.ok(/VCW-update-pc2\.cmd/.test(u.headers.get('content-disposition')) && cmd.includes(L + '/api/kit?pc=2') && !cmd.includes('__') && !cmd.includes('luatok') && !/[^\r]\n/.test(cmd));
  assert.strictEqual((await fetch(L + '/api/update')).status, 400, '번호 없이는 안 줘요');
});

test('행동 기록 (워커 0.2.1): 날짜 파일에 쌓고, 회피 동작은 최근 일, 꺼지면 2분을 붙이고, 내려받기 · 끄기', async () => {
  const { base: L, dir } = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_OK_RUN_MS: '100', VCW_LOG_FLUSH_MS: '100' });
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const settings = [{ id: 1, name: 'VCW 육성' }];
  let profiles = [{ id: 900, name: 'tower', running: true, current: true, game: 'classic' }, ...[601, 602, 603, 604].map((id) => ({ id, name: 'h' + id + '***@x.com', game: 'classic', proxy_id: 0, settings_profile_id: 0 }))];
  const proxies = [{ id: 83, ip: '80.0.0.3', port: 8000, managed: false }];
  const tick = async () => (await lua('tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles })).body;
  await tick();
  await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L);
  await post('auto/set', { pc: 1, max: 1 }, L);
  await tick();
  const t = (await all(L)).tracks[0];
  const m = new Map(t.cars.map((n, i) => [Number(n.slice(1)), '1-1-' + 'ABCD'[i]]));
  profiles = profiles.map((p) => (m.has(p.id) ? { ...p, name: m.get(p.id), proxy_id: 83, settings_profile_id: 1 } : p));
  const l = (await tick()).ops.find((o) => o.op === 'launch');
  const id = Number(l.car.slice(1));
  profiles = profiles.map((p) => (p.id === id ? { ...p, running: true } : p));
  await tick();
  const T = 5e12;   // PC 시계가 엉뚱해도 서버 시계로 맞춰요
  const log = [{ k: 'map', m: 10000000, from: 10000010, t: T - 5000 }, { k: 'npc', npc: 1002000, ty: 0, x: 'Hello', t: T - 3000 },
    { k: 's', lv: 10, exp: 120, ep: 1.5, meso: 2000, m: 10000000, hp: 100, mp: 90, t: T - 1000 }, { k: 'eva', e: 'players', n: 2, t: T }, { k: 'zz', bad: 'x', t: T }];
  const w = (await lua('worker', { profile_id: id, v: '0.2.1', stage: 'field', level: 10, map: 10000000, now: T, log })).body;
  assert.strictEqual(w.rec, true, '답에 rec');
  await wait(300);
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const rows = fs.readFileSync(path.join(dir, 'logs', day + '.jsonl'), 'utf8').trim().split('\n').map((x) => JSON.parse(x));
  assert.strictEqual(rows.length, 5);
  assert.ok(rows.every((r) => r.car === l.car && r.lab === m.get(id) && Math.abs(Date.parse(r.at) - Date.now()) < 60000), '서버 시계 · CAR · 이름표');
  assert.ok(!('bad' in rows[4]) && !('t' in rows[0]), '모르는 칸은 버려요');
  let v = await all(L);
  assert.ok(v.events.some((e) => e.kind === 'eva' && /회피 동작 시작 \(사람 2명\)/.test(e.text)), '회피 동작은 최근 일에');
  assert.ok(v.logs.rec === true);
  // 게임이 꺼지면 마지막 2분을 붙여요
  profiles = profiles.map((p) => (p.id === id ? { ...p, running: false } : p));
  await tick();
  const g = (await all(L)).events.find((e) => e.kind === 'gone');
  assert.ok(g && g.trail && g.trail.length === 5, JSON.stringify(g));
  assert.ok(/맵 10000000$/.test(g.trail[0]) && /NPC 1002000 대화: Hello/.test(g.trail[1]) && /1분 기록: 레벨 10 · 경험치 1.5%/.test(g.trail[2]) && /회피 동작 \(players, 2명\)/.test(g.trail[3]), g.trail.join(' / '));
  // 내려받기
  const list = await (await fetch(L + '/api/logs')).json();
  assert.ok(list.days.some((d) => d.day === day && !d.gz && d.size > 0));
  const got = await fetch(L + '/api/logs/' + day);
  assert.strictEqual(got.status, 200);
  assert.match(got.headers.get('content-disposition'), /vcw-log-.*\.jsonl/);
  assert.ok((await got.text()).includes('"k":"npc"'));
  assert.strictEqual((await fetch(L + '/api/logs/2001-01-01')).status, 404);
  // 끄면 워커에게 rec=false, 받은 줄도 안 쌓아요
  await post('logs/set', { on: false }, L);
  const w2 = (await lua('worker', { profile_id: id, v: '0.2.1', stage: 'field', now: Date.now(), log: [{ k: 'map', m: 1, t: Date.now() }] })).body;
  assert.strictEqual(w2.rec, false);
  await wait(300);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'logs', day + '.jsonl'), 'utf8').trim().split('\n').length, 5);
});

test('하루 한 번 데이터 사본, 그날 사본으로 되돌리기 (지금 것은 먼저 남김)', async () => {
  const { base: L, dir } = await start({ OPEN_ACCESS: '1' });
  const day = new Date().toISOString().slice(0, 10);
  let v = await all(L);
  assert.deepStrictEqual(v.backups, [day], '뜰 때 오늘 사본');
  await post('pcs/upsert', { rows: [{ no: 7 }] }, L);
  assert.strictEqual((await all(L)).pcs.length, 1);
  assert.strictEqual((await post('backup/restore', { day: '2020-01-01' }, L)).status, 404);
  const r = (await post('backup/restore', { day }, L)).body;
  assert.ok(r.ok && fs.existsSync(path.join(dir, 'backups', r.kept, 'pcs.json')), '되돌리기 전 것을 남겨요');
  v = await all(L);
  assert.strictEqual(v.pcs.length, 0, '사본 때로 돌아가요');
  assert.ok(v.events.some((e) => e.text.includes('되돌림')));
});

test('PC 돌보기 (형 2026-12-19): 에이전트가 보낸 메모리 · CPU를 보여 주고, 거의 찬 채로 세 번 이어지면 한 번 알림', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base; await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const say = (care) => post('agent/tick', { pc: 1, v: '0.1.9', id: 'a', login: true, online: true, ...(care ? { care } : {}) }, L, 'luatok'), low = { free: 1, ram: 31.8, used: 39.9, limit: 40.1, cpu: 50.04, games: 10, min: 3, closed: 2, note: '' };
  const care = async () => (await all(L)).agents[0].care, warned = async () => (await all(L)).events.filter((e) => /메모리가 거의 찼어요/.test(e.text)).length;
  await say(); assert.strictEqual(await care(), undefined, '옛 에이전트는 없음');
  await say({ ...low, free: 9, used: 30 }); let c = await care(); assert.ok(c.low === false && c.used === 30 && c.cpu === 50 && c.games === 10 && c.closed === 2, JSON.stringify(c));
  await say(); assert.strictEqual((await care()).used, 30, '안 보낸 연락에서는 마지막 것');
  await say(low); await say(low); assert.strictEqual(await warned(), 0); await say(low); await say(low); assert.strictEqual(await warned(), 1); assert.ok((await care()).low);
  await say({ free: 'x', used: null, note: 'admin' }); c = await care(); assert.ok(c.free === null && c.note === 'admin' && !c.low);
});

test('굳은 게임 (2026-12-18 2-8-B): 타워 목록에는 켜져 있어도 워커가 캐릭터 정보를 10분 넘게 안 보내면 멈춤', async () => {
  const first = await start({ OPEN_ACCESS: '1' }), { dir } = first; first.srv.kill();   // 빈 자료를 먼저 만들게 하고 그 위에
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString(), car = (n, x) => ({ name: 'P' + n, violet_id: n, secret: '', state: 'NEW', level: 10, stage: 'field', map: 10000000, seen_at: ago(0), run_since: ago(200), ...x });
  fs.writeFileSync(path.join(dir, 'cars.json'), JSON.stringify([car(1, { work_at: ago(183) }), car(2, { work_at: ago(1) }), car(3, { run_since: ago(12), stage: 'login' }), car(4, { work_at: ago(183), seen_at: ago(30) }), car(5, { run_since: ago(5) }), car(6, { run_since: undefined, work_at: ago(99) })]));
  const { base: L } = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' }, dir), lost = async () => Object.fromEntries((await all(L)).cars.filter((c) => c.lost_at).map((c) => [c.name, Math.round((Date.now() - Date.parse(c.lost_at)) / 60000)]));
  assert.deepStrictEqual(await lost(), { P1: 183, P3: 12 }, '굳은 것 · 로그인에서 멈춘 것만 (꺼진 게임 · 방금 켠 게임은 아님)');
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok');
  assert.strictEqual((await lua('tower', { pc: 1, v: '0.3.0', sessions: [{ profile_id: 1, in_game: true, level: 10, map: 10000000 }] })).status, 200);
  assert.deepStrictEqual(await lost(), { P1: 183, P3: 12 }, '타워 목록의 레벨로는 안 풀림');
  await lua('worker', { profile_id: 1, v: '0.6.6', stage: 'field' }); assert.ok('P1' in await lost(), '캐릭터가 안 보이는 연락도 멈춤');
  await lua('worker', { profile_id: 1, v: '0.6.6', stage: 'field', level: 10 }); assert.deepStrictEqual(await lost(), { P3: 12 });
});

test('캐릭터 하나 끄기 · 켜기 · 껐다 켜기 (형 2026-12-18): 켜기를 누를 때까지 꺼 두고, 껐다 켜기는 꺼진 뒤 기다렸다 다시, 격리는 안 됨', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_GONE_WAIT_MS: '300', VCW_SLOW_KILL_MS: '400', VCW_OP_RETRY_MS: '100' })).base, wait = (t) => new Promise((r) => setTimeout(r, t));
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok'), px = [{ id: 82, ip: '80.0.0.2', port: 8000, managed: false }];
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  let profiles = [501, 502, 503, 504, 505].map((id) => ({ id, name: 'g' + id + '***@x.com', running: false, game: 'classic', proxy_id: 0, settings_profile_id: 0 })), results = [];
  const tick = async () => { const r = (await lua('tower', { pc: 1, v: '0.4.0', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies: px, profiles, results })).body.ops; results = []; return r; }, on = (id, running) => { profiles = profiles.map((p) => (p.id === id ? { ...p, running } : p)); };
  const of = (ops, op) => ops.filter((o) => o.op === op).map((o) => o.car), me = async (n) => car(await all(L), n), press = (name, what) => post('cars/power', { name, what }, L);
  await tick(); await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L); await post('auto/set', { pc: 1, max: 1 }, L); await tick();
  const t = (await all(L)).tracks[0], spare = [501, 502, 503, 504, 505].map((i) => 'P' + i).find((n) => !t.cars.includes(n));
  profiles = profiles.map((p) => { const i = t.cars.indexOf('P' + p.id); return i < 0 ? p : { ...p, name: '1-1-' + 'ABCD'[i], proxy_id: 82, settings_profile_id: 1 }; });
  const n = of(await tick(), 'launch')[0], id = Number(n.slice(1)); assert.ok(n);
  on(id, true); await tick();
  assert.strictEqual((await lua('worker', { profile_id: id, stage: 'field', level: 5 })).body.cmd, 'run');
  // 끄기: 타워 · 워커 모두에게, 꺼져도 "게임이 꺼짐"이 아니고, 차례여도 안 켜요
  assert.deepStrictEqual((await press(n, 'off')).body, { ok: true, running: true, turn: true });
  assert.deepStrictEqual(of(await tick(), 'terminate'), [n]); assert.strictEqual((await lua('worker', { profile_id: id, stage: 'field', level: 5 })).body.cmd, 'stop');
  assert.deepStrictEqual(of(await tick(), 'terminate'), [], '1분(시험 0.1초) 안에는 다시 안 보내요');
  on(id, false); await tick(); await wait(400);
  assert.deepStrictEqual(of(await tick(), 'launch'), [], '꺼 둔 동안은 안 켜요');
  let c = await me(n); assert.ok(c.off && !c.gone_at && !c.run_since); assert.ok(!(await all(L)).events.some((e) => e.kind === 'gone'));
  // 자리에 없는 새 캐릭터를 꺼 두면 자리에도 안 들어가요
  await press(spare, 'off'); await post('cars/level', { name: t.cars.find((x) => x !== n), level: 15 }, L);
  assert.ok((await all(L)).tracks[0].cars.includes(''), '꺼 둔 새 캐릭터는 빈자리에 안 앉음');
  // 켜기: 차례면 바로
  assert.deepStrictEqual((await press(n, 'on')).body, { ok: true, running: false, turn: true });
  assert.deepStrictEqual(of(await tick(), 'launch'), [n]);
  on(id, true); await tick();
  // 껐다 켜기: 끄기 멈춤이어도, 꺼진 뒤 기다렸다 다시
  await post('worker/nostop', { on: true }, L); await press(n, 'restart');
  assert.strictEqual((await lua('worker', { profile_id: id, stage: 'field', level: 5 })).body.cmd, 'stop');
  assert.deepStrictEqual(of(await tick(), 'terminate'), [n]); await post('worker/nostop', { on: false }, L);
  // Violet이 못 끄면 다시 보내고, 오래 안 꺼지면 알려요. 꺼지면 저절로 다시 켜요
  results = [{ op: 'terminate', car: n, key: (await me(n)).stop.key, ok: false, error: 'failed' }]; await tick(); await wait(450);
  assert.deepStrictEqual(of(await tick(), 'terminate'), [n], '다시 끄기');
  let v = await all(L); assert.strictEqual(car(v, n).kill.slow, 1); assert.ok(S.asks(car(v, n))); assert.strictEqual(v.events.filter((e) => /끄기가 안 통해요/.test(e.text)).length, 1);
  on(id, false); assert.deepStrictEqual(of(await tick(), 'launch'), []);
  assert.strictEqual((await me(n)).kill, undefined); await wait(350); assert.deepStrictEqual(of(await tick(), 'launch'), [n]);
  // 차례가 아닌 캐릭터가 켜져 있을 때: 끄기를 한 번만 보내요
  on(id, true); await tick(); const o = (await all(L)).tracks[0].cars.find((x) => x && x !== n); on(Number(o.slice(1)), true);
  await press(o, 'off'); assert.deepStrictEqual(of(await tick(), 'terminate'), [o]);
  assert.strictEqual((await press(n, 'boom')).status, 400);
  await post('cars/quarantine', { names: [n], why: 'ZZTEST' }, L); assert.strictEqual((await press(n, 'on')).status, 409);
});

test('문제가 있는 게임은 저절로 껐다 켜기 (형 2026-12-18, 1-8-H): 루아가 안 켜짐 · 응답 없음 · 로그인에서 멈춤, 여럿이 같이면 기다림, 세 번이면 확인 필요', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_GONE_WAIT_MS: '1', VCW_RETRY_MS: '50', VCW_SICK_MS: '300,500,700,1500,0', VCW_OP_RETRY_MS: '50' })).base, wait = (t) => new Promise((r) => setTimeout(r, t)), N = 16;
  const lua = (p, body) => post('lua/' + p, body, L, 'luatok'), ids = Array.from({ length: N }, (_, i) => i + 1), proxies = [1, 2, 3, 4].map((i) => ({ id: 70 + i, ip: '10.1.1.' + i, port: 9000 }));
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L); await post('components/upsert', { rows: [1, 2, 3, 4].map((i) => ({ line: '10.1.1.' + i + ':9000:u:pw' })) }, L);
  let profiles = ids.map((id) => ({ id, name: 'g' + id + '***@x.com', running: false, game: 'classic', proxy_id: 0, settings_profile_id: 1 }));
  const tick = async () => { const ops = (await lua('tower', { pc: 1, v: '0.4.0', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies, profiles })).body.ops; return (op) => ops.filter((o) => o.op === op).map((o) => o.car); };
  const on = (n, running) => { profiles = profiles.map((p) => ('P' + p.id === n ? { ...p, running } : p)); };
  await tick(); await post('racer/import', { what: 'profiles' }, L); await post('tracks/build', { pc: 1, count: 4 }, L);
  const v = await all(L), cur = v.tracks.map((t) => S.current(v.schedule, t.name, Date.now()).car);
  profiles = profiles.map((p) => { const c = car(v, 'P' + p.id), t = v.tracks.find((y) => y.name === c.home); return { ...p, name: c.label, proxy_id: proxies.find((y) => t.component.startsWith(y.ip)).id }; });
  assert.deepStrictEqual((await tick())('launch').sort(), [...cur].sort()); cur.forEach((n) => on(n, true)); await tick();
  const [bad, ok1, ok2, ok3] = cur, talk = (n, x) => lua('worker', { profile_id: Number(n.slice(1)), v: '0.6.7', stage: 'field', level: 5, ...x }), me = async (n) => car(await all(L), n);
  const pass = async (t, names, x = {}) => { for (const end = Date.now() + t; Date.now() < end;) { for (const n of names) await talk(n, x[n]); await tick(); await wait(40); } };
  // 1. 루아가 안 켜짐: 그 게임만
  await pass(200, [ok1, ok2, ok3]); assert.ok(!(await me(bad)).kill, '아직은 기다려요');
  await pass(250, [ok1, ok2, ok3]); let c = await me(bad); assert.ok(c.kill && /루아가 안 켜짐/.test(c.kill.why) && c.fix.n === 1, JSON.stringify(c.kill));
  for (const n of [ok1, ok2, ok3]) assert.ok(!(await me(n)).kill);
  on(bad, false); await tick(); assert.deepStrictEqual((await tick())('launch'), [bad], '꺼지면 다시 켜요'); on(bad, true); await tick();
  // 2. 들어갔다가 응답 없음 → 두 번째
  await talk(bad); await pass(620, [ok1, ok2, ok3]); c = await me(bad); assert.ok(c.kill && /응답 없음/.test(c.kill.why) && c.fix.n === 2, JSON.stringify(c.fix));
  on(bad, false); await tick(); await tick(); on(bad, true); await tick();
  // 3. 워커는 살아 있는데 로그인 화면에서 멈춤 → 세 번째, 또 그러면 확인 필요 (끄고 안 켬)
  const login = { [bad]: { stage: 'login', level: undefined } };
  await pass(850, cur, login); c = await me(bad); assert.ok(c.kill && /로그인 화면/.test(c.kill.why) && c.fix.n === 3, JSON.stringify(c.fix));
  on(bad, false); await tick(); await tick(); on(bad, true); await tick();
  await pass(850, cur, login); c = await me(bad); assert.ok(!c.kill && c.attention && /^3번 껐다 켜도/.test(c.attention.why), JSON.stringify(c.attention));
  on(bad, false); await tick(); assert.deepStrictEqual((await tick())('launch'), []);
  // 형이 직접 켜면 확인 필요여도 안 끄고(타워 · 워커), 들어가면 풀려요
  on(bad, true); await tick(); assert.deepStrictEqual((await tick())('terminate'), []); assert.strictEqual((await talk(bad, { stage: 'login', level: undefined })).body.cmd, 'run');
  assert.ok((await me(bad)).attention); assert.strictEqual((await talk(bad)).body.cmd, 'run'); assert.ok(!(await me(bad)).attention);
  // 4. 셋이 같이 로그인에서 멈춤: 더 오래(시험 1.5초) 기다렸다가 하나씩
  await post('cars/power', { name: bad, what: 'on' }, L); await tick(); on(bad, true); await tick();
  const many = { [bad]: { stage: 'login', level: undefined }, [ok1]: { stage: 'login', level: undefined }, [ok2]: { stage: 'login', level: undefined } };
  await pass(260, cur, { [ok1]: many[ok1] });   // 하나가 먼저 (12-18 오전처럼 시작이 조금씩 다름)
  await pass(1000, cur, many); assert.ok(!(await all(L)).cars.some((x) => x.kill), '같이 멈추면 기다려요');
  await pass(900, cur, many); assert.ok((await all(L)).cars.some((x) => x.kill));
  // 5. 모두 조용하면(인터넷) 안 건드리고, 다시 이어지면 그때부터 새로 재요
  await post('cars/power', { name: bad, what: 'on' }, L); for (const n of [ok1, ok2]) await post('cars/power', { name: n, what: 'on' }, L);
  cur.forEach((n) => on(n, true)); await pass(100, cur); const was = (await all(L)).events.filter((e) => e.kind === 'fix').length;
  await post('worker/nostop', { on: true }, L); await pass(700, [ok1, ok2, ok3]); assert.strictEqual((await all(L)).events.filter((e) => e.kind === 'fix').length, was, '끄기 멈춤이면 저절로는 안 꺼요');
});

test('하루 통계 · 제안 (형 2026-12-18): 맵 효율은 그 맵에 이어 있던 시간만, 15레벨 기록은 레벨 업 기록으로, 제안은 형이 눌러야만', async () => {
  const Stats = require('../stats.js'), DATA = require('../public/data/maps.json').maps, M = 60000, T = Date.parse('2026-12-18T03:00:00Z'), D = '2026-12-18';
  // 봇 하나가 맵에서 n분: 1분마다 경험치 e
  const play = (st, car, map, lv, t, n, e, o = {}) => { let eg = o.eg || 0; for (let i = 0; i <= n; i++) st.add({ k: 's', at: t + i * M, m: map, lv, eg: i ? (eg += e) : eg, mg: eg / 2 }, car, car); return { t: t + n * M, eg }; };
  const st = Stats.make(), good = 10001021, weak = 10002050;   // Mushroom Garden, The Field Up North of Ellinia
  play(st, 'a', good, 12, T, 60, 160);
  let r = play(st, 'b', weak, 12, T, 60, 80);
  // 맵을 옮긴 1분은 어느 맵의 효율에도 안 들어가고(하루 합계에는 들어감), 오래 멈춘 시간도 맵 탓으로 안 셈
  st.add({ k: 'map', at: r.t + 1000, m: good }, 'b', 'b'); r = play(st, 'b', good, 12, r.t + M, 0, 0, { eg: r.eg + 999 });
  play(st, 'b', good, 12, r.t, 30, 0, { eg: r.eg });
  let p = Stats.perf(st.sum(7, T), [good, weak]);
  assert.ok(p.rows[good].exph === 9600 && p.rows[weak].exph === 4800 && p.rows[good].min === 60 && p.rows[good].mesoh === 4800, JSON.stringify(p.rows));
  assert.ok(p.rows[good].score === 1 && p.rows[weak].score === .5);
  assert.strictEqual(st.last.get('b').at - st.last.get('b').up, 30 * M, '경험치가 안 오른 지 30분');
  // 15레벨 최단 기록: 15가 되면 봇이 바로 멈춰서 1분 기록에는 14까지만. 도중부터 기록된 캐릭터는 뒤로
  const life = (car, from, mins) => { let t = T; st.add({ k: 's', at: t, m: 1, lv: from, eg: 0 }, car, car); for (let i = 1; i < mins; i++) st.add({ k: 's', at: t + i * M, m: 1, lv: i < 20 ? from : 14, eg: i }, car, car); st.add({ k: 'lv', at: t + mins * M, lv: 15 }, car, car); };
  life('slow', 1, 200); life('fast', 1, 150); life('mid', 10, 90); st.add({ k: 's', at: T, m: 1, lv: 15, eg: 0 }, 'old', 'old');
  const rep = Stats.report(st, D);
  assert.deepStrictEqual(rep.race.map((x) => [x.lab, x.from, x.min]), [['fast', 1, 150], ['slow', 1, 200], ['mid', 10, 90]], '처음부터 기록된 캐릭터끼리 순위, 처음 본 때 이미 15인 것은 빠짐');
  assert.ok(rep.race[0].to15 === 130 && rep.race[2].to15 === 90 && rep.total.to15 === 3 && rep.prev === null, JSON.stringify(rep.race));
  assert.strictEqual(rep.cars.find((c) => c.lab === 'fast').lv1, 15);
  // 15를 찍자마자 꺼져서 레벨 업 줄이 안 온 캐릭터: 서버가 본 때로 (한 번만)
  for (let i = 0; i < 100; i++) st.add({ k: 's', at: T + i * M, m: 1, lv: i < 20 ? 1 : 14, eg: i }, 'cut', 'cut');
  st.done('cut', T + 100 * M); st.done('cut', T + 500 * M); st.done('없는 캐릭터', T);
  const cut = Stats.report(st, D, () => 7); assert.deepStrictEqual([cut.race[0].lab, cut.race[0].min, cut.total.to15, cut.cars.find((c) => c.lab === 'cut').lv1], ['cut', 100, 7, 15]);
  // 혼잡도: 봇마다 1분에 한 번
  for (let i = 0; i < 40; i++) { st.crowd('a', good, 2, T + i * M); st.crowd('a', good, 9, T + i * M + 5000); }
  assert.deepStrictEqual(Stats.perf(st.sum(7, T), [good]).rows[good].crowd, { n: 40, avg: 2 });
  // 제안
  const none = Stats.suggest(p.rows, { maps: DATA, tracks: [], free: 0, stuck: [] }); assert.deepStrictEqual(none, [], '맵을 넣고 빼는 제안은 없어요 (사냥터는 hyeong AIO가 골라요)');
  for (let i = 0; i < 5; i++) st.add({ k: 'die', at: T + 90 * M + i, m: good }, 'b', 'b');
  const sug = Stats.suggest(Stats.perf(st.sum(7, T), [good, weak]).rows, { maps: DATA, tracks: [['1-4', 1]], free: 0, stuck: [{ lab: '1-1-A', lv: 12, map: good, min: 32 }, { lab: '1-2-B', lv: 10, map: good, min: 183, lost: true }] }), by = (k) => sug.filter((x) => x.kind === k);
  assert.ok(by('look').length === 1 && /1-1-A \(12레벨, Mushroom Garden, 32분째 경험치가 안 오름\) · 1-2-B \(10레벨, Mushroom Garden, 3시간 3분째 응답 없음\)/.test(by('look')[0].why) && by('need')[0].title === '캐릭터 1개가 모자라요');
  assert.ok(by('die').length === 1 && by('die')[0].map === good && /5번 죽었어요/.test(by('die')[0].why) && sug.length === 3, JSON.stringify(sug));
  // 60일만 남겨요
  for (let i = 0; i < 70; i++) st.add({ k: 's', at: T + i * 864e5, m: good, lv: 12, eg: 0 }, 'x', 'x');
  assert.strictEqual(Object.keys(st.S.days).length, 60);

  // 서버: stats.json이 없으면 쌓인 행동 기록(압축 포함)에서 되살리고, 저장하고, 다시 켜도 그대로
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-')), now = Date.now(), day = (t) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10), y = now - 864e5; fs.mkdirSync(path.join(dir, 'logs'));
  const rows = (t, n) => Array.from({ length: n }, (_, i) => JSON.stringify({ at: new Date(t + i * M).toISOString(), k: 's', m: good, lv: 12, eg: i * 100, mg: i, car: 'P1', lab: '1-1-A' })).join('\n') + '\n깨진 줄\n';
  const y0 = Date.parse(day(y) + 'T00:00:00Z');   // 어제 한국 9시
  fs.writeFileSync(path.join(dir, 'logs', day(y) + '.jsonl.gz'), require('zlib').gzipSync(rows(y0, 31)));
  let A = await start({ OPEN_ACCESS: '1', VCW_STATS_MS: '50' }, dir); const get = async (d, b = A.base) => (await fetch(b + '/api/report/' + (d || 'today'))).json();
  let g = await get(day(y)); assert.ok(g.total.exp === 3000 && g.total.min === 30 && g.maps[0].name === 'Mushroom Garden' && g.maps[0].exph === 6000, JSON.stringify(g.total));
  g = await get(); assert.ok(g.total === null && g.prev.exp === 3000 && g.today === day(now) && g.rec);
  assert.strictEqual((await all(A.base)).perf[good].exph, 6000, 'MAP 탭의 최근 7일 기록'); assert.strictEqual(g.tips.length, 0);
  await post('pcs/upsert', { rows: [{ no: 1 }] }, A.base); await post('components/upsert', { rows: [{ line: '1.1.1.1:1:u:p' }] }, A.base); await post('cars/upsert', { rows: [{ line: 'z1:pw' }] }, A.base); await post('tracks/build', { pc: 1, count: 1 }, A.base); await post('report/hide', { all: true }, A.base);
  g = await get(); const n0 = g.tips.length; assert.ok(n0 === 1 && g.tips[0].kind === 'need' && (await all(A.base)).tips === 1);
  await post('report/hide', { id: g.tips[0].id }, A.base); let h = await get(); assert.ok(h.tips.length === n0 - 1 && h.hidden === 1);
  await post('report/hide', { all: true }, A.base); assert.strictEqual((await get()).tips.length, n0); assert.strictEqual((await post('report/hide', {}, A.base)).status, 400);
  assert.ok(fs.existsSync(path.join(dir, 'stats.json'))); A.srv.kill(); fs.rmSync(path.join(dir, 'logs'), { recursive: true });
  A = await start({ OPEN_ACCESS: '1' }, dir); assert.strictEqual((await get(day(y))).total.exp, 3000, '다시 켜도 그대로');
});

test('이동 · 사냥 시간 (형 2026-12-19): 맵에 머문 시간을 사냥 · 이동 · 상점 · 멈춤으로, 예전 자료에는 쌓인 기록으로 한 번만 채움', async () => {
  const Stats = require('../stats.js'), M = 60000, S = 1000, T = Date.parse('2026-12-18T03:00:00Z'), D = '2026-12-18', hunt = 10001020, road = 10001010, town = 10001000;   // A Hill West of Henesys · Henesys Hunting Ground I · Henesys
  const v = (st, car, d = D) => { const r = Stats.times(st, 60).rows.find((x) => x.car === car && x.d === d); return r ? r.v : null; };
  // 사냥 10분 → 길 30초 → 마을 60초(그중 상점 20초) → 길 30초 → 사냥 10분. 10분째에 11레벨
  const day1 = (add) => {
    const L = []; let eg = 0; const s = (t, m, lv, e) => L.push({ k: 's', at: T + t, m, lv, eg: (eg += e) }), map = (t, m) => L.push({ k: 'map', at: T + t, m });
    L.push({ k: 'st', at: T, s: 'field' }); map(0, hunt); s(0, hunt, 10, 0); for (let i = 1; i <= 10; i++) s(i * M, hunt, 10, 100);
    L.push({ k: 'lv', at: T + 10 * M, lv: 11 }); map(10 * M, road); map(10 * M + 30 * S, town); L.push({ k: 'win', at: T + 10 * M + 40 * S, w: 'shop' }); s(11 * M, town, 11, 0); L.push({ k: 'winx', at: T + 11 * M, w: 'shop' }); map(11 * M + 30 * S, road); map(12 * M, hunt);
    for (let i = 12; i <= 22; i++) s(i * M, hunt, 11, i === 12 ? 0 : 100); L.forEach((o) => add(o)); };
  let st = Stats.make(); day1((o) => st.add(o, 'a', '1-1-A')); st.sweep();
  assert.deepStrictEqual(v(st, 'a'), [null, [10, 0, 0, 0], [10, 1.7, .3, 0]], '10레벨 사냥, 11레벨의 길 · 상점 · 사냥');
  const all = Stats.times(st); assert.ok(all.days.length === 1 && all.days[0].bots === 1 && all.rows[0].lab === '1-1-A' && all.rows[0].lv0 === 10 && all.rows[0].lv1 === 11, JSON.stringify(all));
  // 사냥 중이면 떠나기 전에도 1분마다 더해짐
  st = Stats.make(); let n = 0; for (let i = 0; i <= 5; i++) st.add({ k: 's', at: T + i * M, m: hunt, lv: 12, eg: (n += 50) }, 'b', 'b'); assert.deepStrictEqual(v(st, 'b')[2], [5, 0, 0, 0]);
  // 경험치가 안 오른 지 3분이 넘으면 그 시간은 멈춤, 다시 오르면 사냥. 2분은 사냥터에 있는 것으로 봄
  for (let i = 6; i <= 15; i++) st.add({ k: 's', at: T + i * M, m: hunt, lv: 12, eg: n }, 'b', 'b'); for (let i = 16; i <= 20; i++) st.add({ k: 's', at: T + i * M, m: hunt, lv: 12, eg: (n += i === 17 ? 0 : 50) }, 'b', 'b'); st.sweep();
  assert.deepStrictEqual(v(st, 'b')[2], [10, 0, 0, 10]);
  // 잠깐 지나가며 한 마리 잡은 맵은 이동, 게임이 꺼져 있던 시간은 안 셈, 채널 바꾸기는 이동, 로그인 화면은 안 셈
  st = Stats.make(); const one = (k, t, o = {}) => st.add({ k, at: T + t * S, ...o }, 'c', 'c');
  one('map', 0, { m: road }); one('s', 0, { m: road, lv: 12, eg: 0 }); one('s', 60, { m: road, lv: 12, eg: 10 }); one('map', 80, { m: town });   // 이동 80초
  one('st', 100, { s: 'login' }); one('st', 160, { s: 'field' }); one('map', 160, { m: hunt }); one('s', 160, { m: hunt, lv: 12, eg: 10 });        // 마을 20초 이동, 로그인 60초 안 셈
  one('st', 190, { s: 'inter_stage' }); one('st', 200, { s: 'field' }); one('s', 220, { m: hunt, lv: 12, eg: 30 }); one('s', 280, { m: hunt, lv: 12, eg: 50 });   // 채널 10초 이동, 사냥 110초
  one('s', 280 + 3600, { m: hunt, lv: 12, eg: 60 }); st.sweep();
  assert.deepStrictEqual(v(st, 'c')[2], [1.8, 1.8, 0, 0]);
  // 자정을 넘기면 날짜마다
  st = Stats.make(); const N = Date.parse('2026-12-18T15:00:00Z'); n = 0; for (let i = -5; i <= 5; i++) st.add({ k: 's', at: N + i * M, m: hunt, lv: 12, eg: (n += 9) }, 'e', 'e'); assert.ok(v(st, 'e')[2][0] === 5 && v(st, 'e', '2026-12-19')[2][0] === 5);

  // 서버: 시간 자료가 없는 예전 stats.json → 행동 기록으로 시간만 채우고(경험치 등은 그대로), 다시 켜도 두 번 더하지 않음
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-')); fs.mkdirSync(path.join(dir, 'logs')); const out = []; st = Stats.make(); day1((o) => { st.add(o, 'P1', '1-1-A'); out.push(JSON.stringify({ ...o, at: new Date(o.at).toISOString(), car: 'P1', lab: '1-1-A' })); });
  const old = JSON.parse(JSON.stringify(st.S)); delete old.tv; delete old.days[D].time; fs.writeFileSync(path.join(dir, 'stats.json'), JSON.stringify(old)); fs.writeFileSync(path.join(dir, 'logs', D + '.jsonl'), out.join('\n') + '\n');
  for (let i = 0; i < 2; i++) {
    const A = await start({ OPEN_ACCESS: '1' }, dir), g = await (await fetch(A.base + '/api/report/time')).json(), r = await (await fetch(A.base + '/api/report/' + D)).json();
    assert.deepStrictEqual(g.rows.map((x) => [x.d, x.lab, x.v]), [[D, '1-1-A', [null, [10, 0, 0, 0], [10, 1.7, .3, 0]]]], (i + 1) + '번째 켰을 때'); assert.strictEqual(r.total.exp, 2000); A.srv.kill();
  }
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'stats.json'), 'utf8')).tv, 1);
});

test('랜덤 직업 (형 2026-12-20): hyeong AIO가 하는 직업 넷, 직업 육성 프로필이 있으면 새 캐릭터마다 뽑아 만들고, 실제 직업이 다르면 맞춤', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base, ids = {}, names = Array.from({ length: 8 }, (_, i) => 'n' + (i + 1)); names.forEach((n, i) => { ids[n] = 101 + i; });
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L); await post('cars/upsert', { rows: names.map((n) => ({ line: n + ':pw' })) }, L);
  await post('components/upsert', { rows: [{ line: '10.1.1.1:9000:u:pw' }, { line: '10.1.1.2:9000:u:pw' }] }, L); await post('tracks/build', { pc: 1, count: 2 }, L);
  let settings = [{ id: 1, name: 'VCW 육성' }], profiles = [{ id: 900, name: 'tower', running: true }]; const proxies = [{ id: 71, ip: '10.1.1.1', port: 9000 }, { id: 72, ip: '10.1.1.2', port: 9000 }], idOf = (n) => (settings.find((x) => x.name === n) || {}).id;
  const tower = async (x) => (await post('lua/tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles, ...x }, L, 'luatok')).body.ops;
  let v = await all(L); assert.deepStrictEqual(v.jobs.map((j) => j.k), ['스피어맨', '파이터', '어쎄신', '시프']); assert.ok(v.jobs.every((j) => !j.pf && !j.n), '직업 프로필이 없으면 "VCW 육성" 하나로');
  settings = [...settings, { id: 2, name: 'VCW 육성 파이터' }, { id: 3, name: 'VCW 육성 시프' }, { id: 4, name: 'VCW 육성 어쎄신' }];
  assert.strictEqual((await post('jobs/set', { jobs: { 어쎄신: 0 } }, L)).status, 200); assert.ok((await post('jobs/set', { jobs: { 궁수: 1 } }, L)).status >= 400, 'hyeong AIO가 못 하는 직업');
  const make = []; for (let ops = await tower(); ops.some((o) => o.op === 'create');) { const cs = ops.filter((o) => o.op === 'create'); make.push(...cs);
    profiles = [...profiles, ...cs.map((o) => ({ id: ids[o.car], name: o.pname, running: false, proxy_id: o.ip === '10.1.1.1' ? 71 : 72, settings_profile_id: idOf(o.settings) }))]; ops = await tower({ results: cs.map((o) => ({ op: 'create', key: o.key, car: o.car, ok: true, profile_id: ids[o.car] })) }); }
  v = await all(L); assert.ok(make.length === 8 && make.every((o) => 'VCW 육성 ' + car(v, o.car).job_k === o.settings && !/어쎄신/.test(o.settings)), '뽑은 직업의 프로필로 (비율 0은 안 나옴): ' + make.map((o) => o.settings)); assert.strictEqual(v.jobs.reduce((s, j) => s + j.n, 0), 8);
  await tower(); assert.ok((await all(L)).cars.every((c) => c.job_k === car(v, c.name).job_k), '한 번 뽑으면 그대로');
  // 실제 직업이 다르면 맞추고 알려요. 다음에 켤 때 그 직업의 프로필로
  const a = v.tracks[0].cars[0], real = car(v, a).job_k === '시프' ? ['파이터', 110, 2] : ['시프', 420, 3];
  await post('lua/worker', { profile_id: ids[a], by: 'hyeong AIO 0.2.70', stage: 'field', level: 12, job: real[1], map: 100000000 }, L, 'luatok'); v = await all(L);
  assert.ok(car(v, a).job_k === real[0] && v.events.some((e) => new RegExp('게임에서는 ' + real[0]).test(e.text)), JSON.stringify(v.events[0]));
  const up = (await tower()).find((o) => o.op === 'update' && o.car === a); assert.strictEqual(up && up.settings, 'VCW 육성 ' + real[0]);
});

// TRACK 하나를 다 맞춰서 차례인 게임이 켜진 데까지. fast = 시험용 짧은 시간
async function running(env, cars = 5) {
  const { base: L, dir } = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', ...env }), lua = async (p, body) => (await post('lua/' + p, body, L, 'luatok')).body, wait = (t) => new Promise((r) => setTimeout(r, t));
  const x = { L, dir, lua, wait, profiles: Array.from({ length: cars }, (_, i) => ({ id: 701 + i, name: 'k' + (701 + i) + '***@x.com', running: false, game: 'classic', proxy_id: 0, settings_profile_id: 0 })) };
  x.on = (n, on, o = {}) => { x.profiles = x.profiles.map((p) => ('P' + p.id === n ? { ...p, running: on, ...o } : p)); };
  x.tick = async () => (await lua('tower', { pc: 1, v: '0.4.0', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies: [{ id: 82, ip: '80.0.0.2', port: 8000, managed: false }], profiles: x.profiles })).ops;
  x.of = async (op) => (await x.tick()).filter((o) => o.op === op).map((o) => o.car);
  x.ask = (n, b) => lua('worker', { profile_id: Number(n.slice(1)), v: '0.7.0', by: 'hyeong AIO 0.2.70', stage: 'field', level: 5, map: 10000000, doing: 'hunt', ...b });
  x.me = async (n) => car(await all(L), n);
  await post('terms/set', { start: (new Date().getUTCHours() + 22) % 24 }, L);   // 두 시간쯤 전에 A가 시작: 어느 시각에 시험해도, 4교대 · 3교대를 바꿔도 같은 캐릭터 차례
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L); await x.tick(); await post('racer/import', { what: 'profiles' }, L); await post('racer/import', { what: 'proxies' }, L); await post('auto/set', { pc: 1, max: 1 }, L); await x.tick();
  x.t = (await all(L)).tracks[0]; x.fit = async () => { const v = await all(L); x.profiles = x.profiles.map((p) => { const c = car(v, 'P' + p.id); return c && c.label ? { ...p, name: c.label, proxy_id: 82, settings_profile_id: 1 } : p; }); }; await x.fit();
  x.n = (await x.of('launch'))[0]; x.on(x.n, true); await x.tick(); return x;
}

test('퇴근 버릇 (형 2026-12-28): 달리는 CAR에게 차례가 몇 초 남았는지 알려 주고, KPQ 중에는 안 알려요', async () => {
  const x = await running({}), { n } = x;
  let r = await x.ask(n, { level: 5, doing: 'hunt' });
  assert.ok(r.cmd === 'run' && Number.isInteger(r.left) && r.left >= 0 && r.left <= 6.5 * 3600, JSON.stringify(r).slice(0, 200));
  r = await x.ask(n, { level: 5, doing: 'kpq_runner' });
  assert.ok(r.cmd === 'run' && r.left === undefined, 'KPQ 중에는 남은 시간을 안 알려요: ' + JSON.stringify(r).slice(0, 200));
  r = await x.ask(n, { level: 5, doing: 'hunt' });
  assert.ok(r.cmd === 'run' && Number.isInteger(r.left), '사냥으로 돌아오면 다시 알려 줘요');
});

test('15작 · 계속 키우기 (형 2026-12-26): 기본은 15작, 계속 키우기 TRACK은 15에서 안 멈추고 같은 자리, 쉬던 15레벨도 앉힐 수 있음', async () => {
  const x = await running({}), { L, n, t } = x; let v = await all(L);
  assert.ok(v.terms.mode === '15' && v.tracks[0].does === '15' && !v.tracks[0].mode, '아무것도 안 정하면 15작');
  const mode = (mode, name = t.name) => post('tracks/edit', { name, mode }, L); assert.strictEqual((await mode('abc')).status, 400);
  // 계속 키우기: 15를 찍어도 같은 자리에서, 답은 계속, 기록은 그대로 남김
  await mode('keep'); v = await all(L); assert.ok(v.tracks[0].does === 'keep' && v.tracks[0].mode === 'keep');
  assert.strictEqual((await x.ask(n, { level: 15 })).cmd, 'run', '15여도 안 멈춰요'); let c = await x.me(n);
  assert.ok(c.state === 'KEEP GOING' && c.at15 && (await all(L)).tracks[0].cars.includes(n), JSON.stringify(c)); assert.ok((await all(L)).events.some((e) => e.kind === 'lv15' && /계속 키워요/.test(e.text)));
  assert.deepStrictEqual(await x.of('terminate'), []); assert.strictEqual((await x.ask(n, { level: 31 })).cmd, 'run'); assert.strictEqual((await x.me(n)).level, 31);
  // 15작으로 되돌려도 이미 넘어간 CAR는 그대로, 다른 자리 CAR는 15에서 WAIT, 자리는 새 CAR가
  const spare = v.cars.map((y) => y.name).find((y) => !t.cars.includes(y)), o = t.cars.find((y) => y !== n);
  await mode('15'); assert.strictEqual((await x.ask(n, { level: 32 })).cmd, 'run'); const r = (await post('cars/level', { name: o, level: 15 }, L)).body; assert.ok(r.state === 'WAIT' && r.replaced_by === spare, JSON.stringify(r));
  // 쉬는 15레벨: 15작 TRACK에는 못 앉고, 계속 키우기 TRACK에는 앉아서 이어서 달려요
  const free = (await all(L)).tracks[0].cars.indexOf(spare), sit = (car) => post('tracks/seat', { track: t.name, seat: free, car }, L); await sit('');
  assert.strictEqual((await sit(o)).status, 400); await mode('keep'); assert.strictEqual((await sit(o)).status, 200); c = await x.me(o); assert.ok(c.state === 'KEEP GOING' && c.at15);
  // 전체 설정: 따로 정하지 않은 TRACK이 따라가요
  await mode(''); assert.strictEqual((await all(L)).tracks[0].does, '15'); assert.strictEqual((await post('terms/set', { mode: 'zz' }, L)).status, 400);
  await post('terms/set', { mode: 'keep' }, L); v = await all(L); assert.ok(v.terms.mode === 'keep' && v.tracks[0].does === 'keep' && !v.tracks[0].mode);
  await post('terms/set', { start: 3 }, L); assert.strictEqual((await all(L)).terms.mode, 'keep', '다른 설정을 저장해도 그대로');
});

test('거래 제한 (형 2026-12-26 "VCW에 연결"): hyeong AIO가 읽은 상태를 보여 주기만 하고, 15작 규칙은 그대로', async () => {
  const x = await running({}), { L, n } = x, at = async (trade, b) => { const r = await x.ask(n, { level: 14, trade, ...b }); return { r, t: (await x.me(n)).trade }; }, H = 3600, near = (t, sec) => Math.abs(Date.parse(t.until) - Date.now() - sec * 1000) < 5000;
  const said = async (re) => (await all(L)).events.filter((e) => e.kind === 'check' && re.test(e.text)).length;
  assert.strictEqual((await at(undefined)).t, undefined, '옛 버전은 안 보내요'); assert.strictEqual((await at({ s: 'none' })).t, undefined); assert.strictEqual((await at({ s: 'before' })).t, undefined); assert.strictEqual((await at({ s: '<b>' })).t, undefined); assert.strictEqual((await at('open')).t, undefined);
  let { t } = await at({ s: 'wait', left: 70 * H }); assert.ok(t.s === 'wait' && near(t, 70 * H), JSON.stringify(t));
  // 못 읽은 때 · 게임 밖에서는 마지막 값 그대로
  for (const y of [undefined, { s: 'none' }, { s: 'bad' }]) assert.strictEqual((await at(y)).t.s, 'wait'); assert.strictEqual((await at({ s: 'open' }, { stage: 'login', level: undefined })).t.s, 'wait', '게임 밖의 값은 안 받아요');
  for (let i = 0; i < 2; i++) ({ t } = await at({ s: 'longer', left: 100 * H })); assert.ok(t.s === 'longer' && near(t, 100 * H) && await said(/늘어났어요/) === 1, '바뀔 때 한 번만 알려요');
  ({ t } = await at({ s: 'review', left: 1e12 })); assert.ok(near(t, 60 * 24 * H), '이상하게 큰 값은 잘라요'); ({ t } = await at({ s: 'review' })); assert.ok(t.s === 'review' && !t.until);
  // 풀렸다고 해도 상태는 안 바꿔요: 15작이면 여전히 15에서 WAIT, 72시간
  let o; for (let i = 0; i < 2; i++) o = await at({ s: 'open' }); assert.ok(o.t.s === 'open' && !o.t.until && o.r.cmd === 'run' && await said(/풀렸어요/) === 1);
  await x.ask(n, { level: 15, trade: { s: 'open' } }); const c = await x.me(n); assert.ok(c.state === 'WAIT' && c.trade.s === 'open', JSON.stringify(c));
  assert.strictEqual((await at({ s: 'before' })).t, undefined, '새 캐릭터(15레벨 전)면 지워요');
});

test('hyeong AIO 상태 (형 2026-12-26 "상태문구랑 aio에 있는 거 다 대시보드에"): 정리해서 메모리에만 두고, 가벼운 /api/live로 켜진 것만 보내요', async () => {
  const x = await running({}), { L, n } = x, at = async (live, b) => { const r = await x.ask(n, { level: 12, live, ...b }); return { r, t: (await x.me(n)).live }; }, sec = (t) => Math.round((Date.parse(t) - Date.now()) / 1000);
  assert.strictEqual((await at(undefined)).t, undefined, '옛 버전은 안 보내요');
  const full = { s: '올라프 퀘스트 · 받으러 이동 중', due: 20, hop: 0, mv: 2100, hp: 84, mp: 61, xp: 34.5, rate: { m: 5200, x: 3100, n: 24 }, bag: { hp: 48, mp: 96, star: 0, scroll: 3, food: 41 }, q: { done: 8, all: 14, on: ['올라프 퀘스트'] }, set: { by: 0, god: 0, max: 40, kpq: true }, kpq: '네 명을 모으는 중', kpq_last: '마지막: 성공', gfa: '진행 중 3/13' };
  let { r, t } = await at(full); assert.strictEqual(r.cmd, 'run'); assert.ok(t.s === full.s && Math.abs(sec(t.mv) - 2100) < 5 && Math.abs(sec(t.due) - 20) < 5 && sec(t.hop) <= 0, JSON.stringify(t));
  for (const k of ['hp', 'mp', 'xp', 'rate', 'bag', 'q', 'set', 'kpq', 'kpq_last', 'gfa']) assert.deepStrictEqual(t[k], full[k], k);
  // 가벼운 것: 소식이 온 캐릭터만, 비밀값 없이, 전부 읽을 때와 같은 모양
  const get = async (p) => (await fetch(L + '/api/' + p)).json(), li = await get('live'), a = await get('all'); assert.deepStrictEqual(li.cars.map((c) => c.name), [n]); assert.deepStrictEqual(li.cars[0], a.cars.find((c) => c.name === n)); assert.ok(a.cars.length > 1 && !('secret' in li.cars[0]));
  // 파일에는 안 적어요
  await new Promise((d) => setTimeout(d, 3300)); const file = fs.readFileSync(path.join(x.dir, 'cars.json'), 'utf8'); assert.ok(/"level":12/.test(file) && !/올라프/.test(file), 'cars.json');
  // 이상한 값: 잘라 내거나 빼고, 이메일은 가려요. 시간당은 5분은 모여야
  ({ t } = await at({ s: 'abc@mail.com ' + '가'.repeat(300), hop: -5, mv: 1e15, hp: 'x', bag: { hp: 'x' }, q: { on: 'x' }, rate: { m: 9, x: 9, n: 1 }, set: [], zzz: 1 }));
  assert.ok(t.s.length === 80 && !/mail/.test(t.s) && sec(t.hop) <= 0 && sec(t.mv) <= 7 * 86400 && t.hp === undefined && t.rate === undefined && t.zzz === undefined, JSON.stringify(t)); assert.deepStrictEqual(t.bag, { hp: 0, mp: 0, star: 0, scroll: 0, food: 0 }); assert.deepStrictEqual(t.q, { done: 0, all: 0, on: [] });
  for (const bad of ['x', 5, [], null]) assert.strictEqual((await at(bad)).t, undefined, '안 오면 지워요');
  // 로그인 화면의 글도, 끄기 · 켜기 답은 그대로
  ({ r, t } = await at({ s: '로그인을 기다립니다' }, { stage: 'login', level: undefined })); assert.ok(t.s === '로그인을 기다립니다' && r.cmd === 'run'); assert.strictEqual((await at(full, { level: 15 })).r.cmd, 'stop', '15작이면 그대로 15에서 멈춰요');
});

test('목표 퀘스트 (형 2026-12-26 "장공(선택) kpq 넬라 제인"): 끝낸 것은 CAR에 남고, RUN은 21 + 셋을 다 끝내면 FINISH, 자리는 쉬는 NEW가 이어받아요', async () => {
  const x = await running({}), { L, n } = x, api = (p, b) => post(p, b, L), me = () => x.me(n), ev = async (re) => (await all(L)).events.filter((e) => re.test(e.text)).length;
  const at = async (goal, b) => { const r = await x.ask(n, { level: 22, live: { s: 'x', goal }, char: 'Aa', ...b }); return { r, c: await me() }; };
  await api('cars/state', { names: [n], state: 'RUN' }); await api('cars/upsert', { rows: [{ name: '이어받을것', secret: 'zz' }] });
  let { r, c } = await at({ kpq: 'N', nella: '-', n: 1, jane: 'O', gfa: 'X' }); assert.ok(r.cmd === 'run' && c.state === 'RUN'); assert.deepStrictEqual(c.goal, { kpq: 'N', nella: '-', n: 1, jane: 'O', gfa: 'X', char: 'Aa' }); assert.strictEqual(await ev(/퀘스트 끝/), 0, '처음 읽을 때 끝나 있던 것은 안 알려요');
  // 못 읽은 것(?) · 이상한 값은 마지막 값 그대로, 한 번 끝낸 것은 다시 받아도 끝낸 것. 게임 밖(로그인)이거나 안 보내도 그대로
  ({ c } = await at({ kpq: '-', nella: '?', n: 99, jane: '-', gfa: '<b>', zzz: 'O' })); assert.deepStrictEqual(c.goal, { kpq: '-', nella: '-', n: 3, jane: 'O', gfa: 'X', char: 'Aa' });
  await at({ n: 2, nella: '-' }); for (const g of [undefined, null, 'x', 5, []]) ({ c } = await at(g)); assert.ok(c.goal.jane === 'O' && c.goal.n === 2); await x.ask(n, { stage: 'login', level: undefined, live: { s: 'x', goal: { kpq: 'O' } } }); assert.strictEqual((await me()).goal.kpq, '-');
  await new Promise((d) => setTimeout(d, 3300)); assert.ok(/"jane":"O"/.test(fs.readFileSync(path.join(x.dir, 'cars.json'), 'utf8')), '서버가 다시 켜져도 남아요');
  // 캐릭터가 바뀌면 처음부터
  ({ c } = await at({ kpq: 'X', nella: 'X', n: 0, jane: 'X', gfa: 'X' }, { char: 'Bb' })); assert.deepStrictEqual(c.goal, { kpq: 'X', nella: 'X', n: 0, jane: 'X', gfa: 'X', char: 'Bb' });
  // 셋을 다 끝냄: KPQ 안에서는 기다리고, 나오면 FINISH + 끄기 + 자리는 쉬는 NEW가
  const done = { kpq: 'O', nella: 'O', n: 3, jane: 'O', gfa: 'X' }, B = { char: 'Bb' };
  ({ r, c } = await at(done, { ...B, doing: 'kpq_runner' })); assert.ok(r.cmd === 'run' && c.state === 'RUN'); assert.strictEqual(await ev(/퀘스트 끝/), 3);
  // 장공까지면 안 끝난 것: 캐릭터 하나만 · 전체 설정
  await api('cars/gfa', { names: [n], on: true }); ({ r, c } = await at(done, B)); assert.ok(r.cmd === 'run' && c.state === 'RUN' && c.want_gfa === true);
  assert.strictEqual((await api('terms/set', { gfa: true })).body.terms.gfa, true); await api('cars/gfa', { names: [n], on: null }); ({ c } = await at(done, B)); assert.ok(c.state === 'RUN' && c.want_gfa === undefined); assert.strictEqual((await all(L)).terms.gfa, true);
  await api('terms/set', { gfa: false }); c = await me(); let v = await all(L); assert.ok(c.state === 'FINISH' && c.finish_at, JSON.stringify(c)); assert.ok(!v.tracks.some((t) => t.cars.includes(n)) && v.tracks[0].cars.every(Boolean), JSON.stringify(v.tracks[0])); assert.strictEqual((await at(done, B)).r.cmd, 'stop'); assert.strictEqual(await ev(/KPQ · 넬라 · 제인 다 끝냄 → FINISH, 자리는/), 1);
  // 형이 다시 RUN으로 돌리면 그대로 둬요
  await api('cars/state', { names: [n], state: 'RUN' }); assert.strictEqual((await at(done, B)).c.state, 'RUN');
  assert.strictEqual((await api('cars/gfa', { names: ['없음'], on: true })).status, 404);
});
test('KPQ 도우미 (형 2026-12-26 "모자랄 때만 돕기"): 게임 안의 보고마다 끝낸 캐릭터(did)와 못 오는 캐릭터(off)를 알려 줘요', async () => {
  const x = await running({ VCW_KPQ_QUIET_MS: '700' }), { n } = x, names = Array.from({ length: 5 }, (_, i) => 'P' + (701 + i)).filter((k) => k !== n), [a, b, c, d] = names, no = { did: [], off: [] };
  const say = (k, char, kpq, on = true, o = {}) => x.ask(k, { level: 25, char, live: { s: 'x', set: { by: 1, god: 0, max: 0, kpq: on }, goal: { kpq, nella: 'X', n: 0, jane: 'X', gfa: 'X' } }, ...o });
  await post('cars/state', { names: [n], state: 'RUN' }, x.L);
  assert.deepStrictEqual((await say(n, 'Aa', '-')).kpq, no, '아무도 안 끝냈으면 비어 있어요');
  await say(a, 'Bb', 'O'); await say(b, 'Cc', 'N', false); await say(c, 'Dd', 'O', true, { level: 31 }); await say(d, 'Ee', 'O', true, { level: 20 });
  let r = await say(n, 'Aa', '-'); assert.deepStrictEqual(r.kpq, { did: ['Bb'], off: ['Cc'] }, 'KPQ 레벨만'); assert.strictEqual(r.cmd, 'run', '켜고 끄는 답은 그대로');
  // 끝낸 퀘스트를 다시 받아도 끝낸 것. 자기 것도 알려 줘요. 껐다 켜면 바로 다시 세요
  await say(a, 'Bb', '-'); await say(b, 'Cc', 'X'); assert.deepStrictEqual((await say(n, 'Aa', 'O')).kpq, { did: [n < a ? 'Aa' : 'Bb', n < a ? 'Bb' : 'Aa'], off: [] });
  // 소식이 끊긴 캐릭터는 못 오는 것. 다시 말하면 빠져요
  await x.wait(900); r = await say(n, 'Aa', 'O'); assert.deepStrictEqual([...r.kpq.off].sort(), ['Bb', 'Cc']); await say(b, 'Cc', 'X'); assert.deepStrictEqual((await say(n, 'Aa', 'O')).kpq.off, ['Bb']);
  // 캐릭터가 바뀌면 처음부터. 로그인 화면에는 안 보내요
  await say(a, 'Zz', 'X'); assert.deepStrictEqual((await say(n, 'Aa', 'O')).kpq, { did: ['Aa'], off: [] }); assert.strictEqual((await x.ask(n, { stage: 'login', level: undefined })).kpq, undefined);
});
test('같은 맵의 내 캐릭터 (형 2026-12-26 "겹치는건 필연이야 … 파티햇으면"): 같은 월드 · 같은 맵에서 방금 소식이 온 것만 이름 · 레벨 · 채널을 알려 줘요', async () => {
  const x = await running({}), { n } = x, [a, b, c, d] = Array.from({ length: 5 }, (_, i) => 'P' + (701 + i)).filter((k) => k !== n), M = 10001020;
  const say = (k, char, o = {}) => x.ask(k, { level: 14, char, map: M, ch: 3, w: 0, ...o });
  assert.deepStrictEqual((await say(n, 'Aa')).near, [], '아무도 없으면 빈 목록');
  await say(a, 'Bb', { ch: 7, level: 13 }); await say(b, 'Cc', { map: 10001021 }); await say(c, 'Dd', { w: 1 }); await x.ask(d, { level: 14, map: M, ch: 3, w: 0 });
  assert.deepStrictEqual((await say(n, 'Aa')).near, [{ name: 'Bb', level: 13, map: M, ch: 7 }], '다른 맵 · 다른 월드 · 이름 모르는 것은 빼요');
  await say(b, 'Cc'); assert.deepStrictEqual((await say(n, 'Aa')).near.map((o) => o.name).sort(), ['Bb', 'Cc']); assert.deepStrictEqual((await say(n, 'Aa', { map: 10001021 })).near, []);
  // 게임 밖이면 빠지고, 로그인 화면에는 안 보내요. 켜고 끄는 답은 그대로
  await x.ask(a, { stage: 'login', level: undefined }); const r = await say(n, 'Aa'); assert.deepStrictEqual(r.near.map((o) => o.name), ['Cc']); assert.strictEqual(r.cmd, 'run'); assert.strictEqual((await x.ask(n, { stage: 'login', level: undefined })).near, undefined);
});
test('목표 퀘스트: 「계속 키우기」와 21레벨 전은 저절로 FINISH가 안 돼요. 첫 판 루아(q.jane · q.ear)도 읽어요', async () => {
  const x = await running({}), { L, n } = x, done = { kpq: 'O', nella: 'O', n: 3, jane: 'O', gfa: 'O' };
  await post('cars/state', { names: [n], state: 'KEEP GOING' }, L); await x.ask(n, { level: 30, live: { goal: done } }); let c = await x.me(n); assert.ok(c.state === 'KEEP GOING' && S.goalDone(c, true)); assert.strictEqual((await x.ask(n, { level: 30 })).cmd, 'run');
  assert.ok(!S.goalDone({ level: 20, goal: done }) && !S.goalDone({ level: 40 }) && S.goalDone({ level: 21, goal: done }) && !S.goalDone({ level: 40, goal: { ...done, gfa: '-' } }, true) && S.goalDone({ level: 40, want_gfa: false, goal: { ...done, gfa: '-' } }, true)); assert.deepStrictEqual(S.goalLeft({ goal: { kpq: 'N', nella: 'O' }, want_gfa: true }), ['KPQ', '제인', '장공']);
  const y = await running({}); await y.ask(y.n, { level: 12, live: { q: { done: 1, all: 2, on: [], jane: 'O', ear: 'X' } } }); c = await y.me(y.n); assert.ok(c.goal.jane === 'O' && c.goal.kpq === 'X' && c.goal.nella === undefined && !('jane' in c.live.q), JSON.stringify(c.goal));
});

test('hyeong AIO 보고 (2026-12-26): 맵 이름 · 하는 일 · 형에게 하는 말을 보여 주고, 로그인을 일부러 기다리는 것과 오류를 가려요. 옛 워커면 알림', async () => {
  const x = await running({ VCW_GONE_WAIT_MS: '1', VCW_SICK_MS: '100000,100000,300,100000,0', VCW_ERR_MS: '500' }), { L, n } = x;
  const long = async (ms, b) => { for (const end = Date.now() + ms; Date.now() < end;) { await x.ask(n, b); await x.tick(); await x.wait(40); } };
  let r = await x.ask(n, { map: 10001021, ch: 7, sx: 2, pl: 0, pt: 3, pb: true, job: 0, say: ['물약 칸이 비어 있어요 a.b@mail.com'] }), c = await x.me(n);
  assert.ok(r.cmd === 'run' && c.by === 'hyeong AIO 0.2.70' && c.map_name === 'Mushroom Garden' && c.doing === 'hunt' && c.sx === 2 && c.pt === 3 && c.say.length === 1 && !/a\.b@mail/.test(c.say[0]), JSON.stringify(c));
  // 로그인을 미루는 중(휴식 등)이면 로그인 화면에 오래 있어도 멈춘 것이 아니에요. 기다림이 끝난 뒤부터 세요
  const login = { stage: 'login', level: undefined, map: undefined, doing: undefined };
  await long(700, { ...login, hold: { reason: 'break', left: 600 } }); c = await x.me(n); assert.ok(!c.kill && c.hold.why === 'break' && Date.parse(c.hold.until) > Date.now() + 500e3, JSON.stringify(c));
  await x.ask(n, login); assert.ok(!(await x.me(n)).hold); await x.tick(); assert.ok(!(await x.me(n)).kill, '기다림이 끝나자마자는 아님');
  await long(450, login); c = await x.me(n); assert.ok(c.kill && /로그인 화면/.test(c.kill.why), JSON.stringify(c.kill)); x.on(n, false); await x.tick(); await x.tick(); x.on(n, true); await x.tick();
  // F8 · 사냥 꺼짐은 형이 한 것이라 그대로, 오류는 오래 이어지면 껐다 켜요
  await long(600, { doing: 'paused' }); await long(100, { doing: 'off' }); assert.ok(!(await x.me(n)).kill);
  await long(300, { doing: 'errors' }); c = await x.me(n); assert.ok(!c.kill && c.err_at); await x.ask(n); assert.ok(!(await x.me(n)).err_at, '풀리면 처음부터');
  await long(700, { doing: 'errors' }); c = await x.me(n); assert.ok(c.kill && /오류로 멈춤/.test(c.kill.why), JSON.stringify(c.kill)); x.on(n, false); await x.tick(); await x.tick(); x.on(n, true); await x.tick();
  // 옛 워커: by가 없는 보고는 하루 한 번 알려요
  await x.ask(n, { by: undefined }); await x.ask(n, { by: undefined }); assert.ok(!(await x.me(n)).by); assert.strictEqual((await all(L)).events.filter((e) => /옛 VCW WORKER/.test(e.text)).length, 1);
});

test('바이올렛 자동 재실행 · KPQ (2026-12-26): 저절로 되살아난 게임은 형이 켠 것이 아님, 차례가 끝나도 KPQ면 정해진 시간까지 기다렸다 끔', async () => {
  const first = await start({ OPEN_ACCESS: '1' }), { dir } = first; first.srv.kill();
  const H = 3600e3, D = Date.parse('2026-12-20T00:00:00Z'), names = ['P1', 'P2', 'P3', 'P4'], put = (f, y) => fs.writeFileSync(path.join(dir, f + '.json'), JSON.stringify(y));
  put('pcs', [{ name: '1', no: 1 }]); put('components', [{ name: '10.1.1.1:9000', a: '10.1.1.1', b: '9000' }]); put('tracks', [{ name: 'T1', pc: 1, slot: 1, cars: names, component: '10.1.1.1:9000', waits: [], entered: 4 }]);
  put('cars', names.map((name, i) => ({ name, violet_id: i + 1, secret: '', state: 'NEW', level: 5, made_at: new Date(D).toISOString(), home: 'T1', letter: 'ABCD'[i] })));
  const plan = S.build([{ name: 'T1', pc: 1, component: 'x', cars: names }], () => true, D + H).find((r) => r.seat === 'B'), a = plan.car, next = names[names.indexOf(a) + 1];
  const { base: L } = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_LATE_MS: '1500', VCW_GONE_WAIT_MS: '1', NODE_OPTIONS: '--require "' + path.join(__dirname, 'tools', 'clock.js').replace(/\\/g, '/') + '"', FAKE_NOW: String(Math.round(D + plan.end * H - 2500)) }, dir), wait = (t) => new Promise((r) => setTimeout(r, t));
  const on = new Map(), tick = async () => (await post('lua/tower', { pc: 1, v: '0.4.0', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies: [{ id: 71, ip: '10.1.1.1', port: 9000 }], profiles: names.map((n, i) => ({ id: i + 1, name: '1-1-' + 'ABCD'[i], running: on.has(n), auto_relaunch: !!on.get(n), proxy_id: 71, settings_profile_id: 1 })) }, L, 'luatok')).body.ops.map((o) => o.op + ' ' + o.car);
  const ask = async (n, b) => (await post('lua/worker', { profile_id: names.indexOf(n) + 1, v: '0.7.0', by: 'hyeong AIO', stage: 'field', level: 5, map: 103000800, doing: 'kpq_runner', ...b }, L, 'luatok')).body;
  assert.deepStrictEqual(await tick(), ['launch ' + a]); on.set(a, true); await tick(); assert.deepStrictEqual(await tick(), [], '차례인 동안은 자동 재시작을 안 꺼요');
  // 튕겼다가 Violet이 다시 켬
  on.delete(a); await tick(); on.set(a, true); await tick(); let v = await all(L); assert.ok(car(v, a).re_at === car(v, a).run_since && v.events.some((e) => /바이올렛 자동 재실행/.test(e.text)), JSON.stringify(car(v, a)));
  // 차례가 끝남: KPQ 중이면 계속, 사냥이면 끄기
  await wait(2600); let r = await ask(a); assert.ok(r.cmd === 'run' && /KPQ/.test(r.note), JSON.stringify(r)); assert.deepStrictEqual(await tick(), [], '다음 CAR도 기다려요');
  assert.strictEqual((await ask(a, { doing: 'hunt' })).cmd, 'stop', 'KPQ가 끝나면 바로'); await ask(a); await wait(1600); assert.strictEqual((await ask(a)).cmd, 'stop', '길어도 정해진 시간까지');
  assert.deepStrictEqual(await tick(), ['norelaunch ' + a, 'terminate ' + a]); on.delete(a); assert.deepStrictEqual(await tick(), ['launch ' + next]);
});

test('묶어 보낸 KPQ는 차례가 끝나도 퀘스트를 마칠 때까지 (형 2026-12-26 "그거까진 하고 꺼야죠"): 이어 달리기 · 튕기면 다시 켜기 · 끝나면 다음 CAR · 한 명이 오래 못 오면 그만', async () => {
  const first = await start({ OPEN_ACCESS: '1' }), { dir } = first; first.srv.kill();
  const H = 3600e3, D = Date.parse('2026-12-20T00:00:00Z'), T = ['T1', 'T2', 'T3', 'T4'], names = T.flatMap((_, i) => [1, 2, 3, 4].map((k) => 'P' + (i * 4 + k))), crew = (i) => names.slice(i * 4, i * 4 + 4), put = (f, y) => fs.writeFileSync(path.join(dir, f + '.json'), JSON.stringify(y));
  const ip = (i) => '10.1.1.' + (i + 1), tracks = T.map((name, i) => ({ name, pc: 1, slot: i + 1, cars: crew(i), component: ip(i) + ':9000', mode: 'keep', waits: [], entered: 4 })), plan = S.build(tracks, () => true, D + H), B = plan.find((r) => r.track === 'T1' && r.seat === 'A'), at = (B.end % 24) * H - 2500;
  const a = B.car, next = crew(0)[crew(0).indexOf(a) + 1], mates = T.slice(1).map((t) => S.current(plan, t, D + at)).map((r) => { assert.ok((r.end - (at / H) + 24) % 24 > 0.05, '다른 TRACK은 아직 차례'); return r.car; }), four = [a, ...mates];
  put('pcs', [{ name: '1', no: 1 }]); put('components', T.map((_, i) => ({ name: ip(i) + ':9000', a: ip(i), b: '9000' }))); put('tracks', tracks);
  put('cars', names.map((name, i) => ({ name, violet_id: i + 1, secret: '', state: 'RUN', level: 25, made_at: new Date(D).toISOString(), home: T[i >> 2], letter: 'ABCD'[i % 4] })));
  const { base: L } = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_LATE_MS: '1500', VCW_GONE_WAIT_MS: '1', VCW_RETRY_MS: '1', VCW_FRESH_MS: '1,1', NODE_OPTIONS: '--require "' + path.join(__dirname, 'tools', 'clock.js').replace(/\\/g, '/') + '"', FAKE_NOW: String(Math.round(D + at)) }, dir), wait = (t) => new Promise((r) => setTimeout(r, t));
  const on = new Set(), tick = async () => (await post('lua/tower', { pc: 1, v: '0.4.0', listed: true, settings: [{ id: 1, name: 'VCW 육성' }], proxies: T.map((_, i) => ({ id: 71 + i, ip: ip(i), port: 9000 })), profiles: names.map((n, i) => ({ id: i + 1, name: '1-' + ((i >> 2) + 1) + '-' + 'ABCD'[i % 4], running: on.has(n), proxy_id: 71 + (i >> 2), settings_profile_id: 1 })) }, L, 'luatok')).body.ops.map((o) => o.op + ' ' + o.car);
  const say = async (n, kpq = 'X', doing = 'hunt', b = {}) => (await post('lua/worker', { profile_id: names.indexOf(n) + 1, v: '0.8.0', by: 'hyeong AIO', stage: 'field', level: 25, map: 103000000, doing, char: 'C' + n, w: 80, live: { s: 'x', set: { kpq: false }, goal: { kpq, nella: 'X', n: 0, jane: 'X', gfa: 'X' } }, ...b }, L, 'luatok')).body;
  const me = async (n) => car(await all(L), n), evs = async (re) => (await all(L)).events.filter((e) => e.kind === 'kpq' && re.test(e.text)).length;
  assert.deepStrictEqual((await tick()).sort(), four.map((n) => 'launch ' + n).sort()); four.forEach((n) => on.add(n)); await tick(); for (const n of four) await say(n);
  assert.strictEqual((await post('kpq/send', { names: four }, L)).status, 200); assert.ok(!(await me(a)).kpq_over, '차례 안에서는 그대로');
  // 차례가 끝남: 사냥 중이어도(모이는 중) 계속, 다음 CAR는 기다려요. 정해진 시간(1.5초)이 지나도
  await wait(2600); for (const n of four) await say(n); let r = await say(a); assert.ok(r.cmd === 'run' && /KPQ를 마칠 때까지/.test(r.note), JSON.stringify(r)); assert.ok((await me(a)).kpq_over); assert.strictEqual(await evs(/마칠 때까지 켜 둬요/), 1); assert.deepStrictEqual(await tick(), []);
  for (let i = 0; i < 4; i++) { await wait(500); for (const n of four) await say(n, n === mates[0] ? 'O' : '-', 'kpq_runner'); } assert.strictEqual((await say(a, '-')).cmd, 'run'); assert.deepStrictEqual(await tick(), []);
  // 화면도 같은 규칙: 지금 달리는 것은 이 CAR
  let v = await all(L); const cur = S.running(v.schedule, v.tracks[0], v.now, (n) => car(v, n)); assert.ok(cur.car === a && cur.over && S.current(v.schedule, 'T1', v.now).car === next, JSON.stringify(cur));
  // 튕기면 차례 안에서처럼 다시 켜요 (다음 CAR가 아니라)
  on.delete(a); const back = [...await tick(), ...(await wait(20), await tick())]; assert.deepStrictEqual(back, ['launch ' + a]); on.add(a); assert.deepStrictEqual(await tick(), []); assert.ok((await me(a)).kpq_over);
  // 모두 끝냄 → 팀 끝, 이 CAR는 끄고 다음 CAR. 차례가 남은 셋은 그대로
  for (const n of four) await say(n, 'O'); v = await all(L); assert.ok(!v.kpq.teams.length && !car(v, a).kpq_over); assert.strictEqual((await say(a, 'O')).cmd, 'stop'); for (const n of mates) assert.strictEqual((await say(n, 'O')).cmd, 'run');
  assert.deepStrictEqual(await tick(), ['terminate ' + a]); on.delete(a); assert.deepStrictEqual(await tick(), ['launch ' + next]);
});

test('묶어 보낸 KPQ: 넷 가운데 한 명이 오래 못 들어오면 차례 지난 CAR를 더 안 기다리고, 「그만」 · 꺼 두기도 바로 끝나요', async () => {
  const mk = async () => {
    const first = await start({ OPEN_ACCESS: '1' }), { dir } = first; first.srv.kill(); const H = 3600e3, D = Date.parse('2026-12-20T00:00:00Z'), names = Array.from({ length: 8 }, (_, i) => 'P' + (i + 1)), put = (f, y) => fs.writeFileSync(path.join(dir, f + '.json'), JSON.stringify(y));
    const tracks = [{ name: 'T1', pc: 1, slot: 1, cars: names.slice(0, 4), component: '10.1.1.1:9000', mode: 'keep', waits: [], entered: 4 }, { name: 'T2', pc: 1, slot: 2, cars: names.slice(4), component: '10.1.1.2:9000', mode: 'keep', waits: [], entered: 4 }], plan = S.build(tracks, () => true, D + H), at = plan.find((r) => r.track === 'T1' && r.seat === 'B').end * H + 60000, old = plan.find((r) => r.track === 'T1' && r.seat === 'B').car, mate = S.current(plan, 'T2', D + at).car, iso = new Date(D + at).toISOString();
    put('pcs', [{ name: '1', no: 1 }]); put('components', [1, 2].map((k) => ({ name: '10.1.1.' + k + ':9000', a: '10.1.1.' + k, b: '9000' }))); put('tracks', tracks);
    const four = [old, mate, ...names.filter((n) => n !== old && n !== mate).slice(-2)]; put('cars', names.map((name, i) => ({ name, violet_id: i + 1, secret: '', state: 'RUN', level: 25, char: 'C' + name, made_at: iso, home: i < 4 ? 'T1' : 'T2', letter: 'ABCD'[i % 4], ...(four.includes(name) ? { work_at: iso, stage: 'field', run_since: name === old ? iso : undefined } : {}) })));
    put('settings', { ...JSON.parse(fs.existsSync(path.join(dir, 'settings.json')) ? fs.readFileSync(path.join(dir, 'settings.json'), 'utf8') : '{}'), kpq: { auto: 'aio', ch: 5, teams: [{ id: 't1', cars: four, chars: four.map((n) => 'C' + n), help: [], ch: 5, at: iso }] } });
    const { base: L } = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_LATE_MS: '1500', NODE_OPTIONS: '--require "' + path.join(__dirname, 'tools', 'clock.js').replace(/\\/g, '/') + '"', FAKE_NOW: String(Math.round(D + at)) }, dir);
    const say = async (n, doing = 'hunt') => (await post('lua/worker', { profile_id: names.indexOf(n) + 1, v: '0.8.0', by: 'hyeong AIO', stage: 'field', level: 25, map: 103000000, doing, char: 'C' + n, live: { s: 'x', set: { kpq: false }, goal: { kpq: 'X', nella: 'X', n: 0, jane: 'X', gfa: 'X' } } }, L, 'luatok')).body;
    for (const n of four) await say(n); return { L, old, four, say, evs: async (re) => (await all(L)).events.filter((e) => e.kind === 'kpq' && re.test(e.text)).length };
  }, wait = (t) => new Promise((r) => setTimeout(r, t));
  const [x, y, z] = await Promise.all([mk(), mk(), mk()]);
  // 한 명만 조용함: 셋이 말해도 1.5초 뒤 그만. KPQ 하는 중이어도 더 안 기다려요. 팀은 남아서 다시 켜지면 이어서 모여요
  assert.strictEqual((await x.say(x.old)).cmd, 'run'); for (let i = 0; i < 5; i++) { await wait(400); for (const n of x.four.slice(0, 3)) await x.say(n); }
  assert.strictEqual((await x.say(x.old, 'kpq_runner')).cmd, 'stop'); assert.strictEqual(await x.evs(/분 넘게 못 들어옴/), 1); const v = await all(x.L); assert.ok(v.kpq.teams.length === 1 && !car(v, x.old).kpq_over); assert.strictEqual((await x.say(x.old)).cmd, 'stop', '못 오는 동안은 다시 안 켜 둬요');
  // 「그만」
  for (const n of y.four) await y.say(n); assert.strictEqual((await y.say(y.old)).cmd, 'run'); await post('kpq/stop', { id: 't1' }, y.L); assert.strictEqual((await y.say(y.old)).cmd, 'stop'); assert.strictEqual(await y.evs(/KPQ 팀 끝\)/), 1);
  // 형이 꺼 둠
  for (const n of z.four) await z.say(n); assert.strictEqual((await z.say(z.old)).cmd, 'run'); await post('cars/power', { name: z.old, what: 'off' }, z.L); assert.strictEqual((await z.say(z.old)).cmd, 'stop'); assert.ok(!car(await all(z.L), z.old).kpq_over);
});

test('3교대 (형 2026-12-26 "8시간 3교대로, 7~9시간 랜덤, 15작 할 땐 별개"): 계속 키우기는 A~C가 7~9시간씩 합 24시간, D는 대기하다가 빈자리에, 15작은 예전 그대로 4교대', async () => {
  const D = Date.parse('2026-12-26T00:00:00Z'), crew = ['a', 'b', 'c', 'd'], of = (name, d, o) => S.build([{ name, pc: 1, component: 'x', cars: crew, ...o }], () => true, D + d * 864e5), lens = new Set();
  for (let k = 0; k < 60; k++) for (let d = 0; d < 5; d++) { const r = of('T' + k, d, { does: 'keep' }); assert.deepStrictEqual(r.map((x) => x.seat + x.car), ['Aa', 'Bb', 'Cc']); assert.ok(r.every((x) => x.hours >= 7 && x.hours <= 9) && Math.abs(r.reduce((q, x) => q + x.hours, 0) - 24) < 1e-9 && Math.abs(r[1].start - r[0].end % 24) < 1e-9); r.forEach((x) => lens.add(x.hours));
    const four = of('T' + k, d, { does: '15' }); assert.ok(four.length === 4 && four.every((x) => x.hours >= 5.5 && x.hours <= 6.5)); assert.strictEqual(four[0].start, r[0].start, '하루 시작은 같아요'); }
  assert.ok(lens.size > 15, '날마다 · TRACK마다 달라요'); assert.deepStrictEqual([S.seatsOf({ does: 'keep' }), S.seatsOf({ does: '15', mode: 'keep' }), S.seatsOf({ mode: 'keep' }), S.seatsOf({})], [3, 4, 3, 4]);
  const x = await running({}), { L, t } = x, [a, b, c, d] = t.cars, now = async () => (await all(L)).tracks[0].cars, sched = async () => (await all(L)).schedule.filter((r) => r.track === t.name && !r.min).map((r) => r.car);
  assert.deepStrictEqual(await sched(), [a, b, c, d]); await post('tracks/edit', { name: t.name, mode: 'keep' }, L); assert.deepStrictEqual(await sched(), [a, b, c]); assert.deepStrictEqual(await now(), [a, b, c, d], 'D는 지우지 않아요');
  const r = await x.ask(d); assert.ok(r.cmd === 'stop' && /대기/.test(r.why), JSON.stringify(r)); const label = (await x.me(d)).label;
  // 빈자리는 새 캐릭터보다 D가 먼저, 이름표는 그대로. D가 달릴 수 없으면(OUT 등) 안 들어가요
  await post('tracks/seat', { track: t.name, seat: 'B', car: '' }, L); await x.tick(); assert.deepStrictEqual((await now()).slice(0, 3), [a, d, c]); assert.strictEqual((await x.me(d)).label, label);
  assert.ok(!(await now())[3], '3교대의 D에는 새 캐릭터를 안 채워요'); await x.tick(); assert.ok(!(await now())[3]); await post('tracks/edit', { name: t.name, mode: '15' }, L); await x.tick(); assert.ok((await now()).every(Boolean), '15작으로 바꾸면 다시 넷');
});

test('한꺼번에 켜기 · 끄기 (2026-12-26): 고른 CAR 모두, 영구 격리는 빼고, 기록은 한 줄', async () => {
  const x = await running({}), { L } = x, ns = x.t.cars; let r = await post('cars/power', { names: ns, what: 'off' }, L);
  assert.strictEqual(r.body.count, 4); let v = await all(L); assert.ok(ns.every((n) => car(v, n).off) && v.events.filter((e) => /CAR 4개 꺼 둠/.test(e.text)).length === 1);
  await post('cars/state', { names: [ns[1]], state: 'OUT' }, L); r = await post('cars/power', { names: ns, what: 'on' }, L); assert.strictEqual(r.body.count, 3); v = await all(L); assert.ok(!v.cars.some((c) => c.off && c.state !== 'OUT'));
  assert.strictEqual((await post('cars/power', { names: ns, what: 'boom' }, L)).status, 400); assert.strictEqual((await post('cars/power', { names: ['없음'], what: 'on' }, L)).status, 400);
});

test('KPQ 탭 (형 2026-12-26 "안 한 애들끼리 묶어서 내가 시키면 하게, 자동은 현재 하던 대로"): 네 명 보내기 · 도우미 · 다시 모으기 · 그만 · 자동 · 저절로 끝남', async () => {
  const x = await running({ VCW_KPQ_QUIET_MS: '60000' }, 12), { L, n } = x, api = (p, b) => post(p, b, L), ns = [n, ...Array.from({ length: 12 }, (_, i) => 'P' + (701 + i)).filter((k) => k !== n)], ch = (k) => 'C' + k.slice(1), st = {};
  const say = async (k, o = {}) => { const s = st[k] = { kpq: 'X', on: false, lv: 25, doing: 'hunt', v: '0.8.0', w: 80, ...st[k], ...o }; return x.ask(k, { level: s.lv, char: s.char || ch(k), v: s.v, w: s.w, doing: s.doing, live: { s: 'x', set: { by: 1, god: 0, max: 0, kpq: s.on }, goal: { kpq: s.kpq, nella: 'X', n: 0, jane: 'X', gfa: 'X' } }, ...(o.b || {}) }); };
  const kpq = async () => (await all(L)).kpq, evs = async (re) => (await all(L)).events.filter((e) => e.kind === 'kpq' && re.test(e.text)).length, bad = async (names, re, code = 409) => { const r = await api('kpq/send', { names }); assert.ok(r.status === code && re.test(r.body.error), r.status + ' ' + JSON.stringify(r.body)); };
  const [a, b, c, d, e, f, g, h, i, j] = ns; await api('cars/state', { names: [n], state: 'RUN' }); await say(b, { lv: 20 }); await bad([b], /20레벨/); for (const k of ns) await say(k, { lv: 25 });
  // 아무것도 안 정하면 지금까지와 똑같음: go · team · held를 안 보내요
  assert.deepStrictEqual(await kpq(), { auto: 'aio', ch: 5, teams: [], v: '0.8.0' }); assert.deepStrictEqual((await say(a)).kpq, { did: [], off: ns.map(ch).sort() });
  // 못 보내는 것: 없는 캐릭터 · 다섯 명 · 레벨 · 옛 루아 · 멈춤 · 이미 끝냄 · 다른 월드 · 모자람 (도와줄 캐릭터 없음)
  await bad([], /한 명부터/, 400); await bad([a, b, c, d, e], /한 명부터/, 400); await bad(['nope'], /없는 CAR/, 404); await bad([a, b], /2명이 모자라요/);
  await say(b, { v: '0.7.0' }); await bad([a, b, c, d], /옛 파일/); await say(b, { v: '0.8.0', doing: 'paused' }); await bad([a, b, c, d], /멈춰 있어요/); await say(b, { doing: 'hunt', w: 81 }); await bad([a, b, c, d], /월드/); await say(b, { w: 80 });
  // 네 명 보내기: 네 명은 team을 받고 스위치가 꺼져 있어도 off가 아님. 나머지는 held + off
  await api('kpq/set', { ch: 7 }); let r = await api('kpq/send', { names: [a, b, c, d] }); assert.ok(r.status === 200 && !r.body.help.length, JSON.stringify(r.body)); const four = [a, b, c, d].map(ch), id = r.body.id;
  r = await say(b); assert.deepStrictEqual(r.kpq.team, { id, ch: 7, names: four }); assert.ok(r.cmd === 'stop' || r.cmd === 'run'); assert.ok(!r.kpq.held && !r.kpq.off.some((q) => four.includes(q)) && !('go' in r.kpq));
  r = await say(e, { on: true }); assert.deepStrictEqual([r.kpq.held, r.kpq.team], [four.slice().sort(), undefined]); assert.ok(four.every((q) => r.kpq.off.includes(q)) && !r.kpq.off.includes(ch(e)));
  assert.deepStrictEqual((await say(a, { b: { stage: 'login', level: undefined } })).kpq.team.id, id, '로그인 화면에서도 알려 줘서 들어가자마자 이어서 해요'); await say(a); await bad([a, e, f, g], /이미 다른 팀/);
  // 끝낸 캐릭터: 못 고르고, 모자란 자리만 도와요 (사냥 중인 것 먼저). 다 끝내면 저절로 끝
  await say(h, { kpq: 'O' }); await say(i, { kpq: 'O', doing: 'fm_buyer' }); await bad([e, f, g, h], /이미 끝냈어요/); r = await api('kpq/send', { names: [e, f, g] }); assert.deepStrictEqual(r.body.help, [h]); assert.deepStrictEqual((await say(h)).kpq.team.names, [e, f, g, h].map(ch));
  await say(e, { kpq: 'O' }); await say(f, { kpq: 'O' }); assert.strictEqual((await kpq()).teams.length, 2, '남은 캐릭터가 끝낼 때까지 넷이 같이'); await say(g, { kpq: 'O' }); r = await say(e); assert.ok(!r.kpq.team && (await kpq()).teams.length === 1); assert.strictEqual(await evs(/KPQ 팀 끝: 모두 끝냄/), 1);
  // 다시 모으기 = 새 번호, 채널은 지금 고른 것. 서버를 다시 켜도 남아요
  await api('kpq/set', { ch: 5 }); r = await api('kpq/again', { id }); assert.ok(r.body.id !== id); assert.strictEqual((await api('kpq/again', { id })).status, 404); r = (await say(c)).kpq.team; assert.ok(r.id !== id && r.ch === 5);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(x.dir, 'settings.json'), 'utf8')).kpq.teams.length, 1);
  // 30레벨을 넘김: 판 안이면 나올 때까지 기다렸다 끝. 캐릭터가 바뀌거나 OUT이어도 끝
  await say(d, { lv: 31, doing: 'kpq_runner' }); assert.strictEqual((await kpq()).teams.length, 1); await say(d, { doing: 'hunt' }); assert.strictEqual((await kpq()).teams.length, 0); assert.strictEqual(await evs(/31레벨 \(KPQ는 30레벨까지\)/), 1);
  r = await api('kpq/send', { names: [a, b, c, j] }); assert.strictEqual(r.status, 200); await say(b, { char: 'Zz' }); assert.strictEqual(await evs(/캐릭터가 바뀜/), 1); await say(b, { char: undefined }); r = await api('kpq/send', { names: [a, b, c, j] }); assert.strictEqual(r.status, 200); await api('cars/state', { names: [j], state: 'OUT' }); assert.strictEqual((await kpq()).teams.length, 0);
  // 그만
  await api('cars/state', { names: [j], state: 'NEW' }); await say(j); r = await api('kpq/send', { names: [a, b, c, j] }); assert.strictEqual((await api('kpq/stop', { id: r.body.id })).status, 200); assert.ok(!(await say(a)).kpq.team); assert.strictEqual((await api('kpq/stop', { id: r.body.id })).status, 404);
  // 자동 켬: 게임의 스위치가 꺼져 있어도 가고, 그래서 off도 아님 (옛 루아는 스위치대로). 끔: 시킨 네 명만
  assert.strictEqual((await api('kpq/set', { auto: 'zz' })).status, 400); await api('kpq/set', { auto: 'on' }); await say(c, { v: '0.7.0' }); r = await say(a); assert.ok(r.kpq.go === true && !r.kpq.off.includes(ch(b)) && r.kpq.off.includes(ch(c)), JSON.stringify(r.kpq));
  await api('kpq/set', { auto: 'off' }); r = await say(a); assert.strictEqual(r.kpq.go, false); await say(c, { v: '0.8.0' }); r = await api('kpq/send', { names: [a, b, c, j] }); r = await say(a); assert.ok(r.kpq.go === false && r.kpq.team); assert.strictEqual((await (await fetch(L + '/api/live')).json()).kpq.teams.length, 1);
});

test('KPQ로 묶어 보낸 캐릭터는 목표를 다 끝내도 팀이 끝날 때까지 FINISH가 아니에요 (꺼지면 나머지 셋이 못 해요)', async () => {
  const x = await running({}, 5), { L, n } = x, ns = Array.from({ length: 5 }, (_, i) => 'P' + (701 + i)), rest = ns.filter((k) => k !== n).slice(0, 3);
  const say = (k, kpq, all3 = 'O') => x.ask(k, { v: '0.8.0', level: 25, char: 'C' + k, live: { s: 'x', set: { kpq: false }, goal: { kpq, nella: all3, n: 3, jane: all3, gfa: 'X' } } });
  await post('cars/state', { names: [n], state: 'RUN' }, L); await say(n, 'X'); for (const k of rest) await say(k, 'X');
  assert.strictEqual((await post('kpq/send', { names: [n, ...rest] }, L)).status, 200); assert.strictEqual((await say(n, 'O')).cmd, 'run'); assert.strictEqual((await x.me(n)).state, 'RUN');
  for (const k of rest) await say(k, 'O'); assert.strictEqual((await all(L)).kpq.teams.length, 0); assert.strictEqual((await x.me(n)).state, 'FINISH'); assert.strictEqual((await say(n, 'O')).cmd, 'stop');
});

test('등록 안 한 캐릭터 (형 2026-12-27 "한 10개 테스트", "VCW에 보이게"): 답은 늘 계속, 레벨 · 맵 · 죽은 곳을 적고 통계에 넣고, 껐다 켜도 남고, 등록하면 CAR로만', async () => {
  const x = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_LOG_FLUSH_MS: '50' }), get = async (p, b = x.base) => (await fetch(b + '/api/' + p)).json(), one = async (n, b) => (await get('all', b)).guests.filter((g) => g.char === n)[0];
  const say = async (id, b, base = x.base) => (await post('lua/worker', { profile_id: id, v: '0.8.0', by: 'hyeong AIO 0.2.78', stage: 'field', doing: 'hunt', now: Date.now(), ...b }, base, 'luatok')).body;
  assert.deepStrictEqual((await get('all')).guests, []);
  // 로그인 화면뿐이면 아직 안 적고, 이상한 번호도 오류가 아니에요
  for (const id of [901, 'x', null, -3, 1.5]) assert.strictEqual((await say(id, { stage: 'login', char: undefined })).cmd, 'run'); assert.strictEqual((await say('x', { char: 'Zz', level: 10 })).cmd, 'run'); assert.strictEqual((await get('all')).guests.length, 0);
  const t = Date.now(), min = (k, eg) => ({ k: 's', t: t - 60000 * k, lv: 14, m: 10001021, eg, mg: 0, ep: 5 });
  let r = await say(901, { char: 'Aa', level: 13, map: 10001021, ch: 2, w: 1, now: t, log: [min(3, 0), min(2, 500), min(1, 900), { k: 'die', t: t - 30000, m: 10001021 }], live: { s: '사냥 중', bag: { hp: 3, mp: 50 }, rate: { m: 10, x: 900, n: 10 } } });
  assert.ok(r.ok && r.cmd === 'run' && r.rec === true && /등록 안 한/.test(r.note)); for (const k of ['near', 'kpq', 'talk', 'said', 'mix']) assert.ok(!(k in r), '게임에 다른 것은 안 보내요: ' + k);
  await say(901, { char: 'Aa', level: 14, map: 10001020, ch: 3, now: t, log: [{ k: 'die', t: t - 30000, m: 10001021 }, { k: 'die', t: t - 1000, m: 10001020 }] });   // 앞의 것은 답을 못 받아 다시 보낸 줄
  let g = await one('Aa'); assert.ok(g.lv0 === 13 && g.level === 14 && g.map === 10001020 && g.ch === 3 && g.died === 2, JSON.stringify(g)); assert.deepStrictEqual(g.dies.map((d) => [d.map, d.lv]), [[10001020, 14], [10001021, 13]]); assert.ok(g.dies[1].name && !/^맵 /.test(g.dies[1].name));
  const edge = new Date(t + 9 * 3600e3).getUTCHours() === 0 && new Date(t + 9 * 3600e3).getUTCMinutes() < 4;   // 한국 자정 바로 뒤 3분은 1분 기록이 이틀에 걸쳐요
  if (!edge) assert.ok(g.today.min === 2 && g.today.exp === 900, JSON.stringify(g.today)); assert.deepStrictEqual((await get('live')).guests.map((c) => c.char), ['Aa']);
  await say(901, { stage: 'login', char: undefined }); g = await one('Aa'); assert.ok(g.stage === 'login' && g.level === 14, '로그인 화면은 그 캐릭터의 것');
  // 같은 프로필의 다른 캐릭터는 따로. 통계(하루 · 맵)에도 들어가고, CAR · TRACK에는 안 섞여요
  await say(901, { char: 'Bb', level: 30, map: 10001021 }); let v = await get('all'); assert.deepStrictEqual(v.guests.map((c) => [c.char, c.died]), [['Aa', 2], ['Bb', 0]]); assert.strictEqual(v.cars.length, 0);
  const rep = await get('report'); assert.ok(rep.cars.some((c) => c.lab === 'Aa' && (edge || c.exp === 900) && c.die === 2), JSON.stringify(rep.cars));
  assert.strictEqual(v.events.filter((e) => e.kind === 'guest').length, 2);
  // 껐다 켜도 남아요
  await new Promise((d) => setTimeout(d, 3300)); x.srv.kill(); await new Promise((d) => x.srv.once('exit', d)); const y = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' }, x.dir); g = await one('Aa', y.base); assert.ok(g.died === 2 && g.dies.length === 2); const pf = (await get('all', y.base)).perf; assert.ok(pf[10001021].die === 1 && pf[10001020].die === 1, '죽은 그 맵에 세요: ' + JSON.stringify(pf));
  // 목록에서 빼기: 아직 켜져 있으면 처음부터
  assert.strictEqual((await post('guests/delete', { names: [g.name] }, y.base)).body.removed, 1); assert.strictEqual(await one('Aa', y.base), undefined); await say(901, { char: 'Aa', level: 15, map: 10001021 }, y.base); g = await one('Aa', y.base); assert.ok(g.died === 0 && g.lv0 === 15);
  // 15레벨이어도 안 끄고, CAR로 등록하면 CAR로만 보여요
  assert.strictEqual((await say(901, { char: 'Aa', level: 16 }, y.base)).cmd, 'run');
  await post('pcs/upsert', { rows: [{ no: 1 }] }, y.base); const tower = () => post('lua/tower', { pc: 1, v: '0.4.0', listed: true, settings: [], proxies: [], profiles: [{ id: 901, name: 'a***@x.com', running: true, game: 'classic', proxy_id: 0, settings_profile_id: 0 }] }, y.base, 'luatok');
  await tower(); await post('racer/import', { what: 'profiles' }, y.base); await tower(); v = await get('all', y.base); assert.ok(v.cars.some((c) => c.violet_id === 901), JSON.stringify(v.cars)); await say(901, { char: 'Aa', level: 16 }, y.base); assert.deepStrictEqual((await get('all', y.base)).guests, []);
});

test('등록 안 한 캐릭터: 끄는 순간의 것도 남고, 7일 소식 없으면 켤 때 빠지고, 이상한 시각 · 이름도 견뎌요', async () => {
  const x = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' }), get = async (p, b = x.base) => (await fetch(b + '/api/' + p)).json();
  const say = async (id, b, base = x.base) => post('lua/worker', { profile_id: id, v: '0.8.0', by: 'hyeong AIO 0.2.78', stage: 'field', doing: 'hunt', now: Date.now(), ...b }, base, 'luatok');
  // 시각이 이상한 죽음 줄: 오류 없이 한 번만 세요 (다시 보내도)
  for (let i = 0; i < 2; i++) assert.strictEqual((await say(902, { char: 'Cc', level: 12, map: 10001021, log: [{ k: 'die', t: -1e300, m: 10001021 }] })).status, 200);
  let g = (await get('all')).guests[0]; assert.ok(g.died === 1 && g.dies.length === 1, JSON.stringify(g));
  // 30자에서 잘린 이름 끝의 빈칸: 그래도 목록에서 뺄 수 있어요
  await say(903, { char: 'a'.repeat(29) + ' b', level: 10, map: 10001021 }); g = (await get('all')).guests.find((c) => c.guest === 903); assert.strictEqual(g.char, 'a'.repeat(29));
  assert.strictEqual((await post('guests/delete', { names: [g.name] }, x.base)).body.removed, 1);
  // 바로 꺼도 (3초 모아 적기 전에) 죽은 기록이 남아요
  await say(902, { char: 'Cc', level: 13, map: 10001021, log: [{ k: 'die', t: Date.now() - 20000, m: 10001021 }] }); x.srv.kill(); await new Promise((d) => x.srv.once('exit', d));
  const file = path.join(x.dir, 'guests.json'), G = JSON.parse(fs.readFileSync(file, 'utf8')); assert.ok(G.length === 1 && G[0].died === 2 && G[0].level === 13, JSON.stringify(G));
  // 8일 동안 소식이 없던 것은 켤 때 빠져요 (새 캐릭터가 안 와도)
  G.push({ ...G[0], name: '#904 Old', guest: 904, char: 'Old', seen_at: new Date(Date.now() - 8 * 86400e3).toISOString() }); fs.writeFileSync(file, JSON.stringify(G));
  const y = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' }, x.dir); assert.deepStrictEqual((await get('all', y.base)).guests.map((c) => c.char), ['Cc']);
});
test('버그 리포트 (형 2026-12-27 "버그 보내는 칸 이런 거 다 이제 vcw로"): 게임 메뉴의 보내기를 VCW가 받아 적고, 다시 보낸 것은 한 번만, 최근 50개만, 지우기', async () => {
  const x = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' }), get = async (p, b = x.base) => (await fetch(b + '/api/' + p)).json();
  const send = async (text, b = x.base, tok = 'luatok') => { const r = await fetch(b + '/api/lua/report', { method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: text }); return [r.status, (await r.text()).trim()]; };
  const body = (id, o = {}) => ['v=1', 'id=' + id, 'version=0.2.78', 'build=auto_leveling', 'profile=' + (o.profile ?? 901), 'text=' + (o.text ?? '줄에 매달려서\\n안 내려와요'), 'stage=FIELD', 'world=1', 'ch=3', 'map=10001021', 'lv=14', 'job=410', 'row=hacks.godmode\tfalse', 'row=lua.auto_leveling.x\ttext=가짜 글', 'log=2000\tmoving to the rope', 'log=100\t[?] stuck'].join('\n') + '\n';
  assert.deepStrictEqual((await get('all')).bugs, []);
  // 토큰이 없으면 안 받아요. 이상한 글은 "bad", 오류가 아니에요
  assert.strictEqual((await send(body('00000000000000a1'), x.base, '')).at(0), 401); assert.strictEqual((await send(body('00000000000000a1'), x.base, 'wrong')).at(0), 401);
  for (const bad of ['', '   ', 'hello', 'v=2\nid=00000000000000a1\ntext=x\n', 'v=1\nid=zz\ntext=x\n', 'v=1\nid=00000000000000a1\n']) assert.deepStrictEqual(await send(bad), [200, /\S/.test(bad) ? 'bad\tformat' : 'bad\tempty'], JSON.stringify(bad));
  assert.strictEqual((await get('all')).bugs.length, 0);
  // 등록 안 한 캐릭터가 보낸 것: 이름으로 나오고, 글은 그대로 읽혀요
  await post('lua/worker', { profile_id: 901, v: '0.8.0', by: 'hyeong AIO 0.2.78', stage: 'field', doing: 'hunt', char: 'Aa', level: 14, map: 10001021 }, x.base, 'luatok');
  assert.deepStrictEqual(await send(body('00000000000000a1')), [200, 'ok\t1']); assert.deepStrictEqual(await send(body('00000000000000a1')), [200, 'ok\t1'], '답을 못 받아 다시 보낸 것은 같은 번호');
  let v = await get('all'), b = v.bugs[0]; assert.strictEqual(v.bugs.length, 1);
  assert.ok(b.no === 1 && b.who === 'Aa' && b.profile === 901 && b.lv === 14 && b.map === 10001021 && b.ch === 3 && b.job === 410 && b.stage === 'FIELD' && b.version === '0.2.78' && b.text === '줄에 매달려서 안 내려와요' && b.map_name && !/^맵 /.test(b.map_name), JSON.stringify(b));
  assert.strictEqual(await (await fetch(x.base + '/api/bugs/1')).text(), body('00000000000000a1')); assert.strictEqual((await fetch(x.base + '/api/bugs/9')).status, 404); assert.deepStrictEqual((await get('bugs')).rows.map((r) => r.no), [1]);
  assert.ok(v.events.some((e) => e.kind === 'bug' && /Aa 버그 리포트 1번: 줄에/.test(e.text)), JSON.stringify(v.events));
  // 모르는 프로필 · 프로필 없음 · 이메일: 번호만, 이메일은 가려요. 설정 줄의 text=는 적은 글이 아니에요
  assert.deepStrictEqual(await send(body('00000000000000a2', { profile: 77, text: 'me@mail.com 이 멈춤' })), [200, 'ok\t2']); assert.deepStrictEqual(await send(body('00000000000000a3', { profile: '' })), [200, 'ok\t3']);
  v = await get('all'); assert.deepStrictEqual(v.bugs.map((r) => [r.no, r.who]), [[3, '?'], [2, '프로필 77'], [1, 'Aa']]); assert.ok(!/mail/.test(v.bugs[1].text) && /멈춤/.test(v.bugs[1].text));
  const kept = await (await fetch(x.base + '/api/bugs/2')).text(); assert.ok(!/me@mail/.test(kept) && /^text=\*\*\* 이 멈춤$/m.test(kept) && /^row=lua\.auto_leveling\.x\ttext=가짜 글$/m.test(kept), '보관한 글에서도 적은 글 속 메일은 가려요: ' + kept.slice(0, 200));
  // 한꺼번에 너무 많으면 잠시 뒤에 (10분에 20개)
  for (let i = 4; i <= 20; i++) assert.deepStrictEqual(await send(body('00000000000000' + (16 + i).toString(16))), [200, 'ok\t' + i]); assert.deepStrictEqual(await send(body('00000000000000ff')), [200, 'busy\ttoo many']);
  // 껐다 켜도 남고, 50개를 넘으면 오래된 것부터 지워요
  x.srv.kill(); await new Promise((d) => x.srv.once('exit', d));
  const idx = path.join(x.dir, 'bugs', 'index.json'), I = JSON.parse(fs.readFileSync(idx, 'utf8')); assert.ok(I.no === 20 && I.rows.length === 20 && fs.existsSync(path.join(x.dir, 'bugs', '1.txt.gz')));
  const old = new Date(Date.now() - 3600e3).toISOString(); I.rows.forEach((r) => { r.at = old; }); for (let n = 21; n <= 50; n++) { I.rows.unshift({ ...I.rows[0], no: n, id: 'x' + n, at: old }); fs.copyFileSync(path.join(x.dir, 'bugs', '1.txt.gz'), path.join(x.dir, 'bugs', n + '.txt.gz')); } I.no = 50; fs.writeFileSync(idx, JSON.stringify(I));
  const y = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' }, x.dir); assert.strictEqual((await get('all', y.base)).bugs.length, 50);
  assert.deepStrictEqual(await send(body('00000000000000b1'), y.base), [200, 'ok\t51']); v = await get('all', y.base); assert.ok(v.bugs.length === 50 && v.bugs[0].no === 51 && v.bugs.at(-1).no === 2 && !fs.existsSync(path.join(x.dir, 'bugs', '1.txt.gz')) && fs.existsSync(path.join(x.dir, 'bugs', '2.txt.gz')));
  // 지우기
  assert.deepStrictEqual((await post('bugs/delete', { nos: [51, 2, 999, 'x'] }, y.base)).body, { ok: true, removed: 2 }); v = await get('all', y.base); assert.ok(v.bugs.length === 48 && !fs.existsSync(path.join(x.dir, 'bugs', '51.txt.gz')) && (await fetch(y.base + '/api/bugs/51')).status === 404);
  // 줄 끝이 CRLF여도 읽어요. 긴 글은 목록에는 300자, 보관한 글에는 전부
  assert.deepStrictEqual(await send(['v=1', 'id=00000000000000d1', 'profile=901', 'text=' + '가'.repeat(500), 'lv=14', ''].join('\r\n'), y.base), [200, 'ok\t52']); v = await get('all', y.base);
  assert.ok(v.bugs[0].no === 52 && v.bugs[0].text.length === 300 && v.bugs[0].lv === 14 && v.bugs[0].who === 'Aa', JSON.stringify(v.bugs[0])); assert.ok((await (await fetch(y.base + '/api/bugs/52')).text()).includes('text=' + '가'.repeat(500)));
  // 글 파일이 깨졌어도 죽지 않고(404), 지울 수 있어요
  fs.writeFileSync(path.join(x.dir, 'bugs', '52.txt.gz'), 'garbage'); assert.strictEqual((await fetch(y.base + '/api/bugs/52')).status, 404); assert.deepStrictEqual((await post('bugs/delete', { nos: [52] }, y.base)).body, { ok: true, removed: 1 });
  // 목록 파일이 깨졌으면: 읽히는 줄만 쓰고, 번호는 남아 있는 글 파일 뒤에서 이어요 (옛 글을 안 덮어써요)
  y.srv.kill(); await new Promise((d) => y.srv.once('exit', d));
  const J = JSON.parse(fs.readFileSync(idx, 'utf8')), n0 = J.rows.length; J.rows.push(null, { no: 'x' }); fs.writeFileSync(idx, JSON.stringify(J));
  let z = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' }, x.dir); v = await get('all', z.base); assert.ok(v.bugs.length === n0 && v.bugs.every((r) => r && r.no > 0), '이상한 줄은 빼요');
  assert.deepStrictEqual(await send(body('00000000000000e1'), z.base), [200, 'ok\t53']); z.srv.kill(); await new Promise((d) => z.srv.once('exit', d));
  fs.writeFileSync(idx, '{"no":5,"rows":[{"no"'); z = await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' }, x.dir); assert.deepStrictEqual((await get('all', z.base)).bugs, []);
  assert.deepStrictEqual(await send(body('00000000000000e2'), z.base), [200, 'ok\t54'], '깨진 목록 뒤에도 번호는 이어요'); assert.ok(fs.existsSync(path.join(x.dir, 'bugs', '53.txt.gz')) && fs.existsSync(path.join(x.dir, 'bugs', '54.txt.gz')));
  // 너무 큰 글은 안 받아요
  assert.deepStrictEqual(await send(body('00000000000000c1') + 'log=1\t' + 'x'.repeat(2000001) + '\n', z.base), [200, 'bad\ttoo big']);
});

test('타워 루아 받기: 번호 · 토큰 · 주소가 채워지고, 없는 PC 번호로 연락한 타워는 PC 탭에 보여요', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base;
  assert.strictEqual((await fetch(L + '/api/tower')).status, 400, '번호 없이는 안 줘요');
  const r = await fetch(L + '/api/tower?pc=3'), lua = await r.text();
  assert.strictEqual(r.status, 200); assert.match(r.headers.get('content-disposition'), /vcw_tower_pc3\.lua/);
  assert.match(lua, /^local TOKEN\s*=\s*"luatok"/m); assert.match(lua, /^local PC\s*=\s*3\b/m); assert.ok(lua.includes('local SERVER   = "' + L + '"'), '서버 주소는 받은 곳');
  assert.match(lua, /version = "\d+\.\d+\.\d+"/, '리포의 타워 그대로');
  const tick = (pc) => post('lua/tower', { pc, v: '0.4.0' }, L, 'luatok');
  assert.match((await tick(3)).body.note, /PC 3번이 없어요/);
  let v = await all(L); assert.deepStrictEqual(v.knocks.map((k) => [k.pc, k.v]), [[3, '0.4.0']]); assert.ok(v.events.some((e) => e.kind === 'tower' && /PC 3 타워가 연락/.test(e.text)));
  await tick(3); assert.strictEqual((await all(L)).events.filter((e) => /PC 3 타워가 연락/.test(e.text)).length, 1, '최근 일에는 한 번만');
  await post('pcs/upsert', { rows: [{ no: 3 }] }, L); await tick(3);
  v = await all(L); assert.deepStrictEqual(v.knocks, []); assert.strictEqual(v.pcs[0].tower_v, '0.4.0'); assert.strictEqual(v.pcs[0].driver, 3, 'PC를 넣으면 바로 총괄 타워');
});
