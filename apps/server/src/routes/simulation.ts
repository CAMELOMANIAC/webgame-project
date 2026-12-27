import {
  type BattleCombatant,
  resolveCatalogWeaponData,
  type WeaponData,
} from "@webgame/types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  MAX_ACTIVE_SUMMONS_PER_SUMMONER,
  MAX_SUMMON_COUNT_PER_USE,
  simulateBattle,
} from "../logic/simulateBattle";

const WeaponTagSchema = z.enum([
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

const SynergyTargetRuleSchema = z.enum([
  "NEXT",
  "PREV",
  "ADJACENT",
  "EDGES",
  "ALL_MELEE",
  "ALL_RANGED",
  "ALL_OTHER",
  "TAG",
]);

const StatusIdSchema = z.enum(["CORROSION", "OVERHEAT", "JAM"]);

const SlotModifierSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ECHO"), powerRatio: z.number().positive().optional() }),
  z.object({ kind: z.literal("INSTANT_CAST") }),
  z.object({ kind: z.literal("FREE_STAMINA") }),
  z.object({ kind: z.literal("SHIELD_PIERCE"), ratio: z.number().min(0).max(1) }),
  z.object({ kind: z.literal("INTERRUPT"), bonusDamage: z.number().nonnegative().optional() }),
]);

const WeaponEffectSchema = z.object({
  type: z
    .enum(["HEAL", "SYNERGY", "MATERIAL", "SHIELD", "CONSUMABLE", "SUMMON"])
    .optional(),
  itemKind: z.enum(["EQUIPMENT", "MATERIAL", "CONSUMABLE"]).optional(),
  tags: z.array(WeaponTagSchema).optional(),
  summon: z
    .object({
      id: z.string(),
      name: z.string(),
      hp: z.number().int().positive(),
      damage: z.number().int().nonnegative(),
      cooldownTicks: z.number().int().positive(),
      tags: z.array(WeaponTagSchema).optional(),
      count: z.number().int().positive().max(MAX_SUMMON_COUNT_PER_USE).optional(),
      maxActive: z
        .number()
        .int()
        .positive()
        .max(MAX_ACTIVE_SUMMONS_PER_SUMMONER)
        .optional(),
      strategy: z.enum(["WEAKEST", "STRONGEST", "RANDOM"]).optional(),
      shieldOnSummon: z.number().int().nonnegative().optional(),
      respawnOnlyWhenEmpty: z.boolean().optional(),
      healOnReactivate: z.number().int().nonnegative().optional(),
    })
    .optional(),
  amount: z.number().int().positive().optional(),
  hpThreshold: z.number().positive().max(1).optional(),
  oncePerBattle: z.boolean().optional(),
  shieldGain: z.number().int().nonnegative().optional(),
  target: SynergyTargetRuleSchema.optional(),
  targetTag: WeaponTagSchema.optional(),
  hasteTicks: z.number().int().nonnegative().optional(),
  damageBonus: z.number().int().nonnegative().optional(),
  critChanceBonus: z.number().min(0).max(1).optional(),
  shieldBonus: z.number().int().nonnegative().optional(),
  shieldPierce: z.number().min(0).max(1).optional(),
  staminaRestore: z.number().int().nonnegative().optional(),
  triggerEveryNHits: z.number().int().positive().optional(),
  grantModifier: SlotModifierSchema.optional(),
  applyStatus: z
    .object({
      status: StatusIdSchema,
      stacks: z.number().int().positive(),
    })
    .optional(),
  detonate: z
    .object({
      statuses: z.array(StatusIdSchema).optional(),
      damagePerStack: z.number().int().positive(),
    })
    .optional(),
  reactive: z
    .object({
      on: z.enum(["ADJACENT_USE", "ALLY_CRIT", "SHIELD_BREAK", "SUMMON_DEATH"]),
      every: z.number().int().positive().optional(),
      damage: z.number().int().nonnegative().optional(),
      hasteTarget: SynergyTargetRuleSchema.optional(),
      hasteTicks: z.number().int().nonnegative().optional(),
      selfHasteTicks: z.number().int().nonnegative().optional(),
      staminaRestore: z.number().int().nonnegative().optional(),
      shieldGain: z.number().int().nonnegative().optional(),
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

// 요청 데이터 스키마 정의
const WeaponSchema = z
  .object({
    id: z.string(),
    masterId: z.string().optional(),
    name: z.string(),
    damage: z.number().int().nonnegative(),
    staminaCost: z.number().int().nonnegative(),
    cooldownTicks: z.number().int().nonnegative(),
    castTicks: z.number().int().nonnegative(),
    weight: z.number().nonnegative(),
    value: z.number().nonnegative(),
    strategy: z.enum(["WEAKEST", "STRONGEST", "RANDOM"]).optional(),
    tags: z.array(WeaponTagSchema).optional(),
    effect: WeaponEffectSchema.optional(),
  })
  .refine(
    (weapon) =>
      !(weapon.effect?.type === "SUMMON" && weapon.effect.summon) ||
      (weapon.cooldownTicks >= 1 &&
        weapon.effect.summon.maxActive !== undefined),
    {
      message:
        "Summon weapons must have cooldownTicks >= 1 and summon.maxActive",
    },
  );

const UserSchema = z
  .object({
    id: z.string(),
    teamId: z.string(),
    displayName: z.string().max(100).optional(),
    hp: z.number().int().nonnegative(),
    maxHp: z.number().int().positive(),
    stamina: z.number().int().nonnegative(),
    maxStamina: z.number().int().positive(),
    staminaRegen: z.number().int().nonnegative(),
    weight: z.number().nonnegative(),
    maxWeight: z.number().positive(),
    time: z.number().int().nonnegative(),
    currentWeaponIndex: z.number().int().min(0).max(5),
    weapons: z.tuple([
      WeaponSchema.nullable(),
      WeaponSchema.nullable(),
      WeaponSchema.nullable(),
      WeaponSchema.nullable(),
      WeaponSchema.nullable(),
      WeaponSchema.nullable(),
    ]),
  })
  .refine(
    (player) =>
      player.hp <= player.maxHp && player.stamina <= player.maxStamina,
    {
      message: "Current stats exceed maximum",
    },
  );

const SimulateSchema = z.object({
  players: z
    .array(UserSchema)
    .max(32)
    .refine(
      (players) =>
        new Set(players.map((player) => player.id)).size === players.length,
      { message: "Duplicate combatant id" },
    ),
});

export function registerSimulationRoutes(fastify: FastifyInstance) {
  fastify.post("/battle/simulate", async (request, reply) => {
    try {
      const body = SimulateSchema.parse(request.body);
      const players = body.players.map((player) => ({
        ...player,
        weapons: player.weapons.map((weapon) =>
          weapon ? resolveCatalogWeaponData(weapon as WeaponData) : null,
        ) as BattleCombatant["weapons"],
      })) as BattleCombatant[];
      const result = simulateBattle(players);
      return result;
    } catch (error) {
      fastify.log.error(error);
      return reply.status(400).send({ error: "Invalid request data" });
    }
  });
}
