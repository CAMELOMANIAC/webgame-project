import { z } from "zod";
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

export const WeaponTagSchema = z.enum([
  "MELEE",
  "RANGED",
  "BLADE",
  "FIREARM",
  "BLUNT",
  "TECH",
  "BIO",
  "CHEM",
  "ARMOR",
]);

export const SynergyTargetRuleSchema = z.enum([
  "NEXT",
  "PREV",
  "ADJACENT",
  "EDGES",
  "ALL_MELEE",
  "ALL_RANGED",
  "ALL_OTHER",
  "TAG",
]);

export const StatusIdSchema = z.enum(["CORROSION", "OVERHEAT", "JAM"]);

export const ReactiveTriggerEventSchema = z.enum([
  "ADJACENT_USE",
  "EQUIPPED_USE",
  "ALLY_CRIT",
  "ON_SELF_CRIT",
  "SHIELD_BREAK",
  "ON_HIT_TAKEN",
  "SUMMON_DEATH",
  "STATUS_APPLY",
]);

const StatusApplicationSchema = z.object({
  status: StatusIdSchema,
  stacks: z.number().int().positive(),
});

const DetonateEffectSchema = z.object({
  statuses: z.array(StatusIdSchema).optional(),
  damagePerStack: z.number().int().positive(),
});

export const SlotModifierSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("ECHO"),
    powerRatio: z.number().positive().optional(),
  }),
  z.object({ kind: z.literal("INSTANT_CAST") }),
  z.object({ kind: z.literal("FREE_STAMINA") }),
  z.object({
    kind: z.literal("SHIELD_PIERCE"),
    ratio: z.number().min(0).max(1),
  }),
  z.object({
    kind: z.literal("INTERRUPT"),
    bonusDamage: z.number().nonnegative().optional(),
  }),
]);

export const ConsumableEffectSchema = z.object({
  category: z.enum(["FOOD", "MEDICAL"]),
  useMinutes: z.number().int().nonnegative(),
  hpRestore: z.number().int().positive().optional(),
  fatigueRestore: z.number().int().positive().optional(),
  buff: z
    .object({
      maxHpBonus: z.number().int().positive().optional(),
      meleeDamageBonus: z.number().int().positive().optional(),
      rangedCooldownReductionTicks: z.number().int().positive().optional(),
      critChanceBonus: z.number().positive().max(1).optional(),
      tagDamageBonus: z
        .object({
          tag: WeaponTagSchema,
          amount: z.number().int().positive(),
        })
        .optional(),
      startingShieldBonus: z.number().int().positive().optional(),
      summonDamageBonus: z.number().int().positive().optional(),
      statusBonusStacks: z.number().int().positive().optional(),
    })
    .optional(),
});

const BaseSummonSchema = z.object({
  id: z.string(),
  name: z.string(),
  hp: z.number().int().positive(),
  damage: z.number().int().nonnegative(),
  cooldownTicks: z.number().int().positive(),
  tags: z.array(WeaponTagSchema).optional(),
  count: z.number().int().positive().optional(),
  maxActive: z.number().int().positive().optional(),
  strategy: z.enum(["WEAKEST", "STRONGEST", "RANDOM"]).optional(),
  shieldOnSummon: z.number().int().nonnegative().optional(),
  respawnOnlyWhenEmpty: z.boolean().optional(),
  aggroWeight: z.number().finite().positive().optional(),
});

const BaseWeaponEffectSchema = z.object({
  type: z
    .enum(["HEAL", "SYNERGY", "MATERIAL", "SHIELD", "CONSUMABLE", "SUMMON"])
    .optional(),
  itemKind: z.enum(["EQUIPMENT", "MATERIAL", "CONSUMABLE"]).optional(),
  tags: z.array(WeaponTagSchema).optional(),
  amount: z.number().int().positive().optional(),
  hpThreshold: z.number().positive().max(1).optional(),
  oncePerBattle: z.boolean().optional(),
  target: SynergyTargetRuleSchema.optional(),
  targetTag: WeaponTagSchema.optional(),
  shieldPierce: z.number().min(0).max(1).optional(),
  triggerEveryNHits: z.number().int().positive().optional(),
});

export const SimulationWeaponEffectSchema = BaseWeaponEffectSchema.extend({
  summon: BaseSummonSchema.extend({
    count: z.number().int().positive().max(MAX_SUMMON_COUNT_PER_USE).optional(),
    maxActive: z
      .number()
      .int()
      .positive()
      .max(MAX_ACTIVE_SUMMONS_PER_SUMMONER)
      .optional(),
    healOnReactivate: z.number().int().nonnegative().optional(),
  }).optional(),
  shieldGain: z.number().int().nonnegative().optional(),
  hasteTicks: z.number().int().nonnegative().optional(),
  damageBonus: z.number().int().nonnegative().optional(),
  critChanceBonus: z.number().min(0).max(1).optional(),
  shieldBonus: z.number().int().nonnegative().optional(),
  staminaRestore: z.number().int().nonnegative().optional(),
  nthHitBonus: z
    .object({
      damageMultiplier: z
        .number()
        .finite()
        .positive()
        .max(MAX_NTH_HIT_DAMAGE_MULTIPLIER)
        .optional(),
      bonusDamage: z
        .number()
        .int()
        .nonnegative()
        .max(MAX_NTH_HIT_BONUS_DAMAGE)
        .optional(),
      applyStatus: StatusApplicationSchema.optional(),
      detonate: DetonateEffectSchema.optional(),
    })
    .optional(),
  executeScaling: z
    .object({
      missingHpDamageMultiplier: z
        .number()
        .finite()
        .min(0)
        .max(MAX_EXECUTE_MULTIPLIER),
      hpThreshold: z.number().positive().max(1).optional(),
      maxBonusDamage: z
        .number()
        .int()
        .nonnegative()
        .max(MAX_EXECUTE_BONUS_DAMAGE)
        .optional(),
    })
    .optional(),
  shieldDamageRatio: z
    .number()
    .finite()
    .min(0)
    .max(MAX_SHIELD_DAMAGE_RATIO)
    .optional(),
  shieldDamageMaxBonus: z
    .number()
    .int()
    .nonnegative()
    .max(MAX_SHIELD_DAMAGE_BONUS)
    .optional(),
  rampPerTrigger: z
    .object({
      damageBonus: z
        .number()
        .int()
        .nonnegative()
        .max(MAX_RAMP_BONUS)
        .optional(),
      shieldGain: z.number().int().nonnegative().max(MAX_RAMP_BONUS).optional(),
      maxStacks: z.number().int().positive().max(MAX_RAMP_STACKS).optional(),
      maxBonus: z.number().int().nonnegative().max(MAX_RAMP_BONUS).optional(),
    })
    .optional(),
  grantModifier: SlotModifierSchema.optional(),
  applyStatus: StatusApplicationSchema.optional(),
  detonate: DetonateEffectSchema.optional(),
  reactive: z
    .object({
      on: ReactiveTriggerEventSchema,
      every: z.number().int().positive().optional(),
      triggerTag: WeaponTagSchema.optional(),
      triggerTags: z.array(WeaponTagSchema).optional(),
      triggerStatuses: z.array(StatusIdSchema).optional(),
      damage: z.number().int().nonnegative().optional(),
      hasteTarget: SynergyTargetRuleSchema.optional(),
      targetTag: WeaponTagSchema.optional(),
      hasteTicks: z.number().int().nonnegative().optional(),
      selfHasteTicks: z.number().int().nonnegative().optional(),
      staminaRestore: z.number().int().nonnegative().optional(),
      shieldGain: z.number().int().nonnegative().optional(),
      healAmount: z.number().int().nonnegative().optional(),
      applyStatus: z
        .object({
          status: StatusIdSchema,
          stacks: z.number().int().positive(),
        })
        .optional(),
      grantModifier: SlotModifierSchema.optional(),
    })
    .optional(),
  perTag: z
    .object({
      tag: WeaponTagSchema,
      damageBonus: z.number().int().nonnegative().optional(),
      shieldGain: z.number().int().nonnegative().optional(),
      healAmount: z.number().int().nonnegative().optional(),
      staminaRestore: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

export const BattleWeaponEffectSchema = BaseWeaponEffectSchema.extend({
  summon: BaseSummonSchema.extend({
    healOnReactivate: z.number().int().positive().optional(),
  }).optional(),
  consumable: ConsumableEffectSchema.optional(),
  shieldGain: z.number().int().positive().optional(),
  hasteTicks: z.number().int().positive().optional(),
  damageBonus: z.number().int().positive().optional(),
  critChanceBonus: z.number().positive().max(1).optional(),
  shieldBonus: z.number().int().positive().optional(),
  staminaRestore: z.number().int().positive().optional(),
  nthHitBonus: z
    .object({
      damageMultiplier: z
        .number()
        .finite()
        .positive()
        .max(MAX_NTH_HIT_DAMAGE_MULTIPLIER)
        .optional(),
      bonusDamage: z
        .number()
        .int()
        .positive()
        .max(MAX_NTH_HIT_BONUS_DAMAGE)
        .optional(),
      applyStatus: StatusApplicationSchema.optional(),
      detonate: DetonateEffectSchema.optional(),
    })
    .optional(),
  executeScaling: z
    .object({
      missingHpDamageMultiplier: z
        .number()
        .finite()
        .positive()
        .max(MAX_EXECUTE_MULTIPLIER),
      hpThreshold: z.number().positive().max(1).optional(),
      maxBonusDamage: z
        .number()
        .int()
        .positive()
        .max(MAX_EXECUTE_BONUS_DAMAGE)
        .optional(),
    })
    .optional(),
  shieldDamageRatio: z
    .number()
    .finite()
    .positive()
    .max(MAX_SHIELD_DAMAGE_RATIO)
    .optional(),
  shieldDamageMaxBonus: z
    .number()
    .int()
    .positive()
    .max(MAX_SHIELD_DAMAGE_BONUS)
    .optional(),
  rampPerTrigger: z
    .object({
      damageBonus: z.number().int().positive().max(MAX_RAMP_BONUS).optional(),
      shieldGain: z.number().int().positive().max(MAX_RAMP_BONUS).optional(),
      maxStacks: z.number().int().positive().max(MAX_RAMP_STACKS).optional(),
      maxBonus: z.number().int().positive().max(MAX_RAMP_BONUS).optional(),
    })
    .optional(),
  perTag: z
    .object({
      tag: WeaponTagSchema,
      damageBonus: z.number().int().positive().optional(),
      shieldGain: z.number().int().positive().optional(),
      healAmount: z.number().int().positive().optional(),
      staminaRestore: z.number().int().positive().optional(),
    })
    .optional(),
}).refine(
  (val) =>
    val.type !== undefined ||
    val.itemKind !== undefined ||
    val.tags !== undefined ||
    val.shieldGain !== undefined ||
    val.perTag !== undefined ||
    val.nthHitBonus !== undefined ||
    val.executeScaling !== undefined ||
    val.shieldDamageRatio !== undefined ||
    val.rampPerTrigger !== undefined,
);
