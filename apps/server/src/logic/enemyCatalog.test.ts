import assert from "node:assert/strict";
import test from "node:test";
import {
  type BattleCombatant,
  ENEMY_ARCHETYPES,
  type EnemyArchetype,
  findEnemyArchetypesByDropId,
  findWeaponDropDistricts,
  getCatalogItemById,
  getEnemyArchetypeById,
  MAP_DISTRICTS,
  resolveEnemyArchetypeWeapons,
  resolveEnemyRewardIds,
  resolveEnemyTier,
  scaleEnemyArchetypeForTime,
  selectEnemyArchetype,
  STORY_BUILDING_EVENTS,
} from "@webgame/types";
import { patrolsForRaid, resolvePatrolArchetype } from "./ghostPatrols";
import { gameRules } from "./rules";
import { simulateBattle } from "./simulateBattle";

test("SF 적 아키타입 카탈로그는 1~6슬롯 유효 장비와 드랍 테이블을 갖추고 판타지 명칭이 없다", () => {
  assert.ok(ENEMY_ARCHETYPES.length >= 10);
  const fantasyNames = ["slime", "goblin", "orc"];

  for (const archetype of ENEMY_ARCHETYPES) {
    for (const forbidden of fantasyNames) {
      assert.equal(
        archetype.name.toLowerCase().includes(forbidden),
        false,
        `Fantasy name found: ${archetype.name}`,
      );
    }
    // 약체(0티어)만 1슬롯을 허용한다.
    const minSlots = archetype.tier === 0 ? 1 : 2;
    assert.ok(
      archetype.weaponIds.length >= minSlots && archetype.weaponIds.length <= 6,
      `${archetype.id} should equip ${minSlots}~6 weapons`,
    );
    for (const weaponId of archetype.weaponIds) {
      assert.ok(
        getCatalogItemById(weaponId),
        `${archetype.id} references unknown weapon ${weaponId}`,
      );
    }
    assert.ok(archetype.rewardIds.length >= 1);
    for (const rewardId of archetype.rewardIds) {
      assert.ok(
        getCatalogItemById(rewardId),
        `${archetype.id} references unknown reward ${rewardId}`,
      );
    }
  }
});

test("시간 경과와 개별 고위험 구역(+30분 보정)에 따라 0~5티어 적 스케일링이 점진적으로 적용된다", () => {
  // 일반 구역(비고위험 구역 ID): 60분 간격 0~5티어
  assert.equal(resolveEnemyTier(0, "dist-res-w1"), 0);
  assert.equal(resolveEnemyTier(60, "dist-com-c"), 0);
  assert.equal(resolveEnemyTier(61, "dist-log-sw"), 1);
  assert.equal(resolveEnemyTier(120, "dist-med-s"), 1);
  assert.equal(resolveEnemyTier(121, "dist-res-w1"), 2);
  assert.equal(resolveEnemyTier(180, "dist-com-c"), 2);
  assert.equal(resolveEnemyTier(181, "dist-res-w1"), 3);
  assert.equal(resolveEnemyTier(240, "dist-com-c"), 3);
  assert.equal(resolveEnemyTier(241, "dist-res-w1"), 4);
  assert.equal(resolveEnemyTier(300, "dist-com-c"), 4);
  assert.equal(resolveEnemyTier(301, "dist-res-w1"), 5);

  // 지정 고위험 구역(dist-inf-c, dist-ind-ne, dist-med-se)은 +30분 보정 적용
  assert.equal(resolveEnemyTier(0, "dist-ind-ne"), 0);
  assert.equal(resolveEnemyTier(30, "dist-med-se"), 0);
  assert.equal(resolveEnemyTier(31, "dist-inf-c"), 1);
  assert.equal(resolveEnemyTier(90, "dist-ind-ne"), 1);
  assert.equal(resolveEnemyTier(91, "dist-ind-ne"), 2);
  assert.equal(resolveEnemyTier(151, "dist-med-se"), 3);
  assert.equal(resolveEnemyTier(211, "dist-inf-c"), 4);
  assert.equal(resolveEnemyTier(271, "dist-inf-c"), 5);
});

test("순찰 NPC는 전 구역 8기가 추적되며 경과 시간에 따라 0->5티어 및 연속 보간으로 강해진다", () => {
  const patrols = patrolsForRaid("raid-test-01", 0);
  assert.equal(patrols.length, gameRules.ghost.patrolTrackedCount);
  assert.equal(patrols.length, 8);
  assert.equal(patrols[0]?.id, "patrol-01");
  assert.ok(patrols.some((patrol) => patrol.id === "patrol-07"));
  assert.ok(patrols.some((patrol) => patrol.id === "patrol-08"));

  const t0a = resolvePatrolArchetype("patrol-01", 10);
  const t0b = resolvePatrolArchetype("patrol-01", 55);
  const t1 = resolvePatrolArchetype("patrol-01", 90);
  const t2 = resolvePatrolArchetype("patrol-01", 150);
  const t3 = resolvePatrolArchetype("patrol-01", 210);
  const t4 = resolvePatrolArchetype("patrol-01", 270);
  const t5 = resolvePatrolArchetype("patrol-01", 330);
  assert.equal(t0a.tier, 0);
  assert.equal(t0b.tier, 0);
  assert.equal(t1.tier, 1);
  assert.equal(t2.tier, 2);
  assert.equal(t3.tier, 3);
  assert.equal(t4.tier, 4);
  assert.equal(t5.tier, 5);
  // 같은 티어 안에서도 시간에 따라 HP가 연속 보간되어 증가한다.
  assert.ok(t0a.hp < t0b.hp);
  assert.ok(
    t0b.hp < t1.hp &&
      t1.hp < t2.hp &&
      t2.hp < t3.hp &&
      t3.hp < t4.hp &&
      t4.hp < t5.hp,
  );
  // 고위험 구역 순찰(patrol-05: dist-ind-ne)도 초반(30분 이하)에는 0티어, 90분에는 1티어(+30분=120분)로 완만하게 상승
  assert.equal(resolvePatrolArchetype("patrol-05", 30).tier, 0);
  assert.equal(resolvePatrolArchetype("patrol-05", 90).tier, 1);
  assert.equal(resolvePatrolArchetype("patrol-05", 91).tier, 2);
});

test("스토리 건물 이벤트의 encounterEnemyId는 모두 유효한 SF 아키타입을 가리킨다", () => {
  let combatOutcomes = 0;
  for (const event of STORY_BUILDING_EVENTS) {
    for (const choice of event.choices ?? []) {
      for (const outcome of choice.outcomes ?? []) {
        if (outcome.encounterEnemyId) {
          combatOutcomes++;
          assert.ok(
            getEnemyArchetypeById(outcome.encounterEnemyId),
            `Invalid encounterEnemyId ${outcome.encounterEnemyId} in ${event.id}`,
          );
        }
        if (outcome.triggerDistrictEncounter) {
          combatOutcomes++;
        }
      }
    }
  }
  assert.ok(combatOutcomes >= 8);
});

test("초반 순찰 잔상은 기본 구호 카빈으로 교전 시 시너지/보호막 공방 후 플레이어가 승리할 수 있다", () => {
  const carbine = getCatalogItemById("hanlim-relief-carbine")!;
  const earlyPatrol = getEnemyArchetypeById("npc-patrol-early")!;
  const player: BattleCombatant = {
    id: "player-1",
    displayName: "생존자",
    teamId: "TeamA",
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    weight: carbine.weight,
    maxWeight: 50,
    time: 20,
    currentWeaponIndex: 0,
    weapons: [
      { ...carbine, tags: [...carbine.tags], effect: { ...carbine.effect } },
      null,
      null,
      null,
      null,
      null,
    ],
  };
  const enemy: BattleCombatant = {
    id: "npc:patrol-01",
    displayName: earlyPatrol.name,
    teamId: "TeamB",
    hp: earlyPatrol.hp,
    maxHp: earlyPatrol.hp,
    stamina: earlyPatrol.stamina,
    maxStamina: earlyPatrol.stamina,
    staminaRegen: earlyPatrol.staminaRegen,
    weight: 5,
    maxWeight: 50,
    time: 20,
    currentWeaponIndex: 0,
    weapons: resolveEnemyArchetypeWeapons(earlyPatrol),
  };

  const log = simulateBattle([player, enemy], { random: () => 0.99 });
  assert.equal(log.result.winnerTeamId, "TeamA");
  const events = log.timeline.flatMap((entry) => entry.events);
  const enemySynergyOrShield = events.some(
    (event) =>
      (event.type === "SYNERGY" && event.actorId === enemy.id) ||
      (event.type === "SHIELD" && event.targetId === enemy.id),
  );
  assert.equal(enemySynergyOrShield, true);
});

test("약체(0티어) 적은 보호막이 없고 단검 하나로 모두 이길 수 있다", () => {
  const dagger = getCatalogItemById("wpn_dagger")!;
  const weakEnemies = ENEMY_ARCHETYPES.filter((a) => a.tier === 0);
  assert.ok(weakEnemies.length >= 4);
  for (const kind of [
    "RESIDENTIAL",
    "COMMERCIAL",
    "INDUSTRIAL",
    "MEDICAL",
    "INFRA",
  ] as const) {
    assert.ok(
      weakEnemies.some((a) => a.districtKinds.includes(kind)),
      `no weak enemy for ${kind}`,
    );
  }
  for (const archetype of weakEnemies) {
    for (const weaponId of archetype.weaponIds) {
      assert.equal(
        getCatalogItemById(weaponId)?.effect.shieldGain ?? 0,
        0,
        `${archetype.id} should not carry shield item ${weaponId}`,
      );
    }
    const player: BattleCombatant = {
      id: "player-1",
      displayName: "생존자",
      teamId: "TeamA",
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      staminaRegen: 10,
      weight: dagger.weight,
      maxWeight: 50,
      time: 30,
      currentWeaponIndex: 0,
      weapons: [
        { ...dagger, tags: [...dagger.tags], effect: { ...dagger.effect } },
        null,
        null,
        null,
        null,
        null,
      ],
    };
    const enemy: BattleCombatant = {
      id: `npc:${archetype.id}`,
      displayName: archetype.name,
      teamId: "TeamB",
      hp: archetype.hp,
      maxHp: archetype.hp,
      stamina: archetype.stamina,
      maxStamina: archetype.stamina,
      staminaRegen: archetype.staminaRegen,
      weight: 5,
      maxWeight: 50,
      time: 30,
      currentWeaponIndex: 0,
      weapons: resolveEnemyArchetypeWeapons(archetype),
    };
    // 치명타가 전혀 없는 난수와 양쪽 모두 매번 치명타인 난수에서 모두 이긴다.
    for (const roll of [0.99, 0.5, 0.05]) {
      const log = simulateBattle([player, enemy], { random: () => roll });
      assert.equal(
        log.result.winnerTeamId,
        "TeamA",
        `${archetype.id} @${roll}`,
      );
    }
  }
});

test("후반 5티어 적은 복수 슬롯 시너지·소환을 실제로 발동한다", () => {
  const lateBoss = selectEnemyArchetype({
    timeMinutes: 310,
    districtKind: "INFRA",
    seed: 0,
  });
  assert.equal(lateBoss.tier, 5);
  const weapons = resolveEnemyArchetypeWeapons(lateBoss);
  const equippedCount = weapons.filter(Boolean).length;
  assert.ok(equippedCount >= 5);

  const carbine = getCatalogItemById("hanlim-relief-carbine")!;
  const player: BattleCombatant = {
    id: "player-1",
    displayName: "생존자",
    teamId: "TeamA",
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    weight: carbine.weight,
    maxWeight: 50,
    time: 260,
    currentWeaponIndex: 0,
    weapons: [
      { ...carbine, tags: [...carbine.tags], effect: { ...carbine.effect } },
      null,
      null,
      null,
      null,
      null,
    ],
  };
  const enemy: BattleCombatant = {
    id: `npc:${lateBoss.id}`,
    displayName: lateBoss.name,
    teamId: "TeamB",
    hp: lateBoss.hp,
    maxHp: lateBoss.hp,
    stamina: lateBoss.stamina,
    maxStamina: lateBoss.stamina,
    staminaRegen: lateBoss.staminaRegen,
    weight: 15,
    maxWeight: 50,
    time: 160,
    currentWeaponIndex: 0,
    weapons,
  };

  const log = simulateBattle([player, enemy], { random: () => 0.5 });
  const events = log.timeline.flatMap((entry) => entry.events);
  const enemyUsedSynergy = events.some(
    (event) => event.type === "SYNERGY" && event.actorId === enemy.id,
  );
  assert.equal(enemyUsedSynergy, true);
});

test("기초 무기 5종은 건물 수색 풀에서 제외되고 구역별 특색 NPC가 장착 및 확정 드랍한다", () => {
  const baseWeaponIds = [
    "wpn_dagger",
    "wpn_primary",
    "hanlim-relief-carbine",
    "hanlim-control-baton",
    "wpn_lifesaver",
  ] as const;

  for (const weaponId of baseWeaponIds) {
    for (const district of MAP_DISTRICTS) {
      assert.equal(
        district.materialIds.includes(weaponId),
        false,
        `${district.id} should not contain base weapon ${weaponId} in building search pool`,
      );
    }

    const droppers = findEnemyArchetypesByDropId(weaponId);
    assert.ok(
      droppers.length >= 1,
      `Expected at least one NPC archetype dropping ${weaponId}`,
    );
    for (const npc of droppers) {
      assert.equal(npc.guaranteedRewardId, weaponId);
      assert.ok(
        npc.weaponIds.includes(weaponId),
        `${npc.id} should equip its guaranteed reward ${weaponId}`,
      );
      assert.deepEqual(resolveEnemyRewardIds(npc), [weaponId]);
    }

    const dropDistricts = findWeaponDropDistricts(weaponId);
    assert.ok(
      dropDistricts.length >= 1,
      `Expected at least one drop district for ${weaponId}`,
    );
  }
});

test("필드 적대 NPC에는 기업·한림그룹 소속이 없으며 고유 무기 2종은 확정 드랍 대상이 아니다", () => {
  for (const archetype of ENEMY_ARCHETYPES) {
    assert.equal(
      archetype.faction.includes("기업") || archetype.faction.includes("한림"),
      false,
      `Hostile field NPC ${archetype.id} should not belong to corporate faction (${archetype.faction})`,
    );
    assert.notEqual(archetype.guaranteedRewardId, "wpn_sniper");
    assert.notEqual(archetype.guaranteedRewardId, "wpn_giant_slayer");
  }
});

function createDeterministicRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function buildTestPlayer(weaponIds: readonly string[]): BattleCombatant {
  const weapons: BattleCombatant["weapons"] = [
    null,
    null,
    null,
    null,
    null,
    null,
  ];
  weaponIds.forEach((id, index) => {
    const item = getCatalogItemById(id);
    assert.ok(item, `Unknown test loadout item: ${id}`);
    weapons[index] = {
      id: item.id,
      name: item.name,
      damage: item.damage,
      staminaCost: item.staminaCost,
      cooldownTicks: item.cooldownTicks,
      castTicks: item.castTicks,
      weight: item.weight,
      value: item.value,
      iconKey: item.iconKey,
      strategy: item.strategy,
      tags: [...item.tags],
      effect: { ...item.effect },
    };
  });
  return {
    id: "player-bench",
    displayName: "생존자",
    teamId: "TeamA",
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    weight: 10,
    maxWeight: 50,
    time: 0,
    currentWeaponIndex: 0,
    weapons,
  };
}

function runArchetypeMatchup(
  archetype: EnemyArchetype,
  weaponIds: readonly string[],
  runs = 20,
): { winRate: number; avgTicks: number; overloadCount: number } {
  const enemyTemplate: BattleCombatant = {
    id: `npc:${archetype.id}`,
    displayName: archetype.name,
    teamId: "TeamB",
    hp: archetype.hp,
    maxHp: archetype.hp,
    stamina: archetype.stamina,
    maxStamina: archetype.stamina,
    staminaRegen: archetype.staminaRegen,
    weight: 10,
    maxWeight: 50,
    time: 0,
    currentWeaponIndex: 0,
    weapons: resolveEnemyArchetypeWeapons(archetype),
  };

  let wins = 0;
  let totalTicks = 0;
  let overloadCount = 0;
  for (let run = 0; run < runs; run++) {
    const log = simulateBattle([buildTestPlayer(weaponIds), enemyTemplate], {
      random: createDeterministicRng(1000 + run),
    });
    if (log.result.winnerTeamId === "TeamA") wins++;
    totalTicks += log.result.durationTicks;
    if (log.result.durationTicks >= 40) overloadCount++;
  }

  return {
    winRate: wins / runs,
    avgTicks: totalTicks / runs,
    overloadCount,
  };
}

function runEnemyMatchup(
  archetypeId: string,
  weaponIds: readonly string[],
  runs = 20,
): { winRate: number; avgTicks: number; overloadCount: number } {
  const archetype = getEnemyArchetypeById(archetypeId);
  assert.ok(archetype, `Unknown archetype: ${archetypeId}`);
  return runArchetypeMatchup(archetype, weaponIds, runs);
}

test("전 티어 27종 아키타입은 표준 로드아웃 기준 목표 TTK 밴드 진입률 80% 이상과 T0·T1 목표 틱을 충족한다", () => {
  const targetTtkByTier: Record<number, readonly [number, number]> = {
    0: [3, 10],
    1: [5, 14],
    2: [8, 20],
    3: [10, 24],
    4: [12, 28],
    5: [12, 30],
  };

  const standardLoadoutByTier: Record<number, readonly string[]> = {
    0: ["wpn_dagger"],
    1: ["wpn_primary", "mat-tape"],
    2: ["eq-log-t1", "wpn_primary", "mat-tape"],
    3: ["eq-log-t1", "wpn_primary", "mat-tape", "mat-wire"],
    4: ["eq-log-t2a", "eq-cul-t1", "mat-tape", "mat-wire"],
    5: ["eq-log-t2a", "eq-cul-t2a", "wpn_primary", "mat-tape", "mat-wire"],
  };

  let inBandCount = 0;
  for (const archetype of ENEMY_ARCHETYPES) {
    const [minTicks, maxTicks] = targetTtkByTier[archetype.tier]!;
    const loadout = standardLoadoutByTier[archetype.tier]!;
    const stats = runEnemyMatchup(archetype.id, loadout, 20);

    if (stats.avgTicks >= minTicks && stats.avgTicks <= maxTicks) {
      inBandCount++;
    }

    if (archetype.tier === 0) {
      assert.equal(
        stats.winRate,
        1,
        `Tier 0 ${archetype.id} should have 100% dagger win rate`,
      );
      assert.ok(
        stats.avgTicks >= 3 && stats.avgTicks <= 10,
        `Tier 0 ${archetype.id} avgTicks=${stats.avgTicks.toFixed(1)} out of 3~10`,
      );
    }

    if (archetype.tier === 1) {
      assert.ok(
        stats.winRate >= 0.8,
        `Tier 1 ${archetype.id} winRate=${stats.winRate} should be >= 0.8`,
      );
      assert.ok(
        stats.avgTicks >= 5 && stats.avgTicks <= 14,
        `Tier 1 ${archetype.id} avgTicks=${stats.avgTicks.toFixed(1)} out of 5~14`,
      );
    }

    assert.equal(
      stats.overloadCount,
      0,
      `${archetype.id} should not stall into 40-tick overload`,
    );
  }

  const complianceRate = inBandCount / ENEMY_ARCHETYPES.length;
  assert.ok(
    complianceRate >= 0.8,
    `Expected >= 80% TTK compliance, got ${(complianceRate * 100).toFixed(1)}% (${inBandCount}/${ENEMY_ARCHETYPES.length})`,
  );
});

test("Tier 2~5 주요 벽·교착 아키타입은 일반 및 비메타 4~5슬롯 로드아웃으로 0% 전멸 벽·40틱 교착 없이 공략 가능하다", () => {
  const alternativeLoadoutsByTier: Record<
    number,
    ReadonlyArray<{ name: string; weaponIds: readonly string[] }>
  > = {
    2: [
      { name: "Std-T2", weaponIds: ["eq-log-t1", "wpn_primary", "mat-tape"] },
      { name: "Com-T2", weaponIds: ["mat-lens", "eq-com-t1", "mat-battery"] },
      { name: "Blade-T2", weaponIds: ["eq-cul-t1", "wpn_dagger", "mat-wire"] },
    ],
    3: [
      {
        name: "Std-T3",
        weaponIds: ["eq-log-t1", "wpn_primary", "mat-tape", "mat-wire"],
      },
      {
        name: "Full4-T3",
        weaponIds: ["eq-log-t1", "eq-cul-t1", "mat-stimulant", "mat-ceramic"],
      },
      {
        name: "Com4-T3",
        weaponIds: [
          "mat-lens",
          "eq-com-t1",
          "mat-battery",
          "hanlim-relief-carbine",
        ],
      },
    ],
    4: [
      {
        name: "Std-T4",
        weaponIds: ["eq-log-t2a", "eq-cul-t1", "mat-tape", "mat-wire"],
      },
      {
        name: "Full4-T4",
        weaponIds: ["eq-log-t2a", "eq-cul-t1", "mat-stimulant", "mat-ceramic"],
      },
      {
        name: "Com4-T4",
        weaponIds: ["eq-com-t2a", "eq-com-t1", "mat-lens", "mat-battery"],
      },
    ],
    5: [
      {
        name: "Std4-T5",
        weaponIds: ["eq-log-t2a", "eq-cul-t2a", "mat-tape", "mat-wire"],
      },
      {
        name: "Com4-T5",
        weaponIds: ["eq-com-t2a", "eq-com-t2b", "mat-lens", "mat-battery"],
      },
      {
        name: "Pub4-T5",
        weaponIds: ["eq-pub-t2a", "eq-pub-t2b", "mat-titanium", "mat-wire"],
      },
      {
        name: "Std-T5",
        weaponIds: [
          "eq-log-t2a",
          "eq-cul-t2a",
          "wpn_primary",
          "mat-tape",
          "mat-wire",
        ],
      },
      {
        name: "Full5-T5",
        weaponIds: [
          "eq-log-t2a",
          "eq-cul-t2a",
          "eq-cul-t1",
          "mat-stimulant",
          "mat-ceramic",
        ],
      },
      {
        name: "Com5-T5",
        weaponIds: [
          "eq-com-t2a",
          "eq-com-t2b",
          "eq-com-t1",
          "mat-lens",
          "mat-battery",
        ],
      },
    ],
  };

  const targetArchetypeIds = [
    "npc-ind-t2-early",
    "npc-med-medic",
    "npc-ind-enforcer",
    "npc-med-quarantine",
    "npc-ind-t4",
    "npc-med-t4",
    "npc-patrol-late",
    "npc-ind-juggernaut",
    "npc-inf-architect",
    "npc-med-swarm",
  ] as const;

  for (const archetypeId of targetArchetypeIds) {
    const archetype = getEnemyArchetypeById(archetypeId);
    assert.ok(archetype, `Missing archetype ${archetypeId}`);
    const loadouts = alternativeLoadoutsByTier[archetype.tier]!;

    for (const loadout of loadouts) {
      const stats = runArchetypeMatchup(archetype, loadout.weaponIds, 20);
      const minWinRate = archetype.tier === 5 ? 0.4 : 0;
      if (minWinRate > 0) {
        assert.ok(
          stats.winRate >= minWinRate,
          `${archetypeId} vs ${loadout.name} winRate=${stats.winRate} should be >= ${minWinRate}`,
        );
      } else {
        assert.ok(
          stats.winRate > 0,
          `${archetypeId} vs ${loadout.name} hit 0% wipe wall`,
        );
      }
      assert.equal(
        stats.overloadCount,
        0,
        `${archetypeId} vs ${loadout.name} stalled into 40-tick overload (avgTicks=${stats.avgTicks.toFixed(1)})`,
      );

      if (archetype.tier === 5) {
        const scaled330 = scaleEnemyArchetypeForTime(archetype, 330);
        const scaledStats = runArchetypeMatchup(
          scaled330,
          loadout.weaponIds,
          20,
        );
        assert.ok(
          scaledStats.winRate >= 0.4,
          `${archetypeId}@330m (hp=${scaled330.hp}) vs ${loadout.name} winRate=${scaledStats.winRate} should be >= 0.4`,
        );
        assert.equal(
          scaledStats.overloadCount,
          0,
          `${archetypeId}@330m (hp=${scaled330.hp}) vs ${loadout.name} stalled into 40-tick overload (avgTicks=${scaledStats.avgTicks.toFixed(1)})`,
        );
      }
    }
  }
});

test("장비 슬롯 경량화 후에도 구역별 핵심 파밍 보상(rewardIds) 매핑은 보존된다", () => {
  const expectedRewards: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["npc-ind-t2-early", ["eq-pub-t1", "mat-titanium", "mat-tape"]],
    ["npc-med-medic", ["wpn_lifesaver", "mat-biogel"]],
    ["npc-ind-enforcer", ["eq-pub-t1", "wpn_giant_slayer"]],
    ["npc-med-quarantine", ["eq-med-t1", "mat-biogel"]],
    ["npc-ind-t4", ["eq-pub-t2a", "mat-titanium", "mat-core"]],
    ["npc-med-t4", ["eq-med-t2b", "mat-anticoagulant", "mat-nanosuture"]],
    ["npc-patrol-late", ["eq-cul-t2a", "eq-log-t2a"]],
    ["npc-ind-juggernaut", ["eq-pub-t2b", "mat-core", "eq-summon-turret"]],
    ["npc-med-swarm", ["eq-mono-katana", "eq-summon-swarm", "eq-med-t2a"]],
  ];

  for (const [archetypeId, requiredRewards] of expectedRewards) {
    const archetype = getEnemyArchetypeById(archetypeId);
    assert.ok(archetype, `Missing archetype ${archetypeId}`);
    for (const rewardId of requiredRewards) {
      assert.ok(
        archetype.rewardIds.includes(rewardId),
        `${archetypeId} should retain ${rewardId} in rewardIds`,
      );
    }
  }
});

test("Tier 4~5 적은 4슬롯 staminaRegen=10 조합 기준 목표 TTK 하한(T4 >= 10틱, T5 >= 12틱)과 방어 슬롯 구성을 유지한다", () => {
  for (const archetypeId of ["npc-patrol-t4", "npc-inf-t4"] as const) {
    const archetype = getEnemyArchetypeById(archetypeId);
    assert.ok(archetype, `Missing archetype ${archetypeId}`);
    const hasDefenseOrHealSlot = archetype.weaponIds.some((weaponId) => {
      const item = getCatalogItemById(weaponId);
      return (
        item !== undefined &&
        (item.effect.type === "SHIELD" ||
          item.effect.type === "HEAL" ||
          (item.effect.shieldGain ?? 0) > 0)
      );
    });
    assert.equal(
      hasDefenseOrHealSlot,
      true,
      `${archetypeId} should equip at least one shield or heal item`,
    );
  }

  const tier4FourSlotLoadouts: ReadonlyArray<{
    name: string;
    weaponIds: readonly string[];
  }> = [
    {
      name: "Std4-T4",
      weaponIds: ["eq-log-t2a", "eq-cul-t1", "mat-tape", "mat-wire"],
    },
    {
      name: "Full4-T4",
      weaponIds: ["eq-log-t2a", "eq-cul-t1", "mat-stimulant", "mat-ceramic"],
    },
    {
      name: "Com4-T4",
      weaponIds: ["eq-com-t2a", "eq-com-t1", "mat-lens", "mat-battery"],
    },
    {
      name: "Cul4-T4",
      weaponIds: ["eq-cul-t2a", "eq-cul-t1", "mat-stimulant", "mat-wire"],
    },
    {
      name: "LogB4-T4",
      weaponIds: ["eq-log-t2b", "eq-log-t1", "mat-stimulant", "mat-tape"],
    },
    {
      name: "Inf4-T4",
      weaponIds: ["eq-inf-t2a", "eq-inf-t1", "mat-relay", "mat-battery"],
    },
    {
      name: "Pub4-T4",
      weaponIds: ["eq-pub-t2a", "eq-pub-t1", "mat-titanium", "mat-wire"],
    },
    {
      name: "Med4-T4",
      weaponIds: [
        "eq-med-t2b",
        "eq-log-t1",
        "mat-anticoagulant",
        "mat-nanosuture",
      ],
    },
    {
      name: "ComB4-T4",
      weaponIds: ["eq-com-t2b", "eq-com-t1", "mat-lens", "mat-battery"],
    },
    {
      name: "PubB4-T4",
      weaponIds: ["eq-pub-t2b", "eq-pub-t1", "mat-ceramic", "mat-wire"],
    },
    {
      name: "CulB4-T4",
      weaponIds: ["eq-cul-t2b", "eq-cul-t1", "mat-tape", "mat-wire"],
    },
    {
      name: "InfB4-T4",
      weaponIds: ["eq-inf-t2b", "eq-inf-t1", "mat-relay", "mat-ceramic"],
    },
  ];

  const tier4Archetypes = ENEMY_ARCHETYPES.filter((a) => a.tier === 4);
  let tier4TickSum = 0;
  let tier4MatchupCount = 0;
  for (const archetype of tier4Archetypes) {
    let archTickSum = 0;
    for (const loadout of tier4FourSlotLoadouts) {
      const stats = runArchetypeMatchup(archetype, loadout.weaponIds, 20);
      assert.equal(
        stats.overloadCount,
        0,
        `${archetype.id} vs ${loadout.name} stalled into 40-tick overload`,
      );
      archTickSum += stats.avgTicks;
      tier4TickSum += stats.avgTicks;
      tier4MatchupCount++;
    }
    const archAvgTicks = archTickSum / tier4FourSlotLoadouts.length;
    assert.ok(
      archAvgTicks >= 10,
      `Tier 4 ${archetype.id} 4-slot avgTicks=${archAvgTicks.toFixed(2)} should be >= 10`,
    );
  }
  const tier4AvgTicks = tier4TickSum / tier4MatchupCount;
  assert.ok(
    tier4AvgTicks >= 10,
    `Tier 4 overall 4-slot avgTicks=${tier4AvgTicks.toFixed(2)} should be >= 10`,
  );

  // 보수적 3슬롯 기준에서도 npc-patrol-t4와 npc-inf-t4가 10틱 하한을 이탈하지 않는다.
  const conservative3SlotLoadouts: ReadonlyArray<readonly string[]> = [
    ["eq-log-t2a", "eq-cul-t1", "mat-tape"],
    ["eq-com-t2a", "eq-com-t1", "mat-battery"],
    ["eq-pub-t2a", "eq-pub-t1", "mat-titanium"],
    ["eq-inf-t2a", "eq-inf-t1", "mat-relay"],
    ["eq-cul-t2a", "wpn_dagger", "mat-wire"],
  ];
  for (const archetypeId of ["npc-patrol-t4", "npc-inf-t4"] as const) {
    const archetype = getEnemyArchetypeById(archetypeId)!;
    let sumTicks = 0;
    for (const weaponIds of conservative3SlotLoadouts) {
      const stats = runArchetypeMatchup(archetype, weaponIds, 20);
      assert.equal(stats.overloadCount, 0);
      sumTicks += stats.avgTicks;
    }
    const avgTicks = sumTicks / conservative3SlotLoadouts.length;
    assert.ok(
      avgTicks >= 10,
      `Conservative 3-slot ${archetypeId} avgTicks=${avgTicks.toFixed(2)} should be >= 10`,
    );
  }

  const tier5FourSlotLoadouts: ReadonlyArray<{
    name: string;
    weaponIds: readonly string[];
  }> = [
    {
      name: "Std4-T5",
      weaponIds: ["eq-log-t2a", "eq-cul-t2a", "mat-tape", "mat-wire"],
    },
    {
      name: "Com4-T5",
      weaponIds: ["eq-com-t2a", "eq-com-t2b", "mat-lens", "mat-battery"],
    },
    {
      name: "Pub4-T5",
      weaponIds: ["eq-pub-t2a", "eq-pub-t2b", "mat-titanium", "mat-wire"],
    },
    {
      name: "Cul4-T5",
      weaponIds: ["eq-cul-t2a", "eq-cul-t2b", "mat-stimulant", "mat-wire"],
    },
    {
      name: "Inf4-T5",
      weaponIds: ["eq-inf-t2a", "eq-inf-t2b", "mat-relay", "mat-battery"],
    },
    {
      name: "Log4-T5",
      weaponIds: ["eq-log-t2a", "eq-log-t2b", "mat-stimulant", "mat-tape"],
    },
    {
      name: "Med4-T5",
      weaponIds: [
        "eq-med-t2b",
        "eq-log-t2a",
        "mat-anticoagulant",
        "mat-nanosuture",
      ],
    },
    {
      name: "Hyb-LogCom",
      weaponIds: ["eq-log-t2a", "eq-com-t2a", "mat-stimulant", "mat-battery"],
    },
    {
      name: "Hyb-PubInf",
      weaponIds: ["eq-pub-t2a", "eq-inf-t2a", "mat-ceramic", "mat-relay"],
    },
    {
      name: "Hyb-CulMed",
      weaponIds: [
        "eq-cul-t2a",
        "eq-med-t2b",
        "mat-anticoagulant",
        "mat-ceramic",
      ],
    },
  ];

  const tier5Archetypes = ENEMY_ARCHETYPES.filter((a) => a.tier === 5);
  let tier5TickSum = 0;
  let tier5MatchupCount = 0;
  for (const archetype of tier5Archetypes) {
    let archTickSum = 0;
    for (const loadout of tier5FourSlotLoadouts) {
      const stats = runArchetypeMatchup(archetype, loadout.weaponIds, 20);
      assert.equal(
        stats.overloadCount,
        0,
        `${archetype.id} vs ${loadout.name} stalled into 40-tick overload`,
      );
      archTickSum += stats.avgTicks;
      tier5TickSum += stats.avgTicks;
      tier5MatchupCount++;
    }
    const archAvgTicks = archTickSum / tier5FourSlotLoadouts.length;
    assert.ok(
      archAvgTicks >= 11,
      `Tier 5 ${archetype.id} 4-slot avgTicks=${archAvgTicks.toFixed(2)} should be >= 11`,
    );
  }
  const tier5AvgTicks = tier5TickSum / tier5MatchupCount;
  assert.ok(
    tier5AvgTicks >= 12,
    `Tier 5 overall 4-slot avgTicks=${tier5AvgTicks.toFixed(2)} should be >= 12`,
  );
});
