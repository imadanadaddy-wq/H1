// VCW 루아 3개를 가짜 게임(가짜 core)으로 돌려 보는 시험. 서버는 진짜 VCW server.js를 임시 데이터로 띄워요.
// 사용: npm run test:lua (fengari = 자바스크립트로 돌리는 Lua 5.3, Violet은 Luau라 둘 다 되는 문법만 써요)
const { lua, lauxlib, lualib, to_luastring } = require('fengari');
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const REPO = path.join(__dirname, '..');
const PORT = 3977, BASE = 'http://127.0.0.1:' + PORT, TOK = 'luatok';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++; };

const PRELUDE = `
__clock = 1000000
__terminated = false
core = {}
core.stage = { LOGIN = 1, FIELD = 2 }
core.get_system_time = function() return { epoch = __clock } end
core.log = function(m) __log("L " .. m) end
core.log_error = function(m) __log("E " .. m) end
core.log_warning = function(m) __log("W " .. m) end
core.terminate = function() __terminated = true; __log("TERMINATE"); error("__terminated__") end
__cbs = {}
core.http = { post = function(url, body, ctype, headers, cb) local id = __http_post(url, body, headers and headers["Authorization"] or "", ctype or ""); __cbs[id] = cb end }
function __deliver(id, status, body) local cb = __cbs[id]; __cbs[id] = nil; cb({ status = status, body = body, headers = {} }) end
G = { profiles = { { id = 900, name = "tower", running = true, settings_profile_id = 3 } }, proxies = {}, next_id = 100, next_px = 50, req = 0, queue = {}, launched = {}, levels = {}, use = {}, player = { level = 1, meso = 1234, name = "Me" } }
local function find(id) for _, p in ipairs(G.profiles) do if p.id == id then return p end end end
local function req(fn) G.req = G.req + 1; G.queue[#G.queue + 1] = { id = G.req, fn = fn }; return G.req end
core.game_profiles = {}
function core.game_profiles.list() local out = {}; for i, p in ipairs(G.profiles) do out[i] = { id = p.id, name = p.name, running = p.running, proxy_id = p.proxy_id, settings_profile_id = p.settings_profile_id, is_current = (p.id == 900), game = "classic", auto_relaunch = p.auto_relaunch == true } end; return out end
function core.game_profiles.proxies() local out = {}; for i, x in ipairs(G.proxies) do out[i] = { id = x.id, ip = x.ip, port = x.port, auth = x.auth, managed = x.managed or false } end; return out end
function core.game_profiles.get_current() return G.current end
function core.game_profiles.create(o)
  assert(type(o.email) == "string" and o.email ~= "" and type(o.password) == "string" and o.password ~= "", "create needs email/password")
  return req(function() G.next_id = G.next_id + 1; G.profiles[#G.profiles + 1] = { id = G.next_id, name = o.name, running = false, proxy_id = (o.proxy_id ~= 0) and o.proxy_id or nil, settings_profile_id = o.settings_profile_id, email = o.email }; return { ok = true, profile_id = G.next_id } end)
end
function core.game_profiles.create_proxy(o)
  assert(o.type == "socks5" and o.ip and o.port, "bad proxy")
  return req(function() G.next_px = G.next_px + 1; G.proxies[#G.proxies + 1] = { id = G.next_px, ip = o.ip, port = o.port, auth = o.username ~= nil, user = o.username }; return { ok = true, proxy_id = G.next_px } end)
end
function core.game_profiles.update(id, ch) return req(function() local p = find(id); if not p then return { ok = false, error = "not_found" } end; for k, v in pairs(ch) do p[k] = v end; return { ok = true, profile_id = id } end) end
function core.game_profiles.launch(id, opt) return req(function() local p = find(id); if not p then return { ok = false, error = "not_found" } end; if p.running then return { ok = false, error = "busy" } end; p.running = true; G.launched[#G.launched + 1] = { id = id, settings = opt and opt.settings_profile_id }; return { ok = true } end) end
function core.game_profiles.terminate(id) return req(function() local p = find(id); if not p or not p.running then return { ok = false, error = "not_running" } end; p.running = false; return { ok = true } end) end
function core.game_profiles.get(id) local p = find(id); if p then return { id = p.id, name = p.name, running = p.running, is_current = p.id == 900 } end end
function core.game_profiles.delete(id) return req(function() for i, p in ipairs(G.profiles) do if p.id == id then if p.running then return { ok = false, error = "running" } end; table.remove(G.profiles, i); return { ok = true } end end; return { ok = false, error = "not_found" } end) end
function __flush() local q = G.queue; G.queue = {}; for _, r in ipairs(q) do local res = r.fn(); if on_game_profile_result then on_game_profile_result(r.id, res) end end end
__pfs = { "VCW 육성", "VCW 체크", "VCW 타워", "15-1", "15-2", "15-3", "15-4", "15-5", "15-6", "15-7", "15-8" }
G_pf = { id = 1, name = "VCW 육성" }; G_switch = {}; G_saved = {}; G_store = {}; G_cc = {}; G_ch = 5; G_map = 100000000; G_players = {}; G_party = {}; G_invited = {}
core.profiles = { list = function() local out = {}; for i, n in ipairs(__pfs) do out[i] = { id = i, name = n, active = (n == G_pf.name) } end; return out end,
  get_active = function() return G_pf end,
  save_as = function(n) G_saved[#G_saved + 1] = n; if G_save_block then return false end; __pfs[#__pfs + 1] = n; return true end,
  switch = function(n) for i, x in ipairs(__pfs) do if x == n then G_pf = { id = i, name = n }; G_switch[#G_switch + 1] = n; return true end end; return false end }
core.change_channel = function(ch) G_cc[#G_cc + 1] = ch; if G_cc_block then return false end; G_ch = ch; return true end
-- 설정 (형 15-7 JSON: settings.lua.classic_farm.*): 디유가 켜져 있을 때만 값이 있어요 (G_dieu_off = 꺼짐). G_set_log = set_setting 부른 경로
G_set = { ["lua.classic_farm.channel_hop_crowded"] = true, ["lua.classic_farm.channel_spread_own"] = true, ["lua.classic_farm.party_spread"] = true, ["lua.classic_farm.own_party"] = true, ["lua.classic_farm.auto_quest"] = true, ["lua.classic_farm.quest_stops"] = true, ["lua.classic_farm.event_quests"] = true, ["lua.classic_farm.guide_quests"] = true, ["lua.classic_farm.quests_after_island"] = true, ["autos.evasion.type"] = 0, ["autos.evasion.evade_gm"] = true, ["lua.classic_farm.farm_custom_route"] = "1-9: 10000, 20000" }; G_set_log = {}
core.get_setting = function(p) if G_dieu_off and string.find(p, "classic_farm", 1, true) then return nil end; return G_set[p] end
core.set_setting = function(p, v) G_set_log[#G_set_log + 1] = p; if G_set[p] == nil or (G_dieu_off and string.find(p, "classic_farm", 1, true)) then return false end; assert(type(G_set[p]) == type(v), "type mismatch"); G_set[p] = v; return true end
core.settings = { storage = { get = function(k) return G_store[k] end, set = function(k, v) assert(type(k) == "string" and v ~= nil); G_store[k] = v; return true end, delete = function(k) G_store[k] = nil; return true end } }
core.party = { is_party_leader = function() return G_party[1] ~= nil and G_party[1].name == G.player.name end, promote = function(n) G_promoted = n; return true end, kick = function(n) G_kicked = n; return true end,
  is_in_party = function() return #G_party > 0 end, get_members = function() return G_party end,
  is_member = function(n) for _, m in ipairs(G_party) do if string.lower(m.name) == string.lower(n) then return true end end; return false end,
  invite = function(n) G_invited[#G_invited + 1] = n; return true end, leave = function() G_party = {}; G_left = true; return true end }
core.get_active_sessions = function() local out = {}; for _, p in ipairs(G.profiles) do if p.running and p.id ~= 900 then out[#out + 1] = { profile_id = p.id, in_game = true, level = G.levels[p.id] or 1, map_id = 10000, channel_id = 3, character_name = "c" .. p.id } end end; return out end
core.object_manager = {
  get_local_player = function() local P = G.player; return { is_valid = function() return true end, get_level = function() return P.level end, get_meso = function() return P.meso end, get_name = function() return P.name end,
    get_exp = function() return 500 end, get_exp_percent = function() return 12.5 end, get_health = function() return P.hp or 80 end, get_max_health = function() return 100 end, get_mana = function() return 30 end, get_max_mana = function() return 60 end,
    get_session_stats = function() return { meso_gained = 777, exp_gained = 999 } end, get_job = function() return P.job or 0 end } end,
  get_current_map = function() return { is_valid = function() return true end, get_id = function() return G_map end, is_town = function() return G_town == true end, get_players = function() return G_players end } end }
core.get_channel_id = function() return G_ch end
core.inventory = {
  get_use_items = function() return G.use end,
  change_slot_position = function(tab, pos, new, cnt) G.dropped = { tab, pos, new, cnt }; __log("DROP " .. tab .. " " .. pos .. " " .. new .. " " .. tostring(cnt)); if G.drop_ok then for _, it in ipairs(G.use) do if it.position == pos then it.count = it.count - (cnt or 1) end end end end }
function __bluebox(text) return on_dialog({ kind = "bluebox", type = 0, text = text }) end
`;

function luaState(file, edits, logs, respond) {   // respond(req) → { status, body }: 서버 대신 답하기
  const L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
  const http = [];
  const reg = (name, fn) => { lua.lua_pushjsfunction(L, fn); lua.lua_setglobal(L, to_luastring(name)); };
  reg('__log', (L) => { logs.push(lua.lua_tojsstring(L, 1)); return 0; });
  reg('__http_post', (L) => { http.push({ id: http.nextId = (http.nextId || 0) + 1, url: lua.lua_tojsstring(L, 1), body: lua.lua_tojsstring(L, 2), auth: lua.lua_tojsstring(L, 3) }); lua.lua_pushinteger(L, http.nextId); return 1; });
  const run = (code, name) => { if (lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring(name)) !== 0 || lua.lua_pcall(L, 0, 0, 0) !== 0) throw new Error(name + ': ' + lua.lua_tojsstring(L, -1)); };
  run(PRELUDE, 'prelude');
  let src = fs.readFileSync(file, 'utf8');
  for (const [a, b] of edits) { if (!src.includes(a)) throw new Error('edit not found: ' + a); src = src.replace(a, b); }
  run(src, path.basename(file));
  const call = (fn, args = [], nres = 0) => {
    lua.lua_getglobal(L, to_luastring(fn));
    args.forEach((a) => (typeof a === 'number' ? lua.lua_pushnumber(L, a) : lua.lua_pushstring(L, to_luastring(String(a)))));
    if (lua.lua_pcall(L, args.length, nres, 0) !== 0) { const e = lua.lua_tojsstring(L, -1); lua.lua_pop(L, 1); if (/__terminated__/.test(e)) return 'TERMINATED'; throw new Error(fn + ': ' + e); }
    if (nres) { const v = lua.lua_isnumber(L, -1) ? lua.lua_tonumber(L, -1) : lua.lua_tojsstring(L, -1); lua.lua_pop(L, nres); return v; }
    return null;
  };
  const doLua = (code) => run(code, 'harness');
  const get = (expr) => { run('__out = ' + expr, 'get'); lua.lua_getglobal(L, to_luastring('__out')); const v = lua.lua_isnumber(L, -1) ? lua.lua_tonumber(L, -1) : lua.lua_isboolean(L, -1) ? lua.lua_toboolean(L, -1) : lua.lua_tojsstring(L, -1); lua.lua_pop(L, 1); return v; };
  const sent = [];
  const pump = async () => {
    while (http.length) {
      const r = http.shift(); sent.push(r);
      if (respond) { const x = respond(r); call('__deliver', [r.id, x.status || 200, x.body]); continue; }
      const res = await fetch(r.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: r.auth }, body: r.body });
      call('__deliver', [r.id, res.status, await res.text()]);
    }
    call('__flush');
  };
  const tick = async (stage = 2, ms = 1000) => { doLua('__clock = __clock + ' + ms); const t = call('on_tick', [stage]); await pump(); return t; };
  return { call, doLua, get, tick, pump, sent };
}

const cfg = (pc) => [['local TOKEN    = ""', 'local TOKEN    = "' + TOK + '"'], ['"https://vcw.up.railway.app"', '"' + BASE + '"'], ...(pc ? [['local PC       = 0', 'local PC       = ' + pc]] : [])];
const cfgW = () => [['local TOKEN    = ""', 'local TOKEN    = "' + TOK + '"'], ['"https://vcw.up.railway.app"', '"' + BASE + '"']];
const cfgC = () => [['local TOKEN     = ""', 'local TOKEN     = "' + TOK + '"'], ['"https://vcw.up.railway.app"', '"' + BASE + '"']];

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-lua-'));
  const srv = spawn(process.execPath, [path.join(REPO, 'server.js')], { env: { ...process.env, PORT, DATA_DIR: data, OPEN_ACCESS: '1', LUA_TOKEN: TOK, VCW_HUNT_MIN_MS: '100', VCW_LOG_FLUSH_MS: '100' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE + '/health')).ok) break; } catch { } await sleep(100); }
    const api = async (p, b) => { const r = await fetch(BASE + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return r.json(); };
    const all = async () => (await fetch(BASE + '/api/all')).json();
    await api('pcs/upsert', { rows: [{ no: 1 }] });
    await api('cars/upsert', { rows: ['c1:p1', 'c2:p2', 'c3:p3', 'c4:p4', 'c5:p5'].map((line) => ({ line })) });
    await api('components/upsert', { rows: [{ line: '10.1.1.1:9000:u:pw' }] });
    await api('tracks/build', { pc: 1, count: 1 });

    console.log('--- 타워');
    const tlogs = [], T = luaState(path.join(REPO, 'lua/vcw_tower.lua'), cfg(1), tlogs);
    for (let i = 0; i < 40; i++) await T.tick(2, 1000);
    let v = await all();
    ok(T.get('#G.profiles') === 6, '게임 프로필 5개를 만들었어요 (CAR마다, 타워 포함 6)');
    ok(T.get('#G.proxies') === 1 && T.get('G.proxies[1].auth') === true && T.get('G.proxies[1].user') === 'u', '프록시는 socks5 하나, 아이디 · 비번 붙음');
    const pi = (email) => [2, 3, 4, 5, 6].find((i) => T.get('G.profiles[' + i + '].email') === email);
    const nameOf = (email) => T.get('tostring(G.profiles[' + pi(email) + '].name)');
    ok(['c1', 'c2', 'c3', 'c4'].map(nameOf).join(',') === '1-1-A,1-1-B,1-1-C,1-1-D', '프로필 이름 = 자리 코드 (1-1-A ~ D)');
    ok(nameOf('c5') === 'nil', 'TRACK에 안 들어간 c5는 이름 없이 (Violet이 가린 이메일로 보여 줌)');
    ok(T.get('G.profiles[2].proxy_id') === 51 && T.get('G.profiles[2].settings_profile_id') === 1, '프록시 · 육성 설정 프로필이 붙음');

    ok(T.get('#G.launched') === 1, '차례인 CAR 하나만 켬');
    const runnerId = T.get('G.launched[1].id');
    const runner = v.cars.find((c) => c.violet_id === runnerId);
    ok(runner && runner.launch && runner.launch.ok === true, 'VCW에 켜기 결과 ok가 남음 (' + (runner && runner.name) + ')');
    ok(v.cars.filter((c) => c.violet_id).length === 5, 'VCW CAR 5개에 프로필 id가 붙음');
    const c5i = pi('c5');
    ok(T.get('G.profiles[' + c5i + '].proxy_id == nil'), '자리 없는 c5는 프록시 없이');
    ok(!tlogs.some((l) => /p[1-5]\b|c[1-5]@|pw/.test(l)), '타워 로그에 비번이 안 나옴');
    ok(!tlogs.some((l) => l.startsWith('E ')), '타워 오류 없음: ' + (tlogs.filter((l) => l.startsWith('E ')).join(' | ') || '-'));
    ok(T.sent.every((r) => r.auth === 'Bearer ' + TOK), '타워는 루아 토큰으로 보냄');

    console.log('--- 워커');
    const wlogs = [], W = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), wlogs);
    W.doLua('G.current = { id = ' + runnerId + ', name = "1-1-x" }; G.player.level = 7; G.player.meso = 4321');
    for (let i = 0; i < 20; i++) await W.tick(2, 1000);
    v = await all();
    let rc = v.cars.find((c) => c.name === runner.name);
    ok(rc.level === 7 && rc.meso === 4321 && rc.map === 100000000 && rc.ch === 5 && rc.char === 'Me', '워커 보고가 VCW에 들어감 (레벨 7, 메소, 맵, 채널)');
    ok(!W.get('__terminated'), '차례인 동안은 안 꺼요');
    // 0.2.1 행동 기록: 15초 보고에 줄을 붙여요 (요청 수는 그대로)
    const bodies = () => W.sent.filter((r) => /lua\/worker/.test(r.url)).map((r) => JSON.parse(r.body));
    const nReq = bodies().length;
    ok(bodies().some((b) => (b.log || []).some((x) => x.k === 'map' && x.m === 100000000)) && bodies().some((b) => (b.log || []).some((x) => x.k === 's' && x.lv === 7 && x.ep === 12.5 && x.hp === 80 && x.mp === 50 && x.mg === 777)), '행동 기록: 맵 · 1분 기록 (레벨 · 경험치 · HP/MP · 번 메소)');
    W.doLua('on_level_up(8); on_dialog({ kind = "npc", type = 0, text = "Go to Perion", npc_id = 9 }); on_dialog({ kind = "bluebox", type = 1000, text = "Bob has invited you to a party" }); G.player.hp = 30; on_damage_taken(70)');
    for (let i = 0; i < 16; i++) await W.tick(2, 1000);
    const lines = bodies().slice(nReq).flatMap((b) => b.log || []);
    ok(lines.some((x) => x.k === 'lv' && x.lv === 8) && lines.some((x) => x.k === 'npc' && x.npc === 9 && x.x === 'Go to Perion') && lines.some((x) => x.k === 'hit' && x.hp === 30), '레벨 업 · NPC 대화 · 큰 피해');
    ok(lines.some((x) => x.k === 'box' && /초대/.test(x.x)) && !JSON.stringify(lines).includes('Bob'), '초대 알림창엔 다른 사람 이름을 안 적어요');
    ok(bodies().length - nReq <= 2, '요청 수는 그대로 (15초마다 한 번)');
    W.doLua('G.player.hp = nil');
    W.doLua('G.player.level = 15');
    let term = false;
    for (let i = 0; i < 60 && !term; i++) { await W.tick(2, 1000); term = W.get('__terminated') === true; }
    v = await all();
    rc = v.cars.find((c) => c.name === runner.name);
    ok(rc.state === 'WAIT', 'NEW가 15를 찍어 WAIT');
    ok(term, '멈추라는 답 두 번 뒤 게임을 끔 (core.terminate)');
    ok(v.tracks[0].cars.includes('c5'), '그 자리는 c5가 이어받음');

    console.log('--- 타워 (15 뒤)');
    for (let i = 0; i < 30; i++) await T.tick(2, 1000);
    v = await all();
    ok(T.get('#G.profiles') === 6, '새로 만들지 않음 (c5는 이미 있음)');
    ok(T.get('G.profiles[' + c5i + '].proxy_id') === 51, 'c5가 자리를 이어받자 TRACK 프록시를 붙임');
    const c5 = v.cars.find((c) => c.name === 'c5');
    ok(c5.violet_id != null, 'c5에 프로필 id');
    ok(nameOf('c5') === '1-1-E', 'c5 이름 = 1-1-E (그 TRACK에 다섯 번째로 들어옴)');
    // Violet에서 이름이 바뀌어도 서버가 기억한 이름으로 되돌림 (자리를 떠난 CAR는 rename)
    const ri = [2, 3, 4, 5, 6].find((i) => T.get('G.profiles[' + i + '].id') === runnerId);
    const want = T.get('G.profiles[' + ri + '].name');
    T.doLua('G.profiles[' + ri + '].name = "oops"; G.profiles[' + ri + '].running = false');
    for (let i = 0; i < 20; i++) await T.tick(2, 1000);
    ok(T.get('G.profiles[' + ri + '].name') === want, 'rename: ' + want + '로 되돌림');
    // Violet 자동 다시 켜기가 켜져 있으면 타워 0.3.1이 그것만 꺼요 (켜져 있어도)
    T.doLua('G.profiles[' + ri + '].auto_relaunch = true; G.profiles[' + ri + '].running = true');
    for (let i = 0; i < 20; i++) await T.tick(2, 1000);
    ok(T.get('G.profiles[' + ri + '].auto_relaunch') === false, 'norelaunch: 자동 다시 켜기 끔');
    ok(T.get('G.profiles[' + ri + '].name') === want, 'norelaunch: 이름 · 프록시는 그대로');
    T.doLua('G.profiles[' + ri + '].running = false');
    for (let i = 0; i < 10; i++) await T.tick(2, 1000);

    // 타워 0.4.0 지우기: 번호와 이름이 둘 다 맞고 꺼져 있을 때만, 이미 없으면 된 것
    let give = null; const TD = luaState(path.join(REPO, 'lua/vcw_tower.lua'), cfg(1), [], () => { const ops = give ? [give] : []; give = null; return { body: JSON.stringify({ ok: true, ops }) }; });
    TD.doLua('G.profiles[#G.profiles + 1] = { id = 990, name = "9-9-A", running = false }; G.profiles[#G.profiles + 1] = { id = 991, name = "9-9-B", running = true }');
    const left = () => TD.get('#G.profiles'), cnt = left();
    const del = async (id, pname) => { const n = TD.sent.length; give = { op: 'delete', key: 'del-' + n, car: 'x', label: 'x', profile_id: id, pname }; for (let i = 0; i < 25; i++) await TD.tick(2, 1000); return TD.sent.slice(n).flatMap((r) => JSON.parse(r.body).results || []).find((r) => r.op === 'delete') || {}; };
    let dr = await del(990, '9-9-B'); ok(dr.ok === false && left() === cnt, 'delete: 이름이 다르면 안 지움 (' + dr.error + ')');
    dr = await del(991, '9-9-B'); ok(dr.ok === false && left() === cnt, 'delete: 켜져 있으면 안 지움');
    dr = await del(900, TD.get('G.profiles[1].name')); ok(dr.ok === false && left() === cnt, 'delete: 타워 자기 프로필은 안 지움');
    dr = await del(990, '9-9-A'); ok(dr.ok === true && left() === cnt - 1 && TD.get('G.profiles[#G.profiles].id') === 991, 'delete: 그 프로필만 지움');
    dr = await del(990, '9-9-A'); ok(dr.ok === true && left() === cnt - 1, 'delete: 이미 없으면 된 것');

    console.log('--- 체크 (HOLD)');
    const clogs = [], C = luaState(path.join(REPO, 'lua/vcw_check.lua'), cfgC(), clogs);
    C.doLua('G.current = { id = ' + runnerId + ' }; G.use = { { id = 2010000, position = 3, count = 2, name = "Lemon" } }');
    for (let i = 0; i < 7; i++) await C.tick(2, 1000);
    ok(C.get('G.dropped and table.concat(G.dropped, ",") or ""') === '2,3,0,1', '레몬 하나를 버림: change_slot_position(2, 3, 0, 1)');
    ok(C.call('__bluebox', ['The trade restriction period for your account has been extended. Time remaining: 167:48:04'], 1) === 6, '파란 창에 OK (6)');
    await C.tick(2, 1000);
    v = await all();
    rc = v.cars.find((c) => c.name === runner.name);
    ok(rc.state === 'HOLD' && rc.hold_until && rc.check.result === 'HOLD', 'VCW: HOLD + 남은 시간 (' + rc.hold_until + ')');
    let ct = false; for (let i = 0; i < 6 && !ct; i++) ct = (await C.tick(2, 1000)) === 'TERMINATED';
    ok(ct, '결과를 보낸 뒤 게임을 끔');

    console.log('--- 체크 (RUN, NO_LEMON)');
    const C2 = luaState(path.join(REPO, 'lua/vcw_check.lua'), cfgC(), []);
    C2.doLua('G.current = { id = ' + runnerId + ' }; G.drop_ok = true; G.use = { { id = 2010000, position = 5, count = 1, name = "Lemon" } }');
    for (let i = 0; i < 9; i++) await C2.tick(2, 1000);
    v = await all();
    ok(v.cars.find((c) => c.name === runner.name).state === 'RUN', '버려지고 파란 창이 없으면 RUN');
    const C3 = luaState(path.join(REPO, 'lua/vcw_check.lua'), cfgC(), []);
    C3.doLua('G.current = { id = ' + runnerId + ' }; G.use = {}');
    for (let i = 0; i < 8; i++) await C3.tick(2, 1000);
    v = await all();
    ok(v.cars.find((c) => c.name === runner.name).check.result === 'NO_LEMON', '레몬이 없으면 NO_LEMON (사러 가기는 [미처리])');

    console.log('--- 체크 (로그인 화면 파란 창)');
    const c3c = v.cars.find((c) => c.name === 'c3');
    const C4 = luaState(path.join(REPO, 'lua/vcw_check.lua'), cfgC(), []);
    C4.doLua('G.current = { id = ' + c3c.violet_id + ' }; G.use = {}');
    await C4.tick(1, 1000);
    ok(C4.call('__bluebox', ['ZZTEST check notice'], 1) === null, '로그인 파란 창은 누르지 않아요');
    let c4t = false; for (let i = 0; i < 10 && !c4t; i++) c4t = (await C4.tick(1, 1000)) === 'TERMINATED';
    v = await all();
    const a3 = v.cars.find((c) => c.name === 'c3');
    ok(a3.check && a3.check.result === 'BOX' && a3.attention && /ZZTEST/.test(a3.attention.why), '체크: BOX → 확인 필요');
    ok(c4t, '보낸 뒤 게임을 끔');

    console.log('--- 워커 (로그인 화면 파란 창)');
    const c4 = v.cars.find((c) => c.name === 'c4');
    const W2logs = [], W2 = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), W2logs);
    W2.doLua('G.current = { id = ' + c4.violet_id + ', name = "1-1-D" }');
    await W2.tick(1, 1000);   // 로그인 화면
    ok(W2.call('__bluebox', ['ZZTEST notice: account locked'], 1) === null, '파란 창은 누르지 않아요 (nil)');
    let t2 = false; for (let i = 0; i < 40 && !t2; i++) { await W2.tick(1, 1000); t2 = W2.get('__terminated') === true; }
    v = await all();
    const a4 = v.cars.find((c) => c.name === 'c4');
    ok(a4.attention && /ZZTEST/.test(a4.attention.why) && v.boxes[0].text.includes('ZZTEST'), 'VCW: 확인 필요 + 파란 창 문구 기록');
    ok(t2, '서버가 멈추라고 해서 게임을 끔 (로그인 되풀이 안 함)');
    ok(!W2logs.some((l) => l.startsWith('E ')), '워커 오류 없음');

    console.log('--- 워커 사냥터 (0.6.0)');
    await api('worker/nostop', { on: true });   // 차례와 상관없이 (끄기 멈춤)
    const tr1 = v.tracks[0], hcar = tr1.cars.find((n) => n && n !== 'c5'); await api('hunt/set', { on: true });
    const c2v = v.cars.find((c) => c.name === hcar).violet_id;
    const hlogs = [], H = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), hlogs);
    H.doLua('G.current = { id = ' + c2v + ', name = "1-1-B" }; G.player.level = 12; G.player.name = "Spear1"; G.profiles[#G.profiles + 1] = { id = ' + c2v + ', running = true }');   // 이 게임도 우리 봇 (세션 이름 c + id)
    for (let i = 0; i < 3; i++) await H.tick(2, 15000);
    const RT = 'G_set["lua.classic_farm.farm_custom_route"]', OLD = H.get(RT);
    ok(H.get(RT) === '1-9: 10000, 20000', '전직 전(직업 0)에는 디유 경로를 안 건드려요');
    const hb = () => H.sent.filter((r) => /lua\/worker/.test(r.url)).map((r) => JSON.parse(r.body));
    ok(!JSON.stringify(hb()).includes('20000'), '디유 원래 경로 글은 서버에 안 보내요');
    // 0.6.0: 서버가 "육성 1-1"을 만들게 하고, 타워가 1-1의 CAR에 붙여요
    for (let i = 0; i < 3; i++) await T.tick(2, 1000);   // 타워 목록이 최근 것이어야 만들어요
    await H.tick(2, 15000); await H.tick(2, 15000);
    ok([W, H].map((x) => x.get('table.concat(G_saved, ",")')).join('|') === '육성 1-1|', 'VCW 육성으로 켜진 1-1의 첫 봇이 "육성 1-1"을 한 번만 만들어요 (같은 TRACK의 다음 봇은 또 안 만듦)');
    ok(H.get(RT) === '1-9: 10000, 20000', '같이 쓰는 VCW 육성의 경로는 안 건드려요');
    T.doLua('__pfs[#__pfs + 1] = "육성 1-1"');
    for (let i = 0; i < 20; i++) await T.tick(2, 1000);
    const sidOwn = T.get('#__pfs'), hi = [2, 3, 4, 5, 6].find((i) => T.get('G.profiles[' + i + '].id') === c2v);
    ok(T.get('G.profiles[' + hi + '].settings_profile_id') === sidOwn, '타워가 1-1 CAR의 설정 프로필을 "육성 1-1"로 바꿔요');
    H.doLua('G.player.job = 130');
    for (let i = 0; i < 2; i++) await H.tick(2, 15000);
    ok(H.get(RT) === '1-9: 10000, 20000' && H.get('#G_cc') === 0, '전직해도 VCW 육성으로 켜져 있으면 아무것도 안 해요');
    H.doLua('G_pf = { id = 99, name = "육성 1-1" }');   // 다음에 자기 프로필로 켜짐
    for (let i = 0; i < 3; i++) await H.tick(2, 15000);
    ok(H.get(RT) === '10-17: 10001021' && H.get('#G_cc') === 0, '전직 뒤 12레벨: 디유 경로 칸만 15-1로 (디유가 걸어감), 지금 채널은 모르는 곳이라 그대로 (CC 안 함)');
    ok(H.get('#G_switch') === 0, '설정 프로필은 안 바꿔요 (디유가 다시 켜지지 않음)');
    H.doLua('G_map = 10001021; G_players = { { name = "Str1" }, { name = "Str2" }, { name = "c' + c2v + '" } }');
    await H.tick(2, 15000);
    const last = hb().at(-1);
    ok(last.pl === 3 && last.sx === 2 && last.job === 130 && last.rt === 10001021, '맵의 다른 사람 3명 중 우리 봇이 아닌 2명 (이름은 안 보냄)');
    ok(!JSON.stringify(hb()).includes('Str1'), '다른 사람 이름은 서버에 안 가요');
    ok(H.get('#G_cc') === 0, '넘쳐도 2분(시험에선 0.2초)은 기다려요');
    await sleep(350);
    for (let i = 0; i < 8 && !(H.get('#G_cc') >= 1); i++) {
      await H.tick(2, 15000);
      if (H.get('#G_cc') >= 1) H.doLua('G_players = {}');   // 새 채널에는 아무도 없음
    }
    ok(H.get('#G_cc') === 1 && H.get('G_cc[1]') !== 5 && H.get('G_ch') === H.get('G_cc[1]'), 'CC 한 번 (서버가 정한 빈 채널 ' + H.get('G_cc[1]') + ')');
    ok(H.get('#G_switch') === 0 && H.get(RT) === '10-17: 10001021', 'CC해도 프로필 · 경로는 그대로 (디유 켜진 채로)');
    v = await all();
    ok(v.events.some((e) => /넘침 4\/2 → CC 1\/2/.test(e.text)), '최근 일: 넘침 → CC 1/2');
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); let recs = [];
    for (let i = 0; i < 40 && !recs.some((x) => x.k === 'cc'); i++) { await sleep(50); recs = (await (await fetch(BASE + '/api/logs/' + day)).text()).split('\n').filter(Boolean).map((l) => JSON.parse(l)); }   // 파일에 붙을 때까지
    ok(recs.some((x) => x.k === 'cc' && x.ok === true && x.ch > 0) && recs.some((x) => x.k === 'route' && x.ok === true && x.m === 10001021) && recs.some((x) => x.k === 'mk' && x.ok === true && x.p === '육성 1-1'), '행동 기록에 CC · 경로 · 프로필 만들기가 됐는지 남아요');
    ok(v.events.some((e) => /Mushroom Garden 도착 ch5/.test(e.text)), '최근 일: Mushroom Garden 도착');
    await api('hunt/set', { on: false }); await H.tick(2, 15000); await H.tick(2, 15000);
    ok(H.get(RT) === OLD, '사냥터를 끄면 디유 원래 경로로 되돌려요');
    await api('hunt/set', { on: true }); await H.tick(2, 15000); await H.tick(2, 15000);
    ok(/^10-17: \d+$/.test(H.get(RT)), '다시 켜면 다시 바꿔요');
    H.doLua('G.player.level = 18'); await H.tick(2, 15000); await H.tick(2, 15000);
    ok(H.get(RT) === OLD, '18레벨(표 밖): 원래 경로로');
    // 앞 캐릭터의 경로가 프로필에 남은 채 다음 캐릭터가 켜짐: 저장소에 적어 둔 원래 경로로 돌려요
    const N = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), [], () => ({ body: JSON.stringify({ ok: true, cmd: 'run', hunt: { back: true, why: 'x' } }) }));
    N.doLua('G.current = { id = 1, name = "x" }; G_set["lua.classic_farm.farm_custom_route"] = "10-17: 10001021"; G_store["vcw_worker.route_our"] = "10-17: 10001021"; G_store["vcw_worker.route_old"] = "1-9: 10000, 20000"');
    await N.tick(2, 15000); await N.tick(2, 3000);
    ok(N.get(RT) === OLD, '앞 캐릭터가 남긴 경로도 원래대로');
    N.doLua('G_set["lua.classic_farm.farm_custom_route"] = "13-17: 10003051"'); await N.tick(2, 15000); await N.tick(2, 12000);
    ok(N.get(RT) === '13-17: 10003051', '형이 직접 넣은 경로는 안 건드려요');
    ok(new Set(H.get('table.concat(G_set_log, ",")').split(',')).size === 6, '바꾼 설정은 채널 두 개 · 디유 파티 · Evasion · 전직 뒤 퀘스트 · 경로 칸뿐');
    ok(!hlogs.some((l) => l.startsWith('E ')), '사냥터 워커 오류 없음: ' + (hlogs.filter((l) => l.startsWith('E ')).join(' | ') || '-'));

    console.log('--- 워커 파티 (서버 답을 손으로)');
    let ans = { ok: true, cmd: 'run', hunt: { pf: 'VCW 육성', route: '10-17: 10001021', lead: 'Spear2', group: ['Spear2'] } };
    const P = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), [], () => ({ body: JSON.stringify(ans) }));
    P.doLua('G.current = { id = 1, name = "x" }; G.player.name = "Spear1"');
    await P.tick(2, 15000); await P.tick(2, 3000);
    ok(P.get('tostring(on_party_invite("spear2", 7))') === 'true', '파티장(우리 봇)의 초대는 받아요 (대소문자 무시)');
    ok(P.get('tostring(on_party_invite("Bob", 8))') === 'nil', '다른 사람 초대는 그대로 둬요 (nil)');
    ok(P.get('tostring(on_party_invite("Spear3", 9))') === 'nil', '파티가 아닌 우리 봇 이름은 서버가 알려 준 것만 알아요');
    P.doLua('G_party = { { name = "Bob", is_boss = true }, { name = "Spear1" } }');
    await P.tick(2, 3000); await P.tick(2, 50000);
    ok(!P.get('G_left == true'), '파티장이 내 파티에 없어도 1분은 기다려요');
    await P.tick(2, 12000);
    ok(P.get('G_left == true'), '1분 넘게 이어지면 한 번 나가요');
    P.doLua('G_left = false; G_party = { { name = "Bob", is_boss = true }, { name = "Spear1" } }');
    await P.tick(2, 3000); await P.tick(2, 100000); ok(!P.get('G_left == true'), '나가기는 5분에 한 번까지');
    P.doLua('G_party = { { name = "Spear1", is_boss = true, channel = 5 }, { name = "Spear2", channel = -1 } }'); await P.tick(2, 3000);
    ok(P.get('G_promoted == nil'), '접속이 끊긴 봇에게는 파티장을 안 넘겨요'); P.doLua('G_party[2].channel = 5'); await P.tick(2, 3000);
    ok(P.get('G_promoted') === 'Spear2' && !P.get('G_left == true'), '내가 게임 안 파티장인데 서버가 정한 파티장이 파티에 있으면 나가지 않고 넘겨요');
    ans.hunt.group = ['Spear2', 'Spear3']; await P.tick(2, 15000); await P.tick(2, 3000);
    ok(P.get('tostring(on_party_invite("spear3", 9))') === 'false', '파티장이 아닌 우리 봇의 초대는 거절해요 (서로 초대해서 부딪히지 않게)');
    P.doLua('G_party = {}');
    ans = { ok: true, cmd: 'run', hunt: { pf: 'VCW 육성', route: '10-17: 10001021', lead: 'Spear1', group: ['Spear2'] } };
    await P.tick(2, 15000); await P.tick(2, 3000);
    ok(P.get('G_invited[1]') === 'Spear2', '내가 파티장이면 우리 봇을 초대해요');
    ok(P.get('tostring(on_party_invite("spear2", 7))') === 'false', '내가 파티장이면 파티원의 초대는 거절해요');
    for (let i = 0; i < 40; i++) await P.tick(2, 3000);
    const iv = P.get('#G_invited'); ok(iv >= 3 && iv <= 4, '안 받으면 20초 → 40초 → 80초로 뜸하게 다시 (2분에 ' + iv + '번)');
    ans.hunt.inv = []; P.doLua('G_invited = {}'); await P.tick(2, 15000); for (let i = 0; i < 12; i++) await P.tick(2, 30000);
    ok(P.get('#G_invited') === 0, '서버가 지금은 초대하지 말라고 하면(멀리 있음 · 이미 파티) 안 해요');
    P.doLua('G_party = { { name = "Spear1", is_boss = true }, { name = "Spear2" }, { name = "Bob" } }'); await P.tick(2, 3000); await P.tick(2, 62000);
    ok(P.get('G_kicked') === 'Bob' && !P.get('G_left == true'), '모르는 사람이 들어와 있으면 파티장이 1분 뒤 내보내고 파티는 그대로');
    // CC: 디유가 켜진 채로. 싸우는 중이라 막혀도 경로는 바꿔서 걷게 하고, 20초마다 다시
    ans = { ok: true, cmd: 'run', hunt: { pf: 'VCW 육성', route: '10-17: 10001020', ch: 9, lead: 'Spear1', group: [] } };
    P.doLua('G_cc_block = true; G_party = {}');
    await P.tick(2, 15000); await P.tick(2, 3000);
    const n1 = P.get('#G_cc'); await P.tick(2, 3000); const n2 = P.get('#G_cc'); await P.tick(2, 20000);
    ok(n1 === 1 && n2 === 1 && P.get('#G_cc') === 2, 'CC가 막히면(싸우는 중) 20초 뒤 다시');
    ok(P.get('G_set["lua.classic_farm.farm_custom_route"]') === '10-17: 10001020', 'CC가 막혀 있어도 경로는 바꿔요 (걷는 동안 CC가 받아들여지게)');
    P.doLua('G_cc_block = false'); await P.tick(2, 20000);
    ok(P.get('G_ch') === 9 && P.get('#G_switch') === 0, '풀리면 채널 9로, 프로필은 안 바꿈');
    ans = { ok: true, cmd: 'run', hunt: { pf: 'VCW 육성', route: 'x; 10001020', lead: 'Spear1', group: [] } };
    await P.tick(2, 15000); await P.tick(2, 12000);
    ok(P.get('G_set["lua.classic_farm.farm_custom_route"]') === '10-17: 10001020', '꼴이 다른 경로 글은 안 넣어요');
    P.doLua('G_dieu_off = true; G_set_log = {}'); ans = { ok: true, cmd: 'run', hunt: { pf: 'VCW 육성', route: '10-17: 10003050', lead: 'Spear1', group: [] } };
    await P.tick(2, 15000); await P.tick(2, 12000);
    ok(P.get('#G_set_log') === 0, '디유가 꺼져 있으면 경로 칸을 안 써요');

    console.log('--- 워커 자기 프로필로 바꾸기 (0.6.2, 게임은 안 꺼요)');
    const mkA = () => { const A = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), [], () => ({ body: JSON.stringify({ ok: true, cmd: 'run', sw: '15-1' }) })); A.doLua('G.current = { id = 1, name = "x" }'); return A; };
    const A1 = mkA();
    await A1.tick(2, 15000); await A1.tick(2, 60000);
    ok(A1.get('#G_switch') === 0, '사냥터(마을이 아님)에서는 기다려요');
    A1.doLua('G_town = true'); await A1.tick(2, 3000);
    ok(A1.get('table.concat(G_switch, ",")') === '15-1' && !A1.get('__terminated'), '마을에 가면 바꿔요, 게임은 안 꺼요');
    await A1.tick(2, 60000); await A1.tick(2, 60000);
    ok(A1.get('#G_switch') === 1, '한 번만');
    const A2 = mkA();
    await A2.tick(2, 15000); await A2.tick(2, 500000); ok(A2.get('#G_switch') === 0, '10분 전에는 기다림');
    await A2.tick(2, 120000); ok(A2.get('#G_switch') === 1, '10분 동안 마을에 안 가면 그 자리에서');

    console.log('--- 워커 디유 채널 옮기기 · 파티 · Evasion 강제로 끄기 (0.4.1 · 0.6.1)');
    const D = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), [], () => ({ body: JSON.stringify({ ok: true, cmd: 'run' }) }));
    D.doLua('G.current = { id = 1, name = "x" }; G_pf = { id = 1, name = "VCW 육성" }; G_set_log = {}; G_set["lua.classic_farm.channel_hop_crowded"] = true; G_set["lua.classic_farm.channel_spread_own"] = true');
    await D.tick(2, 1000);
    ok(D.get('G_set["lua.classic_farm.channel_hop_crowded"]') === false && D.get('G_set["lua.classic_farm.channel_spread_own"]') === false, '워커가 켜지면 디유 channel_hop_crowded · channel_spread_own을 꺼요');
    ok(D.get('G_set["lua.classic_farm.party_spread"]') === true && D.get('G_set["autos.evasion.evade_gm"]') === true && D.get('#G_set_log') === 5, '다른 설정(디유 party_spread, Evasion의 GM 칸)은 안 건드려요');
    ok(D.get('G_set["lua.classic_farm.own_party"]') === false && D.get('G_set["autos.evasion.type"]') === 1, '디유 파티를 끄고 Evasion을 Disable(1)로');
    ok(D.get('G_set["lua.classic_farm.quests_after_island"]') === false && ['auto_quest', 'quest_stops', 'event_quests', 'guide_quests'].every((k) => D.get('G_set["lua.classic_farm.' + k + '"]') === true), '"첫 전직 후 고르지 않은 퀘스트도 하기"만 끄고, 사냥 스위치(auto_quest)와 다른 퀘스트 칸은 그대로 (0.6.5)');
    D.doLua('G_set["lua.classic_farm.channel_hop_crowded"] = true');   // 디유가 다시 켬
    await D.tick(2, 3000);
    ok(D.get('G_set["lua.classic_farm.channel_hop_crowded"]') === true, '10초 안에는 다시 안 봐요');
    await D.tick(2, 8000);
    ok(D.get('G_set["lua.classic_farm.channel_hop_crowded"]') === false && D.get('#G_set_log') === 6, '다시 켜지면 10초 안에 또 꺼요');
    D.doLua('G_dieu_off = true; G_set_log = {}');   // 디유가 꺼져서 값이 없음
    await D.tick(2, 11000);
    ok(D.get('#G_set_log') === 0, '디유가 꺼져 있으면 아무것도 안 해요');
    const dsent = D.sent.filter((r) => /lua\/worker/.test(r.url)).map((r) => r.body).join(' ');
    ok(/"k":"dieu"/.test(dsent) && !/party_spread/.test(dsent), '서버에는 껐다는 기록만 (다른 디유 설정은 안 보냄)');

    console.log('--- 워커 디유 채널 옮기기: 전직 전에는 켜고, 전직 뒤에는 꺼요 (0.6.7, 서버 답 dch)');
    let dch; const HOP = 'G_set["lua.classic_farm.channel_hop_crowded"]', SPR = 'G_set["lua.classic_farm.channel_spread_own"]';
    const C1 = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), [], () => ({ body: JSON.stringify({ ok: true, cmd: 'run', rec: true, ...(dch === undefined ? {} : { dch }) }) }));
    C1.doLua('G.current = { id = 1, name = "x" }; G_pf = { id = 1, name = "육성 1-1" }; ' + HOP + ' = true; ' + SPR + ' = true');
    await C1.tick(2, 1000); ok(C1.get(HOP) === false && C1.get(SPR) === false, '서버 답을 받기 전에는 예전처럼 꺼요');
    dch = true; await C1.tick(2, 16000); await C1.tick(2, 1000);
    ok(C1.get(HOP) === true && C1.get(SPR) === true, '전직 전(dch = true)이면 바로 둘 다 켜요');
    ok(C1.get('G_set["lua.classic_farm.own_party"]') === false && C1.get('G_set["autos.evasion.type"]') === 1 && C1.get('G_set["lua.classic_farm.quests_after_island"]') === false, '디유 파티 · Evasion · 고르지 않은 퀘스트는 그대로 꺼 둬요');
    C1.doLua(HOP + ' = false'); await C1.tick(2, 11000); ok(C1.get(HOP) === true, '꺼지면 10초 안에 다시 켜요');
    dch = undefined; await C1.tick(2, 16000); await C1.tick(2, 11000); ok(C1.get(HOP) === true, '서버가 말이 없으면(직업을 모름) 그대로 둬요');
    dch = false; await C1.tick(2, 16000); await C1.tick(2, 1000); ok(C1.get(HOP) === false && C1.get(SPR) === false, '1차 전직하면(dch = false) 바로 꺼요');
    await C1.tick(2, 16000); ok(/"a":"on"/.test(C1.sent.map((r) => r.body).join(' ')), '켰다는 기록도 보내요');

    console.log('--- 워커 디유 auto_quest 되돌리기 (0.6.4: 끄면 사냥도 멈춰요)');
    const mkQ = (x) => { const Q = luaState(path.join(REPO, 'lua/vcw_worker.lua'), cfgW(), [], () => ({ body: JSON.stringify({ ok: true, cmd: 'run' }) })); Q.doLua('G.current = { id = 1, name = "x" }; G.player.level = 12; G.player.job = 100; ' + x); return Q; };
    const AQ = 'G_set["lua.classic_farm.auto_quest"]', QS = 'G_set["lua.classic_farm.quest_stops"]';
    const Q1 = mkQ(AQ + ' = false; ' + QS + ' = false; G_store["vcw_worker.off_auto_quest"] = true; G_store["vcw_worker.off_quest_stops"] = true');
    await Q1.tick(2, 1000);
    ok(Q1.get(AQ) === true && Q1.get(QS) === true && Q1.get('G_store["vcw_worker.off_auto_quest"]') == null, '0.6.3이 꺼 둔 둘을 바로 다시 켜요');
    Q1.doLua(AQ + ' = false'); await Q1.tick(2, 11000);
    ok(Q1.get(AQ) === true, '디유가 늦게 켜지며 꺼진 값을 다시 넣어도 2분 안에는 또 켜요');
    await Q1.tick(2, 130000); Q1.doLua(AQ + ' = false'); await Q1.tick(2, 60000);
    ok(Q1.get(AQ) === false, '2분 뒤에 형이 손으로 끈 것은 그대로');
    Q1.doLua(AQ + ' = true; G_pf = { id = 7, name = "육성 1-7" }'); await Q1.tick(2, 1000); Q1.doLua(AQ + ' = false'); await Q1.tick(2, 11000);
    ok(Q1.get(AQ) === true, '자기 프로필로 바뀌면 (워커는 안 꺼짐) 저장돼 있던 꺼진 값을 다시 켜요 (0.6.6)');
    await Q1.tick(2, 130000); Q1.doLua(AQ + ' = false'); await Q1.tick(2, 60000); ok(Q1.get(AQ) === false, '바뀐 뒤 2분이 지나면 형이 끈 것은 그대로');
    const Q2 = mkQ(''); await Q2.tick(2, 60000);
    ok(Q2.get(AQ) === true && Q2.get(QS) === true, '켜져 있는 것은 절대 안 꺼요 (전직 뒤 12레벨)');
    const Q3 = mkQ(QS + ' = false'); await Q3.tick(2, 30000);
    ok(Q3.get(QS) === false, 'quest_stops는 우리가 끈 표시가 있을 때만');
  } catch (e) { console.log('FAIL exception', e); fails++; }
  finally { srv.kill(); }
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exitCode = fails ? 1 : 0;
})();
