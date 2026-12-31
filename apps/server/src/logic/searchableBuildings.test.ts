import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BUILDING_SCAN_RADIUS,
  calculateEntryDelayMinutes,
  findSearchableBuildingsInRadius,
  getBuildingCenter,
  getBuildingDistrict,
  isBuildingEnterable,
  isBuildingLockedDown,
  MAP_DISTRICTS,
  type MapBuilding,
  MIN_ENTRY_SCAN_BUILDINGS,
  resolveRaidSearchableBuildingIds,
  SEARCHABLE_BUILDING_MIN_SPACING,
} from "@webgame/types";
import mapData from "../../../../packages/types/src/assets/map_graph.json";

import { gameRules } from "./rules";

const mapBuildings = mapData.buildings as MapBuilding[];
const buildingsById = new Map<number, MapBuilding>(
  mapBuildings.map((b) => [b.id, b]),
);

describe("레이드별 탐색 가능 건물 사전 배치 및 반경 스캔", () => {
  it("동일 raidId에는 결정적으로 같은 목록을 반환하고 다른 raidId에는 다른 목록을 반환한다", () => {
    const entryNode = mapData.nodes[0];
    const first = resolveRaidSearchableBuildingIds(
      mapBuildings,
      "raid-a",
      entryNode,
    );
    const repeat = resolveRaidSearchableBuildingIds(
      mapBuildings,
      "raid-a",
      entryNode,
    );
    const second = resolveRaidSearchableBuildingIds(
      mapBuildings,
      "raid-b",
      entryNode,
    );

    assert.deepEqual(first, repeat);
    assert.notDeepEqual(first, second);
    assert.ok(first.length > 0);
  });

  it("조합 설비 건물은 탐색 가능 목록에서 제외되고 항상 진입 가능하다", () => {
    const ids = resolveRaidSearchableBuildingIds(
      mapBuildings,
      "raid-craft-check",
      mapData.nodes[0],
    );
    for (const id of ids) {
      const building = buildingsById.get(id);
      assert.ok(building, `building ${id} should exist`);
      assert.equal(building.category, undefined);
    }

    const craftBuilding = mapBuildings.find((b) => Boolean(b.category));
    assert.ok(craftBuilding);
    assert.equal(isBuildingEnterable(craftBuilding, []), true);
    assert.equal(isBuildingEnterable(craftBuilding, undefined), true);

    const normalBuilding = mapBuildings.find((b) => !b.category);
    assert.ok(normalBuilding);
    assert.equal(isBuildingEnterable(normalBuilding, []), false);
    assert.equal(
      isBuildingEnterable(normalBuilding, [normalBuilding.id]),
      true,
    );
  });

  it("구역별 maxLoot 할당량을 충족하고 대부분 최소 이격 거리를 유지한다", () => {
    const ids = resolveRaidSearchableBuildingIds(
      mapBuildings,
      "raid-quota-check",
    );
    const countByDistrict = new Map<string, number>();
    for (const id of ids) {
      const b = buildingsById.get(id)!;
      const distId = getBuildingDistrict(b).id;
      countByDistrict.set(distId, (countByDistrict.get(distId) ?? 0) + 1);
    }
    for (const district of MAP_DISTRICTS) {
      assert.equal(
        countByDistrict.get(district.id) ?? 0,
        district.maxLoot,
        `${district.id} should match quota ${district.maxLoot}`,
      );
    }

    // 동일 구역 내 건물 간 최소 이격 거리 확인 (2패스 폴백 없이 대부분 충족)
    let tooClosePairs = 0;
    for (let i = 0; i < ids.length; i++) {
      const a = getBuildingCenter(buildingsById.get(ids[i]!)!);
      for (let j = i + 1; j < ids.length; j++) {
        const b = getBuildingCenter(buildingsById.get(ids[j]!)!);
        if (
          Math.hypot(a.x - b.x, a.y - b.y) < SEARCHABLE_BUILDING_MIN_SPACING
        ) {
          tooClosePairs += 1;
        }
      }
    }
    assert.equal(tooClosePairs, 0);
  });

  it("모든 진입 지점에서 초기 스캔 반경 내 최소 탐색 가능 건물 수를 보장한다", () => {
    for (const entryNodeId of gameRules.entryNodeIds) {
      const entryNode = mapData.nodes[entryNodeId];
      assert.ok(entryNode);
      const ids = resolveRaidSearchableBuildingIds(
        mapBuildings,
        `entry-${entryNodeId}`,
        entryNode,
      );
      const scanned = findSearchableBuildingsInRadius(
        buildingsById,
        ids,
        entryNode,
        BUILDING_SCAN_RADIUS,
      );
      assert.ok(
        scanned.length >= MIN_ENTRY_SCAN_BUILDINGS,
        `entry node ${entryNodeId} should have at least ${MIN_ENTRY_SCAN_BUILDINGS} searchable buildings within ${BUILDING_SCAN_RADIUS}, got ${scanned.length}`,
      );
    }
  });

  it("findSearchableBuildingsInRadius는 반경 내 건물을 거리 오름차순으로 반환한다", () => {
    const center = mapData.nodes[0]!;
    const ids = resolveRaidSearchableBuildingIds(
      mapBuildings,
      "raid-radius",
      center,
    );
    const hits = findSearchableBuildingsInRadius(
      buildingsById,
      ids,
      center,
      BUILDING_SCAN_RADIUS,
    );
    let prevDist = -1;
    for (const id of hits) {
      const c = getBuildingCenter(buildingsById.get(id)!);
      const d = Math.hypot(c.x - center.x, c.y - center.y);
      assert.ok(d <= BUILDING_SCAN_RADIUS);
      assert.ok(d >= prevDist);
      prevDist = d;
    }
  });

  it("initialTimeMinutes가 주어지면 시작 시점 봉쇄 건물을 제외하고 고등급 로드아웃 출격에서도 열린 초기 스캔 건물을 보장한다", () => {
    const craftBuildings = mapBuildings.filter((b) => Boolean(b.category));
    const loadoutValues = [2930, 3690];

    for (const loadoutValue of loadoutValues) {
      const initialTime = calculateEntryDelayMinutes(loadoutValue);
      assert.equal(initialTime, 210);

      let totalSearchable = 0;
      let lockedSearchable = 0;
      let totalCraftChecks = 0;
      let lockedCraftChecks = 0;
      let zeroOpenScanRuns = 0;
      let underMinOpenScanRuns = 0;

      for (const entryNodeId of gameRules.entryNodeIds) {
        const entryNode = mapData.nodes[entryNodeId];
        assert.ok(entryNode);

        for (let seedIndex = 0; seedIndex < 20; seedIndex++) {
          const raidId = `t2-${loadoutValue}-entry-${entryNodeId}-seed-${seedIndex}`;
          const searchableIds = resolveRaidSearchableBuildingIds(
            mapBuildings,
            raidId,
            entryNode,
            initialTime,
          );
          totalSearchable += searchableIds.length;
          for (const id of searchableIds) {
            const building = buildingsById.get(id);
            assert.ok(building);
            if (isBuildingLockedDown(building, initialTime, raidId)) {
              lockedSearchable += 1;
            }
          }

          for (const craft of craftBuildings) {
            totalCraftChecks += 1;
            if (isBuildingLockedDown(craft, initialTime, raidId)) {
              lockedCraftChecks += 1;
            }
          }

          const scanned = findSearchableBuildingsInRadius(
            buildingsById,
            searchableIds,
            entryNode,
            BUILDING_SCAN_RADIUS,
          );
          const openScanned = scanned.filter((id) => {
            const building = buildingsById.get(id);
            return (
              building !== undefined &&
              !isBuildingLockedDown(building, initialTime, raidId)
            );
          });
          if (openScanned.length === 0) zeroOpenScanRuns += 1;
          if (openScanned.length < MIN_ENTRY_SCAN_BUILDINGS) {
            underMinOpenScanRuns += 1;
          }
        }
      }

      assert.ok(totalSearchable > 0);
      assert.ok(totalCraftChecks > 0);
      assert.equal(lockedSearchable, 0);
      assert.equal(lockedCraftChecks, 0);
      assert.equal(zeroOpenScanRuns, 0);
      assert.equal(underMinOpenScanRuns, 0);
    }

    // 기본값 initialTimeMinutes = 0은 기존 레거시 호출과 동일한 결과를 반환한다.
    const entryNode = mapData.nodes[gameRules.entryNodeIds[0]!]!;
    assert.deepEqual(
      resolveRaidSearchableBuildingIds(mapBuildings, "legacy-raid", entryNode),
      resolveRaidSearchableBuildingIds(
        mapBuildings,
        "legacy-raid",
        entryNode,
        0,
      ),
    );
  });
});
