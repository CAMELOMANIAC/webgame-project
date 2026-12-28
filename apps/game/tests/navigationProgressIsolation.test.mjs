import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { DndContext } from "@dnd-kit/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import React, { Profiler } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

function createMinimalDomEnvironment() {
  const doc = {
    nodeType: 9,
    createElement(tag) {
      return createElementNode(tag.toUpperCase());
    },
    createElementNS(_ns, tag) {
      return createElementNode(tag.toUpperCase());
    },
    createTextNode(text) {
      return {
        nodeType: 3,
        nodeValue: String(text),
        parentNode: null,
        ownerDocument: doc,
      };
    },
    createComment(text) {
      return {
        nodeType: 8,
        data: String(text),
        parentNode: null,
        ownerDocument: doc,
      };
    },
    addEventListener() {},
    removeEventListener() {},
    activeElement: null,
    defaultView: null,
  };

  function createElementNode(tagName) {
    return {
      nodeType: 1,
      tagName,
      nodeName: tagName,
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      parentNode: null,
      childNodes: [],
      style: {},
      attributes: new Map(),
      get firstChild() {
        return this.childNodes[0] ?? null;
      },
      get lastChild() {
        return this.childNodes[this.childNodes.length - 1] ?? null;
      },
      get textContent() {
        return this.childNodes
          .map((child) =>
            child.nodeType === 3 ? child.nodeValue : (child.textContent ?? ""),
          )
          .join("");
      },
      set textContent(val) {
        this.childNodes.length = 0;
        if (val !== "") {
          this.appendChild(doc.createTextNode(val));
        }
      },
      setAttribute(name, value) {
        this.attributes.set(name, String(value));
      },
      getAttribute(name) {
        return this.attributes.get(name) ?? null;
      },
      removeAttribute(name) {
        this.attributes.delete(name);
      },
      appendChild(child) {
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = this;
        const idx = this.childNodes.indexOf(ref);
        if (idx === -1) this.childNodes.push(child);
        else this.childNodes.splice(idx, 0, child);
        return child;
      },
      removeChild(child) {
        const idx = this.childNodes.indexOf(child);
        if (idx !== -1) this.childNodes.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      addEventListener() {},
      removeEventListener() {},
    };
  }

  const container = createElementNode("DIV");
  doc.body = container;
  doc.documentElement = container;

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevIFrame = globalThis.HTMLIFrameElement;
  const prevNode = globalThis.Node;
  const prevHTMLElement = globalThis.HTMLElement;
  const prevRAF = globalThis.requestAnimationFrame;
  const prevCAF = globalThis.cancelAnimationFrame;

  const pendingRafTimers = new Set();
  globalThis.window = globalThis;
  globalThis.document = doc;
  if (!globalThis.HTMLIFrameElement) {
    globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  }
  if (!globalThis.HTMLElement) {
    globalThis.HTMLElement = class HTMLElement {};
  }
  globalThis.requestAnimationFrame = (cb) => {
    const id = setTimeout(() => {
      pendingRafTimers.delete(id);
      cb(0);
    }, 0);
    pendingRafTimers.add(id);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    pendingRafTimers.delete(id);
    clearTimeout(id);
  };
  doc.defaultView = globalThis;
  globalThis.Node = {
    ELEMENT_NODE: 1,
    TEXT_NODE: 3,
    COMMENT_NODE: 8,
    DOCUMENT_NODE: 9,
  };

  return {
    container,
    cleanup() {
      for (const id of pendingRafTimers) {
        clearTimeout(id);
      }
      pendingRafTimers.clear();
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
      if (prevDocument === undefined) delete globalThis.document;
      else globalThis.document = prevDocument;
      if (prevIFrame === undefined) delete globalThis.HTMLIFrameElement;
      else globalThis.HTMLIFrameElement = prevIFrame;
      if (prevNode === undefined) delete globalThis.Node;
      else globalThis.Node = prevNode;
      if (prevHTMLElement === undefined) delete globalThis.HTMLElement;
      else globalThis.HTMLElement = prevHTMLElement;
      if (prevRAF === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRAF;
      if (prevCAF === undefined) delete globalThis.cancelAnimationFrame;
      else globalThis.cancelAnimationFrame = prevCAF;
    },
  };
}

function collectText(node) {
  if (!node) return "";
  if (node.nodeType === 3) return node.nodeValue ?? "";
  if (node.nodeType === 1 && node.getAttribute?.("aria-hidden") === "true") {
    return "";
  }
  if (!Array.isArray(node.childNodes)) return "";
  return node.childNodes.map(collectText).join("");
}

function findElements(node, predicate, out = []) {
  if (!node || node.nodeType !== 1) return out;
  if (predicate(node)) out.push(node);
  for (const child of node.childNodes ?? []) {
    findElements(child, predicate, out);
  }
  return out;
}

let viteServer;
let raidAtomModule;
let navigationFatigueAtomModule;
let globalAtomModule;
let authAtomModule;
let pathfindingModule;
let typesModule;
let characterDataModule;
let characterCollectionModule;
let fieldStatusSectionModule;
let fieldCharacterInfoModule;
let fieldFatigueWidgetModule;
let navigationTelemetryTimeCellsModule;
let fieldRecommendListModule;

function createMemoryStorage() {
  const map = new Map();
  return {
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

let prevSessionStorage;
let prevLocalStorage;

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

  raidAtomModule = await viteServer.ssrLoadModule("/src/atoms/raidAtom.ts");
  navigationFatigueAtomModule = await viteServer.ssrLoadModule(
    "/src/atoms/navigationFatigueAtom.ts",
  );
  globalAtomModule = await viteServer.ssrLoadModule("/src/atoms/globalAtom.ts");
  authAtomModule = await viteServer.ssrLoadModule("/src/atoms/authAtom.ts");
  pathfindingModule = await viteServer.ssrLoadModule(
    "/src/utils/pathfinding.ts",
  );
  typesModule = await viteServer.ssrLoadModule(
    resolve(gameRoot, "../../packages/types/src/index.ts"),
  );
  characterDataModule = await viteServer.ssrLoadModule(
    "/src/utils/characterData.ts",
  );
  characterCollectionModule = await viteServer.ssrLoadModule(
    "/src/utils/hooks/useCharacterCollection.ts",
  );
  fieldStatusSectionModule = await viteServer.ssrLoadModule(
    "/src/components/field/FieldStatusSection.tsx",
  );
  fieldCharacterInfoModule = await viteServer.ssrLoadModule(
    "/src/components/field/FieldCharacterInfo.tsx",
  );
  fieldFatigueWidgetModule = await viteServer.ssrLoadModule(
    "/src/components/field/FieldFatigueWidget.tsx",
  );
  navigationTelemetryTimeCellsModule = await viteServer.ssrLoadModule(
    "/src/components/field/NavigationTelemetryTimeCells.tsx",
  );
  fieldRecommendListModule = await viteServer.ssrLoadModule(
    "/src/utils/fieldRecommendList.ts",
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

describe("이동 진행률 리프 구독 격리 및 파생 표시값 양자화", () => {
  test("FieldNavTargetSection과 FieldStatusSection 최상위에 useAtomValue(navigationProgressAtom) 구독이 존재하지 않고 접근성·메모이제이션 가드레일을 유지한다", () => {
    const navSource = readFileSync(
      resolve(gameRoot, "src/components/field/FieldNavTargetSection.tsx"),
      "utf8",
    );
    const statusSource = readFileSync(
      resolve(gameRoot, "src/components/field/FieldStatusSection.tsx"),
      "utf8",
    );
    const charInfoSource = readFileSync(
      resolve(gameRoot, "src/components/field/FieldCharacterInfo.tsx"),
      "utf8",
    );

    assert.equal(
      /useAtomValue\s*\(\s*navigationProgressAtom\s*\)/.test(navSource),
      false,
      "FieldNavTargetSection.tsx는 최상위에서 navigationProgressAtom을 구독하지 않아야 한다",
    );
    assert.equal(
      /useAtomValue\s*\(\s*navigationProgressAtom\s*\)/.test(statusSource),
      false,
      "FieldStatusSection.tsx는 최상위에서 navigationProgressAtom을 구독하지 않아야 한다",
    );
    assert.equal(
      /inert=\{!isRecommendOpen\}/.test(navSource),
      true,
      "추천 드로어는 inert={!isRecommendOpen} 접근성 속성을 유지해야 한다",
    );
    assert.equal(
      /aria-expanded=\{isRecommendOpen\}/.test(navSource),
      true,
      "추천 드로어 토글은 aria-expanded={isRecommendOpen} 속성을 유지해야 한다",
    );
    assert.equal(
      /memo\s*\(/.test(charInfoSource),
      true,
      "FieldCharacterInfo.tsx는 React.memo로 감싸져야 한다",
    );
  });

  test("navigationProgressAtom 100회 갱신 시 NavigationTelemetryTimeCells만 정수 elapsedMinutes 변화 횟수만큼 리렌더되고 부모 본문은 0회 리렌더된다", async () => {
    const dom = createMinimalDomEnvironment();
    try {
      const { isNavigatingAtom, navigationProgressAtom } = raidAtomModule;
      const { NavigationTelemetryTimeCells } =
        navigationTelemetryTimeCellsModule;
      const { formatRaidTime } = typesModule;

      const store = createStore();
      store.set(isNavigatingAtom, true);
      store.set(navigationProgressAtom, 0);

      const currentTime = 120;
      const travelMinutes = 7;
      const baseTravelMinutes = 5;

      let parentRenderCount = 0;
      let leafRenderCount = 0;

      function ParentHarness() {
        parentRenderCount += 1;
        return React.createElement(
          "div",
          null,
          React.createElement(
            Profiler,
            {
              id: "nav-telemetry-leaf",
              onRender: () => {
                leafRenderCount += 1;
              },
            },
            React.createElement(NavigationTelemetryTimeCells, {
              currentTime,
              travelMinutes,
              baseTravelMinutes,
              isMoving: true,
              isExhausted: false,
            }),
          ),
        );
      }

      const root = createRoot(dom.container);
      flushSync(() => {
        root.render(
          React.createElement(
            Provider,
            { store },
            React.createElement(ParentHarness),
          ),
        );
      });

      assert.equal(parentRenderCount, 1);
      assert.equal(leafRenderCount, 1);

      let expectedElapsedChanges = 0;
      let prevElapsed = 0;

      for (let step = 1; step <= 100; step++) {
        const progress = step / 100;
        const expectedElapsed = Math.min(
          travelMinutes,
          Math.floor(travelMinutes * progress),
        );
        if (expectedElapsed !== prevElapsed) {
          expectedElapsedChanges += 1;
          prevElapsed = expectedElapsed;
        }

        flushSync(() => {
          store.set(navigationProgressAtom, progress);
        });

        // 각 단계의 표시 텍스트가 기존 계산과 완전히 일치해야 함
        const text = collectText(dom.container);
        assert.ok(
          text.includes(formatRaidTime(currentTime + expectedElapsed)),
          `progress=${progress}에서 경과 시간 ${formatRaidTime(currentTime + expectedElapsed)}이 표시되어야 한다 (실제: ${text})`,
        );
        assert.ok(
          text.includes(
            `+${formatRaidTime(Math.max(0, travelMinutes - expectedElapsed))}`,
          ),
          `progress=${progress}에서 남은 시간 +${formatRaidTime(Math.max(0, travelMinutes - expectedElapsed))}이 표시되어야 한다 (실제: ${text})`,
        );
      }

      assert.equal(
        parentRenderCount,
        1,
        "100회 progress 갱신 동안 부모 본문은 0회 추가 리렌더되어야 한다",
      );
      assert.equal(
        expectedElapsedChanges,
        travelMinutes,
        "travelMinutes=7에 대해 정수 분 변화 횟수는 7회여야 한다",
      );
      assert.equal(
        leafRenderCount,
        1 + expectedElapsedChanges,
        "리프 셀은 초기 마운트 1회 + 정수 elapsedMinutes 변화 횟수만큼만 리렌더되어야 한다",
      );

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });

  test("navigationProgressAtom 100회 갱신 시 FieldStatusSection 본문과 FieldCharacterInfo는 0회 리렌더되고 FieldFatigueWidget만 이산 피로도 변화 시점에만 리렌더된다", async () => {
    const dom = createMinimalDomEnvironment();
    try {
      const {
        isCombatAtom,
        isNavigatingAtom,
        navigationProgressAtom,
        shortestPathAtom,
        targetBuildingIdAtom,
      } = raidAtomModule;
      const { battleLogAtom } = globalAtomModule;
      const { selectedUserIdAtom } = authAtomModule;
      const { estimateSpentFatigueAtProgress, findShortestPath } =
        pathfindingModule;
      const { characterKey } = characterDataModule;
      const { characterRosterKey } = characterCollectionModule;
      const FieldStatusSection = fieldStatusSectionModule.default;
      const FieldCharacterInfo = fieldCharacterInfoModule.default;
      const { FieldFatigueWidget } = fieldFatigueWidgetModule;

      // 실제 맵 그래프에서 피로도가 여러 번 단계적으로 증가하는 경로 선택
      const path = findShortestPath(0, 60);
      assert.ok(
        path.length >= 3,
        "테스트 경로는 최소 3개 노드 이상이어야 한다",
      );

      let expectedFatigueChanges = 0;
      let prevSpent = 0;
      for (let step = 1; step <= 100; step++) {
        const spent = estimateSpentFatigueAtProgress(path, step / 100, false);
        if (spent !== prevSpent) {
          expectedFatigueChanges += 1;
          prevSpent = spent;
        }
      }
      assert.ok(
        expectedFatigueChanges >= 1 && expectedFatigueChanges < 100,
        `경로 피로도 변화 횟수(${expectedFatigueChanges})는 1회 이상 100회 미만이어야 한다`,
      );

      const userId = "user-test";
      const characterId = "char-test";
      let equipmentReduceCalls = 0;
      let inventoryReduceCalls = 0;
      let charInfoBodyRenders = 0;

      const equipmentArr = [{ weaponMaster: { id: "w1", weight: 4 } }];
      const inventoryArr = [
        { weaponMaster: { id: "i1", weight: 2 }, quantity: 3 },
      ];
      const trackedEquipment = new Proxy(equipmentArr, {
        get(target, prop, receiver) {
          if (prop === "reduce") {
            return (...args) => {
              equipmentReduceCalls += 1;
              return Array.prototype.reduce.apply(target, args);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      const trackedInventory = new Proxy(inventoryArr, {
        get(target, prop, receiver) {
          if (prop === "reduce") {
            return (...args) => {
              inventoryReduceCalls += 1;
              return Array.prototype.reduce.apply(target, args);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      const characterData = {
        raw: {
          id: characterId,
          userId,
          displayName: "테스트 생존자",
          origin: "legacy-origin",
          hp: 100,
          maxHp: 100,
          stamina: 80,
          maxStamina: 100,
          fatigue: 20,
          maxFatigue: 100,
          weight: 10,
          maxWeight: 50,
          equipment: trackedEquipment,
          inventory: trackedInventory,
          get activeFoodBuff() {
            charInfoBodyRenders += 1;
            return null;
          },
        },
      };

      const queryClient = new QueryClient({
        defaultOptions: {
          queries: { retry: false, staleTime: Infinity },
        },
      });
      queryClient.setQueryData(characterRosterKey(userId), {
        selectedCharacterId: characterId,
        characters: [],
      });
      queryClient.setQueryData(
        characterKey(userId, characterId),
        characterData,
      );

      const store = createStore();
      store.set(selectedUserIdAtom, userId);
      store.set(isCombatAtom, false);
      store.set(battleLogAtom, null);
      store.set(isNavigatingAtom, true);
      store.set(shortestPathAtom, path);
      store.set(targetBuildingIdAtom, null);
      store.set(navigationProgressAtom, 0);

      // 1) 실제 FieldStatusSection 마운트: 100회 갱신 동안 무게 reduce 재계산 0회 + discardMode 토글 시에도 reduce 재계산 0회
      const root = createRoot(dom.container);
      const renderStatusSection = (discardMode) =>
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(
            Provider,
            { store },
            React.createElement(
              DndContext,
              null,
              React.createElement(FieldStatusSection, { discardMode }),
            ),
          ),
        );

      flushSync(() => {
        root.render(renderStatusSection(false));
      });
      assert.equal(equipmentReduceCalls, 1);
      assert.equal(inventoryReduceCalls, 1);

      for (let step = 1; step <= 100; step++) {
        flushSync(() => {
          store.set(navigationProgressAtom, step / 100);
        });
      }

      assert.equal(
        equipmentReduceCalls,
        1,
        "100회 progress 갱신 동안 FieldStatusSection 무게 reduce는 재실행되지 않아야 한다",
      );
      assert.equal(
        inventoryReduceCalls,
        1,
        "100회 progress 갱신 동안 FieldStatusSection 인벤토리 reduce는 재실행되지 않아야 한다",
      );

      // discardMode 토글로 FieldStatusSection이 리렌더되어도 useMemo 덕분에 reduce는 재실행되지 않음
      flushSync(() => {
        root.render(renderStatusSection(true));
      });
      assert.equal(equipmentReduceCalls, 1);
      assert.equal(inventoryReduceCalls, 1);

      flushSync(() => {
        root.unmount();
      });

      // 2) 부모 본문 / FieldCharacterInfo / FieldFatigueWidget 렌더 카운트 직접 검증
      assert.equal(
        FieldCharacterInfo.$$typeof,
        Symbol.for("react.memo"),
        "FieldCharacterInfo는 React.memo로 감싸져 있어야 한다",
      );
      store.set(navigationProgressAtom, 0);
      let statusParentRenders = 0;
      let fatigueWidgetRenders = 0;

      function StatusHarness({ discardMode }) {
        statusParentRenders += 1;
        return React.createElement(
          "section",
          null,
          React.createElement(FieldCharacterInfo),
          React.createElement(
            Profiler,
            {
              id: "fatigue-widget",
              onRender: () => {
                fatigueWidgetRenders += 1;
              },
            },
            React.createElement(FieldFatigueWidget, {
              baseFatigue: 20,
              maxFatigue: 100,
              discardMode,
            }),
          ),
        );
      }

      const root2 = createRoot(dom.container);
      const renderHarness = (discardMode) =>
        React.createElement(
          QueryClientProvider,
          { client: queryClient },
          React.createElement(
            Provider,
            { store },
            React.createElement(StatusHarness, { discardMode }),
          ),
        );

      flushSync(() => {
        root2.render(renderHarness(false));
      });
      await new Promise((r) => setTimeout(r, 0));
      const parentRendersBeforeLoop = statusParentRenders;
      const charInfoRendersBeforeLoop = charInfoBodyRenders;
      const fatigueRendersBeforeLoop = fatigueWidgetRenders;

      for (let step = 1; step <= 100; step++) {
        flushSync(() => {
          store.set(navigationProgressAtom, step / 100);
        });
      }

      assert.equal(
        statusParentRenders - parentRendersBeforeLoop,
        0,
        "100회 progress 갱신 동안 FieldStatusSection 본문은 0회 추가 리렌더되어야 한다",
      );
      assert.equal(
        charInfoBodyRenders - charInfoRendersBeforeLoop,
        0,
        "100회 progress 갱신 동안 FieldCharacterInfo는 0회 추가 리렌더되어야 한다",
      );
      assert.equal(
        fatigueWidgetRenders - fatigueRendersBeforeLoop,
        expectedFatigueChanges,
        "FieldFatigueWidget은 이산 optimisticSpentFatigue 변화 횟수만큼만 리렌더되어야 한다",
      );

      // 부모가 다른 prop으로 리렌더되어도 React.memo로 감싸진 FieldCharacterInfo는 리렌더되지 않음
      const charInfoBeforePropToggle = charInfoBodyRenders;
      flushSync(() => {
        root2.render(renderHarness(true));
      });
      assert.equal(statusParentRenders, parentRendersBeforeLoop + 1);
      assert.equal(
        charInfoBodyRenders,
        charInfoBeforePropToggle,
        "부모 리렌더 시 React.memo된 FieldCharacterInfo는 리렌더되지 않아야 한다",
      );

      flushSync(() => {
        root2.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });

  test("이동 전·이동 중·이동 완료·피로도 0·전투 진입(log 존재) 시나리오의 시간 및 피로도 수치가 기존 로직과 일치한다", async () => {
    const dom = createMinimalDomEnvironment();
    try {
      const {
        isNavigatingAtom,
        navigationProgressAtom,
        shortestPathAtom,
        targetBuildingIdAtom,
      } = raidAtomModule;
      const { optimisticSpentFatigueAtom } = navigationFatigueAtomModule;
      const { battleLogAtom } = globalAtomModule;
      const { estimateSpentFatigueAtProgress, findShortestPath } =
        pathfindingModule;
      const { FieldFatigueWidget } = fieldFatigueWidgetModule;
      const { NavigationTelemetryTimeCells } =
        navigationTelemetryTimeCellsModule;
      const { formatRaidTime } = typesModule;

      const path = findShortestPath(0, 60);
      const totalSpent = estimateSpentFatigueAtProgress(path, 1, false);
      assert.ok(totalSpent > 0);

      const store = createStore();
      store.set(shortestPathAtom, path);
      store.set(targetBuildingIdAtom, null);
      store.set(battleLogAtom, null);

      // 1. 이동 전
      store.set(isNavigatingAtom, false);
      store.set(navigationProgressAtom, 0.5);
      assert.equal(store.get(optimisticSpentFatigueAtom), 0);

      const root = createRoot(dom.container);
      const renderPair = ({
        isMoving,
        isExhausted,
        baseFatigue,
        travelMinutes = 12,
        baseTravelMinutes = 8,
      }) =>
        React.createElement(
          Provider,
          { store },
          React.createElement(
            "div",
            null,
            React.createElement(NavigationTelemetryTimeCells, {
              currentTime: 60,
              travelMinutes,
              baseTravelMinutes,
              isMoving,
              isExhausted,
            }),
            React.createElement(FieldFatigueWidget, {
              baseFatigue,
              maxFatigue: 100,
              discardMode: false,
            }),
          ),
        );

      // 이동 전 + 피로도 0 (고갈 배수 ×1.5 표시)
      flushSync(() => {
        root.render(
          renderPair({ isMoving: false, isExhausted: true, baseFatigue: 0 }),
        );
      });
      let text = collectText(dom.container);
      assert.ok(text.includes(formatRaidTime(60)));
      assert.ok(text.includes(`+${formatRaidTime(8)}`));
      assert.ok(text.includes("×1.5"));
      assert.ok(text.includes("0 / 100"));

      // 2. 이동 중 (progress = 0.5)
      store.set(isNavigatingAtom, true);
      store.set(navigationProgressAtom, 0.5);
      const midSpent = estimateSpentFatigueAtProgress(path, 0.5, false);
      assert.equal(store.get(optimisticSpentFatigueAtom), midSpent);

      flushSync(() => {
        root.render(
          renderPair({
            isMoving: true,
            isExhausted: false,
            baseFatigue: totalSpent,
          }),
        );
      });
      text = collectText(dom.container);
      assert.ok(text.includes(formatRaidTime(66)));
      assert.ok(text.includes(`+${formatRaidTime(6)}`));
      assert.ok(
        text.includes(`${Math.max(0, totalSpent - midSpent)} / 100`),
        `이동 중 피로도 표시 불일치: ${text}`,
      );

      // 3. 이동 완료 (progress = 1.0, 피로도 0 도달)
      flushSync(() => {
        store.set(navigationProgressAtom, 1);
      });
      assert.equal(store.get(optimisticSpentFatigueAtom), totalSpent);
      text = collectText(dom.container);
      assert.ok(text.includes(formatRaidTime(72)));
      assert.ok(text.includes(`+${formatRaidTime(0)}`));
      assert.ok(text.includes("0 / 100"));

      // 4. 전투 진입 (battleLogAtom 존재 -> optimisticSpentFatigue 즉시 0)
      flushSync(() => {
        store.set(battleLogAtom, {
          initialState: { players: [] },
          timeline: [],
          finalState: { players: [] },
          result: {
            winnerTeamId: "A",
            reason: "ELIMINATION",
            durationTicks: 1,
          },
        });
      });
      assert.equal(store.get(optimisticSpentFatigueAtom), 0);
      text = collectText(dom.container);
      assert.ok(text.includes(`${totalSpent} / 100`));

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });

  test("추천 드로어가 닫혀 있을 때(isRecommendOpen=false) 상태가 갱신되어도 목적지 필터링과 CRAFTING_RECIPES 정렬이 실행되지 않는다", async () => {
    const dom = createMinimalDomEnvironment();
    try {
      const {
        selectVisibleCraftingRecipes,
        selectVisibleRecommendedDestinations,
      } = fieldRecommendListModule;
      const { CRAFTING_RECIPES } = typesModule;

      let filterCalls = 0;
      let sortCalls = 0;

      const sampleDestinations = [
        {
          id: "mission-1",
          name: "임무 거점",
          nodeId: 1,
          category: "MISSION",
          travelMinutes: 5,
          fatigueCost: 1,
          isCurrent: false,
        },
        {
          id: "craft-1",
          name: "작업장 A",
          nodeId: 2,
          buildingId: 10,
          buildingCategory: "WORKSHOP",
          category: "LANDMARK",
          travelMinutes: 6,
          fatigueCost: 1,
          isCurrent: false,
        },
        {
          id: "craft-2",
          name: "작업장 B",
          nodeId: 3,
          buildingId: 11,
          buildingCategory: "WORKSHOP",
          category: "LANDMARK",
          travelMinutes: 8,
          fatigueCost: 2,
          isCurrent: false,
        },
      ];

      // FieldNavTargetSection과 동일한 조건부 useMemo 가드 검증
      function DrawerGuardHarness({
        isRecommendOpen,
        navListMode,
        destinations,
        ownedWeapons,
        materialStock,
      }) {
        const destView = React.useMemo(() => {
          if (!isRecommendOpen || navListMode !== "BUILDING") return null;
          filterCalls += 1;
          return selectVisibleRecommendedDestinations(
            destinations,
            [10],
            false,
          );
        }, [isRecommendOpen, navListMode, destinations]);

        const recipeView = React.useMemo(() => {
          if (!isRecommendOpen || navListMode !== "ITEM") return null;
          sortCalls += 1;
          return selectVisibleCraftingRecipes(
            CRAFTING_RECIPES,
            ownedWeapons,
            materialStock,
            false,
          );
        }, [isRecommendOpen, navListMode, ownedWeapons, materialStock]);

        return React.createElement(
          "div",
          { "data-open": String(isRecommendOpen) },
          destView ? `dest:${destView.visibleDestinations.length}` : "closed",
          recipeView ? `recipe:${recipeView.sortedRecipes.length}` : "",
        );
      }

      const root = createRoot(dom.container);

      // 닫힌 상태에서 여러 번 props(목적지/보유 무기/재료)가 갱신되어도 필터링·정렬 0회
      for (let i = 0; i < 5; i++) {
        flushSync(() => {
          root.render(
            React.createElement(DrawerGuardHarness, {
              isRecommendOpen: false,
              navListMode: i % 2 === 0 ? "BUILDING" : "ITEM",
              destinations: [...sampleDestinations],
              ownedWeapons: [{ id: `w-${i}`, name: `Weapon ${i}` }],
              materialStock: [],
            }),
          );
        });
      }
      assert.equal(
        filterCalls,
        0,
        "isRecommendOpen=false 동안 목적지 필터링이 실행되지 않아야 한다",
      );
      assert.equal(
        sortCalls,
        0,
        "isRecommendOpen=false 동안 CRAFTING_RECIPES 정렬이 실행되지 않아야 한다",
      );

      // 열림 + BUILDING 모드 -> 목적지 필터링만 1회 실행, 레시피 정렬 0회
      flushSync(() => {
        root.render(
          React.createElement(DrawerGuardHarness, {
            isRecommendOpen: true,
            navListMode: "BUILDING",
            destinations: sampleDestinations,
            ownedWeapons: [],
            materialStock: [],
          }),
        );
      });
      assert.equal(filterCalls, 1);
      assert.equal(sortCalls, 0);

      // 열림 + ITEM 모드 -> 레시피 정렬만 1회 실행
      flushSync(() => {
        root.render(
          React.createElement(DrawerGuardHarness, {
            isRecommendOpen: true,
            navListMode: "ITEM",
            destinations: sampleDestinations,
            ownedWeapons: [],
            materialStock: [],
          }),
        );
      });
      assert.equal(filterCalls, 1);
      assert.equal(sortCalls, 1);

      // 순수 함수 결과 검증: 사용 완료된 제작 건물(10) 제외 후 미사용 작업장(11) 포함
      const result = selectVisibleRecommendedDestinations(
        sampleDestinations,
        [10],
        false,
      );
      assert.deepEqual(
        result.visibleDestinations.map((d) => d.id),
        ["mission-1", "craft-2"],
      );
      assert.equal(result.hiddenCount, 1);

      const allResult = selectVisibleRecommendedDestinations(
        sampleDestinations,
        [10],
        true,
      );
      assert.equal(allResult.visibleDestinations.length, 3);

      // FieldNavTargetSection.tsx가 실제로 isRecommendOpen 가드와 헬퍼를 사용하는지 확인
      const navSource = readFileSync(
        resolve(gameRoot, "src/components/field/FieldNavTargetSection.tsx"),
        "utf8",
      );
      assert.equal(
        /if\s*\(\s*!isRecommendOpen\s*\|\|\s*navListMode\s*!==\s*"BUILDING"\s*\)\s*return\s+null/.test(
          navSource,
        ),
        true,
      );
      assert.equal(
        /if\s*\(\s*!isRecommendOpen\s*\|\|\s*navListMode\s*!==\s*"ITEM"\s*\)\s*return\s+null/.test(
          navSource,
        ),
        true,
      );
      assert.equal(
        /\[\.\.\.CRAFTING_RECIPES\]\.sort/.test(navSource),
        false,
        "FieldNavTargetSection.tsx 인라인 렌더 본문에서 CRAFTING_RECIPES를 직접 정렬하지 않아야 한다",
      );

      // findElements 헬퍼 미사용 경고 방지용 기본 DOM 검사
      const divs = findElements(dom.container, (el) => el.tagName === "DIV");
      assert.ok(divs.length >= 1);

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });
});
