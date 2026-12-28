import { getCatalogItemById, isConsumableWeaponEffect } from "@webgame/types";

import { FATIGUE_WARNING_RATIO } from "@/utils/fieldStatus";
import type { CharacterResponse } from "@/utils/hooks/useGetCharacter";
import { STAT_LABELS } from "@/utils/uiCopy";

export type StagingReadinessWarningCode =
  | "UNARMED"
  | "INJURED"
  | "LOW_FATIGUE"
  | "NO_CONSUMABLES";

export interface StagingReadinessWarning {
  code: StagingReadinessWarningCode;
  label: string;
  detail: string;
  telemetry: string;
}

export interface StagingReadinessEvaluation {
  isReady: boolean;
  warnings: StagingReadinessWarning[];
  equippedCount: number;
  consumableCount: number;
}

function isInventorySlotConsumable(
  slot: CharacterResponse["inventory"][number],
): boolean {
  if (!slot.weaponMaster || slot.quantity <= 0) return false;
  if (isConsumableWeaponEffect(slot.weaponMaster.effect)) return true;
  if (slot.weaponMaster.effect?.itemKind === "CONSUMABLE") return true;
  const catalog = getCatalogItemById(slot.weaponMaster.id);
  return catalog?.effect.itemKind === "CONSUMABLE";
}

export function evaluateStagingReadiness(params: {
  character: Pick<
    CharacterResponse,
    "hp" | "maxHp" | "fatigue" | "maxFatigue" | "equipment" | "inventory"
  >;
  liveHp?: number;
  liveFatigue?: number;
}): StagingReadinessEvaluation {
  const { character } = params;
  const hp = params.liveHp ?? character.hp;
  const fatigue = params.liveFatigue ?? character.fatigue;
  const warnings: StagingReadinessWarning[] = [];

  const equippedCount = character.equipment.filter(
    (slot) => slot.weaponMaster !== null,
  ).length;
  if (equippedCount === 0) {
    warnings.push({
      code: "UNARMED",
      label: "비무장 상태",
      detail: "장착된 장비 없이 진입합니다.",
      telemetry: "장비 0/6",
    });
  }

  if (hp < character.maxHp) {
    warnings.push({
      code: "INJURED",
      label: "체력 미회복",
      detail: "부상 상태로 진입합니다.",
      telemetry: `${STAT_LABELS.hp} ${hp}/${character.maxHp}`,
    });
  }

  const isExhausted = fatigue <= 0;
  const isLowFatigue =
    isExhausted ||
    (character.maxFatigue > 0 &&
      fatigue / character.maxFatigue <= FATIGUE_WARNING_RATIO);
  if (isLowFatigue) {
    warnings.push({
      code: "LOW_FATIGUE",
      label: isExhausted ? "탈진 상태" : "피로도 부족",
      detail: isExhausted
        ? "이동 시간 증가 및 전투 재사용 지연이 적용됩니다."
        : "탐사 중 탈진 위험이 높습니다.",
      telemetry: `ENG ${fatigue}/${character.maxFatigue}`,
    });
  }

  const consumableCount = character.inventory.reduce(
    (total, slot) =>
      total + (isInventorySlotConsumable(slot) ? slot.quantity : 0),
    0,
  );
  if (consumableCount === 0) {
    warnings.push({
      code: "NO_CONSUMABLES",
      label: "소모품 미휴대",
      detail: "가방에 회복·식량 소모품이 없습니다.",
      telemetry: "소모품 0개",
    });
  }

  return {
    isReady: warnings.length === 0,
    warnings,
    equippedCount,
    consumableCount,
  };
}
