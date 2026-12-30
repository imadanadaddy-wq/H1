// VCW (2026-12-30 새로 씀): 타워가 PC의 빈 자리에 Violet 계정을 넣고, 지금 아무도 안 쓰는 프록시를 붙여 켜고,
// (프록시는 계정에 묶지 않고 돌려 써요: 같은 때에 한 게임만 쓰면 돼요. 밴 의심이 되면 그 프록시만 격리)
// 캐릭터 3개가 21레벨이 된 뒤 마을에서 20분 가만히 있으면 그 계정을 완료로 표시하고 다음 계정을 넣어요.
// 켰는데 게임 안에 못 들어가는 일이 3번 이어지면 밴 의심으로 표시하고 그 프록시를 격리해요.
// 판단은 모두 여기서, 타워 루아(lua/vcw_tower.lua)는 본 것을 보내고 받은 일만 해요.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'vcw.json');   // 예전 VCW의 파일(stats.json · logs 등)은 건드리지 않아요
const PUBLIC_DIR = path.join(__dirname, 'public');
const API_TOKEN = process.env.API_TOKEN || '';
const LUA_TOKEN = process.env.LUA_TOKEN || process.env.HUB_LUA_TOKEN || '';
const OPEN_ACCESS = !!process.env.OPEN_ACCESS && process.env.OPEN_ACCESS !== '0';
const MAPS = require('./maps.json');   // 맵 번호 → 이름 · 마을인지
const TOWER_V = (fs.readFileSync(path.join(__dirname, 'lua', 'vcw_tower.lua'), 'utf8').match(/version\s*=\s*"([\d.]+)"/) || [])[1] || '?';

const SETTINGS = process.env.VCW_PROFILE || '형1';   // 게임을 켤 때 늘 붙이는 Violet 설정 프로필 이름
const MIN = 60 * 1000;
const RULE = {
  level: 21,              // 이 레벨이 된 캐릭터를 세요
  chars: 3,               // 몇 개가 되면
  afk: 20 * MIN,          // 그 뒤 마을에서 이만큼 가만히 있으면 완료
  trade: 72 * 60 * MIN,   // 첫 캐릭터가 15레벨이 된 때부터 이만큼 뒤 (화면에 보여 주기만 해요)
  tradeLevel: 15,
  tries: 3,               // 켰는데 게임 안에 못 들어간 일이 이만큼 이어지면 밴 의심
  loginWait: 5 * MIN,     // 켠 뒤 이만큼 지나도 게임 안이 아니면 한 번 실패로 보고 꺼요
  launchGap: 3 * MIN,     // 같은 계정을 다시 켜는 간격
  pcGap: 30 * 1000,       // 한 PC에서 게임을 켜는 간격
  again: MIN,             // 프록시 붙이기 · 끄기를 다시 보내는 간격
  live: MIN,              // 타워가 이 안에 연락했으면 살아 있음
};

let db = { pcs: [], accounts: {}, holds: {}, last: {}, events: [], logs: [] };   // holds: 격리한 프록시 ('ip:port' → { at, why, account }), last: 프록시를 마지막으로 붙인 때 (오래 쉰 것부터 돌려 써요)
let snap = null;                                             // 타워가 마지막으로 보낸 Violet 목록
const knocks = new Map();                                    // VCW에 없는 PC 번호로 연락한 타워
let dirty = false;
function load() { try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* 처음 */ } }
function flush() { if (!dirty) return; dirty = false; fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); }
const save = () => { dirty = true; };

class Bad extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const iso = (t) => new Date(t).toISOString(), ms = (s) => (s ? new Date(s).getTime() : 0);
const str = (v, n) => (v == null ? '' : String(v).slice(0, n));
const int = (v, lo, hi, d) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
const arr = (v) => (Array.isArray(v) ? v : []);
const pcOf = (no) => db.pcs.find((p) => p.no === no);
const pxKey = (x) => x.ip + ':' + x.port;
const label = (a) => (a.tag || a.name || '이름 없음') + ' (#' + a.id + ')';
// Violet 프로필 이름: 그 PC에 들어온 순번 (1-001). 완료는 앞에 OK, 밴 의심은 BAN. 자리에 앉은 적 없는 계정은 그대로 둬요
const wantName = (a) => (!a.tag ? null : a.state === 'done' ? 'OK ' + a.tag : a.state === 'ban' ? 'BAN ' + a.tag : a.tag);
function ev(kind, text, now) { db.events.unshift({ at: iso(now), kind, text }); if (db.events.length > 500) db.events.length = 500; save(); }

const towerLive = (p, now) => !!(p && p.tower_at && now - ms(p.tower_at) < RULE.live);
const doneChars = (a) => Object.values(a.chars || {}).filter((c) => c.max >= RULE.level).length;
const seated = (pc) => Object.values(db.accounts).filter((a) => a.pc === pc && a.state === 'run');

// 계정을 자리에서 내려요: 완료 · 밴 의심 · 되돌리기. 켜져 있으면 타워가 꺼요
function unseat(a, state, now) {
  a.state = state; a.was_pc = a.pc || a.was_pc || null; a.pc = null; a.stop = true; delete a.launch; delete a.afk; delete a.wait;
  if (state === 'done') a.done_at = iso(now);
  if (state === 'ban') a.ban_at = iso(now);
  save();
}
function hold(key, why, account, now) { if (key && !db.holds[key]) { db.holds[key] = { at: iso(now), why, account: account || null }; save(); } }

/* ---------- 타워 연락 ---------- */
function tick(b, now = Date.now()) {
  const pc = int(b && b.pc, 1, 9999, null); if (!pc) throw new Bad('PC 번호가 필요해요');
  const p = pcOf(pc);
  if (!p) {
    if (!knocks.has(pc)) ev('tower', 'PC ' + pc + ' 타워가 연락했는데 VCW에 그 PC가 없어요', now);
    knocks.set(pc, { at: now, v: str(b.v, 12) });
    return { ok: true, ops: [], note: 'VCW에 PC ' + pc + '번이 없어요 (화면에서 넣어 주세요)' };
  }
  knocks.delete(pc);
  if (p.tower_lost) { ev('tower', 'PC ' + pc + ' 타워 다시 연락', now); delete p.tower_lost; }
  p.tower_at = iso(now); p.tower_v = str(b.v, 12); save();
  for (const r of arr(b.results)) result(r, now);
  if (!b.listed) return { ok: true, ops: [], note: 'Violet 목록을 기다려요' };

  // Violet 목록: 타워 자기 프로필과 다른 게임의 프로필은 계정으로 안 봐요
  const me = arr(b.profiles).find((x) => x.current);
  const profiles = arr(b.profiles).filter((x) => Number.isInteger(x.id) && !x.current && (!me || !me.game || !x.game || x.game === me.game));
  const proxies = arr(b.proxies).filter((x) => Number.isInteger(x.id) && x.ip && x.port).map((x) => ({ id: x.id, ip: str(x.ip, 80), port: Number(x.port), managed: !!x.managed }));
  const pxById = new Map(proxies.map((x) => [x.id, x]));
  snap = { at: iso(now), pc, proxies };

  const seen = new Set();
  profiles.forEach((x, i) => {
    seen.add(String(x.id));
    const a = db.accounts[x.id] || (db.accounts[x.id] = { id: x.id, state: 'new', chars: {}, added_at: iso(now) });
    a.name = str(x.name, 80); if (!a.orig) a.orig = a.name; a.settings_id = x.settings_profile_id || 0; a.order = i; a.running = !!x.running; a.proxy_id = x.proxy_id || 0; delete a.gone;
    const px = pxById.get(a.proxy_id); a.proxy = px ? pxKey(px) : null;
    if (!a.running) { a.in_game = false; delete a.afk; }
  });
  for (const a of Object.values(db.accounts)) if (!seen.has(String(a.id))) {   // Violet에서 없어진 계정: 완료 · 밴 의심 기록만 남겨요
    if (a.state === 'done' || a.state === 'ban') { a.gone = true; a.running = false; delete a.stop; } else { if (a.state === 'run') ev('seat', label(a) + ' Violet에서 없어져서 PC ' + a.pc + ' 자리를 비워요', now); delete db.accounts[a.id]; }
  }
  const got = new Set();
  for (const s of arr(b.sessions)) { const a = db.accounts[s.profile_id]; if (a) { got.add(a.id); session(a, s, now); } }
  for (const a of Object.values(db.accounts)) if (a.running && !got.has(a.id) && a.in_game) { a.in_game = false; delete a.afk; }

  const ops = [];
  // 지금 쓰이는 프록시: 켜져 있는 프로필(타워 자기 것 포함)과 자리에 앉은 계정의 것. 그 밖의 프로필에 붙어 있는 것은 쉬는 프록시라 돌려 써요
  const target = (a) => (a.assign ? a.assign.proxy_id : a.proxy_id) || 0;
  const busy = (but) => { const out = new Set(); for (const x of arr(b.profiles)) if (x.running && x.proxy_id && x.id !== but) out.add(x.proxy_id); for (const a of Object.values(db.accounts)) if (a.state === 'run' && a.id !== but && target(a)) out.add(target(a)); return out; };
  const good = (a) => { const px = pxById.get(a.proxy_id); return !!a.proxy_id && !(px && db.holds[pxKey(px)]) && !busy(a.id).has(a.proxy_id); };
  const pick = (a) => { const taken = busy(a.id); return proxies.filter((x) => !x.managed && !db.holds[pxKey(x)] && !taken.has(x.id)).sort((x, y) => (db.last[pxKey(x)] || 0) - (db.last[pxKey(y)] || 0) || x.id - y.id)[0] || null; };

  // 빈 자리에 다음 계정: 꺼져 있는 대기 계정을 Violet 목록 순서대로. 쓸 프록시가 하나도 안 남았으면 넣지 않고 기다려요
  const want = int(p.seats, 0, 99, 0);
  const waiting = Object.values(db.accounts).filter((a) => a.state === 'new' && !a.gone && !a.stop && !a.running).sort((x, y) => x.order - y.order);
  delete p.wait;
  while (seated(pc).length < want && waiting.length) {
    const a = waiting[0];
    const px = good(a) ? null : pick(a);
    if (!good(a) && !px) { p.wait = '남은 프록시가 없어요'; break; }
    waiting.shift(); delete a.assign; if (px) a.assign = { proxy_id: px.id, at: 0 };   // 그 프록시를 맡아 둬요 (같은 연락에서 다음 자리가 또 고르지 않게)
 if (!a.tag) { p.seq = (p.seq || 0) + 1; a.tag = pc + '-' + String(p.seq).padStart(3, '0'); }
    a.state = 'run'; a.pc = pc; a.started_at = a.started_at || iso(now); delete a.launch;
    ev('seat', label(a) + ' → PC ' + pc + ' 자리에 넣었어요', now);
  }

  // 자리에 앉은 계정: 완료인지 보고, 꺼져 있으면 켜요
  let launched = false;
  for (const a of seated(pc).sort((x, y) => x.order - y.order)) {
    if (doneChars(a) >= RULE.chars && a.afk && now - a.afk.since >= RULE.afk) {
      unseat(a, 'done', now); ev('done', label(a) + ' ' + RULE.level + '레벨 ' + RULE.chars + '개 + 마을 대기 ' + Math.round(RULE.afk / MIN) + '분 → 완료 (PC ' + pc + ' 자리 비움)', now); continue;
    }
    const L = a.launch || (a.launch = { n: 0, at: 0 });
    if (a.in_game) { L.n = 0; L.in = true; if (a.proxy) db.last[a.proxy] = now; continue; }
    if (a.running) {   // 켜져 있는데 게임 안이 아님: 오래 그대로면 한 번 실패로 보고 꺼요
      if (L.at && now - L.at >= RULE.loginWait && !L.kill) { L.kill = true; ops.push({ op: 'terminate', key: 'stuck|' + a.id + '|' + L.at, profile_id: a.id, label: label(a) }); }
      continue;
    }
    delete L.kill;
    // 켜기 전에 맞춰요: 프록시(없거나 · 격리됐거나 · 지금 다른 게임이 쓰면 쉬는 것으로), 이름(순번), 설정 프로필
    const sid = (arr(b.settings).find((x) => x.name === SETTINGS) || {}).id, set = {};
    if (!sid) { a.wait = 'Violet에 설정 프로필 「' + SETTINGS + '」이 없어요'; continue; }
    if (!good(a)) {
      const px = (a.assign && a.assign.proxy_id && !busy(a.id).has(a.assign.proxy_id) && !db.holds[pxKey(pxById.get(a.assign.proxy_id) || {})] && pxById.get(a.assign.proxy_id)) || pick(a);
      if (!px) { delete a.assign; a.wait = '남은 프록시가 없어요'; continue; }
      set.proxy_id = px.id;
    }
    if (a.name !== a.tag) set.pname = a.tag;
    if (a.settings_id !== sid) set.settings_id = sid;
    if (Object.keys(set).length) {
      if (a.assign && now - a.assign.at < RULE.again) continue;
      a.assign = { proxy_id: set.proxy_id || 0, at: now }; a.wait = '프록시 · 이름 · 설정 프로필을 맞추는 중';
      if (set.proxy_id) db.last[pxKey(pxById.get(set.proxy_id))] = now;
      ops.push({ op: 'set', key: 'set|' + a.id + '|' + now, profile_id: a.id, ...set, label: label(a) });
      continue;
    }
    delete a.assign; delete a.wait; if (a.proxy) db.last[a.proxy] = now;
    if (L.at && now - L.at < RULE.launchGap) continue;
    if (L.n >= RULE.tries) { ban(a, '켜기 ' + L.n + '번 모두 게임 안에 못 들어감', now); continue; }
    if (launched || (p.launch_at && now - ms(p.launch_at) < RULE.pcGap)) continue;
    launched = true; p.launch_at = iso(now); L.n++; L.at = now; L.in = false;
    ops.push({ op: 'launch', key: 'launch|' + a.id + '|' + now, profile_id: a.id, label: label(a) });
  }

  // 자리에서 내린 계정이 아직 켜져 있으면 꺼요 (Violet 자동 다시 켜기를 먼저 끄고)
  for (const a of Object.values(db.accounts)) {
    if (!a.stop) continue;
    if (!a.running) { delete a.stop; delete a.stop_at; continue; }
    if (a.stop_at && now - a.stop_at < RULE.again) continue;
    a.stop_at = now;
    ops.push({ op: 'norelaunch', key: 'norelaunch|' + a.id + '|' + now, profile_id: a.id, label: label(a) }, { op: 'terminate', key: 'stop|' + a.id + '|' + now, profile_id: a.id, label: label(a) });
  }
  // 완료 · 밴 의심 계정의 이름표 (OK · BAN): Violet 목록에서 구분되게
  for (const a of Object.values(db.accounts)) {
    const w = wantName(a); if (!w || a.gone || a.state === 'run' || a.state === 'new' || a.name === w || (a.name_at && now - a.name_at < RULE.again)) continue;
    a.name_at = now; ops.push({ op: 'set', key: 'name|' + a.id + '|' + now, profile_id: a.id, pname: w, label: label(a) + ' 이름 ' + w });
  }
  save();
  return { ok: true, ops };
}

// 켜진 게임 하나: 캐릭터마다 가장 높았던 레벨, 첫 15레벨 시각, 마을에서 가만히 있기 시작한 때
function session(a, s, now) {
  a.seen_at = iso(now); a.in_game = !!s.in_game;
  if (!a.in_game) { delete a.afk; return; }
  const lv = int(s.level, 1, 300, null), map = int(s.map, 0, 999999999, null), name = str(s.char, 30);
  a.char = name || a.char || null; a.level = lv; a.map = map; a.map_name = map == null ? null : (MAPS[map] || {}).n || str(s.map_name, 60) || '맵 ' + map;
  if (name && lv) {
    const c = a.chars[name] || (a.chars[name] = { max: 0, at: iso(now) });
    if (lv > c.max) {
      if (c.max < RULE.level && lv >= RULE.level) { c.done_at = iso(now); ev('level', label(a) + ' ' + name + ' ' + RULE.level + '레벨 (' + (doneChars(a) + 1) + '/' + RULE.chars + ')', now); }
      c.max = lv;
      if (!a.first15_at && lv >= RULE.tradeLevel) { a.first15_at = iso(now); a.first15_char = name; ev('level', label(a) + ' 첫 캐릭터 ' + name + ' ' + RULE.tradeLevel + '레벨 (이때부터 72시간을 세요)', now); }
    }
  }
  const town = map != null && !!(MAPS[map] || {}).t;
  if (!town) delete a.afk; else if (!a.afk || a.afk.map !== map || a.afk.char !== name) a.afk = { map, char: name, since: now };
}

function ban(a, why, now) {
  const key = a.proxy, pc = a.pc;
  unseat(a, 'ban', now); a.ban_why = why;
  if (key) hold(key, '밴 의심: ' + label(a), a.id, now);
  ev('ban', label(a) + ' 밴 의심 (' + why + ')' + (key ? ', 프록시 ' + key + ' 격리' : '') + (pc ? ', PC ' + pc + ' 자리 비움' : ''), now);
}

function result(r, now) {
  const a = r && db.accounts[r.profile_id]; if (!a) return;
  if (r.op === 'launch' && !r.ok) { a.launch_err = str(r.error, 80); if (a.launch && a.launch.n > 0 && r.error !== 'busy') a.launch.n--; }   // 켜기 자체가 안 된 것은 밴으로 세지 않아요
  if (r.op === 'launch' && r.ok) delete a.launch_err;
  if (r.op === 'terminate' && r.ok && a.launch && a.launch.kill) ev('launch', label(a) + ' 켠 지 ' + Math.round(RULE.loginWait / MIN) + '분이 지나도 게임 안이 아니라 껐어요 (' + a.launch.n + '/' + RULE.tries + ')', now);
  if (r.op === 'set' && !r.ok) { a.wait = '프록시 · 이름 · 설정 맞추기 안 됨: ' + str(r.error, 80); }
  save();
}

/* ---------- 로그 받기 ---------- */
// 봇(비버 AIO 등)의 「로그 전송 · 보낼 곳」에 넣는 주소: /api/log/<열쇠>. 디스코드 웹훅과 같은 모양(content · embeds)이면 글만 뽑고, 아니면 온 그대로 남겨요.
// 주소에 머리글(Authorization)을 못 실으니 열쇠를 주소에 넣어요. 열쇠는 루아 토큰에서 만든 다른 값이라 주소가 새도 루아 토큰은 안 새요
const LOG_KEY = LUA_TOKEN ? crypto.createHmac('sha256', LUA_TOKEN).update('vcw-log').digest('hex').slice(0, 24) : '';
function logIn(body, now = Date.now()) {
  let text = String(body || '').trim(), j = null;
  const mp = text.match(/^--(\S+)\r?\n/);   // 파일을 붙여 보내는 모양(multipart): payload_json이 있으면 그것만, 없으면 칸마다 내용만
  if (mp) {
    const parts = text.split('--' + mp[1]).map((x) => { const i = x.search(/\r?\n\r?\n/); return i < 0 ? null : { head: x.slice(0, i), body: x.slice(i).trim() }; }).filter(Boolean);
    const pj = parts.find((x) => /name="payload_json"/.test(x.head)); text = pj ? pj.body : parts.map((x) => x.body).join('\n');
    const files = pj ? parts.filter((x) => x !== pj && /filename="[^"]*\.(txt|log|json|csv)"/i.test(x.head)).map((x) => x.body) : [];
    if (files.length) { logIn(files.join('\n'), now); }
  }
  try { j = JSON.parse(text); } catch { /* 글 그대로 */ }
  if (j && typeof j === 'object') {
    const out = [];
    if (typeof j.username === 'string' && j.username) out.push('[' + j.username + ']');
    if (typeof j.content === 'string' && j.content) out.push(j.content);
    for (const e of arr(j.embeds)) { if (e && e.title) out.push(String(e.title)); if (e && e.description) out.push(String(e.description)); for (const f of arr(e && e.fields)) out.push(String(f.name || '') + ': ' + String(f.value || '')); if (e && e.footer && e.footer.text) out.push(String(e.footer.text)); }
    if (out.length) text = out.join('\n');
  }
  if (!text) return false;
  db.logs.unshift({ at: iso(now), text: text.slice(0, 2000) }); if (db.logs.length > 1000) db.logs.length = 1000; save();
  return true;
}

/* ---------- 화면 ---------- */
function view(now = Date.now()) {
  const used = new Map();   // 프록시 번호 → 지금 그것을 쓰는 계정 (자리에 앉았거나 켜져 있는 것)
  for (const a of Object.values(db.accounts)) if ((a.state === 'run' || a.running) && a.proxy_id) used.set(a.proxy_id, [...(used.get(a.proxy_id) || []), a.id]);
  const accounts = Object.values(db.accounts).sort((x, y) => (x.order ?? 1e9) - (y.order ?? 1e9)).map((a) => ({
    id: a.id, name: a.name, tag: a.tag || null, orig: a.orig || null, state: a.state, pc: a.pc, was_pc: a.was_pc || null, gone: !!a.gone, running: !!a.running, in_game: !!a.in_game, proxy: a.proxy, proxy_id: a.proxy_id, wait: a.wait || null,
    char: a.char || null, level: a.level || null, map_name: a.map_name || null, seen_at: a.seen_at || null,
    chars: Object.entries(a.chars || {}).map(([name, c]) => ({ name, max: c.max, done_at: c.done_at || null })),
    done: doneChars(a), first15_at: a.first15_at || null, trade_at: a.first15_at ? iso(ms(a.first15_at) + RULE.trade) : null,
    afk_since: a.afk ? iso(a.afk.since) : null, tries: a.launch ? a.launch.n : 0, launch_err: a.launch_err || null,
    started_at: a.started_at || null, done_at: a.done_at || null, ban_at: a.ban_at || null, ban_why: a.ban_why || null,
  }));
  const proxies = ((snap && snap.proxies) || []).map((x) => { const key = pxKey(x), h = db.holds[key], ids = used.get(x.id) || []; return { id: x.id, key, managed: x.managed, hold: h || null, accounts: ids, state: h ? 'hold' : ids.length > 1 ? 'dup' : ids.length ? 'used' : x.managed ? 'managed' : 'free' }; });
  for (const [key, h] of Object.entries(db.holds)) if (!proxies.some((x) => x.key === key)) proxies.push({ id: null, key, managed: false, hold: h, accounts: [], state: 'hold' });
  return {
    now, rule: { level: RULE.level, chars: RULE.chars, afk_min: RULE.afk / MIN, trade_h: RULE.trade / 60 / MIN, tries: RULE.tries, settings: SETTINGS }, tower_v: TOWER_V,
    pcs: db.pcs.slice().sort((a, b) => a.no - b.no).map((p) => ({ no: p.no, seats: p.seats, memo: p.memo || '', tower_at: p.tower_at || null, tower_v: p.tower_v || null, live: towerLive(p, now), wait: p.wait || null })),
    knocks: [...knocks].filter(([, k]) => now - k.at < 2 * MIN).map(([pc, k]) => ({ pc, at: iso(k.at), v: k.v })),
    accounts, proxies, violet_at: snap ? snap.at : null, events: db.events.slice(0, 200), logs: db.logs.slice(0, 300), log_path: LOG_KEY ? '/api/log/' + LOG_KEY : null,
  };
}

const need = (id) => { const a = db.accounts[id]; if (!a) throw new Bad('그 계정이 없어요'); return a; };
const ACTIONS = {
  'pcs/save': (b, now) => {
    const no = int(b.no, 1, 9999, null); if (!no) throw new Bad('PC 번호는 1~9999');
    let p = pcOf(no); if (!p) { p = { no, seats: 4 }; db.pcs.push(p); ev('pc', 'PC ' + no + ' 넣음', now); }
    if (b.seats != null) { const s = int(b.seats, 0, 99, null); if (s == null) throw new Bad('자리 수는 0~99'); p.seats = s; }
    if (b.memo != null) p.memo = str(b.memo, 100);
    for (const a of seated(no).sort((x, y) => y.order - x.order).slice(0, Math.max(0, seated(no).length - p.seats))) { unseat(a, 'new', now); ev('seat', label(a) + ' 자리 수를 줄여서 대기로 (PC ' + no + ')', now); }
    save(); return { ok: true };
  },
  'pcs/delete': (b, now) => {
    const no = int(b.no, 1, 9999, null), i = db.pcs.findIndex((p) => p.no === no); if (i < 0) throw new Bad('그 PC가 없어요');
    for (const a of seated(no)) unseat(a, 'new', now);
    db.pcs.splice(i, 1); ev('pc', 'PC ' + no + ' 지움 (앉아 있던 계정은 대기로)', now); return { ok: true };
  },
  // 계정 상태를 손으로: new = 대기로 되돌리기 (밴 의심이었으면 그 프록시 격리도 풀어요), done = 완료, ban = 밴
  'accounts/state': (b, now) => {
    const a = need(b.id), to = ['new', 'done', 'ban'].includes(b.state) ? b.state : null; if (!to) throw new Bad('state는 new · done · ban');
    if (to === 'ban') { ban(a, '형이 표시', now); return { ok: true }; }
    if (to === 'new' && a.state === 'ban') for (const [k, h] of Object.entries(db.holds)) if (h.account === a.id) delete db.holds[k];
    const from = a.state; unseat(a, to, now); if (to === 'new') { delete a.done_at; delete a.ban_at; delete a.ban_why; }
    ev(to === 'done' ? 'done' : 'seat', label(a) + ' ' + (to === 'done' ? '완료로 표시 (형)' : '대기로 되돌림 (형, 전에는 ' + from + ')'), now); return { ok: true };
  },
  'proxies/hold': (b, now) => { const key = str(b.key, 100); if (!/^[^:\s]+:\d+$/.test(key)) throw new Bad('프록시는 주소:포트'); hold(key, '형이 격리', null, now); ev('ban', '프록시 ' + key + ' 격리 (형)', now); return { ok: true }; },
  'proxies/release': (b, now) => { const key = str(b.key, 100); if (!db.holds[key]) throw new Bad('격리된 프록시가 아니에요'); delete db.holds[key]; ev('seat', '프록시 ' + key + ' 격리 풂 (형)', now); return { ok: true }; },
};

/* ---------- HTTP ---------- */
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
function send(res, status, body, type) { const buf = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)); res.writeHead(status, { ...SECURITY, 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(buf); }
function same(got, want) { if (!want) return false; const a = Buffer.from(String(got)), b = Buffer.from(want); return a.length === b.length && crypto.timingSafeEqual(a, b); }
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
const authorized = (req) => OPEN_ACCESS || same(bearer(req), API_TOKEN);
const luaAuthorized = (req) => same(bearer(req), LUA_TOKEN) || same(bearer(req), API_TOKEN);   // 루아는 OPEN_ACCESS여도 늘 토큰
function readText(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 5e6) { reject(new Bad('요청이 너무 커요', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJson(req) { const t = await readText(req); try { return t ? JSON.parse(t) : {}; } catch { throw new Bad('JSON이 아니에요'); } }
// 타워 루아 받기: 서버 주소 · 루아 토큰 · PC 번호를 채워 줘요 (로그인한 사람만)
function towerLua(origin, pc) {
  let s = fs.readFileSync(path.join(__dirname, 'lua', 'vcw_tower.lua'), 'utf8'), n = 0;
  const put = (re, v) => { s = s.replace(re, (m, a, b) => { n++; return a + v + b; }); };
  put(/^(local SERVER\s*=\s*")[^"]*(")/m, origin); put(/^(local TOKEN\s*=\s*")[^"]*(")/m, LUA_TOKEN.replace(/[\\"\r\n]/g, '')); put(/^(local PC\s*=\s*)\d+()/m, String(pc));
  if (n !== 3) throw new Error('vcw_tower.lua의 CONFIG 칸을 못 찾았어요');
  return s.replace(/\r?\n/g, '\r\n');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost'), now = Date.now();
  if (url.pathname === '/health') return send(res, 200, { ok: true });
  if (url.pathname === '/api/lua/tower') {
    if (!luaAuthorized(req)) return send(res, 401, { error: '루아 토큰이 맞지 않아요' });
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
    return send(res, 200, tick(await readJson(req), now));
  }
  if (url.pathname.startsWith('/api/log/')) {   // 로그 받기: 주소의 열쇠가 맞으면 무엇이든 받아요 (디스코드 웹훅처럼 204)
    if (!LOG_KEY || !same(url.pathname.split('/')[3] || '', LOG_KEY)) return send(res, 401, { error: '주소가 맞지 않아요' });
    if (req.method !== 'POST') return send(res, 200, { ok: true, note: '여기로 POST하면 VCW가 로그를 받아요' });
    logIn(await readText(req), now); res.writeHead(204, SECURITY); return res.end();
  }
  if (url.pathname === '/api/logs/clear' && req.method === 'POST') { if (!authorized(req)) return send(res, 401, { error: '로그인이 필요해요' }); db.logs = []; save(); return send(res, 200, { ok: true }); }
  if (url.pathname.startsWith('/api/')) {
    if (!authorized(req)) return send(res, 401, { error: '로그인이 필요해요' });
    const what = url.pathname.slice(5);
    if (what === 'all' && req.method === 'GET') return send(res, 200, view(now));
    if (what === 'tower' && req.method === 'GET') {
      if (!LUA_TOKEN) return send(res, 503, { error: '서버에 루아 토큰(LUA_TOKEN)이 없어요' });
      const pc = int(url.searchParams.get('pc'), 1, 9999, null); if (!pc) return send(res, 400, { error: 'PC 번호가 필요해요' });
      const origin = (process.env.PUBLIC_URL || ((req.headers['x-forwarded-proto'] || 'http').split(',')[0] + '://' + req.headers.host)).replace(/["\\\s]/g, '');
      res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="vcw_tower_pc' + pc + '.lua"', 'Cache-Control': 'no-store' });
      return res.end(towerLua(origin, pc));
    }
    const fn = ACTIONS[what]; if (!fn) return send(res, 404, { error: 'unknown api' });
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
    return send(res, 200, fn(await readJson(req), now));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
  const file = path.join(PUBLIC_DIR, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'not found', 'text/plain');
  res.writeHead(200, { ...SECURITY, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(fs.readFileSync(file));
}

function lostCheck(now = Date.now()) { for (const p of db.pcs) if (p.tower_at && !p.tower_lost && now - ms(p.tower_at) > 2 * MIN) { p.tower_lost = true; ev('tower', 'PC ' + p.no + ' 타워 연락 끊김', now); } }

load();
if (require.main === module) {
  setInterval(flush, 2000); setInterval(lostCheck, 30000);
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { flush(); } finally { process.exit(0); } });
  http.createServer((req, res) => { handle(req, res).catch((e) => { if (!(e instanceof Bad)) console.error(e && e.stack || e); if (!res.headersSent) send(res, e instanceof Bad ? e.status : 500, { error: e instanceof Bad ? e.message : '서버 오류' }); else res.end(); }); })
    .listen(Number(process.env.PORT) || 3000, () => console.log('VCW listening on ' + (Number(process.env.PORT) || 3000) + (OPEN_ACCESS ? ' (OPEN_ACCESS)' : '')));
}
module.exports = { tick, view, ACTIONS, RULE, flush, lostCheck, logIn, reset: () => { db = { pcs: [], accounts: {}, holds: {}, last: {}, events: [], logs: [] }; snap = null; knocks.clear(); } };
