# V1 League

V1 리그 운영 대시보드 (MAIN / PART / PIT). 메인 게임은 따로 있고, 이 사이트는 그 상태를 모니터링하는 화면이에요.

## 구조
- `server.js` : 의존성 없는 Node 서버. 정적 페이지(`public/`)와 데이터 API(`/api/*`)를 제공
- `public/` : 대시보드 화면 (`index.html`, `dash.js`, d3)
- `seed/` : 샘플 데이터. 데이터 폴더가 비어 있으면 첫 실행 때 복사됨

## 데이터 저장
데이터는 `DATA_DIR`(Railway에서는 볼륨, `/data`)에 컬렉션별 JSON 파일로 저장돼요.
컬렉션: `leagues`, `entries`, `cars`, `components`, `schedule`

- 읽기: `GET /api/<컬렉션>`
- 쓰기(메인 API가 데이터 보낼 때): `PUT /api/<컬렉션>` 에 JSON 배열 전체를 보내요. 헤더 `Authorization: Bearer <API_TOKEN>` 필요

```bash
curl -X PUT https://h1.up.railway.app/api/cars \
  -H "Authorization: Bearer $API_TOKEN" -H "Content-Type: application/json" \
  --data @cars.json
```

### 필드
- leagues: `league`, `tower`
- entries (= BRAND): `entry`, `league`, `tower`, `tower_check`(승인/검토 중/반려), `component`
- cars (= RACER): `car`, `entry`, `league`, `server`, `stage`(NEWBIE/READY/CHALLENGE WEEK/FINAL DAY), `preferred_start`(0-23), `perf`, `speed`, `safety`, `quests_done`, `ready_at`(ISO 시간)
- components: `component`, `entry`, `league`, `grade`, `condition`(0-100), `status`(정상/점검 필요/교체 필요)
- schedule: `entry`, `car`, `start`, `end`, `hours`, `kind`(본인 러닝/이양받은 시간/정비·휴식), `from_car`

## 환경 변수
- `PORT` : Railway가 자동으로 넣어줌
- `DATA_DIR` : 데이터 폴더 (기본: 볼륨 경로 또는 `./data`)
- `API_TOKEN` : 쓰기 API 비밀 토큰. 없으면 쓰기는 막혀 있어요

## 로컬 실행
```bash
npm start   # http://localhost:3000
```
