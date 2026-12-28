import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildShortestPathTree,
  type GraphAdjacencyList,
  NumberMinHeap,
  reconstructPathFromTree,
  reconstructReversePathFromTree,
} from "@webgame/types";
import mapData from "../../../../packages/types/src/assets/map_graph.json";
import {
  clearNodesCloserThanCache,
  getNodesCloserThanCacheStats,
  NODES_CLOSER_THAN_CACHE_MAX_ENTRIES,
  nodesCloserThan,
  nodesCloserThanSet,
} from "./roadDistances";

const ROAD_MULTIPLIER: Record<string, number> = {
  main: 1.0,
  major: 1.2,
  minor: 1.5,
};

function buildWeightedAdjacency(): GraphAdjacencyList {
  const adj: { id: number; weight: number }[][] = Array.from(
    { length: mapData.nodes.length },
    () => [],
  );
  for (const edge of mapData.edges) {
    const u = edge.source;
    const v = edge.target;
    const nodeU = mapData.nodes[u];
    const nodeV = mapData.nodes[v];
    if (!nodeU || !nodeV) continue;
    const dist = Math.hypot(nodeU.x - nodeV.x, nodeU.y - nodeV.y);
    const weight = dist * (ROAD_MULTIPLIER[edge.type] ?? 1.0);
    adj[u]!.push({ id: v, weight });
    adj[v]!.push({ id: u, weight });
  }
  return adj;
}

function buildEuclideanAdjacency(): { nodeId: number; length: number }[][] {
  const roads: { nodeId: number; length: number }[][] = mapData.nodes.map(
    () => [],
  );
  for (const { source, target } of mapData.edges) {
    const from = mapData.nodes[source]!;
    const to = mapData.nodes[target]!;
    const length = Math.hypot(from.x - to.x, from.y - to.y);
    roads[source]!.push({ nodeId: target, length });
    roads[target]!.push({ nodeId: source, length });
  }
  return roads;
}

function findConnectedComponentRepresentatives(
  adjacency: GraphAdjacencyList,
): number[] {
  const visited = new Uint8Array(adjacency.length);
  const reps: number[] = [];
  for (let i = 0; i < adjacency.length; i++) {
    if (visited[i]) continue;
    reps.push(i);
    const stack = [i];
    visited[i] = 1;
    while (stack.length > 0) {
      const curr = stack.pop()!;
      for (const neighbor of adjacency[curr] ?? []) {
        if (!visited[neighbor.id]) {
          visited[neighbor.id] = 1;
          stack.push(neighbor.id);
        }
      }
    }
  }
  return reps;
}

function referenceLinearDijkstra(
  adjacency: GraphAdjacencyList,
  sourceId: number,
): Float64Array {
  const dist = new Float64Array(adjacency.length);
  dist.fill(Infinity);
  dist[sourceId] = 0;
  const openSet = new Set<number>([sourceId]);

  while (openSet.size > 0) {
    let current = -1;
    let minDist = Infinity;
    for (const id of openSet) {
      const d = dist[id]!;
      if (d < minDist) {
        minDist = d;
        current = id;
      }
    }
    if (current === -1) break;
    openSet.delete(current);

    for (const neighbor of adjacency[current] ?? []) {
      const next = minDist + neighbor.weight;
      if (next < dist[neighbor.id]!) {
        dist[neighbor.id] = next;
        openSet.add(neighbor.id);
      }
    }
  }

  return dist;
}

function referenceLinearNodesCloserThan(
  roads: { nodeId: number; length: number }[][],
  origin: number,
  minimumDistance: number,
): string[] {
  const distances = new Map([[origin, 0]]);
  const pending = new Set([origin]);

  while (pending.size > 0) {
    let closest = origin;
    let distance = Infinity;
    for (const nodeId of pending) {
      const candidate = distances.get(nodeId)!;
      if (candidate < distance) {
        closest = nodeId;
        distance = candidate;
      }
    }
    pending.delete(closest);
    for (const neighbor of roads[closest] ?? []) {
      const total = distance + neighbor.length;
      if (
        total >= minimumDistance ||
        total >= (distances.get(neighbor.nodeId) ?? Infinity)
      ) {
        continue;
      }
      distances.set(neighbor.nodeId, total);
      pending.add(neighbor.nodeId);
    }
  }

  return [...distances.keys()].map(String);
}

function computePathCost(
  adjacency: GraphAdjacencyList,
  path: readonly number[],
): number {
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const u = path[i - 1]!;
    const v = path[i]!;
    const edge = adjacency[u]?.find((n) => n.id === v);
    assert.ok(edge, `Missing edge ${u} -> ${v}`);
    total += edge.weight;
  }
  return total;
}

test("NumberMinHeap은 우선순위 오름차순으로 요소를 꺼내고 중복·경계 케이스를 처리한다", () => {
  const heap = new NumberMinHeap();
  assert.equal(heap.size, 0);
  assert.equal(heap.pop(), undefined);
  assert.equal(heap.popId(), -1);
  assert.equal(heap.peekPriority(), Infinity);

  const inputs: [number, number][] = [
    [1, 42.5],
    [2, 10],
    [3, 10],
    [4, 0],
    [5, 99.1],
    [6, 3.14],
    [7, 10],
    [8, 1.5],
  ];
  for (const [id, priority] of inputs) {
    heap.push(id, priority);
  }
  assert.equal(heap.size, inputs.length);

  const poppedPriorities: number[] = [];
  while (heap.size > 0) {
    const p = heap.peekPriority();
    const id = heap.popId();
    assert.ok(id >= 1 && id <= 8);
    poppedPriorities.push(p);
  }

  const expected = inputs.map(([, p]) => p).sort((a, b) => a - b);
  assert.deepEqual(poppedPriorities, expected);

  heap.push(9, 5);
  heap.clear();
  assert.equal(heap.size, 0);
});

test("buildShortestPathTree와 경로 복원은 모든 그래프 컴포넌트에서 기준 선형 Dijkstra와 동일한 최적 비용·도달 가능성을 산출한다", () => {
  const adjacency = buildWeightedAdjacency();
  const componentReps = findConnectedComponentRepresentatives(adjacency);
  const sampleSources = Array.from(
    new Set([...componentReps, 0, 26, 73, 305, 609, 741, 842]),
  ).filter((id) => id >= 0 && id < adjacency.length);

  for (const sourceId of sampleSources) {
    const refDist = referenceLinearDijkstra(adjacency, sourceId);
    const tree = buildShortestPathTree(adjacency, sourceId);

    for (let targetId = 0; targetId < adjacency.length; targetId++) {
      const expected = refDist[targetId]!;
      const actual = tree.distances[targetId]!;
      if (!Number.isFinite(expected)) {
        assert.equal(Number.isFinite(actual), false);
        assert.deepEqual(reconstructPathFromTree(tree, targetId), []);
        assert.deepEqual(reconstructReversePathFromTree(tree, targetId), []);
        continue;
      }

      assert.ok(
        Math.abs(actual - expected) <= 1e-9,
        `Distance mismatch ${sourceId} -> ${targetId}: actual=${actual}, expected=${expected}`,
      );

      // Verify forward & reverse path reconstruction on a broad stride + component reps
      if (targetId % 17 === 0 || targetId === sourceId) {
        const forward = reconstructPathFromTree(tree, targetId);
        assert.equal(forward[0], sourceId);
        assert.equal(forward[forward.length - 1], targetId);
        assert.ok(
          Math.abs(computePathCost(adjacency, forward) - expected) <= 1e-9,
        );

        const reverse = reconstructReversePathFromTree(tree, targetId);
        assert.equal(reverse[0], targetId);
        assert.equal(reverse[reverse.length - 1], sourceId);
        assert.deepEqual(reverse, [...forward].reverse());
      }
    }
  }

  // Out-of-bounds source & target handling
  const invalidTree = buildShortestPathTree(adjacency, -1);
  assert.deepEqual(reconstructPathFromTree(invalidTree, 0), []);
  assert.deepEqual(reconstructReversePathFromTree(invalidTree, 0), []);
});

test("nodesCloserThan은 모든 임계값과 컴포넌트 출발 노드에서 기존 선형 기준 구현과 동일한 노드 집합을 반환한다", () => {
  const roads = buildEuclideanAdjacency();
  const weightedAdj = buildWeightedAdjacency();
  const componentReps = findConnectedComponentRepresentatives(weightedAdj);
  const origins = Array.from(
    new Set([...componentReps, 0, 26, 150, 305, 609, 900]),
  );
  const thresholds = [0, 15, 60, 180, 450, 1200];

  for (const origin of origins) {
    for (const threshold of thresholds) {
      const expected = new Set(
        referenceLinearNodesCloserThan(roads, origin, threshold),
      );
      const actual = new Set(nodesCloserThan(origin, threshold));
      assert.deepEqual(
        actual,
        expected,
        `nodesCloserThan mismatch for origin=${origin}, threshold=${threshold}`,
      );
    }
  }

  assert.deepEqual(nodesCloserThan(-5, 100), ["-5"]);
  assert.deepEqual(nodesCloserThan(mapData.nodes.length + 10, 100), [
    String(mapData.nodes.length + 10),
  ]);
  assert.deepEqual(nodesCloserThanSet(-5, 100), new Set(["-5"]));
  assert.deepEqual(
    nodesCloserThanSet(mapData.nodes.length + 10, 100),
    new Set([String(mapData.nodes.length + 10)]),
  );
});

test("nodesCloserThanSet은 모든 임계값과 컴포넌트 출발 노드에서 기준 선형 구현과 동일한 집합을 반환하고 캐시를 공유한다", () => {
  clearNodesCloserThanCache();
  const roads = buildEuclideanAdjacency();
  const weightedAdj = buildWeightedAdjacency();
  const componentReps = findConnectedComponentRepresentatives(weightedAdj);
  const origins = Array.from(
    new Set([...componentReps, 0, 26, 150, 305, 609, 900]),
  );
  const thresholds = [0, 15, 60, 180, 450, 1200];

  for (const origin of origins) {
    for (const threshold of thresholds) {
      const expected = new Set(
        referenceLinearNodesCloserThan(roads, origin, threshold),
      );
      const actualSet = nodesCloserThanSet(origin, threshold);
      assert.deepEqual(
        new Set(actualSet),
        expected,
        `nodesCloserThanSet mismatch for origin=${origin}, threshold=${threshold}`,
      );
    }
  }

  // 워밍업 이후 동일 키 반복 조회 시 Dijkstra 재실행 횟수는 0회여야 한다.
  const statsAfterWarmup = getNodesCloserThanCacheStats();
  assert.equal(
    statsAfterWarmup.computations,
    origins.length * thresholds.length,
  );

  for (const origin of origins) {
    for (const threshold of thresholds) {
      const cachedSet = nodesCloserThanSet(origin, threshold);
      const cachedList = nodesCloserThan(origin, threshold);
      assert.equal(cachedList.length, cachedSet.size);
      for (const nodeId of cachedList) {
        assert.ok(cachedSet.has(nodeId));
      }
    }
  }

  const statsAfterRepeats = getNodesCloserThanCacheStats();
  assert.equal(
    statsAfterRepeats.computations,
    statsAfterWarmup.computations,
    "워밍업 이후 동일 (origin, minimumDistance) 조회는 Dijkstra를 재실행하지 않아야 한다",
  );
  assert.equal(
    statsAfterRepeats.hits - statsAfterWarmup.hits,
    origins.length * thresholds.length * 2,
  );
});

test("nodesCloserThan 반환 배열을 변형해도 내부 캐시 상태는 오염되지 않는다", () => {
  clearNodesCloserThanCache();
  const initial = nodesCloserThan(0, 150);
  const snapshot = [...initial];
  const cachedSetBefore = nodesCloserThanSet(0, 150);

  // 호출자가 반환 배열을 임의로 변형
  initial.push("mutated-node");
  initial[0] = "corrupted-node";

  const nextList = nodesCloserThan(0, 150);
  const nextSet = nodesCloserThanSet(0, 150);
  assert.deepEqual(nextList, snapshot);
  assert.equal(nextSet, cachedSetBefore);
  assert.equal(nextSet.has("mutated-node"), false);
  assert.equal(nextSet.has("corrupted-node"), false);
});

test("모듈 캐시는 임의의 minimumDistance가 반복 유입되어도 최대 엔트리 상한을 초과하지 않는다", () => {
  clearNodesCloserThanCache();
  const totalInsertions = NODES_CLOSER_THAN_CACHE_MAX_ENTRIES + 250;

  for (let i = 0; i < totalInsertions; i++) {
    // 0 ~ 1 범위의 미세 임계값으로 빠르게 다수의 고유 키 생성
    const threshold = i * 0.001;
    const result = nodesCloserThanSet(0, threshold);
    assert.ok(result.has("0"));
  }

  const stats = getNodesCloserThanCacheStats();
  assert.equal(
    stats.size,
    NODES_CLOSER_THAN_CACHE_MAX_ENTRIES,
    "캐시 크기는 설정된 상한을 초과하지 않아야 한다",
  );
  assert.ok(stats.size <= stats.maxEntries);

  // 축출 후에도 정상적으로 재계산되어 정확한 결과를 반환한다.
  const roads = buildEuclideanAdjacency();
  const expected = new Set(referenceLinearNodesCloserThan(roads, 0, 150));
  assert.deepEqual(new Set(nodesCloserThanSet(0, 150)), expected);
  assert.ok(
    getNodesCloserThanCacheStats().size <= NODES_CLOSER_THAN_CACHE_MAX_ENTRIES,
  );
});
