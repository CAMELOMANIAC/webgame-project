import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  formatCombatLogEntry,
  getNextPlaybackSpeed,
  getPlaybackSpeedAriaLabel,
  getPlaybackSpeedMeta,
  PLAYBACK_SPEED_CYCLE,
} from "./combatHudUtils.ts";
import type { UnitCombatProjection } from "./combatProjection.ts";

describe("combatHudUtils", () => {
  it("cycles playback speed in 1x -> 2x -> || -> 0.5x -> 1x order", () => {
    assert.deepEqual(PLAYBACK_SPEED_CYCLE, [1, 2, 0, 0.5]);
    assert.equal(getNextPlaybackSpeed(1), 2);
    assert.equal(getNextPlaybackSpeed(2), 0);
    assert.equal(getNextPlaybackSpeed(0), 0.5);
    assert.equal(getNextPlaybackSpeed(0.5), 1);
  });

  it("provides display labels and accessible aria-labels for each speed", () => {
    assert.equal(getPlaybackSpeedMeta(1).label, "1x");
    assert.equal(getPlaybackSpeedMeta(2).label, "2x");
    assert.equal(getPlaybackSpeedMeta(0).label, "||");
    assert.equal(getPlaybackSpeedMeta(0.5).label, "0.5x");

    assert.match(getPlaybackSpeedAriaLabel(1), /1x/);
    assert.match(getPlaybackSpeedAriaLabel(1), /2x/);
    assert.match(getPlaybackSpeedAriaLabel(2), /\|\|/);
    assert.match(getPlaybackSpeedAriaLabel(0), /0\.5x/);
    assert.match(getPlaybackSpeedAriaLabel(0.5), /1x/);
  });

  it("formats attack combat log entries with weapon title, damage tone, and actor name", () => {
    const unitsById = new Map<string, UnitCombatProjection>([
      [
        "enemy-1",
        {
          id: "enemy-1",
          name: "변이 경비병",
          teamId: "enemy",
          hp: 142,
          maxHp: 200,
          shield: 18,
          stamina: 50,
          isDead: false,
          statuses: {},
          activeStatuses: [],
          equippedWeapons: [],
          castingSlots: new Set(),
          combatant: {
            id: "enemy-1",
            name: "변이 경비병",
            teamId: "enemy",
            hp: 142,
            maxHp: 200,
            stamina: 50,
            maxStamina: 100,
            maxWeight: 20,
            weapons: [
              {
                id: "dagger-1",
                name: "전술 단검",
                damage: 24,
                staminaCost: 5,
                cooldownTicks: 3,
                castTicks: 1,
                weight: 2,
              },
            ],
          },
        },
      ],
    ]);

    const formatted = formatCombatLogEntry(
      {
        event: {
          id: "evt-1",
          type: "ATTACK",
          timestamp: 4,
          actorId: "enemy-1",
          targetId: "player-1",
          weaponIndex: 0,
        },
        damageAmount: 24,
        sequence: 1,
      },
      unitsById,
      "player-1",
      "player",
    );

    assert.equal(formatted.title, "전술 단검");
    assert.equal(formatted.amountText, "-24");
    assert.equal(formatted.amountTone, "damage");
    assert.equal(formatted.actorName, "변이 경비병");
    assert.equal(formatted.role, "enemy");
    assert.equal(formatted.isGene, false);
  });

  it("formats overload, system fallback, and stamina synergy entries with standardized Korean labels", () => {
    const unitsById = new Map<string, UnitCombatProjection>();

    const overloadFormatted = formatCombatLogEntry(
      {
        event: {
          id: "evt-overload",
          type: "DAMAGE",
          timestamp: 42,
          targetId: "player-1",
          amount: 12,
          remainingHp: 88,
          isCritical: false,
          isOverload: true,
        },
        damageAmount: null,
        sequence: 2,
      },
      unitsById,
    );
    assert.equal(overloadFormatted.title, "과부하 피해");
    assert.equal(overloadFormatted.actorName, "과부하 → player-1");

    const systemFormatted = formatCombatLogEntry(
      {
        event: {
          id: "evt-system",
          type: "BATTLE_END",
          timestamp: 45,
          winnerTeamId: null,
          reason: "DRAW",
        },
        damageAmount: null,
        sequence: 3,
      },
      unitsById,
    );
    assert.equal(systemFormatted.actorName, "시스템");

    const synergyFormatted = formatCombatLogEntry(
      {
        event: {
          id: "evt-synergy",
          type: "SYNERGY",
          timestamp: 5,
          actorId: "player-1",
          sourceSlotIndex: 0,
          targetSlotIndices: [1],
          damageBonus: 4,
          critChanceBonus: 0.1,
          shieldBonus: 6,
          staminaRestore: 6,
        },
        damageAmount: null,
        sequence: 4,
      },
      unitsById,
    );
    assert.equal(
      synergyFormatted.amountText,
      "피해 +4 · 치명타 +10% · 보호막 +6 · 스태미나 +6",
    );
  });

  it("formats DEATH combat log entries with weapon, status, and overload causes", () => {
    const unitsById = new Map<string, UnitCombatProjection>([
      [
        "player-1",
        {
          id: "player-1",
          name: "생존자",
          teamId: "player",
          hp: 0,
          maxHp: 200,
          shield: 0,
          stamina: 50,
          isDead: true,
          statuses: {},
          activeStatuses: [],
          equippedWeapons: [],
          castingSlots: new Set(),
          combatant: {
            id: "player-1",
            name: "생존자",
            teamId: "player",
            hp: 200,
            maxHp: 200,
            stamina: 100,
            maxStamina: 100,
            weight: 10,
            maxWeight: 20,
            time: 0,
            weapons: [null, null, null, null, null, null],
          },
        },
      ],
      [
        "enemy-1",
        {
          id: "enemy-1",
          name: "변이 경비병",
          teamId: "enemy",
          hp: 100,
          maxHp: 200,
          shield: 0,
          stamina: 50,
          isDead: false,
          statuses: {},
          activeStatuses: [],
          equippedWeapons: [],
          castingSlots: new Set(),
          combatant: {
            id: "enemy-1",
            name: "변이 경비병",
            teamId: "enemy",
            hp: 200,
            maxHp: 200,
            stamina: 100,
            maxStamina: 100,
            weight: 10,
            maxWeight: 20,
            time: 0,
            weapons: [
              {
                id: "dagger-1",
                name: "전술 단검",
                damage: 24,
                staminaCost: 5,
                cooldownTicks: 3,
                castTicks: 1,
                weight: 2,
              },
              null,
              null,
              null,
              null,
              null,
            ],
          },
        },
      ],
    ]);

    const weaponDeath = formatCombatLogEntry(
      {
        event: {
          id: "death-1",
          type: "DEATH",
          timestamp: 8,
          playerId: "player-1",
          cause: {
            kind: "WEAPON",
            actorId: "enemy-1",
            weaponIndex: 0,
            amount: 36,
          },
        },
        damageAmount: null,
        sequence: 2,
      },
      unitsById,
      "player-1",
      "player",
    );

    assert.equal(weaponDeath.title, "전투 불능 · 전술 단검");
    assert.equal(weaponDeath.actorName, "생존자");
    assert.equal(weaponDeath.amountText, "-36");
    assert.equal(weaponDeath.amountTone, "damage");
    assert.equal(weaponDeath.role, "self");

    const statusDeath = formatCombatLogEntry(
      {
        event: {
          id: "death-2",
          type: "DEATH",
          timestamp: 10,
          playerId: "player-1",
          cause: {
            kind: "STATUS",
            status: "OVERHEAT",
            amount: 10,
          },
        },
        damageAmount: null,
        sequence: 3,
      },
      unitsById,
      "player-1",
      "player",
    );

    assert.equal(statusDeath.title, "전투 불능 · 과열 지속 피해");
    assert.equal(statusDeath.amountText, "-10");

    const overloadDeath = formatCombatLogEntry(
      {
        event: {
          id: "death-3",
          type: "DEATH",
          timestamp: 45,
          playerId: "player-1",
          cause: {
            kind: "OVERLOAD",
            amount: 48,
          },
        },
        damageAmount: null,
        sequence: 4,
      },
      unitsById,
      "player-1",
      "player",
    );

    assert.equal(overloadDeath.title, "전투 불능 · 과부하");
    assert.equal(overloadDeath.amountText, "-48");
  });
});
