import { type CharacterData, normalizeCharacterData } from "./characterData";
import type { StashItemResponse } from "./hooks/useGetStash";

export interface StagingLoadoutDraft {
  characterData: CharacterData;
  stash: StashItemResponse[];
}

type WeaponMaster = StashItemResponse["weaponMaster"];

/**
 * 보관해 둔 편성을 지금 서버에 있는 물품에 맞춘다.
 * 그사이 사거나 만든 물품은 창고에 나타나고, 팔거나 써서 없어진 물품은 편성에서 빠진다.
 */
export function reconcileStagingDraft(
  draft: StagingLoadoutDraft,
  serverCharacter: CharacterData,
  serverStash: readonly StashItemResponse[],
): StagingLoadoutDraft {
  const { raw } = serverCharacter;
  const pool = new Map<
    string,
    { weaponMaster: WeaponMaster; quantity: number }
  >();
  const add = (weaponMaster: WeaponMaster, quantity: number) => {
    const entry = pool.get(weaponMaster.id);
    if (entry) entry.quantity += quantity;
    else pool.set(weaponMaster.id, { weaponMaster, quantity });
  };
  for (const item of serverStash) add(item.weaponMaster, item.quantity);
  for (const slot of raw.equipment) {
    if (slot.weaponMaster) add(slot.weaponMaster, 1);
  }
  for (const slot of raw.inventory) {
    if (slot.weaponMaster) add(slot.weaponMaster, slot.quantity);
  }

  let weight = 0;
  const take = (weaponMaster: WeaponMaster, wanted: number) => {
    const entry = pool.get(weaponMaster.id);
    const quantity = Math.min(wanted, entry?.quantity ?? 0);
    if (entry) entry.quantity -= quantity;
    weight += weaponMaster.weight * quantity;
    return quantity;
  };
  const equipment = draft.characterData.raw.equipment.filter(
    (slot) => slot.weaponMaster && take(slot.weaponMaster, 1) > 0,
  );
  const inventory = draft.characterData.raw.inventory.flatMap((slot) => {
    const quantity = slot.weaponMaster
      ? take(slot.weaponMaster, slot.quantity)
      : 0;
    return quantity > 0 ? [{ ...slot, quantity }] : [];
  });

  // 창고 순서는 서버 순서를 따르고, 편성에서 뺀 물품은 뒤에 붙인다.
  const stashById = new Map(
    serverStash.map((item) => [item.weaponMasterId, item]),
  );
  const stash: StashItemResponse[] = [];
  for (const [weaponMasterId, { weaponMaster, quantity }] of pool) {
    if (quantity <= 0) continue;
    const existing = stashById.get(weaponMasterId);
    stash.push(
      existing
        ? { ...existing, quantity }
        : {
            id: `local-stash-${weaponMasterId}`,
            userId: raw.userId,
            weaponMasterId,
            quantity,
            weaponMaster,
          },
    );
  }

  return {
    characterData: normalizeCharacterData({
      ...raw,
      equipment,
      inventory,
      weight,
    }),
    stash,
  };
}
