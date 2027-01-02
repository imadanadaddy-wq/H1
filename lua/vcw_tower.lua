plugin = {
    name = "VCW Tower",
    version = "0.15.1",
    author = "VCW",
    description = "VCW 타워 (모든 게임에 똑같은 파일 하나): VCW 서버에 연락하고 받은 일만 해요 (프록시 · 이름 · 설정 프로필 맞추기, 이 PC에서 다음 게임 켜기, 끄기). PC 번호는 서버가 알아요.",
    load = true,
}
local VERSION = plugin.version

-- ============================ CONFIG ============================
local SERVER   = "https://vcw.up.railway.app"
local TOKEN    = ""            -- 루아 토큰 (VCW 화면의 「타워 루아 받기」로 받으면 채워져 와요)
local EVERY_MS = 10000         -- 서버에 묻는 간격 (짧은 연락. 목록 전체는 서버가 달라고 할 때만)
local OP_GAP   = 1200          -- Violet: 요청은 한 번에 5개, 그 뒤 1초에 1개
local BAG_MS   = 60000         -- 메소 · 가방을 보내는 간격
local PEEK_MS  = 250           -- 맵 · 채널이 바뀌었는지 보는 간격 (서버에 묻는 것이 아니에요)
local RUSH_MS  = 1000          -- 거탐 · 맵 바뀜은 EVERY_MS를 안 기다리고 바로 보내요. 그래도 이 간격보다 자주는 안 보내요
-- ================================================================
-- 늘 보내는 것: 이 게임의 프로필 id · 캐릭터 이름 · 레벨 · 맵 · 채널, Violet 계정 번호(다른 계정과 안 섞이게), 지난 일의 결과.
-- 서버가 달라고 할 때만: 게임 프로필(id · 이름 · 켜짐 · 프록시 id · 설정 프로필 id · 자동 다시 켜기), 프록시(id · 주소 · 포트), 설정 프로필(id · 이름), 켜진 게임(프로필 id · 레벨 · 맵 · 캐릭터 이름).
-- 0.9.0: Violet 화면의 「영구 정지」 표시도 찾아요. 설명서에 없는 칸이라, 모르는 칸은 이름만 보내고 정지 · 상태처럼 보이는 칸만 값을 보내요 (메일 · 비번 · 로그인 같은 칸은 이름도 값도 안 보내요).
-- 받는 것: set(그 프로필의 프록시 · 이름 · 설정 프로필 · 자동 다시 켜기 바꾸기) · launch(켜기, 이 PC에서) · terminate(끄기) · norelaunch(Violet 자동 다시 켜기 끄기) · delete(형이 VCW에서 지우라고 한 밴 확정 계정의 프로필 지우기, 이름이 BAN으로 시작할 때만).
-- 0.10.0: 1분에 한 번 이 캐릭터의 메소 · 크리티컬 확률 · 가방(아이템 번호 · 이름 · 개수, 장비는 남은 업그레이드 · 붙은 옵션까지)도 보내요. 읽기만 하고 아이템은 안 건드려요.
-- 0.11.0: 거탐 창이 뜨고 닫힌 때, 맵 · 채널이 바뀐 때, GM 의심 알림이 몇 초 전이었는지도 보내요 (밴되기 직전에 무슨 일이 있었는지 보려고). 보기만 하고 거탐을 풀거나 피하지는 않아요.
-- 0.12.0: 지금 맵에 다른 유저가 몇 명 있는지(숫자만)도 보내요. 사냥터 혼잡도를 보려고요
-- 0.13.0: 어느 퀘스트를 언제 시작하고 끝냈는지(퀘스트 번호 · 이름)도 보내요. 상태를 읽기만 하고 퀘스트를 받거나 끝내지 않아요
-- 0.14.0: 정해 둔 모자를 쓴 다른 유저가 언제 어느 맵에 와서 얼마나 있었는지도 보내요 (이름 · 모자 번호 · 맵 · 채널 · 위치). 들어오는 패킷을 읽기만 하고, 막거나 바꾸거나 보내지 않아요
-- 계정 이메일 · 비번은 읽지도 받지도 않아요.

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

local st = { next_at = 0, busy = false, ops = {}, op_at = 0, pending = {}, results = {}, seen = {}, warned = {}, saw = {}, sent_at = 0, peek_at = 0 }
local function now() return core.get_system_time().epoch end
local function log(m) core.log("[VCW 타워] " .. m) end
local function warn_once(k, m) if not st.warned[k] then st.warned[k] = true; core.log_warning("[VCW 타워] " .. m) end end

local function result(op, ok, err, msg)
    st.results[#st.results + 1] = { op = op.op, key = op.key, profile_id = op.profile_id, ok = ok, error = err, message = msg and string.sub(tostring(msg), 1, 160) or nil }
    if ok then log(op.op .. " " .. tostring(op.label) .. " 됨") else core.log_error("[VCW 타워] " .. op.op .. " " .. tostring(op.label) .. " 안 됨: " .. tostring(err) .. (msg and " (" .. tostring(msg) .. ")" or "")) end
end

local function run(op)
    local req, why
    if op.op == "set" then   -- 0.6.0: 프록시 · 이름 · 설정 프로필 중 서버가 준 것만 바꿔요
        local ch = {}
        if op.proxy_id then ch.proxy_id = op.proxy_id end
        if op.pname then ch.name = op.pname end
        if op.settings_id then ch.settings_profile_id = op.settings_id end
        if op.relaunch ~= nil then ch.auto_relaunch = op.relaunch end
        req, why = core.game_profiles.update(op.profile_id, ch)
    elseif op.op == "norelaunch" then req, why = core.game_profiles.update(op.profile_id, { auto_relaunch = false })
    elseif op.op == "launch" then req, why = core.game_profiles.launch(op.profile_id)
    elseif op.op == "terminate" then req, why = core.game_profiles.terminate(op.profile_id)
    elseif op.op == "delete" then   -- 되돌릴 수 없으니 여기서도 한 번 더 봐요
        local p = core.game_profiles.get(op.profile_id)
        if not p then return result(op, false, "not_found") end
        if p.running or string.sub(tostring(p.name), 1, 3) ~= "BAN" then return result(op, false, "not_ban") end
        req, why = core.game_profiles.delete(op.profile_id)
    else return result(op, false, "unknown_op") end
    if not req then return result(op, false, why) end
    st.pending[req] = op
end

function on_game_profile_result(request_id, r)
    local op = st.pending[request_id]
    if not op then return end
    st.pending[request_id] = nil
    result(op, r.ok, r.error, r.message)
end

-- 이 게임의 지금 상태. Violet의 켜진 게임 목록은 64개에서 잘려서, 0.8.0부터 자기 것은 직접 보내요 (못 읽으면 게임 밖)
local function myself()
    local s = { in_game = false }
    pcall(function()
        local player, map = core.object_manager.get_local_player(), core.object_manager.get_current_map()
        if not player or not map then return end
        local char, level, id = player:get_name(), player:get_level(), map:get_id()
        if char and level and id then s = { in_game = true, char = char, level = level, map = id, channel = core.get_channel_id() } end
        if s.in_game then pcall(function() s.ppl = #map:get_players() end) end
    end)
    return s
end

-- 본 일 (0.11.0). 꺼지기 전에 닿게 바로 보내요. 거탐: appeared(창이 뜸) · started(Violet이 풀기 시작) · ended(풀기 멈춤) · closed(창이 닫힘), 맵: map
local function saw(e, map, ch, calm)
    st.saw[#st.saw + 1] = { e = e, t = now(), map = map, ch = ch }
    if #st.saw > 40 then table.remove(st.saw, 1) end
    if not calm then st.next_at = math.min(st.next_at, math.max(now(), st.sent_at + RUSH_MS)) end
end
function on_lie_detector(event)
    if type(event) ~= "string" then return end
    saw(event); st.lie_hook(event)
end
local function peek()
    local s = myself()
    if s.in_game and (s.map ~= st.map or (s.channel and s.channel ~= st.ch)) then
        local first = st.map == nil   -- 루아가 막 켜졌을 때는 게임들이 한꺼번에 연락하지 않게 제 차례에 보내요
        st.map, st.ch, st.map_at = s.map, s.channel or st.ch, now(); saw("map", s.map, s.channel, first)
    end
end

-- 퀘스트가 언제 시작되고 끝나는지 (0.13.0). 한꺼번에 다 보면 게임이 버벅일 수 있어서 PEEK_MS마다 조금씩만 봐요
-- 어떤 번호의 퀘스트가 있는지 모르니 1번부터 끝까지 천천히 훑고(sweep), 한 번이라도 있던 퀘스트(ids)는 몇 초마다 다시 봐요
local QUEST_LAST, QUEST_STEP = 35000, 30
local function quest_look(q, id)
    local s, old = core.quester.get_quest_state(id), q.state[id]
    if s == old or s == nil then return end
    if s == -1 and old ~= nil then return end   -- 맵을 옮기는 동안 잠깐 모르는 것일 수 있어요
    if old == nil and s ~= -1 and not q.has[id] then q.has[id] = true; q.ids[#q.ids + 1] = id end
    if s == 1 then q.on[id] = { seen = old ~= nil or q.full == true }; q.dirty = true
    elseif old == 1 or (s == 2 and old ~= nil) then q.on[id] = nil; q.dirty = true; if s == 2 then q.fin[#q.fin + 1] = id end end
    q.state[id] = s ~= -1 and s or nil
end
local function quest_name(q, id)
    if q.names[id] == nil then local ok, x = pcall(core.quester.get_quest_info, id); q.names[id] = ok and type(x) == "table" and x.name and string.sub(tostring(x.name), 1, 120) or false end
    return q.names[id] or nil
end
local function quests()
    if st.quest == false then return end
    local player = core.object_manager.get_local_player(); local char = player and player:get_name()
    if not char or char == "" then return end
    local q = st.quest
    if not q or q.char ~= char then q = { char = char, ids = {}, has = {}, names = q and q.names or {}, state = {}, on = {}, fin = {}, i = 1, sweep = 1 }; st.quest = q end
    for _ = 1, QUEST_STEP do
        if q.sweep > QUEST_LAST then q.sweep = 1; if not q.full then q.full = true; q.dirty = true end end
        if not q.has[q.sweep] then quest_look(q, q.sweep) end
        q.sweep = q.sweep + 1
    end
    for _ = 1, math.min(QUEST_STEP, #q.ids) do if q.i > #q.ids then q.i = 1 end; quest_look(q, q.ids[q.i]); q.i = q.i + 1 end
end
local function quest_report()
    local q = st.quest; if not q or not q.dirty then return end
    local out = { char = q.char, full = q.full == true, on = {}, fin = {} }
    for id, x in pairs(q.on) do if #out.on < 60 then out.on[#out.on + 1] = { id = id, name = quest_name(q, id), seen = x.seen } end end
    for i = 1, math.min(#q.fin, 60) do out.fin[i] = { id = q.fin[i], name = quest_name(q, q.fin[i]) } end
    q.dirty, q.fin = false, {}
    return out
end

-- 모자 쓴 사람 (0.14.0). 다른 유저가 화면에 들어올 때 오는 패킷에서 이름과 입은 것을 읽어요 (읽는 자리는 형이 준 Seek Detect와 같아요).
-- 패킷 번호(op)와 모자 번호는 서버가 답할 때마다 알려 줘요. 게임이 패치돼서 번호가 바뀌어도 루아를 다시 안 넣게요
local HAT = { op = 0x0227, ids = { [1002993] = true, [1002995] = true, [1002999] = true } }
local HAT_MS, HAT_LEFT = 1000, 5000   -- 아직 있는지 보는 간격 · 이만큼 안 보이면 간 것으로 봐요
local hat = { n = 0, ok = 0, came = {}, list = {}, heard = {}, at = 0 }   -- n: 들어온 사람 패킷 수, ok: 그중 입은 것을 읽은 수 (번호나 모양이 바뀌면 서버가 알 수 있게)
st.lie_hook = function(event) if event == "appeared" or event == "started" then hat.lie = now() else hat.lie = nil end end
local function worn(b)
    local n = #b
    local function item(p)   -- 아이템 하나 = 자리 1바이트 + 번호 4바이트
        if p < 1 or p + 4 > n or b[p] < 1 or b[p] >= 0x80 then return end
        local id = b[p + 1] + b[p + 2] * 256 + b[p + 3] * 65536 + b[p + 4] * 16777216
        return id >= 1000000 and id <= 1999999 and id or nil
    end
    local p = 3
    while p <= n - 5 do
        if item(p) and not item(p - 5) then
            local q, ids = p, {}
            while item(q) do ids[#ids + 1] = item(q); q = q + 5 end
            if b[q] == 0xFF then
                q = q + 1
                while item(q) do ids[#ids + 1] = item(q); q = q + 5 end
                return ids
            end
            p = q + 1
        else p = p + 1 end
    end
end
local function hat_came(packet)
    hat.n = hat.n + 1
    local b = {}
    for h in string.gmatch(tostring(packet:to_string() or ""), "%x%x") do b[#b + 1] = tonumber(h, 16) end
    if #b < 20 then return end
    local ids = worn(b); if not ids then return end
    hat.ok = hat.ok + 1
    local found; for _, id in ipairs(ids) do if HAT.ids[id] then found = id; break end end
    if not found then return end
    local function int(p) return b[p] + b[p + 1] * 256 + b[p + 2] * 65536 + b[p + 3] * 16777216 end
    local len, name = b[19] + b[20] * 256, nil
    if len > 0 and len <= 16 and 20 + len <= #b then local cs = {}; for i = 1, len do local c = b[20 + i]; cs[i] = c >= 32 and c < 127 and string.char(c) or "?" end; name = table.concat(cs) end
    if #hat.came < 60 then hat.came[#hat.came + 1] = { a = int(3), b = int(7), name = name, item = found, t = now() } end
end
function on_packet_recv(packet)
    if packet:get_opcode() == HAT.op then pcall(hat_came, packet) end
    return true   -- 늘 그대로 지나가게 둬요
end
-- 1초에 한 번: 방금 온 사람을 맵의 유저 목록에서 찾아 적고, 적어 둔 사람이 아직 있는지 봐요
local function hat_look(t)
    if #hat.came == 0 and #hat.list == 0 then return end
    local map, me = core.object_manager.get_current_map(), core.object_manager.get_local_player()
    if not map or not me then return end   -- 맵을 옮기는 중
    local id, ch, here = map:get_id(), core.get_channel_id(), {}
    if not id then return end
    for _, p in ipairs(map:get_players() or {}) do if tonumber(p.id) then here[tonumber(p.id)] = p end; if p.name then here[tostring(p.name)] = p end end
    local function put(r, p) r.last = t; if p.position then r.x, r.y = math.floor(p.position.x), math.floor(p.position.y) end end
    for _, r in ipairs(hat.list) do
        if not r.done then
            local p = r.map == id and r.ch == ch and here[r.name]
            if p then put(r, p)
            elseif r.map ~= id or r.ch ~= ch then r.done = true   -- 이 캐릭터가 먼저 떠났어요
            elseif t - r.last >= HAT_LEFT then r.done, r.left = true, true end
        end
    end
    for i = #hat.came, 1, -1 do
        local c = hat.came[i]; local p = here[c.a] or here[c.b] or (c.name and here[c.name])
        if p then
            table.remove(hat.came, i)
            local who, old = tostring(p.name or c.name or "?"), nil
            for _, r in ipairs(hat.list) do if r.name == who and not r.done then old = r end end
            if not old and #hat.list < 60 then
                local r = { name = who, item = c.item, map = id, ch = ch, at = c.t, was = c.t - (st.map_at or 0) < 3000 or nil }   -- was: 이 캐릭터가 맵에 들어왔을 때 이미 있던 사람
                put(r, p); hat.list[#hat.list + 1] = r
                st.next_at = math.min(st.next_at, math.max(t, st.sent_at + RUSH_MS))
            end
        elseif t - c.t > 10000 then table.remove(hat.came, i) end
    end
end
local function hat_report(t)
    local out = {}
    for i, r in ipairs(hat.list) do out[i] = { name = r.name, item = r.item, map = r.map, ch = r.ch, x = r.x, y = r.y, ago = t - r.at, last = t - r.last, was = r.was, left = r.left, done = r.done }; r.sent = r.done end
    return #out > 0 and out or nil
end
local function hat_told()   -- 서버가 받았으니 지워요
    for i = #hat.list, 1, -1 do if hat.list[i].sent then table.remove(hat.list, i) end end
    if hat.out and hat.out.sent then hat.out = nil end
    for i = #hat.heard, 1, -1 do if hat.heard[i].sent then table.remove(hat.heard, i) end end
end
-- 모자 쓴 사람에게 인사 (0.15.0). 누구에게 · 무슨 말을 할지는 서버가 골라 줘요 (go). 순서: 사냥 멈추기 → 그 사람 쪽 보기 → 표정 → 덕킹 → 한마디 → (시키면) 채널 옮기기
-- 거탐이 뜨거나, 죽거나, 그 사람이 가거나, 맵이 바뀌면 바로 그만두고 사냥으로 돌아가요. 사냥이 안 멈추면 아무것도 안 해요 (걸으면서 덕킹하면 더 이상해 보여서)
local DOWN, HOLD_S, STILL_MS, GIVE_MS = 0x28, 90, 700, 8000
local function soon(t) st.next_at = math.min(st.next_at, math.max(t, st.sent_at + RUSH_MS)) end
local function hi_end(ok, why)
    local g = hat.go; if not g then return end
    hat.go = nil
    if g.down then pcall(core.input.release_key, DOWN) end
    pcall(function() core.farm.release() end)
    hat.out = { key = g.key, ok = ok, why = why, held = g.held, farm = g.farm, ducks = g.did_d, faces = g.did_f, said = g.did_s, err = g.err, moved = g.moved, went = g.went }
    soon(now())
end
local function hi_start(x)
    if type(x) ~= "table" or type(x.key) ~= "string" or hat.go or hat.seen == x.key then return end
    hat.seen = x.key
    local t, plan = now(), {}
    local function add(ms, what) plan[#plan + 1] = { ms, what } end   -- 이것을 하고 ms만큼 쉬어요
    if x.say or x.test then
        add(math.random(300, 900), "look")
        for _ = 1, tonumber(x.faces) or 1 do add(math.random(700, 1500), "face") end
        for _ = 1, tonumber(x.ducks) or 2 do add(math.random(250, 600), "duck"); add(math.random(200, 500), "up") end
        if x.say then add(math.random(1500, 3000), "say") end
    end
    if tonumber(x.leave) then add(tonumber(x.leave), "look"); for _ = 1, 6 do add(3000, "go") end end
    hat.go = { key = x.key, name = x.name, say = x.say, test = x.test, plan = plan, at = t, next = t, still = t, did_d = 0, did_f = 0 }
end
local function hi_step(t)
    local g = hat.go
    local me, map = core.object_manager.get_local_player(), core.object_manager.get_current_map()
    if not me or not map or not me:is_valid() then if g.went or t - g.at > 20000 then hi_end(g.went == true, "맵을 옮김") end return end
    local id, ch, pos = map:get_id(), core.get_channel_id(), me:get_position()
    g.map, g.ch, g.x = g.map or id, g.ch or ch, g.x or pos.x
    if id ~= g.map or ch ~= g.ch then return hi_end(g.went == true, not g.went and "맵을 옮김" or nil) end
    if (hat.lie and t - hat.lie < 120000) or core.is_solving_lie_detector() then return hi_end(false, "거탐") end
    if me:is_alive() == false then return hi_end(false, "죽음") end
    local who, far
    for _, p in ipairs(map:get_players() or {}) do
        if p.position and (g.test or tostring(p.name) == g.name) then local d = math.abs(p.position.x - pos.x); if not far or d < far then who, far = p, d end end
    end
    if who then g.saw = t elseif not g.test and t - (g.saw or g.at) > HAT_LEFT then return hi_end(false, "그 사람이 감") end
    if not g.held then   -- 사냥을 빌려 와서 캐릭터가 가만히 설 때까지
        if t < g.next then return end
        g.next = t + 250
        local ok, r = pcall(function() if not g.farm then g.farm = tostring(core.farm.status().state) end; return core.farm.hold(HOLD_S) end)
        if not ok then g.farm, r = "모름", true end
        if math.abs(pos.x - g.x) > 3 or r ~= true then g.x, g.still = pos.x, t end
        if t - g.still >= STILL_MS then g.held = t - g.at; g.next = t + math.random(200, 900)
        elseif t - g.at > GIVE_MS then hi_end(false, r == true and "사냥이 안 멈춤" or "다른 기능이 움직이는 중") end
        return
    end
    if math.abs(pos.x - g.x) > 60 then g.moved = true end
    if t < g.next then return end
    local s = table.remove(g.plan, 1)
    if not s then return hi_end(true) end
    g.next = t + s[1]
    if s[2] == "go" then
        local n = math.random(1, 30); if n == ch then n = n % 30 + 1 end
        if core.change_channel(n) then g.went = true end
    elseif s[2] == "up" then core.input.release_key(DOWN); g.down = nil
    else
        if who and math.abs(who.position.x - pos.x) > 5 then core.input.set_facing(who.position.x < pos.x) end
        if s[2] == "duck" then g.down = true; core.input.hold_key(DOWN); g.did_d = g.did_d + 1
        elseif s[2] == "face" then
            local keys = {}
            for vk = 0x70, 0x77 do local ok, k = pcall(core.keys.get, vk); if ok and k and k.type == 6 then keys[#keys + 1] = vk end end
            if #keys > 0 then core.input.press_key(keys[math.random(#keys)]); g.did_f = g.did_f + 1 end
        elseif s[2] == "say" then local ok, err = core.chat.send(g.say); if ok then g.did_s = g.say else g.err = tostring(err) end end
    end
end
function on_unload() hi_end(false, "루아가 꺼짐") end
-- 모자 쓴 사람이나 GM이 옆에서 한 말 (읽기만 해요)
function on_chat(sender, message, channel, _, is_gm)
    if channel ~= "public" and channel ~= "whisper" then return end
    local from; for _, r in ipairs(hat.list) do if not r.done and r.name == sender then from = true end end
    if not from and not is_gm then return end
    if #hat.heard < 10 then hat.heard[#hat.heard + 1] = { name = tostring(sender), text = string.sub((string.gsub(tostring(message), "[^\32-\126]", "?")), 1, 120), gm = is_gm == true, t = now() }; soon(now()) end
end

local function hat_rule(x)
    if type(x) ~= "table" then return end
    hi_start(x.go)
    if tonumber(x.op) then HAT.op = tonumber(x.op) end
    if type(x.ids) == "table" and #x.ids > 0 then HAT.ids = {}; for _, id in ipairs(x.ids) do if tonumber(id) then HAT.ids[tonumber(id)] = true end end end
end

local function beat(me)
    local t, b = now(), { me = me.id, uid = tostring(core.get_user_id()), v = VERSION, results = st.results, self = myself(), saw = {} }
    for i, x in ipairs(st.saw) do b.saw[i] = { e = x.e, ago = t - x.t, map = x.map, ch = x.ch } end   -- PC 시계가 틀려도 되게 「몇 ms 전」으로 보내요
    pcall(function() b.gm = core.gm_suspected_ago() end)
    -- 어느 컴퓨터인지 (0.15.1): 지금 시각 − 윈도우가 켜진 뒤 흐른 시간. 같은 컴퓨터의 게임은 값이 같아요. 큰 수라서 둘로 나눠 보내요
    pcall(function() local up = core.get_update_time(); local d = core.get_utc_time().epoch - up; if up > 0 and d > 0 then b.mt = { math.floor(d / 1000000), math.floor(d % 1000000), math.floor(up / 60000) } end end)
    b.enter, b.hats, b.can_hi = { n = hat.n, ok = hat.ok }, hat_report(t), true
    if hat.out then b.greet = {}; for k, v in pairs(hat.out) do b.greet[k] = v end; hat.out.sent = true end
    if #hat.heard > 0 then b.heard = {}; for i, x in ipairs(hat.heard) do b.heard[i] = { name = x.name, text = x.text, gm = x.gm, ago = t - x.t }; x.sent = true end end
    return b
end

-- 이 캐릭터의 메소와 가방 (0.10.0). 통째로 보내고, 무엇을 골라 보여 줄지는 서버가 정해요 (그래야 루아를 다시 안 바꿔도 돼요)
-- 장비의 공격력 · 크리 같은 옵션은 설명서에 없는 칸이라, 설명서에 있는 칸(PLAIN)이 아닌 것은 이름과 값을 그대로 보내 봐요
local PLAIN = { id = true, position = true, count = true, name = true, tab_id = true, is_protected = true, is_quest_item = true, is_sellable = true, potentials = true, current_star_count = true, max_star_count = true, remaining_upgrade_count = true, current_upgrade_count = true, sn = true, essence_id = true, essence_sn = true, cash_item_sn = true, equip_slots = true, is_dead = true, is_active = true }
local STATS = { "stats", "options", "str", "dex", "int", "luk", "hp", "mp", "watk", "attack_power", "matk", "wdef", "mdef", "acc", "avoid", "speed", "jump", "crit_rate", "crit_damage" }
local function extra(it)
    local out, n = {}, 0
    local function put(k, v, depth)
        local t = type(v)
        if t == "table" then
            if depth < 2 then for k2, x in pairs(v) do put(k .. "." .. tostring(k2), x, depth + 1) end end
        elseif n < 30 and out[k] == nil and ((t == "string" and v ~= "") or (t == "number" and v ~= 0) or v == true) then
            n = n + 1; out[k] = t == "string" and string.sub(v, 1, 80) or v
        end
    end
    pcall(function() for k, v in pairs(it) do if type(k) == "string" and not PLAIN[k] then put(k, v, 0) end end end)
    for _, k in ipairs(STATS) do pcall(function() local v = it[k]; if v ~= nil then put(k, v, 0) end end) end
    return n > 0 and out or nil
end
local function bag()
    local out
    pcall(function()
        local player = core.object_manager.get_local_player()
        local char, items = player:get_name(), {}
        local function add(list, worn)
            for _, it in ipairs(list or {}) do if worn or not it.position or it.position > 0 then   -- 끼고 있는 것은 한 번만
                local x = { id = it.id, name = it.name, n = it.count, tab = it.tab_id }
                if worn or it.tab_id == 1 then
                    x.tab, x.worn, x.left, x.up, x.more = 1, worn, it.remaining_upgrade_count, it.current_upgrade_count, extra(it)
                    if type(it.potentials) == "table" and #it.potentials > 0 then x.pot = it.potentials end
                end
                items[#items + 1] = x
            end end
        end
        add(core.inventory.get_equipped_items(), true)
        add(core.inventory.get_all_items())
        if not char or #items == 0 then return end   -- 캐릭터를 막 불러오는 중이면 빈 가방으로 보낼 수 있어서 안 보내요
        local crit; pcall(function() crit = player:get_combat_stats().crit_rate end)
        out = { char = char, meso = player:get_meso(), crit = crit, items = items }
    end)
    return out
end

-- 프로필에 붙은 정지 표시 찾기 (0.9.0)
local KNOWN = { id = true, name = true, game = true, auto_relaunch = true, settings_profile_id = true, proxy_id = true, running = true, is_current = true, truncated = true }
local PRIVATE = { "mail", "pass", "user", "token", "secret", "login", "cred", "phone", "hwid" }
local MARK = { "ban", "susp", "status", "state", "restrict", "block", "lock", "penal", "sanction", "error", "message", "reason", "until", "expire", "perm", "flag" }
local TRY = { "ban", "banned", "is_banned", "ban_status", "ban_type", "ban_until", "banned_until", "banned_at", "suspended", "status", "account_status", "error", "last_error", "launch_error" }
local function has(k, list) k = string.lower(k); for _, w in ipairs(list) do if string.find(k, w, 1, true) then return true end end return false end
local function marks(p, fields)
    local out
    local function put(name, v, depth)
        if has(name, PRIVATE) then return end
        local t = type(v)
        if not fields[name] then fields[name] = true; fields[#fields + 1] = name .. ":" .. t end
        if t == "table" then
            if depth < 2 then for k, x in pairs(v) do if type(k) == "string" then put(name .. "." .. k, x, depth + 1) end end end
        elseif has(name, MARK) and (t == "boolean" or t == "number" or t == "string") then
            out = out or {}; out[name] = t == "string" and string.sub(v, 1, 160) or v
        end
    end
    pcall(function() for k, v in pairs(p) do if type(k) == "string" and not KNOWN[k] then put(k, v, 0) end end end)
    for _, k in ipairs(TRY) do pcall(function() local v = p[k]; if v ~= nil and not (out and out[k] ~= nil) then put(k, v, 0) end end) end
    return out
end

-- Violet 목록 전체. 하나라도 아직 안 왔으면(막 연결했을 때) nil: 빈 목록을 보내면 서버가 게임이 다 꺼진 줄 알아요
local function snapshot(b)
    local list, proxies, sessions = core.game_profiles.list(), core.game_profiles.proxies(), core.get_active_sessions()
    if not list or not proxies or not sessions then return b end
    if list[1] and list[1].truncated then return b end
    b.profiles, b.proxies, b.settings, b.sessions = {}, {}, {}, {}
    local fields = {}
    for _, p in ipairs(list) do
        b.profiles[#b.profiles + 1] = { id = p.id, name = p.name, running = p.running == true, relaunch = p.auto_relaunch == true, proxy_id = p.proxy_id or 0, settings_profile_id = p.settings_profile_id or 0, game = p.game, marks = marks(p, fields) }
    end
    b.fields = {}; for i = 1, math.min(#fields, 60) do b.fields[i] = fields[i] end
    for _, x in ipairs(proxies) do b.proxies[#b.proxies + 1] = { id = x.id, ip = x.ip, port = x.port, managed = x.managed == true } end
    for _, x in ipairs(core.profiles.list() or {}) do b.settings[#b.settings + 1] = { id = x.id, name = x.name } end
    for _, s in ipairs(sessions) do
        if s.profile_id then
            b.sessions[#b.sessions + 1] = { profile_id = s.profile_id, in_game = s.in_game, level = s.level, map = s.map_id, map_name = s.map_name, char = s.character_name, channel = s.channel_id }
        end
    end
    b.listed = true
    return b
end

local function ask(me)
    st.busy, st.sent_at = true, now()
    local b = beat(me)
    if st.full then st.full = false; b = snapshot(b)
    elseif b.self.in_game and now() >= (st.bag_at or 0) then st.bag_at = now() + BAG_MS; b.bag = bag() end
    if b.self.in_game and b.self.char == (st.quest and st.quest.char) then local ok, x = pcall(quest_report); if ok then b.quest = x end end
    local body = json.encode(b)   -- 지난 일의 결과를 담은 뒤에 비워요
    local sent, told = st.results, st.saw
    st.results, st.saw = {}, {}
    core.http.post(SERVER .. "/api/lua/tower", body, "application/json", { ["Authorization"] = "Bearer " .. TOKEN }, function(resp)
        st.busy = false
        if resp.status ~= 200 then
            for _, r in ipairs(sent) do st.results[#st.results + 1] = r end   -- 결과는 다음에 다시 보내요
            for i, x in ipairs(told) do table.insert(st.saw, i, x) end
            if b.quest and st.quest and st.quest.char == b.quest.char then st.quest.dirty = true; for _, x in ipairs(b.quest.fin) do table.insert(st.quest.fin, x.id) end end
            warn_once("http" .. tostring(resp.status), "서버 답 " .. tostring(resp.status) .. " " .. string.sub(tostring(resp.body), 1, 100))
            return
        end
        st.warned = {}; hat_told()
        local ok, data = pcall(json.decode, resp.body)
        if not ok or type(data) ~= "table" then return core.log_error("[VCW 타워] 서버 답을 못 읽었어요") end
        hat_rule(data.hat)
        if data.full then st.full = true; st.next_at = 0 end   -- 목록을 달래요: 바로 한 번 더
        if data.note and data.note ~= st.note then st.note = data.note; log(data.note) end
        for _, op in ipairs(type(data.ops) == "table" and data.ops or {}) do
            if type(op) == "table" and op.key and not st.seen[op.key] then   -- 같은 일은 한 번만 (다시 할 땐 서버가 새 key)
                st.seen[op.key] = true
                st.ops[#st.ops + 1] = op
            end
        end
    end)
end

function on_tick(stage)
    local t = now()
    if not st.started then st.started = true; st.next_at = t + math.random(0, EVERY_MS); log("v" .. VERSION .. " 시작") end   -- 게임마다 때를 흩어요
    if #st.ops > 0 and t - st.op_at >= OP_GAP then
        st.op_at = t
        local op = table.remove(st.ops, 1)
        local ok, err = pcall(run, op)
        if not ok then result(op, false, "lua:" .. tostring(err)) end
    end
    if t - st.peek_at >= PEEK_MS then st.peek_at = t; peek(); local ok = pcall(quests); if not ok then st.quest_bad = (st.quest_bad or 0) + 1; if st.quest_bad >= 20 then st.quest = false end end end   -- 퀘스트를 못 읽는 게임이면 그만 봐요
    if t - hat.at >= HAT_MS then hat.at = t; pcall(hat_look, t) end
    if hat.go then local ok, err = pcall(hi_step, t); if not ok then hi_end(false, "lua:" .. string.sub(tostring(err), 1, 100)) end end
    if st.busy or t < st.next_at then return end
    if TOKEN == "" then return warn_once("cfg", "TOKEN이 비어 있어요. VCW 화면의 「타워 루아 받기」로 받아 주세요") end
    if not core.game_profiles.list() then return end   -- Violet 목록을 기다려요
    local me = core.game_profiles.get_current()
    if not me then return warn_once("me", "Violet 게임 프로필로 켠 게임이 아니라서 쉬어요") end
    st.next_at = t + EVERY_MS
    ask(me)
end
