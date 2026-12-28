import {
  calculateBaseRoadTravelMinutes,
  calculatePathFatigueCost,
  calculatePathTravelMinutes,
  calculateRoadFatigueCost,
  calculateRoadTravelMinutes,
  NumberMinHeap,
} from "@webgame/types";
import mapData from "../../../../packages/types/src/assets/map_graph.json";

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

export function baseRoadTravelMinutes(from: number, to: number): number {
  return calculateBaseRoadTravelMinutes(mapData.nodes, from, to);
}

export function roadTravelMinutes(
  from: number,
  to: number,
  fatigue?: number,
): number {
  return calculateRoadTravelMinutes(mapData.nodes, from, to, fatigue);
}

export function roadFatigueCost(from: number, to: number): number {
  return calculateRoadFatigueCost(mapData.nodes, from, to);
}

export function pathFatigueCost(path: number[]): number {
  return calculatePathFatigueCost(mapData.nodes, path);
}

export function hasRoad(from: number, to: number): boolean {
  return roads[from]?.some((road) => road.nodeId === to) ?? false;
}

export function pathTravelVisits(
  path: number[],
  startTime = 0,
  fatigue?: number,
): { nodeId: number; time: number }[] {
  let current = startTime;
  const visits: { nodeId: number; time: number }[] = [];
  for (let index = 1; index < path.length; index++) {
    const from = path[index - 1]!;
    const to = path[index]!;
    current += roadTravelMinutes(from, to, fatigue);
    visits.push({ nodeId: to, time: current });
  }
  return visits;
}

export function pathTravelMinutes(path: number[], fatigue?: number): number {
  return calculatePathTravelMinutes(mapData.nodes, path, { fatigue });
}

interface NearbyNodesCacheEntry {
  readonly list: readonly string[];
  readonly set: ReadonlySet<string>;
}

/**
 * 정적 1,131노드 그래프에서 기본 임계값(100, 150) 전체를 수용하면서도
 * 임의의 minimumDistance 유입 시 메모리 무한 증가를 막는 모듈 캐시 상한.
 */
export const NODES_CLOSER_THAN_CACHE_MAX_ENTRIES = 4096;

const nearbyNodesCache = new Map<string, NearbyNodesCacheEntry>();
let nearbyCacheHits = 0;
let nearbyCacheMisses = 0;
let nearbyDijkstraComputations = 0;

export function getNodesCloserThanCacheStats() {
  return {
    size: nearbyNodesCache.size,
    maxEntries: NODES_CLOSER_THAN_CACHE_MAX_ENTRIES,
    hits: nearbyCacheHits,
    misses: nearbyCacheMisses,
    computations: nearbyDijkstraComputations,
  };
}

export function clearNodesCloserThanCache() {
  nearbyNodesCache.clear();
  nearbyCacheHits = 0;
  nearbyCacheMisses = 0;
  nearbyDijkstraComputations = 0;
}

function computeNodesCloserThan(
  origin: number,
  minimumDistance: number,
): NearbyNodesCacheEntry {
  nearbyDijkstraComputations++;
  const distances = new Float64Array(roads.length);
  distances.fill(Infinity);
  distances[origin] = 0;

  const heap = new NumberMinHeap();
  heap.push(origin, 0);
  const list: string[] = [];

  while (heap.size > 0) {
    const distance = heap.peekPriority();
    const closest = heap.popId();
    if (distance > distances[closest]!) continue;
    list.push(String(closest));

    const neighbors = roads[closest] ?? [];
    for (let i = 0; i < neighbors.length; i++) {
      const neighbor = neighbors[i]!;
      const total = distance + neighbor.length;
      if (total >= minimumDistance || total >= distances[neighbor.nodeId]!) {
        continue;
      }
      distances[neighbor.nodeId] = total;
      heap.push(neighbor.nodeId, total);
    }
  }

  return {
    list,
    set: new Set(list),
  };
}

function getOrComputeNodesCloserThan(
  origin: number,
  minimumDistance: number,
): NearbyNodesCacheEntry {
  const key = `${origin}:${minimumDistance}`;
  const cached = nearbyNodesCache.get(key);
  if (cached) {
    nearbyCacheHits++;
    // LRU 순서 갱신
    nearbyNodesCache.delete(key);
    nearbyNodesCache.set(key, cached);
    return cached;
  }

  nearbyCacheMisses++;
  const computed = computeNodesCloserThan(origin, minimumDistance);
  if (nearbyNodesCache.size >= NODES_CLOSER_THAN_CACHE_MAX_ENTRIES) {
    const oldestKey = nearbyNodesCache.keys().next().value;
    if (oldestKey !== undefined) {
      nearbyNodesCache.delete(oldestKey);
    }
  }
  nearbyNodesCache.set(key, computed);
  return computed;
}

export function nodesCloserThanSet(
  origin: number,
  minimumDistance: number,
): ReadonlySet<string> {
  if (!Number.isInteger(origin) || origin < 0 || origin >= roads.length) {
    return new Set([String(origin)]);
  }
  return getOrComputeNodesCloserThan(origin, minimumDistance).set;
}

export function nodesCloserThan(
  origin: number,
  minimumDistance: number,
): string[] {
  if (!Number.isInteger(origin) || origin < 0 || origin >= roads.length) {
    return [String(origin)];
  }
  return [...getOrComputeNodesCloserThan(origin, minimumDistance).list];
}
