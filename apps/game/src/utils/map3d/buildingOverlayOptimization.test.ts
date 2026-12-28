import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  BUILDING_SCAN_RADIUS,
  type BuildingCategory,
  CRAFTING_RECIPES,
  getBuildingCenter,
  isBuildingLockedDown,
  LOCKDOWN_WARNING_MINUTES,
  MAP_DISTRICTS,
  resolveBuildingLockdownMinute,
  resolveBuildingMaxCraftTier,
} from "@webgame/types";
import { ShapeUtils } from "three";

import { filterEligibleCraftBuildings } from "../pinnedRecipe.ts";
import { createRTreeIndex, searchRTreeIndex } from "../rtreeCulling.ts";
import {
  createBuildingStaticIndex,
  createInactiveNormalBuildingsTracker,
  createRaidLockdownIndex,
  isBuildingLockedDownInIndex,
  queryRaidLockdownState,
} from "./buildingOverlayIndex.ts";
import {
  buildDistrictsGroup,
  buildHoverBuildingOverlay,
  type Building3D,
  buildLockdownWarningOverlay,
  type RoadNode2D,
} from "./geometryBuilders.ts";
import { createCraftFacilityMarkers3D } from "./tacticalOverlays.ts";

function makeBuilding(
  id: number,
  x: number,
  y: number,
  category?: BuildingCategory,
): Building3D {
  const coords = [
    { x, y },
    { x: x + 10, y },
    { x: x + 10, y: y + 10 },
    { x, y: y + 10 },
  ];
  return {
    id,
    coordinates: coords,
    height: category ? 24 : 14,
    roadNodeId: 0,
    category,
    flatPoints: coords.flatMap((p) => [p.x, p.y]),
    extrudedHeight: category ? 24 * 0.38 : 14 * 0.28,
    isSpecial: Boolean(category),
  };
}

function withMockCanvasDocument<T>(fn: () => T): T {
  const prevDocument = globalThis.document;
  const mockCtx = {
    clearRect: () => undefined,
    fillRect: () => undefined,
    strokeRect: () => undefined,
    fillText: () => undefined,
    strokeText: () => undefined,
    beginPath: () => undefined,
    moveTo: () => undefined,
    lineTo: () => undefined,
    stroke: () => undefined,
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "alphabetic",
  };
  const mockDocument = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => mockCtx,
    }),
  };
  Object.defineProperty(globalThis, "document", {
    value: mockDocument,
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    Object.defineProperty(globalThis, "document", {
      value: prevDocument,
      configurable: true,
      writable: true,
    });
  }
}

describe("buildingOverlayIndex: 사전 인덱싱 및 봉쇄 일정 조회", () => {
  const categories: BuildingCategory[] = [
    "weapon",
    "armor",
    "medical",
    "electronics",
  ];
  const sampleBuildings: Building3D[] = [];
  for (let i = 0; i < 200; i++) {
    // 중앙 안전 구역(~782, 303)부터 외곽까지 고르게 분포
    const angle = (i / 200) * Math.PI * 2;
    const radius = (i % 10) * 100;
    const x = 782 + Math.cos(angle) * radius;
    const y = 303 + Math.sin(angle) * radius;
    const category = i % 10 === 0 ? categories[(i / 10) % 4] : undefined;
    sampleBuildings.push(makeBuilding(i + 1, x, y, category));
  }

  it("createBuildingStaticIndex와 queryRaidLockdownState가 전체 선형 스캔과 완전히 동일한 결과를 반환한다", () => {
    const staticIndex = createBuildingStaticIndex(sampleBuildings);
    assert.equal(staticIndex.specialBuildings.length, 20);
    assert.equal(staticIndex.centerByBuildingId.size, sampleBuildings.length);
    assert.equal(staticIndex.maxCraftTierByBuildingId.size, 20);

    for (const seed of ["", "raid-alpha", "raid-beta"]) {
      const lockdownIndex = createRaidLockdownIndex(
        sampleBuildings,
        staticIndex.specialBuildings,
        seed,
      );

      // 시간 전진 및 역행 점프 모두 검증
      const testTimes = [0, 1, 60, 120, 180, 240, 320, 480, 600, 150, 0];
      for (const raidTime of testTimes) {
        for (const isCombat of [false, true]) {
          const expectedLocked = new Set<number>();
          const expectedWarnings: number[] = [];

          for (const b of sampleBuildings) {
            if (isBuildingLockedDown(b, raidTime, seed)) {
              expectedLocked.add(b.id);
              continue;
            }
            if (
              !isCombat &&
              Boolean(b.category) &&
              resolveBuildingLockdownMinute(b, seed) - raidTime <=
                LOCKDOWN_WARNING_MINUTES
            ) {
              expectedWarnings.push(b.id);
            }
          }

          const actual = queryRaidLockdownState(
            lockdownIndex,
            raidTime,
            isCombat,
          );
          assert.deepEqual(
            Array.from(actual.lockedSet).sort((a, b) => a - b),
            Array.from(expectedLocked).sort((a, b) => a - b),
          );
          assert.deepEqual(
            actual.warningBuildings.map((b) => b.id).sort((a, b) => a - b),
            expectedWarnings.sort((a, b) => a - b),
          );
        }
      }
    }
  });

  it("특수 건물 부분집합 기반 filterEligibleCraftBuildings가 전체 건물 스캔과 동일한 결과를 반환한다", () => {
    const staticIndex = createBuildingStaticIndex(sampleBuildings);
    const seed = "raid-craft-test";
    const lockdownIndex = createRaidLockdownIndex(
      sampleBuildings,
      staticIndex.specialBuildings,
      seed,
    );
    const recipe = CRAFTING_RECIPES[0];
    assert.ok(recipe, "fixture recipe should exist");

    const usedIds = [1, 41];
    for (const raidTime of [0, 180, 360, 520]) {
      const expected = filterEligibleCraftBuildings(
        sampleBuildings,
        recipe,
        usedIds,
        (b) => isBuildingLockedDown(b, raidTime, seed),
        (b) => resolveBuildingMaxCraftTier(b),
      );
      const actual = filterEligibleCraftBuildings(
        staticIndex.specialBuildings,
        recipe,
        usedIds,
        (b) => isBuildingLockedDownInIndex(lockdownIndex, b.id, raidTime),
        (b) =>
          staticIndex.maxCraftTierByBuildingId.get(b.id) ??
          resolveBuildingMaxCraftTier(b),
      );
      assert.deepEqual(
        actual.map((b) => b.id),
        expected.map((b) => b.id),
      );
    }
  });
});

describe("InactiveNormalBuildingsTracker: 증분 스캔 비활성 건물 추적", () => {
  const nodes: RoadNode2D[] = Array.from({ length: 12 }, (_, idx) => ({
    x: idx * 120,
    y: (idx % 3) * 80,
  }));
  const buildings: Building3D[] = [];
  for (let i = 0; i < 60; i++) {
    const x = (i % 12) * 120 + (i % 2 === 0 ? 15 : -15);
    const y = (i % 3) * 80 + 10;
    buildings.push(
      makeBuilding(i + 1, x, y, i % 15 === 0 ? "weapon" : undefined),
    );
  }
  const staticIndex = createBuildingStaticIndex(buildings);
  const { tree: buildingsRTree } = createRTreeIndex(buildings, (b) => ({
    minX: b.coordinates[0]!.x,
    minY: b.coordinates[0]!.y,
    maxX: b.coordinates[2]!.x,
    maxY: b.coordinates[2]!.y,
  }));

  function naiveCollect(
    scannedNodeIds: Iterable<number>,
    discoveredSet: ReadonlySet<number>,
  ): Set<number> {
    const inactive = new Set<number>();
    const queryMargin = BUILDING_SCAN_RADIUS + 20;
    for (const nodeId of scannedNodeIds) {
      const node = nodes[nodeId];
      if (!node) continue;
      const candidates = searchRTreeIndex(buildingsRTree, {
        minX: node.x - queryMargin,
        minY: node.y - queryMargin,
        maxX: node.x + queryMargin,
        maxY: node.y + queryMargin,
      }).results;
      for (const b of candidates) {
        if (b.category || discoveredSet.has(b.id) || inactive.has(b.id))
          continue;
        const center = getBuildingCenter(b);
        if (
          Math.hypot(center.x - node.x, center.y - node.y) <=
          BUILDING_SCAN_RADIUS
        ) {
          inactive.add(b.id);
        }
      }
    }
    return inactive;
  }

  it("새로 추가된 scannedNodeIds에 대해서만 R-Tree 검색을 수행하고 결과를 일치시킨다", () => {
    let rTreeCalls = 0;
    const tracker = createInactiveNormalBuildingsTracker({
      nodes,
      buildingsRTree,
      centerByBuildingId: staticIndex.centerByBuildingId,
      searchRTree: (tree, bounds) => {
        rTreeCalls += 1;
        return searchRTreeIndex(tree, bounds);
      },
    });

    const discovered = new Set<number>([2, 10]);

    // 1) 초기 3개 노드 스캔 -> 3회 검색
    const step1 = tracker.collectIncremental([0, 1, 2], discovered);
    assert.equal(rTreeCalls, 3);
    assert.deepEqual(step1, naiveCollect([0, 1, 2], discovered));

    // 2) 동일 노드 집합 + discoveredSet 변경 -> 0회 추가 검색
    const discovered2 = new Set<number>([2, 10, 14]);
    const step2 = tracker.collectIncremental([0, 1, 2], discovered2);
    assert.equal(rTreeCalls, 3);
    assert.deepEqual(step2, naiveCollect([0, 1, 2], discovered2));

    // 3) 새 노드 1개 추가 -> 1회만 추가 검색
    const step3 = tracker.collectIncremental([0, 1, 2, 3], discovered2);
    assert.equal(rTreeCalls, 4);
    assert.deepEqual(step3, naiveCollect([0, 1, 2, 3], discovered2));

    // 4) 반환된 Set을 외부에서 변이해도 내부 누적 집합은 오염되지 않는다
    step3.add(99999);
    const step3Again = tracker.collectIncremental([0, 1, 2, 3], discovered2);
    assert.equal(step3Again.has(99999), false);
    assert.equal(rTreeCalls, 4);

    // 5) scannedNodeIds 초기화 시 즉시 빈 집합 반환
    const cleared = tracker.collectIncremental([], discovered2);
    assert.equal(cleared.size, 0);

    // 6) reset() 호출 시 노드 캐시까지 완전히 비워진다
    tracker.reset();
    assert.equal(tracker.getCachedNodeCount(), 0);
    const afterReset = tracker.collectIncremental([0], discovered2);
    assert.equal(rTreeCalls, 5);
    assert.deepEqual(afterReset, naiveCollect([0], discovered2));
  });
});

describe("Overlay 시그니처 가드 및 삼각분할 캐시", () => {
  it("craftFacilityMarkers.setFacilities는 동일 시설 목록 반복 호출 시 3D 자식 객체를 재생성하지 않는다", () => {
    withMockCanvasDocument(() => {
      const markers = createCraftFacilityMarkers3D();
      const facilities = [
        { x: 100, z: 200, height: 12, label: "무기 T2" },
        { x: 300, z: 400, height: 18, label: "무기 T1" },
      ];

      markers.setFacilities(facilities);
      assert.equal(markers.group.children.length, 2);
      const firstChildren = [...markers.group.children];

      // 값만 동일한 새 배열/객체로 반복 호출 -> 자식 객체 참조가 유지되어야 함
      markers.setFacilities(facilities.map((f) => ({ ...f })));
      assert.equal(markers.group.children.length, 2);
      assert.strictEqual(markers.group.children[0], firstChildren[0]);
      assert.strictEqual(markers.group.children[1], firstChildren[1]);

      // 시설 목록이 변경되면 정상적으로 갱신
      markers.setFacilities([facilities[0]!]);
      assert.equal(markers.group.children.length, 1);
      assert.notStrictEqual(markers.group.children[0], firstChildren[0]);

      markers.dispose();
    });
  });

  it("lockdownWarning.updateBuildings는 동일 경고 건물 ID 시그니처에서 삼각분할과 BufferAttribute 교체를 건너뛴다", () => {
    const overlay = buildLockdownWarningOverlay();
    const b1 = makeBuilding(10, 100, 100, "weapon");
    const b2 = makeBuilding(20, 200, 200, "armor");

    let triangulateCalls = 0;
    const origTriangulate = ShapeUtils.triangulateShape;
    ShapeUtils.triangulateShape = (...args) => {
      triangulateCalls += 1;
      return origTriangulate.apply(ShapeUtils, args);
    };

    let setAttrCalls = 0;
    const origSetAttr = overlay.mesh.geometry.setAttribute.bind(
      overlay.mesh.geometry,
    );
    overlay.mesh.geometry.setAttribute = (...args) => {
      setAttrCalls += 1;
      return origSetAttr(...args);
    };

    try {
      // 첫 호출: 2개 건물 삼각분할 + 1회 BufferAttribute 교체
      assert.equal(overlay.updateBuildings([b1, b2]), true);
      assert.equal(triangulateCalls, 2);
      assert.equal(setAttrCalls, 1);

      // 동일 ID 집합(순서 무관) 반복 호출: 삼각분할 0회, BufferAttribute 교체 0회
      assert.equal(overlay.updateBuildings([b2, b1]), true);
      assert.equal(triangulateCalls, 2);
      assert.equal(setAttrCalls, 1);

      // 빈 목록으로 숨김 후 다시 동일 목록으로 복귀 시 정상 갱신
      assert.equal(overlay.updateBuildings([]), false);
      assert.equal(overlay.mesh.visible, false);
      assert.equal(overlay.updateBuildings([b1]), true);
      assert.equal(triangulateCalls, 3);
      assert.equal(setAttrCalls, 2);
    } finally {
      ShapeUtils.triangulateShape = origTriangulate;
      overlay.dispose();
    }
  });

  it("HoverBuildingOverlay.setBuilding은 반복 호버 시 삼각분할을 재실행하지 않고 128개 LRU 상한을 유지한다", () => {
    const hover = buildHoverBuildingOverlay();
    let triangulateCalls = 0;
    const origTriangulate = ShapeUtils.triangulateShape;
    ShapeUtils.triangulateShape = (...args) => {
      triangulateCalls += 1;
      return origTriangulate.apply(ShapeUtils, args);
    };

    try {
      const buildings = Array.from({ length: 130 }, (_, i) =>
        makeBuilding(i + 1, i * 20, i * 10),
      );

      // A -> B -> A 반복 호버: A는 1회만 삼각분할
      hover.setBuilding(buildings[0]!, false);
      hover.setBuilding(buildings[1]!, false);
      hover.setBuilding(buildings[0]!, false);
      assert.equal(triangulateCalls, 2);

      // 동일 건물에서 isLocked만 변경: 삼각분할 0회
      hover.setBuilding(buildings[0]!, true);
      assert.equal(triangulateCalls, 2);

      // 128개 캐시 상한 초과(총 130개 건물 호버):
      // buildings[1]이 가장 오래된 엔트리(buildings[0]은 방금 갱신됨)이므로 buildings[1]이 먼저 축출됨
      for (let i = 2; i < 130; i++) {
        hover.setBuilding(buildings[i]!, false);
      }
      assert.equal(triangulateCalls, 130);

      // 최신 128개 안에 남아 있는 buildings[129] 및 buildings[50] 재호버 -> 0회 추가 삼각분할
      hover.setBuilding(buildings[50]!, false);
      assert.equal(triangulateCalls, 130);

      // LRU에서 축출된 buildings[1] 재호버 -> 1회 재계산
      hover.setBuilding(buildings[1]!, false);
      assert.equal(triangulateCalls, 131);
    } finally {
      ShapeUtils.triangulateShape = origTriangulate;
      hover.dispose();
    }
  });

  it("DistrictsResources.updateHighlight는 동일 상태 재호출을 건너뛰고 구역 삼각분할을 1회만 수행한다", () => {
    withMockCanvasDocument(() => {
      const districts = buildDistrictsGroup();
      const firstDistrictId = MAP_DISTRICTS[0]!.id;
      const secondDistrictId = MAP_DISTRICTS[1]!.id;

      let triangulateCalls = 0;
      const origTriangulate = ShapeUtils.triangulateShape;
      ShapeUtils.triangulateShape = (...args) => {
        triangulateCalls += 1;
        return origTriangulate.apply(ShapeUtils, args);
      };

      try {
        // 최초 하이라이트: 2개 구역 삼각분할
        districts.updateHighlight([firstDistrictId, secondDistrictId], true);
        assert.equal(triangulateCalls, 2);

        // 동일 조합(순서·중복 무관) 재호출: 조기 반환
        districts.updateHighlight(
          [secondDistrictId, firstDistrictId, secondDistrictId],
          true,
        );
        assert.equal(triangulateCalls, 2);

        // 해제 후 동일 구역 다시 하이라이트: 캐시 적중으로 삼각분할 0회 추가
        districts.updateHighlight([], true);
        districts.updateHighlight([firstDistrictId, secondDistrictId], true);
        assert.equal(triangulateCalls, 2);
      } finally {
        ShapeUtils.triangulateShape = origTriangulate;
        districts.dispose();
      }
    });
  });
});

describe("MapGraphCanvas 건물 오버레이 최적화 회귀 가드", () => {
  it("syncBuildingOverlays와 제작 시설 마커 효과가 전체 buildings 선형 스캔 없이 사전 인덱스와 증분 추적기를 사용한다", () => {
    const source = readFileSync(
      new URL("../../components/field/MapGraphCanvas.tsx", import.meta.url),
      "utf8",
    );

    assert.match(source, /createBuildingStaticIndex/);
    assert.match(source, /createRaidLockdownIndex/);
    assert.match(source, /createInactiveNormalBuildingsTracker/);
    assert.match(source, /queryRaidLockdownState/);

    // syncBuildingOverlays 내부에 전체 buildings 선형 스캔이 없어야 한다
    const syncStart = source.indexOf("const syncBuildingOverlays =");
    const syncEnd = source.indexOf(
      "syncBuildingOverlaysRef.current =",
      syncStart,
    );
    assert.ok(syncStart !== -1 && syncEnd > syncStart);
    const syncBody = source.slice(syncStart, syncEnd);
    assert.doesNotMatch(
      syncBody,
      /for\s*\(\s*const\s+\w+\s+of\s+buildings\s*\)/,
    );

    // filterEligibleCraftBuildings에 전체 buildings 대신 specialBuildings를 전달해야 한다
    assert.match(
      source,
      /filterEligibleCraftBuildings\(\s*specialBuildings\s*,/,
    );
    assert.doesNotMatch(
      source,
      /filterEligibleCraftBuildings\(\s*buildings\s*,/,
    );
  });
});
