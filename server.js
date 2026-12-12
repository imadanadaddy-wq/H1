// V1 League dashboard server: serves the static site and a JSON data API.
// Data lives in DATA_DIR (a Railway volume in production), one JSON file per collection.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const AdmZip = require('adm-zip');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const API_TOKEN = process.env.API_TOKEN || '';
const HUB_TOKEN = process.env.HUB_TOKEN || '';   // 허브(HERV DASH) 전용: /api/all · /api/schedule 읽기와 /api/feed 보내기만
const HUB_LUA_TOKEN = process.env.HUB_LUA_TOKEN || '';   // 허브의 PROXYCHECK_TOKEN (워커·타워·에이전트가 허브에 넣는 값). 프로필 사진 세 번 → 복사용, V1 로그인 토큰을 가진 사람에게만 줌
const PUBLIC_DIR = path.join(__dirname, 'public');
const V1Schedule = require('./public/schedule.js'); // PART 운영탭과 같은 스케줄 계산 (화면과 같은 파일)
const SCHEMA = '2';
const MAX_BODY = 10 * 1024 * 1024;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.zip': 'application/zip', '.exe': 'application/vnd.microsoft.portable-executable' };

/* ---------- storage ---------- */
const COLLECTIONS = ['leagues', 'cars', 'components', 'entries', 'repairs'];
const EDITABLE = ['leagues', 'cars', 'components', 'entries']; // repairs는 고장 신호로만 생겨요 (repairFault)
const REUSE_MS = 7 * 24 * 3600 * 1000; // 고장 처리된 COMPONENTS · 멈춘 SPARE CAR는 7일 뒤 다시 쓸 수 있어요
const db = {};
function file(c) { return path.join(DATA_DIR, c + '.json'); }
function init() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const marker = path.join(DATA_DIR, '_schema');
  const fresh = !fs.existsSync(marker) || fs.readFileSync(marker, 'utf8').trim() !== SCHEMA;
  for (const c of COLLECTIONS) {
    if (fresh || !fs.existsSync(file(c))) db[c] = [];
    else { try { db[c] = JSON.parse(fs.readFileSync(file(c), 'utf8')); } catch { db[c] = []; } }
  }
  // 예전 이름 리그 → 번호 리그로 옮기기
  let next = Math.max(0, ...db.leagues.filter((l) => l.no).map((l) => l.no)) + 1;
  const ren = new Map();
  db.leagues = db.leagues.map((l) => {
    if (l.no) return l;
    const n = /^\d+$/.test(l.name) ? Number(l.name) : next++;
    ren.set(l.name, String(n));
    return { name: String(n), no: n, brand: /^\d+$/.test(l.name) ? '' : l.name };
  });
  if (ren.size) db.entries.forEach((e) => { if (ren.has(e.league)) e.league = ren.get(e.league); });
  // 예전 칸 이름 → 임무 (missions_done)
  let renamed = false;
  db.cars.forEach((c) => { if ('quests_done' in c) { if (c.missions_done == null) c.missions_done = c.quests_done; delete c.quests_done; renamed = true; } });   // 한 번만 옮기는 줄
  // 임무를 기량마다 세기 전에 FINAL DAY였던 CAR(세 기량 20 + 임무 2개)는 그대로 FINAL DAY로 남겨요 (한 번만)
  db.cars.forEach((c) => { if ('perf_missions' in c) return; const fin = c.perf >= 20 && c.speed >= 20 && c.safety >= 20 && c.missions_done >= 2;
    Object.assign(c, { perf_missions: fin ? 2 : 0, speed_missions: fin ? 2 : 0, safety_missions: fin ? 2 : 0 }); if (fin) c.missions_done = Math.max(c.missions_done, 6); renamed = true; });
  if (renamed && !fresh) save('cars');
  assignSlots();
  if (fresh) {
    for (const old of ['schedule.json']) { try { fs.unlinkSync(path.join(DATA_DIR, old)); } catch {} }
    COLLECTIONS.forEach(save);
    fs.writeFileSync(marker, SCHEMA);
  }
}
function save(c) {
  const tmp = file(c) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db[c]));
  fs.renameSync(tmp, file(c));
}

/* ---------- validation ---------- */
class Bad extends Error { constructor(msg, code) { super(msg); this.code = code || 400; } }
const str = (v, max = 80) => (v == null ? '' : String(v)).trim().slice(0, max);
const int = (v, lo, hi, def) => {
  if (v === '' || v == null) return def;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) throw new Bad('숫자가 아닌 값: ' + v);
  return Math.max(lo, Math.min(hi, n));
};
const iso = (v) => {
  if (v === '' || v == null) return null;
  const d = new Date(v);
  if (isNaN(d)) throw new Bad('날짜 형식이 아님: ' + v);
  return d.toISOString();
};
const byName = (c) => new Map(db[c].map((r) => [r.name, r]));

function cleanLeague(r, prev) {
  // 리그는 번호로 관리. 브랜드 이름은 선택
  const get = (k) => (r[k] !== undefined ? r[k] : prev ? prev[k] : undefined);
  const no = int(get('no') !== undefined ? get('no') : r.name, 1, 9999, null);
  if (!no) throw new Bad('리그 번호가 필요해요');
  return { name: String(no), no, brand: str(get('brand'), 40) };
}
const trait = (v) => str(v, 20) || null;
function cleanCar(r, prev) {
  // 붙여넣기 줄 A:B:C:D:E:F 에서 A:B만 저장 (A = 이름, B = 비밀값)
  if (r.line != null) { const p = String(r.line).trim().split(':'); r = { ...r, name: p[0], secret: p[1] || '' }; }
  const name = str(r.name); if (!name) throw new Bad('CAR 이름이 비어 있어요');
  const get = (k) => (r[k] !== undefined ? r[k] : prev ? prev[k] : undefined);
  const car = {
    name,
    secret: str(get('secret'), 200),
    server: str(get('server'), 40),
    perf: int(get('perf'), 0, 99, 1),
    speed: int(get('speed'), 0, 99, 1),
    safety: int(get('safety'), 0, 99, 1),
    // 레거시 (2026-12-12 형: 성격 없앰): 예전 RACER 성격 칸. 저장된 값만 남기고 새로 쓰지 않아요
    perf_trait: trait(get('perf_trait')), speed_trait: trait(get('speed_trait')), safety_trait: trait(get('safety_trait')),
    // 임무: 기량마다 2개씩. missions_done = 세 기량에서 끝낸 임무를 모두 더한 수 (6이면 다 끝남)
    perf_missions: int(get('perf_missions'), 0, 99, 0), speed_missions: int(get('speed_missions'), 0, 99, 0), safety_missions: int(get('safety_missions'), 0, 99, 0),
    missions_done: int(get('missions_done'), 0, 99, 0),
    preferred_start: int(get('preferred_start'), 0, 23, 0),
    ready_at: iso(get('ready_at')),                         // 경주 모델(보관) 때 쓰던 칸: 레벨링 모델에서는 쓰지 않지만 지우지 않고 그대로 둬요
    spare: get('spare') === true || get('spare') === 'true' || get('spare') === 1,
    force: prev ? prev.force || null : null,               // SIMULATION 단계 바꾸기 (허브가 한 번 실행): { id, to, at }
    free_until: prev ? prev.free_until || null : null,     // SIMULATION 꺼짐 신호 끄기: 이 시각까지 트랙 차례가 아니어도 안 끔
    repair: prev ? prev.repair || null : null,             // 고장 처리된 시각 (ENTRY CAR: 계속, SPARE: repair_until까지)
    repair_until: prev ? prev.repair_until || null : null,
  };
  return car;
}
function cleanComponent(r, prev) {
  // 붙여넣기 줄 A:B:C:D 네 칸 모두 저장
  if (r.line != null) {
    const p = String(r.line).trim().split(':');
    if (p.length < 4) throw new Bad('COMPONENTS는 A:B:C:D 네 칸이 필요해요: ' + String(r.line).slice(0, 30));
    r = { ...r, a: p[0], b: p[1], c: p[2], d: p.slice(3).join(':') };
  }
  const get = (k) => (r[k] !== undefined ? r[k] : prev ? prev[k] : undefined);
  const a = str(get('a'), 200), b = str(get('b'), 200), c = str(get('c'), 200), d = str(get('d'), 200);
  // C:D가 둘 다 비면 Violet Proxies에서 가져온 주소예요 (아이디 · 비번은 Violet이 갖고 있어요)
  if (!a || !b || (!c && d) || (c && !d)) throw new Bad('COMPONENTS는 A:B:C:D 네 칸이 모두 필요해요');
  const name = c ? [a, b, c, d].join(':') : [a, b].join(':');
  return { name, a, b, c, d, grade: str(get('grade'), 10).toUpperCase(), condition: int(get('condition'), 0, 100, 100),
    repair_until: prev ? prev.repair_until || null : null };   // 고장 처리 뒤 다시 쓸 수 있는 시각 (보고 + 7일)
}
function cleanEntry(r, prev) {
  const name = str(r.name); if (!name) throw new Bad('ENTRY 이름이 비어 있어요');
  const get = (k) => (r[k] !== undefined ? r[k] : prev ? prev[k] : undefined);
  const cars = (get('cars') || []).map((x) => str(x)).filter(Boolean);
  const component = str(get('component'));
  const league = str(get('league')) || null;
  // 리그 안 순번(1-1의 뒤 숫자). 리그가 바뀌면 새로 매김
  let slot = r.slot !== undefined ? int(r.slot, 1, 9999, null) : prev && prev.league === league ? prev.slot || null : null;
  if (!league) slot = null;
  if (cars.length !== 3 || new Set(cars).size !== 3) throw new Bad(name + ': CAR는 서로 다른 3대여야 해요');
  if (!component) throw new Bad(name + ': COMPONENTS 1개가 필요해요');
  // 출전 등록: 켜면 허브가 이 ENTRY의 CAR 3대를 출전할 수 있게 준비해요 (1시간에 25대까지). 끄면 멈춰요
  const register = get('register') === true || get('register') === 'true';
  // SPARE CAR: ENTRY마다 1대 (형, 2026-12-09). 이 ENTRY의 COMPONENTS로만, 이 ENTRY 트랙의 빈자리만 채워요. 비어 있으면 빈자리는 SPARE 부족
  const spare = str(get('spare')) || null;
  if (spare && cars.includes(spare)) throw new Bad(name + ': SPARE CAR는 CAR 3대와 달라야 해요');
  return { name, league, cars, spare, component, slot, register };
}
const CLEAN = { leagues: cleanLeague, cars: cleanCar, components: cleanComponent, entries: cleanEntry };

// REPAIR 중인지: repair_until이 있으면 그때까지, 없이 repair만 있으면 계속 (고장 난 ENTRY의 CAR)
function inRepair(x, now = Date.now()) {
  if (!x) return false;
  if (x.repair_until) return new Date(x.repair_until).getTime() > now;
  return !!x.repair;
}

// before = ENTRY 목록의 바뀌기 전 모습. REPAIR 중인 CAR · COMPONENTS를 새로 넣는 것만 막아요. 이미 그 자리에 있다가 고장 처리로
// REPAIR가 된 것(다른 ENTRY의 고장 때 같이 멈춘 SPARE CAR 등)은 그대로 둬요. 스케줄은 REPAIR 중인 CAR를 빼고 짜서 달리지 않고,
// 7일이 지나면 그 자리에서 다시 달려요. 이걸 막으면 고장 한 번 뒤로 V1의 모든 저장(허브가 보내는 레벨 포함)이 7일 동안 실패했어요.
function checkEntryRefs(entries, before) {
  const cars = byName('cars'), comps = byName('components'), leagues = byName('leagues');
  const carOwner = new Map(), compOwner = new Map();
  const was = new Map((before || []).map((e) => [e.name, e]));
  for (const e of entries) {
    const old = was.get(e.name);
    for (const c of e.cars) {
      if (!cars.has(c)) throw new Bad(e.name + ': 없는 CAR "' + c + '"');
      if (cars.get(c).spare) throw new Bad('SPARE CAR "' + c + '"는 ENTRY에 넣을 수 없어요');
      if (inRepair(cars.get(c)) && !(old && old.cars.includes(c))) throw new Bad('CAR "' + c + '"는 REPAIR 중이라 ENTRY에 넣을 수 없어요');
      if (carOwner.has(c)) throw new Bad('CAR "' + c + '"가 ' + carOwner.get(c) + '와 ' + e.name + '에 동시에 들어갈 수 없어요');
      carOwner.set(c, e.name);
    }
    if (e.spare) {
      const c = e.spare;
      if (!cars.has(c)) throw new Bad(e.name + ': 없는 SPARE CAR "' + c + '"');
      if (!cars.get(c).spare) throw new Bad('CAR "' + c + '"는 SPARE CAR가 아니라 SPARE 칸에 넣을 수 없어요');
      if (inRepair(cars.get(c)) && !(old && old.spare === c)) throw new Bad('CAR "' + c + '"는 REPAIR 중이라 SPARE로 넣을 수 없어요');
      if (carOwner.has(c)) throw new Bad('CAR "' + c + '"가 ' + carOwner.get(c) + '와 ' + e.name + '에 동시에 들어갈 수 없어요');
      carOwner.set(c, e.name);
    }
    if (!comps.has(e.component)) throw new Bad(e.name + ': 없는 부품 "' + e.component + '"');
    if (inRepair(comps.get(e.component)) && !(old && old.component === e.component)) throw new Bad('부품 "' + e.component + '"는 ' + comps.get(e.component).repair_until.slice(0, 16).replace('T', ' ') + ' (UTC)까지 REPAIR 중이에요');
    if (compOwner.has(e.component)) throw new Bad('부품 "' + e.component + '"가 ' + compOwner.get(e.component) + '와 ' + e.name + '에 동시에 들어갈 수 없어요');
    compOwner.set(e.component, e.name);
    if (e.league && !leagues.has(e.league)) throw new Bad(e.name + ': 없는 리그 "' + e.league + '"');
  }
}

// 리그마다 ENTRY 순번을 1부터 겹치지 않게 채움 (이미 있는 번호는 유지)
function assignSlots() {
  const used = new Map();
  for (const e of db.entries) {
    if (!e.league) { e.slot = null; continue; }
    const u = used.get(e.league) || new Set(); used.set(e.league, u);
    if (e.slot && !u.has(e.slot)) u.add(e.slot); else e.slot = null;
  }
  for (const e of db.entries) {
    if (!e.league || e.slot) continue;
    const u = used.get(e.league); let n = 1; while (u.has(n)) n++; e.slot = n; u.add(n);
  }
}

/* rows: upsert by name. rename: {from, to} handled via r._from */
function upsert(col, rows) {
  if (!Array.isArray(rows)) throw new Bad('rows는 배열이어야 해요');
  const map = new Map(db[col].map((r) => [r.name, r]));
  const renames = [];
  for (const raw of rows) {
    const from = raw && raw._from ? str(raw._from) : null;
    let key = str(raw && raw.name);
    if (col === 'cars' && raw && raw.line != null) key = String(raw.line).trim().split(':')[0];
    if (col === 'components' && raw && raw.line != null) key = String(raw.line).trim().split(':').slice(0, 4).join(':');
    if (col === 'leagues' && raw && raw.no != null && !raw.name) key = String(raw.no);
    const prev = map.get(from || key);
    const row = CLEAN[col](raw || {}, prev);
    if (from && from !== row.name) {
      if (!map.has(from)) throw new Bad('바꿀 대상이 없어요: ' + from);
      if (map.has(row.name)) throw new Bad('이미 있는 이름: ' + row.name);
      map.delete(from); renames.push([from, row.name]);
    }
    map.set(row.name, row);
  }
  const next = [...map.values()];
  // 이름이 바뀌면 ENTRY 안의 참조도 같이 바꿈
  let entries = db.entries;
  if (renames.length && col !== 'entries') {
    entries = entries.map((e) => {
      const n = { ...e, cars: [...e.cars] };
      for (const [a, b] of renames) {
        if (col === 'cars') { n.cars = n.cars.map((x) => (x === a ? b : x)); if (n.spare === a) n.spare = b; }
        if (col === 'components' && n.component === a) n.component = b;
        if (col === 'leagues' && n.league === a) n.league = b;
      }
      return n;
    });
  }
  const before = { [col]: db[col], entries: db.entries };
  db[col] = next; if (col !== 'entries') db.entries = entries;
  // ENTRY의 SPARE 칸에 넣은 CAR는 SPARE CAR가 돼요 (SPARE 표시가 없던 빈 CAR도 넣을 수 있게)
  const flagged = [];
  if (col === 'entries') { const cm = byName('cars'); for (const e of db.entries) { const c = e.spare && cm.get(e.spare); if (c && !c.spare && !db.entries.some((x) => x.cars.includes(c.name))) { c.spare = true; flagged.push(c); } } }
  try { checkEntryRefs(db.entries, before.entries); } catch (e) { db[col] = before[col]; db.entries = before.entries; flagged.forEach((c) => { c.spare = false; }); throw e; }
  assignSlots();
  save(col); save('entries'); if (flagged.length) save('cars');
  return { ok: true, count: rows.length, total: db[col].length };
}

function remove(col, names) {
  if (!Array.isArray(names)) throw new Bad('names는 배열이어야 해요');
  const set = new Set(names.map((n) => str(n)));
  if (col === 'cars' || col === 'components') {
    const used = db.entries.filter((e) => (col === 'cars' ? e.cars.some((c) => set.has(c)) || set.has(e.spare) : set.has(e.component)));
    if (used.length) throw new Bad('ENTRY에 묶여 있어서 지울 수 없어요: ' + used.slice(0, 5).map((e) => e.name).join(', ') + (used.length > 5 ? ' 외' : '') + '. 먼저 ENTRY를 풀어 주세요', 409);
  }
  const before = db[col].length;
  db[col] = db[col].filter((r) => !set.has(r.name));
  if (col === 'leagues') db.entries = db.entries.map((e) => (set.has(e.league) ? { ...e, league: null, slot: null } : e));
  assignSlots();
  save(col); save('entries');
  return { ok: true, removed: before - db[col].length };
}

/* ---------- feed: HERV DASH가 이미 바꿔서 보낸 줄을 받아 저장만 ---------- */
// 이름 표와 점수 기준은 HERV DASH가 보관해요. 이름 바꾸기, 어느 기량인지(level_to), 점수는 HERV DASH에서 끝내고 와요.
// 여기서는 칸 정리, CAR 기량 · 임무 반영, COMPONENTS 주소(A:B) → COMPONENTS 이름 찾기만 해요.
// CAR · COMPONENTS · ENTRY는 V1에서만 만들어요. 허브가 보낸 줄로는 새로 생기지 않아요.
const LIVE_MAX = 5000;
const SKILLS = new Set(['perf', 'speed', 'safety']);
let live = {};
// 출전 준비 현황: 허브가 보내요 (fitting = V1에서 바꾼 COMPONENTS를 아직 다는 중인 CAR, cars = 준비 끝난 CAR, stuck = 준비 못 하는 CAR, left = 남은 수, hour / max = 이번 1시간 / 한도). 메모리에만 둬요 (허브가 30초마다 다시 보냄)
let garage = null;
/* Violet Proxies 목록 (허브가 feed로 알려 줘요, "IP:포트"만): PIT COMPONENTS에서 V1 주소를 이 목록으로 바꿀 때 써요 */
function violetFile() { return path.join(DATA_DIR, 'violet.json'); }
let violet = null;
function loadViolet() { try { const v = JSON.parse(fs.readFileSync(violetFile(), 'utf8')); if (v && Array.isArray(v.list)) violet = v; } catch { /* 아직 없음 */ } }
function noteViolet(list) {
  if (!Array.isArray(list)) return;
  const clean = [...new Set(list.slice(0, 2000).map((x) => str(x, 120)).filter((x) => /^[^:\s]+:\d{1,5}$/.test(x)))];
  if (violet && JSON.stringify(violet.list) === JSON.stringify(clean)) { violet.at = new Date().toISOString(); return; }
  violet = { at: new Date().toISOString(), list: clean };
  writeJson(violetFile(), violet);
}
/* COMPONENTS 검사 (PIT 검사 버튼): 요청은 V1에 남기고, 허브가 /api/all?hub=1 의 checkReq를 보고 주소(A)를 검사해 feed checks로 돌려줘요 */
function checkFile() { return path.join(DATA_DIR, 'check.json'); }
let checks = { req: {}, res: {} };
function loadChecks() { try { const c = JSON.parse(fs.readFileSync(checkFile(), 'utf8')); if (c && c.req && c.res) checks = c; } catch { /* 아직 없음 */ } }
function askCheck(names) {
  const want = Array.isArray(names) && names.length ? new Set(names.map((x) => str(x))) : null;
  const now = Date.now(); let n = 0;
  for (const p of db.components) if (!want || want.has(p.name)) { checks.req[p.name] = now; n++; }
  if (!n) throw new Bad('검사할 COMPONENTS가 없어요');
  writeJson(checkFile(), checks);
  return { ok: true, asked: n };
}
function noteChecks(list) {
  if (!Array.isArray(list)) return;
  const known = new Set(db.components.map((p) => p.name)); let changed = false;
  for (const r of list.slice(0, 2000)) {
    if (!r || typeof r !== 'object' || !known.has(str(r.name))) continue;
    const name = str(r.name), b = (v) => (v === true ? true : v === false ? false : null), num = (v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : null);
    checks.res[name] = { at: num(r.at) || Date.now(), passed: b(r.passed), country: str(r.country, 4), isp: str(r.isp, 60), proxy: b(r.proxy), hosting: b(r.hosting),
      score: num(r.score), risk: str(r.risk, 20), error: str(r.error, 160) };
    if (checks.req[name] && (!r.t || Number(r.t) >= checks.req[name])) delete checks.req[name];
    changed = true;
  }
  for (const k of Object.keys(checks.res)) if (!known.has(k)) { delete checks.res[k]; changed = true; }
  for (const k of Object.keys(checks.req)) if (!known.has(k)) { delete checks.req[k]; changed = true; }
  if (changed) writeJson(checkFile(), checks);
}
function checkReq() { const m = new Map(db.components.map((p) => [p.name, p])); return Object.entries(checks.req).filter(([n]) => m.has(n)).slice(0, 500).map(([n, t]) => ({ name: n, a: m.get(n).a, t })); }

/* AGENT 탭 (형, 2026-12-12: LEAGUE마다 에이전트 하나, 모든 로그를 한곳에서): 허브가 feed agents로 5초마다 보내요. 메모리에만 둬요 */
let agents = { at: 0, list: [] };
function noteAgents(list) {
  const t = (v) => (Number.isFinite(Number(v)) && v !== null ? Number(v) : null);
  agents = { at: Date.now(), list: list.slice(0, 200).filter((a) => a && typeof a === 'object').map((a) => ({
    league: t(a.league) || 0, on: a.on === true, t: t(a.t), full: t(a.full), ver: str(a.ver, 20), note: str(a.note, 20), noteMsg: str(a.noteMsg, 120),
    pressed: t(a.pressed) || 0, missed: t(a.missed) || 0, log: (Array.isArray(a.log) ? a.log : []).slice(-120).map((x) => str(x, 300)) })) };
}

/* LEAGUE 다 켜기 (PIT LEAGUE 버튼, 형 2026-12-12): 그 LEAGUE에서 지금 스케줄상 차례인데 안 켜진 RACER를 허브가 기다림 없이 바로 넘겨요.
   스케줄은 그대로. 요청은 10분 동안 /api/all?hub=1 의 launchReq [{league, t}]로 보여요 */
function launchFile() { return path.join(DATA_DIR, 'launch.json'); }
let launchAsk = {};
function loadLaunch() { try { const c = JSON.parse(fs.readFileSync(launchFile(), 'utf8')); if (c && typeof c === 'object') launchAsk = c; } catch { /* 아직 없음 */ } }
function askLaunch(league) {
  const l = db.leagues.find((x) => String(x.name) === str(league) || String(x.no) === str(league));
  if (!l) throw new Bad('그 리그가 없어요');
  const no = String(l.no == null ? l.name : l.no);
  launchAsk[no] = Date.now(); writeJson(launchFile(), launchAsk);
  return { ok: true, league: no };
}
function launchReq() { const now = Date.now(); return Object.entries(launchAsk).filter(([, t]) => now - t < 10 * 60 * 1000).map(([league, t]) => ({ league, t })); }

/* V1 COMPONENTS 중 Violet에 없는 주소를 Violet에만 있는 주소로 차례대로 바꿔요. ENTRY 묶음은 이름 바꾸기로 그대로 따라가요.
   ENTRY에 묶인 COMPONENTS(ENTRY 순서)부터, Violet 목록은 오래된 것부터. */
function swapToViolet(lines) {
  // lines: 형이 붙여 넣은 A:B:C:D 줄 (아이디 · 비번까지). 없으면 허브가 알려 준 Violet 목록 (C · D 빈칸)
  let target;
  if (Array.isArray(lines) && lines.length) {
    target = lines.slice(0, 2000).map((l) => String(l).trim()).filter(Boolean).map((l) => { const p = l.split(':');
      if (p.length < 4) throw new Bad('A:B:C:D 형식이 아닌 줄: ' + l.split(':')[0].slice(0, 30));
      return { key: p[0] + ':' + p[1], a: p[0], b: p[1], c: p[2], d: p.slice(3).join(':') }; });
  } else {
    if (!violet || !violet.list.length) throw new Bad('허브가 아직 Violet COMPONENTS 목록을 안 보냈어요 (TOWER가 켜져 있어야 해요). 아니면 바꿀 줄을 붙여 넣어 주세요');
    target = violet.list.map((x) => { const i = x.lastIndexOf(':'); return { key: x, a: x.slice(0, i), b: x.slice(i + 1), c: '', d: '' }; });
  }
  const seen = new Set(); target = target.filter((t) => !seen.has(t.key) && seen.add(t.key));
  const vset = new Set(target.map((t) => t.key)), have = new Set(db.components.map((p) => p.a + ':' + p.b));
  const order = new Map(); db.entries.forEach((e, i) => { if (e.component && !order.has(e.component)) order.set(e.component, i); });
  const miss = db.components.filter((p) => !vset.has(p.a + ':' + p.b))
    .map((p, i) => ({ p, k: order.has(p.name) ? order.get(p.name) : 1e9 + i })).sort((x, y) => x.k - y.k).map((x) => x.p);
  const free = target.filter((t) => !have.has(t.key));
  const n = Math.min(miss.length, free.length);
  if (!n) return { ok: true, changed: 0, left: miss.length, spare: free.length };
  const rows = miss.slice(0, n).map((p, i) => ({ _from: p.name, a: free[i].a, b: free[i].b, c: free[i].c, d: free[i].d }));
  upsert('components', rows);
  return { ok: true, changed: n, left: miss.length - n, spare: free.length - n };
}
function noteGarage(g) {
  if (!g || typeof g !== 'object') return;
  const names = (v) => (Array.isArray(v) ? v.slice(0, 5000).map((x) => str(x, 120)).filter(Boolean) : []);
  const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);
  garage = { at: new Date().toISOString(), cars: names(g.cars), stuck: names(g.stuck), fitting: names(g.fitting), left: n(g.left), hour: n(g.hour), max: n(g.max) };
}
function setRegister(names, on) {
  const want = new Set((Array.isArray(names) ? names : []).map((x) => str(x)));
  let changed = 0;
  db.entries.forEach((e) => { if (want.has(e.name) && !!e.register !== !!on) { e.register = !!on; changed++; } });
  if (changed) save('entries');
  return { ok: true, changed };
}
/* 레벨링 설정 (terms.json): skill = 계속 키우는 기량 하나 (PART에서 바꿈). missions_each = 허브가 알려 주는 임무 수 (받아만 둠) */
function termsFile() { return path.join(DATA_DIR, 'terms.json'); }
function loadTerms() { try { V1Schedule.setTerms(JSON.parse(fs.readFileSync(termsFile(), 'utf8'))); } catch { /* 아직 없음: 기본값 */ } }
function saveTerms() { const t = V1Schedule.terms(); writeJson(termsFile(), { skill: t.skill, start: t.start, missions_each: t.missions_each }); }
function noteTerms(n) {
  if (!Number.isInteger(n) || n < 0 || n > 9 || V1Schedule.terms().missions_each === n) return;
  V1Schedule.setTerms({ missions_each: n });
  try { saveTerms(); } catch { /* 다음에 다시 받음 */ }
}
// PART에서 바꾸는 레벨링 설정: skill = 키우는 기량, start = 그룹 A가 시작하는 시각 (UTC 시, 0~23)
function changeTerms(body) {
  const next = {};
  if (body.skill != null) { const k = str(body.skill, 10); if (!SKILLS.has(k)) throw new Bad('기량은 perf · speed · safety 중 하나예요'); next.skill = k; }
  if (body.start != null) { const h = Number(body.start); if (!Number.isInteger(h) || h < 0 || h > 23) throw new Bad('그룹 A 시작 시각은 0~23 (UTC 시)이에요'); next.start = h; }
  if (!Object.keys(next).length) throw new Bad('바꿀 값이 없어요');
  V1Schedule.setTerms(next);
  saveTerms();
  return { ok: true, terms: V1Schedule.terms() };
}
function liveFile() { return path.join(DATA_DIR, 'live.json'); }
// 저장하는 칸은 이것뿐이에요 (예전에 받은 다른 칸은 읽을 때 버려요)
const LIVE_KEYS = ['name', 'matched', 'at', 'level', 'level_to', 'trait', 'state', 'state_label', 'activity', 'activity_label', 'stage', 'stage_label',
  'run', 'run_main', 'runs', 'missions', 'league_no', 'points', 'x', 'component', 'entry'];
function loadLive() {
  let got = {};
  try { got = JSON.parse(fs.readFileSync(liveFile(), 'utf8')) || {}; } catch { got = {}; }
  live = {};
  for (const [k, r] of Object.entries(got)) {
    if (!r || typeof r !== 'object' || r.role === 'tower') continue;
    live[k] = Object.fromEntries(LIVE_KEYS.filter((f) => r[f] !== undefined).map((f) => [f, r[f]]));
  }
}
function writeJson(f, v) { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v)); fs.renameSync(tmp, f); }
// 허브가 1초마다 보내서, 파일은 5초에 한 번만 써요 (메모리는 바로 바뀜)
let liveDirty = null;
function saveLive() {
  if (liveDirty) return;
  liveDirty = setTimeout(() => {
    liveDirty = null;
    // 파일 쓰기가 실패해도 (디스크 가득 등) 서버는 계속 떠 있고, 다음 저장 때 다시 써요
    try { pruneUsed(Date.now()); writeJson(liveFile(), live); writeJson(scoreFile(), score); writeJson(usedFile(), used); } catch (e) { console.error('live save failed:', e.message); }
  }, 5000);
}

/* ---------- 점수: CAR마다 세 기량(perf · speed · safety)의 마지막으로 본 점수를 그대로 남겨요 ---------- */
// cars: { car: { perf, speed, safety } }. 빼거나 나누지 않아요. CAR 점수 = 세 기량의 마지막 점수 합
let score = { cars: {} };
function scoreFile() { return path.join(DATA_DIR, 'score.json'); }
function loadScore() {
  let got = null;
  try { got = JSON.parse(fs.readFileSync(scoreFile(), 'utf8')); } catch { got = null; }
  score = { cars: got && got.cars && typeof got.cars === 'object' ? got.cars : {} };
  // 예전 기록(하루 시작 · 마지막 값)은 버리고, 마지막으로 본 RACER 줄의 점수를 그 기량에 한 번 옮겨요
  for (const r of Object.values(live)) if (r.matched && !(score.cars[r.name] && r.level_to in score.cars[r.name])) notePoints(r.name, r.level_to, r.points);
}
function notePoints(car, skill, pts) {
  if (pts == null || !SKILLS.has(skill)) return;
  (score.cars[car] || (score.cars[car] = {}))[skill] = pts;
}
// 화면용: CAR마다 기량별 마지막 점수와 그 합
function scoreView() {
  const cars = {};
  for (const [name, s] of Object.entries(score.cars)) {
    const one = { perf: num(s.perf), speed: num(s.speed), safety: num(s.safety) };
    cars[name] = { ...one, total: (one.perf || 0) + (one.speed || 0) + (one.safety || 0) };
  }
  return { cars };
}
/* ---------- SPARE CAR 사용 기록: 어느 SPARE CAR가 어느 COMPONENTS로 달렸는지 7일만 남겨요 (고장 때 함께 멈출 대상) ---------- */
// used: { COMPONENTS 이름: { SPARE CAR 이름: 마지막으로 그 COMPONENTS로 달린 시각(ms) } }
const USED_MS = 7 * 24 * 3600 * 1000;
let used = {};
function usedFile() { return path.join(DATA_DIR, 'spare_used.json'); }
function pruneUsed(now) {
  for (const [comp, m] of Object.entries(used)) {
    for (const [car, t] of Object.entries(m)) if (!(now - t <= USED_MS)) delete m[car];
    if (!Object.keys(m).length) delete used[comp];
  }
}
function loadUsed() {
  try { used = JSON.parse(fs.readFileSync(usedFile(), 'utf8')) || {}; } catch { used = {}; }
  if (typeof used !== 'object' || Array.isArray(used)) used = {};
  pruneUsed(Date.now());
}
function noteUsed(comp, car, atMs) { (used[comp] || (used[comp] = {}))[car] = atMs; }
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const opt = (v, max) => str(v, max) || null;

// 허브 naming.json의 pass 목록대로 허브가 그대로 넘겨준 칸 (숫자 · 짧은 글 · 참/거짓만)
function passThrough(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const out = {};
  for (const [k, v] of Object.entries(x).slice(0, 40)) {
    if (typeof v === 'boolean' || num(v) != null) out[str(k, 40)] = v;
    else if (typeof v === 'string') out[str(k, 40)] = str(v, 120);
  }
  return Object.keys(out).length ? out : null;
}

function feed(rows) {
  if (!Array.isArray(rows)) throw new Bad('rows는 배열이어야 해요');
  const compByAddr = new Map(db.components.map((p) => [p.a + ':' + p.b, p.name]));
  const cars = byName('cars');
  const updates = [];
  let matched = 0;
  for (const r of rows.slice(0, LIVE_MAX)) {
    const name = str(r && r.name, 120); if (!name) continue;
    if (r.role === 'tower') continue;                 // TOWER는 허브와 루아 사이에서만 일해요. V1에는 RACER 줄만 남겨요
    const car = cars.get(name) || null;
    const addr = opt(r.component, 120);
    const rec = {
      name, matched: !!car,
      at: new Date(num(r.t) || Date.now()).toISOString(),
      level: num(r.level), level_to: SKILLS.has(r.level_to) ? r.level_to : null, trait: opt(r.trait, 20),
      state: opt(r.state, 20), state_label: opt(r.state_label, 40),
      activity: opt(r.activity, 20), activity_label: opt(r.activity_label, 40),
      stage: opt(r.stage, 20), stage_label: opt(r.stage_label, 40),
      run: num(r.run), run_main: !!r.run_main, runs: num(r.runs), missions: num(r.missions),
      league_no: num(r.league_no),                        // 허브가 본, 이 RACER가 달리는 LEAGUE 번호
      points: num(r.points),                             // 점수: 허브가 1만 = 1점으로 바꿔 보낸 값 하나만 받아요
      x: passThrough(r.x),
      component: addr ? compByAddr.get(addr) || null : null,
      entry: opt(r.entry, 40),
    };
    if (car) {
      matched++;
      const up = { name };
      // 기량은 오르기만 해요 (새 슬롯은 SIMULATION의 NEWBIE가 1로 비움). 휴식 러닝 · 다른 캐릭터의 낮은 레벨로 내려가지 않게
      if (rec.level_to && rec.level != null && rec.level >= 1 && rec.level > (car[rec.level_to] || 0)) up[rec.level_to] = rec.level;
      // 임무는 그 기량의 것으로 세요 (늘기만 함). missions_done = 세 기량 합
      if (rec.level_to && rec.missions != null && rec.missions > (car[rec.level_to + '_missions'] || 0)) {
        up[rec.level_to + '_missions'] = rec.missions;
        const all = [...SKILLS].reduce((a, k) => a + (k === rec.level_to ? rec.missions : car[k + '_missions'] || 0), 0);
        if (all > (car.missions_done || 0)) up.missions_done = all;
      }
      if (Object.keys(up).length > 1) updates.push(up);
      notePoints(name, rec.level_to, rec.points);
      if (car.spare && rec.component) noteUsed(rec.component, name, new Date(rec.at).getTime());
    }
    delete live[name]; live[name] = rec;
  }
  const keys = Object.keys(live);
  for (const k of keys.slice(0, Math.max(0, keys.length - LIVE_MAX))) delete live[k];
  if (updates.length) patchCars(updates);
  saveLive();
  return { ok: true, count: rows.length, matched, updated: updates.length };
}
// 허브가 보낸 기량 · 성격 · 임무만 그 CAR에 바로 적어요. ENTRY 구성은 안 바뀌니 ENTRY 검사(upsert)를 거치지 않아요:
// ENTRY 쪽에 무엇이 있어도 레벨은 늘 들어가야 해요.
const FEED_INT = new Set(['perf', 'speed', 'safety', 'perf_missions', 'speed_missions', 'safety_missions', 'missions_done']);
function patchCars(updates) {
  const cars = byName('cars');
  for (const up of updates) {
    const c = cars.get(up.name); if (!c) continue;
    for (const [k, v] of Object.entries(up)) {
      if (FEED_INT.has(k)) c[k] = Math.max(0, Math.min(99, Math.round(Number(v)) || 0));
      else if (k.endsWith('_trait') && SKILLS.has(k.slice(0, -6))) c[k] = trait(v);
    }
  }
  save('cars');
}

/* ---------- SIMULATION: 새 슬롯으로 처음부터, 꺼짐 신호를 잠깐 끄기 ---------- */
// 레벨링 모델에는 단계가 없어요. 남은 건 "새 슬롯" 하나: 기량 · 성격을 1로 비우고 허브가 새 슬롯에서 처음부터 키워요.
// V1 값을 먼저 바꾸고, 허브는 /api/all에서 force를 읽어 한 번만 실행해요 (허브에 가는 값은 예전과 같은 to: 'NEWBIE').
// 경주 모델의 단계 바꾸기(READY · CHALLENGE WEEK · 다음 기량 · FINAL DAY)는 archive/race-model/server.js에 있어요.
const FORCE_TO = ['NEWBIE'];
const FREE_MAX_MIN = 12 * 60;
function forceStage(names, to) {
  if (!FORCE_TO.includes(to)) throw new Bad('레벨링 모델에서는 새 슬롯(NEWBIE)만 돼요: ' + to);
  if (!Array.isArray(names) || !names.length) throw new Bad('CAR를 골라 주세요');
  const now = Date.now(), at = new Date(now).toISOString(), cars = byName('cars'), done = [];
  for (const n of names.slice(0, 500)) {
    const c = cars.get(str(n, 120)); if (!c) continue;
    Object.assign(c, { perf: 1, speed: 1, safety: 1, perf_trait: null, speed_trait: null, safety_trait: null });
    c.force = { id: now.toString(36) + Math.random().toString(36).slice(2, 6), to, at };
    done.push(c.name);
  }
  save('cars');
  return { ok: true, cars: done, to };
}
function setFree(names, minutes) {
  const m = int(minutes, 0, FREE_MAX_MIN, null);
  if (m == null) throw new Bad('시간(분)이 필요해요');
  if (!Array.isArray(names) || !names.length) throw new Bad('CAR를 골라 주세요');
  const cars = byName('cars'), until = m ? new Date(Date.now() + m * 60000).toISOString() : null, done = [], refused = [];
  for (const n of names.slice(0, 500)) {
    const c = cars.get(str(n, 120)); if (!c) continue;
    // 고장(REPAIR) 난 CAR는 손으로도 켜지 않아요: 같은 COMPONENTS로 또 달리게 돼요. 끄기(0분)는 언제나 돼요
    if (until && inRepair(c)) { refused.push(c.name); continue; }
    c.free_until = until; done.push(c.name);
  }
  save('cars');
  return { ok: true, cars: done, free_until: until, ...(refused.length ? { refused, why: 'REPAIR 중인 CAR는 꺼짐 신호를 끌 수 없어요' } : {}) };
}

/* ---------- 고장 → 반려 → REPAIR ---------- */
// 허브가 보낸 고장 신호 (faults: [{car, t, why}]). 반려와 중단은 여기서 정해요:
// 1) 고장 난 CAR의 ENTRY를 리그에서 빼서 REPAIR로 옮김 (어느 리그 몇 번이었는지, 언제 고장 처리됐는지 남김)
// 2) 그 ENTRY의 CAR 3대는 REPAIR (계속), COMPONENTS는 7일 뒤 다시 쓸 수 있음
// 3) 그 ENTRY의 SPARE CAR도 함께 REPAIR (계속). SPARE는 자기 ENTRY의 COMPONENTS로만 달려서 CAR 3대와 같아요 (형, 2026-12-09)
// 4) 예전처럼 다른 SPARE CAR가 최근 7일 안에 그 COMPONENTS로 달렸다면 그 CAR도 7일 동안 멈춤 (spare_used.json 기록)
// 스케줄은 entries로만 만들어서, 빠진 ENTRY와 멈춘 SPARE는 다음 스케줄(허브가 15초마다 읽음)부터 사라져요.
function repairFault(faults) {
  const now = Date.now(), done = [];
  const cars = byName('cars'), comps = byName('components');
  const todays = V1Schedule.build(db.cars.filter((c) => !inRepair(c, now)), db.entries, now);
  for (const b of faults.slice(0, 200)) {
    const car = str(b && b.car, 120); if (!car) continue;
    const at = new Date(num(b.t) || now).toISOString();
    const why = str(b.why, 200) || '고장';
    let e = db.entries.find((x) => x.cars.includes(car) || x.spare === car);
    if (!e && cars.get(car) && cars.get(car).spare) {            // SPARE CAR가 고장: 그때 달리던 ENTRY (같은 COMPONENTS)
      const comp = (live[car] || {}).component;
      e = db.entries.find((x) => x.component === comp) || null;
    }
    if (!e) { if (cars.get(car)) Object.assign(cars.get(car), { repair: at, free_until: null }); continue; }
    const until = new Date(new Date(at).getTime() + REUSE_MS).toISOString();
    const comp = comps.get(e.component);
    const usedBy = new Set(todays.filter((s) => s.entry === e.name && s.kind === 'SPARE' && s.car).map((s) => s.car));
    for (const [n, r] of Object.entries(live)) if (r.component === e.component && cars.get(n) && cars.get(n).spare) usedBy.add(n);
    // 최근 7일 안에 이 COMPONENTS로 한 번이라도 달린 SPARE CAR 모두 (형, 2026-12-09)
    for (const [n, t] of Object.entries(used[e.component] || {})) if (now - t <= USED_MS && cars.get(n) && cars.get(n).spare) usedBy.add(n);
    if (e.spare) usedBy.delete(e.spare);
    // 멈추는 CAR는 SIMULATION으로 꺼 둔 꺼짐 신호(free_until)도 함께 풀어요: 고장은 손으로 켠 RACER도 멈춰요
    for (const n of [...e.cars, ...(e.spare ? [e.spare] : [])]) if (cars.get(n)) { cars.get(n).repair = at; cars.get(n).repair_until = null; cars.get(n).free_until = null; }
    for (const n of usedBy) { const c = cars.get(n); if (c) { c.repair = at; c.repair_until = until; c.free_until = null; } }
    if (comp) comp.repair_until = until;
    const rec = { name: e.name, from_league: e.league || null, from_slot: e.slot || null, cars: e.cars, spare: e.spare || null, component: e.component,
      at, car, why, reuse_at: until, spares: [...usedBy] };
    db.repairs = db.repairs.filter((r) => r.name !== e.name).concat(rec);
    db.entries = db.entries.filter((x) => x !== e);
    done.push(rec.name);
  }
  assignSlots();
  for (const c of ['cars', 'components', 'entries', 'repairs']) save(c);
  return done;
}

/* ---------- schedule: 허브가 이 차례대로 RACER를 트랙에 올리고 내려요 ---------- */
// 오늘(UTC) 스케줄을 ms 구간으로. PART 화면과 똑같이 모든 ENTRY로 계산해요 (허브는 LEAGUE에 들어간 ENTRY만 써요)
function scheduleNow() {
  const now = Date.now();
  const blocks = V1Schedule.blocks(V1Schedule.build(db.cars.filter((c) => !inRepair(c, now)), db.entries, now), now);
  return { now, day: new Date(now).toISOString().slice(0, 10), blocks };
}

/* ---------- 허브용 읽기: live 없이, 압축, 안 바뀌면 304 ---------- */
// 허브는 1초마다 읽어요. 같은 내용이면 ETag로 빈 304만 가고, 바뀌면 gzip으로 보내요 (schedule.now는 비교에서 빼요)
function sendHub(req, res, body) {
  const { now, ...rest } = body.schedule;
  const tag = '"' + crypto.createHash('sha1').update(JSON.stringify({ ...body, schedule: rest })).digest('base64url') + '"';
  if ((req.headers['if-none-match'] || '') === tag) {
    res.writeHead(304, { ...SECURITY, ETag: tag, 'Cache-Control': 'no-store' });
    return res.end();
  }
  const raw = Buffer.from(JSON.stringify(body));
  const gz = /gzip/i.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ETag: tag,
    ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
  res.end(gz ? zlib.gzipSync(raw) : raw);
}

function sendGz(req, res, body) {
  const raw = Buffer.from(JSON.stringify(body));
  const gz = raw.length > 2048 && /gzip/i.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(gz ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}) });
  res.end(gz ? zlib.gzipSync(raw) : raw);
}

/* ---------- http ---------- */
const SECURITY = { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
function send(res, code, body, type) {
  res.writeHead(code, { ...SECURITY, 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
// 테스트 기간: OPEN_ACCESS=1 이면 토큰 없이 읽기/쓰기 허용. 변수를 지우면 다시 토큰 필요
const OPEN_ACCESS = process.env.OPEN_ACCESS === '1';
function same(got, want) {
  if (!want) return false;
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function authorized(req, col) {
  if (OPEN_ACCESS) return true;
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (same(got, API_TOKEN)) return true;
  const hubPath = (col === 'feed' && req.method === 'POST') || ((col === 'all' || col === 'schedule') && req.method === 'GET');
  return hubPath && same(got, HUB_TOKEN);
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    const gz = /gzip/i.test(req.headers['content-encoding'] || '');   // 허브는 압축해서 보내요
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Bad('요청이 너무 커요', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      try {
        let buf = Buffer.concat(chunks);
        if (gz) buf = zlib.gunzipSync(buf, { maxOutputLength: MAX_BODY });
        resolve(JSON.parse(buf.toString('utf8') || '{}'));
      } catch { reject(new Bad('JSON 형식이 아니에요')); }
    });
    req.on('error', reject);
  });
}

async function api(req, res, parts) {
  const [col, action] = parts;
  // 허브 토큰 복사: OPEN_ACCESS와 상관없이 V1 로그인 토큰(API_TOKEN)이 있어야만
  if (col === 'hubtoken' && req.method === 'GET') {
    const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!same(got, API_TOKEN)) { await new Promise((r) => setTimeout(r, 400)); return send(res, 401, { error: 'V1 로그인이 필요해요' }); }
    if (!HUB_LUA_TOKEN) return send(res, 404, { error: 'V1 설정에 HUB_LUA_TOKEN이 없어요' });
    return send(res, 200, { token: HUB_LUA_TOKEN });
  }
  // 모든 데이터(읽기 포함)는 로그인한 사람만
  if (!authorized(req, col)) { await new Promise((r) => setTimeout(r, 400)); return send(res, 401, { error: '로그인이 필요해요' }); }
  if (col === 'login' && req.method === 'POST') return send(res, 200, { ok: true });
  if (col === 'all' && req.method === 'GET') {
    const sched = scheduleNow();
    if (!/[?&]hub=1/.test(req.url)) return sendGz(req, res, { ...db, live: Object.values(live), score: scoreView(), schedule: sched, garage, violet, checks, agents, terms: V1Schedule.terms() });
    // 허브에는 CAR마다 할 일(goal)을 정해서 보내요. 레벨링 모델: { stage: 'LEVELING', skill: 키우는 기량, level: null } (목표 레벨 없음)
    return sendHub(req, res, { ...db, cars: db.cars.map((c) => ({ ...c, goal: V1Schedule.goalOf(c, sched.now) })), schedule: sched, checkReq: checkReq(), launchReq: launchReq(), terms: V1Schedule.terms() });
  }
  if (col === 'schedule' && req.method === 'GET') return send(res, 200, scheduleNow());
  if (col === 'live' && req.method === 'GET') return send(res, 200, Object.values(live));
  // 화면이 5초마다 읽는 실시간 현황: RACER 상태 줄과 점수 (gzip)
  if (col === 'now' && req.method === 'GET') return sendGz(req, res, { at: Date.now(), live: Object.values(live), score: scoreView(), garage, checks, agents });
  if (col === 'feed' && req.method === 'POST') {
    const body = await readJson(req);
    if (body.missions_each != null) noteTerms(body.missions_each);
    // 고장 신호를 먼저, 따로 처리해요: RACER 줄에 문제가 있어도 고장 난 ENTRY는 바로 멈춰야 해요
    let repairs = null, error = null;
    if (Array.isArray(body.faults) && body.faults.length) repairs = repairFault(body.faults);
    let out = { ok: true };
    try { out = feed(body.rows || []); } catch (e) { error = e instanceof Bad ? e.message : '서버 오류'; console.log('feed rows: ' + (e && e.message)); }
    if (body.register) noteGarage(body.register);
    if (Array.isArray(body.violet)) noteViolet(body.violet);
    if (Array.isArray(body.checks)) noteChecks(body.checks);
    if (Array.isArray(body.agents)) noteAgents(body.agents);
    if (repairs) out.repairs = repairs;
    if (error) Object.assign(out, { ok: false, error });   // 허브는 줄을 다시 보내요 (고장 신호는 이미 처리됨: 다시 안 보냄)
    return send(res, error ? 400 : 200, out);
  }
  if (col === 'terms' && req.method === 'GET') return send(res, 200, V1Schedule.terms());
  if (col === 'terms' && req.method === 'POST') return send(res, 200, changeTerms(await readJson(req)));
  if (!COLLECTIONS.includes(col)) return send(res, 404, { error: 'unknown collection' });
  if (req.method === 'GET' && !action) return send(res, 200, db[col]);
  const body = await readJson(req);
  if (req.method === 'POST' && !EDITABLE.includes(col)) return send(res, 405, { error: 'REPAIR는 고장 신호로만 바뀌어요' });
  if (req.method === 'POST' && action === 'upsert') return send(res, 200, upsert(col, body.rows));
  if (col === 'leagues' && req.method === 'POST' && action === 'launch') return send(res, 200, askLaunch(body.league));
  if (col === 'components' && req.method === 'POST' && action === 'check') return send(res, 200, askCheck(body.names));
  if (col === 'components' && req.method === 'POST' && action === 'violet') return send(res, 200, swapToViolet(body.lines));
  if (col === 'cars' && req.method === 'POST' && action === 'force') return send(res, 200, forceStage(body.names, body.to));
  if (col === 'entries' && req.method === 'POST' && action === 'register') return send(res, 200, setRegister(body.names, body.on));
  if (col === 'cars' && req.method === 'POST' && action === 'free') return send(res, 200, setFree(body.names, body.minutes));
  if (req.method === 'POST' && action === 'delete') return send(res, 200, remove(col, body.names));
  if (req.method === 'PUT' && !action) {
    const rows = Array.isArray(body) ? body : body.rows;
    const keep = db[col]; db[col] = [];
    try { return send(res, 200, upsert(col, rows)); } catch (e) { db[col] = keep; throw e; }
  }
  return send(res, 405, { error: 'method not allowed' });
}

// 에이전트 받기: 토큰이 든 파일이라 공개 저장소에 올리지 않아요.
// 저장소엔 토큰 자리를 __HUB_LUA_TOKEN__ 로 비워 둔 기본본(agent-dist/agent.base.zip)만 두고,
// 받을 때 서버가 HUB_LUA_TOKEN(허브 토큰)을 끼워 넣어 보내요. V1 로그인한 사람만 받을 수 있어요.
const AGENT_BASE = path.join(__dirname, 'agent-dist', 'agent.base.zip');
function serveAgent(req, res) {
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  // OPEN_ACCESS(토큰 없이 열람 허용) 상태여도 토큰이 든 파일은 꼭 로그인(API_TOKEN) 확인
  if (!same(got, API_TOKEN)) return send(res, 401, { error: 'V1 로그인 필요' });
  const tok = process.env.HUB_LUA_TOKEN || '';
  if (!tok) return send(res, 503, { error: '서버에 허브 토큰(HUB_LUA_TOKEN)이 없어요' });
  let buf;
  try {
    const zip = new AdmZip(AGENT_BASE);
    const entry = zip.getEntry('agent/dash_agent.pyw');
    if (!entry) return send(res, 500, { error: '에이전트 기본본이 없어요' });
    const txt = zip.readAsText(entry).split('__HUB_LUA_TOKEN__').join(tok);
    zip.updateFile(entry, Buffer.from(txt, 'utf8'));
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
    // public/dl/ = PC에 받을 파일 (예: /dl/MapleTile.zip 창 자동 배치). 열지 않고 바로 저장되게
    if (f.startsWith(path.join(PUBLIC_DIR, 'dl') + path.sep)) head['Content-Disposition'] = 'attachment; filename="' + path.basename(f).replace(/[^\w.-]/g, '_') + '"';
    res.writeHead(200, head);
    res.end(buf);
  });
}

init();
loadLive();
loadTerms(); loadViolet(); loadChecks(); loadLaunch();
loadScore();
loadUsed();
// 이상한 주소나 요청 하나로 서버 전체가 꺼지지 않게: 오류는 그 요청에만 답하고 끝내요
function fail(res, e) {
  if (!(e instanceof Bad)) console.error('request failed:', e && e.stack || e);
  if (res.headersSent) { try { res.end(); } catch { /* 이미 닫힘 */ } return; }
  // 파일 오류 등은 code가 'ENOENT' 같은 글자라 상태 번호로 못 써요 → V1의 Bad만 그 번호, 나머지는 500
  const code = e instanceof Bad && Number.isInteger(e.code) ? e.code : 500;
  try { send(res, code, { error: e instanceof Bad ? e.message : '서버 오류' }); } catch { /* 이미 닫힘 */ }
}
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
    if (m) return api(req, res, [m[1], m[2]]).catch((e) => fail(res, e));
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
    return serveStatic(req, res, url.pathname);
  } catch (e) { return fail(res, e); }
}).listen(PORT, () => console.log(`V1 league dashboard on :${PORT}, data in ${DATA_DIR}`));
