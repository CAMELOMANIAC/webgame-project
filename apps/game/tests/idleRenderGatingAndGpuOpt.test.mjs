import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { FrontSide, PerspectiveCamera, RingGeometry, Vector3 } from "three";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

function createMockDocument() {
  const canvases = [];
  const gradients = [];

  const mockDocument = {
    createElement(tag) {
      if (String(tag).toLowerCase() === "canvas") {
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
              shadowColor: "",
              shadowBlur: 0,
              clearRect() {},
              save() {},
              restore() {},
              translate() {},
              rotate() {},
              scale() {},
              beginPath() {},
              closePath() {},
              moveTo() {},
              lineTo() {},
              quadraticCurveTo() {},
              arc() {},
              fill() {},
              stroke() {},
              fillRect() {},
              strokeRect() {},
              measureText(text) {
                return { width: String(text).length * 14 };
              },
              strokeText() {},
              fillText() {},
              createRadialGradient(x0, y0, r0, x1, y1, r1) {
                const stops = [];
                const record = { x0, y0, r0, x1, y1, r1, stops };
                gradients.push(record);
                return {
                  addColorStop(offset, color) {
                    stops.push({ offset, color });
                  },
                };
              },
            };
          },
        };
        canvases.push(canvas);
        return canvas;
      }
      return {};
    },
  };

  return { document: mockDocument, canvases, gradients };
}

function createFakeRafQueue() {
  const queue = {
    pending: new Map(),
    nextId: 1,
    maxConcurrent: 0,
    requestFrame(cb) {
      const id = queue.nextId++;
      queue.pending.set(id, cb);
      if (queue.pending.size > queue.maxConcurrent) {
        queue.maxConcurrent = queue.pending.size;
      }
      return id;
    },
    cancelFrame(id) {
      queue.pending.delete(id);
    },
    flushNext(nowMs) {
      const entries = Array.from(queue.pending.entries());
      queue.pending.clear();
      for (const [, cb] of entries) {
        cb(nowMs);
      }
      return entries.length;
    },
  };
  return queue;
}

function createFakeTimerQueue(initialMs = 0) {
  const queue = {
    pending: new Map(),
    nextId: 1,
    maxConcurrent: 0,
    nowMs: initialMs,
    setTimer(cb, delayMs) {
      const id = queue.nextId++;
      queue.pending.set(id, {
        dueMs: queue.nowMs + Math.max(0, delayMs),
        cb,
      });
      if (queue.pending.size > queue.maxConcurrent) {
        queue.maxConcurrent = queue.pending.size;
      }
      return id;
    },
    clearTimer(id) {
      queue.pending.delete(id);
    },
    advanceTo(targetMs) {
      while (true) {
        let nextDue = null;
        for (const entry of queue.pending.entries()) {
          if (entry[1].dueMs <= targetMs) {
            if (!nextDue || entry[1].dueMs < nextDue[1].dueMs) {
              nextDue = entry;
            }
          }
        }
        if (!nextDue) break;
        queue.nowMs = nextDue[1].dueMs;
        queue.pending.delete(nextDue[0]);
        nextDue[1].cb();
      }
      queue.nowMs = targetMs;
    },
  };
  return queue;
}

function makePlayer(id, name, teamId, overrides = {}) {
  return {
    id,
    name,
    teamId,
    hp: 100,
    maxHp: 100,
    shield: 0,
    weapons: [{ name: "Rifle", category: "RIFLE", damage: 20 }],
    ...overrides,
  };
}

function makeBattleLog() {
  const ev1 = {
    id: "ev-1",
    type: "ATTACK",
    timestamp: 1,
    actorId: "ally-1",
    targetId: "enemy-1",
    weaponIndex: 0,
  };
  const ev2 = {
    id: "ev-2",
    type: "DAMAGE",
    timestamp: 1,
    actorId: "ally-1",
    targetId: "enemy-1",
    amount: 20,
    isCritical: false,
  };
  const battleLog = {
    initialState: {
      players: [
        makePlayer("ally-1", "Player", "team-a"),
        makePlayer("enemy-1", "Raider", "team-b"),
      ],
    },
    timeline: [{ timestamp: 1, events: [ev1, ev2] }],
    finalState: {
      players: [
        makePlayer("ally-1", "Player", "team-a"),
        makePlayer("enemy-1", "Raider", "team-b", { hp: 80 }),
      ],
    },
    result: { winnerTeamId: "team-a", totalTicks: 1 },
  };
  return { battleLog, ev1, ev2 };
}

function makeBuilding(id, coordinates, height = 30, isSpecial = false) {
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
let standeesMod;
let controllerMod;
let lockdownSchedulerMod;
let renderSchedulerMod;
let geometryBuildersMod;
let tacticalOverlaysMod;
let typesMod;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    logLevel: "error",
  });
  standeesMod = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/unitStandees.ts",
  );
  controllerMod = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/combatSceneController.ts",
  );
  lockdownSchedulerMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/lockdownPulseScheduler.ts",
  );
  renderSchedulerMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/renderScheduler.ts",
  );
  geometryBuildersMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/geometryBuilders.ts",
  );
  tacticalOverlaysMod = await viteServer.ssrLoadModule(
    "/src/utils/map3d/tacticalOverlays.ts",
  );
  typesMod = await viteServer.ssrLoadModule("@webgame/types");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

describe("CombatStandee3D transient vs ambient animation separation", () => {
  it("separates transient transitions from selected/summon ambient loops and freezes ambient motion when disabled", () => {
    const prevDocument = globalThis.document;
    globalThis.document = createMockDocument().document;
    try {
      const { CombatStandee3D } = standeesMod;
      const standee = new CombatStandee3D(
        { id: "drone-1", name: "Drone", team: "ally", isSummon: true },
        { x: 10, y: 0, z: 10 },
        { x: 0, y: 0, z: 0 },
      );
      standee.setSelected(true);

      // Intro slide + position lerp active initially
      assert.equal(standee.hasTransientAnimation(), true);
      assert.equal(standee.hasAmbientAnimation(), true);
      assert.equal(standee.hasActiveAnimation(), true);

      // Advance 1.0s at 60fps so intro + position lerp finish
      for (let i = 0; i < 60; i++) {
        standee.update(1 / 60, i / 60, { x: 0, z: 50 }, true);
      }

      assert.equal(standee.hasTransientAnimation(), false);
      assert.equal(standee.hasAmbientAnimation(), true);
      assert.equal(standee.hasActiveAnimation(false), false);
      assert.equal(standee.hasActiveAnimation(), false);
      assert.equal(standee.hasActiveAnimation(true), true);

      // Transient hit flash reactivates transient flag, then settles
      standee.triggerHitFlash();
      assert.equal(standee.hasTransientAnimation(), true);
      assert.equal(standee.hasActiveAnimation(false), true);
      for (let i = 0; i < 30; i++) {
        standee.update(1 / 60, 2 + i / 60, { x: 0, z: 50 }, false);
      }
      assert.equal(standee.hasTransientAnimation(), false);

      // With animateAmbient = false, hover bob and reticle scale remain static
      standee.update(1 / 60, 5.0, { x: 0, z: 50 }, false);
      const y1 = standee.group.children[1].position.y;
      standee.update(1 / 60, 5.4, { x: 0, z: 50 }, false);
      const y2 = standee.group.children[1].position.y;
      assert.equal(y1, y2);

      standee.dispose();
    } finally {
      globalThis.document = prevDocument;
    }
  });
});

describe("CombatScene3DController idle gating", () => {
  it("returns hasActiveAnimations() === false within 1s when paused or combat finishes, and resumes on unpause or new event", () => {
    const prevDocument = globalThis.document;
    globalThis.document = createMockDocument().document;
    try {
      const { CombatScene3DController } = controllerMod;
      const camera = new PerspectiveCamera(50, 1, 1, 2000);
      camera.position.set(0, 80, 120);
      const anchor = { originX: 0, originZ: 0, yawRad: 0 };
      const { battleLog, ev1, ev2 } = makeBattleLog();

      let reducedMotion = false;
      const controller = new CombatScene3DController({
        isReducedMotion: () => reducedMotion,
      });

      // Mid-battle with playbackSpeed = 1
      controller.syncState({
        isCombat: true,
        battleLog,
        characterId: "ally-1",
        anchor,
        processedEvents: [ev1],
        displayEvents: [ev1],
        selectedUnitId: "enemy-1",
        playbackSpeed: 1,
      });
      for (let i = 0; i < 60; i++) {
        controller.update(1 / 60, i / 60, camera);
      }
      assert.equal(controller.hasActiveAnimations(), true);

      // Pause combat (playbackSpeed === 0): settles to false within 1s
      controller.syncState({
        isCombat: true,
        battleLog,
        characterId: "ally-1",
        anchor,
        processedEvents: [ev1],
        displayEvents: [ev1],
        selectedUnitId: "enemy-1",
        playbackSpeed: 0,
      });
      for (let i = 0; i < 60; i++) {
        controller.update(1 / 60, 2 + i / 60, camera);
      }
      assert.equal(controller.hasActiveAnimations(), false);

      // Resume playback (playbackSpeed = 1) -> immediately active again
      controller.syncState({
        isCombat: true,
        battleLog,
        characterId: "ally-1",
        anchor,
        processedEvents: [ev1],
        displayEvents: [ev1],
        selectedUnitId: "enemy-1",
        playbackSpeed: 1,
      });
      assert.equal(controller.hasActiveAnimations(), true);

      // All combat events processed -> active during VFX, then settles to false within 1s
      controller.syncState({
        isCombat: true,
        battleLog,
        characterId: "ally-1",
        anchor,
        processedEvents: [ev1, ev2],
        displayEvents: [ev2],
        selectedUnitId: "enemy-1",
        playbackSpeed: 1,
      });
      assert.equal(controller.hasActiveAnimations(), true);
      for (let i = 0; i < 60; i++) {
        controller.update(1 / 60, 4 + i / 60, camera);
      }
      assert.equal(controller.hasActiveAnimations(), false);

      // Reduced motion disables ambient loop even mid-battle
      reducedMotion = true;
      controller.syncState({
        isCombat: true,
        battleLog,
        characterId: "ally-1",
        anchor,
        processedEvents: [ev1],
        displayEvents: [],
        selectedUnitId: "enemy-1",
        playbackSpeed: 1,
      });
      for (let i = 0; i < 60; i++) {
        controller.update(1 / 60, 6 + i / 60, camera);
      }
      assert.equal(controller.hasActiveAnimations(), false);

      controller.dispose();
    } finally {
      globalThis.document = prevDocument;
    }
  });
});

describe("LockdownWarningPulseScheduler & MapGraphCanvas idle gating", () => {
  it("returns keepRunning === false in idle renderFrame and limits 10s idle renders to <= 2/sec (0 under reduced motion)", () => {
    const { createLockdownWarningPulseScheduler, LOCKDOWN_STATIC_ALPHA } =
      lockdownSchedulerMod;
    const { createOnDemandRenderScheduler } = renderSchedulerMod;

    const raf = createFakeRafQueue();
    const timers = createFakeTimerQueue(0);
    let hidden = false;
    let renderCount = 0;
    let lastAlpha = 0;

    const renderScheduler = createOnDemandRenderScheduler({
      onRender: (nowMs) => {
        renderCount += 1;
        lastAlpha = pulseScheduler.computeAlpha(nowMs);
        // Idle renderFrame with active lockdown warning does NOT force keepRunning = true
        return false;
      },
      isDocumentHidden: () => hidden,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    const pulseScheduler = createLockdownWarningPulseScheduler({
      requestRender: renderScheduler.requestRender,
      isDocumentHidden: () => hidden,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });

    pulseScheduler.sync({
      active: true,
      isCombat: false,
      reducedMotion: false,
      nowMs: 0,
    });

    // Initial render settles immediately with 0 pending rAF
    renderScheduler.requestRender();
    raf.flushNext(0);
    assert.equal(renderCount, 1);
    assert.equal(renderScheduler.isScheduled(), false);
    assert.equal(raf.pending.size, 0);
    assert.equal(pulseScheduler.hasTimer(), true);

    // Over 10 seconds of idle, timer fires at <= 2Hz and rAF never self-reschedules
    let idleRenders = 0;
    for (let t = 100; t <= 10000; t += 100) {
      timers.advanceTo(t);
      if (raf.pending.size > 0) {
        idleRenders += raf.flushNext(t);
        assert.equal(renderScheduler.isScheduled(), false);
      }
    }
    assert.ok(idleRenders > 0 && idleRenders <= 20);
    assert.equal(raf.maxConcurrent, 1);
    assert.equal(timers.maxConcurrent, 1);
    assert.ok(lastAlpha >= 0.15 && lastAlpha <= 0.78);

    // Visibility hidden pauses timer; visible resumes it
    hidden = true;
    pulseScheduler.pause();
    assert.equal(pulseScheduler.hasTimer(), false);
    hidden = false;
    pulseScheduler.resume();
    assert.equal(pulseScheduler.hasTimer(), true);

    // prefers-reduced-motion: 0 timers, 0 idle rAF calls over 10s, static alpha
    pulseScheduler.sync({
      active: true,
      isCombat: false,
      reducedMotion: true,
      nowMs: 10000,
    });
    assert.equal(pulseScheduler.hasTimer(), false);
    assert.equal(pulseScheduler.computeAlpha(12345), LOCKDOWN_STATIC_ALPHA);
    const rendersBeforeReducedIdle = renderCount;
    timers.advanceTo(20000);
    assert.equal(raf.pending.size, 0);
    assert.equal(renderCount, rendersBeforeReducedIdle);

    pulseScheduler.dispose();
    renderScheduler.dispose();
  });

  it("removes lockdownPulseActiveRef from MapGraphCanvas keepRunning", () => {
    const source = readFileSync(
      new URL("../src/components/field/MapGraphCanvas.tsx", import.meta.url),
      "utf8",
    );
    assert.match(source, /createLockdownWarningPulseScheduler/);
    assert.doesNotMatch(source, /lockdownPulseActiveRef/);
  });
});

describe("buildBuildingsResources FrontSide backface culling & outward CCW winding", () => {
  it("uses FrontSide material and guarantees outward/upward CCW geometric normals for all roof and wall triangles", () => {
    const { buildBuildingsResources } = geometryBuildersMod;

    // CW square, CCW square, concave L-shape (CW and CCW)
    const cwSquare = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ];
    const ccwSquare = [...cwSquare].reverse();
    const lShape = [
      { x: 40, y: 0 },
      { x: 70, y: 0 },
      { x: 70, y: 10 },
      { x: 50, y: 10 },
      { x: 50, y: 30 },
      { x: 40, y: 30 },
    ];
    const lShapeRev = [...lShape].reverse();

    const resources = buildBuildingsResources([
      makeBuilding(1, cwSquare, 30, false),
      makeBuilding(2, ccwSquare, 25, true),
      makeBuilding(3, lShape, 40, false),
      makeBuilding(4, lShapeRev, 35, true),
    ]);

    assert.equal(resources.solidMesh.material.side, FrontSide);

    const posAttr = resources.solidMesh.geometry.getAttribute("position");
    const normAttr = resources.solidMesh.geometry.getAttribute("normal");
    assert.ok(posAttr.count > 0 && posAttr.count % 3 === 0);

    const v0 = new Vector3();
    const v1 = new Vector3();
    const v2 = new Vector3();
    const e1 = new Vector3();
    const e2 = new Vector3();
    const geoNormal = new Vector3();
    const storedNormal = new Vector3();

    for (let i = 0; i < posAttr.count; i += 3) {
      v0.fromBufferAttribute(posAttr, i);
      v1.fromBufferAttribute(posAttr, i + 1);
      v2.fromBufferAttribute(posAttr, i + 2);
      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      geoNormal.crossVectors(e1, e2);
      storedNormal.fromBufferAttribute(normAttr, i);

      assert.ok(
        geoNormal.lengthSq() > 1e-8,
        `Triangle at vertex ${i} should be non-degenerate`,
      );
      assert.ok(
        geoNormal.dot(storedNormal) > 0,
        `Triangle at vertex ${i} geometric normal (${geoNormal.toArray()}) must align with outward normal (${storedNormal.toArray()})`,
      );
      // Roof triangles must specifically point +Y
      if (storedNormal.y > 0.5) {
        assert.ok(geoNormal.y > 0, `Roof triangle at vertex ${i} must face +Y`);
      }
    }

    resources.dispose();
  });
});

describe("createFogOfWarOverlay3D 256x256 texture & central-hole RingGeometry", () => {
  it("creates a 256x256 texture and a RingGeometry with a central opening preserving BUILDING_SCAN_RADIUS gradient", () => {
    const prevDocument = globalThis.document;
    const mockDom = createMockDocument();
    globalThis.document = mockDom.document;
    try {
      const { createFogOfWarOverlay3D } = tacticalOverlaysMod;
      const { BUILDING_SCAN_RADIUS } = typesMod;

      const fog = createFogOfWarOverlay3D();

      // 256x256 canvas texture (<= 256KB RGBA)
      assert.equal(mockDom.canvases.length, 1);
      assert.equal(mockDom.canvases[0].width, 256);
      assert.equal(mockDom.canvases[0].height, 256);
      assert.ok(256 * 256 * 4 <= 256 * 1024);

      // RingGeometry with central hole (no vertices inside innerRadius)
      assert.ok(fog.mesh.geometry instanceof RingGeometry);
      const { innerRadius, outerRadius } = fog.mesh.geometry.parameters;
      assert.ok(innerRadius > 0);
      assert.equal(outerRadius, 2000);

      const posAttr = fog.mesh.geometry.getAttribute("position");
      assert.ok(posAttr.count > 0);
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const z = posAttr.getZ(i);
        const r = Math.hypot(x, z);
        assert.ok(
          r >= innerRadius - 1e-3,
          `Vertex ${i} at radius ${r} should not fall inside central hole (< ${innerRadius})`,
        );
      }

      // Gradient aligned to BUILDING_SCAN_RADIUS * 1.75
      assert.equal(mockDom.gradients.length, 1);
      const grad = mockDom.gradients[0];
      const expectedGradEndTexRadius =
        Math.round(BUILDING_SCAN_RADIUS * 1.75) * (128 / 2000);
      assert.ok(Math.abs(grad.r1 - expectedGradEndTexRadius) < 1e-6);
      assert.deepEqual(
        grad.stops.map((s) => s.offset),
        [0, 0.34, 0.57, 0.86, 1],
      );

      fog.dispose();
    } finally {
      globalThis.document = prevDocument;
    }
  });
});
