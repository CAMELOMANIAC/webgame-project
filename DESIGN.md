# Visual Style Guide (`DESIGN.md`)

> 토큰 단일 원본: [theme.css.ts](./apps/game/src/styles/theme.css.ts)

## 1. Core Principles: "Precision Tactical Instrument"

AI 생성형 UI(과도한 네온 글로우, 무지개색 아이콘 박스, 보라색 사선 그라데이션, 둥근 카드 중첩)를 배제하고, 무채색 헤어라인 밀도와 전술 계기판 디테일을 결합합니다.

1. **Color Restraint & Structural Tension**: 빛번짐 대신 세그먼트 눈금 게이지(`| | | |`), 모서리 브래킷(`⌜ ⌟`), 1px 데이터 그리드, 고정폭 숫자(`tabular-nums`)로 정밀함을 표현합니다.
2. **Solid Obsidian & Hairlines**: 불투명 무채색 서피스(`#09090b` ~ `#141418`)와 `1px` 헤어라인 경계선을 기본으로 합니다.
3. **Bipolar Semantic Axis**: 유채색은 **긍정·안정(`#85adff`)**과 **부정·위험(`#ff7162`)** 두 축으로만 제한합니다.
4. **Dry Institutional Korean**: 과장된 영문 SF 클리셰 없이 건조한 국문 기관 어조와 간결한 모노스페이스 코드(`HL-LAB // SEC-00`, `[NODE #26]`, `3.0KG`)를 병기합니다.
5. **Gameplay-Essential & Implicit Narrative**: 플레이에 필수인 정보만 노출하고, 스토리·세계관은 직접 설명문 대신 플레이 과정으로 체득하게 합니다.

## 2. Color & Border Tokens (`vars`)

### Surfaces

| Token                               | Value                   | Usage                                                                                      |
| :---------------------------------- | :---------------------- | :----------------------------------------------------------------------------------------- |
| `surface.base`                      | `#09090b`               | 앱 배경, 전술 지도 기본 캔버스                                                             |
| `surface.low`                       | `#0c0c0f`               | 비활성 생존자 카드, 빈 슬롯(`EMPTY`), 후경 컨테이너                                        |
| `surface.mid`                       | `#101013`               | 기본 섹션 패널, 1px 데이터 그리드 셀, 기본 카드                                            |
| `surface.high` / `surface.selected` | `#141418`               | 선택된 카드, 장착 슬롯, 호버/포커스 활성 표면                                              |
| `surface.hud`                       | `rgba(16, 16, 19, 0.9)` | **필드 부유 HUD 및 `GlobalNav` 플로팅 독에만** 반투명 글래스(`backdrop-filter: blur`) 허용 |

### Borders

| Token             | Value                       | Usage                                                |
| :---------------- | :-------------------------- | :--------------------------------------------------- |
| `border.subtle`   | `rgba(255, 255, 255, 0.07)` | 기본 패널, 카드, 빈 슬롯 구분선                      |
| `border.grid`     | `#27272a`                   | 1px 데이터 그리드 셀 간격 배경 및 빈 게이지 트랙     |
| `border.strong`   | `rgba(255, 255, 255, 0.16)` | 장착 슬롯, 활성 컨테이너 외곽선                      |
| `border.positive` | `rgba(133, 173, 255, 0.35)` | 긍정 시맨틱 상태 전용 (**호버·선택 강조 사용 금지**) |
| `border.negative` | `rgba(255, 113, 98, 0.35)`  | 교전·위험·적대 상태 전용                             |

### Action, Semantic & Text

- **Primary CTA / Active Outline (`#fafafa`)**: 최상위 실행 CTA 버튼(`color.ctaBg: #fafafa`, `color.ctaHover: #e4e4e7`, `color.ctaFg: #09090b`). **모든 UI 호버(`:hover`)·포커스(`:focus-visible`)·선택(`active`/`selected`) 경계선과 강조는 파란색 대신 진한 흰색(`#fafafa` / `vars.text.primary`)**을 사용합니다.
- **Semantic Positive (`#85adff`, bg `rgba(133, 173, 255, 0.12)`)**: 배치 준비 완료(`READY`), 안정 구역, 탈출 가능 지점, 정상 게이지·회복·시전 상태.
- **Semantic Negative (`#ff7162`, bg `rgba(255, 113, 98, 0.14)`)**: 교전(`HOSTILE`), 적대 조우, 위험 체력(30% 이하), 적 HP, 피격·오류 경고.
- **Neutral Text**: `primary: #fafafa`, `secondary: #a1a1aa`, `muted: #71717a`, `disabled: #52525b`.

> **금지 색·효과**: 형광 그린(`#b8ffb9`), 옐로우(`#ffbe76`), 퍼플(`#6c5ce7`/`#5345db`), 시안(`#00f0ff`), 민트(`#2bcbba`), 사선 그라데이션 버튼, 네온 빛번짐(`box-shadow: 0 0 15px ...`), 알록달록한 스탯 아이콘 박스.

## 3. Typography & Language

- **Font Stack**: `font.sans` (`Pretendard Variable`, `Inter`, sans-serif) / `font.mono` (`JetBrains Mono`, `SFMono-Regular`, `Consolas`, monospace).
- **Scale Floor**: 본문·주요 UI 최소 `12px`(마이크로 코드 최소 `11px`), 두께 `400`~`600`(`7~9px`, `weight: 300` 금지).
- **Tabular Nums**: HP·스태미나·중량·쿨타임·라운드·좌표 등 모든 수치에 `fontVariantNumeric: "tabular-nums"` + `font.mono` 강제.
- **Hierarchy**: Page Header `20~24px / 700` · Section/Node Title `14~16px / 600` · Body `13~14px / lh 1.65` · Telemetry/Label `11~12px mono`.
- **언어 원칙**: 인게임 노출 텍스트에서 도시·기업 고유명사는 `도시`/`기업`/`그룹`으로, `개체` 같은 인위적 SF 용어는 `생존자`/`탐사 가능 인원`/`인원`/`적`/`대상`으로 순화합니다.

## 4. Geometry & Tactical Signatures

- **Radius**: `panel: 10px` · `card: 8px` · `control: 6px` · `badge: 4px` (캡슐형 `9999px` 알약 지양) · 세그먼트 셀 `1px`.
- **① Corner Reticle Brackets (`⌜ ⌟`)**: 선택 카드·드래그앤드롭 슬롯 등 **선택·슬롯형 상호작용 요소에만** 사용(`6px × 6px`, `1.5px solid`). 기본·선택 강조는 `#fafafa`, 경고는 `#ff7162`. (일반 버튼·정보 패널·HUD·토스트 사용 금지.)
- **② Exposed 1px Data Grid**: 스탯·전투 결과·라운드 정보는 외곽 `1px` 컨테이너 내부 `background: #27272a; gap: 1px;` + 셀 `background: #101013` 구조로 밀착 배치.
- **③ Segmented Tactical Gauge**: 매끈한 알약 바 대신 10~12개 직각 세그먼트(`height: 6~8px`, `gap: 2px`, `radius: 1px`). 평상시 `#85adff`/`#fafafa`, 교전·위험 `#ff7162`, 빈 칸 `#27272a`.
- **④ 티어 눈금**: 아이템 칸의 티어·종류는 배경 무늬 대신 구석의 작은 흰색(`#fafafa`) 표시로 구분. T1 막대 1개, T2 막대 2개, 유니크 `◆`, 소모품 `○`, 재료는 표시 없음. 위치는 왼쪽 아래.

## 5. Screen Guidelines

- **거점 (`/base`)**: 홈(선택 생존자 스탯·배치 승인 CTA·임무 통신), 창고(장비·창고·가방), 숙소(생존자 선택 그리드), 거래소. 선택된 생존자 카드는 `surface.selected`(`#141418`) + 진한 흰색 보더/브래킷(`#fafafa`), 비선택은 `surface.low`(`#0c0c0f`). 거점 화면은 모두 같은 페이지 헤더(제목·정보 칩·인물 사진, 스크롤하면 축소)를 사용. 창고 물품은 4칸 격자에 재료 태그 대신 이름을 그림 위쪽에 겹쳐 표시하고(칸 크기는 정사각형으로 고정, 끌 수 있는 칸이므로 코너 브래킷 표시), 밀면 스크롤·길게 누르면 드래그.
- **전술 지도 & HUD (`/field`)**: 다크 옵시디언(`#09090b`) 캔버스 + 무채색 징크 도로·건물. 경로·타겟은 `#85adff`/`#fafafa`, 위험 타겟은 `#ff7162`. 부유 HUD는 `surface.hud` + `blur(12px)` + 모노크롬 `1px` 보더(코너 브래킷·유채색 외곽선 금지).
- **전리품 창 (`/field`)**: 4칸 격자에서 누르면 챙길 물건을 고름. 고른 칸은 `#fafafa` 테두리, 뺀 칸은 `border.strong` 테두리 + 반투명 그림으로 표시하고 체크 아이콘은 쓰지 않음(상세는 길게 누르기). 가방을 열어도 창은 맨 위 제자리에 두고 장착 슬롯·가방이 아래에서 올라오며(능력치 카드는 창 뒤로 가려지고 적재 무게는 창 머리에 표시), 테두리가 코너 브래킷으로 바뀌면서 끌어서 옮기는 칸이 됨(상세는 누르기).
- **전투 시점**: 교전에 들어가면 지도에서 거리로 내려앉아, 생존자 뒤 눈높이에서 도로 앞쪽을 바라봄. 앞이 트이고 양옆에 건물이 있는 도로 방향을 고르고, 이 시점에서만 건물을 높이고 벽에 창문과 옅은 안개를 더함. 적의 이름 카드는 서로 겹치거나 생존자에 가리지 않게 배치. 움직임 줄이기 설정에서는 전환 없이 바로 바꿈.
- **전투 오버레이 & 슬롯**: 상단 `CombatLog`는 속도 버튼(`|| 0.5x 1x 2x`)과 옆으로 넘기는 로그 카드(무장·피해량·주체)로 표시. 유닛 아래 카드는 이름·체력만 보여주고, 유닛을 누르면 재생을 멈추고 하단 시트에 6슬롯 무장을 표시(무장을 누르면 아이템 상세). 코너 브래킷은 직접 고른 유닛에만 붙이고 이 시트의 배경만 `rgba(9, 9, 11, 0.4)`로 옅게 덮음. 퇴각 선택 시간은 시트를 보는 동안에도 흐르며 퇴각 버튼은 시트 위에 유지. 장착 슬롯 작동/시전은 `#85adff` 또는 `#fafafa` 하이라이트, 쿨타임은 `rgba(9, 9, 11, 0.78)` 딤 위 `tabular-nums`.
- **임무 통신·채팅 (`/field/quest`)**: 상태 태그(`OFFERED`/`ACTIVE` `#85adff`, `RECOVERED` `#ff7162`, `COMPLETE` 그레이). 담당자 줄은 왼쪽 `surface.low`, 플레이어 줄은 오른쪽 `surface.high` + `border.strong`, 시스템 줄은 가운데 모노스페이스. 조건 미충족 선택지는 `#52525b` 딤드 + 조건 문구. **예외**: 안 읽은 임무 연락 표시만 `#ff7162` 6px 원형 점 허용(타 용도 확장 금지).
- **버튼 위치**: 긍정·실행 버튼(챙기기, 확정 등)은 왼쪽, 취소·거절 같은 나머지 버튼은 오른쪽. 세로로 쌓을 때는 긍정 버튼이 위.
- **알림 방식**: 모바일 화면에서 인라인 얼럿은 불필요하게 많은 공간을 차지하므로 쓰지 않음. 행동 결과와 가벼운 오류는 토스트로 알리고, 사용자의 흐름을 끊을 만큼 중요한 알림(화면에 꼭 필요한 조회 실패 등)은 바텀시트 모달로 띄움. 시트를 닫아도 그 자리에 다시 불러오기 버튼을 남겨 빈 화면으로 오해하지 않게 함.
- **공용 토스트 & 하단 `GlobalNav`**: 토스트는 상단 중앙 `surface.high` + `border.strong` 1px + 6px 상태 점. `GlobalNav`는 하단 플로팅 독(`rgba(14, 15, 19, 0.70)` + `blur(16px)` + `1px` 보더 + `radius: 10px`), 레이드는 `전술지도·가방·임무통신·거점`, 거점은 `홈·창고·숙소·거래소`.
