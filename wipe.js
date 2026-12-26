// 새로 만든 홈페이지처럼 비우기 (형 2026-12-26: "사냥통계 및 로그만 내버려두고 나머진 싹 다"). 서버가 켜질 때 파일을 읽기 전에 딱 한 번.
// 남기는 것: stats.json(사냥 통계) · logs/(행동 기록) · _schema · dead.json. 그 밖의 계정 · 프록시 · TRACK · PC · 고장 · 최근 일 · 설정 · 사본(backups) · 옛 폴더(legacy-*)는 모두 영구 삭제.
// 켜는 신호 = 앞선 지우기가 남긴 _wiped-2026-12-26 파일. 다 비운 뒤 맨 나중에 지워서, 끊기면 다시 하고 끝나면 다시는 안 해요. 새 서버 · 시험에는 이 파일이 없어요.
// dead.json = 밴된 Violet 프로필 번호의 되돌릴 수 없는 표시(HMAC)뿐: '가져오기'로 다시 들어오지 않게
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const KEEP = new Set(['stats.json', 'logs', '_schema', 'dead.json', 'lost+found']), GO = '_wiped-2026-12-26';
module.exports = (dir) => {
  if (fs.existsSync(path.join(dir, GO))) {
    let gone = 0; const left = [];
    for (const f of fs.readdirSync(dir)) {
      if (KEEP.has(f) || f === GO) continue;
      try { fs.rmSync(path.join(dir, f), { recursive: true, force: true }); gone++; } catch (e) { left.push(f + ' ' + e.code); }
    }
    if (!left.length) fs.rmSync(path.join(dir, GO), { force: true });
    let days = 0; try { days = fs.readdirSync(path.join(dir, 'logs')).length; } catch { /* 기록 없음 */ }
    console.log('reset: ' + JSON.stringify({ 지움: gone, 못지움: left, 남은통계: fs.existsSync(path.join(dir, 'stats.json')), 남은로그파일: days }));
  }
  let D = null; try { D = JSON.parse(fs.readFileSync(path.join(dir, 'dead.json'), 'utf8')); } catch { /* 없음 */ }
  const marks = new Set((D && D.marks) || []);
  return { has: (id) => marks.size > 0 && marks.has(crypto.createHmac('sha256', D.salt).update(String(id)).digest('hex')) };
};
