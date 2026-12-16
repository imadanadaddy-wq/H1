plugin = {
    name = "VCW Check",
    version = "0.2.0",
    author = "VCW",
    description = "VCW 체크 (체크 프로필): 소비창에 레몬이 있는지 보고, 하나 버려서 거래 제한이 풀렸는지 확인해요. 풀렸으면 RUN, 파란 창이 뜨면 남은 시간과 함께 HOLD를 VCW에 보내고 게임을 꺼요. 로그인 화면에 파란 창이 뜨면(계정 정지 등) 문구를 BOX로 보내요. 레몬을 사러 가는 부분은 아직 [미처리].",
    load = true,
}
local VERSION = plugin.version   -- 불러올 때 붙잡아 둠 (2026-12-17: 게임이 닫힐 때 보고에 다른 버전 값이 실려 온 적이 있어서)

-- ============================ CONFIG ============================
local SERVER    = "https://vcw.up.railway.app"
local TOKEN     = ""           -- 루아 토큰 (리포에는 비워 둠, 형 PC 사본에만 들어감)
local ITEM      = "lemon"      -- 버릴 소비 아이템 이름 (소문자, 이름에 들어 있으면 됨)
local SETTLE_MS = 5000         -- 필드에 들어오고 이만큼 기다린 뒤 시작
local WAIT_MS   = 10000        -- 버린 뒤 파란 창 · 개수 변화를 기다리는 시간
local CLOSE     = true         -- 결과를 보낸 뒤 게임을 끔
-- ================================================================
-- 흐름 (형 2026-12-16): 1 레몬이 있는지 → 2 없으면 사러 감 [미처리: 지금은 NO_LEMON을 보냄] → 3 샀는지 → 4 하나 버리기 → 5 제한이 풀렸는지
-- 버리기 = core.inventory.change_slot_position(2, 위치, 0, 1) (SDK: new_pos 0 = 버리기). 파란 창은 on_dialog (kind "bluebox")로 읽고 OK를 눌러요.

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

local st = { phase = "wait_field", field_at = nil, warned = {} }
local function now() return core.get_system_time().epoch end
local function log(m) core.log("[VCW 체크] " .. m) end

local function lemons()
    local n, pos = 0, nil
    for _, it in ipairs(core.inventory.get_use_items() or {}) do
        if type(it.name) == "string" and string.find(string.lower(it.name), ITEM, 1, true) then
            n = n + (it.count or 0)
            if not pos and not it.is_protected then pos = it.position end
        end
    end
    return n, pos
end

local function send(result, left, text, box)
    st.phase = "sending"
    local me = core.game_profiles.get_current()
    local b = { profile_id = me and me.id or nil, v = VERSION, result = result, left = left, text = text and string.sub(text, 1, 160) or nil, box = box }
    log("결과: " .. result .. (left and (" 남은 시간 " .. left) or ""))
    core.http.post(SERVER .. "/api/lua/check", json.encode(b), "application/json", { ["Authorization"] = "Bearer " .. TOKEN }, function(resp)
        if resp.status ~= 200 then
            core.log_error("[VCW 체크] 서버 답 " .. tostring(resp.status) .. " " .. string.sub(tostring(resp.body), 1, 100))
            st.phase, st.retry_at = "retry", now() + 15000
            st.retry = { result, left, text, box }
            return
        end
        st.phase, st.close_at = "done", now() + 3000
    end)
end

function on_dialog(dialog)
    -- 로그인 화면(필드 밖)의 파란 창: 문구만 VCW로 보내고 누르지 않아요 (서버가 격리 문구와 맞춰 격리 · 확인 필요)
    if dialog.kind == "bluebox" and st.phase == "wait_field" and st.stage ~= core.stage.FIELD and type(dialog.text) == "string" and dialog.text ~= "" then
        st.login_box = string.sub(dialog.text, 1, 300)
        return nil
    end
    if dialog.kind ~= "bluebox" or (st.phase ~= "dropped") then return nil end
    local text = tostring(dialog.text or "")
    st.box = text
    local low = string.lower(text)
    if string.find(low, "restriction", 1, true) or string.find(low, "restrict", 1, true) then
        local h, m, s = text:match("(%d+):(%d+):(%d+)")
        st.hold = h and (h .. ":" .. m .. ":" .. s) or "?"
        return 6   -- OK
    end
    return nil
end

function on_tick(stage)
    local t = now()
    st.stage = stage
    if TOKEN == "" then
        if not st.warned.cfg then st.warned.cfg = true; core.log_warning("[VCW 체크] CONFIG의 TOKEN을 넣어 주세요") end
        return
    end
    if st.phase == "done" then
        if CLOSE and t >= st.close_at then st.phase = "closing"; core.terminate() end
        return
    end
    if st.phase == "retry" then
        if t >= st.retry_at then send(st.retry[1], st.retry[2], st.retry[3], st.retry[4]) end
        return
    end
    if st.login_box and st.phase == "wait_field" then return send("BOX", nil, st.login_box, st.login_box) end
    if stage ~= core.stage.FIELD then return end
    local p = core.object_manager.get_local_player()
    if not p or not p:is_valid() then return end
    if st.phase == "wait_field" then
        st.field_at = st.field_at or t
        if t - st.field_at < SETTLE_MS then return end
        local n, pos = lemons()
        log("레몬 " .. n .. "개")
        if n == 0 or not pos then return send("NO_LEMON") end   -- 2 사러 가기: [미처리] (상점 위치를 형이 주면)
        st.before, st.phase, st.drop_at = n, "dropped", t
        core.inventory.change_slot_position(2, pos, 0, 1)
        log("레몬 하나 버림 (소비창 " .. tostring(pos) .. "번 칸)")
        return
    end
    if st.phase == "dropped" then
        if st.hold then return send("HOLD", st.hold ~= "?" and st.hold or nil, st.box) end
        local n = lemons()
        if n < st.before then return send("RUN", nil, st.box) end
        if t - st.drop_at > WAIT_MS then return send("ERROR", nil, st.box or "버렸는데 개수도 안 줄고 파란 창도 없음") end
    end
end
