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

export function nodesCloserThan(origin: number, minimumDistance: number) {
  if (origin < 0 || origin >= roads.length) {
    return [String(origin)];
  }
  const distances = new Float64Array(roads.length);
  distances.fill(Infinity);
  distances[origin] = 0;

  const heap = new NumberMinHeap();
  heap.push(origin, 0);
  const result: string[] = [];

  while (heap.size > 0) {
    const distance = heap.peekPriority();
    const closest = heap.popId();
    if (distance > distances[closest]!) continue;
    result.push(String(closest));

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

  return result;
}
