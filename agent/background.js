// VCW 에이전트: 30초마다 VCW에 물어보고, 게임이 하나도 없는 PC가 있으면 Violet 웹에서 그 PC를 고르고 계정의 「실행」을 눌러요.
// VCW가 봐 달라고 하면 계정 목록을 끝까지 내려 보며 「영구 정지」라고 적힌 계정도 읽어요 (읽기만 해요)
// 화면을 읽고 누르는 일은 content.js가 하고, 순서와 기다리기는 여기서 해요 (안 보이는 탭은 타이머가 느려져서)
const VCW = 'https://vcw.example', VIOLET = 'https://game.violet.cx/';
const V = chrome.runtime.getManifest().version, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = (k) => chrome.storage.local.get(k), say = (text, more) => chrome.storage.local.set({ status: { text, at: Date.now() }, ...more });

async function ask(body) {
  const r = await fetch(VCW + '/api/agent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ v: V, ...body }) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('VCW 답 ' + r.status + (j.error ? ' · ' + j.error : '')); return j;
}

/* ---------- 에이전트가 쓰는 탭 ---------- */
class Stop extends Error {}
async function myTab(url, quiet) {   // quiet: 보기만 할 때는 형이 쓰는 창에 안 보이는 탭을 잠깐 열어요 (끝나면 닫아요)
  const { tab } = await chrome.storage.session.get('tab');
  let t = tab ? await chrome.tabs.get(tab).catch(() => null) : null;
  if (!t && quiet) { const q = await chrome.tabs.create({ url, active: false }).catch(() => null); if (q) { quiet.id = q.id; return q.id; } }
  if (!t) { t = (await chrome.windows.create({ url, focused: false, width: 1280, height: 900 })).tabs[0]; await chrome.storage.session.set({ tab: t.id }); }
  else if (t.url !== url) await chrome.tabs.update(t.id, { url });
  return t.id;
}
const tell = (tab, m) => chrome.tabs.sendMessage(tab, m).catch(() => null);   // 화면이 아직 안 떴으면 null
async function until(tab, m, ok, ms) { let r = null; for (const end = Date.now() + ms; ;) { r = await tell(tab, m); if (r && ok(r)) return r; if (Date.now() > end) return r; await sleep(300); } }

// 가르쳐 준 방법. 안 가르친 PC는 다른 PC의 방법에서 번호만 바꿔 봐요 (고른 뒤 화면에 그 번호가 보여서 확인할 수 있을 때만)
const swapNo = (s, from, to) => { const re = new RegExp('(^|\\D)0*' + from + '(?!\\d)', 'g'); return re.test(s || '') ? s.replace(re, '$1' + to) : null; };
function wayFor(pcs, no) {
  if (pcs[no]) return pcs[no];
  for (const [m, w] of Object.entries(pcs)) {
    const last = w.steps.at(-1); if (!last) continue;
    const text = swapNo(last.text, m, no), shown = swapNo(w.shown, m, no); if (text && shown) return { ...w, shown, steps: [...w.steps.slice(0, -1), { ...last, text, path: null }] };
  }
  return null;
}
async function pickPc(no, quiet) {
  const { pcs = {} } = await store('pcs'), way = wayFor(pcs, no); if (!way) throw new Stop('PC ' + no + '를 고르는 방법을 아직 안 배웠어요');
  const tab = await myTab(way.url, quiet), at = await until(tab, { op: 'where' }, (r) => r.url === way.url && r.ready, 20000);
  if (!at) throw new Stop('Violet 화면이 안 열려요'); if (at.url !== way.url) throw new Stop('Violet 화면이 달라요. 로그인이 풀렸는지 봐 주세요');
  for (const [i, step] of way.steps.entries()) {
    const r = await until(tab, { op: 'step', step, last: i === way.steps.length - 1 }, (x) => x.ok, 8000); if (!r || !r.ok) throw new Stop('PC ' + no + ' 고르기에서 「' + (step.text || i + 1 + '번째') + '」를 못 찾았어요'); await sleep(400);
  }
  if (way.steps.length) { const r = await until(tab, { op: 'shown', step: way.steps[0] }, (x) => x.text === way.shown, 5000); if (!r || r.text !== way.shown) throw new Stop('PC ' + no + '가 골라졌는지 확인이 안 돼서 멈췄어요'); }
  return tab;
}
// 카드 찾기: 이미 보이면 그것, 아니면 Violet의 찾기 칸에 이름을 넣고, 찾기가 안 되면 목록을 끝까지 내려 봐요
async function findCard(tab, name) {
  const has = (r) => r.found, look = (ms) => until(tab, { op: 'card', name }, has, ms); let r = await until(tab, { op: 'card', name }, (x) => x.found || x.names || x.search, 8000); if (r && r.found) return r;
  if ((await tell(tab, { op: 'search', text: name }) || {}).ok) { r = await look(5000); if (r && r.found) return r; await tell(tab, { op: 'search', text: '' }); await sleep(500); }
  for (let i = 0; i < 300; i++) { const s = await tell(tab, { op: 'scroll', first: !i }); await sleep(120); r = await tell(tab, { op: 'card', name }); if (r && r.found) return r; if (!s || s.end) break; }
  throw new Stop((r && r.why) || name + ' 카드를 화면에서 못 찾았어요');
}

// 일 하나. press가 아니면 찾기만 해요 (시험)
async function work({ pc, name, proxy }, press) {
  try {
    const tab = await pickPc(pc), c = await findCard(tab, name);
    if (!press) { await tell(tab, { op: 'mark', name }); return { state: 'found', why: name + ' 찾았어요 · ' + (c.launch ? '「실행」이 보여요' : '이미 켜져 있어요') + ' · ' + (c.proxies.length ? '프록시 ' + c.proxies.join(', ') : '카드에 프록시가 안 보여요 (이러면 안 눌러요)') }; }
    if (!c.launch) return { state: 'already', why: name + '는 Violet에서 이미 켜져 있는데 타워 루아가 연락하지 않아요' };
    const r = await tell(tab, { op: 'press', name, proxy }); if (!r || !r.ok) throw new Stop((r && r.why) || '「실행」을 못 눌렀어요');
    await sleep(1500); const d = await tell(tab, { op: 'dialog' }); if (d && d.text) throw new Stop('누른 뒤 창이 떴어요: ' + d.text);
    return { state: 'ok' };
  } catch (e) { return { state: 'fail', why: e instanceof Stop ? e.message : '에이전트 오류: ' + e.message }; }
}

// 정지된 계정 보기: 계정 목록은 어느 PC에서나 같아서, 배운 PC 하나만 골라 끝까지 내려 봐요.
// 안 보이는 화면에서는 목록이 안 그려져요 (2027-01-02 형 컴퓨터: 「프로필 360개」만 나오고 카드가 0개). 그때는 VCW가 알려 준 이름(names)을 찾기 칸에 넣어서 읽어요. part: 그 이름들만 봐요
const keyOf = (n) => (n.match(/\d+-\d{3}/) || n.match(/T-\d+/) || [n])[0];
async function read(no, quiet, names, part) {
  const tab = await pickPc(no, quiet), all = new Map(); let total = null, eye = '';
  const take = (r) => { if (!r) return 0; total = r.total || total; eye = (r.eye || eye) + (r.eye && !r.search ? ', 찾기 칸 없음' : ''); for (const [k, v] of r.list) all.set(k, v || all.get(k) || ''); return r.list.length; };
  await until(tab, { op: 'marks' }, (r) => r.list.length || r.total, 12000); if (!quiet || !quiet.id) { await tell(tab, { op: 'search', text: '' }); await sleep(400); }
  if (!part && take(await until(tab, { op: 'marks' }, (r) => r.list.length, 4000))) for (const gap of [150, 500]) {
    for (let i = 0; i < 400; i++) { const s = await tell(tab, { op: 'scroll', first: !i }); await sleep(gap); take(await tell(tab, { op: 'marks' })); if (!s || s.end || (total && all.size >= total)) break; }
    if (!total || all.size >= total) break;
  }
  let asked = 0, dry = 0; await tell(tab, { op: 'scroll', first: true });
  for (const cut of part ? [0] : [1, 0]) {   // 끝자리를 뺀 글자로 열 개씩 먼저 찾고, 그래도 안 나온 것만 하나씩
    const key = (n) => (cut ? keyOf(n).slice(0, -1) : keyOf(n)), left = names.filter((n) => !all.has(n) && (!total || all.size < total));
    for (const k of [...new Set(left.map(key))].slice(0, cut ? 150 : 12)) {
      if (!left.some((n) => key(n) === k && !all.has(n))) continue; if (!all.size && dry >= 3) break;
      if (!(await tell(tab, { op: 'search', text: k }) || {}).ok) break; asked++;
      dry = take(await until(tab, { op: 'marks' }, (r) => r.list.length && r.list.every(([n]) => n.includes(k)), 3500)) ? 0 : dry + 1;
    }
  }
  if (asked) await tell(tab, { op: 'search', text: '' });
  return { seen: [...all.keys()], bans: [...all].filter(([, v]) => v), total, eye: eye + (asked ? ', 찾기 ' + asked + '번' : '') };
}
// 가려진 창에서는 크롬이 화면을 안 그려요. 다른 방법으로 못 읽었을 때만 에이전트 창을 잠깐 앞으로 꺼냈다가, 보던 크롬 창을 도로 앞에 둬요
async function front(job) {
  const { tab } = await chrome.storage.session.get('tab'), t = tab && await chrome.tabs.get(tab).catch(() => null); if (!t) return;
  const was = await chrome.windows.getLastFocused().catch(() => null); await chrome.tabs.update(t.id, { active: true }); await chrome.windows.update(t.windowId, { focused: true }); await sleep(1000);
  try { await job(); } finally { if (was && was.focused && was.id !== t.windowId) await chrome.windows.update(was.id, { focused: true }).catch(() => {}); }
}
async function look(names = [], part = false) {
  const { pcs = {}, loud } = await store(['pcs', 'loud']), nos = Object.keys(pcs).map(Number).sort((a, b) => pcs[a].steps.length - pcs[b].steps.length || a - b); let m = null, why = null;
  if (!nos.length) why = 'PC 고르는 방법을 하나는 가르쳐 줘야 Violet 목록을 볼 수 있어요';
  for (const q of why ? [] : loud ? [null] : [{}, null]) {   // 안 보이는 탭에서 못 읽으면 따로 창을 열어서 봐요
    try { m = await read(nos[0], q, names, part); why = m.seen.length ? null : 'Violet 계정 목록이 안 보여요' + (m.total ? ' (' + m.total + '개가 있다고 나와요 · ' + m.eye + '). 찾기나 필터가 켜져 있는지 봐 주세요' : '. 로그인이 풀렸는지 봐 주세요'); if (!why && !q && !loud) await chrome.storage.local.set({ loud: true }); }
    catch (e) { why = e instanceof Stop ? e.message : '에이전트 오류: ' + e.message; } finally { if (q && q.id) await chrome.tabs.remove(q.id).catch(() => {}); }
    if (!why) break;
  }
  if (why && m && m.total) try { await front(async () => { m = await read(nos[0], null, names, part); }); if (m.seen.length) why = null; } catch (e) { /* 앞에서 읽은 이유를 그대로 알려 줘요 */ }
  if (!part || why) await chrome.storage.local.set({ looked: { at: Date.now(), why, n: m ? m.seen.length : 0, bans: m ? m.bans.length : 0 } });
  return why ? { why } : { ...m, part };
}

// 폴더의 파일이 새 버전으로 바뀌었으면 스스로 다시 켜요 (1.1.5부터: 크롬 확장 화면에서 새로 고침을 안 눌러도 돼요. 파일은 형 PC의 「에이전트 자동 업데이트」가 바꿔 줘요)
async function fresh() {
  const m = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
  if (m && m.version && m.version !== V) { chrome.runtime.reload(); return true; } return false;
}
let busy = false;
async function cycle() {
  if (busy) return; if (await fresh()) return; busy = true;
  try {
    const eye = async () => !(await store('nolook')).nolook;
    let on = !!(await store('on')).on, j = await ask({ on, look: await eye() });
    for (let i = 0; i < 20 && on && j.todo; i++) {
      const t = j.todo; await say('PC ' + t.pc + '에서 ' + t.name + ' 켜는 중', { list: j.pcs });
      const r = await work(t, true); on = !!(await store('on')).on; j = await ask({ on, look: await eye(), done: { key: t.key, ...r } });
      await say(r.state === 'ok' ? 'PC ' + t.pc + '에서 ' + t.name + ' 켰어요' : 'PC ' + t.pc + ' · ' + r.why);
      if (r.state !== 'ok') { await chrome.storage.local.set({ trouble: { pc: t.pc, why: r.why, at: Date.now() } }); } else await chrome.storage.local.remove('trouble');
    }
    if (j.look && await eye()) { await say('Violet에서 정지된 계정이 있는지 보는 중', { list: j.pcs }); const marks = await look(j.names || [], !!j.part); j = await ask({ on, look: true, marks }); }
    await say(j.note, { list: j.pcs, latest: j.v });
  } catch (e) { await say('VCW에 연결이 안 돼요: ' + e.message); } finally { busy = false; }
}
async function test(pc) {
  if (busy) return { why: '지금 다른 일을 하고 있어요. 잠시 뒤에 해 주세요' }; busy = true;
  try { const { list = [] } = await store('list'), p = list.find((x) => x.no === pc); if (!p || !p.sample) return { why: 'PC ' + pc + '에 찾아볼 계정이 없어요' }; return await work({ pc, name: p.sample }, false); } finally { busy = false; }
}
chrome.runtime.onMessage.addListener((m, _from, reply) => {
  if (m.cmd === 'now') { cycle().then(() => reply({ ok: true })); return true; }
  if (m.cmd === 'retry') { fetch(VCW + '/api/agent/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => null).then(() => cycle()).then(() => reply({ ok: true })); return true; }
  if (m.cmd === 'test') { test(m.pc).then(reply, (e) => reply({ why: e.message })); return true; }
});
chrome.alarms.onAlarm.addListener(cycle);
const start = async () => { await chrome.alarms.create('vcw', { periodInMinutes: 0.5 }); cycle(); };
// 새 버전으로 바뀌면 열려 있는 Violet 화면도 새로 읽어요 (예전 content.js가 남아 있으면 말을 못 알아들어요)
chrome.runtime.onInstalled.addListener(async (d) => { if (d.reason === 'update') for (const t of await chrome.tabs.query({ url: VIOLET + '*' }).catch(() => [])) await chrome.tabs.reload(t.id).catch(() => {}); start(); }); chrome.runtime.onStartup.addListener(start);
