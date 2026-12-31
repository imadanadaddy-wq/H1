plugin = {
    name = "VCW Tower",
    version = "0.9.1",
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
-- ================================================================
-- 늘 보내는 것: 이 게임의 프로필 id · 캐릭터 이름 · 레벨 · 맵 · 채널, Violet 계정 번호(다른 계정과 안 섞이게), 지난 일의 결과.
-- 서버가 달라고 할 때만: 게임 프로필(id · 이름 · 켜짐 · 프록시 id · 설정 프로필 id · 자동 다시 켜기), 프록시(id · 주소 · 포트), 설정 프로필(id · 이름), 켜진 게임(프로필 id · 레벨 · 맵 · 캐릭터 이름).
-- 0.9.0: Violet 화면의 「영구 정지」 표시도 찾아요. 설명서에 없는 칸이라, 모르는 칸은 이름만 보내고 정지 · 상태처럼 보이는 칸만 값을 보내요 (메일 · 비번 · 로그인 같은 칸은 이름도 값도 안 보내요).
-- 받는 것: set(그 프로필의 프록시 · 이름 · 설정 프로필 · 자동 다시 켜기 바꾸기) · launch(켜기, 이 PC에서) · terminate(끄기) · norelaunch(Violet 자동 다시 켜기 끄기) · delete(형이 VCW에서 지우라고 한 밴 확정 계정의 프로필 지우기, 이름이 BAN으로 시작할 때만).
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

local st = { next_at = 0, busy = false, ops = {}, op_at = 0, pending = {}, results = {}, seen = {}, warned = {} }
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
    end)
    return s
end

local function beat(me)
    return { me = me.id, uid = tostring(core.get_user_id()), v = VERSION, results = st.results, self = myself() }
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
    st.busy = true
    local b = beat(me)
    if st.full then st.full = false; b = snapshot(b) end
    local body = json.encode(b)   -- 지난 일의 결과를 담은 뒤에 비워요
    local sent = st.results
    st.results = {}
    core.http.post(SERVER .. "/api/lua/tower", body, "application/json", { ["Authorization"] = "Bearer " .. TOKEN }, function(resp)
        st.busy = false
        if resp.status ~= 200 then
            for _, r in ipairs(sent) do st.results[#st.results + 1] = r end   -- 결과는 다음에 다시 보내요
            warn_once("http" .. tostring(resp.status), "서버 답 " .. tostring(resp.status) .. " " .. string.sub(tostring(resp.body), 1, 100))
            return
        end
        st.warned = {}
        local ok, data = pcall(json.decode, resp.body)
        if not ok or type(data) ~= "table" then return core.log_error("[VCW 타워] 서버 답을 못 읽었어요") end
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
    if st.busy or t < st.next_at then return end
    if TOKEN == "" then return warn_once("cfg", "TOKEN이 비어 있어요. VCW 화면의 「타워 루아 받기」로 받아 주세요") end
    if not core.game_profiles.list() then return end   -- Violet 목록을 기다려요
    local me = core.game_profiles.get_current()
    if not me then return warn_once("me", "Violet 게임 프로필로 켠 게임이 아니라서 쉬어요") end
    st.next_at = t + EVERY_MS
    ask(me)
end
