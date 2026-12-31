import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { createTestViteServer } from "./helpers/createTestViteServer.mjs";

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

  globalThis.window = globalThis;
  globalThis.document = doc;
  if (!globalThis.HTMLIFrameElement) {
    globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  }
  if (!globalThis.HTMLElement) {
    globalThis.HTMLElement = class HTMLElement {};
  }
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
    },
  };
}

let viteServer;
let devTelemetryMod;
let rtreeCullingMod;

before(async () => {
  viteServer = await createTestViteServer();
  devTelemetryMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/devTelemetry.ts",
  );
  rtreeCullingMod = await viteServer.ssrLoadModule("/src/utils/rtreeCulling.ts");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("MapGraphCanvas 개발자 텔레메트리 및 R-Tree 컬링 showDevPanel 가드", () => {
  test("showDevPanel=false일 때 카메라 전환·팬 이동·팬 종료 시 R-Tree 탐색 0회, 추가 리렌더 0회, 벤치마크 로그 0회를 유지한다", async () => {
    const dom = createMinimalDomEnvironment();
    try {
      const {
        EMPTY_VISIBLE_BOUNDS,
        EMPTY_VISIBLE_BUILDING_DATA,
        EMPTY_VISIBLE_NODE_DATA,
        computeDevVisibleBounds,
        flushPanBenchmarkLog,
        queryDevVisibleBuildings,
        queryDevVisibleNodes,
        recordPanFrameDelta,
      } = devTelemetryMod;
      const { createRTreeIndex, searchRTreeIndex } = rtreeCullingMod;

      const nodes = [
        { id: 1, x: 10, y: 10 },
        { id: 2, x: 50, y: 50 },
        { id: 3, x: 5000, y: 5000 },
      ];
      const buildings = [
        { id: 101, minX: 0, minY: 0, maxX: 40, maxY: 40 },
        { id: 102, minX: 4900, minY: 4900, maxX: 5050, maxY: 5050 },
      ];
      const nodesTree = createRTreeIndex(nodes, (n) => ({
        minX: n.x,
        minY: n.y,
        maxX: n.x,
        maxY: n.y,
      })).tree;
      const buildingsTree = createRTreeIndex(buildings, (b) => ({
        minX: b.minX,
        minY: b.minY,
        maxX: b.maxX,
        maxY: b.maxY,
      })).tree;

      let renderCount = 0;
      let searchCallCount = 0;
      let setTelemetryCalls = 0;
      let setCullingTimeCalls = 0;
      const loggedMessages = [];

      const trackedSearch = (tree, bounds) => {
        searchCallCount += 1;
        return searchRTreeIndex(tree, bounds);
      };

      const api = {};

      function Harness({ showDevPanel }) {
        renderCount += 1;
        const [stageTelemetry, setStageTelemetry] = useState({
          targetX: 0,
          targetZ: 0,
          scale: 3,
        });
        const [cullingTimeMs, setCullingTimeMs] = useState(0);
        const dimensions = useMemo(() => ({ width: 800, height: 600 }), []);
        const benchmarkStatsRef = useRef({
          rTreeSearchTimes: [],
          frameDeltas: [],
          lastFrameTime: 0,
        });

        const visibleBounds = useMemo(
          () => computeDevVisibleBounds(showDevPanel, dimensions, stageTelemetry),
          [showDevPanel, stageTelemetry, dimensions],
        );
        const visibleNodeData = useMemo(
          () =>
            queryDevVisibleNodes(
              showDevPanel,
              nodesTree,
              visibleBounds,
              trackedSearch,
            ),
          [showDevPanel, visibleBounds],
        );
        const visibleBuildingData = useMemo(
          () =>
            queryDevVisibleBuildings(
              showDevPanel,
              buildingsTree,
              visibleBounds,
              trackedSearch,
            ),
          [showDevPanel, visibleBounds],
        );

        useEffect(() => {
          if (!showDevPanel) return;
          const totalMs =
            visibleNodeData.searchTimeMs + visibleBuildingData.searchTimeMs;
          setCullingTimeCalls += 1;
          setCullingTimeMs(totalMs);
          benchmarkStatsRef.current.rTreeSearchTimes.push(totalMs);
        }, [showDevPanel, visibleNodeData, visibleBuildingData]);

        api.syncTelemetry = (nextState) => {
          if (!showDevPanel) return;
          setTelemetryCalls += 1;
          setStageTelemetry(nextState);
        };
        api.simulatePan = () => {
          if (showDevPanel) {
            benchmarkStatsRef.current.lastFrameTime = 1000;
          }
          for (let i = 1; i <= 5; i++) {
            if (showDevPanel) {
              recordPanFrameDelta(
                showDevPanel,
                benchmarkStatsRef.current,
                1000 + i * 16,
              );
            }
          }
          if (showDevPanel) {
            flushPanBenchmarkLog(
              showDevPanel,
              benchmarkStatsRef.current,
              1.25,
              (msg) => loggedMessages.push(msg),
            );
          }
        };
        api.snapshot = () => ({
          stageTelemetry,
          cullingTimeMs,
          visibleBounds,
          visibleNodeData,
          visibleBuildingData,
          stats: benchmarkStatsRef.current,
        });

        return React.createElement(
          "div",
          null,
          `${visibleNodeData.indices.size}:${visibleBuildingData.buildings.length}:${cullingTimeMs}`,
        );
      }

      const root = createRoot(dom.container);
      flushSync(() => {
        root.render(React.createElement(Harness, { showDevPanel: false }));
      });

      assert.equal(renderCount, 1);
      assert.equal(searchCallCount, 0);
      assert.equal(setCullingTimeCalls, 0);
      assert.equal(api.snapshot().visibleBounds, EMPTY_VISIBLE_BOUNDS);
      assert.equal(api.snapshot().visibleNodeData, EMPTY_VISIBLE_NODE_DATA);
      assert.equal(
        api.snapshot().visibleBuildingData,
        EMPTY_VISIBLE_BUILDING_DATA,
      );
      assert.equal(api.snapshot().visibleNodeData.indices.size, 0);
      assert.equal(api.snapshot().visibleBuildingData.buildings.length, 0);
      assert.equal(api.snapshot().visibleNodeData.searchTimeMs, 0);
      assert.equal(api.snapshot().visibleBuildingData.searchTimeMs, 0);

      // 여러 카메라 전환(팬 종료, 핀치 줌, 휠 줌, 트윈 완료, 도착) 시뮬레이션
      flushSync(() => {
        api.syncTelemetry({ targetX: 100, targetZ: 200, scale: 2.5 });
        api.syncTelemetry({ targetX: 150, targetZ: 250, scale: 4.0 });
        api.syncTelemetry({ targetX: 300, targetZ: 400, scale: 1.5 });
      });
      api.simulatePan();

      assert.equal(setTelemetryCalls, 0);
      assert.equal(setCullingTimeCalls, 0);
      assert.equal(renderCount, 1, "프로덕션 카메라 전환 시 추가 리렌더가 0회여야 한다");
      assert.equal(searchCallCount, 0, "프로덕션에서 개발자 컬링 R-Tree 탐색이 0회여야 한다");
      assert.equal(api.snapshot().stats.frameDeltas.length, 0);
      assert.equal(api.snapshot().stats.rTreeSearchTimes.length, 0);
      assert.equal(api.snapshot().stats.lastFrameTime, 0);
      assert.equal(loggedMessages.length, 0);

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });

  test("showDevPanel=true일 때 디버그 HUD용 R-Tree 컬링 2회, 텔레메트리 갱신, 팬 벤치마크 로그가 정상 동작한다", async () => {
    const dom = createMinimalDomEnvironment();
    try {
      const {
        computeDevVisibleBounds,
        flushPanBenchmarkLog,
        queryDevVisibleBuildings,
        queryDevVisibleNodes,
        recordPanFrameDelta,
      } = devTelemetryMod;
      const { createRTreeIndex, searchRTreeIndex } = rtreeCullingMod;

      const nodes = [
        { id: 1, x: 10, y: 10 },
        { id: 2, x: 50, y: 50 },
        { id: 3, x: 5000, y: 5000 },
      ];
      const buildings = [
        { id: 101, minX: 0, minY: 0, maxX: 40, maxY: 40 },
        { id: 102, minX: 4900, minY: 4900, maxX: 5050, maxY: 5050 },
      ];
      const nodesTree = createRTreeIndex(nodes, (n) => ({
        minX: n.x,
        minY: n.y,
        maxX: n.x,
        maxY: n.y,
      })).tree;
      const buildingsTree = createRTreeIndex(buildings, (b) => ({
        minX: b.minX,
        minY: b.minY,
        maxX: b.maxX,
        maxY: b.maxY,
      })).tree;

      let searchCallCount = 0;
      const loggedMessages = [];

      const trackedSearch = (tree, bounds) => {
        searchCallCount += 1;
        return searchRTreeIndex(tree, bounds);
      };

      const api = {};

      function Harness({ showDevPanel }) {
        const [stageTelemetry, setStageTelemetry] = useState({
          targetX: 0,
          targetZ: 0,
          scale: 3,
        });
        const [cullingTimeMs, setCullingTimeMs] = useState(0);
        const dimensions = useMemo(() => ({ width: 800, height: 600 }), []);
        const benchmarkStatsRef = useRef({
          rTreeSearchTimes: [],
          frameDeltas: [],
          lastFrameTime: 0,
        });

        const visibleBounds = useMemo(
          () => computeDevVisibleBounds(showDevPanel, dimensions, stageTelemetry),
          [showDevPanel, stageTelemetry, dimensions],
        );
        const visibleNodeData = useMemo(
          () =>
            queryDevVisibleNodes(
              showDevPanel,
              nodesTree,
              visibleBounds,
              trackedSearch,
            ),
          [showDevPanel, visibleBounds],
        );
        const visibleBuildingData = useMemo(
          () =>
            queryDevVisibleBuildings(
              showDevPanel,
              buildingsTree,
              visibleBounds,
              trackedSearch,
            ),
          [showDevPanel, visibleBounds],
        );

        useEffect(() => {
          if (!showDevPanel) return;
          const totalMs =
            visibleNodeData.searchTimeMs + visibleBuildingData.searchTimeMs;
          setCullingTimeMs(totalMs);
          benchmarkStatsRef.current.rTreeSearchTimes.push(totalMs);
        }, [showDevPanel, visibleNodeData, visibleBuildingData]);

        api.syncTelemetry = (nextState) => {
          if (!showDevPanel) return;
          setStageTelemetry(nextState);
        };
        api.simulatePan = () => {
          if (showDevPanel) {
            benchmarkStatsRef.current.lastFrameTime = 1000;
          }
          for (let i = 1; i <= 4; i++) {
            if (showDevPanel) {
              recordPanFrameDelta(
                showDevPanel,
                benchmarkStatsRef.current,
                1000 + i * 16,
              );
            }
          }
          if (showDevPanel) {
            flushPanBenchmarkLog(
              showDevPanel,
              benchmarkStatsRef.current,
              1.25,
              (msg) => loggedMessages.push(msg),
            );
          }
        };
        api.snapshot = () => ({
          stageTelemetry,
          cullingTimeMs,
          visibleNodeIndices: visibleNodeData.indices,
          visibleBuildings: visibleBuildingData.buildings,
          stats: benchmarkStatsRef.current,
        });

        return React.createElement(
          "div",
          null,
          `${visibleNodeData.indices.size}:${visibleBuildingData.buildings.length}:${Math.round(stageTelemetry.scale * 100)}%`,
        );
      }

      const root = createRoot(dom.container);
      flushSync(() => {
        root.render(React.createElement(Harness, { showDevPanel: true }));
      });

      assert.equal(searchCallCount, 2, "개발자 모드 초기 렌더에서 R-Tree 탐색 2회가 실행되어야 한다");
      assert.deepEqual(
        Array.from(api.snapshot().visibleNodeIndices).sort((a, b) => a - b),
        [1, 2],
      );
      assert.deepEqual(
        api.snapshot().visibleBuildings.map((b) => b.id),
        [101],
      );
      assert.ok(api.snapshot().cullingTimeMs >= 0);
      assert.equal(api.snapshot().stats.rTreeSearchTimes.length, 1);

      // 카메라를 (5000, 5000) 근처로 이동하고 줌 배율 변경
      flushSync(() => {
        api.syncTelemetry({ targetX: 5000, targetZ: 5000, scale: 2.0 });
      });

      assert.equal(searchCallCount, 4, "카메라 전환 시 개발자 모드에서 R-Tree 탐색이 2회 추가 실행되어야 한다");
      assert.deepEqual(Array.from(api.snapshot().visibleNodeIndices), [3]);
      assert.deepEqual(
        api.snapshot().visibleBuildings.map((b) => b.id),
        [102],
      );
      assert.equal(api.snapshot().stageTelemetry.scale, 2.0);
      assert.equal(api.snapshot().stats.rTreeSearchTimes.length, 2);

      // 팬 벤치마크 로그 출력 및 통계 리셋 확인
      api.simulatePan();
      assert.equal(loggedMessages.length, 1);
      assert.match(
        loggedMessages[0],
        /^\[Three\.js 3D \+ R-Tree Benchmark\] Build: 1\.250ms \| Cull: .*ms \| Avg: 62\.5 FPS \| Min: 62\.5 FPS$/,
      );
      assert.equal(api.snapshot().stats.frameDeltas.length, 0);
      assert.equal(api.snapshot().stats.rTreeSearchTimes.length, 0);
      assert.equal(api.snapshot().stats.lastFrameTime, 0);

      flushSync(() => {
        root.unmount();
      });
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      dom.cleanup();
    }
  });

  test("MapGraphCanvas.tsx 정적 회귀 가드: showDevPanel 가드 누락을 차단하고 프로덕션 R-Tree 히트 테스트 경로를 보존한다", () => {
    const source = readFileSync(
      resolve(gameRoot, "src/components/field/MapGraphCanvas.tsx"),
      "utf8",
    );

    // 1. showDevPanel 초기화 조건 유지
    assert.match(
      source,
      /import\.meta\.env\.DEV\s*&&\s*\(isDevParam\s*\|\|\s*isDevStorage\)/,
      "showDevPanel은 기존 DEV 환경 활성화 조건을 유지해야 한다",
    );

    // 2. syncTelemetry 조기 반환 가드
    assert.match(
      source,
      /const\s+syncTelemetry\s*=\s*useCallback\(\s*\(\)\s*=>\s*\{\s*if\s*\(\s*!showDevPanel\s*\)\s*return;/,
      "syncTelemetry는 showDevPanel이 false일 때 즉시 반환해야 한다",
    );

    // 3. visibleBounds / visibleNodeData / visibleBuildingData 가드
    assert.match(
      source,
      /const\s+visibleBounds\s*=\s*useMemo\s*\(\s*\(\)\s*=>\s*computeDevVisibleBounds\s*\(\s*showDevPanel,/,
      "visibleBounds는 showDevPanel을 전달하는 computeDevVisibleBounds를 사용해야 한다",
    );
    assert.match(
      source,
      /const\s+visibleNodeData\s*=\s*useMemo\s*\(\s*\(\)\s*=>\s*queryDevVisibleNodes\s*\(\s*showDevPanel,/,
      "visibleNodeData는 showDevPanel을 전달하는 queryDevVisibleNodes를 사용해야 한다",
    );
    assert.match(
      source,
      /const\s+visibleBuildingData\s*=\s*useMemo\s*\(\s*\(\)\s*=>\s*queryDevVisibleBuildings\s*\(\s*showDevPanel,/,
      "visibleBuildingData는 showDevPanel을 전달하는 queryDevVisibleBuildings를 사용해야 한다",
    );

    // 4. cullingTimeMs 및 rTreeSearchTimes 갱신 useEffect 가드
    assert.match(
      source,
      /useEffect\s*\(\s*\(\)\s*=>\s*\{\s*if\s*\(\s*!showDevPanel\s*\)\s*return;\s*const\s+totalMs\s*=\s*visibleNodeData\.searchTimeMs\s*\+\s*visibleBuildingData\.searchTimeMs;\s*setCullingTimeMs\s*\(\s*totalMs\s*\);\s*benchmarkStatsRef\.current\.rTreeSearchTimes\.push\s*\(\s*totalMs\s*\);/,
      "cullingTimeMs 갱신 useEffect는 showDevPanel이 false일 때 즉시 반환해야 한다",
    );

    // 5. 포인터 다운 / 팬 이동 / 팬 종료 벤치마크 가드 및 비가드 console.log 제거
    assert.match(
      source,
      /if\s*\(\s*showDevPanel\s*\)\s*\{\s*benchmarkStatsRef\.current\.lastFrameTime\s*=\s*performance\.now\(\);/,
      "포인터 다운 시 benchmarkStatsRef.lastFrameTime 기록은 showDevPanel로 가드되어야 한다",
    );
    assert.match(
      source,
      /if\s*\(\s*showDevPanel\s*\)\s*\{\s*recordPanFrameDelta\s*\(\s*showDevPanel,/,
      "포인터 이동 팬 루프 프레임 델타 기록은 showDevPanel로 가드되어야 한다",
    );
    assert.match(
      source,
      /if\s*\(\s*showDevPanel\s*\)\s*\{\s*flushPanBenchmarkLog\s*\(\s*showDevPanel,/,
      "포인터 업 팬 종료 벤치마크 로깅은 showDevPanel로 가드되어야 한다",
    );
    assert.doesNotMatch(
      source,
      /console\.log\s*\(\s*`\[Three\.js 3D \+ R-Tree Benchmark\]/,
      "MapGraphCanvas.tsx에 비가드 벤치마크 console.log가 남아 있으면 안 된다",
    );

    // 6. 프로덕션 히트 테스트 / 호버 픽킹 / 탐색 불가 건물 수집 R-Tree 경로 보존
    assert.match(
      source,
      /searchRTreeIndex<IndexedNode>\(\s*nodesRTree,\s*\{/,
      "노드 클릭 히트 테스트용 nodesRTree 탐색 경로는 유지되어야 한다",
    );
    assert.match(
      source,
      /searchRTreeIndex<Building3D>\(\s*buildingsRTree,\s*\{/,
      "탐색 불가 건물 수집용 buildingsRTree 탐색 경로는 유지되어야 한다",
    );
    assert.ok(
      (source.match(/buildingsRTreeRef\.current/g) ?? []).length >= 3,
      "호버 픽킹 및 클릭 히트 테스트용 buildingsRTreeRef 경로는 유지되어야 한다",
    );
  });
});
