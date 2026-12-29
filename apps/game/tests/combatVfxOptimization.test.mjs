import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import RBush from "rbush";
import { InstancedMesh, PerspectiveCamera, Sprite, Vector3 } from "three";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

function createMockDocument() {
  let canvasCreateCount = 0;
  let measureTextCount = 0;
  let fillTextCount = 0;
  let strokeTextCount = 0;

  const mockDocument = {
    createElement(tag) {
      if (tag === "canvas") {
        canvasCreateCount += 1;
        const canvas = {
          width: 0,
          height: 0,
          getContext() {
            return {
              font: "",
              textAlign: "left",
              textBaseline: "alphabetic",
              lineJoin: "miter",
              lineCap: "butt",
              strokeStyle: "",
              fillStyle: "",
              lineWidth: 1,
              translate() {},
              rotate() {},
              scale() {},
              beginPath() {},
              arc() {},
              stroke() {},
              measureText(text) {
                measureTextCount += 1;
                return { width: String(text).length * 16 };
              },
              strokeText() {
                strokeTextCount += 1;
              },
              fillText() {
                fillTextCount += 1;
              },
            };
          },
        };
        return canvas;
      }
      return {};
    },
  };

  return {
    document: mockDocument,
    get canvasCreateCount() {
      return canvasCreateCount;
    },
    get measureTextCount() {
      return measureTextCount;
    },
    get fillTextCount() {
      return fillTextCount;
    },
    get strokeTextCount() {
      return strokeTextCount;
    },
    resetCounts() {
      canvasCreateCount = 0;
      measureTextCount = 0;
      fillTextCount = 0;
      strokeTextCount = 0;
    },
  };
}

function makeSquareBuilding(id, x, z, size = 20, height = 30) {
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
    coordinates,
    flatPoints: coordinates.flatMap((p) => [p.x, p.y]),
    extrudedHeight: height * 0.28,
    isSpecial: false,
  };
}

function buildRTree(buildings) {
  const tree = new RBush();
  const items = buildings.map((b) => {
    const xs = b.coordinates.map((p) => p.x);
    const ys = b.coordinates.map((p) => p.y);
    return {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
      id: b.id,
      item: b,
    };
  });
  tree.load(items);
  return tree;
}

let viteServer;
let combatVfxMod;
let occlusionMod;
let combatCameraMod;
let geometryBuildersMod;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    logLevel: "error",
  });
  combatVfxMod = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/combatVfx3d.ts",
  );
  combatCameraMod = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/combatCamera.ts",
  );
  occlusionMod = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/occlusion.ts",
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

describe("CombatVfx3D popup texture LRU cache & Sprite pool", () => {
  it("creates only 1 measurement canvas at init and 0 new CanvasTextures on repeated (label, tone) across 20 popups", () => {
    const mock = createMockDocument();
    const prevDoc = globalThis.document;
    globalThis.document = mock.document;

    try {
      const { CombatVfx3D } = combatVfxMod;
      const vfx = new CombatVfx3D();

      // Constructor creates 1 slash arc canvas + 1 shared measurement canvas
      assert.equal(mock.canvasCreateCount, 2);
      mock.resetCounts();

      const pos = new Vector3(10, 0, 20);
      const texturesSeen = new Set();
      const spritesSeen = new Set();

      // Spawn 20 consecutive popups with the same (label, tone)
      for (let i = 0; i < 20; i++) {
        vfx.spawnPopup(pos, "-42", "normal");
        const activeSprites = vfx.group.children.filter(
          (child) => child instanceof Sprite,
        );
        for (const sprite of activeSprites) {
          spritesSeen.add(sprite);
          if (sprite.material.map) {
            texturesSeen.add(sprite.material.map);
          }
        }
        // Step past delay (0.04s) and verify visible animation
        vfx.update(0.05);
        vfx.update(0.1);
        // Step past maxLife (0.85s) so popup returns to pool
        vfx.update(0.9);
      }

      // Only 1 render canvas created for the first cache miss; 0 extra measurement canvases
      assert.equal(mock.canvasCreateCount, 1);
      assert.equal(mock.measureTextCount, 1);
      assert.equal(texturesSeen.size, 1);
      // Fixed pool reused the exact same Sprite across all 20 sequential popups
      assert.equal(spritesSeen.size, 1);

      // Spawning 20 unique labels still creates 0 additional measurement canvases (only 1 render canvas per unique label)
      mock.resetCounts();
      for (let i = 0; i < 20; i++) {
        vfx.spawnPopup(pos, `-${100 + i}`, i % 2 === 0 ? "normal" : "critical");
      }
      assert.equal(mock.canvasCreateCount, 20);
      assert.equal(mock.measureTextCount, 20);

      // Re-spawning those same 20 labels creates 0 canvases
      mock.resetCounts();
      for (let i = 0; i < 20; i++) {
        vfx.spawnPopup(pos, `-${100 + i}`, i % 2 === 0 ? "normal" : "critical");
      }
      assert.equal(mock.canvasCreateCount, 0);

      // Total Sprite instances in group never exceed POPUP_POOL_SIZE
      const spriteChildren = vfx.group.children.filter(
        (child) => child instanceof Sprite,
      );
      assert.ok(spriteChildren.length <= combatVfxMod.POPUP_POOL_SIZE);

      // Clean disposal disposes all cached textures and removes pooled sprites
      let disposedTextures = 0;
      for (const tex of texturesSeen) {
        const origDispose = tex.dispose.bind(tex);
        tex.dispose = () => {
          disposedTextures += 1;
          origDispose();
        };
      }
      vfx.dispose();
      assert.equal(disposedTextures, texturesSeen.size);
      assert.equal(vfx.group.children.length, 0);
      assert.equal(vfx.hasActiveEffects(), false);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it("evicts unreferenced popup textures according to bounded LRU policy", () => {
    const mock = createMockDocument();
    const prevDoc = globalThis.document;
    globalThis.document = mock.document;

    try {
      const { CombatVfx3D, POPUP_TEXTURE_CACHE_MAX } = combatVfxMod;
      const vfx = new CombatVfx3D();
      const pos = new Vector3(0, 0, 0);

      // Fill cache past POPUP_TEXTURE_CACHE_MAX with completed popups
      const totalUnique = POPUP_TEXTURE_CACHE_MAX + 10;
      for (let i = 0; i < totalUnique; i++) {
        vfx.spawnPopup(pos, `DMG-${i}`, "normal");
        vfx.update(0.05);
        vfx.update(1.0);
      }

      mock.resetCounts();
      // Most recent label should still be cached (0 new canvas)
      vfx.spawnPopup(pos, `DMG-${totalUnique - 1}`, "normal");
      assert.equal(mock.canvasCreateCount, 0);

      // Oldest label (DMG-0) should have been evicted by LRU (1 new canvas)
      vfx.spawnPopup(pos, "DMG-0", "normal");
      assert.equal(mock.canvasCreateCount, 1);

      vfx.dispose();
    } finally {
      globalThis.document = prevDoc;
    }
  });
});

describe("CombatVfx3D spark InstancedMesh batching", () => {
  it("renders 50+ simultaneous sparks with exactly 1 InstancedMesh and recycles oldest slots at capacity", () => {
    const mock = createMockDocument();
    const prevDoc = globalThis.document;
    globalThis.document = mock.document;

    try {
      const { CombatVfx3D, MAX_SPARK_PARTICLES } = combatVfxMod;
      const vfx = new CombatVfx3D();
      const from = new Vector3(0, 4, 0);
      const to = new Vector3(20, 4, 15);

      // Spawn > 50 sparks simultaneously:
      // DETONATE (20) + SNIPE (16) + BLUNT (14) + SLASH (10) = 60 sparks
      vfx.spawnTacticalPulse("DETONATE", to);
      vfx.spawnAttackFx("SNIPE", from, to, false, false);
      vfx.spawnAttackFx("BLUNT", from, to, true, false);
      vfx.spawnAttackFx("SLASH", from, to, false, false);

      const instancedMeshes = vfx.group.children.filter(
        (child) => child instanceof InstancedMesh,
      );
      assert.equal(instancedMeshes.length, 1);
      const sparkMesh = instancedMeshes[0];

      // Advance past all delays (0.16s max delay for SNIPE)
      vfx.update(0.17);
      vfx.update(0.05);
      assert.equal(sparkMesh.visible, true);
      assert.equal(sparkMesh.count, 60);

      // Overflow pool past MAX_SPARK_PARTICLES (e.g. 10x DETONATE = 200 sparks)
      for (let i = 0; i < 10; i++) {
        vfx.spawnTacticalPulse("DETONATE", to);
      }
      vfx.update(0.016);
      assert.equal(
        vfx.group.children.filter((c) => c instanceof InstancedMesh).length,
        1,
      );
      assert.ok(sparkMesh.count <= MAX_SPARK_PARTICLES);
      assert.equal(sparkMesh.count, MAX_SPARK_PARTICLES);

      // Advance past spark lifetime (0.36s) -> count returns to 0 and mesh hides
      vfx.update(0.5);
      assert.equal(sparkMesh.count, 0);
      assert.equal(sparkMesh.visible, false);

      vfx.dispose();
      assert.equal(vfx.group.children.length, 0);
    } finally {
      globalThis.document = prevDoc;
    }
  });
});

describe("Shake-isolated combat occlusion tracker", () => {
  it("does not re-run findOccludingBuildingIds or setCombatXRayBuildings when only shakeX/shakeY change", () => {
    const { createCombatOcclusionTracker, findOccludingBuildingIds } =
      occlusionMod;
    const { applyCombatCamera, computeBaseCombatCameraXZ } = combatCameraMod;

    const buildings = [
      makeSquareBuilding(1, 0, 50, 30, 40),
      makeSquareBuilding(2, 100, 100, 30, 40),
    ];
    const rtree = buildRTree(buildings);
    const focusPoints = [{ x: 0, z: 0 }];
    const anchor = { originX: 0, originZ: 0, yawRad: 0 };
    const camera = new PerspectiveCamera();

    let findCalls = 0;
    let xrayApplyCalls = 0;
    const tracker = createCombatOcclusionTracker({
      findOccluding: (...args) => {
        findCalls += 1;
        return findOccludingBuildingIds(...args);
      },
    });

    // Simulate 30 consecutive frames with varying camera shake only
    for (let frame = 0; frame < 30; frame++) {
      const offsets = {
        offsetX: 0,
        offsetZ: 0,
        zoomMultiplier: 1.1,
        shakeX: Math.sin(frame * 1.7) * 8,
        shakeY: Math.cos(frame * 2.3) * 8,
      };
      applyCombatCamera(camera, anchor, offsets, 844);
      const baseCam = computeBaseCombatCameraXZ(anchor);
      const res = tracker.update(baseCam, focusPoints, rtree, null);
      if (res.changed) {
        xrayApplyCalls += 1;
      }
    }

    // Initial frame computes once; remaining 29 shake-only frames skip completely
    assert.equal(findCalls, 1);
    assert.equal(xrayApplyCalls, 1);

    // Changing currentBuildingId forces recomputation
    const baseCam = computeBaseCombatCameraXZ(anchor);
    const resAfterBuildingChange = tracker.update(
      baseCam,
      focusPoints,
      rtree,
      2,
    );
    assert.equal(findCalls, 2);
    assert.equal(resAfterBuildingChange.changed, true);
    assert.equal(resAfterBuildingChange.occludedIds.has(2), true);

    // Moving base camera beyond threshold forces recomputation
    const movedCam = computeBaseCombatCameraXZ({ ...anchor, originX: 25 });
    const resAfterMove = tracker.update(movedCam, focusPoints, rtree, 2);
    assert.equal(findCalls, 3);
    assert.equal(resAfterMove.recomputed, true);
  });

  it("MapGraphCanvas uses shake-isolated occlusion tracker instead of raw shaken camera.position", () => {
    const source = readFileSync(
      resolve(gameRoot, "src/components/field/MapGraphCanvas.tsx"),
      "utf8",
    );
    assert.match(source, /createCombatOcclusionTracker/);
    assert.match(source, /computeBaseCombatCameraXZ/);
    assert.doesNotMatch(
      source,
      /findOccludingBuildingIds\(\s*\{\s*x:\s*camera\.position\.x/,
    );
  });
});

describe("buildBuildingsResources partial VBO upload & reusable xrayGeo buffer", () => {
  it("registers only the changed building vertex range in positionAttr.updateRanges and reuses xrayGeo BufferAttribute", () => {
    const { buildBuildingsResources } = geometryBuildersMod;

    // Create 10 buildings in the city
    const buildings = Array.from({ length: 10 }, (_, idx) =>
      makeSquareBuilding(idx + 1, idx * 40, 0, 20, 30),
    );
    const buildingsRes = buildBuildingsResources(buildings);

    const posAttr = buildingsRes.solidMesh.geometry.getAttribute("position");
    const totalCityFloats = posAttr.array.length;
    const perBuildingFloats = totalCityFloats / buildings.length;

    // Locate xrayLines inside group (renderOrder === 12)
    const xrayLines = buildingsRes.group.children.find(
      (child) => child.renderOrder === 12,
    );
    assert.ok(xrayLines, "xrayLines should exist in buildings group");
    const initialXrayPosAttr = xrayLines.geometry.getAttribute("position");

    // Transition building #4 (index 3) into X-Ray state
    buildingsRes.setCombatXRayBuildings(new Set([4]));

    assert.equal(posAttr.updateRanges.length, 1);
    assert.deepEqual(posAttr.updateRanges[0], {
      start: 3 * perBuildingFloats,
      count: perBuildingFloats,
    });
    assert.ok(
      posAttr.updateRanges[0].count < totalCityFloats,
      "partial upload count must be strictly smaller than entire city VBO",
    );
    assert.equal(xrayLines.visible, true);
    assert.equal(
      xrayLines.geometry.getAttribute("position"),
      initialXrayPosAttr,
      "xrayGeo should reuse existing BufferAttribute without reallocating",
    );
    assert.ok(xrayLines.geometry.drawRange.count > 0);

    // Transition from building #4 to building #7 -> exactly 2 ranges (restore #4, flatten #7)
    buildingsRes.setCombatXRayBuildings(new Set([7]));
    assert.equal(posAttr.updateRanges.length, 2);
    assert.deepEqual(posAttr.updateRanges, [
      { start: 3 * perBuildingFloats, count: perBuildingFloats },
      { start: 6 * perBuildingFloats, count: perBuildingFloats },
    ]);
    assert.equal(
      xrayLines.geometry.getAttribute("position"),
      initialXrayPosAttr,
    );

    // Clear X-Ray -> restores building #7 only and hides xrayLines with drawRange 0
    buildingsRes.setCombatXRayBuildings(new Set());
    assert.equal(posAttr.updateRanges.length, 1);
    assert.deepEqual(posAttr.updateRanges[0], {
      start: 6 * perBuildingFloats,
      count: perBuildingFloats,
    });
    assert.equal(xrayLines.visible, false);
    assert.equal(xrayLines.geometry.drawRange.count, 0);

    buildingsRes.dispose();
  });
});
