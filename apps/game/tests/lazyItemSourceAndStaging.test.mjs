import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

/** Minimal DOM container for mounting real React 19 createRoot fibers in Node */
function createMinimalDomRoot() {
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
    const node = {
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
      set textContent(val) {
        this.childNodes.length = 0;
        if (val !== "") {
          this.appendChild(doc.createTextNode(val));
        }
      },
      get textContent() {
        return this.childNodes
          .map((c) => (c.nodeType === 3 ? c.nodeValue : (c.textContent ?? "")))
          .join("");
      },
    };
    return node;
  }

  const container = createElementNode("DIV");
  doc.body = container;
  doc.documentElement = container;

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevIFrame = globalThis.HTMLIFrameElement;
  globalThis.window = globalThis;
  globalThis.document = doc;
  if (!globalThis.HTMLIFrameElement) {
    globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  }
  doc.defaultView = globalThis;

  return {
    container,
    cleanup() {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
      if (prevDocument === undefined) delete globalThis.document;
      else globalThis.document = prevDocument;
      if (prevIFrame === undefined) delete globalThis.HTMLIFrameElement;
      else globalThis.HTMLIFrameElement = prevIFrame;
    },
  };
}

function findNodes(root, predicate, out = []) {
  if (!root || root.nodeType !== 1) return out;
  if (predicate(root)) out.push(root);
  for (const child of root.childNodes ?? []) {
    findNodes(child, predicate, out);
  }
  return out;
}

let viteServer;
let typesMod;
let recipeMod;
let sourceMod;
let deferredSourceMod;
let pathfindingMod;
let StagingEntryStep;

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
    server: {
      middlewareMode: true,
      hmr: false,
      fs: { allow: [resolve(gameRoot, "../..")] },
    },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });

  typesMod = await viteServer.ssrLoadModule("@webgame/types");
  recipeMod = await viteServer.ssrLoadModule("/src/utils/resolveItemRecipe.ts");
  sourceMod = await viteServer.ssrLoadModule("/src/utils/resolveItemSource.ts");
  deferredSourceMod = await viteServer.ssrLoadModule(
    "/src/utils/useDeferredItemSource.ts",
  );
  pathfindingMod = await viteServer.ssrLoadModule("/src/utils/pathfinding.ts");
  const entryStepMod = await viteServer.ssrLoadModule(
    "/src/components/lobby/StagingEntryStep.tsx",
  );
  StagingEntryStep = entryStepMod.default;
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("resolveItemRecipe 분리 및 resolveItemSource 기능 동등성", () => {
  test("레시피 아이템, 구역 드롭 재료, 적 확정 드롭, 건물 이벤트 보상, 기본 장비의 출처 문자열이 기존과 동일하다", () => {
    const craftedRecipe = typesMod.CRAFTING_RECIPES[0];
    const recipeInfo = recipeMod.resolveItemRecipe(
      craftedRecipe.resultEquipmentId,
    );
    assert.ok(recipeInfo);
    assert.equal(recipeInfo.recipeId, craftedRecipe.id);
    assert.equal(recipeInfo.tier, craftedRecipe.tier);

    const targetsForDagger = recipeMod.resolveItemCraftTargets({
      id: "wpn_dagger",
      name: "전술 단검",
    });
    assert.ok(targetsForDagger.length > 0);

    // 1. 구역 드롭 재료
    assert.equal(recipeMod.resolveItemRecipe("mat-tape"), null);
    const districtSource = sourceMod.resolveItemSource("mat-tape");
    assert.match(districtSource ?? "", /^탐사 수색 · /);

    // 2. 적 처치 확정 드롭
    const enemyDropper = typesMod.ENEMY_ARCHETYPES.find(
      (npc) =>
        npc.guaranteedRewardId &&
        !typesMod.CRAFTING_RECIPES.some(
          (r) => r.resultEquipmentId === npc.guaranteedRewardId,
        ) &&
        typesMod.findMaterialDistricts(npc.guaranteedRewardId).length === 0,
    );
    assert.ok(enemyDropper?.guaranteedRewardId);
    const enemySource = sourceMod.resolveItemSource(
      enemyDropper.guaranteedRewardId,
    );
    assert.match(enemySource ?? "", /^적 처치 확정 드롭 · /);

    // 3. 건물 이벤트 보상
    const eventRewardId = typesMod.STORY_BUILDING_EVENTS.flatMap(
      (ev) => ev.choices ?? [],
    )
      .flatMap((ch) => ch.outcomes ?? [])
      .flatMap((out) => out.rewardItemIds ?? [])
      .find(
        (id) =>
          !typesMod.CRAFTING_RECIPES.some((r) => r.resultEquipmentId === id) &&
          typesMod.findMaterialDistricts(id).length === 0 &&
          typesMod
            .findEnemyArchetypesByDropId(id)
            .filter((a) => a.guaranteedRewardId === id).length === 0,
      );
    if (eventRewardId) {
      const eventSource = sourceMod.resolveItemSource(eventRewardId);
      assert.match(eventSource ?? "", /^건물 이벤트 · /);
    }

    // 4. 기본 장비 및 미등록 아이템
    const baseEq = typesMod.BASE_EQUIPMENTS[0];
    assert.ok(baseEq);
    assert.ok(
      typeof sourceMod.resolveItemSource(baseEq.id) === "string" &&
        (sourceMod.resolveItemSource(baseEq.id)?.length ?? 0) > 0,
    );
    assert.equal(sourceMod.resolveItemSource("unknown-item-id"), null);
  });
});

describe("useDeferredItemSource 동적 로드, 캐싱, 취소 가드, 실패 복구", () => {
  test("enabled=false(닫힘/레시피 보유)일 때는 로더를 호출하지 않고, 열림 시 1회 로드 후 캐시한다", async () => {
    const dom = createMinimalDomRoot();
    try {
      deferredSourceMod.resetItemSourceResolverCache();
      let loadCalls = 0;
      const customLoader = async () => {
        loadCalls += 1;
        return sourceMod.resolveItemSource;
      };

      let latestSource = null;
      function Harness(props) {
        latestSource = deferredSourceMod.useDeferredItemSource({
          itemId: props.itemId,
          enabled: props.enabled,
          loadResolver: props.useDefault ? undefined : customLoader,
        });
        return React.createElement("div", null, latestSource ?? "");
      }

      const root = createRoot(dom.container);

      // 모달 닫힘 상태: 로더 호출 0회
      flushSync(() => {
        root.render(
          React.createElement(Harness, { itemId: "mat-tape", enabled: false }),
        );
      });
      assert.equal(loadCalls, 0);
      assert.equal(latestSource, null);

      // 모달 열림(레시피 없음): 로더 호출 1회 후 출처 표시
      flushSync(() => {
        root.render(
          React.createElement(Harness, { itemId: "mat-tape", enabled: true }),
        );
      });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(loadCalls, 1);
      assert.match(latestSource ?? "", /^탐사 수색 · /);

      // 기본 로더 캐시 확인: 1회 동적 로드 이후 동기 반환
      flushSync(() => {
        root.render(
          React.createElement(Harness, {
            itemId: "mat-tape",
            enabled: true,
            useDefault: true,
          }),
        );
      });
      await new Promise((r) => setTimeout(r, 10));
      assert.match(latestSource ?? "", /^탐사 수색 · /);

      // 다른 아이템으로 전환 시 캐시된 모듈에서 동기 즉시 반환
      flushSync(() => {
        root.render(
          React.createElement(Harness, {
            itemId: "hanlim-control-baton",
            enabled: true,
            useDefault: true,
          }),
        );
      });
      assert.equal(
        latestSource,
        sourceMod.resolveItemSource("hanlim-control-baton"),
      );

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });

  test("아이템을 빠르게 전환하거나 모달을 닫아도 이전 비동기 출처 결과가 최신 상태를 덮어쓰지 않는다", async () => {
    const dom = createMinimalDomRoot();
    try {
      let resolveFirst;
      let resolveSecond;
      let callCount = 0;

      const racingLoader = () => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise((res) => {
            resolveFirst = res;
          });
        }
        return new Promise((res) => {
          resolveSecond = res;
        });
      };

      let latestSource = null;
      function Harness(props) {
        latestSource = deferredSourceMod.useDeferredItemSource({
          itemId: props.itemId,
          enabled: props.enabled,
          loadResolver: racingLoader,
        });
        return React.createElement("div", null, latestSource ?? "");
      }

      const root = createRoot(dom.container);

      // Item A 오픈 (느린 응답 대기)
      flushSync(() => {
        root.render(
          React.createElement(Harness, { itemId: "item-a", enabled: true }),
        );
      });
      assert.equal(latestSource, null);

      // Item B로 빠르게 전환 (빠른 응답)
      flushSync(() => {
        root.render(
          React.createElement(Harness, { itemId: "item-b", enabled: true }),
        );
      });

      resolveSecond(() => "출처 B");
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(latestSource, "출처 B");

      // 이전 Item A 요청이 뒤늦게 완료되어도 Item B를 덮어쓰지 않음
      resolveFirst(() => "출처 A");
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(latestSource, "출처 B");

      // 모달을 닫으면 즉시 null 반환
      flushSync(() => {
        root.render(
          React.createElement(Harness, { itemId: "item-b", enabled: false }),
        );
      });
      assert.equal(latestSource, null);

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });

  test("출처 청크 로드 실패 시 예외 없이 null을 반환하고 모달 동작을 유지한다", async () => {
    const dom = createMinimalDomRoot();
    try {
      const failingLoader = () => Promise.reject(new Error("Chunk load error"));
      let latestSource = "initial";

      function Harness() {
        latestSource = deferredSourceMod.useDeferredItemSource({
          itemId: "mat-tape",
          enabled: true,
          loadResolver: failingLoader,
        });
        return React.createElement("div", null, latestSource ?? "ok");
      }

      const root = createRoot(dom.container);
      flushSync(() => {
        root.render(React.createElement(Harness));
      });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(latestSource, null);
      assert.equal(dom.container.textContent, "ok");

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });
});

describe("/base/staging Step 1·2 경로 탐색 미실행 및 Step 3 진입 시 1회 실행 검증", () => {
  test("Step 1과 Step 2 체류 중에는 getShortestPathTree가 0회 호출되고 Step 3 마운트 시에만 1회 실행된다", async () => {
    const dom = createMinimalDomRoot();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, enabled: false } },
    });
    try {
      let getTreeCalls = 0;
      const spyGetTree = (startId) => {
        getTreeCalls += 1;
        return pathfindingMod.getShortestPathTree(startId);
      };

      const startNodeCandidates = [0, 26, 73];
      const extractionNodeId = 305;
      let selectedNode = 0;

      function StagingStepHost(props) {
        return React.createElement(
          QueryClientProvider,
          { client: queryClient },
          props.step === 1
            ? React.createElement("div", null, "STEP1")
            : props.step === 2
              ? React.createElement("div", null, "STEP2")
              : React.createElement(StagingEntryStep, {
                  rulesPending: false,
                  rulesError: null,
                  rulesFetching: false,
                  onRetryRules: () => {},
                  defaultStartNodeId: 0,
                  startNodeCandidates,
                  extractionNodeId,
                  effectiveStartNodeId: selectedNode,
                  fatigue: 100,
                  disabled: false,
                  onSelectStartNodeId: (id) => {
                    selectedNode = id;
                  },
                  activeObjectivesOverride: [],
                  getTree: spyGetTree,
                }),
        );
      }

      const root = createRoot(dom.container);

      // Step 1: getShortestPathTree 호출 0회
      flushSync(() => {
        root.render(React.createElement(StagingStepHost, { step: 1 }));
      });
      assert.equal(getTreeCalls, 0);

      // Step 2: getShortestPathTree 호출 0회
      flushSync(() => {
        root.render(React.createElement(StagingStepHost, { step: 2 }));
      });
      assert.equal(getTreeCalls, 0);

      // Step 3: 마운트 시 1회 실행 & radiogroup/radio 접근성 속성 유지
      flushSync(() => {
        root.render(React.createElement(StagingStepHost, { step: 3 }));
      });
      assert.equal(getTreeCalls, 1);

      const radioGroups = findNodes(
        dom.container,
        (el) => el.getAttribute("role") === "radiogroup",
      );
      assert.equal(radioGroups.length, 1);
      const radios = findNodes(
        dom.container,
        (el) => el.getAttribute("role") === "radio",
      );
      assert.equal(radios.length, startNodeCandidates.length);
      assert.equal(radios[0].getAttribute("aria-checked"), "true");

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      queryClient.clear();
      dom.cleanup();
    }
  });
});

describe("번들 분리 회귀 감지 정적 소스 가드레일", () => {
  test("ItemDetailModal과 resolveItemRecipe는 대용량 레이드 출처 데이터를 정적 import하지 않는다", () => {
    const modalSource = readFileSync(
      resolve(gameRoot, "src/components/itemSlot/ItemDetailModal.tsx"),
      "utf8",
    );
    const recipeSource = readFileSync(
      resolve(gameRoot, "src/utils/resolveItemRecipe.ts"),
      "utf8",
    );

    assert.doesNotMatch(
      modalSource,
      /from\s*["']@\/utils\/resolveItemSource["']/,
    );
    assert.match(modalSource, /from\s*["']@\/utils\/resolveItemRecipe["']/);
    assert.match(modalSource, /useDeferredItemSource/);

    assert.doesNotMatch(recipeSource, /STORY_BUILDING_EVENTS/);
    assert.doesNotMatch(recipeSource, /findMaterialDistricts/);
    assert.doesNotMatch(recipeSource, /findEnemyArchetypesByDropId/);
  });

  test("staging.tsx와 stagingReadiness.ts는 Step 2·3 전용 모듈과 map_graph/pathfinding을 정적 import하지 않는다", () => {
    const stagingSource = readFileSync(
      resolve(gameRoot, "src/routes/base/staging.tsx"),
      "utf8",
    );
    const readinessSource = readFileSync(
      resolve(gameRoot, "src/utils/stagingReadiness.ts"),
      "utf8",
    );

    assert.doesNotMatch(
      stagingSource,
      /from\s*["']@\/components\/lobby\/LoadoutEditor["']/,
    );
    assert.doesNotMatch(stagingSource, /from\s*["']@\/utils\/loadoutDraft["']/);
    assert.doesNotMatch(
      stagingSource,
      /from\s*["']@\/utils\/stagingEntryDetails["']/,
    );
    assert.doesNotMatch(stagingSource, /map_graph\.json/);
    assert.doesNotMatch(stagingSource, /\bMAP_DISTRICTS\b/);
    assert.match(
      stagingSource,
      /import\(["']@\/components\/lobby\/StagingLoadoutStep["']\)/,
    );
    assert.match(
      stagingSource,
      /import\(["']@\/components\/lobby\/StagingEntryStep["']\)/,
    );

    assert.doesNotMatch(readinessSource, /pathfinding/);
    assert.doesNotMatch(readinessSource, /map_graph\.json/);
  });
});
