import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

let viteServer;
let controlsCssMod;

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

  controlsCssMod = await viteServer.ssrLoadModule("/src/styles/controls.css.ts");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("공용 UI 컨트롤 스타일 모듈(controls.css.ts) 회귀 검증", () => {
  test("controls.css.ts가 7개 공용 컨트롤 프리미티브와 레시피 변형을 정상 export한다", () => {
    for (const name of [
      "textRetryButton",
      "subpageHeader",
      "subpageHeaderLeft",
      "backButton",
      "backArrow",
    ]) {
      assert.equal(typeof controlsCssMod[name], "string", `${name} must be a class string`);
      assert.ok(controlsCssMod[name].length > 0, `${name} must be non-empty`);
    }

    assert.equal(typeof controlsCssMod.portraitImage, "function");
    const alivePortrait = controlsCssMod.portraitImage({ dead: false });
    const deadPortrait = controlsCssMod.portraitImage({ dead: true });
    assert.equal(alivePortrait, controlsCssMod.portraitImage());
    assert.notEqual(alivePortrait, deadPortrait);

    assert.equal(typeof controlsCssMod.chevronIcon, "function");
    const closedChevron = controlsCssMod.chevronIcon({ open: false });
    const openChevron = controlsCssMod.chevronIcon({ open: true });
    assert.equal(closedChevron, controlsCssMod.chevronIcon());
    assert.notEqual(closedChevron, openChevron);
  });

  test("backButton과 textRetryButton에 &:focus-visible 포커스 아웃라인 규칙이 포함된다", () => {
    const source = readFileSync(
      resolve(gameRoot, "src/styles/controls.css.ts"),
      "utf8",
    );

    const backButtonBlock = source.match(
      /export const backButton = style\(\{[\s\S]*?\n\}\);/,
    );
    assert.ok(backButtonBlock, "backButton style block should exist");
    assert.match(backButtonBlock[0], /"&:focus-visible":\s*\{/);
    assert.match(
      backButtonBlock[0],
      /outline:\s*`2px solid \$\{vars\.text\.primary\}`/,
    );

    const textRetryBlock = source.match(
      /export const textRetryButton = style\(\{[\s\S]*?\n\}\);/,
    );
    assert.ok(textRetryBlock, "textRetryButton style block should exist");
    assert.match(textRetryBlock[0], /"&:focus-visible":\s*\{/);
    assert.match(
      textRetryBlock[0],
      /outline:\s*`2px solid \$\{vars\.text\.primary\}`/,
    );
  });

  test("통합 대상 소비자 9개 파일이 @/styles/controls.css를 직접 import한다", () => {
    const consumerPaths = [
      "src/components/common/DevelopmentAccountGate.tsx",
      "src/components/itemSlot/Backpack.tsx",
      "src/components/lobby/questChat/QuestChat.tsx",
      "src/components/lobby/MissionChatPage.tsx",
      "src/routes/base/staging.tsx",
      "src/components/field/FieldCharacterInfo.tsx",
      "src/components/lobby/CharacterCard.tsx",
      "src/components/common/SystemFaultScreen.tsx",
      "src/components/common/WebGLFallbackCard.tsx",
    ];

    for (const relPath of consumerPaths) {
      const source = readFileSync(resolve(gameRoot, relPath), "utf8");
      assert.match(
        source,
        /from "@\/styles\/controls\.css"/,
        `${relPath} should import shared control styles directly from @/styles/controls.css`,
      );
    }
  });
});
