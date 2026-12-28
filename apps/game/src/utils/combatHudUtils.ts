import {
  COMBAT_LABELS,
  formatSlotModifierLabel,
  REACTIVE_TRIGGER_LABELS,
  STAT_LABELS,
  STATUS_LABELS,
} from "@webgame/types";

import {
  type CombatLogEntry,
  resolveCombatWeaponSource,
  type UnitCombatProjection,
} from "./combatProjection.ts";
import { formatDeathCauseDetails } from "./combatSummary.ts";

export type CombatPlaybackSpeed = 0 | 0.5 | 1 | 2;

export const PLAYBACK_SPEED_CYCLE: readonly CombatPlaybackSpeed[] = [
  1, 2, 0, 0.5,
];

export interface PlaybackSpeedMeta {
  value: CombatPlaybackSpeed;
  label: string;
  description: string;
  active: boolean;
}

const PLAYBACK_SPEED_META_MAP: Record<CombatPlaybackSpeed, PlaybackSpeedMeta> =
  {
    1: {
      value: 1,
      label: "1x",
      description: "1배속 재생",
      active: false,
    },
    2: {
      value: 2,
      label: "2x",
      description: "2배속 재생",
      active: true,
    },
    0: {
      value: 0,
      label: "||",
      description: "전투 일시정지",
      active: true,
    },
    0.5: {
      value: 0.5,
      label: "0.5x",
      description: "0.5배속 재생",
      active: true,
    },
  };

export function getNextPlaybackSpeed(
  current: CombatPlaybackSpeed,
): CombatPlaybackSpeed {
  const index = PLAYBACK_SPEED_CYCLE.indexOf(current);
  if (index === -1) return PLAYBACK_SPEED_CYCLE[0];
  return PLAYBACK_SPEED_CYCLE[(index + 1) % PLAYBACK_SPEED_CYCLE.length];
}

export function getPlaybackSpeedMeta(
  speed: CombatPlaybackSpeed,
): PlaybackSpeedMeta {
  return PLAYBACK_SPEED_META_MAP[speed];
}

export function getPlaybackSpeedAriaLabel(
  current: CombatPlaybackSpeed,
): string {
  const currentMeta = getPlaybackSpeedMeta(current);
  const nextMeta = getPlaybackSpeedMeta(getNextPlaybackSpeed(current));
  return `전투 속도 ${currentMeta.label} (${currentMeta.description}) · 탭하여 ${nextMeta.label}(${nextMeta.description}) 전환`;
}

export interface FormattedCombatLogItem {
  key: string;
  role: "self" | "ally" | "enemy";
  title: string;
  actorName: string;
  amountText: string;
  amountTone: "damage" | "heal" | "shield" | "neutral";
  isGene: boolean;
}

export function formatCombatLogEntry(
  entry: CombatLogEntry,
  unitsById: ReadonlyMap<string, UnitCombatProjection>,
  characterId?: string,
  selfTeamId?: string,
): FormattedCombatLogItem {
  const { event, damageAmount } = entry;
  const participantId =
    event.type === "DEATH"
      ? event.playerId
      : "actorId" in event && event.actorId
        ? event.actorId
        : event.type === "SUMMON"
          ? event.summonerId
          : event.type === "SHIELD" ||
              event.type === "HEAL" ||
              event.type === "DAMAGE" ||
              event.type === "STATUS_APPLY" ||
              event.type === "STATUS_TICK"
            ? event.targetId
            : null;

  const actorPlayer = participantId
    ? unitsById.get(participantId)?.combatant
    : undefined;
  const actorName =
    event.type === "DAMAGE" && event.isOverload
      ? `${COMBAT_LABELS.overload} → ${actorPlayer?.name ?? participantId ?? "대상"}`
      : (actorPlayer?.name ?? participantId ?? COMBAT_LABELS.system);

  const role: "self" | "ally" | "enemy" =
    actorPlayer && actorPlayer.id === characterId
      ? "self"
      : actorPlayer && selfTeamId && actorPlayer.teamId === selfTeamId
        ? "ally"
        : "enemy";

  const deathCause =
    event.type === "DEATH"
      ? formatDeathCauseDetails(
          event.cause,
          (id) => unitsById.get(id)?.combatant,
        )
      : null;

  const weaponSource =
    event.type === "SYNERGY"
      ? resolveCombatWeaponSource(actorPlayer, event.sourceSlotIndex)
      : event.type === "ATTACK" ||
          event.type === "CAST_CANCEL" ||
          event.type === "DETONATE" ||
          event.type === "REACTIVE_PROC" ||
          event.type === "SHIELD" ||
          event.type === "HEAL"
        ? resolveCombatWeaponSource(actorPlayer, event.weaponIndex)
        : null;

  const title =
    event.type === "DEATH"
      ? event.cause
        ? `전투 불능 · ${deathCause?.shortLabel ?? "원인 미상"}`
        : "전투 불능"
      : event.type === "ATTACK"
        ? `${weaponSource?.name ?? "공격"}${event.isEcho ? " · 연쇄" : ""}`
        : event.type === "CAST_CANCEL"
          ? `${weaponSource?.name ?? "시전"} 중단`
          : event.type === "STATUS_APPLY"
            ? `${STATUS_LABELS[event.status]} 부여`
            : event.type === "STATUS_TICK"
              ? `${STATUS_LABELS[event.status]} 지속 피해`
              : event.type === "DETONATE"
                ? `${weaponSource?.name ?? "기폭"} · 기폭`
                : event.type === "REACTIVE_PROC"
                  ? `${weaponSource?.name ?? "반응"} · ${REACTIVE_TRIGGER_LABELS[event.trigger]}`
                  : event.type === "DAMAGE" && event.isOverload
                    ? `${COMBAT_LABELS.overload} ${STAT_LABELS.damage}`
                    : event.type === "SYNERGY"
                      ? (weaponSource?.name ?? "장비 발동")
                      : event.type === "SHIELD"
                        ? (weaponSource?.name ?? STAT_LABELS.shield)
                        : event.type === "HEAL"
                          ? (weaponSource?.name ?? "회복")
                          : event.type === "SUMMON"
                            ? `소환 · ${event.combatant.name}`
                            : "전투";

  const synergyParts: string[] = [];
  if (event.type === "SYNERGY") {
    if (event.hasteTicks) synergyParts.push(`가속 -${event.hasteTicks}t`);
    if (event.damageBonus) {
      synergyParts.push(`${STAT_LABELS.damage} +${event.damageBonus}`);
    }
    if (event.critChanceBonus) {
      synergyParts.push(
        `${STAT_LABELS.crit} +${Math.round(event.critChanceBonus * 100)}%`,
      );
    }
    if (event.shieldBonus) {
      synergyParts.push(`${STAT_LABELS.shield} +${event.shieldBonus}`);
    }
    if (event.staminaRestore) {
      synergyParts.push(`${STAT_LABELS.stamina} +${event.staminaRestore}`);
    }
    if (event.modifier) {
      synergyParts.push(formatSlotModifierLabel(event.modifier));
    }
  }

  const amountText =
    event.type === "DEATH"
      ? event.cause?.amount
        ? `-${event.cause.amount}`
        : ""
      : event.type === "ATTACK"
        ? damageAmount !== null
          ? `-${damageAmount}`
          : ""
        : event.type === "CAST_CANCEL"
          ? "시전방해"
          : event.type === "STATUS_APPLY"
            ? `+${event.stacks} (${event.totalStacks})`
            : event.type === "STATUS_TICK"
              ? event.amount
                ? `-${event.amount}`
                : ""
              : event.type === "DETONATE"
                ? `-${event.damage} (×${event.consumedStacks})`
                : event.type === "REACTIVE_PROC"
                  ? "반응"
                  : event.type === "DAMAGE"
                    ? `-${event.amount}`
                    : event.type === "SYNERGY"
                      ? synergyParts.join(" · ")
                      : event.type === "SUMMON"
                        ? ""
                        : `+${event.amount}`;

  const amountTone: "damage" | "heal" | "shield" | "neutral" =
    event.type === "DEATH"
      ? "damage"
      : event.type === "ATTACK"
        ? damageAmount !== null && damageAmount > 0
          ? "damage"
          : "neutral"
        : event.type === "DAMAGE" ||
            event.type === "DETONATE" ||
            event.type === "STATUS_TICK"
          ? "damage"
          : event.type === "HEAL"
            ? "heal"
            : event.type === "SHIELD"
              ? "shield"
              : "neutral";

  return {
    key: `${event.id}-${event.timestamp}`,
    role,
    title,
    actorName,
    amountText,
    amountTone,
    isGene: Boolean(weaponSource?.isGene || deathCause?.isGene),
  };
}
