import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type BattleCombatant,
  getCatalogItemById,
  type WeaponData,
  type WeaponSlots,
} from "@webgame/types";
import {
  evaluateCombatantPower,
  evaluateWeaponCombatPower,
  retreatDamageMultiplier,
} from "./retreat";

function requireWeapon(id: string): WeaponData {
  const item = getCatalogItemById(id);
  assert.ok(item, `카탈로그 아이템을 찾을 수 없습니다: ${id}`);
  return item;
}

function makeCombatant(
  id: string,
  teamId: string,
  weaponIds: readonly string[],
  maxHp = 100,
): BattleCombatant {
  const weapons: WeaponSlots = [null, null, null, null, null, null];
  for (let i = 0; i < Math.min(6, weaponIds.length); i++) {
    weapons[i] = requireWeapon(weaponIds[i]!);
  }
  return {
    id,
    teamId,
    displayName: id,
    hp: maxHp,
    maxHp,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 8,
    weight: 10,
    maxWeight: 50,
    time: 0,
    currentWeaponIndex: 0,
    weapons,
  };
}

test("0피해 전투 장비 6종은 모두 양의 전투력 기여도를 갖는다", () => {
  const zeroDamageIds = [
    "wpn_lifesaver",
    "eq-med-t1",
    "eq-med-t2a",
    "eq-trauma-autoinjector",
    "eq-summon-swarm",
    "eq-summon-turret",
  ] as const;

  for (const id of zeroDamageIds) {
    const weapon = requireWeapon(id);
    assert.equal(weapon.damage, 0, `${id}는 직접 피해가 0이어야 합니다.`);
    const power = evaluateWeaponCombatPower(weapon);
    assert.ok(
      power > 0,
      `${id}의 전투력 기여도는 0보다 커야 합니다 (actual=${power})`,
    );
  }

  assert.equal(evaluateWeaponCombatPower(null), 0);
});

test("Starter-2slot 대 4슬롯 소환·회복 고스트 매치업에서 retreatDamageMultiplier가 1.5 이상으로 산출된다", () => {
  const starterPlayer = makeCombatant("player", "A", [
    "wpn_primary",
    "wpn_dagger",
  ]);
  const summonHealGhost = makeCombatant("ghost", "B", [
    "eq-summon-swarm",
    "eq-summon-turret",
    "eq-med-t2a",
    "eq-trauma-autoinjector",
  ]);

  assert.ok(
    evaluateCombatantPower(summonHealGhost) >
      evaluateCombatantPower(starterPlayer),
  );
  const multiplier = retreatDamageMultiplier(starterPlayer, [summonHealGhost]);
  assert.ok(
    multiplier >= 1.5 && multiplier <= 2,
    `Starter-2slot vs 4슬롯 소환·회복 고스트 배율은 1.5~2.0 범위여야 합니다 (actual=${multiplier})`,
  );
});

test("retreatDamageMultiplier는 하한 1.0과 상한 2.0 범위를 유지한다", () => {
  const strongPlayer = makeCombatant(
    "player",
    "A",
    [
      "eq-summon-turret",
      "eq-summon-swarm",
      "eq-med-t2a",
      "eq-trauma-autoinjector",
    ],
    150,
  );
  const weakEnemy = makeCombatant("enemy-weak", "B", ["wpn_dagger"], 30);
  const overwhelmingEnemies = [
    makeCombatant(
      "boss-1",
      "B",
      ["eq-summon-turret", "eq-summon-swarm", "eq-med-t2a"],
      200,
    ),
    makeCombatant(
      "boss-2",
      "B",
      ["eq-summon-turret", "eq-summon-swarm", "eq-trauma-autoinjector"],
      200,
    ),
  ];

  assert.equal(retreatDamageMultiplier(strongPlayer, [weakEnemy]), 1);
  assert.equal(retreatDamageMultiplier(weakEnemy, overwhelmingEnemies), 2);
});
