import type { SynergyTargetRule, WeaponData, WeaponTag } from "./index";
import { getWeaponTags } from "./itemCatalog";

export type SynergyWeaponLike = Pick<WeaponData, "id" | "name" | "effect"> & {
  tags?: readonly WeaponTag[];
};

/**
 * 위치·태그 시너지 규칙에 따라 대상 슬롯 인덱스 목록을 계산합니다.
 * 서버 전투 시뮬레이션과 클라이언트 배치 프리뷰가 동일한 규칙을 공유합니다.
 */
export function resolveSynergyTargets<T extends SynergyWeaponLike>(
  weapons: ReadonlyArray<T | null | undefined>,
  sourceSlotIndex: number,
  rule: SynergyTargetRule,
  targetTag?: WeaponTag,
  slotCount: number = weapons.length,
): number[] {
  const len = Math.max(0, Math.min(slotCount, weapons.length));
  if (len === 0) return [];

  const isTargetable = (idx: number) =>
    idx >= 0 && idx < len && idx !== sourceSlotIndex && Boolean(weapons[idx]);

  const equippedWeapons = weapons.slice(0, len);
  const isPositionalRule =
    rule === "NEXT" ||
    rule === "PREV" ||
    rule === "ADJACENT" ||
    rule === "EDGES";
  if (isPositionalRule && (sourceSlotIndex < 0 || sourceSlotIndex >= len)) {
    return [];
  }

  let candidates: number[];
  switch (rule) {
    case "NEXT":
      candidates = [(sourceSlotIndex + 1) % len];
      break;
    case "PREV":
      candidates = [(sourceSlotIndex - 1 + len) % len];
      break;
    case "ADJACENT":
      candidates = [
        (sourceSlotIndex - 1 + len) % len,
        (sourceSlotIndex + 1) % len,
      ];
      break;
    case "EDGES":
      candidates = [0, len - 1];
      break;
    case "ALL_MELEE":
      candidates = equippedWeapons
        .map((w, idx) => (w && getWeaponTags(w).includes("MELEE") ? idx : -1))
        .filter((idx) => idx >= 0);
      break;
    case "ALL_RANGED":
      candidates = equippedWeapons
        .map((w, idx) => (w && getWeaponTags(w).includes("RANGED") ? idx : -1))
        .filter((idx) => idx >= 0);
      break;
    case "ALL_OTHER":
      candidates = equippedWeapons.map((_, idx) => idx);
      break;
    case "TAG":
      candidates = targetTag
        ? equippedWeapons
            .map((w, idx) =>
              w && getWeaponTags(w).includes(targetTag) ? idx : -1,
            )
            .filter((idx) => idx >= 0)
        : [];
      break;
  }

  return Array.from(new Set(candidates.filter(isTargetable)));
}
