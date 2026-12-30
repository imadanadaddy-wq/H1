plugin = {
    name = "VCW Tower",
    version = "0.4.0",
    author = "VCW",
    description = "VCW 타워 (PC마다 하나): VCW CAR로 게임 프로필을 만들고 (1시간 25개까지, 서버가 나눠 줌), 이름을 자리 코드(1-1-A)로 맞추고, 지금 차례인 CAR를 켜고, 차례가 끝난 CAR를 꺼요. VCW CAR 프로필의 Violet 자동 다시 켜기는 꺼요 (0.3.1). 영구정지로 확인된 계정의 게임 프로필은 서버가 시키면 지워요 (0.4.0). 판단은 VCW 서버가, 타워는 받은 일만. 같은 일은 key마다 한 번만 (다시 할 땐 서버가 새 key).",
    load = true,
}
local VERSION = plugin.version   -- 불러올 때 붙잡아 둠 (2026-12-17: 게임이 닫힐 때 보고에 다른 버전 값이 실려 온 적이 있어서)

-- ============================ CONFIG ============================
local SERVER   = "https://vcw.up.railway.app"
local TOKEN    = ""            -- 루아 토큰 (리포에는 비워 둠, 형 PC 사본에만 들어감)
local PC       = 0             -- 이 PC의 번호 (VCW PC 탭의 번호)
local EVERY_MS = 10000         -- 서버에 묻는 간격
local OP_GAP   = 1200          -- Violet: 요청은 한 번에 5개, 그 뒤 1초에 1개
-- ================================================================
-- 보내는 것: 이 계정의 게임 프로필(id · 이름 · 켜짐 · 프록시 id · 설정 프로필 id), 프록시(id · 주소 · 포트), 설정 프로필(id · 이름),
-- 켜진 게임(프로필 id · 레벨 · 맵 · 채널 · 캐릭터 이름), 지난 일의 결과. 이메일 · 비번은 Violet이 읽게 해 주지 않아 보낼 수도 없어요.
-- 받는 것: 할 일(create · update · rename · launch · terminate · norelaunch · delete). 계정 이메일 · 비번은 create에서 core.game_profiles.create로만 가고 기록하지 않아요.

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

local function result(op, ok, err, extra)
    local r = { op = op.op, car = op.car, key = op.key, ok = ok, error = err }
    for k, v in pairs(extra or {}) do r[k] = v end
    st.results[#st.results + 1] = r
    if ok then log(op.op .. " " .. tostring(op.label) .. " 됨") else core.log_error("[VCW 타워] " .. op.op .. " " .. tostring(op.label) .. " 안 됨: " .. tostring(err)) end
end

local function settings_id(name)
    if not name or name == "" then return 0 end
    for _, s in ipairs(core.profiles.list() or {}) do if s.name == name then return s.id end end
    return nil
end
local function proxy_id(ip, port)
    for _, x in ipairs(core.game_profiles.proxies() or {}) do if x.ip == ip and x.port == port then return x.id end end
    return nil
end

-- 받은 일 하나 (create · update는 프록시가 없으면 먼저 만들고 이어서)
local function run(op)
    if op.op == "create" or op.op == "update" then
        local sid = settings_id(op.settings)
        if not sid then return result(op, false, "no_settings_profile:" .. tostring(op.settings)) end
        local pid = 0
        if op.ip and op.ip ~= "" then
            pid = op.proxy_id_new or proxy_id(op.ip, op.port)
            if not pid then
                if op.proxy_tried then return result(op, false, "proxy_failed") end
                op.proxy_tried = true
                local px = { name = op.ip .. ":" .. tostring(op.port), type = "socks5", ip = op.ip, port = op.port }
                if op.user and op.user ~= "" then px.username, px.password = op.user, op.pass or "" end
                local req, why = core.game_profiles.create_proxy(px)
                op.user, op.pass = nil, nil
                if not req then return result(op, false, why) end
                st.pending[req] = { op = op, step = "proxy" }
                return
            end
        end
        local req, why
        if op.op == "create" then
            req, why = core.game_profiles.create({ email = op.email, password = op.password, name = op.pname, settings_profile_id = sid, proxy_id = pid })   -- 이름은 서버가 준 자리 코드만 (없으면 비워 둠)
            op.email, op.password = nil, nil
        else
            local ch = { settings_profile_id = sid, proxy_id = pid }
            if op.pname then ch.name = op.pname end
            req, why = core.game_profiles.update(op.profile_id, ch)
        end
        if not req then return result(op, false, why) end
        st.pending[req] = { op = op }
    elseif op.op == "norelaunch" then   -- 0.3.1: Violet 자동 다시 켜기만 끔 (VCW가 끈 게임을 Violet이 다시 켜지 않게, 켜져 있어도 됨)
        local req, why = core.game_profiles.update(op.profile_id, { auto_relaunch = false })
        if not req then return result(op, false, why) end
        st.pending[req] = { op = op }
    elseif op.op == "rename" then   -- 이름만 (자리를 떠난 CAR의 이름표가 바뀌었을 때)
        local req, why = core.game_profiles.update(op.profile_id, { name = op.pname })
        if not req then return result(op, false, why) end
        st.pending[req] = { op = op }
    elseif op.op == "launch" then
        local opt = nil
        if op.settings and op.settings ~= "" then
            local sid = settings_id(op.settings)
            if not sid then return result(op, false, "no_settings_profile:" .. tostring(op.settings)) end
            opt = { settings_profile_id = sid }
        end
        local req, why = core.game_profiles.launch(op.profile_id, opt)
        if not req then return result(op, false, why) end
        st.pending[req] = { op = op }
    elseif op.op == "delete" then   -- 0.4.0 (형 2026-12-18 "정지 계정은 VCW와 Violet 모두에서 삭제"): 되돌릴 수 없어서, 번호와 이름이 둘 다 서버가 말한 그 프로필이고 꺼져 있을 때만
        local p = core.game_profiles.get(op.profile_id)
        if not p then return result(op, true) end   -- 이미 없음
        if p.is_current or p.running or not op.pname or op.pname == "" or p.name ~= op.pname then return result(op, false, "not_that_profile") end
        local req, why = core.game_profiles.delete(op.profile_id)
        if not req then return result(op, false, why) end
        st.pending[req] = { op = op }
    elseif op.op == "terminate" then
        local req, why = core.game_profiles.terminate(op.profile_id)
        if not req then return result(op, false, why) end
        st.pending[req] = { op = op }
    else
        result(op, false, "unknown_op")
    end
end

function on_game_profile_result(request_id, r)
    local p = st.pending[request_id]
    if not p then return end
    st.pending[request_id] = nil
    if p.step == "proxy" then
        if r.ok and r.proxy_id then p.op.proxy_id_new = r.proxy_id; table.insert(st.ops, 1, p.op)
        else result(p.op, false, "proxy:" .. tostring(r.error)) end
        return
    end
    result(p.op, r.ok, r.error, { profile_id = r.profile_id })
end

local function snapshot()
    local b = { pc = PC, v = VERSION, profiles = {}, proxies = {}, settings = {}, sessions = {}, results = st.results }
    for _, p in ipairs(core.game_profiles.list() or {}) do
        b.profiles[#b.profiles + 1] = { id = p.id, name = p.name, running = p.running, proxy_id = p.proxy_id or 0, settings_profile_id = p.settings_profile_id or 0, current = p.is_current == true, game = p.game, auto_relaunch = p.auto_relaunch == true }
    end
    for _, x in ipairs(core.game_profiles.proxies() or {}) do b.proxies[#b.proxies + 1] = { id = x.id, ip = x.ip, port = x.port, managed = x.managed == true, auth = x.auth == true } end
    for _, s in ipairs(core.profiles.list() or {}) do b.settings[#b.settings + 1] = { id = s.id, name = s.name } end
    for _, s in ipairs(core.get_active_sessions() or {}) do
        if s.profile_id then
            b.sessions[#b.sessions + 1] = { profile_id = s.profile_id, in_game = s.in_game, level = s.level, map = s.map_id, map_name = s.map_name, ch = s.channel_id, char = s.character_name }
        end
    end
    b.listed = core.game_profiles.list() ~= nil
    return b
end

local function ask()
    st.busy = true
    local body = json.encode(snapshot())   -- 지난 일의 결과를 담은 뒤에 비워요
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
        if data.note and data.note ~= st.note then st.note = data.note; log(data.note) end
        for _, op in ipairs(type(data.ops) == "table" and data.ops or {}) do
            if type(op) == "table" and op.key and not st.seen[op.key] then   -- 같은 일은 한 번만 (켜기는 교대마다 한 번)
                st.seen[op.key] = true
                st.ops[#st.ops + 1] = op
            end
        end
    end)
end

function on_tick(stage)
    local t = now()
    if not st.started then st.started = true; log("v" .. VERSION .. " PC " .. tostring(PC) .. " 시작") end
    if #st.ops > 0 and t - st.op_at >= OP_GAP then
        st.op_at = t
        local op = table.remove(st.ops, 1)
        local ok, err = pcall(run, op)
        if not ok then result(op, false, "lua:" .. tostring(err)) end
    end
    if st.busy or t < st.next_at then return end
    if PC <= 0 or TOKEN == "" then return warn_once("cfg", "CONFIG의 PC 번호와 TOKEN을 넣어 주세요") end
    st.next_at = t + EVERY_MS
    ask()
end
