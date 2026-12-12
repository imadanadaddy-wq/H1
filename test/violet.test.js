// V1 시험: Violet COMPONENTS 맞추기: node --test test/   (서버를 빈 데이터 폴더로 띄워서 실제 API로 확인해요)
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

test('V1에만 있는 COMPONENTS를 Violet 주소로 바꾸고 ENTRY 묶음은 그대로', async () => {
  assert.strictEqual((await call('POST', '/api/components/violet', {})).status, 400, '목록 오기 전엔 안 됨');
  await call('POST', '/api/leagues/upsert', { rows: [{ no: 1 }] });
  await call('POST', '/api/components/upsert', { rows: [{ line: '66.0.0.1:5432:u:p' }, { line: '66.0.0.2:5432:u:p' }, { line: '9.9.9.9:80:u:p' }] });
  await call('POST', '/api/cars/upsert', { rows: ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => ({ name })) });
  await call('POST', '/api/entries/upsert', { rows: [
    { name: 'E1', league: '1', cars: ['a', 'b', 'c'], component: '66.0.0.2:5432:u:p' },
    { name: 'E2', league: '1', cars: ['d', 'e', 'f'], component: '9.9.9.9:80:u:p' }] });
  await call('POST', '/api/feed', { rows: [], violet: ['9.9.9.9:80', '64.0.0.1:8000', 'bad', '64.0.0.2:8000', '64.0.0.3:8000'] });
  const r = (await call('POST', '/api/components/violet', {})).j;
  assert.deepStrictEqual([r.changed, r.left, r.spare], [2, 0, 1]);
  const all = (await call('GET', '/api/all')).j;
  assert.deepStrictEqual(all.violet.list, ['9.9.9.9:80', '64.0.0.1:8000', '64.0.0.2:8000', '64.0.0.3:8000']);
  const e = (n) => all.entries.find((x) => x.name === n).component;
  assert.strictEqual(e('E1'), '64.0.0.1:8000', 'ENTRY에 묶인 것부터 바뀜');
  assert.strictEqual(e('E2'), '9.9.9.9:80:u:p', 'Violet에 이미 있는 건 그대로');
  assert.ok(all.components.some((p) => p.name === '64.0.0.2:8000' && p.c === '' && p.d === ''));
  assert.strictEqual((await call('POST', '/api/components/violet', {})).j.changed, 0);

  // 붙여 넣은 줄(아이디 · 비번 포함)로 바꾸기
  const r2 = (await call('POST', '/api/components/violet', { lines: ['9.9.9.9:80:u:p', '70.0.0.1:8000:WU:WP', '70.0.0.2:8000:WU2:WP2'] })).j;
  assert.deepStrictEqual([r2.changed, r2.left], [2, 0]);
  const all2 = (await call('GET', '/api/all')).j;
  assert.strictEqual(all2.entries.find((x) => x.name === 'E1').component, '70.0.0.1:8000:WU:WP');
  assert.strictEqual((await call('POST', '/api/components/violet', { lines: ['bad'] })).status, 400);
});

test('COMPONENTS 검사: V1이 요청을 남기면 허브가 checkReq로 읽고 feed checks로 결과를 돌려줘요', async () => {
  const comps = (await call('GET', '/api/all')).j.components;
  const name = comps[0].name;
  assert.strictEqual((await call('POST', '/api/components/check', { names: [name] })).j.asked, 1);
  const hub = (await call('GET', '/api/all?hub=1')).j;
  assert.deepStrictEqual(hub.checkReq.map((r) => [r.name, r.a]), [[name, comps[0].a]]);
  const t = hub.checkReq[0].t;
  await call('POST', '/api/feed', { rows: [], checks: [{ name, t, at: t + 5, passed: false, score: 88, country: 'US', isp: 'X' }, { name: 'nope', passed: true }] });
  const all = (await call('GET', '/api/all')).j;
  assert.strictEqual(all.checks.res[name].score, 88);
  assert.ok(!all.checks.req[name], '요청은 끝남');
  assert.ok(!all.checks.res.nope);
  assert.strictEqual((await call('GET', '/api/all?hub=1')).j.checkReq.length, 0);
  assert.strictEqual((await call('POST', '/api/components/check', { names: [] })).j.asked, comps.length);
});

test('LEAGUE 다 켜기: 허브가 /api/all?hub=1 launchReq로 받아요', async () => {
  assert.strictEqual((await call('POST', '/api/leagues/launch', { league: '99' })).status, 400, '없는 리그');
  const r = (await call('POST', '/api/leagues/launch', { league: '1' })).j;
  assert.strictEqual(r.league, '1');
  const all = (await call('GET', '/api/all?hub=1')).j;
  assert.ok(all.launchReq.some((x) => x.league === '1' && x.t > 0));
});
