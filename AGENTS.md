# AGENTS.md

`webgame-project` 저장소의 AI 코딩 에이전트 표준 지침입니다. 모든 작업 전 관련 문서를 먼저 확인하세요.

- **[README.md](./README.md)**: 워크스페이스 구조, 로컬 테스트 DB, 실행·검증 명령
- **[PLAN.md](./PLAN.md)**: 현재 구현된 게임 루프, 데이터 모델, REST API, 핵심 규칙
- **[DESIGN.md](./DESIGN.md)**: 비주얼 스타일 가이드 (**"Precision Tactical Instrument"**)
- **[TODO.md](./TODO.md)**: 남은 작업 백로그
- **[docs/STORY.md](./docs/STORY.md)**: 세계관 확정/미확정 설정 및 서사·대화 작성 가이드
- **[docs/quest-story-dialogue.md](./docs/quest-story-dialogue.md)**: 퀘스트 대화 원고(코드 생성 원본 — 수정 시 `pnpm --filter server story:generate` 실행)

> **작업 원칙**
>
> - 요구사항이나 기획이 모호하면 임의로 추측해 구현하지 말고 즉시 중단한 뒤 사용자에게 질문하세요.
> - **UI에는 플레이에 필요한 정보만 노출합니다.** 툴팁·안내 문구·장식용 상태 표기를 임의로 추가하지 말고, 요청 범위에 없는 새 기능이나 툴팁은 구현 전 사용자와 합의하세요.
> - 스토리 내용은 직접 설명하지 않고 플레이 과정에서 자연스럽게 체득하도록 합니다.

---

## 1. 모노레포 및 명령어 규칙

- 패키지 매니저는 **`pnpm`만 사용**합니다(`npm`, `npx` 금지, 일회성 실행은 `pnpm dlx`).
- 구성: `apps/game`(React 19 · Vite · TanStack Router · Jotai · React Query · Vanilla Extract · Three.js), `apps/server`(Fastify · Drizzle ORM · PostgreSQL), `packages/types`(`@webgame/types`).
- 패키지 추가/실행: `pnpm add <pkg> --filter <workspace>`, `pnpm --filter <workspace> <script>`.

---

## 2. 공통 코딩·검증·커밋 규칙

1. **엄격한 TypeScript (`any` 금지)**: 명시적 `any`를 사용하지 마세요. 클라이언트·서버 공유 타입은 `packages/types`에 정의합니다.
2. **검증 절차 (Definition of Done)**:
   - **문서(`*.md`, 단 `docs/quest-story-dialogue.md` 제외)·주석/포맷팅·단순 텍스트 리터럴·CSS 수치 변경(속성·임포트·토큰·타입 변경 없음)·임포트/타입 변경 없는 정적 에셋 교체·비빌드 메타 파일(`.gitignore`, 에디터 설정, `.env.example` 등)**: 테스트·빌드·린트 등 검증을 실행하지 않습니다(최종 커밋 전 포함).
   - **PR 작업 시 에이전트 로컬 검증과 CI 역할 분리**: GitHub Actions CI가 실행되는 PR 작업에서는 코딩 에이전트가 로컬에서 전체 모노레포 `pnpm check-types`, `pnpm test`, `pnpm build`, `pnpm lint` 및 전체 `pnpm --filter server test:integration`을 중복 실행하지 않습니다.
     - **코딩 에이전트(로컬 타깃 확인)**: 수정한 파일·패키지 범위의 타깃 확인만 수행합니다(예: 수정한 테스트 파일 실행, 변경 패키지의 `pnpm --filter <workspace> check-types`/린트, `docs/quest-story-dialogue.md` 수정 시 `pnpm --filter server story:generate` 등 특화 스크립트).
     - **GitHub Actions CI(전체 워크스페이스 최종 검증)**: 전체 모노레포 최종 검증(`Format Check`, `Check Types`, `Lint`, `Test`, `Build`, `Integration Test`)은 GitHub Actions CI에 위임합니다. CI가 실패하면 실패 잡의 로그를 확인해 원인을 수정하고 재검증합니다.
   - **CI가 실행되지 않는 로컬 전용 작업**: 필요 시 변경 범위에 맞춰 패키지 단위(`pnpm --filter <workspace> ...`) 또는 전체 검증(`pnpm format:check`, `pnpm check-types`, `pnpm test`, `pnpm build`, `pnpm lint`)을 선택 실행합니다.
   - **포맷팅·CSS 린트 및 프리커밋 훅**:
     - `pnpm format:check`: 저장소 루트에서 파일을 수정하지 않고 `**/*.{ts,tsx,md}` 대상 Prettier 포맷 검사를 실행합니다(미포맷 파일이 있으면 0이 아닌 종료 코드로 실패하며 CI `Format Check` 잡에서도 동일하게 실행됩니다).
     - `pnpm format`: 저장소 루트에서 Prettier 쓰기 모드로 포맷을 일괄 정리합니다(로컬 훅을 거치지 않았거나 CI `Format Check`가 실패한 경우 실행해 스타일을 맞춥니다).
     - `pnpm --filter game lint:css`: `apps/game/stylelint.config.cjs` 기준으로 `apps/game/src/**/*.css`에 대해 `stylelint`를 실행합니다(`pnpm --filter game lint`에 포함됨).
     - **자동 프리커밋 훅 (`.husky/pre-commit`)**: 커밋 시 `pnpm exec lint-staged`가 자동 실행되어 스테이징된 `*.{ts,tsx,md}` 파일에 Prettier, 스테이징된 워크스페이스 소스 파일에 ESLint(`--max-warnings 0`), 스테이징된 `apps/game/**/*.css` 파일에 Stylelint(`--max-warnings 0`)를 적용하며 오류 시 커밋을 차단합니다. (`pnpm install` 시 `prepare` 스크립트가 Husky 훅을 자동 초기화합니다.)
   - **GitHub Actions CI (`.github/workflows/ci.yml`)**: `dev` 및 `main` 대상 `pull_request`·`push`와 재사용 호출(`workflow_call`)에서 아래 6개 병렬 잡이 자동 실행되며, `apps/server` 통합 테스트 경계(로컬 `webgame_test_*` DB 전용)를 포함한 전체 워크스페이스 최종 검증을 담당합니다.
     - `Format Check` (`format-check`) → `pnpm format:check`
     - `Check Types` (`check-types`) → `pnpm check-types`
     - `Lint` (`lint`) → `pnpm lint`
     - `Test` (`test`) → `pnpm test`
     - `Build` (`build`) → `pnpm build`
     - `Integration Test` (`integration-test`) → `postgres:16-alpine`(`127.0.0.1:5432/webgame_test_ci`) 기동 후 `pnpm --filter server db:push --force` → `pnpm --filter server test:integration`
   - **GitHub Actions 배포 (`.github/workflows/deploy.yml`)**: 태그(`v*`, `preview-*`) 푸시와 수동(`workflow_dispatch`) 배포 시 `verify` 잡이 `.github/workflows/ci.yml`을 `workflow_call`로 선행 실행해 6개 검증 잡을 모두 통과한 경우에만 배포를 진행합니다. `deploy-server`·`deploy-game`은 GitHub Environments(`production`/`preview`) 보호 아래 루트 `package.json`·`pnpm-lock.yaml`에 고정된 `pnpm exec vercel`로 사전 빌드 및 배포를 수행합니다.
3. **커밋 단위**: 서로 다른 작업을 거대한 단일 커밋으로 묶지 말고 논리적 단위로 잘게 나눕니다.
4. **커밋 메시지**: Conventional Commits(`type(scope): 요약`), **요약과 본문은 한국어**로 작성합니다.

---

## 3. 클라이언트 지침 (`apps/game`)

- **구조**: `src/styles/theme.css.ts`(전역 `vars` 토큰·공통 레시피), `src/atoms/`(Jotai), `src/components/{common,lobby,field,combat,itemSlot}/`(`PascalCase.tsx` + `PascalCase.css.ts`), `src/routes/`(TanStack Router 파일 기반), `src/utils/`(Named Export).
- **스타일링 (Vanilla Extract + `DESIGN.md`)**:
  - 모든 스타일은 `@vanilla-extract/css`·`@vanilla-extract/recipes`로 `*.css.ts`에 작성하고 `@/styles/theme.css`의 `vars` 토큰을 참조합니다.
  - 수치 데이터(HP, 스태미나, 중량, 쿨타임, 라운드, 좌표)에는 `fontVariantNumeric: "tabular-nums"`와 `vars.font.mono`를 적용합니다.
  - 유채색은 긍정·안정(`#85adff`)과 부정·위험(`#ff7162`) 2축 시맨틱 용도로만 제한하고, 최상위 실행 CTA는 솔리드 화이트(`#fafafa`)를 사용합니다.
  - **호버·포커스·선택(`hover`/`focus-visible`/`active`/`selected`) 강조에 파란색(`#85adff`, `vars.color.positive`, `vars.border.positive`)을 절대 사용하지 마세요.** UI 선택·호버 경계선은 반드시 진한 흰색(`#fafafa` / `vars.text.primary`)을 사용합니다.

- **단위 테스트 Vite 모듈 로더**: `apps/game` 단위 테스트에서 `@/`·`src/`·`@webgame/types` 경로 별칭, `.tsx`, `.css.ts` 등을 로드하기 위해 Vite 서버가 필요할 때는 직접 `vite`의 `createServer()`를 호출하지 말고 공용 경량 헬퍼 `apps/game/tests/helpers/createTestViteServer.mjs`의 `createTestViteServer()`를 사용합니다(`virtual:map-graph-assets` 및 `/@map-graph-assets/*.json` 미들웨어가 필요한 경우에만 `{ enableMapGraphAssets: true }` 옵션 전달).

---

## 4. 서버 지침 (`apps/server`)

- **구조**: `src/app.ts`(`buildApp({ database, logger })`)와 `src/index.ts`(포트 리스닝) 분리. `src/db/schema.ts`가 PostgreSQL 테이블·Enum·인덱스·관계의 단일 원본. `postgres` 드라이버 `prepare: false` 유지(Supabase Transaction Pooler 호환).
- **계층 분리**: 트랜잭션 비즈니스 로직은 `src/services/`, 입력 검증과 HTTP 응답 매핑은 `src/routes/`.
- **Vercel 사전 빌드 배포**: `apps/server/vercel.json`이 `pnpm --filter @webgame/types build && pnpm --filter server build`로 엄격한 TypeScript 사전 빌드를 실행하고, `apps/server/api/index.js`가 컴파일된 `apps/server/dist/apps/server/src/app.js` 핸들러를 서빙합니다. 로컬에서는 `pnpm --filter @webgame/types build && pnpm --filter server build`로 배포 빌드를 검증하며, Vercel 프로젝트 대시보드의 Root Directory(`apps/server`)와 Build Command가 `apps/server/vercel.json`과 일치하고 사전 빌드 프리뷰 배포가 확인된 뒤에는 기존 비엄격 Zod(`strictNullChecks: false`) 수동 `as` 단언 우회가 불필요합니다.
- **DB·테스트 안전**: 외부/운영 DB에 승인 없이 `db:push`하거나 파괴적 `db:seed`를 실행하지 마세요. `pnpm --filter server test`는 `apps/server/src/` 하위의 `*.integration.test.ts`를 제외한 모든 `*.test.ts` 인메모리/모킹 단위 테스트를 자동 탐색해 실행하며, `pnpm --filter server test:integration`은 로컬 `webgame_test_*` DB 전용입니다(PostgreSQL이 필요한 새 테스트는 반드시 `*.integration.test.ts` 접미사 사용).
