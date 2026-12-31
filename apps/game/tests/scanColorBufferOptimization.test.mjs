import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Color, DynamicDrawUsage } from "three";
import { createTestViteServer } from "./helpers/createTestViteServer.mjs";

function makeSquareBuilding(
  id,
  x,
  z,
  { size = 16, height = 24, isSpecial = false } = {},
) {
  const half = size / 2;
  const coordinates = [
    { x: x - half, y: z - half },
    { x: x + half, y: z - half },
    { x: x + half, y: z + half },
    { x: x - half, y: z + half },
  ];
  return {
    id,
    coordinates,
    extrudedHeight: height * (isSpecial ? 0.38 : 0.28),
    isSpecial,
  };
}

let viteServer;
let bufferBuildersMod;
let geometryBuildersMod;

before(async () => {
  viteServer = await createTestViteServer();
  bufferBuildersMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/geometryBufferBuilders.ts",
  );
  geometryBuildersMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/geometryBuilders.ts",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("computeBuildingsGeometryBuffers spatial Morton ordering", () => {
  it("orders buildings by 2D Morton Z-order while preserving total vertices, normals, and initial colors", () => {
    const { computeBuildingsGeometryBuffers } = bufferBuildersMod;

    // Intentionally scrambled across 4 quadrants so Morton Z-order must reorder them:
    // Q00 (0, 0) -> Q10 (100, 0) -> Q01 (0, 100) -> Q11 (100, 100)
    const buildings = [
      makeSquareBuilding(40, 100, 100, { height: 28, isSpecial: true }),
      makeSquareBuilding(20, 100, 0, { height: 18, isSpecial: false }),
      makeSquareBuilding(30, 0, 100, { height: 22, isSpecial: false }),
      makeSquareBuilding(10, 0, 0, { height: 30, isSpecial: false }),
      // Degenerate polygon (< 3 points) should be skipped cleanly
      {
        id: 999,
        coordinates: [
          { x: 50, y: 50 },
          { x: 60, y: 50 },
        ],
        extrudedHeight: 10,
        isSpecial: false,
      },
    ];
    const inputIdsBefore = buildings.map((b) => b.id);

    const buffers = computeBuildingsGeometryBuffers(buildings);

    // Input array must not be mutated
    assert.deepEqual(
      buildings.map((b) => b.id),
      inputIdsBefore,
    );

    // Expected 2D Morton Z-order: (0,0)=10, (100,0)=20, (0,100)=30, (100,100)=40
    assert.deepEqual(Array.from(buffers.buildingIds), [10, 20, 30, 40]);

    // Compare each building's slice against a single-building reference computation
    let expectedTotalVertices = 0;
    for (let i = 0; i < buffers.buildingIds.length; i++) {
      const id = buffers.buildingIds[i];
      const orig = buildings.find((b) => b.id === id);
      const ref = computeBuildingsGeometryBuffers([orig]);

      const start = buffers.vertexStarts[i];
      const count = buffers.vertexCounts[i];
      assert.equal(start, expectedTotalVertices);
      assert.equal(count, ref.vertexCounts[0]);
      assert.equal(buffers.isSpecialFlags[i], orig.isSpecial ? 1 : 0);
      assert.ok(
        Math.abs(buffers.extrudedHeights[i] - orig.extrudedHeight) < 1e-6,
      );

      assert.deepEqual(
        buffers.positions.subarray(start * 3, (start + count) * 3),
        ref.positions,
      );
      assert.deepEqual(
        buffers.normals.subarray(start * 3, (start + count) * 3),
        ref.normals,
      );
      assert.deepEqual(
        buffers.colors.subarray(start * 3, (start + count) * 3),
        ref.colors,
      );
      assert.deepEqual(
        buffers.roofFlags.subarray(start, start + count),
        ref.roofFlags,
      );
      assert.deepEqual(
        buffers.topWallFlags.subarray(start, start + count),
        ref.topWallFlags,
      );

      expectedTotalVertices += count;
    }

    assert.equal(buffers.positions.length, expectedTotalVertices * 3);
    assert.equal(buffers.normals.length, expectedTotalVertices * 3);
    assert.equal(buffers.colors.length, expectedTotalVertices * 3);
  });

  it("handles empty and single-building inputs without NaN or errors", () => {
    const { computeBuildingsGeometryBuffers } = bufferBuildersMod;

    const empty = computeBuildingsGeometryBuffers([]);
    assert.equal(empty.buildingIds.length, 0);
    assert.equal(empty.positions.length, 0);

    const single = computeBuildingsGeometryBuffers([
      makeSquareBuilding(7, 42, 84),
    ]);
    assert.deepEqual(Array.from(single.buildingIds), [7]);
    assert.ok(single.positions.length > 0);
  });
});

describe("assembleBuildingsResources DynamicDrawUsage, RGB precomputation & merged updateRanges", () => {
  it("sets DynamicDrawUsage on colorAttr", () => {
    const { computeBuildingsGeometryBuffers } = bufferBuildersMod;
    const { assembleBuildingsResources } = geometryBuildersMod;

    const buildings = [
      makeSquareBuilding(1, 0, 0),
      makeSquareBuilding(2, 30, 0),
    ];
    const buffers = computeBuildingsGeometryBuffers(buildings);
    const res = assembleBuildingsResources(buffers, buildings);
    try {
      const colorAttr = res.solidMesh.geometry.getAttribute("color");
      assert.equal(colorAttr.usage, DynamicDrawUsage);
    } finally {
      res.dispose();
    }
  });

  it("precomputes 3-face interpolated RGB scalars matching Color.lerpColors within 1e-6", () => {
    const {
      computeBuildingsGeometryBuffers,
      COLOR_NORMAL_ROOF,
      COLOR_NORMAL_WALL_TOP,
      COLOR_NORMAL_WALL_BOTTOM,
      COLOR_SCAN_FLASH_ROOF,
      COLOR_SCAN_FLASH_WALL_TOP,
      COLOR_SCAN_FLASH_WALL_BOTTOM,
      COLOR_SCAN_PEAK_ROOF,
      COLOR_SCAN_PEAK_WALL_TOP,
      COLOR_SCAN_PEAK_WALL_BOTTOM,
      COLOR_DISCOVERED_ROOF,
      COLOR_DISCOVERED_WALL_TOP,
      COLOR_DISCOVERED_WALL_BOTTOM,
      COLOR_DIMMED_ROOF,
      COLOR_DIMMED_WALL_TOP,
      COLOR_DIMMED_WALL_BOTTOM,
    } = bufferBuildersMod;
    const { assembleBuildingsResources } = geometryBuildersMod;

    const buildings = [
      makeSquareBuilding(10, 0, 0),
      makeSquareBuilding(20, 40, 0),
    ];
    const buffers = computeBuildingsGeometryBuffers(buildings);
    const res = assembleBuildingsResources(buffers, buildings);

    const easeOutQuad = (t) => 1 - (1 - t) * (1 - t);
    const expectedColor = new Color();

    const assertBuildingMatchesLerp = (bIdx, fromFaces, toFaces, t, label) => {
      const colorAttr = res.solidMesh.geometry.getAttribute("color");
      const start = buffers.vertexStarts[bIdx];
      const count = buffers.vertexCounts[bIdx];
      let sawRoof = false;
      let sawWallTop = false;
      let sawWallBottom = false;

      for (let v = start; v < start + count; v++) {
        let face;
        if (buffers.roofFlags[v]) {
          face = "roof";
          sawRoof = true;
        } else if (buffers.topWallFlags[v]) {
          face = "wallTop";
          sawWallTop = true;
        } else {
          face = "wallBottom";
          sawWallBottom = true;
        }
        expectedColor.lerpColors(fromFaces[face], toFaces[face], t);
        const offset = v * 3;
        assert.ok(
          Math.abs(colorAttr.array[offset] - expectedColor.r) < 1e-6,
          `${label} ${face} R mismatch`,
        );
        assert.ok(
          Math.abs(colorAttr.array[offset + 1] - expectedColor.g) < 1e-6,
          `${label} ${face} G mismatch`,
        );
        assert.ok(
          Math.abs(colorAttr.array[offset + 2] - expectedColor.b) < 1e-6,
          `${label} ${face} B mismatch`,
        );
      }
      assert.ok(sawRoof && sawWallTop && sawWallBottom);
    };

    const NORMAL = {
      roof: COLOR_NORMAL_ROOF,
      wallTop: COLOR_NORMAL_WALL_TOP,
      wallBottom: COLOR_NORMAL_WALL_BOTTOM,
    };
    const FLASH = {
      roof: COLOR_SCAN_FLASH_ROOF,
      wallTop: COLOR_SCAN_FLASH_WALL_TOP,
      wallBottom: COLOR_SCAN_FLASH_WALL_BOTTOM,
    };
    const PEAK = {
      roof: COLOR_SCAN_PEAK_ROOF,
      wallTop: COLOR_SCAN_PEAK_WALL_TOP,
      wallBottom: COLOR_SCAN_PEAK_WALL_BOTTOM,
    };
    const DISCOVERED = {
      roof: COLOR_DISCOVERED_ROOF,
      wallTop: COLOR_DISCOVERED_WALL_TOP,
      wallBottom: COLOR_DISCOVERED_WALL_BOTTOM,
    };
    const DIMMED = {
      roof: COLOR_DIMMED_ROOF,
      wallTop: COLOR_DIMMED_WALL_TOP,
      wallBottom: COLOR_DIMMED_WALL_BOTTOM,
    };

    try {
      res.markDimmed([10], 1000);
      res.markDiscoveredBatch([20], 1000);

      // Rising phase (elapsed = 45ms): dimmed peakMs=90, discovered peakMs=130
      res.updateScanTransitions(1045);
      assertBuildingMatchesLerp(
        0,
        NORMAL,
        FLASH,
        easeOutQuad(45 / 90),
        "dimmed rising",
      );
      assertBuildingMatchesLerp(
        1,
        NORMAL,
        PEAK,
        easeOutQuad(45 / 130),
        "discovered rising",
      );

      // Settling phase (elapsed = 300ms): dimmed duration=520, discovered duration=800
      res.updateScanTransitions(1300);
      assertBuildingMatchesLerp(
        0,
        FLASH,
        DIMMED,
        easeOutQuad((300 - 90) / (520 - 90)),
        "dimmed settling",
      );
      assertBuildingMatchesLerp(
        1,
        PEAK,
        DISCOVERED,
        easeOutQuad((300 - 130) / (800 - 130)),
        "discovered settling",
      );
    } finally {
      res.dispose();
    }
  });

  it("merges adjacent and small-gap updateRanges while keeping large gaps separated", () => {
    const { mergeColorUpdateRanges, COLOR_UPDATE_RANGE_MAX_GAP_FLOATS } =
      geometryBuildersMod;

    // Unsorted, overlapping, within-threshold gap, and above-threshold gap
    const merged = mergeColorUpdateRanges(
      [
        { start: 5000, count: 90 },
        { start: 180, count: 90 },
        { start: 0, count: 90 }, // gap to 180 is 90 <= threshold -> merges
        { start: 270 + COLOR_UPDATE_RANGE_MAX_GAP_FLOATS, count: 90 }, // exact threshold -> merges
        { start: 5090 + COLOR_UPDATE_RANGE_MAX_GAP_FLOATS + 1, count: 90 }, // threshold + 1 -> separate
      ],
      COLOR_UPDATE_RANGE_MAX_GAP_FLOATS,
    );

    assert.deepEqual(merged, [
      { start: 0, count: 270 + COLOR_UPDATE_RANGE_MAX_GAP_FLOATS + 90 },
      { start: 5000, count: 90 },
      { start: 5090 + COLOR_UPDATE_RANGE_MAX_GAP_FLOATS + 1, count: 90 },
    ]);
  });

  it("merges colorAttr.updateRanges during updateScanTransitions and keeps external buildingId APIs consistent after reordering", () => {
    const { computeBuildingsGeometryBuffers } = bufferBuildersMod;
    const { assembleBuildingsResources, COLOR_UPDATE_RANGE_MAX_GAP_FLOATS } =
      geometryBuildersMod;

    // Create 60 buildings along X so total floats (60 * 90 = 5400) exceeds gap threshold.
    // Pass them in reverse order so Morton sorting reorders them.
    const buildings = [];
    for (let i = 59; i >= 0; i--) {
      buildings.push(makeSquareBuilding(1000 + i, i * 25, 0));
    }

    const buffers = computeBuildingsGeometryBuffers(buildings);
    // Morton order should place x=0 (id 1000) first and x=59*25 (id 1059) last
    assert.equal(buffers.buildingIds[0], 1000);
    assert.equal(buffers.buildingIds[59], 1059);

    const res = assembleBuildingsResources(buffers, buildings);
    try {
      const colorAttr = res.solidMesh.geometry.getAttribute("color");
      const posAttr = res.solidMesh.geometry.getAttribute("position");

      // Cluster A: ids 1000, 1002, 1004 (small gaps -> 1 merged range)
      // Cluster B: ids 1055, 1057, 1059 (far away > threshold -> 2nd merged range)
      res.markDimmed([1004, 1059, 1000], 1000);
      res.markDiscoveredBatch([1055, 1002, 1057], 1000);
      colorAttr.clearUpdateRanges();

      res.updateScanTransitions(1050);
      assert.equal(
        colorAttr.updateRanges.length,
        2,
        `expected 2 merged ranges (gap threshold=${COLOR_UPDATE_RANGE_MAX_GAP_FLOATS}), got ${JSON.stringify(colorAttr.updateRanges)}`,
      );
      assert.equal(
        colorAttr.updateRanges[0].start,
        buffers.vertexStarts[0] * 3,
      );
      assert.equal(
        colorAttr.updateRanges[0].start + colorAttr.updateRanges[0].count,
        (buffers.vertexStarts[4] + buffers.vertexCounts[4]) * 3,
      );
      assert.equal(
        colorAttr.updateRanges[1].start,
        buffers.vertexStarts[55] * 3,
      );
      assert.equal(
        colorAttr.updateRanges[1].start + colorAttr.updateRanges[1].count,
        (buffers.vertexStarts[59] + buffers.vertexCounts[59]) * 3,
      );

      // finishScanTransitions also emits merged ranges
      colorAttr.clearUpdateRanges();
      res.finishScanTransitions();
      assert.equal(colorAttr.updateRanges.length, 2);

      // setCombatXRayBuildings uses buildingIndexById and flattens the exact requested buildingId
      res.setCombatXRayBuildings(new Set([1059]));
      const lastStart = buffers.vertexStarts[59];
      const lastCount = buffers.vertexCounts[59];
      for (let v = lastStart; v < lastStart + lastCount; v++) {
        assert.ok(Math.abs(posAttr.array[v * 3 + 1] - 0.01) < 1e-5);
      }
      // Building 1000 (index 0) must remain untouched
      assert.ok(posAttr.array[1] > 1);
    } finally {
      res.dispose();
    }
  });
});
