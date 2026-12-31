import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  DynamicDrawUsage,
  Group,
  Line,
  Mesh,
  Sprite,
  Vector3,
} from "three";

import { createTestViteServer } from "../../../tests/helpers/createTestViteServer.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const combatVfxSourcePath = resolve(__dirname, "combatVfx3d.ts");

function createMockDocument() {
  return {
    createElement(tag) {
      if (tag === "canvas") {
        return {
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
                return { width: String(text).length * 16 };
              },
              strokeText() {},
              fillText() {},
            };
          },
        };
      }
      return {};
    },
  };
}

function collectPoolObjects(rootGroup) {
  const poolGroup = rootGroup.children.find((child) => child instanceof Group);
  assert.ok(poolGroup, "effectPoolGroup should be attached to vfx.group");

  const slashSprites = [];
  const aimLines = [];
  const beamLines = [];
  const beamMeshes = [];
  const groundRings = [];

  for (const child of poolGroup.children) {
    if (child instanceof Sprite && child.renderOrder === 36) {
      slashSprites.push(child);
    } else if (child instanceof Line && child.renderOrder === 34) {
      aimLines.push(child);
    } else if (child instanceof Line && child.renderOrder === 35) {
      beamLines.push(child);
    } else if (child instanceof Mesh && child.renderOrder === 35) {
      beamMeshes.push(child);
    } else if (child instanceof Mesh && child.renderOrder === 25) {
      groundRings.push(child);
    }
  }

  return {
    poolGroup,
    slashSprites,
    aimLines,
    beamLines,
    beamMeshes,
    groundRings,
  };
}

let viteServer;
let combatVfxMod;

before(async () => {
  viteServer = await createTestViteServer();
  combatVfxMod = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/combatVfx3d.ts",
  );
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("CombatVfx3D fixed-capacity slot pools", () => {
  it("keeps scene graph bounded and reuses pre-allocated nodes across 100+ attack and pulse spawns", () => {
    const prevDoc = globalThis.document;
    globalThis.document = createMockDocument();

    try {
      const {
        CombatVfx3D,
        SLASH_ARC_POOL_SIZE,
        AIM_LINE_POOL_SIZE,
        BEAM_POOL_SIZE,
        GROUND_RING_POOL_SIZE,
        POPUP_POOL_SIZE,
      } = combatVfxMod;

      const vfx = new CombatVfx3D();
      const initialGroupChildCount = vfx.group.children.length;
      const initialPools = collectPoolObjects(vfx.group);

      assert.equal(initialPools.slashSprites.length, SLASH_ARC_POOL_SIZE);
      assert.equal(initialPools.aimLines.length, AIM_LINE_POOL_SIZE);
      assert.equal(initialPools.beamLines.length, BEAM_POOL_SIZE);
      assert.equal(initialPools.beamMeshes.length, BEAM_POOL_SIZE);
      assert.equal(initialPools.groundRings.length, GROUND_RING_POOL_SIZE);

      const expectedPoolChildren =
        SLASH_ARC_POOL_SIZE +
        AIM_LINE_POOL_SIZE +
        BEAM_POOL_SIZE * 2 +
        GROUND_RING_POOL_SIZE;
      assert.equal(initialPools.poolGroup.children.length, expectedPoolChildren);

      // Snapshot exact object references before combat starts
      const initialNodeSet = new Set(initialPools.poolGroup.children);
      const initialGeoSet = new Set([
        ...initialPools.slashSprites.map((s) => s.geometry),
        ...initialPools.aimLines.map((l) => l.geometry),
        ...initialPools.beamLines.map((l) => l.geometry),
        ...initialPools.beamMeshes.map((m) => m.geometry),
        ...initialPools.groundRings.map((m) => m.geometry),
      ]);
      const initialMatSet = new Set([
        ...initialPools.slashSprites.map((s) => s.material),
        ...initialPools.aimLines.map((l) => l.material),
        ...initialPools.beamLines.map((l) => l.material),
        ...initialPools.beamMeshes.map((m) => m.material),
        ...initialPools.groundRings.map((m) => m.material),
      ]);

      // Verify frustumCulled = false and DynamicDrawUsage on dynamic Line pools
      for (const line of [
        ...initialPools.aimLines,
        ...initialPools.beamLines,
      ]) {
        assert.equal(line.frustumCulled, false);
        const posAttr = line.geometry.getAttribute("position");
        assert.equal(posAttr.usage, DynamicDrawUsage);
      }

      const attackKinds = ["SLASH", "BLUNT", "BURST", "SNIPE"];
      const pulseKinds = [
        "DETONATE",
        "INTERRUPT",
        "REACTIVE",
        "CORROSION",
        "OVERHEAT",
        "JAM",
      ];
      const from = new Vector3(0, 4, 0);
      const to = new Vector3(18, 4, -12);

      // Trigger 120 attack FX + 60 tactical pulses with interleaved updates
      for (let i = 0; i < 120; i++) {
        const kind = attackKinds[i % attackKinds.length];
        vfx.spawnAttackFx(kind, from, to, i % 2 === 1, i % 5 === 0);
        if (i % 2 === 0) {
          const pulse = pulseKinds[(i / 2) % pulseKinds.length];
          vfx.spawnTacticalPulse(pulse, to);
        }
        vfx.update(0.016);
      }

      assert.equal(vfx.group.children.length, initialGroupChildCount);
      assert.ok(vfx.group.children.length <= POPUP_POOL_SIZE + 2);
      assert.equal(initialPools.poolGroup.children.length, expectedPoolChildren);

      // Verify zero new nodes, geometries, or materials were allocated in the pools
      for (const child of initialPools.poolGroup.children) {
        assert.equal(initialNodeSet.has(child), true);
        if ("geometry" in child && child.geometry) {
          assert.equal(initialGeoSet.has(child.geometry), true);
        }
        if ("material" in child && child.material) {
          assert.equal(initialMatSet.has(child.material), true);
        }
      }

      assert.equal(vfx.hasActiveEffects(), true);

      // clear() hides all active effects without removing pooled GPU objects
      vfx.clear();
      assert.equal(vfx.hasActiveEffects(), false);
      assert.equal(initialPools.poolGroup.children.length, expectedPoolChildren);
      for (const child of initialPools.poolGroup.children) {
        assert.equal(child.visible, false);
      }

      // Spawning after clear() still works cleanly
      vfx.spawnAttackFx("SNIPE", from, to, false, false);
      assert.equal(vfx.hasActiveEffects(), true);
      vfx.update(0.05);
      assert.equal(
        initialPools.aimLines.some((line) => line.visible),
        true,
      );

      // Track disposal calls on all pooled geometries and materials
      let disposedGeos = 0;
      let disposedMats = 0;
      const uniqueLineGeos = new Set([
        ...initialPools.aimLines.map((l) => l.geometry),
        ...initialPools.beamLines.map((l) => l.geometry),
      ]);
      for (const geo of uniqueLineGeos) {
        const orig = geo.dispose.bind(geo);
        geo.dispose = () => {
          disposedGeos += 1;
          orig();
        };
      }
      for (const mat of initialMatSet) {
        const orig = mat.dispose.bind(mat);
        mat.dispose = () => {
          disposedMats += 1;
          orig();
        };
      }

      vfx.dispose();
      assert.equal(vfx.hasActiveEffects(), false);
      assert.equal(vfx.group.children.length, 0);
      assert.equal(disposedGeos, AIM_LINE_POOL_SIZE + BEAM_POOL_SIZE);
      assert.equal(disposedMats, initialMatSet.size);
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it("recycles the oldest active slot on saturation and hides slots upon expiration", () => {
    const prevDoc = globalThis.document;
    globalThis.document = createMockDocument();

    try {
      const {
        CombatVfx3D,
        SLASH_ARC_POOL_SIZE,
        AIM_LINE_POOL_SIZE,
        BEAM_POOL_SIZE,
        GROUND_RING_POOL_SIZE,
      } = combatVfxMod;

      const vfx = new CombatVfx3D();
      const pools = collectPoolObjects(vfx.group);
      const from = new Vector3(0, 4, 0);

      // 1. Saturate SlashArc pool (SLASH spawns 1 slash arc per call)
      for (let i = 0; i < SLASH_ARC_POOL_SIZE; i++) {
        vfx.spawnAttackFx("SLASH", from, new Vector3(i * 10, 4, 0), false, false);
      }
      // First spawned slash arc is at slot 0 (x = 0)
      assert.equal(pools.slashSprites[0].position.x, 0);

      // Overflow by 1 -> oldest slot (slot 0) must be recycled with new position x = 999
      vfx.spawnAttackFx("SLASH", from, new Vector3(999, 4, 0), true, false);
      assert.equal(pools.slashSprites[0].position.x, 999);
      assert.equal(pools.slashSprites[1].position.x, 10);

      // Advance slightly -> all slash arcs visible
      vfx.update(0.05);
      assert.equal(
        pools.slashSprites.filter((s) => s.visible).length,
        SLASH_ARC_POOL_SIZE,
      );

      // Advance past maxLife (0.3s) and spark maxLife (0.36s + 0.03s delay)
      vfx.update(0.5);
      assert.equal(
        pools.slashSprites.filter((s) => s.visible).length,
        0,
      );
      assert.equal(vfx.hasActiveEffects(), false);

      // 2. Saturate GroundRing pool (REACTIVE spawns 1 ground ring with delay 0)
      for (let i = 0; i < GROUND_RING_POOL_SIZE; i++) {
        vfx.spawnTacticalPulse("REACTIVE", new Vector3(i * 5, 0, i * 3));
      }
      assert.equal(pools.groundRings[0].position.x, 0);

      // Overflow by 1 -> oldest ground ring slot (slot 0) recycled to x = 777
      vfx.spawnTacticalPulse("REACTIVE", new Vector3(777, 0, 888));
      assert.equal(pools.groundRings[0].position.x, 777);
      assert.equal(pools.groundRings[0].position.z, 888);

      vfx.update(0.05);
      assert.equal(
        pools.groundRings.filter((m) => m.visible).length,
        GROUND_RING_POOL_SIZE,
      );
      vfx.update(0.5);
      assert.equal(
        pools.groundRings.filter((m) => m.visible).length,
        0,
      );
      assert.equal(vfx.hasActiveEffects(), false);

      // 3. Saturate AimLine & Beam pools via SNIPE / BURST
      for (let i = 0; i < AIM_LINE_POOL_SIZE + 4; i++) {
        vfx.spawnAttackFx("SNIPE", from, new Vector3(i + 1, 4, 10), false, false);
      }
      // AimLine 0 was recycled when i === AIM_LINE_POOL_SIZE
      const aimPos0 = pools.aimLines[0].geometry.getAttribute("position").array;
      assert.equal(aimPos0[3], AIM_LINE_POOL_SIZE + 1);

      for (let i = 0; i < BEAM_POOL_SIZE; i++) {
        vfx.spawnAttackFx("BURST", from, new Vector3(20, 4, 10), true, false);
      }
      vfx.update(0.2);
      assert.ok(
        pools.beamMeshes.filter((m) => m.visible).length <= BEAM_POOL_SIZE,
      );
      assert.ok(
        pools.beamLines.filter((l) => l.visible).length <= BEAM_POOL_SIZE,
      );

      // Advance past all delays and lifetimes
      vfx.update(1.0);
      vfx.update(1.0);
      assert.equal(pools.aimLines.filter((l) => l.visible).length, 0);
      assert.equal(pools.beamLines.filter((l) => l.visible).length, 0);
      assert.equal(pools.beamMeshes.filter((m) => m.visible).length, 0);
      assert.equal(vfx.hasActiveEffects(), false);

      vfx.dispose();
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it("handles SNIPE delay staging and antiparallel / zero-length beam directions without NaN", () => {
    const prevDoc = globalThis.document;
    globalThis.document = createMockDocument();

    try {
      const { CombatVfx3D } = combatVfxMod;
      const vfx = new CombatVfx3D();
      const pools = collectPoolObjects(vfx.group);

      // Antiparallel direction (0, -1, 0) against UP_AXIS (0, 1, 0)
      vfx.spawnAttackFx(
        "SNIPE",
        new Vector3(5, 20, 5),
        new Vector3(5, 0, 5),
        false,
        false,
      );
      const beam0 = pools.beamMeshes[0];
      assert.equal(Number.isFinite(beam0.quaternion.x), true);
      assert.equal(Number.isFinite(beam0.quaternion.y), true);
      assert.equal(Number.isFinite(beam0.quaternion.z), true);
      assert.equal(Number.isFinite(beam0.quaternion.w), true);

      // Before 0.16s delay: aimLine is visible, beam & slashArc stay hidden
      vfx.update(0.05);
      assert.equal(pools.aimLines[0].visible, true);
      assert.equal(pools.beamLines[0].visible, false);
      assert.equal(pools.beamMeshes[0].visible, false);
      assert.equal(pools.slashSprites[0].visible, false);

      // After delay elapses: beam & slashArc become visible
      vfx.update(0.12);
      vfx.update(0.02);
      assert.equal(pools.beamLines[0].visible, true);
      assert.equal(pools.beamMeshes[0].visible, true);
      assert.equal(pools.slashSprites[0].visible, true);

      // Zero-length beam (from === to) must not produce NaN
      const samePt = new Vector3(10, 4, 10);
      vfx.spawnAttackFx("SNIPE", samePt, samePt, true, false);
      const beam1 = pools.beamMeshes[1];
      assert.equal(Number.isFinite(beam1.quaternion.x), true);
      assert.equal(Number.isFinite(beam1.quaternion.y), true);
      assert.equal(Number.isFinite(beam1.quaternion.z), true);
      assert.equal(Number.isFinite(beam1.quaternion.w), true);

      vfx.dispose();
    } finally {
      globalThis.document = prevDoc;
    }
  });

  it("removes ActiveEffect, effects.splice, and runtime allocations from spawners in combatVfx3d.ts", () => {
    const source = readFileSync(combatVfxSourcePath, "utf8");

    assert.doesNotMatch(source, /\binterface\s+ActiveEffect\b/);
    assert.doesNotMatch(source, /\bthis\.effects\b/);
    assert.doesNotMatch(source, /\.splice\s*\(/);

    const spawnerRegionStart = source.indexOf("public spawnAttackFx(");
    const spawnerRegionEnd = source.indexOf("private acquireSparkSlot(");
    assert.ok(spawnerRegionStart > 0 && spawnerRegionEnd > spawnerRegionStart);

    const spawnerRegion = source.slice(spawnerRegionStart, spawnerRegionEnd);
    assert.doesNotMatch(
      spawnerRegion,
      /\bnew\s+(BufferGeometry|Float32BufferAttribute|SpriteMaterial|LineBasicMaterial|MeshBasicMaterial|Sprite|Line|Mesh|Vector3)\b/,
    );
  });
});
