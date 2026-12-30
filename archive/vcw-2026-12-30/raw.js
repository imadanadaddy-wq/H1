// 실시간 기록 (형 2026-12-29 "바이올렛 로그를 실시간으로 읽을 수 있게"): 켜 두면 hyeong AIO가 콘솔에 쓴 줄을 4초마다 보내요 (이름 · 메일 · IP는 게임에서 가려서 와요).
// 캐릭터마다 최근 RING줄은 메모리에, 전부는 DATA_DIR/raw/<한국 날짜>.jsonl에 3일. 받기만 해요: 여기서 게임으로 가는 것은 "켜짐 / 꺼짐"뿐이에요. 24시간이 지나면 저절로 꺼져요
const fs = require('fs'), path = require('path');
const RING = 3000, MOST = 20, DAYS = 3, DAY_BYTES = 150e6, ON_MS = 24 * 3600e3, QUIET_MS = 30 * 60e3;
module.exports = (dir, { on: set, who, day, noMail = (x) => x, now = Date.now }) => {
  const D = path.join(dir, 'raw'), cars = new Map(); let full = '', seq = now();   // seq: 다시 켜져도 늘 커지는 번호
  const isOn = () => { const s = set(); return !!s && now() - Date.parse(s.at) < ON_MS; };
  // 한 번에 MOST명까지. 30분 조용하면 자리를 내줘요
  const room = (id) => cars.has(id) || [...cars.values()].filter((c) => now() - c.at < QUIET_MS).length < MOST;
  const on = (id) => isOn() && Number.isInteger(id) && id > 0 && room(id);
  function days() { try { return fs.readdirSync(D).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).map((f) => f.slice(0, 10)).sort().reverse(); } catch { return []; } }
  function keep(id, rows) {
    const d = day(now()), f = path.join(D, d + '.jsonl'); if (full === d) return;
    try {
      if (!fs.existsSync(f)) { fs.mkdirSync(D, { recursive: true }); for (const old of days().slice(DAYS - 1)) fs.rmSync(path.join(D, old + '.jsonl'), { force: true }); }
      fs.appendFileSync(f, rows.map((r) => JSON.stringify({ id, ...r }) + '\n').join('')); if (fs.statSync(f).size > DAY_BYTES) full = d;
    } catch (e) { console.error('raw:', e.message); }
  }
  function take(b) {
    const id = Number(b.profile_id); if (!on(id)) return { ok: true, on: false };
    const t = now(), off = Number.isFinite(b.now) ? t - b.now : 0, rows = [];
    for (const L of (Array.isArray(b.lines) ? b.lines : []).slice(0, 2000)) if (L && typeof L.s === 'string') rows.push({ i: ++seq, at: Math.min(t, Number.isFinite(L.t) ? Math.round(L.t + off) : t), s: noMail(L.s).slice(0, 600) });
    if (!cars.has(id)) { if (cars.size >= MOST) cars.delete([...cars].sort((x, y) => x[1].at - y[1].at)[0][0]); cars.set(id, { rows: [], at: t }); }
    const c = cars.get(id); c.at = t; c.rows.push(...rows); if (c.rows.length > RING) c.rows.splice(0, c.rows.length - RING); if (rows.length) keep(id, rows);
    return { ok: true, on: true, n: rows.length };
  }
  const view = () => ({ on: isOn(), until: isOn() ? Date.parse(set().at) + ON_MS : null, cars: [...cars].map(([id, c]) => ({ id, name: who(id), at: c.at, last: c.rows.length ? c.rows[c.rows.length - 1].i : 0, n: c.rows.length })).sort((x, y) => y.at - x.at) });
  // after 뒤의 줄 (없으면 마지막 n줄). 날짜를 주면 그날 파일에서
  function lines(id, after, n, d) {
    id = Number(id); n = Math.max(1, Math.min(20000, Number(n) || 300)); const a = Number(after) || 0; let all;
    if (d) { all = []; try { for (const l of fs.readFileSync(path.join(D, d + '.jsonl'), 'utf8').split('\n')) if (l.startsWith('{"id":' + id + ',')) try { const { id: _, ...r } = JSON.parse(l); all.push(r); } catch { /* 쓰다 만 줄 */ } } catch { /* 그날 기록 없음 */ } }
    else all = (cars.get(id) || { rows: [] }).rows;
    all = all.filter((r) => r.i > a); const out = a ? all.slice(0, n) : all.slice(-n);
    return { id, name: who(id), rows: out, last: out.length ? out[out.length - 1].i : a, more: all.length > out.length };
  }
  return { on, take, view, lines, days };
};
