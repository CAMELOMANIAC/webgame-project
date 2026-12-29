import type { CombatUnitVitals } from "./types.ts";

export function buildNameplateSignature(vitals: CombatUnitVitals): string {
  return `${vitals.hp}/${vitals.maxHp}`;
}
