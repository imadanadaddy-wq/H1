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
  assert.strictEqual((await fetch(s.base + '/api/all')).status, 401);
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
  assert.strictEqual((await lua('worker', { profile_id: ids[runner], level: 3, map: 10000, meso: 50, v: '0.1.0' })).body.cmd, 'run');
  { const v0 = await all(L); assert.strictEqual(car(v0, runner).worker_v, '0.1.0', '워커 버전을 기억해요'); assert.match(v0.lua.worker, /^\d+\.\d+\.\d+$/, '리포 루아 버전을 화면에 줘요'); assert.ok(v0.lua.tower && v0.lua.check); }
  const other = Object.keys(ids).find((n) => n !== runner);
  assert.strictEqual((await lua('worker', { profile_id: ids[other], level: 1 })).body.cmd, 'stop', '차례가 아니면 멈춤');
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
  // Violet 자동 다시 켜기가 켜진 프로필: 타워 0.3.1부터 그것만 꺼요 (켜져 있어도)
  profiles = profiles.map((p) => (p.id === Number(l.car.slice(1)) ? { ...p, auto_relaunch: true } : p));
  assert.ok(!(await tick()).ops.some((o) => o.op === 'norelaunch'), '0.3.0 타워에는 안 보내요');
  const n1 = (await lua('tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles })).body.ops.find((o) => o.op === 'norelaunch');
  assert.ok(n1 && n1.car === l.car, '켜져 있어도 자동 다시 켜기만 꺼요');
  profiles = profiles.map((p) => (p.id === Number(l.car.slice(1)) ? { ...p, auto_relaunch: false } : p));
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
  assert.ok(r.dch === false, '전직한 캐릭터는 디유 채널 설정 끔');
  assert.strictEqual((await ask(A, Number(after.car.slice(1)), { level: 5 })).cmd, 'stop', '자리 CAR는 기다려요');
  assert.strictEqual((await ask(A, 6)).cmd, 'stop', '오늘 15를 찍은 CAR는 안 달려요');
  await post('hunt/set', { on: true, own: '*' }, A); r = await ask(A, 5); assert.ok(r.hunt && r.hunt.map && r.hunt.pf === '육성 1-1', '사냥터는 서버가 정해요');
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
  // 워커 루아 받기 (형 2026-12-19): 토큰 줄만 다르고 나머지는 리포 그대로
  const wf = await fetch(L + '/api/worker'), wlua = (await wf.text()).replace(/\r\n/g, '\n').split('\n'), repo = fs.readFileSync(path.join(__dirname, '..', 'lua', 'vcw_worker.lua'), 'utf8').replace(/\r\n/g, '\n').split('\n');
  assert.ok(wf.status === 200 && /vcw_worker\.lua/.test(wf.headers.get('content-disposition')));
  const diff = wlua.filter((x, i) => x !== repo[i]); assert.ok(wlua.length === repo.length && diff.length === 1 && /^local TOKEN\s*=\s*"luatok"/.test(diff[0]));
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

const Hunt = require('../hunt.js');
test('MAP 탭 (형 2026-12-18): 사냥터를 넣고 · 고치고 · 빼고, 서버가 그 표대로, 칸 수는 실제 포탈 연결', async () => {
  // 맵 자료: 처음 8곳이 들어 있고, 거리는 예전 손 표와 같아요
  const key = (k) => Hunt.FIRST.find((m) => m.key === k).id, far = (a, b) => Hunt.hops(key(a), key(b));
  assert.ok(Hunt.FIRST.every((m) => Hunt.DATA.maps[m.id].m && Hunt.DATA.maps[m.id].n === m.name));
  assert.deepStrictEqual([far('15-1', '15-3'), far('15-2', '15-5'), far('15-5', '15-8'), far('15-7', '15-8'), far('15-1', '15-1'), Hunt.hops(1, 999)], [1, 5, 15, 1, 0, 99]);
  // 쉬게 한 맵 · 뺀 맵은 안 골라요
  const U = 1000, o = { chs: 40, full: {}, obs: {}, unit: U, rnd: () => 0 }, me = (x) => ({ name: 'me', char: 'Me', level: 12, job: 100, map: 1, ch: 5, pl: 0, sx: 0, ...x });
  try {
    Hunt.use(Hunt.FIRST.map((m) => (m.key === '15-1' ? { ...m, off: true } : m)));
    assert.strictEqual(Hunt.plan(me(), [], o, 0).hunt.key, '15-2');
    const r = Hunt.plan(me({ hunt: { key: '15-1', ch: 5, here: 5, arr: 0, cc: 0, tried: [] } }), [], o, 0);
    assert.ok(r.hunt.key === '15-2' && /→ Dungeon, Southern Forest I \(.*있던 맵은 뺐거나 쉼/.test(r.ev), '거기 있던 봇은 다른 맵으로');
    // 형이 이 봇에 정한 맵: 붐비든 말든 그 맵, 넘쳐도 다른 맵으로 안 감. 쉬는 맵이나 레벨이 안 맞으면 서버가 고름
    const stuck = { key: '15-8', ch: 5, cc: 0, tried: [] }, p = Hunt.plan(me({ level: 13, hunt: stuck }), [], { ...o, pin: '15-4' }, 0);
    assert.ok(p.ans.map === key('15-4') && p.ans.ch === 5 && /^→ Kerning City Middle Forest I \(형이 정함, 13레벨, ch5\)/.test(p.ev), p.ev);
    assert.strictEqual(Hunt.plan(me({ level: 13, hunt: p.hunt }), [], { ...o, pin: '15-4' }, 0).ev, null, '한 번 정하면 그대로');
    const over = Hunt.plan(me({ map: key('15-4'), pl: 5, sx: 5, hunt: { key: '15-4', ch: 5, here: 5, arr: 0, cc: 2, tried: [], got: 1, over: 0 } }), [], { ...o, pin: '15-4' }, 9 * U);
    assert.ok(over.hunt.key === '15-4' && /CC 다시/.test(over.ev), over.ev);
    assert.strictEqual(Hunt.plan(me(), [], { ...o, pin: '15-1' }, 0).hunt.key, '15-2', '쉬는 맵'); assert.strictEqual(Hunt.plan(me(), [], { ...o, pin: '15-6' }, 0).hunt.key, '15-2', '12레벨은 빈 집(13부터)에 못 감');
    Hunt.use([]); assert.strictEqual(Hunt.plan(me(), [], o, 0).ans, null, '하나도 없으면 안 정해요');
  } finally { Hunt.use(null); }
  assert.strictEqual(Hunt.MAPS.length, 8);
  const obs = {}; Hunt.observe(obs, 10001010, 3, { sx: 2 }, 0, U); Hunt.observe(obs, 10001010, 4, { sx: 0 }, 0, U); Hunt.observe(obs, 10001000, 4, { sx: 9 }, 0, U);
  assert.deepStrictEqual(Hunt.people(obs, 0, U), { 10001010: { seen: 2, avg: 1 } }, '사냥터가 아니어도 몹이 있는 맵이면 본 사람 수를 모아요 (마을은 안 모음)');
  // 서버
  const L = (await start({ OPEN_ACCESS: '1' })).base, put = (b) => post('hunt/map', b, L);
  {
    const maps = async () => (await all(L)).hunt.maps;
    const add = { id: 10001010, key: '15-9', lo: 10, hi: 18, max: 3, cc: 1, wait: 5, next: '15-3', memo: '헤네 사냥터1' };
    assert.deepStrictEqual((await put({ map: add })).body.maps[8], { key: '15-9', id: 10001010, name: 'Henesys Hunting Ground I', lo: 10, hi: 18, max: 3, cc: 1, wait: 5, next: '15-3', memo: '헤네 사냥터1' });
    for (const [b, want] of [[{ map: { ...add, key: '15-10' } }, /이미 사냥터에 들어 있어요 \(10~18레벨\)/], [{ map: { ...add, id: 10001060, key: '15-9' } }, /이미 써요/], [{ map: { ...add, id: 10001000, key: 'x' } }, /몹이 있는 맵/], [{ map: { ...add, id: 10001060, key: 'a b' } }, /이름은/],
      [{ map: { ...add, id: 10001060, key: 'x', lo: 20 } }, /레벨/], [{ map: { ...add, id: 10001060, key: 'x', next: '없음' } }, /다음 맵/], [{ old: 'zz' }, /가 없어요/], [{}, /이름이 필요/]]) { const r = await put(b); assert.ok(r.status >= 400 && want.test(r.body.error), JSON.stringify(r.body)); }
    await put({ old: '15-3', map: { id: key('15-3'), key: '서쪽', lo: 11, hi: 15, max: 4, cc: 0, wait: 2, off: true } });
    let m = await maps(); assert.deepStrictEqual(m[2], { key: '서쪽', id: key('15-3'), name: 'A Hill West of Henesys', lo: 11, hi: 15, max: 4, cc: 0, off: true });
    assert.strictEqual(m[8].next, '서쪽', '이름을 바꾸면 "다 차면 갈 맵"도 따라가요');
    await put({ old: '서쪽' }); m = await maps(); assert.ok(m.length === 8 && !m[7].next && m[7].key === '15-9');
    await post('hunt/set', { chs: 30 }, L); assert.strictEqual((await maps()).length, 8, '다른 설정을 저장해도 표는 그대로');
    const js = await fetch(L + '/data/maps.json'); assert.ok(js.ok && Object.keys((await js.json()).maps).length === 304);
    // 12-18 교차 확인: 플로리나는 배로 가서 걸어서는 안 이어지고, 길은 서로 이어져 있어요
    assert.strictEqual(Hunt.hops(10001020, 10007020), 99); assert.strictEqual(Hunt.hops(10007000, 10007042), 6);
    for (const [id, m] of Object.entries(Hunt.DATA.maps)) { for (const [mob] of m.m || []) assert.ok(Hunt.DATA.mobs[mob], id + ' 몹 ' + mob); if (+id >= 10007000 && +id < 10008000) for (const to of m.to) assert.ok(Hunt.DATA.maps[to].to.includes(+id), id + ' ↔ ' + to); }
  }
});
test('사냥터 (형 2026-12-17 · 12-18): 레벨은 입장 조건, 맵은 붐빔률 → 우리 봇 수 → 가까운 곳, 채널도 같이, 넘치면 나중에 온 봇이 CC, 다 쓰면 가까운 맵', () => {
  const U = 1000, o = (full = {}, obs = {}) => ({ chs: 40, full, obs, unit: U, rnd: () => 0 });
  const me = (x) => ({ name: 'me', char: 'Me', level: 12, job: 130, map: 100000000, ch: 5, pl: 0, sx: 0, ...x });
  const id = (k) => Hunt.MAPS.find((m) => m.key === k).id;
  const L5 = ['15-1', '15-2', '15-3', '15-4', '15-5'];
  let r0;
  assert.strictEqual(Hunt.plan(me({ job: 0 }), [], o(), 0).ans, null, '전직 전에는 아무것도 안 해요');
  assert.strictEqual(Hunt.plan(me({ level: 9 }), [], o(), 0).ans, null, '10레벨 전에도');
  r0 = Hunt.plan(me({ level: 18, hunt: { key: '15-7' } }), [], o(), 0);
  assert.ok(r0.hunt === null && r0.ans === null && /레벨 밖 \(18레벨/.test(r0.why), '18이면 맞는 맵이 없어 사냥터를 그만둬요');
  // 처음 맵 + 채널: 지금 채널(5)에 자리가 있으면 그대로 (CC 안 함)
  let r = Hunt.plan(me(), [], o(), 0);
  assert.ok(r.ans.route === '10-17: 10001021' && r.ans.map === 10001021 && r.ans.ch === 5, '디유 경로 칸에 넣을 글: 표 전체 레벨 범위 + 그 맵');
  assert.ok(!('prof' in r.ans) && !('cc' in r.ans), '설정 프로필은 안 바꿔요'); assert.match(r.ev, /^→ Mushroom Garden \(12레벨, ch5\)/);
  const at = (k, ch, x) => ({ name: 'b' + k + '-' + ch, char: 'B' + k + ch, map: id(k), ch, pl: 0, hunt: { key: k, ch, here: ch, arr: 0 }, ...x });
  assert.strictEqual(Hunt.plan(me(), [at('15-1', 1), at('15-2', 1), at('15-4', 1), at('15-5', 1)], o(), 0).hunt.key, '15-3', '우리 봇이 하나씩 있으면 최대 5인 15-3 (덜 참)');
  // 레벨은 최소 입장 조건일 뿐 (형 12-18): 13이 돼도 15-6~8을 먼저 고르지 않아요
  assert.strictEqual(Hunt.plan(me({ level: 13 }), [], o(), 0).hunt.key, '15-1', '13레벨: 표 순서 그대로');
  assert.strictEqual(Hunt.plan(me(), L5.map((k) => at(k, 1)), o(), 0).hunt.key, '15-3', '12레벨: 15-6~8(13부터)은 후보가 아님 → 15-3 (1/5)');
  assert.strictEqual(Hunt.plan(me({ level: 13 }), L5.map((k) => at(k, 1)), o(), 0).hunt.key, '15-6', '13레벨: 아무도 없는 15-6');
  r = Hunt.plan(me({ level: 16, map: id('15-1'), hunt: { key: '15-1', ch: 5, here: 5, arr: 0, cc: 0, tried: [] } }), [], o(), 0);
  assert.strictEqual(r.hunt.key, '15-6', '16레벨: 15-1(10~15) 범위 밖 → 13~17 중 가장 가까운 15-6 (4칸)'); assert.match(r.ev, /Mushroom Garden 레벨 범위 밖/);
  assert.strictEqual(Hunt.plan(me(), [], o({ '15-1': 0 }), 10).hunt.key, '15-2', '포화 표시된 15-1은 빼요');
  // 붐빔 기록 (30분): 붐빔률이 낮은 맵 먼저
  const obs = {}; Hunt.observe(obs, id('15-1'), 7, { sx: 3, pl: 3 }, 0, U); Hunt.observe(obs, id('15-1'), 8, { sx: 0, pl: 0 }, 0, U); Hunt.observe(obs, 100000000, 1, { sx: 9 }, 0, U);
  const cr = Hunt.crowd(obs, 0, U)['15-1'];
  assert.ok(cr.seen === 2 && cr.over === 1 && cr.rate === 0.5 && cr.chs[0].ch === 7 && cr.chs[0].over, '15-1: 2채널 봤고 ch7이 넘침 (50%)');
  assert.strictEqual(Object.keys(obs).length, 2, '표에 없는 맵은 안 모아요');
  assert.strictEqual(Hunt.plan(me(), [], o({}, obs), 0).hunt.key, '15-2', '붐빔률이 낮은 맵 먼저');
  assert.strictEqual(Hunt.crowd(obs, 31 * U, U)['15-1'].seen, 0, '30분 지난 기록은 안 써요');
  // 채널 나눠 주기
  const m1 = Hunt.MAPS[0], pc = (bots, ob, x, opt) => Hunt.pickCh(m1, me(x), bots, { chs: 40, obs: ob, unit: U, rnd: () => 0 }, 0, opt);
  assert.deepStrictEqual(pc([], {}, {}, { stay: true }), { ch: 5, join: false }, '지금 채널에 자리가 있으면 그대로');
  assert.deepStrictEqual(pc([at('15-1', 5)], {}, {}, { stay: true }), { ch: 1, join: false }, '우리 봇이 있는 채널은 빼고 안 본 채널 (rnd 0 → 가장 작은 번호)');
  const ob = {}; Hunt.observe(ob, m1.id, 9, { sx: 0 }, 0, U); Hunt.observe(ob, m1.id, 1, { sx: 2 }, 0, U); Hunt.observe(ob, m1.id, 3, { sx: 1 }, 0, U);
  assert.strictEqual(pc([at('15-1', 5)], ob, {}, { stay: true }).ch, 9, '최근에 빈 채널(9)이 먼저, 넘친 채널(1)은 빼요');
  assert.strictEqual(pc([{ name: 'go', map: 100000000, ch: 9, hunt: { key: '15-1', ch: 9 } }, at('15-1', 5)], ob, {}, { stay: true }).ch, 2, '가기로 한 우리 봇 채널(9)도 빼요 → 안 본 채널 2');
  const allBusy = Array.from({ length: 40 }, (_, i) => at('15-1', i + 1, { name: 'q' + i, pl: i === 6 ? 0 : 1 }));
  assert.deepStrictEqual(pc(allBusy.filter((b) => b.ch !== 5), {}, {}, {}), { ch: 7, join: true }, '우리 봇이 없는 채널이 없으면 들어가도 최대를 안 넘는 우리 봇 채널 → 파티');
  r = Hunt.plan(me(), L5.map((k) => at(k, 5)), o(), 0);
  assert.ok(r.ans.key === '15-3' && r.ans.route === '10-17: 10001020' && r.ans.ch === 1 && /CC 1로/.test(r.ans.why), '지금 채널(5)에 우리 봇이 있으면 맵과 채널을 같이');
  // 맵에 닿음: 혼자면 사냥, 파티장은 나
  let h = Hunt.plan(me(), [], o(), 0).hunt;
  r = Hunt.plan(me({ map: id('15-1'), hunt: h }), [], o(), 1000);
  assert.strictEqual(r.ans.why, '사냥 1/2'); assert.strictEqual(r.ev, 'Mushroom Garden 도착 ch5 (1분)', '맵에 처음 닿으면 최근 일에 (디유가 경로를 따랐다는 증거)');
  assert.strictEqual(Hunt.plan(me({ map: id('15-1'), hunt: r.hunt }), [], o(), 1500).ev, null, '도착은 한 번만'); assert.strictEqual(r.ans.lead, 'Me'); assert.deepStrictEqual(r.ans.group, []);
  // 낯선 사람 2명 → 넘침 3/2, 2분 기다린 뒤 CC (우리 봇이 없는 채널)
  r = Hunt.plan(me({ map: id('15-1'), hunt: r.hunt, pl: 2, sx: 2 }), [], o(), 2000);
  assert.match(r.ans.why, /넘침 3\/2, 2분 기다림/); assert.strictEqual(r.ans.ch, 5, '기다리는 동안은 지금 채널');
  r = Hunt.plan(me({ map: id('15-1'), hunt: r.hunt, pl: 2, sx: 2 }), [at('15-1', 1)], o(), 2000 + 2 * U);
  assert.ok(r.ans.ch === 2 && r.ans.route === '10-17: 10001021', 'CC: 우리 봇이 있는 채널 1은 건너뜀'); assert.match(r.ev, /넘침 3\/2 → CC 1\/2 ch2/);
  assert.match(Hunt.plan(me({ map: id('15-1'), hunt: r.hunt, pl: 2, sx: 2 }), [], o(), 2000 + 3 * U).ans.why, /CC 2로/, '닿을 때까지 같은 CC');
  const gone = Hunt.plan(me({ map: id('15-1'), hunt: r.hunt, pl: 2, sx: 2 }), [at('15-1', 1)], o(), 2000 + 2 * U + 2 * U + 1);
  assert.ok(gone.ans.ch === 3 && gone.hunt.cc === 1, '2분 안에 안 닿은 채널 2는 빼고 다른 채널 3 (넘친 지금 채널 5도 빼고, CC 횟수는 그대로)');
  // CC 2번을 다 쓰면 가장 가까운 맵 (15-1 → 15-3, 1칸), 15-1은 포화 표시. 새 맵의 채널도 같이
  h = { ...r.hunt, cc: 2, ch: 2, here: 2, arr: 0, over: 0 };
  r = Hunt.plan(me({ map: id('15-1'), ch: 2, hunt: h, pl: 2, sx: 2 }), [], o(), 10 * U);
  assert.ok(r.ans.route === '10-17: 10001020' && r.full === '15-1' && r.ans.ch === 2); assert.match(r.ev, /→ A Hill West of Henesys \(1칸, ch2\)/);
  const move = (k, lv, full) => Hunt.plan(me({ level: lv, map: id(k), hunt: { key: k, cc: 9, ch: 5, tried: [], here: 5, arr: 0, over: 0 }, pl: 9, sx: 9 }), [], o(full), 1000 * U).ans.key;
  assert.strictEqual(move('15-2', 12), '15-5', '남던 → 엘리니아 북쪽 필드 (형이 든 예)');
  assert.strictEqual(move('15-1', 12), '15-3', '머쉬룸 가든 → 힐 웨스트 (형이 든 예)');
  assert.strictEqual(move('15-7', 13), '15-8', '15-7 → 15-8 (형이 정함)');
  assert.strictEqual(move('15-8', 13), '15-7', '15-8 → 15-7');
  assert.strictEqual(move('15-7', 13, { '15-8': 1000 * U }), '15-4', '15-8이 포화면 가장 가까운 15-4 (1칸)');
  assert.strictEqual(move('15-4', 12), '15-3', '12레벨 15-4 → 15-3 (3칸, 15-7 · 8은 13부터)');
  // 우리 봇끼리 겹침 (최대 안): 빈 채널이 있으면 나중에 온 봇이 옮겨요 (CC 횟수 안 셈)
  const early = at('15-3', 5, { name: 'e', char: 'Early', hunt: { key: '15-3', ch: 5, here: 5, arr: 0 }, pl: 1 });
  r = Hunt.plan(me({ map: id('15-3'), hunt: { key: '15-3', ch: 5, here: 5, arr: 500, cc: 0, tried: [] }, pl: 1, sx: 0 }), [early], o(), 600);
  assert.ok(r.ans.ch === 1 && r.hunt.cc === 0 && /우리 봇과 겹침/.test(r.ans.why), '나중에 온 나는 빈 채널 1로');
  r = Hunt.plan(me({ map: id('15-3'), hunt: { key: '15-3', ch: 5, here: 5, arr: 0, cc: 0, tried: [] }, pl: 1, sx: 0 }), [{ ...early, hunt: { ...early.hunt, arr: 500 } }], o(), 600);
  assert.strictEqual(r.ans.why, '사냥 2/5', '먼저 온 봇은 그대로'); assert.strictEqual(r.ans.lead, 'Me');
  // 우리 봇끼리 넘침: 기다리지 않고, 나중에 온 봇만 CC
  const e2 = at('15-1', 5, { name: 'e', char: 'Early', hunt: { key: '15-1', ch: 5, here: 5, arr: 0 }, pl: 2 });
  const x2 = at('15-1', 5, { name: 'x', char: 'X', hunt: { key: '15-1', ch: 5, here: 5, arr: 100 } });
  r = Hunt.plan(me({ map: id('15-1'), hunt: { key: '15-1', ch: 5, here: 5, arr: 500, cc: 0, tried: [] }, pl: 2, sx: 0 }), [e2, x2], o(), 600);
  assert.ok(r.ans.ch != null && r.ans.ch !== 5, '우리 봇끼리 3/2 → 맨 나중에 온 나는 바로 CC');
  r = Hunt.plan(me({ map: id('15-1'), hunt: { key: '15-1', ch: 5, here: 5, arr: 50, cc: 0, tried: [] }, pl: 2, sx: 0 }), [e2, x2], o(), 600);
  assert.match(r.ans.why, /나중에 온 봇이 CC/, '먼저 온 봇은 그대로'); assert.strictEqual(r.ans.lead, 'Early'); assert.deepStrictEqual(r.ans.group.sort(), ['Early', 'X']);
  // 빈 집(13~17): 누가 오면 10분
  const eh = () => ({ key: '15-6', ch: 5, here: 5, arr: 0, cc: 0, tried: [], over: 0 });
  assert.match(Hunt.plan(me({ level: 13, map: id('15-6'), hunt: eh(), pl: 2, sx: 1 }), [], o(), 9 * U).ans.why, /1분 기다림/);
  assert.ok(Hunt.plan(me({ level: 13, map: id('15-6'), hunt: eh(), pl: 2, sx: 1 }), [], o(), 10 * U).ans.ch !== 5, '10분 뒤 CC');
});

test('사냥터 서버: 서버가 TRACK마다 자기 설정 프로필을 만들고 붙임, 자기 프로필로 켜진 봇에만 맵 지시, 시범 · 옛 워커 · 끄기 · 남은 경로 알림', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_HUNT_MIN_MS: '20' })).base;
  const lua = (body) => post('lua/worker', body, L, 'luatok');
  const cars = Array.from({ length: 8 }, (_, i) => 'c' + (i + 1)), ids = Object.fromEntries(cars.map((n, i) => [n, 301 + i]));
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L);
  await post('cars/upsert', { rows: cars.map((n) => ({ line: n + ':p' })) }, L);
  await post('components/upsert', { rows: [{ line: '10.1.1.1:9000:u:pw' }, { line: '10.1.1.2:9000:u:pw' }] }, L);
  await post('tracks/build', { pc: 1, count: 2 }, L);
  let settings = [{ id: 1, name: 'VCW 육성' }], profiles = [{ id: 900, name: 'tower', running: true }];
  const proxies = [{ id: 71, ip: '10.1.1.1', port: 9000 }, { id: 72, ip: '10.1.1.2', port: 9000 }];
  const tower = async (x) => (await post('lua/tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles, ...x }, L, 'luatok')).body;
  const make = []; for (let ops = (await tower()).ops; ops.some((o) => o.op === 'create');) {   // 만들기는 한 번에 5개씩
    const cs = ops.filter((o) => o.op === 'create'); make.push(...cs);
    profiles = [...profiles, ...cs.map((o) => ({ id: ids[o.car], name: o.pname, running: false, proxy_id: o.ip === '10.1.1.1' ? 71 : 72, settings_profile_id: 1 }))];
    ops = (await tower({ results: cs.map((o) => ({ op: 'create', key: o.key, car: o.car, ok: true, profile_id: ids[o.car] })) })).ops;
  }
  assert.strictEqual(make.length, 8); assert.ok(make.every((o) => o.settings === 'VCW 육성'), '자기 프로필이 아직 없으면 육성으로');
  await post('worker/nostop', { on: true }, L);   // 차례가 아닌 CAR도 "계속"
  const v0 = await all(L), a = v0.tracks[0].cars[0], z = v0.tracks[1].cars[0], lab = car(v0, a).label;
  assert.ok(v0.hunt.on === false && v0.hunt.maps.length === 8 && v0.hunt.own.join() === '1-1', '화면: 사냥터 꺼짐, 맵 8개, 자기 프로필은 1-1부터');
  assert.deepStrictEqual(v0.hunt.ownp, [{ code: '1-1', name: '육성 1-1', made: false, again: false }]);
  const P = { [a]: '육성 1-1', [z]: '육성 1-2' };
  const rep = (n, x) => lua({ profile_id: ids[n], stage: 'field', level: 12, job: 130, map: 100000000, ch: 5, pl: 0, sx: 0, char: n.toUpperCase(), pf: P[n], v: '0.6.2', ...x }).then((r) => r.body);
  // 1) 만들기: 육성으로 켜진 1-1 봇에게 복사하라고. 같은 이름은 다시 안 시킴, 1-2는 대상이 아님, 옛 워커 · 로그인 화면은 안 시킴
  const shared = { pf: 'VCW 육성', level: 5, job: 0 };
  assert.strictEqual((await rep(a, { ...shared, v: '0.5.0' })).mk, undefined, '옛 워커에는 안 시켜요');
  assert.strictEqual((await rep(a, { ...shared, stage: 'login' })).mk, undefined, '게임에 들어온 뒤에만');
  assert.strictEqual((await rep(a, shared)).mk, '육성 1-1');
  assert.strictEqual((await rep(a, shared)).mk, undefined, '5분 안에는 다시 안 시켜요 (같은 이름이 둘 생기지 않게)');
  assert.strictEqual((await rep(z, shared)).mk, undefined, '1-2는 아직 대상이 아니에요');
  // 2) 붙이기: 타워 목록에 보이면 그 TRACK의 CAR 프로필에 (꺼져 있을 때), 다른 TRACK은 그대로
  assert.ok(!(await tower()).ops.some((o) => o.op === 'update'), '만들어지기 전에는 그대로');
  settings = [...settings, { id: 5, name: '육성 1-1' }];
  profiles = profiles.map((p) => (p.id === ids[a] ? { ...p, running: true } : p));
  const ups = (await tower()).ops.filter((o) => o.op === 'update');
  assert.deepStrictEqual(ups.map((o) => o.car).sort(), v0.tracks[0].cars.filter((n) => n !== a).sort(), '1-1의 CAR 중 꺼져 있는 것만');
  assert.ok(ups.every((o) => o.settings === '육성 1-1'));
  profiles = profiles.map((p) => ({ ...p, running: p.id === 900 }));
  assert.ok((await tower()).ops.some((o) => o.op === 'update' && o.car === a && o.settings === '육성 1-1'), '켜져 있던 CAR는 꺼진 뒤에');
  assert.strictEqual((await rep(a, shared)).mk, undefined);
  let v = await all(L);
  assert.ok(v.hunt.ownp[0].made && v.events.some((e) => /"육성 1-1" 만들기/.test(e.text)) && v.events.some((e) => /"육성 1-1" 만들어짐/.test(e.text)));
  // 3) 사냥터: 꺼져 있으면 없음, 붐빔은 모음
  assert.strictEqual((await rep(a)).hunt, undefined, '꺼져 있으면 hunt 없음');
  await rep(z, { map: 10002050, ch: 7, pl: 4, sx: 4 });
  const cr = (await all(L)).hunt.crowd['15-5'];
  assert.ok(cr.seen === 1 && cr.over === 1 && cr.chs[0].ch === 7, '붐빔은 꺼져 있어도 모아요: 15-5 ch7 넘침');
  const s = (await post('hunt/set', { on: true, cars: a + ', 9-9-A', chs: 40, own: '*' }, L)).body;
  assert.deepStrictEqual(s.hunt, { on: true, cars: [a, '9-9-A'], chs: 40, own: ['*'] });
  assert.strictEqual((await post('hunt/set', { party: false }, L)).body.hunt.party, false);   // 이 시험은 흩어지는 규칙 (파티는 아래 시험에서)
  assert.strictEqual((await rep(a, { pf: 'VCW 육성' })).hunt, undefined, '같이 쓰는 프로필이면 안 보내요 (다른 봇 경로까지 바뀌니까)');
  assert.match(car(await all(L), a).hunt_why, /"육성 1-1"로 바뀌면 시작해요 \(마을에 가면 바꿔요, 지금 VCW 육성\)/);
  // 켜진 채로 붙이기: 사냥터가 켜져 있고 대상일 때만 sw, 바뀌면 더 안 시킴. 타워는 게임을 안 꺼요
  assert.strictEqual((await rep(a, { pf: 'VCW 육성' })).sw, '육성 1-1', '만들어진 자기 프로필로 바꾸라고');
  assert.strictEqual((await rep(a, { pf: 'VCW 육성', v: '0.6.1' })).sw, undefined, '옛 워커에는 안 시켜요');
  assert.strictEqual((await rep(a)).sw, undefined, '이미 자기 프로필이면 없음');
  assert.strictEqual((await rep(z, { pf: 'VCW 육성' })).sw, undefined, '시범이 아니면 없음');
  assert.ok((await rep(a, { v: '0.6.1' })).hunt.route, '맵 지시는 0.6.1에도 가요');
  const a1 = (await rep(a)).hunt;
  assert.ok(a1.pf === '육성 1-1' && a1.route === '10-17: 10001021' && a1.key === '15-1' && a1.ch === 5, '자기 프로필로 켜진 시범 봇: 디유 경로 = 15-1, 지금 채널 그대로');
  assert.match(car(await all(L), a).hunt_why, /디유 경로 바꾸는 중/);
  await rep(a, { rt: 10001021 });
  assert.doesNotMatch(car(await all(L), a).hunt_why, /바꾸는 중/, '워커가 바뀐 경로 칸을 보고하면');
  assert.strictEqual((await rep(z)).hunt, undefined, '시범이 아닌 봇은 없음');
  assert.strictEqual((await rep(a, { job: 0 })).hunt, undefined, '전직 전은 없음');
  // 디유 채널 설정 (워커 0.6.7): 전직 전 + 자기 프로필일 때만 켜요
  assert.strictEqual((await rep(a, { job: 0 })).dch, true); assert.strictEqual((await rep(a)).dch, false, '전직 뒤에는 꺼요'); assert.strictEqual((await rep(a, { job: 0, pf: 'VCW 육성' })).dch, false, '같이 쓰는 프로필이면 꺼요');
  assert.ok(!('dch' in await rep(a, { job: undefined })) && !('dch' in await rep(a, { stage: 'login', job: 0 })), '직업을 모르거나 로그인 화면이면 말 안 해요');
  assert.strictEqual((await rep(a, { v: '0.5.0' })).hunt, undefined, '옛 워커에는 안 보냄');
  assert.match(car(await all(L), a).hunt_why, /워커 0\.6\.1이 필요해요 \(지금 0\.5\.0\)/, '이유가 남아요');
  await rep(a);
  const a2 = (await rep(a, { ch: 9 })).hunt;
  assert.ok(a2.ch === 5 && /CC 5로/.test(a2.why), '정한 채널 5로 CC');
  await post('hunt/set', { cars: '' }, L);
  const b1 = (await rep(z)).hunt;
  assert.ok(b1.key === '15-2' && b1.pf === '육성 1-2', '시범을 비우면 전부: 앞 봇이 간 15-1 말고 15-2 (넘친 15-5도 뒤로)');
  // 형이 봇 하나에 맵을 정하면 다음 보고부터 그 맵, 비우면 서버가 고름. 사냥터 번호를 바꾸거나 빼면 같이 따라가요
  const tz = '1-2';
  assert.strictEqual((await post('hunt/pin', { car: '9-9', key: '15-4' }, L)).status, 404); assert.strictEqual((await post('hunt/pin', { car: tz, key: 'zz' }, L)).status, 404);
  await post('hunt/pin', { car: tz, key: '15-4' }, L);
  const b2 = (await rep(z)).hunt; assert.ok(b2.key === '15-4' && b2.map === 10003050, '정한 맵으로'); assert.strictEqual((await rep(a, { ch: 5 })).hunt.key, '15-1', '다른 봇은 그대로');
  const m4 = (await all(L)).hunt.maps[3]; await post('hunt/map', { old: '15-4', map: { ...m4, key: 'k1' } }, L); assert.deepStrictEqual((await all(L)).hunt.pin, { [tz]: 'k1' });
  await post('hunt/map', { old: 'k1', map: { ...m4, key: '15-4', off: true } }, L); assert.notStrictEqual((await rep(z)).hunt.key, '15-4', '쉬게 하면 서버가 고름'); assert.ok((await post('hunt/pin', { car: tz, key: '15-4' }, L)).status >= 400, '쉬는 맵은 못 정함');
  await post('hunt/map', { old: '15-4', map: { ...m4, key: '15-4' } }, L); await post('hunt/pin', { car: tz, key: '' }, L); assert.deepStrictEqual((await all(L)).hunt.pin, {});
  v = await all(L);
  assert.ok(v.events.some((e) => /사냥터 켬/.test(e.text)) && v.events.some((e) => /→ Dungeon, Southern Forest I \(/.test(e.text)));
  await post('hunt/set', { on: false }, L);
  assert.deepStrictEqual((await rep(a, { rt: 10001021 })).hunt, { back: true, why: '사냥터 꺼짐' }, '끄면 경로를 바꿔 둔 봇은 원래 경로로');
  assert.strictEqual((await rep(z)).hunt, undefined, '안 바꾼 봇은 그대로');
  assert.ok(!car(await all(L), a).hunt, '서버도 잊어요');
  // 4) 앞 캐릭터의 경로가 자기 프로필에 남음 → 새 캐릭터(10레벨 전)에서 원래대로(back), 2분(시험 40ms) 넘게 남아 있으면 한 번 알림
  const n2 = v.tracks[0].cars[1]; P[n2] = '육성 1-1'; const low = { level: 3, job: 0, rt: 10002031 };
  assert.strictEqual((await rep(n2, low)).hunt.back, true);
  const bad = async () => (await all(L)).events.filter((e) => /사냥터 경로\(10002031\)가 저장돼/.test(e.text)).length;
  assert.strictEqual(await bad(), 0, '바로는 안 알려요 (워커가 되돌리는 중)');
  await new Promise((r) => setTimeout(r, 60)); await rep(n2, low); await rep(n2, low);
  assert.strictEqual(await bad(), 1, '안 돌아오면 하루 한 번');
  assert.ok(lab === '1-1-A');
});

test('설정 프로필 다시 복사 (형 2026-12-19): VCW 육성만 고치면 TRACK 프로필은 다음에 켤 때 새로 복사, 켜진 게임은 그대로, 새것이 아니면 되돌림', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok', VCW_HUNT_MIN_MS: '20', VCW_OWN_BOOT_MS: '1', VCW_GONE_WAIT_MS: '1', VCW_RETRY_MS: '50', VCW_OP_RETRY_MS: '1', VCW_GROW_OLD_MS: '400', VCW_FRESH_MS: '1,2' })).base, wait = (t) => new Promise((r) => setTimeout(r, t));
  const NEW = (await all(L)).lua.worker, OLD = '0.6.2', lua = async (p, body) => (await post('lua/' + p, body, L, 'luatok')).body;
  const ids = Array.from({ length: 12 }, (_, i) => i + 1), proxies = [1, 2, 3].map((i) => ({ id: 70 + i, ip: '10.1.1.' + i, port: 9000 }));
  let sets = ['VCW 육성', '육성 1-1', '육성 1-2', '육성 1-3'].map((name, i) => ({ id: i + 1, name })), profiles = ids.map((id) => ({ id, name: 'g' + id + '***@x.com', running: false, game: 'classic', proxy_id: 0, settings_profile_id: 1 }));
  // 타워: 맞추기(update)는 바로 된 것으로
  const tick = async () => {
    const ops = (await lua('tower', { pc: 1, v: '0.4.0', listed: true, settings: sets, proxies, profiles })).ops;
    for (const o of ops) if (o.op === 'update') profiles = profiles.map((p) => (p.id === o.profile_id ? { ...p, name: o.pname, proxy_id: proxies.find((x) => x.ip === o.ip).id, settings_profile_id: sets.find((x) => x.name === o.settings).id } : p));
    return ops;
  };
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L); await post('components/upsert', { rows: [1, 2, 3].map((i) => ({ line: '10.1.1.' + i + ':9000:u:pw' })) }, L);
  await tick(); await post('racer/import', { what: 'profiles' }, L); await post('tracks/build', { pc: 1, count: 3 }, L); await post('hunt/set', { on: true, own: '*' }, L);
  const v = await all(L), cur = Object.fromEntries(v.tracks.map((t) => [t.code, S.current(v.schedule, t.name, Date.now()).car])), idOf = (k) => Number(cur[k].slice(1));
  const setOf = (k) => sets.find((x) => x.id === profiles.find((p) => p.id === idOf(k)).settings_profile_id).name, on = (k, running) => { profiles = profiles.map((p) => (p.id === idOf(k) ? { ...p, running } : p)); };
  const own = async (k) => (await all(L)).hunt.ownp.find((x) => x.code === k), ev = async (re) => (await all(L)).events.filter((e) => re.test(e.text)).length;
  const rep = (k, pf, ver, x) => lua('worker', { profile_id: idOf(k), v: ver, stage: 'field', level: 12, job: 100, map: 100000000, ch: 5, pl: 0, sx: 0, pf, ...x });
  await tick(); await tick(); for (const k of ['1-1', '1-2', '1-3']) { assert.strictEqual(setOf(k), '육성 ' + k); on(k, true); } await tick();
  // 1) 1-1 · 1-2의 워커가 옛것, VCW 육성도 옛것인 걸 알면(그걸로 켜진 게임이 알려 줌) 그대로
  await rep('1-1', '육성 1-1', OLD); await rep('1-2', '육성 1-2', OLD); await rep('1-3', '육성 1-3', NEW); await rep('1-3', 'VCW 육성', OLD);
  on('1-1', false); await tick(); assert.ok((await own('1-1')).name === '육성 1-1' && (await all(L)).hunt.grow_v.v === OLD, 'VCW 육성도 옛것이면 안 바꿔요');
  on('1-1', true); await tick();
  // 2) 모르게 되면(시험 0.4초, 실제 3시간) 한 TRACK만 먼저: VCW 육성으로 켜 보고, 아직 옛것이면 예전 이름으로 돌아가고 한 번 알림
  await wait(450); on('1-1', false); on('1-2', false); await tick(); await tick();
  let a = await own('1-1'), b = await own('1-2'); assert.ok(a.name === '육성 1-1 v2' && !a.made && setOf('1-1') === 'VCW 육성' && b.name === '육성 1-2' && setOf('1-2') === '육성 1-2', JSON.stringify([a, b]));
  on('1-1', true); await tick(); let r = await rep('1-1', 'VCW 육성', OLD);
  assert.strictEqual(r.mk, undefined, '옛것은 복사 안 해요'); assert.strictEqual((await own('1-1')).name, '육성 1-1'); assert.strictEqual(r.sw, '육성 1-1', '켜진 채로 예전 자기 프로필로');
  assert.strictEqual(await ev(/"VCW 육성"에 켜진 워커가 아직 0\.6\.2예요/), 1);
  // 3) 형이 VCW 육성만 새것으로 → 그걸로 켜진 게임이 알려 주면 옛 TRACK 둘 다. 켜져 있는 동안은 이름도 사냥터 지시도 그대로
  on('1-2', true); await tick(); await rep('1-3', 'VCW 육성', NEW); await tick();
  assert.strictEqual((await own('1-2')).name, '육성 1-2'); assert.ok((await rep('1-2', '육성 1-2', OLD)).hunt, '켜진 게임은 계속 사냥터로');
  on('1-1', false); on('1-2', false); await tick(); await tick();
  for (const k of ['1-1', '1-2']) { assert.strictEqual((await own(k)).name, '육성 ' + k + ' v2'); assert.strictEqual(setOf(k), 'VCW 육성'); on(k, true); }
  await tick(); r = await rep('1-1', 'VCW 육성', NEW); assert.strictEqual(r.mk, '육성 1-1 v2'); assert.strictEqual(r.hunt, undefined, '복사되기 전에는 사냥터를 안 보내요');
  sets = [...sets, { id: 9, name: '육성 1-1 v2' }]; await tick(); r = await rep('1-1', 'VCW 육성', NEW); assert.strictEqual(r.sw, '육성 1-1 v2'); r = await rep('1-1', '육성 1-1 v2', NEW); assert.ok(r.hunt && r.hunt.pf === '육성 1-1 v2' && !r.sw && !r.mk);
  a = await own('1-1'); assert.ok(a.made && a.v === NEW && !a.again); assert.ok((await all(L)).hunt.unused.includes('육성 1-1'), '옛 이름은 안 쓰는 프로필로 보여요');
  assert.strictEqual((await own('1-3')).name, '육성 1-3', '새것인 TRACK은 그대로');
  // 4) 형이 누름: 꺼져 있을 때만 시작, 없는 TRACK은 404
  assert.strictEqual((await post('hunt/recopy', { names: ['9-9'] }, L)).status, 404);
  assert.strictEqual((await post('hunt/recopy', { names: ['1-3'] }, L)).body.count, 1); await tick(); b = await own('1-3'); assert.ok(b.again && b.name === '육성 1-3');
  on('1-3', false); await tick(); b = await own('1-3'); assert.ok(!b.again && b.name === '육성 1-3 v2' && !b.made);
  // 5) 워커 두 개가 함께 켜짐: 버전이 왔다 갔다 하면 하루 한 번 알림, 그동안은 복사 안 해요
  on('1-3', true); await tick(); for (const x of [NEW, OLD, NEW, OLD]) r = await rep('1-3', 'VCW 육성', x);
  assert.strictEqual(r.mk, undefined); assert.strictEqual(await ev(/VCW WORKER 두 개가 함께/), 1);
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
  assert.ok(!(await all(L)).hunt.ownp.some((x) => x.again), '자기 프로필이 아직 없으면 다시 복사할 것도 없음');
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
  const Stats = require('../stats.js'), Hunt = require('../hunt.js'), M = 60000, T = Date.parse('2026-12-18T03:00:00Z'), D = '2026-12-18';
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
  for (let i = 0; i < 40; i++) { st.crowd('a', good, 2, 2, T + i * M); st.crowd('a', good, 9, 2, T + i * M + 5000); }
  assert.deepStrictEqual(Stats.perf(st.sum(7, T), [good]).rows[good].crowd, { n: 40, avg: 2, over: 1 });
  // 제안
  const dens = Stats.density(Hunt.DATA, JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'data', 'geo.json'), 'utf8')));
  const sug = Stats.suggest(st, { maps: Hunt.FIRST, data: Hunt.DATA, dens, steps: Hunt.steps, tracks: [['1-4', 1]], free: 0, stuck: [{ lab: '1-1-A', lv: 12, map: good, min: 22 }, { lab: '1-2-B', lv: 10, map: good, min: 183, lost: true }] }, T), by = (k) => sug.filter((x) => x.kind === k);
  assert.ok(by('look').length === 1 && /1-1-A \(12레벨, Mushroom Garden, 22분째 경험치가 안 오름\) · 1-2-B \(10레벨, Mushroom Garden, 3시간 3분째 응답 없음\)/.test(by('look')[0].why) && by('need')[0].title === '캐릭터 1개가 모자라요');
  assert.ok(by('drop').some((x) => x.map === weak && x.real && /4,800.*Mushroom Garden: 9,600/.test(x.why)) && !by('drop').some((x) => x.map === good), JSON.stringify(by('drop')));
  assert.ok(by('crowd').some((x) => x.map === good)); assert.ok(by('add').every((x) => !Hunt.FIRST.some((m) => m.id === x.map)), '이미 쓰는 맵은 안 권해요');
  // 60일만 남겨요
  for (let i = 0; i < 70; i++) st.add({ k: 's', at: T + i * 864e5, m: good, lv: 12, eg: 0 }, 'x', 'x');
  assert.strictEqual(Object.keys(st.S.days).length, 60);

  // 서버: stats.json이 없으면 쌓인 행동 기록(압축 포함)에서 되살리고, 저장하고, 다시 켜도 그대로
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-')), now = Date.now(), day = (t) => new Date(t + 9 * 3600e3).toISOString().slice(0, 10), y = now - 864e5; fs.mkdirSync(path.join(dir, 'logs'));
  const rows = (t, n) => Array.from({ length: n }, (_, i) => JSON.stringify({ at: new Date(t + i * M).toISOString(), k: 's', m: good, lv: 12, eg: i * 100, mg: i, car: 'P1', lab: '1-1-A' })).join('\n') + '\n깨진 줄\n';
  const y0 = Date.parse(day(y) + 'T00:00:00Z');   // 어제 한국 9시
  fs.writeFileSync(path.join(dir, 'logs', day(y) + '.jsonl.gz'), require('zlib').gzipSync(rows(y0, 31)));
  let A = await start({ OPEN_ACCESS: '1', VCW_STATS_MS: '50' }, dir); const get = async (d, b = A.base) => (await fetch(b + '/api/report/' + (d || 'today'))).json();
  let g = await get(day(y)); assert.ok(g.total.exp === 3000 && g.total.min === 30 && g.maps[0].name === 'Mushroom Garden' && g.maps[0].key === '15-1' && g.maps[0].exph === 6000, JSON.stringify(g.total));
  g = await get(); assert.ok(g.total === null && g.prev.exp === 3000 && g.today === day(now) && g.rec);
  const n0 = g.tips.length; assert.ok(n0 > 0 && (await all(A.base)).tips === n0 && (await all(A.base)).hunt.perf[good].exph === 6000);
  assert.strictEqual((await all(A.base)).hunt.maps.length, 8, '제안만 하고 맵은 그대로');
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

test('파티 (형 2026-12-20): 파티장이 하나, 파티원은 맵 · 채널을 따라가고, 잠깐 없어져도 그대로, 서로 옮기지 않음', () => {
  const U = 1000, id = (k) => Hunt.MAPS.find((m) => m.key === k).id, full = {}, obs = {}, B = [];
  const bot = (name, x) => { const b = { name, char: name.toUpperCase(), level: 12, job: 100, map: 100000000, ch: 5, pl: 0, sx: 0, pt: 0, at: 0, ...x }; B.push(b); return b; };
  const go = (b, now, x) => { const r = Hunt.plan(b, B.filter((y) => y !== b && y.hunt && now - y.at < U), { chs: 40, full, obs, unit: U, rnd: () => 0, party: true, ...x }, now); if (r.hunt) b.hunt = r.hunt; else delete b.hunt; b.at = now; if (r.full) full[r.full] = now; return r; };
  const land = (b) => { b.map = Hunt.MAPS.find((m) => m.key === b.hunt.key).id; if (b.hunt.ch != null) b.ch = b.hunt.ch; };
  assert.deepStrictEqual(Hunt.MAPS.map((m) => [m.key, Hunt.capOf(m)]), [['15-1', 2], ['15-2', 2], ['15-3', 3], ['15-4', 2], ['15-5', 3], ['15-6', 2], ['15-7', 2], ['15-8', 2]], '파티 인원은 맵 크기대로');
  assert.deepStrictEqual([Hunt.capOf({ max: 5, pt: 1 }), Hunt.capOf({ max: 2, pt: 3 }), Hunt.capOf({ max: 1 })], [1, 2, 1]);
  // 첫 봇은 혼자, 둘째는 그 파티로, 셋째는 2인 맵이 찼으니 새 파티
  const a = bot('a'), b = bot('b'), c = bot('c'); let r = go(a, 0); assert.ok(a.hunt.p === 'a' && r.ans.lead === 'A' && !r.ans.group.length && a.hunt.key === '15-1'); land(a); assert.match(go(a, 1).ans.why, /짝 기다림/);
  b.ch = 9; r = go(b, 2); assert.ok(b.hunt.p === 'a' && r.ans.lead === 'A' && r.ans.ch === a.ch && r.ans.map === id('15-1') && /파티에 합침/.test(r.ev), JSON.stringify(r));
  r = go(a, 3); assert.deepStrictEqual([r.ans.lead, r.ans.group, r.ans.inv], ['A', ['B'], []], '아직 안 온 봇은 초대하지 않아요');
  land(b); go(b, 4); r = go(a, 5); assert.ok(r.ans.inv[0] === 'B' && r.ans.ch === a.ch && /파티장 2\/2/.test(r.ans.why), '와 있고 파티가 없으면 초대'); b.pt = a.pt = 2; assert.deepStrictEqual(go(a, 6).ans.inv, [], '들어왔으면 그만');
  go(c, 7); assert.ok(c.hunt.p === 'c' && c.hunt.key !== '15-1'); B.splice(B.indexOf(c), 1);
  // 상점에 간 파티원: 자리도 파티도 그대로
  b.map = 100000000; r = go(b, 8); assert.ok(b.hunt.p === 'a' && r.ans.lead === 'A'); assert.deepStrictEqual(go(a, 9).ans.group, ['B'], '상점에 가도 파티원');
  land(b); go(b, 10);
  // 모르는 사람이 와서 넘침: 파티장만 정하고 파티원은 따라가요
  for (const x of [a, b]) { x.sx = 1; x.pl = 2; } const ch0 = a.ch; go(a, 11); assert.ok(go(b, 12).ans.ch === ch0, '파티원이 먼저 옮기지 않아요'); r = go(a, 11 + 2 * U); go(b, 12 + 2 * U);
  assert.ok(a.hunt.ch !== ch0 && b.hunt.ch === a.hunt.ch && a.hunt.cc === 1, '2분 뒤 같은 채널로 함께'); for (const x of [a, b]) { x.sx = 0; x.pl = 1; land(x); }
  // 파티장이 안 보임: 8분은 그대로, 그 뒤 이어받음. 돌아온 파티장은 파티원으로
  let t = 5 * U; go(a, t); go(b, t + 1); r = go(b, t + 2 * U); assert.ok(b.hunt.p === 'a' && r.ans.lead === 'A' && /기다림/.test(r.ans.why), r.ans.why); go(b, t + 8 * U); assert.strictEqual(b.hunt.p, 'a');
  r = go(b, t + 10.1 * U); assert.ok(b.hunt.p === 'b' && r.ans.lead === 'B' && /이어받음/.test(r.ev) && b.hunt.key === '15-1'); t += 10.2 * U;
  r = go(a, t); assert.ok(a.hunt.p === 'b' && r.ans.lead === 'B', '돌아오면 이어받은 봇의 파티원으로 (게임 안에서는 아직 같은 파티)');
  // 레벨이 맵을 넘으면 그 봇만 나와요. 파티장이 넘으면 다른 봇이 이어받아요
  go(b, t + 1); a.level = 16; r = go(a, t + 2); assert.ok(a.hunt.p === 'a' && a.hunt.key === '15-6', JSON.stringify(a.hunt)); assert.ok(b.hunt.p === 'b' && go(b, t + 3).ans.group.length === 0);
  // 혼자인 둘: 나중에 온 쪽만 옮겨요 (서로 자리를 바꾸지 않게)
  B.length = 0; const x = bot('x', { hunt: { key: '15-1', ch: 5, at: 0, p: 'x', cc: 0, tried: [] } }), y = bot('y', { hunt: { key: '15-3', ch: 7, at: 10, p: 'y', cc: 0, tried: [] } }); land(x); land(y); x.at = y.at = 6 * U;
  go(x, 6 * U); go(y, 6 * U + 1); go(x, 6 * U + 2); assert.ok(x.hunt.p === 'x' && y.hunt.p === 'x' && y.hunt.key === '15-1' && x.hunt.key === '15-1');
  // 형이 정한 맵이 다르면 안 묶고, 파티 1(안 함)인 맵도 안 묶어요. 끄면 예전처럼 흩어져요
  go(y, 6 * U + 3, { pin: '15-5' }); assert.ok(y.hunt.p === 'y' && y.hunt.key === '15-5');
  try { Hunt.use(Hunt.FIRST.map((m) => ({ ...m, pt: 1 }))); B.length = 0; const p = bot('p'), q = bot('q'); go(p, 0); go(q, 1); assert.ok(p.hunt.p === 'p' && q.hunt.p === 'q'); } finally { Hunt.use(null); }
  B.length = 0; const m1 = bot('m1'), m2 = bot('m2'); go(m1, 0, { party: false }); go(m2, 1, { party: false }); assert.ok(!m1.hunt.p && m1.hunt.key !== m2.hunt.key);
});

test('랜덤 직업 · 파티 서버 (형 2026-12-20): 직업 육성 프로필이 있으면 새 캐릭터마다 뽑아 만들고, TRACK 프로필도 직업마다, 같은 맵 · 채널로 파티', async () => {
  const L = (await start({ OPEN_ACCESS: '1', LUA_TOKEN: 'luatok' })).base, ids = {}, names = Array.from({ length: 8 }, (_, i) => 'n' + (i + 1)); names.forEach((n, i) => { ids[n] = 101 + i; });
  await post('pcs/upsert', { rows: [{ no: 1 }] }, L); await post('cars/upsert', { rows: names.map((n) => ({ line: n + ':pw' })) }, L);
  await post('components/upsert', { rows: [{ line: '10.1.1.1:9000:u:pw' }, { line: '10.1.1.2:9000:u:pw' }] }, L); await post('tracks/build', { pc: 1, count: 2 }, L);
  let settings = [{ id: 1, name: 'VCW 육성' }], profiles = [{ id: 900, name: 'tower', running: true }]; const proxies = [{ id: 71, ip: '10.1.1.1', port: 9000 }, { id: 72, ip: '10.1.1.2', port: 9000 }], idOf = (n) => (settings.find((x) => x.name === n) || {}).id;
  const tower = async (x) => (await post('lua/tower', { pc: 1, v: '0.3.1', listed: true, settings, proxies, profiles, ...x }, L, 'luatok')).body.ops;
  assert.ok((await all(L)).hunt.jobs.every((j) => !j.pf && !j.n), '직업 프로필이 없으면 예전 그대로');
  settings = [...settings, { id: 2, name: 'VCW 육성 워리어' }, { id: 3, name: 'VCW 육성 궁수' }, { id: 4, name: 'VCW 육성 도적' }];
  assert.strictEqual((await post('jobs/set', { jobs: { 도적: 0 } }, L)).status, 200); assert.ok((await post('jobs/set', { jobs: { 요리사: 1 } }, L)).status >= 400);
  const make = []; for (let ops = await tower(); ops.some((o) => o.op === 'create');) { const cs = ops.filter((o) => o.op === 'create'); make.push(...cs);
    profiles = [...profiles, ...cs.map((o) => ({ id: ids[o.car], name: o.pname, running: false, proxy_id: o.ip === '10.1.1.1' ? 71 : 72, settings_profile_id: idOf(o.settings) }))]; ops = await tower({ results: cs.map((o) => ({ op: 'create', key: o.key, car: o.car, ok: true, profile_id: ids[o.car] })) }); }
  let v = await all(L); const pf = { 전사: 'VCW 육성 워리어', 궁수: 'VCW 육성 궁수' };
  assert.ok(make.length === 8 && make.every((o) => pf[car(v, o.car).job_k] === o.settings), '뽑은 직업의 육성 프로필로 만들어요 (전사 = 워리어, 비율 0인 도적은 안 나옴): ' + make.map((o) => o.settings)); assert.ok(!v.hunt.jobs.find((j) => j.k === '도적').n && v.hunt.jobs.reduce((s, j) => s + j.n, 0) === 8);
  await tower(); assert.ok((await all(L)).cars.every((c) => c.job_k === car(v, c.name).job_k), '한 번 뽑으면 그대로');
  // TRACK 프로필: 직업마다 따로 복사하고, 자기 직업 것만 붙여요
  await post('worker/nostop', { on: true }, L); await post('hunt/set', { on: true, own: '*' }, L); v = await all(L);
  const a = v.tracks[0].cars[0], z = v.tracks[1].cars[0], own = (n) => '육성 ' + car(v, n).label.slice(0, 3) + ' ' + car(v, n).job_k, job = (n) => (car(v, n).job_k === '궁수' ? 310 : 110);
  const rep = async (n, x) => (await post('lua/worker', { profile_id: ids[n], stage: 'field', level: 12, job: job(n), map: 100000000, ch: 5, pl: 0, sx: 0, pt: 0, pb: false, char: n.toUpperCase(), pf: own(n), v: '0.7.0', ...x }, L, 'luatok')).body;
  assert.ok(v.hunt.ownp.every((x) => / (전사|궁수)$/.test(x.name)), JSON.stringify(v.hunt.ownp));
  assert.strictEqual((await rep(a, { pf: 'VCW 육성', level: 5, job: 0 })).mk, undefined, '다른 직업의 육성 프로필로 켜졌으면 복사하지 않아요');
  for (const n of [a, z]) { assert.strictEqual((await rep(n, { pf: pf[car(v, n).job_k], level: 5, job: 0 })).mk, own(n)); settings = [...settings, { id: 50 + settings.length, name: own(n) }]; }
  const ups = (await tower()).filter((o) => o.op === 'update'); assert.ok(ups.length >= 2 && ups.every((o) => o.settings === own(o.car)), '꺼져 있는 CAR에는 자기 TRACK · 자기 직업 프로필만: ' + ups.map((o) => o.settings));
  assert.strictEqual((await rep(a, { pf: pf[car(v, a).job_k] })).sw, own(a));
  // 파티: 직업이 달라도 같은 맵 · 채널로
  const h1 = (await rep(a)).hunt, h2 = (await rep(z, { ch: 9 })).hunt; assert.ok(h1.lead === a.toUpperCase() && h2.lead === h1.lead && h2.map === h1.map && h2.ch === h1.ch && h2.pf === own(z), JSON.stringify([h1, h2]));
  await rep(z, { map: h1.map, ch: h1.ch, pl: 1 }); assert.deepStrictEqual((await rep(a, { map: h1.map, ch: h1.ch, pl: 1 })).hunt.inv, [z.toUpperCase()], '둘 다 도착하면 파티장에게만 초대를 시켜요'); assert.strictEqual((await rep(z, { map: h1.map, ch: h1.ch, pl: 1 })).hunt.inv, undefined);
  await rep(z, { map: h1.map, ch: h1.ch, pl: 1, pt: 2 }); assert.deepStrictEqual((await rep(a, { map: h1.map, ch: h1.ch, pl: 1, pt: 2, pb: true })).hunt.inv, []);
  // 실제 직업이 다르면 맞추고 알려요
  await rep(a, { job: 200 }); v = await all(L); assert.ok(car(v, a).job_k === '마법사' && v.events.some((e) => /실제는 마법사/.test(e.text)));
  // 파티 끄기 · 맵마다 인원
  assert.strictEqual((await post('hunt/set', { party: false }, L)).body.hunt.party, false); assert.strictEqual((await all(L)).hunt.party, false);
  const m0 = (await all(L)).hunt.maps[2]; assert.strictEqual((await post('hunt/map', { old: m0.key, map: { ...m0, pt: 4 } }, L)).body.maps[2].pt, 4); assert.ok(/파티 인원/.test((await post('hunt/map', { old: m0.key, map: { ...m0, pt: 6 } }, L)).body.error));
});
