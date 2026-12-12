// LEAGUE(PC)마다 동시에 켤 수 있는 RACER는 15개: 한 LEAGUE의 교대 시작이 같은 5분 칸에 15개 넘게 몰리지 않아요
const { test } = require('node:test');
const assert = require('node:assert');
const S = require('../public/schedule.js');

test('한 LEAGUE에 ENTRY 30개가 같은 시각을 원해도 5분 칸마다 교대 시작은 15개까지', () => {
  const cars = [], ents = [];
  for (let e = 0; e < 60; e++) { const cs = ['a', 'b', 'c'].map((l) => 'c' + e + l); cs.forEach((n) => cars.push({ name: n })); ents.push({ name: 'E' + e, league: e < 30 ? '1' : '2', cars: cs }); }
  for (let d = 0; d < 5; d++) {
    const s = S.build(cars, ents, Date.UTC(2026, 11, 12 + d, 10)), m = new Map();
    s.filter((r) => r.car).forEach((r) => { const k = ents.find((e) => e.name === r.entry).league + '|' + (Math.round(r.start * 12) % 288); m.set(k, (m.get(k) || 0) + 1); });
    assert.ok(Math.max(...m.values()) <= S.STARTS.max, 'day ' + d + ': ' + Math.max(...m.values()));
    assert.strictEqual(s.length, 180);
    ents.forEach((e) => { const rows = s.filter((r) => r.entry === e.name); assert.ok(Math.abs(rows.reduce((a, r) => a + r.hours, 0) - 24) < 1e-6); });
  }
});
