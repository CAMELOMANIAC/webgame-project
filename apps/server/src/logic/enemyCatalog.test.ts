import assert from "node:assert/strict";
import test from "node:test";
import {
  type BattleCombatant,
  ENEMY_ARCHETYPES,
  findEnemyArchetypesByDropId,
  findWeaponDropDistricts,
  getCatalogItemById,
  getEnemyArchetypeById,
  MAP_DISTRICTS,
  resolveEnemyArchetypeWeapons,
  resolveEnemyRewardIds,
  resolveEnemyTier,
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
      archetype.weaponIds.length >= minSlots &&
        archetype.weaponIds.length <= 6,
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
    weapons: [{ ...carbine, tags: [...carbine.tags], effect: { ...carbine.effect } }, null, null, null, null, null],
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
    weapons: [{ ...carbine, tags: [...carbine.tags], effect: { ...carbine.effect } }, null, null, null, null, null],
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


