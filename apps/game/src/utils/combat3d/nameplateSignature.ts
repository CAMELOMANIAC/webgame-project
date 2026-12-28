import type { CombatUnitVitals } from "./types.ts";

export const MAX_NAMEPLATE_STATUS_BADGES = 3;

export function buildNameplateSignature(
  vitals: CombatUnitVitals,
  isSelected: boolean,
): string {
  const statusPart = vitals.activeStatuses
    .slice(0, MAX_NAMEPLATE_STATUS_BADGES)
    .map(([statusId, count]) => `${statusId}:${count}`)
    .join(",");
  return `${vitals.hp}/${vitals.maxHp}|${vitals.shield}|${vitals.isCasting ? 1 : 0}|${isSelected ? 1 : 0}|${statusPart}`;
}
