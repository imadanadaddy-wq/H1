# V1 League

V1 리그 운영 대시보드 (MAIN / PART / PIT). 메인 게임은 따로 있고, 이 사이트는 그 상태를 모니터링하는 화면이에요.

## 구조
- `server.js` : 의존성 없는 Node 서버. 정적 페이지(`public/`)와 데이터 API(`/api/*`)를 제공
- `public/` : 대시보드 화면 (`index.html`, `dash.js`, d3)

## 로그인
사이트와 모든 데이터는 로그인해야 보여요. 로그인 토큰 = 서버 환경 변수 `API_TOKEN`.

## 입력 (PIT)
- CAR: `A:B:C:D:E:F` 줄을 붙여 넣으면 A:B만 저장 (A = 이름, B = 가려서 저장)
- COMPONENTS: `A:B:C:D` 줄을 붙여 넣으면 네 칸 모두 저장 (화면엔 D를 가림)
- ENTRY(BRAND): CAR 3대 + COMPONENTS 1개. 직접 묶기 또는 자동 묶기(남은 CAR 3대씩 + 부품 1개)
- LEAGUE: 리그 이름 + TOWER. ENTRY를 리그에 등록
- 단계는 레벨로 자동 계산: 퍼포먼스 15 미만 NEWBIE → 15 달성 후 72시간 READY → CHALLENGE WEEK → 세 기량 20 + 퀘스트 2개면 FINAL DAY

## 데이터 저장
`DATA_DIR`(Railway 볼륨 `/data`)에 `leagues.json`, `cars.json`, `components.json`, `entries.json`으로 저장돼요.

## API (모두 `Authorization: Bearer <API_TOKEN>` 필요)
- `GET /api/all` : 전체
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

## 로컬 실행
```bash
API_TOKEN=아무거나 npm start   # http://localhost:3000
```
