import {
  FATIGUE_RULES,
  type FoodBuffEffect,
  WEAPON_TAG_LABELS,
} from "@webgame/types";

export const STAT_LABELS = {
  hp: "HP",
  stamina: "STM",
  fatigue: "피로도",
} as const;

export const EXHAUSTED_MULTIPLIER_LABEL = `×${FATIGUE_RULES.exhaustedTravelMultiplier}`;
export const EXHAUSTED_STATUS_BADGE_LABEL = `탈진 · 이동 ${EXHAUSTED_MULTIPLIER_LABEL}`;

export function formatFoodBuffLabel(
  activeBuff: FoodBuffEffect | null | undefined,
): string | null {
  if (!activeBuff) return null;
  const parts = [
    activeBuff.maxHpBonus ? `최대 체력 +${activeBuff.maxHpBonus}` : null,
    activeBuff.meleeDamageBonus
      ? `근접 피해 +${activeBuff.meleeDamageBonus}`
      : null,
    activeBuff.rangedCooldownReductionTicks
      ? `원거리 재사용 -${activeBuff.rangedCooldownReductionTicks}초`
      : null,
    activeBuff.critChanceBonus
      ? `치명타 +${Math.round(activeBuff.critChanceBonus * 100)}%`
      : null,
    activeBuff.tagDamageBonus
      ? `${WEAPON_TAG_LABELS[activeBuff.tagDamageBonus.tag] ?? activeBuff.tagDamageBonus.tag} 피해 +${activeBuff.tagDamageBonus.amount}`
      : null,
    activeBuff.startingShieldBonus
      ? `시작 보호막 +${activeBuff.startingShieldBonus}`
      : null,
    activeBuff.summonDamageBonus
      ? `소환수 피해 +${activeBuff.summonDamageBonus}`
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
