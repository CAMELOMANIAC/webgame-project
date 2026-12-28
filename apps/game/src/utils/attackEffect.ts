import type { WeaponData } from "@webgame/types";

import { type AttackEffectFamily, resolveWeaponFx } from "@/utils/weaponFx";

export type AttackEffectKind = AttackEffectFamily;

/** 카메라·흔들림용 큰 분류. 세부 연출은 resolveWeaponFx를 사용 */
export const resolveAttackEffect = (
  weapon:
    | (Pick<WeaponData, "id" | "tags"> & { masterId?: string })
    | null
    | undefined,
): AttackEffectKind => resolveWeaponFx(weapon).family;
