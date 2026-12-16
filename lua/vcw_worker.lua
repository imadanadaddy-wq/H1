plugin = {
    name = "VCW Worker",
    version = "0.2.1",
    author = "VCW",
    description = "VCW 워커 (육성 프로필에 스피어맨과 함께): 레벨 · 맵 · 채널 · 메소와 로그인 화면의 파란 창 문구와 행동 기록(맵 · NPC · 창 · 레벨 · 죽음 · 1분 기록)을 VCW에 보내고, 차례가 끝났거나 NEW가 15를 찍었거나 확인 필요 · 격리라서 서버가 멈추라고 하면 게임을 꺼요. 캐릭터를 움직이거나 로그인 · 생성하지 않고, 파란 창도 누르지 않아요 (읽기만).",
    load = true,
}
local VERSION = plugin.version   -- 불러올 때 붙잡아 둠 (2026-12-17: 게임이 닫힐 때 보고에 다른 버전 값이 실려 온 적이 있어서)

-- ============================ CONFIG ============================
local SERVER   = "https://vcw.up.railway.app"
local TOKEN    = ""            -- 루아 토큰 (리포에는 비워 둠, 형 PC 사본에만 들어감)
local EVERY_MS = 15000         -- 보고 간격
local STOP_AFTER = 2           -- 멈추라는 답이 이만큼 이어지면 끔 (한 번의 엇갈림으로 끄지 않게)
local SNAP_MS  = 60000         -- 행동 기록: 1분마다 레벨 · 경험치 · 메소 · 맵 · HP/MP
local LOOK_MS  = 500           -- 행동 기록: 맵 · 단계가 바뀌었는지 보는 간격
local LOG_MAX  = 120           -- 행동 기록: 못 보낸 줄은 이만큼까지만 들고 있어요
-- ================================================================
-- 보내는 것: 이 게임의 Violet 게임 프로필 id, 단계, 레벨, 맵 id, 채널, 메소, 캐릭터 이름, 로그인 화면 파란 창 문구. 계정 · 비번은 보내지 않아요.
-- 형 (2026-12-17): 계정이 정지되면 로그인 화면에 파란 창이 떠요 → 문구를 VCW로 보내면 서버가 격리 문구와 맞춰 격리하거나 "확인 필요"로 둬요.
-- 형 (2026-12-17) 0.2.1 행동 기록: 꺼짐 원인 · 사냥 · 메소 · 성장 통계용. 바뀔 때만 한 줄씩 들고 있다가 15초 보고에 붙여요 (요청 수는 그대로).
--   적는 것: 맵 이동, 게임 단계, NPC 대화 · 알림창 · 창 열림/닫힘, 레벨 업, 죽음, 큰 피해(HP 50% 아래), 회피 동작(사람 수만), 1분 기록.
--   안 적는 것: 다른 사람 이름 · 채팅(초대 · 거래 알림창 글도 빼요), 계정. 읽기만 하고 아무것도 누르거나 바꾸지 않아요. 서버가 rec=false로 답하면 안 적어요.

local json = {}
do
    local esc = { ['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f', ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t' }
    local function enc(v)
        local t = type(v)
        if t == "nil" then return "null" end
        if t == "boolean" then return v and "true" or "false" end
        if t == "number" then if v ~= v or v == math.huge or v == -math.huge then return "null" end return string.format("%.14g", v) end
        if t == "string" then return '"' .. v:gsub('[%c"\\]', function(c) return esc[c] or string.format("\\u%04x", c:byte()) end) .. '"' end
        if t == "table" then
            if #v > 0 or next(v) == nil then
                local out = {}
                for i = 1, #v do out[i] = enc(v[i]) end
                return "[" .. table.concat(out, ",") .. "]"
            end
            local out = {}
            for k, x in pairs(v) do out[#out + 1] = enc(tostring(k)) .. ":" .. enc(x) end
            return "{" .. table.concat(out, ",") .. "}"
        end
        return "null"
    end
    local function skip(s, i) return (s:find("[^ \t\r\n]", i)) or #s + 1 end
    local parse
    local function str(s, i)
        local out, j = {}, i + 1
        while true do
            local c = s:sub(j, j)
            if c == "" then error("json: unterminated string") end
            if c == '"' then return table.concat(out), j + 1 end
            if c == "\\" then
                local d = s:sub(j + 1, j + 1)
                local map = { b = "\b", f = "\f", n = "\n", r = "\r", t = "\t" }
                if d == "u" then
                    local n = tonumber(s:sub(j + 2, j + 5), 16) or 63
                    if n < 128 then out[#out + 1] = string.char(n)
                    elseif n < 2048 then out[#out + 1] = string.char(192 + math.floor(n / 64), 128 + n % 64)
                    else out[#out + 1] = string.char(224 + math.floor(n / 4096), 128 + math.floor(n / 64) % 64, 128 + n % 64) end
                    j = j + 6
                else out[#out + 1] = map[d] or d; j = j + 2 end
            else out[#out + 1] = c; j = j + 1 end
        end
    end
    parse = function(s, i)
        i = skip(s, i)
        local c = s:sub(i, i)
        if c == "{" then
            local o = {}
            i = skip(s, i + 1)
            if s:sub(i, i) == "}" then return o, i + 1 end
            while true do
                local k; k, i = str(s, skip(s, i))
                i = skip(s, i)
                if s:sub(i, i) ~= ":" then error("json: expected ':'") end
                o[k], i = parse(s, i + 1)
                i = skip(s, i)
                local d = s:sub(i, i)
                if d == "}" then return o, i + 1 end
                if d ~= "," then error("json: expected ','") end
                i = i + 1
            end
        elseif c == "[" then
            local a = {}
            i = skip(s, i + 1)
            if s:sub(i, i) == "]" then return a, i + 1 end
            while true do
                a[#a + 1], i = parse(s, i)
                i = skip(s, i)
                local d = s:sub(i, i)
                if d == "]" then return a, i + 1 end
                if d ~= "," then error("json: expected ','") end
                i = i + 1
            end
        elseif c == '"' then return str(s, i)
        elseif s:sub(i, i + 3) == "true" then return true, i + 4
        elseif s:sub(i, i + 4) == "false" then return false, i + 5
        elseif s:sub(i, i + 3) == "null" then return nil, i + 4 end
        local num = s:match("^-?%d+%.?%d*[eE]?[-+]?%d*", i)
        if not num or num == "" then error("json: bad value at " .. i) end
        return tonumber(num), i + #num
    end
    json.encode = enc
    json.decode = function(s) return (parse(s, 1)) end
end

local st = { next_at = 0, busy = false, stops = 0, warned = {}, stage = nil, box = nil, rec = true, lines = {}, map = nil, look_at = 0, snap_at = 0, hit_at = 0 }
local function now() return core.get_system_time().epoch end
local function log(m) core.log("[VCW 워커] " .. m) end
local function warn_once(k, m) if not st.warned[k] then st.warned[k] = true; core.log_warning("[VCW 워커] " .. m) end end

-- ---------- 행동 기록 ----------
local function rec(k, t)
    if not st.rec then return end
    local L = st.lines
    if st.busy and #L >= LOG_MAX * 2 then return end          -- 보내는 중엔 앞을 자르지 않아요 (보낸 만큼만 지우려고)
    t = t or {}; t.k = k; t.t = now()
    L[#L + 1] = t
    if not st.busy and #L > LOG_MAX then table.remove(L, 1) end
end
local function pct(a, b) if type(a) == "number" and type(b) == "number" and b > 0 then return math.floor(a * 100 / b + 0.5) end end
local function player() local p = core.object_manager.get_local_player(); if p and p:is_valid() then return p end end
local STAGE = {}
for k, v in pairs(core.stage) do STAGE[v] = string.lower(k) end
local function snap(p)
    local s = { lv = p:get_level(), exp = p:get_exp(), ep = p:get_exp_percent(), meso = p:get_meso(), m = st.map,
                hp = pct(p:get_health(), p:get_max_health()), mp = pct(p:get_mana(), p:get_max_mana()) }
    local ok, ss = pcall(p.get_session_stats, p)
    if ok and type(ss) == "table" then s.mg, s.eg = ss.meso_gained, ss.exp_gained end
    rec("s", s)
end
local function look(stage, t)                                -- 맵 · 단계가 바뀌면 한 줄, 필드에선 1분마다 기록 한 줄
    if stage ~= st.stage then rec("st", { s = STAGE[stage] or tostring(stage) }) end
    if stage ~= core.stage.FIELD or t < st.look_at then return end
    st.look_at = t + LOOK_MS
    local map = core.object_manager.get_current_map()
    local id = map and map:is_valid() and map:get_id() or nil
    if id and id ~= st.map then rec("map", { m = id, from = st.map }); st.map = id end
    if t >= st.snap_at then
        local p = player()
        if p then st.snap_at = t + SNAP_MS; pcall(snap, p) end
    end
end
local WIN = { npc_chat = true, message_box = true, shop = true, storage = true, trade = true, dialog = true, ui_window = true }
function on_level_up(level) rec("lv", { lv = level }) end
function on_death() rec("die", { m = st.map }) end
function on_damage_taken(amount)
    local t = now()
    if t < st.hit_at then return end
    local p = player(); local hp = p and pct(p:get_health(), p:get_max_health())
    if hp and hp < 50 then st.hit_at = t + 10000; rec("hit", { d = amount, hp = hp }) end
end
function on_window_open(w)
    local ok, kind = pcall(function() return w:get_kind() end)
    if not ok or not WIN[kind] then return end
    local ok2, ui = pcall(function() return w:get_ui_type() end)
    rec("win", { w = kind, u = ok2 and ui or nil })
end
function on_window_close(w) if type(w) == "table" and WIN[w.kind] then rec("winx", { w = w.kind, u = w.ui_type }) end end
local function evasion(e, n) rec("eva", { e = e, n = n }); st.next_at = 0 end   -- 회피 동작이 시작되기 전에 바로 보내요 (누가 있었는지는 안 적음)
function on_evasion(names) evasion("players", type(names) == "table" and #names or nil) end
function on_force_evasion() evasion("force") end
function on_gm_evasion() evasion("gm") end
local PRIVATE = { "invit", "trade", "party", "guild", "buddy", "friend", "whisper" }   -- 다른 사람 이름이 들어가는 알림창
local function private(text) local l = string.lower(text); for _, w in ipairs(PRIVATE) do if string.find(l, w, 1, true) then return true end end return false end

local function report(stage, me)
    local b = { profile_id = me.id, v = VERSION, stage = stage == core.stage.FIELD and "field" or stage == core.stage.LOGIN and "login" or "other" }
    local box = st.box
    if box then b.box = box end
    if stage == core.stage.FIELD then
        local p = core.object_manager.get_local_player()
        if p and p:is_valid() then
            b.level, b.meso, b.char = p:get_level(), p:get_meso(), p:get_name()
            local map = core.object_manager.get_current_map()
            if map and map:is_valid() then b.map = map:get_id() end
            b.ch = core.get_channel_id()
        end
    end
    local n = #st.lines
    if n > 0 then b.log = st.lines; b.now = now() end
    st.busy = true
    core.http.post(SERVER .. "/api/lua/worker", json.encode(b), "application/json", { ["Authorization"] = "Bearer " .. TOKEN }, function(resp)
        st.busy = false
        if resp.status == 200 and n > 0 then local rest = {}; for i = n + 1, #st.lines do rest[#rest + 1] = st.lines[i] end; st.lines = rest end   -- 보낸 줄만 지워요
        if resp.status ~= 200 then return warn_once("http" .. tostring(resp.status), "서버 답 " .. tostring(resp.status) .. " " .. string.sub(tostring(resp.body), 1, 100)) end
        st.warned = {}
        if box and st.box == box then st.box = nil end   -- 보낸 파란 창은 지워요 (실패하면 다음에 다시)
        local ok, data = pcall(json.decode, resp.body)
        if not ok or type(data) ~= "table" then return core.log_error("[VCW 워커] 서버 답을 못 읽었어요") end
        if data.rec == false and st.rec then st.rec = false; st.lines = {}; log("행동 기록 끔 (서버)") elseif data.rec == true and not st.rec then st.rec = true; log("행동 기록 켬 (서버)") end
        if data.cmd == "stop" then
            st.stops = st.stops + 1
            log("서버: 멈춤 (" .. tostring(data.why) .. ") " .. st.stops .. "/" .. STOP_AFTER)
            if st.stops >= STOP_AFTER then
                core.log_warning("[VCW 워커] 게임을 꺼요: " .. tostring(data.why))
                core.terminate()
            end
        else
            st.stops = 0
            if data.note and data.note ~= st.note then st.note = data.note; log(data.note) end
        end
    end)
end

-- 로그인 화면(필드 밖)의 파란 창 문구는 따로 보내고(정지 확인), NPC 대화 · 알림창은 행동 기록에 한 줄. 누르지 않고 그대로 둬요 (nil = 다른 스크립트 · Violet이 하던 대로)
function on_dialog(dialog)
    if type(dialog) ~= "table" then return nil end
    local text = type(dialog.text) == "string" and dialog.text or ""
    if dialog.kind == "bluebox" and st.stage ~= core.stage.FIELD and text ~= "" then
        st.box = string.sub(text, 1, 300)
        st.next_at = 0
        log("로그인 화면 파란 창을 VCW로 보내요")
    end
    rec(dialog.kind == "npc" and "npc" or "box", { npc = dialog.npc_id, ty = dialog.type, x = private(text) and "(초대 · 거래 등 알림)" or string.sub(text, 1, 80) })
    return nil
end

function on_tick(stage)
    local t = now()
    look(stage, t)
    st.stage = stage
    if st.busy or t < st.next_at then return end
    st.next_at = t + EVERY_MS
    if TOKEN == "" then return warn_once("cfg", "CONFIG의 TOKEN을 넣어 주세요") end
    local me = core.game_profiles.get_current()
    if not me then return warn_once("noprof", "Violet 게임 프로필로 켠 게임이 아니에요 (보고 안 함)") end
    if not st.started then st.started = true; log("v" .. VERSION .. " 프로필 " .. tostring(me.name) .. " 보고 시작") end
    report(stage, me)
end
