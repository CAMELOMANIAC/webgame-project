import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createStore, Provider } from "jotai";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "..");

function createStubCanvasContext() {
  return {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineJoin: "miter",
    lineCap: "butt",
    shadowColor: "",
    shadowBlur: 0,
    textAlign: "left",
    textBaseline: "alphabetic",
    clearRect() {},
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    quadraticCurveTo() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    fillText() {},
    strokeText() {},
    translate() {},
    rotate() {},
    measureText(text) {
      return { width: String(text).length * 10 };
    },
  };
}

/** Minimal DOM container for mounting React 19 createRoot + Three.js CanvasTexture in Node */
function createMinimalDomEnvironment() {
  const doc = {
    nodeType: 9,
    createElement(tag) {
      if (String(tag).toLowerCase() === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext() {
            return createStubCanvasContext();
          },
        };
      }
      return createElementNode(tag.toUpperCase());
    },
    createTextNode(text) {
      return {
        nodeType: 3,
        nodeValue: String(text),
        parentNode: null,
        ownerDocument: doc,
      };
    },
    createComment(text) {
      return {
        nodeType: 8,
        data: String(text),
        parentNode: null,
        ownerDocument: doc,
      };
    },
    addEventListener() {},
    removeEventListener() {},
    activeElement: null,
    defaultView: null,
  };

  function createElementNode(tagName) {
    const node = {
      nodeType: 1,
      tagName,
      nodeName: tagName,
      namespaceURI: "http://www.w3.org/1999/xhtml",
      ownerDocument: doc,
      parentNode: null,
      childNodes: [],
      style: {},
      attributes: new Map(),
      get firstChild() {
        return this.childNodes[0] ?? null;
      },
      get lastChild() {
        return this.childNodes[this.childNodes.length - 1] ?? null;
      },
      setAttribute(name, value) {
        this.attributes.set(name, String(value));
      },
      removeAttribute(name) {
        this.attributes.delete(name);
      },
      appendChild(child) {
        child.parentNode = this;
        this.childNodes.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = this;
        const idx = this.childNodes.indexOf(ref);
        if (idx === -1) this.childNodes.push(child);
        else this.childNodes.splice(idx, 0, child);
        return child;
      },
      removeChild(child) {
        const idx = this.childNodes.indexOf(child);
        if (idx !== -1) this.childNodes.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      addEventListener() {},
      removeEventListener() {},
      set textContent(val) {
        this.childNodes.length = 0;
        if (val !== "") {
          this.appendChild(doc.createTextNode(val));
        }
      },
    };
    return node;
  }

  const container = createElementNode("DIV");
  doc.body = container;
  doc.documentElement = container;

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevIFrame = globalThis.HTMLIFrameElement;
  const prevNode = globalThis.Node;

  globalThis.window = globalThis;
  globalThis.document = doc;
  if (!globalThis.HTMLIFrameElement) {
    globalThis.HTMLIFrameElement = class HTMLIFrameElement {};
  }
  doc.defaultView = globalThis;
  globalThis.Node = {
    ELEMENT_NODE: 1,
    TEXT_NODE: 3,
    COMMENT_NODE: 8,
    DOCUMENT_NODE: 9,
  };

  return {
    container,
    cleanup() {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
      if (prevDocument === undefined) delete globalThis.document;
      else globalThis.document = prevDocument;
      if (prevIFrame === undefined) delete globalThis.HTMLIFrameElement;
      else globalThis.HTMLIFrameElement = prevIFrame;
      if (prevNode === undefined) delete globalThis.Node;
      else globalThis.Node = prevNode;
    },
  };
}

function makeWeapon(id, name, tags = []) {
  return {
    id,
    name,
    damage: 15,
    staminaCost: 5,
    cooldownTicks: 3,
    castTicks: 0,
    weight: 4,
    tags,
    currentCooldown: 0,
    use: () => [],
    value: 100,
  };
}

function makeUnit(id, name, teamId, options = {}) {
  return {
    id,
    name,
    teamId,
    hp: 100,
    maxHp: 100,
    shield: 0,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    weight: 10,
    maxWeight: 50,
    time: 0,
    currentWeaponIndex: 0,
    weapons: [
      makeWeapon(`${id}-w0`, `${name} Blade`, ["MELEE", "SLASH"]),
      makeWeapon(`${id}-w1`, `${name} Rifle`, ["RANGED", "SNIPE"]),
      null,
      null,
      null,
      null,
    ],
    ...(options.summonerId ? { summonerId: options.summonerId } : {}),
  };
}

function makeBattleLog(id, players) {
  return {
    id,
    seed: 1,
    initialState: {
      players,
    },
    timeline: [],
    winnerTeamId: null,
  };
}

function referenceFocusedUnitId(
  processedEvents,
  aliveIds,
  formation,
  selectedUnitId,
) {
  if (selectedUnitId && aliveIds.has(selectedUnitId)) {
    return selectedUnitId;
  }
  for (let i = processedEvents.length - 1; i >= 0; i--) {
    const ev = processedEvents[i];
    if ("actorId" in ev && aliveIds.has(ev.actorId)) {
      return ev.actorId;
    }
    if ("targetId" in ev && aliveIds.has(ev.targetId)) {
      return ev.targetId;
    }
  }
  for (const [id, slot] of formation.entries()) {
    if (!slot.isAlly) {
      return id;
    }
  }
  return null;
}

function createIndexAccessCounterProxy(arr, counter) {
  return new Proxy(arr, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && /^\d+$/.test(prop)) {
        counter.reads += 1;
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

const DEFAULT_ANCHOR = { originX: 10, originZ: 20, yawRad: 0.4 };

let viteServer;
let controllerModule;
let formationModule;
let hookModule;
let globalAtomModule;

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

  controllerModule = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/combatSceneController.ts",
  );
  formationModule = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/formation.ts",
  );
  hookModule = await viteServer.ssrLoadModule(
    "/src/utils/combat3d/useCombatSceneStoreSync.ts",
  );
  globalAtomModule = await viteServer.ssrLoadModule("/src/atoms/globalAtom.ts");
});

after(async () => {
  if (viteServer) {
    await viteServer.close();
  }
});

test("CombatScene3DController.syncState는 E개 이벤트를 1개씩 누적 전달할 때 정확히 O(E) 순회로 처리한다", () => {
  const dom = createMinimalDomEnvironment();
  try {
    const { CombatScene3DController } = controllerModule;
    const player = makeUnit("p1", "Player", "team-a");
    const enemy = makeUnit("e1", "Enemy", "team-b");

    const runIncrementalSeries = (eventCount) => {
      const battleLog = makeBattleLog(`bench-${eventCount}`, [player, enemy]);
      const controller = new CombatScene3DController();
      const counter = { reads: 0 };
      const events = [];

      const startMs = performance.now();
      for (let i = 0; i < eventCount; i++) {
        const ev =
          i % 2 === 0
            ? {
                id: `ev-${i}`,
                timestamp: i,
                type: "ATTACK",
                actorId: "p1",
                targetId: "e1",
                weaponIndex: 0,
              }
            : {
                id: `ev-${i}`,
                timestamp: i,
                type: "DAMAGE",
                actorId: "p1",
                targetId: "e1",
                amount: 1,
                isCritical: false,
              };
        events.push(ev);
        const proxied = createIndexAccessCounterProxy(events, counter);
        controller.syncState({
          isCombat: true,
          battleLog,
          characterId: "p1",
          anchor: DEFAULT_ANCHOR,
          processedEvents: proxied,
          displayEvents: [ev],
          selectedUnitId: null,
          playbackSpeed: 1,
        });
      }
      const elapsedMs = performance.now() - startMs;
      controller.dispose();
      return { reads: counter.reads, elapsedMs };
    };

    const small = runIncrementalSeries(200);
    const large = runIncrementalSeries(1000);

    // 매 틱 1개씩 누적 전달 시 인덱스 접근 횟수는 정확히 E (O(E²)=E*(E+1)/2가 아님)
    assert.equal(small.reads, 200);
    assert.equal(large.reads, 1000);
    assert.equal(large.reads / small.reads, 5);
  } finally {
    dom.cleanup();
  }
});

test("CombatScene3DController.syncState는 SUMMON/DEATH/포커스 우선순위/시그널/battleLog 교체 및 배열 축소 복구를 정확히 처리한다", () => {
  const dom = createMinimalDomEnvironment();
  try {
    const { CombatScene3DController } = controllerModule;
    const { computeCombatFormation } = formationModule;
    const signals = [];
    const controller = new CombatScene3DController({
      onForegroundSignal: (type) => signals.push(type),
    });

    const p1 = makeUnit("p1", "Player", "team-a");
    const e1 = makeUnit("e1", "Raider A", "team-b");
    const e2 = makeUnit("e2", "Raider B", "team-b");
    const drone = makeUnit("s1", "Ally Drone", "team-a", { summonerId: "p1" });
    const battle1 = makeBattleLog("battle-1", [p1, e1, e2]);

    const processed = [];

    const syncTick = (nextEvent, selectedUnitId = null, log = battle1) => {
      if (nextEvent) processed.push(nextEvent);
      controller.syncState({
        isCombat: true,
        battleLog: log,
        characterId: "p1",
        anchor: DEFAULT_ANCHOR,
        processedEvents: processed,
        displayEvents: nextEvent ? [nextEvent] : [],
        selectedUnitId,
        playbackSpeed: 1,
      });

      const deadIds = new Set();
      const summons = [];
      for (const ev of processed) {
        if (ev.type === "DEATH") deadIds.add(ev.playerId);
        if (ev.type === "SUMMON") summons.push(ev.combatant);
      }
      const formation = computeCombatFormation(
        DEFAULT_ANCHOR,
        log,
        "p1",
        summons,
        deadIds,
      );
      const expectedFocus = referenceFocusedUnitId(
        processed,
        new Set(formation.keys()),
        formation,
        selectedUnitId,
      );

      // 선택된 스탠디(reticleSprite.visible)가 기준 구현과 정확히 일치하는지 검증
      for (const [id, standee] of controller.standees.entries()) {
        const shouldBeSelected = id === expectedFocus && !deadIds.has(id);
        assert.equal(
          standee.reticleSprite.visible,
          shouldBeSelected,
          `unit ${id} selection mismatch (expectedFocus=${expectedFocus})`,
        );
      }
    };

    // 1. 초기 상태: 첫 번째 적(e1)에 포커스
    syncTick(null, null);
    assert.equal(controller.standees.has("e1"), true);
    assert.equal(controller.standees.has("e2"), true);

    // 2. 플레이어가 e2를 공격 -> LUNGE 시그널 + e2 포커스
    syncTick({
      id: "ev-1",
      timestamp: 1,
      type: "ATTACK",
      actorId: "p1",
      targetId: "e2",
      weaponIndex: 0,
    });
    assert.deepEqual(signals, ["LUNGE"]);

    // 3. 소환수 등장 -> s1 스탠디 생성 + unitById 등록
    syncTick({
      id: "ev-2",
      timestamp: 2,
      type: "SUMMON",
      combatant: drone,
    });
    assert.equal(controller.standees.has("s1"), true);

    // 4. 소환수 공격 -> unitById 조회 및 s1 포커스
    syncTick({
      id: "ev-3",
      timestamp: 3,
      type: "ATTACK",
      actorId: "s1",
      targetId: "e1",
      weaponIndex: 0,
    });

    // 5. 명시적 selectedUnitId가 최우선
    syncTick(null, "e1");

    // 6. e2 사망 + 플레이어 피격 -> deadIds 반영 및 HIT 시그널
    syncTick({
      id: "ev-4",
      timestamp: 4,
      type: "DEATH",
      playerId: "e2",
    });
    assert.equal(controller.deadIds.has("e2"), true);
    assert.equal(controller.standees.get("e2").isDead, true);

    const hitEvent = {
      id: "ev-5",
      timestamp: 5,
      type: "DAMAGE",
      actorId: "e1",
      targetId: "p1",
      amount: 12,
      isCritical: false,
    };
    syncTick(hitEvent);
    assert.deepEqual(signals, ["LUNGE", "HIT"]);

    // 동일 displayEvent 재전달 시 seenEventIds로 중복 시그널 방지
    controller.syncState({
      isCombat: true,
      battleLog: battle1,
      characterId: "p1",
      anchor: DEFAULT_ANCHOR,
      processedEvents: processed,
      displayEvents: [hitEvent],
      selectedUnitId: null,
      playbackSpeed: 1,
    });
    assert.deepEqual(signals, ["LUNGE", "HIT"]);

    // 7. 동일 battleLog에서 processedEvents 길이 축소(리셋) 시 증분 커서/캐시 재구축
    processed.length = 1;
    controller.syncState({
      isCombat: true,
      battleLog: battle1,
      characterId: "p1",
      anchor: DEFAULT_ANCHOR,
      processedEvents: processed,
      displayEvents: [],
      selectedUnitId: null,
      playbackSpeed: 1,
    });
    assert.equal(controller.lastProcessedIndex, 1);
    assert.equal(controller.deadIds.has("e2"), false);
    assert.equal(controller.summonedUnits.length, 0);
    assert.equal(controller.standees.get("e2").isDead, false);

    // 8. 새 battleLog 교체 시 전체 상태 초기화 후 인덱스 0부터 재구축
    const e3 = makeUnit("e3", "Boss", "team-b");
    const battle2 = makeBattleLog("battle-2", [p1, e3]);
    const battle2Events = [
      {
        id: "b2-ev-1",
        timestamp: 1,
        type: "DEATH",
        playerId: "p1",
      },
    ];
    controller.syncState({
      isCombat: true,
      battleLog: battle2,
      characterId: "p1",
      anchor: DEFAULT_ANCHOR,
      processedEvents: battle2Events,
      displayEvents: battle2Events,
      selectedUnitId: null,
      playbackSpeed: 2,
    });
    assert.equal(controller.standees.has("e1"), false);
    assert.equal(controller.standees.has("e3"), true);
    assert.equal(controller.lastProcessedIndex, 1);
    assert.deepEqual(signals, ["LUNGE", "HIT", "DEATH"]);

    // 9. reset() 호출 시 모든 증분 커서와 캐시 초기화
    controller.reset();
    assert.equal(controller.lastProcessedIndex, 0);
    assert.equal(controller.deadIds.size, 0);
    assert.equal(controller.summonedUnits.length, 0);
    assert.equal(controller.unitById.size, 0);
    assert.equal(controller.lastFocusRankByUnitId.size, 0);

    controller.dispose();
  } finally {
    dom.cleanup();
  }
});

test("React + Jotai: useCombatSceneStoreSync는 고빈도 전투 이벤트 업데이트 시 추가 React 렌더링 없이 syncState와 requestRender를 병합 호출하고 언마운트 시 구독을 해제한다", async () => {
  const dom = createMinimalDomEnvironment();
  try {
    const { useCombatSceneStoreSync } = hookModule;
    const { displayEventsAtom, processedEventsAtom } = globalAtomModule;

    const store = createStore();
    const battleLog = makeBattleLog("sim-battle", [
      makeUnit("p1", "Player", "team-a"),
      makeUnit("e1", "Enemy", "team-b"),
    ]);

    let renderCount = 0;
    const syncCalls = [];
    let renderRequestCount = 0;

    const fakeController = {
      syncState(params) {
        syncCalls.push(params);
      },
    };
    const anchor = { originX: 5, originZ: 15, yawRad: 0 };
    const requestRender = () => {
      renderRequestCount += 1;
    };

    function Harness(props) {
      renderCount += 1;
      useCombatSceneStoreSync({
        isSceneReady: props.isSceneReady,
        isCombat: props.isCombat,
        battleLog: props.battleLog,
        characterId: props.characterId,
        selectedUnitId: props.selectedUnitId,
        playbackSpeed: props.playbackSpeed,
        getController: () => fakeController,
        getAnchor: () => anchor,
        requestRender,
      });
      return React.createElement("div", null, `renders:${renderCount}`);
    }

    const root = createRoot(dom.container);

    // 1. isSceneReady=false일 때는 구독/동기화하지 않음
    flushSync(() => {
      root.render(
        React.createElement(
          Provider,
          { store },
          React.createElement(Harness, {
            isSceneReady: false,
            isCombat: true,
            battleLog,
            characterId: "p1",
            selectedUnitId: null,
            playbackSpeed: 1,
          }),
        ),
      );
    });
    assert.equal(renderCount, 1);
    assert.equal(syncCalls.length, 0);
    assert.equal(renderRequestCount, 0);

    store.set(displayEventsAtom, [
      {
        id: "ignored",
        timestamp: 0,
        type: "ATTACK",
        actorId: "p1",
        targetId: "e1",
        weaponIndex: 0,
      },
    ]);
    await Promise.resolve();
    assert.equal(syncCalls.length, 0);

    // 2. isSceneReady=true 전환 시 초기 1회 동기화
    flushSync(() => {
      root.render(
        React.createElement(
          Provider,
          { store },
          React.createElement(Harness, {
            isSceneReady: true,
            isCombat: true,
            battleLog,
            characterId: "p1",
            selectedUnitId: null,
            playbackSpeed: 1,
          }),
        ),
      );
    });
    assert.equal(renderCount, 2);
    assert.equal(syncCalls.length, 1);
    assert.equal(renderRequestCount, 1);

    // 3. 50틱 연속으로 displayEventsAtom + processedEventsAtom 동시 업데이트
    //    -> React 재렌더링 0회, 틱당 1회 병합 syncState + requestRender 호출
    const accumulated = [];
    for (let tick = 1; tick <= 50; tick++) {
      const ev = {
        id: `tick-${tick}`,
        timestamp: tick,
        type: "ATTACK",
        actorId: "p1",
        targetId: "e1",
        weaponIndex: 0,
      };
      accumulated.push(ev);
      store.set(displayEventsAtom, [ev]);
      store.set(processedEventsAtom, [...accumulated]);
      await Promise.resolve();
    }

    assert.equal(renderCount, 2, "전투 틱 중 React 추가 렌더링이 없어야 한다");
    assert.equal(syncCalls.length, 51, "초기 1회 + 50틱당 1회 병합 호출");
    assert.equal(renderRequestCount, 51);
    assert.equal(syncCalls.at(-1).processedEvents.length, 50);
    assert.equal(syncCalls.at(-1).displayEvents[0].id, "tick-50");

    // 4. 저빈도 상태(selectedUnitId, playbackSpeed) 변경 시 최신 인자로 즉시 동기화
    flushSync(() => {
      root.render(
        React.createElement(
          Provider,
          { store },
          React.createElement(Harness, {
            isSceneReady: true,
            isCombat: true,
            battleLog,
            characterId: "p1",
            selectedUnitId: "e1",
            playbackSpeed: 2,
          }),
        ),
      );
    });
    assert.equal(renderCount, 3);
    assert.equal(syncCalls.length, 52);
    assert.equal(syncCalls.at(-1).selectedUnitId, "e1");
    assert.equal(syncCalls.at(-1).playbackSpeed, 2);
    assert.equal(syncCalls.at(-1).processedEvents.length, 50);

    // 5. 언마운트 시 store.sub 구독이 모두 해제되어 이후 업데이트는 호출되지 않음
    flushSync(() => {
      root.unmount();
    });
    store.set(displayEventsAtom, []);
    store.set(processedEventsAtom, []);
    await Promise.resolve();
    assert.equal(syncCalls.length, 52);
    assert.equal(renderRequestCount, 52);
    await new Promise((r) => setTimeout(r, 0));
  } finally {
    dom.cleanup();
  }
});

test("MapGraphCanvas.tsx는 processedEventsAtom과 displayEventsAtom을 useAtomValue로 구독하지 않는다", () => {
  const source = readFileSync(
    resolve(gameRoot, "src/components/field/MapGraphCanvas.tsx"),
    "utf8",
  );
  assert.equal(
    /useAtomValue\s*\(\s*processedEventsAtom\s*\)/.test(source),
    false,
    "processedEventsAtom must not be subscribed via useAtomValue in MapGraphCanvas.tsx",
  );
  assert.equal(
    /useAtomValue\s*\(\s*displayEventsAtom\s*\)/.test(source),
    false,
    "displayEventsAtom must not be subscribed via useAtomValue in MapGraphCanvas.tsx",
  );
  assert.equal(
    /useCombatSceneStoreSync\s*\(/.test(source),
    true,
    "MapGraphCanvas.tsx must sync combat controller via useCombatSceneStoreSync",
  );
});
