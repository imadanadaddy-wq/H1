# SIMULATION "새 슬롯에서 처음부터" (2026-12-13에 지움)

형 결정(2026-12-13): 지움. 루아 0.14.x는 캐릭터를 새로 만들지 않아서(형 2026-12-12 20:09 KST), 이 버튼으로 V1 레벨을 1로 비워도
워커가 CAR의 첫 캐릭터로 다시 들어가 레벨이 원래대로 돌아왔어요. 허브 쪽 받는 코드(CW v1sync `_new_slots`)도 같이 지웠어요.

지운 것: `POST /api/cars/force` `{ names, to: 'NEWBIE' }`, CAR의 `force` 칸 `{ id, to, at }`(허브가 `/api/all?hub=1`에서 읽고 한 번 실행),
SIMULATION 탭의 "새 슬롯" 버튼과 표의 "마지막 바꾸기" 칸, `dash.js`의 `A.force`. 꺼짐 신호 끄기(`/api/cars/free`)는 그대로 있어요.

## server.js에서 지운 부분

```js
/* ---------- SIMULATION: 새 슬롯으로 처음부터, 꺼짐 신호를 잠깐 끄기 ---------- */
// 레벨링 모델에는 단계가 없어요. 남은 건 "새 슬롯" 하나: 기량 · 성격을 1로 비우고 허브가 새 슬롯에서 처음부터 키워요.
// V1 값을 먼저 바꾸고, 허브는 /api/all에서 force를 읽어 한 번만 실행해요 (허브에 가는 값은 예전과 같은 to: 'NEWBIE').
// 경주 모델의 단계 바꾸기(READY · CHALLENGE WEEK · 다음 기량 · FINAL DAY)는 archive/race-model/server.js에 있어요.
const FORCE_TO = ['NEWBIE'];
const FREE_MAX_MIN = 12 * 60;
function forceStage(names, to) {
  if (!FORCE_TO.includes(to)) throw new Bad('레벨링 모델에서는 새 슬롯(NEWBIE)만 돼요: ' + to);
  if (!Array.isArray(names) || !names.length) throw new Bad('CAR를 골라 주세요');
  const now = Date.now(), at = new Date(now).toISOString(), cars = byName('cars'), done = [];
  for (const n of names.slice(0, 500)) {
    const c = cars.get(str(n, 120)); if (!c) continue;
    Object.assign(c, { perf: 1, speed: 1, safety: 1, perf_trait: null, speed_trait: null, safety_trait: null });
    c.force = { id: now.toString(36) + Math.random().toString(36).slice(2, 6), to, at };
    done.push(c.name);
  }
  save('cars');
  return { ok: true, cars: done, to };
}
```

라우트: `if (col === 'cars' && req.method === 'POST' && action === 'force') return send(res, 200, forceStage(body.names, body.to));`
CAR 칸: `force: prev ? prev.force || null : null,`
