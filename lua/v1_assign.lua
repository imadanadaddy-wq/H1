plugin = {
    name = "V1 Assign",
    version = "1.0.0",
    author = "V1",
    description = "V1 ENTRY대로, 이미 있는 게임 프로필에 이미 있는 프록시를 붙여요 (새로 만들지 않음)",
    load = true,
    changelog = "처음: V1 /api/pairs를 읽고 core.game_profiles.update로 1초에 하나씩 프록시를 붙임"
}

--[[
  V1 프로필 ↔ 프록시 배정 (형, 2026-12-12)

  하는 일
  - V1의 /api/pairs를 읽어요: CAR 이름 → 그 ENTRY의 COMPONENTS(프록시 IP:포트)
  - 이 Violet 계정에 이미 있는 게임 프로필(core.game_profiles.list())과 프록시(core.game_profiles.proxies())를 읽어요
  - 프로필 이름이 CAR 이름과 같으면, 그 CAR의 프록시(IP와 포트가 같은 것)를 update로 붙여요
  - 이미 맞게 붙어 있으면 건너뛰어요. 새 프로필이나 새 프록시는 만들지 않아요 (create는 시간당 30개 제한이라 안 씀)

  Violet 문서 기준 제한
  - update: 처음 5개 한 번에, 그다음 1초에 1개 → 여기서는 1.2초에 1개씩 보내요 (600개면 약 12분)
  - 계정 하나에 프로필 500개까지: 600개면 Violet 계정 2개에서 각각 돌리면 돼요. 각자 자기 계정에 있는 프로필만 붙여요

  처음엔 DRY_RUN = true로 돌려서 로그에 나오는 숫자(붙일 것 · 이미 맞음 · 못 찾음)를 확인하고, 괜찮으면 false로 바꿔 다시 로드하세요.
]]

local V1_URL   = "https://vleague.up.railway.app"   -- V1 주소
local V1_TOKEN = "여기에_HUB_TOKEN"                   -- V1의 HUB_TOKEN (또는 API_TOKEN)
local DRY_RUN  = true                                 -- true: 로그만, 바꾸지 않음
local GAP_MS   = 1200                                 -- update 사이 간격 (문서: 1초에 1개)

local state = "wait_list"   -- wait_list → fetching → plan → sending → done
local pairs_by_car = nil    -- CAR 이름 → { ip, port, group, entry }
local queue, qi, next_at = {}, 1, 0
local pending = {}          -- request_id → 작업
local stats = { ok = 0, fail = 0, skip = 0, no_profile = 0, no_proxy = 0 }

local function now() return core.get_update_time() end

local function parse_pairs(body)
    local out, n = {}, 0
    for line in string.gmatch(body, "[^\n]+") do
        if string.sub(line, 1, 1) ~= "#" then
            local f = {}
            for part in string.gmatch(line, "[^\t]+") do f[#f + 1] = part end
            if #f >= 3 then
                out[f[1]] = { ip = f[2], port = tonumber(f[3]), group = f[4] or "", entry = f[5] or "" }
                n = n + 1
            end
        end
    end
    return out, n
end

local function fetch()
    state = "fetching"
    core.http.get(V1_URL .. "/api/pairs", { ["Authorization"] = "Bearer " .. V1_TOKEN }, function(r)
        if r.status ~= 200 then
            core.log_error("[V1 Assign] V1에서 짝을 못 읽었어요: " .. tostring(r.status) .. " " .. string.sub(r.body or "", 1, 120))
            state = "done"
            return
        end
        local n
        pairs_by_car, n = parse_pairs(r.body)
        core.log("[V1 Assign] V1 짝 " .. tostring(n) .. "개를 읽었어요")
        state = "plan"
    end)
end

local function plan()
    local profiles = core.game_profiles.list()
    local proxies = core.game_profiles.proxies()
    if not profiles or not proxies then return end   -- 목록이 아직 안 옴: 다음 틱에 다시

    local proxy_by_addr = {}
    for _, p in ipairs(proxies) do proxy_by_addr[p.ip .. ":" .. tostring(p.port)] = p.id end

    local seen = {}
    for _, prof in ipairs(profiles) do
        local want = prof.name and pairs_by_car[prof.name]
        if want then
            seen[prof.name] = true
            local pid = proxy_by_addr[want.ip .. ":" .. tostring(want.port)]
            if not pid then
                stats.no_proxy = stats.no_proxy + 1
            elseif prof.proxy_id == pid then
                stats.skip = stats.skip + 1
            else
                queue[#queue + 1] = { id = prof.id, name = prof.name, proxy_id = pid, group = want.group }
            end
        end
    end
    for car in pairs(pairs_by_car) do if not seen[car] then stats.no_profile = stats.no_profile + 1 end end

    core.log("[V1 Assign] 붙일 것 " .. #queue .. " · 이미 맞음 " .. stats.skip ..
        " · 이 계정에 프로필 없음 " .. stats.no_profile .. " · 이 계정에 프록시 없음 " .. stats.no_proxy ..
        (DRY_RUN and "  (DRY_RUN: 바꾸지 않았어요)" or ""))
    if DRY_RUN or #queue == 0 then state = "done" else state = "sending"; next_at = now() end
end

local function send_next()
    if now() < next_at then return end
    local job = queue[qi]
    if not job then
        if next(pending) == nil then
            core.log("[V1 Assign] 끝: 붙임 " .. stats.ok .. " · 실패 " .. stats.fail .. " · 이미 맞음 " .. stats.skip)
            core.log_computer("V1 Assign 끝: 붙임 " .. stats.ok .. ", 실패 " .. stats.fail, "v1")
            state = "done"
        end
        return
    end
    local rid, why = core.game_profiles.update(job.id, { proxy_id = job.proxy_id })
    if rid then pending[rid] = job; qi = qi + 1; next_at = now() + GAP_MS
    else core.log_warning("[V1 Assign] 보내지 못함 (" .. tostring(why) .. "), 5초 뒤 다시"); next_at = now() + 5000 end
end

function on_game_profile_result(request_id, result)
    local job = pending[request_id]; if not job then return end
    pending[request_id] = nil
    if result.ok then
        stats.ok = stats.ok + 1
    elseif result.error == "rate_limited" or result.error == "timeout" then
        queue[#queue + 1] = job                      -- 뒤에 다시 넣고 잠깐 쉼
        next_at = now() + 5000
    else
        stats.fail = stats.fail + 1
        core.log_warning("[V1 Assign] " .. job.name .. ": " .. tostring(result.error))
    end
end

function on_tick(stage)
    if state == "wait_list" then
        if core.game_profiles.list() then fetch() end
    elseif state == "plan" then
        plan()
    elseif state == "sending" then
        send_next()
    end
end
