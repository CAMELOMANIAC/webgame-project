import {
  applyExhaustedTravelMinutes,
  buildShortestPathTree,
  FATIGUE_RULES,
  getNodeDistrict,
  type GraphNeighbor,
  NumberMinHeap,
  reconstructPathFromTree,
  reconstructReversePathFromTree,
  type ShortestPathTree,
} from "@webgame/types";

import {
  edges as rawEdges,
  nodes as rawNodes,
} from "../../../../packages/types/src/assets/map_graph.json";

interface Node {
  x: number;
  y: number;
}

interface Edge {
  source: number;
  target: number;
  type: "minor" | "major" | "main";
}

const nodes = rawNodes as Node[];
const edges = rawEdges as unknown as Edge[];

// 1. 인접 리스트를 캐싱 (모듈 초기화 시 1회 수행)
const adjacencyList: GraphNeighbor[][] = Array.from(
  { length: nodes.length },
  () => [],
);

// 유클리드 거리 계산
function getDistance(n1: Node, n2: Node): number {
  return Math.sqrt((n1.x - n2.x) ** 2 + (n1.y - n2.y) ** 2);
}

const STEP_UNIT_MINUTES = 10;
const MAX_EDGE_MINUTES = 60;
const DISTANCE_PER_STEP_UNIT = 20;
const BUILDING_MOVE_MINUTES = 10;

function baseRoadTravelMinutes(from: number, to: number): number {
  if (from === to) return BUILDING_MOVE_MINUTES;
  const fromNode = nodes[from];
  const toNode = nodes[to];
  if (!fromNode || !toNode) return STEP_UNIT_MINUTES;
  const length = getDistance(fromNode, toNode);
  const rawMinutes =
    Math.round(length / DISTANCE_PER_STEP_UNIT) * STEP_UNIT_MINUTES;
  return Math.min(MAX_EDGE_MINUTES, Math.max(STEP_UNIT_MINUTES, rawMinutes));
}

export function roadTravelMinutes(
  from: number,
  to: number,
  fatigue?: number,
): number {
  return applyExhaustedTravelMinutes(baseRoadTravelMinutes(from, to), fatigue);
}

export function roadFatigueCost(from: number, to: number): number {
  if (from === to) return FATIGUE_RULES.buildingMoveFatigueCost;
  const steps = Math.max(
    1,
    Math.round(baseRoadTravelMinutes(from, to) / STEP_UNIT_MINUTES),
  );
  return steps * FATIGUE_RULES.fatiguePerStepUnit;
}

export function estimateSpentFatigueAtProgress(
  path: number[],
  progress: number,
  hasTargetBuilding = false,
): number {
  if (path.length === 0 || progress <= 0) return 0;
  if (path.length === 1) {
    return hasTargetBuilding && progress >= 1
      ? FATIGUE_RULES.buildingMoveFatigueCost
      : 0;
  }

  const edgesInfo: { dist: number; cost: number }[] = [];
  let totalDist = 0;
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1]!;
    const to = path[i]!;
    const n1 = nodes[from];
    const n2 = nodes[to];
    const dist = n1 && n2 ? Math.max(1, getDistance(n1, n2)) : 1;
    totalDist += dist;
    edgesInfo.push({ dist, cost: roadFatigueCost(from, to) });
  }

  if (totalDist <= 0) return 0;
  let cumDist = 0;
  let spent = 0;
  for (const edge of edgesInfo) {
    cumDist += edge.dist;
    if (progress >= cumDist / totalDist - 1e-6) {
      spent += edge.cost;
    } else {
      break;
    }
  }
  return spent;
}

export function estimatePathFatigueCost(
  path: number[],
  hasTargetBuilding = false,
): number {
  if (path.length === 0) return 0;
  if (path.length === 1) {
    return hasTargetBuilding ? FATIGUE_RULES.buildingMoveFatigueCost : 0;
  }
  let total = 0;
  for (let index = 1; index < path.length; index++) {
    total += roadFatigueCost(path[index - 1]!, path[index]!);
  }
  return total;
}

export function estimatePathTravelMinutes(
  path: number[],
  hasTargetBuilding = false,
  fatigue?: number,
): number {
  if (path.length === 1) {
    return hasTargetBuilding
      ? applyExhaustedTravelMinutes(BUILDING_MOVE_MINUTES, fatigue)
      : 0;
  }
  let total = 0;
  for (let index = 1; index < path.length; index++) {
    total += roadTravelMinutes(path[index - 1]!, path[index]!, fatigue);
  }
  return total;
}

// 도로 타입에 따른 가중치 배율 (대로변 선호)
const ROAD_MULTIPLIER = {
  main: 1.0,
  major: 1.2,
  minor: 1.5,
};

// 인접 리스트 생성
edges.forEach((edge) => {
  const u = edge.source;
  const v = edge.target;
  const nodeU = nodes[u];
  const nodeV = nodes[v];

  if (!nodeU || !nodeV) return;

  const baseDist = getDistance(nodeU, nodeV);
  const weight = baseDist * (ROAD_MULTIPLIER[edge.type] || 1.0);

  // 양방향 그래프 처리
  adjacencyList[u]!.push({ id: v, weight });
  adjacencyList[v]!.push({ id: u, weight });
});

const MAX_SHORTEST_PATH_TREE_CACHE_SIZE = 8;
const shortestPathTreeCache = new Map<number, ShortestPathTree>();

function touchCachedTree(startId: number): ShortestPathTree | undefined {
  const cached = shortestPathTreeCache.get(startId);
  if (!cached) return undefined;
  shortestPathTreeCache.delete(startId);
  shortestPathTreeCache.set(startId, cached);
  return cached;
}

/**
 * 단일 출발지 최단 경로 트리를 조회합니다(최근 8개 출발 노드 LRU 캐시).
 * 다중 목적지 경로 탐색 시 그래프를 한 번만 순회하도록 공유할 때 사용합니다.
 */
export function getShortestPathTree(startId: number): ShortestPathTree {
  if (startId < 0 || startId >= nodes.length) {
    return buildShortestPathTree(adjacencyList, startId);
  }
  const cached = touchCachedTree(startId);
  if (cached) return cached;

  const tree = buildShortestPathTree(adjacencyList, startId);
  if (shortestPathTreeCache.size >= MAX_SHORTEST_PATH_TREE_CACHE_SIZE) {
    const oldestKey = shortestPathTreeCache.keys().next().value;
    if (oldestKey !== undefined) {
      shortestPathTreeCache.delete(oldestKey);
    }
  }
  shortestPathTreeCache.set(startId, tree);
  return tree;
}

export function clearShortestPathTreeCache(): void {
  shortestPathTreeCache.clear();
}

export function getShortestPathTreeCacheSize(): number {
  return shortestPathTreeCache.size;
}

export function getPathFromTree(
  tree: ShortestPathTree,
  targetId: number,
): number[] {
  return reconstructPathFromTree(tree, targetId);
}

export function getReversePathFromTree(
  tree: ShortestPathTree,
  fromId: number,
): number[] {
  return reconstructReversePathFromTree(tree, fromId);
}

/**
 * 이진 최소 힙 기반 A* 알고리즘을 사용하여 최단 경로를 구합니다.
 * 출발 노드의 최단 경로 트리가 캐시에 있으면 O(경로 길이)로 즉시 복원합니다.
 * @param startId 시작 노드 인덱스
 * @param targetId 목적지 노드 인덱스
 * @returns 경로 노드 인덱스 배열 (경로가 없을 경우 빈 배열)
 */
export function findShortestPath(startId: number, targetId: number): number[] {
  if (startId === targetId) return [startId];
  if (
    startId < 0 ||
    startId >= nodes.length ||
    targetId < 0 ||
    targetId >= nodes.length
  ) {
    return [];
  }

  const cachedTree = touchCachedTree(startId);
  if (cachedTree) {
    return reconstructPathFromTree(cachedTree, targetId);
  }

  const nodeCount = nodes.length;
  const gScore = new Float64Array(nodeCount);
  gScore.fill(Infinity);
  const cameFrom = new Int32Array(nodeCount);
  cameFrom.fill(-1);
  const closed = new Uint8Array(nodeCount);

  gScore[startId] = 0;

  const startNode = nodes[startId]!;
  const targetNode = nodes[targetId]!;
  const openHeap = new NumberMinHeap();
  openHeap.push(startId, getDistance(startNode, targetNode));

  while (openHeap.size > 0) {
    const currentId = openHeap.popId();
    if (currentId === -1 || currentId === targetId) {
      break;
    }
    if (closed[currentId] === 1) continue;
    closed[currentId] = 1;

    const neighbors = adjacencyList[currentId]!;
    const currentGScore = gScore[currentId]!;

    for (let i = 0; i < neighbors.length; i++) {
      const neighbor = neighbors[i]!;
      if (closed[neighbor.id] === 1) continue;
      const tentativeGScore = currentGScore + neighbor.weight;

      if (tentativeGScore < gScore[neighbor.id]!) {
        cameFrom[neighbor.id] = currentId;
        gScore[neighbor.id] = tentativeGScore;

        const neighborNode = nodes[neighbor.id]!;
        const hScore = getDistance(neighborNode, targetNode);
        openHeap.push(neighbor.id, tentativeGScore + hScore);
      }
    }
  }

  // targetId가 도달 불가능할 때 처리
  if (cameFrom[targetId] === -1) {
    return [];
  }

  // 경로 역추적 복원
  const path: number[] = [];
  let curr = targetId;
  while (curr !== startId) {
    path.push(curr);
    const prev = cameFrom[curr]!;
    if (prev === -1) break;
    curr = prev;
  }
  path.push(startId);
  return path.reverse();
}

export function findNearestDistrictNode(
  startId: number,
  districtIds: Iterable<string>,
): number | null {
  if (startId < 0 || startId >= nodes.length) return null;
  const targetDistricts = new Set(districtIds);
  if (targetDistricts.size === 0) return null;

  if (targetDistricts.has(getNodeDistrict(startId).id)) {
    return startId;
  }

  const nodeCount = nodes.length;
  const dist = new Float64Array(nodeCount);
  dist.fill(Infinity);
  dist[startId] = 0;
  const visited = new Uint8Array(nodeCount);

  const openHeap = new NumberMinHeap();
  openHeap.push(startId, 0);

  while (openHeap.size > 0) {
    const minDist = openHeap.peekPriority();
    const currentId = openHeap.popId();
    if (currentId === -1) break;
    if (visited[currentId] === 1) continue;

    if (targetDistricts.has(getNodeDistrict(currentId).id)) {
      return currentId;
    }

    visited[currentId] = 1;

    const neighbors = adjacencyList[currentId]!;
    for (let i = 0; i < neighbors.length; i++) {
      const neighbor = neighbors[i]!;
      if (visited[neighbor.id] === 1) continue;
      const nextDist = minDist + neighbor.weight;
      if (nextDist < dist[neighbor.id]!) {
        dist[neighbor.id] = nextDist;
        openHeap.push(neighbor.id, nextDist);
      }
    }
  }

  return null;
}
