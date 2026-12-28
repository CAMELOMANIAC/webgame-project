import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Color, DynamicDrawUsage } from "three";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

function makeSquareBuilding(
  id,
  x,
  z,
  { size = 20, height = 30, isSpecial = false } = {},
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
    name: `B-${id}`,
    height,
    category: isSpecial ? "hospital" : undefined,
    coordinates,
    flatPoints: coordinates.flatMap((p) => [p.x, p.y]),
    extrudedHeight: height * (isSpecial ? 0.38 : 0.28),
    isSpecial,
  };
}

let viteServer;
let scanPulseMod;
let geometryBuildersMod;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    logLevel: "error",
  });
  scanPulseMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/scanPulse3d.ts",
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

describe("createScanPulse3D onRevealBatch", () => {
  it("delivers multiple revealTargets reached in the same frame in 1 onRevealBatch call preserving ascending distance order", () => {
    const { createScanPulse3D } = scanPulseMod;
    const pulse = createScanPulse3D();

    const batches = [];
    const dimBatches = [];
    let completed = false;

    const prevNow = performance.now.bind(performance);
    let fakeNow = 1000;
    performance.now = () => fakeNow;

    try {
      // Intentionally unsorted reveal targets
      const revealTargets = [
        { buildingId: 30, distance: 45 },
        { buildingId: 10, distance: 12 },
        { buildingId: 40, distance: 120 },
        { buildingId: 20, distance: 28 },
        { buildingId: 50, distance: 140 },
        { buildingId: 15, distance: 18 },
      ];
      const dimTargets = [
        { buildingId: 101, distance: 30 },
        { buildingId: 102, distance: 10 },
      ];

      pulse.trigger(
        0,
        0,
        dimTargets,
        revealTargets,
        {
          onDimBatch: (ids) => dimBatches.push(ids),
          onRevealBatch: (ids) => batches.push(ids),
          onComplete: () => {
            completed = true;
          },
        },
        150,
      );

      // At elapsed = 250ms (t = 0.2), easeOutQuad(0.2) = 0.36 -> primaryRadius = 54
      // Targets <= 54: 10 (12), 15 (18), 20 (28), 30 (45)
      pulse.update(1250);

      assert.equal(batches.length, 1);
      assert.deepEqual(batches[0], [10, 15, 20, 30]);
      assert.equal(dimBatches.length, 1);
      assert.deepEqual(dimBatches[0], [102, 101]);
      assert.equal(completed, false);

      // Next frame at elapsed = 500ms (t = 0.4), easeOutQuad(0.4) = 0.64 -> primaryRadius = 96
      // No new reveal targets between 54 and 96 -> onRevealBatch should not be called
      pulse.update(1500);
      assert.equal(batches.length, 1);

      // Final wave frame at elapsed = 1250ms -> primaryRadius = 150
      // Remaining targets: 40 (120), 50 (140)
      pulse.update(2250);
      assert.equal(batches.length, 2);
      assert.deepEqual(batches[1], [40, 50]);

      // After boundary fade completes (1250 + 1200 + 10 = 2460ms)
      pulse.update(3460);
      assert.equal(completed, true);
    } finally {
      performance.now = prevNow;
      pulse.dispose();
    }
  });
});

describe("buildBuildingsResources dynamic discoveredOutlineGeo & partial colorAttr uploads", () => {
  it("appends discovered outlines incrementally without reallocating BufferAttribute and uploads partial color ranges", () => {
    const { buildBuildingsResources } = geometryBuildersMod;

    // 40 normal buildings (each square has 4 edges -> 8 outline vertices = 24 floats)
    const buildings = Array.from({ length: 40 }, (_, idx) =>
      makeSquareBuilding(idx + 1, idx * 30, 0, { size: 16, height: 25 }),
    );
    const res = buildBuildingsResources(buildings);

    try {
      const colorAttr = res.solidMesh.geometry.getAttribute("color");
      const totalCityColorFloats = colorAttr.array.length;
      const perBuildingColorFloats = totalCityColorFloats / buildings.length;

      const outlineGeo = res.discoveredOutlines.geometry;
      const initialOutlineAttr = outlineGeo.getAttribute("position");

      // Visual & rendering parity checks
      assert.equal(res.discoveredOutlines.visible, false);
      assert.equal(res.discoveredOutlines.frustumCulled, false);
      assert.equal(res.discoveredOutlines.renderOrder, 7);
      assert.equal(res.discoveredOutlines.material.color.getHex(), 0xa1a1aa);
      assert.equal(res.discoveredOutlines.material.opacity, 0.48);
      assert.equal(outlineGeo.drawRange.count, 0);
      assert.equal(initialOutlineAttr.usage, DynamicDrawUsage);

      // Discover 20 buildings in one batch (160 vertices < 1024 initial capacity)
      const firstBatch = Array.from({ length: 20 }, (_, i) => i + 1);
      res.markDiscoveredBatch(firstBatch);

      assert.equal(res.discoveredOutlines.visible, true);
      assert.equal(
        outlineGeo.getAttribute("position"),
        initialOutlineAttr,
        "discoveredOutlineGeo position BufferAttribute must not be reallocated before capacity is exceeded",
      );
      assert.equal(outlineGeo.drawRange.count, 20 * 8);
      assert.deepEqual(initialOutlineAttr.updateRanges, [
        { start: 0, count: 20 * 24 },
      ]);

      // colorAttr.updateRanges should only include the 20 discovered buildings (half of 40)
      assert.equal(colorAttr.updateRanges.length, 20);
      const firstColorFloats = colorAttr.updateRanges.reduce(
        (sum, r) => sum + r.count,
        0,
      );
      assert.equal(firstColorFloats, 20 * perBuildingColorFloats);
      assert.ok(firstColorFloats < totalCityColorFloats);

      // Verify outline height matches h + 0.1 and discovered roof color matches #2d2d37
      const expectedOutlineY = 25 * 0.28 + 0.1;
      assert.ok(
        Math.abs(initialOutlineAttr.array[1] - expectedOutlineY) < 1e-5,
      );
      const expectedDiscoveredRoof = new Color("#2d2d37");
      assert.ok(Math.abs(colorAttr.array[0] - expectedDiscoveredRoof.r) < 1e-5);
      assert.ok(Math.abs(colorAttr.array[1] - expectedDiscoveredRoof.g) < 1e-5);
      assert.ok(Math.abs(colorAttr.array[2] - expectedDiscoveredRoof.b) < 1e-5);

      // Discover 5 more buildings in a second batch -> incremental append only
      const secondBatch = [21, 22, 23, 24, 25];
      res.markDiscoveredBatch(secondBatch);

      assert.equal(outlineGeo.getAttribute("position"), initialOutlineAttr);
      assert.equal(outlineGeo.drawRange.count, 25 * 8);
      assert.deepEqual(initialOutlineAttr.updateRanges, [
        { start: 20 * 24, count: 5 * 24 },
      ]);
      assert.equal(colorAttr.updateRanges.length, 5);
      assert.deepEqual(
        colorAttr.updateRanges.map((r) => r.start),
        secondBatch.map((id) => (id - 1) * perBuildingColorFloats),
      );
    } finally {
      res.dispose();
    }
  });

  it("grows capacity by doubling when exceeding initial capacity while preserving existing outline vertices", () => {
    const { buildBuildingsResources } = geometryBuildersMod;

    // 140 square buildings * 8 outline vertices = 1120 vertices (> 1024 initial capacity)
    const buildings = Array.from({ length: 140 }, (_, idx) =>
      makeSquareBuilding(idx + 1, idx * 25, 0, { size: 10, height: 20 }),
    );
    const res = buildBuildingsResources(buildings);

    try {
      const outlineGeo = res.discoveredOutlines.geometry;
      const initialAttr = outlineGeo.getAttribute("position");

      // First discover 120 buildings (960 vertices <= 1024)
      res.markDiscoveredBatch(Array.from({ length: 120 }, (_, i) => i + 1));
      assert.equal(outlineGeo.getAttribute("position"), initialAttr);
      assert.equal(outlineGeo.drawRange.count, 120 * 8);
      const snapshotBeforeGrow = new Float32Array(
        initialAttr.array.subarray(0, 120 * 24),
      );

      // Discover 15 more (total 135 * 8 = 1080 > 1024) -> triggers 1 capacity expansion to 2048
      res.markDiscoveredBatch(Array.from({ length: 15 }, (_, i) => 121 + i));
      const grownAttr = outlineGeo.getAttribute("position");
      assert.notEqual(grownAttr, initialAttr);
      assert.equal(grownAttr.count, 2048);
      assert.equal(grownAttr.usage, DynamicDrawUsage);
      assert.equal(outlineGeo.drawRange.count, 135 * 8);
      assert.deepEqual(grownAttr.updateRanges, [{ start: 0, count: 135 * 24 }]);

      // Existing 120 buildings' vertices must be preserved identically
      for (let i = 0; i < snapshotBeforeGrow.length; i++) {
        assert.equal(grownAttr.array[i], snapshotBeforeGrow[i]);
      }

      // Subsequent discovery fits in grown 2048-vertex buffer without reallocating
      res.markDiscoveredBatch([136, 137, 138, 139, 140]);
      assert.equal(outlineGeo.getAttribute("position"), grownAttr);
      assert.equal(outlineGeo.drawRange.count, 140 * 8);
      assert.deepEqual(grownAttr.updateRanges, [
        { start: 135 * 24, count: 5 * 24 },
      ]);
    } finally {
      res.dispose();
    }
  });

  it("enforces duplicate, special, and dimmed guards and compacts outlines on markDimmed and updateTint", () => {
    const { buildBuildingsResources } = geometryBuildersMod;

    const buildings = [
      makeSquareBuilding(1, 0, 0),
      makeSquareBuilding(2, 40, 0),
      makeSquareBuilding(3, 80, 0),
      makeSquareBuilding(4, 120, 0, { isSpecial: true }),
      makeSquareBuilding(5, 160, 0),
    ];
    const res = buildBuildingsResources(buildings);

    try {
      const colorAttr = res.solidMesh.geometry.getAttribute("color");
      const totalCityColorFloats = colorAttr.array.length;
      const perBuildingColorFloats = totalCityColorFloats / buildings.length;
      const outlineGeo = res.discoveredOutlines.geometry;
      const outlineAttr = outlineGeo.getAttribute("position");

      // Dim building #5 first
      res.markDimmed([5]);
      assert.deepEqual(colorAttr.updateRanges, [
        { start: 4 * perBuildingColorFloats, count: perBuildingColorFloats },
      ]);

      // Batch with duplicates (1, 1), special (4), dimmed (5), and valid (1, 2, 3)
      res.markDiscoveredBatch([1, 1, 2, 4, 5, 3]);
      assert.equal(outlineGeo.getAttribute("position"), outlineAttr);
      assert.equal(outlineGeo.drawRange.count, 3 * 8);
      assert.equal(colorAttr.updateRanges.length, 3);

      // Capture building #3's outline floats (stored at index 2 -> floats [48, 72))
      const building3Outline = new Float32Array(
        outlineAttr.array.subarray(2 * 24, 3 * 24),
      );

      // Dim building #2 -> must compact outlines in-place (reusing BufferAttribute)
      res.markDimmed([2]);
      assert.equal(outlineGeo.getAttribute("position"), outlineAttr);
      assert.equal(outlineGeo.drawRange.count, 2 * 8);
      assert.deepEqual(outlineAttr.updateRanges, [{ start: 0, count: 2 * 24 }]);
      assert.deepEqual(colorAttr.updateRanges, [
        { start: 1 * perBuildingColorFloats, count: perBuildingColorFloats },
      ]);

      // Building #3's outline should now be compacted into slot 1 (floats [24, 48))
      for (let i = 0; i < 24; i++) {
        assert.equal(outlineAttr.array[24 + i], building3Outline[i]);
      }

      // updateTint removes building #1 from discovered (keeping only #3)
      res.updateTint(new Set([2, 5]), new Set(), new Set(), new Set([3]));
      assert.equal(outlineGeo.getAttribute("position"), outlineAttr);
      assert.equal(outlineGeo.drawRange.count, 1 * 8);
      assert.deepEqual(outlineAttr.updateRanges, [{ start: 0, count: 24 }]);
      // Only building #1 changed state (discovered -> normal)
      assert.deepEqual(colorAttr.updateRanges, [
        { start: 0, count: perBuildingColorFloats },
      ]);
      for (let i = 0; i < 24; i++) {
        assert.equal(outlineAttr.array[i], building3Outline[i]);
      }

      // updateTint removes all remaining discovered buildings -> hidden & drawRange 0
      res.updateTint(new Set([2, 5]), new Set(), new Set(), new Set());
      assert.equal(res.discoveredOutlines.visible, false);
      assert.equal(outlineGeo.drawRange.count, 0);
      assert.equal(outlineGeo.getAttribute("position"), outlineAttr);
      // Only building #3 changed state (discovered -> normal)
      assert.deepEqual(colorAttr.updateRanges, [
        { start: 2 * perBuildingColorFloats, count: perBuildingColorFloats },
      ]);
    } finally {
      res.dispose();
    }
  });
});

describe("Scan pulse batch reveal regression guard", () => {
  it("connects onRevealBatch and markDiscoveredBatch in MapGraphCanvas and avoids per-discovery VBO reallocation in geometryBuilders", () => {
    const canvasSource = readFileSync(
      resolve(gameRoot, "src/components/field/MapGraphCanvas.tsx"),
      "utf8",
    );
    const builderSource = readFileSync(
      resolve(gameRoot, "src/utils/map3d/geometryBuilders.ts"),
      "utf8",
    );

    assert.match(canvasSource, /onRevealBatch:\s*\(buildingIds\)\s*=>/);
    assert.match(canvasSource, /handles\.buildings\.markDiscoveredBatch\(/);
    assert.doesNotMatch(canvasSource, /handles\.buildings\.markDiscovered\(/);

    assert.doesNotMatch(builderSource, /rebuildDiscoveredOutlines/);
    assert.doesNotMatch(
      builderSource,
      /discoveredOutlineGeo\.computeBoundingSphere\(/,
    );
    assert.match(builderSource, /ensureDiscoveredOutlineCapacity/);
    assert.match(
      builderSource,
      /discoveredOutlines\.frustumCulled\s*=\s*false/,
    );
  });
});
