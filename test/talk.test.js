// 덤브액션 (형 2026-12-26): 대사 은행 · 형 대사 · 배운 말 · 덤브 일지 · 지금 모드 · 빈도
const { test, after } = require('node:test'), assert = require('node:assert'), { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const Bk = require('../talk/bank.js'), Store = require('../talk/store.js');
const base = Bk.parse(fs.readFileSync(path.join(__dirname, '..', 'talk', 'lines.txt'), 'utf8')), V = Bk.verOf(base);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'vcwt-')), H = 3600e3, T0 = Date.parse('2026-12-26T05:00:00Z');
const srvs = []; after(() => srvs.forEach((s) => s.kill()));

test('대사 은행: 게임에서 칠 수 있는 글자만, 50자까지, 상황마다 넉넉히, 꺼내는 말은 자기 이야기로 알아들어요', () => {
  const all = [...Object.values(base.say), ...base.talk.flatMap((t) => [t.open, t.answer, t.close, t.more, t.later])].filter(Boolean).flat();
  for (const t of all) for (const s of Bk.expand(t)) assert.ok(/^[\x20-\x7e]{1,50}$/.test(s.replace(/\$\w+/g, 'xxxxx')) && !/[{}|]/.test(s), s);
  for (const [k, l] of Object.entries(base.say)) assert.ok(new Set(l.flatMap((t) => Bk.expand(t))).size >= 12, k + ' 가짓수');
  for (const t of base.talk) { assert.ok(t.hear.length && t.open.length && t.answer.length, t.id); for (const o of [...t.open, ...(t.later || [])]) for (const s of Bk.expand(o)) assert.strictEqual(Bk.topic(base, s), t.id, s); }
  assert.ok(Bk.count(base) > 8000);
});

test('판이 같으면 안 보내고, 은행이 같으면 덧붙인 말만, 은행이 다르면 은행까지. 예전 루아(tv 없음)에는 아무것도 안 붙여요', () => {
  const S = Store(tmp()), c = { name: 'P1', char: 'Aa' }; assert.deepStrictEqual(S.tick({}, c, T0), {});
  assert.deepStrictEqual(S.tick({ tv: V }, c, T0), { dumb: { rate: 'normal' } });
  let t = S.tick({ tv: 'old1/zz' }, c, T0).talk; assert.ok(t.v === V && t.base.say.gratz.length && t.base.talk.length === base.talk.length);
  S.act.add({ at: 'gratz', t: 'big  gz bro' }); S.act.add({ open: 'did u eat yet', answers: ['not yet lol', '', 'yep pizza'] });
  t = S.tick({ tv: V }, c, T0).talk; assert.ok(!t.base && t.v.startsWith(V + '/')); assert.deepStrictEqual(t.extra.say, { gratz: ['big gz bro'] });
  assert.deepStrictEqual(t.extra.talk[0].open, ['did u eat yet']); assert.deepStrictEqual(t.extra.talk[0].answer, ['not yet lol', 'yep pizza']); assert.strictEqual(S.tick({ tv: t.v }, c, T0).talk, undefined);
  S.act.drop({ id: S.view().mine[0].id }); S.act.drop({ id: S.view().mine[0].id }); t = S.tick({ tv: t.v }, c, T0).talk; assert.deepStrictEqual(t, { v: V, extra: { say: {}, talk: [] } }, '다 빼면 처음 판으로');
});

test('형 대사: 칠 수 없는 글자 · 채널 부탁 · 주소 · 너무 긴 말 · 같은 말은 안 돼요', () => {
  const S = Store(tmp()); S.act.add({ at: 'hi', t: 'yo yo' });
  for (const b of [{ at: 'hi', t: '안녕' }, { at: 'hi', t: '' }, { at: 'hi', t: 'cc plz' }, { at: 'hi', t: 'go www.x.y' }, { at: 'hi', t: 'a'.repeat(51) }, { at: 'hi', t: '{a|b}' }, { at: 'nope', t: 'hi' }, { at: 'hi', t: 'Yo yo!' }, { open: 'hi' }, { open: 'how r u', answers: ['ㅎㅎ'] }]) assert.throws(() => S.act.add(b), undefined, JSON.stringify(b));
  assert.strictEqual(S.view().mine.length, 1); assert.throws(() => S.act.drop({ id: 'x' }));
});

test('배운 말: 서로 다른 두 사람이 한 것만, 대답도 두 사람. 이름 · 부탁 · 사고팔기 · 욕은 버리고, 지우면 다시 안 배워요', () => {
  const S = Store(tmp(), { names: () => ['Kobayashii', 'Aa'] }), c = { name: 'P1' }, hear = (...l) => S.tick({ tv: V, heard: l }, c, T0), L = () => S.view(T0).learned.map((x) => x.t).sort();
  hear({ t: 'gz man', by: 1 }, { t: 'gz man', by: 1 }); assert.deepStrictEqual(L(), []); hear({ t: 'GZ  man!!', by: 2 }); assert.deepStrictEqual(L(), ['gz man'], '글자만 조금 다른 것은 같은 말');
  for (const t of ['hey kobayashii', 'cc plz', 's> steelies', 'nice bot', 'fuck this', 'visit abc.com', 'ㅎㅎ', '50 mesos', 'a', 'x'.repeat(41), { a: 1 }, null]) hear({ t, by: 1 }, { t, by: 2 }); assert.deepStrictEqual(L(), ['gz man']);
  hear({ t: 'wanna go sleepywood', by: 1 }, { t: 'sure why not', a: 'wanna go sleepywood', by: 2 }, { t: 'wanna go sleepywood', by: 3 }, { t: 'sure why not', a: 'wanna go sleepywood', by: 4 });
  let x = S.view(T0).learned.find((y) => y.t === 'wanna go sleepywood'); assert.deepStrictEqual(x.answers, ['sure why not']); assert.ok(!L().includes('sure why not'), '대답으로만 나온 말은 먼저 꺼내지 않아요');
  const t = S.tick({ tv: V }, c, T0 + 2 * H).talk; assert.ok(t.extra.say.gratz[0] === 'gz man' && t.extra.talk[0].answer[0] === 'sure why not');
  S.act.forget({ k: 'gz man' }); hear({ t: 'gz man', by: 5 }, { t: 'gz man', by: 6 }); assert.ok(!L().includes('gz man'));
  S.act.set({ learn: false }); hear({ t: 'lets do it again', by: 1 }, { t: 'lets do it again', by: 2 }); assert.ok(!S.view(T0).learned.some((y) => /again/.test(y.t))); assert.strictEqual(S.tick({ tv: V }, c, T0 + 2 * H).talk, undefined, '끄면 배운 말도 안 써요');
  // 내 캐릭터가 한 말은 안 배워요
  const Q = Store(tmp()); Q.tick({ tv: V, dumb: { run: 'r', mode: 'talk', notes: [{ n: 1, ago: 0, ko: '“so sleepy today”' }] } }, { name: 'P2' }, T0); Q.tick({ tv: V, heard: [{ t: 'so sleepy today', by: 1 }, { t: 'so sleepy today', by: 2 }] }, c, T0 + 1000); assert.strictEqual(Q.view(T0).learned.length, 0);
});

test('덤브 일지: 같은 것이 여러 번 와도 한 번만, 다시 켜도 이어지고, 남이 방금 한 말은 사냥모드가 아닐 때만 알려 줘요', async () => {
  const dir = tmp(), now = Date.now(), S = Store(dir, { flushMs: 10 }), a = { name: 'P1', char: 'Aa', map: 5 }, b = { name: 'P2', char: 'Bb', map: 6 }, card = (mode, ...notes) => ({ tv: V, dumb: { run: 'r1', mode, notes } });
  S.tick(card('talk', { n: 1, ago: 30, ko: '수다모드 시작' }, { n: 2, ago: 10, ko: '“hello there”', m: 77 }), a, now); S.tick(card('talk', { n: 1, ago: 45, ko: '수다모드 시작' }, { n: 2, ago: 25, ko: '“hello there”' }, { n: 3, ago: 1, ko: '표정 웃음' }), a, now + 15000);
  let v = S.view(now + 15000); assert.deepStrictEqual(v.diary.map((x) => x.ko), ['표정 웃음', '“hello there”', '수다모드 시작']); assert.deepStrictEqual(v.diary.map((x) => x.map), [5, 77, 5]); assert.ok(v.rank[0].n === 2 && v.rank[0].say === 1 && v.rank[0].face === 1);
  assert.deepStrictEqual(S.tick(card('show'), b, now + 16000).said, ['hello there']); assert.strictEqual(S.tick(card('hunt'), b, now + 16000).said, undefined); assert.deepStrictEqual(S.tick(card('talk'), a, now + 16000).said, []);
  S.close(); const R = Store(dir); assert.strictEqual(R.view(now).diary.length, 3); R.tick(card('talk', { n: 3, ago: 9, ko: '표정 웃음' }, { n: 4, ago: 1, ko: '기차놀이!' }), a, now + 20000); assert.strictEqual(R.view(now).diary.length, 4);
  R.tick({ tv: V, dumb: { run: 'r2', mode: 'talk', notes: [{ n: 1, ago: 0, ko: '마을: 앉아서 쉬기' }] } }, a, now + 30000); assert.strictEqual(R.view(now).diary.length, 5, '게임을 다시 켜면 번호가 처음부터'); assert.strictEqual(R.day(R.view(now).days[0]).length > 0, true); R.close();
});

test('지금 모드: 모두 · 고른 캐릭터, 정한 시간이 지나면 끝, 늦게 켜진 게임은 남은 시간만. 빈도는 늘 알려 줘요', () => {
  const S = Store(tmp()), at = (n, t) => S.tick({ tv: V }, { name: n }, t).dumb; S.act.go({ mode: 'show', min: 30 }, null, T0); assert.ok(at('P1', T0).go.mode === 'show' && at('P1', T0).go.min === 30 && at('P1', T0 + 20 * 60000).go.min === 10); assert.deepStrictEqual(at('P1', T0 + 31 * 60000), { rate: 'normal' });
  S.act.go({ mode: 'hunt', min: 500 }, ['P2'], T0 + 1000); assert.ok(at('P2', T0 + 2000).go.mode === 'hunt' && at('P2', T0 + 2000).go.min === 120 && at('P1', T0 + 2000).go.mode === 'show'); assert.throws(() => S.act.go({ mode: 'x' }, null)); S.act.stop(); assert.strictEqual(at('P2', T0 + 3000).go, undefined);
  S.act.set({ rate: 'low' }); assert.strictEqual(at('P1', T0).rate, 'low'); assert.throws(() => S.act.set({ rate: 'max' }));
});

test('서버: 보고의 답에 섞여 나가고, 덤브 자료가 이상해도 켜고 끄는 답은 그대로, 화면에 카드 · 일지가 나와요', async () => {
  const dir = tmp(), port = await new Promise((ok) => { const s = require('net').createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const start = async () => { const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, OPEN_ACCESS: '1', LUA_TOKEN: 'L', VCW_LOG_FLUSH_MS: '20' }, stdio: 'ignore' }); srvs.push(p); for (let i = 0; i < 100; i++) { try { await fetch(url + '/health'); return p; } catch { await new Promise((r) => setTimeout(r, 50)); } } };
  const url = 'http://127.0.0.1:' + port, get = async (p) => (await fetch(url + '/api/' + p)).json(), post = async (p, b, t) => { const r = await fetch(url + '/api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };
  let p = await start(); await post('cars/upsert', { rows: [{ line: 'car1:pw:x:y' }] }); p.kill('SIGTERM'); await new Promise((r) => p.on('exit', r));
  const f = path.join(dir, 'cars.json'), cs = JSON.parse(fs.readFileSync(f, 'utf8')); cs[0].violet_id = 1; fs.writeFileSync(f, JSON.stringify(cs)); p = await start();
  const say = async (b) => (await post('lua/worker', { profile_id: 1, v: '0.8.0', by: 'hyeong AIO', stage: 'field', level: 20, map: 1, char: 'Aa', live: { s: 'x' }, ...b }, 'L')).body, old = await say({});
  assert.ok(old.cmd && !('talk' in old) && !('dumb' in old) && !('said' in old), '예전 루아에는 그대로');
  for (const dumb of [null, 5, 'x', [], { notes: 'x' }, { notes: [null, 5, { n: 'x' }, { n: 1 }] }, { run: {}, mode: 7, pal: 3, notes: [{ n: 1, ko: { a: 1 } }] }]) { const r = await say({ tv: V, dumb, heard: [null, 5, 'x', { t: {} }] }); assert.ok(r.cmd === old.cmd && r.dumb.rate === 'normal', JSON.stringify(dumb)); }
  const card = { who: '수다쟁이', mode: 'talk', left: 9, day: '보통 날', lol: 'xd', key: 120, town: '헤네시스', pal: { n: 'Bb', m: 300 }, chat: 1, run: 'z', notes: [{ n: 1, ago: 2, ko: '“hi hi”' }] };
  await say({ tv: V, dumb: card }); const c = (await get('all')).cars[0]; assert.ok(c.live.dumb.who === '수다쟁이' && c.live.dumb.left === 9 && c.live.dumb.pal.n === 'Bb' && c.live.dumb.notes === undefined);
  assert.strictEqual((await post('talk/go', { mode: 'talk', min: 5, names: ['없는것'] })).status, 404); assert.strictEqual((await post('talk/go', { mode: 'talk', min: 5, names: [c.name] })).status, 200); assert.strictEqual((await say({ tv: V })).dumb.go.min, 5);
  assert.strictEqual((await post('talk/add', { at: 'hi', t: '안녕' })).status, 400); assert.strictEqual((await post('talk/add', { at: 'hi', t: 'yo yo' })).status, 200); const v = await get('talk'); assert.ok(v.diary[0].ko === '“hi hi”' && v.mine.length === 1 && v.lines > 8000 && (await get('talk/bank')).say.hi.length > 3); assert.strictEqual((await fetch(url + '/api/talk/zzz')).status, 404);
  await new Promise((r) => setTimeout(r, 120)); assert.ok((await get('talk/' + v.days.concat((await get('talk')).days)[0])).rows.length >= 1);
  p.kill('SIGTERM'); await new Promise((r) => p.on('exit', r)); await start(); assert.ok((await get('talk')).mine[0].t === 'yo yo' && (await get('talk')).diary[0].ko === '“hi hi”', '다시 켜도 남아요');
});
