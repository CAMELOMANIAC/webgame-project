import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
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
    roadNodeId: id,
    name: `B-${id}`,
    height,
    category: isSpecial ? "MEDICAL" : undefined,
    coordinates,
    extrudedHeight: height * (isSpecial ? 0.38 : 0.28),
    isSpecial,
  };
}

let viteServer;
let bufferBuildersMod;
let geometryBuildersMod;
let bufferCacheMod;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    logLevel: "error",
    resolve: {
      alias: {
        "@webgame/types": resolve(gameRoot, "../../packages/types/src/index.ts"),
      },
    },
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });
  bufferBuildersMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/geometryBufferBuilders.ts",
  );
  geometryBuildersMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/geometryBuilders.ts",
  );
  bufferCacheMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/mapGeometryBufferCache.ts",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("geometryBufferBuilders pure buffer computation & transferables", () => {
  it("computes building & water TypedArray buffers and unique Transferable ArrayBuffers", () => {
    const {
      computeBuildingsGeometryBuffers,
      computeWaterGeometryBuffers,
      collectBuildingsTransferables,
      collectWaterTransferables,
    } = bufferBuildersMod;

    const buildings = [
      makeSquareBuilding(1, 0, 0, { height: 25, isSpecial: false }),
      makeSquareBuilding(2, 50, 0, { height: 40, isSpecial: true }),
    ];
    const bBuffers = computeBuildingsGeometryBuffers(buildings);

    assert.equal(bBuffers.buildingIds.length, 2);
    assert.equal(bBuffers.buildingIds[0], 1);
    assert.equal(bBuffers.buildingIds[1], 2);
    assert.ok(bBuffers.positions.length > 0);
    assert.equal(bBuffers.normals.length, bBuffers.positions.length);
    assert.equal(bBuffers.colors.length, bBuffers.positions.length);
    assert.equal(bBuffers.roofFlags.length, bBuffers.positions.length / 3);
    assert.equal(bBuffers.topWallFlags.length, bBuffers.positions.length / 3);
    // Normal building has outline segments; special building has 0
    assert.ok(bBuffers.outlineLengths[0] > 0);
    assert.equal(bBuffers.outlineLengths[1], 0);
    assert.ok(bBuffers.normalOutlinePositions.length > 0);
    assert.ok(bBuffers.specialOutlinePositions.length > 0);

    const bTransferables = collectBuildingsTransferables(bBuffers);
    assert.equal(bTransferables.length, 15);
    assert.equal(new Set(bTransferables).size, 15);

    const water = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 80 },
      { x: 0, y: 80 },
    ];
    const wBuffers = computeWaterGeometryBuffers(water);
    assert.equal(wBuffers.fillPositions.length, 2 * 3 * 3); // 2 triangles * 3 verts * 3 coords
    assert.equal(wBuffers.linePositions.length, 4 * 2 * 3); // 4 edges * 2 verts * 3 coords

    const wTransferables = collectWaterTransferables(wBuffers);
    assert.equal(wTransferables.length, 2);
    assert.equal(new Set(wTransferables).size, 2);
  });
});

describe("assembleBuildingsResources lazy X-Ray & extrudedHeight Y restoration", () => {
  it("restores exact roof/wall Y coordinates without basePositionArray and preserves cached buffers across remounts", () => {
    const { computeBuildingsGeometryBuffers } = bufferBuildersMod;
    const { assembleBuildingsResources } = geometryBuildersMod;

    const buildings = [
      makeSquareBuilding(10, 0, 0, { size: 20, height: 25, isSpecial: false }),
      makeSquareBuilding(20, 40, 0, { size: 16, height: 35, isSpecial: true }),
    ];
    const cachedBuffers = computeBuildingsGeometryBuffers(buildings);
    const originalPositionsSnapshot = new Float32Array(cachedBuffers.positions);
    const originalColorsSnapshot = new Float32Array(cachedBuffers.colors);

    const res1 = assembleBuildingsResources(cachedBuffers, buildings);
    try {
      const posAttr = res1.solidMesh.geometry.getAttribute("position");
      const colorAttr = res1.solidMesh.geometry.getAttribute("color");
      const xrayLines = res1.group.children.find(
        (child) => child.renderOrder === 12,
      );
      assert.ok(xrayLines, "xrayLines must exist");
      assert.equal(xrayLines.visible, false);

      // Mutate colors & flatten building #10 via combat X-Ray
      res1.markDiscoveredBatch([10]);
      res1.setCombatXRayBuildings(new Set([10]));

      assert.equal(xrayLines.visible, true);
      // 4 edges * 3 segments (base, roof, pillar) * 2 verts = 24 vertices
      assert.equal(xrayLines.geometry.drawRange.count, 24);

      const start0 = cachedBuffers.vertexStarts[0];
      const count0 = cachedBuffers.vertexCounts[0];
      for (let v = start0; v < start0 + count0; v++) {
        assert.ok(
          Math.abs(posAttr.array[v * 3 + 1] - 0.01) < 1e-5,
          "all vertices of flattened building should be at y=0.01",
        );
      }

      // Restore building #10 and flatten building #20
      res1.setCombatXRayBuildings(new Set([20]));
      for (let v = start0; v < start0 + count0; v++) {
        const expectedY =
          cachedBuffers.roofFlags[v] || cachedBuffers.topWallFlags[v]
            ? cachedBuffers.extrudedHeights[0]
            : 0;
        assert.equal(posAttr.array[v * 3], originalPositionsSnapshot[v * 3]);
        assert.equal(posAttr.array[v * 3 + 1], expectedY);
        assert.equal(
          posAttr.array[v * 3 + 1],
          originalPositionsSnapshot[v * 3 + 1],
        );
        assert.equal(
          posAttr.array[v * 3 + 2],
          originalPositionsSnapshot[v * 3 + 2],
        );
      }

      // Clear X-Ray -> restores building #20 identically
      res1.setCombatXRayBuildings(new Set());
      assert.equal(xrayLines.visible, false);
      assert.equal(xrayLines.geometry.drawRange.count, 0);
      assert.deepEqual(posAttr.array, originalPositionsSnapshot);

      // Cached pure buffers must remain unmutated so /field re-entry starts clean
      assert.deepEqual(cachedBuffers.positions, originalPositionsSnapshot);
      assert.deepEqual(cachedBuffers.colors, originalColorsSnapshot);
      assert.notEqual(colorAttr.array[0], originalColorsSnapshot[0]);
    } finally {
      res1.dispose();
    }

    // Re-mounting /field with cachedBuffers starts with pristine colors and positions
    const res2 = assembleBuildingsResources(cachedBuffers, buildings);
    try {
      assert.deepEqual(
        res2.solidMesh.geometry.getAttribute("position").array,
        originalPositionsSnapshot,
      );
      assert.deepEqual(
        res2.solidMesh.geometry.getAttribute("color").array,
        originalColorsSnapshot,
      );
    } finally {
      res2.dispose();
    }
  });
});

describe("createMapGeometryBufferCache worker offload, cache hit & fallback", () => {
  it("offloads to Worker once, deduplicates concurrent calls, and hits cache synchronously on re-entry", async () => {
    const {
      computeBuildingsGeometryBuffers,
      computeWaterGeometryBuffers,
    } = bufferBuildersMod;
    const { createMapGeometryBufferCache } = bufferCacheMod;

    let workerCreations = 0;
    let workerPostCalls = 0;
    let workerTerminations = 0;

    const cache = createMapGeometryBufferCache({
      idleTerminateDelayMs: 0,
      createWorker: () => {
        workerCreations += 1;
        const worker = {
          onmessage: null,
          onerror: null,
          postMessage(req) {
            workerPostCalls += 1;
            queueMicrotask(() => {
              if (!worker.onmessage) return;
              if (req.type === "buildBuildings") {
                const buffers = computeBuildingsGeometryBuffers(req.buildings);
                worker.onmessage({
                  data: {
                    type: "buildingsResult",
                    requestId: req.requestId,
                    buffers,
                  },
                });
              } else if (req.type === "buildWater") {
                const buffers = computeWaterGeometryBuffers(req.water);
                worker.onmessage({
                  data: {
                    type: "waterResult",
                    requestId: req.requestId,
                    buffers,
                  },
                });
              }
            });
          },
          terminate() {
            workerTerminations += 1;
          },
        };
        return worker;
      },
    });

    const buildings = [makeSquareBuilding(1, 0, 0), makeSquareBuilding(2, 30, 0)];
    const water = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
    ];

    assert.equal(cache.getCachedBuildingsBuffers(buildings), null);
    assert.equal(cache.getCachedWaterBuffers(water), null);

    // Concurrent calls for the same arrays should deduplicate to 1 worker message each
    const [b1, b2, w1, w2] = await Promise.all([
      cache.buildBuildingsBuffersAsync(buildings),
      cache.buildBuildingsBuffersAsync(buildings),
      cache.buildWaterBuffersAsync(water),
      cache.buildWaterBuffersAsync(water),
    ]);

    assert.equal(b1, b2);
    assert.equal(w1, w2);
    assert.equal(workerCreations, 1);
    assert.equal(workerPostCalls, 2);
    assert.equal(workerTerminations, 1);

    // /field re-entry: synchronous cache hit with 0 additional worker calls
    assert.equal(cache.getCachedBuildingsBuffers(buildings), b1);
    assert.equal(cache.getCachedWaterBuffers(water), w1);
    const bReentry = await cache.buildBuildingsBuffersAsync(buildings);
    const wReentry = await cache.buildWaterBuffersAsync(water);
    assert.equal(bReentry, b1);
    assert.equal(wReentry, w1);
    assert.equal(workerPostCalls, 2);
  });

  it("falls back to main-thread pure builders when Worker API is unavailable", async () => {
    const { createMapGeometryBufferCache } = bufferCacheMod;

    const cache = createMapGeometryBufferCache({
      createWorker: () => null,
    });

    const buildings = [makeSquareBuilding(100, 10, 20)];
    const water = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
    ];

    const [bBuffers, wBuffers] = await Promise.all([
      cache.buildBuildingsBuffersAsync(buildings),
      cache.buildWaterBuffersAsync(water),
    ]);

    assert.equal(bBuffers.buildingIds[0], 100);
    assert.ok(bBuffers.positions.length > 0);
    assert.ok(wBuffers.fillPositions.length > 0);
    assert.equal(cache.getCachedBuildingsBuffers(buildings), bBuffers);
    assert.equal(cache.getCachedWaterBuffers(water), wBuffers);
  });
});

describe("Worker geometry offload regression guards", () => {
  it("removes flatPoints, basePositionArray, upfront xrayEdgesById, and empty-array initial builds", () => {
    const canvasSource = readFileSync(
      resolve(gameRoot, "src/components/field/MapGraphCanvas.tsx"),
      "utf8",
    );
    const builderSource = readFileSync(
      resolve(gameRoot, "src/utils/map3d/geometryBuilders.ts"),
      "utf8",
    );
    const workerSource = readFileSync(
      resolve(gameRoot, "src/utils/map3d/mapGeometry.worker.ts"),
      "utf8",
    );

    // flatPoints removed
    assert.doesNotMatch(canvasSource, /\bflatPoints\b/);
    assert.doesNotMatch(builderSource, /\bflatPoints\b/);

    // basePositionArray & upfront xrayEdgesById removed
    assert.doesNotMatch(builderSource, /\bbasePositionArray\b/);
    assert.doesNotMatch(builderSource, /\bxrayEdgesById\b/);

    // MapGraphCanvas uses worker cache & assemble helpers instead of synchronous build* calls
    assert.doesNotMatch(canvasSource, /\bbuildWaterMesh\s*\(/);
    assert.doesNotMatch(canvasSource, /\bbuildBuildingsResources\s*\(/);
    assert.match(canvasSource, /buildBuildingsGeometryBuffersAsync/);
    assert.match(canvasSource, /buildWaterGeometryBuffersAsync/);
    assert.match(canvasSource, /assembleBuildingsResources/);
    assert.match(canvasSource, /assembleWaterResources/);
    assert.match(canvasSource, /buildingsBuildTokenRef/);
    assert.match(canvasSource, /waterBuildTokenRef/);

    // Worker transfers ArrayBuffers via postMessage transfer list
    assert.match(workerSource, /collectBuildingsTransferables/);
    assert.match(workerSource, /collectWaterTransferables/);
  });
});
