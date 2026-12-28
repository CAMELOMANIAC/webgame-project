import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");
const mapGraphPath = resolve(
  gameRoot,
  "../../packages/types/src/assets/map_graph.json",
);
const mapGraph = JSON.parse(readFileSync(mapGraphPath, "utf8"));

const ROAD_MULTIPLIER = {
  main: 1.0,
  major: 1.2,
  minor: 1.5,
};

function getDistance(n1, n2) {
  return Math.sqrt((n1.x - n2.x) ** 2 + (n1.y - n2.y) ** 2);
}

const refAdjacency = new Map();
for (const edge of mapGraph.edges) {
  const u = edge.source;
  const v = edge.target;
  const nodeU = mapGraph.nodes[u];
  const nodeV = mapGraph.nodes[v];
  if (!nodeU || !nodeV) continue;
  const weight = getDistance(nodeU, nodeV) * (ROAD_MULTIPLIER[edge.type] || 1.0);
  if (!refAdjacency.has(u)) refAdjacency.set(u, []);
  if (!refAdjacency.has(v)) refAdjacency.set(v, []);
  refAdjacency.get(u).push({ id: v, weight });
  refAdjacency.get(v).push({ id: u, weight });
}

function findConnectedComponentRepresentatives() {
  const visited = new Uint8Array(mapGraph.nodes.length);
  const reps = [];
  for (let i = 0; i < mapGraph.nodes.length; i++) {
    if (visited[i]) continue;
    reps.push(i);
    const stack = [i];
    visited[i] = 1;
    while (stack.length > 0) {
      const curr = stack.pop();
      for (const n of refAdjacency.get(curr) ?? []) {
        if (!visited[n.id]) {
          visited[n.id] = 1;
          stack.push(n.id);
        }
      }
    }
  }
  return reps;
}

function pathCost(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const u = path[i - 1];
    const v = path[i];
    const edge = (refAdjacency.get(u) ?? []).find((n) => n.id === v);
    assert.ok(edge, `Invalid edge ${u} -> ${v}`);
    total += edge.weight;
  }
  return total;
}

/** Original baseline linear openSet A* implementation for parity verification */
function baselineFindShortestPath(startId, targetId) {
  if (startId === targetId) return [startId];
  if (
    startId < 0 ||
    startId >= mapGraph.nodes.length ||
    targetId < 0 ||
    targetId >= mapGraph.nodes.length
  ) {
    return [];
  }

  const gScore = new Map([[startId, 0]]);
  const fScore = new Map([
    [startId, getDistance(mapGraph.nodes[startId], mapGraph.nodes[targetId])],
  ]);
  const cameFrom = new Map();
  const openSet = new Set([startId]);

  while (openSet.size > 0) {
    let currentId = -1;
    let minFScore = Infinity;
    openSet.forEach((id) => {
      const score = fScore.get(id) ?? Infinity;
      if (score < minFScore) {
        minFScore = score;
        currentId = id;
      }
    });
    if (currentId === -1 || currentId === targetId) break;
    openSet.delete(currentId);

    const neighbors = refAdjacency.get(currentId) || [];
    const currentGScore = gScore.get(currentId) ?? Infinity;
    for (const neighbor of neighbors) {
      const tentativeGScore = currentGScore + neighbor.weight;
      if (tentativeGScore < (gScore.get(neighbor.id) ?? Infinity)) {
        cameFrom.set(neighbor.id, currentId);
        gScore.set(neighbor.id, tentativeGScore);
        const hScore = getDistance(
          mapGraph.nodes[neighbor.id],
          mapGraph.nodes[targetId],
        );
        fScore.set(neighbor.id, tentativeGScore + hScore);
        openSet.add(neighbor.id);
      }
    }
  }

  if (!cameFrom.has(targetId)) return [];
  const path = [];
  let curr = targetId;
  while (curr !== startId) {
    path.push(curr);
    const prev = cameFrom.get(curr);
    if (prev === undefined) break;
    curr = prev;
  }
  path.push(startId);
  return path.reverse();
}

/** Original baseline linear openSet Dijkstra for findNearestDistrictNode */
function baselineFindNearestDistrictNode(startId, districtIds, getNodeDistrict) {
  if (startId < 0 || startId >= mapGraph.nodes.length) return null;
  const targetDistricts = new Set(districtIds);
  if (targetDistricts.size === 0) return null;
  if (targetDistricts.has(getNodeDistrict(startId).id)) return startId;

  const dist = new Map([[startId, 0]]);
  const visited = new Set();
  const openSet = new Set([startId]);

  while (openSet.size > 0) {
    let currentId = -1;
    let minDist = Infinity;
    openSet.forEach((id) => {
      const d = dist.get(id) ?? Infinity;
      if (d < minDist) {
        minDist = d;
        currentId = id;
      }
    });
    if (currentId === -1) break;
    if (targetDistricts.has(getNodeDistrict(currentId).id)) return currentId;
    openSet.delete(currentId);
    visited.add(currentId);

    for (const neighbor of refAdjacency.get(currentId) ?? []) {
      if (visited.has(neighbor.id)) continue;
      const nextDist = minDist + neighbor.weight;
      if (nextDist < (dist.get(neighbor.id) ?? Infinity)) {
        dist.set(neighbor.id, nextDist);
        openSet.add(neighbor.id);
      }
    }
  }

  return null;
}

/** Minimal DOM container for mounting real React 19 createRoot fibers in Node */
function createMinimalDomRoot() {
  const doc = {
    nodeType: 9,
    createElement(tag) {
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
          .map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent ?? ""))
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

let viteServer;
let pathfinding;
let fieldNavRoutes;
let stagingEntryDetails;
let typesModule;
let serverRoadDistances;
let serverRules;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    logLevel: "error",
    resolve: {
      alias: {
        "@webgame/types": resolve(gameRoot, "../../packages/types/src/index.ts"),
      },
    },
    server: {
      middlewareMode: true,
      fs: { allow: [resolve(gameRoot, "../..")] },
    },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });

  pathfinding = await viteServer.ssrLoadModule("/src/utils/pathfinding.ts");
  fieldNavRoutes = await viteServer.ssrLoadModule(
    "/src/utils/fieldNavRoutes.ts",
  );
  stagingEntryDetails = await viteServer.ssrLoadModule(
    "/src/utils/stagingEntryDetails.ts",
  );
  typesModule = await viteServer.ssrLoadModule("@webgame/types");
  serverRoadDistances = await viteServer.ssrLoadModule(
    resolve(gameRoot, "../server/src/logic/roadDistances.ts"),
  );
  serverRules = await viteServer.ssrLoadModule(
    resolve(gameRoot, "../server/src/logic/rules.ts"),
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("findShortestPath와 단일 출발지 트리 복원은 모든 컴포넌트에서 기준 구현과 0.00e+0 최적 비용 차이를 유지한다", () => {
  const componentReps = findConnectedComponentRepresentatives();
  const sources = Array.from(
    new Set([...componentReps, 0, 26, 73, 305, 609, 741, 842]),
  ).filter((id) => id >= 0 && id < mapGraph.nodes.length);

  const landmarkTargets = (mapGraph.buildings ?? [])
    .filter((b) => b.name && b.category)
    .map((b) => b.roadNodeId);
  const targets = Array.from(
    new Set([...componentReps, ...landmarkTargets, 0, 305]),
  );

  for (const startId of sources) {
    pathfinding.clearShortestPathTreeCache();
    const tree = pathfinding.getShortestPathTree(startId);

    for (const targetId of targets) {
      const baseline = baselineFindShortestPath(startId, targetId);
      const fromTree = pathfinding.getPathFromTree(tree, targetId);
      const fromReverseTree = pathfinding.getReversePathFromTree(
        pathfinding.getShortestPathTree(targetId),
        startId,
      );

      pathfinding.clearShortestPathTreeCache();
      const fromHeapAStar = pathfinding.findShortestPath(startId, targetId);

      if (baseline.length === 0) {
        assert.deepEqual(fromTree, []);
        assert.deepEqual(fromReverseTree, []);
        assert.deepEqual(fromHeapAStar, []);
        continue;
      }

      const expectedCost = pathCost(baseline);
      assert.equal(fromTree[0], startId);
      assert.equal(fromTree[fromTree.length - 1], targetId);
      assert.ok(
        Math.abs(pathCost(fromTree) - expectedCost) <= 1e-9,
        `Tree cost diff ${startId}->${targetId}`,
      );

      assert.equal(fromReverseTree[0], startId);
      assert.equal(fromReverseTree[fromReverseTree.length - 1], targetId);
      assert.ok(
        Math.abs(pathCost(fromReverseTree) - expectedCost) <= 1e-9,
        `Reverse tree cost diff ${startId}->${targetId}`,
      );

      assert.equal(fromHeapAStar[0], startId);
      assert.equal(fromHeapAStar[fromHeapAStar.length - 1], targetId);
      assert.ok(
        Math.abs(pathCost(fromHeapAStar) - expectedCost) <= 1e-9,
        `Heap A* cost diff ${startId}->${targetId}`,
      );
    }
  }

  assert.deepEqual(pathfinding.findShortestPath(-1, 0), []);
  assert.deepEqual(pathfinding.findShortestPath(0, 99999), []);
  assert.deepEqual(pathfinding.findShortestPath(42, 42), [42]);
});

test("getShortestPathTree LRU 캐시는 최대 8개 출발 노드로 크기가 제한된다", () => {
  pathfinding.clearShortestPathTreeCache();
  assert.equal(pathfinding.getShortestPathTreeCacheSize(), 0);

  for (let i = 0; i < 15; i++) {
    pathfinding.getShortestPathTree(i);
    assert.ok(
      pathfinding.getShortestPathTreeCacheSize() <= 8,
      `Cache size exceeded 8: ${pathfinding.getShortestPathTreeCacheSize()}`,
    );
  }
  assert.equal(pathfinding.getShortestPathTreeCacheSize(), 8);
});

test("findNearestDistrictNode는 모든 구역과 컴포넌트에서 기준 선형 Dijkstra와 동일한 최적 거리·도달 가능성을 반환한다", () => {
  const { MAP_DISTRICTS, getNodeDistrict } = typesModule;
  const componentReps = findConnectedComponentRepresentatives();
  const sources = Array.from(new Set([...componentReps, 0, 26, 305, 609, 842]));
  const districtGroups = [
    [MAP_DISTRICTS[0].id],
    [MAP_DISTRICTS[3].id],
    [MAP_DISTRICTS[1].id, MAP_DISTRICTS[5].id],
    ["non-existent-district"],
  ];

  for (const startId of sources) {
    for (const group of districtGroups) {
      const expectedNode = baselineFindNearestDistrictNode(
        startId,
        group,
        getNodeDistrict,
      );
      const actualNode = pathfinding.findNearestDistrictNode(startId, group);

      if (expectedNode === null) {
        assert.equal(actualNode, null);
        continue;
      }

      assert.notEqual(actualNode, null);
      assert.ok(group.includes(getNodeDistrict(actualNode).id));

      const expectedDist = pathCost(
        baselineFindShortestPath(startId, expectedNode),
      );
      const actualDist = pathCost(baselineFindShortestPath(startId, actualNode));
      assert.ok(
        Math.abs(actualDist - expectedDist) <= 1e-9,
        `Nearest district distance mismatch from ${startId} to ${group.join(",")}`,
      );
    }
  }

  assert.equal(pathfinding.findNearestDistrictNode(-1, [MAP_DISTRICTS[0].id]), null);
  assert.equal(pathfinding.findNearestDistrictNode(0, []), null);
});

test("React: FieldNavTargetSection의 useFieldNavDestinations는 nodeId가 불변일 때 raidTime/fatigue 변경 시 최단 경로 트리를 재계산하지 않는다", async () => {
  const dom = createMinimalDomRoot();
  try {
    let treeBuildCalls = 0;
    const spyGetTree = (startId) => {
      treeBuildCalls += 1;
      return pathfinding.getShortestPathTree(startId);
    };

    const extractionNodeIds = [0, 305];
    const activeObjectives = [
      {
        questId: "q1",
        title: "테스트 임무",
        targetNodeId: 26,
        targetLabel: "기록 중계 시설",
        status: "ACTIVE",
      },
    ];

    let latestResult = null;
    function Harness(props) {
      latestResult = fieldNavRoutes.useFieldNavDestinations({
        nodeId: props.nodeId,
        activeObjectives,
        extractionNodeIds,
        startNodeId: 0,
        currentLandmarkId: props.currentLandmarkId,
        fatigue: props.fatigue,
        raidTime: props.raidTime,
        raidId: "raid-1",
        getTree: spyGetTree,
      });
      return React.createElement(
        "div",
        null,
        String(latestResult.recommendedDestinations.length),
      );
    }

    const root = createRoot(dom.container);
    flushSync(() => {
      root.render(
        React.createElement(Harness, {
          nodeId: 0,
          fatigue: 100,
          raidTime: 10,
          currentLandmarkId: undefined,
        }),
      );
    });
    assert.equal(treeBuildCalls, 1);
    const initialTree = latestResult.shortestPathTree;

    // raidTime과 fatigue, currentLandmarkId를 여러 번 변경해도 nodeId가 같으면 0회 재계산
    flushSync(() => {
      root.render(
        React.createElement(Harness, {
          nodeId: 0,
          fatigue: 0,
          raidTime: 60,
          currentLandmarkId: undefined,
        }),
      );
    });
    flushSync(() => {
      root.render(
        React.createElement(Harness, {
          nodeId: 0,
          fatigue: 50,
          raidTime: 180,
          currentLandmarkId: 123,
        }),
      );
    });
    assert.equal(treeBuildCalls, 1);
    assert.equal(latestResult.shortestPathTree, initialTree);

    // nodeId가 변경되면 1회 재계산
    flushSync(() => {
      root.render(
        React.createElement(Harness, {
          nodeId: 26,
          fatigue: 50,
          raidTime: 180,
          currentLandmarkId: 123,
        }),
      );
    });
    assert.equal(treeBuildCalls, 2);

    flushSync(() => {
      root.unmount();
    });
    await new Promise((r) => setTimeout(r, 0));
  } finally {
    dom.cleanup();
  }
});

test("React: staging의 useStagingEntryDetails는 startNodeCandidates와 extractionNodeId가 불변일 때 리렌더링 시 경로 탐색을 재실행하지 않는다", async () => {
  const dom = createMinimalDomRoot();
  try {
    let treeBuildCalls = 0;
    const spyGetTree = (startId) => {
      treeBuildCalls += 1;
      return pathfinding.getShortestPathTree(startId);
    };

    const startNodeCandidates = [0, 26, 73, 91, 609, 741, 842];
    const extractionNodeId = 305;

    let latestEntries = null;
    function Harness(props) {
      latestEntries = stagingEntryDetails.useStagingEntryDetails({
        startNodeCandidates,
        extractionNodeId,
        fatigue: props.fatigue,
        getTree: spyGetTree,
      });
      return React.createElement(
        "div",
        null,
        `${props.selectedNodeId}:${latestEntries.length}`,
      );
    }

    const root = createRoot(dom.container);
    flushSync(() => {
      root.render(
        React.createElement(Harness, {
          selectedNodeId: 0,
          fatigue: 100,
        }),
      );
    });
    assert.equal(treeBuildCalls, 1);
    assert.equal(latestEntries.length, startNodeCandidates.length);
    const firstEntriesRef = latestEntries;

    // 무관한 상태(selectedNodeId)로 리렌더링: 트리 재계산 0회, 결과 참조도 유지
    flushSync(() => {
      root.render(
        React.createElement(Harness, {
          selectedNodeId: 26,
          fatigue: 100,
        }),
      );
    });
    assert.equal(treeBuildCalls, 1);
    assert.equal(latestEntries, firstEntriesRef);

    // fatigue 변경 시에도 역방향 트리 재계산은 0회
    flushSync(() => {
      root.render(
        React.createElement(Harness, {
          selectedNodeId: 73,
          fatigue: 0,
        }),
      );
    });
    assert.equal(treeBuildCalls, 1);
    assert.ok(latestEntries[0].travelMinutes > firstEntriesRef[0].travelMinutes);

    flushSync(() => {
      root.unmount();
    });
    await new Promise((r) => setTimeout(r, 0));
  } finally {
    dom.cleanup();
  }
});

test("@webgame/types의 TRAVEL_RULES와 도로 이동·피로도 순수 함수가 경계 조건을 정확히 처리한다", () => {
  const {
    TRAVEL_RULES,
    FATIGUE_RULES,
    calculateBaseRoadTravelMinutes,
    calculateRoadTravelMinutes,
    calculateRoadFatigueCost,
    calculatePathFatigueCost,
    calculatePathTravelMinutes,
  } = typesModule;

  assert.deepEqual(TRAVEL_RULES, {
    stepUnitMinutes: 10,
    maxEdgeMinutes: 30,
    distancePerStepUnit: 40,
    buildingMoveMinutes: 10,
  });

  assert.deepEqual(serverRules.gameRules.travel, {
    ...TRAVEL_RULES,
    battleActionMinutes: 10,
  });

  const sampleNodes = [
    { x: 0, y: 0 },
    { x: 10, y: 0 }, // dist 10 -> raw 0 -> clamped to 10
    { x: 80, y: 0 }, // dist 80 -> raw 20
    { x: 500, y: 0 }, // dist 500 -> raw 130 -> clamped to 30
  ];

  assert.equal(calculateBaseRoadTravelMinutes(sampleNodes, 0, 0), 10);
  assert.equal(calculateBaseRoadTravelMinutes(sampleNodes, 0, 1), 10);
  assert.equal(calculateBaseRoadTravelMinutes(sampleNodes, 0, 2), 20);
  assert.equal(calculateBaseRoadTravelMinutes(sampleNodes, 0, 3), 30);
  assert.equal(calculateBaseRoadTravelMinutes(sampleNodes, 0, 99), 10);

  assert.equal(calculateRoadTravelMinutes(sampleNodes, 0, 1, 100), 10);
  assert.equal(calculateRoadTravelMinutes(sampleNodes, 0, 1, 0), 20);
  assert.equal(calculateRoadTravelMinutes(sampleNodes, 0, 2, 0), 30);
  assert.equal(calculateRoadTravelMinutes(sampleNodes, 0, 3, 0), 50);

  assert.equal(
    calculateRoadFatigueCost(sampleNodes, 0, 0),
    FATIGUE_RULES.buildingMoveFatigueCost,
  );
  assert.equal(calculateRoadFatigueCost(sampleNodes, 0, 1), 1);
  assert.equal(calculateRoadFatigueCost(sampleNodes, 0, 2), 2);
  assert.equal(calculateRoadFatigueCost(sampleNodes, 0, 3), 3);

  assert.equal(calculatePathFatigueCost(sampleNodes, []), 0);
  assert.equal(calculatePathFatigueCost(sampleNodes, [0]), 0);
  assert.equal(
    calculatePathFatigueCost(sampleNodes, [0], { hasTargetBuilding: true }),
    FATIGUE_RULES.buildingMoveFatigueCost,
  );
  assert.equal(calculatePathFatigueCost(sampleNodes, [0, 1, 2, 3]), 6);

  assert.equal(calculatePathTravelMinutes(sampleNodes, []), 0);
  assert.equal(calculatePathTravelMinutes(sampleNodes, [0]), 0);
  assert.equal(
    calculatePathTravelMinutes(sampleNodes, [0], { hasTargetBuilding: true }),
    10,
  );
  assert.equal(
    calculatePathTravelMinutes(sampleNodes, [0], {
      hasTargetBuilding: true,
      fatigue: 0,
    }),
    20,
  );
  assert.equal(
    calculatePathTravelMinutes(sampleNodes, [0, 1, 2, 3], { fatigue: 0 }),
    100,
  );
});

test("클라이언트와 서버의 도로 이동 시간 및 피로도 계산은 동일한 노드 쌍과 경로에 대해 100% 일치한다", () => {
  const nodePairs = [
    [0, 1],
    [1, 26],
    [26, 28],
    [28, 28],
    [0, 305],
    [10, 99999],
    ...mapGraph.edges.slice(0, 50).map((edge) => [edge.source, edge.target]),
  ];

  for (const [from, to] of nodePairs) {
    assert.equal(
      pathfinding.roadFatigueCost(from, to),
      serverRoadDistances.roadFatigueCost(from, to),
      `roadFatigueCost mismatch for ${from} -> ${to}`,
    );

    for (const fatigue of [undefined, 100, 1, 0]) {
      assert.equal(
        pathfinding.roadTravelMinutes(from, to, fatigue),
        serverRoadDistances.roadTravelMinutes(from, to, fatigue),
        `roadTravelMinutes mismatch for ${from} -> ${to} (fatigue=${fatigue})`,
      );
    }
  }

  const paths = [
    [],
    [0],
    [28, 28],
    [0, 1, 26, 28],
    pathfinding.findShortestPath(0, 305),
    pathfinding.findShortestPath(26, 741),
  ];

  for (const path of paths) {
    assert.equal(
      pathfinding.estimatePathFatigueCost(path, false),
      serverRoadDistances.pathFatigueCost(path),
      `pathFatigueCost mismatch for path [${path.join(",")}]`,
    );

    for (const fatigue of [undefined, 100, 0]) {
      assert.equal(
        pathfinding.estimatePathTravelMinutes(path, false, fatigue),
        serverRoadDistances.pathTravelMinutes(path, fatigue),
        `pathTravelMinutes mismatch for path [${path.join(",")}] (fatigue=${fatigue})`,
      );
    }
  }

  // 단일 노드 건물 이동은 클라이언트 hasTargetBuilding 옵션과 서버 동일 노드 이동이 일치
  assert.equal(
    pathfinding.estimatePathFatigueCost([28], true),
    serverRoadDistances.roadFatigueCost(28, 28),
  );
  assert.equal(
    pathfinding.estimatePathTravelMinutes([28], true),
    serverRoadDistances.roadTravelMinutes(28, 28),
  );
  assert.equal(
    pathfinding.estimatePathTravelMinutes([28], true, 0),
    serverRoadDistances.roadTravelMinutes(28, 28, 0),
  );
});
