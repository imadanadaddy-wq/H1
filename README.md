# VCW

VCW 운영 화면과 서버예요 (https://vcw.up.railway.app, 이 리포 = H1).
**2026-12-16 개편 (형):** 허브(HERV DASH) 없이 VCW 하나로 통일했어요. 허브 시절 서버 · 화면 · 시험 · 문서는 [`archive/hub-era-2026-12-16/`](archive/hub-era-2026-12-16/README.md)에 그대로 있고, 되살리는 법도 거기 있어요.

## 모델 (형, 2026-12-16)
- **CAR** = 레벨을 가진 하나 (캐릭터). 캐릭터가 없으면 스피어맨(DIEUDIGNE) 프로필이 만들어요.
- **COMPONENTS** = CAR를 달리게 하는 심장. 한 시간대에 CAR 하나에게만 가요.
- **RACER** = CAR + COMPONENTS.
- **TRACK** = COMPONENTS 1개 + CAR 4개(자리 A~D)가 UTC 0시(한국 9시)부터 24시간을 나눠 달리는 하루. CAR 하나는 5:30~6:30 랜덤, 넷의 합은 늘 24시간. TRACK은 쉬지 않아요.
- **PC** = TRACK을 여러 개 켜는 단위. 번호는 형이 붙여요. TRACK 이름은 `PC-순번` (예: `1-2`).
- **CAR 상태:** `NEW` → `WAIT` → `RUN` / `HOLD` → `FINISH` → `R.FINISH`, 또는 `KEEP GOING`. 그리고 `SPARE`, `OUT`(영구 격리).
  - NEW가 15를 찍으면 시각을 남기고 TRACK에서 빠져요. 그 TRACK에서 먼저 찍은 4개는 `WAIT`, 그 뒤는 `SPARE`. 빈 자리는 쉬고 있는 NEW가 영구히 이어받아 그 자리의 남은 시간을 달려요.
  - WAIT · SPARE는 15를 찍고 72시간까지 남은 시간을 보여요. WAIT는 72시간 뒤 체크 프로필(레몬 버리기)로 거래 제한을 확인해요 → 풀렸으면 `RUN`(스피어맨으로 21까지), 아니면 `HOLD`(파란 창의 남은 시간을 기억). SPARE는 체크하지 않아요.
  - RUN이 못 된 자리는 형이 SPARE에서 골라 TRACK에 넣어요 (SPARE를 자리에 넣으면 RUN).
  - `FINISH` = 21 + 퀘스트 3개, `R.FINISH` = 서로 다른 COMPONENTS의 CAR 4개가 함께 퀘스트 1개, `KEEP GOING` = 36까지. 퀘스트 · 등록할 아이템 · KEEP GOING 고르기는 아직 [미처리]라 화면에서 손으로 바꿔요.
- **이름표 (형 2026-12-16):** Violet 게임 프로필 이름 = 자리 코드 `TRACK코드-글자` (예: `1-1-A`). 글자는 그 TRACK에 들어온 순서라 A~D 다음에 이어받은 CAR는 `E`, `F` …. 서버가 기억하고, 다르면 타워가 꺼져 있을 때 맞춰요 (TRACK을 지우면 이름표를 떼요).
- **RACER 자동:** PC마다 최대 TRACK 수를 정하면, 서버가 쉬는 COMPONENTS 하나에 남는 CAR(프로필이 있거나 만들 수 있는 NEW)를 A → D로 넣어요. 4개가 다 앉고 모두 프로필이 있으면 그때 달려요 (그 전엔 "모이는 중", 시간표에 없음). 빈자리도 남는 CAR로 채워요.
  - Violet에서 가져오기: 이름 없는 게임 프로필 → CAR `P<프로필 번호>` (계정은 SDK로 못 읽어서), 다른 계정에 붙일 수 있는 프록시 → COMPONENTS. 타워 0.3.0이 보낸 목록으로만.
  - 프록시 · 설정 프로필이 TRACK과 아직 다르면 켜지 않아요 (다른 심장으로 켜지지 않게).
- **고장:** COMPONENTS는 7일 격리되고 `B-월.일` 표시를 달아요 (대체 순서 맨 뒤). 그 순간 달리던 CAR는 `OUT`(영구 격리), 같은 TRACK의 나머지는 관리자 허가까지 멈춰요. TRACK은 쉬고 있는 NEW 4개와 새 COMPONENTS로 바로 다시 시작해요.
- **하루 추가 플레이 (형 2026-12-18 "15레벨 달성 후에도 그다음 날 UTC 이후에는 하루에 10분에서 60분 사이로 플레이를 더하세요"):** 15를 찍은 CAR(WAIT · SPARE · HOLD)는 다음 UTC 날부터 하루 한 번, 10~60분 랜덤으로 더 달려요.
  - 자기 TRACK에서, 교대가 바뀌는 첫머리에 끼워요. COMPONENTS는 한 번에 CAR 하나라 겹치지 않고, 그 자리 CAR가 그만큼 늦게 시작해요 (켜고 들어가는 시간 3분은 따로 더함).
  - 언제 · 몇 분은 날짜와 CAR로 정해져요 (`public/schedule.js` `EXTRA` · `addExtras`). 한 교대에서 3시간까지만 쓰고, 넘치는 CAR는 그날 쉬어요.
  - 15를 찍은 뒤 고장으로 새로 짠 TRACK의 CAR, 확인 필요 · 허가 대기 · 체크 중인 CAR는 빼요.
- **새 캐릭터는 5분에 하나씩 (형 2026-12-18):** 아직 한 번도 안 들어간 CAR(레벨 0)는 모든 PC를 합쳐 5분에 하나씩 켜요. 같은 때 시작하면 같은 길을 같이 걸어서 한 맵에 몰려요. 키우던 캐릭터는 바로 켜요.
- **켜기 재시도 (형 2026-12-17):** 차례인 CAR가 꺼져 있으면 5분마다 다시 켜요 (한 차례에 3번, 켤 때마다 새 key). 10분 넘게 켜져 있었으면 잘 된 걸로 보고 횟수를 0으로. 3번 다 안 되면 `확인 필요`.
- **Violet 자동 다시 켜기:** VCW가 끈 게임을 Violet이 다시 켜면 심장이 겹쳐서, VCW CAR 프로필은 타워 0.3.1이 이 설정만 꺼요.
- **끄기 · 맞추기 · 이름 바꾸기 다시 보내기:** 아직 필요하면(안 됐음 · 타워가 못 받음 · 했는데도 그대로) 1분, 2분 … 10분 간격으로 새 key로 다시 보내요. 끄기가 한 번 안 되면 다음 CAR가 못 켜지던 것을 막아요.
- **확인 필요 → 격리 (형 2026-12-17):** 로그인 화면의 파란 창은 워커 · 체크 루아(0.2.0)가 글만 읽어 보내요 (누르지 않음). 서버 설정의 격리 문구와 맞으면 계정 정지로 보고 격리, 아니면 `확인 필요`. 격리 = CAR `OUT`, COMPONENTS 7일, 같은 TRACK 허가 대기, TRACK은 다른 COMPONENTS와 쉬는 CAR로 다시 채움. 확인 필요 · OUT인 CAR가 켜져 있으면 타워가 끄고 워커도 멈춰요. 고장 탭에서 `다시` · `격리`를 사람이 눌러요. 격리 문구는 서버 설정에만 (리포에 안 넣음).
- **스스로 꺼짐 (형 2026-12-17):** 켜져 있던 게임이 VCW가 끄지 않았는데 꺼지면 최근 일에 "게임이 꺼짐 (켜진 지 N분)"을 남기고, 그 CAR 차례면 1분 30초 쉬었다 다시 켜요 (형의 인계 한계). 켠 지 10분 안에 꺼지면 켜기 재시도 규칙(5분 · 3번)이 그대로예요. CAR의 `다시`를 누르면 기다리지 않아요.
- **행동 기록 (워커 0.2.1, 형 2026-12-17):** 맵 이동 · 게임 단계 · NPC 대화 · 알림창 · 창 · 레벨 업 · 죽음 · 큰 피해(HP 50% 아래) · 회피 동작(사람 수만) · 1분 기록(레벨 · 경험치 · 메소 · HP/MP · 번 메소/경험치)을 바뀔 때만 적어 15초 보고에 붙여요 (요청 수는 그대로, 회피 동작만 바로). 서버는 시각을 서버 시계로 맞춰 `logs/YYYY-MM-DD.jsonl`(한국 날짜)에 3초마다 붙이고, 지난 날짜는 `.jsonl.gz`로 압축, 30일 보관. 게임이 꺼지면 그 CAR의 마지막 2분을 최근 일의 "게임이 꺼짐"에 붙여요. 회피 동작은 최근 일에. DOWNLOAD 탭에서 날짜별로 받고, 끄면(`logs/set {on:false}`) 워커가 안 보내요. 다른 사람 이름 · 채팅(초대 · 거래 알림창 글 포함)은 안 적어요. 사냥 · 메소 · 성장 통계용.
- **루아 다시 올리기:** 타워 · 워커 · 체크가 보낸 버전이 리포 `lua/`의 버전과 다르면 MAIN PC 카드에 보여요.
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
- **설치 키트:** PC 탭의 그 PC 줄에서 「설치 키트 받기」로 `GET /api/kit?pc=N`을 받아요. 번호가 없으면 주지 않아요. DOWNLOAD 탭에는 두지 않아요 (번호를 잘못 깔지 않게). zip을 풀고 `INSTALL.cmd`를 두 번 누르면 돼요.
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

## 사냥터 15 구간 (형 2026-12-17 규칙 · 12-18 번호 · 채널 나눠 주기 · MAP 탭, 워커 0.6.7)
- **MAP 탭** (형 12-18 "이제 앞으로는 서버가 맵을 정하게 하고, 제가 관리할 수 있게 맵 탭을"): 사냥터 표를 형이 화면에서 넣고 · 고치고 · 빼고 · 쉬게 해요. 맵은 이름 · 몹 · 번호로 찾고, 누르면 모양, 몹(레벨 · HP · 경험치 · 메소 · 드롭), 이어진 맵이 나와요. 바꾼 표는 서버 `settings.hunt.maps`에 남고 다음 답(15초)부터 써요. 아무것도 안 바꿨으면 `hunt.js`의 `FIRST` 8곳이에요. "봇마다 맵"에서 봇 하나를 원하는 맵에 바로 보낼 수도 있어요. 화면과 최근 일에는 번호 말고 맵 이름으로 나와요 (형 12-18).
  - 맵 자료: `public/data/maps.json`(이름 · 길 · 몹) · `public/data/geo.json`(모양). `node tools/build-maps.js`로 만들어요. 맵 · 길은 GENESYS 지도 자료, 그림은 maplestory.io 게임 파일(옛 버전 1.2), 몹 능력치는 공개 저장소 `Bromelda/maplestory-classic-database`, 몹 수는 12-18에 ms-classic.com(v3.1.0)과 맞대서 고쳤어요. 패치가 나오면 다시 맞춰요 (meowdb · henesys.gg는 자동 도구나 AI를 막아서 안 읽어요).
- **자기 설정 프로필** (워커 0.6.0, 형 12-18 "하나가 바뀌면 모두가 바뀐다" · "서버가 프로필을 만들고 부여하세요"): 같은 설정 프로필을 쓰는 게임은 설정이 같이 바뀌어서, TRACK마다 자기 프로필 `육성 <자리>`(예: 육성 1-1)을 하나씩 써요. TRACK에는 게임이 한 번에 하나라 계정 4개가 같이 써도 돼요.
  - 만들기: VCW 육성으로 켜진 그 TRACK 봇의 워커에게 서버가 `mk`로 이름을 주면, 워커가 지금 설정을 그 이름으로 복사해요(`core.profiles.save_as`, Violet 안에서만). 5분마다 3번까지, 그래도 안 생기면 알림.
  - 붙이기: 타워 목록에 보이면 그 TRACK CAR의 설정 프로필을 타워가 바꿔요(꺼져 있을 때). 켜져 있는 사냥터 대상은 서버가 `sw`로 이름을 주면 워커 0.6.2가 게임을 안 끄고 `core.profiles.switch`로 바꿔요 (형 12-18 "껐다 켜지 않아도 붙일 수 있잖아요"). 디유가 한 번 다시 켜져서 마을에서 바꾸고, 10분 동안 마을에 안 가면 그 자리에서 바꿔요. 처음 한 번만이에요.
  - Violet에서 워커 파일을 바꾸면 켜진 게임에도 바로 적용돼요 (12-18 13:25 실제 확인, 디유는 안 꺼짐).
  - 워커 0.6.1이 10초마다 디유 파티(`lua.classic_farm.own_party`)와 Violet Evasion(`autos.evasion.type` = 1 Disable)도 꺼요 (형 12-18 "육성에서 그걸 끄는 것도 너가"). Evasion의 GM 칸(`evade_gm`)은 안 건드려요.
  - 대상 TRACK은 MAP 탭 "대상 봇 · 채널 수"의 "자기 프로필을 만들 TRACK" (`*` = 전부). 자기 프로필로 켜진 봇에만 맵 · 채널을 지시해요.
  - 형이 VCW 육성을 나중에 고쳐도 이미 만든 복사본은 안 바뀌어요. SDK에 설정 프로필을 지우는 함수가 없어서 아직 손으로 맞춰야 해요.
- 워커 0.5.0 (형 12-18 "CC 프로필은 싫다, 디유가 무거워서 껐다 켜다가 죽는다"): **사냥 중에 설정 프로필을 바꾸지 않아요.** 디유를 켜 둔 채 CC하고, 맵은 디유 경로 칸(`lua.classic_farm.farm_custom_route`) 하나만 `core.set_setting`으로 `10-17: 맵번호`로 바꿔요. 원래 경로는 프로필 저장소(`core.settings.storage`)에 적어 뒀다가 사냥터가 끝나면 되돌려요.
  - 바뀐 경로가 프로필에 남아 다음 캐릭터가 물려받아도 워커가 원래대로 돌려요. 10레벨 전 봇에서 2분 넘게 안 돌아오면 서버가 최근 일에 알려요.
  - 디유가 켜진 채로 바뀐 경로를 바로 따르는지는 시범 봇으로 확인해요 (최근 일 "15-N 도착"). 안 따르면 디유를 다시 켜지 않는 다른 방법을 찾아야 해요 (형 원칙: 사냥 중에도 서버가 맵을 바꿔요).
- 워커 0.6.4: 디유 `auto_quest`는 **사냥까지 같이 켜는 스위치**예요. 12-18에 0.6.3이 이걸 껐다가 봇 9개의 사냥이 멈췄어요. 끄지 말아요. 0.6.4는 꺼져 있으면 켜진 뒤 2분 동안 다시 켜요.
- 워커 0.6.5 (형 12-18 "이걸 껐어야 했어"): 전직 뒤 퀘스트를 안 하게 하는 스위치는 디유 메뉴의 "첫 전직 후 내가 고르지 않은 퀘스트도 하기"(`lua.classic_farm.quests_after_island`)예요. 10초마다 보고 켜져 있으면 꺼요. 전직 전 섬 퀘스트, 이벤트 퀘스트, 사냥은 그대로예요.
- 워커 0.6.7 (형 12-18 "디유의 채널설정을 우리가 끄다보니 생기는 문제"): 0.4.1이 디유 채널 옮기기를 레벨 1부터 꺼서, 전직 전 봇이 한 맵 · 한 채널에 몰렸어요. 이제 **1차 전직 전에는 켜고, 전직 뒤에는 꺼요**. 어느 쪽인지는 서버가 답 `dch`로 정해요 (자기 설정 프로필로 켜진 봇만: 같이 쓰는 프로필이면 다른 봇까지 바뀌어요).
- 워커 0.6.6 (형 12-18 "걔네들 퀘스트와 사냥실행이 꺼져 있었어"): 설정 프로필을 바꿔도 워커는 다시 켜지지 않아요 (실제 기록). 그래서 0.6.4의 2분 살피기를 프로필이 바뀔 때마다 다시 해요. 14:06에 복사한 육성 1-2 · 1-6~1-10에 꺼진 값이 저장돼 있었어요.
- 워커 0.4.1 (형 12-18 "워커를 켜면 디유의 저걸 강제로 끄게"): 워커가 켜져 있으면 10초마다 디유의 `lua.classic_farm.channel_hop_crowded` · `lua.classic_farm.channel_spread_own`을 보고 켜져 있으면 `core.set_setting`으로 꺼요. 프로필에 저장은 안 해서 켤 때마다 다시 꺼요. 서버에는 껐다는 기록(`dieu`)만 보내요.
- 판단은 서버(`hunt.js`), 워커는 답(`hunt`)대로만. 전직(직업 100 이상) 뒤, 표의 레벨이 맞는 맵만. 전직 전 봇에는 자기 프로필도 붙이지 않아요. MAP 탭에서 켜기/끄기 · 대상 TRACK · 채널 수(기본 40).
- **레벨은 최소 입장 조건일 뿐** (형 12-18, 앞으로도): 레벨이 맞는 맵은 모두 같은 후보. 범위 끝을 넘으면 그 맵은 빠지고(16이면 15-6~15-8만), 맞는 맵이 없으면(18부터) 디유 원래 경로로 돌아가요.
- 처음 맵 8곳 (번호는 meowdb로 확인): 15-1 Mushroom Garden · 15-2 Dungeon, Southern Forest I · 15-3 A Hill West of Henesys (최대 5) · 15-4 Kerning City Middle Forest I · 15-5 The Field Up North of Ellinia (최대 4) — 모두 10~15 · 15-6 An Empty House (CC 3번, 누가 오면 10분) · 15-7/15-8 Middle Forest II/III (서로 먼저) — 모두 13~17. 나머지 최대 2, CC 2번.
- 15 이후 구간도 MAP 탭에서 레벨만 다르게 넣으면 같은 규칙으로 돌아요. 맵 사이 칸 수는 `maps.json`의 실제 포탈 연결로 서버가 세요.
- 형이 손보는 설정 프로필은 "VCW 육성" 하나: 디유와 **vcw_worker.lua를 켬** (Evasion · 디유 파티 · 디유 채널 옮기기는 워커가 꺼요). 자기 프로필은 이걸 복사해서 만들어요.
- 서버가 보는 것: 봇마다 붐빔(그 맵 · 채널의 다른 사람 수), 모든 봇이 본 (맵, 채널) 붐빔 30분(서버 메모리, 켜기와 상관없이 모음), 우리 봇이 있거나 가기로 한 채널. 맵마다 붐빔률 = 본 채널 중 넘친(남 + 우리 봇 하나 > 최대) 비율.
- 맵 고르기: 레벨이 맞고 포화가 아닌 맵 중 붐빔률 → 우리 봇 수 / 최대 → 지금 맵에서 가까운 곳 → 표 순서. 맵을 정할 때 채널도 정해요: 지금 채널에 자리가 있으면 그대로, 아니면 우리 봇이 없는 채널 중 최근에 빈 곳 → 안 본 곳(무작위) → 남이 있어도 자리가 있는 곳 (최근에 넘친 곳은 빼요). 없으면 우리 봇이 있고 들어가도 최대를 안 넘는 채널로 → 파티(먼저 온 봇이 파티장).
- CC: 디유를 켜 둔 채 `core.change_channel`. 싸우는 중이면 거절돼서 20초마다 다시 해요. 경로를 바꾸기 전에 한 번 하고, 막히면 맵으로 걷는 동안 다시 해요. 2분 안에 안 닿으면 다른 채널로.
- 우리 봇끼리 같은 채널에 겹치면 나중에 온 봇이 빈 채널로 옮겨요(CC 횟수는 안 셈). 최대 인원(내 봇 포함)을 넘으면 나중에 온 봇이, 낯선 사람이 있으면 2분(빈 집 10분) 이어진 뒤 CC (우리 봇끼리만이면 바로).
- CC를 다 써도 넘치면 가장 가까운 맵 (15-7 ↔ 15-8 먼저, 칸 수는 GCW가 모은 실제 포탈 연결, 같으면 붐빔률 → 우리 봇 수 → 표 순서). 떠난 맵은 30분 "포화"로 안 감.
- 워커가 보내는 것: 직업 · 지금 설정 프로필 · 맵의 다른 사람 수와 그중 우리 봇(이 Violet 계정 게임의 캐릭터)이 아닌 수 · 파티 인원 · 디유 경로 칸이 맵 하나일 때 그 번호(`rt`). 다른 사람 이름은 안 보내요. 워커가 0.6.1보다 옛것이거나 자기 프로필로 켜지지 않았으면 서버가 안 보내고 화면에 이유를 적어요. 사냥터를 끄거나 시범에서 빼면 디유 원래 경로로 돌려요.

## 화면
- **시간은 모두 한국 시간** (형 2026-12-17): 위 시계 · 최근 일 · 24시간 막대 · 러닝 시간 · 하루 시작 · `B-월.일`. 시간표 계산과 사본 폴더 이름(`YYYY-MM-DD`)은 UTC 그대로.
- **CAR 이름은 Violet 프로필 이름** (형 2026-12-17): 자리 이름표(1-1-A) → Violet 프로필 이름 → 서버 이름(`P<번호>`). 서버 안의 키는 `P<번호>` 그대로고, CAR 찾기는 셋 다 돼요. 최근 일에서는 이메일을 가려요.
MAIN(0이 아닌 상태 · 레벨 구간별 봇 수 · PC별 TRACK 한 줄씩) · MAP(내 사냥터를 레벨 구간으로 묶어 보기 · 맵 찾기 · 봇마다 정하기, 누르면 오른쪽에 지도와 설정) · 제안(제안 · 하루 통계) · TRACK(24시간 막대, 자리 넣기, 만들기, 고장) · RACER(자동 TRACK, Violet에서 가져오기, 이름표) · CAR(넣기, 상태, 레벨, RUN 확인 결과, 허가) · COMPONENTS(넣기, 격리, B 표시) · PC(번호, 메모) · 고장(기록, 허가 대기) · DOWNLOAD.
- **글 쓰는 법** (형 2026-12-18): 사냥터 이름은 영문명(`memo`의 한글은 설정 칸과 찾기에만), 10레벨 전은 "암허스트", 봇 수는 숫자만 색으로(초록 사냥 중 · 주황 가는 중 · 회색 그 전), 뜻이 애매한 말 옆에는 짧은 설명 한 줄.
- **제안 탭** (형 2026-12-18 "빼는 건 내가 하되 제안 탭을 만들어서 늘 생각하고"): 서버(`stats.js`)가 워커의 행동 기록을 날마다 맵별 · 캐릭터별로 더해서 `stats.json`에 60일 남겨요 (파일이 없으면 행동 기록 30일치로 되살려요).
  - 제안: 빼기(같은 레벨대 1등 맵의 72% 아래 = 실제 기록, 기록이 없으면 몹이 30% 넘게 드문드문 = 예상) · 넣기(걸어서 이어지고 몹이 비슷한데 20% 넘게 촘촘한 맵, 예상) · 혼잡(최대 인원을 넘은 때가 절반 이상) · 죽음 2번부터 · 경험치가 15분 넘게 안 오르는 봇 · 모자란 캐릭터. **저절로 바꾸는 것은 없고** 형이 버튼을 눌러야 바뀌어요. 숨기기는 7일.
  - 효율(경험치/시간)은 10레벨부터, 같은 맵에 이어 있던 시간만 세고 경험치가 3분 넘게 안 오른 시간은 빼요. 15레벨 최단 기록은 1레벨부터 기록된 캐릭터끼리 게임한 시간으로.
첫 화면의 로고를 다섯 번 누르면 들어가요. `OPEN_ACCESS=1`이면 토큰 없이, 아니면 `API_TOKEN`을 물어봐요.

## 파일
- `server.js` : Node 서버. 정적 화면(`public/`)과 API
- `hunt.js` : 사냥터 맵 · 채널 나눠 주기 · CC 판단 (서버가 씀)
- `public/schedule.js` : 하루 TRACK 스케줄 규칙 (서버 · 화면이 같은 파일)
- `public/index.html`, `public/dash.js`, `public/map.js`(MAP 탭), `public/report.js`(제안 탭) : 화면
- `stats.js` : 하루 통계 · 제안 계산
- `public/data/` : 맵 자료 (`tools/build-maps.js`로 만듦)
- `lua/` : 타워 · 워커 · 체크 루아 (토큰 칸은 비워 둠)
- `agent/` : VCW 에이전트 (켜기 담당, Python + Playwright Firefox). 자세한 것은 `agent/README.md`, 시험은 `python agent/test_agent.py`
- `helper/` : 헬퍼 (감시 스크립트 + 서포터 Claude Code 규칙), `kit/` : 새 PC 설치 키트 (INSTALL.cmd · setup.ps1 · README.txt)
- `test/vcw.test.js` : `npm test` · `test/lua-fake.js` : 루아 3개를 가짜 게임으로 `npm run test:lua`

## 데이터
`DATA_DIR`(Railway 볼륨 `/data`)에 `pcs.json`, `cars.json`, `components.json`, `tracks.json`, `faults.json`, `settings.json`, `events.json`.
처음 뜰 때 `_schema`가 3이 아니면 예전 파일을 지우지 않고 `DATA_DIR/legacy-v<옛 번호>-<시각>/`으로 옮긴 뒤 빈 데이터로 시작해요.
CAR 비밀값과 COMPONENTS 아이디 · 비번은 서버에만 있고 화면(`/api/all`)으로는 안 나가요.
하루 한 번(UTC 날짜마다) `DATA_DIR/backups/YYYY-MM-DD/`에 사본을 7일치 남겨요. `backup/restore {day}`로 그날로 되돌리면 지금 것은 `backups/before-restore-<시각>/`에 먼저 남겨요 (3개까지).

## API (`OPEN_ACCESS`가 아니면 `Authorization: Bearer <API_TOKEN>`)
- `GET /api/all` : 전체 + 오늘 `schedule` · `GET /api/schedule` : 오늘 구간(ms) · `GET /api/terms` · `GET /health` · `GET /api/logs` : 행동 기록 날짜 목록 · `GET /api/logs/YYYY-MM-DD` : 그날 기록 파일 · `GET /api/report/YYYY-MM-DD`(또는 `today`) : 하루 통계와 제안 · `POST /api/report/hide` `{id}` 제안 7일 숨기기, `{all:true}` 다시 보기
- `POST /api/pcs/upsert` `{rows:[{no, memo, _from?}]}` · `pcs/delete` `{names}`
- `POST /api/cars/upsert` `{rows:[{line:"이름:비밀값"}]}` · `cars/delete` · `cars/state` `{names, state}` · `cars/level` `{name, level}` · `cars/check` `{name, result:"RUN"|"HOLD", left:"167:48:04"}` · `cars/permit` `{names}`
- `POST /api/components/upsert` `{rows:[{line:"A:B:C:D"}|{line:"A:B"}|{name, quarantine_until, b_mark, grade}]}` · `components/delete`
- `POST /api/tracks/build` `{pc, count}` · `tracks/edit` `{name, pc?, component?}` · `tracks/seat` `{track, seat:"A"~"D", car}` · `tracks/delete`
- `POST /api/faults/report` `{track | component, car?, why?}`
- `POST /api/terms/set` `{start: 0~23}`
- `POST /api/auto/set` `{pc, max}` : RACER 자동 (0 = 끔) · `racer/import` `{what:"profiles"|"proxies"}` : Violet에서 가져오기
- `POST /api/cars/checkrun` `{names}` : 체크 프로필로 한 번 켜기 · `cars/retry` `{names, what:"make"|"launch"|"check"}` : 안 된 만들기 · 켜기를 사람이 한 번 더 (launch는 횟수 · 확인 필요도 지움)
- `POST /api/backup/restore` `{day:"YYYY-MM-DD"}` : 그날 사본으로 되돌리기 (`/api/all`의 `backups`에 있는 날)
- `POST /api/cars/quarantine` `{names, why?}` : 격리 (위와 같음) · `quarantine/words` `{words:[...]}` : 격리 문구 (3글자 이상, 대소문자 무시)
- 루아 (`OPEN_ACCESS`여도 늘 `Authorization: Bearer <LUA_TOKEN>` 필요, 타워가 받는 일에 계정 비번이 있어서):
  - `POST /api/lua/tower` : 타워(PC마다)가 프로필 · 프록시 · 켜진 게임을 보내고 할 일(create · update · rename · launch · terminate · norelaunch)을 받아요. 같은 key는 한 번만 (다시 할 땐 새 key). 만들기 · rename은 타워 0.3.0부터, norelaunch(VCW CAR 프로필의 Violet 자동 다시 켜기 끄기, 켜져 있어도)는 0.3.1부터. 이미 꺼진 게임 끄기(not_running)는 된 것으로
  - `POST /api/lua/worker` : 워커가 레벨 · 맵 · 메소를 보내고 `run` / `stop`을 받아요 (차례 끝 · 15 · 허가 대기 · 확인 필요 · OUT이면 stop, 로그인 파란 창 글은 `box`로). 0.3.0부터 `job · pf · pl · sx · pt`(0.5.0부터 `rt`)도 보내고, 사냥터가 켜져 있으면 `hunt:{pf, route, key, map, ch, lead, group, why}`를, 사냥터가 끝나면 `hunt:{back:true, why}`를 받아요 (워커 0.6.1부터). 자기 설정 프로필을 만들어야 하면 `mk:"육성 1-1"`, 그 프로필로 바꿔야 하면 `sw:"육성 1-1"`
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
- `POST /api/hunt/set` `{on?, cars?:"1-1-B, c3", chs?, own?:"1-1, 1-2" | "*"}` : 사냥터 · `POST /api/hunt/map` `{map:{id, key, lo, hi, max, cc, wait?, next?, memo?, off?}, old?}` : 사냥터 넣기 · 고치기, `{old}`만이면 빼기 · `POST /api/hunt/pin` `{car:"1-7", key:"15-4" | ""}` : 그 TRACK 봇은 이 맵으로 (비우면 서버가 고름) · `POST /api/worker/nostop` `{on}` : 끄기 멈춤 (워커 · 타워가 게임을 안 끔, 프로필 작업용)

## 환경 변수
`PORT`, `DATA_DIR`, `API_TOKEN`, `OPEN_ACCESS`(1이면 토큰 없이), `LUA_TOKEN`(루아용, 없으면 `HUB_LUA_TOKEN`), `HUB_LUA_TOKEN`(레거시 에이전트 받기용). 시험용: `VCW_RETRY_MS`(켜기 재시도 간격, 기본 5분), `VCW_OK_RUN_MS`(잘 켜진 걸로 보는 시간, 기본 10분), `VCW_OP_RETRY_MS`(끄기 · 맞추기 다시 보내기 첫 간격, 기본 1분), `VCW_GONE_WAIT_MS`(스스로 꺼진 뒤 다시 켜기까지, 기본 1분 30초), `VCW_LOG_FLUSH_MS`(행동 기록을 파일에 붙이는 간격, 기본 3초), `VCW_AGENT_OK_MS`(에이전트가 살아 있다고 보는 시간, 기본 30초), `VCW_AGENT_ANSWER_MS`(받은 켜기에 답을 기다리는 시간, 기본 90초), `VCW_HUNT_MIN_MS`(사냥터 규칙의 1분, 기본 60초).

## 로컬 실행
```bash
npm ci
API_TOKEN=아무거나 npm start   # http://localhost:3000
npm test
```
