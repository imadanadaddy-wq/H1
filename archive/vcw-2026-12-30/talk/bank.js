// 덤브액션 대사 은행: lines.txt 읽기, 가짓수 세기, 같은 말인지 보기.
// 게임(hyeong AIO)이 고르는 방법과 같은 규칙이에요. 말은 게임이 고르고, 여기서는 나눠 주고 검사만 해요.
const crypto = require('crypto');

const MARK = { '>': 'open', '<': 'answer', '-': 'close', '=': 'more', '~': 'later' };
const VARS = ['exp', 'lv', 'meso', 'name', 'town'];

function parse(text) {
  const say = {}, talk = []; let at = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l.startsWith('//')) continue;
    if (l[0] === '!' && /^!\s+[a-z0-9]+$/.test(l)) { at = say[l.slice(1).trim()] = []; continue; }
    if (l[0] === '#') {
      const [id, hear, when] = l.slice(1).split('|'), h = /^\s*(\d+)-(\d+)\s*$/.exec(when || '');
      at = { id: id.trim(), hear: String(hear || '').split(';').map((x) => x.trim().split(/\s+/).filter(Boolean)).filter((x) => x.length), ...(h ? { at: [Number(h[1]), Number(h[2])] } : {}) };   // at: 이 시각에만 꺼내요
      talk.push(at); continue;
    }
    if (Array.isArray(at)) at.push(l);
    else if (at && MARK[l[0]]) (at[MARK[l[0]]] = at[MARK[l[0]]] || []).push(l.slice(1).trim());
  }
  return { say, talk };
}

// {a|b|} 를 모두 펼친 글 (중복 없이). most를 넘으면 거기서 멈춤
function expand(tpl, most = 5000) {
  let list = new Set([tpl]), again = true;
  while (again) {
    again = false; const next = new Set();
    for (const s of list) {
      const m = /\{([^{}]*)\}/.exec(s);
      if (!m) { next.add(s); continue; }
      again = true;
      for (const o of m[1].split('|')) { next.add(s.slice(0, m.index) + o + s.slice(m.index + m[0].length)); if (next.size >= most) break; }
      if (next.size >= most) break;
    }
    list = next;
  }
  return [...new Set([...list].map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))];
}

const SAME = { you: 'u', your: 'ur', youre: 'ur', are: 'r', pls: 'plz', please: 'plz' };
const LAUGH = new Set(['lol', 'haha', 'lmao', 'xd', 'hehe', 'hahaha', 'rofl']);
// 비교용 글: 소문자, 기호 빼고, 겹친 글자는 하나로 (sooo = so), 웃음은 뺌
function norm(s) {
  const all = String(s).toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9%$]+/g, ' ').trim().split(' ').filter(Boolean)
    .map((w) => { const x = w.replace(/([a-z])\1+/g, '$1'); return SAME[w] || SAME[x] || x; });
  const out = all.filter((w) => !LAUGH.has(w));
  return (out.length ? out : all).join(' ');
}

// 이 말이 어느 이야기를 꺼내는 말인지 (단어가 가장 길게 맞는 것)
function topic(data, line) {
  const words = new Set(norm(line).split(' ')); let best = null, top = 0;
  for (const t of data.talk) for (const h of t.hear || []) {
    const ks = h.map(norm).join(' ').split(' ').filter(Boolean);
    if (!ks.length || !ks.every((w) => words.has(w))) continue;
    const score = ks.length * 100 + ks.join('').length;
    if (score > top) { top = score; best = t.id; }
  }
  return best;
}

const verOf = (data) => crypto.createHash('sha1').update(JSON.stringify(data)).digest('hex').slice(0, 10);

function count(data) {
  const all = new Set(), n = (l) => { for (const t of l || []) for (const s of expand(t)) all.add(s); };
  for (const l of Object.values(data.say)) n(l);
  for (const t of data.talk) for (const k of Object.values(MARK)) n(t[k]);
  return all.size;
}

// 이름으로 정해지는 숫자 (hyeong AIO의 Field.dumb_hash 와 같은 식)
function hash(text, salt = 0) { let h = 7; for (const b of Buffer.from(String(text))) h = (h * 31 + b) % 1000003; return (h * 17 + salt * 7919) % 1000003; }

module.exports = { parse, expand, norm, topic, verOf, count, hash, MARK, VARS };
