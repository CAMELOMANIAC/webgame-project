# 회성시 SF 생존 게임 — 현재 구현 (`PLAN.md`)

현재 구현된 시스템·데이터 모델·REST API·핵심 규칙의 기준서입니다. 실행·검증은 [README.md](./README.md), 세계관·서사 규칙은 [docs/STORY.md](./docs/STORY.md), UI 스타일은 [DESIGN.md](./DESIGN.md)를 참고합니다.

## 기본 루프

거점 정비(창고·거래소·유전자 재조합) → 생존자 배치 → 지도 이동·건물 탐색/이벤트/조합 → NPC·고스트 전투(퇴각 포함) → 탈출(노드 0) 또는 사망 → 정산 리포트 및 거점 복귀.

- 서버가 체력·스태미나·장비·가방·창고·크레딧·탐사·임무 진행을 트랜잭션으로 확정합니다.
- 탈출은 노드 0에서만 가능하며 가방을 창고로 이관하고 장착 장비는 유지합니다.
- 사망은 장착 장비·가방을 소실시키고 최대 체력·스태미나로 회복하며, 창고와 다른 생존자는 유지합니다.

## 데이터 모델 (`apps/server/src/db/schema.ts`)

| 그룹        | 테이블                                                              | 역할                                                                                     |
| :---------- | :------------------------------------------------------------------ | :--------------------------------------------------------------------------------------- |
| 계정·생존자 | `User`, `CharacterDefinition`, `CharacterVariant`, `Character`      | 개발용 계정·크레딧·선택 생존자·공개 진행도, 인물 원형·변주·개별 상태(유전자 프로필 포함) |
| 아이템·장비 | `WeaponMaster`, `CharacterWeapon`, `RaidInventoryItem`, `StashItem` | 마스터 카탈로그, 장착 슬롯(0~5), 탐사 가방, 계정 공용 창고                               |
| 적          | `MonsterMaster`, `MonsterWeapon`                                    | 적대 마스터·장착 무기                                                                    |
| 탐사·멱등성 | `RaidSession`, `RaidCommand`                                        | 진입/현재 위치·경과 시간(분)·버전·추적 고스트, 요청 ID·지문·저장 결과                    |
| 고스트      | `GhostSnapshot`, `GhostWeapon`, `RaidGhostEncounter`                | 시간대별 장비 복사본·능력치·규칙 버전, 탐사 내 중복 조우 방지                            |
| 서사·임무   | `QuestProgress`, `StoryFlag`, `StoryDisclosure`, `QuestDelivery`    | 대화 위치·순번·읽음·선택 이력, 플래그, 공개 기록·인물, 탐사 종료 후 지연 지급            |
| 거래소      | `MarketListing`                                                     | 경매·NPC 보급 매물, 최고 입찰자·마감 시각                                                |

## API

개인 API는 개발용 `X-Dev-User-Id` 헤더와 소유권 검증을 사용합니다(`NODE_ENV=production`에서는 개발용 접근 차단). 직접 탐사 상태 변경·사망 신고·임의 고스트 저장은 `405`로 거부합니다.

| 영역                 | 메서드·경로                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 계정·생존자          | `GET /health`, `GET /dev/users`, `GET /dev/character-variants`, `GET /user/:userId/characters`, `POST /dev/user/:userId/characters`, `POST /dev/user/:userId/characters/:characterId/select`, `GET /character/:characterId`, `GET /user/:userId/character`, `GET /user/:userId/stash`                                                                                                                                                                           |
| 인벤토리·장비·소모품 | `POST /character/:characterId/inventory/move`, `PATCH /character/:characterId/equipment`, `POST /character/:characterId/slots/sync`, `POST /character/:characterId/equipment/unequip-all`, `POST /character/:characterId/equipment/unequip-others`, `POST /character/:characterId/consumables/use`                                                                                                                                                              |
| 유전자               | `POST /character/:characterId/genes/init`, `POST /character/:characterId/genes/reroll`, `POST /character/:characterId/genes/commit`                                                                                                                                                                                                                                                                                                                             |
| 탐사·행동·전투       | `GET /raid/rules`, `POST /character/:characterId/raid/start`, `POST /character/:characterId/raid/navigate`, `GET /character/:characterId/raid/navigate/result`, `POST /character/:characterId/raid/building/action`, `POST /character/:characterId/raid/loot/action`, `POST /character/:characterId/raid/use-item`, `GET /character/:characterId/raid/battle`, `POST /character/:characterId/raid/battle/decision`, `POST /character/:characterId/raid/extract` |
| 고스트               | `GET /ghost/match`                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 임무·대화            | `GET /user/:userId/journal`, `GET /user/:userId/quests/:questId/dialogue`, `POST /user/:userId/quests/:questId/dialogue/advance`, `POST /user/:userId/quests/:questId/dialogue/read` (호환: `POST /user/:userId/mission/accept`, `POST /user/:userId/mission/report`)                                                                                                                                                                                           |
| 거래소               | `GET /market`, `POST /market/listings`, `POST /market/listings/:listingId/bid`, `POST /market/listings/:listingId/cancel`, `POST /market/instant-sell`                                                                                                                                                                                                                                                                                                          |

> 진단용 경로로 `POST /battle/simulate`, `POST /battle/monster`, `GET /monster/match`, `GET /weapons`, `GET /users`가 남아 있습니다.

## 핵심 규칙

### 통신 실패 복구 및 멱등성

- 이동·전투·탈출은 `{ raidId, expectedVersion, requestId }`를 받으며, 같은 `requestId`는 저장된 결과를 재사용합니다.
- 캐시 키는 계정·생존자 ID를 포함하고, 이동 요청은 세션 저장소에 보관해 시간 초과·새로고침 후 `/raid/navigate/result`로 자동 복구합니다.
- 전투 재생이 끝나기 전에는 결과를 지우거나 새 탐사를 시작하지 않습니다.

### 지도·고스트·순찰·소음 신호

- 지도 단일 원본은 `packages/types/src/assets/map_graph.json`(`seopo-prototype-1`). 진입 지점은 `0`, `37`, `93`(기본 `0`), 탈출 지점은 `0`.
- 경과 시간(`time`, 분)은 도로 간선 길이에 비례해 10~60분, 같은 노드 건물 이동·별도 행동·의약품 사용 시 10분을 소모합니다.
- 탐사당 다른 계정의 플레이어 고스트를 최대 3개 추적(±30분·7일 이내·동일 지도/규칙 버전, 역방향 교차 판정)하며, 전 구역 순찰을 포함해 NPC 순찰 잔상 경로(최대 8경로)를 운용합니다.
- 정지 중 감지 범위 내 고스트가 있는 격자 구역을 파동 신호로 묶어 표시합니다(반복 시 추가 요청 없음).

### 전투·6슬롯 시너지·보호막·퇴각

- 아이템·적 단일 원본: `packages/types/src/itemCatalog.ts`, `packages/types/src/enemyCatalog.ts`.
- 조합 재료를 포함한 **모든 카탈로그 아이템을 6슬롯(`0`~`5`)에 장착**할 수 있으며, 장착된 재료는 전투 중 소모되지 않고 쿨다운마다 반복 발동합니다.
- **7종 태그**: `BLADE`, `FIREARM`, `BLUNT`, `TECH`, `BIO`, `CHEM`, `ARMOR`.
- **시너지 타겟**: `NEXT`, `PREV`, `ADJACENT`, `EDGES`(0·5번), `ALL_MELEE`, `ALL_RANGED`, `ALL_OTHER`, `TAG`(`targetTag`), 및 장착 태그 수 비례 `perTag`.
- **보호막(`SHIELD`)**: 전투 시작 시 0, 종료 시 초기화. 피격 피해를 먼저 흡수하며 흡수분은 HP 감소와 퇴각 게이지에 포함되지 않습니다.
- **전투 중 퇴각**: 누적 피해가 최대 체력의 40%에 도달하면(적/플레이어 전투력 비율 1~2배 보정) 퇴각 지점을 저장합니다. 서버는 전반부와 AES-GCM 암호화 후반부를 내려주며, 5초 내 `RETREAT` 시 전반부 상태만 반영해 직전 위치로 복귀하고, 만료 후 `CONTINUE` 시 정산 및 복호화 키를 반환합니다.

### 무기 조합 (`packages/types/src/crafting.ts`)

- 조합 설비 건물(`building.category` 존재)에서 건물 카테고리와 레시피가 일치할 때 T1/T2 업그레이드를 수행합니다(T2는 중앙 설비, 건물당 탐사 1회, 조합 건물은 수색 불가).
- 재료는 아이템 ID가 아닌 `craftTags`(일반 6종: 결속·전도·점화·생체·광학·방호 / 희귀 3종: 고강도·고출력·약리) 슬롯 일치로 소모하며, 희귀 재료는 보유한 일반 태그로 일반 칸도 채울 수 있습니다.

### 임무 대화 체인

- 서버 전용 대화 그래프(`apps/server/src/logic/questDialogue.ts`, `story.ts`)로 진행하며, 원고 원본은 [docs/quest-story-dialogue.md](./docs/quest-story-dialogue.md)입니다.
- 1~3막 총 6개 임무 체인(4차 최 사장/조 시설과장 분기, 6차 조·윤·최 3결말)으로 구성됩니다.
- 탐사 중 대화·수락은 시간을 쓰지 않으며, 탐사 중 생긴 지급품은 `QuestDelivery`에 쌓였다가 탐사 종료 후 지급됩니다. 전달·소모 선택지는 `BASE_ONLY` 노드에서만 진행됩니다.

### 거점 거래소 및 유전자

- **거래소(`/base/market`)**: `User.credits` + `MarketListing` 기반 5분 최고가 경매, NPC 유동성 공급 매물, 즉시 매각을 지원합니다. 매물 행의 `거래` 버튼으로 시트를 열어 즉시 구매 또는 입찰을 확정하고, 목록은 즉시 구매가(불가하면 현재가·시작가) 기준으로 정렬합니다.
- **유전자**: 모든 생존자는 기본 능력치를 공유하고 고유+공통 유전자 풀에서 랜덤 조합으로 생성되며, 거점 윤 책임연구원을 통해 슬롯 재조합(`reroll` → `commit`)할 수 있습니다.
