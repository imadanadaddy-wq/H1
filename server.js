// VCW 서버: 화면(public/)과 JSON API. 데이터는 DATA_DIR(Railway 볼륨)의 JSON 파일 하나하나.
// 2026-12-16 개편 (형): 허브(HERV DASH) 없이 VCW 하나. PC · TRACK · CAR 상태(NEW ~ KEEP GOING) · 새 고장 규칙.
// 허브 시절 서버는 archive/hub-era-2026-12-16/ 에 그대로 있어요.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const AdmZip = require('adm-zip');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const API_TOKEN = process.env.API_TOKEN || '';
const PUBLIC_DIR = path.join(__dirname, 'public');
const S = require('./public/schedule.js');   // 스케줄 규칙 (화면과 같은 파일)
const SCHEMA = '3';
const MAX_BODY = 10 * 1024 * 1024;
const DAY = 24 * 3600 * 1000;
const QUAR_MS = 7 * DAY;                      // 고장 난 COMPONENTS는 7일 격리
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.zip': 'application/zip', '.exe': 'application/vnd.microsoft.portable-executable' };

/* ---------- 저장 ---------- */
const COLLECTIONS = ['pcs', 'cars', 'components', 'tracks', 'faults'];
const db = {};
let settings = { start: 0 };
const file = (c) => path.join(DATA_DIR, c + '.json');
function save(c) { const tmp = file(c) + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db[c])); fs.renameSync(tmp, file(c)); }
function saveSettings() { const f = path.join(DATA_DIR, 'settings.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(settings)); fs.renameSync(f + '.tmp', f); }
function init() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const marker = path.join(DATA_DIR, '_schema');
  const was = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : '';
  if (was !== SCHEMA) {
    // 형 (2026-12-16): 전부 새로 시작. 예전 저장 파일은 지우지 않고 legacy 폴더로 옮겨요 (되살리기: archive/hub-era-2026-12-16/README.md)
    const old = fs.readdirSync(DATA_DIR).filter((f) => f === '_schema' || /\.json$/.test(f));
    if (old.length) {
      const dir = path.join(DATA_DIR, 'legacy-v' + (was || '0') + '-' + new Date().toISOString().replace(/[:.]/g, '-'));
      fs.mkdirSync(dir, { recursive: true });
      old.forEach((f) => fs.renameSync(path.join(DATA_DIR, f), path.join(dir, f)));
      console.log('old data (' + old.length + ' files) moved to ' + dir);
    }
    COLLECTIONS.forEach((c) => { db[c] = []; save(c); });
    saveSettings();
    fs.writeFileSync(marker, SCHEMA);
  } else {
    for (const c of COLLECTIONS) { try { db[c] = JSON.parse(fs.readFileSync(file(c), 'utf8')); } catch { db[c] = []; } }
    try { settings = { ...settings, ...JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'settings.json'), 'utf8')) }; } catch { /* 기본값 */ }
  }
  S.setTerms(settings);
}

/* ---------- 값 검사 ---------- */
class Bad extends Error { constructor(msg, code) { super(msg); this.code = code || 400; } }
const str = (v, max = 80) => (v == null ? '' : String(v)).trim().slice(0, max);
const int = (v, lo, hi, def) => {
  if (v === '' || v == null) return def;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) throw new Bad('숫자가 아닌 값: ' + v);
  return Math.max(lo, Math.min(hi, n));
};
const iso = (t) => new Date(t).toISOString();
const ms = (v) => (v ? new Date(v).getTime() : 0);
const names = (v) => (Array.isArray(v) ? v : [v]).map((x) => str(x, 200)).filter(Boolean);
const find = (c, name) => db[c].find((r) => r.name === name);
const need = (c, name, what) => { const r = find(c, name); if (!r) throw new Bad('없는 ' + what + ': ' + name, 404); return r; };

/* ---------- 관계 ---------- */
const seatOf = (car) => { for (const t of db.tracks) { const i = t.cars.indexOf(car); if (i >= 0) return { track: t, seat: i }; } return null; };
const trackOfComp = (comp) => db.tracks.find((t) => t.component === comp) || null;
const quarantined = (p, now = Date.now()) => ms(p.quarantine_until) > now;
const canRun = (c) => !!c && S.RUNNING.includes(c.state) && !c.stopped_at;
const code = (t) => (t.pc ? t.pc + '-' + t.slot : t.name);
// 출격할 NEW: 쉬고 있는 NEW (어느 TRACK에도 없고 허가 대기도 아닌 것), 먼저 넣은 순서
function freeNew(skip = new Set()) {
  return db.cars.filter((c) => c.state === 'NEW' && !c.stopped_at && !skip.has(c.name) && !seatOf(c.name))
    .sort((a, b) => ms(a.made_at) - ms(b.made_at) || a.name.localeCompare(b.name));
}
// 대체 COMPONENTS: 어느 TRACK에도 없고 격리 중이 아닌 것. 한 번 고장 난 것(B-월.일)은 맨 뒤 (형 2026-12-16)
function freeComponents(now = Date.now()) {
  return db.components.filter((p) => !trackOfComp(p.name) && !quarantined(p, now))
    .sort((a, b) => (a.b_mark ? 1 : 0) - (b.b_mark ? 1 : 0) || ms(a.made_at) - ms(b.made_at) || a.name.localeCompare(b.name));
}
const bMark = (t) => { const d = new Date(t); return 'B-' + (d.getUTCMonth() + 1) + '.' + d.getUTCDate(); };   // 형: B-12.16 (연도 없음)
function nextSlot(pc) { const used = new Set(db.tracks.filter((t) => t.pc === pc).map((t) => t.slot)); let n = 1; while (used.has(n)) n++; return n; }
function nextTrackName() { let n = 1; const used = new Set(db.tracks.map((t) => t.name)); while (used.has('T' + n)) n++; return 'T' + n; }

/* ---------- PC ---------- */
// PC 번호는 형이 직접 붙여요 (TRACK 여러 개를 켜는 단위). 이름 = 번호
function upsertPcs(rows) {
  if (!Array.isArray(rows)) throw new Bad('rows는 배열이어야 해요');
  const out = [];
  for (const r of rows) {
    const no = int(r && r.no, 1, 9999, null); if (!no) throw new Bad('PC 번호가 필요해요 (1~9999)');
    const from = r._from != null ? int(r._from, 1, 9999, null) : null;
    if (from && from !== no) {   // 번호 바꾸기: 그 PC의 TRACK도 따라가요
      const old = need('pcs', String(from), 'PC');
      if (find('pcs', String(no))) throw new Bad('PC ' + no + '번은 이미 있어요');
      old.no = no; old.name = String(no);
      db.tracks.filter((t) => t.pc === from).forEach((t) => { t.pc = no; });
    }
    const prev = find('pcs', String(no));
    const row = { name: String(no), no, memo: str(r.memo !== undefined ? r.memo : prev ? prev.memo : '', 60) };
    if (prev) Object.assign(prev, row); else db.pcs.push(row);
    out.push(row.name);
  }
  db.pcs.sort((a, b) => a.no - b.no);
  save('pcs'); save('tracks');
  return { ok: true, count: out.length };
}

/* ---------- CAR ---------- */
// 붙여넣기 줄 A:B(:...) 에서 A = 이름, B = 비밀값. 상태는 NEW로 시작해요
function upsertCars(rows) {
  if (!Array.isArray(rows)) throw new Bad('rows는 배열이어야 해요');
  let added = 0, changed = 0;
  for (const raw of rows) {
    let r = raw || {};
    if (r.line != null) { const p = String(r.line).trim().split(':'); r = { name: p[0], secret: p[1] || '' }; }
    const name = str(r.name, 200); if (!name) throw new Bad('CAR 이름이 비어 있어요');
    const prev = find('cars', name);
    if (prev) { if (r.secret != null && str(r.secret, 200)) { prev.secret = str(r.secret, 200); changed++; } continue; }
    db.cars.push({ name, secret: str(r.secret, 200), state: 'NEW', level: 0, made_at: iso(Date.now()) });
    added++;
  }
  save('cars');
  return { ok: true, added, changed };
}
// 형 (2026-12-16): 처음 단계에서 NEW가 15를 찍으면 → 그 TRACK에서 먼저 찍은 4개는 WAIT, 그 뒤는 SPARE.
// 시각을 남기고(72시간), 그 자리는 쉬고 있는 NEW가 영구히 이어받아요 (남은 시간을 그대로 달림).
function reachLevel(name, level, now = Date.now()) {
  const c = need('cars', name, 'CAR');
  c.level = int(level, 0, 300, c.level || 0);
  const out = { ok: true, name, level: c.level, state: c.state };
  if (c.state === 'NEW' && c.level >= 15) {
    const s = seatOf(name);
    c.at15 = iso(now);
    if (s && s.track.waits.length < 4) { c.state = 'WAIT'; c.wait_track = s.track.name; s.track.waits.push(name); }
    else c.state = 'SPARE';
    if (s) {
      const next = freeNew(new Set([name]))[0];
      s.track.cars[s.seat] = next ? next.name : '';
      out.replaced_by = next ? next.name : null;
      out.track = code(s.track);
    }
    out.state = c.state;
    save('tracks');
  }
  save('cars');
  return out;
}
// 손으로 상태 바꾸기 (FINISH · R.FINISH · KEEP GOING 등, 퀘스트는 아직 미처리라 형이 직접). 달리지 않는 상태가 되면 그 자리는 비워요
function setState(list, state) {
  if (!S.STATES.includes(state)) throw new Bad('모르는 상태: ' + state);
  const now = Date.now();
  for (const n of names(list)) {
    const c = need('cars', n, 'CAR');
    c.state = state;
    if ((state === 'WAIT' || state === 'SPARE') && !c.at15) c.at15 = iso(now);
    if (state === 'OUT') c.out_at = iso(now);
    if (state !== 'HOLD') delete c.hold_until;
    const s = seatOf(n);
    if (s && !S.RUNNING.includes(state)) s.track.cars[s.seat] = '';
  }
  save('cars'); save('tracks');
  return { ok: true };
}
// RUN 해제 확인 결과: RUN, 또는 HOLD + 파란 창의 남은 시간 ("167:48:04")
function parseLeft(v) {
  const m = /^\s*(\d{1,4}):(\d{1,2})(?::(\d{1,2}))?\s*$/.exec(String(v || ''));
  if (!m) throw new Bad('남은 시간은 시:분:초 (예: 167:48:04)');
  return ((+m[1] * 60 + +m[2]) * 60 + +(m[3] || 0)) * 1000;
}
function checkResult(name, result, left, now = Date.now()) {
  const c = need('cars', name, 'CAR');
  if (result === 'RUN') { c.state = 'RUN'; delete c.hold_until; }
  else if (result === 'HOLD') { c.state = 'HOLD'; c.hold_until = iso(now + parseLeft(left)); }
  else throw new Bad('결과는 RUN 또는 HOLD');
  c.checked_at = iso(now);
  save('cars');
  return { ok: true, state: c.state, hold_until: c.hold_until || null };
}
// 고장 뒤 허가 대기였던 CAR를 다시 쓸 수 있게 (관리자 허가)
function permit(list) {
  let n = 0;
  for (const name of names(list)) { const c = need('cars', name, 'CAR'); if (c.stopped_at) { delete c.stopped_at; delete c.stopped_why; n++; } }
  save('cars');
  return { ok: true, permitted: n };
}

/* ---------- COMPONENTS ---------- */
// 붙여넣기 줄 A:B:C:D (주소:포트:아이디:비번) 또는 A:B (Violet에 이미 있는 주소). 이름 = A:B
function upsertComponents(rows) {
  if (!Array.isArray(rows)) throw new Bad('rows는 배열이어야 해요');
  let added = 0, changed = 0;
  for (const raw of rows) {
    let r = raw || {};
    if (r.line != null) { const p = String(r.line).trim().split(':'); r = { a: p[0], b: p[1], c: p[2], d: p.slice(3).join(':') }; }
    const a = str(r.a, 200), b = str(r.b, 20), c = str(r.c, 200), d = str(r.d, 200);
    const key = r.name ? str(r.name, 220) : a + ':' + b;
    const prev = find('components', key);
    if (prev) {   // 고치기: 등급 · 상태 · 격리 풀기(형이 손으로) · 아이디/비번
      if (c && d) { prev.c = c; prev.d = d; }
      if (r.grade !== undefined) prev.grade = str(r.grade, 10).toUpperCase();
      if (r.condition !== undefined) prev.condition = int(r.condition, 0, 100, 100);
      if (r.quarantine_until !== undefined) prev.quarantine_until = r.quarantine_until ? iso(r.quarantine_until) : null;
      if (r.b_mark !== undefined) prev.b_mark = str(r.b_mark, 12);
      changed++; continue;
    }
    if (!a || !b || (!c && d) || (c && !d)) throw new Bad('COMPONENTS는 A:B:C:D 네 칸(또는 A:B 두 칸)이 필요해요');
    db.components.push({ name: a + ':' + b, a, b, c, d, grade: str(r.grade, 10).toUpperCase(), condition: int(r.condition, 0, 100, 100),
      quarantine_until: null, b_mark: '', made_at: iso(Date.now()) });
    added++;
  }
  save('components');
  return { ok: true, added, changed };
}

/* ---------- TRACK ---------- */
// PC에 TRACK을 n개 만들어요: 하나마다 쉬고 있는 NEW 4개 + 대체 COMPONENTS 1개 (깨끗한 것 먼저, B 표시는 맨 뒤)
function buildTracks(pcNo, count) {
  const pc = int(pcNo, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  need('pcs', String(pc), 'PC');
  const n = int(count, 1, 200, 1), made = [];
  let short = null;
  for (let k = 0; k < n; k++) {
    const comp = freeComponents()[0];
    if (!comp) { short = '쉬는 COMPONENTS가 없어요'; break; }
    const cars = freeNew().slice(0, 4).map((c) => c.name);
    if (!cars.length) { short = '쉬는 NEW CAR가 없어요'; break; }
    while (cars.length < 4) cars.push('');
    const t = { name: nextTrackName(), pc, slot: nextSlot(pc), cars, component: comp.name, waits: [], made_at: iso(Date.now()) };
    db.tracks.push(t); made.push(code(t));
  }
  save('tracks');
  return { ok: true, made, short };
}
// TRACK 고치기: PC 옮기기, COMPONENTS 바꾸기
function editTrack(r) {
  const t = need('tracks', str(r.name), 'TRACK');
  if (r.pc !== undefined) {
    const pc = r.pc === '' || r.pc == null ? null : int(r.pc, 1, 9999, null);
    if (pc) need('pcs', String(pc), 'PC');
    if (pc !== t.pc) { t.pc = pc; t.slot = pc ? nextSlot(pc) : null; }
  }
  if (r.component !== undefined) {
    const comp = str(r.component, 220);
    if (comp) {
      const p = need('components', comp, 'COMPONENTS');
      const other = trackOfComp(comp);
      if (other && other !== t) throw new Bad('COMPONENTS ' + comp + '는 이미 ' + code(other) + '에 있어요');
      if (quarantined(p) && t.component !== comp) throw new Bad('COMPONENTS ' + comp + '는 격리 중이에요');
    }
    t.component = comp;
  }
  save('tracks');
  return { ok: true, track: code(t) };
}
// 자리에 CAR 넣기 (형이 SPARE · RUN을 손으로 배정). car = '' 이면 비우기
function seat(trackName, seatNo, carName) {
  const t = need('tracks', str(trackName), 'TRACK');
  const i = typeof seatNo === 'string' && S.SEATS.includes(seatNo.toUpperCase()) ? S.SEATS.indexOf(seatNo.toUpperCase()) : int(seatNo, 0, 3, null);
  if (i == null) throw new Bad('자리는 A~D');
  const name = str(carName, 200);
  if (name) {
    const c = need('cars', name, 'CAR');
    if (c.state === 'OUT') throw new Bad(name + '는 영구 격리예요');
    if (c.stopped_at) throw new Bad(name + '는 허가 대기예요 (먼저 허가)');
    if (['WAIT', 'HOLD'].includes(c.state)) throw new Bad(name + '는 ' + c.state + '라 달릴 수 없어요');
    const s = seatOf(name);
    if (s && !(s.track === t && s.seat === i)) throw new Bad(name + '는 이미 ' + code(s.track) + '-' + S.SEATS[s.seat] + '에 있어요');
    if (c.state === 'SPARE') c.state = 'RUN';   // SPARE를 TRACK에 넣으면 RUN으로 달려요 (형 2026-12-16: WAIT가 RUN이 못 된 자리를 SPARE로)
  }
  t.cars[i] = name;
  save('tracks'); save('cars');
  return { ok: true, track: code(t), seat: S.SEATS[i], car: name || null };
}

/* ---------- 고장 ---------- */
// 형 (2026-12-16):
// - COMPONENTS는 7일 격리, 돌아오면 B-월.일 표시를 달고 대체 COMPONENTS 맨 뒤
// - 고장 난 순간 그 COMPONENTS로 달리던 CAR는 영구 격리 (OUT)
// - 같은 TRACK의 나머지 CAR는 관리자 허가가 날 때까지 멈춤 (심장을 같이 쓰면 함께 고장 날 수 있어서)
// - TRACK은 쉬지 않아요: 쉬고 있는 NEW와 새 COMPONENTS로 다시 짜서 새로 시작
function reportFault(body, now = Date.now()) {
  let t = body.track ? find('tracks', str(body.track)) || db.tracks.find((x) => code(x) === str(body.track)) : null;
  const compName = body.component ? str(body.component, 220) : t ? t.component : '';
  if (!t && compName) t = trackOfComp(compName);
  if (!t && !compName) throw new Bad('TRACK이나 COMPONENTS가 필요해요');
  const comp = compName ? find('components', compName) : null;
  const rec = { at: iso(now), track: t ? code(t) : null, component: compName || null, why: str(body.why, 120) || '고장', out: null, stopped: [], new_cars: [], new_component: null };
  if (comp) { comp.quarantine_until = iso(now + QUAR_MS); comp.b_mark = bMark(now); rec.b_mark = comp.b_mark; }
  if (t) {
    const sched = S.build([t], (n) => canRun(find('cars', n)), now);
    const named = body.car ? str(body.car, 200) : '';
    const runner = named && t.cars.includes(named) ? named : (S.current(sched, t.name, now) || {}).car || null;
    for (const n of t.cars.filter(Boolean)) {
      const c = find('cars', n); if (!c) continue;
      if (n === runner) { c.state = 'OUT'; c.out_at = iso(now); rec.out = n; }
      else { c.stopped_at = iso(now); c.stopped_why = '고장 ' + rec.track; rec.stopped.push(n); }
    }
    t.cars = ['', '', '', ''];
    t.waits = [];
    t.cars = freeNew().slice(0, 4).map((c) => c.name);
    while (t.cars.length < 4) t.cars.push('');
    rec.new_cars = t.cars.filter(Boolean);
    const next = freeComponents(now)[0];
    t.component = next ? next.name : '';
    rec.new_component = t.component || null;
    t.restarted_at = iso(now);
  }
  db.faults.unshift(rec);
  if (db.faults.length > 2000) db.faults.length = 2000;
  ['cars', 'components', 'tracks', 'faults'].forEach(save);
  return { ok: true, fault: rec };
}

/* ---------- 지우기 ---------- */
function remove(col, list) {
  const gone = new Set(names(list));
  for (const n of gone) {
    if (col === 'cars' && seatOf(n)) throw new Bad('CAR ' + n + '는 ' + code(seatOf(n).track) + '에 있어요. 먼저 자리를 비워 주세요', 409);
    if (col === 'components' && trackOfComp(n)) throw new Bad('COMPONENTS ' + n + '는 ' + code(trackOfComp(n)) + '에 있어요', 409);
    if (col === 'pcs' && db.tracks.some((t) => String(t.pc) === n)) throw new Bad('PC ' + n + '에 TRACK이 있어요. 먼저 옮기거나 지워 주세요', 409);
  }
  const before = db[col].length;
  db[col] = db[col].filter((r) => !gone.has(r.name) && !(col === 'tracks' && gone.has(code(r))));
  save(col);
  return { ok: true, removed: before - db[col].length };
}

/* ---------- 보기 ---------- */
function view() {
  const now = Date.now();
  const sched = S.build(db.tracks, (n) => canRun(find('cars', n)), now);
  return {
    now, terms: S.terms(),
    pcs: db.pcs,
    cars: db.cars.map(({ secret, ...c }) => ({ ...c, has_secret: !!secret })),           // 비밀값은 화면에 안 보내요
    components: db.components.map(({ c, d, ...p }) => ({ ...p, has_login: !!(c && d) })), // 프록시 아이디 · 비번도
    tracks: db.tracks.map((t) => ({ ...t, code: code(t) })),
    faults: db.faults.slice(0, 300),
    schedule: sched,
  };
}

/* ---------- http ---------- */
const SECURITY = { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
function send(res, code, body, type) {
  res.writeHead(code, { ...SECURITY, 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function sendGz(req, res, body) {
  const raw = Buffer.from(JSON.stringify(body));
  const gz = raw.length > 2048 && /gzip/i.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(gz ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}) });
  res.end(gz ? zlib.gzipSync(raw) : raw);
}
// 시험 기간: OPEN_ACCESS=1 이면 토큰 없이 읽기/쓰기. 변수를 지우면 다시 토큰 필요
const OPEN_ACCESS = process.env.OPEN_ACCESS === '1';
function same(got, want) {
  if (!want) return false;
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function authorized(req) {
  if (OPEN_ACCESS) return true;
  return same((req.headers.authorization || '').replace(/^Bearer\s+/i, ''), API_TOKEN);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Bad('요청이 너무 커요', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Bad('JSON 형식이 아니에요')); } });
    req.on('error', reject);
  });
}

// POST /api/<무엇>/<할 일>
const ACTIONS = {
  'pcs/upsert': (b) => upsertPcs(b.rows),
  'pcs/delete': (b) => remove('pcs', b.names),
  'cars/upsert': (b) => upsertCars(b.rows),
  'cars/delete': (b) => remove('cars', b.names),
  'cars/state': (b) => setState(b.names, str(b.state, 20)),
  'cars/level': (b) => reachLevel(str(b.name, 200), b.level),
  'cars/check': (b) => checkResult(str(b.name, 200), str(b.result, 10), b.left),
  'cars/permit': (b) => permit(b.names),
  'components/upsert': (b) => upsertComponents(b.rows),
  'components/delete': (b) => remove('components', b.names),
  'tracks/build': (b) => buildTracks(b.pc, b.count),
  'tracks/edit': (b) => editTrack(b),
  'tracks/seat': (b) => seat(b.track, b.seat, b.car),
  'tracks/delete': (b) => remove('tracks', b.names),
  'faults/report': (b) => reportFault(b),
  'terms/set': (b) => { S.setTerms(b); settings.start = S.terms().start; saveSettings(); return { ok: true, terms: S.terms() }; },
};

async function api(req, res, col, action) {
  if (!authorized(req)) { await new Promise((r) => setTimeout(r, 400)); return send(res, 401, { error: '로그인이 필요해요' }); }
  if (col === 'login' && req.method === 'POST') return send(res, 200, { ok: true });
  if (col === 'all' && req.method === 'GET') return sendGz(req, res, view());
  if (col === 'schedule' && req.method === 'GET') { const v = view(); return send(res, 200, { now: v.now, blocks: S.blocks(v.schedule, v.now) }); }
  if (col === 'terms' && req.method === 'GET') return send(res, 200, S.terms());
  const fn = ACTIONS[col + '/' + action];
  if (!fn) return send(res, 404, { error: 'unknown api' });
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  return send(res, 200, fn(await readJson(req)));
}

// 에이전트 받기 (허브 시절 그대로, 4단계에서 VCW용으로 바꿔요): 토큰 자리 __HUB_LUA_TOKEN__에 서버 변수 값을 끼워 보내요
const AGENT_BASE = path.join(__dirname, 'agent-dist', 'agent.base.zip');
function serveAgent(req, res) {
  const tok = process.env.HUB_LUA_TOKEN || '';
  if (!tok) return send(res, 503, { error: '서버에 토큰(HUB_LUA_TOKEN)이 없어요' });
  let buf;
  try {
    const zip = new AdmZip(AGENT_BASE);
    const entry = zip.getEntry('agent/dash_agent.pyw');
    if (!entry) return send(res, 500, { error: '에이전트 기본본이 없어요' });
    zip.updateFile(entry, Buffer.from(zip.readAsText(entry).split('__HUB_LUA_TOKEN__').join(tok), 'utf8'));
    buf = zip.toBuffer();
  } catch (e) { return fail(res, e); }
  res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="agent.zip"', 'Cache-Control': 'no-store' });
  res.end(buf);
}

const BUILD = process.env.RAILWAY_DEPLOYMENT_ID || process.env.RAILWAY_GIT_COMMIT_SHA || String(Date.now());
function serveStatic(req, res, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return send(res, 400, 'bad request', 'text/plain'); }
  if (rel === '/' || rel === '') rel = '/index.html';
  const f = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!f.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
  fs.readFile(f, (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    const head = { ...SECURITY, 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': path.extname(f) === '.html' ? 'no-store' : 'no-cache' };
    // public/dl/ = PC에 받을 파일: 열지 않고 바로 저장되게
    if (f.startsWith(path.join(PUBLIC_DIR, 'dl') + path.sep)) head['Content-Disposition'] = 'attachment; filename="' + path.basename(f).replace(/[^\w.-]/g, '_') + '"';
    res.writeHead(200, head);
    res.end(buf);
  });
}

// 이상한 주소나 요청 하나로 서버 전체가 꺼지지 않게: 오류는 그 요청에만 답하고 끝내요
function fail(res, e) {
  if (!(e instanceof Bad)) console.error('request failed:', e && e.stack || e);
  if (res.headersSent) { try { res.end(); } catch { /* 이미 닫힘 */ } return; }
  const status = e instanceof Bad && Number.isInteger(e.code) ? e.code : 500;
  try { send(res, status, { error: e instanceof Bad ? e.message : '서버 오류' }); } catch { /* 이미 닫힘 */ }
}

init();
http.createServer((req, res) => {
  try {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, 'bad request', 'text/plain'); }
    if (url.pathname === '/health') return send(res, 200, { ok: true, build: BUILD });
    if (url.pathname === '/api/agent') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
      return serveAgent(req, res);
    }
    const m = url.pathname.match(/^\/api\/([a-z]+)(?:\/([a-z]+))?$/);
    if (m) return api(req, res, m[1], m[2]).catch((e) => fail(res, e));
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
    return serveStatic(req, res, url.pathname);
  } catch (e) { return fail(res, e); }
}).listen(PORT, () => console.log(`VCW on :${PORT}, data in ${DATA_DIR}`));
