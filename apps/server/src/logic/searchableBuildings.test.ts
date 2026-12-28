import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BUILDING_SCAN_RADIUS,
  findSearchableBuildingsInRadius,
  getBuildingCenter,
  getBuildingDistrict,
  isBuildingEnterable,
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
});
