# V1 League

V1 리그 운영 대시보드 (MAIN / LIVE / SCORE / PART / PIT / REPAIR / SIMULATION). RACER들이 달리는 현황을 보여 주고, CAR · COMPONENTS · ENTRY · LEAGUE · 스케줄을 정하는 기준이에요.

## 구조
- `server.js` : 의존성 없는 Node 서버. 정적 페이지(`public/`)와 데이터 API(`/api/*`)를 제공
- `public/` : 대시보드 화면 (`index.html`, `dash.js`, d3)

## 들어가기
첫 화면의 V 로고를 다섯 번 누르면 들어가요.
- 테스트 기간: 환경 변수 `OPEN_ACCESS=1` 이면 토큰 없이 읽기/쓰기가 열려 있어요
- 테스트가 끝나면 `OPEN_ACCESS`를 지우세요. 그러면 로고 다섯 번 뒤에 토큰(`API_TOKEN`)을 물어보고, API도 토큰이 있어야만 열려요

## 코드
- 리그는 번호로 관리 (리그 이름은 선택, 예: `3 · Ferrari`)
- ENTRY는 리그 안 순번이 자동으로 붙어요: `1-3` = 1번 리그 3번째 ENTRY
- ENTRY 안의 차는 `1-3-A`, `1-3-B`, `1-3-C`

## 입력 (PIT)
- CAR: `A:B:C:D:E:F` 줄을 붙여 넣으면 A:B만 저장 (A = 이름, B = 가려서 저장)
- COMPONENTS: `A:B:C:D` 줄을 붙여 넣으면 네 칸 모두 저장 (화면엔 D를 가림)
- SPARE CAR: ENTRY마다 전용 1대 (CAR 4대 = ENTRY, 형 2026-12-09). ENTRY의 SPARE 칸(`entry.spare`)에 넣고, 그 ENTRY 트랙 빈자리만 그 ENTRY의 COMPONENTS로 채움 (하루 최대 8.5시간). SPARE가 없으면 빈자리는 SPARE 부족. PIT ENTRY 만들기의 "SPARE 없는 ENTRY에 SPARE CAR 붙이기"로 기존 ENTRY에 한 번에 붙임 (SPARE CAR 먼저, 모자라면 ENTRY 없는 CAR)
- ENTRY: CAR 3대 + COMPONENTS 1개. 직접 묶기 또는 자동 묶기(남은 CAR 3대씩 + 부품 1개)
- LEAGUE: 리그 번호 (+ 이름 선택). ENTRY를 리그에 등록
- 단계는 기량으로 자동 계산: 퍼포먼스 15 미만 NEWBIE → 15 달성 후 72시간 READY → 72시간이 되는 그 순간부터 CHALLENGE WEEK → 세 기량 모두 20 + 기량마다 임무 2개(모두 6개)면 FINAL DAY. FINAL DAY가 된 RACER는 스케줄에 더 올리지 않아요

## 용어
V1에는 레이싱 용어만 써요 (화면 · 코드 · API · 저장 데이터 모두). 허브 안쪽 용어는 허브(HERV DASH)만 알고, 허브가 V1 용어로 바꿔서 보내요.
- LEAGUE = RACER들이 달리는 곳. 번호로 관리해요.
- ENTRY = CAR 3대 + COMPONENTS 1개. `1-3` = 1번 LEAGUE의 3번째 ENTRY.
- PIT = 입력 · 관리 탭 이름이에요 (달리는 곳이 아니에요).
- 고장 = ENTRY가 빠지는 단 하나의 이유. 임무 = RACER가 마쳐야 하는 과제.

## 허브(HERV DASH)와 주고받기
V1은 보내지 않아요. 허브가 읽어 가고, 허브가 보내와요.
- 허브는 1초마다 `GET /api/all?hub=1`을 읽어요. live 줄을 빼고 gzip으로 보내고, 내용이 그대로면(ETag) 빈 304만 보내요.
- 허브는 1초마다 바뀐 RACER 줄만 `POST /api/feed`로 보내요 (gzip). `HUB_TOKEN`은 허브 전용이라 `/api/all` · `/api/schedule` 읽기와 `/api/feed` 보내기만 돼요.
- RACER 줄의 이름 = CAR 이름(A). PIT에 등록된 CAR만 기량이 바뀌고, 없는 이름은 LIVE 아래 "CAR에 없는 이름"으로만 보여요.
- 줄에 들어오는 칸: `level` + `level_to`(perf · speed · safety 중 어느 기량인지), `trait`(그 기량의 성격), `state_label`(단계), `activity`(running · idle · resting), `stage_label`, `run`, `missions`(마친 임무 수), `league_no`, `entry`, `component`(A:B), `points`(점수).
- 기량은 오르기만 해요. 새 슬롯으로 처음부터 달릴 때는 SIMULATION의 NEWBIE가 1로 비워요.
- CAR · COMPONENTS · ENTRY는 V1에서만 만들어요. 허브가 보낸 줄로는 새로 생기지 않아요.
- 이름 표와 점수 기준(1만 = 1점)은 허브가 보관해요. V1은 점수 숫자만 받아요.

### 스케줄: 여기가 기준, 허브는 그대로 실행
PART 운영탭의 스케줄 계산은 `public/schedule.js` 한 파일이에요. 화면과 서버가 같은 파일을 써요. 서버는 오늘(UTC) 스케줄을 시각(ms) 구간으로 `GET /api/schedule`과 `/api/all`의 `schedule`로 내보내고, 허브는 그 차례대로 RACER를 트랙에 올리고 내려요. 스케줄 규칙을 바꿀 때는 `schedule.js`만 고치면 돼요.

### 고장 → REPAIR (승인 단계는 없음)
리그에 넣은 ENTRY는 모두 달려요. 빠지는 경우는 고장 하나뿐이에요.
- 허브가 `POST /api/feed`의 `faults` (`[{car, t, why}]`)로 고장 신호를 보내요.
- V1은 그 CAR의 ENTRY를 리그에서 빼서 **REPAIR 탭**으로 옮겨요. 어느 LEAGUE 몇 번이었는지, 언제 고장 처리됐는지, 어떤 CAR가 고장인지 남아요.
- 그 ENTRY의 CAR 3대와 SPARE CAR (함께 REPAIR에 남음), 그리고 예전처럼 같은 COMPONENTS로 최근 7일 안에 한 번이라도 달린 SPARE CAR(`spare_used.json`에 기록)와 오늘 그 COMPONENTS로 달릴 차례인 SPARE CAR는 바로 스케줄에서 빠져요. 허브는 답을 받자마자 스케줄을 다시 읽어요.
- COMPONENTS와 (다른 ENTRY의) 멈춘 SPARE CAR는 보고 7일 뒤 다시 쓸 수 있어요. 고장 난 ENTRY의 CAR 3대와 SPARE CAR는 REPAIR에 남아요.
- REPAIR는 화면에서 고칠 수 없고 고장 신호로만 생겨요.

### SIMULATION
달리는 RACER의 단계를 직접 바꾸고(NEWBIE 새 슬롯 · READY · CHALLENGE WEEK · 다음 기량 · FINAL DAY), 그 RACER에 한해 꺼짐 신호를 잠깐 꺼요. V1 값을 먼저 바꾸고 허브가 한 번 실행해요.

### LIVE · SCORE 탭과 실시간 표시
- 화면은 1분마다 전체를, 5초마다 `GET /api/now`(RACER 상태 줄 + 점수, gzip)만 새로 읽어요.
- RACER 상태: 60초 안에 소식이 있으면 러닝 또는 대기 · 휴식, PART 스케줄상 지금 달려야 하는데 60초 넘게 소식이 없으면 끊김, 소식은 있는데 지금 스케줄에 없으면 스케줄 밖이에요.
- SCORE: CAR마다 세 기량(퍼포먼스 · 스피드 · 안전)에서 마지막으로 본 점수를 `score.json`에 그대로 남기고, 그 합을 CAR 점수로 보여요. 빼거나 나누지 않아요. CAR · ENTRY · LEAGUE 순위와 기량별 점수를 보여요.

## 데이터 저장
`DATA_DIR`(Railway 볼륨 `/data`)에 `leagues.json`, `cars.json`, `components.json`, `entries.json`, `repairs.json`, `live.json`, `score.json`으로 저장돼요.

## API (`OPEN_ACCESS`가 꺼져 있으면 `Authorization: Bearer <API_TOKEN>` 필요)
- `GET /api/all` : 전체 (+ `live`, `schedule`)
- `POST /api/feed` `{ "rows": [...], "faults": [...] }` : 허브가 보내는 RACER 줄과 고장 신호 · `GET /api/live` · `GET /api/now` · `GET /api/schedule`
- `POST /api/cars/force` `{ "names", "to" }` · `POST /api/cars/free` `{ "names", "minutes" }` : SIMULATION
- `GET /api/<컬렉션>` : leagues, cars, components, entries
- `POST /api/<컬렉션>/upsert` `{ "rows": [...] }` : 이름 기준으로 추가/수정. CAR·COMPONENTS는 `{ "line": "A:B:..." }` 도 가능. 이름 바꾸기는 `"_from": "옛이름"`
- `POST /api/<컬렉션>/delete` `{ "names": [...] }`
- `PUT /api/<컬렉션>` : 통째로 교체

## 환경 변수
- `PORT` : Railway가 자동으로 넣어줌
- `DATA_DIR` : 데이터 폴더 (`/data`)
- `API_TOKEN` : 로그인 겸 API 토큰
- `HUB_TOKEN` : 허브(HERV DASH) 전용 토큰 (`/api/all`, `/api/schedule`, `/api/feed`만)
- `OPEN_ACCESS` : `1`이면 토큰 없이 열림 (테스트용)

## 로컬 실행
```bash
API_TOKEN=아무거나 npm start   # http://localhost:3000
```
