// 밴 · 격리된 계정과 프록시를 영구 삭제 (형 2026-12-26: 계정 · 프록시 · 밴된 것들 다. 범위 = 밴 · 격리된 것만). 서버가 켜질 때 파일을 읽기 전에 딱 한 번 (_wiped-2026-12-26).
// 지우는 것: OUT CAR, 격리 중이거나 OUT CAR가 쓰던 COMPONENTS(지금 다른 CAR가 앉은 TRACK의 것은 남김), 그 고장 기록 · 최근 일 · 로그인 창, 그리고 날짜별 사본(backups) 안의 같은 것.
// 남기는 것: 다른 CAR · COMPONENTS · TRACK · PC · 설정 · 통계 · 행동 기록. Violet 프로필 번호는 되돌릴 수 없는 표시(HMAC)만 dead.json에: '가져오기'로 다시 들어오지 않게.
// 로그에는 개수만 남겨요
const fs = require('fs'), path = require('path'), crypto = require('crypto');
module.exports = (dir, now = Date.now()) => {
  const done = path.join(dir, '_wiped-2026-12-26'), read = (d, f) => { try { return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch { return null; } };
  const write = (d, f, v) => { const p = path.join(d, f); fs.writeFileSync(p + '.tmp', JSON.stringify(v)); fs.renameSync(p + '.tmp', p); };
  const got = read(dir, 'dead.json'), D = { salt: (got && got.salt) || crypto.randomBytes(24).toString('hex'), marks: (got && got.marks) || [] }, marks = new Set(D.marks);
  const mark = (n) => crypto.createHmac('sha256', D.salt).update(String(n)).digest('hex'), api = { has: (id) => marks.size > 0 && marks.has(mark(id)) };
  let schema = ''; try { schema = fs.readFileSync(path.join(dir, '_schema'), 'utf8').trim(); } catch { /* 새 서버 */ }
  if (schema !== '3' || fs.existsSync(done) || !fs.existsSync(path.join(dir, 'cars.json'))) return api;      // 예전 모양의 데이터는 서버가 따로 옮겨 둬요
  const B = new Set(), P = new Set(), ms = (v) => (v ? new Date(v).getTime() : 0), list = (d, f) => { const v = read(d, f); return Array.isArray(v) ? v : []; };
  // 누구를 지울지는 지금 데이터로만 정해요
  const cars = list(dir, 'cars.json'), tracks = list(dir, 'tracks.json'), out = cars.filter((c) => c.state === 'OUT');
  for (const c of out) { B.add(c.name); if (c.violet_id != null) marks.add(mark(c.violet_id)); if (c.rc && c.rc.comp) P.add(c.rc.comp); }
  for (const f of list(dir, 'faults.json')) if (f.out && f.component && B.has(f.out)) P.add(f.component);
  for (const p of list(dir, 'components.json')) if (ms(p.quarantine_until) > now) P.add(p.name);
  for (const t of tracks) if (t.component && (t.cars || []).some((c) => c && !B.has(c))) P.delete(t.component);
  D.marks = [...marks]; write(dir, 'dead.json', D);
  const tag = [...out.flatMap((c) => [c.name, c.home && c.letter ? c.home + '-' + c.letter : null]), ...P].filter((x) => x && x.length > 2);
  const n = { 계정: B.size, 프록시: 0, 고장기록: 0, 최근일: 0, 사본: 0 };
  const clean = (d, live) => {
    const keep = (f, ok, key) => { const v = read(d, f); if (!Array.isArray(v)) return; const left = v.filter(ok); if (live && key) n[key] = v.length - left.length; if (left.length !== v.length) write(d, f, left); };
    keep('components.json', (p) => !P.has(p.name), '프록시');
    keep('events.json', (e) => e.kind !== 'fault' && !tag.some((x) => String(e.text || '').includes(x)), '최근일');
    { const v = read(d, 'tracks.json'); if (Array.isArray(v)) { for (const t of v) { t.cars = (t.cars || []).map((c) => (B.has(c) ? '' : c)); t.waits = (t.waits || []).filter((c) => !B.has(c)); if (P.has(t.component)) t.component = ''; } write(d, 'tracks.json', v); } }
    { const v = read(d, 'settings.json'); if (v && Array.isArray(v.boxes)) { v.boxes = v.boxes.filter((b) => !B.has(b.car)); write(d, 'settings.json', v); } }
    keep('faults.json', (f) => !B.has(f.out) && !P.has(f.component), '고장기록');
    keep('cars.json', (c) => !B.has(c.name));
  };
  const root = path.join(dir, 'backups'); let days = []; try { days = fs.readdirSync(root); } catch { /* 사본 없음 */ }
  for (const x of days) { clean(path.join(root, x), false); n.사본++; }
  if (B.size || P.size) clean(dir, true);      // 맨 나중에: 끊겨도 다시 할 수 있게
  try { n.옛폴더 = fs.readdirSync(dir).filter((f) => f.startsWith('legacy-v')).length; } catch { /* 없음 */ }
  fs.writeFileSync(done, new Date(now).toISOString());
  console.log('wiped (banned only): ' + JSON.stringify(n));
  return api;
};
