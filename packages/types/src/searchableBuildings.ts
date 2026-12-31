import { getBuildingDistrict, MAP_DISTRICTS } from "./districts";
import { getBuildingCenter, isBuildingLockedDown } from "./lockdown";
import type { MapBuilding, MapPoint } from "./world";

/** 건물 스캔 펄스 반경 (고스트 감지 반경 hearingDistance = 140과 동일) */
export const BUILDING_SCAN_RADIUS = 140;

/** 구역 내 탐색 가능 건물 간 권장 최소 중심 거리 */
export const SEARCHABLE_BUILDING_MIN_SPACING = 45;

/** 진입 지점 초기 스캔 반경 내 보장할 최소 탐색 가능 일반 건물 수 */
export const MIN_ENTRY_SCAN_BUILDINGS = 2;

const ENTRY_FALLBACK_MIN_SPACING = 25;

/**
 * FNV-1a 32비트 해시로 레이드 시드 + 건물 ID에 대해 [0, 1) 범위의 결정적 난수를 생성합니다.
 */
function searchableBuildingHash(buildingId: number, seed: string): number {
  const input = `searchable:${seed}:${buildingId}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0x100000000;
}

interface BuildingCandidate {
  id: number;
  center: MapPoint;
  hash: number;
}

/**
 * 레이드 시작 시 구역별 `maxLoot` 할당량만큼 탐색 가능한 일반 건물 ID 목록을 결정적으로 선정합니다.
 * 조합 설비 건물(`building.category` 존재)은 대상에서 제외합니다.
 * `initialTimeMinutes > 0`이면 시작 시각 기준 이미 봉쇄된 건물도 구역 할당 및 진입점 보장 후보에서 제외합니다.
 */
export function resolveRaidSearchableBuildingIds(
  buildings: readonly MapBuilding[],
  raidId: string,
  entryNodePos?: MapPoint,
  initialTimeMinutes = 0,
): number[] {
  const buckets = new Map<string, BuildingCandidate[]>();
  const allCandidates: BuildingCandidate[] = [];

  for (const b of buildings) {
    if (b.category) continue;
    if (
      initialTimeMinutes > 0 &&
      isBuildingLockedDown(b, initialTimeMinutes, raidId)
    ) {
      continue;
    }
    const candidate: BuildingCandidate = {
      id: b.id,
      center: getBuildingCenter(b),
      hash: searchableBuildingHash(b.id, raidId),
    };
    allCandidates.push(candidate);
    const districtId = getBuildingDistrict(b).id;
    let list = buckets.get(districtId);
    if (!list) {
      list = [];
      buckets.set(districtId, list);
    }
    list.push(candidate);
  }

  const chosen: BuildingCandidate[] = [];
  const chosenIds = new Set<number>();

  for (const district of MAP_DISTRICTS) {
    const quota = Math.max(0, district.maxLoot);
    if (quota === 0) continue;
    const pool = buckets.get(district.id);
    if (!pool || pool.length === 0) continue;

    pool.sort((a, b) => a.hash - b.hash || a.id - b.id);

    let districtPicked = 0;
    // 1패스: 전역 선택 건물과 최소 이격 거리를 유지하는 건물 우선 선택
    for (const candidate of pool) {
      if (districtPicked >= quota) break;
      const farEnough = chosen.every(
        (c) =>
          Math.hypot(
            c.center.x - candidate.center.x,
            c.center.y - candidate.center.y,
          ) >= SEARCHABLE_BUILDING_MIN_SPACING,
      );
      if (farEnough) {
        chosen.push(candidate);
        chosenIds.add(candidate.id);
        districtPicked += 1;
      }
    }

    // 2패스: 할당량 미달 시 남은 후보 중 해시 순으로 부족분 보충
    if (districtPicked < quota) {
      for (const candidate of pool) {
        if (districtPicked >= quota) break;
        if (chosenIds.has(candidate.id)) continue;
        chosen.push(candidate);
        chosenIds.add(candidate.id);
        districtPicked += 1;
      }
    }
  }

  // 진입 지점 초기 스캔 반경 내 최소 탐색 가능 건물 수 보장
  if (entryNodePos) {
    let nearCount = 0;
    for (const c of chosen) {
      if (
        Math.hypot(c.center.x - entryNodePos.x, c.center.y - entryNodePos.y) <=
        BUILDING_SCAN_RADIUS
      ) {
        nearCount += 1;
      }
    }

    if (nearCount < MIN_ENTRY_SCAN_BUILDINGS) {
      const entryPool = allCandidates
        .filter(
          (c) =>
            !chosenIds.has(c.id) &&
            Math.hypot(
              c.center.x - entryNodePos.x,
              c.center.y - entryNodePos.y,
            ) <= BUILDING_SCAN_RADIUS,
        )
        .sort((a, b) => a.hash - b.hash || a.id - b.id);

      // 1패스: 기존 선택 건물과 최소 거리 25 이상 우선
      for (const candidate of entryPool) {
        if (nearCount >= MIN_ENTRY_SCAN_BUILDINGS) break;
        const farEnough = chosen.every(
          (c) =>
            Math.hypot(
              c.center.x - candidate.center.x,
              c.center.y - candidate.center.y,
            ) >= ENTRY_FALLBACK_MIN_SPACING,
        );
        if (farEnough) {
          chosen.push(candidate);
          chosenIds.add(candidate.id);
          nearCount += 1;
        }
      }

      // 2패스: 여전히 부족하면 거리 무관 보충
      if (nearCount < MIN_ENTRY_SCAN_BUILDINGS) {
        for (const candidate of entryPool) {
          if (nearCount >= MIN_ENTRY_SCAN_BUILDINGS) break;
          if (chosenIds.has(candidate.id)) continue;
          chosen.push(candidate);
          chosenIds.add(candidate.id);
          nearCount += 1;
        }
      }
    }
  }

  return chosen.map((c) => c.id).sort((a, b) => a - b);
}

/**
 * 기준 좌표 반경 `radius` 이내의 탐색 가능 건물 ID들을 거리 오름차순(동률 시 ID 오름차순)으로 반환합니다.
 */
export function findSearchableBuildingsInRadius(
  buildingsById: ReadonlyMap<number, MapBuilding>,
  searchableIds: readonly number[],
  centerPos: MapPoint,
  radius = BUILDING_SCAN_RADIUS,
): number[] {
  const hits: { id: number; dist: number }[] = [];
  for (const id of searchableIds) {
    const building = buildingsById.get(id);
    if (!building) continue;
    const center = getBuildingCenter(building);
    const dist = Math.hypot(center.x - centerPos.x, center.y - centerPos.y);
    if (dist <= radius) {
      hits.push({ id, dist });
    }
  }
  hits.sort((a, b) => a.dist - b.dist || a.id - b.id);
  return hits.map((h) => h.id);
}

/**
 * 건물이 플레이어가 진입 가능한지 판정합니다.
 * - 조합 설비 건물(`category` 존재): 항상 진입 가능
 * - 일반 건물: 스캔으로 발견된 목록(`discoveredBuildingIds`)에 포함된 경우에만 진입 가능
 */
export function isBuildingEnterable(
  building: Pick<MapBuilding, "id" | "category">,
  discoveredBuildingIds?: readonly number[],
): boolean {
  if (building.category) return true;
  return (
    discoveredBuildingIds !== undefined &&
    discoveredBuildingIds.includes(building.id)
  );
}
