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
  for (const t of base.talk) { assert.ok(t.hear.length && t.open.length && t.answer.length, t.id); for (const o of [...t.open, ...(t.later || [])]) for (const s of Bk.expand(o)) assert.strictEqual(Bk.topic(base, s), t.id, s); if (t.at) assert.ok(t.at.length === 2 && t.at.every((h) => h >= 0 && h <= 23), t.id); }
  const cs = base.say.catch; assert.ok(cs.length >= 200 && cs.every((x) => !/[{}$]/.test(x)) && new Set(cs.map(Bk.norm)).size === cs.length, '유행어는 저마다 하나씩');
  assert.strictEqual(Bk.hash('kobayashii', 21), (((() => { let h = 7; for (const c of 'kobayashii') h = (h * 31 + c.charCodeAt(0)) % 1000003; return h; })()) * 17 + 21 * 7919) % 1000003);
  assert.ok(Bk.count(base) > 8000);
});

test('판이 같으면 안 보내고, 은행이 같으면 덧붙인 말만, 은행이 다르면 은행까지. 예전 루아(tv 없음)에는 아무것도 안 붙여요', () => {
  const S = Store(tmp()), c = { name: 'P1', char: 'Aa' }; assert.deepStrictEqual(S.tick({}, c, T0), {});
  assert.deepStrictEqual(S.tick({ tv: V }, c, T0), { dumb: { rate: 'normal' } });
  let t = S.tick({ tv: 'old1/zz', tf: 2 }, c, T0).talk; assert.ok(t.v === V && t.base.say.gratz.length && t.base.talk.length === base.talk.length);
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

test('오늘의 %: 모두에게 정한 것은 상한이고 캐릭터마다 · 날마다 그 안에서 뽑아요. 고른 캐릭터는 그대로. 새 파일(tf 2)에만 보내요', () => {
  const cars = [...Array(300)].map((_, i) => 'P' + i), dir = tmp(), S = Store(dir, { cars: () => cars }), at = (n, t, mode) => S.tick({ tv: V, tf: 2, ...(mode ? { dumb: { run: 'r', mode, notes: [] } } : {}) }, { name: n, char: n }, t).dumb.mix, two = (m) => m && [m.talk, m.show, m.left]; assert.strictEqual(at('P1', T0), undefined);
  S.act.mix({ talk: 10, show: 10 }, null, T0); let all = cars.map((c) => at(c, T0)); assert.ok(all.every((m) => m.talk >= 0 && m.talk <= 10 && m.show >= 0 && m.show <= 10 && m.left === 600), '10을 안 넘고, 14시(한국)에 정하면 열 시간 남아요');
  const cnt = (k) => [...Array(11)].map((_, v) => all.filter((m) => m[k] === v).length), avg = (k) => all.reduce((s, m) => s + m[k], 0) / 300; assert.ok(cnt('talk').every((n) => n > 8) && cnt('show').every((n) => n > 8), '0부터 10까지 골고루 ' + cnt('talk')); assert.ok(Math.abs(avg('talk') - 5) < 0.7 && Math.abs(avg('show') - 5) < 0.7); assert.ok(new Set(all.map((m) => m.talk + '/' + m.show)).size > 80, '수다와 관종은 따로 뽑아요');
  assert.deepStrictEqual(at('P1', T0 + 5 * H).talk, all[1].talk, '그날은 안 바뀌어요'); assert.strictEqual(S.tick({ tv: V }, { name: 'P1' }, T0).dumb.mix, undefined, '예전 파일'); const g = S.view(T0).mix.got; assert.ok(cars.every((c, i) => g[c].talk === all[i].talk && g[c].show === all[i].show && g[c].cap), '화면에도 같은 값');
  S.act.mix({ talk: 30, show: 0, keep: true }, ['P2'], T0); assert.deepStrictEqual(two(at('P2', T0)), [30, 0, undefined], '고른 캐릭터는 그대로'); S.act.mix({ auto: true }, ['P3'], T0); assert.strictEqual(at('P3', T0), undefined);
  assert.strictEqual(at('P1', T0 + 11 * H), undefined, '밤 12시가 지나면 랜덤'); assert.deepStrictEqual(two(at('P2', T0 + 30 * H)), [30, 0, undefined], '계속');
  S.act.mix({ talk: 50, show: 50, keep: true }, null, T0); assert.ok(cars.filter((c) => at(c, T0).talk !== at(c, T0 + 24 * H).talk).length > 250 && at('P1', T0).id !== at('P1', T0 + 24 * H).id, '계속이면 날마다 다시 뽑아요'); assert.ok(cars.every((c) => { const m = at(c, T0); return m.talk + m.show <= 100; }));
  S.act.mix({ talk: 30, show: 5 }, null, T0); all = cars.map((c) => at(c, T0)); assert.ok(Math.max(...all.map((m) => m.talk)) === 30 && Math.max(...all.map((m) => m.show)) === 5, '수다와 관종은 저마다의 상한');
  S.act.mix({ talk: 0, show: 0 }, null, T0); assert.ok(cars.every((c) => { const m = at(c, T0); return m.talk === 0 && m.show === 0; }), '0%는 모두 0');
  for (const b of [{ talk: 70, show: 40 }, { talk: -1, show: 0 }, { talk: 'x', show: 1 }, { talk: 5 }, {}]) assert.throws(() => S.act.mix(b, null, T0), undefined, JSON.stringify(b));
  S.act.mix({ auto: true }, null, T0); assert.ok(!at('P1', T0) && !at('P2', T0));
  for (let i = 0; i <= 40; i++) at('P1', T0 + i * 15000, i <= 10 ? 'talk' : i <= 15 ? 'show' : 'hunt'); at('P1', T0 + 3 * H, 'talk'); assert.deepStrictEqual(S.view(T0 + 3 * H).share.P1, [375, 210, 75], '꺼져 있던 시간은 1분까지만'); assert.deepStrictEqual(S.view(T0 + 24 * H).share, {});
  S.act.mix({ talk: 40, show: 5, keep: true }, null, T0); const was = two(at('P9', T0)); S.close(); const R = Store(dir); assert.strictEqual(R.view(T0).mix.all.talk, 40); assert.deepStrictEqual(two(R.tick({ tv: V, tf: 2 }, { name: 'P9' }, T0).dumb.mix), was, '서버를 다시 켜도 같은 값'); assert.deepStrictEqual(R.view(T0 + 3 * H).share.P1, [375, 210, 75], '다시 켜도 이어져요'); R.close();
});

test('마을에서 놀 확률: 어떻게 정해도 20%를 안 넘고, 모두에게 정한 것은 상한, 고른 캐릭터는 그대로. 새 파일(tf 3)에만 보내요', () => {
  const cars = [...Array(300)].map((_, i) => 'P' + i), dir = tmp(), S = Store(dir, { cars: () => cars }), at = (n, t = T0, tf = 3) => S.tick({ tv: V, tf }, { name: n, char: n }, t).dumb.town; assert.strictEqual(at('P1'), undefined, '안 정했으면 게임이 알아서');
  for (const pct of [21, 100, -1, 'x', '', null, undefined, NaN, Infinity]) assert.throws(() => S.act.town({ pct }, null, T0), undefined, String(pct)); assert.strictEqual(S.view(T0).town.all, null); assert.strictEqual(S.view(T0).town.max, 20);
  S.act.town({ pct: 20 }, null, T0); const all = cars.map((c) => at(c)); assert.ok(all.every((n) => Number.isInteger(n) && n >= 0 && n <= 20) && new Set(all).size === 21, '0부터 20까지 골고루'); assert.ok(cars.every((c, i) => S.view(T0).town.got[c].pct === all[i])); assert.strictEqual(at('P1', T0, 2), undefined, '예전 파일');
  assert.strictEqual(at('P5', T0 + 5 * H), all[5], '그날은 안 바뀌어요'); assert.ok(cars.filter((c, i) => at(c, T0 + 24 * H) !== all[i]).length > 240, '날마다 다시 뽑아요');
  S.act.town({ pct: 15 }, ['P2'], T0); assert.strictEqual(at('P2'), 15); assert.strictEqual(at('P2', T0 + 72 * H), 15, '바꿀 때까지 그대로'); S.act.town({ auto: true }, ['P3'], T0); assert.strictEqual(at('P3'), undefined);
  S.act.town({ pct: 0 }, null, T0); assert.ok(cars.every((c) => at(c) === 0), '모두에게 적용하면 따로 정한 것도'); S.act.town({ pct: 12 }, ['P2'], T0); S.close(); const f = path.join(dir, 'talk.json'), R = Store(dir); assert.strictEqual(R.tick({ tv: V, tf: 3 }, { name: 'P2' }, T0).dumb.town, 12, '서버를 다시 켜도'); R.close();
  const j = JSON.parse(fs.readFileSync(f, 'utf8')); j.town = { all: { id: 'a', pct: 90 }, cars: { P2: { id: 'b', pct: 500 }, P3: { id: 'c', pct: 'x' } } }; fs.writeFileSync(f, JSON.stringify(j)); const Q = Store(dir, { cars: () => cars }), got = cars.map((c) => Q.tick({ tv: V, tf: 3 }, { name: c }, T0).dumb.town); assert.ok(Math.max(...got) === 20 && got[2] === 20 && got[3] === 0, '저장된 값이 이상해도 20까지'); Q.act.town({ auto: true }, null, T0); assert.strictEqual(Q.tick({ tv: V, tf: 3 }, { name: 'P2' }, T0).dumb.town, undefined); Q.close();
});

test('행동마다 조절: 보통이 아닌 것만 보내고, 모르는 행동은 안 받아요', () => {
  const dir = tmp(), S = Store(dir), at = (tf = 3) => S.tick({ tv: V, tf }, { name: 'P1' }, T0).dumb.acts, list = S.view(T0).acts.list; assert.strictEqual(at(), undefined); assert.ok(list.length === 23 && list.filter((x) => x.at === 'town').length === 12 && new Set(list.map((x) => x.k)).size === 23);
  assert.ok(list.filter((x) => x.at === 'hunt').every((x) => x.part > 0 && x.part <= 100), '사냥 행동마다 화면에 보여 줄 몫');
  S.act.level({ k: 'poke', v: 'off' }); S.act.level({ k: 'fm', v: 'high' }); assert.deepStrictEqual(at(), { poke: 'off', fm: 'high' }); assert.strictEqual(at(2), undefined); S.act.level({ k: 'poke', v: 'normal' }); assert.deepStrictEqual(at(), { fm: 'high' });
  for (const b of [{ k: 'x', v: 'off' }, { k: 'fm', v: 'max' }, { k: 'fm' }, { v: 'off' }, {}, { k: 'fm', v: 'toString' }, { k: '__proto__', v: 'off' }]) assert.throws(() => S.act.level(b), undefined, JSON.stringify(b)); assert.deepStrictEqual(S.view(T0).acts.set, { fm: 'high' });
  S.close(); const R = Store(dir); assert.deepStrictEqual(R.view(T0).acts.set, { fm: 'high' }); R.act.level({ reset: true }); assert.strictEqual(R.tick({ tv: V, tf: 3 }, { name: 'P1' }, T0).dumb.acts, undefined); R.close();
});

test('8시간에 몇 번까지: 안 정하면 3번, 0번에서 10번까지만, 서버를 다시 켜도 그대로', () => {
  const dir = tmp(), S = Store(dir), at = (T, tf = 3) => T.tick({ tv: V, tf }, { name: 'P1' }, T0).dumb.count; assert.strictEqual(at(S), 3); assert.strictEqual(S.view(T0).count, 3); assert.strictEqual(at(S, 2), undefined, '예전 파일');
  for (const count of [-1, 11, 2.5, '3', 'x', NaN, Infinity, {}, [], true]) assert.throws(() => S.act.set({ count }), undefined, String(count)); assert.strictEqual(at(S), 3);
  S.act.set({ count: 0 }); assert.strictEqual(at(S), 0); S.act.set({ learn: true }); assert.strictEqual(at(S), 0); S.act.set({ count: 10 }); S.close(); const R = Store(dir); assert.strictEqual(at(R), 10); R.close();
  const f = path.join(dir, 'talk.json'), j = JSON.parse(fs.readFileSync(f, 'utf8')); for (const bad of [99, -3, 'x', null]) { fs.writeFileSync(f, JSON.stringify({ ...j, count: bad })); const Q = Store(dir); assert.strictEqual(at(Q), 3, '저장된 값이 이상하면 3번'); Q.close(); }
  assert.ok(S.card({ mode: 'hunt', top: 3, n8: 2 }).n8 === 2 && S.card({ top: 'x' }).top === undefined);
});

test('유행어: 캐릭터마다 하나씩 안 겹치게, 형이 바꾸면 다른 캐릭터도 알아들어요. 시각도 알려 줘요', () => {
  const S = Store(tmp()), of = (n) => S.tick({ tv: V, tf: 2 }, { name: n, char: n }, T0).dumb, all = [...Array(150)].map((_, i) => of('Char' + i).catch); assert.strictEqual(new Set(all).size, 150); assert.strictEqual(of('Char7').catch, all[7]); assert.strictEqual(of('Zz').hour, 0, '한국 14시 = 미국 동부 0시');
  S.act.say({ char: 'Char7', t: 'Boss  mode' }); assert.strictEqual(of('Char7').catch, 'Boss mode'); assert.throws(() => S.act.say({ char: 'Char8', t: 'boss mode!' })); assert.throws(() => S.act.say({ char: 'Char8', t: '대장' })); assert.throws(() => S.act.say({ t: 'x' }));
  assert.deepStrictEqual(S.tick({ tv: V, tf: 2 }, { name: 'a' }, T0).talk.extra.say.catch, ['Boss mode']); const n = S.act.say({ char: 'Char7', t: '' }).t; assert.ok(n !== 'Boss mode' && !all.includes(n)); assert.strictEqual(S.tick({ tv: V, tf: 2 }, { name: 'a' }, T0).talk, undefined);
  S.act.set({ tz: 'kr' }); assert.strictEqual(of('Zz').hour, 14); assert.throws(() => S.act.set({ tz: 'mars' })); assert.throws(() => S.act.add({ at: 'catch', t: 'hey you' }));
  // 예전 파일이 은행을 통째로 받을 때는 시각이 붙은 이야기를 뺀 것
  assert.ok(!S.tick({ tv: 'old' }, { name: 'a' }, T0).talk.base.talk.some((t) => t.at)); assert.ok(S.tick({ tv: 'old', tf: 2 }, { name: 'a' }, T0).talk.base.talk.some((t) => t.at));
});

test('오늘의 명대사: 여럿이 주고받은 재미있는 것부터, 같은 맵 · 채널끼리, 오늘 것이 없으면 어제 것', () => {
  const S = Store(tmp()), said = (car, ch, now, ...l) => S.tick({ tv: V, tf: 2, dumb: { run: 'r' + now, mode: 'talk', notes: l.map(([ago, t], i) => ({ n: i + 1, ago, ko: '“' + t + '”' })) } }, { name: car, char: car, map: 5, ch }, now);
  said('A', 1, T0, [100, 'do u like slimes'], [80, 'they are cute'], [50, 'lol']); said('B', 1, T0, [90, 'only the blue snail'], [60, 'ok']); said('C', 2, T0, [95, 'exp check'], [20, 'hey']);
  const b = S.view(T0).best; assert.strictEqual(b.day, '2026-12-26'); assert.deepStrictEqual(b.list[0].slice(0, 3).map((x) => x.car + x.t), ['Ado u like slimes', 'Bonly the blue snail', 'Athey are cute']); assert.ok(!b.list[0].some((x) => x.car === 'C'), '다른 채널은 안 섞여요');
  assert.strictEqual(S.view(T0 + 26 * H).best.day, '2026-12-26'); assert.strictEqual(S.best('2026-12-26').length, b.list.length); assert.deepStrictEqual(S.best('2020-01-01'), []);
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
  assert.strictEqual((await post('talk/mix', { talk: 20, show: 5, names: ['없는것'] })).status, 404); assert.strictEqual((await post('talk/mix', { talk: 80, show: 50 })).status, 400); assert.strictEqual((await post('talk/mix', { talk: 20, show: 5, names: [c.name] })).status, 200); assert.strictEqual((await say({ tv: V, tf: 2 })).dumb.mix.talk, 20); assert.strictEqual((await post('talk/town', { pct: 25 })).status, 400); assert.strictEqual((await post('talk/town', { pct: 9, names: ['없는것'] })).status, 404); assert.strictEqual((await post('talk/town', { pct: 9, names: [c.name] })).status, 200); assert.strictEqual((await post('talk/act', { k: 'poke', v: 'low' })).status, 200); const t3 = (await say({ tv: V, tf: 3 })).dumb; assert.ok(t3.town === 9 && t3.acts.poke === 'low'); assert.strictEqual((await say({ tv: V, tf: 2 })).dumb.town, undefined); assert.strictEqual((await post('talk/catch', { char: 'Aa', t: 'boss mode' })).status, 200); assert.strictEqual((await say({ tv: V, tf: 2 })).dumb.catch, 'boss mode');
  assert.strictEqual((await post('talk/add', { at: 'hi', t: '안녕' })).status, 400); assert.strictEqual((await post('talk/add', { at: 'hi', t: 'yo yo' })).status, 200); const v = await get('talk'); assert.ok(v.diary[0].ko === '“hi hi”' && v.mine.length === 1 && v.lines > 8000 && (await get('talk/bank')).say.hi.length > 3); assert.strictEqual((await fetch(url + '/api/talk/zzz')).status, 404);
  await new Promise((r) => setTimeout(r, 120)); assert.ok((await get('talk/' + v.days.concat((await get('talk')).days)[0])).rows.length >= 1);
  p.kill('SIGTERM'); await new Promise((r) => p.on('exit', r)); await start(); assert.ok((await get('talk')).mine[0].t === 'yo yo' && (await get('talk')).diary[0].ko === '“hi hi”', '다시 켜도 남아요');
});
