# 보관: 허브(HERV DASH) 시절 V1 (2026-12-08 ~ 2026-12-16)

형 결정 (2026-12-16): VCW(이 리포) 하나로 통일. 허브(HERV DASH, CW 리포)는 더 이상 쓰지 않음.
옛 기능은 언제든 다시 쓸 수 있게 여기에 그대로 남겨요. 서버 · 화면 · `npm test`는 이 폴더를 읽지 않아요.

## 들어 있는 것 (커밋 3fd529b 그대로)
- `server.js`: ENTRY(CAR 3대 + COMPONENTS 1개, 7~9시간 3교대) · LEAGUE · REPAIR · TEST 탭, 허브용 창구
  - `/api/feed`: 허브가 보내는 RACER 줄 · 고장 · 에이전트 · 끊김 이유 · COMPONENTS 검사 결과
  - `/api/all?hub=1`: 허브가 1초마다 읽는 보기 (ETag · gzip)
  - `/api/hubtoken`: 프로필 사진 세 번 → 허브 토큰 복사
  - 환경 변수 `HUB_TOKEN`, `HUB_LUA_TOKEN`
- `public/index.html`, `public/dash.js`, `public/schedule.js`: 그때 화면 (MAIN · LIVE · SCORE · PART · PIT · REPAIR · SIMULATION · DOWNLOAD)
- `test/*.test.js.txt`: 그때 시험 (`.txt`로 바꿔서 `npm test`가 돌리지 않음)
- `docs/`: 그때 문서 5개 (구조 · 원칙과 규칙 · 결정 이력 · 용어 사전 · 운영 메모)

## 바뀐 뒤 (지금)
- 용어: LEAGUE → **PC**(번호는 형이 직접 붙임), ENTRY → **TRACK**(CAR 4개 + COMPONENTS 1개, 5시간 30분~6시간 30분 4교대, 합 24시간)
- CAR 상태: NEW · WAIT · SPARE · RUN · HOLD · FINISH · R.FINISH · KEEP GOING (+ 영구 격리, 허가 대기)
- 고장: 그때 달리던 CAR는 영구 격리, 같은 TRACK의 나머지 CAR는 허가가 날 때까지 멈춤, COMPONENTS는 7일 격리 뒤 `B-월.일` 표시를 달고 대체 목록 맨 뒤로, TRACK은 NEW CAR와 대체 COMPONENTS로 바로 다시 짜요
- 데이터: 처음 뜰 때 예전 저장 파일(`DATA_DIR/*.json`, `_schema`)을 `DATA_DIR/legacy-v2-<시각>/`으로 옮기고 빈 상태로 시작해요 (지우지 않음)

## 되살리기
리포 뿌리에서:
```
git checkout 3fd529b -- server.js public/index.html public/dash.js public/schedule.js test docs README.md
```
또는 이 폴더의 파일을 제자리로 복사하고 `test/*.txt`의 `.txt`를 떼요. 데이터는 `DATA_DIR/legacy-v2-<시각>/`의 파일을 `DATA_DIR`로 되돌리고 `_schema`를 `2`로 두면 돼요.
허브 쪽 코드는 CW 리포(커밋 1620246)에 있어요.
