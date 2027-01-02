plugin = {
    name = "VCW Drop Test",
    version = "0.1.0",
    author = "VCW",
    description = "버리기 시험: 버튼을 누르면 가방에서 제일 싼 주문서 딱 1장을 발밑에 버려 보고, 바닥에 떨어졌는지 알려 줘요. 누르기 전에는 아무것도 안 해요.",
    load = true,
}
-- 왜: 첫 캐릭터가 15레벨을 찍고 72시간이 안 된 계정도 아이템을 바닥에 버릴 수 있는지, 다른 계정이 그걸 주울 수 있는지 보려고요.
-- 하는 일은 버튼 둘뿐이에요: 「1장 버리기」(한 번에 한 장) · 「바닥 것 줍기」(제일 가까운 것 하나). 서버에 보내는 것은 없어요.
-- 버려도 되는 것: 아래 목록에 있는 2만 메소 밑 주문서만. 목록에 없는 것 · 잠긴 것 · 퀘스트 아이템은 안 건드려요. 게임이 물어보는 창을 띄우면 대신 누르지 않아요.
local CHEAP = {   -- 2027-01-02 시세 (메소)
    ["Cape Magic Def. Scroll: Lesser"] = 1799, ["Bottomwear DEF Scroll: Greater"] = 1999, ["Cape Weapon Def. Scroll: Greater"] = 3000,
    ["Hat Accuracy Scroll: Greater"] = 3999, ["Shield Accuracy Scroll: Greater"] = 3999, ["Two-handed Blunt Weapon Attack Scroll: Greater"] = 3999,
    ["One-Handed Axe Attack Scroll: Greater"] = 4000, ["Shoes Jump Scroll: Greater"] = 4999, ["One-Handed Sword Attack Scroll: Greater"] = 5000,
    ["One-Handed Blunt Weapon Attack Scroll: Greater"] = 5933, ["Hat Accuracy Scroll: Lesser"] = 11256, ["Topwear DEF Scroll: Lesser"] = 12000,
    ["Cape Magic Def. Scroll: Intermediate"] = 13999, ["Topwear HP Scroll: Intermediate"] = 15000, ["Shield DEF Scroll: Lesser"] = 17250,
    ["Overall Armor DEF Scroll: Intermediate"] = 18000, ["Cape Weapon Def. Scroll: Intermediate"] = 19499,
}
local LOOK_MS, WAIT_MS, WALK_MS, LOOT_MS = 300, 6000, 20000, 1000   -- 화면 고치기 · 버린 뒤 기다리기 · 걸어가서 줍기 · 줍기 누르는 간격

local TAB, PAN = "VCW 버리기", "버리기 시험"
core.ui.tab{ name = TAB, icon = "test-tube" }
local ui = {
    what = core.ui.static_text{ id = "what", label = "버릴 것", tab = TAB, panel = PAN, order = 1, text = "게임에 들어가면 보여요", style = "body" },
    drop = core.ui.button{ id = "drop", label = "1장 버리기", tab = TAB, panel = PAN, order = 2 },
    pick = core.ui.button{ id = "pick", label = "바닥 것 줍기", tab = TAB, panel = PAN, order = 3 },
    floor = core.ui.static_text{ id = "floor", label = "바닥", tab = TAB, panel = PAN, order = 4, text = "-", style = "muted" },
    out = core.ui.static_text{ id = "out", label = "결과", tab = TAB, panel = PAN, order = 5, text = "아직 안 해 봤어요", style = "heading" },
}
local st = { look_at = 0, job = nil, target = nil, shown = {} }

local function now() return core.get_system_time().epoch end
local function text(k, s) if st.shown[k] ~= s then st.shown[k] = s; ui[k]:set_text(s) end end
local function finish(s) st.job = nil; text("out", s); core.log("[VCW 버리기] " .. s) end
local function field(stage)
    if stage ~= core.stage.FIELD then return end
    local player, map = core.object_manager.get_local_player(), core.object_manager.get_current_map()
    if player and map and player:is_valid() then return player, map end
end
local function bag() return core.inventory.get_use_items() or {} end
local function count(id) local n = 0; for _, x in ipairs(bag()) do if x.id == id then n = n + (x.count or 1) end end return n end
-- 버려도 되는 것 가운데 제일 싼 것. 이름을 통째로 맞춰 봐요
local function cheapest()
    local best
    for _, x in ipairs(bag()) do
        local p = x.name and CHEAP[x.name]
        if p and x.tab_id == 2 and (x.position or 0) > 0 and (x.count or 0) > 0 and not x.is_protected and not x.is_quest_item and (not best or p < best.price) then
            best = { id = x.id, name = x.name, pos = x.position, n = x.count, price = p }
        end
    end
    return best
end
local function floor(map) return map:get_drops() or {} end
-- 게임이 띄운 묻는 창 (handle → 글). 무슨 말이 쓰여 있는지만 읽어요
local function asks()
    local out = {}
    pcall(function()
        for _, w in ipairs(core.game_ui.get_windows()) do
            local k = w:get_kind()
            if k == "message_box" or k == "dialog" then
                local s = {}
                for _, c in ipairs(w:get_controls() or {}) do local t = c:get_text(); if t and t ~= "" then s[#s + 1] = t end end
                out[w:get_handle() or 0] = table.concat(s, " / ")
            end
        end
    end)
    return out
end
local OWN = { [0] = "내 것으로 표시돼요", [1] = "파티 것으로 표시돼요", [4] = "파티 것으로 표시돼요" }

local function start_drop(player, map, t)
    local x, want = cheapest(), st.target
    if player:is_alive() == false then return finish("캐릭터가 죽어 있어요") end
    if not x then return finish("버려도 되는 싼 주문서가 가방에 없어요") end
    if not want or want.id ~= x.id then st.target = x; return finish("가방이 방금 바뀌었어요. 「버릴 것」을 보고 다시 눌러 주세요") end   -- 화면에 보인 것과 다른 것은 안 버려요
    local seen = {}
    for _, d in ipairs(floor(map)) do seen[d.unique_id] = true end
    st.job = { kind = "drop", at = t, id = x.id, name = x.name, had = count(x.id), seen = seen, asks = asks(), map = map:get_id() }
    text("out", x.name .. " 1장 버리는 중…")
    core.inventory.change_slot_position(2, x.pos, 0, 1)
end
local function watch_drop(map, t)
    local j = st.job
    if map:get_id() ~= j.map then return finish("버리는 중에 맵이 바뀌어서 모르겠어요. 봇을 멈추고 다시 해 주세요") end
    local left = count(j.id)
    for _, d in ipairs(floor(map)) do
        if d.id == j.id and not j.seen[d.unique_id] and left < j.had then
            return finish("버려졌어요 ✅ " .. j.name .. " " .. j.had .. "장 → " .. left .. "장, 바닥에 보여요 (" .. (OWN[d.own_type] or "아무나 주울 수 있어요") .. ")")
        end
    end
    for h, s in pairs(asks()) do if not j.asks[h] and not j.asked then j.asked = s end end
    if t - j.at < WAIT_MS then return end
    if j.asked then return finish("게임이 창을 띄웠어요 ⚠️ 「" .. j.asked .. "」 이 화면을 찍어 주세요 (저는 안 눌렀어요)") end
    if left < j.had then return finish("가방에서는 없어졌는데 바닥에 안 보여요 ⚠️ " .. j.name .. " " .. j.had .. "장 → " .. left .. "장") end
    finish("안 버려졌어요 ❌ " .. j.name .. " " .. left .. "장 그대로예요 (거래 제한 때문일 수 있어요)")
end

local function start_pick(player, map, t)
    if player:is_alive() == false then return finish("캐릭터가 죽어 있어요") end
    local me, best, far = player:get_position()
    for _, d in ipairs(floor(map)) do
        local w = math.abs(d.position.x - me.x) + math.abs(d.position.y - me.y)
        if not best or w < far then best, far = d, w end
    end
    if not best then return finish("이 계정이 주울 수 있는 것이 바닥에 안 보여요") end
    st.job = { kind = "pick", at = t, uid = best.unique_id, id = best.id, had = count(best.id), map = map:get_id(), loot_at = 0 }
    text("out", "바닥 것 주우러 가는 중…")
end
local function watch_pick(player, map, t)
    local j, drop = st.job, nil
    if map:get_id() ~= j.map then core.nav.stop(); return finish("줍는 중에 맵이 바뀌었어요") end
    if count(j.id) > j.had then core.nav.stop(); return finish("주웠어요 ✅") end
    for _, d in ipairs(floor(map)) do if d.unique_id == j.uid then drop = d end end
    if not drop then   -- 가방이 한 박자 늦을 수 있어서 조금 기다려요
        j.gone = j.gone or t
        if t - j.gone < 1500 then return end
        core.nav.stop(); return finish("바닥에서 없어졌는데 소비 칸은 안 늘었어요 (다른 칸 아이템이거나 다른 사람이 주웠어요)")
    end
    if t - j.at > WALK_MS then core.nav.stop(); return finish("못 주웠어요 ❌ 바닥에는 그대로 있어요") end
    local me = player:get_position()
    if math.abs(drop.position.x - me.x) <= 20 and drop.position.y - me.y >= -45 and drop.position.y - me.y <= 8 then
        if core.nav.is_active() then core.nav.stop() end
        if t - j.loot_at >= LOOT_MS then j.loot_at = t; core.input.loot() end
    elseif not core.nav.is_active() and t - (j.walk_at or 0) >= 2000 then
        j.walk_at = t
        local ok, why = core.nav.path_to(drop.position.x, drop.position.y)
        if not ok then core.log("[VCW 버리기] 걷기: " .. tostring(why)) end
    end
end

local function show(map)
    local x, n, people = cheapest(), #floor(map), 0
    st.target = x
    pcall(function() people = #map:get_players() end)
    text("what", x and (x.name .. " (" .. x.n .. "장 중 1장, 시세 " .. x.price .. "메소)") or "버려도 되는 싼 주문서가 없어요")
    text("floor", "이 계정이 주울 수 있는 것 " .. n .. "개 · 이 맵에 다른 유저 " .. people .. "명")
end

function on_tick(stage)
    local drop, pick = ui.drop:pressed(), ui.pick:pressed()
    local t = now()
    local player, map = field(stage)
    if not player then
        if st.job then finish("게임 밖으로 나가서 멈췄어요") elseif drop or pick then finish("게임 안에서만 할 수 있어요") end
        return
    end
    local ok, err = pcall(function()
        if st.job then
            if st.job.kind == "drop" then watch_drop(map, t) else watch_pick(player, map, t) end
        elseif drop then start_drop(player, map, t)
        elseif pick then start_pick(player, map, t)
        end
        if not st.job and t - st.look_at >= LOOK_MS then st.look_at = t; show(map) end
    end)
    if not ok then finish("오류: " .. tostring(err)) end
end
