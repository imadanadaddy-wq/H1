# 보관: V1 경주 모델 (2026-12-12까지 쓰던 것)

형 (2026-12-12): "경주 구조는 이제 끝낸다. 3교대로 레벨링만 한다. 경주 모델은 혹시 몰라 코드로만 남겨 둔다."

여기 있는 파일은 **쓰이지 않아요** (서버가 읽지 않고, 화면에도 안 나오고, `npm test`에도 안 들어가요). 경주 구조로 돌아가야 할 때를 위해 그대로 남겨 둔 사본이에요.

## 경주 모델이 하던 일
- 단계: NEWBIE (퍼포먼스 15까지) → READY (72시간) → CHALLENGE WEEK (스피드 → 안전 → 퍼포먼스, 기량마다 22 + 임무 2개) → FINAL DAY (FINISH, 더 달리지 않음)
- 스케줄: ENTRY마다 8시간 교대가 기준이지만 전부 랜덤 (달리는 시간, 쉬는 시간, 교대 사이 빈자리), RACER 하루 최대 8시간 30분, NEWBIE끼리 시간 주고받기, READY는 남는 시간만, 빈자리는 SPARE CAR
- SIMULATION: 단계 직접 바꾸기 (NEWBIE · READY · CHALLENGE WEEK · 다음 기량 · FINAL DAY)

## 파일
- `server.js`, `public/schedule.js`, `public/index.html`, `public/dash.js`, `test/v1.test.js`: 전환 직전 (main `82ee57e`) 그대로
- `README.race.md`: 그때의 README

## 되돌리는 법
저장 데이터 모양은 두 모델이 같아요 (CAR의 기량 · 임무 · ready_at 칸은 레벨링 모델에서도 지우지 않고 그대로 둬요). 그래서 파일만 바꾸면 돼요.

```bash
cp archive/race-model/server.js server.js
cp archive/race-model/public/{schedule.js,index.html,dash.js} public/
cp archive/race-model/test/v1.test.js test/
```

또는 git으로: `git checkout 82ee57e -- server.js public/schedule.js public/index.html public/dash.js test/v1.test.js`

허브(HERV DASH)도 경주 단계(goal.stage = NEWBIE · READY · CHALLENGE WEEK · FINAL DAY)를 다시 받게 돼요.

## RACER 성격 (2026-12-12 정리)
형: "지금 기조에 맞지 않는 것은 다 없애도 돼." 모든 RACER는 씨프 하나라 성격(승부사 · 모험가 · 순항파 · 몽상가 · 찰떡)을 화면과 허브 수신에서 뺐어요.
성격이 있던 화면은 이 폴더의 `public/index.html`(경주 모델) 그대로예요. 저장 칸(`perf_trait` 등)은 데이터 보존을 위해 스키마에 남아 있고 새로 쓰이지 않아요.
