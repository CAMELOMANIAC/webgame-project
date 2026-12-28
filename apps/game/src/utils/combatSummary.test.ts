import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BattleLog, PlayerState } from "@webgame/types";

import { buildCombatSummary } from "./combatSummary.ts";

function makePlayer(
  id: string,
  name: string,
  teamId: string,
  weapons: PlayerState["weapons"],
  hp = 200,
): PlayerState {
  return {
    id,
    name,
    teamId,
    hp,
    maxHp: 200,
    shield: 0,
    stamina: 100,
    maxStamina: 100,
    weight: 10,
    maxWeight: 30,
    time: 0,
    weapons,
  };
}

describe("combatSummary", () => {
  it("aggregates per-item damage, DPS, shield, heal, lethal cause, and opponent weapons", () => {
    const player = makePlayer("p1", "탐사자", "team-a", [
      {
        id: "wpn_primary",
        name: "표준 소총",
        damage: 25,
        staminaCost: 8,
        cooldownTicks: 3,
        castTicks: 1,
        weight: 4,
      },
      {
        id: "eq-med-t1",
        name: "응급 수복기",
        damage: 0,
        staminaCost: 6,
        cooldownTicks: 4,
        castTicks: 0,
        weight: 2,
      },
      null,
      null,
      null,
      null,
    ]);
    const enemy = makePlayer("e1", "고스트 정찰병", "team-b", [
      {
        id: "wpn_dagger",
        name: "전술 단검",
        damage: 30,
        staminaCost: 5,
        cooldownTicks: 2,
        castTicks: 0,
        weight: 2,
      },
      null,
      null,
      null,
      null,
      null,
    ]);

    const battleLog: BattleLog = {
      encounter: {
        kind: "GHOST",
        name: "고스트 정찰병",
      },
      initialState: { players: [player, enemy] },
      finalState: {
        players: [
          { ...player, hp: 150 },
          { ...enemy, hp: 0 },
        ],
      },
      result: {
        winnerTeamId: "team-a",
        reason: "VICTORY",
        durationTicks: 10,
      },
      timeline: [
        {
          timestamp: 2,
          events: [
            {
              id: "e-1",
              type: "DAMAGE",
              targetId: "e1",
              actorId: "p1",
              weaponIndex: 0,
              amount: 120,
              remainingHp: 80,
              isCritical: true,
              timestamp: 2,
            },
            {
              id: "e-2",
              type: "SHIELD",
              targetId: "p1",
              actorId: "p1",
              weaponIndex: 1,
              amount: 35,
              currentShield: 35,
              timestamp: 2,
            },
            {
              id: "e-3",
              type: "HEAL",
              targetId: "p1",
              actorId: "p1",
              weaponIndex: 1,
              amount: 20,
              remainingHp: 180,
              timestamp: 2,
            },
          ],
        },
        {
          timestamp: 6,
          events: [
            {
              id: "e-4",
              type: "DAMAGE",
              targetId: "p1",
              actorId: "e1",
              weaponIndex: 0,
              amount: 50,
              remainingHp: 150,
              isCritical: false,
              timestamp: 6,
            },
          ],
        },
        {
          timestamp: 10,
          events: [
            {
              id: "e-5",
              type: "DAMAGE",
              targetId: "e1",
              actorId: "p1",
              weaponIndex: 0,
              amount: 80,
              remainingHp: 0,
              isCritical: false,
              timestamp: 10,
            },
            {
              id: "e-6",
              type: "DEATH",
              playerId: "e1",
              cause: {
                kind: "WEAPON",
                actorId: "p1",
                weaponIndex: 0,
                amount: 80,
              },
              timestamp: 10,
            },
          ],
        },
      ],
    };

    const summary = buildCombatSummary(battleLog, "p1");

    assert.equal(summary.outcome, "VICTORY");
    assert.equal(summary.playerDied, false);
    assert.equal(summary.durationTicks, 10);
    assert.equal(summary.encounterLabel, "고스트 · 고스트 정찰병");

    assert.ok(summary.player);
    assert.equal(summary.player.totalDamage, 200);
    assert.equal(summary.player.totalDps, 20);
    assert.equal(summary.player.totalShield, 35);
    assert.equal(summary.player.totalHeal, 20);
    assert.equal(summary.player.items.length, 2);
    assert.equal(summary.player.items[0]?.name, "표준 소총");
    assert.equal(summary.player.items[0]?.damage, 200);
    assert.equal(summary.player.items[0]?.dps, 20);
    assert.equal(summary.player.items[1]?.name, "응급 수복기");
    assert.equal(summary.player.items[1]?.shield, 35);
    assert.equal(summary.player.items[1]?.heal, 20);

    assert.equal(summary.opponents.length, 1);
    assert.equal(summary.opponents[0]?.equippedWeapons.length, 1);
    assert.equal(
      summary.opponents[0]?.equippedWeapons[0]?.weapon.name,
      "전술 단검",
    );
    assert.equal(summary.opponents[0]?.totalDamage, 50);
    assert.equal(summary.opponents[0]?.totalDps, 5);

    assert.ok(summary.primaryDeath);
    assert.equal(summary.primaryDeath.victimId, "e1");
    assert.equal(summary.primaryDeath.causeKind, "WEAPON");
    assert.equal(summary.primaryDeath.label, "표준 소총 (탐사자)");
    assert.equal(summary.primaryDeath.amount, 80);
  });

  it("groups legacy events missing weaponIndex into a fallback 기타 row", () => {
    const player = makePlayer("p1", "탐사자", "team-a", [
      {
        id: "wpn_primary",
        name: "표준 소총",
        damage: 25,
        staminaCost: 8,
        cooldownTicks: 3,
        castTicks: 1,
        weight: 4,
      },
      null,
      null,
      null,
      null,
      null,
    ]);
    const enemy = makePlayer("e1", "적대 유닛", "team-b", [
      null,
      null,
      null,
      null,
      null,
      null,
    ]);

    const battleLog: BattleLog = {
      initialState: { players: [player, enemy] },
      finalState: {
        players: [
          { ...player, hp: 0 },
          { ...enemy, hp: 100 },
        ],
      },
      result: {
        winnerTeamId: "team-b",
        reason: "VICTORY",
        durationTicks: 4,
      },
      timeline: [
        {
          timestamp: 2,
          events: [
            {
              id: "legacy-dmg",
              type: "DAMAGE",
              targetId: "e1",
              amount: 40,
              remainingHp: 160,
              isCritical: false,
              timestamp: 2,
            },
            {
              id: "legacy-heal",
              type: "HEAL",
              targetId: "p1",
              amount: 15,
              remainingHp: 185,
              timestamp: 2,
            },
          ],
        },
        {
          timestamp: 4,
          events: [
            {
              id: "overload-death",
              type: "DEATH",
              playerId: "p1",
              cause: {
                kind: "OVERLOAD",
                amount: 24,
              },
              timestamp: 4,
            },
          ],
        },
      ],
    };

    const summary = buildCombatSummary(battleLog, "p1");
    assert.equal(summary.outcome, "DEFEAT");
    assert.equal(summary.playerDied, true);
    const fallbackRow = summary.player?.items.find((row) => row.isFallback);
    assert.ok(fallbackRow);
    assert.equal(fallbackRow.name, "기타");
    assert.equal(fallbackRow.damage, 40);
    assert.equal(fallbackRow.dps, 10);
    assert.equal(fallbackRow.heal, 15);
    assert.equal(summary.primaryDeath?.causeKind, "OVERLOAD");
    assert.equal(summary.primaryDeath?.label, "과부하 피해");
  });

  it("attributes summon damage to the summoner's summoning weapon slot", () => {
    const player = makePlayer("p1", "탐사자", "team-a", [
      {
        id: "eq-summon-turret",
        name: "자동 포탑 모듈",
        damage: 0,
        staminaCost: 10,
        cooldownTicks: 6,
        castTicks: 1,
        weight: 5,
      },
      null,
      null,
      null,
      null,
      null,
    ]);
    const enemy = makePlayer("e1", "적대 유닛", "team-b", [
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    const turret = makePlayer("turret-1", "자동 포탑", "team-a", [
      {
        id: "turret-gun",
        name: "포탑 기관총",
        damage: 15,
        staminaCost: 0,
        cooldownTicks: 2,
        castTicks: 0,
        weight: 0,
      },
      null,
      null,
      null,
      null,
      null,
    ]);

    const battleLog: BattleLog = {
      initialState: { players: [player, enemy] },
      finalState: {
        players: [player, { ...enemy, hp: 170 }],
      },
      result: {
        winnerTeamId: "team-a",
        reason: "VICTORY",
        durationTicks: 5,
      },
      timeline: [
        {
          timestamp: 1,
          events: [
            {
              id: "summon-1",
              type: "SUMMON",
              summonerId: "p1",
              weaponIndex: 0,
              combatant: { ...turret, isSummon: true, summonerId: "p1" },
              timestamp: 1,
            },
          ],
        },
        {
          timestamp: 3,
          events: [
            {
              id: "turret-hit",
              type: "DAMAGE",
              targetId: "e1",
              actorId: "turret-1",
              weaponIndex: 0,
              amount: 30,
              remainingHp: 170,
              isCritical: false,
              timestamp: 3,
            },
          ],
        },
      ],
    };

    const summary = buildCombatSummary(battleLog, "p1");
    assert.equal(summary.player?.items[0]?.name, "자동 포탑 모듈");
    assert.equal(summary.player?.items[0]?.damage, 30);
    assert.equal(summary.player?.items[0]?.dps, 6);
  });
});
