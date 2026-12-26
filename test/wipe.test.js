// 밴 · 격리된 계정과 프록시만 영구 삭제 (형 2026-12-26)
const { test } = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const wipe = require('../wipe.js');
test('OUT CAR와 그 프록시 · 기록만 지우고(사본까지), 멀쩡한 것은 그대로. 한 번만', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vcwwipe-')), now = Date.now(), at = (t) => new Date(now + t).toISOString(), DAY = 864e5, back = path.join(dir, 'backups', '2026-12-25');
  fs.mkdirSync(back, { recursive: true });
  const comp = (name, q) => ({ name, a: name.split(':')[0], b: '1', c: 'user-' + name, d: 'pass', quarantine_until: q ? at(q) : null });
  const good = [{ name: 'P2', secret: 'okpw', state: 'RUN', violet_id: 2 }, { name: 'P3', secret: '', state: 'WAIT', violet_id: 3 }];
  const files = { 'cars.json': [{ name: 'P101', secret: 'badpw', state: 'OUT', violet_id: 101, home: 'T1', letter: 'A' }, ...good],
    'components.json': [comp('9.9.9.1:1', -DAY), comp('9.9.9.2:1', DAY), comp('9.9.9.3:1', DAY), comp('9.9.9.4:1', -DAY), comp('9.9.9.5:1')],
    'tracks.json': [{ name: 'T1', pc: 1, cars: ['P2', '', '', ''], component: '9.9.9.3:1', waits: ['P101', 'P3'] }],
    'faults.json': [{ out: 'P101', component: '9.9.9.1:1', why: '밴' }, { out: null, component: '9.9.9.2:1' }, { out: null, component: '9.9.9.4:1' }],
    'events.json': [{ kind: 'fault', text: 'x' }, { kind: 'launch', text: 'P101 켜기' }, { kind: 'launch', text: 'P2 켜기' }],
    'settings.json': { start: 1, boxes: [{ car: 'P101', text: 'blocked' }, { car: 'P2', text: 'hi' }] }, 'pcs.json': [{ name: '1', no: 1 }] };
  for (const [f, v] of Object.entries(files)) for (const d of [dir, back]) fs.writeFileSync(path.join(d, f), JSON.stringify(v));
  fs.writeFileSync(path.join(back, 'cars.json'), JSON.stringify([{ name: 'P101', secret: 'badpw', state: 'RUN' }, ...good]));      // 밴되기 전 사본
  fs.writeFileSync(path.join(dir, '_schema'), '3');
  const api = wipe(dir, now), get = (d, f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
  for (const d of [dir, back]) {
    const raw = Object.keys(files).map((f) => fs.readFileSync(path.join(d, f), 'utf8')).join('\n');
    for (const x of ['P101', 'badpw', '9.9.9.1', '9.9.9.2']) assert.ok(!raw.includes(x), x + ' 남음: ' + d);
    assert.deepStrictEqual(get(d, 'cars.json'), good); assert.deepStrictEqual(get(d, 'components.json').map((p) => p.name), ['9.9.9.3:1', '9.9.9.4:1', '9.9.9.5:1']);
    assert.deepStrictEqual(get(d, 'tracks.json'), [{ name: 'T1', pc: 1, cars: ['P2', '', '', ''], component: '9.9.9.3:1', waits: ['P3'] }]);
    assert.deepStrictEqual([get(d, 'faults.json').length, get(d, 'events.json').length, get(d, 'settings.json').boxes.length, get(d, 'pcs.json').length], [1, 1, 1, 1]);
  }
  assert.ok(api.has(101)); assert.ok(!api.has(2));
  fs.writeFileSync(path.join(dir, 'cars.json'), JSON.stringify([{ name: 'P7', state: 'OUT' }])); assert.ok(wipe(dir, now).has(101)); assert.strictEqual(get(dir, 'cars.json').length, 1);
});
