// 새 캐릭터 이름 창고 (형 2026-12-29 "한국식 영어표현 혹은 애니메이션 이름 안 겹치게 잘 섞어서 다양하게, 서버에 저장한 걸 불러온다던지")
// hyeong AIO가 캐릭터를 만들 때 이름을 달라고 하면 하나씩 나눠 줘요. 한 번 준 이름은 다른 캐릭터에게 다시 안 주고, 최근에 쓴 낱말도 한동안 안 써요.
// 형이 적어 둔 이름이 있으면 그것부터. 연결이 없으면 게임이 같은 낱말로 스스로 지어요 (hyeong AIO 003_names.lua, 낱말과 짓는 법이 같아요)
const W = (s) => s.split(' ');
const KO = W('hwaiting daebak aigoo omona jinjja ppalli jjang maknae hyungnim oppa unnie noona hyung aegyo selca mukbang chimaek soju makgeolli kimbap samgyup ramyun jjajang jjamppong mandu bulgogi bibimbap kimchi hotteok bingsu banchan gukbap naengguk dakgalbi galbi patbing sikhye yakult chocopie pepero goguma gamja dubu kongnamul oksusu subak ddalgi sagwa hodu gyeran nurungji injeolmi dotori gureum byeol haneul bada nabi tokki horang goyangi gangaji dalgu mongshil bbosong dungdung tongtong malrang pcbang norebang jjimjil oneroom handphone eyeshop skinship cider gagshow ballpen dutchpay oneshot remocon aircon sharppen allback openchat selfcam mukja nolja gaja baegopa jollyeo simsim chulgeun toegeun baeksu wolgeup yagun hwesik gongbu suneung ajusshi ajumma halmeoni sonnim sajang bujang daeri chingu dongsaeng sunbae hubae eomma appa jjokji kkulbam bbangjib dalgona yaksik songpyeon ssiat gochu manul yangpa hobak minari kkaennip jangachi ttukbaegi dolsot sutgarak jeotgal ondol hanbok');
const ANI = W('naruto sasuke kakashi hinata gaara itachi luffy zoro nami sanji chopper usopp robin franky goku vegeta gohan trunks piccolo krillin pikachu eevee snorlax psyduck togepi inuyasha kagome shippo conan shinchan doraemon nobita totoro ponyo chihiro haku calcifer levi eren mikasa armin tanjiro nezuko zenitsu inosuke giyu gojo itadori megumi nobara nanami killua gon hisoka kurapika leorio edward alphonse winry ryuk anya loid yor bond spike faye usagi luna kenshin saitama genos deku bakugo todoroki uraraka kirito asuna subaru emilia rimuru frieren fern stark himmel denji makima pochita bocchi nijika kageyama nishinoya sakuragi rukawa mitsui ryoma ichigo rukia renji toshiro natsu erza gray lucy happy meliodas hawk escanor asta yuno noelle senku chrome kohaku taiju sakura syaoran kero tohru kyo yuki shigure hachi nana mob reigen dimple shiro kaneki touka juuzou vash knives alucard gintoki kagura shinpachi sadaharu lelouch suzaku kallen shinji asuka misato violet mumen kiki jiji howl sophie mononoke kodama arale pororo dooly gildong hani keroro giroro tamama kururu dororo ranma akane shampoo ryoga yusuke kuwabara hiei kurama');
const FRONT = W('hungry sleepy lazy angry tiny baby mini dark lil shy broke poor lost holy real not its im mr dr sir mad sad fat big super mega ultra hyper cool cute old fake solo tired grumpy clumsy salty sweet fluffy crispy cloudy rainy jelly turbo silent wild lucky');
const BACK = W('jjang nim ssi boi king kun chan sama san senpai sensei bro fan love lover jr xd zz gg hero master pro noob cat dog bear gogo haha hehe yo ya mon two too man mama papa star moon club house kid');
const NUM = W('1004 8282 7942 486 119 365 123 777 101 404 2002 1999 2000 88 89 90 91 92 93 94 95 96 97 98 99 00 01 02 03 05 07');
const NEVER = W('gm admin nexon wizet bot macro hack ass fuk fuck shit cum tit sex nig fag gay cunt dick cock rape kkk nazi anal anus porn hoe slut puss piss jap spic coon homo suck wank damn hell die sib ssib jot sadom jizz orgy orgi dyke kys gook paki thot boner bich xxx');
const MIN = 4, MAX = 12, GIVE = 3, KEEP = 220, OUT_MAX = 5000, MINE_MAX = 500, HOLD_MS = 3600e3;
const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : ''), OK = /^[A-Za-z0-9]{4,12}$/;

// 이름 하나와 그 안의 낱말. r(a, b) 는 a에서 b까지 정수 뽑기
function make(r) {
  const one = (l) => l[r(1, l.length) - 1];
  for (let n = 0; n < 60; n++) {
    const k = r(1, 100); let a, b = '', stems;
    if (k <= 24) { a = one(ANI); stems = [a]; if (r(1, 100) <= 55) b = one(BACK); }
    else if (k <= 46) { a = one(KO); stems = [a]; if (r(1, 100) <= 45) b = one(BACK); }
    else if (k <= 64) { a = one(KO); b = one(ANI); if (r(1, 2) === 1) [a, b] = [b, a]; stems = [a, b]; }
    else if (k <= 78) { a = one(FRONT); b = one(KO); stems = [b]; }
    else if (k <= 90) { a = one(FRONT); b = one(ANI); stems = [b]; }
    else { a = one(KO); b = one(KO); stems = [a, b]; }
    let num = '';   // 낱말 하나뿐이면 이미 있는 이름이기 쉬워서 숫자를 달거나 끝 글자를 늘여요
    if (!b || r(1, 100) <= 34) { num = r(1, 100) <= 60 ? one(NUM) : String(r(1, 100) <= 40 ? r(1, 9) : r(10, 99)); if (!b && r(1, 100) <= 25) num = a.slice(-1).repeat(r(1, 3)); }
    const way = r(1, 100), name = (way <= 45 ? cap(a) + cap(b) : way <= 75 ? a + b : cap(a) + b) + num, low = name.toLowerCase();
    if (a !== b && num !== '69' && num !== '18' && name.length >= MIN && name.length <= MAX && !NEVER.some((w) => low.includes(w))) return { name, stems };
  }
  return null;
}

// st: { mine: [형이 적은 이름], out: { 소문자 이름: { n, by, at } }, used: [최근 낱말] }. taken() 은 지금 VCW에 있는 캐릭터 이름
module.exports = ({ Bad = Error, taken = () => [], r = (a, b) => a + Math.floor(Math.random() * (b - a + 1)) } = {}) => {
  const fix = (st) => ({ mine: Array.isArray(st && st.mine) ? st.mine : [], out: st && st.out && typeof st.out === 'object' ? st.out : {}, used: Array.isArray(st && st.used) ? st.used : [] });
  // 이 프로필에 줄 이름들. 한 시간 안에 준 것 가운데 아직 안 써 본 것은 그대로 다시 줘요
  function give(st, by, tried, now) {
    const no = new Set((Array.isArray(tried) ? tried : []).slice(0, 50).map((x) => String(x).toLowerCase())), live = new Set(taken().map((x) => String(x || '').toLowerCase()));
    const out = Object.entries(st.out).filter(([k, x]) => x.by === by && now - x.at < HOLD_MS && !no.has(k) && !live.has(k)).sort((x, y) => x[1].at - y[1].at).map(([, x]) => x.n).slice(0, GIVE); let changed = false;
    const put = (n) => { st.out[n.toLowerCase()] = { n, by, at: now }; out.push(n); changed = true; };
    if (!out.length) {
      while (st.mine.length && out.length < 1) { const n = st.mine.shift(), k = n.toLowerCase(); changed = true; if (!st.out[k] && !live.has(k) && !no.has(k)) put(n); }
      const used = new Set(st.used);
      for (let t = 0; t < 600 && out.length < GIVE; t++) {
        const m = make(r), k = m && m.name.toLowerCase(); if (!m || st.out[k] || live.has(k) || no.has(k) || (t < 500 && m.stems.some((w) => used.has(w)))) continue;
        put(m.name); for (const w of m.stems) { used.add(w); st.used.push(w); }
      }
      st.used = st.used.slice(-KEEP); const ks = Object.keys(st.out); if (ks.length > OUT_MAX) for (const k of ks.sort((x, y) => st.out[x].at - st.out[y].at).slice(0, ks.length - OUT_MAX)) delete st.out[k];
    }
    return { names: out, changed };
  }
  // 형이 적는 이름: 한 줄에 하나. 이미 준 이름 · 있는 이름은 빼고 넣어요
  function mine(st, text) {
    const all = String(text || '').split(/[\s,]+/).filter(Boolean), bad = all.filter((x) => !OK.test(x)); if (bad.length) throw new Bad('이름은 영어와 숫자로 4~12자예요: ' + bad.slice(0, 3).join(', '));
    const live = new Set(taken().map((x) => String(x || '').toLowerCase())), seen = new Set(), list = [], skip = [];
    for (const n of all) { const k = n.toLowerCase(); if (seen.has(k)) continue; seen.add(k); (st.out[k] || live.has(k) ? skip : list).push(n); }
    if (list.length > MINE_MAX) throw new Bad(MINE_MAX + '개까지 넣을 수 있어요'); st.mine = list; return { n: list.length, skip };
  }
  const view = (st) => ({ mine: st.mine, gave: Object.values(st.out).sort((x, y) => y.at - x.at).slice(0, 60).map((x) => ({ n: x.n, by: x.by, at: x.at })), total: Object.keys(st.out).length });
  const sample = (n = 24) => { const s = new Set(); for (let t = 0; t < n * 5 && s.size < n; t++) { const m = make(r); if (m) s.add(m.name); } return [...s]; };
  return { fix, give, mine, view, sample };
};
module.exports.make = make; module.exports.OK = OK;
