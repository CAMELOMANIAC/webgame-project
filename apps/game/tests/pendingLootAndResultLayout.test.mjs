import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

let viteServer;
let pendingLootPanelMod;
let pendingLootCssMod;
let resultRouteMod;
let resultCssMod;
let prevSessionStorage;
let prevLocalStorage;

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

const samplePendingLoot = [
  {
    id: "loot-1",
    weaponMasterId: "medkit",
    name: "응급 키트",
    quantity: 1,
    weight: 1.0,
    value: 150,
    iconKey: "DAGGER",
    source: "SEARCH",
  },
  {
    id: "loot-2",
    weaponMasterId: "plate",
    name: "티타늄 방탄판",
    quantity: 2,
    weight: 2.5,
    value: 600,
    iconKey: "DAGGER",
    source: "COMBAT",
  },
];

const makeRecoveredItems = (count) =>
  Array.from({ length: count }, (_, idx) => ({
    weaponMasterId: `item-${idx + 1}`,
    name: `회수 물품 ${idx + 1}`,
    iconKey: "DAGGER",
    quantity: (idx % 2) + 1,
    totalValue: (idx + 1) * 350,
  }));

const sampleCombatRecords = [
  {
    timeMinutes: 4,
    enemyName: "폐허 정찰병",
    enemyKind: "NPC",
    faction: "약탈단",
    outcome: "WIN",
  },
  {
    timeMinutes: 9,
    enemyName: "고스트 추적자",
    enemyKind: "GHOST",
    faction: null,
    outcome: "RETREAT",
  },
];

const makeSummary = (overrides = {}) => ({
  status: "EXTRACTED",
  elapsedMinutes: 14,
  encountersCount: 2,
  defeatedCount: 1,
  missionRecovered: true,
  totalRecoveredValue: 4850,
  totalLostValue: 0,
  recoveredItems: makeRecoveredItems(6),
  lostItems: [],
  combatRecords: sampleCombatRecords,
  ...overrides,
});

before(async () => {
  prevSessionStorage = globalThis.sessionStorage;
  prevLocalStorage = globalThis.localStorage;
  if (!globalThis.sessionStorage) {
    globalThis.sessionStorage = createMemoryStorage();
  }
  if (!globalThis.localStorage) {
    globalThis.localStorage = createMemoryStorage();
  }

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
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });

  pendingLootPanelMod = await viteServer.ssrLoadModule(
    "/src/components/field/PendingLootPanel.tsx",
  );
  pendingLootCssMod = await viteServer.ssrLoadModule(
    "/src/components/field/PendingLootPanel.css.ts",
  );
  resultRouteMod = await viteServer.ssrLoadModule(
    "/src/routes/field/result.tsx",
  );
  resultCssMod = await viteServer.ssrLoadModule(
    "/src/routes/field/result.css.ts",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
  if (prevSessionStorage === undefined) delete globalThis.sessionStorage;
  else globalThis.sessionStorage = prevSessionStorage;
  if (prevLocalStorage === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = prevLocalStorage;
});

describe("PendingLootPanel 경량화 및 배지 단순화 회귀 검증", () => {
  test("헤더가 flexWrap: nowrap을 사용하고 중복 적재 문구 없이 잔여 중량만 표시한다", () => {
    const cssSource = readFileSync(
      resolve(gameRoot, "src/components/field/PendingLootPanel.css.ts"),
      "utf8",
    );
    assert.match(cssSource, /flexWrap:\s*"nowrap"/);
    assert.equal("lootSlotWeight" in pendingLootCssMod, false);

    const html = renderToStaticMarkup(
      React.createElement(pendingLootPanelMod.PendingLootPanel, {
        variant: "card",
        pendingLoot: samplePendingLoot,
        currentWeight: 53.5,
        maxWeight: 55,
        canAct: true,
        onClaimAll: () => {},
        onAbandonAll: () => {},
      }),
    );

    assert.match(html, /잔여/);
    assert.match(html, /1\.5kg/);
    assert.doesNotMatch(html, /적재/);
  });

  test("잔여 중량이 0 이하이면 negative 톤을 적용하고 슬롯별 단일 하단 배지와 수량 배지만 렌더링한다", () => {
    const html = renderToStaticMarkup(
      React.createElement(pendingLootPanelMod.PendingLootPanel, {
        variant: "card",
        pendingLoot: samplePendingLoot,
        currentWeight: 55,
        maxWeight: 55,
        canAct: true,
        onClaimAll: () => {},
        onAbandonAll: () => {},
      }),
    );

    const negativeWeightClass = pendingLootCssMod.weightValue({
      tone: "negative",
    });
    assert.ok(html.includes(negativeWeightClass));
    // stacked overweight item (quantity 2, weight 2.5 => 5kg, deficit +5kg) shows ×2 and +5kg only
    assert.match(html, /×2/);
    assert.match(html, /\+5kg/);
    assert.match(html, /\+1kg/);
    assert.match(html, /aria-label="티타늄 방탄판 5kg 무게 초과 \+5kg"/);
    // card variant preserves slotName below the slot
    assert.match(html, />응급 키트</);
    assert.match(html, />티타늄 방탄판</);
  });

  test("적재 가능한 아이템은 하단에 무게 단일 배지를 표시하고 수량 1이면 ×1을 숨긴다", () => {
    const html = renderToStaticMarkup(
      React.createElement(pendingLootPanelMod.PendingLootPanel, {
        variant: "card",
        pendingLoot: [samplePendingLoot[0]],
        currentWeight: 10,
        maxWeight: 55,
        canAct: true,
        onClaimAll: () => {},
        onAbandonAll: () => {},
      }),
    );

    assert.match(html, />1kg</);
    assert.doesNotMatch(html, /×1/);
  });

  test("전리품 포기와 모두 회수 버튼을 오른쪽에 모으고 취소는 포기 버튼과 같은 폭을 쓴다", () => {
    const html = renderToStaticMarkup(
      React.createElement(pendingLootPanelMod.PendingLootPanel, {
        variant: "docked",
        pendingLoot: samplePendingLoot,
        currentWeight: 0,
        maxWeight: 55,
        canAct: true,
        onClaimAll: () => {},
        onAbandonAll: () => {},
      }),
    );
    const cssSource = readFileSync(
      resolve(gameRoot, "src/components/field/PendingLootPanel.css.ts"),
      "utf8",
    );

    assert.ok(html.indexOf("전리품 포기") < html.indexOf("모두 회수"));
    assert.match(cssSource, /actionRow[\s\S]*?justifyContent: "flex-end"/);
    assert.equal(cssSource.match(/minWidth: abandonSwapWidth/g).length, 4);
  });

  test("docked 변형은 슬롯 하단 이름을 생략하고, 접힘 상태에서 1줄 요약과 모두 회수 버튼만 표시한다", () => {
    const expandedHtml = renderToStaticMarkup(
      React.createElement(pendingLootPanelMod.PendingLootPanel, {
        variant: "docked",
        pendingLoot: samplePendingLoot,
        currentWeight: 53.5,
        maxWeight: 55,
        canAct: true,
        onClaimAll: () => {},
        onAbandonAll: () => {},
      }),
    );

    assert.match(expandedHtml, /aria-expanded="true"/);
    assert.doesNotMatch(expandedHtml, />응급 키트</);
    assert.match(expandedHtml, /aria-label="응급 키트 1kg"/);

    const collapsedHtml = renderToStaticMarkup(
      React.createElement(pendingLootPanelMod.PendingLootPanel, {
        variant: "docked",
        pendingLoot: samplePendingLoot,
        currentWeight: 53.5,
        maxWeight: 55,
        canAct: true,
        defaultCollapsed: true,
        onClaimAll: () => {},
        onAbandonAll: () => {},
      }),
    );

    assert.match(collapsedHtml, /aria-expanded="false"/);
    assert.match(collapsedHtml, /전리품 회수 2건/);
    assert.match(collapsedHtml, /모두 회수 \(1\)/);
    assert.doesNotMatch(collapsedHtml, /전리품 포기/);
    assert.doesNotMatch(collapsedHtml, /aria-label="응급 키트 1kg"/);
  });
});

describe("/field/result 배너 제거, 점진적 공개 목록 및 하단 고정 CTA 회귀 검증", () => {
  test("인라인 missionBanner가 제거되고 헤더 우측에 임무 회수 배지가 표시되며 하단 고정 CTA 바가 유지된다", () => {
    assert.equal("missionBanner" in resultCssMod, false);
    const cssSource = readFileSync(
      resolve(gameRoot, "src/routes/field/result.css.ts"),
      "utf8",
    );
    assert.match(cssSource, /position:\s*"sticky"/);
    assert.match(cssSource, /bottom:\s*0/);

    const html = renderToStaticMarkup(
      React.createElement(resultRouteMod.RaidResultPanel, {
        result: "EXTRACTED",
        characterDisplayName: "강하진",
        summary: makeSummary(),
        isSummaryLoading: false,
        isSummaryError: false,
        isSummaryFetching: false,
        onReturn: () => {},
      }),
    );

    assert.match(html, /data-testid="mission-recovered-badge"/);
    assert.match(html, /임무 회수/);
    assert.doesNotMatch(html, /임무 기록 회수 완료/);
    assert.match(html, /data-testid="result-sticky-action-bar"/);
    assert.match(html, /거점으로 돌아가기/);
  });

  test("회수 전리품은 기본 4행 미리보기 + 더 보기(+2종)를 표시하고, 교전 기록은 전리품이 있으면 기본 접힘 상태다", () => {
    const html = renderToStaticMarkup(
      React.createElement(resultRouteMod.RaidResultPanel, {
        result: "EXTRACTED",
        characterDisplayName: "강하진",
        summary: makeSummary(),
        isSummaryLoading: false,
        isSummaryError: false,
        isSummaryFetching: false,
        onReturn: () => {},
      }),
    );

    assert.match(html, /회수 물품 1/);
    assert.match(html, /회수 물품 4/);
    assert.doesNotMatch(html, /회수 물품 5/);
    assert.match(html, /더 보기 \(\+2종\)/);
    assert.match(html, /2건 ▸/);
    assert.doesNotMatch(html, /폐허 정찰병/);

    const expandedHtml = renderToStaticMarkup(
      React.createElement(resultRouteMod.RaidResultPanel, {
        result: "EXTRACTED",
        characterDisplayName: "강하진",
        summary: makeSummary(),
        isSummaryLoading: false,
        isSummaryError: false,
        isSummaryFetching: false,
        defaultAllItemsVisible: true,
        defaultCombatExpanded: true,
        onReturn: () => {},
      }),
    );

    assert.match(expandedHtml, /회수 물품 6/);
    assert.match(expandedHtml, />접기</);
    assert.match(expandedHtml, /2건 ▾/);
    assert.match(expandedHtml, /폐허 정찰병/);
  });

  test("전리품이 비어 있고 교전 기록이 있으면 교전 기록 섹션이 기본 펼침 상태가 된다", () => {
    const html = renderToStaticMarkup(
      React.createElement(resultRouteMod.RaidResultPanel, {
        result: "EXTRACTED",
        characterDisplayName: "강하진",
        summary: makeSummary({
          recoveredItems: [],
          totalRecoveredValue: 0,
        }),
        isSummaryLoading: false,
        isSummaryError: false,
        isSummaryFetching: false,
        onReturn: () => {},
      }),
    );

    assert.match(html, /회수한 물품 없음/);
    assert.match(html, /2건 ▾/);
    assert.match(html, /폐허 정찰병/);
  });

  test("로딩 및 오류 상태에서는 전리품 섹션이 강제로 펼쳐져 로딩 안내와 오류 안내가 노출된다", () => {
    const loadingHtml = renderToStaticMarkup(
      React.createElement(resultRouteMod.RaidResultPanel, {
        result: "EXTRACTED",
        characterDisplayName: "강하진",
        summary: null,
        isSummaryLoading: true,
        isSummaryError: false,
        isSummaryFetching: true,
        defaultItemsExpanded: false,
        onReturn: () => {},
      }),
    );

    assert.match(loadingHtml, /조회 중/);
    assert.match(loadingHtml, /정산 기록을 불러오는 중입니다\./);

    const errorHtml = renderToStaticMarkup(
      React.createElement(resultRouteMod.RaidResultPanel, {
        result: "EXTRACTED",
        characterDisplayName: "강하진",
        summary: null,
        isSummaryLoading: false,
        isSummaryError: true,
        isSummaryFetching: false,
        defaultItemsExpanded: false,
        onReturn: () => {},
      }),
    );

    assert.match(errorHtml, /조회 실패/);
    assert.match(errorHtml, /정산 기록을 불러오지 못했습니다\./);
  });
});
