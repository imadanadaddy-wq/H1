# VCW

VCW 운영 화면과 서버예요 (https://vcw.up.railway.app, 이 리포 = H1).
**2026-12-16 개편 (형):** 허브(HERV DASH) 없이 VCW 하나로 통일했어요. 허브 시절 서버 · 화면 · 시험 · 문서는 [`archive/hub-era-2026-12-16/`](archive/hub-era-2026-12-16/README.md)에 그대로 있고, 되살리는 법도 거기 있어요.
**2026-12-26 개편 (형):** 게임 안의 일은 모두 **hyeong AIO**가 정하고, VCW는 어느 캐릭터를 언제 어느 PC에서 켜고 끌지만 정해요. 디유 · 옛 워커(VCW WORKER) 시절의 서버 · 화면 · 시험은 [`archive/dieu-era-2026-12-26/`](archive/dieu-era-2026-12-26/README.md)에 그대로 있어요.

## 누가 무엇을 정하나 (형 2026-12-26)
| | 정하는 것 |
|---|---|
| **hyeong AIO** (게임 안) | 맵 · 채널 · 파티 · 퀘스트 · 전직 · 장비 · 물약 · 판매 · KPQ · 로그인 · 쉬는 시간. 설정은 게임 안 hyeong AIO 메뉴에서 |
| **VCW** (게임 밖) | 프로필 만들기 · COMPONENTS 붙이기 · 24시간 교대 · 켜기와 끄기 · 고장과 격리 · 통계 |

- VCW가 hyeong AIO에게 하는 말은 `run` / `stop` 하나뿐이에요. 맵 · 채널 · 파티 · 설정은 보내지 않아요.
- hyeong AIO가 15초마다 하는 보고: 레벨 · 메소 · 맵 · 채널 · 직업 · 하는 일(`doing`: hunt · kpq_runner · meso_farm · fm_buyer · paused · off · errors) · 로그인을 일부러 기다리는 까닭(`hold`) · 형이 봐야 할 말(`say`). 다른 사람 이름은 안 보내요.
- 거래 제한 (형 2026-12-26 "VCW에 연결"): hyeong AIO가 게임 서버의 기록에서 읽은 상태(`trade`)를 캐릭터 카드와 RACER 표의 「거래 제한」 칸에 보여 줘요: 거래 가능 · 확정 · 연장 · 심사 중 · 남은 시간. 풀리거나 72시간보다 늘어나면 최근 일에 한 줄. **보여 주기만 하고** 15작의 72시간 · 체크 규칙은 그대로예요. 게임에 들어가 있을 때만 새로 읽어서, 꺼져 있으면 마지막으로 읽은 값이에요.
- hyeong AIO 상태 (형 2026-12-26 "상태문구랑 aio에 있는 거 다 대시보드에, 효율적으로"): 게임 화면의 상태 상자와 패널 값(`live`)을 MAIN의 PC 줄 아래, 캐릭터 카드, MAP 「봇마다」에 보여 줘요: 상태 문구 · 시간당 메소와 경험치 · 물약과 표창 · 다음 채널/맵 이동 · 퀘스트 · 장공 · KPQ · 켜 둔 설정. 보여 주기만 하고, 15초마다 새로 오는 값이라 서버 메모리에만 둬요(파일에 안 적음).
- hyeong AIO 루아에는 VCW 토큰이 들어가서 이 공개 리포에 두지 않아요. Violet 설정 프로필 **"VCW 육성"에서 hyeong AIO만 켜고** 디유와 VCW WORKER는 꺼요. 옛 워커가 보고해 오면 할 일에 알려요.
- 설정 프로필은 "VCW 육성" 하나를 모든 게임이 같이 써요 (TRACK마다 따로 복사하던 "육성 1-1"은 이제 안 써요. 다음에 켤 때 타워가 "VCW 육성"으로 돌려요).

## TRACK이 하는 일: 15작 · 계속 키우기 (형 2026-12-26)
- **15작** (처음 값): 15를 찍으면 멈추고 72시간을 기다려요. 자리는 새 캐릭터가 이어받아요. 아래 「모델」의 규칙 그대로예요.
- **계속 키우기**: 15를 찍어도 멈추지 않고 같은 자리에서 이어서 키워요 (상태 `KEEP GOING`, 15를 찍은 때는 남겨요). 이미 15인 WAIT · HOLD · SPARE도 형이 이 TRACK에 앉힐 수 있어요.
- 전체 설정은 TRACK 탭 「만들기 · 설정」(`POST /api/terms/set` `{mode:"15"|"keep"}`), TRACK 하나만 다르게는 시간표의 그 줄(`tracks/edit` `{name, mode:"15"|"keep"|""}`, 빈 값 = 전체 설정대로).
- 15작으로 되돌려도 이미 `KEEP GOING`이 된 캐릭터는 그대로 달려요.
- **교대 (형 2026-12-26 "8시간 3교대로, 7~9시간 사이 랜덤으로 24시간. 15작 할 땐 별개"):** 15작 TRACK은 4교대(A~D, 5:30~6:30 랜덤), 계속 키우기 TRACK은 3교대(A~C, 7:00~9:00 랜덤). 합은 둘 다 24시간이고 날마다 새로 뽑아요. 할 일을 바꾸면 바로 바뀌어요. 규칙은 `public/schedule.js`의 `SHIFT` · `SHIFT3`.
  - 3교대의 D는 대기: 지우지 않고 앉혀 둬요. A~C가 비면(형이 비움 · FINISH · 격리 등) 타워가 다음에 연락할 때 D가 들어가요(이름표는 그대로). 다른 캐릭터와 바꾸려면 그 자리를 비우면 돼요. 새 TRACK은 3개만 모이면 시작해요.
  - 교대는 VCW만 해요. hyeong AIO는 자기 게임 하나만 알아서, VCW가 끄라고 하면 끌 뿐이에요.

## 모델 (형, 2026-12-16)
- **CAR** = 레벨을 가진 하나 (캐릭터). 캐릭터가 없으면 hyeong AIO가 만들어요.
- **COMPONENTS** = CAR를 달리게 하는 심장. 한 시간대에 CAR 하나에게만 가요.
- **RACER** = CAR + COMPONENTS.
- **TRACK** = COMPONENTS 1개 + CAR 4개(자리 A~D)가 UTC 0시(한국 9시)부터 24시간을 나눠 달리는 하루. CAR 하나는 5:30~6:30 랜덤, 넷의 합은 늘 24시간 (계속 키우기는 셋이 7:00~9:00). TRACK은 쉬지 않아요.
- **PC** = TRACK을 여러 개 켜는 단위. 번호는 형이 붙여요. TRACK 이름은 `PC-순번` (예: `1-2`).
- **CAR 상태:** `NEW` → `WAIT` → `RUN` / `HOLD` → `FINISH` → `R.FINISH`, 또는 `KEEP GOING`. 그리고 `SPARE`, `OUT`(영구 격리).
  - (15작 TRACK) NEW가 15를 찍으면 시각을 남기고 TRACK에서 빠져요. 그 TRACK에서 먼저 찍은 4개는 `WAIT`, 그 뒤는 `SPARE`. 빈 자리는 쉬고 있는 NEW가 영구히 이어받아 그 자리의 남은 시간을 달려요.
  - WAIT · SPARE는 15를 찍고 72시간까지 남은 시간을 보여요. WAIT는 72시간 뒤 체크 프로필(레몬 버리기)로 거래 제한을 확인해요 → 풀렸으면 `RUN`(21까지), 아니면 `HOLD`(파란 창의 남은 시간을 기억). SPARE는 체크하지 않아요.
  - RUN이 못 된 자리는 형이 SPARE에서 골라 TRACK에 넣어요 (SPARE를 자리에 넣으면 RUN).
  - `FINISH` = 21 + 목표 퀘스트를 다 끝냄, `R.FINISH` = 서로 다른 COMPONENTS의 CAR 4개가 함께 퀘스트 1개 (손으로), `KEEP GOING` = 15에서 안 멈추고 계속 키우기 (「계속 키우기」 TRACK). 등록할 아이템은 아직 [미처리].
  - **목표 퀘스트 (형 2026-12-26 "한 계정이 결국 세 가지 퀘스트를 해야 하는데 장공(선택) KPQ 넬라 제인"):** KPQ(귀걸이, 21~30레벨에 넷이 함께) · 넬라(커닝시티 의뢰 셋) · 제인은 모두, 장공은 38레벨까지 가야 해서 선택(전체 설정 `settings.gfa`, 캐릭터마다 `want_gfa`). 퀘스트는 hyeong AIO가 하고, 끝냈는지도 hyeong AIO가 읽어 `live.goal`로 보내요. 서버는 `c.goal`에 적어 둬서 게임이 꺼져도 보여요 (`goalSeen`, 한 번 끝낸 것은 그대로, 캐릭터가 바뀌면 처음부터).
    - `RUN`은 21레벨이 넘고 목표를 다 끝내면 저절로 `FINISH`, 자리는 쉬는 NEW가 이어받아요 (`goalCheck`). KPQ 안에서는 나올 때까지 기다려요. 형이 다시 RUN으로 돌리면 그대로 둬요.
    - `KEEP GOING`은 멈추지 않는 상태라 저절로 안 바꾸고 할 일에 「FINISH로」 단추로 나와요. 할 퀘스트의 스위치가 hyeong AIO에서 꺼져 있거나 KPQ를 못 하고 30레벨을 넘기면 그것도 할 일에 나와요.
- **이름표 (형 2026-12-16):** Violet 게임 프로필 이름 = 자리 코드 `TRACK코드-글자` (예: `1-1-A`). 글자는 그 TRACK에 들어온 순서라 A~D 다음에 이어받은 CAR는 `E`, `F` …. 서버가 기억하고, 다르면 타워가 꺼져 있을 때 맞춰요 (TRACK을 지우면 이름표를 떼요).
- **RACER 자동:** PC마다 최대 TRACK 수를 정하면, 서버가 쉬는 COMPONENTS 하나에 남는 CAR(프로필이 있거나 만들 수 있는 NEW)를 A → D로 넣어요. 4개(계속 키우기는 3개)가 다 앉고 모두 프로필이 있으면 그때 달려요 (그 전엔 "모이는 중", 시간표에 없음). 빈자리도 남는 CAR로 채워요.
  - Violet에서 가져오기: 이름 없는 게임 프로필 → CAR `P<프로필 번호>` (계정은 SDK로 못 읽어서), 다른 계정에 붙일 수 있는 프록시 → COMPONENTS. 타워 0.3.0이 보낸 목록으로만.
  - 프록시 · 설정 프로필이 TRACK과 아직 다르면 켜지 않아요 (다른 심장으로 켜지지 않게).
- **고장:** COMPONENTS는 7일 격리되고 `B-월.일` 표시를 달아요 (대체 순서 맨 뒤). 그 순간 달리던 CAR는 `OUT`(영구 격리), 같은 TRACK의 나머지는 관리자 허가까지 멈춰요. TRACK은 쉬고 있는 NEW 4개와 새 COMPONENTS로 바로 다시 시작해요.
- **하루 추가 플레이 (형 2026-12-18 "15레벨 달성 후에도 그다음 날 UTC 이후에는 하루에 10분에서 60분 사이로 플레이를 더하세요"):** 15를 찍은 CAR(WAIT · SPARE · HOLD)는 다음 UTC 날부터 하루 한 번, 10~60분 랜덤으로 더 달려요. 15를 찍고 72시간이 될 때까지만이에요 ("추가플레이도 72시간이 될 때까지만"). 마지막 날은 그 전에 다 끝나는 교대에만 넣고, 없으면 쉬어요.
  - 자기 TRACK에서, 교대가 바뀌는 첫머리에 끼워요. COMPONENTS는 한 번에 CAR 하나라 겹치지 않고, 그 자리 CAR가 그만큼 늦게 시작해요 (켜고 들어가는 시간 3분은 따로 더함).
  - 언제 · 몇 분은 날짜와 CAR로 정해져요 (`public/schedule.js` `EXTRA` · `addExtras`). 한 교대에서 3시간까지만 쓰고, 넘치는 CAR는 그날 쉬어요.
  - 15를 찍은 뒤 고장으로 새로 짠 TRACK의 CAR, 확인 필요 · 허가 대기 · 체크 중인 CAR는 빼요.
- **새 캐릭터는 PC마다 1분~2분 30초에 하나씩 (형 2026-12-19, 12-18에는 모든 PC를 합쳐 5분):** 아직 한 번도 안 들어간 CAR(레벨 0)는 PC마다 하나씩 켜고, 다음 간격은 켤 때마다 1분~2분 30초 사이에서 랜덤이에요. 같은 때 시작하면 같은 길을 같이 걸어서 한 맵에 몰려요. 키우던 캐릭터는 바로 켜요.
- **켜기 재시도 (형 2026-12-17):** 차례인 CAR가 꺼져 있으면 5분마다 다시 켜요 (한 차례에 3번, 켤 때마다 새 key). 10분 넘게 켜져 있었으면 잘 된 걸로 보고 횟수를 0으로. 3번 다 안 되면 `확인 필요`.
- **Violet 자동 다시 켜기 (2026-12-26 바뀜):** hyeong AIO의 「바이올렛 자동 재실행」(옛 이름 「게임 자동 재시작」)이 켜는 설정이에요. 차례인 동안은 그대로 둬서 튕긴 게임이 스스로 다시 켜지고(최근 일에 "다시 켜짐"), 차례가 아니거나 끌 게임은 타워 0.3.1이 그 설정을 끄기보다 먼저 꺼요 (VCW가 끈 게임이 되살아나면 심장이 겹쳐서).
- **KPQ 탭 (형 2026-12-26 "KPQ 했는지 안 했는지를 표기하고, 했으면 그 탭에서 빼고, 안 한 애들끼리 묶어서 내가 시키면 하게, 자동은 현재 하던 대로"):** 모이고 도는 방법은 hyeong AIO의 자동 파티 그대로고, 여기서는 누구를 보낼지만 정해요.
  - 표: 21~30레벨에서 KPQ 퀘스트를 안 끝낸 캐릭터만 (안 함 · 하는 중). 끝내면 저절로 빠져요.
  - 네 명씩 묶기: 지금 갈 수 있는 캐릭터를 레벨이 높은 순서로 넷씩(30을 넘기면 못 하니까), 월드가 다르면 따로. 표에서 직접 골라 보내도 돼요. 네 명이 안 되면 끝낸 캐릭터가 모자란 수만큼 도와요 (형 "모자랄 때만 돕기").
  - 팀은 네 명이 모두 끝내면 저절로 끝나요. 한 명이 꺼지면 나머지는 사냥하다가 다시 모이고, 한 명이 30레벨을 넘기거나 격리 · FINISH · 삭제되면 팀이 끝나요. 「다시 모으기」는 같은 넷을 새로, 「그만」은 KPQ 안이어도 나와서 사냥으로.
  - 자동: 「자동 켬」 = 게임마다 스위치를 안 켜도 21~30레벨이 알아서 넷씩, 「자동 끔」 = 묶어 보낸 넷만, 「게임마다 설정대로」(처음 값) = 게임 안의 KPQ 스위치대로.
  - 묶어 보낸 캐릭터는 목표를 다 끝내도 팀이 끝날 때까지 `FINISH`로 안 바꿔요. 보고 형식 0.8.0부터 돼서, 옛 루아 파일은 「옛 루아 파일」로 나와요. VCW가 꺼진 게임을 켜서 모으지는 않아요.
- **덤브 탭 (형 2026-12-26 "사냥모드 · 관종모드 · 수다모드가 랜덤으로", "대사를 vcw에 저장해 놓고 불러오는 건 어때요"):** 언제 무엇을 할지는 hyeong AIO가 정해요. 여기서는 말을 모아 두고, 무엇을 했는지 적어 두고, 지금 모드를 바꾸라고 시키기만 해요 (`talk/store.js`).
  - 대사 창고 `talk/lines.txt`: 상황 40가지 + 이야깃거리 57가지, 펼치면 서로 다른 말 8,616개. `{a|b|}`는 그중 하나, `$exp` 같은 자리는 진짜 값. hyeong AIO 파일에도 같은 것이 붙박이로 들어 있어서, 여기의 판이 다를 때만 새로 받아 가요 (15초 보고의 `tv`).
  - 형 대사: 한마디(어떤 때) 또는 주고받는 이야기(꺼내는 말 + 대답). 창고의 말과 섞여요. 자판으로 칠 수 있는 글자만, 50자까지. 채널 부탁으로 들릴 말(cc · channel · ks)은 못 넣어요.
  - 배운 말: 게임에서 남들이 전체 채팅으로 한 짧은 말. 서로 다른 두 사람이 한 말만 쓰고, 이름 · 욕 · 사고파는 말 · 부탁 · 내 캐릭터가 한 말은 버려요. 말한 사람은 이름 대신 숫자만 와요. 지운 말은 다시 안 배워요. 한 시간에 한 번 묶어서 나눠 줘요.
  - 덤브 일지: 캐릭터가 한 말 · 표정 · 마을에서 논 것 · 모드. `DATA_DIR/talk/YYYY-MM-DD.jsonl`(한국 날짜)에 14일. 최근 7일을 더한 순위도 보여요.
  - 지금 바로: 모두 또는 고른 캐릭터를 관종 · 수다 · 사냥모드로 (5분~2시간). 전체 빈도는 조용히(절반) · 보통 · 많이(1.6배).
  - 다른 내 캐릭터가 30분 안에 한 말(`said`)을 알려 줘서 같은 말이 겹치지 않아요. 사냥모드인 캐릭터에는 안 보내요.
- **묶어 보낸 네 명은 KPQ 퀘스트를 끝낼 때까지 켜 두기 (형 2026-12-26 "그거까진 하고 꺼야죠"):** 차례가 끝나도 그 자리의 차례를 이어 달려요(`c.kpq_over`, `kpqStay`, `S.running`). 차례 안에서처럼 튕기면 다시 켜고, 같은 자리의 다음 CAR는 그만큼 늦게 시작해요. 끝나는 때: 네 명이 모두 끝냄 · 한 명이 30레벨을 넘김 · 「그만」 · 꺼 둠 · 확인 필요 · 넷 가운데 누가 30분 넘게 못 들어옴(`VCW_LATE_MS`). 화면에는 바뀌는 시각 자리에 「KPQ까지」로 나와요.
- **KPQ 중이면 기다렸다 끄기 (2026-12-26):** 알아서 모인 KPQ는, 차례가 끝나도 hyeong AIO가 KPQ를 하는 중이면 끝날 때까지(길어도 30분) 기다렸다 꺼요. 다음 CAR는 그동안 기다려요 (`late`, `VCW_LATE_MS`).
- **끄기 · 맞추기 · 이름 바꾸기 다시 보내기:** 아직 필요하면(안 됐음 · 타워가 못 받음 · 했는데도 그대로) 1분, 2분 … 10분 간격으로 새 key로 다시 보내요. 끄기가 한 번 안 되면 다음 CAR가 못 켜지던 것을 막아요.
- **확인 필요 → 격리 (형 2026-12-17):** 로그인 화면의 파란 창은 hyeong AIO · 체크 루아(0.2.0)가 글만 읽어 보내요 (누르지 않음). 서버 설정의 격리 문구와 맞으면 계정 정지로 보고 격리, 아니면 `확인 필요`. 격리 = CAR `OUT`, COMPONENTS 7일, 같은 TRACK 허가 대기, TRACK은 다른 COMPONENTS와 쉬는 CAR로 다시 채움. 확인 필요 · OUT인 CAR가 켜져 있으면 타워가 끄고 워커도 멈춰요. 고장 탭에서 `다시` · `격리`를 사람이 눌러요. 격리 문구는 서버 설정에만 (리포에 안 넣음).
- **격리 해제일 확인 (형 2026-12-18 "격리된 계정은 격리된 프록시로 격리 해제일에 한 번 더 체크하고, 영구정지면 아예 삭제까지"):** `OUT`인 CAR는 COMPONENTS 격리가 풀리는 날(정지가 더 길면 풀리고 5분 뒤) 그때 쓰던 COMPONENTS로 딱 한 번 켜서 로그인해 봐요 (`server.js` `recheckTick`).
  - 로그인됨 → 바로 끄고 `허가 대기` (형이 정함). 풀리는 때가 적힌 정지 → 그때 다시 확인. 영구정지 → 타워 0.4.0이 Violet 프로필을 지우고, 목록에서 없어지면 VCW에서도 지워요 (고장 기록은 남음). 아무 답이 없음 · 켜지 못함 → 안 지우고 고장 탭에서 물어봐요.
  - 처음 보는 안내 글은 형이 「영구정지 맞음, 지우기」를 눌러야 지워요. 누르면 그 글의 지문(이름 · 숫자 · 이메일을 뺀 글자, `settings.perm`, 서버 볼륨에만)을 기억해서 똑같은 글이면 그다음부터 묻지 않고 지워요.
  - 확인이 끝날 때까지 그 COMPONENTS는 다른 TRACK에 안 줘요. 모든 PC를 합쳐 한 번에 하나, 켜기는 그 CAR의 PC 에이전트로, 설정 프로필은 육성 프로필로 (TRACK의 자기 프로필은 지금 다른 봇이 쓰고 있어서).
- **스스로 꺼짐 (형 2026-12-17):** 켜져 있던 게임이 VCW가 끄지 않았는데 꺼지면 최근 일에 "게임이 꺼짐 (켜진 지 N분)"을 남기고, 그 CAR 차례면 1분 30초 쉬었다 다시 켜요 (형의 인계 한계). 켠 지 10분 안에 꺼지면 켜기 재시도 규칙(5분 · 3번)이 그대로예요. CAR의 `다시`를 누르면 기다리지 않아요.
- **캐릭터 하나 끄기 · 켜기 · 껐다 켜기 (형 2026-12-18):** MAIN의 자리(A~D)나 전원 버튼, 어느 탭에서든 캐릭터 이름을 누르면 그 캐릭터만. 끄기는 「켜기」를 누를 때까지 꺼 두고(`c.off`) 그 차례에는 TRACK이 쉬어요. 껐다 켜기는(`c.kill`) 꺼진 게 보이면 1분 30초 뒤 다시 켜요. API는 `cars/power { name, what: off | on | restart }`, 여럿은 `{ names, what }` (RACER 탭에서 골라서 한꺼번에). 끄기는 타워가 `core.game_profiles.terminate`로 게임 밖에서 닫고, 워커가 살아 있으면 워커도 스스로 꺼요. 10분 넘게 안 꺼지면 "안 꺼짐"으로 알려요.
- **문제가 있는 게임은 저절로 껐다 켜기 (형 2026-12-18 "제가 일일이 하지 않게끔"):** 차례인 게임이 켜져 있는데 7분 동안 루아가 안 켜짐 / 10분 동안 연락 없음 / 15분 동안 로그인 화면 / 20분 넘게 hyeong AIO가 오류로 멈춤이면 그 게임만 껐다 켜요(`sickOf` · `fixSick`). 한 PC에서 3분에 하나씩, 2시간 안에 세 번 해도 또 그러면 "확인 필요". 한 PC에서 셋 이상이 같이 이상하면 40분까지 기다리고(12-18 오전에 10개가 같이 12~25분 걸렸다 스스로 들어감), 그 PC의 워커가 모두 조용하거나 들어가 있는 게임이 하나도 없으면 안 건드려요. 서버가 다시 켜졌거나 인터넷이 끊겼던 시간은 안 세고, "자동 끄기 멈춤"이면 쉬어요. 경험치만 안 오르는 봇은 통계 탭의 제안에만 나와요. 형이 Violet에서 직접 켠 게임(`byHand`)은 차례인 동안 "확인 필요"여도 안 끄고, 들어가면 확인 필요가 풀려요. hyeong AIO가 Violet 휴식 · 취침 · 하루 한도 때문에 로그인을 일부러 미루는 것(`hold`)과 F8 멈춤 · 사냥 꺼짐은 그대로 둬요.
- **새 캐릭터 순서 (12-18):** 새 캐릭터를 하나씩 켤 때 TRACK 번호순이 아니라 오래 기다린 것부터.
- **행동 기록 (형 2026-12-17):** 맵 이동 · 게임 단계 · NPC 대화 · 알림창 · 창 · 레벨 업 · 죽음 · 큰 피해(HP 50% 아래) · 회피 동작(사람 수만) · 1분 기록(레벨 · 경험치 · 메소 · HP/MP · 번 메소/경험치)을 바뀔 때만 적어 15초 보고에 붙여요 (요청 수는 그대로, 회피 동작만 바로). 서버는 시각을 서버 시계로 맞춰 `logs/YYYY-MM-DD.jsonl`(한국 날짜)에 3초마다 붙이고, 지난 날짜는 `.jsonl.gz`로 압축, 30일 보관. 게임이 꺼지면 그 CAR의 마지막 2분을 최근 일의 "게임이 꺼짐"에 붙여요. 회피 동작은 최근 일에. PC 탭의 「받기」에서 날짜별로 받고, 끄면(`logs/set {on:false}`) 워커가 안 보내요. 다른 사람 이름 · 채팅(초대 · 거래 알림창 글 포함)은 안 적어요. 사냥 · 메소 · 성장 통계용.
- **루아 다시 올리기:** 타워 · 체크가 보낸 버전이 리포 `lua/`의 버전과 다르면 MAIN 할 일에 보여요.
- **형이 따로 켠 게임:** 자리에 없는 프로필이 켜져 있으면 TRACK에 넣지 않아요.
- **최근 일:** 켜기 · 끄기 · 15 · 확인 필요 · 격리 · 만들기 · 타워 끊김을 `events`에 남기고 MAIN에 보여요 (최근 1000개 보관 · 화면엔 200개, 계정 이메일은 안 남김).

## 켜기는 에이전트 (형 2026-12-17)
- **에이전트가 켜요:** PC마다 에이전트가 Violet 웹에서 그 PC 컴퓨터의 프로필 카드 Launch를 눌러요.
- **조건:** 에이전트가 30초 안에 연락했고, Violet 로그인이 돼 있고, 컴퓨터가 온라인일 때만이에요. 아니면 예전처럼 타워가 켜요.
- **왜 바꿨나:** 타워의 SDK 켜기는 그 게임이 도는 PC에서만 돼요. 12-17 09:36에는 아무도 안 건드렸는데 그 연결이 끊겨 `no_computer`가 났어요.
- **타워가 계속 하는 일:** 계정 전체로 되는 일이에요. 목록, 만들기·고치기·이름, 끄기, 그리고 설정 프로필을 바꿔 켜는 체크 켜기.
- **답이 없을 때:** 넘긴 켜기에 답이 없으면 안 된 것으로 봐요(받고 90초, 못 받고 30초). 그 뒤는 늘 쓰던 재시도 규칙(5분마다 3번)이에요.
- **같은 번호가 둘일 때 (12-18, 에이전트 0.1.5부터):** PC 2에 PC 1용 키트가 깔려 둘이 번갈아 연락한 일이 있었어요. 에이전트는 켤 때마다 새 `id`를 보내고, 둘이 번갈아 오면 최근 일 · PC 카드 · PC 탭에 경고가 떠요. 상태와 켜기는 먼저 연락하던 쪽 것만 써요. 0.1.4 이하 둘은 구별하지 못해요
- **정지 확인 (에이전트 0.1.6부터, 12-18 2-3-B):** 루아가 먼저 멈추면 로그인 파란 창 글이 안 와요. 에이전트가 Violet 목록에서 정지된 줄을 읽어 보내면(`stopped`), VCW가 바로 격리하고 TRACK을 새 COMPONENTS · 새 CAR로 다시 시작해요. 10분에 5개를 넘으면 자동 격리를 멈추고 "확인 필요"로 둬요. 낡은 에이전트는 PC 카드에 "새 버전으로 바꿔 주세요"가 나와요
- **Firefox 창이 닫히면 (0.1.5부터):** 에이전트가 스스로 다시 열어요. 세 번 못 열면 멈추고, 헬퍼가 에이전트를 다시 켜요
- **화면과 최근 일:** PC 카드와 PC 탭에 에이전트 상태와 최근 기록 줄이 보여요. 최근 일에는 연락, 로그인 풀림, 오프라인, 끊김(2분)이 남아요.

## 총괄 타워 하나 (형 2026-12-17)
- **타워는 하나만 둬요 (PC 1).** 1분 안에 연락한 타워 중 번호가 가장 작은 것이 총괄이에요.
- **총괄이 맡는 PC:** 자기 PC와, 자기 타워가 없는 PC 전부예요. 그 PC의 TRACK도 총괄이 다뤄요. 목록, 만들기·고치기·이름, 끄기, RACER 자동이 다 계정 전체로 되기 때문이에요.
- **켜기:** 다른 PC의 켜기는 그 PC의 에이전트에게만 가요. SDK 켜기는 타워가 도는 PC에서만 되니까요.
- **에이전트가 없을 때:** 그 PC는 켜지 않고 기다려요. 켜기 횟수를 세지 않아서 "확인 필요"가 붙지 않아요. 최근 일에 한 번 남고, PC 카드에 "에이전트가 없어서 켜기를 기다려요"가 보여요.
- **체크 켜기:** 설정 프로필을 바꿔 켜야 해서 타워가 자기 PC에서만 해요.

## 새 PC 설치 · 헬퍼 (형 2026-12-17)
- **구조:** 형(관리자) → 총괄 Claude Code (형 PC) → PC마다 서포터 Claude Code → 에이전트.
- **설치 키트:** PC 탭의 그 PC 줄에서 「설치 키트 받기」로 `GET /api/kit?pc=N`을 받아요. 번호가 없으면 주지 않아요. 「받기」에는 두지 않아요 (번호를 잘못 깔지 않게). zip을 풀고 `INSTALL.cmd`를 두 번 누르면 돼요.
  - 프로그램: VC++ 2013 · 2015-2022, Nexon 런처, FixPing, Discord, 리모트티(창을 띄움)
  - 파일: Violet 런처 `battlement.zip`, MapleTile, 24122024
  - 그 밖에: Python 3.12, Playwright Firefox, 에이전트, 헬퍼, Claude Code, 시작 프로그램 등록
  - 설치 파일은 회사 서명이 맞을 때만 깔아요. 받는 주소는 공식 주소가 먼저이고, 안 되면 VCW `/dl`이나 V1 리포를 써요.
  - 파일: `kit/` (`setup.ps1`은 UTF-8 BOM)
- **헬퍼** (`helper/`, Python 표준 라이브러리만):
  - `helper_watch.py`는 1분마다 `POST /api/helper/tick`을 보내요. 에이전트가 꺼져 있으면 켜요. 에이전트는 pid 파일이 있어서 둘이 뜨지 않아요.
  - 서포터(`claude -p`)를 깨우는 때: 30분 안에 3번 꺼짐, 켜져 있는데 5분째 연락 없음, 총괄의 「서포터 깨우기」(`POST /api/helpers/wake`). 30분에 한 번까지예요.
  - 서포터의 답은 `POST /api/helper/report`로 최근 일과 PC 카드에 올라가요. 토큰은 가려요.
  - Violet 로그인 풀림은 에이전트가 Discord로 한 번 해 봐요 (`agent/README.md`). 서포터는 깨우지 않아요.
- **저절로 새 버전** (형 2026-12-18 "너무 번거로운데요", 헬퍼 0.2.0부터):
  - 배포된 `agent/vcw_agent.py` · `helper/helper_ctl.py`의 `VER`가 PC의 것보다 높으면, 헬퍼가 파일을 받아(`POST /api/helper/files`) 바꾸고 다시 켜요. **파일을 고치면 VER도 꼭 올려요.**
  - 한 번에 한 PC만 해요. 켜기를 넘긴 동안에는 안 해요. 게임 · Violet 로그인 · 그 PC의 설정(`vcw_agent.json`, `helper.json`)은 그대로예요.
  - 새 에이전트가 VCW에 연락하지 못하면 예전 파일(`backup/`)로 되돌리고 알려요. 그러면 다른 PC도 멈춰요. 다음 배포 때, 또는 PC 탭 「다시 업데이트」로 다시 해요.
  - 새 헬퍼는 VCW의 답을 받은 뒤에만 예전 헬퍼의 자리를 넘겨받아요. 못 하면 예전 헬퍼가 되돌리고 계속 돌아요.
  - PC 탭 「에이전트 다시 켜기」: 1분 안에 헬퍼가 껐다 켜요.
  - 헬퍼가 0.2.0보다 예전인 PC는 「업데이트 받기」(`GET /api/update?pc=N`, `.cmd` 하나)를 한 번 더블클릭해요. 다른 PC 번호의 파일이면 아무것도 안 바꿔요.
  - 서포터 규칙은 `helper/CLAUDE.md`, 허락된 명령은 `helper/claude-settings.json`(키트 안에서는 `.claude/settings.json`)이에요. 허락된 명령: `helper_ctl.py` status · log · restart, tasklist. 파일 고치기는 막혀 있어요.
  - 시험: `python helper/test_helper.py`

## 새 캐릭터 직업 (형 2026-12-20, 2026-12-26 hyeong AIO에 맞춤)
- hyeong AIO가 하는 직업은 스피어맨 · 파이터 · 어쎄신 · 시프 넷이에요. Violet에서 "VCW 육성"을 복사해 `VCW 육성 시프`처럼 이름 짓고 hyeong AIO의 직업만 바꾸면, 캐릭터가 아직 없는 CAR가 자리에 앉을 때 서버가 비율대로 한 번 뽑아요 (`job_k`, 안 바뀜).
- 비율은 TRACK 탭 「새 캐릭터 직업」(`POST /api/jobs/set` `{jobs:{시프:2}}`, 0 = 안 뽑음). 직업 프로필이 하나도 없으면 모두 "VCW 육성"으로 만들어요.
- 실제 직업이 다르면 게임 쪽에 맞추고 최근 일에 알려요.

## 맵 자료
- MAP 탭은 **보기만** 해요: 봇이 지금 있는 맵, 최근 7일 효율, 봇마다 하는 일, 맵 찾기. 어디서 사냥할지는 hyeong AIO가 정해요.
- `public/data/maps.json`(이름 · 길 · 몹) · `public/data/geo.json`(모양). `node tools/build-maps.js`로 만들어요. 맵 · 길은 GENESYS 지도 자료, 그림은 maplestory.io 게임 파일(옛 버전 1.2), 몹 능력치는 공개 저장소 `Bromelda/maplestory-classic-database`, 몹 수는 12-18에 ms-classic.com(v3.1.0)과 맞대서 고쳤어요. 자료에 없는 맵은 번호로 나와요.

## 화면
- **시간은 모두 한국 시간** (형 2026-12-17): 위 시계 · 최근 일 · 24시간 막대 · 러닝 시간 · 하루 시작 · `B-월.일`. 시간표 계산과 사본 폴더 이름(`YYYY-MM-DD`)은 UTC 그대로.
- **CAR 이름은 Violet 프로필 이름** (형 2026-12-17): 자리 이름표(1-1-A) → Violet 프로필 이름 → 서버 이름(`P<번호>`). 서버 안의 키는 `P<번호>` 그대로고, CAR 찾기는 셋 다 돼요. 최근 일에서는 이메일을 가려요.
- **탭 9개** (형 2026-12-19 "질질 나열되지 않게, 같은 기능이면 병합"으로 10개 → 7개, 2026-12-26 KPQ · 덤브). 주소는 `#탭/칸`, 예전 주소(`#car` · `#comp` · `#dl`)도 열려요.
  - MAIN: 지금 숫자 · 할 일 · CAR와 TRACK이 하는 일, 지금 맵 · PC별 TRACK · 최근 일(종류로 거르기 · 글 찾기)
  - TRACK: 시간표(한 줄에 하나, 누르면 펼쳐서 고치기) | 만들기 · 설정(15작 · 계속 키우기, 자동 TRACK, 하루 시작, 새 캐릭터 직업)
  - RACER: CAR | COMPONENTS | Violet 프로필(현황, 가져오기, 이름표) | 도구
  - KPQ: 묶어 보내기 · 덤브: 캐릭터(성격 · 지금 모드 · 순위) | 일지 | 대사(창고 · 형 대사 · 배운 말)
  - MAP: 지금 맵 | 봇마다 | 맵 찾기 · 통계: 하루 통계 | 이동 · 사냥 시간 | 제안
  - 고장: 할 일(확인 필요 · 허가 대기 · 격리 확인 · PC 문제를 한 목록으로) | 격리된 계정 | 고장 기록 | 격리 문구 · PC: PC | 새 PC 설치 | 받기(예전 DOWNLOAD, 행동 기록)
- **표는 모두 제목을 눌러 정렬** (`ui.js`의 `grid`): 한 번 더 누르면 반대로, 빈 값은 늘 맨 아래, 고른 순서는 그 브라우저에 남아요. 캐릭터 하나의 끄기 · 켜기 · 레벨 · 상태는 어느 탭에서든 이름을 누르면 나오는 창 하나에서. `/` 또는 Ctrl+K로 캐릭터 · TRACK · 맵 · 화면 찾기.
- **글 쓰는 법** (형 2026-12-18): 맵 이름은 영문명, 봇 수는 숫자만 색으로(초록 사냥 중 · 주황 봐 줄 것 · 회색 그 밖), 뜻이 애매한 말 옆에는 짧은 설명 한 줄.
- **통계 탭의 이동 · 사냥 시간** (형 2026-12-19 "이동 = 시간 = 돈/경험치"): 맵 하나에 머문 시간을 사냥 · 이동 · 상점 · NPC · 멈춤 넷으로 나눠서 날짜 · 캐릭터 · 레벨 묶음(1~9 · 10 · 11~)마다 더해요 (`stats.js`의 `clock`, `stats.json`에 60일). 화면은 최근 7일의 봇별 · 레벨별과 모든 날짜.
  - 사냥 = 몹이 있는 맵에 1분 30초 넘게 있으면서 경험치가 오른 머묾 · 멈춤 = 경험치도 맵도 3분 넘게 그대로 · 상점 · NPC = 사냥하지 않은 맵에서 창이 열린 시간 · 이동 = 나머지(채널 바꾸기 포함). 처음 켤 때 한 번 쌓인 행동 기록으로 채워요 (`tv`).
- **통계 탭의 제안** (형 2026-12-18 "빼는 건 내가 하되 제안 탭을 만들어서 늘 생각하고"): 서버(`stats.js`)가 행동 기록을 날마다 맵별 · 캐릭터별로 더해서 `stats.json`에 60일 남겨요 (파일이 없으면 행동 기록 30일치로 되살려요).
  - 제안: 경험치가 오래 안 오르거나 응답 없는 봇 · 모자란 캐릭터 · 최근 7일에 5번 넘게 죽은 맵. 사냥터는 hyeong AIO가 골라서 맵을 넣고 빼는 제안은 없어요. **저절로 바꾸는 것은 없고** 숨기기는 7일.
  - 효율(경험치/시간)은 10레벨부터, 같은 맵에 이어 있던 시간만 세고 경험치가 3분 넘게 안 오른 시간은 빼요. 15레벨 최단 기록은 1레벨부터 기록된 캐릭터끼리 게임한 시간으로.
첫 화면의 로고를 다섯 번 누르면 들어가요. `OPEN_ACCESS=1`이면 토큰 없이, 아니면 `API_TOKEN`을 물어봐요.

## 파일
- `server.js` : Node 서버. 정적 화면(`public/`)과 API
- `public/schedule.js` : 하루 TRACK 스케줄 규칙 (서버 · 화면이 같은 파일)
- `public/index.html`(틀) · `style.css`(모양) · `dash.js`(자료 · 로그인) · `ui.js`(공통 부품, 정렬되는 표) · `main.js` · `track.js` · `racer.js` · `map.js` · `kpq.js` · `dumb.js` · `report.js`(통계) · `fault.js` · `pc.js` · `app.js`(탭 이동 · 찾기, 마지막에 부름) : 화면
- `stats.js` : 하루 통계 · 이동과 사냥 시간 · 제안 계산
- `talk/` : 덤브액션 대사 (`lines.txt` 창고 · `bank.js` 읽기와 검사 · `store.js` 나눠 주기, 형 대사, 배운 말, 일지). `lines.txt`를 고치면 `npm test`가 칠 수 없는 글자와 못 알아듣는 말을 잡아요
- `public/data/` : 맵 자료 (`tools/build-maps.js`로 만듦)
- `lua/` : 타워 · 체크 루아 (토큰 칸은 비워 둠). hyeong AIO는 여기 없어요
- `agent/` : VCW 에이전트 (켜기 담당, Python + Playwright Firefox). 자세한 것은 `agent/README.md`, 시험은 `python agent/test_agent.py`
- `helper/` : 헬퍼 (감시 스크립트 + 서포터 Claude Code 규칙), `kit/` : 새 PC 설치 키트 (INSTALL.cmd · setup.ps1 · README.txt)
- `test/vcw.test.js` · `test/talk.test.js` : `npm test` · `test/lua-fake.js` : 타워 · 체크 루아를 가짜 게임으로 `npm run test:lua`

## 데이터
`DATA_DIR`(Railway 볼륨 `/data`)에 `pcs.json`, `cars.json`, `components.json`, `tracks.json`, `faults.json`, `settings.json`, `events.json`, `talk.json`(형 대사 · 배운 말 · 빈도), 덤브 일지 `talk/`.
처음 뜰 때 `_schema`가 3이 아니면 예전 파일을 지우지 않고 `DATA_DIR/legacy-v<옛 번호>-<시각>/`으로 옮긴 뒤 빈 데이터로 시작해요.
CAR 비밀값과 COMPONENTS 아이디 · 비번은 서버에만 있고 화면(`/api/all`)으로는 안 나가요.
하루 한 번(UTC 날짜마다) `DATA_DIR/backups/YYYY-MM-DD/`에 사본을 7일치 남겨요. `backup/restore {day}`로 그날로 되돌리면 지금 것은 `backups/before-restore-<시각>/`에 먼저 남겨요 (3개까지).

## API (`OPEN_ACCESS`가 아니면 `Authorization: Bearer <API_TOKEN>`)
- `GET /api/all` : 전체 + 오늘 `schedule` (화면이 1분마다) · `GET /api/live` : 최근 3분 안에 소식이 온 CAR만 (화면이 15초마다, 전체의 약 14분의 1) · `GET /api/schedule` : 오늘 구간(ms) · `GET /api/terms` · `GET /health` · `GET /api/logs` : 행동 기록 날짜 목록 · `GET /api/logs/YYYY-MM-DD` : 그날 기록 파일 · `GET /api/report/YYYY-MM-DD`(또는 `today`) : 하루 통계와 제안 · `GET /api/report/time` : 이동 · 사냥 시간 · `POST /api/report/hide` `{id}` 제안 7일 숨기기, `{all:true}` 다시 보기
- `POST /api/pcs/upsert` `{rows:[{no, memo, _from?}]}` · `pcs/delete` `{names}`
- `POST /api/cars/upsert` `{rows:[{line:"이름:비밀값"}]}` · `cars/delete` · `cars/state` `{names, state}` · `cars/level` `{name, level}` · `cars/check` `{name, result:"RUN"|"HOLD", left:"167:48:04"}` · `cars/permit` `{names}`
- `POST /api/components/upsert` `{rows:[{line:"A:B:C:D"}|{line:"A:B"}|{name, quarantine_until, b_mark, grade}]}` · `components/delete`
- `POST /api/tracks/build` `{pc, count}` · `tracks/edit` `{name, pc?, component?, mode?}` · `tracks/seat` `{track, seat:"A"~"D", car}` · `tracks/delete`
- `POST /api/faults/report` `{track | component, car?, why?}`
- `POST /api/terms/set` `{start?: 0~23, mode?: "15"|"keep"}` : 하루 시작 · 전체 할 일
- `POST /api/auto/set` `{pc, max}` : RACER 자동 (0 = 끔) · `racer/import` `{what:"profiles"|"proxies"}` : Violet에서 가져오기
- `POST /api/cars/checkrun` `{names}` : 체크 프로필로 한 번 켜기 · `cars/retry` `{names, what:"make"|"launch"|"check"}` : 안 된 만들기 · 켜기를 사람이 한 번 더 (launch는 횟수 · 확인 필요도 지움)
- `POST /api/backup/restore` `{day:"YYYY-MM-DD"}` : 그날 사본으로 되돌리기 (`/api/all`의 `backups`에 있는 날)
- `POST /api/cars/quarantine` `{names, why?}` : 격리 (위와 같음) · `quarantine/words` `{words:[...]}` : 격리 문구 (3글자 이상, 대소문자 무시)
- `POST /api/cars/recheck` `{name, what:"delete"|"again"}` : 격리 해제일 확인에서 물어본 CAR를 영구정지로 보고 지우기 / 다시 확인
- 루아 (`OPEN_ACCESS`여도 늘 `Authorization: Bearer <LUA_TOKEN>` 필요, 타워가 받는 일에 계정 비번이 있어서):
  - `POST /api/lua/tower` : 타워(PC마다)가 프로필 · 프록시 · 켜진 게임을 보내고 할 일(create · update · rename · launch · terminate · norelaunch · delete)을 받아요. delete(영구정지로 확인된 계정의 프로필)는 타워 0.4.0부터, 번호와 이름이 둘 다 맞고 꺼져 있을 때만. 같은 key는 한 번만 (다시 할 땐 새 key). 만들기 · rename은 타워 0.3.0부터, norelaunch(VCW CAR 프로필의 Violet 자동 다시 켜기 끄기, 켜져 있어도)는 0.3.1부터. 이미 꺼진 게임 끄기(not_running)는 된 것으로
  - `POST /api/lua/worker` : hyeong AIO의 보고(15초마다, 주소는 옛 워커 때 그대로). 받는 것: `{profile_id, v, by, stage, doing, level, meso, map, ch, w?(월드), char, job, pl, sx, pt, pb, hold?:{reason, left}, say?:[…], trade?:{s, left}, live?:{s, due, hop, mv, hp, mp, xp, rate, bag, q, gfa, kpq, kpq_last, set}, tv?(대사 판), dumb?:{who, mode, left, day, lol, emo, key, town, pal, chat, run, notes:[{n, ago, ko, m}]}, heard?:[{t, a?, by}], box?, log?, now?}`. 답은 `{cmd:"run"|"stop", why?, note?, rec, kpq?:{did:[…], off:[…], held?:[…], go?, team?:{id, ch, names:[넷]}}, near?:[{name, level, map, ch}], talk?:{v, base?, extra:{say, talk}}, dumb?:{rate, go?:{id, mode, min}}, said?:[…]}`뿐이에요 (차례 끝 · 15작의 15 · 허가 대기 · 확인 필요 · OUT이면 stop). `kpq`는 게임끼리 못 보는 것만: KPQ 퀘스트를 끝낸 캐릭터(did)와 KPQ를 꺼 뒀거나 100초 넘게 소식이 없는 캐릭터(off), 21~30레벨만. 누가 갈지는 hyeong AIO가 정해요 (안 끝낸 캐릭터가 네 명이 안 될 때만 끝낸 캐릭터가 도와요, 형 2026-12-26). `near`는 같은 월드 · 같은 맵에 45초 안에 소식이 있던 내 캐릭터예요: 서로를 남으로 안 보고 파티를 맺거나 채널을 나누게 알려만 줘요(정하는 것은 hyeong AIO)
  - `POST /api/lua/check` : 체크 결과 RUN / HOLD(남은 시간) / NO_LEMON / ERROR / BOX(로그인 파란 창 글)
- `POST /api/agent/tick` : 에이전트 연락 (루아 토큰 필요). 보내는 것: `{pc, v, id, computer, login, online, note, results:[{key, car, ok, error}], log}`. 받는 것: `{ops:[{op:'launch', key, car, profile, label}]}`. 한 번 준 켜기는 다시 안 줘요
- `GET /api/agent?pc=N` : VCW 에이전트 zip. 루아 토큰과 PC 번호가 들어 있어요. 형 결정으로 받을 때 토큰을 묻지 않아요
- `GET /api/agent/hub` : 예전 허브용 에이전트 (레거시)
- `GET /api/kit?pc=N` : 새 PC 설치 키트 zip. 에이전트 받기처럼 토큰을 묻지 않아요
- `POST /api/helper/tick` : 헬퍼 연락 (루아 토큰 필요). 보내는 것: `{pc, v, alive, starts_30m, claude}`(`peek: true`면 보기만). 받는 것: `{agent:{v, ago_s, login, online, ready, lost, note}, wake?}`
- `POST /api/helper/report` : 서포터 보고 `{pc, why, text}` (루아 토큰 필요)
- `POST /api/helper/files` : 그 PC에 넣을 새 파일 `{pc}` → `{agent:{이름: base64}, helper:{…}}` · `POST /api/helper/done` : 다시 켜기 · 업데이트 결과 `{pc, what, ok, text}` (루아 토큰 필요)
- `GET /api/update?pc=N` : 업데이트 파일 `.cmd` 하나 (토큰 없음, 안에서 키트를 받아요)
- `POST /api/helpers/wake` : 서포터 깨우기 `{pc, why}` · `helpers/restart` `{pc}` : 에이전트 다시 켜기 · `helpers/update` `{pc}` : 안 된 업데이트 다시 (화면에서)
- `POST /api/kpq/set` `{auto?:"on"|"off"|"aio", ch?:3~9}` : KPQ 자동 · 모일 채널 · `POST /api/kpq/send` `{names:[CAR 1~4]}` : 묶어 보내기(모자란 자리는 끝낸 캐릭터) · `POST /api/kpq/again` `{id}` · `POST /api/kpq/stop` `{id}`
- `GET /api/talk` : 덤브 탭 자료 · `GET /api/talk/bank` : 대사 창고 · `GET /api/talk/YYYY-MM-DD` : 그날 일지 · `POST /api/talk/set` `{rate?:"low"|"normal"|"high", learn?}` · `talk/add` `{at, t}` 또는 `{open, answers}` · `talk/drop` `{id}` · `talk/forget` `{k}` · `talk/go` `{mode:"show"|"talk"|"hunt", min, names?}` · `talk/stop`
- `POST /api/worker/nostop` `{on}` : 끄기 멈춤 (VCW가 게임을 안 끔, 프로필 작업용) · `POST /api/jobs/set` `{jobs:{직업: 비율}}`

## 환경 변수
`PORT`, `DATA_DIR`, `API_TOKEN`, `OPEN_ACCESS`(1이면 토큰 없이), `LUA_TOKEN`(루아용, 없으면 `HUB_LUA_TOKEN`), `HUB_LUA_TOKEN`(레거시 에이전트 받기용). 시험용: `VCW_SICK_MS`(저절로 껐다 켜기 기준 다섯: 루아 · 연락 · 로그인 · 여럿이 같이 · 간격), `VCW_SLOW_KILL_MS`, `VCW_RETRY_MS`(켜기 재시도 간격, 기본 5분), `VCW_OK_RUN_MS`(잘 켜진 걸로 보는 시간, 기본 10분), `VCW_OP_RETRY_MS`(끄기 · 맞추기 다시 보내기 첫 간격, 기본 1분), `VCW_GONE_WAIT_MS`(스스로 꺼진 뒤 다시 켜기까지, 기본 1분 30초), `VCW_LOG_FLUSH_MS`(행동 기록을 파일에 붙이는 간격, 기본 3초), `VCW_AGENT_OK_MS`(에이전트가 살아 있다고 보는 시간, 기본 30초), `VCW_AGENT_ANSWER_MS`(받은 켜기에 답을 기다리는 시간, 기본 90초), `VCW_ERR_MS`(hyeong AIO 오류를 기다리는 시간, 기본 20분), `VCW_LATE_MS`(차례 뒤 KPQ를 기다리는 시간, 기본 30분).

## 로컬 실행
```bash
npm ci
API_TOKEN=아무거나 npm start   # http://localhost:3000
npm test
```
