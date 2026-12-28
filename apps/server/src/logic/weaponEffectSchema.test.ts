import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_CATALOG_ITEMS, GENE_CATALOG } from "@webgame/types";
import {
  MAX_ACTIVE_SUMMONS_PER_SUMMONER,
  MAX_EXECUTE_BONUS_DAMAGE,
  MAX_EXECUTE_MULTIPLIER,
  MAX_NTH_HIT_BONUS_DAMAGE,
  MAX_NTH_HIT_DAMAGE_MULTIPLIER,
  MAX_RAMP_BONUS,
  MAX_RAMP_STACKS,
  MAX_SHIELD_DAMAGE_BONUS,
  MAX_SHIELD_DAMAGE_RATIO,
  MAX_SUMMON_COUNT_PER_USE,
} from "./simulateBattle";
import {
  BattleWeaponEffectSchema,
  ConsumableEffectSchema,
  ReactiveTriggerEventSchema,
  SimulationWeaponEffectSchema,
  SlotModifierSchema,
  StatusIdSchema,
  SynergyTargetRuleSchema,
  WeaponTagSchema,
} from "./weaponEffectSchema";

test("공유 하위 스키마가 유효한 enum 및 discriminatedUnion 값을 파싱한다", () => {
  assert.equal(WeaponTagSchema.safeParse("TECH").success, true);
  assert.equal(WeaponTagSchema.safeParse("UNKNOWN").success, false);

  assert.equal(SynergyTargetRuleSchema.safeParse("ADJACENT").success, true);
  assert.equal(SynergyTargetRuleSchema.safeParse("SELF").success, false);

  assert.equal(StatusIdSchema.safeParse("CORROSION").success, true);
  assert.equal(StatusIdSchema.safeParse("BURN").success, false);

  assert.equal(
    SlotModifierSchema.safeParse({ kind: "SHIELD_PIERCE", ratio: 0 }).success,
    true,
  );
  assert.equal(
    SlotModifierSchema.safeParse({ kind: "INTERRUPT", bonusDamage: 0 }).success,
    true,
  );
  assert.equal(
    SlotModifierSchema.safeParse({ kind: "ECHO", powerRatio: 0 }).success,
    false,
  );

  assert.equal(
    ConsumableEffectSchema.safeParse({
      category: "FOOD",
      useMinutes: 0,
      hpRestore: 20,
      buff: {
        critChanceBonus: 0.25,
        tagDamageBonus: { tag: "MELEE", amount: 5 },
      },
    }).success,
    true,
  );
});

test("SimulationWeaponEffectSchema는 빈 객체와 0 값 경계 및 시뮬레이션 전용 필드를 허용한다", () => {
  assert.deepEqual(SimulationWeaponEffectSchema.parse({}), {});

  const zeroBoundaryEffect = {
    shieldGain: 0,
    hasteTicks: 0,
    damageBonus: 0,
    critChanceBonus: 0,
    shieldBonus: 0,
    shieldPierce: 0,
    staminaRestore: 0,
    summon: {
      id: "drone-1",
      name: "정찰 드론",
      hp: 10,
      damage: 0,
      cooldownTicks: 5,
      shieldOnSummon: 0,
      healOnReactivate: 0,
    },
    perTag: {
      tag: "TECH" as const,
      damageBonus: 0,
      shieldGain: 0,
      healAmount: 0,
      staminaRestore: 0,
    },
    grantModifier: {
      kind: "INTERRUPT" as const,
      bonusDamage: 0,
    },
    applyStatus: {
      status: "OVERHEAT" as const,
      stacks: 2,
    },
    detonate: {
      statuses: ["CORROSION" as const, "JAM" as const],
      damagePerStack: 4,
    },
    reactive: {
      on: "ADJACENT_USE" as const,
      every: 1,
      damage: 0,
      hasteTarget: "NEXT" as const,
      hasteTicks: 0,
      selfHasteTicks: 0,
      staminaRestore: 0,
      shieldGain: 0,
    },
  };

  const parsed = SimulationWeaponEffectSchema.safeParse(zeroBoundaryEffect);
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data, zeroBoundaryEffect);

  // consumable은 시뮬레이션 스키마에 정의되어 있지 않으므로 strip된다
  const withConsumable = SimulationWeaponEffectSchema.parse({
    type: "CONSUMABLE",
    consumable: { category: "MEDICAL", useMinutes: 5, hpRestore: 10 },
  });
  assert.equal("consumable" in withConsumable, false);

  // summon.count 및 summon.maxActive 상한 검증
  assert.equal(
    SimulationWeaponEffectSchema.safeParse({
      type: "SUMMON",
      summon: {
        id: "drone-1",
        name: "정찰 드론",
        hp: 10,
        damage: 1,
        cooldownTicks: 5,
        count: MAX_SUMMON_COUNT_PER_USE,
        maxActive: MAX_ACTIVE_SUMMONS_PER_SUMMONER,
        aggroWeight: 1.35,
      },
    }).success,
    true,
  );
  assert.equal(
    SimulationWeaponEffectSchema.safeParse({
      type: "SUMMON",
      summon: {
        id: "drone-1",
        name: "정찰 드론",
        hp: 10,
        damage: 1,
        cooldownTicks: 5,
        aggroWeight: 0,
      },
    }).success,
    false,
  );
  assert.equal(
    SimulationWeaponEffectSchema.safeParse({
      type: "SUMMON",
      summon: {
        id: "drone-1",
        name: "정찰 드론",
        hp: 10,
        damage: 1,
        cooldownTicks: 5,
        aggroWeight: -0.5,
      },
    }).success,
    false,
  );
  assert.equal(
    SimulationWeaponEffectSchema.safeParse({
      type: "SUMMON",
      summon: {
        id: "drone-1",
        name: "정찰 드론",
        hp: 10,
        damage: 1,
        cooldownTicks: 5,
        count: MAX_SUMMON_COUNT_PER_USE + 1,
      },
    }).success,
    false,
  );
  assert.equal(
    SimulationWeaponEffectSchema.safeParse({
      type: "SUMMON",
      summon: {
        id: "drone-1",
        name: "정찰 드론",
        hp: 10,
        damage: 1,
        cooldownTicks: 5,
        maxActive: MAX_ACTIVE_SUMMONS_PER_SUMMONER + 1,
      },
    }).success,
    false,
  );
});

test("BattleWeaponEffectSchema는 consumable을 허용하고 빈 객체 및 .positive() 필드의 0 값을 거부한다", () => {
  // 빈 객체 및 refine 대상 키가 없는 객체는 거부한다
  assert.equal(BattleWeaponEffectSchema.safeParse({}).success, false);
  assert.equal(
    BattleWeaponEffectSchema.safeParse({ damageBonus: 5 }).success,
    false,
  );

  // consumable을 허용한다
  const consumableEffect = {
    type: "CONSUMABLE" as const,
    itemKind: "CONSUMABLE" as const,
    consumable: {
      category: "FOOD" as const,
      useMinutes: 0,
      hpRestore: 30,
      fatigueRestore: 15,
      buff: {
        maxHpBonus: 20,
        meleeDamageBonus: 4,
        rangedCooldownReductionTicks: 2,
        critChanceBonus: 0.15,
        tagDamageBonus: {
          tag: "BLADE" as const,
          amount: 3,
        },
      },
    },
  };
  const parsedConsumable = BattleWeaponEffectSchema.safeParse(consumableEffect);
  assert.equal(parsedConsumable.success, true);
  assert.deepEqual(parsedConsumable.data, consumableEffect);

  // .positive() 필드의 0 값을 거부한다
  const zeroPositiveFields: Record<string, unknown>[] = [
    { type: "SHIELD", shieldGain: 0 },
    { type: "SYNERGY", hasteTicks: 0 },
    { type: "SYNERGY", damageBonus: 0 },
    { type: "SYNERGY", critChanceBonus: 0 },
    { type: "SYNERGY", shieldBonus: 0 },
    { type: "SYNERGY", staminaRestore: 0 },
    {
      type: "SUMMON",
      summon: {
        id: "drone-1",
        name: "정찰 드론",
        hp: 10,
        damage: 0,
        cooldownTicks: 5,
        healOnReactivate: 0,
      },
    },
    {
      type: "SUMMON",
      summon: {
        id: "drone-1",
        name: "정찰 드론",
        hp: 10,
        damage: 0,
        cooldownTicks: 5,
        aggroWeight: 0,
      },
    },
    { perTag: { tag: "TECH", damageBonus: 0 } },
    { perTag: { tag: "TECH", shieldGain: 0 } },
    { perTag: { tag: "TECH", healAmount: 0 } },
    { perTag: { tag: "TECH", staminaRestore: 0 } },
  ];

  for (const input of zeroPositiveFields) {
    assert.equal(
      BattleWeaponEffectSchema.safeParse(input).success,
      false,
      `Expected BattleWeaponEffectSchema to reject ${JSON.stringify(input)}`,
    );
  }

  // nonnegative 허용 필드(shieldPierce, summon.damage, summon.shieldOnSummon)는 0을 허용한다
  const allowedZeroFields = BattleWeaponEffectSchema.safeParse({
    type: "SUMMON",
    shieldPierce: 0,
    summon: {
      id: "drone-1",
      name: "정찰 드론",
      hp: 10,
      damage: 0,
      cooldownTicks: 5,
      shieldOnSummon: 0,
      healOnReactivate: 1,
      aggroWeight: 0.65,
    },
  });
  assert.equal(allowedZeroFields.success, true);
  assert.equal(allowedZeroFields.data.summon?.aggroWeight, 0.65);

  // 시뮬레이션 전용 필드는 strip된다
  const stripped = BattleWeaponEffectSchema.parse({
    type: "SYNERGY",
    grantModifier: { kind: "FREE_STAMINA" },
    applyStatus: { status: "CORROSION", stacks: 1 },
    detonate: { damagePerStack: 5 },
    reactive: { on: "ALLY_CRIT", damage: 3 },
  });
  assert.deepEqual(stripped, { type: "SYNERGY" });
});

test("신규 선언형 전투 프리미티브가 SimulationWeaponEffectSchema와 BattleWeaponEffectSchema에서 유효성 및 범위 제약을 검증한다", () => {
  assert.equal(
    ReactiveTriggerEventSchema.safeParse("ON_SELF_CRIT").success,
    true,
  );
  assert.equal(
    ReactiveTriggerEventSchema.safeParse("ON_HIT_TAKEN").success,
    true,
  );
  assert.equal(ReactiveTriggerEventSchema.safeParse("ON_DODGE").success, false);

  const validNewPrimitives = {
    triggerEveryNHits: 3,
    nthHitBonus: {
      damageMultiplier: 1.5,
      bonusDamage: 8,
      applyStatus: { status: "OVERHEAT" as const, stacks: 2 },
      detonate: { statuses: ["CORROSION" as const], damagePerStack: 5 },
    },
    executeScaling: {
      missingHpDamageMultiplier: 0.8,
      hpThreshold: 0.5,
      maxBonusDamage: 25,
    },
    shieldDamageRatio: 0.5,
    shieldDamageMaxBonus: 20,
    rampPerTrigger: {
      damageBonus: 3,
      shieldGain: 2,
      maxStacks: 5,
      maxBonus: 15,
    },
  };

  assert.equal(
    SimulationWeaponEffectSchema.safeParse({
      ...validNewPrimitives,
      reactive: { on: "ON_SELF_CRIT", selfHasteTicks: 2 },
    }).success,
    true,
  );
  assert.equal(
    SimulationWeaponEffectSchema.safeParse({
      reactive: { on: "ON_HIT_TAKEN", damage: 6, shieldGain: 4 },
    }).success,
    true,
  );
  assert.equal(
    BattleWeaponEffectSchema.safeParse(validNewPrimitives).success,
    true,
  );

  // BattleWeaponEffectSchema는 신규 프리미티브 단독 선언도 refine을 통과시킨다
  assert.equal(
    BattleWeaponEffectSchema.safeParse({ shieldDamageRatio: 0.4 }).success,
    true,
  );
  assert.equal(
    BattleWeaponEffectSchema.safeParse({
      executeScaling: { missingHpDamageMultiplier: 0.5 },
    }).success,
    true,
  );
  assert.equal(
    BattleWeaponEffectSchema.safeParse({
      rampPerTrigger: { damageBonus: 2, maxStacks: 3 },
    }).success,
    true,
  );

  // SimulationWeaponEffectSchema 0 경계 허용
  assert.equal(
    SimulationWeaponEffectSchema.safeParse({
      nthHitBonus: { bonusDamage: 0 },
      executeScaling: { missingHpDamageMultiplier: 0, maxBonusDamage: 0 },
      shieldDamageRatio: 0,
      shieldDamageMaxBonus: 0,
      rampPerTrigger: { damageBonus: 0, shieldGain: 0, maxBonus: 0 },
    }).success,
    true,
  );

  // 음수 및 상한 초과 입력은 두 스키마 모두 거부한다
  const invalidCases: Record<string, unknown>[] = [
    { nthHitBonus: { damageMultiplier: 0 } },
    { nthHitBonus: { damageMultiplier: -1 } },
    { nthHitBonus: { damageMultiplier: MAX_NTH_HIT_DAMAGE_MULTIPLIER + 0.1 } },
    { nthHitBonus: { bonusDamage: -1 } },
    { nthHitBonus: { bonusDamage: MAX_NTH_HIT_BONUS_DAMAGE + 1 } },
    { executeScaling: { missingHpDamageMultiplier: -0.1 } },
    {
      executeScaling: {
        missingHpDamageMultiplier: MAX_EXECUTE_MULTIPLIER + 0.1,
      },
    },
    { executeScaling: { missingHpDamageMultiplier: 0.5, hpThreshold: 0 } },
    { executeScaling: { missingHpDamageMultiplier: 0.5, hpThreshold: 1.1 } },
    { executeScaling: { missingHpDamageMultiplier: 0.5, maxBonusDamage: -1 } },
    {
      executeScaling: {
        missingHpDamageMultiplier: 0.5,
        maxBonusDamage: MAX_EXECUTE_BONUS_DAMAGE + 1,
      },
    },
    { shieldDamageRatio: -0.1 },
    { shieldDamageRatio: MAX_SHIELD_DAMAGE_RATIO + 0.1 },
    { shieldDamageMaxBonus: -1 },
    { shieldDamageMaxBonus: MAX_SHIELD_DAMAGE_BONUS + 1 },
    { rampPerTrigger: { damageBonus: -1 } },
    { rampPerTrigger: { shieldGain: -1 } },
    { rampPerTrigger: { maxStacks: 0 } },
    { rampPerTrigger: { maxStacks: MAX_RAMP_STACKS + 1 } },
    { rampPerTrigger: { maxBonus: -1 } },
    { rampPerTrigger: { maxBonus: MAX_RAMP_BONUS + 1 } },
  ];

  for (const input of invalidCases) {
    assert.equal(
      SimulationWeaponEffectSchema.safeParse(input).success,
      false,
      `Expected SimulationWeaponEffectSchema to reject ${JSON.stringify(input)}`,
    );
    assert.equal(
      BattleWeaponEffectSchema.safeParse(input).success,
      false,
      `Expected BattleWeaponEffectSchema to reject ${JSON.stringify(input)}`,
    );
  }

  // BattleWeaponEffectSchema는 0 경계도 거부한다
  const battleZeroCases: Record<string, unknown>[] = [
    { nthHitBonus: { bonusDamage: 0 } },
    { executeScaling: { missingHpDamageMultiplier: 0 } },
    { executeScaling: { missingHpDamageMultiplier: 0.5, maxBonusDamage: 0 } },
    { shieldDamageRatio: 0 },
    { type: "SHIELD", shieldDamageMaxBonus: 0 },
    { rampPerTrigger: { damageBonus: 0 } },
    { rampPerTrigger: { shieldGain: 0 } },
    { rampPerTrigger: { maxBonus: 0 } },
  ];
  for (const input of battleZeroCases) {
    assert.equal(
      BattleWeaponEffectSchema.safeParse(input).success,
      false,
      `Expected BattleWeaponEffectSchema to reject zero value ${JSON.stringify(input)}`,
    );
  }
});

test("ConsumableEffectSchema가 아키타입 연계 FoodBuffEffect 선택 필드를 검증하고 0/음수를 거부한다", () => {
  const valid = ConsumableEffectSchema.safeParse({
    category: "FOOD",
    useMinutes: 0,
    fatigueRestore: 30,
    buff: {
      startingShieldBonus: 10,
      summonDamageBonus: 2,
      statusBonusStacks: 1,
    },
  });
  assert.equal(valid.success, true);

  for (const invalidBuff of [
    { startingShieldBonus: 0 },
    { startingShieldBonus: -5 },
    { summonDamageBonus: 0 },
    { summonDamageBonus: -1 },
    { statusBonusStacks: 0 },
    { statusBonusStacks: -2 },
  ]) {
    assert.equal(
      ConsumableEffectSchema.safeParse({
        category: "FOOD",
        useMinutes: 0,
        buff: invalidBuff,
      }).success,
      false,
      `Expected ConsumableEffectSchema to reject ${JSON.stringify(invalidBuff)}`,
    );
  }
});

test("ALL_CATALOG_ITEMS와 GENE_CATALOG의 모든 효과가 SimulationWeaponEffectSchema 및 BattleWeaponEffectSchema를 통과한다", () => {
  for (const item of ALL_CATALOG_ITEMS) {
    const simResult = SimulationWeaponEffectSchema.safeParse(item.effect);
    assert.equal(
      simResult.success,
      true,
      `SimulationWeaponEffectSchema failed for ${item.id}: ${simResult.success ? "" : simResult.error.message}`,
    );
    const battleResult = BattleWeaponEffectSchema.safeParse(item.effect);
    assert.equal(
      battleResult.success,
      true,
      `BattleWeaponEffectSchema failed for ${item.id}: ${battleResult.success ? "" : battleResult.error.message}`,
    );
  }

  for (const gene of GENE_CATALOG) {
    if (gene.active?.effect) {
      const simResult = SimulationWeaponEffectSchema.safeParse(
        gene.active.effect,
      );
      assert.equal(
        simResult.success,
        true,
        `SimulationWeaponEffectSchema failed for gene ${gene.id}: ${simResult.success ? "" : simResult.error.message}`,
      );
      const battleResult = BattleWeaponEffectSchema.safeParse(
        gene.active.effect,
      );
      assert.equal(
        battleResult.success,
        true,
        `BattleWeaponEffectSchema failed for gene ${gene.id}: ${battleResult.success ? "" : battleResult.error.message}`,
      );
    }
    if (gene.passive?.reactive) {
      const simReactiveResult = SimulationWeaponEffectSchema.safeParse({
        reactive: gene.passive.reactive,
      });
      assert.equal(
        simReactiveResult.success,
        true,
        `SimulationWeaponEffectSchema failed for passive reactive of gene ${gene.id}`,
      );
    }
  }
});
