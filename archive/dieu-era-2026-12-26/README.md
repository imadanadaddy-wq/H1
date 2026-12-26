# 보관: 디유 + VCW WORKER 시절 (2026-12-16 ~ 2026-12-26)

형 결정 (2026-12-26): 게임 안의 일은 모두 **hyeong AIO**가 하고, VCW는 어느 캐릭터를 언제 어느 PC에서 켜고 끌지만 정해요.
그래서 서버가 맵 · 채널 · 파티 · 설정 프로필을 정하던 부분을 걷어 냈어요. 언제든 다시 쓸 수 있게 여기에 그대로 남겨요. 서버 · 화면 · `npm test`는 이 폴더를 읽지 않아요.

## 들어 있는 것 (커밋 4ac8070 그대로)
- `server.js` · `stats.js` · `public/`: 그때 서버와 화면
- `hunt.js`: 사냥터 맵 · 채널 나눠 주기 · CC · 파티 판단
- `lua/vcw_worker.lua` 0.7.0: 디유 옆에서 돌던 워커 (토큰 칸은 비어 있음)
- `test/*.txt`: 그때 시험 (`.txt`로 바꿔서 `npm test`가 돌리지 않음). `party-sim.js.txt`는 파티 모의 시험

그때의 규칙 설명(사냥터 15 구간, TRACK 자기 설정 프로필, 파티, 워커 버전마다 바뀐 것)은 커밋 4ac8070의 README에 있어요.

## 바뀐 뒤 (지금)
- 맵 · 채널 · 파티 · 설정 프로필 복사 지시가 없어졌어요. 서버의 답은 `run` / `stop`뿐이에요.
- 모든 게임이 설정 프로필 "VCW 육성" 하나를 같이 써요. TRACK마다 있던 "육성 1-1" 같은 프로필은 안 써요 (Violet에서 손으로 지워도 돼요).
- TRACK마다 「15작」(예전 규칙 그대로) 또는 「계속 키우기」를 골라요.
- 저장 파일은 옮기지 않았어요. 그때 사냥터 설정(`settings.json`의 `hunt`)도 지우지 않고 그대로 있어요.

## 되살리기
리포 뿌리에서:
```
git checkout 4ac8070 -- server.js stats.js hunt.js public lua test package.json README.md
```
저장 파일은 그대로 써도 돼요. Violet 설정 프로필 "VCW 육성"에서 hyeong AIO를 끄고 디유와 `vcw_worker.lua`를 다시 켜요.
