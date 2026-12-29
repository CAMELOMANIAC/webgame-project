import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

let viteServer;
let useToastMod;
let toastAtomMod;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    logLevel: "error",
    resolve: {
      alias: {
        "@webgame/types": resolve(
          gameRoot,
          "../../packages/types/src/index.ts",
        ),
      },
    },
    server: { middlewareMode: true },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });

  useToastMod = await viteServer.ssrLoadModule("/src/utils/hooks/useToast.ts");
  toastAtomMod = await viteServer.ssrLoadModule("/src/atoms/toastAtom.ts");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("공용 상단 토스트 확장(persistent, dedupeKey, actionLabel, dismissByKey)", () => {
  test("createStatusToast는 dedupeKey, persistent, actionLabel/onAction을 반영한다", () => {
    let clicked = false;
    const toast = useToastMod.createStatusToast(
      "negative",
      "이동 결과 확인 실패",
      {
        dedupeKey: "navigation-recovery",
        persistent: true,
        actionLabel: "다시 확인",
        onAction: () => {
          clicked = true;
        },
      },
    );

    assert.equal(toast.kind, "status");
    assert.equal(toast.tone, "negative");
    assert.equal(toast.dedupeKey, "navigation-recovery");
    assert.equal(toast.key, "navigation-recovery");
    assert.equal(toast.persistent, true);
    assert.equal(toast.action?.label, "다시 확인");
    toast.action?.onClick();
    assert.equal(clicked, true);
  });

  test("upsertToast는 동일 dedupeKey 토스트를 중복 누적하지 않고 기존 id를 유지한 채 갱신한다", () => {
    const first = useToastMod.createStatusToast(
      "negative",
      "이동 결과 확인 실패",
      {
        dedupeKey: "navigation-recovery",
        persistent: true,
        actionLabel: "다시 확인",
        onAction: () => {},
      },
    );
    const list1 = useToastMod.upsertToast([], first);
    assert.equal(list1.length, 1);

    const second = useToastMod.createStatusToast(
      "negative",
      "미처리 이동 요청",
      {
        dedupeKey: "navigation-recovery",
        persistent: true,
        actionLabel: "다시 시도",
        onAction: () => {},
      },
    );
    const list2 = useToastMod.upsertToast(list1, second);
    assert.equal(list2.length, 1);
    assert.equal(list2[0].id, first.id);
    assert.equal(list2[0].message, "미처리 이동 요청");
    assert.equal(list2[0].action?.label, "다시 시도");
    assert.equal(list2[0].exiting, false);
  });

  test("MAX_VISIBLE_TOASTS 초과 시 일반 토스트를 우선 정리하고 영구 복구 토스트를 유지한다", () => {
    let list = useToastMod.upsertToast(
      [],
      useToastMod.createStatusToast("negative", "보관함 조회 실패", {
        dedupeKey: "lab-query-recovery",
        persistent: true,
        actionLabel: "다시 시도",
        onAction: () => {},
      }),
    );

    for (let i = 0; i < toastAtomMod.MAX_VISIBLE_TOASTS + 1; i += 1) {
      list = useToastMod.upsertToast(
        list,
        useToastMod.createStatusToast("positive", `일반 알림 ${i}`),
      );
    }

    const persistentToast = list.find(
      (item) => item.dedupeKey === "lab-query-recovery",
    );
    assert.ok(persistentToast);
    assert.equal(persistentToast.exiting, false);

    const activeCount = list.filter((item) => !item.exiting).length;
    assert.equal(activeCount, toastAtomMod.MAX_VISIBLE_TOASTS);
  });

  test("dismissToastByKeyInList는 일치하는 dedupeKey 토스트를 자동 해제(exiting: true)한다", () => {
    const recovery = useToastMod.createStatusToast(
      "negative",
      "정산 기록 조회 실패",
      {
        dedupeKey: "field-result-summary-recovery",
        persistent: true,
      },
    );
    const other = useToastMod.createStatusToast("positive", "완료", {
      dedupeKey: "other-toast",
    });
    const list = useToastMod.upsertToast(
      useToastMod.upsertToast([], recovery),
      other,
    );

    const dismissed = useToastMod.dismissToastByKeyInList(
      list,
      "field-result-summary-recovery",
    );
    assert.equal(
      dismissed.find(
        (item) => item.dedupeKey === "field-result-summary-recovery",
      )?.exiting,
      true,
    );
    assert.equal(
      dismissed.find((item) => item.dedupeKey === "other-toast")?.exiting,
      false,
    );
  });
});

describe("인라인 얼럿·배너·복구 패널·검증 힌트 축소 회귀 검증", () => {
  test("ToastViewport는 상단 안전 영역(--toast-top-inset)과 role/aria-live 분리를 유지한다", () => {
    const tsx = readFileSync(
      resolve(gameRoot, "src/components/common/toast/ToastViewport.tsx"),
      "utf8",
    );
    const css = readFileSync(
      resolve(gameRoot, "src/components/common/toast/ToastViewport.css.ts"),
      "utf8",
    );

    assert.match(css, /top:\s*"var\(--toast-top-inset,\s*16px\)"/);
    assert.match(tsx, /isAssertiveAlert\s*\?\s*"alert"\s*:\s*"status"/);
    assert.match(tsx, /isAssertiveAlert\s*\?\s*"assertive"\s*:\s*"polite"/);
    assert.match(
      tsx,
      /if\s*\(toast\.persistent\s*\|\|\s*paused\s*\|\|\s*toast\.exiting\)/,
    );
  });

  test("NavigationRecovery는 상단 오버레이를 제거하고 공용 상단 액션 토스트를 발행한다", () => {
    const source = readFileSync(
      resolve(gameRoot, "src/components/field/NavigationRecovery.tsx"),
      "utf8",
    );
    assert.equal(
      existsSync(
        resolve(gameRoot, "src/components/field/NavigationRecovery.css.ts"),
      ),
      false,
    );
    assert.doesNotMatch(source, /<aside/);
    assert.doesNotMatch(source, /role="alert"/);
    assert.match(source, /dedupeKey:\s*NAV_RECOVERY_TOAST_KEY/);
    assert.match(source, /persistent:\s*true/);
    assert.match(source, /dismissByKey\(NAV_RECOVERY_TOAST_KEY\)/);
    assert.match(source, /return null;/);
  });

  test("조회 실패는 인라인 패널 대신 바텀시트로 알리고, 닫은 뒤에도 다시 불러올 수 있다", async () => {
    assert.equal(
      existsSync(
        resolve(gameRoot, "src/components/common/QueryRecoveryPanel.tsx"),
      ),
      false,
    );
    const { QueryRecoverySheet } = await viteServer.ssrLoadModule(
      "/src/components/common/QueryRecoverySheet.tsx",
    );
    const html = renderToStaticMarkup(
      createElement(QueryRecoverySheet, {
        title: "창고를 불러오지 못했습니다",
        onRetry: () => {},
      }),
    );
    const [inPlace, dialog] = html.split("<dialog");
    assert.match(inPlace, /다시 불러오기/);
    assert.match(dialog, /창고를 불러오지 못했습니다/);
    assert.match(dialog, /다시 불러오기/);
    assert.doesNotMatch(html, /role="alert"/);

    const withSecondary = renderToStaticMarkup(
      createElement(QueryRecoverySheet, {
        title: "창고를 불러오지 못했습니다",
        onRetry: () => {},
        trigger: { label: "진입 지점 다시 불러오기", className: "cta" },
        secondaryAction: { label: "지금 장비로 진행", onClick: () => {} },
      }),
    );
    const [trigger, sheet] = withSecondary.split("<dialog");
    assert.match(trigger, /class="cta"[^>]*>진입 지점 다시 불러오기/);
    assert.match(sheet, /다시 불러오기<\/button>.*지금 장비로 진행<\/button>/);
  });

  test("배치 전 경고는 바텀시트로 띄우고 배치 버튼을 왼쪽에 둔다", async () => {
    const { StagingReadinessSheet } = await viteServer.ssrLoadModule(
      "/src/components/lobby/StagingReadinessSheet.tsx",
    );
    const html = renderToStaticMarkup(
      createElement(StagingReadinessSheet, {
        warnings: [
          {
            code: "NO_CONSUMABLES",
            label: "소모품 미휴대",
            detail: "가방에 회복·식량 소모품이 없습니다.",
            telemetry: "소모품 0개",
          },
        ],
        isPending: false,
        onDeploy: () => {},
        onEditLoadout: () => {},
        onClose: () => {},
      }),
    );
    assert.match(html, /소모품 없이 배치할까요\?/);
    assert.match(html, /그대로 배치<\/button>.*장비 고르기<\/button>/);
  });

  test("창고 격자는 재료 태그 대신 이름을 표시하고 길게 눌러야 드래그된다", () => {
    const source = readFileSync(
      resolve(gameRoot, "src/components/lobby/LoadoutEditor.tsx"),
      "utf8",
    );
    const css = readFileSync(
      resolve(gameRoot, "src/components/lobby/LoadoutEditor.css.ts"),
      "utf8",
    );
    assert.match(source, /stashItemName}>{item\.weaponMaster\.name}/);
    assert.match(source, /useSensor\(TouchSensor,[\s\S]*?delay:/);
    assert.doesNotMatch(source, /PointerSensor/);
    assert.match(css, /repeat\(5, minmax\(0, 1fr\)\)/);
  });

  test("base/lab.tsx와 field/result.tsx는 인라인 QueryRecoveryPanel과 missionBanner를 제거한다", () => {
    const labSource = readFileSync(
      resolve(gameRoot, "src/routes/base/lab.tsx"),
      "utf8",
    );
    const resultSource = readFileSync(
      resolve(gameRoot, "src/routes/field/result.tsx"),
      "utf8",
    );

    assert.doesNotMatch(labSource, /QueryRecoveryPanel/);
    assert.match(labSource, /persistent:\s*true/);
    assert.match(labSource, /dismissByKey\(LAB_RECOVERY_TOAST_KEY\)/);

    assert.doesNotMatch(resultSource, /QueryRecoveryPanel/);
    assert.doesNotMatch(resultSource, /missionBanner/);
    assert.match(resultSource, /missionStatusTag/);
    assert.match(resultSource, /persistent:\s*true/);
    assert.match(
      resultSource,
      /dismissByKey\(FIELD_RESULT_RECOVERY_TOAST_KEY\)/,
    );
  });

  test("QuestChat, Backpack, DevelopmentAccountGate는 QueryRecoveryPanel 및 role=alert 박스를 제거한다", () => {
    for (const relPath of [
      "src/components/lobby/questChat/QuestChat.tsx",
      "src/components/itemSlot/Backpack.tsx",
      "src/components/common/DevelopmentAccountGate.tsx",
    ]) {
      const source = readFileSync(resolve(gameRoot, relPath), "utf8");
      assert.doesNotMatch(source, /QueryRecoveryPanel/, relPath);
      assert.doesNotMatch(source, /role="alert"/, relPath);
      assert.match(source, /다시 불러오기/, relPath);
    }
  });

  test("market.tsx와 MarketActionSheet.tsx는 validationHint를 제거하고 버튼 맥락 라벨과 입력창 부정 보더를 사용한다", () => {
    const marketSource = readFileSync(
      resolve(gameRoot, "src/routes/base/market.tsx"),
      "utf8",
    );
    const sheetSource = readFileSync(
      resolve(gameRoot, "src/components/lobby/MarketActionSheet.tsx"),
      "utf8",
    );
    const listingUtilSource = readFileSync(
      resolve(gameRoot, "src/utils/marketListing.ts"),
      "utf8",
    );
    assert.doesNotMatch(marketSource, /validationHint/);
    assert.doesNotMatch(sheetSource, /validationHint/);
    assert.match(
      listingUtilSource,
      /최소 \$\{minNextBid\.toLocaleString\(\)\} CR/,
    );
    assert.match(listingUtilSource, /"크레딧 부족"/);
    assert.match(sheetSource, /numberInputInvalid/);
    assert.match(sheetSource, /aria-invalid=/);
  });

  test("MissionJournal은 pendingBanner 대신 헤더 pendingBadge를, ItemDetailModal은 noticeBox 제거를 유지한다", () => {
    const journalSource = readFileSync(
      resolve(gameRoot, "src/components/lobby/MissionJournal.tsx"),
      "utf8",
    );
    const modalSource = readFileSync(
      resolve(gameRoot, "src/components/itemSlot/ItemDetailModal.tsx"),
      "utf8",
    );

    assert.doesNotMatch(journalSource, /pendingBanner/);
    assert.match(journalSource, /pendingBadge/);
    assert.doesNotMatch(modalSource, /noticeBox/);
  });
});
