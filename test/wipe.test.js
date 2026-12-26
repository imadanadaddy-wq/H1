// 사냥 통계 · 행동 기록만 남기고 비우기 (형 2026-12-26)
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');
test('통계와 로그만 남기고 다 비운 뒤 새 홈페이지처럼 켜져요. 한 번만', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vcwreset-')), p = (f) => path.join(dir, f), put = (f, v) => { fs.mkdirSync(path.dirname(p(f)), { recursive: true }); fs.writeFileSync(p(f), typeof v === 'string' ? v : JSON.stringify(v)); }, get = (f) => fs.readFileSync(p(f), 'utf8');
  const S = require('../stats.js').make(), day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), log = JSON.stringify({ k: 'lv', lv: 9, car: 'P2', at: new Date().toISOString() }) + '\n', salt = 'ab';
  S.add({ k: 's', lv: 9, m: 1, ep: 1, exp: 5, meso: 7, eg: 5, mg: 7, at: Date.now() - 60e3 }, 'P2', 'P2'); const before = JSON.parse(JSON.stringify(S.S));
  put('_schema', '3'); put('_wiped-2026-12-26', 'x'); put('stats.json', S.S); put('logs/' + day + '.jsonl', log); put('dead.json', { salt, marks: [crypto.createHmac('sha256', salt).update('101').digest('hex')] });
  put('cars.json', [{ name: 'P2', state: 'WAIT', secret: 'pw2' }]); put('components.json', [{ name: '9.9.9.1:1', c: 'u', d: 'pw3' }]); put('tracks.json', [{ name: 'T1', pc: 1, cars: ['P2', '', '', ''], component: '9.9.9.1:1', waits: [] }]);
  put('pcs.json', [{ name: '1', no: 1 }]); put('faults.json', [{ out: null }]); put('events.json', [{ kind: 'x', text: 'y' }]); put('settings.json', { qwords: ['old'] }); put('backups/2026-12-25/cars.json', [{ name: 'P2', secret: 'pw2' }]); put('legacy-v2-x/cars.json', [{ secret: 'pw2' }]);
  const up = async () => { const port = await new Promise((ok) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => ok(n)); }); });
    const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, OPEN_ACCESS: '1' }, stdio: 'ignore' }), base = 'http://127.0.0.1:' + port;
    for (let i = 0; i < 100; i++) { try { await fetch(base + '/health'); return { srv, base }; } catch { await new Promise((r) => setTimeout(r, 50)); } } throw new Error('서버가 안 떠요'); };
  let s = await up();
  try {
    const v = await (await fetch(s.base + '/api/all')).json(); for (const k of ['cars', 'components', 'tracks', 'pcs', 'faults']) assert.deepStrictEqual(v[k], [], k); assert.deepStrictEqual(v.qwords, []);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [fs.readFileSync(path.join(d, e.name), 'utf8')])); assert.ok(!/pw2|pw3|9\.9\.9\.1/.test(walk(dir).join('\n')));
    assert.ok(!fs.existsSync(p('legacy-v2-x')) && !fs.existsSync(p('_wiped-2026-12-26')) && !fs.existsSync(p('backups/2026-12-25')));
    assert.strictEqual(get('logs/' + day + '.jsonl'), log); assert.deepStrictEqual(JSON.parse(get('stats.json')).days, before.days); assert.ok(require('../wipe.js')(dir).has(101));
    const add = await fetch(s.base + '/api/pcs/upsert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows: [{ name: '4', no: 4 }] }) }); assert.strictEqual(add.status, 200);
    s.srv.kill(); await new Promise((r) => s.srv.on('exit', r)); s = await up(); assert.strictEqual((await (await fetch(s.base + '/api/all')).json()).pcs.length, 1);      // 다시 켜도 새로 넣은 것은 그대로
  } finally { s.srv.kill(); }
});
