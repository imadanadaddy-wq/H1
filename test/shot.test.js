// 막힘 사진 (형 2026-12-30): 막힘 · 죽음 · 오류 때 AIO가 스스로 보내는 글과 화면 사진
const { test, after } = require('node:test'), assert = require('node:assert'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const srvs = []; after(() => srvs.forEach((s) => s.kill()));
const start = async (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vcws-')), env = {}) => {
  const port = await new Promise((ok) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }), url = 'http://127.0.0.1:' + port;
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, OPEN_ACCESS: '1', LUA_TOKEN: 'L', ...env }, stdio: 'ignore' }); srvs.push(srv);
  for (let i = 0; i < 100; i++) { try { await fetch(url + '/health'); break; } catch { await new Promise((r) => setTimeout(r, 50)); } }
  return { url, dir, srv };
};
const hex = (n) => n.toString(16).padStart(16, '0'), jpg = (n = 3000, fill = 7) => { const b = Buffer.alloc(n, fill); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; return b; };
const send = async (x, p, body, tok = 'L', type = 'text/plain; charset=utf-8') => { const r = await fetch(x.url + '/api/lua/' + p, { method: 'POST', headers: { 'Content-Type': type, ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body }); return [r.status, await r.text()]; };
const say = (n, kind, more = []) => ['v=1', 'id=' + hex(n), 'version=0.2.78', 'profile=901', ...(kind ? ['kind=' + kind] : []), ...more, 'text=6분째 같은 자리', 'stage=FIELD', 'map=10001021', 'lv=14', 'log=100\tx'].join('\n') + '\n';
const shot = (x, n, b, tok) => send(x, 'shot?id=' + hex(n), b, tok, 'image/jpeg'), list = async (x) => (await (await fetch(x.url + '/api/bugs')).json()).rows;

test('글 다음에 사진: 바이트 그대로 보관하고, 다시 보내면 그대로 두고, 지우면 사진도 지워요', async () => {
  const x = await start(), a = jpg(5000), get = (n) => fetch(x.url + '/api/shots/' + n);
  assert.deepStrictEqual(await shot(x, 1, a), [200, 'bad\tno report']); assert.strictEqual((await shot(x, 1, a, ''))[0], 401); assert.strictEqual((await shot(x, 1, a, 'wrong'))[0], 401);
  assert.deepStrictEqual(await send(x, 'report', say(1, 'stuck')), [200, 'ok\t1']); let r = (await list(x))[0]; assert.ok(r.kind === 'stuck' && !r.shot && !r.noshot && r.text === '6분째 같은 자리', JSON.stringify(r));
  assert.strictEqual((await get(1)).status, 404);
  assert.deepStrictEqual(await shot(x, 1, Buffer.from('<html>' + 'x'.repeat(500))), [200, 'bad\tnot a jpeg']); assert.deepStrictEqual(await shot(x, 1, jpg(2200001)), [200, 'bad\ttoo big']); assert.deepStrictEqual(await shot(x, 1, Buffer.alloc(0)), [200, 'bad\tnot a jpeg']);
  assert.deepStrictEqual(await shot(x, 1, a), [200, 'ok\t1']); assert.strictEqual((await list(x))[0].shot, 5000);
  let g = await get(1); assert.ok(g.status === 200 && g.headers.get('content-type') === 'image/jpeg' && g.headers.get('x-content-type-options') === 'nosniff'); assert.ok(Buffer.from(await g.arrayBuffer()).equals(a));
  assert.deepStrictEqual(await shot(x, 1, jpg(4000, 9)), [200, 'ok\t1']); assert.strictEqual(fs.statSync(path.join(x.dir, 'bugs', '1.jpg')).size, 5000, '다시 온 것은 안 바꿔요');
  assert.strictEqual((await get('9')).status, 404); assert.strictEqual((await fetch(x.url + '/api/shots')).status, 404); assert.strictEqual((await fetch(x.url + '/api/shots/..%2f1')).status, 404);
  // 형이 적어 보낸 글에는 사진을 안 받아요. 모르는 kind는 적은 글로
  assert.deepStrictEqual(await send(x, 'report', say(2)), [200, 'ok\t2']); assert.deepStrictEqual(await shot(x, 2, a), [200, 'bad\tno report']);
  assert.deepStrictEqual(await send(x, 'report', say(3, 'zzz')), [200, 'ok\t3']); assert.strictEqual((await list(x))[0].kind, undefined);
  assert.deepStrictEqual(await send(x, 'report', say(4, 'death', ['shot=minimized'])), [200, 'ok\t4']); assert.strictEqual((await list(x))[0].noshot, 'minimized');
  const ev = (await (await fetch(x.url + '/api/all')).json()).events; assert.ok(ev.some((e) => /막힘 사진 1번: 6분째/.test(e.text)) && ev.some((e) => /버그 리포트 2번/.test(e.text)));
  const y = await (await fetch(x.url + '/api/bugs/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"nos":[1]}' })).json(); assert.strictEqual(y.removed, 1); assert.ok(!fs.existsSync(path.join(x.dir, 'bugs', '1.jpg'))); assert.strictEqual((await get(1)).status, 404);
});

test('스스로 보낸 것은 따로 세요: 60개까지, 형이 적은 글은 안 밀리고, 껐다 켜도 남아요. 받을 줄 아는지는 물어본 AIO에게만', async () => {
  let x = await start(); assert.deepStrictEqual(await send(x, 'report', say(1)), [200, 'ok\t1']);
  for (let n = 2; n <= 41; n++) assert.deepStrictEqual(await send(x, 'report', say(n, 'stuck')), [200, 'ok\t' + n]); assert.deepStrictEqual(await send(x, 'report', say(42, 'stuck')), [200, 'busy\ttoo many']);
  assert.deepStrictEqual(await send(x, 'report', say(43)), [200, 'ok\t42'], '스스로 보낸 것이 많아도 형의 글은 받아요');
  assert.deepStrictEqual(await shot(x, 2, jpg()), [200, 'ok\t2']); const w = async (b) => JSON.parse((await send(x, 'worker', JSON.stringify({ profile_id: 901, v: '0.8.0', by: 'hyeong AIO', stage: 'field', char: 'Aa', level: 14, map: 10001021, ...b }), 'L', 'application/json'))[1]);
  assert.strictEqual((await w({})).shot, undefined); assert.strictEqual((await w({ sh: 1 })).shot, true);
  x.srv.kill(); await new Promise((d) => x.srv.once('exit', d)); const f = path.join(x.dir, 'bugs', 'index.json'), J = JSON.parse(fs.readFileSync(f, 'utf8')), old = new Date(Date.now() - 3600e3).toISOString(); J.rows.forEach((r) => { r.at = old; }); fs.writeFileSync(f, JSON.stringify(J));
  x = await start(x.dir); assert.deepStrictEqual(await shot(x, 3, jpg()), [200, 'bad\tno report'], '한참 지난 글의 사진은 안 받아요');
  assert.strictEqual((await fetch(x.url + '/api/shots/2')).status, 200); for (let n = 100; n < 121; n++) assert.strictEqual((await send(x, 'report', say(n, 'death')))[0], 200);
  const L = await list(x); assert.strictEqual(L.filter((r) => r.kind).length, 60); assert.deepStrictEqual(L.filter((r) => !r.kind).map((r) => r.no), [42, 1]); assert.ok(!L.some((r) => r.no === 2) && !fs.existsSync(path.join(x.dir, 'bugs', '2.jpg')), '밀려난 글은 사진도 지워요');
});

test('로그인이 있어야 하면 사진도 로그인한 사람만', async () => {
  const x = await start(undefined, { OPEN_ACCESS: '', API_TOKEN: 'T' }); await send(x, 'report', say(1, 'error')); assert.deepStrictEqual(await shot(x, 1, jpg()), [200, 'ok\t1']);
  assert.strictEqual((await fetch(x.url + '/api/shots/1')).status, 401); assert.strictEqual((await fetch(x.url + '/api/shots/1', { headers: { Authorization: 'Bearer T' } })).status, 200);
});
