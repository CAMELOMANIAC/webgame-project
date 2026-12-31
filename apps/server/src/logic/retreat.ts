import { createCipheriv, randomBytes } from "node:crypto";
import type {
  BattleCombatant,
  BattleLog,
  RaidBattleResult,
  RetreatResolution,
  WeaponData,
} from "@webgame/types";

export const retreatChoiceMs = 5_000;
// Covers travel and replay before the client opens the choice window.
export const retreatPlaybackLimitMs = 30 * 60_000;

export interface UnsettledPendingRetreat {
  id: string;
  fullLog: RaidBattleResult;
  openingLog: RaidBattleResult;
  key: string;
  rewardIds: string[];
  hp: number;
  stamina?: number;
  returnNodeId: number;
  returnBuildingId: number | null;
  missionEncounter: boolean;
  /** 전투 시작 시 확정한 임무. 정산 때 이 임무만 회수한다. */
  missionQuestId?: string;
  deadline: number;
  ready: boolean;
  resolution?: undefined;
}

export interface ResolvedPendingRetreat {
  id: string;
  resolution: RetreatResolution;
}

export type PendingRetreat = UnsettledPendingRetreat | ResolvedPendingRetreat;

export function evaluateWeaponCombatPower(weapon: WeaponData | null): number {
  if (!weapon) return 0;

  const cycleTicks = Math.max(1, weapon.cooldownTicks, weapon.castTicks);
  let score = 0;

  if (weapon.damage > 0) {
    score += (weapon.damage / cycleTicks) * 10;
  }

  const effect = weapon.effect;
  if (effect) {
    if (effect.summon) {
      const count = Math.max(1, effect.summon.count ?? 1);
      const summonCooldown = Math.max(1, effect.summon.cooldownTicks);
      const summonDps = (effect.summon.damage / summonCooldown) * count;
      score += summonDps * 8;
      score += effect.summon.hp * count * 0.4;
      if (effect.summon.shieldOnSummon && effect.summon.shieldOnSummon > 0) {
        score += effect.summon.shieldOnSummon * 0.5;
      }
      if (
        effect.summon.healOnReactivate &&
        effect.summon.healOnReactivate > 0
      ) {
        score += (effect.summon.healOnReactivate / cycleTicks) * 3;
      }
    }

    if (effect.type === "HEAL" && effect.amount && effect.amount > 0) {
      const thresholdWeight = Math.max(
        0.4,
        Math.min(1, effect.hpThreshold ?? 1),
      );
      if (effect.oncePerBattle) {
        score += effect.amount * 0.45 * thresholdWeight;
      } else {
        score += (effect.amount / cycleTicks) * 5 * thresholdWeight;
      }
    }

    if (effect.shieldGain && effect.shieldGain > 0) {
      score += (effect.shieldGain / cycleTicks) * 4.5;
    }

    if (effect.shieldBonus && effect.shieldBonus > 0) {
      score += (effect.shieldBonus / cycleTicks) * 2.5;
    }

    const targetWeight =
      effect.target === "ALL_OTHER"
        ? 2
        : effect.target === "ADJACENT" || effect.target === "TAG"
          ? 1.5
          : 1;

    if (effect.hasteTicks && effect.hasteTicks > 0) {
      score += (effect.hasteTicks / cycleTicks) * 12 * targetWeight;
    }

    if (effect.damageBonus && effect.damageBonus > 0) {
      score += (effect.damageBonus / cycleTicks) * 4 * targetWeight;
    }

    if (effect.critChanceBonus && effect.critChanceBonus > 0) {
      score += (effect.critChanceBonus / cycleTicks) * 20 * targetWeight;
    }

    if (effect.staminaRestore && effect.staminaRestore > 0) {
      score += (effect.staminaRestore / cycleTicks) * 1.5;
    }

    if (effect.reactive) {
      const frequency = 1 / Math.max(1, effect.reactive.every ?? 1);
      const reactivePower =
        (effect.reactive.damage ?? 0) * 0.8 +
        (effect.reactive.shieldGain ?? 0) * 0.6 +
        (effect.reactive.healAmount ?? 0) * 0.6 +
        ((effect.reactive.hasteTicks ?? 0) +
          (effect.reactive.selfHasteTicks ?? 0)) *
          4 +
        (effect.reactive.staminaRestore ?? 0) * 0.3;
      score += reactivePower * frequency;
    }

    if (effect.perTag) {
      score +=
        (effect.perTag.damageBonus ?? 0) * 1.2 +
        (effect.perTag.healAmount ?? 0) * 0.8 +
        (effect.perTag.shieldGain ?? 0) * 0.8 +
        (effect.perTag.staminaRestore ?? 0) * 0.4;
    }
  }

  if (weapon.value > 0) {
    score += Math.min(25, weapon.value * 0.02);
  }

  return score;
}

export function evaluateCombatantPower(unit: BattleCombatant): number {
  return (
    unit.maxHp +
    unit.weapons.reduce(
      (sum, weapon) => sum + evaluateWeaponCombatPower(weapon),
      0,
    )
  );
}

export function retreatDamageMultiplier(
  player: BattleCombatant,
  enemies: BattleCombatant[],
) {
  return Math.min(
    2,
    Math.max(
      1,
      enemies.reduce((sum, enemy) => sum + evaluateCombatantPower(enemy), 0) /
        Math.max(1, evaluateCombatantPower(player)),
    ),
  );
}

export function sealBattleTimeline(
  continuation: Pick<BattleLog, "timeline" | "finalState" | "result">,
) {
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(continuation), "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return {
    key: key.toString("base64"),
    iv: iv.toString("base64"),
    ciphertext: encrypted.toString("base64"),
  };
}
