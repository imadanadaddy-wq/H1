// VCW 개편 (2026-12-16) 시험: PC · TRACK · CAR 상태 · 고장 규칙 · 스케줄 · 로그인
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const S = require('../public/schedule.js');

const servers = [];
async function start(env, dir) {
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-'));
  const port = 5000 + Math.floor(Math.random() * 900);
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, ...env }, stdio: 'ignore' });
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
