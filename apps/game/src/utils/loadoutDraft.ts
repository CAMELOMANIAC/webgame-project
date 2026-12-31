import {
  type FoodBuffEffect,
  isConsumableWeaponEffect,
  type RecoveredStashDelta,
} from "@webgame/types";

import { normalizeCharacterData } from "@/utils/characterData";
import type { UseBaseConsumableInput } from "@/utils/hooks/useConsumable";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";
import type { StashItemResponse } from "@/utils/hooks/useGetStash";

const DRAFT_NORMALIZE_OPTIONS = {
  reindexFromOrder: true,
  recalculateWeight: true,
} as const;

export const CONSUMABLE_EQUIP_ERROR_MESSAGE =
  "소모품은 장비 슬롯에 장착할 수 없습니다.";

type WeaponMasterData = StashItemResponse["weaponMaster"];

export type DraftMoveResult =
  | {
      ok: true;
      characterData: CharacterData;
      stash: StashItemResponse[];
    }
  | {
      ok: false;
      error: string;
    };

function cloneDraft(
  characterData: CharacterData,
  stash: StashItemResponse[],
): {
  newRaw: CharacterData["raw"];
  nextStash: StashItemResponse[];
} {
  const newRaw = JSON.parse(
    JSON.stringify(characterData.raw),
  ) as CharacterData["raw"];
  const nextStash = stash.map((entry) => ({
    ...entry,
    weaponMaster: { ...entry.weaponMaster },
  }));
  return { newRaw, nextStash };
}

function adjustStashQuantity(
  nextStash: StashItemResponse[],
  weaponMaster: WeaponMasterData,
  userId: string,
  delta: number,
) {
  const idx = nextStash.findIndex(
    (entry) => entry.weaponMasterId === weaponMaster.id,
  );
  if (idx !== -1) {
    const existing = nextStash[idx]!;
    const nextQty = existing.quantity + delta;
    if (nextQty <= 0) {
      nextStash.splice(idx, 1);
    } else {
      nextStash[idx] = { ...existing, quantity: nextQty };
    }
    return;
  }

  if (delta > 0) {
    nextStash.push({
      id: `local-stash-${weaponMaster.id}`,
      userId,
      weaponMasterId: weaponMaster.id,
      quantity: delta,
      weaponMaster: { ...weaponMaster },
    });
  }
}

function checkWeightLimit(
  currentWeight: number,
  deltaWeight: number,
  maxWeight: number,
): string | null {
  if (deltaWeight > 0 && currentWeight + deltaWeight > maxWeight) {
    return "최대 무게를 초과했습니다.";
  }
  return null;
}

export function moveStashToBackpackDraft(
  characterData: CharacterData,
  stash: StashItemResponse[],
  weaponMasterId: string,
  preferredSlotIndex?: number,
): DraftMoveResult {
  const { newRaw, nextStash } = cloneDraft(characterData, stash);
  const stashItem = nextStash.find(
    (item) => item.weaponMasterId === weaponMasterId && item.quantity > 0,
  );
  if (!stashItem) {
    return { ok: false, error: "창고에 해당 물품이 없습니다." };
  }

  let targetSlot =
    preferredSlotIndex === undefined
      ? newRaw.inventory.find((slot) => !slot.weaponMaster)
      : newRaw.inventory[preferredSlotIndex];

  if (!targetSlot && preferredSlotIndex === undefined) {
    const nextSlotIndex = newRaw.inventory.length;
    targetSlot = {
      id: `empty-inv-${nextSlotIndex}`,
      slotIndex: nextSlotIndex,
      weaponMaster: null,
      quantity: 0,
    };
    newRaw.inventory.push(targetSlot);
  }

  if (!targetSlot) {
    return {
      ok: false,
      error: "유효하지 않은 가방 슬롯입니다.",
    };
  }

  const displaced = targetSlot.weaponMaster;
  const sameItem = displaced?.id === weaponMasterId;
  const deltaWeight =
    stashItem.weaponMaster.weight -
    (sameItem ? 0 : (displaced?.weight ?? 0) * targetSlot.quantity);
  const weightError = checkWeightLimit(
    newRaw.weight,
    deltaWeight,
    newRaw.maxWeight,
  );
  if (weightError) return { ok: false, error: weightError };

  adjustStashQuantity(nextStash, stashItem.weaponMaster, newRaw.userId, -1);
  if (sameItem) {
    targetSlot.quantity += 1;
  } else {
    if (displaced) {
      adjustStashQuantity(
        nextStash,
        displaced,
        newRaw.userId,
        targetSlot.quantity,
      );
    }
    newRaw.inventory[targetSlot.slotIndex] = {
      id: `local-inv-${crypto.randomUUID()}`,
      slotIndex: targetSlot.slotIndex,
      weaponMaster: { ...stashItem.weaponMaster },
      quantity: 1,
    };
  }

  return {
    ok: true,
    characterData: normalizeCharacterData(newRaw, DRAFT_NORMALIZE_OPTIONS),
    stash: nextStash,
  };
}

export function moveStashToEquipmentDraft(
  characterData: CharacterData,
  stash: StashItemResponse[],
  weaponMasterId: string,
  equipSlotIndex: number,
): DraftMoveResult {
  const { newRaw, nextStash } = cloneDraft(characterData, stash);
  const stashItem = nextStash.find(
    (item) => item.weaponMasterId === weaponMasterId && item.quantity > 0,
  );
  if (!stashItem) {
    return { ok: false, error: "창고에 해당 물품이 없습니다." };
  }
  if (isConsumableWeaponEffect(stashItem.weaponMaster.effect)) {
    return { ok: false, error: CONSUMABLE_EQUIP_ERROR_MESSAGE };
  }

  const targetEquip = newRaw.equipment[equipSlotIndex];
  if (!targetEquip) {
    return { ok: false, error: "유효하지 않은 장비 슬롯입니다." };
  }

  const displaced = targetEquip.weaponMaster;
  const deltaWeight = stashItem.weaponMaster.weight - (displaced?.weight ?? 0);
  const weightError = checkWeightLimit(
    newRaw.weight,
    deltaWeight,
    newRaw.maxWeight,
  );
  if (weightError) {
    return { ok: false, error: weightError };
  }

  adjustStashQuantity(nextStash, stashItem.weaponMaster, newRaw.userId, -1);
  if (displaced) {
    adjustStashQuantity(nextStash, displaced, newRaw.userId, 1);
  }

  newRaw.equipment[equipSlotIndex] = {
    id: `local-wpn-${crypto.randomUUID()}`,
    slotIndex: equipSlotIndex,
    weaponMaster: { ...stashItem.weaponMaster },
  };

  return {
    ok: true,
    characterData: normalizeCharacterData(newRaw, DRAFT_NORMALIZE_OPTIONS),
    stash: nextStash,
  };
}

export function moveSlotToStashDraft(
  characterData: CharacterData,
  stash: StashItemResponse[],
  slotId: string,
): DraftMoveResult {
  const { newRaw, nextStash } = cloneDraft(characterData, stash);

  const equipIndex = newRaw.equipment.findIndex((slot) => slot.id === slotId);
  if (equipIndex !== -1) {
    const slot = newRaw.equipment[equipIndex]!;
    if (!slot.weaponMaster) {
      return { ok: false, error: "비어 있는 장비 슬롯입니다." };
    }
    adjustStashQuantity(nextStash, slot.weaponMaster, newRaw.userId, 1);
    newRaw.equipment[equipIndex] = {
      id: `empty-wpn-${equipIndex}`,
      slotIndex: equipIndex,
      weaponMaster: null,
    };
    return {
      ok: true,
      characterData: normalizeCharacterData(newRaw, DRAFT_NORMALIZE_OPTIONS),
      stash: nextStash,
    };
  }

  const invIndex = newRaw.inventory.findIndex((slot) => slot.id === slotId);
  if (invIndex !== -1) {
    const slot = newRaw.inventory[invIndex]!;
    if (!slot.weaponMaster || slot.quantity < 1) {
      return { ok: false, error: "비어 있는 가방 슬롯입니다." };
    }
    adjustStashQuantity(
      nextStash,
      slot.weaponMaster,
      newRaw.userId,
      slot.quantity,
    );
    newRaw.inventory[invIndex] = {
      id: `empty-inv-${invIndex}`,
      slotIndex: invIndex,
      weaponMaster: null,
      quantity: 0,
    };
    return {
      ok: true,
      characterData: normalizeCharacterData(newRaw, DRAFT_NORMALIZE_OPTIONS),
      stash: nextStash,
    };
  }

  return { ok: false, error: "창고로 보낼 수 있는 아이템이 아닙니다." };
}

export function applyImmediateStashMove(
  characterData: CharacterData,
  stash: StashItemResponse[],
  {
    direction,
    weaponMasterId,
    slotIndex,
  }: {
    direction: "to_backpack" | "to_stash";
    weaponMasterId: string;
    slotIndex: number;
  },
): DraftMoveResult {
  const { newRaw, nextStash } = cloneDraft(characterData, stash);

  if (direction === "to_backpack") {
    const stashItem = nextStash.find(
      (item) => item.weaponMasterId === weaponMasterId && item.quantity > 0,
    );
    if (!stashItem) {
      return { ok: false, error: "창고에 해당 물품이 없습니다." };
    }

    while (newRaw.inventory.length <= slotIndex) {
      const idx = newRaw.inventory.length;
      newRaw.inventory.push({
        id: `empty-inv-${idx}`,
        slotIndex: idx,
        weaponMaster: null,
        quantity: 0,
      });
    }
    const targetSlot = newRaw.inventory[slotIndex];
    if (!targetSlot || targetSlot.weaponMaster) {
      return { ok: false, error: "비어 있는 가방 슬롯이 필요합니다." };
    }

    const weightError = checkWeightLimit(
      newRaw.weight,
      stashItem.weaponMaster.weight,
      newRaw.maxWeight,
    );
    if (weightError) return { ok: false, error: weightError };

    adjustStashQuantity(nextStash, stashItem.weaponMaster, newRaw.userId, -1);
    newRaw.inventory[slotIndex] = {
      id: `local-inv-${crypto.randomUUID()}`,
      slotIndex,
      weaponMaster: { ...stashItem.weaponMaster },
      quantity: 1,
    };

    return {
      ok: true,
      characterData: normalizeCharacterData(newRaw, DRAFT_NORMALIZE_OPTIONS),
      stash: nextStash,
    };
  }

  const slot = newRaw.inventory[slotIndex];
  if (!slot || slot.weaponMaster?.id !== weaponMasterId || slot.quantity < 1) {
    return { ok: false, error: "창고로 보낼 물품을 찾을 수 없습니다." };
  }

  adjustStashQuantity(
    nextStash,
    slot.weaponMaster,
    newRaw.userId,
    slot.quantity,
  );
  newRaw.inventory[slotIndex] = {
    id: `empty-inv-${slotIndex}`,
    slotIndex,
    weaponMaster: null,
    quantity: 0,
  };

  return {
    ok: true,
    characterData: normalizeCharacterData(newRaw, DRAFT_NORMALIZE_OPTIONS),
    stash: nextStash,
  };
}

export function unequipAllDraft(
  characterData: CharacterData,
  stash: StashItemResponse[],
): DraftMoveResult {
  const { newRaw, nextStash } = cloneDraft(characterData, stash);
  let unequippedCount = 0;

  newRaw.equipment.forEach((slot, index) => {
    if (!slot.weaponMaster) return;
    unequippedCount += 1;
    adjustStashQuantity(nextStash, slot.weaponMaster, newRaw.userId, 1);
    newRaw.equipment[index] = {
      id: `empty-wpn-${index}`,
      slotIndex: index,
      weaponMaster: null,
    };
  });

  if (unequippedCount === 0) {
    return { ok: false, error: "해제할 장착 장비가 없습니다." };
  }

  return {
    ok: true,
    characterData: normalizeCharacterData(newRaw, DRAFT_NORMALIZE_OPTIONS),
    stash: nextStash,
  };
}

export function mergeRecoveredIntoStash(
  stash: StashItemResponse[],
  userId: string,
  recoveredItems: RecoveredStashDelta[],
): StashItemResponse[] {
  const nextStash = stash.map((entry) => ({
    ...entry,
    weaponMaster: { ...entry.weaponMaster },
  }));
  for (const item of recoveredItems) {
    if (item.quantity > 0) {
      adjustStashQuantity(nextStash, item.weaponMaster, userId, item.quantity);
    }
  }
  return nextStash;
}

export interface ConsumableStatusPatch {
  hp: number;
  fatigue: number;
  activeFoodBuff: FoodBuffEffect | null;
}

/**
 * 지연 커밋(스테이징) 중 소모품을 사용할 때, 실제 서버 DB에 해당 아이템이
 * 존재하는 위치(창고 또는 가방 슬롯)를 찾아 서버 요청 페이로드를 결정한다.
 */
export function resolveServerConsumableRequest(params: {
  characterId: string;
  uiSource: "stash" | "backpack";
  weaponMasterId: string;
  uiSlotIndex?: number;
  serverCharacter: CharacterData | undefined;
  serverStash: StashItemResponse[] | undefined;
}): UseBaseConsumableInput {
  const {
    characterId,
    uiSource,
    weaponMasterId,
    uiSlotIndex,
    serverCharacter,
    serverStash,
  } = params;

  const hasInServerStash = Boolean(
    serverStash?.some(
      (item) => item.weaponMasterId === weaponMasterId && item.quantity > 0,
    ),
  );
  const serverInventory = serverCharacter?.raw.inventory ?? [];
  const exactBackpackMatch =
    uiSlotIndex !== undefined
      ? serverInventory.find(
          (slot) =>
            slot.slotIndex === uiSlotIndex &&
            slot.weaponMaster?.id === weaponMasterId &&
            slot.quantity > 0,
        )
      : undefined;
  const anyBackpackMatch =
    exactBackpackMatch ??
    serverInventory.find(
      (slot) => slot.weaponMaster?.id === weaponMasterId && slot.quantity > 0,
    );

  if (uiSource === "stash") {
    if (hasInServerStash) {
      return { characterId, source: "stash", weaponMasterId };
    }
    if (anyBackpackMatch) {
      return {
        characterId,
        source: "backpack",
        slotIndex: anyBackpackMatch.slotIndex,
      };
    }
    return { characterId, source: "stash", weaponMasterId };
  }

  if (exactBackpackMatch) {
    return {
      characterId,
      source: "backpack",
      slotIndex: exactBackpackMatch.slotIndex,
    };
  }
  if (anyBackpackMatch) {
    return {
      characterId,
      source: "backpack",
      slotIndex: anyBackpackMatch.slotIndex,
    };
  }
  if (hasInServerStash) {
    return { characterId, source: "stash", weaponMasterId };
  }
  return {
    characterId,
    source: "backpack",
    slotIndex: uiSlotIndex ?? 0,
  };
}

/**
 * 소모품 사용 성공 응답을 로컬 로드아웃(또는 스테이징 초안)에 반영한다.
 * 클릭한 위치(창고 또는 가방 슬롯)의 수량을 1 차감하고 회복된 HP·피로도·버프를 동기화한다.
 */
export function applyConsumableUseToDraft(
  characterData: CharacterData,
  stash: StashItemResponse[],
  params: {
    source: "stash" | "backpack";
    weaponMasterId: string;
    slotIndex?: number;
    result: ConsumableStatusPatch;
  },
): {
  characterData: CharacterData;
  stash: StashItemResponse[];
} {
  const { newRaw, nextStash } = cloneDraft(characterData, stash);
  const { source, weaponMasterId, slotIndex, result } = params;

  if (source === "stash") {
    const stashIdx = nextStash.findIndex(
      (entry) => entry.weaponMasterId === weaponMasterId && entry.quantity > 0,
    );
    if (stashIdx !== -1) {
      const existing = nextStash[stashIdx]!;
      if (existing.quantity > 1) {
        nextStash[stashIdx] = { ...existing, quantity: existing.quantity - 1 };
      } else {
        nextStash.splice(stashIdx, 1);
      }
    }
  } else {
    const targetIdx =
      slotIndex !== undefined
        ? newRaw.inventory.findIndex(
            (slot) =>
              slot.slotIndex === slotIndex &&
              slot.weaponMaster?.id === weaponMasterId &&
              slot.quantity > 0,
          )
        : newRaw.inventory.findIndex(
            (slot) =>
              slot.weaponMaster?.id === weaponMasterId && slot.quantity > 0,
          );
    if (targetIdx !== -1) {
      const targetSlot = newRaw.inventory[targetIdx]!;
      if (targetSlot.quantity > 1) {
        newRaw.inventory[targetIdx] = {
          ...targetSlot,
          quantity: targetSlot.quantity - 1,
        };
      } else {
        newRaw.inventory[targetIdx] = {
          id: `empty-inv-${targetSlot.slotIndex}`,
          slotIndex: targetSlot.slotIndex,
          weaponMaster: null,
          quantity: 0,
        };
      }
    }
  }

  newRaw.hp = result.hp;
  newRaw.fatigue = result.fatigue;
  newRaw.activeFoodBuff = result.activeFoodBuff;

  return {
    characterData: normalizeCharacterData(newRaw, DRAFT_NORMALIZE_OPTIONS),
    stash: nextStash,
  };
}
