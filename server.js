// VCW (2026-12-30 새로 씀): 타워가 PC의 빈 자리에 Violet 계정을 넣고, 지금 아무도 안 쓰는 프록시를 붙여 켜고,
// (프록시는 계정에 묶지 않고 돌려 써요: 같은 때에 한 게임만 쓰면 돼요. 못 들어간 프록시만 격리)
// 첫 캐릭터가 22레벨이 되면 그 계정을 닫고 쉬게 하고(rest) 다음 계정을 넣어요. 쉬는 시간은 15레벨을 찍은 때부터 72시간까지. 새 계정을 다 넣은 뒤에는 72시간이 지난 계정을 다시 켜서 이어 해요.
// 캐릭터 3개가 22레벨이 된 뒤 마을에서 20분 가만히 있으면 그 계정을 완료로 표시하고 다음 계정을 넣어요.
// 타워가 켠 게임이 5분 안에 게임 안에 못 들어가면 같은 프록시로 껐다 켜요 (프록시를 바꾸거나 격리하지 않아요. 2027-01-02 형). 3번 모두 못 들어가면 그때 밴 의심. 확정은 형이 화면에서 해요.
// 판단은 모두 여기서, 타워 루아(lua/vcw_tower.lua)는 본 것을 보내고 받은 일만 해요.
// 타워 루아는 PC마다 따로가 아니라 똑같은 파일 하나가 모든 게임에서 돌아요 (0.7.0). 게임은 켜는 루아가 도는 그 PC에서만 켜지니,
// 서버가 「이 계정은 PC 몇 번에 앉혔다」로 PC를 알고, 그 PC에서 살아 있는 아무 게임에게나 다음 게임을 켜게 해요. PC마다 첫 게임만 형이 켜요.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zip = require('./zip');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'vcw.json');   // 예전 VCW의 파일(stats.json · logs 등)은 건드리지 않아요
const PUBLIC_DIR = path.join(__dirname, 'public');
const API_TOKEN = process.env.API_TOKEN || '';
const LUA_TOKEN = process.env.LUA_TOKEN || process.env.HUB_LUA_TOKEN || '';
const OPEN_ACCESS = !!process.env.OPEN_ACCESS && process.env.OPEN_ACCESS !== '0';
const MAPS = require('./maps.json');   // 맵 번호 → 이름 · 마을인지
const TOWER_V = (fs.readFileSync(path.join(__dirname, 'lua', 'vcw_tower.lua'), 'utf8').match(/version\s*=\s*"([\d.]+)"/) || [])[1] || '?';

// 화면 파일의 버전: 배포로 바뀌면 열려 있던 탭이 알아서 새로고침해요 (예전 화면 코드가 새 데이터를 받아 오류가 나지 않게)
const UI_V = crypto.createHash('sha1').update(['index.html', 'app.js', 'style.css'].map((f) => fs.readFileSync(path.join(__dirname, 'public', f), 'utf8')).join('\0')).digest('hex').slice(0, 10);
const SETTINGS = process.env.VCW_PROFILE || '형1';   // 게임을 켤 때 늘 붙이는 Violet 설정 프로필 이름
const MORE = { 2: process.env.VCW_PROFILE2 || '형22', 3: process.env.VCW_PROFILE3 || '형3' };   // 2번 · 3번 슬롯을 키울 때 붙이는 설정 프로필 (그 슬롯에 캐릭터를 새로 만들고 들어가요: 2027-01-02 형이 확인)
const quote = (n) => '「' + MORE[n] + '」', ro = (x) => x + (/[036]」?$/.test(x) ? '으로' : '로'), eul = (x) => x + (/[013678]」?$/.test(x) ? '을' : '를');   // 숫자로 끝나는 이름에 맞는 조사
const MIN = 60 * 1000;
const RULE = {
  level: 22,              // 이 레벨이 된 캐릭터를 세요
  chars: 3,               // 몇 개가 되면
  afk: 20 * MIN,          // 그 뒤 마을에서 이만큼 가만히 있으면 완료
  trade: 72 * 60 * MIN,   // 첫 캐릭터가 tradeLevel이 된 때부터 이만큼 지날 때까지 쉬어요
  tradeLevel: 15,         // 72시간을 세기 시작하는 레벨
  restLevel: 22,          // 닫고 재우는 레벨
  makeWait: 10 * MIN,     // 2번째 캐릭터를 만드는 동안은 게임 밖에 이만큼 있어도 기다려요
  oldWait: 5 * MIN,       // 형22로 켰는데 이미 22레벨인 캐릭터로 이만큼 들어와 있으면 닫아요 (형22는 늘 2슬롯이라 이럴 일이 없어야 해요)
  tryout: 5,              // 2번째 캐릭터가 이만큼 잘 들어간 것을 볼 때까지는, 한꺼번에 이만큼만 켜 봐요
  moreBad: 3,             // 2번째 캐릭터가 안 만들어지는(또는 자꾸 더 만들어지는) 계정이 이만큼이면 멈추고 형에게 알려요
  swap: true,             // 15레벨을 찍은 계정이 자리를 기다리면, 켜져 있는 15레벨 미만 게임을 내리고 그 자리에 넣어요 (한 PC에서 한 번에 하나씩)
  swapBan: 3,             // 15레벨을 찍은 계정이 30분 안에 이만큼 밴 의심이 되면 바꾸기를 멈춰요 (잘 돌던 게임만 잃지 않게)
  tries: 2,               // 켰는데 창이 그냥 꺼져 버리는 일이 이만큼 이어지면 한 번 못 들어간 것으로 봐요 (켜진 채 못 들어가면 loginWait 한 번으로 바로)
  misses: 3,              // 한 계정이 이만큼 이어서 못 들어가면 밴 의심. 그 전에는 같은 프록시로 다시 켜기만 해요
  streak: 3,              // 한 PC에서 새로 들어간 게임 없이 이만큼의 계정이 못 들어가면 PC 렉 · 설정 문제로 보고, 그 PC는 밴 의심을 멈추고 다시 켜기만 해요
  cap: 64,                // Violet이 루아에 알려 주는 켜진 게임 목록은 64개에서 잘려요 (2026-12-31 라이브에서 확인). 여기까지 찼으면 목록에 없어도 연락하는 게임은 켜진 걸로 봐요
  loginWait: 5 * MIN,     // 켠 뒤 이만큼 지나도 게임 안이 아니면 못 들어간 것
  blink: 60 * 1000,       // 다시 켜 달라고 하지도 않았는데 이 안에 돌아온 것은 진짜 꺼진 게 아니에요
  fresh: 25 * 1000,       // 이 안에 연락한 게임은 Violet 목록에 없어도 켜진 거예요
  quiet: 40 * 1000,       // 끄기를 보낸 뒤 이만큼 연락이 없어야 진짜 꺼진 것으로 봐요 (Violet은 안 꺼져도 됐다고 답할 때가 있어요). 그 전에는 프록시를 다른 계정에 안 줘요
  undead: 3 * MIN,        // 끈 게임이 이 안에 다시 나타나면 (자동 다시 켜기 등) 또 꺼요
  lastGap: 10 * MIN,      // 켜기를 tries번 이어서 보냈는데 창이 안 나타나면, 이만큼 쉬었다가 한 번 더 켜 보고 그래도 안 나타나야 밴 의심
  slowGap: 15 * MIN,      // 그 뒤에도 밴 의심으로 안 볼 때(PC가 고장 난 것 같을 때)는 이 간격으로 한 번씩만 켜요 (PC에 멈춘 창이 쌓이지 않게)
  launchGap: 5 * MIN,     // 같은 계정을 다시 켜는 간격 (켜 달라고 한 뒤 게임이 뜨기까지 보통 3~5분: 2027-01-01 라이브에서 확인)
  lateWait: 8 * MIN,      // 마지막 켜기 뒤 이만큼 안 나타나야 밴 의심
  pcGap: 30 * 1000,       // 한 PC에서 게임을 켜는 간격
  queue: 4,               // 한 PC에서 아직 안 뜬 게임이 이만큼이면 더 안 보내요 (런처가 밀려서 멀쩡한 계정이 안 나타나는 것처럼 보이지 않게)
  again: MIN,             // 프록시 붙이기 · 끄기를 다시 보내는 간격
  live: MIN,              // 게임의 루아가 이 안에 연락했으면 살아 있음
  full: 9 * 1000,         // Violet 목록 전체는 게임 하나에게만, 이 간격으로 받아요 (목록은 계정 전체가 같아요)
  hand: 10 * MIN,         // PC에 살아 있는 게임이 끝난 계정 하나뿐이면, 다음 게임이 켜질 때까지 이만큼은 안 끄고 기다려요
  ops: 8,                 // 한 번에 맡기는 일 (Violet: 5개 뒤로 1초에 1개)
};

let db = { pcs: [], accounts: {}, holds: {}, last: {}, events: [], logs: [] };   // holds: 격리한 프록시 ('ip:port' → { at, why, account }), last: 프록시를 마지막으로 붙인 때 (오래 쉰 것부터 돌려 써요)
let snap = null;                                             // 타워가 마지막으로 보낸 Violet 목록
const agents = new Map();                                    // 루아가 연락하는 게임: 프로필 번호 → { at, v }
let boot = 0;                                                // 서버가 켜지고 첫 연락을 받은 때
let asked = 0, oldTower = null;                              // 목록을 마지막으로 달라고 한 때, 0.6.0까지의 타워가 연락한 때
let jobs = [];     // 게임에 맡긴 일과 그 결과 (최근 60개, 서버가 다시 켜지면 비어요). ok가 null이면 아직 답이 없어요
const bags = new Map();   // 마지막으로 받은 가방 통째 (프로필 번호 → { at, char, meso, crit, items }). 서버가 다시 켜지면 비고 1분 안에 다시 차요. 화면에 쓰는 것만 골라 a.bags에 남겨요
let slotSid = {};   // Violet에 있는 「형22」 · 「형3」 설정 프로필 번호 { 2: 번호, 3: 번호 }
let probe = null;   // 마지막으로 읽은 Violet 정지 표시 칸들 (화면 · 확인용)
let dirty = false;
function load() {
  try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch { /* 처음 */ }
  // 5분 한 번으로 밴 의심이 됐던 계정(2026-12-31 하루 규칙)은 대기로 되돌려요
  for (const a of Object.values(db.accounts)) if (a.state === 'ban' && !a.ban_ok && /^켜고 \d+분 동안/.test(a.ban_why || '')) {
    a.state = 'new'; delete a.ban_at; delete a.ban_why; for (const [k, h] of Object.entries(db.holds)) if (h.account === a.id) delete db.holds[k];
    ev('seat', label(a) + ' 밴 의심을 대기로 되돌림', Date.now());
  }
  // 2027-01-02까지: 게임에 못 들어가면 프록시를 격리하고 바꿨어요. 형이 그러지 말라고 해서, 그렇게 격리한 것은 풀어요
  for (const [k, h] of Object.entries(db.holds)) if (!h.account && String(h.why || '').startsWith(SLOW)) delete db.holds[k];
  for (const a of Object.values(db.accounts)) { if (Array.isArray(a.slow)) { a.missed = Math.min(a.slow.length, RULE.misses - 1); delete a.slow; } delete a.skip; }
  // 2026-12-31 9-006: 끄기가 안 먹어 자리 밖에서 계속 돌던 게임. 돌던 PC 자리에 도로 앉혀서 이어 해요 (한 번만)
  if (!db.strays) {
    db.strays = true;
    for (const a of Object.values(db.accounts)) { const p = a.was_pc && pcOf(a.was_pc); if (a.state === 'new' && a.running && a.in_game && a.first15_at && !a.pc && !a.stop && p && Object.values(db.accounts).filter((x) => x.pc === p.no && x.state === 'run').length < p.seats) { a.state = 'run'; a.pc = p.no; ev('seat', label(a) + ' 끄기가 안 돼서 계속 켜져 있었어요 → PC ' + p.no + ' 자리에 도로 앉혔어요', Date.now()); } }
  }
  // 2026-12-31 15:56에 Violet 목록이 깜빡여서 생긴 가짜 기록을 지워요
  if (db.offs) db.offs = db.offs.filter((o) => !(o.end === 'back' && (o.up === 0 || db.offs.some((x) => x !== o && x.id === o.id && Math.abs(ms(x.at) - ms(o.at)) < MIN))));
  // 2027-01-01 아이템 탭 첫 판에서 읽은 목장갑: 캐릭터 크리가 6까지면 목장갑은 많아야 1이라 그대로 알 수 있어요 (7부터는 아대 것일 수도 있어서 모름)
  for (const a of Object.values(db.accounts)) for (const b of Object.values(a.bags || {})) b.gloves = arr(b.gloves).map((g) => (g.crit !== undefined ? g : { worn: g.worn, left: g.left, up: g.up, crit: g.worn && b.crit != null && b.crit <= CRIT.base + 1 ? b.crit - CRIT.base : null }));
  if (!db.offs) { db.offs = []; for (const a of Object.values(db.accounts).filter((x) => x.state === 'run' && !x.running && x.seen_at && x.char).sort((x, y) => ms(x.seen_at) - ms(y.seen_at))) offRec(a);   // 기록이 생기기 전에 꺼져 있던 것 (채널은 몰라요)
    for (const a of Object.values(db.accounts)) if (a.running && a.char && !a.up_at) a.up_at = (a.launch && a.launch.at) || ms(a.started_at) || Date.now(); }
  huntInit(Date.now());
}
function flush() { if (!dirty) return; dirty = false; fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); }
const save = () => { dirty = true; };

class Bad extends Error { constructor(m, status = 400) { super(m); this.status = status; } }
const iso = (t) => new Date(t).toISOString(), ms = (s) => (s ? new Date(s).getTime() : 0);
const str = (v, n) => (v == null ? '' : String(v).slice(0, n));
const int = (v, lo, hi, d) => { const n = Number(v); return Number.isInteger(n) && n >= lo && n <= hi ? n : d; };
const arr = (v) => (Array.isArray(v) ? v : []);
const pcOf = (no) => db.pcs.find((p) => p.no === no);
const pxKey = (x) => x.ip + ':' + x.port;
const label = (a) => (a.tag || (a.t ? 'T-' + a.t : a.name) || '이름 없음') + ' (#' + a.id + ')';
// Violet 프로필 이름: 그 PC에 들어온 순번 (1-001). 완료는 앞에 OK, 쉬는 중은 22, 밴 의심은 BAN?, 확정한 밴은 BAN, 확인해 보니 안 켜지는 새 계정은 NO. 자리에 앉은 적 없는 계정은 그대로 둬요
// 자동 켜기를 멈춘 동안 이름 없이 들어온 계정(확인할 계정)은 들어온 차례로 T-1, T-2 … 자리에 앉은 뒤에도 뒤에 붙여서(1-036 T-12) 나중에 골라낼 수 있어요
const seatName = (a) => [a.tag, a.t && 'T-' + a.t].filter(Boolean).join(' '), freshName = (a) => (a.t ? 'T-' + a.t : a.orig);
const wantName = (a) => (a.dup ? dropName(a) : a.state === 'new' && a.check && a.check.end && a.check.ok === false ? 'NO ' + (freshName(a) || a.id) : !a.tag && (a.state === 'new' || !a.t) ? (a.t || (/^NO /.test(a.name || '') && a.check && a.check.ok) ? freshName(a) || null : null) : a.state === 'done' ? 'OK ' + seatName(a) : a.state === 'rest' ? RULE.restLevel + (doneChars(a) > 1 ? 'x' + doneChars(a) : '') + ' ' + seatName(a) : a.state === 'ban' ? (a.ban_ok ? 'BAN ' : 'BAN? ') + seatName(a) : seatName(a));
function ev(kind, text, now) { db.events.unshift({ at: iso(now), kind, text }); if (db.events.length > 500) db.events.length = 500; save(); }

// 게임이 본 일 (타워 루아 0.11.0부터): 거탐 창 · 맵과 채널이 바뀐 때 · GM 의심. 밴되기 직전에 무슨 일이 있었는지 보려고 남겨요
function sawIn(a, b, now) {
  if (!Array.isArray(b.saw)) { delete a.watch; return; }   // 예전 루아: 거탐이 안 뜬 것이 아니라 모르는 것
  if (!a.watch) a.watch = now;
  const gm = Number(b.gm); if (b.gm != null && gm >= 0 && gm < 86400) a.gm_at = now - Math.round(gm * 1000);
  for (const x of b.saw.slice(0, 40)) {
    const at = now - int(x && Math.round(x.ago), 0, 86400000, 0), e = x && x.e, lies = a.lies = a.lies || [], open = lies[0] && !lies[0].closed ? lies[0] : null;
    if (e === 'map') {
      const map = int(x.map, 0, 999999999, null), channel = int(x.ch, 0, 999, null), t = a.trail = a.trail || []; if (map == null || (t[0] && t[0].map === map && t[0].channel === channel)) continue;
      t.unshift({ at, map, channel }); if (t.length > 6) t.length = 6;
    } else if (e === 'appeared' || (e === 'started' && !open)) {
      if (open && at - open.at < 1000) continue;   // 답을 못 받아 다시 보낸 것
      lies.unshift({ at, ...(e === 'started' ? { tried: true } : {}) }); a.lie_n = (a.lie_n || 0) + 1; if (lies.length > 5) lies.length = 5;
    } else if (open && e === 'started') open.tried = true;
    else if (open && (e === 'ended' || e === 'closed')) { open.end = at; if (e === 'closed') open.closed = true; }
  }
}
const mapName = (map) => (MAPS[map] || {}).n || '맵 ' + map;
// 마지막 연락에서 거꾸로 몇 초 전이었는지. 지켜보지 않은 계정은 null
function before(a) {
  if (!a.watch) return null;
  const end = ms(a.seen_at), sec = (t) => Math.max(0, Math.round((end - t) / 1000)), l = arr(a.lies)[0];
  return { lie: l ? { ago: sec(l.at), len: l.end ? Math.max(0, Math.round((l.end - l.at) / 1000)) : null, tried: !!l.tried } : null, lies: a.lie_n || 0, gm: a.gm_at ? sec(a.gm_at) : null, trail: arr(a.trail).map((x) => ({ ago: sec(x.at), map: mapName(x.map), channel: x.channel })) };
}

// 꺼진 기록: 타워가 끈 것이 아닌데 꺼진 게임 (튕김 · 밴). 꺼지기 직전에 본 것을 남겨요. end: 그 뒤 어떻게 됐는지 (back = 다시 들어감, ban = 밴 의심)
function offRec(a) {
  db.offs = db.offs || [];
  db.offs.unshift({ at: a.seen_at, id: a.id, tag: a.tag || a.name, pc: a.pc, char: a.char || null, level: a.level || null, map: a.map_name || null, channel: a.channel ?? null, proxy: a.proxy || null, up: a.up_at ? Math.max(0, Math.round((ms(a.seen_at) - a.up_at) / MIN)) : null, before: before(a) });
  if (db.offs.length > 1000) db.offs.length = 1000; save();
}
function offEnd(a, end, now) {
  const r = (db.offs || []).find((x) => x.id === a.id); if (!r || r.end) return;
  if (end === 'back' && now - ms(r.at) < RULE.blink && !(a.launch && a.launch.at > ms(r.at))) db.offs = db.offs.filter((x) => x !== r); else r.end = end;   // 금방 돌아왔으면 Violet 목록이 깜빡인 것이라 지워요
}

const topLevel = (a) => Math.max(0, ...Object.values(a.chars || {}).map((c) => c.max));
// 프로필마다 들어가는 슬롯이 정해져 있어요: 「형1」은 늘 1슬롯, 「형22」는 늘 2슬롯, 「형3」은 늘 3슬롯. 그래서 켤 때 어느 프로필을 줄지와, 몇 레벨에서 끌지만 정해요.
//   아직 22레벨이 아닌 가장 앞 슬롯의 프로필로 켜고, 그 캐릭터가 22레벨이면 닫아요. 세 슬롯이 모두 22레벨이면 완료예요
// 어디까지 했는지는 캐릭터 이름마다 따로 적은 레벨로 알아요 (a.chars[이름] = { max, slot: 2번째부터 적어요 }).
// a.more: 2번째 · 3번째를 키우려고 켠 계정 { n: 슬롯, want: 22레벨 캐릭터가 이만큼이면 닫기, at, char: 키우는 캐릭터, old: 이미 22인 캐릭터로 들어와 있기 시작한 때 }
// Violet에 「형22」가 없으면 예전 규칙이에요: 15레벨부터 센 72시간을 쉰 뒤 형1로 이어 해요 (「바로 이어 하기」 · 「묶어서 켜기」를 누른 것은 안 기다려요). 「형3」만 없으면 2번째까지 하고 기다려요
const bySlots = () => !!slotSid[2];
const rec = (n) => { const m = db.more = db.more || {}; return m[n] = m[n] || {}; };   // 슬롯마다 { ok, bad: 잘된 · 이어서 안 된 계정 수, off, why }
const slotOn = (n) => !(db.more && db.more[n] && db.more[n].off);
function filled(a) {   // 22레벨을 찍은 슬롯들. 슬롯을 안 적어 둔 캐릭터(형1로 키운 것)는 앞 슬롯부터로 봐요
  const done = Object.values(a.chars || {}).filter((c) => c.max >= RULE.level), out = new Set(done.map((c) => c.slot).filter(Boolean));
  for (let n = 1, loose = done.filter((c) => !c.slot).length; n <= RULE.chars && loose > 0; n++) if (!out.has(n)) { out.add(n); loose--; }
  return out;
}
const nextSlot = (a) => { const f = filled(a); for (let n = 1; n <= RULE.chars; n++) if (!f.has(n)) return n; return 0; };   // 다음에 키울 슬롯. 다 키웠으면 0
const canMore = (a) => { const n = nextSlot(a); return n > 1 && !a.more_no && !a.call ? n : 0; };
const startMore = (a, n, now) => { a.more = { n, want: doneChars(a) + 1, at: iso(now) }; };
const endOf = (a) => (bySlots() && !nextSlot(a) ? 'done' : 'rest');
const mustRest = (a, now) => !a.call && topLevel(a) >= RULE.restLevel && (bySlots() ? !a.more && nextSlot(a) !== 1 : !!a.first15_at && !a.early && now - ms(a.first15_at) < RULE.trade);
const isFull = (a, now) => (a.more ? !a.call && doneChars(a) >= a.more.want : mustRest(a, now));
function moreFail(a, n, what, now) {
  const m = rec(n); m.bad = (m.bad || 0) + 1; ev('level', label(a) + ' ' + what, now);
  if (m.bad >= RULE.moreBad && !m.off) { m.off = iso(now); m.why = m.bad + '개 계정이 이어서 안 됐어요. 마지막: ' + label(a) + ' ' + what; ev('tower', n + '번째 캐릭터 키우기를 멈췄어요: ' + m.why, now); }
}
const swapHeld = (now) => all().filter((a) => a.state === 'ban' && !a.vban && a.first15_at && now - ms(a.ban_at) < 30 * MIN).length >= RULE.swapBan;
const doneChars = (a) => Object.values(a.chars || {}).filter((c) => c.max >= RULE.level).length;
const all = () => Object.values(db.accounts);
const seated = (pc) => all().filter((a) => a.pc === pc && a.state === 'run');
const alive = (a, now) => agents.has(a.id) && now - agents.get(a.id).at < RULE.live;
const pcFor = (a) => a.pc || (a.stop && !a.stray ? a.was_pc : null) || null;   // 그 게임이 켜져 있는 PC (자리에서 내렸어도 꺼지기 전까지는 그 PC)
const crew = (pc, now) => all().filter((a) => a.running && !a.wild && pcFor(a) === pc && alive(a, now));   // 그 PC에서 다음 게임을 켜 줄 수 있는 게임들
function giveTag(a, p) { if (a.tag && a.tag.startsWith(p.no + '-')) return; p.seq = (p.seq || 0) + 1; a.tag = p.no + '-' + String(p.seq).padStart(3, '0'); }

// 이 PC에서 새로 들어간 게임 없이 여러 계정이 못 들어갔는지 (p.bad: 그동안 못 들어간 계정들)
const stuck = (p) => (p.bad || []).length >= RULE.streak;
const SLOW = '게임에 못 들어감 (느린 듯): ';
// 켰는데 못 들어감: 같은 프록시로 다시 켜요. 프록시는 안 바꾸고 격리도 안 해요 (2027-01-02 형). 이어서 misses번 못 들어가면 밴 의심. 밴 의심이 됐으면 true
function miss(a, p, why, now) {
  a.launch.n = 0; if (stuck(p)) return false;
  if (!(p.bad = p.bad || []).includes(a.id)) p.bad.push(a.id);
  a.missed = (a.missed || 0) + 1;
  if (a.missed >= RULE.misses) { ban(a, a.missed + '번 이어서 ' + why, now); return true; }
  ev('launch', label(a) + ' ' + why + ' → 같은 프록시로 다시 켜요 (' + a.missed + '/' + RULE.misses + ')', now);
  return false;
}

// 켰는데 루아가 한 번도 연락하지 않음: 프록시도 계정도 아니고 스크립트가 안 켜진 것이라, 격리 · 밴 의심 없이 다시 켜기만 해요
function noLua(a, p, now) {
  a.launch.n = 0; a.nolua = (a.nolua || 0) + 1;
  ev('launch', label(a) + ' 루아 스크립트가 안 켜져서 다시 켜요 (' + a.nolua + '번째, PC ' + p.no + ')', now);
}

// 이어서 켜 보는 횟수: 처음엔 tries번, 그래도 안 나타나서 쉬었다 켤 때는 한 번씩. gapOf는 마지막 켜기 뒤 다시 켜기까지 쉬는 시간
const triesOf = (a) => (a.noshow ? 1 : RULE.tries);
const gapOf = (a) => (!a.noshow || (a.launch && a.launch.n) ? RULE.launchGap : a.noshow <= RULE.tries ? RULE.lastGap : RULE.slowGap);
// 켜 달라고 했고 Violet도 받았는데 게임이 한 번도 안 나타남: 밴된 계정이 이래요 (2026-12-31 형이 확인) → 2번 이어서, 10분 뒤 한 번 더 켜 보고 밴 의심, 자리는 다음 계정.
// 런처가 고장 나도 똑같아 보이니, 아직 한 번도 못 논 계정이 줄줄이 이러면(stuck) 밴 의심을 멈추고 천천히 다시 켜 봐요. 밴 의심이 됐으면 true
function noShow(a, p, now) {
  a.noshow = (a.noshow || 0) + a.launch.n; a.launch.n = 0;
  if (a.noshow <= RULE.tries) { ev('launch', label(a) + ' 켜기를 ' + a.noshow + '번 보냈는데 게임이 안 나타나서 ' + Math.round(RULE.lastGap / MIN) + '분 뒤에 한 번 더 켜 봐요', now); return false; }
  const played = Object.keys(a.chars || {}).length > 0;
  if (!played && stuck(p)) return false;
  if (!played && !(p.bad = p.bad || []).includes(a.id)) p.bad.push(a.id);
  ban(a, '켜기를 ' + a.noshow + '번 보냈는데 게임이 안 나타남', now); return true;
}

// Violet의 정지 표시 (타워 루아 0.9.0부터): 정지라고 읽히는 칸이 있으면 그 글, 없으면 ''. 숫자만 있는 칸은 뜻을 모르니 안 써요
function banMark(m) {
  for (const [k, v] of Object.entries(m && typeof m === 'object' ? m : {})) {
    if (v === true && /ban|susp/i.test(k) && !/un_?ban|not_/i.test(k)) return k;
    if (typeof v !== 'string' || /\b(not|un|no|never|none|temp\w*)[\s_-]*(ban|susp|perm)|아님|없음|해제/i.test(v)) continue;
    if (/영구|\bbanned\b/i.test(v) || (/ban|susp/i.test(k) && /perm/i.test(v))) return str(v, 80);
  }
  return '';
}
// Violet에서 지워도 되는 계정: 타워가 알아챈 밴을 형이 확정한 것만. 손으로 밴이라고 표시한 것은 안 지워요 (잘못 눌러 멀쩡한 계정을 지우지 않게)
const canDelete = (a) => a.dup ? canDrop(a) : a.state === 'ban' && !!a.ban_ok && !a.gone && !a.running && !!a.ban_why && a.ban_why !== HAND;
// 한 번 더 들어온 계정: 확인하려고 넣은 T 계정 가운데 한 번도 안 켜 본 것만. 자리에 앉은 적 있거나 캐릭터가 있는 계정은 못 지워요
const canDrop = (a) => !a.pc && !a.running && !a.gone && (a.t ? (a.state === 'new' || (a.dup && a.state === 'done')) && !a.tag && !a.started_at && !(a.check && a.check.s) && !Object.keys(a.chars || {}).length : canOld(a));
const canOld = (a) => !a.t && !!a.kept && (a.state === 'new' || a.state === 'rest');   // 형이 보관해 둔 계정. 달라고 할 때(old)만
const DUP = 'BAN DUP T-', OLD = 'BAN OLD ', dropName = (a) => (a.t ? DUP + a.t : OLD + (a.tag || a.id));   // 루아는 이름이 BAN으로 시작하는 것만 지워요 (타워 루아 0.9.1부터)
const HAND = '형이 표시', DELETE_V = '0.9.1';   // 지우기를 할 줄 아는 타워 루아
const newer = (v, than) => { const n = (x) => String(x || '').split('.').reduce((s, y) => s * 1000 + (Number(y) || 0), 0); return n(v) >= n(than); };
// 목록에서 정지로 보이는 계정을 바로 밴 확정해요. 지금 게임 안에 있는 계정이 여럿이거나 한꺼번에 20개 넘게 새로 정지로 읽히면 칸을 잘못 읽은 것으로 보고 아무것도 안 해요
function readMarks(b, now) {
  if (!Array.isArray(b.fields)) return;   // 0.9.0 전 루아가 보낸 목록
  const marked = arr(b.profiles).map((x) => [db.accounts[x.id], banMark(x.marks), x.marks]).filter(([a]) => a), hit = marked.filter(([, why]) => why), playing = hit.filter(([a]) => a.in_game);
  const fresh = hit.filter(([a]) => a.state !== 'ban' && a.state !== 'done').length;   // 한꺼번에 너무 많이 새로 정지로 읽혀도 형이 볼 때까지 안 써요
  const some = (f) => marked.filter(([a, , m]) => m && f(a)).slice(0, 4).map(([a, , m]) => ({ id: a.id, marks: m }));
  probe = { at: iso(now), fields: b.fields.slice(0, 60).map((x) => str(x, 60)), n: hit.length, ok: playing.length <= 2 && fresh <= 20, ban: some((a) => a.state === 'ban'), live: some((a) => a.in_game) };
  if (!probe.ok) return;
  for (const [a, why] of marked) {
    if (!why) { if (!a.web_ban) delete a.vban; continue; }
    if (!a.in_game) banSeen(a, why, now);
  }
}
// Violet에 정지로 나온 계정 하나를 밴으로 확정해요
function banSeen(a, why, now) {
  a.vban = why;
  if (a.state === 'done') return;   // 다 키운 계정은 완료로 두고 표시만 해요
  const said = 'Violet에 「' + why + '」로 나와요';
  if (a.state !== 'ban') { const p = pcOf(a.pc); ban(a, said, now, true); if (p && p.bad) p.bad = p.bad.filter((id) => id !== a.id); }
  else if (!a.ban_ok) { a.ban_ok = true; for (const h of Object.values(db.holds)) if (h.account === a.id) h.why = '밴: ' + label(a); ev('ban', label(a) + ' 밴 확정 (' + said + ')', now); }
}

// 일시 정지 (2027-01-02, White Room에 갔던 계정이 12시간 정지): 밴이 아니에요. 자리를 비우고, 풀리는 때가 지나면 다시 차례를 기다려요. 프록시는 격리하지 않아요
const kst = (t) => { const d = new Date(t + 9 * 60 * MIN); return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + d.toISOString().slice(11, 16); };
const SUS = /일시 ?정지|temporar|suspend/i, susp = (a, now) => !!a.sus && now < ms(a.sus.until) + 5 * MIN;
function susEnd(text, now) { const m = String(text).match(/(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)/), t = m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : NaN; return Number.isFinite(t) ? Math.min(t, now + 90 * 24 * 60 * MIN) : now + 24 * 60 * MIN; }   // Violet이 적어 준 때(UTC). 못 읽으면 하루
function susSeen(a, text, now) {
  const until = susEnd(text, now); if (until <= now || a.in_game || (a.state === 'ban' && a.ban_ok)) return false;
  const told = a.sus && a.sus.until === iso(until); a.sus = { at: told ? a.sus.at : iso(now), until: iso(until) };
  if (a.state === 'ban') { for (const [k, h] of Object.entries(db.holds)) if (h.account === a.id) delete db.holds[k]; if (pcOf(a.was_pc)) delete pcOf(a.was_pc).bad; delete a.ban_at; delete a.ban_why; unseat(a, 'new', now); }
  else if (a.state === 'run') { const p = pcOf(a.pc); if (p && p.bad) p.bad = p.bad.filter((id) => id !== a.id); offEnd(a, 'sus', now); unseat(a, 'new', now); }
  if (!told) ev('ban', label(a) + ' 일시 정지. ' + kst(until) + '에 풀리면 다시 차례를 기다려요 (프록시는 그대로)', now); save(); return true;
}

// 계정을 자리에서 내려요: 완료 · 밴 의심 · 되돌리기. 켜져 있으면 타워가 꺼요
function dropStop(why, now) { const l = all().filter((a) => a.dup && a.del); for (const a of l) { delete a.del; delete a.del_at; delete a.del_n; } delete db.drop; if (l.length) ev('ban', '계정 지우기를 멈췄어요 (' + why + '). ' + l.length + '개 남음', now); }
function unseat(a, state, now) {
  a.state = state; a.was_pc = a.pc || a.was_pc || null; a.pc = null; a.stop = true; delete a.early; delete a.call; delete a.more; delete a.launch; delete a.missed; delete a.nolua; delete a.noshow; delete a.afk; delete a.wait; delete a.ready; delete a.assign; delete a.stop_at; delete a.stop_since; delete a.del; delete a.del_at; delete a.del_n; delete a.del_err; delete a.stray;
  if (state === 'done') a.done_at = iso(now);
  if (state === 'ban') a.ban_at = iso(now); else delete a.ban_ok;
  save();
}
// 밴 의심이던 계정이 게임에 들어왔으면 밴이 아니에요: 프록시 격리를 풀고, 그 PC에 자리가 있거나 아직 안 켠 계정이 앉아 있으면 그 자리로 돌려놔요. 자리가 없으면 끄고 대기로.
// 「안 나타남」으로 의심한 것은 늦게라도 떴으면 한 번은 그것만으로 되돌려요. 형이 확정한 밴은 안 건드려요
function revive(a, now) {
  if (a.state !== 'ban' || a.ban_ok || !a.running || !(a.in_game || (!a.late && /^켜기를 \d+번 보냈는데/.test(a.ban_why || '')))) return;
  const p = pcOf(a.was_pc), r = (db.offs || []).find((x) => x.id === a.id); if (!a.in_game) a.late = true;
  for (const [k, h] of Object.entries(db.holds)) if (h.account === a.id) delete db.holds[k];
  if (p && p.bad) p.bad = p.bad.filter((id) => id !== a.id);
  if (r && r.end === 'ban') r.end = 'back';
  unseat(a, 'new', now); delete a.ban_at; delete a.ban_why;
  const full = p && seated(p.no).length >= p.seats, out = full ? seated(p.no).filter((x) => !x.running && !(x.launch && x.launch.at && now - x.launch.at < RULE.launchGap)).sort((x, y) => y.order - x.order)[0] : null;
  if (out) unseat(out, 'new', now);
  if (p && (!full || out)) { a.state = 'run'; a.pc = p.no; a.launch = { n: 0, at: now }; delete a.stop; delete a.off_by; }
  ev('seat', label(a) + ' 게임이 떠서 밴 의심을 풀었어요' + (a.pc ? ' (PC ' + a.pc + ')' : ', 빈 자리가 없어서 대기로'), now); save();
}
// Violet이 스스로 다시 켠 게임: 자동 다시 켜기가 켜진 프로필이, 타워나 에이전트가 켜지 않았는데 나타났어요. Violet은 「아무 컴퓨터」에서 다시 켜서 어느 컴퓨터에 떴는지 몰라요.
// 이 게임에게는 다른 게임을 켜라고 시키지 않고, 자동 다시 켜기를 끄고 게임도 꺼요 (tick). 서버가 다시 켜진 직후에는 모든 게임이 「방금 나타난」 것으로 보이지만, 자동 다시 켜기가 켜진 것만 해당돼요
function wildCheck(a, now) {
  const by = Math.max((a.launch && a.launch.at) || 0, a.helper || 0);
  if (a.relaunch && !(by && now - by < 20 * MIN)) { if (!a.wild) ev('launch', label(a) + ' Violet이 스스로 다시 켠 게임이에요 (자동 다시 켜기). 어느 컴퓨터에 떴는지 몰라서 자동 다시 켜기를 끄고 게임도 꺼요', now); a.wild = now; delete a.wild_at; save(); }
  else if (a.wild) { delete a.wild; delete a.wild_at; }
}
function hold(key, why, account, now) { if (key && !db.holds[key]) { db.holds[key] = { at: iso(now), why, account: account || null }; save(); } }

/* ---------- 어느 컴퓨터에서 도는지 (타워 루아 0.15.1부터) ---------- */
// 게임이 「지금 시각 − 윈도우가 켜진 뒤 흐른 시간」(= 그 컴퓨터가 켜진 때)을 보내요. 같은 컴퓨터의 게임은 값이 같고 컴퓨터마다 달라요.
// VCW가 아는 PC 번호는 「누가 켰는지」로 따라가는 것이라, 첫 게임이 다른 컴퓨터에 켜지면 그 PC 자리가 통째로 남의 컴퓨터에 쌓여요 (2027-01-02: PC 4 · 5에 50개 넘게 몰림)
// 그래서: ① 한 컴퓨터에 두 PC 자리의 게임이 섞여 있으면 그 컴퓨터에서는 더 안 켜요 ② 새로 뜬 게임이 남의 PC 컴퓨터에 있으면 바로 꺼요 ③ 화면에 알리고, 형이 한 번에 정리할 수 있어요
const mach = new Map();      // 프로필 번호 → { at, first: 이번에 켜져서 처음 연락한 때, s: [[받은 때, 값]…], f: 최근 3분의 가장 작은 값, up: 컴퓨터가 켜진 지 몇 분 }
const MACH = { near: 150, live: 40000, keep: 3 * MIN, min: 3, old: 5 * MIN, fresh: 4 * MIN, again: 30 * MIN, strikes: 2 };
const told = new Map();      // 같은 알림을 30분에 한 번만
function machIn(id, mt, now) {
  const f = Number(mt[0]) * 1e6 + Number(mt[1]); if (!Number.isFinite(f) || f <= 0) return;
  let m = mach.get(id); if (!m || now - m.at > MACH.live) m = { s: [], first: now };   // 다시 켜진 게임은 처음부터 봐요 (다른 컴퓨터일 수 있어요)
  m.s.push([now, f]); m.s = m.s.filter(([t]) => now - t < MACH.keep); m.f = Math.min(...m.s.map((x) => x[1])); m.at = now; m.up = Number(mt[2]) || 0; mach.set(id, m);
}
// 같은 컴퓨터끼리 묶기: 값을 줄 세워서 near(ms) 안에 붙어 있는 것끼리. by: PC 번호 → 그 컴퓨터에 떠 있는 그 PC 자리 게임 수 (0: PC를 모르는 게임)
function machines(now) {
  const l = [...mach].filter(([id, m]) => now - m.at < MACH.live && db.accounts[id] && db.accounts[id].running).map(([id, m]) => ({ id, f: m.f })).sort((x, y) => x.f - y.f), out = [];
  for (const x of l) { const g = out[out.length - 1]; if (g && x.f - g.last <= MACH.near) { g.ids.push(x.id); g.last = x.f; } else out.push({ ids: [x.id], last: x.f, f: x.f }); }
  for (const g of out) { g.n = g.ids.length; g.by = {}; for (const id of g.ids) { const pc = pcFor(db.accounts[id]) || 0; g.by[pc] = (g.by[pc] || 0) + 1; } g.up = mach.get(g.ids[0]).up; }
  return out;
}
// 이 방법을 쓸 수 있는지: 값이 게임마다 다 달라서 묶이는 것이 없거나, 거꾸로 모든 PC가 한 덩어리로 묶이면(값이 컴퓨터와 상관없다는 뜻) 못 써요
const machOk = (gs) => { const pcs = (g) => Object.keys(g.by).filter((pc) => pc !== '0'), all = new Set(gs.flatMap(pcs)); return gs.reduce((n, g) => n + g.n, 0) >= 4 && gs.some((g) => g.n >= 2) && !gs.some((g) => pcs(g).length >= 5) && !(all.size >= 3 && gs.length === 1); };
// 스스로 막기(더 안 켜기 · 잘못 뜬 게임 끄기)는 형이 켜야 해요. 꺼져 있으면 알리기만 해요 (처음에는 값이 제대로 오는지 보고 켜요)
const machAuto = () => db.mach_auto === true;
const apartKey = (a, b) => Math.min(a, b) + '|' + Math.max(a, b), apart = (a, b) => !!(db.apart || {})[apartKey(a, b)];   // 형이 「서로 다른 컴퓨터예요」라고 한 쌍
// 한 컴퓨터에 두 PC 자리의 게임이 섞여 있는 곳: [{ n, ids, pcs: [[PC, 게임 수]… 많은 것부터] }]
function mixed(now, gs = machines(now)) {
  if (!machOk(gs)) return [];
  return gs.map((g) => ({ n: g.n, ids: g.ids, up: g.up, pcs: Object.entries(g.by).map(([pc, n]) => [Number(pc), n]).filter(([pc]) => pc).sort((x, y) => y[1] - x[1] || x[0] - y[0]) }))
    .filter((g) => g.pcs.some(([x], i) => g.pcs.slice(i + 1).some(([y]) => !apart(x, y))));
}
// 이 게임(me)이 그 PC의 다음 게임을 켜도 되는지. 안 되면 이유를 돌려줘요. 예전 루아는 몰라서 그대로 켜요
function machBlock(p, me, now) {
  const m = mach.get(me); if (!machAuto() || !m || now - m.at > MACH.live) return null;
  const gs = machines(now); if (!machOk(gs)) return null;
  if (m.s.length < MACH.min) return '어느 컴퓨터인지 확인하는 중';
  const g = gs.find((x) => x.ids.includes(me)); if (!g) return null;
  const other = Object.keys(g.by).map(Number).filter((pc) => pc && pc !== p.no && !apart(pc, p.no));
  if (other.length) return '이 컴퓨터에 PC ' + other.join(' · ') + ' 자리 게임이 같이 떠 있어서 더 안 켜요';
  const n = (g.by[p.no] || 0) + (g.by[0] || 0); if (n >= p.seats + 2) return '이 컴퓨터에 게임이 ' + n + '개나 떠 있어서 더 안 켜요';
  return null;
}
const sayOnce = (key, kind, text, now) => { if (now - (told.get(key) || 0) < MACH.again) return; told.set(key, now); ev(kind, text, now); };
// 새로 뜬 게임이 남의 PC 컴퓨터에 있으면 (그 컴퓨터에 그 PC 게임이 5분 넘게 3개 넘게 있었고, 우리 PC 게임은 원래 없었으면) 자리에서 내리고 꺼요.
// 에이전트나 Violet이 다른 컴퓨터에 켠 것이에요. 2번 이어지면 에이전트가 그 PC는 더 안 켜요 (형이 다시 가르치거나 「다시 해 보기」를 누를 때까지)
function machCheck(a, now) {
  const m = mach.get(a.id), pc = a.pc; if (!machAuto() || !m || !pc || a.state !== 'run' || a.stop || m.s.length < MACH.min || now - m.first > MACH.fresh) return;
  const gs = machines(now); if (!machOk(gs)) return; const g = gs.find((x) => x.ids.includes(a.id)); if (!g) return;
  const old = (id) => now - mach.get(id).first >= MACH.old, at = (no) => g.ids.filter((id) => pcFor(db.accounts[id]) === no);
  if (at(pc).some((id) => id !== a.id && old(id))) return;   // 우리 PC 게임이 원래 여기 있었어요 (섞여 있는 것은 화면에서 형이 정리해요)
  const host = Object.keys(g.by).map(Number).filter((no) => no && no !== pc && !apart(no, pc) && at(no).filter(old).length >= 3).sort((x, y) => g.by[y] - g.by[x])[0]; if (!host) return;
  const p = pcOf(pc), n = (p.astray && now - p.astray.at < MACH.again ? p.astray.n : 0) + 1; p.astray = { at: now, n, to: host };
  ev('launch', label(a) + ' PC ' + pc + ' 자리인데 PC ' + host + ' 컴퓨터에 켜졌어요 → 꺼요' + (n >= MACH.strikes ? '. ' + n + '번째라서 에이전트는 PC ' + pc + '를 더 안 켜요 (에이전트에서 PC ' + pc + ' 고르는 방법을 다시 가르쳐 주세요)' : ''), now);
  unseat(a, 'new', now); a.stray = true; mach.delete(a.id); save();
}
function machView(now) {
  const gs = machines(now), ok = machOk(gs);
  return { games: gs.reduce((n, g) => n + g.n, 0), ok, auto: machAuto(), list: gs.map((g) => ({ n: g.n, by: g.by, up: g.up })), mixed: ok ? mixed(now, gs).map((g) => ({ n: g.n, pcs: g.pcs, up: g.up })) : [],
    astray: db.pcs.filter((p) => p.astray && p.astray.n >= MACH.strikes && now - p.astray.at < 12 * 60 * MIN).map((p) => ({ pc: p.no, to: p.astray.to, n: p.astray.n })) };
}

/* ---------- 타워 연락 ---------- */
// 모든 게임이 10초마다 짧게 연락해요 (me = 자기 프로필 번호). 서버가 full로 달라고 한 게임만 Violet 목록 전체를 바로 한 번 더 보내요
function tick(b, now = Date.now()) {
  const me = int(b && b.me, 1, Number.MAX_SAFE_INTEGER, null);
  if (!me) {
    if (!b || !b.pc) throw new Bad('게임 프로필 번호가 필요해요');
    if (!oldTower) ev('tower', '예전 타워 루아(v' + str(b.v, 12) + ')가 연락해요. 새 루아로 바꿔 주세요', now);
    oldTower = { at: now, v: str(b.v, 12) };
    return { ok: true, ops: [], note: '예전 타워 루아예요. VCW에서 새로 받아 「' + SETTINGS + '」에 넣어 주세요' };
  }
  const uid = str(b.uid, 40);   // 다른 Violet 계정의 목록이 섞이면 계정이 모두 없어진 것으로 보이니 받지 않아요 (PC를 다 지우면 새 계정으로 바꿀 수 있어요)
  if (uid && db.uid && uid !== db.uid && db.pcs.length) return { ok: true, ops: [], note: '다른 Violet 계정의 게임이에요. VCW 하나는 Violet 계정 하나만 맡아요' };
  if (uid && uid !== db.uid) { db.uid = uid; save(); }
  const self = b.self && typeof b.self === 'object' ? b.self : null;   // 0.8.0부터: 자기 레벨 · 맵 · 캐릭터를 직접 알려 줘요
  const met = agents.get(me), newly = !!db.accounts[me] && !(met && now - met.at < 2 * MIN);   // 이 게임이 (서버가 보기에) 방금 나타났어요
  boot = boot || now; agents.set(me, { at: now, v: str(b.v, 12), self: !!self }); if (Array.isArray(b.mt)) machIn(me, b.mt, now); else mach.delete(me);
  if (db.accounts[me]) { const a = db.accounts[me]; a.running = true; delete a.off_at; delete a.ghost; if (self) session(a, self, now); sawIn(a, b, now); if (b.bag && typeof b.bag === 'object') bagIn(a, b.bag, now); if (b.quest && typeof b.quest === 'object') questIn(a, b.quest); hatIn(a, b, now); if (newly) wildCheck(a, now); revive(a, now); machCheck(a, now); }
  for (const r of arr(b.results)) result(r, now);
  const ops = b.listed ? plan(b, me, now) : [];
  const a = db.accounts[me], p = a && pcOf(pcFor(a));
  let note = null;
  if (a && a.wild) {   // 어느 컴퓨터에 떴는지 모르는 게임: 다른 게임을 켜게 두지 않고 꺼요. 자리는 그대로라서 제 컴퓨터에서 다시 켜져요
    if (!(a.wild_at && now - a.wild_at < RULE.again)) { a.wild_at = now; ops.push({ op: 'norelaunch', key: 'norelaunch|' + a.id + '|' + now, profile_id: a.id, label: label(a) + ' 자동 다시 켜기 끔' }, { op: 'terminate', key: 'wild|' + a.id + '|' + now, profile_id: a.id, label: label(a) + ' (Violet이 스스로 켠 게임)' }); }
  } else if (p) {
    if (p.tower_lost) { ev('tower', 'PC ' + p.no + ' 다시 연락', now); delete p.tower_lost; }
    p.tower_at = iso(now); p.tower_v = str(b.v, 12); save();
    const op = checkLaunch(p, now) || launch(p, now, me); if (op) ops.push(op);
  } else if (a) note = '이 게임이 몇 번 PC에 있는지 몰라요. VCW 화면에서 PC를 골라 주세요';
  for (const o of ops) if (!o.key.startsWith('relaunch|')) jobs.unshift(   /* 자동 다시 켜기 맞추기는 몇 초마다 있어서 안 남겨요 */{ at: iso(now), key: o.key, op: o.op, label: str(o.label, 80), by: me, ok: null, why: null }); if (jobs.length > 60) jobs.length = 60;
  const full = !b.listed && now - asked >= RULE.full; if (full || b.listed) asked = now;
  return { ok: true, ops, full, note, hat: { op: HAT.op, ids: HAT.ids, go: a && a.in_game ? hatDo(a, b, now) : undefined } };
}

// Violet 목록 전체를 보고: 자리 채우기 · 완료 · 밴 의심 · 프록시와 이름 맞추기 · 끄기. 이 일들은 어느 PC의 게임이 해도 돼요 (켜기만 launch에서)
function plan(b, me, now) {
  const mine = arr(b.profiles).find((x) => x.id === me);   // 다른 게임(GMS)의 프로필은 계정으로 안 봐요
  const profiles = arr(b.profiles).filter((x) => Number.isInteger(x.id) && (!mine || !mine.game || !x.game || x.game === mine.game));
  const proxies = arr(b.proxies).filter((x) => Number.isInteger(x.id) && x.ip && x.port).map((x) => ({ id: x.id, ip: str(x.ip, 80), port: Number(x.port), managed: !!x.managed }));
  const pxById = new Map(proxies.map((x) => [x.id, x]));
  snap = { at: iso(now), proxies };

  // 목록이 잘렸으면(cap) 목록에 없는 게임도 켜져 있을 수 있어요: 연락하는 게임, 켜려니 「이미 켜져 있다」고 한 게임
  const capped = Math.max(profiles.filter((x) => x.running).length, arr(b.sessions).length) >= RULE.cap;
  const hidden = (a) => (agents.has(a.id) && now - agents.get(a.id).at < RULE.fresh) || capped && (alive(a, now) || (a.running && now - boot < 1.5 * RULE.live) /* 서버가 막 다시 켜짐: 아직 연락을 다 못 받았어요 */ || (!!a.ghost && now - a.ghost < RULE.loginWait + RULE.launchGap));
  const seen = new Set();
  if (db.paused) for (const x of profiles.filter((x) => !db.accounts[x.id] && /\*{2,}.*@/.test(x.name || '')).sort((x, y) => x.id - y.id)) db.accounts[x.id] = { id: x.id, state: 'new', chars: {}, added_at: iso(now), t: db.tno = (db.tno || 0) + 1 };
  profiles.forEach((x, i) => {
    seen.add(String(x.id)); if (!db.accounts[x.id] && (String(x.name || '').startsWith(DUP) || String(x.name || '').startsWith(OLD))) return;   // 지운 것이 늦게 온 목록에 아직 있음
    const a = db.accounts[x.id] || (db.accounts[x.id] = { id: x.id, state: 'new', chars: {}, added_at: iso(now) });
    a.name = str(x.name, 80); if (!a.orig) a.orig = a.name; a.settings_id = x.settings_profile_id || 0; a.order = i; const was = a.running; a.running = !!x.running || hidden(a);
    if (was && !a.running && a.up_at && a.state === 'run' && !a.stop && !a.wild && !(a.launch && a.launch.kill)) offRec(a); a.relaunch = !!x.relaunch; a.proxy_id = x.proxy_id || 0; delete a.gone;
    const px = pxById.get(a.proxy_id); a.proxy = px ? pxKey(px) : null;
    if (!a.running) { a.in_game = false; delete a.afk; delete a.up_at; delete a.wild; delete a.wild_at; a.off_at = a.off_at || now; } else delete a.off_at;
  });
  for (const a of all()) if (!seen.has(String(a.id))) {   // Violet에서 없어진 계정: 완료 · 밴 의심 기록만 남겨요
    // 놀다가 꺼져서 켜기를 보내도 안 나타나던 계정을 형이 지웠으면 밴이에요: 밴 의심을 기다리지 않고 프록시를 격리해요
    if (a.state === 'run' && !a.running && a.launch && (a.launch.n || a.noshow) && Object.keys(a.chars || {}).length) ban(a, '켜기를 보내도 안 나타나던 계정을 Violet에서 지움', now, true);
    if (a.dup) { const k = db.drop; if (a.del && k && ++k.done >= k.n) { ev('ban', '고른 계정 ' + k.done + '개를 Violet에서 모두 지웠어요', now); delete db.drop; } delete db.accounts[a.id]; continue; }
    if (!a.gone && db.drop && (db.drop.lost = (db.drop.lost || 0) + 1) >= 3) dropStop('지우라고 하지 않은 계정도 ' + db.drop.lost + '개 없어져서', now);   // 형이 Violet에서 직접 지운 것일 수도 있지만, 먼저 멈추고 물어봐요
    if (a.state === 'done' || a.state === 'ban') { if (a.del) { ev('ban', label(a) + ' Violet에서 지웠어요', now); delete a.del; delete a.del_err; } a.gone = true; a.running = false; a.in_game = false; delete a.stop; } else { if (a.state === 'run') ev('seat', label(a) + ' Violet에서 없어져서 PC ' + a.pc + ' 자리를 비워요', now); delete db.accounts[a.id]; }
  }
  const got = new Set();
  for (const s of arr(b.sessions)) { const a = db.accounts[s.profile_id]; if (a) { got.add(a.id); if (!(alive(a, now) && agents.get(a.id).self)) session(a, s, now); } }
  for (const a of all()) {
    if (alive(a, now) && agents.get(a.id).self) { /* 스스로 알려 준 것을 믿어요 */ }
    else if (a.running && !got.has(a.id) && capped && alive(a, now)) a.in_game = true;   // 예전 루아(0.7.0): 게임 안인지 알 수 없어서 잘 돌고 있는 것으로 봐요
    else if (a.running && !got.has(a.id) && a.in_game) { a.in_game = false; delete a.afk; }
    if (a.running && !a.in_game) a.out_at = a.out_at || now; else delete a.out_at;   // 게임 밖에 있기 시작한 때 (맵 로딩 · 캐릭터 고르기는 잠깐이라 바로 끄지 않아요)
  }

  for (const a of all()) revive(a, now);
  readMarks(b, now);
  if (!all().some((a) => a.in_game)) delete db.in_since; else db.in_since = db.in_since || now;   // 누구든 게임에 들어가 있기 시작한 때 (점검이 끝난 직후에 한꺼번에 끄지 않게)

  const ops = [], room = () => ops.length < RULE.ops;
  // Violet 자동 다시 켜기는 모두 꺼요 (2027-01-02). Violet은 그 컴퓨터가 꺼져 있으면 「아무 컴퓨터」에서 다시 켜요. PC마다 하나씩 켜 둔 지킴이가 남의 컴퓨터에 뜨면,
  // 타워는 그 게임이 제 PC에 있는 줄 알고 그 PC 자리를 통째로 거기에 채웠어요 (PC 10에 30개, PC 4 · 5에 50개 넘게). 게임이 모두 꺼진 PC의 첫 게임은 에이전트가 Violet 웹에서 그 컴퓨터를 골라 켜요. 다른 일보다 먼저 해요
  for (const a of all()) if (a.relaunch && !a.gone && room() && !(a.re_at && now - a.re_at < RULE.again)) { a.re_at = now; ops.push({ op: 'norelaunch', key: 'norelaunch|' + a.id + '|' + now, profile_id: a.id, label: label(a) + ' 자동 다시 켜기 끔' }); }
  // 지금 쓰이는 프록시: 켜져 있는 프로필과 자리에 앉은 계정의 것. 그 밖의 프로필에 붙어 있는 것은 쉬는 프록시라 돌려 써요
  const target = (a) => (a.assign && a.assign.proxy_id) || a.proxy_id || 0;
  const busy = (but) => { const out = new Set(); for (const x of arr(b.profiles)) if (x.running && x.proxy_id && x.id !== but) out.add(x.proxy_id); for (const a of all()) if ((a.state === 'run' || a.running || a.stop) && a.id !== but && target(a)) out.add(target(a)); if (db.check && db.check.on) for (const id of db.check.px) out.add(id); return out; };
  const good = (a) => { const px = pxById.get(a.proxy_id); return !!a.proxy_id && !(px && db.holds[pxKey(px)]) && !busy(a.id).has(a.proxy_id); };
  const pick = (a) => { const taken = busy(a.id); return proxies.filter((x) => !x.managed && !db.holds[pxKey(x)] && !taken.has(x.id)).sort((x, y) => (db.last[pxKey(x)] || 0) - (db.last[pxKey(y)] || 0) || x.id - y.id)[0] || null; };

  // 빈 자리에 다음 계정: 꺼져 있는 대기 계정을 Violet 목록 순서대로. 쓸 프록시가 하나도 안 남았으면 넣지 않고 기다려요
  // 켜진 게임이 없는 PC에는 형이 켤 첫 계정 하나만 (모든 PC의 첫 계정부터), 그 게임이 연락하면 나머지 자리를 채워요
  // 이미 15레벨을 찍고 22레벨까지 덜 키운 계정 → 새 계정 → 72시간을 다 쉰 계정 (15레벨을 먼저 찍은 것부터)
  // → 그래도 자리가 남으면 2번째 캐릭터(「형22」)를 모두 키우고, 그다음 3번째(「형3」)
  const plain = (x) => str(x, 80).normalize('NFC').replace(/\s+/g, '').toLowerCase(), names = arr(b.settings).map((x) => str(x.name, 40));   // 띄어쓰기 · 대소문자만 다른 이름도 같은 것으로 봐요
  const sidOf = (want) => (arr(b.settings).find((x) => x.name === want) || arr(b.settings).find((x) => plain(x.name) === plain(want)) || {}).id, sid = sidOf(SETTINGS);
  if (names.length) slotSid = { 2: sidOf(MORE[2]), 3: sidOf(MORE[3]) };
  const rested = (a) => a.state === 'rest' && !bySlots() && now - ms(a.first15_at) >= RULE.trade;   // 슬롯 규칙에서는 다 키운 1슬롯으로 다시 안 들어가요
  const more = (a) => { const n = canMore(a); return n && bySlots() && slotSid[n] && slotOn(n) ? n : 0; };   // 지금 켜서 키울 수 있는 슬롯 (2 · 3). 없으면 0
  const turn = (a) => a.call ? -1 : a.state === 'rest' ? (rested(a) ? 2 : 1 + nextSlot(a)) : a.first15_at ? 0 : 1;   // 형이 묶어서 켠 것이 맨 먼저
  for (const a of all()) {
    if (a.early && topLevel(a) < RULE.restLevel) delete a.early;
    if (a.sus && !susp(a, now)) { delete a.sus; ev('seat', label(a) + ' 일시 정지가 풀릴 때가 지나서 다시 차례를 기다려요', now); }
    if (a.state === 'rest' && (topLevel(a) < RULE.restLevel || (bySlots() && nextSlot(a) === 1))) a.state = 'new';   // 15레벨에 재우던 때(2026-12-31)에 닫은 계정: 대기로 돌려서 22레벨까지 이어 해요
    if (a.state === 'new' && !a.running && mustRest(a, now) && !(a.early && more(a))) { a.state = 'rest'; delete a.early; }   // 자리 수를 줄여서 · 되돌려서 대기로 온 것
    if (a.state === 'rest' && !a.running && !isKept(a) && endOf(a) === 'done') { a.state = 'done'; a.done_at = a.done_at || iso(now); }
    // 형이 직접 형22 · 형3으로 켠 것 · 밴 의심에서 되살아난 것도 그 슬롯을 키우는 것으로 봐요
    if (a.running && !a.more && !a.stop && !a.call && (a.state === 'run' || a.state === 'rest')) for (const n of [2, 3]) if (slotSid[n] && a.settings_id === slotSid[n] && bySlots() && doneChars(a) && !filled(a).has(n)) startMore(a, n, now);
    if (a.more && !a.running) { delete a.more.old; if (a.state === 'rest') delete a.more; }
  }
  const waiting = all().filter((a) => (a.state === 'new' || rested(a) || (a.state === 'rest' && more(a))) && !(a.check && (a.check.s || a.check.ok === false)) && !a.kept && !a.gone && !a.stop && !a.running && !susp(a, now)).sort((x, y) => turn(x) - turn(y) || (x.first15_at && y.first15_at ? ms(x.first15_at) - ms(y.first15_at) : 0) || x.order - y.order);
  // 자리에서 내려도 그 PC에서 다음 게임을 켜 줄 게임이 남는지. 혼자 남은 게임은 넣을 계정과 프록시가 있을 때만 내려요 (PC가 통째로 꺼지지 않게)
  const canLeave = (a, p) => crew(p.no, now).some((x) => x.id !== a.id && !x.stop) || (waiting.length > 0 && !db.paused && !!pick({ id: 0 }));
  // 더 넣을 계정이 없고 그 PC에 아직 켜야 할 계정도 없으면, 혼자 남은 게임도 다 키운 뒤에는 꺼요 (새 계정이 떨어지면 멈춤)
  const soon = (a) => all().some((x) => x.id !== a.id && x.state === 'rest' && x.stop && !x.kept && !x.gone && more(x));   // 지금 끄는 중이라 아직 안 기다리지만, 꺼지면 바로 2번째 캐릭터로 다시 켤 계정
  const lastOne = (a, p) => !waiting.length && !soon(a) && !seated(p.no).some((x) => x.id !== a.id);
  const pcs = db.pcs.slice().sort((x, y) => x.no - y.no);
  const fill = (p, want) => {
    if (db.paused) return;   // 형이 자동 켜기를 멈춰 둠: 새로 앉히지 않아요
    if (stuck(p)) { p.wait = '못 들어가는 계정이 이어져서 천천히 하나씩 다시 해 봐요'; const s = seated(p.no); want = Math.min(want, s.length + (s.every((a) => a.in_game) ? 1 : 0)); }   // 확인해 볼 계정이 없을 때만 하나 더
    while (seated(p.no).length < want && waiting.length) {
      const a = (turn(waiting[0]) > 2 && waiting.find((x) => turn(x) === turn(waiting[0]) && (x.tag || '').startsWith(p.no + '-'))) || waiting[0], ok = good(a), px = ok ? null : pick(a), slot = more(a);   // 2번째 · 3번째 캐릭터는 되도록 첫 캐릭터를 키운 그 PC에서 (이름 번호가 안 바뀌게)
      if (slot && (rec(slot).ok || 0) < RULE.tryout && seated(p.no).length && all().filter((x) => x.state === 'run' && x.more && x.more.n === slot && !x.more.char && (x.running || crew(x.pc, now).length)).length >= RULE.tryout) { p.wait = slot + '번째 캐릭터는 ' + RULE.tryout + '개가 잘 들어가는지 보고 나머지를 켜요'; break; }
      if (!ok && !px) { p.wait = '남은 프록시가 없어요'; break; }
      waiting.splice(waiting.indexOf(a), 1); delete a.more; if (slot) startMore(a, slot, now); delete a.assign; if (px) a.assign = { proxy_id: px.id, at: 0 };   // 그 프록시를 맡아 둬요 (같은 연락에서 다음 자리가 또 고르지 않게)
      giveTag(a, p); a.state = 'run'; a.pc = p.no; a.started_at = a.started_at || iso(now); delete a.launch; delete a.ready;
      ev('seat', label(a) + ' → PC ' + p.no + ' 자리에 넣었어요' + (a.more ? ' (' + a.more.n + '번째 캐릭터, ' + quote(a.more.n) + ')' : ''), now);
    }
  };
  for (const p of pcs) { delete p.wait; fill(p, Math.min(1, p.seats)); }
  for (const p of pcs) if (crew(p.no, now).length) fill(p, p.seats);

  // 자리에 앉은 계정: 완료인지 보고, 꺼져 있으면 켤 준비(ready)를 해요
  const restText = (a) => {
    const rest = Math.ceil((RULE.trade - now + ms(a.first15_at)) / 60 / MIN), who = a.more ? a.more.n + '번째 캐릭터 ' + (a.more.char || '') : a.first15_char || '첫 캐릭터', n = nextSlot(a);
    return label(a) + ' ' + who + ' ' + RULE.restLevel + '레벨 → ' + (bySlots() ? (!n ? '캐릭터 ' + RULE.chars + '개를 다 키워서 완료예요 (' : more(a) ? '닫고, 다음 차례에 ' + ro(quote(n)) + ' ' + n + '번째를 키워요 (' : slotSid[n] ? '닫았어요 (' : '닫았어요. Violet에 ' + eul(quote(n)) + ' 만들면 ' + n + '번째를 이어서 키워요 (')
      : rest > 0 ? '닫고 ' + rest + '시간쯤 쉬어요 (' + RULE.tradeLevel + '레벨부터 ' + RULE.trade / 60 / MIN + '시간, ' : '닫고 다음 차례를 기다려요 (');
  };
  for (const p of pcs) for (const a of seated(p.no).sort((x, y) => x.order - y.order)) {
    delete a.ready; giveTag(a, p);   // 순번이 없던 때(0.5.0)에 앉은 계정에도 붙여요
    const host = db.check && db.check.on && p.no === db.check.pc;   // 계정 확인 중에는 그 PC에서 켜 주는 게임을 안 닫아요
    // 타워 루아가 안 켜진 게임(alive 아님)은 목록에서 본 레벨로 알아보고, 그 PC에 연락하는 다른 게임이 있을 때만 닫아요 (2027-01-02: 「형22」에 타워 루아가 안 켜져 있었음)
    if (!host && a.running && a.in_game && isFull(a, now) && (alive(a, now) ? canLeave(a, p) || lastOne(a, p) : crew(p.no, now).some((x) => !x.stop))) {
      const said = restText(a), to = endOf(a); unseat(a, to, now); ev(to === 'done' ? 'done' : 'level', said + 'PC ' + p.no + ' 자리 비움)', now); continue;
    }
    if (!host && a.more && a.running && a.in_game && a.more.old && now - a.more.old >= RULE.oldWait && (canLeave(a, p) || lastOne(a, p))) {   // 이미 22인 캐릭터에 눌러앉았어요 (새 캐릭터를 안 만듦 · 튕긴 뒤 첫 캐릭터로 들어감)
      const mine = a.more.char, n = a.more.n, mins = Math.round(RULE.oldWait / MIN), now_ = '이미 ' + RULE.level + '레벨인 ' + (a.char || '캐릭터');
      if (mine && (a.more_back = (a.more_back || 0) + 1) < 3) { unseat(a, 'rest', now); ev('level', label(a) + ' ' + n + '번째 캐릭터 ' + mine + '가 아니라 ' + now_ + '로 ' + mins + '분 있어서 닫았어요. ' + ro(quote(n)) + ' 다시 켜요 (' + a.more_back + '/2)', now); continue; }
      unseat(a, 'rest', now); a.more_no = iso(now); moreFail(a, n, ro(quote(n)) + ' 켰는데 ' + mins + '분 동안 ' + (mine || '새 캐릭터') + (mine ? '로 안 들어가서' : '가 안 나와서') + ' 닫았어요 (' + now_ + '로 돌고 있었어요)', now); continue;
    }
    if (!host && !a.call && doneChars(a) >= RULE.chars && a.afk && now - a.afk.since >= RULE.afk && (canLeave(a, p) || lastOne(a, p))) {
      unseat(a, 'done', now); ev('done', label(a) + ' ' + RULE.level + '레벨 ' + RULE.chars + '개 + 마을 대기 ' + Math.round(RULE.afk / MIN) + '분 → 완료 (PC ' + p.no + ' 자리 비움)', now); continue;
    }
    const L = a.launch || (a.launch = { n: 0, at: 0 });
    const others = all().some((x) => x.id !== a.id && x.in_game);   // 다른 게임도 모두 못 들어가면 밴이 아니라 점검 · 서버 문제로 봐요
    if (a.running) {
      delete a.wait; delete a.assign; if (alive(a, now)) L.lua = true; delete a.noshow; L.seen = true;
      if (a.name !== seatName(a) && room() && !(a.name_at && now - a.name_at < RULE.again)) { a.name_at = now; ops.push({ op: 'set', key: 'name|' + a.id + '|' + now, profile_id: a.id, pname: seatName(a), label: label(a) }); }
      if (a.in_game) { if (L.n) { delete p.bad; delete a.missed; } delete a.nolua; L.n = 0; delete L.kill; if (a.proxy) db.last[a.proxy] = now; continue; }
      // 켜져 있는데 게임 안이 아님: 타워가 켠 뒤 한 번도 못 들어갔으면 miss, 들어간 적이 있으면(튕김 · 쉬는 시간) 껐다가 한 번 다시 켜 봐요. 그 PC에 다시 켜 줄 다른 게임이 없으면 안 꺼요
      const wait = a.more && !a.more.char ? RULE.makeWait : RULE.loginWait;
      if (!db.paused && now - Math.max(L.at, a.out_at || now, db.in_since || now) >= wait && others && crew(p.no, now).some((x) => x.id !== a.id) && !(L.kill && now - L.kill < RULE.again)) {
        if (L.n && !L.lua) noLua(a, p, now); else if (L.n && miss(a, p, Math.round(wait / MIN) + '분 동안 게임 안에 못 들어감', now)) continue;
        L.n = 0; L.kill = now; if (p.guard === a.id) delete p.guard;
        if (a.relaunch) ops.push({ op: 'norelaunch', key: 'norelaunch|' + a.id + '|' + now, profile_id: a.id, label: label(a) });
        ops.push({ op: 'terminate', key: 'stuck|' + a.id + '|' + now, profile_id: a.id, label: label(a) });
      }
      continue;
    }
    delete L.kill;
    if (db.paused) { L.n = 0; a.wait = '자동 켜기를 멈춰 뒀어요'; continue; }   // 밴 의심도 안 세요. 풀면 처음부터 다시 켜 봐요
    // 켜기 전에 맞춰요: 프록시(없거나 · 격리됐거나 · 지금 다른 게임이 쓰면 쉬는 것으로), 이름(순번), 설정 프로필
    const set = {}, sid_ = a.more ? slotSid[a.more.n] : sid;
    if (!sid_) { a.wait = 'Violet에 「' + (a.more ? MORE[a.more.n] : SETTINGS) + '」 설정 프로필이 없어요 (있는 이름: ' + (names.slice(0, 12).map((x) => '「' + x + '」').join(' ') || '없음') + ')'; continue; }
    if (!good(a)) {
      const mineId = a.assign && a.assign.proxy_id, own = mineId && pxById.get(mineId);
      const px = (own && !busy(a.id).has(mineId) && !db.holds[pxKey(own)] && own) || pick(a);
      if (!px) { delete a.assign; a.wait = '남은 프록시가 없어요'; continue; }
      set.proxy_id = px.id;
    }
    if (a.name !== seatName(a)) set.pname = seatName(a);
    if (a.settings_id !== sid_) set.settings_id = sid_;
    if (Object.keys(set).length) {
      if (a.assign && now - a.assign.at < RULE.again) continue;
      a.wait = '프록시 · 이름 · 설정 프로필을 맞추는 중';
      if (!room()) { a.assign = { proxy_id: set.proxy_id || 0, at: 0 }; continue; }
      a.assign = { proxy_id: set.proxy_id || 0, at: now };
      if (set.proxy_id) db.last[pxKey(pxById.get(set.proxy_id))] = now;
      ops.push({ op: 'set', key: 'set|' + a.id + '|' + now, profile_id: a.id, ...set, label: label(a) });
      continue;
    }
    delete a.assign; delete a.wait; if (a.proxy) db.last[a.proxy] = now;
    if (a.noshow && !L.n && L.at && now - L.at < gapOf(a)) a.wait = '켜기를 ' + a.noshow + '번 보냈는데 안 나타나서 ' + Math.ceil((gapOf(a) - now + L.at) / MIN) + '분 뒤에 한 번 더 켜 봐요';
    if (L.n >= triesOf(a) && now - L.at >= (a.noshow ? RULE.lateWait : RULE.launchGap)) {   // 마지막 켜기는 조금 더 기다려 보고 정해요
      if (others) { if (L.lua) miss(a, p, '켜자마자 게임이 꺼짐', now); else if (L.seen) noLua(a, p, now); else noShow(a, p, now); continue; }
      L.n = 0; a.wait = '켜기가 안 됐는데 다른 게임도 모두 못 들어가 있어서 그대로 다시 켜 봐요';
    }
    a.ready = true;
  }

  checkPlan(proxies, sid, ops, room, now);

  // 바꾸기: 15레벨을 찍은 계정이 기다리는 수만큼, 레벨이 낮은 게임부터 내려요. 그 PC에서 바꾸던 게임이 들어가고 나서 다음 것을 바꿔요
  const goal = waiting.filter((a) => turn(a) === 0 && !a.early).length - all().filter((a) => a.stop && a.state === 'new' && !a.first15_at).length;
  if (RULE.swap && !db.paused && goal > 0 && !swapHeld(now)) {
    const dup = (a) => all().some((x) => x.id !== a.id && x.running && x.proxy_id && x.proxy_id === a.proxy_id);   // 같은 프록시를 쓰는 게임부터
    const low = pcs.flatMap((p) => seated(p.no)).filter((a) => a.running && !a.first15_at && topLevel(a) < RULE.tradeLevel).sort((x, y) => dup(y) - dup(x) || topLevel(x) - topLevel(y) || y.order - x.order).slice(0, goal);
    for (const a of low) {
      const p = pcOf(a.pc), on = seated(p.no); if (!a.in_game || !alive(a, now) || stuck(p)) continue;
      if (on.some((x) => !x.running || (x.launch && x.launch.n)) || all().some((x) => x.stop && pcFor(x) === p.no)) continue;   // 아직 바꾸는 중
      if (!on.some((x) => x.id !== a.id && x.running && x.in_game && alive(x, now))) continue;   // 다음 게임을 켜 줄 게임이 없음
      unseat(a, 'new', now); ev('seat', label(a) + ' Lv.' + (topLevel(a) || '?') + ' → 대기로 내리고 ' + RULE.tradeLevel + '레벨 찍은 계정을 넣어요 (PC ' + p.no + ')', now);
    }
  }

  for (const p of pcs) delete p.guard;   // 예전에는 PC마다 하나씩 Violet 자동 다시 켜기를 켜 뒀어요 (지킴이). 이제는 아무도 안 켜요 (위의 「자동 다시 켜기는 모두 꺼요」)

  // 에이전트가 준비용으로 켠 완료 계정: PC마다 첫 게임이 들어가면(늦어도 20분 뒤) 꺼요
  for (const a of all()) if (a.helper && (now - a.helper > 20 * MIN || (a.running && db.pcs.every((p) => !p.seats || crew(p.no, now).some((x) => x.id !== a.id))))) { delete a.helper; if (a.running) a.stop = true; }

  // 타워 자리 밖에서 켜진 게임 (stray: 몇 번 PC인지 몰라서 그 게임에게 켜기를 맡기지 않아요): 보관한 계정이면 꺼요. 첫 캐릭터가 22레벨을 넘긴 계정이면 똑같이 재워요
  // 2027-01-01 라이브: 보관한 10-007 · 11-012가 저절로 다시 켜져 8~10시간을 돌다가 둘 다 밴. 자리에서 잘 도는 게임이 하나도 없을 때는 새 계정을 준비할 손이 필요하니 그대로 둬요
  if (all().some((x) => x.state === 'run' && x.in_game && alive(x, now))) for (const a of all()) {
    if (!a.running || a.pc || a.stop || a.helper) continue;
    if (isKept(a)) { a.stop = true; a.stray = true; ev('launch', label(a) + ' 보관한 계정이 켜져 있어서 꺼요', now); }
    else if (a.state === 'rest' && a.more && a.in_game && isFull(a, now) && !db.paused) { const said = restText(a), to = endOf(a); unseat(a, to, now); a.stray = true; ev(to === 'done' ? 'done' : 'level', said + '자리 밖)', now); }
    else if (a.state === 'new' && a.in_game && mustRest(a, now) && !db.paused) { unseat(a, 'rest', now); a.stray = true; ev('level', label(a) + ' 자리 밖에서 ' + RULE.restLevel + '레벨을 넘겨서 닫고 쉬어요', now); }
  }

  // 자리에서 내린 계정이 아직 켜져 있으면 꺼요 (Violet 자동 다시 켜기를 먼저 끄고)
  for (const a of all()) {
    if (!a.stop && a.off_by && a.running && a.state !== 'run' && now - a.off_by < RULE.undead) { a.stop = true; ev('launch', label(a) + ' 껐는데 아직 켜져 있어서 다시 꺼요', now); }
    if (!a.stop) continue;
    if (!a.running) { if (a.stop_at && now - a.stop_at < RULE.quiet) continue; if (a.stop_at) a.off_by = now; delete a.stop; delete a.stop_at; delete a.stop_since; delete a.stray; continue; }
    a.stop_since = a.stop_since || now;
    if (!alive(a, now) && now - boot < 1.5 * RULE.live) continue;   // 서버가 막 다시 켜짐: 누가 연락하는지 다 듣고 나서 꺼요
    const p = a.stray ? null : pcOf(a.was_pc), last = p && alive(a, now) && !crew(p.no, now).some((x) => x.id !== a.id && (!x.stop || (x.id < a.id && !x.stop_at)));   // 내린 게임만 남았으면 하나만 남겨요 (방금 끄기를 보낸 게임은 아직 연락해도 남는 것으로 안 쳐요)
    if (last && p.seats > 0 && now - a.stop_since < RULE.hand && (waiting.length || soon(a) || seated(p.no).length)) continue;   // 이 PC에서 켜 줄 게임이 이것뿐: 다음 게임이 켜지고 나서 꺼요
    if (!room() || (a.stop_at && now - a.stop_at < RULE.again)) continue;
    a.stop_at = now;
    if (a.relaunch) ops.push({ op: 'norelaunch', key: 'norelaunch|' + a.id + '|' + now, profile_id: a.id, label: label(a) });
    ops.push({ op: 'terminate', key: 'stop|' + a.id + '|' + now, profile_id: a.id, label: label(a) });
  }
  // 게임이 하나도 없는 PC인데 Violet은 그 계정이 아직 켜져 있다고 할 때 (에이전트가 「실행」을 못 누름): 남아 있는 게임을 꺼서 다시 켤 수 있게 해요. 끄기는 어느 PC의 게임이 해도 돼요
  for (const a of all()) {
    if (!a.zap) continue; const p = pcOf(a.pc);
    if (now - a.zap > 10 * MIN || a.state !== 'run' || !p || alive(a, now) || crew(p.no, now).length) { delete a.zap; continue; }
    if (!room() || (a.zap_at && now - a.zap_at < 10 * MIN) || (p.tower_at && now - ms(p.tower_at) < 5 * MIN)) continue;
    a.zap_at = now; delete a.zap; if (a.relaunch) ops.push({ op: 'norelaunch', key: 'norelaunch|' + a.id + '|' + now, profile_id: a.id, label: label(a) });
    ops.push({ op: 'terminate', key: 'zap|' + a.id + '|' + now, profile_id: a.id, label: label(a) + ' 남아 있는 게임 끄기' }); ev('launch', label(a) + ' Violet에 켜져 있다고 나오는데 연락이 없어서 꺼요 (PC ' + p.no + '에서 다시 켤 수 있게)', now);
  }
  // 완료 · 쉬는 중 · 밴 의심 계정의 이름표 (OK · 22 · BAN). 대기로 돌아온 계정은 이름표를 떼요
  for (const a of all()) {
    if ((a.state === 'ban' || isKept(a)) && a.relaunch && !a.gone && !a.running && room() && !(a.re_at && now - a.re_at < RULE.again)) { a.re_at = now; ops.push({ op: 'norelaunch', key: 'norelaunch|' + a.id + '|' + now, profile_id: a.id, label: label(a) }); }   // 밴된 계정 · 보관한 계정을 Violet이 다시 켜지 않게
    const w = wantName(a); if (!room() || !w || a.gone || a.state === 'run' || a.name === w || (a.name_at && now - a.name_at < RULE.again)) continue;
    a.name_at = now; ops.push({ op: 'set', key: 'name|' + a.id + '|' + now, profile_id: a.id, pname: w, label: label(a) + ' 이름 ' + w });
  }
  // 형이 지우라고 한 밴 계정: 한 번에 하나씩, 3번 안 되면 멈춰요
  let wiped = false;
  if (newer(b.v, DELETE_V)) for (const a of all()) {
    if (!a.del || (a.dup ? a.name !== wantName(a) : wiped) || !room() || (a.del_at && now - a.del_at < RULE.again)) continue;
    if (!canDelete(a) || (a.del_n || 0) >= 3) { a.del_err = a.del_err || '안 지워져요'; delete a.del; ev('ban', label(a) + ' Violet에서 못 지웠어요 (' + a.del_err + ')', now); continue; }
    a.del_at = now; a.del_n = (a.del_n || 0) + 1; ops.push({ op: 'delete', key: 'delete|' + a.id + '|' + now, profile_id: a.id, label: label(a) + ' 지우기' }); if (!a.dup) wiped = true;
  }
  save();
  return ops;
}

// 켜기: 그 PC에서 연락한 게임에게만 줘요. 한 PC에 자리 수보다 많이 켜지 않아요 (끝난 계정 하나만 살아 있을 때만 잠깐 하나 더)
function launch(p, now, me) {
  if (db.paused || !snap || now - ms(snap.at) > RULE.live || (p.launch_at && now - ms(p.launch_at) < RULE.pcGap)) return null;
  const why = me && machBlock(p, me, now); if (why) { if (!/확인하는 중/.test(why)) sayOnce('block|' + p.no + '|' + why, 'launch', 'PC ' + p.no + ': ' + why + '. 현황 탭에서 정리해 주세요', now); return null; }
  const recent = (a) => !!(a.launch && a.launch.at && now - a.launch.at < RULE.launchGap), slow = (a) => now - a.launch.at < gapOf(a);
  const on = all().filter((a) => pcFor(a) === p.no && (a.running || recent(a))).length, team = crew(p.no, now);
  if (on >= p.seats + (team.length && team.every((a) => a.stop) ? 1 : 0)) return null;
  if (seated(p.no).filter((a) => !a.running && recent(a)).length >= RULE.queue) return null;
  // 자동 다시 켜기가 켜진 계정은 Violet이 먼저 켤 틈을 줘요
  // 켜기 횟수를 다 쓴 계정은 plan이 밴 의심으로 볼지 정할 때까지 안 켜요 (먼저 켜 버리면 끝없이 다시 켜요)
  const a = seated(p.no).filter((x) => x.ready && x.launch.n < triesOf(x) && !x.running && !recent(x) && !slow(x) && !(x.relaunch && x.off_at && now - x.off_at < RULE.launchGap)).sort((x, y) => x.order - y.order)[0];
  if (!a) return null;
  const key = 'launch|' + a.id + '|' + now;
  p.launch_at = iso(now); a.launch.at = now; a.launch.key = key; delete a.launch.lua; delete a.launch.seen; save();
  return { op: 'launch', key, profile_id: a.id, label: label(a) };
}

/* ---------- 계정 확인: 새 계정을 한 PC에서 하나씩 켜 보고, 뜨면 「됨」으로 적고 꺼요 ---------- */
// 밴된 계정도 2단계 인증을 묻는 계정도 게임이 안 떠요. Violet은 이유를 루아에 안 알려 줘서 (2027-01-02 라이브: 밴 30개인데 정지 칸이 없음) 둘 다 「안 됨」이에요.
// 그 PC에서 켜 줄 게임 하나는 계속 켜 둬요. 프록시는 시작할 때 몇 개를 맡아 두고 끝까지 그것만 돌려 써요 (한 번에 한 게임만)
const CHECK = { sessions: 15, cap: 10, stay: MIN, sets: 5, streak: 20, early: 4 * MIN, line: 12 * MIN, slow: 6 * MIN };   // 한 번에 켜는 게임 수(켜 주는 게임까지), 런처가 더 못 켠다고 하면 낮추는 수, 떴는데 게임 안에 안 들어갈 때 기다리는 시간, 맞추기 횟수, 이만큼 이어서 안 뜨면 PC 문제로 보고 멈춤, 뒤에 켠 게임들이 먼저 떴을 때 넘어가는 시간, 런처가 하나씩 여는 중이면 더 기다리는 시간, 평균 이보다 늦게 뜨면 조금씩만 켜요
const most = () => Math.min(CHECK.sessions, (db.check && db.check.cap) || CHECK.sessions);
const fresh = (a) => a.state === 'new' && !a.kept && !a.gone && !a.pc && !a.stop && !a.running && !(a.check && (a.check.s || a.check.end)) && (!!a.check || !Object.keys(a.chars || {}).length);   // 아직 확인할 새 계정
const checking = () => all().filter((a) => a.check && a.check.s);
function checkEnd(a, ok, why, now) {
  const c = a.check, k = db.check; c.ok = ok; c.why = why || null; c.done = now; c.n = (c.n || 0) + (ok === false ? 1 : 0); c.last = c.px;
  c.end = ok || c.n >= 2 || !!c.sure;   // 안 뜬 것은 다른 것을 다 본 뒤에 다른 프록시로 한 번 더
  if (!k) return; if (ok) k.streak = 0; else if (c.n < 2) k.streak = (k.streak || 0) + 1;   // 한 번 더 볼 때는 원래 안 되던 것들이라 안 세요
  if (c.end) k.fin = (k.fin || []).concat(now).slice(-30);
  if (k.on && !ok && c.n < 2 && k.streak >= CHECK.streak) { k.on = false; k.why = '이어서 ' + k.streak + '개가 안 떴어요. PC ' + k.pc + '의 Violet 창에 멈춘 것이 있는지 보고 이어서 해 주세요'; ev('launch', '계정 확인을 멈췄어요: ' + k.why, now); }
}
function checkResult(a, r, now) {
  const c = a.check; if (r.ok || c.s !== 'go' || ['busy', 'timeout', 'running'].includes(r.error)) return;
  const text = [str(r.message, 160), str(r.error, 80)].filter(Boolean).join(' · '), code = /\bmfa\b|2 ?fa|two.?factor|\botp\b|verif|authenticat|passcode|인증|보안 ?코드/i.test(text);
  if (banMark({ message: str(r.message, 160) }) || code) { c.sure = true; checkEnd(a, false, (code ? '2단계 인증: ' : '밴: ') + text, now); c.s = null; } else {
    c.s = 'ready'; c.t = now; c.why = text; const k = db.check;
    if (k && k.on && most() > CHECK.cap && r.error !== 'rate_limited' && /limit|too many|maximum|sessions?\b/i.test(text)) { k.cap = CHECK.cap; ev('launch', 'PC ' + k.pc + '에서 더 못 켠다고 해서 한 번에 ' + CHECK.cap + '개로 낮췄어요 (' + text + ')', now); }
  }   // 런처가 바쁘거나 꺼져 있던 것은 다시 켜요
  save();
}
function checkPlan(proxies, sid, ops, room, now) {
  const k = db.check, set = (a, s) => { a.check.s = s; a.check.t = now; save(); };
  for (const a of all()) {
    const c = a.check; if (!c) continue;
    if (!c.s) { if (c.ok === false && a.running && !a.pc && c.go && now - c.go < 30 * MIN) { c.end = false; checkEnd(a, true, '늦게 뜸', now); set(a, 'off'); } else continue; }   // 포기한 뒤에 늦게 뜬 것
    if (c.s === 'set' || c.s === 'ready') {
      if (!k || !k.on) { c.s = null; continue; }
      if (a.running) { set(a, 'up'); continue; }
      if (a.proxy_id === c.px && a.settings_id === sid && !a.relaunch) { if (c.s === 'set') set(a, 'ready'); continue; }
      if (c.s === 'ready') c.s = 'set';
      if (c.at && now - c.at < RULE.again || !room() || !sid) continue;
      if ((c.sets = (c.sets || 0) + 1) > CHECK.sets) { checkEnd(a, false, '프록시나 설정 프로필을 못 붙였어요', now); set(a, null); continue; }
      c.at = now; ops.push({ op: 'set', key: 'set|' + a.id + '|' + now, profile_id: a.id, proxy_id: c.px, settings_id: sid, relaunch: false, label: label(a) + ' 확인 준비' });
    } else if (c.s === 'go') {
      const passed = !c.n && now - c.go >= CHECK.early && arr(k && k.ups).filter((x) => x.go > c.go).length >= 3, moved = Math.max(c.go, ...arr(k && k.ups).filter((x) => x.go <= c.go).map((x) => x.go + x.took));   // 처음 볼 때: 뒤에 켠 게임이 셋이나 먼저 떴으면 이건 안 뜨는 것. 나중에 한 번 더 볼 때는 끝까지 기다려요
      if (a.running) { c.took = now - c.go; if (k) k.ups = arr(k.ups).concat({ go: c.go, took: c.took }).slice(-20); set(a, 'up'); } else if (passed || now - Math.min(moved, c.go + CHECK.line) >= RULE.lateWait) { checkEnd(a, false, '켰는데 ' + Math.round((now - c.go) / MIN) + '분 동안 게임이 안 떠요 (밴 · 2단계 인증 · 비밀번호)', now); set(a, null); }
    }
    if (c.s === 'up') { if (a.in_game || now - c.t >= CHECK.stay) { c.deep = !!a.in_game; checkEnd(a, true, c.deep ? null : '떴지만 게임 안까지는 못 봤어요', now); set(a, 'off'); } else if (!a.running) { checkEnd(a, false, '떴다가 바로 꺼졌어요', now); set(a, null); } }
    if (c.s === 'off') {
      if (!a.running) { if (!c.cut || now - c.cut >= RULE.quiet) set(a, null); continue; }
      if (!room() || (c.cut && now - c.cut < RULE.again)) continue;
      c.cut = now; if (a.relaunch) ops.push({ op: 'norelaunch', key: 'norelaunch|' + a.id + '|' + now, profile_id: a.id, label: label(a) });
      ops.push({ op: 'terminate', key: 'check|' + a.id + '|' + now, profile_id: a.id, label: label(a) + ' 확인 끝' });
    }
  }
  if (!k || !k.on) return;
  const on = checking(), team = crew(k.pc, now).length, used = new Set(on.map((a) => a.check.px)), todo = all().filter(fresh).sort((x, y) => ((x.check || {}).n || 0) - ((y.check || {}).n || 0) || x.order - y.order);
  const free = k.px.filter((id) => !used.has(id) && proxies.some((x) => x.id === id && !db.holds[pxKey(x)]));
  for (const a of todo) {
    if (!free.length || checking().length + Math.max(1, team) >= most()) break;
    const c = a.check || null; if (!c) { if (k.max && (k.taken || 0) >= k.max) continue; k.taken = (k.taken || 0) + 1; }
    const i = Math.max(0, free.findIndex((id) => !c || id !== c.last)); a.check = { s: 'set', px: free.splice(i, 1)[0], t: now, n: c ? c.n : 0, last: c ? c.last : null, ok: c ? c.ok : null }; save();
  }
  if (!checking().length && !all().some((a) => fresh(a) && (a.check || !k.max || (k.taken || 0) < k.max))) {
    k.on = false; k.end = iso(now); delete k.why; const l = all().filter((a) => a.check && a.check.end && a.check.done >= ms(k.at)); ev('launch', '계정 확인 끝: 됨 ' + l.filter((a) => a.check.ok).length + '개 · 안 됨 ' + l.filter((a) => !a.check.ok).length + '개', now);
  }
}
// 켜기는 그 PC에 켜져 있는 게임만 할 수 있어요
function checkLaunch(p, now) {
  const k = db.check; if (!k || !k.on || p.no !== k.pc || !snap || now - ms(snap.at) > RULE.live || (p.launch_at && now - ms(p.launch_at) < RULE.pcGap)) return null;
  const on = checking(), last = arr(k.ups).slice(-5), late = last.length >= 3 && last.reduce((s, x) => s + x.took, 0) / last.length > CHECK.slow;
  if (late && on.filter((a) => a.check.s === 'go' && now - a.check.go < RULE.lateWait).length >= RULE.queue) return null;   // 런처가 밀리면 조금씩만
  const a = on.filter((x) => x.check.s === 'ready' && !x.running && (!x.check.go || now - x.check.go >= MIN)).sort((x, y) => x.order - y.order)[0]; if (!a) return null;
  a.check.s = 'go'; a.check.go = now; p.launch_at = iso(now); save();
  return { op: 'launch', key: 'launch|' + a.id + '|' + now, profile_id: a.id, label: label(a) + ' 확인' };
}
function checkView(now) {
  const k = db.check, done = all().filter((a) => a.check && !a.gone && a.check.ok != null), left = all().filter(fresh), on = checking(), f = (k && k.fin) || [];
  const todo = k && k.max ? left.filter((a) => a.check).length + Math.min(left.filter((a) => !a.check).length, Math.max(0, k.max - (k.taken || 0))) : left.length, gap = f.length >= 5 ? (now - f[0]) / f.length : 0;
  return { on: !!(k && k.on), sessions: most(), pc: k ? k.pc : null, px: k ? k.px.length : 0, at: k ? k.at : null, end: (k && k.end) || null, why: (k && k.why) || null, max: (k && k.max) || null, ok: done.filter((a) => a.check.ok).length, no: done.filter((a) => a.check.ok === false).length, again: done.filter((a) => a.check.ok === false && !a.check.end).length, left: todo, fresh: left.filter((a) => !a.check).length, now: on.map((a) => ({ id: a.id, name: a.name, s: a.check.s, t: a.check.go || a.check.t })), took_sec: k && arr(k.ups).length ? Math.round(k.ups.reduce((s, x) => s + x.took, 0) / k.ups.length / 1000) : null, eta_min: k && k.on && gap ? Math.round((todo + on.length) * gap / MIN) : null };
}

// 켜진 게임 하나: 캐릭터마다 가장 높았던 레벨, 첫 15레벨 시각, 마을에서 가만히 있기 시작한 때
// 가방 (타워 루아 0.10.0부터, 게임마다 1분에 한 번): 메소 · 주문서 · 노가다 목장갑만 캐릭터별로 남겨요
const isScroll = (x) => x.tab === 2 && ((x.id >= 2040000 && x.id < 2050000) || /scroll/i.test(x.name)) && !/\breturn\b|nearest town/i.test(x.name);   // 마을 귀환 주문서는 빼요
const isGlove = (x) => x.tab === 1 && /^work gloves?$/i.test(x.name);
// 노가다 목장갑의 크리: Violet은 장비에 붙은 옵션을 안 알려 줘요 (2027-01-01 장비 797개 확인). 그래서 캐릭터의 크리 수치로 계산해요.
// 라이브 105명: 목장갑을 안 낀 46명은 모두 5, 낀 59명은 5 · 6 · 7. Steel Igor로 바꾼 5명은 모두 1씩 올랐어요. 공개 DB에서도 목장갑 기본 크리 1, Steel Igor 1이에요.
// items: 크리가 붙은 아대 (40레벨까지, 공개 DB 기준). 크리 데미지가 붙은 것은 상관없어요
const CRIT = { base: 5, items: { 'Mithril Titans': 1, 'Steel Igor': 1, 'Mithril Guards': 1, 'Silver Guardian': 1, 'Adamantium Avarice': 1 } };
// 낀 목장갑의 크리. 앞서 본 것이 있으면 그 뒤 달라진 만큼만 반영해서, 나중에 크리 붙은 무기로 바꿔도 목장갑 것으로 세지 않아요
function gloveCrit(crit, others, was) {
  if (crit == null) return null;
  const g = was && arr(was.gloves).find((x) => x.worn), known = CRIT.base + others.reduce((s, n) => s + (CRIT.items[n] || 0), 0);
  const sane = (n) => (n >= 0 && n <= 9 ? Math.round(n) : null);   // 전직 스킬처럼 크게 오르는 것은 목장갑 것이 아니에요
  if (!was || was.crit == null || was.others == null) return sane(crit - known);
  if (was.others === others.join('|')) return sane(g ? (g.crit == null ? crit - known : g.crit + crit - was.crit) : crit - was.crit);
  return g && g.crit != null ? g.crit : sane(crit - known);
}
function bagIn(a, b, now) {
  const char = str(b.char, 30); if (!char) return;
  const items = arr(b.items).filter((x) => x && Number.isInteger(x.id)).slice(0, 1000).map((x) => ({ ...x, name: str(x.name, 80) || '#' + x.id, n: int(x.n, 1, 1e6, 1) }));
  const meso = int(b.meso, 0, Number.MAX_SAFE_INTEGER, null), crit = typeof b.crit === 'number' ? Math.round(b.crit * 10) / 10 : null, scrolls = {};
  bags.set(a.id, { at: iso(now), char, meso, crit, items });
  for (const x of items.filter(isScroll)) scrolls[x.name] = (scrolls[x.name] || 0) + x.n;
  a.bags = a.bags || {};
  const others = items.filter((x) => x.worn && !isGlove(x)).map((x) => x.name).sort();
  const old = a.bags[char]; if (char === a.char) looted(a, old, { meso, scrolls }, now);
  a.bags[char] = { at: iso(now), meso, crit, scrolls, others: others.join('|'), gloves: items.filter(isGlove).map((x) => ({ worn: !!x.worn, left: int(x.left, 0, 99, null), up: int(x.up, 0, 99, null), crit: x.worn ? gloveCrit(crit, others, a.bags[char]) : null })) };
  save();
}
function session(a, s, now) {
  const was = { at: ms(a.seen_at), on: a.in_game, map: a.map, char: a.char, lv: a.level, ppl: a.ppl };
  a.seen_at = iso(now); a.in_game = !!s.in_game;
  if (!a.in_game) { delete a.afk; return; }
  if (!a.up_at) { a.up_at = now; offEnd(a, 'back', now); }
  a.channel = int(s.channel, 0, 999, null);
  const lv = int(s.level, 1, 300, null), map = int(s.map, 0, 999999999, null), name = str(s.char, 30);
  a.ppl = int(s.ppl, 0, 500, null); if (a.map !== map || a.char !== name || !a.map_at || !was.on) a.map_at = now;
  a.char = name || a.char || null; a.level = lv; a.map = map; a.map_name = map == null ? null : (MAPS[map] || {}).n || str(s.map_name, 60) || '맵 ' + map;
  if (name && lv) {
    const c = a.chars[name] || (a.chars[name] = { max: 0, at: iso(now), ...(lv <= 2 ? { mark: { 1: 0 } } : {}) });
    if (lv > c.max) {
      for (const [, n] of SEG) if (c.max && c.max < n && lv >= n) { c.mark = c.mark || {}; c.mark[n] = Math.round((c.play || 0) / 1000); }   // 그 레벨까지 게임 안에서 보낸 시간(초)
      if (c.max < RULE.level && lv >= RULE.level) { c.done_at = iso(now); const at = was.map != null && !isTown(was.map) ? was.map : map; if (at != null) huntAt(at).top = (huntAt(at).top || 0) + 1; ev('level', label(a) + ' ' + name + ' ' + RULE.level + '레벨 (' + (doneChars(a) + 1) + '/' + RULE.chars + ')', now); }
      if (c.max < RULE.level && lv >= RULE.level) delete a.more_back;
      c.max = lv;
      if (!a.first15_at && lv >= RULE.tradeLevel) { a.first15_at = iso(now); a.first15_char = name; ev('level', label(a) + ' 첫 캐릭터 ' + name + ' ' + RULE.tradeLevel + '레벨 (이때부터 72시간을 세요)', now); }
    }
  }
  if (a.more && name && lv) {
    const c = a.chars[name];
    if (c.max < RULE.level && !a.more.char) { a.more.char = name; c.slot = a.more.n; delete a.more.old; const m = rec(a.more.n); m.ok = (m.ok || 0) + 1; if (!m.off) m.bad = 0; ev('level', label(a) + ' ' + a.more.n + '번째 캐릭터 ' + name + ' 시작 (Lv.' + lv + ')', now); }
    else if (c.max < RULE.level && a.more.char !== name && !a.more.extra) { a.more.extra = name; c.slot = a.more.n; moreFail(a, a.more.n, '덜 키운 캐릭터가 둘이에요 (' + a.more.char + ' · ' + name + '). 켤 때마다 새로 만드는지 봐 주세요', now); }
    else if (c.max >= RULE.level && name !== a.more.char && !a.more.old) a.more.old = now;
    if (c.max < RULE.level) delete a.more.old;
  }
  hunted(a, was, map, now);
  const town = isTown(map);
  if (!town) delete a.afk; else if (!a.afk || a.afk.map !== map || a.afk.char !== name) a.afk = { map, char: name, since: now };
}

/* ---------- 통계 ---------- */
// 사냥터: 게임이 연락할 때마다 지난 연락부터 지금까지를 그때 있던 맵에 더해요.
// db.hunt.m[맵] = { top: 여기서 22레벨을 찍은 수, lv: { 레벨: [머문 ms, 오른 레벨 수] }, meso: [번 메소, 잰 ms], drop: { 주문서: 주운 수 }, ppl: [다른 유저 수 × ms, 잰 ms], crowd: { 유저 수 묶음: [번 메소, 잰 ms] } }
// 맵 번호로 어느 마을 쪽인지 (화면의 마을 로고). 10006xxx(잊혀진 골짜기)는 아는 로고가 없어서 비워 둬요
const ZONES = { 0: 'isle', 1: 'isle', 10000: 'lith', 10001: 'henesys', 10002: 'ellinia', 10003: 'kerning', 10004: 'perion', 10005: 'sleepy', 10007: 'lith' };
const zone = (map) => (map == null ? null : map === 60 ? 'south' : ZONES[Math.floor(map / 1000)] || null);
const isTown = (map) => map != null && !!(MAPS[map] || {}).t;
function huntAt(map) { return db.hunt.m[map] || (db.hunt.m[map] = { lv: {} }); }
function hunted(a, was, map, now) {
  const dt = now - was.at; if (!was.on || was.map == null || !was.lv || was.char !== a.char || dt <= 0 || dt > 2 * MIN || checkOnly(a)) return;
  if (a.chars[a.char]) a.chars[a.char].play = (a.chars[a.char].play || 0) + dt;
  if (was.ppl != null) { const h = huntAt(was.map), p = h.ppl = h.ppl || [0, 0]; p[0] += was.ppl * dt; p[1] += dt; const c = a.crowd = a.crowd || [0, 0]; c[0] += was.ppl * dt; c[1] += dt; }   // a.crowd: 지난 가방부터 지금까지
  const add = (m, t, up) => { const l = huntAt(m).lv, x = l[was.lv] = l[was.lv] || [0, 0]; x[0] += t; x[1] += up; };
  add(was.map, dt, 0); const up = (a.level || 0) - was.lv; if (up > 0 && up < 5) add(isTown(was.map) && map != null ? map : was.map, 0, up);   // 마을에서 오른 것으로 보이면 막 옮겨 온 것이라 지금 맵에
}
const CROWD = [0, 1, 2, 3, 4, 6], crowdOf = (n) => CROWD.filter((x) => x <= Math.round(n)).pop();   // 다른 유저 수 묶음: 0 · 1 · 2 · 3 · 4~5 · 6명부터
// 가방은 1분에 한 번 와요. 두 번 사이에 쭉 같은 사냥터에 있었으면 늘어난 메소 · 주문서를 그 맵에서 얻은 것으로 쳐요 (마을은 팔고 사서 안 세요)
function looted(a, old, bag, now) {
  const dt = old ? now - ms(old.at) : 0, c = a.crowd; delete a.crowd; if (dt <= 0 || dt > 5 * MIN || a.map == null || isTown(a.map) || !a.map_at || a.map_at > ms(old.at) || checkOnly(a)) return;
  const h = huntAt(a.map);
  if (old.meso != null && bag.meso != null && bag.meso >= old.meso && bag.meso - old.meso <= 50000) {   // 1분에 5만이 넘으면 사냥이 아니라 받은 것 (거래 · 퀘스트)
    const m = h.meso = h.meso || [0, 0]; const up = bag.meso - old.meso; m[0] += up; m[1] += dt; if (c && c[1] >= dt / 2) { const g = h.crowd = h.crowd || {}, k = crowdOf(c[0] / c[1]), x = g[k] = g[k] || [0, 0]; x[0] += up; x[1] += dt; } }
  for (const [k, n] of Object.entries(bag.scrolls)) { const up = n - ((old.scrolls || {})[k] || 0); if (up > 0 && up < 10) { h.drop = h.drop || {}; h.drop[k] = (h.drop[k] || 0) + up; } }
}
// 처음 한 번: 이미 22레벨을 찍고 쉬는 계정이 마지막으로 있던 맵을 「22레벨 찍은 곳」으로 넣어 둬요
function huntInit(now) { if (db.hunt) return; db.hunt = { since: now, m: {} }; for (const a of Object.values(db.accounts)) if (a.state === 'rest' && a.map != null && !isTown(a.map)) { const h = huntAt(a.map); h.top = (h.top || 0) + 1; } save(); }
// 퀘스트 (타워 루아 0.13.0부터): 지금 하는 것(on)과 막 끝낸 것(fin). 시간은 게임 안에 있던 시간(play)으로 재요. 시작을 못 본 것(c.q = null)은 끝나도 시간에 안 넣어요
function questIn(a, q) {
  const c = a.chars[str(q.char, 30)]; if (!c || checkOnly(a)) return; const t = c.play || 0, D = db.quest = db.quest || {}, mine = c.q = c.q || {};
  const rec_ = (x) => { const id = int(x && x.id, 1, 9999999, null); if (!id || (!D[id] && Object.keys(D).length >= 600)) return null; const r = D[id] = D[id] || { n: 0, ms: 0, lv: 0, u: 0 }; if (x.name) r.name = str(x.name, 60); return [id, r]; };
  const on = arr(q.on).slice(0, 60).map((x) => { const r = rec_(x); if (!r) return null; if (!(r[0] in mine)) mine[r[0]] = x.seen ? t : null; return r[0]; });
  for (const x of arr(q.fin).slice(0, 60)) { const r = rec_(x); if (!r) continue; const s = mine[r[0]]; if (s != null && t > s) { r[1].n++; r[1].ms += t - s; r[1].lv += c.max; } else r[1].u++; delete mine[r[0]]; }
  if (q.full) for (const id of Object.keys(mine)) if (!on.includes(Number(id))) delete mine[id];   // 그만둔 것
  save();
}
// 모자 쓴 사람 (타워 루아 0.14.0부터): 게임들이 저마다 본 것을 「누가 · 어느 맵 몇 채널에 · 언제부터 언제까지」 한 번으로 묶어요. 여러 게임이 같이 봐도 한 번이에요.
// op(사람이 들어오는 패킷)와 ids(모자 번호)는 답할 때마다 루아에 알려 줘요. 게임이 패치돼서 번호가 바뀌면 여기만 고치면 돼요
// db.hats = [{ name, item, map, ch, at, last, x, y, by: [본 계정 id], was: 우리가 맵에 들어갔을 때 이미 있었음, left: 가는 것을 봄, done: 이제 아무도 안 보고 있음 }], 새것부터
const HAT = { op: 0x0227, ids: [1002993, 1002995, 1002999], gap: MIN, keep: 30 * 24 * 60 * MIN, max: 5000, send: 500 };
const eyes = new Map();   // 이 기능이 있는 게임: 프로필 번호 → { since, at, n: 들어온 사람 패킷 수, ok: 입은 것을 읽은 수, ppl }
function hatIn(a, b, now) {
  const old = eyes.get(a.id), e = b.enter; if (!e || typeof e !== 'object') { eyes.delete(a.id); return; }
  eyes.set(a.id, { since: old && now - old.at < 2 * MIN ? old.since : now, at: now, n: int(e.n, 0, 1e9, 0), ok: int(e.ok, 0, 1e9, 0), ppl: a.in_game ? int((b.self || {}).ppl, 0, 999, 0) : 0, can: !!b.can_hi }); hatDid(a, b, now); db.hat_since = db.hat_since || now;
  for (const x of arr(b.hats).slice(0, 60)) {
    const name = str(x && x.name, 30), map = int(x && x.map, 0, 999999999, null), ch = int(x && x.ch, 0, 999, null); if (!name || map == null || all().some((y) => y.chars && y.chars[name])) continue;
    const back = (v) => now - int(Math.round(v), 0, 86400000, 0), last = back(x.last), at = Math.min(back(x.ago), last), L = db.hats = db.hats || [];
    let v = L.find((y) => y.name === name && y.map === map && y.ch === ch && y.last >= at - HAT.gap && y.at <= last + HAT.gap);
    if (!v) { v = { name, map, ch, at, last: 0, by: [], was: !!x.was }; L.unshift(v); }
    if (last >= v.last) { v.last = last; v.left = !!x.left; v.done = !!x.done; v.item = int(x.item, 0, 99999999, null); v.x = int(x.x, -99999, 99999, null); v.y = int(x.y, -99999, 99999, null); }
    v.at = Math.min(v.at, at); v.was = v.was && !!x.was; if (!v.by.includes(a.id) && v.by.length < 12) v.by.push(a.id);
    while (L.length > HAT.max || (L.length && now - L[L.length - 1].last > HAT.keep)) L.pop();
    save();
  }
}
// 모자 쓴 사람에게 할 일 (타워 루아 0.15.0부터). log: 적기만 · greet: 사냥을 멈추고 마주 보고 표정 · 덕킹 · 한마디 · leave: 인사하고 채널을 옮겨요
// 같은 사람에게 우리 계정 여럿이 똑같이 굴면 티가 나요: 한 사람에게는 HI.every에 한 번, 한 계정만 인사하고, 한 말은 하루 동안 그 사람에게 다시 안 해요. leave면 나머지 계정은 조용히 옮겨요
const HI = { every: 30 * MIN, memo: 24 * 60 * MIN, modes: ['log', 'greet', 'leave'], lines: ['hi', 'hey', 'hello', 'hiya', 'yo', 'hi there', 'heya', 'o/', 'hello :)', 'hi :)', 'hey :)', 'sup', 'hey hey', 'hii', 'hello there', 'nice hat', 'cool hat', 'love the hat'] };
const met = new Map();     // 모자 쓴 사람 → [{ id: 인사한 계정, visit, at, line }]
const todo = new Map();    // 계정 번호 → { key, go, at, visit }: 맡긴 일. 루아는 같은 key를 한 번만 해요
const rnd = (lo, hi) => Math.round(lo + Math.random() * (hi - lo));
function hatDo(a, b, now) {
  const t = todo.get(a.id); if (t && t.test && now - t.at < 2 * MIN && !t.out) return t.go;
  const mode = HI.modes.includes(db.hat_mode) ? db.hat_mode : 'log', x = arr(b.hats).find((y) => y && !y.done && str(y.name, 30)); if (mode === 'log' || !x || !b.can_hi) return undefined;
  const name = str(x.name, 30), v = arr(db.hats).find((y) => y.name === name && y.map === x.map && y.ch === x.ch && y.by.includes(a.id)); if (!v) return undefined;
  const visit = name + '|' + v.at; if (t && t.visit === visit) return t.go;
  const L = (met.get(name) || []).filter((y) => now - y.at < HI.memo), first = !L.some((y) => now - y.at < HI.every), key = 'hat|' + a.id + '|' + now; let go = null;
  if (first) { const free = HI.lines.filter((y) => !L.some((z) => z.line === y)), line = (free.length ? free : HI.lines)[rnd(0, (free.length ? free : HI.lines).length - 1)]; L.push({ id: a.id, visit, at: now, line }); met.set(name, L); go = { key, name, say: line, ducks: rnd(2, 3), faces: rnd(1, 2), leave: mode === 'leave' ? rnd(8000, 20000) : null }; }
  else if (mode === 'leave') go = { key, name, leave: rnd(1500, 5000) };
  if (go) todo.set(a.id, { key, go, at: now, visit, name }); return go || undefined;
}
// 한 일의 결과와, 그 사람이 한 말
function hatDid(a, b, now) {
  const g = b.greet, t = todo.get(a.id);
  if (g && typeof g === 'object' && t && g.key === t.key && !t.out) {
    t.out = { at: now, tag: a.tag || '#' + a.id, ok: !!g.ok, why: str(g.why, 120), held: int(g.held, 0, 600000, null), farm: str(g.farm, 20), hi: !!t.go.say || !!t.test, ducks: int(g.ducks, 0, 9, 0), faces: int(g.faces, 0, 9, 0), said: str(g.said, 60), err: str(g.err, 120), moved: !!g.moved, left: !!g.went };
    const v = t.visit && arr(db.hats).find((y) => t.visit === y.name + '|' + y.at); if (v) (v.did = arr(v.did)).push(t.out); ev('hat', label(a) + ' ' + (t.test ? '인사 시험' : t.name + '에게 ' + (t.go.say ? '인사' : '안 들키게 채널 옮기기')) + ': ' + (t.out.ok ? '했어요' : '못 했어요 (' + t.out.why + ')'), now);
  }
  for (const s of arr(b.heard).slice(0, 10)) {
    const name = str(s && s.name, 30), text = str(s && s.text, 120); if (!name || !text) continue; const at = now - int(s.ago, 0, 86400000, 0), v = arr(db.hats).find((y) => y.name === name && y.last >= at - 2 * MIN); if (!v) continue;
    const S = v.said = arr(v.said); if (S.some((y) => y.text === text && Math.abs(y.at - at) < 15000)) continue; S.push({ at, text, gm: !!s.gm, to: a.tag || '#' + a.id }); if (S.length > 12) S.shift(); ev('hat', name + ' 말함 (' + label(a) + ' 옆): ' + text, now);
  }
}
function hatView(now) {
  const L = arr(db.hats), live = [...eyes.values()].filter((e) => now - e.at < 2 * MIN), old = live.filter((e) => now - e.since > 10 * MIN), sum = (k) => old.reduce((s, e) => s + e[k], 0);
  // 옆에 다른 유저가 있는데 들어온 패킷이 하나도 없으면 패킷 번호가, 패킷은 오는데 입은 것을 하나도 못 읽으면 모양이 바뀐 것이에요
  const broken = old.length >= 5 && ((sum('ppl') >= 5 && !sum('n')) || (sum('n') >= 50 && !sum('ok'))), tagOf = (id) => (db.accounts[id] || {}).tag || '#' + id;
  return { since: db.hat_since || null, eyes: live.length, broken, ids: HAT.ids, n: L.length, list: L.slice().sort((x, y) => y.at - x.at).slice(0, HAT.send).map((v) => ({ name: v.name, item: v.item, map: mapName(v.map), zone: zone(v.map), ch: v.ch, at: v.at, last: v.last, was: v.was, left: !!v.left, on: !v.done && now - v.last < 40000, by: v.by.map(tagOf), did: v.did || [], said: v.said || [] })),
    mode: HI.modes.includes(db.hat_mode) ? db.hat_mode : 'log', can: live.filter((e) => e.can).length, test: [...todo.values()].filter((t) => t.test && now - t.at < 30 * MIN).map((t) => ({ tag: t.tag, at: t.at, out: t.out || null })).slice(-1)[0] || null };
}
// 1레벨부터 22레벨까지 어디에 시간을 쓰는지. 레벨마다: [게임 안에 있던 초, 오른 횟수, 그중 마을에 있던 초]
const SEG = [[1, 10], [10, 15], [15, 22]];
const spread = (l) => { const s = l.slice().sort((x, y) => x - y), at = (q) => Math.round(s[Math.floor((s.length - 1) * q)]); return s.length >= 5 ? { n: s.length, lo: at(.25), mid: at(.5), hi: at(.75) } : null; };
function timeView() {
  const lv = {}, L = all().filter((a) => !checkOnly(a)), chars = L.flatMap((a) => Object.values(a.chars || {})), by = {};
  for (const [map, h] of Object.entries(db.hunt ? db.hunt.m : {})) for (const [l, [t, up]] of Object.entries(h.lv)) { const x = lv[l] = lv[l] || [0, 0, 0]; x[0] += t / 1000; x[1] += up; if (isTown(Number(map))) x[2] += t / 1000; }
  for (const x of Object.values(lv)) { x[0] = Math.round(x[0]); x[2] = Math.round(x[2]); }
  for (const a of L) if (a.in_game && a.running) for (const id of Object.keys((a.chars[a.char] || {}).q || {})) by[id] = (by[id] || 0) + 1;
  return {
    lv, seg: SEG.map(([from, to]) => { let sec = 0, town = 0; for (let l = from; l < to; l++) { const x = lv[l]; if (!x || !x[1]) return { from, to, sec: null }; sec += x[0] / x[1]; town += x[2] / x[1]; }
      return { from, to, sec: Math.round(sec), town: Math.round(town), got: spread(chars.filter((c) => c.mark && c.mark[to] != null && c.mark[from] != null).map((c) => c.mark[to] - c.mark[from])) }; }),
    quests: Object.entries(db.quest || {}).filter(([, r]) => r.name).map(   /* 이름 없는 것은 게임이 안에서만 쓰는 번호예요 (2027-01-02: 26개 계정이 다 7290을 하는 중) */([id, r]) => ({ id: Number(id), name: r.name || null, n: r.n, u: r.u, sec: r.n ? Math.round(r.ms / r.n / 1000) : null, lv: r.n ? Math.round(r.lv / r.n) : null, now: by[id] || 0 })),
  };
}
const median = (l) => { const s = l.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
// 걸리는 시간은 최근에 22레벨을 찍은 100개의 가운데 값. 남은 계정을 먼저 비는 자리부터 차례로 넣어 보고 마지막이 끝나는 때를 어림해요
function pace(now) {
  const L = all().filter((a) => !a.gone && !a.kept && a.state !== 'ban'), firsts = L.map((a) => ({ a, at: Math.min(...Object.values(a.chars || {}).filter((c) => c.done_at).map((c) => ms(c.done_at))) })).filter((x) => x.a.started_at && Number.isFinite(x.at)).sort((x, y) => y.at - x.at).slice(0, 100);
  const full = median(firsts.map((x) => x.at - ms(x.a.started_at))), from15 = median(firsts.filter((x) => x.a.first15_at).map((x) => x.at - ms(x.a.first15_at))); if (firsts.length < 5 || !from15) return { n: firsts.length };
  const run = L.filter((a) => a.state === 'run'), fresh = L.filter((a) => a.state === 'new').length, todo = run.filter((a) => topLevel(a) < RULE.restLevel);
  const ends = todo.map((a) => now + Math.max(15 * MIN, a.first15_at ? from15 - (now - ms(a.first15_at)) : full - (now - ms(a.started_at || iso(now))))), last = ends.length ? Math.max(...ends) : null;
  const free = ends.concat(Array(Math.max(0, db.pcs.reduce((s, p) => s + p.seats, 0) - run.length)).fill(now)); let end = last;
  if (fresh && (db.paused || !free.length)) end = null; else for (let i = 0; i < fresh; i++) { free.sort((x, y) => x - y); free[0] += full; end = Math.max(end || 0, free[0]); }
  return { n: firsts.length, full_min: Math.round(full / MIN), from15_min: Math.round(from15 / MIN), run_end: last && iso(last), end: end && iso(end) };
}
// 다른 유저 수에 따라 메소가 얼마나 달라지는지. 맵마다 버는 메소가 달라서, 같은 맵의 평균과 견준 배수(rate)로 봐요
function crowdView() {
  const out = CROWD.map((n) => ({ n, got: 0, want: 0, ms: 0 }));
  for (const h of Object.values(db.hunt ? db.hunt.m : {})) {
    const l = Object.entries(h.crowd || {}), sum = l.reduce((s, [, x]) => s + x[0], 0), t = l.reduce((s, [, x]) => s + x[1], 0); if (!sum || l.length < 2) continue;   // 한 가지 경우만 있는 맵은 견줄 것이 없어요
    for (const [k, [got, dt]] of l) { const o = out.find((x) => x.n === Number(k)); if (o) { o.got += got; o.want += sum / t * dt; o.ms += dt; } }
  }
  return out.map((o) => ({ n: o.n, hours: Math.round(o.ms / 6 / MIN) / 10, rate: o.ms >= 30 * MIN && o.want ? Math.round(o.got / o.want * 100) / 100 : null }));
}
function statView(now) {
  const by = {}, at = (map, name) => { const n = name || mapName(map), z = zone(map), k = n + '|' + z + (isTown(map) ? '|t' : ''); return by[k] || (by[k] = { n, zone: z, town: isTown(map), now: [], ban: [], top: 0, lv: {}, meso: [0, 0], drop: {}, ppl: [0, 0], crowd: {} }); };
  for (const [map, h] of Object.entries(db.hunt ? db.hunt.m : {})) { const x = at(Number(map)); x.top += h.top || 0; for (const [lv, [t, up]] of Object.entries(h.lv)) { const y = x.lv[lv] = x.lv[lv] || [0, 0]; y[0] += t; y[1] += up; }
    for (const k of ['meso', 'ppl']) if (h[k]) { x[k][0] += h[k][0]; x[k][1] += h[k][1]; } for (const [k, c] of Object.entries(h.crowd || {})) { const y = x.crowd[k] = x.crowd[k] || [0, 0]; y[0] += c[0]; y[1] += c[1]; } for (const [k, c] of Object.entries(h.drop || {})) x.drop[k] = (x.drop[k] || 0) + c; }
  for (const a of Object.values(db.accounts)) if (a.map != null && a.level) { if (a.state === 'ban') at(a.map, a.map_name).ban.push(a.level); else if (a.in_game && a.running) at(a.map, a.map_name).now.push(a.level); }
  for (const x of Object.values(by)) {   // 화면에는 초 · 시간당 메소 · 평균 유저 수로
    for (const y of Object.values(x.lv)) y[0] = Math.round(y[0] / 1000);
    x.crowd = Object.fromEntries(Object.entries(x.crowd).filter(([, c]) => c[1] >= 10 * MIN).map(([k, c]) => [k, Math.round(c[0] / c[1] * 60 * MIN)]));
    x.meso = x.meso[1] >= 10 * MIN ? Math.round(x.meso[0] / x.meso[1] * 60 * MIN) : null; x.ppl = x.ppl[1] >= MIN ? Math.round(x.ppl[0] / x.ppl[1] * 10) / 10 : null;
  }
  return { since: db.hunt ? iso(db.hunt.since) : null, maps: Object.values(by), crowd: crowdView(), pace: pace(now), time: timeView() };
}

// 계정 확인에서 밴으로 나온 것은 원래 죽어 있던 계정이라 프록시 탓이 아니에요: 격리하지 않아요 (확인하는 동안 나머지를 켜 주는 게임도)
const checkOnly = (a) => (!!a.check && !a.tag) || !!(db.check && db.check.on && a.pc && a.pc === db.check.pc);
function ban(a, why, now, sure) {
  if (sure) a.ban_ok = true; else delete a.ban_ok;
  const pc = a.pc, key = Object.values(db.accounts).some((x) => x.id !== a.id && x.proxy === a.proxy && (x.running || x.state === 'run')) || checkOnly(a) ? null : a.proxy;   // 다른 게임이 쓰고 있는 프록시는 격리하지 않아요
  offEnd(a, 'ban', now); unseat(a, 'ban', now); a.ban_why = why;
  if (key) hold(key, (sure ? '밴: ' : '밴 의심: ') + label(a), a.id, now);
  ev('ban', label(a) + (a.ban_ok ? ' 밴 (' : ' 밴 의심 (') + why + ')' + (key ? ', 프록시 ' + key + ' 격리' : '') + (pc ? ', PC ' + pc + ' 자리 비움' : ''), now);
}

function result(r, now) {
  const j = r && jobs.find((x) => x.key === r.key); if (j) { j.ok = !!r.ok; j.why = r.ok ? null : [str(r.error, 80), str(r.message, 160)].filter(Boolean).join(' · ') || '이유 없음'; }
  const a = r && db.accounts[r.profile_id]; if (!a) return;
  if (r.op === 'launch') {   // 켜기 자체가 안 된 것은 밴으로 세지 않아요 (timeout은 켜졌을 수 있어서 세요). busy는 런처가 아직 그 계정을 켜는 중이거나 줄 세워 둔 것이라 안 세고 기다려요. 같은 결과가 두 번 와도 한 번만
    if (r.ok) delete a.launch_err; else a.launch_err = str(r.error, 80);
    const why = !r.ok && banMark({ message: str(r.message, 160), error: str(r.error, 80) });   // 「This account is banned…」
    if (why && a.state === 'run' && !a.running) { ban(a, 'Violet: ' + why, now, true); a.vban = why; return save(); }
    if (a.check && a.check.s) checkResult(a, r, now);
    if (r.error === 'running' && !alive(a, now)) a.ghost = now;   // 목록에는 없는데 켜져 있음
    if (a.launch && a.launch.key && a.launch.key === r.key) { delete a.launch.key; if (r.ok || r.error === 'timeout') a.launch.n++; }
  }
  if (r.op === 'terminate' && (r.ok || r.error === 'not_running')) { delete a.ghost; agents.delete(a.id); }
  if (r.op === 'terminate' && r.ok && a.launch && a.launch.kill) ev('launch', label(a) + ' 게임에 못 들어가고 있어서 껐어요', now);
  if (r.op === 'delete' && !r.ok) a.del_err = str(r.message, 160) || str(r.error, 80);
  if (r.op === 'set' && !r.ok && !a.running && a.state === 'run') { a.wait = '프록시 · 이름 · 설정 맞추기 안 됨: ' + str(r.error, 80); }
  save();
}

/* ---------- 로그 받기 ---------- */
// 봇(비버 AIO 등)의 「로그 전송 · 보낼 곳」에 넣는 주소: /api/log/<열쇠>. 디스코드 웹훅과 같은 모양(content · embeds)이면 글만 뽑고, 아니면 온 그대로 남겨요.
// 주소에 머리글(Authorization)을 못 실으니 열쇠를 주소에 넣어요. 열쇠는 루아 토큰에서 만든 다른 값이라 주소가 새도 루아 토큰은 안 새요
const LOG_KEY = LUA_TOKEN ? crypto.createHmac('sha256', LUA_TOKEN).update('vcw-log').digest('hex').slice(0, 24) : '';
function logIn(body, now = Date.now()) {
  let text = String(body || '').trim(), j = null;
  const mp = text.match(/^--(\S+)\r?\n/);   // 파일을 붙여 보내는 모양(multipart): payload_json이 있으면 그것만, 없으면 칸마다 내용만
  if (mp) {
    const parts = text.split('--' + mp[1]).map((x) => { const i = x.search(/\r?\n\r?\n/); return i < 0 ? null : { head: x.slice(0, i), body: x.slice(i).trim() }; }).filter(Boolean);
    const pj = parts.find((x) => /name="payload_json"/.test(x.head)); text = pj ? pj.body : parts.map((x) => x.body).join('\n');
    const files = pj ? parts.filter((x) => x !== pj && /filename="[^"]*\.(txt|log|json|csv)"/i.test(x.head)).map((x) => x.body) : [];
    if (files.length) { logIn(files.join('\n'), now); }
  }
  try { j = JSON.parse(text); } catch { /* 글 그대로 */ }
  if (j && typeof j === 'object') {
    const out = [];
    if (typeof j.username === 'string' && j.username) out.push('[' + j.username + ']');
    if (typeof j.content === 'string' && j.content) out.push(j.content);
    for (const e of arr(j.embeds)) { if (e && e.title) out.push(String(e.title)); if (e && e.description) out.push(String(e.description)); for (const f of arr(e && e.fields)) out.push(String(f.name || '') + ': ' + String(f.value || '')); if (e && e.footer && e.footer.text) out.push(String(e.footer.text)); }
    if (out.length) text = out.join('\n');
  }
  if (!text) return false;
  db.logs.unshift({ at: iso(now), text: text.slice(0, 2000) }); if (db.logs.length > 1000) db.logs.length = 1000; save();
  return true;
}

/* ---------- 에이전트 (크롬 확장, agent/) ---------- */
// 루아는 자기가 도는 PC에서만 게임을 켤 수 있어요. 게임이 하나도 없는 PC의 첫 게임은 크롬 확장이 Violet 웹에서 그 PC를 고르고 「실행」을 눌러요.
// 확장은 30초마다 물어보고, 서버가 한 번에 하나씩 맡겨요. 카드에 적힌 프록시가 여기서 알려 준 것과 다르면 확장이 안 눌러요 (진짜 IP로 접속하지 않게)
let agent = null;            // 마지막으로 물어본 에이전트 { at, v, on, note, since }
const hands = new Map();     // PC 번호 → 마지막으로 맡긴 일 { key, at, id, state: 'lease' | 'ok' | 'already' | 'fail', why, n, tried }
const NAMED = /\d+-\d{3}(?: T-\d+)?$/;  // 타워가 붙인 이름이 있는 계정만 (카드를 이름으로 찾아요)
const soloProxy = (a) => !!a.proxy && !db.holds[a.proxy] && !all().some((x) => x.id !== a.id && x.proxy === a.proxy && (x.running || x.state === 'run'));
const deadPc = (p, now) => p.seats > 0 && !crew(p.no, now).length && !(p.tower_at && now - ms(p.tower_at) < 3 * MIN);
function agentJob(now) {
  for (const p of db.pcs) if (crew(p.no, now).length) hands.delete(p.no);
  if (db.paused) return { note: '자동 켜기를 멈춰 뒀어요' };
  if (now - agent.since < 2 * MIN || (boot && now - boot < 2 * MIN)) return { note: '잠깐 기다려요 (어느 PC가 꺼졌는지 확인하는 중)' };
  const dead = db.pcs.filter((p) => deadPc(p, now)).sort((x, y) => x.no - y.no); if (!dead.length) return { note: '모든 PC가 켜져 있어서 할 일이 없어요' };
  // 「실행」이 안 눌리는 계정(Violet이 아직 켜져 있다고 보는 것)은 기다리지 않고 바로 그 PC의 다음 계정으로 넘어가요. 한 바퀴를 다 돌고도 안 되면 1분 쉬어요
  const wait = (h) => h && now - h.at < (h.state === 'lease' ? 3 * MIN : h.quick ? 0 : h.soft ? MIN : h.n >= 3 ? RULE.slowGap : RULE.launchGap);
  const give = (p, a, helper) => {
    const h = hands.get(p.no) || { n: 0, tried: {} }, key = 'agent|' + p.no + '|' + a.id + '|' + now;
    hands.set(p.no, { key, at: now, id: a.id, helper, state: 'lease', why: null, last: h.why || h.last || null, n: h.n + 1, tried: { ...h.tried, [a.id]: (h.tried[a.id] || 0) + 1 }, round: [...(h.quick ? h.round || [] : []), a.id] });
    return { note: 'PC ' + p.no + '에서 ' + a.name + ' 켜는 중', todo: { key, pc: p.no, name: a.name, proxy: a.proxy } };
  };
  const stale = !snap || now - ms(snap.at) > 3 * MIN;   // 연락하는 게임이 없으면 켜져 있다는 표시도 옛날 것이에요
  let blocked = 0; const lost = [];
  for (const p of dead) {
    if (p.astray && p.astray.n >= MACH.strikes && now - p.astray.at < 12 * 60 * MIN) { lost.push(p.no); continue; }   // 이 PC를 고르면 다른 컴퓨터에 켜져요: 형이 다시 가르칠 때까지 안 켜요
    const h = hands.get(p.no); if (wait(h)) continue;
    const tried = (a) => (h && h.tried[a.id]) || 0;
    const a = seated(p.no).filter((x) => !x.gone && !x.stop && (stale || !x.running) && NAMED.test(x.name || '') && soloProxy(x)).sort((x, y) => tried(x) - tried(y) || !!y.ready - !!x.ready || x.order - y.order)[0];
    if (a) return give(p, a, false);
    blocked++;
  }
  // 살아 있는 게임이 하나도 없고 자리에 앉은 계정에 프록시도 없으면, 프록시가 붙어 있는 완료 계정 하나를 켜서 준비를 맡겨요 (첫 게임들이 들어가면 타워가 꺼요)
  if (blocked && ![...agents.values()].some((x) => now - x.at < 3 * MIN) && !all().some((a) => a.helper) && ![...hands.values()].some((h) => h.state === 'lease' && wait(h))) {
    const p = dead.find((x) => !wait(hands.get(x.no))), a = all().filter((x) => x.state === 'done' && !x.gone && !susp(x, now) && NAMED.test(x.name || '') && soloProxy(x)).sort((x, y) => x.order - y.order)[0];
    if (p && a) return give(p, a, true);
    if (p) return { note: '프록시가 붙어 있는 계정이 없어서 첫 게임을 못 켜요. 게임 하나를 직접 켜 주세요' };
  }
  if (lost.length === dead.length) return { note: 'PC ' + lost.join(' · ') + '를 고르면 다른 컴퓨터에 켜져요. 에이전트에서 그 PC 고르는 방법을 다시 가르쳐 주세요' };
  return { note: blocked ? '첫 계정을 준비하는 중이에요' : 'PC ' + dead.map((p) => p.no).join(' · ') + ' 게임이 뜨기를 기다리는 중' };
}
// 「시험」으로 찾아볼 계정: 켜진 계정은 Violet 카드 모양이 달라서, 꺼져 있고 프록시가 있는 것으로 (이 PC 자리 → 이 PC에서 키우고 쉬는 것 → 아무거나)
function sampleOf(p) {
  const l = all().filter((a) => !a.gone && !a.running && a.proxy && !a.del && NAMED.test(a.name || '')); return (l.find((a) => a.pc === p.no) || l.find((a) => a.was_pc === p.no) || l[0] || seated(p.no).find((a) => NAMED.test(a.name || '')) || {}).name || null;
}
function agentDone(d, now) {
  const [no, h] = [...hands].find(([, x]) => x.key === d.key) || []; if (!h || h.state !== 'lease') return;
  const a = db.accounts[h.id]; h.at = now; h.state = ['ok', 'already'].includes(d.state) ? d.state : 'fail'; h.why = h.state === 'ok' ? null : str(d.why, 200) || (h.state === 'already' ? '이미 켜져 있는데 타워 루아가 연락하지 않아요' : '안 눌러졌어요');
  if (a && a.state === 'run' && !h.helper && (h.state === 'already' || (h.state === 'fail' && /눌리지 않는|이미 켜져/.test(h.why)))) a.zap = now;
  h.soft = h.state === 'already' || (h.state === 'fail' && /눌리지 않는|이미 켜져/.test(h.why)); h.quick = h.soft && !h.helper && seated(no).some((x) => !x.gone && !x.stop && NAMED.test(x.name || '') && soloProxy(x) && !(h.round || []).includes(x.id));
  if (a && h.state === 'ok') { if (h.helper) { a.helper = now; for (const k of ['stop', 'stop_at', 'stop_since', 'stray', 'off_by']) delete a[k]; } else a.launch = { ...(a.launch || { n: 0 }), at: now }; ev('launch', label(a) + ' 에이전트가 PC ' + no + '에서 켰어요' + (h.helper ? ' (준비용)' : ''), now); }
  else if (h.why !== h.last) ev('launch', '에이전트: PC ' + no + '에서 ' + (a ? label(a) : '') + ' 못 켰어요 · ' + h.why, now);
}
// 정지 확인 (에이전트 1.1.0부터): 확장이 Violet 계정 목록을 끝까지 내려 보며 읽은 이름과 「영구 정지」 글을 받아요. 루아에는 정지 표시가 안 와서, 쉬는 계정이 정지된 것도 이걸로만 알 수 있어요.
// 평소에는 30분마다 다 보고, 밴 의심이 새로 생겼거나 켜기를 2번 보내도 안 나타난 계정이 있으면 그 계정만 바로 봐요 (part).
// 안 보이는 화면에서는 목록이 안 그려져서, 볼 이름을 같이 알려 줘요 → 확장이 찾기 칸에 넣어서 읽어요 (에이전트 1.1.2부터)
let web = {};                // { lease, at, full, ok, why, n, total, bans, want, many }
const LOOK = { every: 30 * MIN, soon: 3 * MIN, retry: 10 * MIN };
const unseen = (a) => !a.gone && !a.running && (a.state === 'ban' ? !a.ban_ok && (web.at || 0) < ms(a.ban_at) : a.state === 'run' && !!a.launch && (a.launch.n >= 2 || !!a.noshow) && (web.at || 0) < (a.launch.at || 0));
function lookDue(now) {
  if (web.lease && now - web.lease < LOOK.soon) return false;
  if (web.want) return true; if (!web.at) return true; if (!web.ok) return now - web.at >= LOOK.retry;
  return now - (web.full || web.at) >= LOOK.every || (now - web.at >= LOOK.soon && all().some(unseen));
}
function lookJob(now) {
  const named = (l) => l.filter((a) => /\d+-\d{3}|T-\d+/.test(a.name || '')).map((a) => a.name), part = !web.want && !!web.ok && now - (web.full || 0) < LOOK.every;
  web.lease = now; web.want = false; if (part) return { look: true, part, names: named(all().filter(unseen)).slice(0, 30) };
  return { look: true, part, names: named(all().filter((a) => !a.gone && !a.in_game && !a.ban_ok).sort((x, y) => unseen(y) - unseen(x) || x.order - y.order)) };
}
function webMarks(m, now) {
  const seen = arr(m.seen).slice(0, 3000).map((x) => str(x, 60)), marks = arr(m.bans).slice(0, 3000).filter(Array.isArray).map(([n, t]) => [str(n, 60), str(t, 60)]), soft = (t) => SUS.test(t) && !/영구|perm/i.test(t), bans = new Map(marks.filter(([, t]) => !soft(t))), rest = new Map(marks.filter(([, t]) => soft(t)));
  const got = { at: now, ok: !m.why && seen.length > 0, why: str(m.why, 200) || (seen.length ? null : 'Violet 계정 목록이 비어 있어요') };
  web = m.part && web.full ? { ...web, ...got } : { ...got, full: now, n: seen.length, total: int(m.total, 0, 99999, null), bans: bans.size, many: [] }; if (!web.ok) return;
  const byName = new Map(), byTag = new Map(); for (const a of all()) if (!a.gone) { byName.set(a.name, a); if (a.tag) byTag.set(a.tag, a); if (a.t) byTag.set('T-' + a.t, a); }
  const find = (n) => { const t = n.match(/(\d+-\d{3})(?: T-\d+)?$|(T-\d+)$/); return byName.get(n) || (t && byTag.get(t[1] || t[2])) || null; }, hit = [];
  for (const n of seen) { const a = find(n); if (!a) continue; a.web_at = now; if (rest.has(n)) susSeen(a, rest.get(n), now); const why = bans.get(n); if (why) { a.web_ban = true; hit.push([a, why]); } else if (a.web_ban) { delete a.web_ban; delete a.vban; } }
  const fresh = hit.filter(([a]) => !a.in_game && a.state !== 'ban' && a.state !== 'done');
  if (hit.filter(([a]) => a.in_game).length > 2 || fresh.length > 20) { web.many = fresh.map(([a, why]) => [a.id, why]); return save(); }   // 너무 많으면 잘못 읽었을 수 있어서 형이 볼 때까지 확정하지 않아요
  for (const [a, why] of hit) if (!a.in_game) banSeen(a, why, now);
  save();
}
// 확장에 줄 파일: 이 서버 주소를 채워서 한 폴더로 묶어요
const AGENT_DIR = path.join(__dirname, 'agent'), AGENT_V = JSON.parse(fs.readFileSync(path.join(AGENT_DIR, 'manifest.json'), 'utf8')).version;
// MapleTile (메이플 창 미리보기, 윈도우 프로그램): PC마다 하나가 5초마다 물어보고, 형이 누른 「켜기 · 끄기」만 받아 가요. 다른 명령은 없어요
const TILE_KEY = LUA_TOKEN ? crypto.createHmac('sha256', LUA_TOKEN).update('vcw-tile').digest('hex').slice(0, 32) : '', TILE_DIR = path.join(__dirname, 'mapletile');
const tileZip = (origin) => zip({ ...Object.fromEntries(['MapleTile.exe', 'README.md', 'maple_tile.c'].map((f) => ['MapleTile/' + f, fs.readFileSync(path.join(TILE_DIR, f))])), ...(TILE_KEY ? { 'MapleTile/vcw.txt': 'server=' + origin + '\r\nkey=' + TILE_KEY + '\r\n' } : {}) });
const tiles = new Map(), tileLive = (t, now) => !!t && now - t.at < 20000; let tileCmd = 0;   // PC 번호 → { at, shown, games, ids, cmd }
function tilePoll(text, now) {
  const q = new URLSearchParams(text), no = int(q.get('pc'), 1, 9999, null); if (!no || !pcOf(no)) return 'nopc';
  const t = tiles.get(no) || { ids: {} }; tiles.set(no, t);
  Object.assign(t, { at: now, shown: q.get('shown') === '1', games: int(q.get('games'), 0, 999, 0) }); const me = str(q.get('id'), 20); t.ids[me] = { from: now, ...t.ids[me], at: now };
  for (const [k, x] of Object.entries(t.ids)) if (now - x.at > 15000) delete t.ids[k];
  if (t.cmd && (String(t.cmd.id) === q.get('done') || now - t.cmd.at > MIN)) t.cmd = null;
  return t.cmd ? (t.cmd.on ? 'show ' : 'hide ') + t.cmd.id : 'ok';
}
// dup: 같은 번호로 두 대가 번갈아 물어봐요 (껐다 다시 켠 것은 겹치지 않아서 안 세요)
const tileView = (no, now) => { const t = tiles.get(no); return tileLive(t, now) ? { shown: t.shown, games: t.games, dup: Object.values(t.ids).some((x, i, l) => l.some((y) => x !== y && x.at > y.from && y.at > x.from)), wait: !!t.cmd && now - t.cmd.at <= MIN } : null; };
const agentZip = (origin) => zip(Object.fromEntries(fs.readdirSync(AGENT_DIR).sort().map((f) => ['vcw-agent/' + f, fs.readFileSync(path.join(AGENT_DIR, f), 'utf8').replaceAll('https://vcw.example', origin)])));

/* ---------- 시세 ---------- */
// 자유시장에서 팔린 값 (maplestory-classic.com). 아이템이 모두 든 시세 페이지 하나를 하루에 한 번만 읽고, 화면에 출처와 링크를 같이 보여요. 못 읽으면 예전 값을 그대로 두고 1시간 뒤에 다시 해요
const PRICE_URL = 'https://maplestory-classic.com/market', PRICE_GAP = 24 * 60 * MIN, PRICE_RETRY = 60 * MIN;
const PRICED = /^(.+ Scroll: \w+|Work Gloves)$/;
function readPrices(html) {
  const s = String(html).replace(/\\"/g, '"').replace(/<!--.*?-->/g, ''), list = {}, ok = (n) => Number.isFinite(n) && n >= 0;
  for (const m of s.matchAll(/\{"item":"[^{}]*\}/g)) { let x; try { x = JSON.parse(m[0]); } catch { continue; } if (PRICED.test(x.item) && ok(x.price) && x.price > 0) list[x.item] = { p: Math.round(x.price), lo: ok(x.p25) ? Math.round(x.p25) : null, hi: ok(x.p75) ? Math.round(x.p75) : null, few: !!x.lowData }; }
  const d = s.match(/Updated ([A-Z][a-z]+ \d+, \d{4}), (\d+:\d+) UTC/), at = d ? Date.parse(d[1] + ' ' + d[2] + ' UTC') : NaN;
  return { of: Number.isFinite(at) ? iso(at) : null, list };
}
async function priceCheck(now = Date.now(), get = fetch) {
  const p = db.prices || {}; if (now - ms(p.at) < PRICE_GAP || now - ms(p.tried) < PRICE_RETRY) return false;
  db.prices = { ...p, tried: iso(now) }; save();
  try {
    const r = await get(PRICE_URL, { headers: { 'User-Agent': 'price-check/1.0' }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('답 ' + r.status);
    const x = readPrices(await r.text()); if (Object.keys(x.list).length < 50) throw new Error('시세 표를 못 찾았어요 (페이지 모양이 바뀐 것 같아요)');
    db.prices = { at: iso(now), tried: iso(now), of: x.of || iso(now), list: x.list }; save(); return true;
  } catch (e) { db.prices.err = str(e && e.message, 120); save(); return false; }
}
// 화면에는 지금 갖고 있는 것의 시세만 보내요
function priceView() {
  const p = db.prices; if (!p || !p.list) return null;
  const has = new Set(['Work Gloves']); for (const a of Object.values(db.accounts)) for (const b of Object.values(a.bags || {})) for (const k of Object.keys(b.scrolls)) has.add(k);
  return { of: p.of, from: 'maplestory-classic.com', url: PRICE_URL, list: Object.fromEntries([...has].filter((k) => Object.hasOwn(p.list, k)).map((k) => [k, p.list[k]])) };
}

/* ---------- 화면 ---------- */
// 켜진 게임이 없는 PC에서 형이 켤 계정 (준비가 된 것부터)
const isKept = (a) => !!a.kept && (a.state === 'new' || a.state === 'rest');
function first(p, now) {
  if (crew(p.no, now).length || seated(p.no).some((a) => a.running)) return null;
  const a = seated(p.no).sort((x, y) => !!y.ready - !!x.ready || x.order - y.order)[0];
  return a ? { id: a.id, name: a.tag, ready: !!a.ready, wait: a.wait || null } : null;
}
function moreView(now) {
  const L = all().filter((a) => !a.gone && !a.kept && a.state !== 'ban');
  return [2, 3].map((n) => {
    const m = (db.more && db.more[n]) || {}, run = L.filter((a) => a.more && a.more.n === n && (a.state === 'run' || a.running));
    const mute = run.filter((a) => a.running && a.in_game && now - boot > 2 * MIN && a.up_at && now - a.up_at > 2 * MIN && !alive(a, now)).map((a) => a.tag || String(a.id));   // 게임 안인데 타워 루아가 연락을 안 해요
    return { n, mute, profile: MORE[n], found: snap ? !!slotSid[n] : null, on: slotOn(n), why: m.why || null, run: run.length, play: run.filter((a) => a.more.char).length, left: L.filter((a) => a.state === 'rest' && !a.running && canMore(a) === n).length, done: L.filter((a) => filled(a).has(n)).length, no: L.filter((a) => a.more_no && nextSlot(a) === n).length };
  });
}
function view(now = Date.now()) {
  const used = new Map();   // 프록시 번호 → 지금 그것을 쓰는 계정 (자리에 앉았거나 켜져 있는 것)
  for (const a of Object.values(db.accounts)) if ((a.state === 'run' || a.running) && a.proxy_id) used.set(a.proxy_id, [...(used.get(a.proxy_id) || []), a.id]);
  const accounts = Object.values(db.accounts).sort((x, y) => (x.order ?? 1e9) - (y.order ?? 1e9)).map((a) => ({
    id: a.id, name: a.name, tag: a.tag || null, t: a.t || null, orig: a.orig || null, state: a.state, pc: a.pc, was_pc: a.was_pc || null, gone: !!a.gone, running: !!a.running, in_game: !!a.in_game, proxy: a.proxy, proxy_id: a.proxy_id, wait: a.wait || null,
    char: a.char || null, level: a.level || null, map_name: a.map_name || null, zone: zone(a.map), channel: a.channel ?? null, seen_at: a.seen_at || null,
    chars: Object.entries(a.chars || {}).map(([name, c]) => ({ name, max: c.max, slot: c.slot || null, done_at: c.done_at || null })),
    done: doneChars(a), next: nextSlot(a), first15_at: a.first15_at || null, trade_at: a.first15_at ? iso(ms(a.first15_at) + RULE.trade) : null,
    afk_since: a.afk ? iso(a.afk.since) : null, tries: a.launch ? a.launch.n : 0, noshow: a.state === 'run' && !a.running && a.launch ? (a.noshow || 0) + a.launch.n : 0, launching: !!(a.state === 'run' && !a.running && a.launch && a.launch.at && now - a.launch.at < RULE.launchGap), launch_err: a.launch_err || null,
    started_at: a.started_at || null, done_at: a.done_at || null, ban_at: a.ban_at || null, ban_why: a.ban_why || null, ban_ok: !!a.ban_ok, before: a.state === 'ban' ? before(a) : null, watch: !!a.watch, lies: a.lie_n || 0, vban: a.vban || null, sus: a.sus ? a.sus.until : null, web_at: a.web_at ? iso(a.web_at) : null, bags: Object.entries(a.bags || {}).map(([char, b]) => ({ char, level: (a.chars[char] || {}).max || null, at: b.at, meso: b.meso, crit: b.crit, scrolls: b.scrolls, gloves: b.gloves })), check: a.check ? { s: a.check.s || null, ok: a.check.ok ?? null, end: !!a.check.end, why: a.check.why || null, deep: !!a.check.deep } : null, kept: isKept(a), call: !!a.call, more: a.more ? { n: a.more.n, char: a.more.char || null, extra: a.more.extra || null } : null, more_no: a.more_no || null, can_del: canDelete(a), del: !!a.del, del_err: a.del_err || null,
  }));
  const proxies = ((snap && snap.proxies) || []).map((x) => { const key = pxKey(x), h = db.holds[key], ids = used.get(x.id) || []; return { id: x.id, key, managed: x.managed, hold: h || null, accounts: ids, state: h ? 'hold' : ids.length > 1 ? 'dup' : ids.length ? 'used' : x.managed ? 'managed' : 'free' }; });
  for (const [key, h] of Object.entries(db.holds)) if (!proxies.some((x) => x.key === key)) proxies.push({ id: null, key, managed: false, hold: h, accounts: [], state: 'hold' });
  return {
    now, rule: { level: RULE.level, chars: RULE.chars, afk_min: RULE.afk / MIN, trade_h: RULE.trade / 60 / MIN, trade_level: RULE.tradeLevel, rest_level: RULE.restLevel, tries: RULE.tries, login_min: RULE.loginWait / MIN, old_min: RULE.oldWait / MIN, misses: RULE.misses, settings: SETTINGS }, tower_v: TOWER_V, ui: UI_V, paused: db.paused || null, check: checkView(now),
    mach: machView(now),
    pcs: db.pcs.slice().sort((a, b) => a.no - b.no).map((p) => ({ no: p.no, seats: p.seats, memo: p.memo || '', tile: tileView(p.no, now), tower_at: p.tower_at || null, tower_v: p.tower_v || null, live: crew(p.no, now).length > 0, games: crew(p.no, now).length, guard: p.guard || null, stuck: stuck(p), nolua: seated(p.no).filter((a) => a.running && a.launch && a.launch.n && !alive(a, now) && now - a.launch.at > 2 * MIN).map((a) => a.tag), wait: p.wait || null, first: first(p, now) })),
    lost: all().filter((a) => alive(a, now) && a.running && !pcFor(a) && !a.helper && !(a.check && a.check.s)).map((a) => ({ id: a.id, name: a.name, state: a.state, char: a.char || null, more: a.more ? a.more.n : 0 })),   // 켜져 있는데 몇 번 PC인지 모르는 게임
    old: oldTower && now - oldTower.at < 2 * MIN ? { at: iso(oldTower.at), v: oldTower.v } : null,
    agent: agent ? { at: iso(agent.at), v: agent.v, on: agent.on, note: agent.note, live: now - agent.at < 2 * MIN, fails: [...hands].filter(([, h]) => h.why).map(([pc, h]) => ({ pc, why: h.why })) } : null, agent_v: AGENT_V, web: { on: !!agent && now - agent.at < 2 * MIN && !!agent.look, busy: !!web.want || (!!web.lease && now - web.lease < LOOK.soon), at: web.at ? iso(web.at) : null, ok: !!web.ok, why: web.why || null, n: web.n || 0, total: web.total || null, bans: web.bans || 0, many: arr(web.many).map(([id]) => id) },
    drop: all().filter((a) => a.dup && a.del).length, swap: { left: RULE.swap ? all().filter((a) => a.state === 'new' && a.first15_at && !a.kept && !a.gone && !a.running).length : 0, held: swapHeld(now) },
    more: moreView(now),
    stat: statView(now), hats: hatView(now), prices: priceView(), probe, jobs: jobs.slice(0, 30).map(({ key, ...x }) => x), accounts, proxies, violet_at: snap ? snap.at : null, offs: (db.offs || []).slice(0, 300), events: db.events.slice(0, 200), logs: db.logs.slice(0, 300), log_path: LOG_KEY ? '/api/log/' + LOG_KEY : null,
  };
}

const need = (id) => { const a = db.accounts[id]; if (!a) throw new Bad('그 계정이 없어요'); return a; };
const ACTIONS = {
  // MapleTile 켜기 · 끄기: 숨어서 기다리는 것만 켤 수 있어요 (no가 없으면 기다리는 PC 전부)
  'tile/show': (b, now) => {
    const on = b.on !== false, l = [...tiles].filter(([no, t]) => tileLive(t, now) && (b.no == null || no === Number(b.no)));
    if (!l.length) throw new Bad((b.no == null ? '기다리는 MapleTile이 없어요. PC에서' : 'PC ' + int(b.no, 1, 9999, '?') + '의 MapleTile이 꺼져 있어요. 그 PC에서') + ' 한 번 직접 켜 주세요');
    for (const [, t] of l) t.cmd = { id: tileCmd = Math.max(now, tileCmd + 1), at: now, on };
    return { ok: true, n: l.length };
  },
  // 자동 켜기 멈추기: 새 계정을 앉히지도, 꺼진 게임을 다시 켜지도 않아요. 돌던 게임은 그대로 두고 22레벨이 되면 닫는 것도 그대로예요. 형이 밖에서 켠 게임(시험)은 안 건드려요 (보관한 계정만 꺼요)
  'tower/pause': (b, now) => {
    const on = b.on !== false; if (on === !!db.paused) return { ok: true };
    if (!on && db.check && db.check.on) throw new Bad('계정을 확인하는 중이에요. 확인을 먼저 멈춰 주세요');
    if (on) db.paused = iso(now); else delete db.paused;
    save(); ev('tower', on ? '자동 켜기를 멈췄어요 (형)' : '자동 켜기를 다시 시작했어요 (형)', now); return { ok: true };
  },
  // 2번째 · 3번째 캐릭터 키우기 켜기 · 끄기 (n: 2 · 3, 없으면 둘 다). 끄면 새로 안 켜고, 이미 키우는 것은 22레벨까지 그대로 가요. 다시 켜면 안 됐던 계정도 처음부터 다시 해 봐요
  'more/on': (b, now) => {
    const on = b.on !== false, which = [2, 3].filter((n) => (b.n == null || Number(b.n) === n) && on !== slotOn(n)); if (b.n != null && ![2, 3].includes(Number(b.n))) throw new Bad('n은 2 · 3'); if (!which.length) return { ok: true };
    for (const n of which) { if (on) { db.more[n] = {}; for (const a of all()) if (nextSlot(a) === n) { delete a.more_no; delete a.more_back; } } else Object.assign(rec(n), { off: iso(now), why: '형이 껐어요' }); }
    save(); ev('tower', which.join(' · ') + '번째 캐릭터 키우기를 ' + (on ? '켰어요' : '껐어요') + ' (형)', now); return { ok: true };
  },
  'pcs/save': (b, now) => {
    const no = int(b.no, 1, 9999, null); if (!no) throw new Bad('PC 번호는 1~9999');
    let p = pcOf(no); if (!p) { p = { no, seats: 10 }; db.pcs.push(p); ev('pc', 'PC ' + no + ' 넣음', now); }
    if (b.seats != null) { const s = int(b.seats, 0, 99, null); if (s == null) throw new Bad('자리 수는 0~99'); p.seats = s; }
    if (b.memo != null) p.memo = str(b.memo, 100);
    for (const a of seated(no).sort((x, y) => y.order - x.order).slice(0, Math.max(0, seated(no).length - p.seats))) { unseat(a, 'new', now); ev('seat', label(a) + ' 자리 수를 줄여서 대기로 (PC ' + no + ')', now); }
    save(); return { ok: true };
  },
  'pcs/delete': (b, now) => {
    const no = int(b.no, 1, 9999, null), i = db.pcs.findIndex((p) => p.no === no); if (i < 0) throw new Bad('그 PC가 없어요');
    for (const a of seated(no)) unseat(a, 'new', now);
    db.pcs.splice(i, 1); ev('pc', 'PC ' + no + ' 지움 (앉아 있던 계정은 대기로)', now); return { ok: true };
  },
  // 계정 상태를 손으로: new = 대기로 되돌리기 (밴 의심이었으면 그 프록시 격리도 풀어요), done = 완료, ban = 밴 확정 (이미 밴 의심이면 확정만)
  // 밴 의심을 한꺼번에 확정 (화면에 보이던 것만)
  'accounts/banall': (b, now) => { const ids = arr(b.ids).filter((id) => db.accounts[id] && db.accounts[id].state === 'ban' && !db.accounts[id].ban_ok); for (const id of ids) ACTIONS['accounts/state']({ id, state: 'ban' }, now); return { ok: true, n: ids.length }; },
  'accounts/state': (b, now) => {
    const a = need(b.id), to = ['new', 'done', 'ban'].includes(b.state) ? b.state : null; if (!to) throw new Bad('state는 new · done · ban');
    if (a.state === 'ban' && pcOf(a.was_pc)) delete pcOf(a.was_pc).bad;   // 형이 확인했으니 그 PC를 다시 보통대로 해요
    if (to === 'ban' && a.state === 'ban') {
      if (a.ban_ok) return { ok: true };
      a.ban_ok = true; for (const h of Object.values(db.holds)) if (h.account === a.id) h.why = '밴: ' + label(a);
      ev('ban', label(a) + ' 밴 확정 (형)', now); return { ok: true };
    }
    if (to === 'ban') { ban(a, HAND, now, true); return { ok: true }; }
    if (to === 'new' && a.state === 'ban') for (const [k, h] of Object.entries(db.holds)) if (h.account === a.id) delete db.holds[k];
    if (to === 'new' && ['rest', 'done'].includes(a.state) && bySlots()) {
      const n = nextSlot(a); if (!n) throw new Bad('캐릭터 ' + RULE.chars + '개가 모두 ' + RULE.level + '레벨이라 더 키울 것이 없어요');
      if (a.state === 'rest' && !slotSid[n]) throw new Bad('Violet에 ' + quote(n) + ' 설정 프로필이 없어요. 만들면 이어서 키워요');
      if (a.state === 'rest' && !slotOn(n)) throw new Bad(n + '번째 캐릭터 키우기가 꺼져 있어요. 현황 탭에서 먼저 켜 주세요');
    }
    const from = a.state; unseat(a, to, now); // 쉬던 계정을 되돌리면 72시간을 안 기다리고 바로 이어 해요
    if (to === 'new') { if (from === 'rest') { a.early = true; delete a.more_no; delete a.more_back; } delete a.done_at; delete a.ban_at; delete a.ban_why; }
    ev(to === 'done' ? 'done' : 'seat', label(a) + ' ' + (to === 'done' ? '완료로 표시 (형)' : '대기로 되돌림 (형, 전에는 ' + from + ')'), now); return { ok: true };
  },
  // 형이 Violet에서 본 「일시 정지 · 해제 예정: 2027-01-02 23:04:00 UTC」를 붙여 넣으면 그때까지 쉬어요. 비우면 풀어요
  'accounts/sus': (b, now) => {
    const a = need(b.id), text = str(b.text, 120) || ''; if (!text) { delete a.sus; save(); return { ok: true }; }
    if (a.in_game) throw new Bad('지금 게임 중인 계정이에요'); if (a.state === 'ban' && a.ban_ok) throw new Bad('밴으로 확정한 계정이에요. 먼저 되돌려 주세요');
    if (!/\d{4}-\d\d-\d\d[ T]\d\d:\d\d/.test(text)) throw new Bad('풀리는 때를 2027-01-02 23:04 처럼 적어 주세요 (UTC)'); if (!susSeen(a, text, now)) throw new Bad('이미 지난 때예요'); return { ok: true, until: a.sus.until };
  },
  // 밴 확정한 계정의 Violet 프로필을 지워요. 이메일 · 비번도 같이 없어지고 되돌릴 수 없어요. VCW에는 밴 기록이 남아요
  'accounts/delete': (b, now) => {
    const list = arr(b.ids).slice(0, 500).map((id) => db.accounts[id]).filter((a) => a && canDelete(a) && !a.del); if (!list.length) throw new Bad('지울 수 있는 밴 확정 계정이 없어요');
    for (const a of list) { a.del = iso(now); delete a.del_at; delete a.del_n; delete a.del_err; }
    ev('ban', '밴 확정 ' + list.length + '개를 Violet에서 지워 달라고 했어요 (형): ' + list.slice(0, 20).map((a) => a.tag || a.id).join(', '), now); return { ok: true, n: list.length };
  },
  // 겹쳐서 들어온 T 계정 · 보관한 계정(old를 줄 때만) 지우기: 고른 것 가운데 하나라도 지우면 안 되는 계정이 있으면 아무것도 안 해요. on: false면 멈춰요
  'accounts/drop': (b, now) => {
    if (b.on === false) { dropStop('형이', now); return { ok: true }; }
    const l = arr(b.ids).slice(0, 1000).map((id) => db.accounts[id]); if (!l.length || l.some((a) => !a || !canDrop(a) || (!a.t && b.old !== true))) throw new Bad('지울 수 없는 계정이 섞여 있어요: ' + l.filter((a) => a && (!canDrop(a) || !a.t)).slice(0, 5).map(label).join(', '));
    const list = l.filter((a) => !a.del); for (const a of list) { if (a.state === 'done') { a.state = 'new'; delete a.done_at; } delete a.stop; a.kept = true; a.dup = true; a.del = iso(now); delete a.del_at; delete a.del_n; delete a.del_err; delete a.name_at; }
    db.drop = { n: ((db.drop && db.drop.n) || 0) + list.length, done: (db.drop && db.drop.done) || 0 }; save(); ev('ban', '고른 계정 ' + list.length + '개를 Violet에서 지워 달라고 했어요 (형)', now); return { ok: true, n: list.length };
  },
  // 보관: 형이 꺼낼 때까지 자리에 안 넣어요 (레벨 · 72시간 기록은 그대로). grown이면 게임에 한 번이라도 들어가 본 계정 모두. 자리에 있던 것은 내려서 꺼요
  'accounts/keep': (b, now) => {
    const on = b.on !== false, can = (a) => ['new', 'run', 'rest'].includes(a.state) && !a.gone && !a.dup && isKept(a) !== on;
    const list = (b.grown ? all().filter((a) => Object.keys(a.chars || {}).length) : arr(b.ids).slice(0, 1000).map((id) => db.accounts[id]).filter(Boolean)).filter(can); if (!list.length) throw new Bad(on ? '보관할 계정이 없어요' : '꺼낼 계정이 없어요');
    for (const a of list) { if (on) { if (a.state === 'run') unseat(a, 'new', now); a.kept = true; } else delete a.kept; }
    save(); ev('seat', '계정 ' + list.length + '개를 ' + (on ? '보관했어요. 꺼낼 때까지 안 켜요 (형)' : '보관에서 꺼내서 대기에 넣었어요 (형)'), now); return { ok: true, n: list.length };
  },
  // 계정 확인 시작 · 이어서 (on: false면 멈춤). max: 이만큼만 먼저 해 봐요. 타워가 그 계정들을 자리에 앉히지 않게 자동 켜기도 멈춰요
  'check/run': (b, now) => {
    const k = db.check;
    if (b.on === false) { if (k && k.on) { k.on = false; k.why = '형이 멈춤'; save(); ev('launch', '계정 확인을 멈췄어요 (형)', now); } return { ok: true }; }
    if (k && k.on) throw new Bad('이미 확인하는 중이에요');
    const p = pcOf(int(b.pc, 1, 9999, null)); if (!p) throw new Bad('그 PC가 없어요');
    if (!crew(p.no, now).length) throw new Bad('PC ' + p.no + '에서 게임 하나를 먼저 켜 주세요. 그 게임이 나머지를 켜요');
    if (!all().some(fresh)) throw new Bad('확인할 새 계정이 없어요. Violet에 계정을 먼저 넣어 주세요');
    const taken = new Set(all().filter((a) => a.proxy_id && (a.state === 'run' || a.running || a.stop)).map((a) => a.proxy_id)), px = ((snap && snap.proxies) || []).filter((x) => !x.managed && !db.holds[pxKey(x)] && !taken.has(x.id)).sort((x, y) => (db.last[pxKey(x)] || 0) - (db.last[pxKey(y)] || 0) || x.id - y.id).slice(0, int(b.px, 1, CHECK.sessions - 1, CHECK.sessions - 1)).map((x) => x.id);
    if (!px.length) throw new Bad('쉬는 프록시가 없어요');
    db.check = { on: true, at: iso(now), pc: p.no, px, max: int(b.max, 1, 10000, null), taken: 0, streak: 0, fin: [] }; if (!db.paused) db.paused = iso(now);
    save(); ev('launch', '계정 확인 시작 (PC ' + p.no + ', 프록시 ' + px.length + '개)', now); return { ok: true, px: px.length };
  },
  // 안 됨으로 나온 계정을 처음부터 다시 확인할 수 있게 되돌려요
  'check/redo': (b, now) => { const l = all().filter((a) => a.check && !a.check.s && a.check.ok === false); for (const a of l) delete a.check; save(); ev('launch', '안 됨 ' + l.length + '개를 다시 확인해요 (형)', now); return { ok: true, n: l.length }; },
  // 묶어서 켜기: 형이 고른 계정을 쉬는 중이어도 맨 먼저 자리에 넣어요. 자리가 모자라면 나는 대로. 켠 뒤에는 형이 닫을 때까지 22레벨이 넘어도 안 닫아요. 이미 자리에 있는 것은 그대로 두고 안 닫게만 해요. on: false면 켜기 전 상태로 돌려서 꺼요 (키우던 것 · 새 계정은 안 끄고 보통 규칙으로 돌아가요)
  'accounts/call': (b, now) => {
    const on = b.on !== false, list = arr(b.ids).slice(0, 500).map((id) => db.accounts[id]).filter((a) => a && !a.gone && (on ? !a.call && !isKept(a) && (a.state === 'run' || (!a.running && ['new', 'rest', 'done'].includes(a.state))) : a.call));
    if (!list.length) throw new Bad(on ? '켤 수 있는 계정이 없어요 (이미 켜져 있거나 보관 · 밴 계정이에요)' : '닫을 계정이 없어요');
    for (const a of list) {
      const from = on ? a.state : a.call.from;
      if (on) { if (from !== 'run') { unseat(a, 'new', now); delete a.done_at; } a.call = { at: iso(now), from }; } else if (from === 'new' || from === 'run') delete a.call; else unseat(a, from, now);
    }
    save(); ev('seat', '계정 ' + list.length + '개를 ' + (on ? '묶어서 켜요 (형)' : '닫아요 (형이 묶어서 켠 것)') + ': ' + list.slice(0, 20).map((a) => a.tag || a.id).join(', ') + (list.length > 20 ? ' …' : ''), now); return { ok: true, n: list.length };
  },
  // 켜져 있는 게임이 몇 번 PC에 있는지 형이 알려 줘요 (PC의 첫 게임을 아무 계정으로나 켰을 때 · 다른 PC에서 켰을 때)
  'accounts/pc': (b, now) => {
    const a = need(b.id), p = pcOf(int(b.pc, 1, 9999, null)); if (!p) throw new Bad('그 PC가 없어요');
    if (!a.running) throw new Bad('켜져 있는 게임만 PC를 정할 수 있어요');
    const nap = !a.more && db.paused && (a.state === 'rest' || a.state === 'done') ? a.state : null;   // 자동 켜기를 멈춘 동안에는 쉬는 계정 · 완료한 계정도 형이 켜서 쓸 수 있어요 (계정 확인에서 나머지를 켜 줄 게임). 「닫기」를 누르면 전 상태로 돌아가요
    if (a.state !== 'new' && a.state !== 'run' && !nap && !a.more) throw new Bad('완료 · 밴 의심 · 쉬는 계정이에요. 먼저 되돌려 주세요');
    if (a.pc === p.no) return { ok: true };
    if (!p.seats) p.seats = 1;   // 꺼 둔 PC(자리 0)에서 켰으면 그 게임 하나의 자리만
    if (a.kept) throw new Bad('보관한 계정이에요. 먼저 계정 탭에서 꺼내 주세요');
    if (seated(p.no).length >= p.seats) {
      const out = seated(p.no).filter((x) => !x.running && !(x.launch && x.launch.at && now - x.launch.at < RULE.launchGap)).sort((x, y) => y.order - x.order)[0];
      if (!out) throw new Bad('PC ' + p.no + '에 빈 자리가 없어요');
      unseat(out, 'new', now); ev('seat', label(out) + ' 대기로 (PC ' + p.no + ' 자리를 켜진 게임에 줌)', now);
    }
    if (nap) { unseat(a, 'new', now); delete a.done_at; a.call = { at: iso(now), from: nap }; }
    a.state = 'run'; a.pc = p.no; a.started_at = a.started_at || iso(now); a.launch = { n: 0, at: now };
    for (const k of ['stop', 'stop_at', 'stop_since', 'stray', 'assign', 'wait']) delete a[k];
    giveTag(a, p); ev('seat', label(a) + ' 는 PC ' + p.no + '에 켜져 있어요 (형이 정함)', now); save(); return { ok: true };
  },
  // 에이전트가 30초마다 물어봐요. done: 맡은 일의 결과 { key, state, why }, on: 자동 켜기를 켜 뒀는지
  'agent': (b, now) => {
    if (agent && agent.v !== str(b.v, 12) && !b.marks) { web.want = true; web.lease = 0; }   // 에이전트를 새로 설치함: 정지 확인을 바로 해 봐요
    agent = { since: agent && now - agent.at < (web.lease && b.marks ? 10 : 2) * MIN ? agent.since : now, at: now,   // 정지 확인(3분쯤)을 하고 온 것은 끊긴 것이 아니에요
      v: str(b.v, 12), on: !!b.on, note: null };
    agent.look = !!b.look; if (b.marks && typeof b.marks === 'object') webMarks(b.marks, now);
    if (b.done && typeof b.done === 'object') agentDone(b.done, now);
    const j = agent.on ? agentJob(now) : { note: '자동 켜기가 꺼져 있어요' }; agent.note = j.note;
    const look = agent.look && !j.todo && !b.marks && lookDue(now) ? lookJob(now) : { look: false };
    return { ok: true, v: AGENT_V, note: j.note, todo: j.todo || null, ...look, pcs: db.pcs.slice().sort((x, y) => x.no - y.no).map((p) => ({ no: p.no, live: crew(p.no, now).length > 0, sample: sampleOf(p) })) };
  },
  'hats/mode': (b, now) => { if (!HI.modes.includes(b.mode)) throw new Bad('mode는 log · greet · leave'); db.hat_mode = b.mode; ev('hat', '모자 쓴 사람이 오면: ' + { log: '적기만', greet: '인사하기', leave: '인사하고 채널 옮기기' }[b.mode] + ' (형)', now); save(); return { ok: true }; },
  // 시험: 게임 하나가 옆 사람을 보고 표정 · 덕킹만 해 봐요 (말은 안 하고 채널도 안 옮겨요). 옆에 사람이 있는 게임을 먼저 골라요
  'hats/try': (b, now) => {
    const can = [...eyes].filter(([id, e]) => e.can && now - e.at < 30000 && db.accounts[id] && db.accounts[id].in_game && (b.id == null || id === b.id)).sort((x, y) => !!y[1].ppl - !!x[1].ppl); if (!can.length) throw new Bad('타워 루아 0.15.0으로 게임 중인 계정이 없어요');
    const [id] = can[0], a = db.accounts[id], key = 'hat|test|' + id + '|' + now; for (const [k, t] of todo) if (t.test) todo.delete(k); todo.set(id, { key, test: true, at: now, tag: a.tag || '#' + id, go: { key, test: true, ducks: 2, faces: 1 } }); return { ok: true, tag: a.tag };
  },
  // 다시 해 보기: 에이전트가 쉬고 있던 PC를 지금 바로 다시 해 봐요
  'agent/retry': (b, now) => { for (const p of db.pcs) delete p.astray; for (const h of hands.values()) if (h.state !== 'lease') { h.at = 0; h.n = 0; h.round = []; h.quick = false; } if (agent) agent.since = Math.min(agent.since, now - 3 * MIN); ev('launch', '에이전트: 지금 바로 다시 해 봐요 (형)', now); return { ok: true }; },
  // 한 컴퓨터에 섞여 있는 게임 정리: 그 PC 자리의 게임 중 남의 PC와 같은 컴퓨터에 떠 있는 것을 자리에서 내리고 꺼요 (다시 차례가 오면 제 컴퓨터에서 켜져요)
  'machines/fix': (b, now) => {
    const pc = int(b.pc, 1, 9999, null); if (!pc || !pcOf(pc)) throw new Bad('그 PC가 없어요'); let n = 0;
    for (const g of mixed(now)) { if (!g.pcs.some(([x]) => x === pc) || !g.pcs.some(([x]) => x !== pc && !apart(x, pc))) continue; for (const id of g.ids) { const a = db.accounts[id]; if (pcFor(a) !== pc) continue; unseat(a, 'new', now); a.stray = true; mach.delete(id); n++; } }
    if (!n) throw new Bad('PC ' + pc + ' 자리 게임 중 다른 PC 컴퓨터에 떠 있는 것이 없어요'); ev('launch', 'PC ' + pc + ' 자리 게임 ' + n + '개가 다른 PC 컴퓨터에 떠 있어서 꺼요 (형)', now); save(); return { ok: true, n };
  },
  // 스스로 막기 켜기 · 끄기
  'machines/auto': (b, now) => { db.mach_auto = b.on !== false; ev('tower', '한 컴퓨터에 게임이 몰리면 스스로 막기: ' + (db.mach_auto ? '켬' : '끔 (알리기만)') + ' (형)', now); save(); return { ok: true }; },
  // 서로 다른 컴퓨터인데 같은 컴퓨터로 보일 때 (두 컴퓨터가 거의 같은 순간에 켜졌으면 그럴 수 있어요): 그 두 PC는 따로 봐요. on: false면 되돌려요
  'machines/apart': (b, now) => {
    const [x, y] = arr(b.pcs).map((v) => int(v, 1, 9999, null)); if (!x || !y || x === y) throw new Bad('PC 번호 두 개가 필요해요'); db.apart = db.apart || {};
    if (b.on === false) delete db.apart[apartKey(x, y)]; else db.apart[apartKey(x, y)] = iso(now); for (const no of [x, y]) { const p = pcOf(no); if (p) delete p.astray; }
    ev('tower', 'PC ' + x + '와 PC ' + y + (b.on === false ? '를 다시 같은 컴퓨터인지 봐요 (형)' : '는 서로 다른 컴퓨터라고 표시했어요 (형)'), now); save(); return { ok: true };
  },
  'agent/look': (b, now) => { if (!agent || now - agent.at > 2 * MIN || !agent.look) throw new Bad('에이전트 1.1.0이 켜져 있어야 해요'); web.want = true; web.lease = 0; return { ok: true }; },
  'agent/ban': (b, now) => { const l = arr(web.many).map(([id, why]) => [db.accounts[id], why]).filter(([a]) => a && !a.gone && !a.in_game && a.state !== 'ban'); for (const [a, why] of l) banSeen(a, why, now); web.many = []; save(); return { ok: true, n: l.length }; },   // 20개 넘게 한꺼번에 정지로 나온 것을 형이 확정
  'proxies/hold': (b, now) => { const key = str(b.key, 100); if (!/^[^:\s]+:\d+$/.test(key)) throw new Bad('프록시는 주소:포트'); hold(key, '형이 격리', null, now); ev('ban', '프록시 ' + key + ' 격리 (형)', now); return { ok: true }; },
  'proxies/release': (b, now) => { const key = str(b.key, 100); if (!db.holds[key]) throw new Bad('격리된 프록시가 아니에요'); delete db.holds[key]; ev('seat', '프록시 ' + key + ' 격리 풂 (형)', now); return { ok: true }; },
};

/* ---------- HTTP ---------- */
const SECURITY = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
function send(res, status, body, type) { const buf = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)); res.writeHead(status, { ...SECURITY, 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(buf); }
function same(got, want) { if (!want) return false; const a = Buffer.from(String(got)), b = Buffer.from(want); return a.length === b.length && crypto.timingSafeEqual(a, b); }
const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
const authorized = (req) => OPEN_ACCESS || same(bearer(req), API_TOKEN);
const luaAuthorized = (req) => same(bearer(req), LUA_TOKEN) || same(bearer(req), API_TOKEN);   // 루아는 OPEN_ACCESS여도 늘 토큰
function readText(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 5e6) { reject(new Bad('요청이 너무 커요', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJson(req) { const t = await readText(req); try { return t ? JSON.parse(t) : {}; } catch { throw new Bad('JSON이 아니에요'); } }
// 타워 루아 받기: 서버 주소 · 루아 토큰을 채워 줘요 (모든 PC가 같은 파일) (로그인한 사람만)
function towerLua(origin) {
  let s = fs.readFileSync(path.join(__dirname, 'lua', 'vcw_tower.lua'), 'utf8'), n = 0;
  const put = (re, v) => { s = s.replace(re, (m, a, b) => { n++; return a + v + b; }); };
  put(/^(local SERVER\s*=\s*")[^"]*(")/m, origin); put(/^(local TOKEN\s*=\s*")[^"]*(")/m, LUA_TOKEN.replace(/[\\"\r\n]/g, ''));
  if (n !== 2) throw new Error('vcw_tower.lua의 CONFIG 칸을 못 찾았어요');
  return s.replace(/\r?\n/g, '\r\n');
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost'), now = Date.now();
  if (url.pathname === '/health') return send(res, 200, { ok: true });
  if (url.pathname === '/api/lua/tower') {
    if (!luaAuthorized(req)) return send(res, 401, { error: '루아 토큰이 맞지 않아요' });
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
    return send(res, 200, tick(await readJson(req), now));
  }
  if (url.pathname === '/api/tile') {   // MapleTile이 5초마다 물어보는 곳
    if (!TILE_KEY || !same(bearer(req), TILE_KEY)) return send(res, 401, 'key', 'text/plain');
    if (req.method !== 'POST') return send(res, 405, 'method', 'text/plain');
    return send(res, 200, tilePoll(await readText(req), now), 'text/plain');
  }
  if (url.pathname.startsWith('/api/log/')) {   // 로그 받기: 주소의 열쇠가 맞으면 무엇이든 받아요 (디스코드 웹훅처럼 204)
    if (!LOG_KEY || !same(url.pathname.split('/')[3] || '', LOG_KEY)) return send(res, 401, { error: '주소가 맞지 않아요' });
    if (req.method !== 'POST') return send(res, 200, { ok: true, note: '여기로 POST하면 VCW가 로그를 받아요' });
    logIn(await readText(req), now); res.writeHead(204, SECURITY); return res.end();
  }
  if (url.pathname === '/api/logs/clear' && req.method === 'POST') { if (!authorized(req)) return send(res, 401, { error: '로그인이 필요해요' }); db.logs = []; save(); return send(res, 200, { ok: true }); }
  if (url.pathname.startsWith('/api/')) {
    if (!authorized(req)) return send(res, 401, { error: '로그인이 필요해요' });
    const what = url.pathname.slice(5);
    if (what === 'all' && req.method === 'GET') return send(res, 200, view(now));
    if (what === 'bags' && req.method === 'GET') return send(res, 200, { now, bags: Object.fromEntries(bags) });   // 가방 통째 (확인용)
    const mine = () => (process.env.PUBLIC_URL || ((req.headers['x-forwarded-proto'] || 'http').split(',')[0] + '://' + req.headers.host)).replace(/["\\\s]/g, '');
    if (what === 'agent.zip' && req.method === 'GET') { res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="vcw-agent.zip"', 'Cache-Control': 'no-store' }); return res.end(agentZip(mine())); }
    if (what === 'mapletile.zip' && req.method === 'GET') { res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="MapleTile.zip"', 'Cache-Control': 'no-store' }); return res.end(tileZip(mine())); }
    if (what === 'tower' && req.method === 'GET') {
      if (!LUA_TOKEN) return send(res, 503, { error: '서버에 루아 토큰(LUA_TOKEN)이 없어요' });
      res.writeHead(200, { ...SECURITY, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="vcw_tower.lua"', 'Cache-Control': 'no-store' });
      return res.end(towerLua(mine()));
    }
    const fn = ACTIONS[what]; if (!fn) return send(res, 404, { error: 'unknown api' });
    if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
    return send(res, 200, fn(await readJson(req), now));
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
  const file = path.join(PUBLIC_DIR, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'not found', 'text/plain');
  res.writeHead(200, { ...SECURITY, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(path.basename(file) === 'index.html' ? fs.readFileSync(file, 'utf8').replace('src="/app.js"', 'src="/app.js?v=' + UI_V + '"') : fs.readFileSync(file));
}

function lostCheck(now = Date.now()) { for (const p of db.pcs) if (p.tower_at && !p.tower_lost && now - ms(p.tower_at) > 2 * MIN) { p.tower_lost = true; ev('tower', 'PC ' + p.no + ' 연락 끊김 (켜진 게임이 없어요)', now); } }

load();
if (require.main === module) {
  setInterval(flush, 2000); setInterval(lostCheck, 30000); setInterval(priceCheck, 10 * MIN); setTimeout(priceCheck, 5000);
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { flush(); } finally { process.exit(0); } });
  http.createServer((req, res) => { handle(req, res).catch((e) => { if (!(e instanceof Bad)) console.error(e && e.stack || e); if (!res.headersSent) send(res, e instanceof Bad ? e.status : 500, { error: e instanceof Bad ? e.message : '서버 오류' }); else res.end(); }); })
    .listen(Number(process.env.PORT) || 3000, () => console.log('VCW listening on ' + (Number(process.env.PORT) || 3000) + (OPEN_ACCESS ? ' (OPEN_ACCESS)' : '')));
}
module.exports = { load, tick, view, ACTIONS, RULE, HAT, flush, lostCheck, readPrices, priceCheck, logIn, huntInit, statView, session, reset: () => { mach.clear(); told.clear(); db = { pcs: [], accounts: {}, holds: {}, last: {}, events: [], logs: [], hunt: { since: 0, m: {} } }; snap = null; boot = 0; agents.clear(); asked = 0; oldTower = null; probe = null; bags.clear(); jobs = []; agent = null; web = {}; hands.clear(); tiles.clear(); eyes.clear(); met.clear(); todo.clear(); }, tilePoll, tileZip };
