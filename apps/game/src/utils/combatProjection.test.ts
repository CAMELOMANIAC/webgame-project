import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  BattleEvent,
  BattleLog,
  BattleLogEntry,
  PlayerState,
  StatusId,
} from "@webgame/types";
import { atom, createStore } from "jotai";
import { selectAtom } from "jotai/utils";

import {
  buildBattleTimelineIndex,
  getIndexedTickTransitionDuration,
} from "./battleTimelineIndex.ts";
import {
  applyBattleEventToProjection,
  type CombatProjectionState,
  createInitialCombatProjection,
  getSlotProjection,
  resolveAutoFocusedUnitId,
  resolveCombatWeaponSource,
} from "./combatProjection.ts";

function makeWeapon(
  id: string,
  name: string,
  cooldownTicks = 3,
  castTicks = 1,
) {
  return {
    id,
    name,
    damage: 18,
    staminaCost: 8,
    cooldownTicks,
    castTicks,
    weight: 4,
    tags: [],
    currentCooldown: 0,
    use: () => [],
    value: 100,
  };
}

function makePlayer(
  id: string,
  name: string,
  teamId: string,
  hp = 200,
  stamina = 100,
): PlayerState {
  return {
    id,
    name,
    teamId,
    hp,
    maxHp: hp,
    shield: 0,
    stamina,
    maxStamina: stamina,
    staminaRegen: 10,
    weight: 12,
    maxWeight: 60,
    time: 0,
    currentWeaponIndex: 0,
    weapons: [
      makeWeapon(`${id}-w0`, `${name} Rifle`, 4, 2),
      makeWeapon(`${id}-w1`, `${name} Blade`, 3, 0),
      makeWeapon(`${id}-w2`, `${name} Shield`, 5, 0),
      makeWeapon(`${id}-w3`, `${name} Emitter`, 4, 1),
      null,
      null,
    ],
  };
}

function legacyGetTickTransitionDuration(
  timeline: BattleEvent[],
  currentTime: number,
  cooldownEventId: string | undefined,
  isFirstCooldownTick: boolean,
): number {
  const tickEvents = timeline.filter((e) => e.timestamp === currentTime);
  const startIndex =
    isFirstCooldownTick && cooldownEventId
      ? Math.max(
          0,
          tickEvents.findIndex((e) => e.id === cooldownEventId),
        )
      : 0;

  let eventDelaySec = 0;
  for (let i = startIndex; i < tickEvents.length; i++) {
    const current = tickEvents[i];
    const next = tickEvents[i + 1];
    const isImmediate = current?.type === "DEATH" || next?.type === "DEATH";
    if (!isImmediate) {
      eventDelaySec += 0.25;
    }
  }

  return (isFirstCooldownTick ? 0 : 1) + eventDelaySec;
}

function referenceReduceBattleState(
  battleLog: BattleLog,
  processedEvents: BattleEvent[],
  characterId: string,
) {
  const primaryPlayer = battleLog.initialState.players[0]!;
  let playerHp = primaryPlayer.hp;
  let playerShield = primaryPlayer.shield ?? 0;
  let playerStamina = primaryPlayer.stamina;

  for (const event of processedEvents) {
    if (event.type === "SHIELD" && event.targetId === primaryPlayer.id) {
      playerShield = event.currentShield;
    }
    if (event.type === "DAMAGE" && event.targetId === primaryPlayer.id) {
      playerHp = event.remainingHp;
      playerShield = event.remainingShield ?? 0;
    }
    if (event.type === "HEAL" && event.targetId === primaryPlayer.id) {
      playerHp = event.remainingHp;
    }
    if (
      event.type === "STAMINA_CHANGE" &&
      event.playerId === primaryPlayer.id
    ) {
      playerStamina = event.currentStamina;
    }
  }

  const retreatGauge = processedEvents.reduce(
    (value, event) =>
      event.type === "DAMAGE" ? (event.retreatGauge ?? value) : value,
    0,
  );

  const summonedPlayers = processedEvents
    .filter((e): e is BattleEvent & { type: "SUMMON" } => e.type === "SUMMON")
    .map((e) => e.combatant);

  const seen = new Set<string>();
  const allUniqueUnits = [
    ...battleLog.initialState.players,
    ...summonedPlayers,
  ].filter((combatant) => {
    if (seen.has(combatant.id)) return false;
    seen.add(combatant.id);
    return true;
  });

  const selfPlayer = battleLog.initialState.players.find(
    (p) => p.id === characterId,
  );

  const unitTelemetry = new Map<
    string,
    {
      hp: number;
      shield: number;
      isDead: boolean;
      activeStatuses: [StatusId, number][];
      castingSlots: number[];
    }
  >();

  for (const combatant of allUniqueUnits) {
    let hp = combatant.hp;
    let shield = combatant.shield ?? 0;
    let isDead = combatant.hp <= 0;
    const castingSlots = new Set<number>();
    const statuses: Partial<Record<StatusId, number>> = {};

    for (const event of processedEvents) {
      if (event.type === "SHIELD" && event.targetId === combatant.id) {
        shield = event.currentShield;
      }
      if (event.type === "DAMAGE" && event.targetId === combatant.id) {
        hp = event.remainingHp;
        shield = event.remainingShield ?? 0;
      }
      if (event.type === "HEAL" && event.targetId === combatant.id) {
        hp = event.remainingHp;
      }
      if (event.type === "STATUS_APPLY" && event.targetId === combatant.id) {
        statuses[event.status] = event.totalStacks;
      }
      if (event.type === "STATUS_TICK" && event.targetId === combatant.id) {
        if (event.remainingStacks > 0) {
          statuses[event.status] = event.remainingStacks;
        } else {
          delete statuses[event.status];
        }
      }
      if (event.type === "DEATH" && event.playerId === combatant.id) {
        hp = 0;
        isDead = true;
      }
      if (event.type === "CAST_START" && event.actorId === combatant.id) {
        castingSlots.add(event.weaponIndex);
      }
      if (
        (event.type === "CAST_COMPLETE" || event.type === "CAST_CANCEL") &&
        event.actorId === combatant.id
      ) {
        castingSlots.delete(event.weaponIndex);
      }
    }

    unitTelemetry.set(combatant.id, {
      hp,
      shield,
      isDead,
      activeStatuses: (Object.entries(statuses) as [StatusId, number][]).filter(
        ([, count]) => count > 0,
      ),
      castingSlots: [...castingSlots].sort((a, b) => a - b),
    });
  }

  const otherUnits = allUniqueUnits.filter((u) => u.id !== characterId);
  const aliveOtherIds = new Set(
    otherUnits.filter((u) => !unitTelemetry.get(u.id)?.isDead).map((u) => u.id),
  );

  let autoFocusWithDeadFallback: string | null = null;
  let autoFocusAliveOnly: string | null = null;
  const reversed = [...processedEvents].reverse();
  for (const event of reversed) {
    if (
      "actorId" in event &&
      event.actorId &&
      aliveOtherIds.has(event.actorId)
    ) {
      autoFocusWithDeadFallback = event.actorId;
      autoFocusAliveOnly = event.actorId;
      break;
    }
    if ("targetId" in event && aliveOtherIds.has(event.targetId)) {
      autoFocusWithDeadFallback = event.targetId;
      autoFocusAliveOnly = event.targetId;
      break;
    }
  }
  if (autoFocusAliveOnly === null && aliveOtherIds.size > 0) {
    const firstAliveEnemy = otherUnits.find(
      (u) =>
        aliveOtherIds.has(u.id) &&
        (!selfPlayer || u.teamId !== selfPlayer.teamId),
    );
    const firstAlive = otherUnits.find((u) => aliveOtherIds.has(u.id));
    autoFocusAliveOnly = firstAliveEnemy?.id ?? firstAlive?.id ?? null;
    autoFocusWithDeadFallback = autoFocusAliveOnly;
  }
  if (autoFocusWithDeadFallback === null && otherUnits.length > 0) {
    autoFocusWithDeadFallback = otherUnits[0]!.id;
  }

  const logEntries = processedEvents
    .flatMap((event, index) => {
      if (
        event.type !== "ATTACK" &&
        event.type !== "SHIELD" &&
        event.type !== "HEAL" &&
        event.type !== "SUMMON" &&
        event.type !== "SYNERGY" &&
        event.type !== "STATUS_APPLY" &&
        event.type !== "DETONATE" &&
        event.type !== "REACTIVE_PROC" &&
        event.type !== "DEATH" &&
        !(event.type === "STATUS_TICK" && event.amount && event.amount > 0) &&
        !(event.type === "CAST_CANCEL" && event.reason === "INTERRUPT") &&
        !(event.type === "DAMAGE" && event.isOverload)
      ) {
        return [];
      }

      if (event.type === "SYNERGY") {
        const hasEffect = Boolean(
          event.hasteTicks ||
          event.damageBonus ||
          event.critChanceBonus ||
          event.shieldBonus ||
          event.staminaRestore ||
          event.modifier,
        );
        if (!hasEffect) return [];
      }

      let damageAmount: number | null = null;
      if (event.type === "ATTACK") {
        for (let i = index + 1; i < processedEvents.length; i++) {
          const next = processedEvents[i]!;
          if (next.timestamp !== event.timestamp) break;
          if (next.type === "ATTACK") break;
          if (next.type === "DAMAGE" && next.targetId === event.targetId) {
            damageAmount = next.amount;
            break;
          }
        }
        if (damageAmount === null) return [];
      }

      return [{ id: event.id, type: event.type, damageAmount }];
    })
    .slice(-10);

  const slotStates = [0, 1, 2, 3].map((slotIndex) => {
    const lastCastStart = [...processedEvents]
      .reverse()
      .find(
        (e): e is BattleEvent & { type: "CAST_START" } =>
          e.type === "CAST_START" &&
          e.actorId === characterId &&
          e.weaponIndex === slotIndex,
      );
    const lastCastEnd = [...processedEvents]
      .reverse()
      .find(
        (e) =>
          (e.type === "CAST_COMPLETE" || e.type === "CAST_CANCEL") &&
          e.actorId === characterId &&
          e.weaponIndex === slotIndex,
      );
    const lastCooldown = [...processedEvents]
      .reverse()
      .find(
        (e): e is BattleEvent & { type: "COOLDOWN" } =>
          e.type === "COOLDOWN" &&
          e.actorId === characterId &&
          e.weaponIndex === slotIndex,
      );
    const hasteReduction = lastCooldown
      ? processedEvents.reduce((total, e) => {
          if (
            e.type === "SYNERGY" &&
            e.actorId === characterId &&
            e.timestamp > lastCooldown.timestamp &&
            e.hasteTicks &&
            e.hasteTicks > 0 &&
            e.targetSlotIndices.includes(slotIndex)
          ) {
            return total + e.hasteTicks;
          }
          return total;
        }, 0)
      : 0;

    return {
      lastCastStartTimestamp: lastCastStart?.timestamp ?? null,
      lastCastEndTimestamp: lastCastEnd?.timestamp ?? null,
      lastCooldownId: lastCooldown?.id ?? null,
      hasteReduction,
    };
  });

  return {
    playerVitals: {
      hp: playerHp,
      shield: playerShield,
      stamina: playerStamina,
    },
    retreatGauge,
    unitTelemetry,
    autoFocusWithDeadFallback,
    autoFocusAliveOnly,
    logEntries,
    slotStates,
  };
}

function generateMultiUnitBattle(eventCount: number): {
  battleLog: BattleLog;
  events: BattleEvent[];
} {
  const player = makePlayer("player-1", "Survivor", "A", 400, 100);
  const ally = makePlayer("ally-1", "Drone", "A", 180, 80);
  const enemy1 = makePlayer("enemy-1", "Raider Alpha", "B", 350, 100);
  const enemy2 = makePlayer("enemy-2", "Raider Beta", "B", 320, 100);
  const summon = makePlayer("summon-1", "Turret Mk1", "A", 90, 50);

  const hpById = new Map<string, number>([
    [player.id, player.hp],
    [ally.id, ally.hp],
    [enemy1.id, enemy1.hp],
    [enemy2.id, enemy2.hp],
    [summon.id, summon.hp],
  ]);

  const timelineMap = new Map<number, BattleEvent[]>();
  const events: BattleEvent[] = [];
  let seq = 0;

  const pushEvent = (tick: number, event: BattleEvent) => {
    events.push(event);
    const list = timelineMap.get(tick) ?? [];
    list.push(event);
    timelineMap.set(tick, list);
  };

  let retreatGauge = 0;
  let tick = 1;

  while (events.length < eventCount) {
    const cycle = seq % 12;
    const id = `ev-${seq++}`;

    if (cycle === 0) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "CAST_START",
        actorId: player.id,
        weaponIndex: 0,
        duration: 2,
      });
    } else if (cycle === 1) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "SHIELD",
        targetId: player.id,
        amount: 25,
        currentShield: 25,
        weaponIndex: 2,
      });
    } else if (cycle === 2) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "CAST_COMPLETE",
        actorId: player.id,
        weaponIndex: 0,
      });
      if (events.length < eventCount) {
        pushEvent(tick, {
          id: `ev-${seq++}`,
          timestamp: tick,
          type: "ATTACK",
          actorId: player.id,
          targetId: enemy1.id,
          weaponIndex: 0,
        });
      }
      if (events.length < eventCount) {
        // ATTACK와 DAMAGE 사이에 REACTIVE_PROC가 끼어드는 순서 케이스 검증
        pushEvent(tick, {
          id: `ev-${seq++}`,
          timestamp: tick,
          type: "REACTIVE_PROC",
          actorId: enemy1.id,
          weaponIndex: 0,
          trigger: "ON_HIT",
        });
      }
      if (events.length < eventCount) {
        const nextHp = Math.max(10, (hpById.get(enemy1.id) ?? 100) - 12);
        hpById.set(enemy1.id, nextHp);
        pushEvent(tick, {
          id: `ev-${seq++}`,
          timestamp: tick,
          type: "DAMAGE",
          targetId: enemy1.id,
          amount: 12,
          remainingHp: nextHp,
          isCritical: false,
          remainingShield: 0,
        });
      }
      if (events.length < eventCount) {
        pushEvent(tick, {
          id: `ev-${seq++}`,
          timestamp: tick,
          type: "COOLDOWN",
          actorId: player.id,
          weaponIndex: 0,
          duration: 4,
        });
      }
    } else if (cycle === 3) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "SYNERGY",
        actorId: player.id,
        sourceSlotIndex: 1,
        targetSlotIndices: [0],
        hasteTicks: 1,
        damageBonus: 5,
      });
    } else if (cycle === 4) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "ATTACK",
        actorId: enemy2.id,
        targetId: player.id,
        weaponIndex: 1,
      });
      if (events.length < eventCount) {
        const nextHp = Math.max(50, (hpById.get(player.id) ?? 200) - 9);
        hpById.set(player.id, nextHp);
        retreatGauge = Math.min(100, retreatGauge + 10);
        pushEvent(tick, {
          id: `ev-${seq++}`,
          timestamp: tick,
          type: "DAMAGE",
          targetId: player.id,
          amount: 9,
          remainingHp: nextHp,
          isCritical: false,
          remainingShield: 0,
          retreatGauge,
        });
      }
    } else if (cycle === 5) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "STAMINA_CHANGE",
        playerId: player.id,
        currentStamina: Math.max(10, 100 - (tick % 50)),
      });
    } else if (cycle === 6) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "STATUS_APPLY",
        targetId: enemy2.id,
        status: "BURN",
        stacks: 2,
        totalStacks: 2,
      });
    } else if (cycle === 7) {
      const nextHp = Math.max(20, (hpById.get(enemy2.id) ?? 200) - 4);
      hpById.set(enemy2.id, nextHp);
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "STATUS_TICK",
        targetId: enemy2.id,
        status: "BURN",
        amount: 4,
        remainingStacks: 0,
        remainingHp: nextHp,
      });
    } else if (cycle === 8 && seq < 30) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "SUMMON",
        summonerId: player.id,
        weaponIndex: 3,
        combatant: summon,
      });
    } else if (cycle === 9) {
      const nextHp = Math.min(400, (hpById.get(player.id) ?? 200) + 6);
      hpById.set(player.id, nextHp);
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "HEAL",
        targetId: player.id,
        amount: 6,
        remainingHp: nextHp,
      });
    } else if (cycle === 10) {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "CAST_START",
        actorId: enemy1.id,
        weaponIndex: 0,
        duration: 2,
      });
      if (events.length < eventCount) {
        pushEvent(tick, {
          id: `ev-${seq++}`,
          timestamp: tick,
          type: "CAST_CANCEL",
          actorId: enemy1.id,
          weaponIndex: 0,
          reason: "INTERRUPT",
        });
      }
    } else {
      pushEvent(tick, {
        id,
        timestamp: tick,
        type: "DETONATE",
        actorId: ally.id,
        targetId: enemy1.id,
        weaponIndex: 1,
        consumedStacks: 2,
        damage: 15,
      });
    }

    tick += 1;
  }

  // 마지막 틱에 DEATH와 과부하 DAMAGE 추가
  const finalTick = tick + 1;
  pushEvent(finalTick, {
    id: `ev-${seq++}`,
    timestamp: finalTick,
    type: "DAMAGE",
    targetId: enemy1.id,
    amount: 30,
    remainingHp: 0,
    isCritical: false,
    isOverload: true,
    remainingShield: 0,
  });
  pushEvent(finalTick, {
    id: `ev-${seq++}`,
    timestamp: finalTick,
    type: "DEATH",
    playerId: enemy1.id,
  });

  const timeline: BattleLogEntry[] = [...timelineMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([timestamp, tickEvents]) => ({ timestamp, events: tickEvents }));

  const battleLog: BattleLog = {
    initialState: { players: [player, ally, enemy1, enemy2] },
    timeline,
    finalState: { players: [player, ally, enemy1, enemy2] },
    result: {
      winnerTeamId: "A",
      reason: "ELIMINATION",
      durationTicks: finalTick,
    },
  };

  return { battleLog, events };
}

function assertProjectionMatchesReference(
  projection: CombatProjectionState,
  battleLog: BattleLog,
  processedEvents: BattleEvent[],
  characterId: string,
) {
  const ref = referenceReduceBattleState(
    battleLog,
    processedEvents,
    characterId,
  );

  assert.equal(projection.playerVitals?.hp, ref.playerVitals.hp);
  assert.equal(projection.playerVitals?.shield, ref.playerVitals.shield);
  assert.equal(projection.playerVitals?.stamina, ref.playerVitals.stamina);
  assert.equal(projection.retreatGauge, ref.retreatGauge);

  for (const [unitId, refUnit] of ref.unitTelemetry) {
    const actual = projection.unitsById.get(unitId);
    assert.ok(actual, `Missing projected unit ${unitId}`);
    assert.equal(actual.hp, refUnit.hp);
    assert.equal(actual.shield, refUnit.shield);
    assert.equal(actual.isDead, refUnit.isDead);
    assert.deepEqual(actual.activeStatuses, refUnit.activeStatuses);
    assert.deepEqual(
      [...actual.castingSlots].sort((a, b) => a - b),
      refUnit.castingSlots,
    );
  }

  assert.equal(
    resolveAutoFocusedUnitId(projection, characterId, { fallbackToDead: true }),
    ref.autoFocusWithDeadFallback,
  );
  assert.equal(
    resolveAutoFocusedUnitId(projection, characterId, {
      fallbackToDead: false,
    }),
    ref.autoFocusAliveOnly,
  );

  assert.deepEqual(
    projection.recentLogEntries.map((entry) => ({
      id: entry.event.id,
      type: entry.event.type,
      damageAmount: entry.damageAmount,
    })),
    ref.logEntries,
  );

  ref.slotStates.forEach((refSlot, slotIndex) => {
    const actualSlot = getSlotProjection(projection, characterId, slotIndex);
    assert.equal(
      actualSlot?.lastCastStart?.timestamp ?? null,
      refSlot.lastCastStartTimestamp,
    );
    assert.equal(
      actualSlot?.lastCastEndTimestamp ?? null,
      refSlot.lastCastEndTimestamp,
    );
    assert.equal(actualSlot?.lastCooldown?.id ?? null, refSlot.lastCooldownId);
    assert.equal(
      actualSlot?.hasteReductionSinceLastCooldown ?? 0,
      refSlot.hasteReduction,
    );
  });
}

describe("battleTimelineIndex", () => {
  it("matches legacy timeline.filter transition durations for every tick and cooldown event", () => {
    const { battleLog } = generateMultiUnitBattle(120);
    const { flattenedTimeline, timelineIndex } =
      buildBattleTimelineIndex(battleLog);

    assert.equal(
      timelineIndex.maxTimestamp,
      Math.max(...flattenedTimeline.map((e) => e.timestamp)),
    );

    for (let tick = 0; tick <= timelineIndex.maxTimestamp + 2; tick++) {
      const legacyEvents = flattenedTimeline.filter(
        (e) => e.timestamp === tick,
      );
      const indexedEvents = timelineIndex.eventsByTick.get(tick) ?? [];
      assert.deepEqual(indexedEvents, legacyEvents);

      assert.equal(
        getIndexedTickTransitionDuration(timelineIndex, tick, undefined, false),
        legacyGetTickTransitionDuration(
          flattenedTimeline,
          tick,
          undefined,
          false,
        ),
      );
      assert.equal(
        getIndexedTickTransitionDuration(
          timelineIndex,
          tick,
          "non-existent-id",
          true,
        ),
        legacyGetTickTransitionDuration(
          flattenedTimeline,
          tick,
          "non-existent-id",
          true,
        ),
      );

      for (const event of legacyEvents) {
        assert.equal(
          getIndexedTickTransitionDuration(timelineIndex, tick, event.id, true),
          legacyGetTickTransitionDuration(
            flattenedTimeline,
            tick,
            event.id,
            true,
          ),
        );
      }
    }
  });
});

describe("combatProjection parity", () => {
  it("matches the reference reducer at every event step across a full multi-unit battle", () => {
    const { battleLog, events } = generateMultiUnitBattle(200);
    let projection = createInitialCombatProjection(battleLog);
    const processed: BattleEvent[] = [];

    assertProjectionMatchesReference(
      projection,
      battleLog,
      processed,
      "player-1",
    );

    for (const event of events) {
      processed.push(event);
      projection = applyBattleEventToProjection(projection, event);
      assertProjectionMatchesReference(
        projection,
        battleLog,
        processed,
        "player-1",
      );
    }
  });

  it("preserves projection state across retreat checkpoint continuation and resets cleanly", () => {
    const { battleLog, events } = generateMultiUnitBattle(80);
    const splitIndex = Math.floor(events.length / 2);
    const part1 = events.slice(0, splitIndex);
    const part2 = events.slice(splitIndex);

    const firstBattleLog: BattleLog = {
      ...battleLog,
      retreat: {
        battleId: "b-1",
        raidId: "r-1",
        iv: "iv",
        ciphertext: "ct",
      },
      timeline: battleLog.timeline.filter(
        (entry) => entry.timestamp <= (part1[part1.length - 1]?.timestamp ?? 0),
      ),
    };

    let projection = createInitialCombatProjection(firstBattleLog);
    const processed: BattleEvent[] = [];

    for (const event of part1) {
      processed.push(event);
      projection = applyBattleEventToProjection(projection, event);
    }

    assertProjectionMatchesReference(
      projection,
      firstBattleLog,
      processed,
      "player-1",
    );

    // 퇴각 체크포인트에서 '계속 싸우기' 선택: 타임라인은 후속 구간으로 교체되지만 프로젝션은 유지
    const continuationLog: BattleLog = {
      ...firstBattleLog,
      retreat: undefined,
      timeline: battleLog.timeline.filter(
        (entry) => entry.timestamp >= (part2[0]?.timestamp ?? 0),
      ),
    };
    const { timelineIndex: continuationIndex } =
      buildBattleTimelineIndex(continuationLog);
    assert.ok(continuationIndex.maxTimestamp >= (part2[0]?.timestamp ?? 0));

    for (const event of part2) {
      processed.push(event);
      projection = applyBattleEventToProjection(projection, event);
    }

    assertProjectionMatchesReference(
      projection,
      continuationLog,
      processed,
      "player-1",
    );

    // 초기화 후 상태 검증
    const resetProjection = createInitialCombatProjection(null);
    assert.equal(resetProjection.playerVitals, null);
    assert.equal(resetProjection.retreatGauge, 0);
    assert.equal(resetProjection.unitOrder.length, 0);
    assert.equal(resetProjection.recentLogEntries.length, 0);
    assert.equal(resetProjection.deadUnitIds.size, 0);
    assert.equal(resetProjection.summonedUnits.length, 0);
  });

  it("isolates coarse route atoms and scoped projection slices from unrelated tick updates", () => {
    const { battleLog, events } = generateMultiUnitBattle(60);
    const store = createStore();
    const isCombatAtom = atom(false);
    const battleLogAtom = atom<BattleLog | null>(null);
    const currentTimeAtom = atom(0);
    const projectionAtom = atom<CombatProjectionState>(
      createInitialCombatProjection(null),
    );
    const slot0Atom = selectAtom(projectionAtom, (s) =>
      getSlotProjection(s, "player-1", 0),
    );
    const slot2Atom = selectAtom(projectionAtom, (s) =>
      getSlotProjection(s, "player-1", 2),
    );
    const playerVitalsAtom = selectAtom(projectionAtom, (s) => s.playerVitals);

    store.set(battleLogAtom, battleLog);
    store.set(projectionAtom, createInitialCombatProjection(battleLog));
    store.set(isCombatAtom, true);

    let isCombatNotifications = 0;
    let battleLogNotifications = 0;
    let slot0Notifications = 0;
    let slot2Notifications = 0;
    let playerVitalsNotifications = 0;

    store.sub(isCombatAtom, () => {
      isCombatNotifications++;
    });
    store.sub(battleLogAtom, () => {
      battleLogNotifications++;
    });
    store.sub(slot0Atom, () => {
      slot0Notifications++;
    });
    store.sub(slot2Atom, () => {
      slot2Notifications++;
    });
    store.sub(playerVitalsAtom, () => {
      playerVitalsNotifications++;
    });

    for (const event of events) {
      store.set(currentTimeAtom, event.timestamp);
      store.set(projectionAtom, (prev) =>
        applyBattleEventToProjection(prev, event),
      );
    }

    // 활성 전투 재생 중 거친 라우트 상태 atom은 0회 통지되어야 한다.
    assert.equal(isCombatNotifications, 0);
    assert.equal(battleLogNotifications, 0);
    // 슬롯 0은 시전/쿨다운/시너지 이벤트를 받지만 슬롯 2는 받지 않으므로 슬롯 2 통지는 0회여야 한다.
    assert.ok(slot0Notifications > 0);
    assert.equal(slot2Notifications, 0);
    // 플레이어 상태 수치는 전체 이벤트 수보다 적게(플레이어 관련 이벤트에서만) 통지되어야 한다.
    assert.ok(playerVitalsNotifications > 0);
    assert.ok(playerVitalsNotifications < events.length);
  });
});

describe("combatProjection benchmark and O(1) scaling guard", () => {
  function runLegacyPipeline(battleLog: BattleLog, events: BattleEvent[]) {
    const flattenedTimeline = battleLog.timeline.flatMap((entry) =>
      entry.events.map((event) => ({ ...event, timestamp: entry.timestamp })),
    );
    const processed: BattleEvent[] = [];
    let sink = 0;
    for (const event of events) {
      processed.push(event);
      const ref = referenceReduceBattleState(battleLog, processed, "player-1");
      sink += ref.playerVitals.hp + ref.retreatGauge + ref.logEntries.length;
      for (let slotIndex = 0; slotIndex < 6; slotIndex++) {
        sink += legacyGetTickTransitionDuration(
          flattenedTimeline,
          event.timestamp,
          event.id,
          true,
        );
      }
    }
    return sink;
  }

  function runIncrementalPipeline(battleLog: BattleLog, events: BattleEvent[]) {
    const { timelineIndex } = buildBattleTimelineIndex(battleLog);
    let projection = createInitialCombatProjection(battleLog);
    let sink = 0;
    for (const event of events) {
      projection = applyBattleEventToProjection(projection, event);
      const focus = resolveAutoFocusedUnitId(projection, "player-1", {
        fallbackToDead: true,
      });
      sink +=
        (projection.playerVitals?.hp ?? 0) +
        projection.retreatGauge +
        projection.recentLogEntries.length +
        (focus ? 1 : 0);
      for (let slotIndex = 0; slotIndex < 6; slotIndex++) {
        getSlotProjection(projection, "player-1", slotIndex);
        sink += getIndexedTickTransitionDuration(
          timelineIndex,
          event.timestamp,
          event.id,
          true,
        );
      }
    }
    return sink;
  }

  it("reduces script time on a 200-event multi-unit battle and maintains amortized O(1) scaling", () => {
    const small = generateMultiUnitBattle(200);
    const large = generateMultiUnitBattle(1000);

    // 워밍업
    runLegacyPipeline(small.battleLog, small.events);
    runIncrementalPipeline(small.battleLog, small.events);
    runIncrementalPipeline(large.battleLog, large.events);

    const legacyStart = performance.now();
    for (let i = 0; i < 5; i++) {
      runLegacyPipeline(small.battleLog, small.events);
    }
    const legacyMs = (performance.now() - legacyStart) / 5;

    const inc200Start = performance.now();
    for (let i = 0; i < 20; i++) {
      runIncrementalPipeline(small.battleLog, small.events);
    }
    const inc200Ms = (performance.now() - inc200Start) / 20;

    const inc1000Start = performance.now();
    for (let i = 0; i < 20; i++) {
      runIncrementalPipeline(large.battleLog, large.events);
    }
    const inc1000Ms = (performance.now() - inc1000Start) / 20;

    const perEvent200 = inc200Ms / small.events.length;
    const perEvent1000 = inc1000Ms / large.events.length;
    const scalingRatio = perEvent1000 / Math.max(perEvent200, 1e-6);

    // 200개 이벤트 전투에서 증분 프로젝션이 기존 O(E) 재스캔보다 뚜렷하게 빨라야 한다.
    assert.ok(
      inc200Ms < legacyMs * 0.5,
      `Expected incremental projection (${inc200Ms.toFixed(3)}ms) to be at least 2x faster than legacy rescan (${legacyMs.toFixed(3)}ms)`,
    );

    // 5배 긴 전투(1000 이벤트)에서도 이벤트당 비용이 O(E)처럼 선형 증가(5x)하지 않고 분할 상환 O(1)을 유지해야 한다.
    assert.ok(
      scalingRatio < 2.5,
      `Expected amortized O(1) per-event cost scaling (ratio=${scalingRatio.toFixed(2)}, 200ev=${perEvent200.toFixed(5)}ms/ev, 1000ev=${perEvent1000.toFixed(5)}ms/ev)`,
    );
  });

  it("resolves physical and virtual gene weapons while keeping equippedWeapons physical-only", () => {
    const hero: PlayerState = {
      ...makePlayer("hero", "도윤", "A"),
      virtualWeapons: [
        {
          slotIndex: 6,
          id: "gene-active-overclock",
          name: "과클럭 펄스",
          source: "GENE_ACTIVE",
          tags: ["TECH"],
        },
        {
          slotIndex: 7,
          id: "gene-react-gene-e-aegis",
          name: "이지스 방벽",
          source: "GENE_REACTIVE",
          tags: ["ARMOR"],
        },
      ],
    };

    const battleLog: BattleLog = {
      initialState: { players: [hero, makePlayer("enemy", "적", "B")] },
      timeline: [],
      finalState: { players: [hero, makePlayer("enemy", "적", "B")] },
      result: { winnerTeamId: "A", reason: "VICTORY", durationTicks: 1 },
    };

    const state = createInitialCombatProjection(battleLog, "hero");
    const heroUnit = state.unitsById.get("hero");
    assert.ok(heroUnit);
    // Physical HUD must only contain physical slots (4 non-null weapons in makePlayer), never virtual slots
    assert.equal(heroUnit.equippedWeapons.length, 4);
    assert.ok(heroUnit.equippedWeapons.every((entry) => entry.slotIndex < 6));

    // resolveCombatWeaponSource finds physical weapons and virtual gene weapons
    const physical = resolveCombatWeaponSource(heroUnit.combatant, 0);
    assert.deepEqual(physical, {
      name: "도윤 Rifle",
      isGene: false,
      source: "EQUIPMENT",
    });

    const geneActive = resolveCombatWeaponSource(heroUnit.combatant, 6);
    assert.deepEqual(geneActive, {
      name: "과클럭 펄스",
      isGene: true,
      source: "GENE_ACTIVE",
    });

    const geneReactive = resolveCombatWeaponSource(heroUnit.combatant, 7);
    assert.deepEqual(geneReactive, {
      name: "이지스 방벽",
      isGene: true,
      source: "GENE_REACTIVE",
    });

    assert.equal(resolveCombatWeaponSource(heroUnit.combatant, 99), null);
  });
});
