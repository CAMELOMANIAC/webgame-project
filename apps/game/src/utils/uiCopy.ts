import {
  COMBAT_LABELS,
  FATIGUE_RULES,
  type FoodBuffEffect,
  STAT_LABELS,
  WEAPON_TAG_LABELS,
} from "@webgame/types";

export { COMBAT_LABELS, STAT_LABELS };

export const EXHAUSTED_MULTIPLIER_LABEL = `×${FATIGUE_RULES.exhaustedTravelMultiplier}`;
export const EXHAUSTED_STATUS_BADGE_LABEL = `탈진 · 이동 ${EXHAUSTED_MULTIPLIER_LABEL}`;

export function formatFoodBuffLabel(
  activeBuff: FoodBuffEffect | null | undefined,
): string | null {
  if (!activeBuff) return null;
  const parts = [
    activeBuff.maxHpBonus
      ? `최대 ${STAT_LABELS.hp} +${activeBuff.maxHpBonus}`
      : null,
    activeBuff.meleeDamageBonus
      ? `${WEAPON_TAG_LABELS.MELEE} ${STAT_LABELS.damage} +${activeBuff.meleeDamageBonus}`
      : null,
    activeBuff.rangedCooldownReductionTicks
      ? `${WEAPON_TAG_LABELS.RANGED} ${STAT_LABELS.cooldown} -${activeBuff.rangedCooldownReductionTicks}초`
      : null,
    activeBuff.critChanceBonus
      ? `${STAT_LABELS.crit} +${Math.round(activeBuff.critChanceBonus * 100)}%`
      : null,
    activeBuff.tagDamageBonus
      ? `${WEAPON_TAG_LABELS[activeBuff.tagDamageBonus.tag] ?? activeBuff.tagDamageBonus.tag} ${STAT_LABELS.damage} +${activeBuff.tagDamageBonus.amount}`
      : null,
    activeBuff.startingShieldBonus
      ? `시작 ${STAT_LABELS.shield} +${activeBuff.startingShieldBonus}`
      : null,
    activeBuff.summonDamageBonus
      ? `소환수 ${STAT_LABELS.damage} +${activeBuff.summonDamageBonus}`
      : null,
    activeBuff.statusBonusStacks
      ? `상태이상 +${activeBuff.statusBonusStacks}스택`
      : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" · ") : null;
}

export function formatBuildingTooltipTitle(
  buildingName: string | null | undefined,
  categoryKo: string | null | undefined,
): string {
  const baseName = buildingName?.trim() || "미확인 건물";
  return categoryKo ? `${baseName} · ${categoryKo}` : baseName;
}
