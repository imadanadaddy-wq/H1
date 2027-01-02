// 버리기 시험 루아를 가짜 게임으로 돌려 봐요
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = require('fengari');
const PRELUDE = `
T = 1000000; sent = {}; mode = "ok"; drops = {}; uid = 0; windows = {}; me = { x = 100, y = 50 }; mapid = 1; loots = 0; walks = 0; errs = {}
bag = { { id = 2040001, name = "Hat Accuracy Scroll: Greater", position = 3, count = 2, tab_id = 2 }, { id = 2043001, name = "One-Handed Blunt Weapon Attack Scroll: Intermediate", position = 4, count = 1, tab_id = 2 },
        { id = 2000000, name = "Red Potion", position = 1, count = 90, tab_id = 2 }, { id = 2041001, name = "Cape Magic Def. Scroll: Lesser", position = 5, count = 1, tab_id = 2, is_protected = true } }
E = {}
local function el(o) local e = { o = o, text = o.text }; function e:set_text(s) self.text = s end; function e:pressed() local p = self.p; self.p = false; return p or false end; E[o.id] = e; return e end
core = { stage = { LOGIN = 1, FIELD = 2 }, log = function() end, get_system_time = function() return { epoch = T } end,
  ui = { tab = function() end, button = el, static_text = el },
  inventory = { get_use_items = function() return bag end, change_slot_position = function(tab, pos, to, n) sent[#sent + 1] = tab .. ":" .. pos .. ":" .. to .. ":" .. n
    if mode == "no" then return end
    if mode == "ask" then windows = { { get_kind = function() return "message_box" end, get_handle = function() return 9 end, get_controls = function() return { { get_text = function() return "This item will be lost" end } } end } }; return end
    for i, x in ipairs(bag) do if x.position == pos then x.count = x.count - n; if x.count == 0 then table.remove(bag, i) end; if mode == "ok" then uid = uid + 1; drops[#drops + 1] = { id = x.id, unique_id = uid, own_type = 2, position = { x = me.x + 120, y = me.y } } end; break end end end },
  game_ui = { get_windows = function() return windows end },
  nav = { is_active = function() return false end, stop = function() end, path_to = function(x, y) walks = walks + 1; me = { x = x, y = y }; return true end },
  input = { loot = function() loots = loots + 1; for i, d in ipairs(drops) do if math.abs(d.position.x - me.x) <= 25 then for _, x in ipairs(bag) do if x.id == d.id then x.count = x.count + 1 end end; table.remove(drops, i); return true end end; return false end },
  object_manager = { get_local_player = function() return { is_valid = function() return true end, is_alive = function() return true end, get_position = function() return me end } end,
    get_current_map = function() return { get_id = function() return mapid end, get_drops = function() return drops end, get_players = function() return { {}, {} } end } end } }
function go(ms, stage) for _ = 1, ms / 100 do T = T + 100; on_tick(stage or 2) end end
`;
function game() {
  const L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
  const run = (code) => { if (lauxlib.luaL_dostring(L, to_luastring(code)) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(L, -1))); };
  run(PRELUDE); run(fs.readFileSync(path.join(__dirname, '..', 'lua', 'vcw_drop_test.lua'), 'utf8'));
  return { run, get: (x) => { run('__o = tostring(' + x + ')'); lua.lua_getglobal(L, to_luastring('__o')); const s = to_jsstring(lua.lua_tostring(L, -1)); lua.lua_pop(L, 1); return s; } };
}
test('버리기 시험: 누르기 전에는 아무것도 안 하고, 누르면 제일 싼 주문서 1장만 버려요', () => {
  const g = game(); g.run('go(60000)'); assert.strictEqual(g.get('#sent'), '0'); assert.match(g.get('E.what.text'), /^Hat Accuracy Scroll: Greater \(2장 중 1장, 시세 3999메소\)$/, '잠긴 것 · 비싼 것 · 물약은 안 골라요');
  g.run('E.drop.p = true; go(10000)'); assert.deepStrictEqual([g.get('#sent'), g.get('sent[1]')], ['1', '2:3:0:1']); assert.match(g.get('E.out.text'), /^버려졌어요 ✅ .* 2장 → 1장, 바닥에 보여요 \(아무나 주울 수 있어요\)$/);
  g.run('E.pick.p = true; go(10000)'); assert.match(g.get('E.out.text'), /^주웠어요 ✅/); assert.deepStrictEqual([g.get('walks'), g.get('bag[1].count'), g.get('#drops')], ['1', '2', '0'], '떨어진 데까지 걸어가서 주워요');
  g.run('go(60000)'); assert.strictEqual(g.get('#sent'), '1', '한 번 누르면 한 장만');
});
test('버리기 시험: 안 버려짐 · 묻는 창 · 바닥에 없음 · 맵 바뀜을 나눠서 알려 줘요', () => {
  for (const [mode, re] of [['no', /^안 버려졌어요 ❌/], ['ask', /^게임이 창을 띄웠어요 ⚠️ 「This item will be lost」/], ['lost', /^가방에서는 없어졌는데 바닥에 안 보여요/]]) {
    const g = game(); g.run('mode = "' + mode + '"; go(1000); E.drop.p = true; go(10000)'); assert.match(g.get('E.out.text'), re); assert.strictEqual(g.get('#sent'), '1', '안 돼도 다시 보내지 않아요');
  }
  let g = game(); g.run('mode = "no"; go(1000); E.drop.p = true; go(1000); mapid = 2; go(1000)'); assert.match(g.get('E.out.text'), /맵이 바뀌어서/);
  g = game(); g.run('go(1000); E.drop.p = true; go(200, 1)'); assert.match(g.get('E.out.text'), /게임 안에서만/); assert.strictEqual(g.get('#sent'), '0');
  g = game(); g.run('go(1000); table.remove(bag, 1); E.drop.p = true; go(100)'); assert.strictEqual(g.get('#sent'), '0', '가방이 바뀌었으면 안 버려요'); g.run('bag = {}; go(1000); E.drop.p = true; go(1000); E.pick.p = true; go(100)'); assert.strictEqual(g.get('#sent'), '0');
  assert.match(g.get('E.out.text'), /바닥에 안 보여요/);
});
