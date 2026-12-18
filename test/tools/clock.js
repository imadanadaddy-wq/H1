// 시험용 시계: 서버의 Date.now()를 FAKE_NOW(ms)부터 흐르게 해요 (node --require). 하루 시간표 시험에서만
const real = Date.now, at = real(), from = Number(process.env.FAKE_NOW);
Date.now = () => from + (real() - at);
