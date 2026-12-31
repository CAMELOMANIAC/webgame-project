import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Color } from "three";
import { createTestViteServer } from "./helpers/createTestViteServer.mjs";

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
  viteServer = await createTestViteServer();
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

describe("buildBuildingsResources scan states & partial colorAttr uploads", () => {
  const ROOF = {
    normal: "#41414a",
    discovered: "#bdbdc6",
    dimmed: "#26262c",
    flash: "#6c6c77",
    peak: "#ffffff",
  };

  function setup() {
    const buildings = [
      makeSquareBuilding(1, 0, 0),
      makeSquareBuilding(2, 40, 0),
      makeSquareBuilding(3, 80, 0),
      makeSquareBuilding(4, 120, 0, { isSpecial: true }),
      makeSquareBuilding(5, 160, 0),
    ];
    const res = geometryBuildersMod.buildBuildingsResources(buildings);
    const colorAttr = res.solidMesh.geometry.getAttribute("color");
    const floatsPerBuilding = colorAttr.array.length / buildings.length;
    const assertRoof = (id, hex) => {
      const expected = new Color(hex).toArray();
      const start = (id - 1) * floatsPerBuilding;
      expected.forEach((value, channel) => {
        assert.ok(
          Math.abs(colorAttr.array[start + channel] - value) < 1e-5,
          `building ${id} roof should be ${hex}`,
        );
      });
    };
    const uploadedIds = () =>
      colorAttr.updateRanges.flatMap((r) => {
        assert.equal(r.start % floatsPerBuilding, 0);
        assert.equal(r.count % floatsPerBuilding, 0);
        const startIdx = r.start / floatsPerBuilding;
        const count = r.count / floatsPerBuilding;
        return Array.from(
          { length: count },
          (_, offset) => startIdx + offset + 1,
        );
      });
    return { res, colorAttr, assertRoof, uploadedIds };
  }

  it("keeps dimmed buildings queued for upload when a reveal lands in the same frame", () => {
    const { res, assertRoof, uploadedIds } = setup();
    try {
      res.markDimmed([1, 2]);
      res.markDiscoveredBatch([3]);
      assert.deepEqual(uploadedIds(), [1, 2, 3]);
      assertRoof(1, ROOF.dimmed);
      assertRoof(2, ROOF.dimmed);
      assertRoof(3, ROOF.discovered);
    } finally {
      res.dispose();
    }
  });

  it("enforces duplicate, special, and dimmed guards and uploads only changed buildings", () => {
    const { res, colorAttr, assertRoof, uploadedIds } = setup();
    try {
      res.markDimmed([5]);
      colorAttr.clearUpdateRanges();

      res.markDiscoveredBatch([1, 1, 2, 4, 5, 3]);
      assert.deepEqual(uploadedIds(), [1, 2, 3]);
      assertRoof(5, ROOF.dimmed);
      colorAttr.clearUpdateRanges();

      res.markDimmed([2]);
      assert.deepEqual(uploadedIds(), [2]);
      colorAttr.clearUpdateRanges();

      // Only building #1 changes state (discovered -> normal)
      res.updateTint(new Set([2, 5]), new Set(), new Set(), new Set([3]));
      assert.deepEqual(uploadedIds(), [1]);
      assertRoof(1, ROOF.normal);
      assertRoof(3, ROOF.discovered);
    } finally {
      res.dispose();
    }
  });

  it("animates scanned buildings through a flash before settling on their final color", () => {
    const { res, assertRoof } = setup();
    try {
      res.markDimmed([1], 1000);
      res.markDiscoveredBatch([3], 1000);
      assertRoof(1, ROOF.normal);
      assertRoof(3, ROOF.normal);

      // rAF timestamps can precede the performance.now() captured by the callback
      assert.equal(res.updateScanTransitions(995), true);
      assertRoof(1, ROOF.normal);

      res.updateScanTransitions(1090);
      assertRoof(1, ROOF.flash);
      res.updateScanTransitions(1130);
      assertRoof(3, ROOF.peak);

      assert.equal(res.updateScanTransitions(1520), true);
      assertRoof(1, ROOF.dimmed);
      assert.equal(res.updateScanTransitions(1800), false);
      assertRoof(3, ROOF.discovered);
    } finally {
      res.dispose();
    }
  });

  it("settles running transitions on finish and lets updateTint override them", () => {
    const { res, assertRoof } = setup();
    try {
      res.markDimmed([1, 2], 1000);
      res.markDiscoveredBatch([3], 1000);
      res.updateScanTransitions(1050);

      // Same state keeps animating; building #2 returns to normal immediately
      res.updateTint(new Set(), new Set(), new Set([1]), new Set([3]));
      assertRoof(2, ROOF.normal);
      assert.equal(res.updateScanTransitions(1060), true);
      assertRoof(2, ROOF.normal);

      res.finishScanTransitions();
      assertRoof(1, ROOF.dimmed);
      assertRoof(3, ROOF.discovered);
      assert.equal(res.updateScanTransitions(1070), false);
    } finally {
      res.dispose();
    }
  });
});

describe("Scan pulse batch reveal regression guard", () => {
  it("connects scan pulse batches to building transitions in MapGraphCanvas", () => {
    const canvasSource = readFileSync(
      resolve(gameRoot, "src/components/field/MapGraphCanvas.tsx"),
      "utf8",
    );

    assert.match(canvasSource, /onRevealBatch:\s*\(buildingIds\)\s*=>/);
    assert.match(canvasSource, /handles\.buildings\.markDiscoveredBatch\(/);
    assert.match(canvasSource, /handles\.buildings\.updateScanTransitions\(/);
  });
});
