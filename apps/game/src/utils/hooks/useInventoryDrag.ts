import {
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import { arrayMove } from "@dnd-kit/sortable";
import { useQueryClient } from "@tanstack/react-query";
import {
  isConsumableWeaponEffect,
  swapEquipmentBackpack,
} from "@webgame/types";
import { useAtomValue, useSetAtom } from "jotai";
import { useRef } from "react";

import {
  activeDragIdAtom,
  animatingSlotIdsAtom,
  isCombatAtom,
  isInventoryDirtyAtom,
  isNavigatingAtom,
} from "@/atoms/raidAtom";
import { normalizeCharacterData } from "@/utils/characterData";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";

import { characterKey } from "./useCharacterCollection";

export function applyInventorySlotDrag(
  old: CharacterData,
  activeIdStr: string,
  overIdStr: string,
): CharacterData | null {
  if (activeIdStr === overIdStr) return null;

  const newRaw = JSON.parse(JSON.stringify(old.raw)) as typeof old.raw;
  let { equipment: rawEquipment } = newRaw;
  const { inventory: rawInventory } = newRaw;

  const activeEquipIdx = rawEquipment.findIndex((w) => w.id === activeIdStr);
  const overEquipIdx = rawEquipment.findIndex((w) => w.id === overIdStr);
  const activeInvIdx = rawInventory.findIndex((i) => i.id === activeIdStr);
  const overInvIdx = rawInventory.findIndex((i) => i.id === overIdStr);

  let didSwap = false;

  // 1. Equipment 내 정렬 (리스트형 - 밀어내기)
  if (activeEquipIdx !== -1 && overEquipIdx !== -1) {
    rawEquipment = arrayMove(rawEquipment, activeEquipIdx, overEquipIdx);
    newRaw.equipment = rawEquipment;
    didSwap = true;
  }
  // 2. Inventory 내 정렬
  else if (activeInvIdx !== -1 && overInvIdx !== -1) {
    [rawInventory[activeInvIdx], rawInventory[overInvIdx]] = [
      rawInventory[overInvIdx],
      rawInventory[activeInvIdx],
    ];
    didSwap = true;
  }
  // 3. Inventory -> Equipment
  else if (activeInvIdx !== -1 && overEquipIdx !== -1) {
    const carriedId = rawInventory[activeInvIdx]?.id;
    const wasStack = (rawInventory[activeInvIdx]?.quantity ?? 0) > 1;
    didSwap = swapEquipmentBackpack(
      rawEquipment,
      rawInventory,
      overEquipIdx,
      activeInvIdx,
    );
    if (didSwap && wasStack && carriedId && rawEquipment[overEquipIdx]) {
      const generatedId = rawEquipment[overEquipIdx].id;
      rawEquipment[overEquipIdx].id = carriedId;
      if (rawInventory[activeInvIdx]) {
        rawInventory[activeInvIdx].id = generatedId;
      }
    }
  }
  // 4. Equipment -> Inventory
  else if (activeEquipIdx !== -1 && overInvIdx !== -1) {
    didSwap = swapEquipmentBackpack(
      rawEquipment,
      rawInventory,
      activeEquipIdx,
      overInvIdx,
    );
  }

  return didSwap
    ? normalizeCharacterData(newRaw, {
        reindexFromOrder: true,
        recalculateWeight: true,
      })
    : null;
}

export function useInventoryDrag(
  characterData: CharacterData | undefined,
  options?: {
    deferCacheWrite?: boolean;
    ignoreCombatLock?: boolean;
    onCommitted?: (updated: CharacterData) => void;
    onRejectedConsumableEquip?: () => void;
  },
) {
  const queryClient = useQueryClient();
  const isCombat = useAtomValue(isCombatAtom);
  const isNavigating = useAtomValue(isNavigatingAtom);
  const setActiveDragId = useSetAtom(activeDragIdAtom);
  const setAnimatingSlotIds = useSetAtom(animatingSlotIdsAtom);
  const setIsInventoryDirty = useSetAtom(isInventoryDirtyAtom);
  const activeIdRef = useRef<UniqueIdentifier | null>(null);
  const animTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLocked = !options?.ignoreCombatLock && (isCombat || isNavigating);

  const handleDragStart = (event: DragStartEvent) => {
    if (isLocked) return;
    if (event.active.id.toString().includes("empty")) {
      setActiveDragId(null);
      activeIdRef.current = null;
      return;
    }
    setActiveDragId(event.active.id);
    activeIdRef.current = event.active.id;
  };

  const moveSlots = (activeIdStr: string, overIdStr: string): boolean => {
    if (isLocked || !characterData || activeIdStr === overIdStr) return false;

    const activeInv = characterData.raw.inventory.find(
      (inv) => inv.id === activeIdStr,
    );
    const isOverEquip = characterData.raw.equipment.some(
      (eq) => eq.id === overIdStr,
    );
    if (
      activeInv &&
      isOverEquip &&
      isConsumableWeaponEffect(activeInv.weaponMaster?.effect)
    ) {
      options?.onRejectedConsumableEquip?.();
      return false;
    }

    let updatedData: CharacterData | undefined;

    if (options?.deferCacheWrite) {
      updatedData =
        applyInventorySlotDrag(characterData, activeIdStr, overIdStr) ??
        undefined;
    } else {
      queryClient.setQueryData(
        characterKey(characterData.raw.userId, characterData.raw.id),
        (old: CharacterData | undefined) => {
          if (!old) return old;
          const next = applyInventorySlotDrag(old, activeIdStr, overIdStr);
          if (!next) return old;
          updatedData = next;
          return next;
        },
      );
    }

    if (updatedData) {
      if (!options?.deferCacheWrite) {
        setIsInventoryDirty(true);
      }
      const movedIds = [activeIdStr, overIdStr].filter(
        (id) => !id.includes("empty"),
      );
      if (movedIds.length > 0) {
        if (animTimeoutRef.current) {
          clearTimeout(animTimeoutRef.current);
        }
        setAnimatingSlotIds(movedIds);
        animTimeoutRef.current = setTimeout(() => {
          setAnimatingSlotIds([]);
          animTimeoutRef.current = null;
        }, 360);
      }
      options?.onCommitted?.(updatedData);
      return true;
    }

    return false;
  };

  const handleDragEnd = (event: DragEndEvent): boolean => {
    if (isLocked) return false;
    const { active, over } = event;
    setActiveDragId(null);
    activeIdRef.current = null;

    if (!over || !characterData) return false;

    return moveSlots(active.id.toString(), over.id.toString());
  };

  return { handleDragStart, handleDragEnd, moveSlots };
}
