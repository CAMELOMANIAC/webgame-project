import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const gameRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

let viteServer;
let useNativeDialogSheetMod;
let BottomSheetDialog;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    configFile: resolve(gameRoot, "vite.config.ts"),
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    logLevel: "error",
  });
  useNativeDialogSheetMod = await viteServer.ssrLoadModule(
    "/src/utils/hooks/useNativeDialogSheet.ts",
  );
  BottomSheetDialog = (
    await viteServer.ssrLoadModule(
      "/src/components/common/BottomSheetDialog.tsx",
    )
  ).BottomSheetDialog;
});

after(async () => {
  await viteServer?.close();
});

function createMockDialog(
  rect = { left: 10, right: 400, top: 200, bottom: 800 },
) {
  const listeners = new Map();
  let showModalCalls = 0;
  let closeCalls = 0;

  const dialog = {
    open: false,
    returnValue: "initial",
    showModal() {
      showModalCalls += 1;
      this.open = true;
    },
    close() {
      closeCalls += 1;
      this.open = false;
    },
    getBoundingClientRect() {
      return rect;
    },
    addEventListener(type, listener) {
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      if (listeners.get(type) === listener) {
        listeners.delete(type);
      }
    },
    dispatchPointer(type, clientX, clientY) {
      listeners.get(type)?.({ clientX, clientY });
    },
    get counts() {
      return { showModalCalls, closeCalls };
    },
    get listenerCount() {
      return listeners.size;
    },
  };

  return dialog;
}

describe("useNativeDialogSheet 수명주기, 폴백 및 닫기 잠금 검증", () => {
  test("resolveDialogClosedBy는 preventClose와 closeOnBackdrop 조합에 맞는 closedby 값을 반환한다", () => {
    const { resolveDialogClosedBy } = useNativeDialogSheetMod;

    assert.equal(
      resolveDialogClosedBy({ closeOnBackdrop: true, preventClose: false }),
      "any",
    );
    assert.equal(
      resolveDialogClosedBy({ closeOnBackdrop: false, preventClose: false }),
      "closerequest",
    );
    assert.equal(
      resolveDialogClosedBy({ closeOnBackdrop: true, preventClose: true }),
      "none",
    );
    assert.equal(
      resolveDialogClosedBy({ closeOnBackdrop: false, preventClose: true }),
      "none",
    );
  });

  test("syncDialogOpenState는 open 변화에 따라 showModal/close를 동기화하고 initialFocusRef에 포커스를 이동한다", () => {
    const { syncDialogOpenState } = useNativeDialogSheetMod;
    const dialog = createMockDialog();
    let focused = 0;
    const focusTarget = {
      focus() {
        focused += 1;
      },
    };

    syncDialogOpenState(dialog, true, focusTarget);
    assert.equal(dialog.open, true);
    assert.equal(dialog.counts.showModalCalls, 1);
    assert.equal(focused, 1);

    // 이미 열린 상태에서 재호출 시 중복 showModal 및 포커스 이동을 하지 않는다.
    syncDialogOpenState(dialog, true, focusTarget);
    assert.equal(dialog.counts.showModalCalls, 1);
    assert.equal(focused, 1);

    syncDialogOpenState(dialog, false, focusTarget);
    assert.equal(dialog.open, false);
    assert.equal(dialog.counts.closeCalls, 1);
  });

  test("attachBackdropPointerFallback은 closedBy 미지원 브라우저에서만 바깥 포인터 클릭 닫기를 수행하고 closeOnBackdrop=false와 preventClose를 존중한다", () => {
    const { attachBackdropPointerFallback } = useNativeDialogSheetMod;

    const supportedDialog = createMockDialog();
    const detachSupported = attachBackdropPointerFallback(supportedDialog, {
      getCloseOnBackdrop: () => true,
      getPreventClose: () => false,
      supportsClosedBy: true,
    });
    assert.equal(supportedDialog.listenerCount, 0);
    detachSupported();

    const dialog = createMockDialog();
    let closeOnBackdrop = true;
    let preventClose = false;
    const detach = attachBackdropPointerFallback(dialog, {
      getCloseOnBackdrop: () => closeOnBackdrop,
      getPreventClose: () => preventClose,
      supportsClosedBy: false,
    });
    assert.equal(dialog.listenerCount, 2);

    // 시트 내부에서 시작해 바깥에서 뗀 드래그는 닫지 않는다.
    dialog.open = true;
    dialog.dispatchPointer("pointerdown", 100, 300);
    dialog.dispatchPointer("pointerup", 5, 50);
    assert.equal(dialog.counts.closeCalls, 0);

    // closeOnBackdrop=false면 바깥 클릭을 무시한다.
    closeOnBackdrop = false;
    dialog.dispatchPointer("pointerdown", 5, 50);
    dialog.dispatchPointer("pointerup", 5, 50);
    assert.equal(dialog.counts.closeCalls, 0);

    // preventClose=true면 바깥 클릭을 무시한다.
    closeOnBackdrop = true;
    preventClose = true;
    dialog.dispatchPointer("pointerdown", 5, 50);
    dialog.dispatchPointer("pointerup", 5, 50);
    assert.equal(dialog.counts.closeCalls, 0);

    // 둘 다 허용되면 바깥 pointerdown + pointerup 시 닫는다.
    preventClose = false;
    dialog.dispatchPointer("pointerdown", 5, 50);
    dialog.dispatchPointer("pointerup", 5, 50);
    assert.equal(dialog.counts.closeCalls, 1);

    detach();
    assert.equal(dialog.listenerCount, 0);
  });

  test("createDialogCloseHandlers는 preventClose 중 cancel을 차단하고 강제 close 시 재오픈하며 returnValue를 초기화한다", () => {
    const { createDialogCloseHandlers } = useNativeDialogSheetMod;
    const dialog = createMockDialog();
    let open = true;
    let preventClose = true;
    let closeCallbacks = 0;

    const { handleCancel, handleClose } = createDialogCloseHandlers({
      getDialog: () => dialog,
      getOpen: () => open,
      getPreventClose: () => preventClose,
      onClose: () => {
        closeCallbacks += 1;
      },
    });

    let prevented = false;
    handleCancel({
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true);

    dialog.open = false;
    dialog.returnValue = "dismiss";
    handleClose();
    assert.equal(dialog.returnValue, "");
    assert.equal(dialog.open, true);
    assert.equal(dialog.counts.showModalCalls, 1);
    assert.equal(closeCallbacks, 0);

    preventClose = false;
    prevented = false;
    handleCancel({
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, false);

    dialog.open = false;
    dialog.returnValue = "ok";
    handleClose();
    assert.equal(dialog.returnValue, "");
    assert.equal(closeCallbacks, 1);
  });
});

describe("BottomSheetDialog 렌더링 및 7개 시트 통합 계약 검증", () => {
  test("BottomSheetDialog는 closeOnBackdrop, preventClose, transparent surface, topSlot, showCloseButton 옵션을 정확히 반영한다", () => {
    const lockedHtml = renderToStaticMarkup(
      React.createElement(
        BottomSheetDialog,
        {
          open: true,
          onClose: () => {},
          closeOnBackdrop: false,
          preventClose: true,
          title: "잠긴 시트",
        },
        React.createElement("p", null, "본문"),
      ),
    );
    assert.match(lockedHtml, /<dialog\b[^>]*closedby="none"/);
    assert.match(lockedHtml, /aria-labelledby="/);
    assert.match(lockedHtml, /aria-label="닫기"[^>]*disabled=""/);

    const noBackdropHtml = renderToStaticMarkup(
      React.createElement(BottomSheetDialog, {
        open: true,
        onClose: () => {},
        closeOnBackdrop: false,
        showCloseButton: false,
        title: "탈출 확인",
      }),
    );
    assert.match(noBackdropHtml, /<dialog\b[^>]*closedby="closerequest"/);
    assert.doesNotMatch(noBackdropHtml, /aria-label="닫기"/);

    const transparentHtml = renderToStaticMarkup(
      React.createElement(
        BottomSheetDialog,
        {
          open: true,
          onClose: () => {},
          surface: "transparent",
          backdrop: "subtle",
          showDragHandle: true,
          title: "전투 유닛",
          closeLabel: "무장 시트 닫기",
          topSlot: React.createElement("div", { "data-top-slot": "retreat" }),
        },
        React.createElement("div", null, "슬롯"),
      ),
    );
    assert.match(transparentHtml, /<dialog\b[^>]*closedby="any"/);
    assert.match(transparentHtml, /data-top-slot="retreat"/);
    assert.match(transparentHtml, /data-sheet-panel=""/);
    assert.match(transparentHtml, /aria-label="무장 시트 닫기"/);
  });

  test("7개 시트 컴포넌트가 BottomSheetDialog를 사용하고 중복 dialog 수명주기 및 QueryRecoverySheet.css 교차 임포트를 제거한다", () => {
    const sheetFiles = [
      "src/components/itemSlot/ItemDetailModal.tsx",
      "src/components/lobby/MarketActionSheet.tsx",
      "src/components/itemSlot/Equipment.tsx",
      "src/components/field/ExtractionConfirmSheet.tsx",
      "src/components/combat/CombatUnitDetailModal.tsx",
      "src/components/common/QueryRecoverySheet.tsx",
      "src/components/lobby/StagingReadinessSheet.tsx",
    ];

    for (const relPath of sheetFiles) {
      const source = readFileSync(resolve(gameRoot, relPath), "utf8");
      assert.match(
        source,
        /<BottomSheetDialog/,
        `${relPath} should render BottomSheetDialog`,
      );
      assert.doesNotMatch(
        source,
        /\.showModal\(/,
        `${relPath} should not call showModal directly`,
      );
      assert.doesNotMatch(
        source,
        /"closedBy" in HTMLDialogElement\.prototype/,
        `${relPath} should not duplicate closedBy fallback`,
      );
    }

    const stagingSheetSource = readFileSync(
      resolve(gameRoot, "src/components/lobby/StagingReadinessSheet.tsx"),
      "utf8",
    );
    assert.doesNotMatch(stagingSheetSource, /QueryRecoverySheet\.css/);
  });
});
