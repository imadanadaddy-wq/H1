# V1 League

V1 리그 운영 대시보드 (MAIN / PART / PIT). 메인 게임은 따로 있고, 이 사이트는 그 상태를 모니터링하는 화면이에요.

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
- SPARE CAR: PIT CAR에서 "SPARE CAR로 등록" 체크 후 붙여 넣기. ENTRY에는 못 들어가고, 트랙 빈자리를 같은 COMPONENTS로 채움 (1대 하루 최대 8.5시간)
- ENTRY: CAR 3대 + COMPONENTS 1개. 직접 묶기 또는 자동 묶기(남은 CAR 3대씩 + 부품 1개)
- LEAGUE: 리그 이름 + TOWER. ENTRY를 리그에 등록
- 단계는 레벨로 자동 계산: 퍼포먼스 15 미만 NEWBIE → 15 달성 후 72시간 READY → CHALLENGE WEEK → 세 기량 20 + 퀘스트 2개면 FINAL DAY

## HERV DASH(옛 HERV DASH)에서 같이 받기 (LIVE)
HERV DASH 서버가 받은 hello / report를 5초마다 `POST /api/feed`로 받아요. HERV DASH 쪽에서 `MIRROR_URL`(이 사이트 주소)과 `MIRROR_TOKEN`(여기의 `API_TOKEN`)을 넣으면 켜져요.
- HERV DASH의 계정 로그인 = CAR 이름(A). PIT에 등록된 CAR만 기량이 바뀌고, 없는 이름은 LIVE에만 보여요 (PIT CAR 위에 "CAR에 없는 이름 n개")
- 레벨은 단계에 따라 들어가요: NEWBIE/READY 기간은 퍼포먼스, 21 run 1번째는 스피드, 2번째는 안전, 3번째(첫 캐릭터)는 퍼포먼스. 퀘스트 수도 같이
- PIT CAR 표의 LIVE 칸: ● = 3분 안에 보고 있음. 마우스를 올리면 단계 · 채널 · 구간 · 상금 · PIT
- HERV DASH의 프록시 = COMPONENTS: HERV DASH가 프록시 목록(ip:port:user:password)을 보내면 COMPONENTS에 자동으로 추가돼요. ip:port가 같으면 같은 부품이라 비밀번호가 바뀌어도 ENTRY 연결은 그대로예요
- LIVE 줄에 그 계정의 COMPONENTS와 HERV DASH 그룹(ENTRY 후보, 계정 3개)도 같이 남아요
- 받은 그대로는 `DATA_DIR/live.json`에 남고 `GET /api/live`로 볼 수 있어요

### CAR / COMPONENTS / ENTRY는 여기가 기준
계정(CAR) · 프록시(COMPONENTS) · 그룹(ENTRY)은 여기서만 만들어요. HERV DASH가 `GET /api/all`을 15초마다 읽어서 게임 쪽(계정 · 프록시 · 그룹)으로 바꿔 넣고, 컨트롤러에 내려보내요. V1은 보내는 일을 하지 않아요. 리그에 등록된 ENTRY만 그룹이 되고(그룹 이름 = ENTRY 번호, 예 `1-3`), TOWER가 `반려`한 ENTRY는 빠져요.

### 이름 바꾸기: `naming.json`
HERV DASH 이름(왼쪽)을 화면 이름(오른쪽)으로 바꾸는 표예요. 오른쪽만 고치고 재배포하면 돼요.
바꾸는 일은 HERV DASH가 해요: HERV DASH가 `GET /api/naming`으로 이 표를 읽어 가서(5분마다 새로 읽음) 이름 · 단계 · 레벨을 넣을 기량(`level_to`)까지 정한 줄을 보내요. 여기(V1)는 받은 줄을 저장하고 CAR 기량 · 퀘스트만 반영해요.
- `roles`: `worker` → `RACER`, `tower` → `TOWER`
- `states`: HERV DASH State(NEW / WAIT / ON / COMPLETE) → NEWBIE / READY / CHALLENGE WEEK / FINAL DAY
- `levelTo`: 레벨을 넣을 기량 (perf / speed / safety)
- `points`: 점수 기준. 허브가 메소 + 주문서(시세 메소 값)를 `mesoPerPoint` 메소 = 1점으로 바꿔서 보내요 (`itemWeight` = 아이템 값에 곱하는 수). 메소 숫자는 오지 않아요
- `pass`: 게임 보고에서 허브가 그대로 넘겨줄 칸 이름. LIVE 줄의 `x`에 들어가요. 허브를 안 고쳐도 돼요
- `labels`: 채널, 구간, 점수 같은 칸 이름 · `liveMinutes`: LIVE ●로 볼 시간(분)

### 스케줄: 여기가 기준, 허브는 그대로 실행
PART 운영탭의 스케줄 계산은 `public/schedule.js` 한 파일이에요. 화면과 서버가 같은 파일을 써요. 서버는 오늘(UTC) 스케줄을 시각(ms) 구간으로 `GET /api/schedule`과 `/api/all`의 `schedule`로 내보내고, 허브는 그 차례대로 게임을 켜고 꺼요. 스케줄 규칙을 바꿀 때는 `schedule.js`만 고치면 돼요.

## 데이터 저장
`DATA_DIR`(Railway 볼륨 `/data`)에 `leagues.json`, `cars.json`, `components.json`, `entries.json`으로 저장돼요.

## API (`OPEN_ACCESS`가 꺼져 있으면 `Authorization: Bearer <API_TOKEN>` 필요)
- `GET /api/all` : 전체 (+ `live`, `naming`)
- `POST /api/feed` `{ "rows": [...] }` : HERV DASH가 naming.json대로 바꿔서 보내는 LIVE 데이터 · `GET /api/live` · `GET /api/naming`
- `GET /api/<컬렉션>` : leagues, cars, components, entries
- `POST /api/<컬렉션>/upsert` `{ "rows": [...] }` : 이름 기준으로 추가/수정. CAR·COMPONENTS는 `{ "line": "A:B:..." }` 도 가능. 이름 바꾸기는 `"_from": "옛이름"`
- `POST /api/<컬렉션>/delete` `{ "names": [...] }`
- `PUT /api/<컬렉션>` : 통째로 교체

메인 API가 레벨을 보내는 예:
```bash
curl -X POST https://h1-v1.up.railway.app/api/cars/upsert \
  -H "Authorization: Bearer $API_TOKEN" -H "Content-Type: application/json" \
  -d '{"rows":[{"name":"A값","perf":16,"speed":3,"safety":1,"server":"서버 1"}]}'
```

## 환경 변수
- `PORT` : Railway가 자동으로 넣어줌
- `DATA_DIR` : 데이터 폴더 (`/data`)
- `API_TOKEN` : 로그인 겸 API 토큰
- `OPEN_ACCESS` : `1`이면 토큰 없이 열림 (테스트용)

## 로컬 실행
```bash
API_TOKEN=아무거나 npm start   # http://localhost:3000
```
