# 회성시 SF 생존 게임

한림그룹의 복귀 실험실에서 정비하고, 다중우주가 중첩된 회성시를 탐사하는 SF 익스트랙션 웹게임 모노레포입니다. 장비·능력치 기록을 가진 고스트와 비동기 전투를 진행하며, 동일 인물의 복수 생존자를 개별 상태로 보유할 수 있습니다.

## 문서

- [AGENTS.md](./AGENTS.md) — AI 에이전트 작업·코딩·검증 지침
- [PLAN.md](./PLAN.md) — 현재 구현된 게임 루프·데이터 모델·API·핵심 규칙
- [DESIGN.md](./DESIGN.md) — 비주얼 스타일 가이드 (`Precision Tactical Instrument`)
- [TODO.md](./TODO.md) — 남은 작업 백로그
- [docs/STORY.md](./docs/STORY.md) — 세계관 및 서사·대화 작성 가이드
- [docs/quest-story-dialogue.md](./docs/quest-story-dialogue.md) — 퀘스트 대화 원고 (**코드 생성 원본**, 삭제·임의 요약 금지)

## 구조

| 경로                           | 역할                                                                                          |
| :----------------------------- | :-------------------------------------------------------------------------------------------- |
| `apps/game`                    | React 19 · Vite · TanStack Router · Jotai · React Query · Vanilla Extract · Three.js · PixiJS |
| `apps/server`                  | Fastify · Drizzle ORM · PostgreSQL (Supabase 호환) — 전투·탐사·인벤토리·거래소·임무 정산      |
| `packages/types`               | 클라이언트·서버 공유 타입, 아이템/적/조합 카탈로그, 단일 원본 지도(`map_graph.json`)          |
| `apps/server/src/db/schema.ts` | Drizzle ORM PostgreSQL 스키마·Enum·인덱스·관계 단일 원본                                      |

## 환경 준비

- **필수 환경**: pnpm 9, Node.js (`--env-file` 지원, 루트 `.node-version` 기준 Node.js 24, `engines.node >=22`), Docker(로컬 테스트 DB용)
- 루트에서 `pnpm install` 실행 (`@webgame/types` 빌드 포함).
- 서버 환경변수는 `apps/server/.env.example`을 참고해 `apps/server/.env`에 `DATABASE_URL`·`DIRECT_URL`을 설정한다. Supabase Transaction Pooler 호환을 위해 `postgres` 드라이버 `prepare: false` 옵션을 유지한다.
- 외부/운영 데이터베이스는 사용자 승인 없이 스키마를 푸시하거나 시드하지 않는다.

## 로컬 테스트 DB 및 실행

일회용 로컬 PostgreSQL 16 컨테이너로 스키마 반영과 검증 서버 실행을 할 수 있다.

```sh
docker run --rm -d --name webgame-test \
  -e POSTGRES_USER=webgame_test \
  -e POSTGRES_PASSWORD=local-test-only \
  -e POSTGRES_DB=webgame_test_inventory \
  -p 127.0.0.1:55432:5432 postgres:16-alpine

export TEST_DATABASE_URL='postgresql://webgame_test:local-test-only@127.0.0.1:55432/webgame_test_inventory'

DATABASE_URL="$TEST_DATABASE_URL" DIRECT_URL="$TEST_DATABASE_URL" \
  pnpm --filter server db:push

pnpm --filter @webgame/types build
pnpm --filter server preview:test
```

다른 터미널에서 클라이언트를 실행한다.

```sh
pnpm --filter game dev --host 127.0.0.1
```

- 일반 통합 개발 실행: 루트에서 `pnpm dev` (`VITE_API_BASE_URL` 미지정 시 `http://localhost:3001`).
- 주요 주소: 거점 홈 `/#/base`, 탐사 중 거점 미리보기 `/#/field/user`, API 상태 확인 `GET /health`.
- 빌드된 서버 실행: `pnpm --filter server start` (또는 로컬 `.env` 확인 시 `pnpm --filter server exec node --env-file=.env dist/apps/server/src/index.js`).
- `preview:test`는 정상 종료 시 임시 데이터를 정리한다. 강제 종료 후에는 `docker stop webgame-test`로 컨테이너를 정리한다.
- **주의**: `pnpm --filter server db:seed`는 기존 데이터를 삭제·재생성하므로 일회용 테스트 DB 외에는 실행하지 않는다.

## 검증 명령

```sh
pnpm check-types                         # 전체 워크스페이스 TypeScript 타입 검사
pnpm test                                # 서버 단위/API 테스트 (DB 접속 없음)
pnpm build                               # 전체 빌드 (^build 의존성 순서 준수)
pnpm lint                                # 전체 워크스페이스 ESLint 검사
pnpm --filter @webgame/types build && pnpm --filter server build  # Vercel 서버 사전 빌드 동일 검증
pnpm --filter server test:integration    # 실제 DB 통합 테스트 (로컬 webgame_test_* 전용)
pnpm --filter server story:generate      # docs/quest-story-dialogue.md 수정 후 서버 대화 정의 갱신
```

> `test:integration`은 `.env`를 읽지 않으며 `TEST_DATABASE_URL`이 로컬 주소와 `webgame_test_*` 이름을 가리킬 때만 실행된다.

## Vercel 배포 (태그 기반)

- `apps/server/vercel.json`과 `apps/game/vercel.json` 모두 `"git": { "deploymentEnabled": false }`를 설정해 커밋별 자동 배포를 중단했다.
- 배포는 [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)이 **태그 푸시** 또는 **수동 실행(`workflow_dispatch`)** 으로만 수행한다.
  - `v*` 태그: `production` 환경 배포
  - `preview-*` 태그: `preview` 환경 배포 (Game의 Preview `VITE_API_BASE_URL`이 비어 있으면 같은 워크플로우에서 배포된 Server URL을 자동 주입)
  - `workflow_dispatch`: `environment`(`preview` | `production`), `target`(`all` | `server` | `game`) 선택 실행
- `apps/server/vercel.json`은 `pnpm --filter @webgame/types build && pnpm --filter server build`로 엄격한 TypeScript 사전 빌드를 수행하고, `apps/server/api/index.js`를 통해 컴파일된 `apps/server/dist/apps/server/src/app.js` 서버리스 핸들러를 서빙한다.
- Vercel 프로젝트 대시보드에서 **Root Directory**는 각각 `apps/server`, `apps/game`으로 설정하고 **Build Command**는 기본값(`vercel.json` 우선)을 유지한다.
- 필수 GitHub Secrets (4종): `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_SERVER_PROJECT_ID`, `VERCEL_GAME_PROJECT_ID`.
- Vercel 환경변수:
  - Server (`Preview` / `Production`): `DATABASE_URL`, `DIRECT_URL`, `CORS_ALLOWED_ORIGINS` (고정 도메인 쉼표 구분), `CORS_ALLOWED_ORIGIN_PATTERNS` (선택, 프로젝트 범위로 제한된 HTTPS 단일 레이블 프리뷰 패턴. 예: `https://webgame-project-game-*-your-scope.vercel.app`)
  - Game (`Preview` / `Production`): `VITE_API_BASE_URL` (Production 필수, Preview는 미설정 시 태그 배포 워크플로우가 방금 배포된 Server URL을 주입)
- 로컬에서 `pnpm --filter @webgame/types build && pnpm --filter server build`가 통과하면 Vercel에서도 동일한 엄격 컴파일 산출물로 배포된다.
