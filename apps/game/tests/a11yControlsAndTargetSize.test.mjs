import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

let viteServer;
let themeCssMod;
let combatLogCssMod;
let combatUnitDetailModalCssMod;
let fieldNavCssMod;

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

  themeCssMod = await viteServer.ssrLoadModule("/src/styles/theme.css.ts");
  combatLogCssMod = await viteServer.ssrLoadModule(
    "/src/components/combat/CombatLog.css.ts",
  );
  combatUnitDetailModalCssMod = await viteServer.ssrLoadModule(
    "/src/components/combat/CombatUnitDetailModal.css.ts",
  );
  fieldNavCssMod = await viteServer.ssrLoadModule(
    "/src/components/field/FieldNavTargetSection.css.ts",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("공용 24px 터치 타깃 크기 토큰 및 칩 스타일 회귀 검증", () => {
  test("theme.css.ts가 vars.minTargetSize 토큰과 재사용 가능한 minTargetSize 헬퍼를 export한다", () => {
    assert.equal(typeof themeCssMod.vars.minTargetSize, "string");
    assert.ok(themeCssMod.vars.minTargetSize.startsWith("var(--"));
    assert.equal(typeof themeCssMod.minTargetSize, "string");
    assert.ok(themeCssMod.minTargetSize.length > 0);

    const themeSource = readFileSync(
      resolve(gameRoot, "src/styles/theme.css.ts"),
      "utf8",
    );
    assert.match(themeSource, /minTargetSize:\s*"24px"/);
    assert.match(themeSource, /minWidth:\s*vars\.minTargetSize/);
    assert.match(themeSource, /minHeight:\s*vars\.minTargetSize/);
  });

  test("CombatLog의 speedButton과 CombatUnitDetailModal의 weaponChip이 공용 minTargetSize 클래스를 포함한다", () => {
    const speedClass = combatLogCssMod.speedButton({ active: false });
    const weaponChipClass = combatUnitDetailModalCssMod.weaponChip({
      state: "idle",
    });

    assert.ok(
      speedClass.includes(themeCssMod.minTargetSize),
      "speedButton should include shared minTargetSize class",
    );
    assert.ok(
      weaponChipClass.includes(themeCssMod.minTargetSize),
      "weaponChip should include shared minTargetSize class",
    );
  });

  test("FieldNavTargetSection의 recipeBaseBadge와 ingredientChip은 interactive: true일 때만 minTargetSize를 적용한다", () => {
    const staticBase = fieldNavCssMod.recipeBaseBadge({ owned: true });
    const interactiveBase = fieldNavCssMod.recipeBaseBadge({
      interactive: true,
      owned: true,
    });
    assert.ok(!staticBase.includes(themeCssMod.minTargetSize));
    assert.ok(interactiveBase.includes(themeCssMod.minTargetSize));

    const staticChip = fieldNavCssMod.ingredientChip({ owned: true });
    const interactiveChip = fieldNavCssMod.ingredientChip({
      interactive: true,
      owned: true,
    });
    assert.ok(!staticChip.includes(themeCssMod.minTargetSize));
    assert.ok(interactiveChip.includes(themeCssMod.minTargetSize));
  });
});

describe("컨트롤 접근성 라벨 및 상태 속성 회귀 검증", () => {
  test("battle-sandbox.tsx에 프리셋 aria-pressed, HP/무기 슬롯 라벨, 오류 role=alert가 존재한다", () => {
    const source = readFileSync(
      resolve(gameRoot, "src/routes/dev/battle-sandbox.tsx"),
      "utf8",
    );
    assert.match(source, /aria-pressed=\{activePresetId === preset\.id\}/);
    assert.match(source, /htmlFor="sandbox-player-hp"/);
    assert.match(source, /id="sandbox-player-hp"/);
    assert.match(source, /aria-label="플레이어 HP"/);
    assert.match(source, /htmlFor="sandbox-enemy-hp"/);
    assert.match(source, /id="sandbox-enemy-hp"/);
    assert.match(source, /aria-label="적 HP"/);
    assert.match(source, /htmlFor=\{`sandbox-player-slot-\$\{idx \+ 1\}`\}/);
    assert.match(source, /aria-label=\{`플레이어 무기 슬롯 \$\{idx \+ 1\}`\}/);
    assert.match(source, /htmlFor=\{`sandbox-enemy-slot-\$\{idx \+ 1\}`\}/);
    assert.match(source, /aria-label=\{`적 무기 슬롯 \$\{idx \+ 1\}`\}/);
    assert.match(source, /className=\{styles\.errorText\}\s+role="alert"/);
  });

  test("market.tsx와 MarketActionSheet.tsx의 반복 액션 버튼이 아이템 이름을 포함한 aria-label을 노출한다", () => {
    const marketSource = readFileSync(
      resolve(gameRoot, "src/routes/base/market.tsx"),
      "utf8",
    );
    const sheetSource = readFileSync(
      resolve(gameRoot, "src/components/lobby/MarketActionSheet.tsx"),
      "utf8",
    );
    assert.doesNotMatch(marketSource, /aria-label="수량 감소"/);
    assert.doesNotMatch(marketSource, /aria-label="수량 증가"/);
    assert.match(marketSource, /aria-label=\{`\$\{listing\.name\} 거래`\}/);
    assert.match(
      marketSource,
      /aria-label=\{`\$\{listing\.name\} 출품 취소`\}/,
    );
    assert.match(marketSource, /aria-label=\{`\$\{item\.name\} 거래`\}/);
    assert.doesNotMatch(sheetSource, /aria-label="수량 감소"/);
    assert.doesNotMatch(sheetSource, /aria-label="수량 증가"/);
    assert.match(
      sheetSource,
      /aria-label=\{`\$\{listing\.name\} 즉시 구매 \$\{buyoutPrice/,
    );
    assert.match(
      sheetSource,
      /\$\{listing\.name\} \$\{isRebid \? "재입찰" : "입찰"\}/,
    );
    assert.match(sheetSource, /aria-label=\{`\$\{item\.name\} 수량 감소`\}/);
    assert.match(sheetSource, /aria-label=\{`\$\{item\.name\} 수량 증가`\}/);
    assert.match(sheetSource, /aria-label=\{`\$\{item\.name\} 경매 등록`\}/);
  });

  test("lab.tsx의 유전자 후보 적용 버튼이 candidate.name을 포함한 aria-label을 노출한다", () => {
    const source = readFileSync(
      resolve(gameRoot, "src/routes/base/lab.tsx"),
      "utf8",
    );
    assert.match(source, /aria-label=\{`\$\{candidate\.name\} 유전자 적용`\}/);
    assert.match(source, />\s*이 유전자 적용\s*</);
  });
});
