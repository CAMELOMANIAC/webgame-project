import type { MapPoint } from "@webgame/types";
import type RBush from "rbush";

import {
  type CameraState3D,
  yawToForwardXZ,
} from "@/utils/map3d/cameraController";
import type { Building3D } from "@/utils/map3d/geometryBuilders";
import { type RTreeBBoxItem, searchRTreeIndex } from "@/utils/rtreeCulling";

function isPointInPolygon(
  x: number,
  z: number,
  poly: readonly MapPoint[],
): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]!.x;
    const zi = poly[i]!.y;
    const xj = poly[j]!.x;
    const zj = poly[j]!.y;

    const intersect =
      zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function orientation(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
): number {
  const val = (bz - az) * (cx - bx) - (bx - ax) * (cz - bz);
  if (Math.abs(val) < 1e-9) return 0;
  return val > 0 ? 1 : 2;
}

function onSegment(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
): boolean {
  return (
    bx <= Math.max(ax, cx) + 1e-6 &&
    bx >= Math.min(ax, cx) - 1e-6 &&
    bz <= Math.max(az, cz) + 1e-6 &&
    bz >= Math.min(az, cz) - 1e-6
  );
}

function segmentsIntersect(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): boolean {
  const o1 = orientation(ax, az, bx, bz, cx, cz);
  const o2 = orientation(ax, az, bx, bz, dx, dz);
  const o3 = orientation(cx, cz, dx, dz, ax, az);
  const o4 = orientation(cx, cz, dx, dz, bx, bz);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(ax, az, cx, cz, bx, bz)) return true;
  if (o2 === 0 && onSegment(ax, az, dx, dz, bx, bz)) return true;
  if (o3 === 0 && onSegment(cx, cz, ax, az, dx, dz)) return true;
  if (o4 === 0 && onSegment(cx, cz, bx, bz, dx, dz)) return true;
  return false;
}

function segmentIntersectsPolygon(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  poly: readonly MapPoint[],
): boolean {
  for (let i = 0; i < poly.length; i++) {
    const p1 = poly[i]!;
    const p2 = poly[(i + 1) % poly.length]!;
    if (segmentsIntersect(ax, az, bx, bz, p1.x, p1.y, p2.x, p2.y)) {
      return true;
    }
  }
  return false;
}

/**
 * 카메라와 교전 유닛/초점 사이를 가리는 건물 및 실내 조우 건물을 탐색한다.
 */
export function findOccludingBuildingIds(
  cameraPos: { x: number; z: number },
  focusPoints: readonly { x: number; z: number }[],
  buildingsRTree: RBush<RTreeBBoxItem<Building3D>>,
  currentBuildingId: number | null,
): Set<number> {
  const result = new Set<number>();
  if (currentBuildingId !== null) {
    result.add(currentBuildingId);
  }
  if (focusPoints.length === 0) return result;

  let minX = cameraPos.x;
  let maxX = cameraPos.x;
  let minY = cameraPos.z;
  let maxY = cameraPos.z;

  for (const pt of focusPoints) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.z < minY) minY = pt.z;
    if (pt.z > maxY) maxY = pt.z;
  }

  const margin = 45;
  const { results: candidates } = searchRTreeIndex(buildingsRTree, {
    minX: minX - margin,
    minY: minY - margin,
    maxX: maxX + margin,
    maxY: maxY + margin,
  });

  for (const b of candidates) {
    if (b.coordinates.length < 3 || result.has(b.id)) continue;
    let occluded = false;
    for (const pt of focusPoints) {
      if (
        isPointInPolygon(pt.x, pt.z, b.coordinates) ||
        segmentIntersectsPolygon(
          cameraPos.x,
          cameraPos.z,
          pt.x,
          pt.z,
          b.coordinates,
        )
      ) {
        occluded = true;
        break;
      }
    }
    if (occluded) {
      result.add(b.id);
    }
  }

  return result;
}

export function areSetsEqual(
  a: ReadonlySet<number>,
  b: ReadonlySet<number>,
): boolean {
  if (a.size !== b.size) return false;
  for (const val of a) {
    if (!b.has(val)) return false;
  }
  return true;
}

export interface CombatCameraBaseOffsets {
  offsetX: number;
  offsetZ: number;
  zoomMultiplier: number;
}

/**
 * 카메라 셰이크(shakeX, shakeY)를 제외한 기준 전투 카메라의 월드 XZ 좌표를 계산한다.
 */
export function computeBaseCombatCameraXZ(
  state: CameraState3D,
  offsets: CombatCameraBaseOffsets,
): { x: number; z: number } {
  const { fwdX, fwdZ } = yawToForwardXZ(state.yaw);
  const distance = state.distance / Math.max(1, offsets.zoomMultiplier);
  const horizDist = distance * Math.sin(state.pitch);
  const baseTargetX = state.targetX + offsets.offsetX;
  const baseTargetZ = state.targetZ + offsets.offsetZ;

  return {
    x: baseTargetX - fwdX * horizDist,
    z: baseTargetZ - fwdZ * horizDist,
  };
}

export interface CombatOcclusionUpdateResult {
  occludedIds: Set<number>;
  changed: boolean;
  recomputed: boolean;
}

export interface CombatOcclusionTracker {
  update: (
    baseCameraPos: { x: number; z: number },
    focusPoints: readonly { x: number; z: number }[],
    buildingsRTree: RBush<RTreeBBoxItem<Building3D>>,
    currentBuildingId: number | null,
  ) => CombatOcclusionUpdateResult;
  reset: () => void;
}

export interface CombatOcclusionTrackerOptions {
  cameraMoveThreshold?: number;
  focusPointThreshold?: number;
  findOccluding?: typeof findOccludingBuildingIds;
}

const DEFAULT_CAMERA_MOVE_THRESHOLD = 0.5;
const DEFAULT_FOCUS_POINT_THRESHOLD = 0.1;

function areFocusPointsWithinThreshold(
  prev: readonly { x: number; z: number }[],
  next: readonly { x: number; z: number }[],
  thresholdSq: number,
): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i]!;
    const b = next[i]!;
    const dx = a.x - b.x;
    const dz = a.z - b.z;
    if (dx * dx + dz * dz >= thresholdSq) return false;
  }
  return true;
}

/**
 * 기준 카메라 위치 변화량이 임계치 미만이고 currentBuildingId 및 focusPoints가 변하지 않으면
 * findOccludingBuildingIds 재계산을 건너뛰고 이전 가림 집합을 재사용한다.
 */
export function createCombatOcclusionTracker(
  options: CombatOcclusionTrackerOptions = {},
): CombatOcclusionTracker {
  const cameraThreshold =
    options.cameraMoveThreshold ?? DEFAULT_CAMERA_MOVE_THRESHOLD;
  const cameraThresholdSq = cameraThreshold * cameraThreshold;
  const focusThreshold =
    options.focusPointThreshold ?? DEFAULT_FOCUS_POINT_THRESHOLD;
  const focusThresholdSq = focusThreshold * focusThreshold;
  const findOccluding = options.findOccluding ?? findOccludingBuildingIds;

  let initialized = false;
  let lastCamX = 0;
  let lastCamZ = 0;
  let lastBuildingId: number | null = null;
  let lastFocusPoints: Array<{ x: number; z: number }> = [];
  let cachedIds = new Set<number>();

  return {
    update(baseCameraPos, focusPoints, buildingsRTree, currentBuildingId) {
      if (initialized) {
        const dx = baseCameraPos.x - lastCamX;
        const dz = baseCameraPos.z - lastCamZ;
        if (
          dx * dx + dz * dz < cameraThresholdSq &&
          lastBuildingId === currentBuildingId &&
          areFocusPointsWithinThreshold(
            lastFocusPoints,
            focusPoints,
            focusThresholdSq,
          )
        ) {
          return {
            occludedIds: cachedIds,
            changed: false,
            recomputed: false,
          };
        }
      }

      const nextIds = findOccluding(
        baseCameraPos,
        focusPoints,
        buildingsRTree,
        currentBuildingId,
      );
      const changed = !initialized || !areSetsEqual(cachedIds, nextIds);

      initialized = true;
      lastCamX = baseCameraPos.x;
      lastCamZ = baseCameraPos.z;
      lastBuildingId = currentBuildingId;
      lastFocusPoints = focusPoints.map((pt) => ({ x: pt.x, z: pt.z }));
      cachedIds = nextIds;

      return {
        occludedIds: cachedIds,
        changed,
        recomputed: true,
      };
    },
    reset() {
      initialized = false;
      lastCamX = 0;
      lastCamZ = 0;
      lastBuildingId = null;
      lastFocusPoints = [];
      cachedIds = new Set();
    },
  };
}
