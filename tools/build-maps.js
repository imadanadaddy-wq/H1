// MAP 탭의 맵 자료 만들기 (형 2026-12-18 "맵을 긁어와 거기 정보를 넣어서 제가 맵을 세팅하게"). 서버가 아니라 손으로 한 번 돌려요
//   node tools/build-maps.js <GCW test 폴더> <Bromelda data 폴더>   → public/data/maps.json · geo.json
// - GCW test 폴더: world.json(맵 · 포탈 · 몹 수, GENESYS 지도 자료 12-14) · geo.json(발판 · 줄 · 젠 자리, maplestory.io 게임 파일) · drops.json(메소 · 드롭 비율)
// - Bromelda: github.com/Bromelda/maplestory-classic-database 의 data/monsters.json · items.json · maps.json (몹 HP · 경험치, 아이템 이름, 지역)
// - FIX · ADD: 12-18에 ms-classic.com(게임 파일 v3.1.0, 12-16 패치까지)과 맞대서 다른 곳만 손으로 고친 것. 형 "맵들을 다 교차하면서 확인". 패치가 나오면 그 사이트 /changelog부터 보고 다시 맞춰요
// - 지도 그림(geo.json)은 옛 게임 파일(MCW 1.2)이라, 몹 자리 수가 지금과 다른 맵에는 old 표시를 남겨요 (화면에 "옛 버전 그림")
// meowdb · henesys.gg · mscw-guidebook은 자동 도구나 AI를 막는 곳이라 쓰지 않아요.
const fs = require('fs'), path = require('path');
const [, , G, B] = process.argv, read = (d, f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
const world = read(G, 'world.json'), geo = read(G, 'geo.json'), drops = read(G, 'drops.json');
const mons = new Map(read(B, 'monsters.json').map((m) => [m.gid, m])), places = new Map(read(B, 'maps.json').map((m) => [m.gid, m]));
const items = new Map(read(B, 'items.json').map((i) => [i.gid, i.name]));
const KO = { Snail: '달팽이', 'Tutorial Jr. Sentinel': '연습용 주니어 센티넬', 'Blue Snail': '파란 달팽이', Shroom: '스포아', 'Red Snail': '빨간 달팽이', Stump: '스텀프', Slime: '슬라임', Pig: '돼지',
  'Orange Mushroom': '주황버섯', 'Ribbon Pig': '리본돼지', 'Dark Stump': '다크 스텀프', Octopus: '옥토퍼스', 'Green Mushroom': '초록버섯', Bubbling: '버블링', 'Axe Stump': '엑스텀프', 'Blue Mushroom': '파란버섯',
  'Ghost Stump': '고스텀프', Mano: '마노', Stirge: '스티지', 'Jr. Necki': '주니어 네키', 'Horny Mushroom': '뿔버섯', 'Dark Axe Stump': '다크 엑스텀프', 'Wooden Mask': '우드 마스크', 'Rocky Mask': '스톤 마스크',
  'Zombie Mushroom': '좀비버섯', 'Wild Boar': '와일드보어', 'Evil Eye': '이블아이', 'Iron Hog': '아이언호그', Ligator: '리게이터', 'Fire Boar': '파이어보어', 'Curse Eye': '커즈아이', 'Jr. Wraith': '주니어 레이스',
  'Jr. Boogie 1': '주니어 부기', 'Jr. Boogie 2': '주니어 부기', Stumpy: '스텀피', Lupin: '루팡', 'Cold Eye': '콜드아이', Mushmom: '머쉬맘', 'Zombie Lupin': '좀비루팡', 'Copper Drake': '카파 드레이크', Wraith: '레이스',
  Drake: '드레이크', Croco: '크로코', Malady: '말레이디', 'Zombie Mushmom': '좀비 머쉬맘', 'Stone Golem': '스톤골렘', 'Dark Stone Golem': '다크 스톤골렘', 'Red Drake': '레드 드레이크', 'Wild Kargo': '와일드카고',
  Lorang: '로랑', Clang: '크랑', Tauromacis: '타우로마시스', Taurospear: '타우로스피어', 'Jr. Balrog': '주니어 발록', 'Skeleton Soldier': '스켈레톤 병사', 'Officer Skeleton': '스켈레톤 장교', 'Commander Skeleton': '스켈레톤 지휘관' };
const AREA = { Henesys: '헤네시스', Ellinia: '엘리니아', 'Kerning City': '커닝시티', Perion: '페리온', Sleepywood: '슬리피우드', 'Lith Harbor': '리스항구', 'Florina Beach': '플로리나', 'Forgotten Hollow': 'Forgotten Hollow' };
const area = (id, p) => { if (id < 10000000) return '메이플 아일랜드'; if (id >= 80000000) return '특별한 맵'; const a = p && (p.area || p.name); return AREA[a] || { 10000: '리스항구', 10001: '헤네시스', 10002: '엘리니아', 10003: '커닝시티', 10004: '페리온', 10005: '슬리피우드', 10007: '플로리나' }[Math.floor(id / 1000)] || '그 밖'; };
const FIX = { 10003094: { Slime: 1, 'Jr. Necki': 4, Croco: 34 }, 10003097: { 'Jr. Necki': 3, 'Zombie Lupin': 31 }, 10005090: { Snail: 1, 'Cold Eye': 11, Drake: 12, 'Wild Kargo': 7 }, 10006161: { 'Fairy 2': 4, 'Rotten Mushroom': 12, Sporewood: 6 } };
const ADD = {   // 플로리나 해변 (배로 가서 다른 맵과 걸어서는 안 이어져요)
  10007000: ['Florina Beach', [10007010], null],
  10007010: ['A Look-Out Shed Around the Beach', [10007000, 10007020], { Lupin: 27, Lorang: 36 }],
  10007020: ['Lorang Lorang', [10007010, 10007021, 10007030], { Lupin: 5, Lorang: 35 }],
  10007021: ['Lorang Lorang Lorang', [10007020], { Lorang: 24, Tortie: 1 }],
  10007030: ['Lorang and Clang', [10007020, 10007031, 10007040], { Lorang: 18, Clang: 29 }],
  10007031: ['Clang and Lorang', [10007030], { Lorang: 8, Tortie: 6, Clang: 17 }],
  10007040: ['Hot Sand', [10007030, 10007041], { Tortie: 24, Clang: 13 }],
  10007041: ['Scorching Sand', [10007040, 10007042], { Lorang: 9, Clang: 9 }],
  10007042: ["The King's Sandbar", [10007041], { 'Jr. Boogie 1': 1, Lorang: 5, Clang: 9 }],   // 보스 King Clang 1마리도 있는데 번호 · 능력치 자료가 없어서 뺐어요
};
const gidOf = (n) => { const m = [...mons.values()].find((x) => x.name === n); if (!m) throw new Error('몹 이름 없음 ' + n); return m.gid; };
const counts = (o) => Object.entries(o || {}).map(([n, c]) => [gidOf(n), c]);
for (const id in FIX) world.maps[id].m = counts(FIX[id]);
for (const id in ADD) { if (world.maps[id]) throw new Error('이미 있는 맵 ' + id); const [n, to, m] = ADD[id]; world.maps[id] = { n, t: m ? 0 : 1, p: to.map((x) => [x, 0, 0]), m: counts(m) }; }
const used = new Set(), maps = {}, shapes = {};
for (const k of Object.keys(world.maps)) {
  const id = +k, m = world.maps[k], p = places.get(id), g = geo[k];
  m.m.forEach(([mob]) => used.add(mob));
  maps[id] = { n: m.n, a: area(id, p), ...(m.t ? { t: 1 } : {}), to: [...new Set(m.p.map((x) => x[0]))], ...(m.m.length ? { m: [...m.m].sort((a, b) => b[1] - a[1]) } : {}) };
  if (!g || !m.m.length) continue;
  const thin = (pts) => pts.filter((q, i) => { if (!i || i === pts.length - 1) return true; const a = pts[i - 1], b = pts[i + 1]; return (q[0] - a[0]) * (b[1] - a[1]) !== (q[1] - a[1]) * (b[0] - a[0]); });   // 곧은 줄 가운데 점은 빼요
  shapes[id] = { b: g.b, f: g.g.map((c) => thin(c).flat()), r: g.r, s: g.s.map(([mob, x, y]) => [mob, x, y]), p: m.p.map(([to, x, y]) => [to, x, y]) };
  const n = {}; g.s.forEach(([mob]) => { n[mob] = (n[mob] || 0) + 1; });
  if (m.m.length !== Object.keys(n).length || m.m.some(([mob, c]) => n[mob] !== c)) shapes[id].old = 1;
}
const mobs = {};
for (const id of [...used].sort((a, b) => a - b)) {
  const m = mons.get(id); if (!m) { console.log('몹 자료 없음', id); continue; }
  const d = drops.m[id] || [m.meso ? 0.68 : 0, m.meso ? m.meso.min : 0, m.meso ? m.meso.max : 0, []];
  mobs[id] = { n: m.name, ...(KO[m.name] ? { ko: KO[m.name] } : {}), lv: m.level, hp: m.hp, exp: m.exp, atk: m.atk, meso: d.slice(0, 3), d: (d[3] || []).filter(([g]) => items.has(g)).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([g, r]) => [items.get(g), Math.round(r * 1000) / 10]) };
}
const out = path.join(__dirname, '..', 'public', 'data');
const put = (f, o) => { const s = JSON.stringify(o); fs.writeFileSync(path.join(out, f), s); console.log(f, Math.round(s.length / 1024) + 'KB'); };
put('maps.json', { at: '2026-12-18', maps, mobs }); put('geo.json', shapes);
console.log('맵', Object.keys(maps).length, '사냥터', Object.values(maps).filter((m) => m.m).length, '모양', Object.keys(shapes).length, '(옛 버전', Object.values(shapes).filter((s) => s.old).length + ')', '몹', Object.keys(mobs).length);
