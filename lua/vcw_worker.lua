plugin = {
    name = "VCW Worker",
    version = "0.7.0",
    author = "VCW",
    description = "VCW 워커 (VCW 육성 · 육성 1-1 같은 자기 프로필에 디유와 함께): 레벨 · 맵 · 채널 · 메소와 로그인 화면의 파란 창 문구와 행동 기록을 VCW에 보내고, 서버가 멈추라고 하면 게임을 꺼요. 전직 뒤 사냥터 레벨에는 서버 답대로 디유 경로 칸 바꾸기 · CC · 우리 봇끼리 파티를 해요 (걷기 · 사냥은 디유). 서버가 시키면 지금 설정을 새 프로필로 복사하고, 처음 한 번 자기 프로필로 바꿔요(사냥 중 맵 · CC 때는 안 바꿈). 디유의 채널 옮기기 두 개 · 디유 파티 · Violet Evasion을 강제로 꺼요(채널 · 파티는 서버가 나눠 줌). 로그인 · 생성 · 파란 창 누르기는 안 해요.",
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
-- 형 (2026-12-17) 0.3.0 사냥터: 판단은 서버(hunt.js), 워커는 답(hunt)대로만. 보내는 것은 직업 · 지금 설정 프로필 · 맵의 다른 사람 수와
--   그중 우리 봇(이 Violet 계정의 게임)이 아닌 수 · 파티 인원. 다른 사람 이름은 안 보내요. 하는 것: CC(core.change_channel, 막히면 20초 뒤 다시)
--   → 디유 경로 칸 바꾸기(디유가 그 맵으로 걸어감) → 같은 맵 · 채널 우리 봇끼리 파티(먼저 온 봇이 파티장).
-- 형 (2026-12-18) 0.4.0 채널 나눠 주기: 서버가 맵과 함께 채널(ch)을 정해요.
-- 형 (2026-12-18) 0.5.0 "CC 프로필은 싫다, 디유가 무거워서 껐다 켜다가 죽는다": 설정 프로필을 바꾸지 않아요. 디유를 켜 둔 채 CC하고, 맵은 디유 경로 칸
--   (형 15-7 JSON의 lua.classic_farm.farm_custom_route, "13-17: 10003051" 꼴) 하나만 core.set_setting으로 바꿔요 (형이 허락한 세 번째 디유 설정).
--   서버에는 지금 경로의 맵 번호(rt)만 보내요.
--   디유가 켜진 채로 바뀐 경로를 바로 따르는지는 시범 봇으로 확인해야 해요 (서버 최근 일의 "도착").
-- 형 (2026-12-18) 0.6.0 "하나가 바뀌면 모두가 바뀐다" · "서버가 프로필을 만들고 부여하세요": 같은 설정 프로필을 쓰는 게임은 설정이 같이 바뀌어요.
--   서버가 mk = "육성 1-1"이라고 답하면 지금 설정을 그 이름으로 복사해요 (core.profiles.save_as, Violet 안에서만. 서버로는 이름과 됐는지만).
--   사냥터 답은 그 프로필(hunt.pf)로 켜져 있을 때만 해요. 디유 원래 경로는 프로필 저장소(core.settings.storage)에 적어 둬서,
--   바뀐 경로가 프로필에 남아 다음 캐릭터가 물려받아도 원래대로 돌려요.
-- 형 (2026-12-18) 0.4.1: "워커를 켜면 디유의 저걸 강제로 끄게": 디유(classic_farm)의 채널 옮기기 두 개를 10초마다 보고 켜져 있으면 꺼요
--   (채널은 서버가 나눠 줘요). 경로는 형이 준 프로필 JSON(settings.lua.classic_farm.*) 그대로 core.set_setting. 이 두 값(과 0.5.0의 경로 칸)만 보고,
--   서버에는 껐다는 기록만 보내요 (디유의 다른 설정은 읽지도 보내지도 않아요). 프로필에 저장은 안 해서 켤 때마다 다시 꺼요.
-- 형 (2026-12-18) 0.6.1 "육성에서 그걸 끄는 것도 너가 해야지": 디유 파티(own_party)와 Violet Evasion(autos.evasion.type = 1 Disable)도 같은 방법으로 꺼요.
--   Evasion의 GM 칸(evade_gm)은 형이 말한 적이 없어서 안 건드려요.
-- 형 (2026-12-18) 0.6.2 "껐다 켜지 않아도 프로필을 붙일 수 있잖아요": 서버가 sw = "육성 1-1"이라고 답하면 게임을 안 끄고 그 프로필로 바꿔요 (처음 한 번).
--   바꾸면 디유와 이 루아가 한 번 다시 켜져서, 마을에 있을 때 바꾸고 10분 동안 마을에 안 가면 그 자리에서 바꿔요.
-- 형 (2026-12-18) 0.6.4 "퀘스트를 껐더니 사냥도 꺼져요": 디유 auto_quest는 사냥까지 같이 켜는 스위치였어요. 0.6.3이 끈 뒤 봇 9개의 경험치가 멈췄어요.
--   그래서 이제 안 끄고, 0.6.3이 꺼 둔 값(auto_quest · quest_stops)이 남아 있으면 다시 켜요. auto_quest를 끄는 코드는 다시 넣지 말 것.
-- 형 (2026-12-18) 0.6.5 "이걸 껐어야 했어, 첫 전직 후 내가 고르지 않은 퀘스트도 하기": 그 스위치(quests_after_island) 하나만 꺼요.
--   디유 설명: 끄면 첫 전직 후에는 고른 퀘스트 체인과 이벤트 퀘스트만 진행. 전직 전 섬 퀘스트와 사냥은 그대로예요.
-- 형 (2026-12-18) 0.6.6 "걔네들 퀘스트와 사냥실행이 꺼져 있었어": 0.6.3이 끈 때(14:06) 복사한 자기 프로필에 꺼진 값이 저장돼 있었어요.
--   설정 프로필을 바꿔도 이 루아는 다시 켜지지 않아서(실제 기록) 2분 살피기가 이미 끝나 있었고, 봇 네 개가 서 있었어요. 이제 프로필이 바뀔 때마다 다시 2분 살펴요.

-- 형 (2026-12-18) 0.6.7 "디유의 채널설정을 우리가 끄다보니 생기는 문제": 1차 전직 전에는 채널 옮기기 두 개를 켜서 디유가 채널을 나누고, 전직 뒤에는 예전처럼 꺼요.
--   지금 어느 쪽인지는 서버가 답(dch)으로 정해요: 자기 설정 프로필로 켜진, 전직 전 봇에만 true. 답을 받기 전과 로그인 화면에서는 꺼 둬요.
-- 형 (2026-12-20) 0.7.0 "내 봇들끼리 파티를 2~3인, 자꾸 탈퇴하고 서로 파티를 만들고 충돌하는 일은 없었으면": 파티장은 서버가 하나만 정해요 (hunt.lead).
--   초대는 파티장만, 서버가 알려 준 봇(inv: 같은 맵 · 채널에 와 있고 파티가 없는 우리 봇)에게만. 안 받으면 20초 → 40초 → … 5분으로 뜸하게.
--   우리 봇이어도 파티장이 아닌 봇의 초대는 거절. 파티원이 상점 · 다른 채널에 가도 안 나가요. 나가는 것은 서버가 정한 파티장이 내 파티에 없을 때뿐이고,
--   1분 넘게 이어질 때만, 5분에 한 번까지. 게임 안 파티장이 다른 우리 봇이면 나가지 않고 파티장만 넘겨요. 모르는 사람이 들어와 있으면 파티장이 1분 뒤 내보내요.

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

local ACT_MS   = 2000          -- 사냥터: 서버 답대로 할 일이 있는지 보는 간격
local ODD_MS = 60000           -- 파티: 어긋난 것이 이만큼 이어져야 손대요 (나가기 · 모르는 사람 내보내기)
local LEAVE_MS = 300000        -- 파티: 나가기는 이만큼에 한 번까지
local INVITE_MS, INVITE_MAX = 20000, 300000   -- 파티: 안 받는 봇을 다시 초대하는 간격 (두 배씩, 최대 5분)
local CC_TRY_MS = 20000        -- 사냥터: change_channel이 거절되면(싸우는 중 등) 다시 해 보는 간격
local CC_WAIT_MS = 15000       -- 사냥터: 받아들여진 CC가 닿기를 기다리는 시간 (그동안 다시 안 보냄)
local ROUTE    = "lua.classic_farm.farm_custom_route"   -- 0.5.0: 디유 경로 칸
local ROUTE_MS = 10000         -- 0.5.0: 경로 칸이 그대로인지 보는 간격
local KEEP_OLD, KEEP_OUR = "vcw_worker.route_old", "vcw_worker.route_our"   -- 0.6.0: 디유 원래 경로 · 우리가 넣은 경로 (프로필 저장소)
local FORCE    = {             -- 형이 강제로 맞추라고 한 설정 (0.4.1 채널 옮기기 · 0.6.1 디유 파티 · Evasion). 이것만 보고 이것만 바꿔요
    { "lua.classic_farm.channel_hop_crowded", false, true }, { "lua.classic_farm.channel_spread_own", false, true },   -- 0.6.7: 셋째 칸 true = 서버가 켜라고 하면(dch, 1차 전직 전) 켜요
    { "lua.classic_farm.own_party", false }, { "autos.evasion.type", 1 },   -- 1 = Disable
    { "lua.classic_farm.quests_after_island", false },   -- 0.6.5: 첫 전직 후 내가 고르지 않은 퀘스트도 하기
}
local QUEST = { "lua.classic_farm.auto_quest", "lua.classic_farm.quest_stops" }   -- 0.6.4: 0.6.3이 꺼 둔 것 되돌리기
local QUEST_MS = 120000                                     -- 0.6.4: 켜진 뒤(0.6.6: 프로필이 바뀐 뒤에도) 이만큼만 봐요 (디유가 늦게 켜져도). 그 뒤 형이 손으로 끈 것은 그대로
local KEEP_QUEST = "vcw_worker.off_"                        -- 0.6.3이 껐다는 표시 (프로필 저장소)
local TOWN_WAIT_MS = 600000   -- 0.6.2: 자기 프로필로 바꾸려고 마을을 기다리는 시간
local SWITCH_MS = 30000        -- 0.6.2: 프로필 바꾸기가 거절되면(바꾸는 중 등) 다시 해 보는 간격
local FORCE_MS = 10000         -- 다시 켜졌는지 보는 간격
local st = { next_at = 0, busy = false, stops = 0, warned = {}, stage = nil, box = nil, rec = true, lines = {}, map = nil, look_at = 0, snap_at = 0, hit_at = 0, act_at = 0, cc_at = 0, inv_at = 0, force_at = 0, quest_at = 0, rt_at = 0, rt_to = nil, made = {}, sw = nil, sw_since = 0, sw_at = 0, odd = {}, asked = {}, known = {}, left_at = 0, pro_at = 0 }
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

local function get_route() local got, v = pcall(core.get_setting, ROUTE); if got and type(v) == "string" then return v end end
local function ours(cur) return cur ~= nil and cur == core.settings.storage.get(KEEP_OUR) end
local function make_profile(name)   -- 0.6.0: 지금 설정을 새 설정 프로필로 복사 (이미 있거나 사냥터 경로가 들어 있으면 안 해요)
    if st.made[name] or ours(get_route()) then return end
    for _, x in ipairs(core.profiles.list() or {}) do if x.name == name then return end end
    local ran, ok = pcall(core.profiles.save_as, name)
    ok = ran and ok == true
    st.made[name] = ok or nil
    rec("mk", { p = name, ok = ok })
    if ok then log("설정 프로필 '" .. name .. "' 만들기를 보냈어요") else core.log_warning("[VCW 워커] 설정 프로필 '" .. name .. "'을 못 만들었어요") end
end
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
            pcall(function()   -- 사냥터 (0.3.0)
                b.job = p:get_job()
                b.rt = tonumber(string.match(get_route() or "", "^%d+%-%d+: (%d+)$"))   -- 디유 경로 칸이 맵 하나일 때만 그 번호 (0.5.0)
                local pf = core.profiles.get_active(); b.pf = pf and pf.name or nil
                local mine, sx, pl = {}, 0, map and map:is_valid() and map:get_players() or {}
                for _, x in ipairs(core.get_active_sessions() or {}) do if x.character_name then mine[string.lower(x.character_name)] = true end end
                for _, x in ipairs(pl) do if not mine[string.lower(tostring(x.name))] then sx = sx + 1 end end
                b.pl, b.sx, b.pt, b.pb = #pl, sx, #(core.party.get_members() or {}), core.party.is_party_leader()
            end)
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
        st.hunt = type(data.hunt) == "table" and data.hunt or nil
        if type(data.dch) == "boolean" and data.dch ~= (st.dch == true) then st.dch, st.force_at = data.dch, 0 end
        local sw = type(data.sw) == "string" and data.sw ~= "" and data.sw or nil
        if sw ~= st.sw then st.sw, st.sw_since = sw, now() end
        if type(data.mk) == "string" and data.mk ~= "" then make_profile(data.mk) end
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

-- ---------- 사냥터 (0.6.0): 서버 답 hunt = { pf, route, map, ch, lead, group, why } 또는 { back = true, why } ----------
local function low(s) return string.lower(tostring(s or "")) end
local function set_route(t, want, why)   -- 디유 경로 칸만 바꿔요 (디유는 켜진 채로). 이미 같으면 그대로
    if st.rt_to == want and t < st.rt_at then return end
    st.rt_to, st.rt_at = want, t + ROUTE_MS
    local cur = get_route()
    if cur == want then return end
    if cur == nil then return warn_once("route", "디유 경로 칸이 안 보여요 (디유가 꺼져 있나요?)") end
    local store, old = core.settings.storage, not ours(cur)
    if old then store.set(KEEP_OLD, cur) end
    local ran, ok = pcall(core.set_setting, ROUTE, want)
    ok = ran and ok == true
    if ok then store.set(KEEP_OUR, want) end
    rec("route", { m = tonumber(string.match(want, ": (%d+)$")), ok = ok })
    if ok then log("디유 경로 바꿈 (" .. tostring(why) .. ")") else warn_once("route", "디유 경로 칸을 못 바꿨어요") end
end
-- 우리 봇끼리 파티 (0.7.0): 서버 답 lead(파티장) · group(파티의 다른 봇) · inv(지금 초대할 봇). 예전 서버는 inv가 없어서 group으로
local function odd(t, key, yes)   -- yes가 ODD_MS 동안 이어졌는지 (잠깐 어긋난 것으로는 아무것도 안 해요)
    if not yes then st.odd[key] = nil return false end
    st.odd[key] = st.odd[key] or t
    return t - st.odd[key] >= ODD_MS
end
local function party(t, h)
    local p = player()
    if not p or not h.lead then return end
    local me, lead, crew, inside, here, boss, stranger = low(p:get_name()), low(h.lead), {}, {}, {}, nil, nil
    for _, n in ipairs(h.group or {}) do crew[low(n)] = true; st.known[low(n)] = true end   -- known: 이번에 켜진 뒤 파티였던 우리 봇 (튕겨서 잠깐 없어도 안 내보내요)
    for _, s in ipairs(core.get_active_sessions() or {}) do if s.character_name then st.known[low(s.character_name)] = true end end
    local list = core.party.get_members() or {}
    for _, m in ipairs(list) do
        local n = low(m.name)
        inside[n] = true
        here[n] = not (type(m.channel) == "number" and m.channel < 0)   -- 접속이 끊긴 파티원은 채널이 음수
        if m.is_boss then boss = n end
        if n ~= me and not crew[n] and (not st.known[n] or #list >= 6) then stranger = m.name end   -- 6명이 꽉 찼으면 지금 파티가 아닌 우리 봇도
    end
    local joined = #list > 0
    if joined and boss == me and lead ~= me and inside[lead] then   -- 파티는 그대로, 파티장만 넘겨요
        if here[lead] and t >= st.pro_at then st.pro_at = t + 30000; core.party.promote(h.lead); rec("pty", { a = "promote" }) end
        return
    end
    local missing = false
    for _, n in ipairs(h.group or {}) do if not inside[low(n)] then missing = true end end
    local wrong = joined and (lead ~= me and not inside[lead] or lead == me and boss ~= me and missing and not crew[boss or ""])
    if odd(t, "leave", wrong) and t >= st.left_at + LEAVE_MS then
        st.left_at = t; st.odd = {}
        core.party.leave(); rec("pty", { a = "leave" }); log("파티 나감 (파티장 " .. tostring(h.lead) .. "의 파티로 옮겨요)")
        return
    end
    if lead ~= me or (joined and boss ~= me) then return end
    if odd(t, "kick", stranger ~= nil) then st.odd.kick = nil; core.party.kick(stranger); rec("pty", { a = "kick" }) return end
    if t < st.inv_at then return end
    for _, n in ipairs(h.inv or h.group or {}) do
        local k = low(n)
        local x = st.asked[k] or { at = 0, n = 0 }
        if inside[k] then st.asked[k] = nil
        elseif t >= x.at then
            st.asked[k] = { n = x.n + 1, at = t + math.min(INVITE_MS * 2 ^ x.n, INVITE_MAX) }
            st.inv_at = t + 5000
            core.party.invite(n); rec("pty", { a = "invite" })
            return
        end
    end
end
local function hunt(t)
    local h = st.hunt
    if not h or t < st.act_at then return end
    st.act_at = t + ACT_MS
    if h.back then   -- 우리가 넣은 경로일 때만 원래 글로
        local old = core.settings.storage.get(KEEP_OLD)
        if type(old) == "string" and ours(get_route()) then set_route(t, old, "원래대로, " .. tostring(h.why)) end
        return
    end
    local pf = core.profiles.get_active()
    if h.pf and not (pf and pf.name == h.pf) then return end   -- 같이 쓰는 프로필이면 안 건드려요
    local ch = core.get_channel_id()
    local away = h.ch and ch and h.ch ~= ch
    if away and t >= st.cc_at then   -- 정한 채널로 (경로를 바꾸기 전에 한 번, 막히면 걷는 동안 다시)
        local ok = core.change_channel(h.ch)
        st.cc_at = t + (ok and CC_WAIT_MS or CC_TRY_MS)
        rec("cc", { ch = h.ch, ok = ok })
        if ok then log("CC → " .. h.ch .. " (" .. tostring(h.why) .. ")") end
    end
    if type(h.route) == "string" and string.match(h.route, "^%d+%-%d+: %d+$") then set_route(t, h.route, h.why) end
    party(t, h)   -- 채널이 아직 달라도: 나갈지 · 넘길지는 봐요 (초대는 서버가 같은 맵 · 채널일 때만 시켜요)
end
local function attach(t)   -- 0.6.2: 자기 설정 프로필로 (게임은 안 꺼요). 바뀌면 이 루아도 다시 켜지고, 서버는 더 안 시켜요
    if not st.sw or t < st.sw_at then return end
    local pf = core.profiles.get_active()
    if pf and pf.name == st.sw then st.sw = nil return end
    local map = core.object_manager.get_current_map()
    local town = map and map:is_valid() and map:is_town()
    if not town and t - st.sw_since < TOWN_WAIT_MS then return end
    st.sw_at = t + SWITCH_MS
    local ok = core.profiles.switch(st.sw) == true
    rec("sw", { p = st.sw, m = st.map, ok = ok })
    if ok then log("설정 프로필 → " .. st.sw .. (town and " (마을)" or " (10분 동안 마을에 안 감)")) end
end
-- 파티 초대: 서버가 정한 파티장(우리 봇)이면 받고, 파티장이 아닌 우리 봇이면 거절(초대가 엇갈릴 때), 다른 사람은 그대로 둬요 (nil = 게임 · 다른 스크립트가 하던 대로)
function on_party_invite(inviter)
    local h = st.hunt
    if h and h.lead and low(inviter) == low(h.lead) then rec("pty", { a = "join" }); return true end
    for _, n in ipairs(h and h.group or {}) do if low(n) == low(inviter) then return false end end
    return nil
end

-- 강제로 맞출 설정 (디유가 꺼져 있으면 디유 값은 없어서 그냥 지나가요)
local function force(t)
    if t < st.force_at then return end
    st.force_at = t + FORCE_MS
    for _, f in ipairs(FORCE) do
        local path, want = f[1], f[2]
        if f[3] and st.dch then want = true end
        local got, v = pcall(core.get_setting, path)
        if got and type(v) == type(want) and v ~= want then
            local key = path == "autos.evasion.type" and "evasion" or string.match(path, "[^.]+$")
            local ran, ok = pcall(core.set_setting, path, want)
            ok = ran and ok == true
            rec("dieu", { s = key, a = want == true and "on" or nil, ok = ok })
            if ok then log(key .. (want == true and " 켬" or " 끔")) else warn_once("force" .. key, key .. "를 못 바꿨어요") end
        end
    end
end

-- 0.6.3이 꺼 둔 디유 auto_quest(= 사냥도 멈춤) · quest_stops를 다시 켜요 (0.6.4). 끄는 일은 안 해요
local function quest(t)
    local pf = core.profiles.get_active()
    local name = pf and pf.name or ""
    if name ~= st.quest_pf then st.quest_pf, st.quest_end, st.quest_at = name, t + QUEST_MS, 0 end   -- 처음 켜질 때와 프로필이 바뀔 때마다
    if t < st.quest_at or t > st.quest_end then return end
    st.quest_at = t + FORCE_MS
    local store = core.settings.storage
    for i, path in ipairs(QUEST) do
        local key = string.match(path, "[^.]+$")
        local got, v = pcall(core.get_setting, path)
        if got and v == false and (i == 1 or store.get(KEEP_QUEST .. key)) then
            local ran, ok = pcall(core.set_setting, path, true)
            ok = ran and ok == true
            rec("dieu", { s = key, a = "on", ok = ok })
            if ok then store.delete(KEEP_QUEST .. key); log(key .. " 다시 켬") else warn_once("quest" .. key, key .. "를 못 켰어요") end
        end
    end
end

function on_tick(stage)
    local t = now()
    force(t)
    look(stage, t)
    if stage == core.stage.FIELD then quest(t); attach(t); hunt(t) end
    st.stage = stage
    if st.busy or t < st.next_at then return end
    st.next_at = t + EVERY_MS
    if TOKEN == "" then return warn_once("cfg", "CONFIG의 TOKEN을 넣어 주세요") end
    local me = core.game_profiles.get_current()
    if not me then return warn_once("noprof", "Violet 게임 프로필로 켠 게임이 아니에요 (보고 안 함)") end
    if not st.started then st.started = true; log("v" .. VERSION .. " 프로필 " .. tostring(me.name) .. " 보고 시작") end
    report(stage, me)
end
