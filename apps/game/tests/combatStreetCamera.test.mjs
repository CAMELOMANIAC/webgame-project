import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { PerspectiveCamera, Vector3 } from "three";
import { createServer } from "vite";

const gameRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const ANCHOR = { originX: 120, originZ: -40, yawRad: 0.7 };
const STILL = {
  offsetX: 0,
  offsetZ: 0,
  zoomMultiplier: 1,
  shakeX: 0,
  shakeY: 0,
};
const MAP_STATE = {
  targetX: 100,
  targetZ: -60,
  distance: 366,
  pitch: 0.9,
  yaw: -2.6,
};
const VIEWPORT = { width: 390, height: 844 };
/** 이름 카드의 최대 폭 (글자 82px + 좌우 여백 12px) */
const MAX_CARD_WIDTH = 94;

let viteServer;
let cameraMod;
let formationMod;
let directionMod;
let mapCameraMod;
let rtreeMod;

before(async () => {
  viteServer = await createServer({
    root: gameRoot,
    logLevel: "error",
    resolve: {
      alias: {
        "@webgame/types": resolve(
          gameRoot,
          "../../packages/types/src/index.ts",
        ),
      },
    },
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    optimizeDeps: { noDiscovery: true },
  });
  const load = (path) => viteServer.ssrLoadModule(path);
  cameraMod = await load("/src/utils/combat3d/combatCamera.ts");
  formationMod = await load("/src/utils/combat3d/formation.ts");
  directionMod = await load("/src/utils/combat3d/streetDirection.ts");
  mapCameraMod = await load("/src/utils/map3d/cameraController.ts");
  rtreeMod = await load("/src/utils/rtreeCulling.ts");
});

after(async () => {
  await viteServer?.close();
});

function createCamera() {
  return new PerspectiveCamera(42, VIEWPORT.width / VIEWPORT.height, 1, 6000);
}

/** 전투 좌표를 실제 씬과 같은 배율로 줄여 화면 px로 투영한다. */
function projectToNdc(camera, slot) {
  const k = cameraMod.COMBAT_WORLD_SCALE;
  const world = new Vector3(
    ANCHOR.originX + (slot.x - ANCHOR.originX) * k,
    slot.y * k,
    ANCHOR.originZ + (slot.z - ANCHOR.originZ) * k,
  );
  return world.project(camera);
}

function projectToScreen(camera, slot) {
  const ndc = projectToNdc(camera, slot);
  return {
    x: ((ndc.x + 1) / 2) * VIEWPORT.width,
    y: ((1 - ndc.y) / 2) * VIEWPORT.height,
  };
}

function makeBattleLog(enemyCount) {
  const player = (id, teamId) => ({ id, teamId, name: id });
  return {
    initialState: {
      players: [
        player("me", "a"),
        ...Array.from({ length: enemyCount }, (_, i) => player(`e${i}`, "b")),
      ],
    },
  };
}

describe("눈높이 전투 카메라", () => {
  it("좌우로 기울지 않고 앵커의 도로 방향을 바라본다", () => {
    const camera = createCamera();
    cameraMod.applyCombatCamera(camera, ANCHOR, STILL, VIEWPORT.height);

    const forward = camera.getWorldDirection(new Vector3());
    const { fwdX, fwdZ } = mapCameraMod.yawToForwardXZ(ANCHOR.yawRad);
    const horizontal = Math.hypot(forward.x, forward.z);
    assert.ok(Math.abs(forward.x / horizontal - fwdX) < 1e-6);
    assert.ok(Math.abs(forward.z / horizontal - fwdZ) < 1e-6);
    assert.ok(Math.asin(-forward.y) < 0.25);

    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    assert.ok(Math.abs(right.y) < 1e-6);
    assert.ok(camera.position.y < 3);
  });

  it("낮은 화면에서는 적의 이름 카드가 생존자 위로 올라온다", () => {
    for (const height of [640, 740, 844, 932]) {
      const camera = new PerspectiveCamera(42, 360 / height, 1, 6000);
      cameraMod.applyCombatCamera(camera, ANCHOR, STILL, height);
      const [slot] = formationMod
        .computeCombatFormation(ANCHOR, makeBattleLog(1), "me", [], new Set())
        .values();
      // 카드 아래쪽은 발보다 9.4만큼 낮다.
      const ndcY = projectToNdc(camera, { ...slot, y: -9.4 }).y;
      const cardBottom = ((1 - ndcY) / 2) * height;
      const survivorTop = height - 232 - height * 0.236;
      assert.ok(
        cardBottom <= survivorTop + 4,
        `${height}: ${cardBottom} / ${survivorTop}`,
      );
    }
  });

  it("전환을 시작하고 끝낼 때 지도 카메라와 전투 카메라의 시점이 이어진다", () => {
    const mapCamera = createCamera();
    mapCameraMod.applyCameraStateToPerspectiveCamera(mapCamera, MAP_STATE);
    const camera = createCamera();
    cameraMod.applyCombatCamera(camera, ANCHOR, STILL, VIEWPORT.height, {
      mapState: MAP_STATE,
      amount: 0,
    });
    assert.ok(camera.position.distanceTo(mapCamera.position) < 1e-6);
    assert.ok(camera.quaternion.angleTo(mapCamera.quaternion) < 1e-6);
    assert.ok(Math.abs(camera.fov - mapCamera.fov) < 1e-6);

    const street = createCamera();
    cameraMod.applyCombatCamera(street, ANCHOR, STILL, VIEWPORT.height);
    cameraMod.applyCombatCamera(camera, ANCHOR, STILL, VIEWPORT.height, {
      mapState: MAP_STATE,
      amount: 0.9999,
    });
    assert.ok(camera.position.distanceTo(street.position) < 0.1);

    cameraMod.restoreMapCameraProjection(camera);
    assert.equal(camera.fov, mapCameraMod.CAMERA_FOV_DEG);
    assert.equal(camera.near, 1);
  });

  it("전환은 끝나면 멈추고, 움직임 줄이기에서는 바로 끝난다", () => {
    const view = cameraMod.createCombatViewTransition();
    assert.equal(view.setCombat(true, 0, false), true);
    assert.equal(view.setCombat(true, 100, false), false);
    const middle = view.update(400);
    assert.ok(middle > 0 && middle < 1);
    assert.equal(view.update(5000), 1);
    assert.equal(view.isActive(), false);

    view.setCombat(false, 5000, true);
    assert.equal(view.isActive(), false);
    assert.equal(view.update(5000), 0);
  });
});

describe("전투 유닛 배치", () => {
  for (const enemyCount of [1, 2, 3]) {
    it(`적 ${enemyCount}명의 이름 카드가 화면 안에서 서로 겹치지 않는다`, () => {
      const camera = createCamera();
      cameraMod.applyCombatCamera(camera, ANCHOR, STILL, VIEWPORT.height);
      const formation = formationMod.computeCombatFormation(
        ANCHOR,
        makeBattleLog(enemyCount),
        "me",
        [],
        new Set(),
      );
      const xs = [...formation.values()]
        .map((slot) => projectToScreen(camera, slot).x)
        .sort((a, b) => a - b);

      assert.equal(xs.length, enemyCount);
      assert.ok(xs[0] - MAX_CARD_WIDTH / 2 >= 0);
      assert.ok(xs.at(-1) + MAX_CARD_WIDTH / 2 <= VIEWPORT.width);
      for (let i = 1; i < xs.length; i++) {
        assert.ok(xs[i] - xs[i - 1] >= MAX_CARD_WIDTH);
      }
    });
  }

  it("아군 소환수가 넷까지 나와도 이름 카드가 서로, 그리고 적과 겹치지 않는다", () => {
    const camera = createCamera();
    cameraMod.applyCombatCamera(camera, ANCHOR, STILL, VIEWPORT.height);
    const summons = Array.from({ length: 4 }, (_, i) => ({
      id: `s${i}`,
      teamId: "a",
      summonerId: "me",
    }));
    const cards = [
      ...formationMod
        .computeCombatFormation(
          ANCHOR,
          makeBattleLog(1),
          "me",
          summons,
          new Set(),
        )
        .values(),
    ].map((slot) => projectToScreen(camera, { ...slot, y: slot.y - 5.2 }));

    for (const [i, card] of cards.entries()) {
      assert.ok(card.x >= MAX_CARD_WIDTH / 2 - 8);
      assert.ok(card.x <= VIEWPORT.width - MAX_CARD_WIDTH / 2 + 8);
      for (const other of cards.slice(i + 1)) {
        assert.ok(
          Math.abs(card.x - other.x) >= MAX_CARD_WIDTH - 4 ||
            Math.abs(card.y - other.y) >= 41,
          JSON.stringify([card, other]),
        );
      }
    }
  });

  it("적이 많거나 소환수가 나와도 같은 자리에 겹쳐 세우지 않는다", () => {
    const summons = Array.from({ length: 4 }, (_, i) => ({
      id: `s${i}`,
      teamId: i % 2 === 0 ? "b" : "a",
      summonerId: i % 2 === 0 ? "e0" : "me",
    }));
    for (const enemyCount of [1, 2, 3, 4, 6]) {
      const slots = [
        ...formationMod
          .computeCombatFormation(
            ANCHOR,
            makeBattleLog(enemyCount),
            "me",
            summons,
            new Set(),
          )
          .values(),
      ];
      assert.equal(slots.length, enemyCount + summons.length);
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          const gap = Math.hypot(
            slots[i].x - slots[j].x,
            slots[i].z - slots[j].z,
          );
          assert.ok(gap > 15, `${enemyCount}명: ${i}-${j} 간격 ${gap}`);
        }
      }
    }
  });
});

describe("전투가 바라볼 도로 방향", () => {
  const box = (id, minX, minY, maxX, maxY) => ({
    id,
    coordinates: [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY },
    ],
  });
  const buildTree = (buildings) =>
    rtreeMod.createRTreeIndex(buildings, (item) => ({
      minX: Math.min(...item.coordinates.map((c) => c.x)),
      minY: Math.min(...item.coordinates.map((c) => c.y)),
      maxX: Math.max(...item.coordinates.map((c) => c.x)),
      maxY: Math.max(...item.coordinates.map((c) => c.y)),
    })).tree;

  it("앞이 막힌 길 대신 트인 길을 고른다", () => {
    const yaw = directionMod.chooseStreetYaw({
      origin: { x: 0, y: 0 },
      preferredYaw: 0,
      roadYaws: [0, Math.PI / 2],
      // 북쪽(-Z) 바로 앞을 막는 건물
      buildingsRTree: buildTree([box(1, -10, -12, 10, -6)]),
      ignoredBuildingId: null,
    });
    assert.equal(yaw, Math.PI / 2);
  });

  it("조건이 같으면 이동하던 방향을 유지하고, 도로가 없으면 그대로 둔다", () => {
    const options = {
      origin: { x: 0, y: 0 },
      preferredYaw: Math.PI / 2 - 0.1,
      buildingsRTree: buildTree([]),
      ignoredBuildingId: null,
    };
    assert.equal(
      directionMod.chooseStreetYaw({
        ...options,
        roadYaws: [-Math.PI / 2, Math.PI / 2],
      }),
      Math.PI / 2,
    );
    assert.equal(
      directionMod.chooseStreetYaw({ ...options, roadYaws: [] }),
      options.preferredYaw,
    );
  });

  it("지점을 지나는 도로만 양방향으로 모은다", () => {
    const nodes = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 50 },
      { x: 10, y: 50 },
    ];
    const yaws = directionMod.collectRoadYaws({ x: 5, y: 0 }, nodes, [
      { source: 0, target: 1 },
      { source: 2, target: 3 },
    ]);
    assert.deepEqual(yaws, [Math.PI / 2, Math.PI * 1.5]);
  });
});
