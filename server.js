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
const Hunt = require('./hunt.js');            // 사냥터 맵 · 채널 나눠 주기 · CC (형 2026-12-17 · 12-18)
const Stats = require('./stats.js');          // 하루 통계 · 제안 (형 2026-12-18 REPORT 탭)
// 리포에 있는 루아의 버전 (PC에 올린 루아가 이것보다 낮으면 화면에 "다시 올리기"로 보여요)
const LUA_LATEST = {};
for (const k of ['tower', 'worker', 'check']) {
  try { const m = fs.readFileSync(path.join(__dirname, 'lua', 'vcw_' + k + '.lua'), 'utf8').match(/version\s*=\s*"([\d.]+)"/); if (m) LUA_LATEST[k] = m[1]; } catch { /* 없으면 안 보여 줌 */ }
}
const SCHEMA = '3';
const MAX_BODY = 10 * 1024 * 1024;
const DAY = 24 * 3600 * 1000;
const QUAR_MS = 7 * DAY;                      // 고장 난 COMPONENTS는 7일 격리
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.zip': 'application/zip', '.exe': 'application/vnd.microsoft.portable-executable' };

/* ---------- 저장 ---------- */
const COLLECTIONS = ['pcs', 'cars', 'components', 'tracks', 'faults', 'events'];
const db = {};
let settings = { start: 0, profiles: { grow: 'VCW 육성', check: 'VCW 체크' }, auto: {}, qwords: [], boxes: [] };   // qwords = 격리 문구, boxes = 최근 로그인 파란 창   // profiles = Violet 설정 프로필 이름 (화면에서 바꿈), auto = PC마다 자동 TRACK 최대 수
const file = (c) => path.join(DATA_DIR, c + '.json');
function save(c) { const tmp = file(c) + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db[c])); fs.renameSync(tmp, file(c)); }
function saveSettings() { const f = path.join(DATA_DIR, 'settings.json'); fs.writeFileSync(f + '.tmp', JSON.stringify(settings)); fs.renameSync(f + '.tmp', f); }
// 하루 한 번 데이터 사본 (DATA_DIR/backups/YYYY-MM-DD, 7일치). 지우기를 잘못 눌러도 되돌릴 수 있게 (되돌리기는 backup/restore)
const DATA_FILES = () => [...COLLECTIONS.map((c) => c + '.json'), 'settings.json'];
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
// ---------- 행동 기록 (워커 0.2.1, 형 2026-12-17: 꺼짐 원인 · 사냥 · 메소 · 성장 통계용) ----------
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
    const at = Math.min(now, num(L.t) != null ? L.t + off : now), o = { at };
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
// 제안: 늘 지금 기록으로 다시 생각해요 (1분에 한 번). 아무것도 저절로 바꾸지 않고, 빼기 · 넣기는 형이 눌러요. 형이 "나중에"를 누른 것은 7일 동안 숨김
const TIP_HIDE_MS = 7 * 864e5, STUCK_MIN = 15, LOST_MIN = 10;
let dens = null, tipsAt = 0, tipsVal = null;
// 굳은 게임 (2026-12-18 2-8-B: 10레벨 되자마자 3시간): Violet 목록에는 켜져 있는데 워커가 캐릭터 정보를 10분 넘게 안 보냄. 그때부터의 시각, 아니면 undefined
function lostAt(c, now) {
  if (!c.run_since || !(now - ms(c.seen_at) < 120000)) return undefined;
  const t = Math.max(ms(c.run_since), c.work_at ? ms(c.work_at) : 0); return now - t >= LOST_MIN * 60000 ? iso(t) : undefined;
}
function tips(now = Date.now()) {
  if (tipsVal && now - tipsAt < 60000) return tipsVal;
  if (!dens) { try { dens = Stats.density(Hunt.DATA, JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'data', 'geo.json'), 'utf8'))); } catch { dens = {}; } }
  // 멈춘 봇: 게임은 켜져 있는데 응답이 없거나(lostAt), 전직 뒤 경험치가 15분 넘게 안 오름
  const lost = db.cars.filter((c) => lostAt(c, now)).map((c) => ({ lab: labelOf(c) || c.name, lv: c.level, map: c.stage === 'field' ? c.map : null, min: Math.round((now - ms(lostAt(c, now))) / 60000), lost: true }));
  const stuck = db.cars.filter((c) => c.stage === 'field' && now - ms(c.seen_at) < 120000 && c.level >= 10 && c.job >= 100).map((c) => [c, stats.last.get(c.name)])
    .filter(([, q]) => q && q.eg != null && now - q.at < 180000 && q.at - q.up >= STUCK_MIN * 60000).map(([c, q]) => ({ lab: labelOf(c) || c.name, lv: c.level, map: c.map, min: Math.round((now - q.up) / 60000) }));
  const x = { maps: Hunt.MAPS, data: Hunt.DATA, dens, stuck: [...lost, ...stuck], steps: Hunt.steps, tracks: db.tracks.map((t) => [code(t), t.cars.filter((n) => !n).length]).filter(([, n]) => n), free: db.cars.filter((c) => c.state === 'NEW' && !c.stopped_at && !seatOf(c.name)).length };
  const hid = settings.tips_hidden || {}, list = Stats.suggest(stats, x, now), rows = Stats.perf(stats.sum(7, now), Hunt.MAPS.map((m) => m.id)).rows, perf = {};
  for (const id in rows) { const r = rows[id]; if (r.min || r.crowd) perf[id] = { min: r.min, exph: r.exph, mesoh: r.mesoh, score: r.score != null ? +r.score.toFixed(2) : undefined, crowd: r.crowd }; }
  tipsAt = now; tipsVal = { list: list.filter((t) => !(now - hid[t.id] < TIP_HIDE_MS)), hidden: list.filter((t) => now - hid[t.id] < TIP_HIDE_MS).length, perf };
  return tipsVal;
}
function reportOf(day, now = Date.now()) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : kstDay(now), r = Stats.report(stats, d, (k) => db.cars.filter((c) => c.at15 && kstDay(ms(c.at15)) === k).length), t = tips(now);
  r.maps.forEach((m) => { const h = Hunt.MAPS.find((x) => x.id === m.id); m.name = (Hunt.DATA.maps[m.id] || {}).n || '맵 ' + m.id; if (h) { m.key = h.key; m.lo = h.lo; m.hi = h.hi; } });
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
  S.setTerms(settings); Hunt.use(settings.hunt && settings.hunt.maps);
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
const schedOf = (tracks, now) => S.build(tracks, (n) => canRun(find('cars', n)), now, (t) => extrasOf(t, now).map((n) => ({ car: n, until: extraEnd(find('cars', n), now) })));
// 앉아 있는 TRACK, 자리가 없으면 추가 플레이를 하는 자기 TRACK
const trackOf = (c, now = Date.now()) => { const s = seatOf(c.name), t = !s && c.home && canExtra(c, now) ? find('tracks', c.home) : null; return s ? s.track : t && extrasOf(t, now).includes(c.name) ? t : null; };
const code = (t) => (t.pc ? t.pc + '-' + t.slot : t.name);
// 출격할 NEW: 쉬고 있는 NEW (어느 TRACK에도 없고 허가 대기도 아닌 것), 먼저 넣은 순서
function freeNew(skip = new Set()) {
  return db.cars.filter((c) => c.state === 'NEW' && !c.stopped_at && !c.ext_run && !c.attention && !c.off && !skip.has(c.name) && !seatOf(c.name))
    .sort((a, b) => (b.violet_id != null) - (a.violet_id != null) || ms(a.made_at) - ms(b.made_at) || a.name.localeCompare(b.name));
}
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
const labelOf = (c) => { const t = c && c.home ? find('tracks', c.home) : null; return t && c.letter ? code(t) + '-' + c.letter : null; };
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
// 형 (2026-12-16): 처음 단계에서 NEW가 15를 찍으면 → 그 TRACK에서 먼저 찍은 4개는 WAIT, 그 뒤는 SPARE.
// 시각을 남기고(72시간), 그 자리는 쉬고 있는 NEW가 영구히 이어받아요 (남은 시간을 그대로 달림).
function reachLevel(name, level, now = Date.now()) {
  const c = need('cars', name, 'CAR');
  c.level = int(level, 0, 300, c.level || 0);
  const out = { ok: true, name, level: c.level, state: c.state };
  if (c.state === 'NEW' && c.level >= 15) {
    const s = seatOf(name);
    c.at15 = iso(now); stats.done(name, now);
    if (s && s.track.waits.length < 4) { c.state = 'WAIT'; c.wait_track = s.track.name; s.track.waits.push(name); }
    else c.state = 'SPARE';
    if (s) {
      const next = freeNew(new Set([name]))[0];
      if (next) enter(s.track, s.seat, next); else s.track.cars[s.seat] = '';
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
// 손으로 상태 바꾸기 (FINISH · R.FINISH · KEEP GOING 등, 퀘스트는 아직 미처리라 형이 직접). 달리지 않는 상태가 되면 그 자리는 비워요
function setState(list, state) {
  if (!S.STATES.includes(state)) throw new Bad('모르는 상태: ' + state);
  const now = Date.now();
  for (const n of names(list)) {
    const c = need('cars', n, 'CAR');
    if (state === 'OUT') goOut(c, now); else { c.state = state; delete c.rc; }
    if ((state === 'WAIT' || state === 'SPARE') && !c.at15) c.at15 = iso(now);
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
    const cars = freeNew().slice(0, 4);
    if (!cars.length) { short = '쉬는 NEW CAR가 없어요'; break; }
    const t = { name: nextTrackName(), pc, slot: nextSlot(pc), cars: ['', '', '', ''], component: comp.name, waits: [], entered: 0, made_at: iso(Date.now()) };
    cars.forEach((c, i) => enter(t, i, c));
    db.tracks.push(t); made.push(code(t));
  }
  save('tracks'); save('cars');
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
    const runner = named && find('cars', named) ? named : (S.current(sched, t.name, now) || {}).car || null;
    if (runner && !t.cars.includes(runner)) { goOut(find('cars', runner), now); rec.out = runner; }
    for (const n of t.cars.filter(Boolean)) {
      const c = find('cars', n); if (!c) continue;
      if (n === runner) { goOut(c, now); rec.out = n; }
      else { c.stopped_at = iso(now); c.stopped_why = '고장 ' + rec.track; rec.stopped.push(n); }
    }
    if (rec.out) rec.out_label = who(find('cars', rec.out));   // CAR를 지운 뒤에도 기록에 이름이 남게
    t.cars = ['', '', '', ''];
    t.waits = [];
    freeNew().filter(ready).slice(0, 4).forEach((c, i) => enter(t, i, c));
    if (t.auto) t.forming = !t.cars.every(Boolean);   // 자동 TRACK은 다시 4개가 모이고 프로필이 다 있으면 달려요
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
  if (!c || c.state === 'OUT' || (end && end <= now)) return null;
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
function rcOk(c, now) {   // 로그인됨: 바로 끄고(아래 타워 · 워커가 자리 없는 CAR로 봄) 형이 정할 때까지 허가 대기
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
// 끄기는 타워가 Violet에(게임 밖에서 닫음), 워커가 살아 있으면 워커도 스스로. 형이 누른 것이라 "끄기 멈춤"이어도 꺼요
const BOOT = Date.now(), SLOW_KILL_MS = Number(process.env.VCW_SLOW_KILL_MS) || 10 * 60 * 1000;
function power(name, what, now = Date.now()) {
  const c = need('cars', str(name, 200), 'CAR'), p = violetSnap && violetSnap.profiles.find((x) => x.id === c.violet_id), on = !!(p && p.running);
  if (!['off', 'on', 'restart'].includes(what)) throw new Bad('what은 off · on · restart');
  if (c.state === 'OUT') throw new Bad('격리된 계정이에요. 고장 탭에서 봐 주세요', 409);
  delete c.off; delete c.kill;
  if (what === 'off') c.off = { at: iso(now) };
  else { for (const k of ['tries', 'attention', 'gone_at', 'fix']) delete c[k]; if (what === 'restart' && on) c.kill = { at: iso(now), why: '형이 누름' }; }
  ev('track', who(c) + ' ' + (what === 'off' ? '꺼 둠 (형): 「켜기」를 누를 때까지 안 켜요' : c.kill ? '껐다 켜기 (형)' : '켜기 (형)'), now); save('cars');
  const t = trackOf(c, now), cur = t && runnersOf([t], now).get(t.name);
  return { ok: true, running: on, turn: !!(cur && cur.car === c.name) };
}
// 저절로 껐다 켜기: 차례인 게임이 켜져 있는데 (1) 7분 동안 루아가 안 켜짐 (2) 10분 동안 워커 연락이 없음 (3) 15분 동안 로그인 화면.
// 12-18 기록: 로그인은 보통 2초~1분 30초. 그런데 11:43~12:30에는 PC 1의 10개가 같이 12~25분 걸렸다가 스스로 들어감 → 한 PC에서 셋 이상이 같이 이상하면 40분까지 기다려요.
// 그 PC의 다른 워커가 모두 조용하거나(인터넷 · PC 문제) 들어가 있는 게임이 하나도 없으면(점검 등) 안 건드려요. 한 PC에서 3분에 하나씩, 세 번 해도 또 그러면 "확인 필요"
const SICK = (process.env.VCW_SICK_MS || '420000,600000,900000,2400000,180000').split(',').map(Number), FIX_MAX = 3, FIX_MEMORY_MS = 2 * 3600 * 1000;
const pcHeard = new Map(), fixedAt = new Map();   // PC → { at, since }: 그 PC의 워커 누구든 끊기지 않고 연락해 온 시간 / 마지막으로 껐다 켠 때
function pcHear(no, now) { const h = pcHeard.get(no); pcHeard.set(no, { at: now, since: h && now - h.at < 90000 ? h.since : now }); }
function sickOf(c, now, k = 1) {   // k: 기준 시간에 곱하는 값
  if (!c.run_since || c.off || c.kill || c.attention || checking(c) || rcOn(c)) return null;
  const h = pcHeard.get(c.launch && c.launch.pc), since = Math.max(ms(c.run_since), BOOT, h ? h.since : 0), heard = c.work_at ? ms(c.work_at) : 0;   // 서버 · 인터넷이 끊겼던 시간은 안 세요
  const [why, from, lim] = heard < ms(c.run_since) ? ['루아가 안 켜짐', since, SICK[0]] : now - Math.max(heard, since) >= SICK[1] * k ? ['응답 없음', Math.max(heard, since), SICK[1]] : c.login_at ? ['로그인 화면에서 멈춤', Math.max(ms(c.login_at), since), SICK[2]] : [null];
  return why && now - from >= lim * k ? { why, ms: now - from } : null;
}
// 형이 직접 켠 게임 (12-19 1-8-H: "확인 필요"라 형이 켜자마자 VCW가 껐음): VCW가 켠 지 4분 안에 켜진 게 아니거나, VCW가 켰던 것은 이미 끈 뒤.
// 차례인 동안은 확인 필요여도 안 끄고, 들어가면 확인 필요를 풀어요. 차례가 아니면 예전처럼 꺼요 (심장은 한 번에 하나)
const byHand = (c) => { const r = ms(c.run_since), l = c.launch ? ms(c.launch.at) : 0, s = c.stop ? ms(c.stop.at) : 0; return !!r && (r - l > 4 * 60000 || (s > l && s < r)); };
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
    c.attention = { at: iso(now), why: FIX_MAX + '번 껐다 켜도 ' + why + (/루아/.test(s.why) ? '. Violet 설정 프로필' + (q ? ' "' + q.name + '"' : '') + '에서 루아가 켜져 있는지 봐 주세요' : '') }; return ev('attn', who(c) + ' 확인 필요 · ' + c.attention.why, now); }
  fixedAt.set(no, now); c.fix = { n: n + 1, at: iso(now), why }; c.kill = { at: iso(now), why }; delete c.tries; delete c.gone_at;
  // 두 번째에도 루아가 안 켜지면 설정 프로필에서 루아가 꺼진 것일 수 있어요 → VCW 육성에서 다시 복사 (형 2026-12-19)
  const t = n >= 1 && /루아/.test(s.why) ? trackOf(c, now) : null, re = !!(t && ownOn(t) && ownMade(ownName(t, jk(c))));
  if (re) ownAgain([[t, jk(c)]], '루아가 안 켜짐', now);
  ev('fix', who(c) + ' ' + why + ' → 저절로 껐다 켜요 (' + (n + 1) + '/' + FIX_MAX + ')' + (re ? ' · 설정 프로필도 다시 복사해요' : ''), now, takeTrail(c.name));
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

/* ---------- 루아 (타워 · 워커 · 체크) ---------- */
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
const turnOf = (t, cur) => (!cur ? '없음' : cur.min ? '15레벨 추가 플레이 ' + cur.min + '분' : code(t) + '-' + cur.seat + ' 차례');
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
  if (num(s.map) != null) c.map = s.map;
  if (s.map_name) c.map_name = str(s.map_name, 60);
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
  tracks.forEach((t) => { const cur = S.current(sched, t.name, now); if (cur && cur.car) out.set(t.name, cur); });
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
  const fill = (t) => { for (let i = 0; i < 4; i++) if (!t.cars[i]) { const c = pool()[0]; if (!c) return; enter(t, i, c); changed = true; } };
  mine.forEach(fill);
  while (mine.length < max) {
    const comp = freeComponents(now)[0];
    if (!comp || !pool().length) break;
    const t = { name: nextTrackName(), pc, slot: nextSlot(pc), cars: ['', '', '', ''], component: comp.name, waits: [], entered: 0, forming: true, auto: true, made_at: iso(now) };
    db.tracks.push(t); mine.push(t); fill(t); changed = true;
    ev('track', code(t) + ' 모으기 시작 (COMPONENTS ' + comp.name + ')', now);
  }
  for (const t of mine) if (t.forming && t.cars.every((n) => n && hasProf(find('cars', n)))) { t.forming = false; t.formed_at = iso(now); changed = true; ev('track', code(t) + ' 4개 모임 → 달려요', now); }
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
  drives.forEach((d) => autoForm(d, now, hasProfile));
  settings.creates = (settings.creates || []).filter((t) => now - t < HOUR);
  const seatAt = new Map(); db.tracks.forEach((t) => t.cars.forEach((n, i) => { if (n) seatAt.set(n, t); }));
  const runNow = new Set([...runnersOf(db.tracks, now).values()].map((r) => r.car));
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
    ownJobs(t).forEach((j) => ownRefresh(t, j, crew.some((n) => { const c = find('cars', n); return !!c && ((hasProfile(c) && profiles.get(c.violet_id).running) || (c.launch && c.launch.ok !== false && now - ms(c.launch.at) < OWN_BOOT_MS)); }), now));
    const setOf = (c) => (ownOn(t) && settingsId(ownName(t, jk(c))) ? ownName(t, jk(c)) : growOf(jk(c)));   // 자기 설정 프로필이 만들어졌으면 그걸로, 아니면 육성
    const unfit = new Set();   // 프록시 · 설정 프로필이 아직 TRACK과 다른 CAR는 켜지 않아요 (다른 심장으로 켜지지 않게)
    crew.forEach((n) => {
      const c = find('cars', n); if (!c) return;
      const label = labelOf(c) || code(t) + '-' + S.SEATS[t.cars.indexOf(n)];
      if (!hasProfile(c)) return;   // 만들기는 위에서 (한도 안에서, 자리에 앉은 CAR 먼저)
      const prof = profiles.get(c.violet_id);   // 이름 · 프록시 · 설정 프로필이 TRACK과 다르면 고치기 (원하는 모양마다 한 번, 꺼져 있을 때만)
      const wantProxy = comp ? proxyId(px.ip, px.port) : 0;
      const setName = setOf(c), wantSet = settingsId(setName);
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
      if (prof.running) { if (!c.run_since) c.run_since = iso(now); continue; }
      if (!c.run_since) continue;
      const mine = c.stop && ms(c.stop.at) >= ms(c.run_since);
      if (!mine) { c.gone_at = iso(now); ev('gone', who(c) + ' 게임이 꺼짐 (켜진 지 ' + Math.round((now - ms(c.run_since)) / 60000) + '분, VCW가 끈 게 아님)' + (cur && cur.car === n ? ' → ' + secs(GONE_WAIT_MS) + ' 뒤 다시 켜요' : ''), now, takeTrail(n)); }
      delete c.run_since;
    }
    // 차례가 아닌데 켜져 있는 이 TRACK의 CAR는 끄고, 다 꺼진 뒤에 차례인 CAR를 켜요 (심장은 한 번에 하나)
    let other = false;
    for (const n of crew) {
      const c = find('cars', n), prof = hasProfile(c) ? profiles.get(c.violet_id) : null;
      if (prof && prof.running && !(cur && cur.car === n)) {
        other = true;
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
  // Violet 자동 다시 켜기가 켜진 VCW CAR 프로필은 그것만 꺼요 (VCW가 끈 게임을 Violet이 다시 켜면 심장이 겹쳐서). 타워 0.3.1부터, 켜져 있어도 됨
  if (towerAtLeast(b.v, '0.3.1')) for (const c of db.cars) {
    if (!hasProfile(c) || profiles.get(c.violet_id).auto_relaunch !== true) continue;
    const t = c.home ? find('tracks', c.home) : seatAt.get(c.name);
    if (!t || !drives.has(t.pc)) continue;
    const o = opSend(c, 'nrl', 'norelaunch|' + c.name, now);
    if (o) ops.push({ op: 'norelaunch', key: o.key, car: c.name, label: labelOf(c) || c.name, profile_id: c.violet_id });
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
// 워커: 보고를 받고, 지금 차례가 아니면(차례 끝 · 15를 찍어 자리를 떠남 · 허가 대기) 멈추라고 답해요
function workerTick(b, now = Date.now()) {
  const c = carByVid(b.profile_id);
  if (!c) return { ok: true, cmd: 'run', note: 'VCW에 없는 프로필이에요 (보고만 받아요)' };
  if (b.stage !== 'field' || num(b.level) != null) c.work_at = iso(now);
  if (b.stage === 'field' && num(b.level) != null && c.attention && byHand(c)) { ev('track', who(c) + ' 형이 직접 켜서 들어감 → 확인 필요 풀림', now); delete c.attention; }
  if (b.stage === 'field') delete c.login_at; else if (!c.login_at) c.login_at = iso(now);   // 로그인 화면이 이어진 시간
  if (c.launch && c.launch.pc) pcHear(c.launch.pc, now);
  seen(c, b, now);
  if (b.v) c.worker_v = str(b.v, 12);
  ownLearn(c, b, now); jobCheck(c, b, now);
  if (b.box && b.stage !== 'field') loginBox(c, b.box, now);
  if (Array.isArray(b.log) && settings.rec !== false) takeLog(c, b, now);
  const rec = settings.rec !== false;
  const r = workerAnswer(c, now);
  const hunt = r.cmd === 'run' ? huntAnswer(c, b, now) : null;
  const mk = r.cmd === 'run' ? ownMake(c, b, now) : null, sw = r.cmd === 'run' ? ownAttach(c, b) : null;
  // 디유 채널 설정 (형 2026-12-18 "디유의 채널설정을 우리가 끄다보니 생기는 문제"): 전직 전에는 켜서 디유가 채널을 나누고, 전직 뒤에는 꺼서 VCW가 채널 · 맵을 정해요.
  // 자기 설정 프로필로 켜진 봇만 (같이 쓰는 프로필이면 다른 봇까지 바뀌니까). 워커 0.6.7부터, 직업을 모르면 안 보내요 (워커는 그대로 둠)
  const tk = r.cmd === 'run' && b.stage === 'field' && num(b.job) != null ? trackOf(c, now) : null;
  const dch = tk ? { dch: b.job < 100 && ownOn(tk) && b.pf === ownName(tk, jk(c)) } : {};
  return { ...r, rec, ...dch, ...(hunt ? { hunt } : {}), ...(mk ? { mk } : {}), ...(sw ? { sw } : {}) };
}
// 자기 설정 프로필 (형 2026-12-18 "서버가 프로필을 만들고 부여하세요"): 같은 프로필을 쓰는 게임은 설정이 같이 바뀌어서, 봇마다 디유 경로가 다르려면 프로필이 따로여야 해요.
// TRACK마다 하나 ("육성 1-1", 게임은 TRACK에 한 번에 하나). 없으면 육성 프로필로 켜진 그 TRACK 봇의 워커에게 지금 설정을 그 이름으로 복사하게 하고(mk → core.profiles.save_as),
// 타워 목록에 보이면 그 TRACK CAR에 붙여요(타워 update, 꺼져 있을 때). 켜져 있는 사냥터 대상은 워커가 게임을 안 끄고 바로 바꿔요(sw → core.profiles.switch, 디유가 한 번 다시 켜져서 마을에 있을 때, 처음 한 번만. 형 12-18 "껐다 켜지 않아도 붙일 수 있잖아요"). 대상 TRACK은 settings.hunt.own (기본 1-1만, "*" = 전부)
// 직업 랜덤 (형 2026-12-20 "서버가 랜덤 직업을 부여하고 알아서 맵을 지원"): 직업은 디유가 설정 프로필대로 만들어서, 직업마다 육성 프로필이 따로예요 ("VCW 육성 궁수", 형이 복사해서 디유 직업만 바꿈).
// 아직 캐릭터가 없는 CAR에 한 번 뽑아 두고(c.job_k) 끝까지 그대로. 육성 프로필이 있는 직업만, 비율은 settings.jobs { 전사: 1, 궁수: 2 } (안 적은 것은 1, 0이면 안 뽑음).
// 직업 프로필이 하나도 없으면 예전처럼 "VCW 육성" 하나로. 이미 캐릭터가 있는 CAR도 예전 프로필 그대로예요.
const JOBS = { 전사: [100, '워리어'], 마법사: [200, '매지션'], 궁수: [300, '보우맨'], 도적: [400, '시프', '씨프'], 해적: [500, '파이렛'] };
const jobOf = (n) => Object.keys(JOBS).find((k) => JOBS[k][0] === Math.floor(n / 100) * 100) || null;
const jobBase = (k) => (violetSnap && JOBS[k] ? [k, ...JOBS[k].slice(1)].map((w) => settings.profiles.grow + ' ' + w).find(ownMade) || null : null);   // 그 직업의 육성 프로필 이름 | null (Violet에 없음)
const jk = (c) => (c && c.job_k && jobBase(c.job_k) ? c.job_k : '');   // 이 CAR의 직업 ('' = 예전 육성 프로필)
const growOf = (j) => (j && jobBase(j)) || settings.profiles.grow;
const jobRate = (k) => { const n = (settings.jobs || {})[k]; return n == null ? 1 : n; };
function pickJob(c, now) {   // 캐릭터가 아직 없는 CAR만. 없는 프로필의 직업을 뽑아 뒀으면(형이 지움) 다시 뽑음
  if (c.char || c.level > 0 || jk(c)) return;
  const list = Object.keys(JOBS).filter((k) => jobRate(k) > 0 && jobBase(k)); if (!list.length) return;
  let x = Math.random() * list.reduce((a, k) => a + jobRate(k), 0);
  c.job_k = list.find((k) => (x -= jobRate(k)) < 0) || list[list.length - 1];
  ev('make', who(c) + ' 직업: ' + c.job_k + ' (랜덤)', now);
}
function jobCheck(c, b, now) {   // 전직했는데 뽑은 직업과 다름 (예: 이미 있던 캐릭터, 프로필의 디유 직업을 안 바꿈) → 실제 직업으로 맞추고 하루 한 번 알림
  const real = b.job >= 100 ? jobOf(b.job) : null; if (!real || !c.job_k || c.job_k === real) return;
  sayDaily('job|' + c.job_k, 'attn', who(c) + ' 뽑은 직업은 ' + c.job_k + '인데 실제는 ' + real + '예요 → Violet "' + growOf(jk(c)) + '"에서 디유 직업을 확인해 주세요', now);
  c.job_k = real; save('cars');
}
const OWN_RETRY_MS = 5 * 60 * 1000, OWN_TRIES = 3, ownAsk = new Map();
const ownList = () => (settings.hunt && Array.isArray(settings.hunt.own) ? settings.hunt.own : ['1-1']);
const ownOn = (t) => ownList().includes('*') || ownList().includes(code(t));
const ownKey = (t, j) => code(t) + (j ? ' ' + j : '');   // TRACK + 직업마다 하나 ("육성 1-1", "육성 1-1 궁수": 직업이 다르면 디유 설정이 달라서)
const ownGen = (t, j) => num((settings.own_gen || {})[ownKey(t, j)]) || 1, ownNameAt = (t, j, g) => '육성 ' + ownKey(t, j) + (g > 1 ? ' v' + g : '');
const ownName = (t, j = '') => ownNameAt(t, j, ownGen(t, j)), OWN_PAT = new RegExp('^육성 \\d+-\\d+( (' + Object.keys(JOBS).join('|') + '))?( v\\d+)?( \\(\\d+\\))?$');
const ownJobs = (t) => { const L = [...new Set([...t.cars, ...db.cars.filter((c) => c.home === t.name && c.state !== 'OUT').map((c) => c.name)].filter(Boolean).map((n) => jk(find('cars', n))))]; return L.length ? L.sort() : ['']; };   // 이 TRACK의 CAR들이 쓰는 직업
const ownAll = (t) => ownJobs(t).map((j) => [t, j]);
const HUNT_V = '0.6.1', ATTACH_V = '0.6.2';   // 사냥터를 하는 워커 (Evasion · 디유 파티를 스스로 끄는 것부터) / 자기 프로필을 켜진 채로 붙이는 워커
const huntPilot = (c) => { const p = arr((settings.hunt || {}).cars), t = p.length ? trackOf(c) : null; return !p.length || p.includes(c.name) || p.includes(labelOf(c)) || !!(t && p.includes(code(t))); };
const ownMade = (name) => !!violetSnap && violetSnap.settings.some((x) => x.name === name);
// 다시 복사 (형 2026-12-19 "육성마다 VCW WORKER를 새로 켜는 건 너무 힘든 일 같은데요, VCW 육성에만 등록하면 자동화해 줄 수 없나요?"):
// 형은 "VCW 육성"만 고치고, TRACK 프로필은 다음에 켤 때 VCW 육성으로 시작해 새 이름("육성 1-8 v2")으로 복사해서 붙여요 (만들기 · 붙이기는 원래 있던 길 그대로).
// 이름은 그 TRACK의 게임이 꺼져 있을 때만 바꿔요 (켜진 게임은 자기 프로필 이름으로 사냥터 답을 받으니까). 옛 프로필은 SDK로 못 지워서 Violet에 남아요 → 화면에 이름만.
// 언제: 형이 「다시 복사」 · 루아가 두 번 안 켜짐 · 워커가 옛 버전인데 VCW 육성의 워커가 더 새것일 때.
// VCW 육성의 버전(settings.grow_v)은 그 프로필로 켜진 게임이 알려 줘요. 3시간 넘게 모르면 TRACK 하나만 먼저 켜 보고, 새것이 아니면 예전 이름으로 돌려놔요 (own_try)
const GROW_OLD_MS = Number(process.env.VCW_GROW_OLD_MS) || 3 * 3600 * 1000, OWN_BOOT_MS = Number(process.env.VCW_OWN_BOOT_MS) || 3 * 60 * 1000, TRY_MS = 30 * 60 * 1000, DAY_MS = 24 * 3600 * 1000;
const pairV = new Map(), saidAt = new Map();   // CAR → 워커 버전이 왔다 갔다 하는지 / 같은 알림은 하루 한 번
const sayDaily = (id, kind, text, now) => { if (now - (saidAt.get(id) || 0) < DAY_MS) return; saidAt.set(id, now); ev(kind, text, now); };
function ownAgain(list, why, now) {
  const re = { ...settings.own_re };
  for (const [t, j] of list) if (ownOn(t) && ownMade(ownName(t, j))) re[ownKey(t, j)] = { at: now, why };   // 아직 안 만들어진 것은 이미 VCW 육성으로 시작해요
  settings.own_re = re; saveSettings();
}
const isGrow = (pf) => pf === settings.profiles.grow || Object.keys(JOBS).some((k) => jobBase(k) === pf);
const growV = (base) => (base === settings.profiles.grow ? settings.grow_v : (settings.grow_vs || {})[base]);   // 그 육성 프로필에 켜진 워커 버전
function ownStale(name, base, now) {   // 이 프로필의 워커보다 VCW 육성의 워커가 새것인지
  const v = (settings.own_v || {})[name], g = growV(base);
  if (!v || !LUA_LATEST.worker || vnum(v) >= vnum(LUA_LATEST.worker)) return false;
  if (g && now - g.at < GROW_OLD_MS) return vnum(g.v) > vnum(v);
  return !Object.values(settings.own_try || {}).some((x) => now - x.at < TRY_MS);
}
function ownRefresh(t, j, busy, now) {
  if (busy || !ownOn(t)) return;
  const k = ownKey(t, j), cur = ownName(t, j), asked = (settings.own_re || {})[k];
  if (!ownMade(cur)) { if (asked) { delete settings.own_re[k]; saveSettings(); } return; }
  const stale = !asked && ownStale(cur, growOf(j), now); if (!asked && !stale) return;
  const from = ownGen(t, j); let g = from + 1; while (ownMade(ownNameAt(t, j, g))) g++;
  settings.own_gen = { ...settings.own_gen, [k]: g };
  if (asked) delete settings.own_re[k]; else settings.own_try = { ...settings.own_try, [k]: { from, v: settings.own_v[cur], at: now } };
  saveSettings();
  ev('make', k + ' 설정 프로필을 다시 복사해요: "' + growOf(j) + '"로 켠 뒤 "' + ownName(t, j) + '"로 (' + (asked ? asked.why : '워커 ' + settings.own_v[cur] + ' → ' + LUA_LATEST.worker) + ')', now);
}
function ownLearn(c, b, now) {
  const pf = str(b.pf, 60), v = str(b.v, 12); if (b.stage !== 'field' || !pf || !v) return;
  // 한 게임에서 버전이 A → B → A로 돌아오면 워커 두 개가 함께 켜진 것 (옛것을 안 끔)
  const p = pairV.get(c.name);
  if (!p || p.pf !== pf) pairV.set(c.name, { pf, v, at: now }); else if (p.v !== v) { if (p.was === v && now - p.at < 2 * 60000) { p.two = now; sayDaily('two|' + pf, 'attn', who(c) + '에서 VCW WORKER 두 개가 함께 돌아요 (' + p.v + ' · ' + v + ') → Violet 설정 프로필 "' + pf + '"에서 옛것을 꺼 주세요', now); } p.was = p.v; p.v = v; p.at = now; }
  if (isGrow(pf)) { const g = growV(pf); if (!g || g.v !== v || now - g.at > 10 * 60000) { if (pf === settings.profiles.grow) settings.grow_v = { v, at: now }; else settings.grow_vs = { ...settings.grow_vs, [pf]: { v, at: now } }; saveSettings(); } }
  else if (OWN_PAT.test(pf) && (settings.own_v || {})[pf] !== v) { settings.own_v = { ...Object.fromEntries(Object.entries(settings.own_v || {}).filter(([n]) => !violetSnap || ownMade(n))), [pf]: v }; saveSettings(); }
}
const ownTwo = (c, now) => { const p = pairV.get(c.name); return !!(p && p.two && now - p.two < 5 * 60000); };
// 켜 봤더니 VCW 육성의 워커도 새것이 아님 → 예전 이름으로 (켜진 채로 예전 자기 프로필로 돌아가요)
function ownGiveUp(t, j, v, now) {
  const k = ownKey(t, j), x = (settings.own_try || {})[k]; if (!x || vnum(v) > vnum(x.v)) return false;
  settings.own_gen = { ...settings.own_gen, [k]: x.from }; delete settings.own_try[k]; saveSettings();
  sayDaily('grow|' + growOf(j), 'attn', '"' + growOf(j) + '"에 켜진 워커가 아직 ' + v + '예요 → Violet에서 그 프로필의 VCW WORKER만 ' + LUA_LATEST.worker + '로 바꿔 주세요. 나머지는 저절로 따라와요', now);
  return true;
}
const ownUnused = () => { const on = new Set(db.tracks.filter(ownOn).flatMap(ownAll).map(([t, j]) => ownName(t, j))), used = new Set(violetSnap ? violetSnap.profiles.filter((p) => p.running).map((p) => p.settings_profile_id) : []);
  return violetSnap ? violetSnap.settings.filter((x) => OWN_PAT.test(x.name) && !on.has(x.name) && !used.has(x.id)).map((x) => x.name) : []; };
// 켜진 채로 붙일 자기 프로필 이름 | null (사냥터가 켜져 있고 대상이고, 프로필이 만들어져 있고, 아직 육성 프로필일 때만)
function ownAttach(c, b) {
  const t = trackOf(c);
  if (!t || !(settings.hunt && settings.hunt.on) || !ownOn(t) || !huntPilot(c) || b.stage !== 'field' || !(b.job >= 100) || !towerAtLeast(b.v, ATTACH_V)) return null;   // 전직 전(섬)에는 안 붙여요
  const name = ownName(t, jk(c)); return b.pf === growOf(jk(c)) && ownMade(name) ? name : null;
}
function ownMake(c, b, now) {
  const t = trackOf(c), j = jk(c), grow = growOf(j);
  if (!t || !ownOn(t) || b.stage !== 'field' || !towerAtLeast(b.v, HUNT_V)) return null;
  if (!violetSnap || now - ms(violetSnap.at) > 2 * 60 * 1000 || !ownMade(grow)) return null;   // 목록이 오래됐거나 비었으면 안 만들어요 (같은 이름이 둘 생기지 않게)
  if (b.pf === grow && (ownTwo(c, now) || ownGiveUp(t, j, str(b.v, 12), now))) return null;
  const name = ownName(t, j), k = ownKey(t, j), q = ownAsk.get(name);
  if (ownMade(name)) { if ((settings.own_try || {})[k]) { delete settings.own_try[k]; saveSettings(); } if (q) { ownAsk.delete(name); ev('make', '설정 프로필 "' + name + '" 만들어짐 → ' + code(t) + '에 붙여요', now); } return null; }
  if (b.pf !== grow || (q && now - q.at < OWN_RETRY_MS)) return null;
  if (q && q.n >= OWN_TRIES) { if (!q.gave) { q.gave = true; ev('attn', '설정 프로필 "' + name + '"을 ' + OWN_TRIES + '번 만들어도 안 생겨요 → 행동 기록의 mk를 봐 주세요', now); } return null; }
  ownAsk.set(name, { at: now, n: (q ? q.n : 0) + 1 });
  ev('make', who(c) + ' "' + grow + '"을 복사해 설정 프로필 "' + name + '" 만들기', now);
  return name;
}
// 사냥터 (워커 0.6.0, 형 2026-12-18): 보고에 직업 · 맵의 사람 수(이름 없이)가 오면 hunt.js가 맵 · 채널을 정해요.
// 모든 봇의 (맵, 채널) 붐빔은 켜기와 상관없이 30분 모아요 (서버 메모리). 판단은 형이 켜야만 (settings.hunt.on), 시범 CAR를 적으면 그 CAR만.
// 설정 프로필은 안 바꿔요 (디유가 다시 켜지면 오래 걸리고 죽어서). 자기 설정 프로필로 켜진 봇에만 보내고(pf), 워커가 디유 경로 칸만 바꿔요(route). 사냥터가 아니면 원래 경로로(back). rt = 지금 경로 칸의 맵
const HUNT_UNIT = Number(process.env.VCW_HUNT_MIN_MS) || 60 * 1000, HUNT_FRESH_MS = 60 * 1000;
const huntFull = {}, huntObs = {};
const partyOn = () => !(settings.hunt && settings.hunt.party === false);   // 우리 봇끼리 파티 (형 2026-12-20, 기본 켬, MAP 탭에서 끔)
let huntDirty = 0;   // 설정 프로필에 사냥터 경로가 저장된 걸 마지막으로 알린 때
function huntAnswer(c, b, now) {
  if (num(b.job) != null) c.job = b.job;
  if (b.stage === 'field') {
    c.pl = num(b.pl); c.sx = num(b.sx); c.pf = b.pf ? str(b.pf, 60) : null; c.rt = num(b.rt); c.pt = num(b.pt); c.pb = b.pb === true;
    if (num(b.map) != null && num(b.ch) != null && num(b.sx) != null) {
      Hunt.observe(huntObs, b.map, b.ch, { sx: b.sx, pl: num(b.pl) }, now, HUNT_UNIT);
      const hm = Hunt.MAPS.find((m) => m.id === b.map); if (hm) stats.crowd(c.name, b.map, b.sx, hm.max, now);   // 하루 통계의 혼잡도
    }
  }
  if (b.stage !== 'field') return null;
  // 10레벨 전 봇의 디유 경로 칸에 사냥터 맵이 2분 넘게 남아 있으면 (앞 캐릭터의 경로가 프로필에 저장됐는데 워커가 원래대로 못 돌림) → 하루 한 번 알림
  if (b.level < 10 && Hunt.MAPS.some((m) => m.id === c.rt)) {
    if (!c.rt_bad) c.rt_bad = now;
    else if (now - c.rt_bad > 2 * HUNT_UNIT && now - huntDirty > 24 * 3600 * 1000) { huntDirty = now; ev('attn', '설정 프로필 "' + (c.pf || '?') + '"에 사냥터 경로(' + c.rt + ')가 저장돼 있어요 → 디유 경로 칸을 원래대로 고쳐 저장해 주세요 (' + who(c) + ')', now); }
  } else delete c.rt_bad;
  const H = settings.hunt || {};
  const back = (why, say = null) => { if (c.hunt || c.hunt_why !== say) { delete c.hunt; c.hunt_why = say; saveSoon(); } return c.rt != null && towerAtLeast(b.v, HUNT_V) ? { back: true, why } : null; };
  if (!H.on || c.job == null || !huntPilot(c)) return back('사냥터 꺼짐');
  if (!(c.job >= 100)) return back('전직 전', '1차 전직 뒤에 시작해요');
  if (!towerAtLeast(b.v, HUNT_V)) return back('', '워커 ' + HUNT_V + '이 필요해요 (지금 ' + (b.v || '?') + ')');
  const t = trackOf(c, now), own = t && ownOn(t) ? ownName(t, jk(c)) : null;   // 같이 쓰는 프로필이면 다른 봇 경로까지 바뀌니까 안 보내요
  if (!own || c.pf !== own) return back('자기 프로필 아님', own ? '자기 프로필 "' + own + '"로 바뀌면 시작해요 (마을에 가면 바꿔요, 지금 ' + (c.pf || '?') + ')' : '자기 프로필을 쓰는 TRACK이 아니에요');
  const bots = db.cars.filter((x) => x !== c && now - ms(x.seen_at) < HUNT_FRESH_MS && ((x.stage === 'field' && x.map != null) || x.hunt));
  const out = Hunt.plan(c, bots, { chs: H.chs || 40, full: huntFull, obs: huntObs, unit: HUNT_UNIT, pin: (H.pin || {})[code(t)], party: partyOn() }, now);
  if (out.hunt) c.hunt = out.hunt; else delete c.hunt;
  if (out.full) huntFull[out.full] = now;
  if (out.ev) ev('hunt', who(c) + ' ' + out.ev, now);
  const a = out.ans;
  if (!a) return back(out.why);
  c.hunt_why = a.why + (c.rt !== a.map ? ' · 디유 경로 바꾸는 중' : '');
  saveSoon();
  return { ...a, pf: own };
}
function workerAnswer(c, now) {
  if (c.off || c.kill) return { ok: true, cmd: 'stop', why: c.off ? '꺼 둠 (형)' : '껐다 켜기: ' + c.kill.why };
  // 형 (2026-12-18): 프로필 작업 동안 워커가 게임을 끄지 않게. 켜 두면 어떤 경우에도 "계속"이라고만 답해요
  if (settings.nostop) return { ok: true, cmd: 'run', note: '끄기 멈춤 (형 설정)' };
  if (rcOn(c)) return { ok: true, cmd: 'run', note: '격리 해제일 확인 중' };
  if (c.state === 'OUT') return { ok: true, cmd: 'stop', why: '격리 (OUT)' };
  if (c.attention && !byHand(c)) return { ok: true, cmd: 'stop', why: '확인 필요: ' + c.attention.why };
  if (checking(c)) return { ok: true, cmd: 'run', note: '체크 중' };
  const s = seatOf(c.name), t = trackOf(c, now);
  if (!t) return { ok: true, cmd: 'stop', why: c.state + ', TRACK 자리 없음' };
  if (s && !canRun(c)) return { ok: true, cmd: 'stop', why: c.stopped_at ? '허가 대기' : c.state };
  const cur = runnersOf([t], now).get(t.name);
  if (!cur || cur.car !== c.name) return { ok: true, cmd: 'stop', why: s ? '차례 끝 (' + code(t) + '-' + S.SEATS[s.seat] + ')' : '15레벨 추가 플레이 시간이 아님' };
  return { ok: true, cmd: 'run', note: turnOf(t, cur) };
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
const LUA = { tower: towerTick, worker: workerTick, check: checkTick };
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
    return vs.profiles.filter((p) => p.name.includes('***') && !p.current && !linked.has(p.id) && (!me || !me.game || !p.game || p.game === me.game));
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
function view() {
  const now = Date.now();
  const sched = schedOf(db.tracks.filter((t) => !t.forming), now), held = rcHeld();
  return {
    now, terms: S.terms(), profiles: settings.profiles, nostop: !!settings.nostop, tips: tips(now).list.length,
    fresh_at: Object.fromEntries(Object.entries(freshNext()).map(([no, t]) => [no, iso(t)])),   // PC마다 다음 새 캐릭터를 켤 수 있는 때
    hunt: { on: !!(settings.hunt && settings.hunt.on), cars: (settings.hunt && settings.hunt.cars) || [], chs: (settings.hunt && settings.hunt.chs) || 40, maps: Hunt.MAPS, pin: (settings.hunt && settings.hunt.pin) || {}, people: Hunt.people(huntObs, now, HUNT_UNIT), full: huntFull, crowd: Hunt.crowd(huntObs, now, HUNT_UNIT), perf: tips(now).perf,
      own: ownList(), ownp: db.tracks.filter(ownOn).flatMap(ownAll).map(([t, j]) => ({ code: ownKey(t, j), name: ownName(t, j), made: ownMade(ownName(t, j)), v: (settings.own_v || {})[ownName(t, j)], again: !!(settings.own_re || {})[ownKey(t, j)] })),
      party: partyOn(), jobs: Object.keys(JOBS).map((k) => ({ k, pf: jobBase(k), g: (growV(jobBase(k)) || {}).v || null, w: jobRate(k), n: db.cars.filter((c) => c.job_k === k && c.state !== 'OUT').length })), grow_v: settings.grow_v || null, unused: ownUnused() },
    pcs: db.pcs.map((p) => ({ ...p, driver: driverOf(Number(p.name), now), held: heldPcs.has(Number(p.name)) })),   // driver: 이 PC의 TRACK을 맡는 타워의 PC 번호 (총괄 타워), held: 에이전트가 없어 켜기를 기다림
    cars: db.cars.map(({ secret, ...c }) => ({ ...c, has_secret: !!secret, label: labelOf(c), lost_at: lostAt(c, now) })),           // 비밀값은 화면에 안 보내요
    components: db.components.map(({ c, d, ...p }) => ({ ...p, has_login: !!(c && d), ...(held.has(p.name) ? { held: true } : {}) })), // 프록시 아이디 · 비번도
    tracks: db.tracks.map((t) => ({ ...t, code: code(t) })),
    faults: db.faults.slice(0, 300),
    events: db.events.slice(0, 200),
    schedule: sched,
    helpers: [...helpers].map(([pc, h]) => ({ pc, at: iso(h.at), v: h.v, alive: h.alive, starts: h.starts, claude: h.claude, lost: !!h.lost, waking: h.waking || null, asked: helperWake.has(pc), reports: h.reports || [],
      auto: helperAuto(h), old: vnum(h.v) < vnum(HELPER_V) ? HELPER_V : undefined, updating: roll && roll.pc === pc ? roll.to : undefined, bad: rollBad.get(pc), restarting: helperCmd.get(pc) === 'restart' || undefined })),
    agents: [...agents].map(([pc, a]) => ({ pc, at: iso(a.at), v: a.v, old: vnum(a.v) < vnum(AGENT_V) ? AGENT_V : undefined, rows: a.rows, login: a.login, online: a.online, computer: a.computer, note: a.note, lost: !!a.lost, ready: agentReady(pc, now), dup: agentDup(pc, now), queue: (agentQ.get(pc) || []).length, log: a.log.slice(-20), care: a.care })),
    lua: LUA_LATEST, backups: backups(), logs: { rec: settings.rec !== false, days: logDaysCached() }, violet: violetSnap, auto: settings.auto || {}, racer: racerView(), qwords: settings.qwords || [], boxes: settings.boxes || [],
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
  'cars/state': (b) => setState(b.names, str(b.state, 20)),
  'cars/level': (b) => reachLevel(str(b.name, 200), b.level),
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
    saveSettings(); return { ok: true, terms: S.terms(), profiles: settings.profiles };
  },
  // RACER 자동: PC마다 자동 TRACK 최대 수 (0 = 끔)
  'auto/set': (b) => { const pc = int(b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요'); need('pcs', String(pc), 'PC'); settings.auto = { ...(settings.auto || {}) }; const n = int(b.max, 0, 200, 0); if (n) settings.auto[pc] = n; else delete settings.auto[pc]; saveSettings(); return { ok: true, auto: settings.auto }; },
  // Violet에서 가져오기 (타워 0.3.0이 보낸 목록으로): 이름 없는 게임 프로필 → NEW CAR, 다른 계정에 붙일 수 있는 프록시 → COMPONENTS
  'racer/import': (b) => importViolet(str(b.what, 10)),
  // 체크 켜기 (형이 누른 CAR): 다음 타워 연락 때 체크 설정 프로필로 한 번 켜요
  'cars/checkrun': (b) => { const at = iso(Date.now()); names(b.names).forEach((n) => { need('cars', n, 'CAR').check_req = at; }); save('cars'); return { ok: true }; },
  // 다시: 프로필 만들기 · 켜기가 안 됐을 때 형이 눌러서 한 번 더 (한 번만 규칙은 그대로, 사람이 다시 허락하는 것)
  // 사냥터 (형 2026-12-17 · 12-18): 켜기/끄기, 시범(CAR 이름 · 자리 코드 · TRACK, 비우면 전부), 채널 수, 자기 설정 프로필을 쓸 TRACK("1-1, 1-2", "*" = 전부)
  'hunt/set': (b) => {
    const H = { ...settings.hunt };
    if (b.on != null) H.on = !!b.on;
    if (b.cars != null) H.cars = names(String(b.cars).split(/[\s,]+/)).slice(0, 50);
    if (b.chs != null) H.chs = int(b.chs, 1, 60, 40);
    if (b.party != null) H.party = !!b.party;
    if (b.own != null) H.own = names(String(b.own).split(/[\s,]+/)).slice(0, 500);
    settings.hunt = H; saveSettings();
    if (b.party != null && Object.keys(b).length === 1) ev('hunt', '우리 봇끼리 파티 ' + (H.party ? '켬' : '끔'), Date.now());
    else ev('hunt', '사냥터 ' + (H.on ? '켬' : '끔') + (H.cars && H.cars.length ? ' (시범: ' + H.cars.join(', ') + ')' : ''), Date.now());
    return { ok: true, hunt: H };
  },
  // MAP 탭 (형 2026-12-18): 사냥터 하나 넣기 · 고치기 { map: {...}, old? } / 빼기 { old }. 바꾸면 봇들은 다음 보고(15초) 때 따라가요
  'hunt/map': (b) => {
    const pin = { ...(settings.hunt || {}).pin }, rePin = (from, to) => { for (const k of Object.keys(pin)) if (pin[k] === from) { if (to) pin[k] = to; else delete pin[k]; } };
    const list = Hunt.MAPS.map((m) => ({ ...m })), old = b.old ? str(b.old, 12) : null, i = old ? list.findIndex((m) => m.key === old) : -1;
    if (old && i < 0) throw new Bad('사냥터 ' + old + '가 없어요. 화면을 새로 고쳐 주세요', 404);
    let text;
    if (!b.map) {
      if (!old) throw new Bad('뺄 사냥터 이름이 필요해요');
      text = '사냥터 뺌: ' + list[i].name;
      list.splice(i, 1); list.forEach((m) => { if (m.next === old) delete m.next; });
      rePin(old);
    } else {
      const x = b.map, id = int(x.id, 1, 999999999, null), d = Hunt.DATA.maps[id], key = str(x.key, 12);
      if (!d || !d.m) throw new Bad('몹이 있는 맵 번호가 아니에요 (' + id + ')');
      if (!/^[\w가-힣-]+$/.test(key)) throw new Bad('이름은 글자 · 숫자 · - 로 12자까지예요 (예: 15-9)');
      if (list.some((m, k) => k !== i && m.key === key)) throw new Bad('이름 ' + key + '는 이미 써요', 409);
      const same = list.find((m, k) => k !== i && m.id === id); if (same) throw new Bad('이 맵은 이미 사냥터에 들어 있어요 (' + same.lo + '~' + same.hi + '레벨)', 409);
      if (old && list[i].id !== id) throw new Bad('맵을 바꾸려면 빼고 새로 넣어 주세요');
      const lo = int(x.lo, 1, 200, null), hi = int(x.hi, 1, 200, null);
      if (!lo || !hi || lo > hi) throw new Bad('레벨을 확인해 주세요 (낮은 쪽부터)');
      const next = str(x.next, 12); if (next && (next === key || !list.some((m, k) => k !== i && m.key === next))) throw new Bad('다음 맵 ' + next + '가 사냥터에 없어요');
      const m = { key, id, name: d.n, lo, hi, max: int(x.max, 1, 20, 2), cc: int(x.cc, 0, 10, 2) };
      const pt = int(x.pt, 0, 6, 0); if (pt > m.max) throw new Bad('파티 인원이 최대 인원보다 많아요'); if (pt) m.pt = pt;   // 0 = 맵 크기대로 (hunt.js capOf)
      const wait = int(x.wait, 1, 60, Hunt.WAIT_MIN); if (wait !== Hunt.WAIT_MIN) m.wait = wait;
      if (next) m.next = next;
      if (str(x.memo, 40)) m.memo = str(x.memo, 40);
      if (x.off) m.off = true;
      if (i < 0) list.push(m); else list[i] = m;
      if (old && old !== key) { rePin(old, key); list.forEach((y) => { if (y.next === old) y.next = key; }); db.cars.forEach((c) => { if (c.hunt && c.hunt.key === old) c.hunt.key = key; }); if (huntFull[old] != null) { huntFull[key] = huntFull[old]; delete huntFull[old]; } saveSoon(); }
      text = '사냥터 ' + (i < 0 ? '넣음: ' : '고침: ') + d.n + ' (' + lo + '~' + hi + '레벨, 최대 ' + m.max + '명, CC ' + m.cc + '번' + (m.off ? ', 쉼' : '') + ')';
    }
    settings.hunt = { ...settings.hunt, maps: list, pin }; saveSettings(); Hunt.use(list); tipsAt = 0;
    ev('hunt', text, Date.now());
    return { ok: true, maps: list };
  },
  // 직업 비율 (형 2026-12-20): { jobs: { 전사: 2, 궁수: 1 } }. 0이면 안 뽑음. 이미 뽑은 CAR는 안 바뀌어요
  'jobs/set': (b) => {
    const J = { ...settings.jobs };
    for (const [k, n] of Object.entries(b.jobs || {})) { if (!JOBS[k]) throw new Bad('모르는 직업이에요: ' + str(k, 20)); J[k] = int(n, 0, 100, 1); }
    settings.jobs = J; saveSettings(); return { ok: true, jobs: J };
  },
  // 이 봇은 이 맵으로 (형 2026-12-18 "커닝중간숲1로 가보라고 해봐"): { car: TRACK 번호, key: 사냥터 | '' = 서버가 고름 }
  'hunt/pin': (b) => {
    const car = str(b.car, 12), key = str(b.key, 12), m = key ? Hunt.MAPS.find((x) => x.key === key) : null, pin = { ...(settings.hunt || {}).pin };
    if (!db.tracks.some((t) => code(t) === car)) throw new Bad('TRACK ' + car + '가 없어요', 404);
    if (key && !m) throw new Bad('그 맵은 사냥터에 없어요', 404);
    if (m && m.off) throw new Bad(m.name + ': 쉬는 중이에요. 먼저 쉼을 풀어 주세요');
    if (m) pin[car] = key; else delete pin[car];
    settings.hunt = { ...settings.hunt, pin }; saveSettings();
    ev('hunt', car + ' 맵: ' + (m ? m.name + ' (형이 정함)' : '서버가 고름'), Date.now());
    return { ok: true, pin };
  },
  // TRACK 설정 프로필을 VCW 육성에서 다시 복사 (형 2026-12-19): { names: ["1-8"] } 또는 { all: true }. 그 TRACK을 다음에 켤 때
  'hunt/recopy': (b) => {
    const want = new Set(names(b.names || [])), list = db.tracks.filter(ownOn).flatMap(ownAll).filter(([t, j]) => b.all || want.has(code(t)) || want.has(ownKey(t, j))), made = list.filter(([t, j]) => ownMade(ownName(t, j)));
    if (!list.length) throw new Bad('다시 복사할 TRACK이 없어요', 404);
    ownAgain(made, '형이 누름', Date.now());
    ev('make', '설정 프로필 다시 복사: ' + (made.length ? made.map(([t, j]) => ownKey(t, j)).join(', ') + ' (다음에 켤 때)' : '이미 VCW 육성으로 시작해요'), Date.now());
    return { ok: true, count: made.length };
  },
  // REPORT 탭: 제안 하나를 7일 동안 안 보이게 / 숨긴 것 모두 다시 보이게
  'report/hide': (b) => {
    const now = Date.now(), id = str(b.id, 200), hid = Object.fromEntries(Object.entries(settings.tips_hidden || {}).filter(([, t]) => now - t < TIP_HIDE_MS));
    if (!id && !b.all) throw new Bad('어느 제안인지 필요해요');
    settings.tips_hidden = b.all ? {} : { ...hid, [id]: now }; saveSettings(); tipsAt = 0;
    return { ok: true };
  },
  'worker/nostop': (b) => { settings.nostop = !!b.on; saveSettings(); ev('track', '워커 끄기 ' + (settings.nostop ? '멈춤 (워커가 게임을 끄지 않아요)' : '다시 켬'), Date.now()); return { ok: true, nostop: settings.nostop }; },
  'logs/set': (b) => { settings.rec = !!b.on; saveSettings(); ev('track', '행동 기록 ' + (settings.rec ? '켬' : '끔'), Date.now()); return { ok: true, rec: settings.rec }; },
  'cars/retry': (b) => { names(b.names).forEach((n) => { const c = need('cars', n, 'CAR'); if (b.what === 'launch') { delete c.launch; delete c.tries; delete c.attention; delete c.gone_at; } else if (b.what === 'check') delete c.check_req; else { delete c.make; delete c.upd; } }); save('cars'); return { ok: true }; },
  // 캐릭터 하나 끄기 · 켜기 · 껐다 켜기 (형 2026-12-18)
  'cars/power': (b) => power(b.name, b.what),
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
    try { const f = JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')); settings = { ...settings, ...f, profiles: { ...settings.profiles, ...(f.profiles || {}) } }; saveSettings(); S.setTerms(settings); Hunt.use(settings.hunt && settings.hunt.maps); } catch { /* 설정은 그대로 */ }
    ev('track', '데이터를 ' + day + ' 사본으로 되돌림 (그 전 것은 ' + keep + ')');
    return { ok: true, day, kept: keep };
  },
};

async function api(req, res, col, action) {
  if (col === 'lua') {
    if (!luaAuthorized(req)) { await new Promise((r) => setTimeout(r, 400)); return send(res, 401, { error: '루아 토큰이 맞지 않아요' }); }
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
  if (col === 'schedule' && req.method === 'GET') { const v = view(); return send(res, 200, { now: v.now, blocks: S.blocks(v.schedule, v.now) }); }
  if (col === 'terms' && req.method === 'GET') return send(res, 200, S.terms());
  if (col === 'report' && req.method === 'GET') return sendGz(req, res, action === 'time' ? { today: kstDay(Date.now()), rec: settings.rec !== false, ...Stats.times(stats) } : reportOf(action));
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
// 워커 루아 받기 (형 2026-12-19 "그 워커 파일 다운로드에도 올려봐요"): 리포의 워커에 루아 토큰을 끼워서. 에이전트 받기처럼 토큰 없이 받아요
function serveWorker(req, res) {
  if (!LUA_TOKEN) return send(res, 503, { error: '서버에 루아 토큰(LUA_TOKEN)이 없어요' });
  const src = fs.readFileSync(path.join(__dirname, 'lua', 'vcw_worker.lua'), 'utf8'), pat = /^(local TOKEN\s*=\s*)""/m;
  if (!pat.test(src)) return send(res, 500, { error: '워커 파일에 토큰 자리가 없어요' });
  res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="vcw_worker.lua"', 'Cache-Control': 'no-store' });
  res.end(crlf(Buffer.from(src.replace(pat, (_, a) => a + JSON.stringify(LUA_TOKEN)), 'utf8')));
}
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

init();
loadStats(); db.cars.forEach((c) => { if (c.at15) stats.done(c.name, ms(c.at15)); }); saveStats();
setInterval(() => saveStats(), Number(process.env.VCW_STATS_MS) || 60000).unref();
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { saveStats(true); if (logBuf.size) flushLogs(); process.exit(0); });   // 다시 배포될 때 마지막 1분을 안 잃게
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
    if (url.pathname === '/api/agent' || url.pathname === '/api/agent/hub' || url.pathname === '/api/kit' || url.pathname === '/api/update' || url.pathname === '/api/worker') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
      return url.pathname === '/api/worker' ? serveWorker(req, res) : url.pathname === '/api/kit' ? serveKit(req, res, url) : url.pathname === '/api/update' ? serveUpdate(req, res, url) : url.pathname === '/api/agent' ? serveVcwAgent(req, res, url) : serveAgent(req, res);
    }
    const m = url.pathname.match(/^\/api\/([a-z]+)(?:\/([a-z]+|\d{4}-\d{2}-\d{2}))?$/);   // 날짜는 행동 기록 받기 (/api/logs/2026-12-17)
    if (m) return api(req, res, m[1], m[2]).catch((e) => fail(res, e));
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
    return serveStatic(req, res, url.pathname);
  } catch (e) { return fail(res, e); }
}).listen(PORT, () => console.log(`VCW on :${PORT}, data in ${DATA_DIR}`));
