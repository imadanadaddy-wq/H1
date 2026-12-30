// VCW 서버: 화면(public/)과 JSON API. 데이터는 DATA_DIR(Railway 볼륨)의 JSON 파일 하나하나.
// 2026-12-16 개편 (형): 허브(HERV DASH) 없이 VCW 하나. PC · TRACK · CAR 상태(NEW ~ KEEP GOING) · 새 고장 규칙.
// 허브 시절 서버는 archive/hub-era-2026-12-16/ 에 그대로 있어요.
// 2026-12-26 개편 (형 "hyeong AIO가 의도 그대로 플레이하게"): 게임 안의 일(맵 · 채널 · 파티 · 퀘스트 · 전직 · 메소)은 모두 hyeong AIO 루아가 정하고, VCW는 누구를 언제 켜고 끌지만 정해요.
// TRACK마다 「15작」(15에서 멈추고 72시간 대기 · 체크, 예전 그대로) 또는 「계속 키우기」. 디유 · VCW WORKER 시절의 사냥터 배정 · TRACK 설정 프로필은 archive/dieu-era-2026-12-26/ 에 있어요.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const AdmZip = require('adm-zip');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const API_TOKEN = process.env.API_TOKEN || '';
const Dead = require('./wipe.js')(DATA_DIR);   // 2026-12-26 한 번 비우기 + 영구 삭제한 밴 계정의 표시
const PUBLIC_DIR = path.join(__dirname, 'public');
const S = require('./public/schedule.js');   // 스케줄 규칙 (화면과 같은 파일)
const MAPS = require('./public/data/maps.json').maps;   // 맵 자료 (이름 · 몹)
const Stats = require('./stats.js');          // 하루 통계 · 제안 (형 2026-12-18 REPORT 탭)
// 리포에 있는 루아의 버전 (PC에 올린 루아가 이것보다 낮으면 화면에 "다시 올리기"로 보여요)
const LUA_LATEST = {};
for (const k of ['tower', 'check']) {
  try { const m = fs.readFileSync(path.join(__dirname, 'lua', 'vcw_' + k + '.lua'), 'utf8').match(/version\s*=\s*"([\d.]+)"/); if (m) LUA_LATEST[k] = m[1]; } catch { /* 없으면 안 보여 줌 */ }
}
const SCHEMA = '3';
let Raw = null;                                // 실시간 기록 (raw.js, init 뒤에)
let Talk = null;                               // 덤브액션: 대사 · 형 대사 · 배운 말 · 덤브 일지 (talk/store.js, init 뒤에)
const MAX_BODY = 10 * 1024 * 1024;
const DAY = 24 * 3600 * 1000;
const QUAR_MS = 7 * DAY;                      // 고장 난 COMPONENTS는 7일 격리
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.zip': 'application/zip', '.exe': 'application/vnd.microsoft.portable-executable' };

/* ---------- 저장 ---------- */
const COLLECTIONS = ['pcs', 'cars', 'components', 'tracks', 'faults', 'events', 'guests'];   // guests = VCW에 등록 안 하고 보고만 하는 캐릭터 (guestTick)
const db = {};
let settings = { start: 0, profiles: { grow: 'VCW 육성', check: 'VCW 체크' }, auto: {}, qwords: [], boxes: [] };   // qwords = 격리 문구, boxes = 최근 로그인 파란 창   // profiles = Violet 설정 프로필 이름 (화면에서 바꿈), auto = PC마다 자동 TRACK 최대 수
const file = (c) => path.join(DATA_DIR, c + '.json');
function save(c) { const tmp = file(c) + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db[c])); fs.renameSync(tmp, file(c)); }
function saveSettings() { const f = path.join(DATA_DIR, 'settings.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(settings)); fs.renameSync(f + '.tmp', f); }
// 하루 한 번 데이터 사본 (DATA_DIR/backups/YYYY-MM-DD, 7일치). 지우기를 잘못 눌러도 되돌릴 수 있게 (되돌리기는 backup/restore)
const DATA_FILES = () => [...COLLECTIONS.map((c) => c + '.json'), 'settings.json', 'talk.json'];
function copyData(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of DATA_FILES()) { const p = path.join(DATA_DIR, f); if (fs.existsSync(p)) fs.copyFileSync(p, path.join(dir, f)); }
}
function backupDaily(now = Date.now()) {
  const root = path.join(DATA_DIR, 'backups'), day = iso(now).slice(0, 10), dir = path.join(root, day);
  try {
    if (fs.existsSync(path.join(dir, 'cars.json'))) return;
    copyData(dir);
    const days = fs.readdirSync(root).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    for (const d of days.slice(0, -7)) fs.rmSync(path.join(root, d), { recursive: true, force: true });
    const extra = fs.readdirSync(root).filter((d) => d.startsWith('before-restore-')).sort();
    for (const d of extra.slice(0, -3)) fs.rmSync(path.join(root, d), { recursive: true, force: true });
  } catch (e) { console.error('backup:', e.message); }
}
// ---------- 행동 기록 (hyeong AIO가 보고와 함께, 형 2026-12-17: 꺼짐 원인 · 사냥 · 메소 · 성장 통계용) ----------
// 줄마다 시각을 서버 시계로 맞추고(PC 시계가 달라도) 그날(한국 날짜) 파일 logs/YYYY-MM-DD.jsonl에 3초마다 모아 붙여요.
// 지난 날짜는 .jsonl.gz로 압축, 30일 지나면 지워요. CAR마다 마지막 2분은 메모리에만 두고, 게임이 꺼지면 최근 일에 붙여요.
const LOG_DIR = path.join(DATA_DIR, 'logs'), LOG_DAYS = 30, TRAIL_MS = 2 * 60 * 1000;
const LOG_FLUSH_MS = Number(process.env.VCW_LOG_FLUSH_MS) || 3000;
const LOG_NUM = ['m', 'from', 'lv', 'exp', 'ep', 'meso', 'hp', 'mp', 'mg', 'eg', 'd', 'npc', 'ty', 'u', 'n', 'ch'], LOG_STR = ['k', 's', 'x', 'w', 'e', 'a'];
const trails = new Map();   // CAR 이름 → 마지막 2분 줄
let logBuf = new Map(), logTimer = null;
const kstDay = (t) => kst(t).toISOString().slice(0, 10);
function flushLogs() {
  logTimer = null;
  const buf = logBuf; logBuf = new Map();
  try { fs.mkdirSync(LOG_DIR, { recursive: true }); for (const [day, rows] of buf) fs.appendFileSync(path.join(LOG_DIR, day + '.jsonl'), rows.join('\n') + '\n'); }
  catch (e) { console.error('logs:', e.message); }
}
function takeLog(c, b, now) {
  const off = num(b.now) != null ? now - b.now : 0, trail = trails.get(c.name) || [], lab = labelOf(c);
  for (const L of b.log.slice(-300)) {
    if (!L || typeof L !== 'object' || typeof L.k !== 'string') continue;
    const at = Math.max(now - 30 * DAY, Math.min(now, num(L.t) != null ? L.t + off : now)), o = { at };   // 시각이 이상한 줄도 날짜로 읽히게 (30일 안으로)
    for (const k of LOG_NUM) if (num(L[k]) != null) o[k] = L[k];
    for (const k of LOG_STR) if (typeof L[k] === 'string') o[k] = L[k].slice(0, 120);
    if (typeof L.ok === 'boolean') o.ok = L.ok;                        // CC · 경로 · 프로필 만들기가 됐는지 (2026-12-18: 빠져 있었음)
    if (typeof L.p === 'string') o.p = L.p.slice(0, 60);              // 만든 설정 프로필 이름
    trail.push(o); stats.add(o, c.name, lab);
    const day = kstDay(at);
    if (!logBuf.has(day)) logBuf.set(day, []);
    logBuf.get(day).push(JSON.stringify({ ...o, at: iso(at), car: c.name, lab }));
    if (o.k === 'eva') ev('eva', who(c) + ' 회피 동작 시작 (' + (o.e === 'gm' ? 'GM' : o.e === 'force' ? '안 보이는 사람' : '사람 ' + (o.n != null ? o.n + '명' : '')) + ')', at);
  }
  const last = trail.length ? trail[trail.length - 1].at : now;
  trails.set(c.name, trail.filter((o) => o.at >= last - TRAIL_MS).slice(-80));
  if (!logTimer) logTimer = setTimeout(flushLogs, LOG_FLUSH_MS);
}
// hyeong AIO가 지금 하는 일 (보고의 doing: 멈춘 까닭 또는 조종하는 부분)
const DOING = { hunt: '사냥', frame: '준비', kpq_runner: 'KPQ', meso_farm: '메소 모으기', fm_buyer: '자유시장', paused: '멈춤 (F8)', off: '사냥 꺼짐', errors: '오류로 쉬는 중' };
// 최근 일에 붙일 한 줄 (한국 시간)
function lineText(o) {
  const t = kst(o.at).toISOString().slice(11, 19) + ' ';
  switch (o.k) {
    case 'map': return t + '맵 ' + o.m;
    case 'st': return t + '단계 ' + o.s;
    case 'lv': return t + '레벨 ' + o.lv;
    case 'die': return t + '죽음';
    case 'hit': return t + '큰 피해 ' + (o.d ?? '') + ' (HP ' + o.hp + '%)';
    case 'npc': return t + 'NPC ' + (o.npc ?? '?') + ' 대화' + (o.x ? ': ' + o.x : '');
    case 'box': return t + '알림창' + (o.x ? ': ' + o.x : '');
    case 'win': return t + '창 열림 ' + (o.w || '') + (o.u != null ? ' ' + o.u : '');
    case 'winx': return t + '창 닫힘 ' + (o.w || '') + (o.u != null ? ' ' + o.u : '');
    case 'eva': return t + '회피 동작 (' + (o.e || '') + (o.n != null ? ', ' + o.n + '명' : '') + ')';
    case 'hy': return t + 'hyeong AIO: ' + (DOING[o.s] || o.s || '준비');
    case 's': return t + '1분 기록: 레벨 ' + o.lv + ' · 경험치 ' + (o.ep ?? '?') + '% · 메소 ' + (o.meso ?? '?') + ' · 맵 ' + (o.m ?? '?') + ' · HP ' + (o.hp ?? '?') + '% · MP ' + (o.mp ?? '?') + '%';
    default: return t + o.k;
  }
}
function takeTrail(name) { const tr = trails.get(name); trails.delete(name); return tr && tr.length ? { trail: tr.map(lineText) } : null; }
// 지난 날짜 압축 · 30일 지난 것 지우기 (한 시간마다)
function logHousekeep(now = Date.now()) {
  let names; try { names = fs.readdirSync(LOG_DIR); } catch { return; }
  const today = kstDay(now), cut = kstDay(now - LOG_DAYS * 864e5);
  for (const f of names) {
    const m = /^(\d{4}-\d{2}-\d{2})\.jsonl(\.gz)?$/.exec(f);
    if (!m) continue;
    if (m[1] < cut) { fs.rmSync(path.join(LOG_DIR, f), { force: true }); continue; }
    if (!m[2] && m[1] < today && !fs.existsSync(path.join(LOG_DIR, f + '.gz'))) {
      const src = path.join(LOG_DIR, f), tmp = src + '.gz.tmp';
      require('stream').pipeline(fs.createReadStream(src), zlib.createGzip(), fs.createWriteStream(tmp), (e) => {
        if (e) { console.error('logs gzip:', e.message); fs.rmSync(tmp, { force: true }); return; }
        fs.renameSync(tmp, src + '.gz'); fs.rmSync(src, { force: true });
      });
    }
  }
}
// 하루 통계 (형 2026-12-18): 행동 기록 줄을 받을 때마다 stats.js가 더하고 1분마다 stats.json에. 파일이 없으면 쌓여 있는 행동 기록 30일치로 되살려요
const STATS_FILE = path.join(DATA_DIR, 'stats.json');
let stats = Stats.make();
function loadStats() {
  let take = (o) => stats.add(o, o.car, o.lab);
  try { stats = Stats.make(JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'))); if (stats.S.tv) return; take = (o) => stats.tick(o, o.car); } catch { /* 처음이거나 깨짐 → 행동 기록에서 */ }   // tv가 없으면 이동 · 사냥 시간만 쌓인 기록으로 한 번 채워요 (2026-12-19)
  for (const { day, gz } of logDays().reverse()) {
    try {
      const b = fs.readFileSync(path.join(LOG_DIR, day + '.jsonl' + (gz ? '.gz' : '')));
      for (const l of (gz ? zlib.gunzipSync(b) : b).toString('utf8').split('\n')) { if (!l) continue; try { const o = JSON.parse(l); o.at = ms(o.at); if (o.at) take(o); } catch { /* 깨진 줄 */ } }
    } catch (e) { console.error('stats ' + day + ':', e.message); }
  }
  stats.sweep(Date.now()); stats.S.tv = 1;
}
function saveStats(end) { stats.sweep(end ? null : Date.now()); if (!stats.take()) return; try { fs.writeFileSync(STATS_FILE + '.tmp', JSON.stringify(stats.S)); fs.renameSync(STATS_FILE + '.tmp', STATS_FILE); } catch (e) { console.error('stats:', e.message); } }
// 제안: 늘 지금 기록으로 다시 생각해요 (1분에 한 번). 아무것도 저절로 바꾸지 않아요. 형이 "나중에"를 누른 것은 7일 동안 숨김
const TIP_HIDE_MS = 7 * 864e5, STUCK_MIN = 30, LOST_MIN = 10;
const NO_EXP = ['paused', 'off', 'errors', 'kpq_runner', 'fm_buyer'];   // 경험치가 안 올라도 이상하지 않은 일
let tipsAt = 0, tipsVal = null;
// 굳은 게임 (2026-12-18 2-8-B: 10레벨 되자마자 3시간): Violet 목록에는 켜져 있는데 루아가 캐릭터 정보를 10분 넘게 안 보냄. 그때부터의 시각, 아니면 undefined
function lostAt(c, now) {
  if (!c.run_since || !(now - ms(c.seen_at) < 120000)) return undefined;
  const t = Math.max(ms(c.run_since), c.work_at ? ms(c.work_at) : 0); return now - t >= LOST_MIN * 60000 ? iso(t) : undefined;
}
function tips(now = Date.now()) {
  if (tipsVal && now - tipsAt < 60000) return tipsVal;
  // 멈춘 봇: 게임은 켜져 있는데 응답이 없거나(lostAt), 전직 뒤 경험치가 30분 넘게 안 오름 (hyeong AIO가 먼 길을 가기도 해서)
  const lost = db.cars.filter((c) => lostAt(c, now)).map((c) => ({ lab: labelOf(c) || c.name, lv: c.level, map: c.stage === 'field' ? c.map : null, min: Math.round((now - ms(lostAt(c, now))) / 60000), lost: true }));
  const stuck = db.cars.filter((c) => c.stage === 'field' && now - ms(c.seen_at) < 120000 && c.level >= 10 && c.job >= 100 && !NO_EXP.includes(c.doing)).map((c) => [c, stats.last.get(c.name)])
    .filter(([, q]) => q && q.eg != null && now - q.at < 180000 && q.at - q.up >= STUCK_MIN * 60000).map(([c, q]) => ({ lab: labelOf(c) || c.name, lv: c.level, map: c.map, min: Math.round((now - q.up) / 60000) }));
  const x = { maps: MAPS, stuck: [...lost, ...stuck], tracks: db.tracks.map((t) => [code(t), t.cars.filter((n) => !n).length]).filter(([, n]) => n), free: db.cars.filter((c) => c.state === 'NEW' && !c.stopped_at && !seatOf(c.name)).length };
  const hid = settings.tips_hidden || {}, sum = stats.sum(7, now), rows = Stats.perf(sum, [...new Set([...Object.keys(sum.maps), ...Object.keys(sum.crowd)])]).rows, list = Stats.suggest(rows, x), perf = {};
  for (const id in rows) { const r = rows[id]; if (r.min >= 5 || r.crowd || r.die) perf[id] = { min: r.min, exph: r.exph, mesoh: r.mesoh, die: r.die, crowd: r.crowd }; }
  tipsAt = now; tipsVal = { list: list.filter((t) => !(now - hid[t.id] < TIP_HIDE_MS)), hidden: list.filter((t) => now - hid[t.id] < TIP_HIDE_MS).length, perf };
  return tipsVal;
}
function reportOf(day, now = Date.now()) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : kstDay(now), r = Stats.report(stats, d, (k) => db.cars.filter((c) => c.at15 && kstDay(ms(c.at15)) === k).length), t = tips(now);
  r.maps.forEach((m) => { m.name = (MAPS[m.id] || {}).n || '맵 ' + m.id; });
  return { ...r, today: kstDay(now), rec: settings.rec !== false, tips: t.list, hidden: t.hidden };
}
function logDays() {
  let names; try { names = fs.readdirSync(LOG_DIR); } catch { return []; }
  const out = [];
  for (const f of names) { const m = /^(\d{4}-\d{2}-\d{2})\.jsonl(\.gz)?$/.exec(f); if (m) { try { out.push({ day: m[1], gz: !!m[2], size: fs.statSync(path.join(LOG_DIR, f)).size }); } catch { /* 지워지는 중 */ } } }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}
function serveLog(res, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return send(res, 404, { error: '날짜가 필요해요 (YYYY-MM-DD)' });
  if (day === kstDay(Date.now())) flushLogs();
  for (const [ext, type] of [['.jsonl.gz', 'application/gzip'], ['.jsonl', 'application/x-ndjson']]) {
    const f = path.join(LOG_DIR, day + ext);
    if (!fs.existsSync(f)) continue;
    res.writeHead(200, { ...SECURITY, 'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="vcw-log-' + day + ext + '"' });
    return fs.createReadStream(f).pipe(res);
  }
  return send(res, 404, { error: '그날 기록이 없어요' });
}

let logDaysAt = 0, logDaysVal = [];
function logDaysCached() { if (Date.now() - logDaysAt > 60000) { logDaysVal = logDays(); logDaysAt = Date.now(); } return logDaysVal; }
function backups() {
  try { return fs.readdirSync(path.join(DATA_DIR, 'backups')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse(); } catch { return []; }
}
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
    try { const f = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'settings.json'), 'utf8')); settings = { ...settings, ...f, profiles: { ...settings.profiles, ...(f.profiles || {}) } }; } catch { /* 기본값 */ }
  }
  S.setTerms(settings);
  // 이름표(1-1-A)가 없던 TRACK: 지금 앉은 CAR에 자리 글자를 그대로 붙여요
  let moved = false;
  for (const t of db.tracks) {
    if (t.entered != null) continue;
    t.entered = 0; moved = true;
    t.cars.forEach((n, i) => { const c = n && find('cars', n); if (c && !c.home) { c.home = t.name; c.letter = S.SEATS[i]; t.entered = Math.max(t.entered, i + 1); } });
  }
  if (moved) { save('tracks'); save('cars'); }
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
// 최근 일 (형 2026-12-17: 일어나서 밤사이 일을 한눈에): 켜기 · 끄기 · 15 · 확인 필요 · 격리 · 타워 끊김. 계정 이메일은 가려서
let evTimer = null;
// 최근 일 등에 쓰는 CAR 이름 (형 2026-12-17: Violet 프로필 이름으로): 자리 이름표(1-1-A) → Violet 프로필 이름 → 서버 이름(P번호). 이메일은 가려요
const pnameOf = (c) => { const p = violetSnap && c.violet_id != null ? violetSnap.profiles.find((x) => x.id === c.violet_id) : null; return p && p.name ? p.name : null; };
const who = (c) => { if (!c) return '?'; const n = labelOf(c) || pnameOf(c) || c.name; return String(n).includes('@') ? mask(n) : n; };
function ev(kind, text, now = Date.now(), extra = null) {
  db.events.unshift({ at: iso(now), kind, text: str(text, 200), ...(extra || {}) });
  if (db.events.length > 1000) db.events.length = 1000;
  if (!evTimer) evTimer = setTimeout(() => { evTimer = null; save('events'); }, 3000);
}

/* ---------- 관계 ---------- */
const seatOf = (car) => { for (const t of db.tracks) { const i = t.cars.indexOf(car); if (i >= 0) return { track: t, seat: i }; } return null; };
const trackOfComp = (comp) => db.tracks.find((t) => t.component === comp) || null;
const quarantined = (p, now = Date.now()) => ms(p.quarantine_until) > now;
const canRun = (c) => !!c && S.RUNNING.includes(c.state) && !c.stopped_at;
// 하루 추가 플레이 (형 2026-12-18): 15를 찍은 CAR(WAIT · SPARE · HOLD)가 다음 UTC 날부터, 72시간이 될 때까지만("추가플레이도 72시간이 될 때까지만") 자기 TRACK에서. 시간표는 schedule.js
// 15를 찍은 뒤 고장으로 새로 짠 TRACK이면 쉬어요 (옛 심장을 같이 쓰던 CAR라, 허가 대기와 같은 까닭)
const canExtra = (c, now) => S.EXTRA.states.includes(c.state) && !!c.at15 && iso(ms(c.at15)).slice(0, 10) < iso(now).slice(0, 10) && extraEnd(c, now) > 0 && c.violet_id != null && !c.stopped_at && !c.attention && !c.off && !c.check_req;
const extraEnd = (c, now) => (ms(c.at15) + S.WAIT_MS - Math.floor(now / DAY) * DAY) / HOUR;   // 72시간이 되는 때: 오늘(UTC) 몇 시 (하루 안에서는 늘 같은 값이라 시간표가 안 흔들려요)
const extrasOf = (t, now) => db.cars.filter((c) => c.home === t.name && canExtra(c, now) && !t.cars.includes(c.name) && !(ms(t.restarted_at) > ms(c.at15))).map((c) => c.name);
const schedOf = (tracks, now) => S.build(tracks.map((t) => ({ ...t, does: modeOf(t) })), (n) => canRun(find('cars', n)), now, (t) => extrasOf(t, now).map((n) => ({ car: n, until: extraEnd(find('cars', n), now) })));
// 앉아 있는 TRACK, 자리가 없으면 추가 플레이를 하는 자기 TRACK
const trackOf = (c, now = Date.now()) => { const s = seatOf(c.name), t = !s && c.home && canExtra(c, now) ? find('tracks', c.home) : null; return s ? s.track : t && extrasOf(t, now).includes(c.name) ? t : null; };
const code = (t) => (t.pc ? t.pc + '-' + t.slot : t.name);
// TRACK이 하는 일 (형 2026-12-26 "15레벨작은 좀 하기는 해야"): '15' = 15를 찍으면 멈추고 72시간 (WAIT · SPARE), 'keep' = 그 자리에서 계속 키우기 (KEEP GOING).
// TRACK에 정한 것이 없으면(t.mode 없음) 전체 설정(settings.mode, 기본 15작)을 따라요
const MODES = ['15', 'keep'], defMode = () => (settings.mode === 'keep' ? 'keep' : '15'), modeOf = (t) => t.mode || defMode();
// 도는 자리 수: 15작은 넷(6시간쯤씩), 계속 키우기는 셋(8시간쯤씩, 형 2026-12-26). 셋이 도는 TRACK의 D는 대기: 지우지 않고 앉혀 두고, A~C가 비면 먼저 들어가요 (이름표는 그대로)
const seatsOf = (t) => S.seatsOf({ does: modeOf(t) }), full = (t) => t.cars.slice(0, seatsOf(t)).every(Boolean);
function pullUp(t) {
  const n = seatsOf(t), i = t.cars.findIndex((x, k) => k < n && !x), k = t.cars.findIndex((x, j) => j >= n && x && canRun(find('cars', x))); if (i < 0 || k < 0) return null;
  const c = find('cars', t.cars[k]); t.cars[i] = c.name; t.cars[k] = ''; ev('track', who(c) + ' 대기하다가 ' + S.SEATS[i] + ' 자리로', Date.now()); save('tracks'); return c;
}
// 출격할 NEW: 쉬고 있는 NEW (어느 TRACK에도 없고 허가 대기도 아닌 것), 먼저 넣은 순서
function freeNew(skip = new Set()) {
  return db.cars.filter((c) => c.state === 'NEW' && !c.stopped_at && !c.ext_run && !c.attention && !c.off && !skip.has(c.name) && !seatOf(c.name))
    .sort((a, b) => (b.violet_id != null) - (a.violet_id != null) || ms(a.made_at) - ms(b.made_at) || a.name.localeCompare(b.name));
}
// 떠난 CAR의 자리를 쉬는 NEW가 이어받아요 (없으면 비워 둠)
function nextIn(s, name) { s.track.cars[s.seat] = ''; const wait = pullUp(s.track); if (wait) return wait; const next = freeNew(new Set([name]))[0]; if (next) enter(s.track, s.seat, next); else s.track.cars[s.seat] = ''; return next; }
// 대체 COMPONENTS: 어느 TRACK에도 없고, 격리 중도 아니고, 격리 해제일 확인도 끝난 것. 한 번 고장 난 것(B-월.일)은 맨 뒤 (형 2026-12-16)
function freeComponents(now = Date.now()) {
  const held = rcHeld();
  return db.components.filter((p) => !trackOfComp(p.name) && !quarantined(p, now) && !held.has(p.name))
    .sort((a, b) => (a.b_mark ? 1 : 0) - (b.b_mark ? 1 : 0) || ms(a.made_at) - ms(b.made_at) || a.name.localeCompare(b.name));
}
// 형 2026-12-17: 화면 · 기록에 보이는 시간은 한국 시간 (시간표 계산은 UTC 하루 그대로)
const KST_MS = 9 * 3600 * 1000, kst = (t) => new Date(new Date(t).getTime() + KST_MS);
const bMark = (t) => { const d = kst(t); return 'B-' + (d.getUTCMonth() + 1) + '.' + d.getUTCDate(); };   // 형: B-12.16 (연도 없음, 한국 날짜)
function nextSlot(pc) { const used = new Set(db.tracks.filter((t) => t.pc === pc).map((t) => t.slot)); let n = 1; while (used.has(n)) n++; return n; }
function nextTrackName() { let n = 1; const used = new Set(db.tracks.map((t) => t.name)); while (used.has('T' + n)) n++; return 'T' + n; }
// 형 (2026-12-16): Violet 프로필 이름 = 자리 코드. TRACK 코드 + 그 TRACK에 들어온 순서 글자 (A~D 다음에 들어오면 E, F …)
// 서버가 기억하고, TRACK 코드가 바뀌면(PC 옮김 등) 타워가 이름을 다시 바꿔요
const letterOf = (n) => { let out = ''; while (n > 0) { n--; out = String.fromCharCode(65 + (n % 26)) + out; n = Math.floor(n / 26); } return out; };
const labelOf = (c) => { if (c && c.guest) return c.char || '프로필 ' + c.guest; const t = c && c.home ? find('tracks', c.home) : null; return t && c.letter ? code(t) + '-' + c.letter : null; };
function enter(t, i, c) { t.cars[i] = c.name; t.entered = (t.entered || 0) + 1; c.home = t.name; c.letter = letterOf(t.entered); }
const ready = (c) => c.violet_id != null || !!c.secret;   // 프로필이 있거나 만들 수 있는 CAR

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
// 형 (2026-12-16): 15작 TRACK에서 NEW가 15를 찍으면 → 그 TRACK에서 먼저 찍은 4개는 WAIT, 그 뒤는 SPARE.
// 시각을 남기고(72시간), 그 자리는 쉬고 있는 NEW가 영구히 이어받아요 (남은 시간을 그대로 달림).
function reachLevel(name, level, now = Date.now()) {
  const c = need('cars', name, 'CAR');
  c.level = int(level, 0, 300, c.level || 0);
  const out = { ok: true, name, level: c.level, state: c.state };
  if (c.state === 'NEW' && c.level >= 15) {
    const s = seatOf(name);
    c.at15 = iso(now); stats.done(name, now);
    if (s && modeOf(s.track) === 'keep') { c.state = out.state = 'KEEP GOING'; out.track = code(s.track); ev('lv15', who(c) + ' 15 → 그 자리에서 계속 키워요', now); save('cars'); return out; }
    if (s && s.track.waits.length < 4) { c.state = 'WAIT'; c.wait_track = s.track.name; s.track.waits.push(name); }
    else c.state = 'SPARE';
    if (s) {
      const next = nextIn(s, name);
      out.replaced_by = next ? next.name : null;
      out.track = code(s.track);
    }
    out.state = c.state;
    ev('lv15', who(c) + ' 15 → ' + c.state + (s ? ', 자리는 ' + (out.replaced_by ? who(find('cars', out.replaced_by)) : '비었어요 (쉬는 NEW 없음)') : ''), now);
    save('tracks');
  }
  save('cars');
  return out;
}
// 손으로 상태 바꾸기 (RUN → FINISH는 목표 퀘스트를 다 끝내면 저절로, goalCheck). 달리지 않는 상태가 되면 그 자리는 비워요
function setState(list, state) {
  if (!S.STATES.includes(state)) throw new Bad('모르는 상태: ' + state);
  const now = Date.now();
  for (const n of names(list)) {
    const c = need('cars', n, 'CAR');
    if (state === 'OUT') goOut(c, now); else { c.state = state; delete c.rc; }
    if ((state === 'WAIT' || state === 'SPARE') && !c.at15) c.at15 = iso(now);
    if (state !== 'HOLD') delete c.hold_until;
    if (state === 'RUN' && S.goalDone(c, settings.gfa)) c.past_goal = true; else delete c.past_goal;   // 다 끝낸 것을 형이 다시 RUN으로: 저절로 FINISH로 돌리지 않아요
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
// PC에 TRACK을 n개 만들어요: 하나마다 쉬고 있는 NEW 4개(계속 키우기면 3개) + 대체 COMPONENTS 1개 (깨끗한 것 먼저, B 표시는 맨 뒤)
function buildTracks(pcNo, count) {
  const pc = int(pcNo, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  need('pcs', String(pc), 'PC');
  const n = int(count, 1, 200, 1), made = [];
  let short = null;
  for (let k = 0; k < n; k++) {
    const comp = freeComponents()[0];
    if (!comp) { short = '쉬는 COMPONENTS가 없어요'; break; }
    const cars = freeNew().slice(0, seatsOf({}));
    if (!cars.length) { short = '쉬는 NEW CAR가 없어요'; break; }
    const t = { name: nextTrackName(), pc, slot: nextSlot(pc), cars: ['', '', '', ''], component: comp.name, waits: [], entered: 0, made_at: iso(Date.now()) };
    cars.forEach((c, i) => enter(t, i, c));
    db.tracks.push(t); made.push(code(t));
  }
  save('tracks'); save('cars');
  return { ok: true, made, short };
}
// TRACK 고치기: PC 옮기기, COMPONENTS 바꾸기, 15작 / 계속 키우기
function editTrack(r) {
  const t = need('tracks', str(r.name), 'TRACK');
  if (r.pc !== undefined) {
    const pc = r.pc === '' || r.pc == null ? null : int(r.pc, 1, 9999, null);
    if (pc) need('pcs', String(pc), 'PC');
    if (pc !== t.pc) { t.pc = pc; t.slot = pc ? nextSlot(pc) : null; }
  }
  if (r.mode !== undefined) {
    const m = str(r.mode, 10); if (m && !MODES.includes(m)) throw new Bad('할 일은 15 · keep · 빈칸(전체 설정대로)');
    if (m) t.mode = m; else delete t.mode;
    ev('track', code(t) + ' ' + (modeOf(t) === 'keep' ? '계속 키우기' : '15작') + (m ? '' : ' (전체 설정대로)'), Date.now());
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
    const rest = ['WAIT', 'HOLD', 'SPARE'].includes(c.state), keep = modeOf(t) === 'keep';
    if (rest && c.state !== 'SPARE' && !keep) throw new Bad(name + '는 ' + c.state + '라 달릴 수 없어요 (「계속 키우기」 TRACK에는 앉힐 수 있어요)');
    const s = seatOf(name);
    if (s && !(s.track === t && s.seat === i)) throw new Bad(name + '는 이미 ' + code(s.track) + '-' + S.SEATS[s.seat] + '에 있어요');
    if (rest && keep) { c.state = 'KEEP GOING'; delete c.hold_until; delete c.check_req; }   // 쉬던 15레벨을 이어서 키우기
    else if (c.state === 'SPARE') c.state = 'RUN';   // SPARE를 TRACK에 넣으면 RUN으로 달려요 (형 2026-12-16: WAIT가 RUN이 못 된 자리를 SPARE로)
    if (t.cars[i] !== name) enter(t, i, c);
  } else t.cars[i] = '';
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
    const sched = schedOf([t], now);
    const named = body.car ? str(body.car, 200) : '';
    // 이름을 준 CAR(격리 = 정지된 CAR)는 자리에 없어도(WAIT 등) 그 CAR가 OUT, 아니면 지금 달리던 CAR
    const runner = named && find('cars', named) ? named : (S.running(sched, t, now, (n) => find('cars', n)) || {}).car || null;
    if (runner && !t.cars.includes(runner)) { goOut(find('cars', runner), now); rec.out = runner; }
    for (const n of t.cars.filter(Boolean)) {
      const c = find('cars', n); if (!c) continue;
      if (n === runner) { goOut(c, now); rec.out = n; }
      else { c.stopped_at = iso(now); c.stopped_why = '고장 ' + rec.track; rec.stopped.push(n); }
    }
    if (rec.out) rec.out_label = who(find('cars', rec.out));   // CAR를 지운 뒤에도 기록에 이름이 남게
    t.cars = ['', '', '', ''];
    t.waits = [];
    freeNew().filter(ready).slice(0, seatsOf(t)).forEach((c, i) => enter(t, i, c));
    if (t.auto) t.forming = !full(t);   // 자동 TRACK은 다시 4개가 모이고 프로필이 다 있으면 달려요
    rec.new_cars = t.cars.filter(Boolean);
    const next = freeComponents(now)[0];
    t.component = next ? next.name : '';
    rec.new_component = t.component || null;
    t.restarted_at = iso(now);
  }
  db.faults.unshift(rec);
  if (db.faults.length > 2000) db.faults.length = 2000;
  ev('fault', (rec.track || '') + ' ' + rec.why + (rec.out ? ' · OUT ' + who(find('cars', rec.out)) : '') + (rec.component ? ' · COMPONENTS 7일 격리' : '') + (rec.stopped.length ? ' · 허가 대기 ' + rec.stopped.length : '') + (rec.track ? ' · 새 COMPONENTS ' + (rec.new_component || '없음') : ''), now);
  ['cars', 'components', 'tracks', 'faults'].forEach(save);
  return { ok: true, fault: rec };
}

// 형 (2026-12-17): 격리 = 그 계정이 정지됨. CAR는 OUT, COMPONENTS 7일 격리, 같은 TRACK 나머지는 허가 대기, TRACK은 다른 COMPONENTS와 쉬는 CAR로 다시 채움
function quarantineCar(name, why, now = Date.now()) {
  const c = need('cars', str(name, 200), 'CAR');
  delete c.attention;
  // 자리에 없으면 그 CAR가 마지막에 쓰던 COMPONENTS로 달리는 TRACK. 모르면 자기 TRACK인데, 허가 대기라면 그 TRACK은 이미 새로 짠 것이라 안 건드려요
  const s = seatOf(c.name), comp = s ? null : compOf(c), t = s ? s.track : comp ? trackOfComp(comp.name) : c.home && !c.stopped_at ? find('tracks', c.home) : null;
  if (t) return reportFault({ track: t.name, car: c.name, why: why || '격리' }, now);
  goOut(c, now); save('cars');
  if (comp && !quarantined(comp, now)) { comp.quarantine_until = iso(now + QUAR_MS); comp.b_mark = bMark(now); save('components'); }
  const rec = { at: iso(now), track: null, component: comp ? comp.name : null, why: why || '격리', out: c.name, out_label: who(c), stopped: [], new_cars: [], new_component: null };
  db.faults.unshift(rec); save('faults');
  ev('fault', rec.why + ' · OUT ' + who(c), now);
  return { ok: true, fault: rec };
}
// 그 CAR가 마지막에 쓰던 COMPONENTS = Violet 프로필에 붙어 있는 프록시 (타워 목록에서). 모르면 null
function compOf(c) {
  const vs = violetSnap, p = vs && c.violet_id != null && vs.profiles.find((x) => x.id === c.violet_id), x = p && p.proxy_id && vs.proxies.find((y) => y.id === p.proxy_id);
  return x ? find('components', x.ip + ':' + x.port) : null;
}
// Violet 웹에 정지로 나온 계정 (형 2026-12-18, 2-3-B: 루아가 먼저 멈춰서 파란 창 글이 안 옴): 바로 격리하고 TRACK은 새 COMPONENTS · 새 CAR로.
// 에이전트 0.1.6이 1분마다 목록 전체와, 켜기 전에 그 줄을 읽어 보내요. until = "2026-12-18 18:57:00" (UTC) 또는 unknown.
// 10분에 5개를 넘으면 자동 격리를 멈추고 형에게 물어요 (화면을 잘못 읽었을 때 모두 격리되지 않게)
const STOP_BURST = 5, STOP_WINDOW_MS = 10 * 60 * 1000, LONG_WORD = 8;
let stopTimes = [];
const longWords = () => (settings.qwords || []).map((x) => String(x).toLowerCase()).filter((x) => x.length >= LONG_WORD);   // 짧은 문구는 이름 · 이메일에도 들어 있어서 파란 창에만
function webStop(c, until, now = Date.now()) {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(until || ''), end = m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]) : 0;
  if (c && c.state === 'OUT' && end > now && ms(c.out_until) !== end) { c.out_until = iso(end); save('cars'); }   // 격리된 계정이 언제 풀리는지 (격리 해제일 확인이 그보다 먼저 켜지 않게)
  if (!c || KPQ_NO.includes(c.state) || (end && end <= now)) return null;
  const free = end ? kst(end).toISOString().slice(5, 16).replace('-', '.').replace('T', ' ') + '에 풀림' : '풀리는 때 모름';
  stopTimes = stopTimes.filter((t) => now - t < STOP_WINDOW_MS);
  if (stopTimes.length >= STOP_BURST) {
    const why = '정지 (Violet, ' + free + '). 한꺼번에 여러 개라 자동 격리는 멈췄어요' + (m ? ' ' + [m[2], m[3], m[1]].join('/') + ' ' + m[4] + ':' + m[5] + ' UTC' : '');
    if (!c.attention || c.attention.why !== why) { c.attention = { at: iso(now), why }; ev('attn', who(c) + ' 확인 필요 · ' + why, now); save('cars'); }
    return null;
  }
  stopTimes.push(now);
  const out = quarantineCar(c.name, '정지 (Violet, ' + free + ')', now);
  if (end && c.state === 'OUT') { c.out_until = iso(end); save('cars'); }
  return out;
}
// 줄 이름 → CAR: 타워 목록에 그 이름의 프로필이 딱 하나일 때만
function carByProfileName(name) { const hit = violetSnap && name && !name.includes('*') ? violetSnap.profiles.filter((p) => p.name === name) : []; return hit.length === 1 ? carByVid(hit[0].id) : null; }
// 로그인 화면 파란 창: 형이 넣은 격리 문구가 들어 있으면 바로 격리, 아니면 "확인 필요" (형 2026-12-17: 그 전엔 확인 필요)
function loginBox(c, text, now) {
  text = str(text, 300);
  if (!text) return;
  settings.boxes = [{ at: iso(now), car: c.name, label: labelOf(c), text }, ...(settings.boxes || [])].slice(0, 50);
  saveSettings();
  if (rcOn(c)) return rcBox(c, text, now);      // 격리 해제일 확인 중
  if (c.state === 'OUT') return;                // 이미 격리된 계정이 같은 글을 또 보낸 것
  const low = text.toLowerCase();
  const hit = (settings.qwords || []).find((w) => w && low.includes(String(w).toLowerCase()));
  if (hit) return quarantineCar(c.name, '로그인 파란 창: ' + text.slice(0, 80), now);
  c.attention = { at: iso(now), why: '로그인 파란 창: ' + text.slice(0, 120) };
  ev('attn', who(c) + ' 확인 필요 · ' + c.attention.why, now);
  save('cars');
}

/* ---------- 격리 해제일 확인 ---------- */
// 형 (2026-12-18): "격리된 계정은 격리된 프록시로 격리 해제일에 한 번 더 체크하고, 영구정지면 아예 삭제까지" · "VCW와 Violet 모두에서 삭제".
// OUT CAR마다 c.rc = { comp, due, at?, miss?, end?, text?, why? }. COMPONENTS 격리가 풀리면(정지가 더 길면 그때) 그 COMPONENTS로 딱 한 번 켜서 로그인해 봐요:
// 로그인됨 → 허가 대기 (형이 정함) · 풀리는 때가 적힌 정지 → 그때 다시 · 영구정지 → 타워가 Violet 프로필을 지우고(0.4.0) VCW에서도 지움 · 그 밖 → 안 지우고 형에게.
// 영구정지 글은 12-18까지 본 적이 없어서, 처음 보는 글은 형이 "맞음"을 눌러야 지우고 그 뒤로 같은 글이면 저절로 지워요 (settings.perm, 서버 볼륨에만).
// 끝날 때까지 그 COMPONENTS는 다른 TRACK에 안 줘요. 한 번에 하나만, 켜기는 그 CAR의 PC 에이전트로 (육성 설정 프로필: TRACK의 자기 프로필은 지금 다른 봇이 써서)
const RC_RUN_MS = Number(process.env.VCW_RC_RUN_MS) || 6 * 60 * 1000, RC_GAP_MS = Number(process.env.VCW_RC_GAP_MS) || 10 * 60 * 1000, RC_MISS = 3;
const rcOn = (c) => !!(c.rc && c.rc.at);   // 지금 확인하러 켠 것
const rcHeld = () => new Set(db.cars.filter((c) => c.state === 'OUT' && c.violet_id != null && c.rc && c.rc.end !== 'delete').map((c) => c.rc.comp));
function goOut(c, now) { if (c.state !== 'OUT') c.out_from = c.state; c.state = 'OUT'; c.out_at = iso(now); for (const k of ['rc', 'out_until', 'hold_until', 'off', 'kill', 'fix']) delete c[k]; }
const noMail = (t) => String(t || '').replace(/\S+@\S+/g, '***');
// 글의 지문: 계정 이름표 · 캐릭터 이름 · 이메일 · 숫자를 뺀 글자만. 똑같을 때만 같은 글로 봐요
function rcSig(c, text) {
  let s = noMail(text).toLowerCase();
  for (const x of [labelOf(c), pnameOf(c), c.char]) if (x) s = s.split(String(x).toLowerCase()).join(' ');
  return s.replace(/[^\p{L}]+/gu, ' ').trim().slice(0, 300);
}
const boxEnd = (text) => { const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})/.exec(text || ''); return m ? Date.UTC(m[3], m[1] - 1, m[2], m[4], m[5]) : 0; };   // "You can log in after 12/18/2026 18:53 UTC"
const kstText = (t) => kst(t).toISOString().slice(5, 16).replace('-', '.').replace('T', ' ');
function rcNote(c, after) { const f = db.faults.find((x) => x.out === c.name); if (f) { f.out_label = f.out_label || who(c); f.after = after; save('faults'); } }
function rcEnd(c, end, why, text, now) {
  const { comp, due } = c.rc; c.rc = { comp, due, end, why, end_at: iso(now), ...(text ? { text: noMail(text).slice(0, 300) } : {}) };
  ev(end === 'delete' ? 'fault' : 'attn', who(c) + ' 격리 해제일 확인: ' + why, now); save('cars');
}
function rcLater(c, end, now) {   // 아직 기간 정지: 풀리고 5분 뒤에 다시
  c.out_until = iso(end); c.rc = { comp: c.rc.comp, due: iso(end + 5 * 60000), still: iso(now) };
  ev('fault', who(c) + ' 격리 해제일 확인: 아직 정지 (' + kstText(end) + '에 풀림) → 그때 다시 확인', now); rcNote(c, '아직 정지, ' + kstText(end) + ' 뒤 다시 확인'); save('cars');
}
function rcBox(c, text, now) {
  const end = boxEnd(text), sig = rcSig(c, text);
  if (end > now) return rcLater(c, end, now);
  if (!end && sig && (settings.perm || []).includes(sig)) return rcEnd(c, 'delete', '영구정지 → 지워요', text, now);
  rcEnd(c, 'ask', '이 글이 영구정지인지 봐 주세요 (고장 탭)', text, now);
}
function rcStopped(c, until, text, now) {   // 에이전트가 Violet 목록에서 정지를 보고 안 누름
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(until || ''), end = m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]) : 0;
  if (end > now) return rcLater(c, end, now);
  if (text) rcBox(c, text, now); else rcEnd(c, 'ask', 'Violet 목록에 정지로 나오는데 풀리는 때가 없어요. 영구정지인지 봐 주세요 (고장 탭)', null, now);
}
function rcMiss(c, err, text, now) {   // 켜기를 못 눌렀음 (로그인은 안 했음): 10분 뒤 다시, 세 번이면 형에게
  if (!rcOn(c) || /답 없음/.test(err || '')) return;   // 답이 없으면 눌렀을 수도 있어서 6분을 기다려요
  const miss = (c.rc.miss || 0) + 1;
  if (miss >= RC_MISS && text && (settings.perm || []).includes(rcSig(c, text))) return rcEnd(c, 'delete', '영구정지 → 지워요', text, now);
  if (miss >= RC_MISS) return rcEnd(c, text ? 'ask' : 'unclear', '켜지 못했어요 (' + err + ')', text, now);
  c.rc = { comp: c.rc.comp, due: iso(now + RC_GAP_MS), miss }; save('cars');
}
function rcOk(c, now) {   // 로그인됨: 바로 끄고(아래 타워 · hyeong AIO 답이 자리 없는 CAR로 봄) 형이 정할 때까지 허가 대기
  c.state = c.out_from && c.out_from !== 'OUT' ? c.out_from : c.at15 ? 'SPARE' : 'NEW'; c.stopped_at = iso(now); c.stopped_why = '격리 해제일 확인: 로그인돼요';
  for (const k of ['rc', 'out_at', 'out_until', 'out_from', 'attention']) delete c[k];
  rcNote(c, '정지 풀림 → 허가 대기'); ev('track', who(c) + ' 격리 해제일 확인: 로그인돼요 → 허가 대기 (고장 탭에서 정해 주세요)', now); save('cars');
}
// 형이 누름: 영구정지 맞음(지우기) / 다시 확인
function rcAct(name, what, now = Date.now()) {
  const c = need('cars', str(name, 200), 'CAR');
  if (c.state !== 'OUT' || !c.rc || !['ask', 'unclear'].includes(c.rc.end)) throw new Bad('지금 정할 것이 없는 CAR예요. 화면을 새로 고쳐 주세요', 409);
  if (what === 'delete') {
    if (c.rc.end !== 'ask') throw new Bad('정지 글을 못 본 계정은 지우지 않아요');
    const sig = rcSig(c, c.rc.text); if (sig) { settings.perm = [...new Set([sig, ...(settings.perm || [])])].slice(0, 50); saveSettings(); }
    rcEnd(c, 'delete', '영구정지 → 지워요 (형이 확인)', c.rc.text, now);
  } else if (what === 'again') { c.rc = { comp: c.rc.comp, due: iso(now) }; save('cars'); }
  else throw new Bad('what은 delete 또는 again');
  return { ok: true };
}
// 타워 연락 때마다: 계획 → 시간 넘김 → 지우기 → 하나 켜기
function recheckTick(x, now) {
  const { drives, profiles, ops } = x, wait = (c, why) => { if (c.rc.wait !== why) c.rc.wait = why; };
  for (const c of db.cars) {
    if (c.state !== 'OUT') continue;
    if (!c.rc && c.violet_id != null) {
      const f = db.faults.find((y) => y.out === c.name), own = compOf(c), comp = (f && f.component) || (own && own.name); if (!comp) continue;
      const p = find('components', comp); c.rc = { comp, due: iso(Math.max(ms(c.out_at) + QUAR_MS, p ? ms(p.quarantine_until) : 0, c.out_until ? ms(c.out_until) + 5 * 60000 : 0)) };
    }
    if (rcOn(c) && now - ms(c.rc.at) > RC_RUN_MS) rcEnd(c, 'unclear', '켰는데 로그인도 안내 글도 없었어요', null, now);
  }
  const gone = [];
  for (const c of db.cars) {
    if (c.state !== 'OUT' || !c.rc || c.rc.end !== 'delete') continue;
    const prof = c.violet_id != null ? profiles.get(c.violet_id) : null;
    if (!prof) { gone.push(c); continue; }
    if (prof.running) { const o = opSend(c, 'stop', 'stop|' + c.name + '|del', now); if (o) ops.push({ op: 'terminate', key: o.key, car: c.name, label: who(c), profile_id: c.violet_id }); continue; }
    if (!towerAtLeast(x.v, '0.4.0')) { wait(c, '타워 루아 0.4.0을 Violet에 올려 주시면 지워요'); continue; }
    wait(c, '지우는 중');
    const o = opSend(c, 'del', 'delete|' + c.name + '|' + c.rc.end_at, now); if (o) ops.push({ op: 'delete', key: o.key, car: c.name, label: who(c), profile_id: c.violet_id, pname: prof.name });
  }
  for (const c of gone) {
    const label = who(c); rcNote(c, '영구정지 → VCW · Violet에서 지움 ' + kstText(now));
    db.tracks.forEach((t) => { t.waits = (t.waits || []).filter((n) => n !== c.name); }); db.cars = db.cars.filter((y) => y !== c);
    ev('fault', label + ' 영구정지 → VCW와 Violet에서 지웠어요', now); save('tracks');
  }
  if (settings.nostop || db.cars.some(rcOn)) return;   // 한 번에 하나. 끄기를 멈춰 둔 동안에는 켜지 않아요 (끌 수 없어서)
  const grow = settings.profiles.grow, usedPx = new Set([...profiles.values()].filter((p) => p.running).map((p) => Number(p.proxy_id || 0)));
  for (const c of db.cars.filter((y) => y.state === 'OUT' && y.rc && !y.rc.end && y.violet_id != null && ms(y.rc.due) <= now).sort((a, b) => ms(a.rc.due) - ms(b.rc.due))) {
    const prof = profiles.get(c.violet_id), home = c.home ? find('tracks', c.home) : null, no = (home && home.pc) || (c.launch && c.launch.pc) || x.pc, comp = find('components', c.rc.comp);
    if (!prof || !drives.has(no)) continue;
    const [ip, port] = c.rc.comp.split(':'), want = x.proxyId(ip, port), set = x.settingsId(grow);
    if (prof.running) { wait(c, '이 계정의 게임이 켜져 있어서 기다려요'); continue; }
    if (trackOfComp(c.rc.comp) || (want && usedPx.has(Number(want)))) { wait(c, '다른 게임이 이 COMPONENTS를 쓰고 있어서 기다려요'); continue; }
    if (comp && quarantined(comp, now)) { wait(c, 'COMPONENTS가 아직 격리 중이에요'); continue; }
    if (!want && !comp) { wait(c, '그때 쓰던 COMPONENTS가 없어졌어요'); continue; }
    if (!set) { wait(c, 'Violet에 설정 프로필 "' + grow + '"가 없어요'); continue; }
    const pname = labelOf(c) || (prof.name && !prof.name.includes('***') ? prof.name : 'P' + c.violet_id);
    if (Number(prof.proxy_id || 0) !== Number(want || -1) || Number(prof.settings_profile_id || 0) !== Number(set) || String(prof.name || '').trim() !== pname) {
      const o = opSend(c, 'upd', 'update|' + c.name + '|' + c.rc.comp + '|' + grow + '|' + pname + '|rc', now);
      if (o) ops.push({ op: 'update', key: o.key, car: c.name, label: pname, pname, profile_id: c.violet_id, settings: grow, ip, port: Number(port), user: (comp && comp.c) || '', pass: (comp && comp.d) || '' });
      wait(c, '그때 쓰던 COMPONENTS로 맞추는 중'); return;
    }
    if (!agentReady(no, now)) { wait(c, 'PC ' + no + ' 에이전트를 기다려요'); continue; }
    const key = 'recheck|' + c.name + '|' + iso(now);
    c.rc = { comp: c.rc.comp, due: c.rc.due, miss: c.rc.miss, at: iso(now) }; c.launch = { key, at: iso(now), pc: no, by: 'agent', rc: true };
    if (!agentQ.has(no)) agentQ.set(no, []); agentQ.get(no).push({ op: { op: 'launch', key, car: c.name, label: pname, profile_id: c.violet_id, profile: prof.name, recheck: true }, at: now });
    ev('launch', who(c) + ' 켜기 · 격리 해제일 확인 (COMPONENTS ' + c.rc.comp + ')', now);
    return;
  }
}

/* ---------- 캐릭터 하나 끄기 · 켜기 · 껐다 켜기 ---------- */
// 형 (2026-12-18): "캐릭터 하나만 끄는 것도 만들어야죠", "문제가 있는 애들은 껐다 켜보도록, 제가 일일이 하지 않게끔" (1-8-H: 로그인 화면에서 루아가 안 켜진 채 2시간 42분).
// c.off = { at }: 형이 꺼 둠. 「켜기」를 누를 때까지 안 켜고, 그 차례의 COMPONENTS는 쉬어요 (시간표는 그대로)
// c.kill = { at, why }: 껐다 켜는 중. 꺼진 게 보이면 지우고, 차례면 1분 30초 뒤(GONE_WAIT_MS) 다시 켜요
// 끄기는 타워가 Violet에(게임 밖에서 닫음), hyeong AIO가 살아 있으면 스스로도. 형이 누른 것이라 "끄기 멈춤"이어도 꺼요
const BOOT = Date.now(), SLOW_KILL_MS = Number(process.env.VCW_SLOW_KILL_MS) || 10 * 60 * 1000;
// 여러 개를 한꺼번에 (형 2026-12-26: 꺼 둔 CAR가 134개): 격리된 것은 빼고, 최근 일에는 한 줄만
function powerAll(list, what, now = Date.now()) {
  const ok = names(list).map((n) => find('cars', n)).filter((c) => c && c.state !== 'OUT'); if (!ok.length) throw new Bad('켜고 끌 수 있는 CAR가 없어요');
  if (ok.length === 1) return { ...power(ok[0].name, what, now), count: 1 };
  ok.forEach((c) => power(c.name, what, now, true));
  ev('track', 'CAR ' + ok.length + '개 ' + ({ off: '꺼 둠', on: '켜기 (차례가 되면 켜요)', restart: '껐다 켜기' })[what] + ' (형)', now);
  return { ok: true, count: ok.length };
}
function power(name, what, now = Date.now(), quiet = false) {
  const c = need('cars', str(name, 200), 'CAR'), p = violetSnap && violetSnap.profiles.find((x) => x.id === c.violet_id), on = !!(p && p.running);
  if (!['off', 'on', 'restart'].includes(what)) throw new Bad('what은 off · on · restart');
  if (c.state === 'OUT') throw new Bad('격리된 계정이에요. 고장 탭에서 봐 주세요', 409);
  delete c.off; delete c.kill;
  if (what === 'off') c.off = { at: iso(now) };
  else { for (const k of ['tries', 'attention', 'gone_at', 'fix']) delete c[k]; if (what === 'restart' && on) c.kill = { at: iso(now), why: '형이 누름' }; }
  if (!quiet) ev('track', who(c) + ' ' + (what === 'off' ? '꺼 둠 (형): 「켜기」를 누를 때까지 안 켜요' : c.kill ? '껐다 켜기 (형)' : '켜기 (형)'), now); save('cars');
  const t = trackOf(c, now), cur = t && runnersOf([t], now).get(t.name);
  return { ok: true, running: on, turn: !!(cur && cur.car === c.name) };
}
// 저절로 껐다 켜기: 차례인 게임이 켜져 있는데 (1) 7분 동안 루아가 안 켜짐 (2) 10분 동안 연락이 없음 (3) 15분 동안 로그인 화면 (4) hyeong AIO가 20분 넘게 오류로 멈춤.
// hyeong AIO가 Violet 휴식 · 취침 · 하루 한도 때문에 로그인 화면에서 일부러 기다리는 것(hold)은 멈춘 것이 아니라서 그대로 둬요. F8 멈춤 · 사냥 꺼짐도 형이 한 것이라 그대로.
// 12-18 기록: 로그인은 보통 2초~1분 30초. 그런데 11:43~12:30에는 PC 1의 10개가 같이 12~25분 걸렸다가 스스로 들어감 → 한 PC에서 셋 이상이 같이 이상하면 40분까지 기다려요.
// 그 PC의 다른 게임이 모두 조용하거나(인터넷 · PC 문제) 들어가 있는 게임이 하나도 없으면(점검 등) 안 건드려요. 한 PC에서 3분에 하나씩, 세 번 해도 또 그러면 "확인 필요"
const SICK = (process.env.VCW_SICK_MS || '420000,600000,900000,2400000,180000').split(',').map(Number), ERR_MS = Number(process.env.VCW_ERR_MS) || 20 * 60 * 1000, FIX_MAX = 3, FIX_MEMORY_MS = 2 * 3600 * 1000;
// 로그인을 일부러 기다리는 중 (보고의 hold = { reason, left 초 }, 15초마다 새로 와요)
const holding = (c, now) => !!(c.hold && now - ms(c.hold.at) < 3 * 60000);
const pcHeard = new Map(), fixedAt = new Map();   // PC → { at, since }: 그 PC의 게임 누구든 끊기지 않고 연락해 온 시간 / 마지막으로 껐다 켠 때
function pcHear(no, now) { const h = pcHeard.get(no); pcHeard.set(no, { at: now, since: h && now - h.at < 90000 ? h.since : now }); }
function sickOf(c, now, k = 1) {   // k: 기준 시간에 곱하는 값
  if (!c.run_since || c.off || c.kill || c.attention || checking(c) || rcOn(c)) return null;
  const h = pcHeard.get(c.launch && c.launch.pc), since = Math.max(ms(c.run_since), BOOT, h ? h.since : 0), heard = c.work_at ? ms(c.work_at) : 0;   // 서버 · 인터넷이 끊겼던 시간은 안 세요
  const [why, from, lim] = heard < ms(c.run_since) ? ['루아가 안 켜짐', since, SICK[0]] : now - Math.max(heard, since) >= SICK[1] * k ? ['응답 없음', Math.max(heard, since), SICK[1]] : c.login_at && !holding(c, now) ? ['로그인 화면에서 멈춤', Math.max(ms(c.login_at), since), SICK[2]] : c.err_at ? ['hyeong AIO가 오류로 멈춤', Math.max(ms(c.err_at), since), ERR_MS] : [null];
  return why && now - from >= lim * k ? { why, ms: now - from } : null;
}
// 형이 직접 켠 게임 (12-19 1-8-H: "확인 필요"라 형이 켜자마자 VCW가 껐음): VCW가 켠 지 4분 안에 켜진 게 아니거나, VCW가 켰던 것은 이미 끈 뒤.
// 차례인 동안은 확인 필요여도 안 끄고, 들어가면 확인 필요를 풀어요. 차례가 아니면 예전처럼 꺼요 (심장은 한 번에 하나)
// Violet의 자동 다시 켜기(hyeong AIO 「바이올렛 자동 재실행」)로 되살아난 게임(re_at)은 형이 켠 것이 아니에요
const byHand = (c) => { if (c.re_at && c.re_at === c.run_since) return false; const r = ms(c.run_since), l = c.launch ? ms(c.launch.at) : 0, s = c.stop ? ms(c.stop.at) : 0; return !!r && (r - l > 4 * 60000 || (s > l && s < r)); };
function fixSick(c, no, canLaunch, now) {
  if (byHand(c) && !(ms(c.work_at) >= ms(c.run_since))) return;
  const s = settings.nostop ? null : sickOf(c, now); if (!s || !canLaunch || now - (fixedAt.get(no) || 0) < SICK[4]) return;
  const on = db.cars.filter((x) => x !== c && x.run_since), here = on.filter((x) => x.launch && x.launch.pc === no), h = pcHeard.get(no);
  if (here.length && !(h && now - h.at < 60000)) return;
  if (on.length && !on.some((x) => x.stage === 'field' && x.work_at && now - ms(x.work_at) < 120000)) return;
  if (here.filter((x) => sickOf(x, now, 1 / 3)).length >= 2 && s.ms < SICK[3]) return;   // 같이 멈춘 것: 시작이 조금씩 달라서 다른 게임은 기준의 1/3만 지나도 셈
  const n = c.fix && now - ms(c.fix.at) < FIX_MEMORY_MS ? c.fix.n : 0, why = s.why + ' (' + Math.round(s.ms / 60000) + '분)';
  if (n >= FIX_MAX) { delete c.fix; const p = violetSnap && violetSnap.profiles.find((x) => x.id === c.violet_id), q = p && violetSnap.settings.find((x) => x.id === p.settings_profile_id);
    // 12-19 1-8-H: 설정 프로필 "육성 1-8"에서 루아 둘이 꺼져 있었음 (켤 때마다 똑같이 로그인 화면에서 멈춤)
    c.attention = { at: iso(now), why: FIX_MAX + '번 껐다 켜도 ' + why + (/루아/.test(s.why) ? '. Violet 설정 프로필' + (q ? ' "' + q.name + '"' : '') + '에서 hyeong AIO가 켜져 있는지 봐 주세요' : '') }; return ev('attn', who(c) + ' 확인 필요 · ' + c.attention.why, now); }
  fixedAt.set(no, now); c.fix = { n: n + 1, at: iso(now), why }; c.kill = { at: iso(now), why }; delete c.tries; delete c.gone_at;
  ev('fix', who(c) + ' ' + why + ' → 저절로 껐다 켜요 (' + (n + 1) + '/' + FIX_MAX + ')', now, takeTrail(c.name));
}
// 타워 연락 때마다: 꺼 둔 것 · 껐다 켤 것을 끄고, 꺼졌으면 다시 켤 준비
function powerTick(x, now) {
  for (const c of db.cars) {
    const w = c.off || c.kill; if (!w) continue;
    const prof = c.violet_id != null ? x.profiles.get(c.violet_id) : null, no = (trackOf(c, now) || {}).pc || (c.launch && c.launch.pc) || x.pc;
    if (!prof || !prof.running) { delete c.run_since; delete w.slow; if (c.kill) { delete c.kill; c.gone_at = iso(now); ev('stop', who(c) + ' 꺼짐 → 차례면 ' + secs(GONE_WAIT_MS) + ' 뒤 다시 켜요', now); } continue; }
    if (!x.drives.has(no)) continue;
    const o = opSend(c, 'stop', 'stop|' + c.name + '|' + (c.off ? 'off|' : 'kill|') + w.at, now);
    if (o) { x.ops.push({ op: 'terminate', key: o.key, car: c.name, label: labelOf(c) || c.name, profile_id: c.violet_id }); ev('stop', who(c) + ' 끄기' + (o.n > 1 ? ' (다시 ' + o.n + ')' : '') + ' · ' + (c.off ? '형이 꺼 둠' : '껐다 켜기: ' + w.why), now); }
    if (!w.slow && now - ms(w.at) > SLOW_KILL_MS) { w.slow = no; ev('attn', who(c) + ' 끄기가 안 통해요' + (c.stop && c.stop.error ? ' (' + c.stop.error + ')' : '') + ' → PC ' + no + ' 작업 관리자에서 그 게임을 꺼 주세요' + (c.kill ? '. 꺼지면 저절로 다시 켜요' : ''), now); }
  }
}

/* ---------- 루아 (타워 · hyeong AIO · 체크) ---------- */
// 형 (2026-12-16): 켜기 · 끄기는 PC마다 도는 타워 루아가 core.game_profiles로. 판단은 여기(서버), 타워는 받은 일만.
// 켜기는 교대마다 딱 한 번 (key가 같으면 다시 안 보냄). 안 되면 그대로 멈추고 화면에 표시해요.
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const carByVid = (id) => { const n = Number(id); return Number.isFinite(n) ? db.cars.find((c) => c.violet_id === n) || null : null; };
let dirtyTimer = null;
// 형 (2026-12-16): 타워가 본 Violet 현황 (게임 프로필 · 프록시 · 설정 프로필). Account Bank는 SDK로 못 읽어요
let violetSnap = null;
// 프로필 만들기는 Violet 계정당 1시간 30개(SDK 문서) → 25개로 나눠 자동으로. 자리에 앉은 CAR 먼저
const CREATE_CAP = 25, HOUR = 3600 * 1000, RETRY_CREATE_MS = 15 * 60 * 1000;
// 켜기 재시도 (형 2026-12-17: Violet 서버가 안 아픈 선에서): 차례인 CAR가 꺼져 있으면 5분마다, 한 차례에 3번까지. 그래도 안 되면 "확인 필요"
// 10분 넘게 켜져 있었으면 그 켜기는 잘 된 것 → 나중에 꺼지면 다시 3번
const RETRY_MS = Number(process.env.VCW_RETRY_MS) || 5 * 60 * 1000, OK_RUN_MS = Number(process.env.VCW_OK_RUN_MS) || 10 * 60 * 1000, MAX_TRIES = 3, SOFT_RETRY_MS = Math.min(45 * 1000, RETRY_MS), SOFT_TRIES = 5;
// 끄기 · 맞추기 · 이름 바꾸기가 아직 필요하면 다시 보내요: 안 됐거나(busy 등) · 타워가 못 받았거나 · 했는데도 그대로일 때.
// 1분, 2분, … 10분 간격, 타워는 같은 key를 한 번만 하니까 새 key (예전엔 한 번만 보내서 끄기가 안 되면 다음 CAR가 못 켜졌음)
const OP_RETRY_MS = Number(process.env.VCW_OP_RETRY_MS) || 60 * 1000;
// 켜져 있던 게임이 VCW가 끄지 않았는데 꺼지면 1분 30초 쉬었다 다시 켜요 (형 2026-12-17: "그게 내 인계 한계")
const GONE_WAIT_MS = Number(process.env.VCW_GONE_WAIT_MS) || 90 * 1000;
// 새 캐릭터(아직 한 번도 안 들어간 CAR)는 PC마다 하나씩, 1분~2분 30초 사이 랜덤 간격으로 켜요 (형 2026-12-19 "5분은 너무 길어요" · "PC마다 하나씩, 전체로 하면 병목". 같은 때 시작하면 같은 길을 같이 걸어서 한 맵에 몰려요). 키우던 캐릭터는 바로
const FRESH_MS = (process.env.VCW_FRESH_MS || '60000,150000').split(',').map(Number), freshGap = () => FRESH_MS[0] + Math.random() * ((FRESH_MS[1] || FRESH_MS[0]) - FRESH_MS[0]);
const freshNext = () => (settings.fresh_next && typeof settings.fresh_next === 'object' ? settings.fresh_next : {});   // PC → 다음 새 캐릭터를 켤 수 있는 때
const freshWait = (c, no, now) => !c.level && now < (freshNext()[no] || 0);
const checking = (c) => !!(c.check_req && c.launch && c.launch.check);   // 체크로 켜진 게임만. 추가 플레이 중에 체크를 누르면 그 게임부터 꺼야 체크로 다시 켜요
const turnOf = (t, cur) => (!cur ? '없음' : cur.over ? code(t) + '-' + cur.seat + ' KPQ를 마칠 때까지' : cur.min ? '15레벨 추가 플레이 ' + cur.min + '분' : code(t) + '-' + cur.seat + ' 차례');
// 에이전트 (형 2026-12-17): 켜기는 PC마다 에이전트가 Violet 웹에서 Launch를 눌러요. 타워의 SDK 켜기는 그 게임이 도는 PC에서만 되고,
// 그 연결이 끊기면 no_computer (12-17 09:36, 아무도 안 건드렸는데). 에이전트가 살아 있고 Violet 로그인 · 컴퓨터 온라인이면 켜기는 에이전트로,
// 아니면 예전처럼 타워로. 끄기 · 목록 · 만들기 · 고치기는 계정 전체로 되니까 그대로 타워. 체크 켜기는 설정 프로필을 바꿔 켜야 해서 타워
const AGENT_OK_MS = Number(process.env.VCW_AGENT_OK_MS) || 30 * 1000, AGENT_ANSWER_MS = Number(process.env.VCW_AGENT_ANSWER_MS) || 90 * 1000;
const agents = new Map(), agentQ = new Map();   // PC 번호 → 에이전트 상태 / 아직 결과가 안 온 켜기
// 같은 PC 번호로 연락하는 에이전트가 둘인지 (12-18: PC 2에 PC 1용 키트가 깔려 둘이 번갈아 연락). 에이전트 0.1.5부터 켤 때마다 새 id를 보내고,
// 다른 id가 다녀간 뒤에 앞의 id가 또 오면 둘이 함께 도는 것 (다시 켠 것은 앞의 id가 안 돌아와요). 0.1.4 이하는 id가 없어서 모두 'old' 하나로 봐요
const AGENT_DUP_MS = 60 * 1000, agentIds = new Map();   // PC 번호 → { last: 마지막 id, at: Map(id → 때), dup: 마지막으로 겹친 때 }
const agentDup = (pc, now) => { const m = agentIds.get(pc); return !!(m && m.dup && now - m.dup < AGENT_DUP_MS); };
function agentSeen(pc, id, now) {
  const m = agentIds.get(pc) || { last: id, at: new Map(), dup: 0 }, was = agentDup(pc, now);
  if (m.last !== id && now - (m.at.get(id) || 0) < AGENT_DUP_MS) m.dup = now;
  m.last = id; m.at.set(id, now);
  for (const [k, t] of m.at) if (now - t > AGENT_DUP_MS) m.at.delete(k);
  agentIds.set(pc, m);
  if (!was && agentDup(pc, now)) ev('agent', 'PC ' + pc + '번으로 연락하는 에이전트가 둘이에요: 다른 PC에 PC ' + pc + '번 키트가 깔렸어요 (그 PC 번호의 키트를 다시 깔고 재부팅)', now);
}
const agentReady = (pc, now) => { const a = agents.get(pc); return !!(a && now - a.at < AGENT_OK_MS && a.login && a.online); };
const secs = (t) => { const s = Math.round(t / 1000), m = Math.floor(s / 60); return ((m ? m + '분 ' : '') + (s % 60 ? (s % 60) + '초' : '')).trim() || '0초'; };
function opSend(c, slot, base, now) {
  const o = c[slot];
  if (!o || (o.base !== base && o.key !== base)) { c[slot] = { key: base, base, n: 1, at: iso(now) }; return c[slot]; }
  const n = o.n || 1;
  if (now - ms(o.at) < OP_RETRY_MS * Math.min(n, 10)) return null;
  c[slot] = { key: base + '#' + (n + 1), base, n: n + 1, at: iso(now) };
  return c[slot];
}
const mask = (n) => { n = String(n || ''); const at = n.indexOf('@'); return (n.slice(0, 3) || '?') + '***' + (at > 0 ? n.slice(at) : ''); };
const pkey = (n) => String(n || '').trim().toLowerCase();
function saveSoon() { if (!dirtyTimer) dirtyTimer = setTimeout(() => { dirtyTimer = null; save('cars'); }, 3000); }
// 루아가 본 것 (레벨 · 맵 · 채널 · 메소 · 캐릭터). 레벨은 오르기만 하고, NEW가 15를 찍으면 reachLevel이 WAIT/SPARE로 옮겨요
function seen(c, s, now) {
  if (rcOn(c) && s.stage === 'field') rcOk(c, now);
  c.seen_at = iso(now);
  if (s.stage) c.stage = str(s.stage, 10);
  if (num(s.map) != null) { c.map = s.map; c.map_name = (MAPS[s.map] || {}).n || str(s.map_name, 60) || '맵 ' + s.map; }
  if (num(s.ch) != null) c.ch = s.ch;
  if (num(s.meso) != null) c.meso = s.meso;
  if (s.char) c.char = str(s.char, 30);
  const lv = num(s.level);
  if (lv != null && lv > (c.level || 0)) return reachLevel(c.name, lv, now);
  saveSoon();
  return null;
}
function runnersOf(tracks, now) {
  tracks = tracks.filter((t) => !t.forming);   // 모이는 중인 TRACK(4개가 안 됨)은 아직 안 달려요
  const sched = schedOf(tracks, now);
  const out = new Map();
  tracks.forEach((t) => { const cur = S.running(sched, t, now, (n) => find('cars', n)); if (cur && cur.car) out.set(t.name, cur); });
  return out;
}
// 에이전트에게 넘긴 켜기가 답이 없으면(받고 90초 · 못 받고 30초) 안 된 것으로: 다음 켜기는 늘 쓰던 재시도 규칙대로
function agentSweep(pc, now) {
  const keep = [];
  for (const x of agentQ.get(pc) || []) {
    const late = x.given_at ? now - x.given_at > AGENT_ANSWER_MS : now - x.at > AGENT_OK_MS && !agentReady(pc, now);
    if (late) towerResult({ op: 'launch', key: x.op.key, car: x.op.car, ok: false, error: x.given_at ? '에이전트 답 없음' : '에이전트 연락 없음' }, now);
    else keep.push(x);
  }
  agentQ.set(pc, keep);
}
// PC 돌보기 (형 2026-12-19 "브라우저 이런 거 좀 제때 주기적으로 정리하는 역할을 에이전트가"): 에이전트 0.1.9부터 1분마다 메모리 · CPU, 숫자만 (프로그램 이름은 안 보내요).
// 메모리가 거의 찬 채로 3번 이어지면 알림 (6시간에 한 번)
const careLow = new Map(), CARE_LOW = 3;
function careOf(pc, x, now) {
  if (!x || typeof x !== 'object') return null;
  const n = (v, max) => { const y = num(v); return y == null ? null : Math.max(0, Math.min(max, Math.round(y * 10) / 10)); };
  const c = { at: iso(now), free: n(x.free, 9999), ram: n(x.ram, 9999), used: n(x.used, 9999), limit: n(x.limit, 9999), cpu: n(x.cpu, 100), games: n(x.games, 999), min: n(x.min, 1e6), closed: n(x.closed, 1e6), ...(x.note ? { note: str(x.note, 80) } : {}) };
  c.low = !!((c.free != null && c.free < 1.5) || (c.limit && c.used / c.limit > 0.96));
  const l = careLow.get(pc) || { n: 0, at: 0 }; l.n = c.low ? l.n + 1 : 0; careLow.set(pc, l);
  if (l.n >= CARE_LOW && now - l.at > 6 * 3600 * 1000) { l.at = now; ev('attn', 'PC ' + pc + ' 메모리가 거의 찼어요 (' + c.used + '/' + c.limit + 'GB, 남은 램 ' + c.free + 'GB) → 안 쓰는 프로그램을 꺼 주세요', now); }
  return c;
}
function agentTick(b, now = Date.now()) {
  const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  if (!find('pcs', String(pc))) return { ok: true, ops: [], note: 'VCW에 PC ' + pc + '번이 없어요 (PC 탭에서 넣어 주세요)' };
  const prev = agents.get(pc), id = str(b.id, 40) || 'old';
  agentSeen(pc, id, now);
  // 둘이면 켜기 담당은 하나만: 먼저 연락하던 쪽 (30초 조용하거나, 그쪽은 못 켜는데 이쪽은 켤 수 있으면 이쪽으로)
  const mine = !prev || prev.id === id || now - prev.at >= AGENT_OK_MS || (b.login && b.online && !(prev.login && prev.online)), dup = agentDup(pc, now);
  const log = [...(prev ? prev.log : []), ...arr(b.log).slice(-40).map((x) => str((mine || !dup ? '' : '(다른 에이전트) ') + x, 200))].slice(-40);
  const a = mine ? { id, at: now, v: str(b.v, 12), login: !!b.login, online: !!b.online, computer: str(b.computer, 40), note: str(b.note, 160), rows: num(b.rows), log, care: careOf(pc, b.care, now) || (prev && prev.care) } : { ...prev, log };
  const tag = 'PC ' + pc + ' 에이전트';
  if (!mine) { /* 상태는 담당 에이전트 것만 */ } else if (!prev || prev.lost) ev('agent', tag + ' 연락' + (prev ? ' (다시)' : '') + ' · v' + a.v, now);
  else {
    if (prev.login && !a.login) ev('agent', tag + ': Violet 로그인 풀림 → 켜기는 타워로' + (vnum(a.v) >= vnum('0.1.7') ? ', Discord로 다시 로그인해 봐요' : ' (Firefox 창에서 다시 로그인)'), now);
    if (a.note !== prev.note && /^login: /.test(a.note)) ev('agent', tag + ': 자동 로그인 안 됨 (' + a.note.slice(7) + ') → 그 PC의 Firefox 창에서 로그인해 주세요', now);
    if (!prev.login && a.login) ev('agent', tag + ': Violet 로그인 됨', now);
    if (a.login && prev.login && prev.online !== a.online) ev('agent', tag + ': Violet 컴퓨터 ' + a.computer + (a.online ? ' 온라인' : ' 오프라인 → 켜기는 타워로'), now);
  }
  agents.set(pc, a);
  const q = agentQ.get(pc) || [];
  for (const r of arr(b.results)) {
    const key = str(r.key, 300), i = q.findIndex((x) => x.op.key === key), stop = /^stopped (.+)/.exec(str(r.error, 80));
    if (i >= 0) q.splice(i, 1);
    if (stop) {   // 정지된 계정이라 안 눌렀음
      const c = find('cars', str(r.car, 200)); if (!c || !c.launch || c.launch.key !== key) continue;
      Object.assign(c.launch, { ok: false, error: '정지됨', done_at: iso(now) });
      if (rcOn(c)) rcStopped(c, stop[1], str(r.text, 300), now); else webStop(c, stop[1], now);
      continue;
    }
    towerResult({ op: 'launch', key, car: str(r.car, 200), ok: !!r.ok, error: r.ok ? null : '에이전트: ' + str(r.error, 80), text: r.ok ? '' : str(r.text, 300) }, now);
  }
  agentQ.set(pc, q);
  if (mine) arr(b.stopped).slice(0, 500).forEach((x) => webStop(carByProfileName(str(x.name, 120)), str(x.until, 20), now));
  agentSweep(pc, now);
  const give = mine && agentReady(pc, now) ? agentQ.get(pc).filter((x) => !x.given_at) : [];
  give.forEach((x) => { x.given_at = now; });
  if (arr(b.results).length) save('cars');
  return { ok: true, ops: give.map((x) => x.op), words: longWords(), ...(dup ? { dup: true } : {}) };
}
// 헬퍼 (형 2026-12-17: PC마다 서포터 Claude Code, 정말 문제가 있을 때만): 감시 스크립트가 1분마다 연락하고, 에이전트를 VCW가 어떻게
// 보는지 받아 가요. 총괄이 "헬퍼 깨우기"를 누르면 다음 연락 때 그 PC의 서포터가 깨어나고, 서포터 보고는 최근 일 + PC 카드에
const helpers = new Map(), helperWake = new Map();
// 저절로 새 버전으로 (형 2026-12-18 "너무 번거로운데요"): 헬퍼 0.2.0부터 새 에이전트 · 헬퍼 파일을 받아 스스로 바꾸고 다시 켜요. 한 번에 한 PC만.
// 새 버전이 VCW에 연락을 못 하면 헬퍼가 예전 것으로 되돌리고 알려요. 그러면 다른 PC도 멈춰요 (다음 배포 때, 또는 PC 탭 「다시 업데이트」로 다시)
const ROLL_MS = 10 * 60 * 1000, SETTLE_MS = Number(process.env.VCW_SETTLE_MS) || 60 * 1000, helperAuto = (h) => !!h && vnum(h.v) >= vnum('0.2.0');
const helperCmd = new Map(), rollBad = new Map(); let roll = null;   // PC → 'restart' | 'again' / PC → 왜 안 됐는지 / 지금 바꾸는 { pc, at, to }
function helperWants(pc, h) {   // 이 PC에서 낡은 것 (디스크의 에이전트, 돌고 있는 에이전트, 헬퍼)
  const a = agents.get(pc), want = {};
  // 파일은 새것인데 예전 것이 돌고 있으면 그것도. 막 켠 헬퍼에게는 1분 뒤부터 (방금 바꾼 에이전트의 첫 연락이 아직일 수 있어서)
  if (vnum(h.agent_v) < vnum(AGENT_V) || (a && a.at > h.since + SETTLE_MS && vnum(a.v) < vnum(AGENT_V))) want.agent = AGENT_V;
  if (vnum(h.v) < vnum(HELPER_V)) want.helper = HELPER_V;
  return want.agent || want.helper ? want : null;
}
const wantText = (w) => [w.agent && '에이전트 ' + w.agent, w.helper && '헬퍼 ' + w.helper].filter(Boolean).join(' · ');
function rollFail(pc, text, now) {
  rollBad.set(pc, str(text, 300)); if (roll && roll.pc === pc) roll = null;
  ev('bad', 'PC ' + pc + ' 새 버전으로 못 바꿈: ' + str(text, 200) + ' → 다른 PC도 멈춰요', now);
}
function rollOp(pc, h, now) {
  if (!helperAuto(h)) return null;
  const want = helperWants(pc, h);
  if (!want) { if (roll && roll.pc === pc) { ev('helper', 'PC ' + pc + ' 새 버전으로 바뀜 (' + roll.to + ')', now); roll = null; } return null; }
  if (roll && now - roll.at > ROLL_MS) rollFail(roll.pc, '10분 안에 안 끝났어요', now);
  if (rollBad.size || (roll && roll.pc !== pc) || (agentQ.get(pc) || []).length) return null;   // 켜기를 넘긴 동안에는 안 바꿔요
  if (!roll) { roll = { pc, at: now, to: wantText(want) }; ev('helper', 'PC ' + pc + ' 새 버전으로 바꾸는 중 (' + roll.to + ')', now); }
  return want;
}
function helperFiles(b) {   // 새 파일 (그 PC의 설정 vcw_agent.json · helper.json은 빼고)
  const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  const pack = (list) => Object.fromEntries(list.map(([n, x]) => [n, x.toString('base64')]));
  return { ok: true, agent: pack(agentEntries(pc).filter(([n]) => n !== 'vcw_agent.json')), helper: pack(helperEntries()) };
}
function helperDone(b, now = Date.now()) {
  const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  const text = str(b.text, 300);
  if (b.what === 'update') { if (!b.ok) rollFail(pc, text, now); }   // 된 것은 다음 연락의 버전으로 봐요
  else ev(b.ok ? 'helper' : 'bad', 'PC ' + pc + ' 에이전트 ' + (b.ok ? '다시 켰어요' : '다시 켜기 안 됨: ' + text), now);
  return { ok: true };
}
const needAuto = (pc) => { const h = helpers.get(pc); if (!h || h.lost) throw new Bad('이 PC의 헬퍼가 연락이 없어요'); if (!helperAuto(h)) throw new Bad('이 PC의 헬퍼가 예전 것이에요. PC 탭의 「업데이트 받기」를 한 번 해 주세요'); };
function agentBrief(pc, now) { const a = agents.get(pc); return a ? { v: a.v, ago_s: Math.round((now - a.at) / 1000), login: a.login, online: a.online, ready: agentReady(pc, now), lost: !!a.lost, note: a.note } : null; }
function helperTick(b, now = Date.now()) {
  const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  if (!find('pcs', String(pc))) return { ok: true, note: 'VCW에 PC ' + pc + '번이 없어요 (PC 탭에서 넣어 주세요)' };
  if (b.peek) return { ok: true, agent: agentBrief(pc, now) };   // helper_ctl status: 보기만 (연락으로 안 셈)
  const prev = helpers.get(pc);
  const h = { ...(prev || { reports: [] }), at: now, v: str(b.v, 12), alive: !!b.alive, starts: int(b.starts_30m, 0, 999, 0), claude: !!b.claude, agent_v: str(b.agent_v, 12) };
  h.since = prev && !prev.lost && prev.v === h.v && prev.since ? prev.since : now;
  if (!prev || prev.lost) ev('helper', 'PC ' + pc + ' 헬퍼 연락' + (prev ? ' (다시)' : '') + ' · v' + h.v + (h.claude ? '' : ' · Claude Code 없음'), now);
  else if (prev.alive && !h.alive) ev('helper', 'PC ' + pc + ' 헬퍼: 에이전트가 꺼져서 다시 켜는 중', now);
  delete h.lost;
  helpers.set(pc, h);
  const wake = helperWake.get(pc) || null; helperWake.delete(pc);
  if (wake) h.waking = iso(now);
  const cmd = helperCmd.get(pc), up = cmd === 'restart' ? null : rollOp(pc, h, now);
  if (cmd === 'restart' || up) helperCmd.delete(pc);   // 「다시 업데이트」는 실제로 넘길 때까지 남겨요
  return { ok: true, agent: agentBrief(pc, now), ...(wake ? { wake } : {}), ...(cmd === 'restart' ? { restart: true } : {}), ...(up ? { update: up, again: cmd === 'again' } : {}) };
}
function helperReport(b, now = Date.now()) {
  const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  const h = helpers.get(pc) || { reports: [] };
  const r = { at: iso(now), why: str(b.why, 200), text: str(b.text, 4000) };
  h.reports = [...(h.reports || []), r].slice(-5); delete h.waking;
  helpers.set(pc, { at: now, ...h });
  ev('helper', 'PC ' + pc + ' 서포터 보고' + (r.why ? ' (' + r.why + ')' : '') + ': ' + (r.text.split('\n').find((x) => x.trim()) || '').slice(0, 160), now);
  return { ok: true };
}
function towerResult(r, now) {
  const c = r && r.car ? find('cars', str(r.car, 200)) : null;
  if (!c) return;
  const slot = { create: 'make', update: 'upd', rename: 'ren', launch: 'launch', terminate: 'stop', norelaunch: 'nrl', delete: 'del' }[r.op];
  if (!slot || !c[slot] || (r.key && c[slot].key !== r.key)) return;
  if (r.op === 'terminate' && !r.ok && r.error === 'not_running') r = { ...r, ok: true };   // 이미 꺼져 있었음 = 된 것
  Object.assign(c[slot], { ok: !!r.ok, error: r.ok ? null : str(r.error, 80), done_at: iso(now) });
  if (r.op === 'launch' && c.launch.rc) { if (!r.ok) rcMiss(c, str(r.error, 80), r.text, now); return; }   // 격리 해제일 확인
  // Launch 버튼이 아직 없음 (방금 끈 게임이 꺼지는 중, 2026-12-18 13:39): 누른 적이 없으니 횟수에 안 세고 45초 뒤 다시 (한 차례에 5번까지, 그 뒤엔 보통대로)
  if (r.op === 'launch' && !r.ok && /nolaunch$/.test(str(r.error, 80)) && c.tries && (c.tries.soft || 0) < SOFT_TRIES) {
    c.tries.soft = (c.tries.soft || 0) + 1; c.tries.n = Math.max(0, (c.tries.n || 0) - 1); c.tries.last_at = iso(now - RETRY_MS + SOFT_RETRY_MS);
    ev('launch', who(c) + ' 켜기 버튼이 아직 없어요 (꺼지는 중) → ' + secs(SOFT_RETRY_MS) + ' 뒤 다시', now);
    return;
  }
  if (!r.ok) ev('bad', who(c) + ' ' + ({ create: '만들기', update: '맞추기', rename: '이름 바꾸기', launch: '켜기', terminate: '끄기', norelaunch: '자동 다시 켜기 끄기', delete: 'Violet에서 지우기' }[r.op]) + ' 안 됨: ' + str(r.error, 80), now);
  else if (r.op === 'create') ev('make', who(c) + ' 프로필 만듦', now);
  if (r.op === 'create' && r.ok && num(r.profile_id) != null) c.violet_id = r.profile_id;
}
// 형 (2026-12-16) RACER 자동: TRACK을 형이 안 만들어도, 이 PC에 최대 수까지 쉬는 COMPONENTS 하나에 남는 CAR를 A → B → C → D로 넣어요.
// 4개가 다 앉고 모두 프로필이 있으면 그때 한 TRACK으로 달려요. 빈자리가 생기면(15를 찍어 떠났는데 쉬는 NEW가 없었음 등) 남는 CAR로 채워요
const vnum = (v) => String(v || '0').split('.').map((x) => parseInt(x, 10) || 0).reduce((a, x) => a * 1000 + x, 0);
const towerAtLeast = (v, want) => vnum(v) >= vnum(want);
function autoForm(pc, now, hasProf) {
  const max = int((settings.auto || {})[pc], 0, 200, 0);
  if (!max) return false;
  const mine = db.tracks.filter((t) => t.pc === pc);
  const pool = () => freeNew().filter(ready);
  let changed = false;
  const fill = (t) => { for (let i = 0; i < seatsOf(t); i++) if (!t.cars[i]) { const c = pool()[0]; if (!c) return; enter(t, i, c); changed = true; } };
  mine.forEach(fill);
  while (mine.length < max) {
    const comp = freeComponents(now)[0];
    if (!comp || !pool().length) break;
    const t = { name: nextTrackName(), pc, slot: nextSlot(pc), cars: ['', '', '', ''], component: comp.name, waits: [], entered: 0, forming: true, auto: true, made_at: iso(now) };
    db.tracks.push(t); mine.push(t); fill(t); changed = true;
    ev('track', code(t) + ' 모으기 시작 (COMPONENTS ' + comp.name + ')', now);
  }
  for (const t of mine) if (t.forming && full(t) && t.cars.slice(0, seatsOf(t)).every((n) => hasProf(find('cars', n)))) { t.forming = false; t.formed_at = iso(now); changed = true; ev('track', code(t) + ' ' + seatsOf(t) + '개 모임 → 달려요', now); }
  if (changed) { save('tracks'); save('cars'); }
  return changed;
}
// 총괄 타워 (형 2026-12-17: "총괄 타워 하나만"): 자기 타워가 없는(1분 넘게 연락 없음) PC의 TRACK은 살아 있는 타워 중 번호가 가장 작은
// 타워가 맡아요. 끄기 · 목록 · 고치기 · 이름은 계정 전체로 되고, 켜기는 그 PC의 에이전트만 (SDK 켜기는 타워가 도는 PC에서만 되니까).
// 그 PC에 에이전트가 없으면 켜지 않고 기다려요 (켜기 횟수를 안 세서 "확인 필요"가 붙지 않음)
const TOWER_OK_MS = 60 * 1000;
const towerLive = (p, now) => !!(p && p.tower_at && now - ms(p.tower_at) < TOWER_OK_MS);
function masterPc(now) { const live = db.pcs.filter((p) => towerLive(p, now)).map((p) => Number(p.name)).filter(Number.isFinite).sort((a, b) => a - b); return live.length ? live[0] : null; }
function drivenBy(pc, now) { const out = new Set([pc]); if (masterPc(now) === pc) for (const p of db.pcs) { const n = Number(p.name); if (Number.isFinite(n) && !towerLive(p, now)) out.add(n); } return out; }
const driverOf = (no, now) => (towerLive(find('pcs', String(no)), now) ? no : masterPc(now));
const BACK_MS = 5 * 60 * 1000;   // 꺼진 지 이 안에 다시 켜졌고 Violet 자동 다시 켜기가 켜져 있으면 저절로 되살아난 것
const heldPcs = new Set();   // 에이전트가 없어서 켜기를 기다리는 PC (최근 일에는 한 번만)
function towerTick(b, now = Date.now()) {
  const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  const p = find('pcs', String(pc));
  if (!p) return { ok: true, ops: [], note: 'VCW에 PC ' + pc + '번이 없어요 (PC 탭에서 넣어 주세요)' };
  if (p.tower_lost) { ev('tower', 'PC ' + pc + ' 타워 다시 연락 (' + Math.round((now - ms(p.tower_at)) / 60000) + '분 끊겼음)', now); delete p.tower_lost; }
  p.tower_at = iso(now); p.tower_v = str(b.v, 12);
  const drives = drivenBy(pc, now);   // 이 타워가 맡는 PC: 자기 PC + (총괄이면) 타워가 없는 PC
  arr(b.results).forEach((r) => towerResult(r, now));
  drives.forEach((d) => agentSweep(d, now));
  for (const s of arr(b.sessions)) { const c = carByVid(s.profile_id); if (c) seen(c, { ...s, stage: s.in_game ? 'field' : 'login' }, now); }
  const ops = [];
  if (!b.listed) { save('cars'); save('pcs'); return { ok: true, ops, note: 'Violet 프로필 목록을 기다려요' }; }
  const profiles = new Map(arr(b.profiles).map((x) => [Number(x.id), x]));
  const proxyId = (ip, port) => { const x = arr(b.proxies).find((y) => y.ip === ip && Number(y.port) === Number(port)); return x ? x.id : null; };
  const settingsId = (name) => { const x = arr(b.settings).find((y) => y.name === name); return x ? x.id : null; };
  const grow = settings.profiles.grow, check = settings.profiles.check;
  const day = iso(now).slice(0, 10);
  // 타워 0.3.0부터: current(타워 자기 프로필) · game · 프록시 managed(Violet 프록시라 다른 계정에 못 붙임) · auth
  const opt = (v) => (v === undefined || v === null ? null : !!v);
  violetSnap = { at: iso(now), pc, v: str(b.v, 12),
    profiles: arr(b.profiles).slice(0, 2000).map((x) => ({ id: Number(x.id), name: str(x.name, 120), running: !!x.running, proxy_id: Number(x.proxy_id || 0), settings_profile_id: Number(x.settings_profile_id || 0), current: opt(x.current), game: x.game ? str(x.game, 10) : null })),
    proxies: arr(b.proxies).slice(0, 5000).map((x) => ({ id: Number(x.id), ip: str(x.ip, 64), port: Number(x.port), managed: opt(x.managed), auth: opt(x.auth) })),
    settings: arr(b.settings).slice(0, 3000).map((x) => ({ id: Number(x.id), name: str(x.name, 60) })) };
  // 없어진 프로필은 떼고, 이름이 계정 ID와 같은 프로필은 새로 만들지 않고 이어요 (같은 이름이 둘이면 애매해서 안 이음)
  const byName = new Map();
  violetSnap.profiles.forEach((x) => { const k = pkey(x.name); if (k && !k.includes('***')) byName.set(k, byName.has(k) ? null : x.id); });
  for (const c of db.cars) {
    if (c.violet_id != null && profiles.size && !profiles.has(c.violet_id)) { c.violet_id = null; c.make = null; }
    if (c.violet_id == null) { const id = byName.get(pkey(c.name)); if (id && ![...db.cars].some((o) => o.violet_id === id)) { c.violet_id = id; c.linked_at = iso(now); } }
    if (c.make && c.make.ok === false && /rate_limited|timeout|busy/.test(c.make.error || '') && now - ms(c.make.done_at || c.make.at) > RETRY_CREATE_MS) c.make = null;
  }
  const hasProfile = (c) => c && c.violet_id != null && profiles.has(c.violet_id);
  // VCW가 켜지 않았는데 켜져 있는 프로필(형이 따로 돌리는 게임 등)은 TRACK에 넣지 않아요 (자리에 앉으면 차례가 아니라 꺼지니까)
  for (const c of db.cars) { const pr = hasProfile(c) ? profiles.get(c.violet_id) : null; const ext = !!(pr && pr.running && !trackOf(c, now) && !c.check_req && !rcOn(c) && !(c.launch && (c.launch.check || (c.launch.rc && now - ms(c.launch.at) < 2 * RC_RUN_MS)))); if (ext) c.ext_run = true; else delete c.ext_run; }
  for (const t of db.tracks) if (drives.has(t.pc)) while (pullUp(t)) ;   // 3교대의 빈자리는 대기하던 D가 먼저
  drives.forEach((d) => autoForm(d, now, hasProfile));
  settings.creates = (settings.creates || []).filter((t) => now - t < HOUR);
  const seatAt = new Map(); db.tracks.forEach((t) => t.cars.forEach((n, i) => { if (n) seatAt.set(n, t); }));
  kpqTidy(now); const runNow = new Set([...runnersOf(db.tracks, now).values()].map((r) => r.car));
  for (const n of seatAt.keys()) { const c = find('cars', n); if (c) pickJob(c, now); }   // 자리에 앉은 새 CAR의 직업
  const canCreate = towerAtLeast(b.v, '0.3.0');   // 0.2.0은 이름 없는 프로필을 가린 이메일 이름으로 만들어서, 만들기는 0.3.0부터
  const wantMake = settingsId(grow) && canCreate ? db.cars.filter((c) => c.state !== 'OUT' && !c.make && !(c.violet_id != null && profiles.has(c.violet_id)))
    .sort((a, b) => runNow.has(b.name) - runNow.has(a.name) || seatAt.has(b.name) - seatAt.has(a.name) || String(a.made_at).localeCompare(String(b.made_at))) : [];
  let room = Math.min(5, CREATE_CAP - settings.creates.length);
  for (const c of wantMake) {
    if (room <= 0) break;
    const t = seatAt.get(c.name), comp = t && t.component ? find('components', t.component) : null;
    const px = comp ? { ip: comp.a, port: Number(comp.b), user: comp.c || '', pass: comp.d || '' } : {};
    c.make = { key: 'create|' + c.name + '|' + iso(now), at: iso(now) };
    const lb = labelOf(c);   // TRACK에 들어간 CAR는 자리 코드 이름으로, 아직이면 이름 없이 (들어가면 이름을 붙여요)
    ops.push({ op: 'create', key: c.make.key, car: c.name, label: lb || mask(c.name), ...(lb ? { pname: lb } : {}), email: c.name, password: c.secret || '', settings: growOf(jk(c)), ...px });
    settings.creates.push(now); room--;
  }
  if (ops.length) saveSettings();
  const left = wantMake.filter((c) => !c.make).length;
  const makeNote = left ? '프로필 만들기: 남은 ' + left + '개, 이번 1시간 ' + settings.creates.length + '/' + CREATE_CAP
    : !canCreate && db.cars.some((c) => c.state !== 'OUT' && !hasProfile(c) && c.secret) ? '프로필 만들기는 타워 0.3.0부터 (지금 ' + (b.v || '?') + ')' : null;
  const tracks = db.tracks.filter((t) => drives.has(t.pc));
  const runners = runnersOf(tracks, now);
  const shiftOf = (t, cur) => day + '|' + t.name + '|' + cur.seat + '|' + cur.car;
  // 새 캐릭터는 오래 기다린 것부터 (12-18 1-8-H: TRACK 번호순이라 앞 번호의 새 캐릭터들에게 계속 밀림). 키우던 캐릭터는 그대로 앞에
  const waited = (t) => { const r = runners.get(t.name), c = r && find('cars', r.car); return !c || c.level ? 0 : c.tries && c.tries.shift === shiftOf(t, r) ? ms(c.tries.since) : now; };
  tracks.sort((a, b) => waited(a) - waited(b));
  const noAgent = new Set();
  const runnerCars = new Set([...runners.values()].map((r) => r.car));
  const nameOk = (prof, lb) => !lb || String(prof.name || '').trim() === lb;
  powerTick({ pc, drives, profiles, ops }, now);
  const shut = (c) => !!(c.off || c.kill);   // 끄기는 powerTick이 보내요 (한 CAR에 끄기를 두 군데서 보내지 않게)
  for (const t of tracks) {
    const comp = t.component ? find('components', t.component) : null;
    const px = comp ? { ip: comp.a, port: Number(comp.b), user: comp.c || '', pass: comp.d || '' } : {};
    const crew = [...t.cars.filter(Boolean), ...extrasOf(t, now)];   // 자리 + 하루 추가 플레이를 하는 15레벨 CAR
    const unfit = new Set();   // 프록시 · 설정 프로필이 아직 TRACK과 다른 CAR는 켜지 않아요 (다른 심장으로 켜지지 않게)
    crew.forEach((n) => {
      const c = find('cars', n); if (!c) return;
      const label = labelOf(c) || code(t) + '-' + S.SEATS[t.cars.indexOf(n)];
      if (!hasProfile(c)) return;   // 만들기는 위에서 (한도 안에서, 자리에 앉은 CAR 먼저)
      const prof = profiles.get(c.violet_id);   // 이름 · 프록시 · 설정 프로필이 TRACK과 다르면 고치기 (원하는 모양마다 한 번, 꺼져 있을 때만)
      const wantProxy = comp ? proxyId(px.ip, px.port) : 0;
      const setName = growOf(jk(c)), wantSet = settingsId(setName);
      const off = Number(prof.proxy_id || 0) !== Number(wantProxy || -1) || Number(prof.settings_profile_id || 0) !== Number(wantSet);
      if (off) unfit.add(n);
      if (wantSet && (off || !nameOk(prof, label)) && !prof.running) {
        const key = 'update|' + n + '|' + (comp ? comp.name : '') + '|' + setName + '|' + label;
        const o = opSend(c, 'upd', key, now);
        if (o) ops.push({ op: 'update', key: o.key, car: n, label, pname: label, profile_id: c.violet_id, settings: setName, ...px });
      }
    });
    // 켜져 있던 게임이 VCW가 끄지 않았는데 꺼지면 최근 일에 남기고, 차례면 1분 30초 뒤에 다시 켜요 (튕김 · 다른 스크립트가 끔 · 정지 등, 2026-12-17)
    const cur = runners.get(t.name);
    for (const n of crew) {
      const c = find('cars', n), prof = hasProfile(c) ? profiles.get(c.violet_id) : null;
      if (!prof) continue;
      if (prof.running) { if (!c.run_since) { c.run_since = iso(now); if (prof.auto_relaunch === true && c.gone_at && now - ms(c.gone_at) < BACK_MS) { c.re_at = c.run_since; ev('launch', who(c) + ' 다시 켜짐 (hyeong AIO의 바이올렛 자동 재실행)', now); } } continue; }
      if (!c.run_since) continue;
      const mine = c.stop && ms(c.stop.at) >= ms(c.run_since);
      if (!mine) { c.gone_at = iso(now); ev('gone', who(c) + ' 게임이 꺼짐 (켜진 지 ' + Math.round((now - ms(c.run_since)) / 60000) + '분, VCW가 끈 게 아님)' + (cur && cur.car === n ? ' → ' + secs(GONE_WAIT_MS) + ' 뒤 다시 켜요' : ''), now, takeTrail(n)); }
      delete c.run_since; delete c.over_at;
    }
    if (cur) delete find('cars', cur.car).over_at;
    // 차례가 아닌데 켜져 있는 이 TRACK의 CAR는 끄고, 다 꺼진 뒤에 차례인 CAR를 켜요 (심장은 한 번에 하나)
    let other = false;
    for (const n of crew) {
      const c = find('cars', n), prof = hasProfile(c) ? profiles.get(c.violet_id) : null;
      if (prof && prof.running && !(cur && cur.car === n)) {
        other = true;
        if (late(c, now)) continue;   // KPQ가 끝날 때까지 다음 CAR가 기다려요
        const key = 'stop|' + n + '|' + day + '|' + (cur ? cur.seat + '|' + cur.car : 'none');
        const o = settings.nostop || shut(c) ? null : opSend(c, 'stop', key, now);   // 끄기 멈춤 (형 2026-12-18): 안 꺼요
        if (o) { ops.push({ op: 'terminate', key: o.key, car: n, label: code(t), profile_id: c.violet_id }); ev('stop', who(c) + ' 끄기' + (o.n > 1 ? ' (다시 ' + o.n + ')' : '') + ' · 차례 아님 (' + code(t) + ' 지금 ' + (cur && cur.min ? turnOf(t, cur) : cur ? cur.seat : '없음') + ')', now); }
      }
    }
    // 이 TRACK에서 켰다가 자리를 떠난 CAR(15 → WAIT 등)가 아직 켜져 있어도 심장을 쓰는 중 → 꺼질 때까지 다음 CAR를 안 켜요 (끄기는 아래에서)
    for (const c of db.cars) if (c.launch && c.launch.track === t.name && !t.cars.includes(c.name) && hasProfile(c) && profiles.get(c.violet_id).running) other = true;
    if (cur) {
      const c = find('cars', cur.car), prof = hasProfile(c) ? profiles.get(c.violet_id) : null;
      const shift = shiftOf(t, cur);
      if (!c.tries || c.tries.shift !== shift) {   // 이 차례 첫 번째 (예전 서버가 이미 켰으면 1번 한 것으로)
        const old = c.launch && c.launch.key === 'launch|' + shift;
        c.tries = { shift, since: iso(now), n: old ? 1 : 0, total: old ? 1 : 0, last_at: old ? c.launch.at : null };
      }
      const T = c.tries;
      const due = prof && !prof.running && !other && !unfit.has(cur.car) && !c.attention && !shut(c) && !freshWait(c, t.pc, now) && (!T.last_at || now - ms(T.last_at) >= RETRY_MS) && !(c.gone_at && now - ms(c.gone_at) < GONE_WAIT_MS);
      const byAgent = agentReady(t.pc, now);   // 다른 PC는 에이전트로만 (타워는 자기 PC에서만 켤 수 있어요)
      if (prof && prof.running) { if (T.n && T.last_at && now - ms(T.last_at) >= OK_RUN_MS) { T.n = 0; T.last_at = null; } fixSick(c, t.pc, byAgent || t.pc === pc, now); }
      else if (due && t.pc !== pc && !byAgent) noAgent.add(t.pc);
      else if (due) {
        if (T.n >= MAX_TRIES) { c.attention = { at: iso(now), why: '켜기 ' + MAX_TRIES + '번 안 됨' + (c.launch && c.launch.error ? ' (' + c.launch.error + ')' : ' (켜졌다 꺼짐 · 안 켜짐)') }; ev('attn', who(c) + ' 확인 필요 · ' + c.attention.why, now); }
        else {
          T.n++; T.total = (T.total || 0) + 1; T.last_at = iso(now);
          if (!c.level) { settings.fresh_next = { ...freshNext(), [t.pc]: now + freshGap() }; delete settings.fresh_at; saveSettings(); }
          const key = 'launch|' + shift + '|' + T.since + '|' + T.total;   // 타워는 같은 key를 한 번만 하니까, 켤 때마다 새 key
          c.launch = { key, at: iso(now), pc: t.pc, track: t.name, n: T.n, ...(byAgent ? { by: 'agent' } : {}) };
          const op = { op: 'launch', key, car: cur.car, label: labelOf(c) || turnOf(t, cur), profile_id: c.violet_id, profile: prof.name };
          if (byAgent) { if (!agentQ.has(t.pc)) agentQ.set(t.pc, []); agentQ.get(t.pc).push({ op, at: now }); } else ops.push(op);
          ev('launch', who(c) + ' 켜기' + (T.n > 1 ? ' (다시 ' + T.n + '/' + MAX_TRIES + ')' : '') + ' · ' + turnOf(t, cur) + (byAgent ? ' · 에이전트' : ''), now);
        }
      }
    }
    // 차례인 CAR가 확인 필요면 꺼요 (로그인을 되풀이하지 않게). 차례가 아닌 것 · 격리된 것은 위에서 껐어요 (두 군데서 보내면 연락마다 끄기가 나가서)
    for (const n of cur ? [cur.car] : []) {
      const c = find('cars', n), prof = hasProfile(c) ? profiles.get(c.violet_id) : null;
      if (settings.nostop || !prof || !prof.running || shut(c) || !c.attention || byHand(c)) continue;
      const key = 'stop|' + n + '|attn|' + c.attention.at;
      const o = opSend(c, 'stop', key, now);
      if (o) { ops.push({ op: 'terminate', key: o.key, car: n, label: labelOf(c) || n, profile_id: c.violet_id }); ev('stop', who(c) + ' 끄기' + (o.n > 1 ? ' (다시 ' + o.n + ')' : '') + ' · 확인 필요', now); }
    }
  }
  for (const d of noAgent) if (!heldPcs.has(d)) { heldPcs.add(d); ev('agent', 'PC ' + d + ' 에이전트가 없어서 켜기를 기다려요 (총괄 타워는 그 PC에서 못 켜요)', now); }
  for (const d of [...heldPcs]) if (drives.has(d) && !noAgent.has(d)) heldPcs.delete(d);
  // 이 타워가 맡는 PC에서 켰던 CAR가 TRACK을 떠났는데(15 → WAIT 등) 아직 켜져 있으면 끄기. 체크 중인 CAR는 빼요
  for (const c of db.cars) {
    if (!c.launch || !drives.has(c.launch.pc) || runnerCars.has(c.name) || checking(c) || rcOn(c) || shut(c) || trackOf(c, now)) continue;
    const prof = hasProfile(c) ? profiles.get(c.violet_id) : null;
    if (prof && prof.running && !settings.nostop) {
      const key = 'stop|' + c.name + '|left|' + c.state + '|' + (c.at15 || '');
      const o = opSend(c, 'stop', key, now);
      if (o) { ops.push({ op: 'terminate', key: o.key, car: c.name, label: c.state, profile_id: c.violet_id }); ev('stop', who(c) + ' 끄기' + (o.n > 1 ? ' (다시 ' + o.n + ')' : '') + ' · TRACK을 떠남 (' + c.state + ')', now); }
    }
  }
  // Violet 자동 다시 켜기: hyeong AIO가 게임이 튕기면 스스로 다시 켜지게 켜 둬요(「바이올렛 자동 재실행」) → 차례인 동안은 그대로 둬요.
  // 차례가 아니거나 끌 CAR는 그것을 먼저 꺼요 (VCW가 끈 게임을 Violet이 다시 켜면 심장이 겹쳐서). 타워 0.3.1부터, 켜져 있어도 됨. 켤 때마다 다시 켜지니까 켜기마다 한 번
  if (towerAtLeast(b.v, '0.3.1')) {
    for (const c of db.cars) {
      if (!hasProfile(c) || profiles.get(c.violet_id).auto_relaunch !== true) continue;
      const t = c.home ? find('tracks', c.home) : seatAt.get(c.name);
      if (!t || !drives.has(t.pc) || (runnerCars.has(c.name) && !shut(c) && (!c.attention || byHand(c))) || late(c, now)) continue;
      const o = opSend(c, 'nrl', 'norelaunch|' + c.name + '|' + ((c.launch && c.launch.at) || ''), now);
      if (o) ops.push({ op: 'norelaunch', key: o.key, car: c.name, label: labelOf(c) || c.name, profile_id: c.violet_id });
    }
    ops.sort((a, b) => (b.op === 'norelaunch') - (a.op === 'norelaunch'));   // 끄기보다 먼저
  }
  for (const c of db.cars) if (c.run_since && !seatAt.has(c.name) && !trackOf(c, now)) delete c.run_since;   // 자리를 떠난 CAR는 꺼짐 기록을 안 해요
  // 자리를 떠난 CAR(WAIT 등)도 이름표가 바뀌면(TRACK이 PC를 옮김 등) 이름만 고쳐요 (0.3.0부터, 꺼져 있을 때만)
  if (towerAtLeast(b.v, '0.3.0')) for (const c of db.cars) {
    const home = c.home ? find('tracks', c.home) : null, lb = labelOf(c);
    if (!home || !drives.has(home.pc) || !lb || trackOf(c, now) || !hasProfile(c)) continue;
    const prof = profiles.get(c.violet_id);
    if (nameOk(prof, lb) || prof.running) continue;
    const key = 'rename|' + c.name + '|' + lb;
    const o = opSend(c, 'ren', key, now);
    if (o) ops.push({ op: 'rename', key: o.key, car: c.name, label: lb, pname: lb, profile_id: c.violet_id });
  }
  // 체크 (형이 화면에서 누른 CAR만): 그 CAR 프로필을 체크 설정 프로필로 한 번 켜요. 끝나면 체크 루아가 결과를 보내고 게임을 꺼요
  for (const c of db.cars) {
    if (!c.check_req || !hasProfile(c)) continue;
    const home = (c.launch && c.launch.pc) || (db.tracks.find((t) => t.name === c.wait_track) || {}).pc;
    if (home !== pc || profiles.get(c.violet_id).running) continue;
    const key = 'check|' + c.name + '|' + c.check_req;
    if (!c.launch || c.launch.key !== key) { c.launch = { key, at: iso(now), pc, check: true }; ops.push({ op: 'launch', key, car: c.name, label: 'CHECK', profile_id: c.violet_id, settings: check }); ev('launch', who(c) + ' 체크 프로필로 켜기', now); }
  }
  recheckTick({ pc, v: b.v, drives, profiles, proxyId, settingsId, ops }, now);
  save('cars'); save('pcs');
  const note = !settingsId(grow) ? 'Violet에 설정 프로필 "' + grow + '"가 없어요' : makeNote;
  return { ok: true, ops, note };
}
// hyeong AIO의 보고 (15초마다, 주소는 예전 워커와 같은 /api/lua/worker): 레벨 · 맵 · 채널 · 메소 · 하는 일(doing) · 로그인을 기다리는 까닭(hold) · 형이 봐야 할 말(say).
// 답은 켜 둘지(run) 끌지(stop)뿐이에요: 차례 끝 · 15작에서 15를 찍음 · 허가 대기 · 확인 필요 · 꺼 둠. 맵 · 채널 · 파티 · 설정은 hyeong AIO가 정해요
function workerTick(b, now = Date.now()) {
  const c = carByVid(b.profile_id);
  if (!c) return guestTick(b, now);
  if (db.guests.length) guestGone((g) => g.guest === c.violet_id);   // 이제 등록한 캐릭터
  const field = b.stage === 'field';
  if (!field || num(b.level) != null) c.work_at = iso(now);
  if (field && num(b.level) != null && c.attention && byHand(c)) { ev('track', who(c) + ' 형이 직접 켜서 들어감 → 확인 필요 풀림', now); delete c.attention; }
  if (field) delete c.login_at; else if (!c.login_at) c.login_at = iso(now);   // 로그인 화면이 이어진 시간
  if (c.launch && c.launch.pc) pcHear(c.launch.pc, now);
  seen(c, b, now);
  if (b.v) c.worker_v = str(b.v, 12);
  aioSeen(c, b, now); jobCheck(c, b, now);
  if (b.box && !field) loginBox(c, b.box, now);
  if (Array.isArray(b.log) && settings.rec !== false) takeLog(c, b, now);
  kpqTidy(now);
  return { ...workerAnswer(c, now), rec: settings.rec !== false, ...(field || kpqTeamOf(c) || kpqGo() != null ? { kpq: kpqNews(c, now) } : {}), ...(field ? { near: nearOf(c, now) } : {}), ...talkTick(b, c, now) };
}
// 등록 안 한 캐릭터 (형 2026-12-27 "한 10개 정도 테스트" → "VCW에 보이게 만들기"): Violet 게임 프로필로 켜서 보고해 오면 이름 · 레벨 · 맵 · 죽은 곳을 적고, 행동 기록과 통계에도 넣어요.
// VCW가 켜거나 끄지 않아요. 답은 늘 "계속"이고 맵 · 파티 · KPQ · 대사는 아무것도 안 보내서, 게임 안에서는 등록 안 했을 때와 똑같이 움직여요.
// 7일 동안 소식이 없으면 목록에서 빼요 (통계와 행동 기록은 남아요). CAR로 등록하면 그때부터 CAR로만 보여요
const GUEST_MAX = 200, GUEST_MS = 7 * DAY, DIES_MAX = 30;
let guestTimer = null;
const guestSave = () => { if (!guestTimer) guestTimer = setTimeout(() => { guestTimer = null; save('guests'); }, 3000); };
function guestGone(out) { const keep = db.guests.filter((g) => { if (out(g)) { live.delete(g.name); trails.delete(g.name); return false; } return true; }); if (keep.length !== db.guests.length) { db.guests = keep; guestSave(); } }
const guestSweep = (now = Date.now()) => guestGone((g) => !(now - ms(g.seen_at) < GUEST_MS));   // 켤 때와 한 시간마다도 봐요 (새 캐릭터가 안 와도 7일 지난 것은 빠지게)
function guestTick(b, now) {
  const id = Number(b.profile_id), yes = { ok: true, cmd: 'run', note: '등록 안 한 캐릭터예요 (VCW는 기록만 해요)', rec: settings.rec !== false };
  if (!Number.isInteger(id) || id < 1) return yes;
  const field = b.stage === 'field', char = str(b.char, 30).trim(), lv = field ? num(b.level) : null;
  let c = db.guests.filter((g) => g.guest === id && (!char || g.char === char)).sort((x, y) => ms(y.seen_at) - ms(x.seen_at))[0];   // 한 프로필의 캐릭터마다 따로. 로그인 화면은 마지막에 하던 캐릭터
  if (!c) {
    if (!char) return yes;   // 로그인 화면뿐이면 아직 안 적어요
    guestSweep(now);
    if (db.guests.length >= GUEST_MAX) return yes;
    c = { name: '#' + id + ' ' + char, guest: id, char, at: iso(now), lv0: lv, dies: [], died: 0 }; db.guests.push(c);
    ev('guest', char + ' (등록 안 한 캐릭터) 보고 시작' + (lv ? ', ' + lv + '레벨' : ''), now);
  }
  c.seen_at = iso(now); c.stage = str(b.stage, 10);
  if (b.v) c.worker_v = str(b.v, 12);
  if (lv != null) { c.level = lv; if (c.lv0 == null) c.lv0 = lv; }
  if (num(b.map) != null) { c.map = b.map; c.map_name = (MAPS[b.map] || {}).n || '맵 ' + b.map; }
  if (num(b.ch) != null) c.ch = b.ch;
  if (num(b.meso) != null) c.meso = b.meso;
  aioSeen(c, b, now);
  const off = num(b.now) != null ? now - b.now : 0;
  const log = arr(b.log).slice(-300).filter((L) => {
    if (!L || L.k !== 'die') return true;
    const at = Math.max(now - 30 * DAY, Math.min(now, num(L.t) != null ? L.t + off : now));   // 시각이 이상해도 날짜로 읽히게 (행동 기록과 같은 30일 안으로)
    if (c.dies.some((d) => Math.abs(ms(d.at) - at) < 5000)) return false;   // 답을 못 받아 다시 보낸 줄: 두 번 안 세요
    c.died++; c.dies = [{ at: iso(at), map: num(L.m) ?? c.map ?? null, lv: c.level || null }, ...c.dies].slice(0, DIES_MAX); return true;
  });
  if (log.length && settings.rec !== false) takeLog(c, { log, now: b.now }, now);
  guestSave();
  return yes;
}
// 화면에: 오늘(한국 날짜)의 게임 시간 · 경험치, 경험치가 안 오른 지 몇 분 (1분 기록으로. 멈춤 · KPQ처럼 안 올라도 되는 일은 빼고)
function guestsView(now = Date.now()) {
  const day = (stats.S.days[kstDay(now)] || {}).cars || {};
  return db.guests.map((c) => {
    const d = day[c.name], q = stats.last.get(c.name), still = c.stage === 'field' && !NO_EXP.includes(c.doing) && q && q.eg != null && now - q.at < 180000 ? Math.round((q.at - q.up) / 60000) : 0;
    return { ...carView(c, now), dies: c.dies.map((x) => ({ ...x, name: x.map != null ? (MAPS[x.map] || {}).n || '맵 ' + x.map : '?' })), ...(d ? { today: { min: Math.round(d.min), exp: Math.round(d.exp), meso: Math.round(d.meso) } } : {}), ...(still >= STUCK_MIN ? { still } : {}) };
  });
}
// 버그 리포트 (형 2026-12-27 "버그 보내는 칸 이런 거 다 이제 vcw로"): hyeong AIO 메뉴 「버그 리포트」의 보내기. 예전에는 스크립트 제작자 서버로 가던 것을 VCW가 받아요.
// 글 한 덩이(text/plain)로 와요. 줄마다 이름=값: text(적은 글) · profile(게임 프로필 번호) · lv · map · row(설정) · log(최근 5분 기록). 이름 · 이메일 · IP는 루아가 가려서 보내요.
// 답은 한 줄: "ok\t번호" (받음) · "busy\t까닭" (잠시 뒤 다시) · "bad\t까닭" (못 읽음). 최근 BUG_MAX개만 두고, 글은 DATA_DIR/bugs/<번호>.txt.gz
// 막힘 사진 (형 2026-12-30): 막히거나 죽거나 오류가 나면 AIO가 스스로 보내요. 같은 글에 kind=stuck|death|error 줄이 있고, 사진은 POST /api/lua/shot?id=<글의 id> 로 따로 와요 (JPEG 그대로, <번호>.jpg).
// 손으로 보낸 글과 따로 세요: 스스로 보낸 것이 아무리 많아도 형이 보낸 50개는 안 밀려요
const BUG_KINDS = ['stuck', 'death', 'error'], AUTO_MAX = 60, AUTO_BURST = 40, SHOT_BYTES = 2200000, SHOT_LATE_MS = 600000;
const BUG_DIR = path.join(DATA_DIR, 'bugs'), BUG_INDEX = path.join(BUG_DIR, 'index.json'), BUG_MAX = 50, BUG_BYTES = 2000000, BUG_BURST = 20, BUG_BURST_MS = 600000;
let bugs = { no: 0, rows: [] };
// 목록 파일이 깨졌으면: 읽히는 줄만 쓰고, 번호는 남아 있는 글 파일보다 뒤에서 이어요 (옛 글을 덮어쓰지 않게)
function bugLoad() {
  let f = null, bad = false;
  try { f = JSON.parse(fs.readFileSync(BUG_INDEX, 'utf8')); } catch (e) { bad = e.code !== 'ENOENT'; }
  const rows = f && Array.isArray(f.rows) ? f.rows.filter((x) => x && Number.isInteger(x.no) && x.no > 0 && typeof x.id === 'string' && typeof x.text === 'string') : [];
  let onDisk = 0; try { for (const n of fs.readdirSync(BUG_DIR)) { const m = /^(\d{1,9})\.txt\.gz$/.exec(n); if (m) onDisk = Math.max(onDisk, Number(m[1])); } } catch { /* 폴더가 아직 없음 */ }
  bugs = { no: Math.max(Number(f && f.no) || 0, onDisk, ...rows.map((x) => x.no)), rows };
  if (bad || (f && Array.isArray(f.rows) && rows.length !== f.rows.length)) console.error('bugs: 목록 파일(index.json)을 다 읽지 못했어요. 읽힌 ' + rows.length + '개만 보여요. 번호는 ' + (bugs.no + 1) + '번부터 이어요');
}
const bugFile = (no) => path.join(BUG_DIR, no + '.txt.gz'), shotFile = (no) => path.join(BUG_DIR, no + '.jpg');
function bugSave() { fs.mkdirSync(BUG_DIR, { recursive: true }); fs.writeFileSync(BUG_INDEX + '.tmp', JSON.stringify(bugs)); fs.renameSync(BUG_INDEX + '.tmp', BUG_INDEX); }
function bugDrop(nos) { const out = bugs.rows.filter((x) => nos.includes(x.no)); for (const x of out) for (const f of [bugFile(x.no), shotFile(x.no)]) { try { fs.rmSync(f, { force: true }); } catch { /* 이미 없음 */ } } if (out.length) { bugs.rows = bugs.rows.filter((x) => !nos.includes(x.no)); bugSave(); } return out.length; }
function bugIn(text, now = Date.now()) {
  if (typeof text !== 'string' || !text.trim()) return 'bad\tempty';
  if (Buffer.byteLength(text) > BUG_BYTES) return 'bad\ttoo big';
  const f = {};
  for (const line of text.split('\n', 60)) { const m = /^([a-z]+)=([\s\S]*)$/.exec(line.replace(/\r$/, '')); if (m && !(m[1] in f) && m[1] !== 'row' && m[1] !== 'log') f[m[1]] = m[2]; }
  if (f.v !== '1' || !/^[0-9a-f]{16}$/.test(f.id || '') || f.text == null) return 'bad\tformat';
  const again = bugs.rows.find((x) => x.id === f.id); if (again) return 'ok\t' + again.no;   // 답을 못 받아 다시 보낸 것
  const kind = BUG_KINDS.includes(f.kind) ? f.kind : null, same = (x) => !!x.kind === !!kind;
  if (bugs.rows.filter((x) => same(x) && now - ms(x.at) < BUG_BURST_MS).length >= (kind ? AUTO_BURST : BUG_BURST)) return 'busy\ttoo many';
  const pid = /^\d{1,12}$/.test(f.profile || '') ? Number(f.profile) : null, c = pid != null ? carByVid(pid) : null, g = pid != null && !c ? db.guests.filter((x) => x.guest === pid).sort((x, y) => ms(y.seen_at) - ms(x.seen_at))[0] : null;
  const n = (v) => (/^-?\d{1,12}$/.test(v || '') ? Number(v) : null), map = n(f.map), no = ++bugs.no;
  const row = { no, id: f.id, at: iso(now), ...(kind ? { kind, ...(/^[a-z_]{1,30}$/.test(f.shot || '') ? { noshot: f.shot } : {}) } : {}), who: c ? who(c) : g ? labelOf(g) : pid != null ? '프로필 ' + pid : '?', ...(c ? { car: c.name } : {}), profile: pid, text: noMail(str(f.text.replace(/\\n/g, ' '), 300)),
    lv: n(f.lv), map, map_name: map != null ? (MAPS[map] || {}).n || '맵 ' + map : null, ch: n(f.ch), job: n(f.job), stage: str(f.stage, 20), version: str(f.version, 20), build: str(f.build, 40), bytes: Buffer.byteLength(text) };
  fs.mkdirSync(BUG_DIR, { recursive: true }); fs.writeFileSync(bugFile(no), zlib.gzipSync(text.replace(/^text=(.*)$/m, (l, t) => 'text=' + noMail(t))));   // 적은 글 속 메일 주소는 보관하는 글에서도 가려요 (기록 · 설정은 루아가 가려서 보내요)
  bugs.rows.unshift(row); bugDrop(bugs.rows.filter(same).slice(kind ? AUTO_MAX : BUG_MAX).map((x) => x.no)); bugSave();
  ev('bug', row.who + (kind ? ' 막힘 사진 ' : ' 버그 리포트 ') + no + '번: ' + str(row.text, 100), now);
  return 'ok\t' + no;
}
// 그 글의 사진 한 장. 글이 먼저 와 있어야 하고(id로 찾아요), 스스로 보낸 글에만, 한 번만 받아요. 다시 보낸 것은 그대로 "ok"
function shotIn(id, buf, now = Date.now()) {
  const x = bugs.rows.find((y) => y.kind && y.id === id);
  if (!x || now - ms(x.at) > SHOT_LATE_MS) return 'bad\tno report';
  if (x.shot) return 'ok\t' + x.no;
  if (buf.length > SHOT_BYTES) return 'bad\ttoo big';
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return 'bad\tnot a jpeg';
  fs.mkdirSync(BUG_DIR, { recursive: true }); fs.writeFileSync(shotFile(x.no), buf); x.shot = buf.length; bugSave();
  return 'ok\t' + x.no;
}
function serveShot(res, no) {
  const x = bugs.rows.find((y) => y.no === Number(no) && y.shot);
  let body = null; try { body = x && fs.readFileSync(shotFile(x.no)); } catch { /* 파일이 없음 */ }
  return body ? send(res, 200, body, 'image/jpeg') : send(res, 404, { error: '사진이 없어요' });
}
function serveBug(res, no) {
  const x = bugs.rows.find((y) => y.no === Number(no));
  if (!x || !fs.existsSync(bugFile(x.no))) return send(res, 404, { error: '없는 리포트예요' });
  let body; try { body = zlib.gunzipSync(fs.readFileSync(bugFile(x.no))); } catch { return send(res, 404, { error: '글 파일이 깨져서 못 읽어요' }); }
  return send(res, 200, body, 'text/plain; charset=utf-8');
}
// 덤브액션이 안 돼도 켜고 끄는 답은 그대로 나가게
function talkTick(b, c, now) { try { return Talk.tick(b, c, now); } catch (e) { console.error('talk:', e && e.stack || e); return {}; } }
// 같은 월드 · 같은 맵에 있는 내 캐릭터 (형 2026-12-26 "한번에 200개쯤, 겹치는 건 필연이니 파티를"). 파티를 맺을지는 hyeong AIO가 정하고, VCW는 누가 있는지만 알려 줘요:
// Violet의 게임 목록에 다 안 나올 때도 서로를 남으로 안 보게. 45초 안에 게임 안에서 소식이 있던 것만
const NEAR_MS = 45000, NEAR_MAX = 60;
function nearOf(me, now) {
  const out = [];
  if (me.map == null) return out;
  for (const c of db.cars) {
    if (c === me || !c.char || c.map !== me.map || c.ch == null || c.stage !== 'field' || !(now - ms(c.work_at) < NEAR_MS) || (c.world ?? null) !== (me.world ?? null)) continue;
    out.push({ name: c.char, level: c.level || 0, map: c.map, ch: c.ch });
    if (out.length >= NEAR_MAX) break;
  }
  return out;
}
// KPQ (형 2026-12-26 "모자랄 때만 돕기", "KPQ 탭을 만들고 안 한 애들끼리 묶어서 내가 시키면 하게, 자동은 현재 하던 대로").
// 모이고 도는 방법은 hyeong AIO의 자동 파티 그대로예요. VCW는 게임끼리 못 보는 것과 형이 시킨 것만 알려 줘요:
// did = KPQ 퀘스트를 끝낸 캐릭터, off = KPQ를 꺼 뒀거나 100초 넘게 소식이 없는(스크립트가 멈춘) 캐릭터. KPQ 레벨만, 하루 안에 소식이 있던 것만.
// go = 자동 켬 true · 끔 false (안 보내면 게임 안의 스위치대로), team = 이 캐릭터를 묶어 보낸 네 명, held = 다른 팀으로 묶어 보낸 캐릭터 (옛 hyeong AIO도 안 부르게 off에도 넣어요)
// 서버가 막 켜졌거나 그 PC의 소식이 통째로 끊겼으면 소식이 없는 것을 멈춘 것으로 안 봐요
const KPQ_QUIET_MS = Number(process.env.VCW_KPQ_QUIET_MS) || 100000, KPQ_V = '0.8.0', KPQ_AUTO = ['aio', 'on', 'off'], KPQ_NO = ['OUT', 'FINISH', 'R.FINISH'];   // KPQ_V: 이 보고 형식부터 시킨 것을 따라요
const kpqSet = () => { const k = settings.kpq && typeof settings.kpq === 'object' ? settings.kpq : {}; return { auto: KPQ_AUTO.includes(k.auto) ? k.auto : 'aio', ch: int(k.ch, 3, 9, 5), teams: arr(k.teams) }; };
const kpqGo = () => ({ on: true, off: false })[kpqSet().auto];
const kpqTeamOf = (c) => kpqSet().teams.find((t) => t.cars.includes(c.name)) || null;
const kpqDid = (c) => !!(c.goal && c.goal.kpq === 'O' && (!c.goal.char || !c.char || c.goal.char === c.char));
const kpqLv = (c) => c.level >= S.KPQ_LV[0] && c.level <= S.KPQ_LV[1];
const kpqCan = (c) => vnum(c.worker_v) >= vnum(KPQ_V);
function kpqNews(me, now) {
  const did = [], off = [], held = [], go = kpqGo(), mine = kpqTeamOf(me);
  for (const c of db.cars) {
    const quiet = now - ms(c.work_at);
    if (!c.char || !c.work_at || !(quiet < 86400000) || !kpqLv(c)) continue;
    const L = liveNow(c, now), h = pcHeard.get(c.launch && c.launch.pc), t = kpqTeamOf(c), away = t && t !== mine;
    if (kpqDid(c)) did.push(c.char);
    if (away) held.push(c.char);
    if (away || (!t && !(go && kpqCan(c)) && L && L.set && L.set.kpq === false) || (quiet > KPQ_QUIET_MS && now - Math.max(BOOT, h ? h.since : 0) > KPQ_QUIET_MS)) off.push(c.char);
  }
  return { did, off, ...(held.length ? { held } : {}), ...(go != null ? { go } : {}), ...(mine ? { team: { id: mine.id, ch: mine.ch, names: mine.cars.map((n) => (find('cars', n) || {}).char || n) } } : {}) };
}
function kpqSave(k) { settings.kpq = { ...kpqSet(), ...k }; saveSettings(); }
const kpqNames = (t) => t.cars.map((n) => (find('cars', n) ? who(find('cars', n)) : n)).join(', ');
// 팀이 저절로 끝나는 때: 모두 KPQ 퀘스트를 끝냈거나, 한 명이 이제 못 가게 됐을 때 (30레벨 넘김 · 격리 · 지움 · 다른 캐릭터). 판 안에서 레벨을 넘긴 것은 나올 때까지 기다려요.
// 잠깐 꺼진 것은 끝이 아니에요: 나머지는 사냥하고, 다시 켜지면 저절로 모여요
function kpqGone(t, now) {
  const cs = t.cars.map((n) => find('cars', n)), k = cs.findIndex((c, i) => !c || c.state === 'OUT' || (t.chars && c.char && c.char !== t.chars[i]));
  if (k >= 0) return (cs[k] ? who(cs[k]) : t.cars[k]) + (!cs[k] ? ' 지움' : KPQ_NO.includes(cs[k].state) ? ' ' + (S.LABEL[cs[k].state] || cs[k].state) : ' 캐릭터가 바뀜');
  const busy = (c) => c.doing === 'kpq_runner' && now - ms(c.work_at) < KPQ_QUIET_MS;
  if (cs.every(kpqDid)) return '모두 끝냄';
  const over = cs.find((c) => c.level > S.KPQ_LV[1] && !busy(c)); return over ? who(over) + ' ' + over.level + '레벨 (KPQ는 ' + S.KPQ_LV[1] + '레벨까지)' : null;
}
function kpqTidy(now = Date.now()) {
  const over = kpqSet().teams.map((t) => [t, kpqGone(t, now)]).filter(([, why]) => why);
  if (over.length) { over.forEach(([t, why]) => ev('kpq', 'KPQ 팀 끝: ' + why + ' (' + kpqNames(t) + ')', now)); kpqDrop(over.map(([t]) => t.id), now); }
  kpqStay(now);
}
// 묶어 보낸 네 명은 차례가 끝나도 KPQ 퀘스트를 끝낼 때까지 켜 둬요 (형 2026-12-26 "그거까진 하고 꺼야죠"). c.kpq_over = { at }: 그 자리의 차례를 이어 달리는 중.
// 차례 안에서와 똑같이 다뤄요(튕기면 다시 켜기 등, S.running). 같은 자리의 다음 CAR는 그만큼 늦게 시작해요.
// 끝나는 때: 팀이 끝남 · 꺼 둠 · 확인 필요 · 자기 차례가 다시 옴 · 넷 가운데 누가 30분(LATE_MS) 넘게 못 들어옴 (셋이서는 KPQ를 못 해요)
function kpqLost(c, now, boot = BOOT) {   // 게임에 못 들어온 지 오래됨. 서버가 꺼져 있던 동안은 안 세요
  const long = (t) => !!t && now - Math.max(boot, ms(t)) > LATE_MS;
  return !c || !c.work_at || long(c.work_at) || long(c.login_at) || (['paused', 'off', 'errors'].includes(c.doing) && long(c.doing_at));
}
function kpqStay(now) {
  const teams = kpqSet().teams, list = db.cars.filter((c) => c.kpq_over || teams.some((t) => t.cars.includes(c.name))); if (!list.length) return;
  const seats = new Map(list.map((c) => [c, seatOf(c.name)])), tracks = [...new Set([...seats.values()].filter(Boolean).map((s) => s.track))].filter((t) => !t.forming), sched = schedOf(tracks, now); let any = false;
  for (const c of list) {
    const t = kpqTeamOf(c), s = seats.get(c), cur = s && S.current(sched, s.track.name, now), turn = !!(cur && cur.car === c.name), was = c.kpq_over;
    const gone = t && t.cars.map((n) => find('cars', n)).find((m) => kpqLost(m, now, was ? BOOT : 0)), ok = t && s && !turn && !gone && !s.track.forming && canRun(c) && !c.off && !(c.attention && !byHand(c));
    if (was && !ok) {
      delete c.kpq_over; any = true; if (gone) c.over_at = was.at;   // 못 오는 캐릭터 때문이면 더 안 기다려요
      if (!turn) ev('kpq', who(c) + ' 차례 지나 켜 둔 것 끝 (' + (gone ? who(gone) + ' ' + Math.round(LATE_MS / 60000) + '분 넘게 못 들어옴' : !t ? 'KPQ 팀 끝' : c.off ? '꺼 둠' : c.attention ? '확인 필요' : '자리가 바뀜') + ')', now);
    } else if (!was && ok && (c.run_since || (c.gone_at && now - ms(c.gone_at) < BACK_MS)) && !s.track.cars.some((n) => n && n !== c.name && (find('cars', n) || {}).run_since)) {
      c.kpq_over = { at: iso(now) }; delete c.over_at; any = true; ev('kpq', who(c) + ' 차례는 끝났지만 KPQ 퀘스트를 마칠 때까지 켜 둬요', now);
    }
  }
  if (any) save('cars');
}
function kpqDrop(ids, now) {   // 푼 팀의 캐릭터는 미뤄 둔 FINISH를 이제 해요
  const gone = kpqSet().teams.filter((t) => ids.includes(t.id)); kpqSave({ teams: kpqSet().teams.filter((t) => !ids.includes(t.id)) });
  gone.flatMap((t) => t.cars).map((n) => find('cars', n)).filter(Boolean).forEach((c) => goalCheck(c, now));
}
// 지금 보낼 수 없는 까닭 (보낼 수 있으면 null). help: 끝낸 캐릭터를 도우미로 부르는 중
function kpqWhy(c, now, help) {
  if (!help && kpqDid(c)) return 'KPQ 퀘스트를 이미 끝냈어요';
  if (kpqTeamOf(c)) return '이미 다른 팀에 있어요';
  if (!(now - ms(c.work_at) < KPQ_QUIET_MS) || c.stage !== 'field' || !c.char || c.off || c.kill) return '지금 게임에 없어요';
  if (!kpqLv(c)) return (c.level || 0) + '레벨이에요. KPQ는 21~30레벨만 가요';
  if (!kpqCan(c)) return 'hyeong AIO가 옛 파일이에요. 새 파일로 바꿔 주세요';
  if (['paused', 'off', 'errors'].includes(c.doing)) return 'hyeong AIO가 멈춰 있어요 (' + DOING[c.doing] + ')';
  return null;
}
// 한 명부터 네 명까지 고르면 보내요. 모자란 자리는 끝낸 캐릭터가 도와요 (형 "모자랄 때만 돕기": 사냥 중인 것 먼저)
function kpqSend(list, now = Date.now()) {
  const ns = [...new Set(names(list))]; if (!ns.length || ns.length > 4) throw new Bad('한 명부터 네 명까지 골라 주세요');
  kpqTidy(now); const cs = ns.map((n) => need('cars', n, 'CAR'));
  for (const c of cs) { const why = kpqWhy(c, now); if (why) throw new Bad(who(c) + ': ' + why, 409); }
  if (new Set(cs.map((c) => c.world).filter((w) => w != null)).size > 1) throw new Bad('서버(월드)가 달라서 같이 못 해요: ' + cs.map((c) => who(c) + ' ' + c.world).join(', '), 409);
  const w = (cs.find((c) => c.world != null) || {}).world, help = db.cars.filter((c) => !ns.includes(c.name) && kpqDid(c) && (w == null || c.world == null || c.world === w) && !kpqWhy(c, now, true))
    .sort((a, b) => (b.doing === 'hunt') - (a.doing === 'hunt') || a.name.localeCompare(b.name, 'en', { numeric: true })).slice(0, 4 - cs.length);
  if (cs.length + help.length < 4) throw new Bad((4 - cs.length - help.length) + '명이 모자라요. 안 끝낸 캐릭터를 더 고르거나, 도와줄 끝낸 캐릭터(21~30레벨)를 켜 주세요', 409);
  const all = [...cs, ...help], k = kpqSet(), t = { id: now.toString(36) + '-' + crypto.randomBytes(2).toString('hex'), cars: all.map((c) => c.name), chars: all.map((c) => c.char), help: help.map((c) => c.name), ch: k.ch, at: iso(now) };
  kpqSave({ teams: [...k.teams, t] }); ev('kpq', 'KPQ 보냄 (' + k.ch + '번 채널): ' + kpqNames(t) + (help.length ? '. 도우미 ' + help.map(who).join(', ') : ''), now);
  return { ok: true, id: t.id, cars: t.cars, help: t.help };
}
function kpqAgain(id, now = Date.now()) {   // 다시 모으기: 같은 네 명을 새로 시킨 것으로 (게임마다 빼 둔 캐릭터도 바로 다시 세요)
  const k = kpqSet(), t = k.teams.find((x) => x.id === id); if (!t) throw new Bad('이미 끝난 팀이에요', 404);
  const n = { ...t, id: now.toString(36) + '-' + crypto.randomBytes(2).toString('hex'), ch: k.ch, at: iso(now) }; kpqSave({ teams: k.teams.map((x) => (x === t ? n : x)) }); ev('kpq', 'KPQ 다시 모으기: ' + kpqNames(n), now);
  return { ok: true, id: n.id };
}
function aioSeen(c, b, now) {
  const field = b.stage === 'field', by = str(b.by, 30);
  if (by) c.by = by;
  else { delete c.by; sayDaily('old', 'attn', who(c) + '에서 옛 VCW WORKER가 돌고 있어요 → Violet 설정 프로필 "' + growOf(jk(c)) + '"에서 VCW WORKER와 디유를 끄고 hyeong AIO를 켜 주세요', now); }
  const doing = str(b.doing, 20) || null;
  if ((c.doing || null) !== doing) { if (doing) { c.doing = doing; c.doing_at = iso(now); } else { delete c.doing; delete c.doing_at; } }
  if (doing === 'errors') { if (!c.err_at) c.err_at = iso(now); } else delete c.err_at;
  const h = !field && b.hold && typeof b.hold === 'object' ? b.hold : null;
  if (h) { const left = num(h.left); c.hold = { why: str(h.reason, 30), at: iso(now), ...(left != null ? { until: iso(now + Math.max(0, Math.min(left, 7 * 86400)) * 1000) } : {}) }; c.login_at = iso(now); } else delete c.hold;   // 기다림이 끝난 뒤부터 로그인 시간을 세요
  const say = arr(b.say).map((x) => noMail(str(x, 200))).filter(Boolean).slice(0, 5);
  if (say.length) c.say = say; else delete c.say;
  if (num(b.job) != null) c.job = b.job;
  if (num(b.w) != null) c.world = b.w;   // 게임 서버(월드) 번호: 다르면 같이 파티를 못 해요
  liveSeen(c, b.live, now, b.dumb);
  if (field) {
    const L = b.live || {}, q = L.q || {}; goalSeen(c, L.goal || (q.jane && { jane: q.jane, kpq: q.ear }), now);   // 뒤의 것은 2026-12-26 첫 판 (넬라를 안 보냄)
    tradeSeen(c, b.trade, now);
    c.pl = num(b.pl); c.sx = num(b.sx); c.pt = num(b.pt); c.pb = b.pb === true;
    if (num(b.map) != null && num(b.sx) != null && (MAPS[b.map] || {}).m) stats.crowd(c.name, b.map, b.sx, now);   // 하루 통계의 혼잡도
  }
}
// hyeong AIO의 상태 상자 · 패널에 나오는 값 (형 2026-12-26 "상태문구랑 aio에 있는 거 다 대시보드에, 효율적으로"). 보여 주기만 해요.
// 15초마다 새로 오는 값이라 메모리에만 둬요 (cars.json이 안 커지고, 서버가 다시 켜져도 15초면 다시 차요). 시간은 남은 초로 와서 때(iso)로 바꿔 둬요
const live = new Map(), LIVE_MS = 3 * 60000;
function liveSeen(c, x, now, d) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) { live.delete(c.name); return; }
  const o = { at: iso(now) }, obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const t = (v, max) => str(noMail(v), max) || undefined, n = (v, hi = 1e12) => (num(v) == null ? undefined : Math.max(-hi, Math.min(hi, v))), at = (v) => (num(v) == null ? undefined : iso(now + Math.max(0, Math.min(v, 7 * 86400)) * 1000));
  const r = obj(x.rate), b = obj(x.bag), q = obj(x.q), s = obj(x.set);
  Object.assign(o, { s: t(x.s, 80), due: at(x.due), hop: at(x.hop), mv: at(x.mv), hp: n(x.hp, 100), mp: n(x.mp, 100), xp: n(x.xp, 100), kpq: t(x.kpq, 120), kpq_last: t(x.kpq_last, 60), gfa: t(x.gfa, 120) });
  if (num(r.n) >= 5) o.rate = { m: n(r.m) || 0, x: n(r.x) || 0, n: n(r.n, 60) };   // 5분은 모여야 한 시간 값으로 볼 만해요
  if (x.bag) o.bag = Object.fromEntries(['hp', 'mp', 'star', 'scroll', 'food'].map((k) => [k, n(b[k], 1e6) || 0]));
  if (x.q) o.q = { done: n(q.done, 99) || 0, all: n(q.all, 99) || 0, on: arr(q.on).slice(0, 3).map((v) => t(v, 40)).filter(Boolean) };
  if (d) o.dumb = Talk.card(d);
  if (x.set) o.set = { by: n(s.by, 9), god: n(s.god, 9), max: n(s.max, 300), kpq: s.kpq === true };
  live.set(c.name, o);
}
const liveNow = (c, now) => { const x = live.get(c.name); return x && now - ms(x.at) < LIVE_MS ? x : undefined; };
// 거래 제한 (형 2026-12-26): hyeong AIO가 게임 서버의 기록에서 읽은 것 { s, left 초 }. 보여 주기만 해요: 15작의 72시간과 체크 규칙은 그대로.
// open 풀림 · fixed 확정된 시간 · longer 72시간보다 늘어남 · wait 72시간 세는 중 · review 심사 중(left는 최소) · over 끝남, 서버 확인 전 · bad 못 읽음 · none 기록을 아직 못 받음 · before 15레벨 전
const TRADE = ['open', 'fixed', 'longer', 'wait', 'review', 'over', 'bad'], TRADE_MAX = 60 * 86400;
function tradeSeen(c, t, now) {
  const s = t && typeof t === 'object' ? str(t.s, 10) : '', was = c.trade;
  if (s === 'before') { delete c.trade; return; }
  if (!TRADE.includes(s) || (s === 'bad' && was)) return;   // 못 읽은 때는 마지막으로 읽은 값을 그대로 둬요
  const left = num(t.left), until = left != null ? iso(now + Math.max(0, Math.min(left, TRADE_MAX)) * 1000) : null;
  c.trade = { s, at: iso(now), ...(until ? { until } : {}) };
  if (was && was.s === s) return;
  if (s === 'open') ev('check', who(c) + ' 거래 제한이 풀렸어요 (hyeong AIO가 읽음)', now);
  if (s === 'longer') ev('check', who(c) + ' 거래 제한이 72시간보다 늘어났어요' + (until ? ': ' + until.slice(0, 16).replace('T', ' ') + ' UTC까지' : ''), now);
}
// 한 계정의 목표 퀘스트 (형 2026-12-26: KPQ · 넬라 · 제인, 장공은 38레벨까지 가야 해서 선택). 게임이 꺼져도 보이게 CAR에 적어 둬요.
// 한 번 끝낸 것(O)은 그대로: KPQ 퀘스트는 끝내면 또 받을 수 있어서, 다시 "하는 중"으로 와도 끝낸 것이에요. 캐릭터가 바뀌면 처음부터
function goalSeen(c, x, now) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return;
  const was = c.goal && (!c.goal.char || !c.char || c.goal.char === c.char) ? c.goal : {}, g = { ...was };
  for (const [k, t] of S.QUESTS) {
    if (was[k] === 'O' || !['O', '-', 'X', 'N'].includes(x[k])) continue;
    g[k] = x[k];
    if (x[k] === 'O' && c.goal) ev('quest', who(c) + ' ' + t + ' 퀘스트 끝', now);   // 처음 읽을 때 이미 끝나 있던 것은 안 알려요
  }
  g.n = g.nella === 'O' ? 3 : int(x.n, 0, 3, was.n || 0);
  if (c.char) g.char = c.char;
  c.goal = g;
  goalCheck(c, now);
}
// RUN은 21 + 목표 퀘스트를 다 끝내면 FINISH (형 2026-12-16의 정의). 자리는 15작과 똑같이 쉬는 NEW가 이어받아요.
// 넷이 같이 하는 KPQ 안에서는 안 바꿔요 (끄면 나머지 셋도 못 해요). KEEP GOING은 멈추지 않는 상태라 할 일에만 알려요
function goalCheck(c, now = Date.now()) {
  if (c.state !== 'RUN' || c.past_goal || c.doing === 'kpq_runner' || kpqTeamOf(c) || !S.goalDone(c, settings.gfa)) return;   // KPQ로 묶어 보낸 네 명은 팀이 끝날 때까지 (먼저 끝낸 캐릭터가 꺼지면 나머지 셋이 못 해요)
  const s = seatOf(c.name); c.state = 'FINISH'; c.finish_at = iso(now);
  const next = s && nextIn(s, c.name);
  ev('finish', who(c) + ' ' + S.needs(c, settings.gfa).map(([, t]) => t).join(' · ') + ' 다 끝냄 → FINISH' + (s ? ', 자리는 ' + (next ? who(next) : '비었어요 (쉬는 NEW 없음)') : ''), now);
  save('cars'); save('tracks');
}
// 알아서 모인 KPQ를 하는 중에 차례가 끝나면(넷이 같이 하는 것이라) 끝날 때까지, 길어도 30분은 안 꺼요. 묶어 보낸 네 명은 kpqStay가 퀘스트를 끝낼 때까지
const LATE_MS = Number(process.env.VCW_LATE_MS) || 30 * 60 * 1000;
function late(c, now) {
  if (c.doing !== 'kpq_runner' || !canRun(c) || !seatOf(c.name) || c.attention || c.off || c.kill || !(now - ms(c.work_at) < 60000)) return false;
  if (!c.over_at) { c.over_at = iso(now); ev('track', who(c) + ' 차례는 끝났지만 KPQ가 끝날 때까지 기다려요 (길어도 ' + Math.round(LATE_MS / 60000) + '분)', now); }
  return now - ms(c.over_at) < LATE_MS;
}
// 직업 랜덤 (형 2026-12-20 "서버가 랜덤 직업을 부여"): hyeong AIO의 직업 칸은 설정 프로필에 있어서, 직업마다 육성 프로필이 따로예요 ("VCW 육성 시프", 형이 "VCW 육성"을 복사해서 hyeong AIO 직업만 바꿈).
// hyeong AIO가 하는 직업은 넷 (스피어맨 · 파이터 · 어쎄신 · 시프). 아직 캐릭터가 없는 CAR에 한 번 뽑아 두고(c.job_k) 끝까지 그대로. 육성 프로필이 있는 직업만, 비율은 settings.jobs (안 적은 것은 1, 0이면 안 뽑음).
// 직업 프로필이 하나도 없으면 "VCW 육성" 하나로. 이미 캐릭터가 있는 CAR도 예전 프로필 그대로예요.
const JOBS = { 스피어맨: [100, 130, 131, 132], 파이터: [100, 110, 111, 112], 어쎄신: [400, 410, 411, 412], 시프: [400, 420, 421, 422] };
const madeSet = (name) => !!violetSnap && violetSnap.settings.some((x) => x.name === name);
const jobBase = (k) => { const n = settings.profiles.grow + ' ' + k; return JOBS[k] && madeSet(n) ? n : null; };   // 그 직업의 육성 프로필 이름 | null (Violet에 없음)
const jk = (c) => (c && c.job_k && jobBase(c.job_k) ? c.job_k : '');   // 이 CAR의 직업 ('' = 육성 프로필)
const growOf = (j) => (j && jobBase(j)) || settings.profiles.grow;
const jobRate = (k) => { const n = (settings.jobs || {})[k]; return n == null ? 1 : n; };
function pickJob(c, now) {   // 캐릭터가 아직 없는 CAR만. 없는 프로필의 직업을 뽑아 뒀으면(형이 지움) 다시 뽑음
  if (c.char || c.level > 0 || jk(c)) return;
  const list = Object.keys(JOBS).filter((k) => jobRate(k) > 0 && jobBase(k)); if (!list.length) return;
  let x = Math.random() * list.reduce((a, k) => a + jobRate(k), 0);
  c.job_k = list.find((k) => (x -= jobRate(k)) < 0) || list[list.length - 1];
  ev('make', who(c) + ' 직업: ' + c.job_k + ' (랜덤)', now);
}
function jobCheck(c, b, now) {   // 전직했는데 뽑은 직업과 다름 (이미 있던 캐릭터, 또는 프로필의 직업 칸을 안 바꿈) → 실제 직업의 프로필로 맞추고 하루 한 번 알림
  if (!(b.job >= 100) || !JOBS[c.job_k] || JOBS[c.job_k].includes(b.job)) return;
  const real = Object.keys(JOBS).find((k) => JOBS[k].includes(b.job));
  sayDaily('job|' + c.job_k, 'attn', who(c) + ' 뽑은 직업은 ' + c.job_k + '인데 게임에서는 ' + (real || '다른 직업') + '이에요 → Violet "' + growOf(jk(c)) + '"에서 hyeong AIO의 직업 칸을 확인해 주세요', now);
  if (real) c.job_k = real; else delete c.job_k; save('cars');
}
const DAY_MS = 24 * 3600 * 1000, saidAt = new Map();   // 같은 알림은 하루 한 번
const sayDaily = (id, kind, text, now) => { if (now - (saidAt.get(id) || 0) < DAY_MS) return; saidAt.set(id, now); ev(kind, text, now); };
function workerAnswer(c, now) {
  if (c.off || c.kill) return { ok: true, cmd: 'stop', why: c.off ? '꺼 둠 (형)' : '껐다 켜기: ' + c.kill.why };
  // 형 (2026-12-18): 프로필 작업 동안 루아가 게임을 끄지 않게. 켜 두면 어떤 경우에도 "계속"이라고만 답해요
  if (settings.nostop) return { ok: true, cmd: 'run', note: '끄기 멈춤 (형 설정)' };
  if (rcOn(c)) return { ok: true, cmd: 'run', note: '격리 해제일 확인 중' };
  if (c.state === 'OUT') return { ok: true, cmd: 'stop', why: '격리 (OUT)' };
  if (c.attention && !byHand(c)) return { ok: true, cmd: 'stop', why: '확인 필요: ' + c.attention.why };
  if (checking(c)) return { ok: true, cmd: 'run', note: '체크 중' };
  const s = seatOf(c.name), t = trackOf(c, now);
  if (!t) return { ok: true, cmd: 'stop', why: c.state + ', TRACK 자리 없음' };
  if (s && !canRun(c)) return { ok: true, cmd: 'stop', why: c.stopped_at ? '허가 대기' : c.state };
  const cur = runnersOf([t], now).get(t.name);
  if ((!cur || cur.car !== c.name) && s && late(c, now)) return { ok: true, cmd: 'run', note: '차례는 끝났지만 KPQ가 끝날 때까지 기다려요' };
  if (s && s.seat >= seatsOf(t)) return { ok: true, cmd: 'stop', why: '3교대라 ' + S.SEATS[s.seat] + '는 대기 (' + code(t) + ')' };
  if (!cur || cur.car !== c.name) return { ok: true, cmd: 'stop', why: s ? '차례 끝 (' + code(t) + '-' + S.SEATS[s.seat] + ')' : '15레벨 추가 플레이 시간이 아님' };
  // 퇴근 버릇 (형 2026-12-28 "3 4 10"): 이 차례가 몇 초 남았는지 알려 줘요. hyeong AIO가 끝나기 조금 전에 안전한 자리나 마을로 가요.
  // KPQ 중이면 안 알려요 (차례가 끝나도 KPQ를 마칠 때까지 달려서 끝이 정해져 있지 않아요)
  const left = c.doing === 'kpq_runner' ? null : S.left(cur, now);
  return { ok: true, cmd: 'run', note: turnOf(t, cur), ...(left == null ? {} : { left }) };
}
// 체크 결과: RUN / HOLD(남은 시간) / NO_LEMON(사러 가기는 [미처리]) / ERROR
function checkTick(b, now = Date.now()) {
  const c = carByVid(b.profile_id);
  if (!c) throw new Bad('VCW에 없는 프로필이에요', 404);
  const result = str(b.result, 10).toUpperCase();
  c.check = { at: iso(now), result, text: str(b.text, 160) };
  delete c.check_req;
  if (b.v) c.check_v = str(b.v, 12);
  if (b.box) loginBox(c, b.box, now);   // 체크 프로필 로그인 때 뜬 파란 창 (체크 0.2.0)
  ev('check', who(c) + ' 체크 ' + result + (b.left ? ' (남은 ' + str(b.left, 12) + ')' : ''), now);
  if (result === 'RUN') checkResult(c.name, 'RUN', null, now);
  else if (result === 'HOLD' && b.left) checkResult(c.name, 'HOLD', b.left, now);
  else save('cars');
  return { ok: true, state: c.state };
}
// 새 캐릭터를 만드는 중이면(nm = 이미 써 본 이름들) 이름을 나눠 줘요. 등록 안 한 프로필에도 (형 2026-12-29 "서버에 저장한 걸 불러온다던지")
function workerNamed(b) {
  const a = workerTick(b), id = Number(b.profile_id);
  if (b.nm && typeof b.nm === 'object' && b.stage !== 'field' && Number.isInteger(id) && id > 0) try { a.names = Talk.name('P' + id, b.nm); } catch (e) { console.error('names:', e && e.stack || e); }
  if (Raw.on(id)) a.raw = true;
  if (b.sh === 1) a.shot = true;   // 막힘 사진을 받을 줄 안다고 알려 줘요 (물어본 AIO에게만)
  return a;
}
const LUA = { tower: towerTick, worker: workerNamed, check: checkTick, raw: (b) => Raw.take(b) };
const LUA_TOKEN = process.env.LUA_TOKEN || process.env.HUB_LUA_TOKEN || '';
// 루아 주소는 OPEN_ACCESS여도 늘 토큰이 있어야 해요 (타워가 받는 일에 계정 비번이 들어 있어서)
function luaAuthorized(req) { const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, ''); return same(got, LUA_TOKEN) || same(got, API_TOKEN); }

// 형 (2026-12-16): Violet에 이미 있는 게임 프로필 · 프록시를 VCW가 알아보게. 계정(이메일)은 SDK로 못 읽어서 프로필 번호로 기억해요 (CAR 이름 P + 번호)
function importable(what) {
  const vs = violetSnap;
  if (!vs) throw new Bad('타워 연락이 아직 없어요');
  if (!towerAtLeast(vs.v, '0.3.0')) throw new Bad('타워 0.3.0이 필요해요 (지금 ' + (vs.v || '?') + '): 타워 자기 프로필 · Violet 프록시를 가려내야 해서요');
  if (what === 'profiles') {
    const linked = new Set(db.cars.map((c) => c.violet_id).filter((x) => x != null));
    const me = vs.profiles.find((p) => p.current);
    return vs.profiles.filter((p) => p.name.includes('***') && !p.current && !linked.has(p.id) && !Dead.has(p.id) && (!me || !me.game || !p.game || p.game === me.game));
  }
  if (what === 'proxies') return vs.proxies.filter((x) => x.managed === false && x.ip && x.port && !find('components', x.ip + ':' + x.port));
  throw new Bad('what은 profiles 또는 proxies');
}
function importViolet(what, now = Date.now()) {
  const list = importable(what);
  if (what === 'proxies') { const r = upsertComponents(list.map((x) => ({ a: x.ip, b: String(x.port) }))); return { ok: true, added: r.added }; }
  let added = 0;
  list.forEach((p, i) => {   // Violet 웹 목록 순서 그대로 (먼저 넣은 순서 = 먼저 출격)
    const name = 'P' + p.id;
    const prev = find('cars', name);
    if (prev) { if (prev.violet_id == null) { prev.violet_id = p.id; added++; } return; }
    db.cars.push({ name, secret: '', state: 'NEW', level: 0, violet_id: p.id, imported: true, made_at: iso(now + i) });
    added++;
  });
  save('cars');
  return { ok: true, added };
}

/* ---------- 지우기 ---------- */
// skip = 여러 개를 한꺼번에 지울 때 TRACK에 있는 것은 남기고 나머지만 (형 2026-12-17: 고르기 · 전체 지우기)
function remove(col, list, skip = false) {
  const gone = new Set(names(list));
  let kept = 0;
  for (const n of [...gone]) {
    let why = null;
    if (col === 'cars' && seatOf(n)) why = 'CAR ' + n + '는 ' + code(seatOf(n).track) + '에 있어요. 먼저 자리를 비워 주세요';
    if (col === 'components' && trackOfComp(n)) why = 'COMPONENTS ' + n + '는 ' + code(trackOfComp(n)) + '에 있어요';
    if (col === 'pcs' && db.tracks.some((t) => String(t.pc) === n)) throw new Bad('PC ' + n + '에 TRACK이 있어요. 먼저 옮기거나 지워 주세요', 409);
    if (why) { if (!skip) throw new Bad(why, 409); gone.delete(n); kept++; }
  }
  const before = db[col].length;
  if (col === 'tracks') {   // 지운 TRACK의 이름표는 떼요 (같은 이름의 새 TRACK이 생겨도 이름이 겹치지 않게)
    const dead = new Set(db.tracks.filter((r) => gone.has(r.name) || gone.has(code(r))).map((r) => r.name));
    db.cars.forEach((c) => { if (dead.has(c.home)) { delete c.home; delete c.letter; } });
    save('cars');
  }
  db[col] = db[col].filter((r) => !gone.has(r.name) && !(col === 'tracks' && gone.has(code(r))));
  save(col);
  return { ok: true, removed: before - db[col].length, kept };
}

/* ---------- 보기 ---------- */
function racerView() {
  const one = (w) => { try { return importable(w).length; } catch { return null; } };
  let why = null; try { importable('profiles'); } catch (e) { why = e.message; }
  const px = violetSnap ? violetSnap.proxies : [];
  return { profiles: one('profiles'), proxies: one('proxies'), managed: px.filter((x) => x.managed === true).length, why };
}
const carView = ({ secret, ...c }, now) => ({ ...c, has_secret: !!secret, label: labelOf(c), lost_at: lostAt(c, now), ...(c.hold ? { hold: holding(c, now) ? c.hold : undefined } : {}), live: liveNow(c, now) });   // 비밀값은 화면에 안 보내요
// 화면이 15초마다 읽는 가벼운 것: 방금 소식이 온 캐릭터만. 나머지(TRACK · 고장 · 최근 일 등)는 1분마다 /api/all
function liveView() { const now = Date.now(); return { now, kpq: { ...kpqSet(), v: KPQ_V }, guests: guestsView(now), cars: db.cars.filter((c) => now - ms(c.seen_at) < LIVE_MS).map((c) => carView(c, now)) }; }
function view() {
  const now = Date.now(); kpqTidy(now);
  const sched = schedOf(db.tracks.filter((t) => !t.forming), now), held = rcHeld();
  return {
    now, terms: { ...S.terms(), mode: defMode(), gfa: !!settings.gfa }, profiles: settings.profiles, nostop: !!settings.nostop, tips: tips(now).list.length,
    fresh_at: Object.fromEntries(Object.entries(freshNext()).map(([no, t]) => [no, iso(t)])),   // PC마다 다음 새 캐릭터를 켤 수 있는 때
    jobs: Object.keys(JOBS).map((k) => ({ k, pf: jobBase(k), w: jobRate(k), n: db.cars.filter((c) => c.job_k === k && c.state !== 'OUT').length })), perf: tips(now).perf,
    pcs: db.pcs.map((p) => ({ ...p, driver: driverOf(Number(p.name), now), held: heldPcs.has(Number(p.name)) })),   // driver: 이 PC의 TRACK을 맡는 타워의 PC 번호 (총괄 타워), held: 에이전트가 없어 켜기를 기다림
    cars: db.cars.map((c) => carView(c, now)), guests: guestsView(now), bugs: bugs.rows,
    components: db.components.map(({ c, d, ...p }) => ({ ...p, has_login: !!(c && d), ...(held.has(p.name) ? { held: true } : {}) })), // 프록시 아이디 · 비번도
    tracks: db.tracks.map((t) => ({ ...t, code: code(t), does: modeOf(t) })),
    faults: db.faults.slice(0, 300),
    events: db.events.slice(0, 200),
    schedule: sched,
    helpers: [...helpers].map(([pc, h]) => ({ pc, at: iso(h.at), v: h.v, alive: h.alive, starts: h.starts, claude: h.claude, lost: !!h.lost, waking: h.waking || null, asked: helperWake.has(pc), reports: h.reports || [],
      auto: helperAuto(h), old: vnum(h.v) < vnum(HELPER_V) ? HELPER_V : undefined, updating: roll && roll.pc === pc ? roll.to : undefined, bad: rollBad.get(pc), restarting: helperCmd.get(pc) === 'restart' || undefined })),
    agents: [...agents].map(([pc, a]) => ({ pc, at: iso(a.at), v: a.v, old: vnum(a.v) < vnum(AGENT_V) ? AGENT_V : undefined, rows: a.rows, login: a.login, online: a.online, computer: a.computer, note: a.note, lost: !!a.lost, ready: agentReady(pc, now), dup: agentDup(pc, now), queue: (agentQ.get(pc) || []).length, log: a.log.slice(-20), care: a.care })),
    kpq: { ...kpqSet(), v: KPQ_V }, lua: LUA_LATEST, backups: backups(), logs: { rec: settings.rec !== false, days: logDaysCached() }, stream: Raw.view(), violet: violetSnap, auto: settings.auto || {}, racer: racerView(), qwords: settings.qwords || [], boxes: settings.boxes || [],
    creates: { hour: (settings.creates || []).filter((t) => now - t < HOUR).length, cap: CREATE_CAP, next_at: (settings.creates || []).length ? iso(Math.min(...settings.creates) + HOUR) : null },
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
function readBytes(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Bad('요청이 너무 커요', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const readText = async (req) => (await readBytes(req)).toString('utf8');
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
  'helpers/restart': (b) => { const pc = int(b.pc, 1, 9999, null); needAuto(pc); helperCmd.set(pc, 'restart'); ev('helper', 'PC ' + pc + ' 에이전트 다시 켜기 부탁', Date.now()); return { ok: true }; },
  'helpers/update': (b) => { const pc = int(b.pc, 1, 9999, null); needAuto(pc); rollBad.clear(); helperCmd.set(pc, 'again'); return { ok: true }; },
  'helpers/wake': (b) => { const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요'); need('pcs', String(pc), 'PC'); const why = str(b.why, 200) || '상태 확인'; helperWake.set(pc, why); ev('helper', 'PC ' + pc + ' 서포터 깨우기 요청: ' + why, Date.now()); return { ok: true }; },
  'pcs/delete': (b) => remove('pcs', b.names),
  'cars/upsert': (b) => upsertCars(b.rows),
  'cars/delete': (b) => remove('cars', b.names, !!b.skip),
  'bugs/delete': (b) => ({ ok: true, removed: bugDrop((Array.isArray(b.nos) ? b.nos : [b.nos]).map(Number).filter(Number.isInteger)) }),
  'guests/delete': (b) => { const r = remove('guests', b.names); names(b.names).forEach((n) => live.delete(n)); return r; },   // 아직 켜져 있으면 다음 보고 때 처음부터 다시 나와요
  'cars/state': (b) => setState(b.names, str(b.state, 20)),
  'cars/level': (b) => reachLevel(str(b.name, 200), b.level),
  // 장공까지 할지 (선택): on = true · false, null이면 전체 설정대로
  'cars/gfa': (b) => { const cs = names(b.names).map((n) => need('cars', n, 'CAR')); for (const c of cs) { if (b.on == null) delete c.want_gfa; else c.want_gfa = !!b.on; goalCheck(c); } save('cars'); return { ok: true, n: cs.length }; },
  'cars/check': (b) => checkResult(str(b.name, 200), str(b.result, 10), b.left),
  'cars/permit': (b) => permit(b.names),
  'cars/recheck': (b) => rcAct(b.name, str(b.what, 10)),   // 격리 해제일 확인: 영구정지 맞음(delete) / 다시 확인(again)
  'components/upsert': (b) => upsertComponents(b.rows),
  'components/delete': (b) => remove('components', b.names, !!b.skip),
  'tracks/build': (b) => buildTracks(b.pc, b.count),
  'tracks/edit': (b) => editTrack(b),
  'tracks/seat': (b) => seat(b.track, b.seat, b.car),
  'tracks/delete': (b) => remove('tracks', b.names),
  'faults/report': (b) => reportFault(b),
  'terms/set': (b) => {
    S.setTerms(b); settings.start = S.terms().start;
    if (b.grow != null && str(b.grow, 60)) settings.profiles.grow = str(b.grow, 60);
    if (b.check != null && str(b.check, 60)) settings.profiles.check = str(b.check, 60);
    if (b.mode != null) { const m = str(b.mode, 10); if (!MODES.includes(m)) throw new Bad('할 일은 15 또는 keep'); if (m !== defMode()) ev('track', '전체: ' + (m === 'keep' ? '계속 키우기 (15에서 안 멈춰요)' : '15작 (15에서 멈추고 72시간)'), Date.now()); settings.mode = m; }
    if (b.gfa != null && !!b.gfa !== !!settings.gfa) { settings.gfa = !!b.gfa; ev('track', '목표 퀘스트: ' + (settings.gfa ? '장공까지 넷' : 'KPQ · 넬라 · 제인 셋 (장공 빼고)'), Date.now()); db.cars.forEach((c) => goalCheck(c)); }
    saveSettings(); return { ok: true, terms: { ...S.terms(), mode: defMode(), gfa: !!settings.gfa }, profiles: settings.profiles };
  },
  // KPQ 탭 (형 2026-12-26): 자동 켬 · 끔 · 게임마다 설정대로, 모일 채널 / 네 명 묶어 보내기 / 다시 모으기 / 그만
  'kpq/set': (b) => {
    const k = kpqSet(), auto = b.auto == null ? k.auto : str(b.auto, 5); if (!KPQ_AUTO.includes(auto)) throw new Bad('자동은 on · off · aio 가운데 하나');
    kpqSave({ auto, ch: int(b.ch, 3, 9, k.ch) }); if (auto !== k.auto) ev('kpq', 'KPQ 자동: ' + { on: '켬', off: '끔 (시킨 네 명만)', aio: '게임마다 설정대로' }[auto], Date.now());
    return { ok: true, kpq: kpqSet() };
  },
  'kpq/send': (b) => kpqSend(b.names),
  'kpq/again': (b) => kpqAgain(str(b.id, 40)),
  'kpq/stop': (b) => { const t = kpqSet().teams.find((x) => x.id === str(b.id, 40)); if (!t) throw new Bad('이미 끝난 팀이에요', 404); ev('kpq', 'KPQ 그만: ' + kpqNames(t), Date.now()); kpqDrop([t.id], Date.now()); return { ok: true }; },
  // 덤브 탭 (형 2026-12-26): 전체 빈도 · 배우기, 형 대사 넣기 · 빼기, 배운 말 지우기, 지금 관종 · 수다 · 사냥모드로
  'talk/set': (b) => Talk.act.set(b), 'talk/catch': (b) => Talk.act.say(b),
  'talk/mix': (b) => { const ns = b.names == null ? null : names(b.names); if (ns) ns.forEach((n) => need('cars', n, 'CAR')); if (ns && !ns.length) throw new Bad('캐릭터를 골라 주세요'); return Talk.act.mix(b, ns); },
  'talk/town': (b) => { const ns = b.names == null ? null : names(b.names); if (ns) ns.forEach((n) => need('cars', n, 'CAR')); if (ns && !ns.length) throw new Bad('캐릭터를 골라 주세요'); return Talk.act.town(b, ns); }, 'talk/act': (b) => Talk.act.level(b),
  'talk/add': (b) => Talk.act.add(b), 'talk/drop': (b) => Talk.act.drop(b), 'talk/forget': (b) => Talk.act.forget(b), 'talk/stop': () => Talk.act.stop(), 'talk/names': (b) => Talk.act.names(b),
  'talk/go': (b) => { const ns = b.names == null ? null : names(b.names); if (ns) ns.forEach((n) => need('cars', n, 'CAR')); if (ns && !ns.length) throw new Bad('캐릭터를 골라 주세요'); return Talk.act.go(b, ns); },
  // RACER 자동: PC마다 자동 TRACK 최대 수 (0 = 끔)
  'auto/set': (b) => { const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요'); need('pcs', String(pc), 'PC'); settings.auto = { ...(settings.auto || {}) }; const n = int(b.max, 0, 200, 0); if (n) settings.auto[pc] = n; else delete settings.auto[pc]; saveSettings(); return { ok: true, auto: settings.auto }; },
  // Violet에서 가져오기 (타워 0.3.0이 보낸 목록으로): 이름 없는 게임 프로필 → NEW CAR, 다른 계정에 붙일 수 있는 프록시 → COMPONENTS
  'racer/import': (b) => importViolet(str(b.what, 10)),
  // 체크 켜기 (형이 누른 CAR): 다음 타워 연락 때 체크 설정 프로필로 한 번 켜요
  'cars/checkrun': (b) => { const at = iso(Date.now()); names(b.names).forEach((n) => { need('cars', n, 'CAR').check_req = at; }); save('cars'); return { ok: true }; },
  // 다시: 프로필 만들기 · 켜기가 안 됐을 때 형이 눌러서 한 번 더 (한 번만 규칙은 그대로, 사람이 다시 허락하는 것)
  // 직업 비율 (형 2026-12-20): { jobs: { 스피어맨: 2, 시프: 1 } }. 0이면 안 뽑음. 이미 뽑은 CAR는 안 바뀌어요
  'jobs/set': (b) => {
    const J = { ...settings.jobs };
    for (const [k, n] of Object.entries(b.jobs || {})) { if (!JOBS[k]) throw new Bad('모르는 직업이에요: ' + str(k, 20)); J[k] = int(n, 0, 100, 1); }
    settings.jobs = J; saveSettings(); return { ok: true, jobs: J };
  },
  // REPORT 탭: 제안 하나를 7일 동안 안 보이게 / 숨긴 것 모두 다시 보이게
  'report/hide': (b) => {
    const now = Date.now(), id = str(b.id, 200), hid = Object.fromEntries(Object.entries(settings.tips_hidden || {}).filter(([, t]) => now - t < TIP_HIDE_MS));
    if (!id && !b.all) throw new Bad('어느 제안인지 필요해요');
    settings.tips_hidden = b.all ? {} : { ...hid, [id]: now }; saveSettings(); tipsAt = 0;
    return { ok: true };
  },
  'worker/nostop': (b) => { settings.nostop = !!b.on; saveSettings(); ev('track', '끄기 ' + (settings.nostop ? '멈춤 (VCW가 게임을 끄지 않아요)' : '다시 켬'), Date.now()); return { ok: true, nostop: settings.nostop }; },
  'raw/set': (b) => { settings.raw = b.on ? { at: iso(Date.now()) } : null; saveSettings(); ev('track', '실시간 기록 ' + (settings.raw ? '켬' : '끔'), Date.now()); return { ok: true, ...Raw.view() }; },
  'logs/set': (b) => { settings.rec = !!b.on; saveSettings(); ev('track', '행동 기록 ' + (settings.rec ? '켬' : '끔'), Date.now()); return { ok: true, rec: settings.rec }; },
  'cars/retry': (b) => { names(b.names).forEach((n) => { const c = need('cars', n, 'CAR'); if (b.what === 'launch') { delete c.launch; delete c.tries; delete c.attention; delete c.gone_at; } else if (b.what === 'check') delete c.check_req; else { delete c.make; delete c.upd; } }); save('cars'); return { ok: true }; },
  // 캐릭터 하나 끄기 · 켜기 · 껐다 켜기 (형 2026-12-18)
  'cars/power': (b) => (b.names ? powerAll(b.names, str(b.what, 10)) : power(b.name, b.what)),
  // 격리 (형 2026-12-17): 계정이 정지된 CAR → OUT, COMPONENTS 7일 격리, 같은 TRACK은 허가 대기, TRACK은 새로 채움
  'cars/quarantine': (b) => { const out = names(b.names).map((n) => quarantineCar(n, str(b.why, 120) || '격리')); return { ok: true, count: out.length, faults: out.map((x) => x.fault) }; },
  // 격리 문구: 로그인 파란 창에 이 말이 들어 있으면 바로 격리 (리포에는 안 넣고 서버 볼륨에만)
  'quarantine/words': (b) => { settings.qwords = names(b.words).map((w) => str(w, 80)).filter((w) => w.length >= 3).slice(0, 50); saveSettings(); return { ok: true, words: settings.qwords }; },
  // 그날 사본으로 되돌리기 (지금 데이터는 before-restore-시각 으로 먼저 남겨요)
  'backup/restore': (b) => {
    const day = str(b.day, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Bad('날짜를 YYYY-MM-DD로');
    const dir = path.join(DATA_DIR, 'backups', day);
    if (!fs.existsSync(path.join(dir, 'cars.json'))) throw new Bad('그날 사본이 없어요', 404);
    const keep = 'before-restore-' + iso(Date.now()).replace(/[:.]/g, '-');
    copyData(path.join(DATA_DIR, 'backups', keep));
    for (const c of COLLECTIONS) { const p = path.join(dir, c + '.json'); try { db[c] = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : []; } catch { db[c] = []; } save(c); }
    try { const f = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')); settings = { ...settings, ...f, profiles: { ...settings.profiles, ...(f.profiles || {}) } }; settings.kpq = { ...kpqSet(), teams: [] }; saveSettings(); S.setTerms(settings); } catch { /* 설정은 그대로 */ }   // 그날 KPQ로 묶어 보낸 팀은 되살리지 않아요
    ev('track', '데이터를 ' + day + ' 사본으로 되돌림 (그 전 것은 ' + keep + ')');
    return { ok: true, day, kept: keep };
  },
};

async function api(req, res, col, action) {
  if (col === 'lua') {
    if (!luaAuthorized(req)) { await new Promise((r) => setTimeout(r, 400)); return send(res, 401, { error: '루아 토큰이 맞지 않아요' }); }
    if (action === 'report' && req.method === 'POST') return send(res, 200, bugIn(await readText(req)), 'text/plain; charset=utf-8');   // 버그 리포트: 글 한 덩이, 답도 한 줄
    if (action === 'shot' && req.method === 'POST') return send(res, 200, shotIn(new URL(req.url, 'http://localhost').searchParams.get('id') || '', await readBytes(req)), 'text/plain; charset=utf-8');   // 막힘 사진: JPEG 그대로
    if (!LUA[action] || req.method !== 'POST') return send(res, 404, { error: 'unknown api' });
    return send(res, 200, LUA[action](await readJson(req)));
  }
  if (col === 'agent' || col === 'helper') {   // 에이전트 · 헬퍼 연락: 루아와 같은 토큰 (OPEN_ACCESS와 상관없이)
    if (!luaAuthorized(req)) { await new Promise((r) => setTimeout(r, 400)); return send(res, 401, { error: '토큰이 맞지 않아요' }); }
    const fn = { 'agent/tick': agentTick, 'helper/tick': helperTick, 'helper/report': helperReport, 'helper/files': helperFiles, 'helper/done': helperDone }[col + '/' + action];
    if (!fn || req.method !== 'POST') return send(res, 404, { error: 'unknown api' });
    return send(res, 200, fn(await readJson(req)));
  }
  if (!authorized(req)) { await new Promise((r) => setTimeout(r, 400)); return send(res, 401, { error: '로그인이 필요해요' }); }
  if (col === 'login' && req.method === 'POST') return send(res, 200, { ok: true });
  if (col === 'all' && req.method === 'GET') return sendGz(req, res, view());
  if (col === 'live' && req.method === 'GET') return sendGz(req, res, liveView());
  if (col === 'talk' && req.method === 'GET') return action === 'bank' ? sendGz(req, res, Talk.bank()) : /^\d/.test(action || '') ? sendGz(req, res, { day: action, rows: Talk.day(action), best: Talk.best(action) }) : action ? send(res, 404, { error: 'unknown api' }) : sendGz(req, res, Talk.view());
  if (col === 'schedule' && req.method === 'GET') { const v = view(); return send(res, 200, { now: v.now, blocks: S.blocks(v.schedule, v.now) }); }
  if (col === 'terms' && req.method === 'GET') return send(res, 200, S.terms());
  if (col === 'report' && req.method === 'GET') return sendGz(req, res, action === 'time' ? { today: kstDay(Date.now()), rec: settings.rec !== false, ...Stats.times(stats) } : reportOf(action));
  if (col === 'bugs' && req.method === 'GET') return action ? serveBug(res, action) : send(res, 200, { rows: bugs.rows });
  if (col === 'shots' && action && req.method === 'GET') return serveShot(res, action);
  if (col === 'raw' && req.method === 'GET') { const q = new URL(req.url, 'http://localhost').searchParams; return sendGz(req, res, q.get('id') ? Raw.lines(q.get('id'), q.get('after'), q.get('n'), action) : { ...Raw.view(), days: Raw.days() }); }
  if (col === 'logs' && req.method === 'GET') return action ? serveLog(res, action) : send(res, 200, { rec: settings.rec !== false, days: logDays() });
  const fn = ACTIONS[col + '/' + action];
  if (!fn) return send(res, 404, { error: 'unknown api' });
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  return send(res, 200, fn(await readJson(req)));
}

// VCW 에이전트 받기 (형 2026-12-17: 켜기는 에이전트로, 받을 때 토큰을 묻지 않게 열어 둠): 리포 agent/ 파일에 루아 토큰과 PC 번호를 넣어 zip으로
const AGENT_DIR = path.join(__dirname, 'agent'), AGENT_FILES = ['vcw_agent.py', 'violet_web.py', 'pc_care.py', 'discord_approve.ps1', 'minimize.ps1', 'start_agent.cmd', 'README.md'];
const crlf = (b) => Buffer.from(b.toString('utf8').replace(/\r?\n/g, '\r\n'), 'utf8');   // .cmd · .ps1 · .txt는 Windows 줄바꿈으로 (git은 LF로 저장)
const KIT_DIR = path.join(__dirname, 'kit'), HELPER_DIR = path.join(__dirname, 'helper');
const verOf = (f) => (/^VER = "([\d.]+)"/m.exec(fs.readFileSync(f, 'utf8')) || [])[1] || '0';
const AGENT_V = verOf(path.join(AGENT_DIR, 'vcw_agent.py')), HELPER_V = verOf(path.join(HELPER_DIR, 'helper_ctl.py'));   // 지금 나눠 주는 버전 (PC에 깔린 것이 낡았는지)
function agentEntries(pc) {   // [zip 안 이름, 내용]: 에이전트 파일에 루아 토큰, vcw_agent.json에 PC 번호
  const out = AGENT_FILES.map((f) => { let b = fs.readFileSync(path.join(AGENT_DIR, f)); if (f === 'vcw_agent.py') b = Buffer.from(b.toString('utf8').split('__VCW_LUA_TOKEN__').join(LUA_TOKEN), 'utf8'); return [f, /\.(cmd|ps1)$/.test(f) ? crlf(b) : b]; });
  return [...out, ['vcw_agent.json', Buffer.from(JSON.stringify({ pc }, null, 1) + '\n', 'utf8')]];
}
const helperEntries = () => [...['helper_watch.py', 'helper_ctl.py', 'CLAUDE.md'].map((f) => [f, fs.readFileSync(path.join(HELPER_DIR, f))]), ['.claude/settings.json', fs.readFileSync(path.join(HELPER_DIR, 'claude-settings.json'))]];
const NO_PC = 'PC 번호가 필요해요 (PC 탭의 그 PC 줄에서 받아 주세요)';   // 번호가 없으면 1번으로 주지 않아요 (12-18: PC 2에 PC 1용이 깔림)
function sendZip(res, name, entries) {
  const zip = new AdmZip();
  for (const [n, b] of entries) zip.addFile(n, b);
  const buf = zip.toBuffer();
  res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + name + '"', 'Cache-Control': 'no-store' });
  res.end(buf);
}
function serveVcwAgent(req, res, url) {
  if (!LUA_TOKEN) return send(res, 503, { error: '서버에 루아 토큰(LUA_TOKEN)이 없어요' });
  const pc = int(url.searchParams.get('pc'), 1, 9999, null);
  if (!pc) return send(res, 400, { error: NO_PC });
  try { sendZip(res, 'vcw-agent-pc' + pc + '.zip', agentEntries(pc).map(([n, b]) => ['vcw-agent/' + n, b])); } catch (e) { return fail(res, e); }
}
// 새 PC 설치 키트 (형 2026-12-17: 빈 PC에 Violet · 에이전트 · 헬퍼와 필요한 파일 전부): INSTALL.cmd + setup.ps1 + 에이전트 + 헬퍼.
// 에이전트 받기처럼 토큰 없이 받아요 (형: "막지 말고 풀어 놓으세요"). 헬퍼는 토큰을 따로 갖지 않고 에이전트 것을 써요
// 업데이트 파일 (형 2026-12-18 "너무 번거로운데요"): .cmd 하나를 더블클릭하면 새 에이전트 · 헬퍼로. 헬퍼가 0.2.0보다 예전인 PC에 한 번만 필요해요
const originOf = (req) => (process.env.PUBLIC_URL || ((req.headers['x-forwarded-proto'] || 'http').split(',')[0] + '://' + req.headers.host)).replace(/['"%&|<>^\s]/g, '');
const fillKit = (f, origin, pc) => crlf(Buffer.from(fs.readFileSync(path.join(KIT_DIR, f), 'utf8').split('__VCW_SERVER__').join(origin).split('__PC__').join(String(pc)), 'utf8'));
function serveUpdate(req, res, url) {
  const pc = int(url.searchParams.get('pc'), 1, 9999, null);
  if (!pc) return send(res, 400, { error: NO_PC });
  res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="VCW-update-pc' + pc + '.cmd"', 'Cache-Control': 'no-store' });
  res.end(fillKit('UPDATE.cmd', originOf(req), pc));
}
function serveKit(req, res, url) {
  if (!LUA_TOKEN) return send(res, 503, { error: '서버에 루아 토큰(LUA_TOKEN)이 없어요' });
  const pc = int(url.searchParams.get('pc'), 1, 9999, null);
  if (!pc) return send(res, 400, { error: NO_PC });
  const top = 'vcw-kit-pc' + pc + '/';
  try {
    sendZip(res, 'vcw-kit-pc' + pc + '.zip', [
      ...['INSTALL.cmd', 'setup.ps1', 'README.txt'].map((f) => [top + f, fillKit(f, originOf(req), pc)]),
      ...agentEntries(pc).map(([n, b]) => [top + 'agent/' + n, b]),
      ...helperEntries().map(([n, b]) => [top + 'helper/' + n, b]),
      [top + 'helper/helper.json', Buffer.from(JSON.stringify({ pc }, null, 1) + '\n', 'utf8')],
    ]);
  } catch (e) { return fail(res, e); }
}
// 예전 허브용 에이전트 받기 (레거시, /api/agent/hub): 토큰 자리 __HUB_LUA_TOKEN__에 서버 변수 값을 끼워 보내요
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
    const gz = path.extname(f) === '.json' && /gzip/i.test(req.headers['accept-encoding'] || '');   // 맵 자료
    if (gz) { head['Content-Encoding'] = 'gzip'; head.Vary = 'Accept-Encoding'; }
    res.writeHead(200, head);
    res.end(gz ? zlib.gzipSync(buf) : buf);
  });
}

// 이상한 주소나 요청 하나로 서버 전체가 꺼지지 않게: 오류는 그 요청에만 답하고 끝내요
function fail(res, e) {
  if (!(e instanceof Bad)) console.error('request failed:', e && e.stack || e);
  if (res.headersSent) { try { res.end(); } catch { /* 이미 닫힘 */ } return; }
  const status = e instanceof Bad && Number.isInteger(e.code) ? e.code : 500;
  try { send(res, status, { error: e instanceof Bad ? e.message : '서버 오류' }); } catch { /* 이미 닫힘 */ }
}

init(); bugLoad(); guestSweep();
setInterval(() => guestSweep(), 3600 * 1000).unref();
Raw = require('./raw.js')(DATA_DIR, { on: () => settings.raw, day: kstDay, noMail, who: (id) => { const c = carByVid(id) || db.guests.filter((g) => g.guest === id).sort((x, y) => ms(y.seen_at) - ms(x.seen_at))[0]; return c ? c.char || c.name : '프로필 ' + id; } });
Talk = require('./talk/store.js')(DATA_DIR, { Bad, names: () => db.cars.map((c) => c.char).filter(Boolean), taken: () => [...db.cars, ...db.guests].map((c) => c.char).filter(Boolean), cars: () => db.cars.map((c) => c.name), flushMs: Number(process.env.VCW_LOG_FLUSH_MS) || 0 });
loadStats(); db.cars.forEach((c) => { if (c.at15) stats.done(c.name, ms(c.at15)); }); saveStats();
setInterval(() => saveStats(), Number(process.env.VCW_STATS_MS) || 60000).unref();
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { saveStats(true); if (logBuf.size) flushLogs(); if (guestTimer) { clearTimeout(guestTimer); guestTimer = null; try { save('guests'); } catch { /* 다음에 */ } } try { Talk.close(); } catch { /* 다음에 */ } process.exit(0); });   // 다시 배포될 때 마지막 1분을 안 잃게
backupDaily();
setInterval(() => backupDaily(), 3600 * 1000).unref();
logHousekeep();
setInterval(() => logHousekeep(), 3600 * 1000).unref();
// 타워가 2분 넘게 연락이 없으면 최근 일에 한 번 남겨요 (다시 오면 "다시 연락")
// 에이전트도 2분 넘게 연락이 없으면 한 번 (다시 오면 "연락 (다시)")
setInterval(() => { const now = Date.now(); for (const [pc, h] of helpers) if (!h.lost && now - h.at > 180000) { h.lost = true; ev('helper', 'PC ' + pc + ' 헬퍼 연락 끊김 (마지막 ' + kst(h.at).toISOString().slice(11, 16) + ')', now); } }, 60000).unref();
setInterval(() => { const now = Date.now(); for (const [pc, a] of agents) if (!a.lost && now - a.at > 120000) { a.lost = true; ev('agent', 'PC ' + pc + ' 에이전트 연락 끊김 → 켜기는 타워로 (마지막 ' + kst(a.at).toISOString().slice(11, 16) + ')', now); } }, 60000).unref();
setInterval(() => { const now = Date.now(); for (const p of db.pcs) if (p.tower_at && !p.tower_lost && now - ms(p.tower_at) > 120000) { p.tower_lost = true; ev('tower', 'PC ' + p.no + ' 타워 연락 끊김 (마지막 ' + kst(p.tower_at).toISOString().slice(11, 16) + ')', now); save('pcs'); } }, 60000).unref();
http.createServer((req, res) => {
  try {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, 'bad request', 'text/plain'); }
    if (url.pathname === '/health') return send(res, 200, { ok: true, build: BUILD });
    if (url.pathname === '/api/agent' || url.pathname === '/api/agent/hub' || url.pathname === '/api/kit' || url.pathname === '/api/update') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
      return url.pathname === '/api/kit' ? serveKit(req, res, url) : url.pathname === '/api/update' ? serveUpdate(req, res, url) : url.pathname === '/api/agent' ? serveVcwAgent(req, res, url) : serveAgent(req, res);
    }
    const m = url.pathname.match(/^\/api\/([a-z]+)(?:\/([a-z]+|\d{4}-\d{2}-\d{2}))?$/) || url.pathname.match(/^\/api\/(bugs|shots)\/(\d{1,9})$/);   // 날짜는 행동 기록 받기 (/api/logs/2026-12-17), 번호는 버그 리포트 읽기 (/api/bugs/12)
    if (m) return api(req, res, m[1], m[2]).catch((e) => fail(res, e));
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
    return serveStatic(req, res, url.pathname);
  } catch (e) { return fail(res, e); }
}).listen(PORT, () => console.log(`VCW on :${PORT}, data in ${DATA_DIR}`));
