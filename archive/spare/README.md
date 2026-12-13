# 보관: SPARE CAR (2026-12-09 ~ 2026-12-13)

형 결정 (2026-12-13): V1에서 SPARE 개념을 모두 없앰. ENTRY = 같은 COMPONENTS를 쓰는 CAR 3대 (1캐릭 3교대 레벨링).

이 폴더는 지우기 직전 파일 그대로예요 (쓰이지 않음):
- `server.js` — `car.spare`, `entry.spare`, `spare_used.json`(7일 SPARE 사용 기록), 고장 때 SPARE 함께 멈추기
- `schedule.js` — 빈자리를 SPARE가 대신(`kind: 'SPARE'`, 글자 S), 없으면 `SPARE 부족`
- `dash.js`, `index.html` — 1-1-S 코드, SPARE CAR 등록·붙이기 버튼, 트랙의 S 칸, 필터·요약의 SPARE
- `v1.test.js.txt` — 그때의 시험

지금 동작:
- 서버가 처음 뜰 때 저장된 `spare` 칸을 CAR·ENTRY에서 지우고, 지우기 전 모습(SPARE CAR 이름, ENTRY별 SPARE)을 `DATA_DIR/spare_archive.json`에 남겨요. 그 CAR들은 ENTRY 없는 보통 CAR가 돼요. `spare_used.json`은 지워요.
- CAR가 빠진 교대는 `kind: '빈자리'`, `car: null`로 남아요 (허브 스케줄 blocks에는 안 나감).
- 예전 REPAIR 기록의 `spare`/`spares` 칸은 기록이라 그대로 두고, 화면에는 안 보여요.
