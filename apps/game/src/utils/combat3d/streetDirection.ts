import type { MapPoint } from "@webgame/types";
import type RBush from "rbush";

import {
  shortestAngleDelta,
  yawToForwardXZ,
} from "@/utils/map3d/cameraController";
import type { RoadEdge2D } from "@/utils/map3d/geometryBuilders";
import { type RTreeBBoxItem, searchRTreeIndex } from "@/utils/rtreeCulling";

const VIEW_DISTANCE = 60;
const CORRIDOR_HALF_WIDTH = 1.2;
const CAMERA_CLEARANCE = 12;
const SIDE_REACH = 9;
const ON_ROAD_DISTANCE = 1.5;

interface StreetBuilding {
  id: number;
  coordinates: readonly MapPoint[];
}

/** 점에서 dir 방향으로 쏜 광선이 건물에 닿기까지의 거리 (최대 max) */
function clearDistance(
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  max: number,
  buildings: readonly StreetBuilding[],
): number {
  let nearest = max;
  for (const { coordinates } of buildings) {
    for (let i = 0; i < coordinates.length; i++) {
      const a = coordinates[i]!;
      const b = coordinates[(i + 1) % coordinates.length]!;
      const edgeX = b.x - a.x;
      const edgeZ = b.y - a.y;
      const det = dirX * edgeZ - dirZ * edgeX;
      if (Math.abs(det) < 1e-9) continue;
      const relX = a.x - x;
      const relZ = a.y - z;
      const along = (relX * edgeZ - relZ * edgeX) / det;
      const onEdge = (relX * dirZ - relZ * dirX) / det;
      if (along >= 0 && along < nearest && onEdge >= 0 && onEdge <= 1) {
        nearest = along;
      }
    }
  }
  return nearest;
}

function distanceToSegment(
  x: number,
  y: number,
  a: MapPoint,
  b: MapPoint,
): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq > 0
      ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lengthSq))
      : 0;
  return Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
}

/** 해당 지점을 지나는 도로의 양방향 각도 */
export function collectRoadYaws(
  origin: MapPoint,
  nodes: readonly MapPoint[],
  edges: readonly Pick<RoadEdge2D, "source" | "target">[],
): number[] {
  const yaws: number[] = [];
  for (const { source, target } of edges) {
    const a = nodes[source];
    const b = nodes[target];
    if (!a || !b || (a.x === b.x && a.y === b.y)) continue;
    if (distanceToSegment(origin.x, origin.y, a, b) > ON_ROAD_DISTANCE) {
      continue;
    }
    const yaw = Math.atan2(b.x - a.x, a.y - b.y);
    yaws.push(yaw, yaw + Math.PI);
  }
  return yaws;
}

/**
 * 눈높이 전투 시점이 바라볼 도로 방향을 고른다.
 * 앞이 멀리 트이고 양옆에 건물이 있는 길을 우선하고, 비슷하면 이동하던 방향에 가까운 쪽을 고른다.
 */
export function chooseStreetYaw<T extends StreetBuilding>({
  origin,
  preferredYaw,
  roadYaws,
  buildingsRTree,
  ignoredBuildingId,
}: {
  origin: MapPoint;
  preferredYaw: number;
  roadYaws: readonly number[];
  buildingsRTree: RBush<RTreeBBoxItem<T>>;
  ignoredBuildingId: number | null;
}): number {
  const buildings = searchRTreeIndex(buildingsRTree, {
    minX: origin.x - VIEW_DISTANCE,
    minY: origin.y - VIEW_DISTANCE,
    maxX: origin.x + VIEW_DISTANCE,
    maxY: origin.y + VIEW_DISTANCE,
  }).results.filter((building) => building.id !== ignoredBuildingId);

  let bestYaw = preferredYaw;
  let bestScore = -Infinity;
  for (const yaw of roadYaws.length > 0 ? roadYaws : [preferredYaw]) {
    const { fwdX, fwdZ } = yawToForwardXZ(yaw);
    const rightX = -fwdZ;
    const rightZ = fwdX;

    let ahead = VIEW_DISTANCE;
    let behind = CAMERA_CLEARANCE;
    for (const side of [-CORRIDOR_HALF_WIDTH, 0, CORRIDOR_HALF_WIDTH]) {
      const x = origin.x + rightX * side;
      const z = origin.y + rightZ * side;
      ahead = clearDistance(x, z, fwdX, fwdZ, ahead, buildings);
      behind = clearDistance(x, z, -fwdX, -fwdZ, behind, buildings);
    }

    let walls = 0;
    let samples = 0;
    for (let forward = 5; forward <= 45; forward += 5) {
      const x = origin.x + fwdX * forward;
      const z = origin.y + fwdZ * forward;
      for (const side of [-1, 1]) {
        samples += 1;
        if (
          clearDistance(
            x,
            z,
            rightX * side,
            rightZ * side,
            SIDE_REACH,
            buildings,
          ) < SIDE_REACH
        ) {
          walls += 1;
        }
      }
    }

    const turn = Math.abs(shortestAngleDelta(preferredYaw, yaw)) / Math.PI;
    const score =
      ahead / VIEW_DISTANCE +
      (behind / CAMERA_CLEARANCE) * 0.15 +
      (walls / samples) * 0.6 -
      turn * 0.15;
    if (score > bestScore) {
      bestScore = score;
      bestYaw = yaw;
    }
  }
  return bestYaw;
}
