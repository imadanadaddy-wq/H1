// 파티 시험 (형 2026-12-20): 진짜 워커 루아 여러 개 + 진짜 hunt.js를 가짜 세상에 넣고 몇 시간을 돌려, 파티가 붙었다 깨졌다 하지 않는지 봐요.
// 세상: 맵 사이 걷기, 상점 다녀오기, 튕김(5~9분 뒤 다시), 차례 끝(다른 캐릭터로), 레벨 업, 모르는 사람이 채널에 드나듦, CC 막힘.
// 게임 안 파티: 파티장이 접속을 끊으면 (넘김) 남은 사람에게 넘어가거나 (안 넘김) 접속 끊긴 채로 남는 두 경우 모두. 어느 쪽인지 Classic에서 확인 못 했어요.
// 사용: node test/party-sim.js [봇 수] [시간] [씨앗 수]
const fs = require('fs'), path = require('path');
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = require('fengari');
const Hunt = require('../hunt.js');
const SRC = fs.readFileSync(path.join(__dirname, '../lua/vcw_worker.lua'), 'utf8');
const MIN = 60000, STEP = 5000, TOWN = 10001000;

const PRELUDE = `
core = { stage = { LOGIN = 1, FIELD = 2 }, log = function() end, log_error = function(m) error(m) end, log_warning = function() end, terminate = function() end }
core.get_system_time = function() return { epoch = W("now") } end
core.http = { post = function(url, body, ctype, headers, cb) cb({ status = 200, body = W("post", body), headers = {} }) end }
core.game_profiles = { get_current = function() return { id = W("id"), name = "p" } end }
core.profiles = { get_active = function() return { id = 1, name = "own" } end, list = function() return {} end }
core.change_channel = function(ch) return W("cc", ch) end
local S = { ["lua.classic_farm.farm_custom_route"] = "1-9: 10000" }
core.get_setting = function(p) return S[p] end
core.set_setting = function(p, v) S[p] = v; W("route", v); return true end
local T = {}
core.settings = { storage = { get = function(k) return T[k] end, set = function(k, v) T[k] = v return true end, delete = function(k) T[k] = nil return true end } }
local function split(s) local out = {}; for x in string.gmatch(s, "[^|]+") do out[#out + 1] = x end return out end
core.party = {
  is_in_party = function() return W("pcount") > 0 end, is_party_leader = function() return W("pboss") end,
  get_members = function() local out, boss = {}, W("pbossname"); for i, n in ipairs(split(W("pnames"))) do out[i] = { name = n, is_boss = n == boss, channel = W("pch", n) } end return out end,
  invite = function(n) return W("invite", n) end, leave = function() return W("leave") end, kick = function(n) return W("kick", n) end, promote = function(n) return W("promote", n) end }
core.get_active_sessions = function() local out = {}; for i, n in ipairs(split(W("sessions"))) do out[i] = { character_name = n } end return out end
core.object_manager = {
  get_local_player = function() return { is_valid = function() return true end, get_level = function() return W("level") end, get_meso = function() return 1 end, get_name = function() return W("name") end, get_job = function() return 130 end,
    get_exp = function() return 1 end, get_exp_percent = function() return 1 end, get_health = function() return 90 end, get_max_health = function() return 100 end, get_mana = function() return 30 end, get_max_mana = function() return 60 end, get_session_stats = function() return {} end } end,
  get_current_map = function() return { is_valid = function() return true end, get_id = function() return W("map") end, is_town = function() return false end,
    get_players = function() local out = {}; for i, n in ipairs(split(W("people"))) do out[i] = { name = n } end return out end } end }
core.get_channel_id = function() return W("ch") end
core.inventory = { get_use_items = function() return {} end }
`;

function world({ bots: N, hours, seed, pass, party = true, chs = 40 }) {
  let x = seed * 7919 + 1; const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648), int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  let now = 1e12, pid = 0; const t0 = now, B = [], parties = new Map(), full = {}, obs = {}, log = [], near = new Map();
  const S = { leave: 0, kick: 0, invite: 0, join: 0, promote: 0, refuse: 0, full: 0, cc: 0, hunt: 0, solo: 0, formed: 0, pair: 0, split: 0, moves: 0, lost: 0, gone: 0, chan: 0, back: [] };
  const on = (b) => b && b.up, by = (n) => B.find((b) => b.char === n), partyOf = (b) => parties.get(b.pid) || null;
  const guests = (map, ch) => { const k = map + '|' + ch, m = Hunt.MAPS.find((y) => y.id === map); if (!m) return 0; let g = near.get(k); if (!g) near.set(k, g = { n: rnd() < 0.35 ? int(1, 2) : 0, at: now + int(5, 60) * MIN }); if (now > g.at) { g.n = rnd() < 0.35 ? int(1, 2) : 0; g.at = now + int(5, 60) * MIN; } return g.n; };
  const drop = (b, why) => { const p = partyOf(b); b.pid = 0; if (!p) return; p.who = p.who.filter((n) => n !== b.char); if (!p.who.length) parties.delete(p.id); else if (p.boss === b.char) p.boss = p.who[0]; void why; };
  const off = (b) => { b.up = false; S.gone++; const p = partyOf(b); if (p && pass && p.boss === b.char) { const n = p.who.find((y) => y !== b.char && on(by(y))); if (n) p.boss = n; } };
  const fresh = (b) => { const p = partyOf(b); if (p) p.off = [...(p.off || []), b.char]; b.pid = 0; b.seq++; b.char = 'C' + b.i + '_' + b.seq; b.level = int(10, 16); delete b.car.hunt; b.end = now + int(330, 390) * MIN; start(b); };
  function start(b) {
    b.up = true; b.map = TOWN; b.ch = int(1, chs); b.goal = null; b.walk = 0; b.shop = now + int(15, 40) * MIN; b.crash = now + int(40, 400) * MIN; b.lv = now + int(40, 120) * MIN;
    const L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
    lua.lua_pushcfunction(L, (l) => { const f = to_jsstring(lua.lua_tostring(l, 1)), a = lua.lua_gettop(l) > 1 ? (lua.lua_type(l, 2) === lua.LUA_TNUMBER ? lua.lua_tonumber(l, 2) : to_jsstring(lua.lua_tostring(l, 2))) : null, r = (() => { try { return api(b, f, a); } catch (e) { console.error(e.stack); process.exit(1); } })();
      if (typeof r === 'boolean') lua.lua_pushboolean(l, r); else if (typeof r === 'number') lua.lua_pushnumber(l, r); else if (r == null) lua.lua_pushnil(l); else lua.lua_pushstring(l, to_luastring(String(r))); return 1; });
    lua.lua_setglobal(L, to_luastring('W')); b.L = L;
    run(b, PRELUDE); run(b, SRC.replace(/local TOKEN\s+= ""/, 'local TOKEN = "t"'));
  }
  const run = (b, code) => { if (lauxlib.luaL_dostring(b.L, to_luastring(code)) !== lua.LUA_OK) throw new Error(to_jsstring(lua.lua_tostring(b.L, -1))); const r = lua.lua_gettop(b.L) ? lua.lua_toboolean(b.L, -1) : null, nil = lua.lua_gettop(b.L) ? lua.lua_isnil(b.L, -1) : true; lua.lua_settop(b.L, 0); return nil ? null : r; };
  function api(b, f, a) {
    const p = partyOf(b);
    switch (f) {
      case 'now': return now; case 'id': return b.i; case 'name': return b.char; case 'level': return b.level; case 'map': return b.map; case 'ch': return b.ch;
      case 'sessions': return B.filter(on).map((y) => y.char).join('|');
      case 'people': return [...B.filter((y) => on(y) && y !== b && y.map === b.map && y.ch === b.ch).map((y) => y.char), ...Array.from({ length: guests(b.map, b.ch) }, (_, i) => 'guest' + i)].join('|');
      case 'pcount': return p ? p.who.length : 0; case 'pboss': return !!p && p.boss === b.char; case 'pbossname': return p ? p.boss : ''; case 'pch': return on(by(a)) ? by(a).ch : -1; case 'pnames': return p ? p.who.join('|') : '';
      case 'cc': if (rnd() < 0.5) return false; b.ch = a; S.cc++; return true;
      case 'route': { const m = Number(/: (\d+)$/.exec(a)[1]); if (b.goal !== m) { b.goal = m; b.walk = b.shopping ? b.walk : now + Math.min(15, Hunt.hops(b.map, m)) * 25000; S.moves++; } return true; }
      case 'leave': S.leave++; log.push([now, b.char + ' ' + b.level + '레벨', '나감: 파티 [' + p.who.map((n) => n + (n === p.boss ? '*' : '') + (on(by(n)) ? '' : '(끊김)')).join(' ') + '] 서버 파티장 ' + ((B.find((y) => y.car.name === (b.car.hunt || {}).p) || {}).char || '-') + ' · ' + (b.car.say || '')]); b.left = now; drop(b); return true;
      case 'kick': S.kick++; if (p && p.boss === b.char) { const y = by(a); if (y) drop(y); else p.who = p.who.filter((n) => n !== a); } return true;
      case 'promote': S.promote++; if (p && p.boss === b.char && p.who.includes(a) && on(by(a))) p.boss = a; return true;
      case 'invite': {
        S.invite++; const y = by(a); if (!y || !on(y) || y.ch !== b.ch) return false; if (p && (p.boss !== b.char || p.who.length >= 6)) { S.full++; return false; } if (y.pid) { S.refuse++; return true; }
        const ans = run(y, 'return on_party_invite(' + JSON.stringify(b.char) + ', 1, 10, 130, 0)'); if (!ans) { S.refuse++; return true; }
        let q = p; if (!q) { q = { id: ++pid, boss: b.char, who: [b.char] }; parties.set(q.id, q); b.pid = q.id; S.formed++; } q.who.push(y.char); y.pid = q.id; S.join++; if (y.left && now - y.left < 20 * MIN) S.back.push((now - y.left) / MIN); return true; }
      case 'post': {
        const r = JSON.parse(a), c = b.car; Object.assign(c, { char: r.char, level: r.level, job: r.job, map: r.map, ch: r.ch, pl: r.pl, sx: r.sx, pt: r.pt, pb: r.pb, at: now });
        Hunt.observe(obs, r.map, r.ch, { sx: r.sx, pl: r.pl }, now);
        const was = c.hunt && c.hunt.p, out = Hunt.plan(c, B.map((y) => y.car).filter((y) => y !== c && y.hunt && now - y.at < MIN), { chs, full, obs, party, rnd }, now);
        if (out.ev) { c.say = Math.round((now - t0) / MIN) + '분 ' + out.ev; if (process.env.EV) console.log(c.say, r.char, r.level + '레벨'); } if (out.hunt) c.hunt = out.hunt; else delete c.hunt; if (out.full) full[out.full] = now;
        if (was && c.hunt && was !== c.hunt.p) S.lost++;
        c.why = out.ans ? out.ans.why : out.why;
        return JSON.stringify({ ok: true, cmd: 'run', rec: false, hunt: out.ans ? { ...out.ans, pf: 'own' } : { back: true, why: out.why } });
      }
    }
    throw new Error('W ' + f);
  }
  for (let i = 0; i < N; i++) { const b = { i, seq: 0, char: 'C' + i + '_0', level: int(10, 16), pid: 0, car: { name: 'car' + String(i).padStart(3, '0') }, end: now + int(20, 390) * MIN }; B.push(b); start(b); }
  const bad = [];
  for (; now < t0 + hours * 60 * MIN; now += STEP) for (const b of B) {
    if (!b.up) { if (now > b.again) { if (b.bye) { b.bye = false; fresh(b); } else start(b); } continue; }
    if (now > b.end) { off(b); b.bye = true; b.again = now + int(3, 6) * MIN; continue; }
    if (now > b.crash) { off(b); b.again = now + int(5, 9) * MIN; continue; }
    if (now > b.lv && b.level < 18) { b.level++; b.lv = now + int(60, 160) * MIN; }
    if (b.shopping) { if (now > b.walk) { if (b.shopping === 1) { b.shopping = 2; b.map = TOWN; b.walk = now + 4 * 25000; } else { b.shopping = 0; b.map = b.goal || TOWN; b.shop = now + int(20, 50) * MIN; } } }
    else if (b.goal && b.map !== b.goal) { if (now > b.walk) b.map = b.goal; }
    else if (b.goal && now > b.shop) { b.shopping = 1; b.walk = now + 4 * 25000; }
    run(b, 'on_tick(2)');
    const c = b.car, m = c.hunt && Hunt.MAPS.find((y) => y.key === c.hunt.key);
    if (m && b.map === m.id) { S.hunt++; const p = partyOf(b), live = p ? p.who.filter((n) => on(by(n))) : [b.char]; if (live.length < 2) S.solo++;
      if (Hunt.matesOf(c.hunt.p, B.filter(on).map((y) => y.car)).length) S.pair++; if (Hunt.matesOf(c.hunt.p, B.map((y) => y.car).filter((y) => now - y.at < MIN)).length + 1 > Hunt.capOf(m)) S.split++; S.chan += c.hunt.p === c.name && B.some((y) => y !== b && on(y) && y.map === b.map && y.ch === b.ch && y.car.hunt && y.car.hunt.p === y.car.name && y.car.hunt.here === y.ch) ? 1 : 0; }
  }
  for (const p of parties.values()) if (p.who.filter((n) => on(by(n))).length > 3) bad.push(p);
  // 같은 채널에 우리 파티 둘
  return { ...S, hours, N, log, bad, B, per: S.leave / N / hours };
}
module.exports = { world };
if (require.main === module) {
  const N = Number(process.argv[2] || 20), hours = Number(process.argv[3] || 8), seeds = Number(process.argv[4] || 2); let fail = 0;
  const only = process.env.PASS ? [process.env.PASS === '1'] : [true, false], first = Number(process.env.SEED || 1);
  for (const pass of only) for (let seed = first; seed < first + seeds; seed++) {
    const r = world({ bots: N, hours, seed, pass, party: process.env.PARTY !== '0' }), pc = (a, b) => Math.round(a / b * 100) + '%';
    console.log((pass ? '넘김   ' : '안 넘김'), '씨앗', seed, '| 게임 안 파티로 사냥', pc(r.hunt - r.solo, r.hunt), '· 서버 파티', pc(r.pair, r.hunt), '| 한 봇이 하루에: 나가기', (r.per * 24).toFixed(2), '· 끊김/교대', (r.gone / N / hours * 24).toFixed(1), '· CC', (r.cc / N / hours * 24).toFixed(1), '| 초대', r.invite, '들어옴', r.join, '거절 · 이미 파티', r.refuse, '꽉 참', r.full, '넘겨줌', r.promote, '내보냄', r.kick, '| 20분 안에 다시', r.back.length, '| 인원 넘음', pc(r.split, r.hunt), '· 한 채널에 두 파티', pc(r.chan, r.hunt));
    // 기준: 사냥의 85% 넘게 파티, 초대가 거의 안 엇갈림, 나가기는 하루 10번 아래, 인원 넘침 · 한 채널 두 파티는 1% 아래
    if (r.solo / r.hunt > 0.15 || r.refuse > 1 + r.invite * 0.05 || r.per * 24 > 10 || r.split / r.hunt > 0.01 || r.chan / r.hunt > 0.01) { fail++; console.log('  FAIL 기준을 벗어났어요'); }
    if (process.env.SHOW) console.log(r.log.slice(0, 40).map(([t, n, a]) => Math.round((t - 1e12) / MIN) + '분 ' + n + ' ' + a).join('\n'));
  }
  process.exit(fail ? 1 : 0);
}
