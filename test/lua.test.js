// 타워 루아를 가짜 Violet(가짜 core)으로 돌려 서버 규칙과 맞물리는지 봐요 (fengari = 자바스크립트로 도는 Lua 5.3)
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
process.env.DATA_DIR = process.env.DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'vcw-lua-'));
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = require('fengari');
const V = require('../server.js');

const PRELUDE = `
__clock = 0
core = { log = function() end, log_warning = function(m) __warn = m end, log_error = function(m) __err = m end }
core.get_user_id = function() return 77 end
core.get_system_time = function() return { epoch = __clock } end
core.http = { post = function(url, body, ctype, headers, cb) local status, out = __post(url, body, headers["Authorization"]); cb({ status = status, body = out }) end }
G = { profiles = { { id = 900, name = "first", running = true, proxy_id = 53, settings_profile_id = 7 }, { id = 1, name = "a1" }, { id = 2, name = "a2" } }, proxies = { { id = 51, ip = "10.0.0.1", port = 9000 }, { id = 52, ip = "10.0.0.2", port = 9000 }, { id = 53, ip = "10.0.0.3", port = 9000 } }, queue = {}, req = 0, norelaunch = {} }
local function find(id) for _, p in ipairs(G.profiles) do if p.id == id then return p end end end
local function req(fn) G.req = G.req + 1; G.queue[#G.queue + 1] = { id = G.req, fn = fn }; return G.req end
core.game_profiles = {
  list = function() local out = {}; for i, p in ipairs(G.profiles) do out[i] = { id = p.id, name = p.name, running = p.running == true, proxy_id = p.proxy_id, settings_profile_id = p.settings_profile_id, auto_relaunch = p.auto_relaunch == true, is_current = p.id == 900, game = "classic", email = "x@y.z", ban = p.ban, status = p.status, last_login = 5, color = p.ban and "red" or nil } end; return out end,
  get_current = function() return { id = 900 } end,
  get = function(id) return find(id) end,
  delete = function(id) return req(function() for i, p in ipairs(G.profiles) do if p.id == id then table.remove(G.profiles, i); return { ok = true } end end; return { ok = false, error = "not_found" } end) end,
  proxies = function() return G.proxies end,
  update = function(id, ch) return req(function() local p = find(id); if ch.proxy_id then p.proxy_id = ch.proxy_id end; if ch.name then p.name = ch.name end; if ch.settings_profile_id then p.settings_profile_id = ch.settings_profile_id end; if ch.auto_relaunch ~= nil then p.auto_relaunch = ch.auto_relaunch end; if ch.auto_relaunch == false then G.norelaunch[id] = true end; return { ok = true } end) end,
  launch = function(id) return req(function() local p = find(id); if p.running then return { ok = false, error = "busy" } end; p.running = true; return { ok = true } end) end,
  terminate = function(id) return req(function() local p = find(id); if not p.running then return { ok = false, error = "not_running" } end; p.running = false; return { ok = true } end) end,
}
G_me = { char = 'first', level = 1, map = 10001010 }
core.object_manager = { get_local_player = function() return G_me and { get_name = function() return G_me.char end, get_level = function() return G_me.level end, get_meso = function() return G_me.meso or 0 end, get_combat_stats = function() return { crit_rate = 6 } end } end, get_current_map = function() return G_me and { get_id = function() return G_me.map end } end }
core.get_channel_id = function() return 7 end
core.inventory = { get_equipped_items = function() return G_worn or {} end, get_all_items = function() return G_bag or {} end }
core.profiles = { list = function() return { { id = 7, name = "형1" } } end }
core.get_active_sessions = function() local out = {}; for _, p in ipairs(G.profiles) do if p.running then out[#out + 1] = { profile_id = p.id, in_game = true, level = p.id == 1 and G_level or 1, map_id = p.id == 1 and G_map or 10001010, character_name = G_char or "A" } end end; return out end
function __step(ms) __clock = __clock + ms; on_tick(2); local q = G.queue; G.queue = {}; for _, r in ipairs(q) do on_game_profile_result(r.id, r.fn()) end end
function find_(id) return find(id) ~= nil end
function __get(id, k) local p = find(id); return p[k] end
`;

test('타워 루아: 프록시를 붙이고, 자리 계정을 켜고, 22×3 + 마을 20분 뒤 끄고 다음 계정을 켜요', () => {
  V.RULE.trade = 0;   // 15레벨 72시간 쉬기 없이 22레벨까지
  V.reset(); let now = Date.parse('2027-01-01T00:00:00Z'); V.ACTIONS['pcs/save']({ no: 1, seats: 2 }, now);
  const src = fs.readFileSync(path.join(__dirname, '..', 'lua', 'vcw_tower.lua'), 'utf8').replace(/^local TOKEN\s*=\s*""/m, 'local TOKEN = "tok"');
  const L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
  let auth = null, sent = null, full = null, down = false; const extra = [], got = [], bagged = [];
  lua.lua_pushjsfunction(L, (S) => { auth = to_jsstring(lua.lua_tostring(S, 3)); sent = JSON.parse(to_jsstring(lua.lua_tostring(S, 2))); if (down) { lua.lua_pushinteger(S, 500); lua.lua_pushstring(S, to_luastring('x')); return 2; } if (sent.fields) full = sent; if (sent.bag) bagged.push(sent.bag); const r = V.tick(sent, now); r.ops.push(...extra.splice(0)); if (sent.results) got.push(...sent.results); lua.lua_pushinteger(S, 200); lua.lua_pushstring(S, to_luastring(JSON.stringify(r))); return 2; });
  lua.lua_setglobal(L, to_luastring('__post'));
  const run = (code) => { if (lauxlib.luaL_dostring(L, to_luastring(code)) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1))); };
  const get = (expr) => { run('__out = tostring(' + expr + ')'); lua.lua_getglobal(L, to_luastring('__out')); const s = to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); return s; };
  run(PRELUDE); run(src);
  const go = (min) => { for (let i = 0; i < min * 30; i++) { now += 2000; run('__step(2000)'); } };
  go(1); assert.deepStrictEqual(V.view(now).lost.map((g) => g.id), [900]); V.ACTIONS['accounts/pc']({ id: 900, pc: 1 }, now);
  go(3);
  assert.strictEqual(auth, 'Bearer tok'); assert.strictEqual(get('__err'), 'nil', '루아 오류 없음');
  assert.deepStrictEqual([get('__get(1, "proxy_id")'), get('__get(1, "name")'), get('__get(1, "settings_profile_id")'), get('__get(2, "proxy_id")')], ['51', '1-001', '7', 'nil']);
  assert.strictEqual(get('__get(1, "running")'), 'true'); assert.strictEqual(get('__get(2, "running")'), 'nil', '자리는 둘 (첫 게임 + 하나)');
  assert.strictEqual(V.view(now).pcs[0].tower_v, V.view(now).tower_v, '루아가 보낸 버전 = 리포 버전');
  const me = () => V.view(now).accounts.find((a) => a.id === 900);
  run('G_me = { char = "Self", level = 9, map = 10001010 }'); go(0.5); assert.deepStrictEqual([me().char, me().level, me().in_game, me().channel], ['Self', 9, true, 7], '자기 상태는 직접 알려 줘요');
  run('G_me = nil'); go(0.5); assert.strictEqual(me().in_game, false); run('G_me = { char = "Self", level = 9, map = 10001010 }'); go(0.5);
  // 가방: 1분에 한 번. 설명서에 없는 칸은 이름째 보내고, 일련번호는 안 보내요. 빈 가방(불러오는 중)은 안 보내요
  assert.ok(!bagged.length, '빈 가방은 안 보내요');
  run('G_me.meso = 12345; G_worn = { { id = 1082002, name = "Work Gloves", position = -8, count = 1, tab_id = 1, remaining_upgrade_count = 5, current_upgrade_count = 0, sn = 99, potentials = {}, equip_slots = { -8 }, stats = { crit_rate = 1, wdef = 2, luk = 0 } } }; G_bag = { G_worn[1], { id = 2040804, name = "Scroll for Gloves for ATT 60%", position = 1, count = 3, tab_id = 2 }, { id = 2030000, name = "Return Scroll - Nearest Town", position = 2, count = 9, tab_id = 2 } }');
  go(3); assert.ok(bagged.length >= 2 && bagged.length <= 4, '1분에 한 번: ' + bagged.length);
  assert.deepStrictEqual(bagged[0], { char: 'Self', meso: 12345, crit: 6, items: [{ id: 1082002, name: 'Work Gloves', n: 1, tab: 1, worn: true, left: 5, up: 0, more: { 'stats.crit_rate': 1, 'stats.wdef': 2 } }, { id: 2040804, name: 'Scroll for Gloves for ATT 60%', n: 3, tab: 2 }, { id: 2030000, name: 'Return Scroll - Nearest Town', n: 9, tab: 2 }] });
  const b0 = me().bags[0]; assert.deepStrictEqual([b0.char, b0.level, b0.meso, b0.scrolls, b0.gloves], ['Self', 9, 12345, { 'Scroll for Gloves for ATT 60%': 3 }, [{ worn: true, left: 5, up: 0, crit: 1 }]]);
  run('core.inventory.get_all_items = function() error("x") end'); go(2); assert.strictEqual(get('__err'), 'nil'); assert.strictEqual(me().in_game, true, '가방을 못 읽어도 타워는 그대로 일해요');
  for (const c of ['A', 'B', 'C']) { run('G_char = "' + c + '"; G_level = 22'); go(1); }
  run('G_map = 10001000'); go(22);
  assert.strictEqual(V.view(now).accounts.find((a) => a.id === 1).state, 'done');
  go(3);
  assert.strictEqual(get('__get(1, "running")'), 'false', '완료 계정을 껐어요'); assert.notStrictEqual(get('__get(900, "auto_relaunch")'), 'true', 'Violet 자동 다시 켜기는 아무도 안 켜요');
  // 정지 표시: 모르는 칸은 이름만, 정지 · 상태 칸은 값까지, 메일 · 로그인은 이름도 안 보내요
  run('for _, p in ipairs(G.profiles) do if p.id == 1 then p.ban = { type = "permanent", at = 1767139200, by = {} }; p.status = "ok" end end'); go(1);
  const pr = V.view(now).probe; assert.deepStrictEqual(pr.fields.slice().sort(), ['ban.at:number', 'ban.by:table', 'ban.type:string', 'ban:table', 'color:string', 'status:string']); assert.ok(!JSON.stringify(full).match(/x@y|email|last_login/));
  assert.strictEqual(pr.n, 1); assert.strictEqual(V.view(now).accounts.find((a) => a.id === 1).vban, 'permanent'); assert.strictEqual(get('__err'), 'nil');
  assert.strictEqual(get('__get(2, "running")'), 'true', '다음 계정을 켰어요'); assert.strictEqual(get('__get(1, "name")'), 'OK 1-001'); assert.strictEqual(get('__get(2, "name")'), '1-003');
  // 지우기: 서버가 잘못 시켜도 이름이 BAN으로 시작하는 꺼진 프로필만 지워요
  run('for i, x in ipairs({ { 31, "BAN 1-009" }, { 32, "mine" }, { 33, "BAN 1-010", true } }) do G.profiles[#G.profiles + 1] = { id = x[1], name = x[2], running = x[3] } end');
  got.length = 0; for (const id of [31, 32, 33, 34]) extra.push({ op: 'delete', key: 'd' + id, profile_id: id, label: 'x' }); go(0.6);
  assert.deepStrictEqual(got.filter((r) => r.op === 'delete').map((r) => [r.profile_id, r.ok, r.error]).sort((x, y) => x[0] - y[0]), [[31, true, undefined], [32, false, 'not_ban'], [33, false, 'not_ban'], [34, false, 'not_found']]);
  assert.deepStrictEqual([31, 32, 33].map((id) => get('find_(' + id + ')')), ['false', 'true', 'true']);
  // 거탐 · 맵 바뀜은 10초를 안 기다리고 보내고, 못 보냈으면 다시 보내요
  const step = () => { now += 2000; run('__step(2000)'); };
  run('__err = nil; core.gm_suspected_ago = function() return 42 end; G_me = { char = "Self", level = 9, map = 10001020 }'); go(1); run('G_me.map = 10001010'); go(1); sent = null; step(); while (sent) { sent = null; step(); }   // 막 보낸 바로 뒤 말고 쉬는 때
  run('on_lie_detector("appeared"); on_lie_detector("started")'); step(); assert.deepStrictEqual(sent && sent.saw.map((x) => x.e), ['appeared', 'started'], '바로 보내요'); assert.strictEqual(sent.gm, 42);
  down = true; run('on_lie_detector("ended"); on_lie_detector("closed"); G_me.map = 10001000'); step(); step(); down = false; go(0.5); assert.strictEqual(get('__err'), 'nil'); assert.deepStrictEqual(sent.saw, [], '받았으면 또 안 보내요');
  V.ACTIONS['accounts/state']({ id: 900, state: 'ban' }, now); const bf = me().before;
  assert.deepStrictEqual([me().watch, bf.lies, bf.lie.tried, bf.trail.slice(0, 2).map((x) => [x.map, x.channel])], [true, 1, true, [['Henesys', 7], ['Henesys Hunting Ground I', 7]]]); assert.ok(bf.lie.len <= 4 && bf.lie.ago <= 40 && bf.trail[0].ago < bf.lie.ago && bf.gm >= 42 && bf.gm < 60, JSON.stringify(bf));
});

test('타워 루아: 퀘스트를 시작하고 끝낸 때를 읽어서 걸린 시간을 쌓아요. 시작을 못 본 것 · 맵 로딩 · 서버 오류에도 안 틀려요', () => {
  V.reset(); let now = Date.parse('2027-01-02T00:00:00Z'), down = false; V.ACTIONS['pcs/save']({ no: 1, seats: 1 }, now); const sent = [];
  const src = fs.readFileSync(path.join(__dirname, '..', 'lua', 'vcw_tower.lua'), 'utf8').replace(/^local TOKEN\s*=\s*""/m, 'local TOKEN = "tok"').replace('QUEST_LAST, QUEST_STEP = 35000, 30', 'QUEST_LAST, QUEST_STEP = 300, 30'), L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
  lua.lua_pushjsfunction(L, (S) => { const b = JSON.parse(to_jsstring(lua.lua_tostring(S, 2))); if (down) { lua.lua_pushinteger(S, 500); lua.lua_pushstring(S, to_luastring('x')); return 2; } if (b.quest) sent.push(b.quest); lua.lua_pushinteger(S, 200); lua.lua_pushstring(S, to_luastring(JSON.stringify(V.tick(b, now)))); return 2; }); lua.lua_setglobal(L, to_luastring('__post'));
  const run = (code) => { if (lauxlib.luaL_dostring(L, to_luastring(code)) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1))); }, go = (min) => { for (let i = 0; i < min * 30; i++) { now += 2000; run('__step(2000)'); } }, Q = (id) => V.view(now).stat.time.quests.find((q) => q.id === id);
  run(PRELUDE); run('Q = { [50] = 1, [60] = 0, [70] = 2 }; core.quester = { get_quest_state = function(id) return Q_off and -1 or Q[id] or -1 end, get_quest_info = function(id) return { id = id, name = "퀘스트" .. id } end }'); run(src);
  go(3); assert.deepStrictEqual([Q(50).name, Q(50).now, Q(50).n], ['퀘스트50', 1, 0]); assert.strictEqual(Q(70), undefined, '벌써 끝낸 것은 안 세요'); assert.ok(sent.at(-1).full);
  run('Q[60] = 1'); go(5); run('Q_off = true'); go(1); run('Q_off = false'); go(4); assert.strictEqual(Q(60).now, 1, '잠깐 못 읽은 것은 그만둔 것이 아니에요');
  down = true; run('Q[60] = 2; Q[50] = 2'); go(1); down = false; go(1); assert.deepStrictEqual([Q(60).n, Q(60).now, Q(50).n, Q(50).u], [1, 0, 0, 1], '서버가 못 받았으면 다시 보내요. 시작을 못 본 것은 시간에 안 넣어요'); assert.ok(Q(60).sec >= 9 * 60 && Q(60).sec <= 12 * 60, String(Q(60).sec));
  run('Q[80] = 1'); go(3); run('Q[80] = 0'); go(3); assert.deepStrictEqual([Q(80).now, Q(80).n, Q(80).u], [0, 0, 0], '그만둔 것');
  run('core.quester = nil'); go(3); run('__out = tostring(__err)'); lua.lua_getglobal(L, to_luastring('__out')); assert.strictEqual(to_jsstring(lua.lua_tostring(L, -1)), 'nil'); assert.ok(V.view(now).accounts.find((a) => a.id === 900).in_game, '퀘스트를 못 읽어도 타워는 그대로');
});

test('모자 쓴 사람: 들어오는 패킷에서 찾아 언제부터 언제까지 어디에 있었는지 적어요', () => {
  V.reset(); let now = Date.parse('2027-01-02T05:00:00Z'), down = false, sent = null; V.ACTIONS['pcs/save']({ no: 1, seats: 2 }, now);
  const src = fs.readFileSync(path.join(__dirname, '..', 'lua', 'vcw_tower.lua'), 'utf8').replace(/^local TOKEN\s*=\s*""/m, 'local TOKEN = "tok"'), L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
  lua.lua_pushjsfunction(L, (S) => { sent = JSON.parse(to_jsstring(lua.lua_tostring(S, 2))); if (down) { lua.lua_pushinteger(S, 500); lua.lua_pushstring(S, to_luastring('x')); return 2; } lua.lua_pushinteger(S, 200); lua.lua_pushstring(S, to_luastring(JSON.stringify(V.tick(sent, now)))); return 2; }); lua.lua_setglobal(L, to_luastring('__post'));
  const run = (code) => { if (lauxlib.luaL_dostring(L, to_luastring(code)) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1))); }, get = (x) => { run('__out = tostring(' + x + ')'); lua.lua_getglobal(L, to_luastring('__out')); const r = to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); return r; };
  run(PRELUDE); run('P = {}; core.object_manager.get_current_map = function() return G_me and { get_id = function() return G_me.map end, get_players = function() return P end } end'); run(src);
  const go = (sec) => { for (let i = 0; i < sec; i++) { now += 1000; run('__step(1000)'); } };
  const le = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / 256 ** i) % 256);
  const packet = (op, a, b, name, items, cash = []) => [...le(op, 2), ...le(a, 4), ...le(b, 4), 1, 2, 3, 4, 5, 6, 7, 8, ...le(name.length, 2), ...Buffer.from(name), 0, 0, 0, 9, ...items.flatMap(([s, id]) => [s, ...le(id, 4)]), 255, ...cash.flatMap(([s, id]) => [s, ...le(id, 4)]), 255, 0, 0, 0, 0, 0, 0].map((x) => x.toString(16).padStart(2, '0')).join(' ');
  const recv = (...x) => get('on_packet_recv({ get_opcode = function() return ' + x[0] + ' end, to_string = function() return "' + packet(...x) + '" end })'), hats = () => V.view(now).hats, body = [[5, 1040002], [6, 1060002], [11, 1302000]];
  go(70); V.ACTIONS['accounts/pc']({ id: 900, pc: 1 }, now); assert.strictEqual(hats().eyes, 1);
  // 모자 없는 사람 · 다른 패킷은 안 적고, 패킷은 늘 지나가요
  run('P = { { id = 501, name = "Plain", position = { x = 1, y = 2 } }, { id = 777, name = "HatGuy", position = { x = 100.7, y = -20 } } }');
  assert.strictEqual(recv(0x227, 9001, 501, 'Plain', [[1, 1002008], ...body]), 'true'); assert.strictEqual(recv(0x228, 9002, 777, 'HatGuy', [[1, 1002995], ...body]), 'true'); go(12); assert.deepStrictEqual([hats().n, sent.enter], [0, { n: 1, ok: 1 }]);
  assert.strictEqual(recv(0x227, 9002, 777, 'HatGuy', body, [[1, 1002995]]), 'true'); const t0 = now; go(3); let h = hats(); assert.strictEqual(h.n, 1, '10초를 안 기다리고 바로 보내요');
  assert.deepStrictEqual([h.list[0].name, h.list[0].item, h.list[0].ch, h.list[0].on, h.list[0].was, h.list[0].at], ['HatGuy', 1002995, 7, true, false, t0]); assert.deepStrictEqual([sent.hats[0].x, sent.hats[0].y], [100, -20]);
  go(60); down = true; run('P = {}'); go(20); down = false; go(15); h = hats(); assert.deepStrictEqual([h.n, h.list[0].on, h.list[0].left], [1, false, true], '못 보냈으면 다시 보내요'); assert.ok(Math.abs(h.list[0].last - t0 - 63000) <= 2000, String(h.list[0].last - t0)); go(12); assert.strictEqual(sent.hats, undefined, '간 사람은 한 번만 알려요');
  // 우리가 맵에 들어갔을 때 이미 있던 사람, 그리고 우리가 먼저 떠난 것
  run('G_me.map = 10001000; P = { { id = 778, name = "Sitter", position = { x = 5, y = 5 } } }'); recv(0x227, 9003, 778, 'Sitter', [[1, 1002993], ...body]); go(30); run('G_me.map = 10001010; P = {}'); go(15);
  h = hats(); assert.deepStrictEqual([h.n, h.list[0].name, h.list[0].was, h.list[0].left, h.list[0].on], [2, 'Sitter', true, false, false]); assert.strictEqual(get('__err'), 'nil');
  // 서버가 모자 번호를 바꾸면 루아를 다시 안 넣어도 따라가요. 이상한 패킷은 조용히 지나가요
  const ids = V.HAT.ids.slice(); V.HAT.ids.push(1002008); go(12); run('P = { { id = 501, name = "Plain", position = { x = 1, y = 2 } } }'); recv(0x227, 9001, 501, 'Plain', [[1, 1002008], ...body]); go(3); assert.strictEqual(hats().n, 3); V.HAT.ids.splice(0, 9, ...ids);
  assert.strictEqual(get('on_packet_recv({ get_opcode = function() return 0x227 end, to_string = function() return "27 02 01" end })'), 'true'); assert.strictEqual(get('on_packet_recv({ get_opcode = function() return 0x227 end, to_string = function() error("x") end })'), 'true'); go(3); assert.strictEqual(hats().eyes, 1);
});

// 인사 시험용 게임: 사냥(core.farm)을 빌리면 half초 뒤에 멈추고, 누른 것을 차례로 적어요
const HI_GAME = `
P = {}; __did = {}; G_x = 0; G_ch = 7; G_walk = true; G_hold = 0; G_half = 1500; G_lie = false; G_emote = true
local function did(x) __did[#__did + 1] = x end
core.object_manager.get_current_map = function() return G_me and { get_id = function() return G_me.map end, get_players = function() return P end } end
local who = core.object_manager.get_local_player
core.object_manager.get_local_player = function() local p = who(); if not p then return end; p.is_valid = function() return true end; p.is_alive = function() return not G_dead end; p.get_position = function() return { x = G_x, y = 0 } end; return p end
core.get_channel_id = function() return G_ch end
core.is_solving_lie_detector = function() return G_lie end
core.change_channel = function(n) did("ch"); G_ch = n; return true end
core.chat = { send = function(s) did("say:" .. s); return true end }
core.keys = { get = function(vk) return G_emote and vk ~= 0x73 and { type = 6, id = 100 } or nil end }
core.input = { set_facing = function(l) did(l and "left" or "right") end, press_key = function(k) did("face") end, hold_key = function(k) did("down") end, release_key = function(k) did("up") end }
core.farm = { status = function() return { state = "attacking" } end, hold = function(s) if G_hold == 0 then G_hold = __clock end; return __clock - G_hold >= G_half end, release = function() did("release"); G_hold = 0 end }
function __move(ms) if G_walk and (G_hold == 0 or __clock - G_hold < G_half) then G_x = G_x + 5 end end
`;
test('모자 쓴 사람에게 인사: 사냥을 멈추고 마주 보고 표정 · 덕킹 · 한마디. 거탐이 뜨거나 안 멈추면 그만둬요', () => {
  V.reset(); let now = Date.parse('2027-01-02T05:00:00Z'), sent = null; V.ACTIONS['pcs/save']({ no: 1, seats: 2 }, now); const all = [];
  const src = fs.readFileSync(path.join(__dirname, '..', 'lua', 'vcw_tower.lua'), 'utf8').replace(/^local TOKEN\s*=\s*""/m, 'local TOKEN = "tok"'), L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
  lua.lua_pushjsfunction(L, (S) => { sent = JSON.parse(to_jsstring(lua.lua_tostring(S, 2))); all.push(sent); lua.lua_pushinteger(S, 200); lua.lua_pushstring(S, to_luastring(JSON.stringify(V.tick(sent, now)))); return 2; }); lua.lua_setglobal(L, to_luastring('__post'));
  const run = (code) => { if (lauxlib.luaL_dostring(L, to_luastring(code)) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1))); }, get = (x) => { run('__out = tostring(' + x + ')'); lua.lua_getglobal(L, to_luastring('__out')); const r = to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); return r; };
  run(PRELUDE); run(HI_GAME); run(src); const go = (sec) => { for (let i = 0; i < sec * 10; i++) { now += 100; run('__move(100); __step(100)'); } }, did = () => { const x = get('table.concat(__did, " ")'); run('__did = {}'); return x; };
  const le = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / 256 ** i) % 256), came = (id, name) => { const x = [...le(0x227, 2), ...le(9000 + id, 4), ...le(id, 4), 1, 2, 3, 4, 5, 6, 7, 8, ...le(name.length, 2), ...Buffer.from(name), 0, 0, 0, 9, ...[[1, 1002995], [5, 1040002], [6, 1060002]].flatMap(([s, i]) => [s, ...le(i, 4)]), 255, 255, 0, 0, 0, 0, 0, 0].map((y) => y.toString(16).padStart(2, '0')).join(' ');
    run(`P = { { id = ${id}, name = "${name}", position = { x = -300, y = 0 } } }`); run(`on_packet_recv({ get_opcode = function() return 0x227 end, to_string = function() return "${x}" end })`); }, last = (n) => V.view(now).hats.list.find((y) => y.name === n), mode = (m) => V.ACTIONS['hats/mode']({ mode: m }, now);
  go(70); V.ACTIONS['accounts/pc']({ id: 900, pc: 1 }, now); go(12);
  came(701, 'AaaWIN'); go(20); assert.strictEqual(did(), '', '처음에는 적기만'); assert.strictEqual(V.view(now).hats.mode, 'log'); run('P = {}'); go(8);
  // 인사
  mode('greet'); came(702, 'BbbWIN'); go(20); const a = did(), d = last('BbbWIN').did[0]; assert.match(a, /^left (left face ){1,2}(left down up ){2,3}left say:[^|]+ release$/, a); assert.deepStrictEqual([d.ok, d.farm, d.moved, d.left, d.hi], [true, 'attacking', false, false, true]); assert.ok(d.held >= 1500 && d.held < 5000, String(d.held)); assert.ok(d.said && !d.said.startsWith('/')); assert.strictEqual(get('G_hold'), '0', '사냥으로 돌아가요');
  run('on_chat("BbbWIN", "are you there?", "public", 0, false); on_chat("Other", "buy pots", "public", 0, false)'); go(3); assert.deepStrictEqual(last('BbbWIN').said.map((x) => x.text), ['are you there?']); go(12); assert.strictEqual(sent.heard, undefined); assert.strictEqual(sent.greet, undefined, '한 번만 알려요');
  run('P = {}'); go(70); came(702, 'BbbWIN'); go(20); assert.strictEqual(did(), '', '같은 사람에게는 30분에 한 번');
  run('P = {}'); go(70); mode('leave'); came(702, 'BbbWIN'); go(20); assert.match(did(), /^left ch release$/, '인사한 사람이면 조용히 옮겨요'); run('P = {}'); go(8);
  came(703, 'CccWIN'); go(45); assert.match(did(), /say:[^|]+ left ch release$/); assert.strictEqual(last('CccWIN').did[0].left, true); run('P = {}'); go(8);
  // 그만두는 때
  came(704, 'DddWIN'); go(3.5); run('on_lie_detector("appeared")'); go(3); assert.match(did(), /release$/); go(12); assert.strictEqual(last('DddWIN').did[0].why, '거탐'); assert.ok(!last('DddWIN').did[0].said); run('on_lie_detector("closed"); P = {}'); go(8); did();
  run('G_half = 1e9'); came(705, 'EeeWIN'); go(25); assert.strictEqual(did(), 'release', '안 멈추면 아무것도 안 해요'); assert.strictEqual(last('EeeWIN').did[0].ok, false); run('G_half = 1500; P = {}'); go(8);
  // 시험: 말도 안 하고 채널도 안 옮겨요
  mode('log'); run('P = { { id = 1, name = "Someone", position = { x = 1e7, y = 0 } } }'); V.ACTIONS['hats/try']({}, now); go(25); assert.match(did(), /^right right face (right down up ){2}release$/); assert.strictEqual(V.view(now).hats.test.out.ok, true); go(20); assert.strictEqual(did(), ''); assert.strictEqual(get('__err'), 'nil');
});
