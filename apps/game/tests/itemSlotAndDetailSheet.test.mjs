import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

let viteServer;
let itemSlotContentMod;
let itemSlotCssMod;
let itemDetailModalCssMod;
let TierMark;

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

  itemSlotContentMod = await viteServer.ssrLoadModule(
    "/src/utils/itemSlotLabel.ts",
  );
  itemSlotCssMod = await viteServer.ssrLoadModule(
    "/src/components/itemSlot/ItemSlot.css.ts",
  );
  itemDetailModalCssMod = await viteServer.ssrLoadModule(
    "/src/components/itemSlot/ItemDetailModal.css.ts",
  );
  TierMark = (
    await viteServer.ssrLoadModule("/src/components/itemSlot/TierMark.tsx")
  ).default;
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("아이콘 전용 슬롯 및 접근성 라벨 검증", () => {
  test("TierMark는 티어를 막대 개수로, 유니크와 소모품은 다른 모양으로 표시한다", () => {
    const render = (tier) =>
      renderToStaticMarkup(createElement(TierMark, { tier }));
    const count = (html, className) => html.split(`"${className}"`).length - 1;
    const { tierBar, tierDiamond, tierRing } = itemSlotCssMod;

    assert.equal(count(render("T1"), tierBar), 1);
    assert.equal(count(render("T2"), tierBar), 2);
    assert.equal(count(render("UNIQUE"), tierDiamond), 1);
    assert.equal(count(render("CONSUMABLE"), tierRing), 1);
    assert.equal(render("MATERIAL"), "");
  });

  test("ItemSlotContent는 itemNameLabel을 렌더링하지 않고 formatSlotAriaLabel을 제공한다", () => {
    const contentSource = readFileSync(
      resolve(gameRoot, "src/components/itemSlot/ItemSlotContent.tsx"),
      "utf8",
    );
    assert.doesNotMatch(contentSource, /itemNameLabel/);
    assert.equal(itemSlotCssMod.itemNameLabel, undefined);

    assert.equal(
      itemSlotContentMod.formatSlotAriaLabel("강화 전술 단검"),
      "강화 전술 단검",
    );
    assert.equal(
      itemSlotContentMod.formatSlotAriaLabel("응급 붕대", 1),
      "응급 붕대",
    );
    assert.equal(
      itemSlotContentMod.formatSlotAriaLabel("응급 붕대", 3),
      "응급 붕대 ×3",
    );
  });

  test("EquipmentSlot, BackpackSlot, LoadoutEditor 슬롯이 formatSlotAriaLabel로 aria-label을 부여한다", () => {
    for (const relPath of [
      "src/components/itemSlot/EquipmentSlot.tsx",
      "src/components/itemSlot/BackpackSlot.tsx",
      "src/components/lobby/LoadoutEditor.tsx",
    ]) {
      const source = readFileSync(resolve(gameRoot, relPath), "utf8");
      assert.match(
        source,
        /aria-label=\{[^}]*formatSlotAriaLabel\(/,
        `${relPath} should set aria-label via formatSlotAriaLabel`,
      );
    }
  });
});

describe("Equipment 1행 시너지 배지 및 상세 시트 검증", () => {
  test("Equipment는 1행 시너지 N/M 배지 버튼과 시너지 상세 dialog를 렌더링한다", () => {
    const equipmentSource = readFileSync(
      resolve(gameRoot, "src/components/itemSlot/Equipment.tsx"),
      "utf8",
    );
    const equipmentCssSource = readFileSync(
      resolve(gameRoot, "src/components/itemSlot/Equipment.css.ts"),
      "utf8",
    );

    assert.match(equipmentSource, /synergyTriggerButton/);
    assert.match(equipmentSource, /aria-haspopup="dialog"/);
    assert.match(equipmentSource, /<span>시너지<\/span>/);
    assert.match(equipmentSource, /<BottomSheetDialog/);
    assert.match(equipmentCssSource, /flexWrap:\s*"nowrap"/);
    assert.doesNotMatch(equipmentCssSource, /pointerEvents:\s*"none"/);
  });
});

describe("ItemDetailModal 모바일 하단 시트, 44px 터치 타깃, 2탭 및 noticeBox 제거 검증", () => {
  test("ItemDetailModal은 바텀 시트, 44px 헤더 제어 버튼, 2탭 구조를 갖추며 noticeBox를 제거한다", () => {
    const modalSource = readFileSync(
      resolve(gameRoot, "src/components/itemSlot/ItemDetailModal.tsx"),
      "utf8",
    );
    const modalCssSource = readFileSync(
      resolve(gameRoot, "src/components/itemSlot/ItemDetailModal.css.ts"),
      "utf8",
    );
    const sheetCssSource = readFileSync(
      resolve(gameRoot, "src/components/common/BottomSheetDialog.css.ts"),
      "utf8",
    );

    assert.equal(itemDetailModalCssMod.noticeBox, undefined);
    assert.doesNotMatch(modalSource, /noticeBox/);
    assert.doesNotMatch(modalSource, /ItemDetailNotice/);
    assert.match(modalSource, /<BottomSheetDialog/);
    assert.match(modalSource, /role="tablist"/);
    assert.match(modalSource, /개요/);
    assert.match(modalSource, /조합·출처/);
    assert.match(modalSource, /hasCraftOrSource/);

    assert.match(sheetCssSource, /margin:\s*"auto auto 0"/);
    assert.match(
      modalCssSource,
      /backBtn[\s\S]*?minWidth:\s*"44px"[\s\S]*?height:\s*"44px"/,
    );
    assert.match(
      sheetCssSource,
      /closeButton[\s\S]*?width:\s*"44px"[\s\S]*?height:\s*"44px"/,
    );
  });

  test("field/index.tsx는 무게 초과 시 notice 대신 비활성 문맥형 CTA 라벨을 전달한다", () => {
    const fieldSource = readFileSync(
      resolve(gameRoot, "src/routes/field/index.tsx"),
      "utf8",
    );
    assert.doesNotMatch(fieldSource, /notice:/);
    assert.match(
      fieldSource,
      /무게 초과 · \+\$\{formatWeight\(deficitWeight\)\}kg/,
    );
  });
});
