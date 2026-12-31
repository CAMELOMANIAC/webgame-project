import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { createStore } from "jotai";

import { createTestViteServer } from "./helpers/createTestViteServer.mjs";

let vite;

before(async () => {
  vite = await createTestViteServer();
});

after(async () => {
  await vite?.close();
});

describe("combatPlaybackResetAtom & marketSearch split", () => {
  test("combatProjectionAtom and clearCombatPlaybackStateAtom are single shared instances", async () => {
    const resetMod = await vite.ssrLoadModule(
      "/src/atoms/combatPlaybackResetAtom.ts",
    );
    const projectionMod = await vite.ssrLoadModule(
      "/src/atoms/combatProjectionAtom.ts",
    );

    assert.equal(
      resetMod.combatProjectionAtom,
      projectionMod.combatProjectionAtom,
      "combatProjectionAtom must be a single shared Jotai atom instance",
    );
    assert.equal(
      resetMod.clearCombatPlaybackStateAtom,
      projectionMod.clearCombatPlaybackStateAtom,
      "clearCombatPlaybackStateAtom must be a single shared Jotai atom instance",
    );
  });

  test("clearCombatPlaybackStateAtom resets all 7 combat playback atoms to exact initial values", async () => {
    const resetMod = await vite.ssrLoadModule(
      "/src/atoms/combatPlaybackResetAtom.ts",
    );
    const globalMod = await vite.ssrLoadModule("/src/atoms/globalAtom.ts");
    const emptyTimelineMod = await vite.ssrLoadModule(
      "/src/utils/emptyBattleTimelineIndex.ts",
    );
    const timelineMod = await vite.ssrLoadModule(
      "/src/utils/battleTimelineIndex.ts",
    );
    const projectionUtilMod = await vite.ssrLoadModule(
      "/src/utils/combatProjection.ts",
    );

    assert.equal(
      timelineMod.EMPTY_BATTLE_TIMELINE_INDEX,
      emptyTimelineMod.EMPTY_BATTLE_TIMELINE_INDEX,
      "battleTimelineIndex.ts must reuse EMPTY_BATTLE_TIMELINE_INDEX",
    );

    const store = createStore();
    const dummyEvent = {
      id: "ev-1",
      type: "DEATH",
      actorId: "p-1",
      timestamp: 3,
    };
    const dummyLog = {
      winnerTeamId: "team-1",
      initialState: { players: [] },
      timeline: [{ timestamp: 3, events: [dummyEvent] }],
    };

    store.set(globalMod.battleLogAtom, dummyLog);
    store.set(globalMod.flattenedTimelineAtom, [dummyEvent]);
    store.set(
      globalMod.battleTimelineIndexAtom,
      timelineMod.buildBattleTimelineIndex(dummyLog).timelineIndex,
    );
    store.set(globalMod.currentTimeAtom, 42);
    store.set(globalMod.displayEventsAtom, [dummyEvent]);
    store.set(globalMod.processedEventsAtom, [dummyEvent]);
    store.set(resetMod.combatProjectionAtom, {
      ...resetMod.createEmptyCombatProjectionState(),
      primaryPlayerId: "p-1",
      retreatGauge: 75,
      nextSequence: 9,
    });

    store.set(resetMod.clearCombatPlaybackStateAtom);

    assert.equal(store.get(globalMod.battleLogAtom), null);
    assert.deepEqual(store.get(globalMod.flattenedTimelineAtom), []);
    assert.equal(
      store.get(globalMod.battleTimelineIndexAtom),
      emptyTimelineMod.EMPTY_BATTLE_TIMELINE_INDEX,
    );
    assert.equal(store.get(globalMod.currentTimeAtom), 0);
    assert.deepEqual(store.get(globalMod.displayEventsAtom), []);
    assert.deepEqual(store.get(globalMod.processedEventsAtom), []);

    const clearedProjection = store.get(resetMod.combatProjectionAtom);
    const expectedEmpty = projectionUtilMod.createInitialCombatProjection(null);
    assert.deepEqual(clearedProjection, expectedEmpty);
  });

  test("marketListing re-exports the exact validateMarketSearch from marketSearch", async () => {
    const searchMod = await vite.ssrLoadModule("/src/utils/marketSearch.ts");
    const listingMod = await vite.ssrLoadModule("/src/utils/marketListing.ts");

    assert.equal(
      listingMod.validateMarketSearch,
      searchMod.validateMarketSearch,
    );
    assert.deepEqual(
      searchMod.validateMarketSearch({
        q: "  전술 단검  ",
        category: "EQUIPMENT",
        tab: "SELL",
      }),
      {
        q: "전술 단검",
        category: "EQUIPMENT",
        tab: "SELL",
      },
    );
  });
});
