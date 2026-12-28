import {
  BUILDING_SCAN_RADIUS,
  getBuildingCenter,
  LOCKDOWN_WARNING_MINUTES,
  type MapPoint,
  resolveBuildingLockdownMinute,
  resolveBuildingMaxCraftTier,
} from "@webgame/types";
import type RBush from "rbush";

import { type RTreeBBoxItem, searchRTreeIndex } from "../rtreeCulling.ts";
import type { Building3D, RoadNode2D } from "./geometryBuilders.ts";

export interface BuildingStaticIndex {
  specialBuildings: readonly Building3D[];
  centerByBuildingId: ReadonlyMap<number, MapPoint>;
  maxCraftTierByBuildingId: ReadonlyMap<number, 1 | 2>;
}

export interface LockdownScheduleEntry {
  id: number;
  lockdownMinute: number;
}

export interface SpecialBuildingLockdownEntry {
  building: Building3D;
  lockdownMinute: number;
}

export interface RaidLockdownIndex {
  seed: string;
  lockdownSchedule: readonly LockdownScheduleEntry[];
  specialLockdowns: readonly SpecialBuildingLockdownEntry[];
  lockdownMinuteById: ReadonlyMap<number, number>;
  /** 내부 증분 캐시: 마지막으로 계산된 봉쇄 컷오프 인덱스 */
  _cachedCutoff: number;
  /** 내부 증분 캐시: _cachedCutoff까지의 봉쇄 건물 ID 집합 */
  _cachedLockedSet: Set<number>;
}

export interface RaidLockdownQueryResult {
  lockedSet: ReadonlySet<number>;
  warningBuildings: Building3D[];
}

export const EMPTY_BUILDING_STATIC_INDEX: BuildingStaticIndex = {
  specialBuildings: [],
  centerByBuildingId: new Map(),
  maxCraftTierByBuildingId: new Map(),
};

/**
 * 건물 목록 로드 시 1회 실행: 특수 건물 부분집합, 건물 중심점, 최대 제작 티어를 사전 계산한다.
 */
export function createBuildingStaticIndex(
  buildings: readonly Building3D[],
): BuildingStaticIndex {
  if (buildings.length === 0) {
    return EMPTY_BUILDING_STATIC_INDEX;
  }

  const specialBuildings: Building3D[] = [];
  const centerByBuildingId = new Map<number, MapPoint>();
  const maxCraftTierByBuildingId = new Map<number, 1 | 2>();

  for (const building of buildings) {
    const center =
      building.coordinates.length > 0
        ? getBuildingCenter(building)
        : { x: 0, y: 0 };
    centerByBuildingId.set(building.id, center);
    if (building.category) {
      specialBuildings.push(building);
      maxCraftTierByBuildingId.set(
        building.id,
        resolveBuildingMaxCraftTier(building),
      );
    }
  }

  return {
    specialBuildings,
    centerByBuildingId,
    maxCraftTierByBuildingId,
  };
}

/**
 * 레이드 시드(activeRaidId) 변경 시 1회 실행:
 * 모든 건물의 봉쇄 시각을 사전 계산하고 오름차순 일정 인덱스와 특수 건물 봉쇄 목록을 구축한다.
 */
export function createRaidLockdownIndex(
  buildings: readonly Building3D[],
  specialBuildings: readonly Building3D[],
  seed: string,
): RaidLockdownIndex {
  const lockdownSchedule: LockdownScheduleEntry[] = [];
  const lockdownMinuteById = new Map<number, number>();

  for (const building of buildings) {
    const lockdownMinute = resolveBuildingLockdownMinute(building, seed);
    lockdownMinuteById.set(building.id, lockdownMinute);
    if (Number.isFinite(lockdownMinute)) {
      lockdownSchedule.push({ id: building.id, lockdownMinute });
    }
  }

  lockdownSchedule.sort((a, b) => a.lockdownMinute - b.lockdownMinute);

  const specialLockdowns: SpecialBuildingLockdownEntry[] = specialBuildings.map(
    (building) => ({
      building,
      lockdownMinute:
        lockdownMinuteById.get(building.id) ??
        resolveBuildingLockdownMinute(building, seed),
    }),
  );

  return {
    seed,
    lockdownSchedule,
    specialLockdowns,
    lockdownMinuteById,
    _cachedCutoff: 0,
    _cachedLockedSet: new Set<number>(),
  };
}

/**
 * 정렬된 lockdownSchedule에서 lockdownMinute <= raidTime인 항목 수(upper bound)를 이진 탐색한다.
 */
function findLockdownCutoff(
  schedule: readonly LockdownScheduleEntry[],
  raidTime: number,
): number {
  if (raidTime <= 0 || schedule.length === 0) {
    return 0;
  }
  let lo = 0;
  let hi = schedule.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (schedule[mid]!.lockdownMinute <= raidTime) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

/**
 * 사전 인덱싱된 봉쇄 일정에서 O(1)으로 단일 건물의 봉쇄 여부를 조회한다.
 */
export function isBuildingLockedDownInIndex(
  index: RaidLockdownIndex,
  buildingId: number,
  raidTime: number,
): boolean {
  if (raidTime <= 0) return false;
  const lockdownMinute = index.lockdownMinuteById.get(buildingId);
  if (lockdownMinute === undefined) return false;
  return raidTime >= lockdownMinute;
}

/**
 * 전체 건물 배열 순회 없이 정렬된 봉쇄 일정과 특수 건물 목록만으로
 * 현재 시각의 봉쇄 집합(lockedSet)과 봉쇄 임박 경고 건물(warningBuildings)을 조회한다.
 */
export function queryRaidLockdownState(
  index: RaidLockdownIndex,
  raidTime: number,
  isCombat: boolean,
): RaidLockdownQueryResult {
  const nextCutoff = findLockdownCutoff(index.lockdownSchedule, raidTime);
  if (nextCutoff > index._cachedCutoff) {
    for (let i = index._cachedCutoff; i < nextCutoff; i++) {
      index._cachedLockedSet.add(index.lockdownSchedule[i]!.id);
    }
    index._cachedCutoff = nextCutoff;
  } else if (nextCutoff < index._cachedCutoff) {
    index._cachedLockedSet.clear();
    for (let i = 0; i < nextCutoff; i++) {
      index._cachedLockedSet.add(index.lockdownSchedule[i]!.id);
    }
    index._cachedCutoff = nextCutoff;
  }

  const warningBuildings: Building3D[] = [];
  if (!isCombat) {
    for (const entry of index.specialLockdowns) {
      const isLocked = raidTime > 0 && raidTime >= entry.lockdownMinute;
      if (isLocked) continue;
      if (entry.lockdownMinute - raidTime <= LOCKDOWN_WARNING_MINUTES) {
        warningBuildings.push(entry.building);
      }
    }
  }

  return {
    lockedSet: index._cachedLockedSet,
    warningBuildings,
  };
}

export interface InactiveNormalBuildingsTrackerOptions {
  nodes: readonly RoadNode2D[];
  buildingsRTree: RBush<RTreeBBoxItem<Building3D>>;
  centerByBuildingId: ReadonlyMap<number, MapPoint>;
  searchRTree?: typeof searchRTreeIndex<Building3D>;
}

export interface InactiveNormalBuildingsTracker {
  /**
   * syncBuildingOverlays용 증분 수집기.
   * 새로 추가된 scannedNodeIds에 대해서만 R-Tree 검색과 거리 판정을 수행하고,
   * scannedNodeIds가 축소·초기화되면 누적 집합을 안전하게 재구성한다.
   */
  collectIncremental: (
    scannedNodeIds: Iterable<number>,
    discoveredSet: ReadonlySet<number>,
  ) => Set<number>;
  /**
   * triggerScanPulseAt 등 보조 호출용 수집기.
   * 메인 증분 누적 상태를 덮어쓰지 않고 노드별 반경 캐시만 공유해 결과를 반환한다.
   */
  collectWithCache: (
    scannedNodeIds: Iterable<number>,
    discoveredSet: ReadonlySet<number>,
  ) => Set<number>;
  /** 레이드 전환·건물 리로드 시 노드 캐시와 누적 집합을 즉시 비운다. */
  reset: () => void;
  /** 테스트·디버깅용: 현재 캐시된 노드 수 반환 */
  getCachedNodeCount: () => number;
}

/**
 * 스캔된 노드 반경 내 탐색 불가 일반 건물 ID를 노드별 캐시 + 증분 누적 집합으로 추적한다.
 */
export function createInactiveNormalBuildingsTracker(
  options: InactiveNormalBuildingsTrackerOptions,
): InactiveNormalBuildingsTracker {
  const {
    nodes,
    buildingsRTree,
    centerByBuildingId,
    searchRTree = searchRTreeIndex<Building3D>,
  } = options;
  const queryMargin = BUILDING_SCAN_RADIUS + 20;

  const nodeNormalBuildingIdsCache = new Map<number, readonly number[]>();
  const trackedScannedNodeIds = new Set<number>();
  const accumulatedNormalBuildingIds = new Set<number>();

  const getNodeNormalBuildingIds = (nodeId: number): readonly number[] => {
    const cached = nodeNormalBuildingIdsCache.get(nodeId);
    if (cached) return cached;

    const node = nodes[nodeId];
    if (!node) {
      const empty: readonly number[] = [];
      nodeNormalBuildingIdsCache.set(nodeId, empty);
      return empty;
    }

    const candidates = searchRTree(buildingsRTree, {
      minX: node.x - queryMargin,
      minY: node.y - queryMargin,
      maxX: node.x + queryMargin,
      maxY: node.y + queryMargin,
    }).results;

    const ids: number[] = [];
    for (const b of candidates) {
      if (b.category) continue;
      const center = centerByBuildingId.get(b.id) ?? getBuildingCenter(b);
      if (
        Math.hypot(center.x - node.x, center.y - node.y) <= BUILDING_SCAN_RADIUS
      ) {
        ids.push(b.id);
      }
    }

    nodeNormalBuildingIdsCache.set(nodeId, ids);
    return ids;
  };

  const reset = () => {
    nodeNormalBuildingIdsCache.clear();
    trackedScannedNodeIds.clear();
    accumulatedNormalBuildingIds.clear();
  };

  const collectIncremental = (
    scannedNodeIds: Iterable<number>,
    discoveredSet: ReadonlySet<number>,
  ): Set<number> => {
    const nextNodeSet =
      scannedNodeIds instanceof Set
        ? (scannedNodeIds as ReadonlySet<number>)
        : new Set(scannedNodeIds);

    if (nextNodeSet.size === 0) {
      trackedScannedNodeIds.clear();
      accumulatedNormalBuildingIds.clear();
      return new Set<number>();
    }

    // 이전 누적 집합이 새 scannedNodeIds의 부분집합인지 검사(초기화·마스킹 축소 감지)
    let needsRebuild = nextNodeSet.size < trackedScannedNodeIds.size;
    if (!needsRebuild) {
      for (const prevNodeId of trackedScannedNodeIds) {
        if (!nextNodeSet.has(prevNodeId)) {
          needsRebuild = true;
          break;
        }
      }
    }

    if (needsRebuild) {
      trackedScannedNodeIds.clear();
      accumulatedNormalBuildingIds.clear();
    }

    for (const nodeId of nextNodeSet) {
      if (trackedScannedNodeIds.has(nodeId)) continue;
      trackedScannedNodeIds.add(nodeId);
      const ids = getNodeNormalBuildingIds(nodeId);
      for (const id of ids) {
        accumulatedNormalBuildingIds.add(id);
      }
    }

    const inactive = new Set<number>(accumulatedNormalBuildingIds);
    for (const discoveredId of discoveredSet) {
      inactive.delete(discoveredId);
    }
    return inactive;
  };

  const collectWithCache = (
    scannedNodeIds: Iterable<number>,
    discoveredSet: ReadonlySet<number>,
  ): Set<number> => {
    const inactive = new Set<number>();
    for (const nodeId of scannedNodeIds) {
      const ids = getNodeNormalBuildingIds(nodeId);
      for (const id of ids) {
        if (!discoveredSet.has(id)) {
          inactive.add(id);
        }
      }
    }
    return inactive;
  };

  return {
    collectIncremental,
    collectWithCache,
    reset,
    getCachedNodeCount: () => nodeNormalBuildingIdsCache.size,
  };
}
