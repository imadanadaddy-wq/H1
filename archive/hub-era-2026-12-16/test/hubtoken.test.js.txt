// 프로필 사진 세 번 → 허브 토큰 복사: V1 로그인 토큰(API_TOKEN)이 있어야만 주고, OPEN_ACCESS여도 그냥은 안 줘요
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

let srv, base;
before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v1tok-'));
  const port = 4900 + Math.floor(Math.random() * 90);
  srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dir, OPEN_ACCESS: '1', API_TOKEN: 'v1-login', HUB_TOKEN: 'hub-read', HUB_LUA_TOKEN: 'hub-secret' }, stdio: 'ignore' });
  base = 'http://127.0.0.1:' + port;
  for (let i = 0; i < 100; i++) { try { await fetch(base + '/health'); return; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  throw new Error('V1 서버가 안 떠요');
});
after(() => srv && srv.kill());

const get = (tok) => fetch(base + '/api/hubtoken', { headers: tok ? { Authorization: 'Bearer ' + tok } : {} });

test('V1 로그인 토큰이 있어야만 허브 토큰을 줘요 (OPEN_ACCESS여도)', async () => {
  assert.strictEqual((await get('')).status, 401);
  assert.strictEqual((await get('hub-read')).status, 401);          // 허브 전용 토큰으로는 안 됨
  const ok = await get('v1-login');
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual(await ok.json(), { token: 'hub-secret' });
});
