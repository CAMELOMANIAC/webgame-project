import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useQueryClient } from "@tanstack/react-query";
import {
  getCatalogItemById,
  getItemKind,
  isConsumableWeaponEffect,
  type ItemKind,
  type RecoveredStashDelta,
} from "@webgame/types";
import { useAtomValue, useSetAtom } from "jotai";
import { LayoutGroup, motion } from "motion/react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import {
  activeDragIdAtom,
  animatingSlotIdsAtom,
  isCombatAtom,
  isNavigatingAtom,
  pinnedRecipeIdAtom,
} from "@/atoms/raidAtom";
import { QueryRecoverySheet } from "@/components/common/QueryRecoverySheet";
import BackpackSlot from "@/components/itemSlot/BackpackSlot";
import Equipment from "@/components/itemSlot/Equipment";
import ItemDetailModal, {
  type InspectedItem,
  type ItemDetailAction,
} from "@/components/itemSlot/ItemDetailModal";
import ItemSlotContent from "@/components/itemSlot/ItemSlotContent";
import { SlotInteractionProvider } from "@/components/itemSlot/SlotInteractionContext";
import SlotManager from "@/components/itemSlot/SlotManager";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import {
  characterKey,
  useCharacterRoster,
} from "@/utils/hooks/useCharacterCollection";
import {
  useBaseConsumable,
  type UseBaseConsumableResult,
} from "@/utils/hooks/useConsumable";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";
import type { StashItemResponse } from "@/utils/hooks/useGetStash";
import { useInventoryDrag } from "@/utils/hooks/useInventoryDrag";
import { useMoveStashItem } from "@/utils/hooks/useMoveStashItem";
import { useResultToast } from "@/utils/hooks/useResultToast";
import {
  resolveInspectedSlotDetails,
  type SlotInspectTarget,
} from "@/utils/hooks/useSlotInteraction";
import { useSyncItemsMutation } from "@/utils/hooks/useSyncItemsMutation";
import { useSyncLoadoutMutation } from "@/utils/hooks/useSyncLoadoutMutation";
import {
  useUnequipAllEquipment,
  useUnequipOtherEquipment,
} from "@/utils/hooks/useUnequipEquipment";
import { formatSlotAriaLabel } from "@/utils/itemSlotLabel";
import {
  applyConsumableUseToDraft,
  CONSUMABLE_EQUIP_ERROR_MESSAGE,
  moveSlotToStashDraft,
  moveStashToBackpackDraft,
  moveStashToEquipmentDraft,
  resolveServerConsumableRequest,
  unequipAllDraft,
} from "@/utils/loadoutDraft";
import { isItemPinnedForRecipe } from "@/utils/pinnedRecipe";

import * as styles from "./LoadoutEditor.css";

const BACKPACK_DROPZONE_ID = "backpack-dropzone";
const STASH_DROPZONE_ID = "stash-dropzone";
const EQUIPMENT_TAB_DROPZONE_ID = "dock-tab-equipment";
const BACKPACK_TAB_DROPZONE_ID = "dock-tab-backpack";
const DOCK_TAB_AUTO_SWITCH_MS = 220;
const BACKPACK_SKELETON_SLOTS = [0, 1, 2, 3] as const;
const STASH_SKELETON_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

type StashCategoryFilter = "ALL" | ItemKind;

const STASH_CATEGORY_FILTERS: { id: StashCategoryFilter; label: string }[] = [
  { id: "ALL", label: "전체" },
  { id: "EQUIPMENT", label: "장비" },
  { id: "CONSUMABLE", label: "소모품" },
  { id: "MATERIAL", label: "재료" },
];

function resolveStashItemKind(item: StashItemResponse): ItemKind {
  if (isConsumableWeaponEffect(item.weaponMaster.effect)) {
    return "CONSUMABLE";
  }
  const catalog = getCatalogItemById(item.weaponMasterId);
  if (catalog?.effect.itemKind === "CONSUMABLE") {
    return "CONSUMABLE";
  }
  return getItemKind(item.weaponMaster);
}

function LoadoutDropZone({
  id,
  enabled,
  over,
  ready,
  flush = false,
  style,
  children,
}: {
  id: string;
  enabled: boolean;
  over: boolean;
  ready: boolean;
  flush?: boolean;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id, disabled: !enabled });
  return (
    <div
      ref={setNodeRef}
      className={styles.panelDropZone({ over, ready, flush })}
      style={style}
    >
      {children}
    </div>
  );
}

function DockTabButton({
  id,
  droppableEnabled,
  active,
  dropOver,
  dropReady,
  onClick,
  children,
}: {
  id: string;
  droppableEnabled: boolean;
  active: boolean;
  dropOver: boolean;
  dropReady: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({ id, disabled: !droppableEnabled });
  return (
    <button
      ref={setNodeRef}
      type="button"
      role="tab"
      aria-selected={active}
      className={styles.dockTabButton({ active, dropOver, dropReady })}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

interface LoadoutEditorProps {
  characterData: CharacterData | undefined;
  isLoading: boolean;
  isStashLoading?: boolean;
  stash: StashItemResponse[];
  /** 창고를 불러오지 못했을 때만 전달한다. */
  stashRecovery?: { isRetrying: boolean; onRetry: () => void };
  disabled?: boolean;
  commitMode?: "immediate" | "deferred";
  layout?: "stacked" | "sticky-split";
  onDraftChange?: (
    nextCharacterData: CharacterData,
    nextStash: StashItemResponse[],
  ) => void;
  onRecoveredToStash?: (recoveredItems: RecoveredStashDelta[]) => void;
  onSearchMarket?: (itemName: string, category?: ItemKind) => void;
  onConsumableUsed?: (args: {
    source: "stash" | "backpack";
    weaponMasterId: string;
    slotIndex?: number;
    result: UseBaseConsumableResult;
  }) => void;
}

function StashItemCard({
  item,
  disabled,
  onInspect,
}: {
  item: StashItemResponse;
  disabled: boolean;
  onInspect: (item: StashItemResponse) => void;
}) {
  const pinnedRecipeId = useAtomValue(pinnedRecipeIdAtom);
  const isPinnedIngredient = isItemPinnedForRecipe(
    { id: item.weaponMasterId, name: item.weaponMaster.name },
    pinnedRecipeId,
  );
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `stash:${item.weaponMasterId}`,
    disabled,
  });

  return (
    <motion.button
      ref={setNodeRef}
      type="button"
      className={styles.stashItem({ dragging: isDragging })}
      onClick={() => onInspect(item)}
      {...attributes}
      {...listeners}
      aria-label={formatSlotAriaLabel(item.weaponMaster.name, item.quantity)}
    >
      <span className={styles.stashItemTile({ pinned: isPinnedIngredient })}>
        <ItemSlotContent
          name={item.weaponMaster.name}
          itemId={item.weaponMasterId}
          iconKey={item.weaponMaster.iconKey}
          quantity={item.quantity}
          isPinnedIngredient={isPinnedIngredient}
          showCraftTags={false}
          badgePlacement="bottom"
        />
        <span className={styles.stashItemName}>{item.weaponMaster.name}</span>
      </span>
    </motion.button>
  );
}

/**
 * 거점 정비소 및 탐사 준비 화면 공용 장비/창고/가방 드래그앤드롭 편집기.
 */
export function LoadoutEditor({
  characterData,
  isLoading,
  isStashLoading = false,
  stash,
  stashRecovery,
  disabled = false,
  commitMode = "immediate",
  layout = "stacked",
  onDraftChange,
  onRecoveredToStash,
  onSearchMarket,
  onConsumableUsed,
}: LoadoutEditorProps) {
  const queryClient = useQueryClient();
  const selectedUserId = useAtomValue(selectedUserIdAtom);
  const [localError, setLocalError] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [activeDockTab, setActiveDockTab] = useState<"equipment" | "backpack">(
    "equipment",
  );
  const [stashCategory, setStashCategory] =
    useState<StashCategoryFilter>("ALL");
  const [stashSearchText, setStashSearchText] = useState("");
  const [inspectedTarget, setInspectedTarget] = useState<
    SlotInspectTarget | { source: "stash"; weaponMasterId: string } | null
  >(null);
  const suppressClickRef = useRef(false);

  const activeId = useAtomValue(activeDragIdAtom);
  const animatingSlotIds = useAtomValue(animatingSlotIdsAtom);
  const setActiveDragId = useSetAtom(activeDragIdAtom);
  const setIsCombat = useSetAtom(isCombatAtom);
  const setIsNavigating = useSetAtom(isNavigatingAtom);

  const roster = useCharacterRoster();
  const moveItemMutation = useMoveStashItem();
  const syncMutation = useSyncItemsMutation();
  const syncLoadoutMutation = useSyncLoadoutMutation();
  const unequipAllMutation = useUnequipAllEquipment();
  const unequipOthersMutation = useUnequipOtherEquipment();
  const baseConsumableMutation = useBaseConsumable();

  const character = characterData?.raw;
  const equipment = character?.equipment ?? [];
  const backpack = character?.inventory ?? [];
  const filledInventoryItems = (characterData?.inventory ?? []).filter(
    (item) => !item.id.toString().includes("empty"),
  );
  const equippedCount =
    equipment.filter((slot) => slot.weaponMaster).length ?? 0;
  const hasOtherSurvivors = (roster.data?.characters.length ?? 0) > 1;

  useEffect(() => {
    if (character && !character.isRaiding) {
      setIsCombat(false);
      setIsNavigating(false);
    }
  }, [character, setIsCombat, setIsNavigating]);

  const isBusy = Boolean(
    disabled ||
    !character ||
    unequipOthersMutation.isPending ||
    baseConsumableMutation.isPending ||
    (commitMode === "immediate" &&
      (moveItemMutation.isPending ||
        syncMutation.isPending ||
        syncLoadoutMutation.isPending ||
        unequipAllMutation.isPending)),
  );

  const isStashPending = isStashLoading || Boolean(stashRecovery);

  const totalStashQuantity = useMemo(
    () => stash.reduce((sum, item) => sum + item.quantity, 0),
    [stash],
  );
  const normalizedStashQuery = stashSearchText.trim().toLowerCase();
  const hasActiveStashFilter =
    stashCategory !== "ALL" || normalizedStashQuery.length > 0;
  const filteredStash = useMemo(() => {
    return stash.filter((item) => {
      if (
        stashCategory !== "ALL" &&
        resolveStashItemKind(item) !== stashCategory
      ) {
        return false;
      }
      if (
        normalizedStashQuery &&
        !item.weaponMaster.name.toLowerCase().includes(normalizedStashQuery) &&
        !item.weaponMasterId.toLowerCase().includes(normalizedStashQuery)
      ) {
        return false;
      }
      return true;
    });
  }, [stash, stashCategory, normalizedStashQuery]);

  const handleResetStashFilters = () => {
    setStashCategory("ALL");
    setStashSearchText("");
  };

  const clearErrors = () => {
    setLocalError(null);
    moveItemMutation.reset();
    syncMutation.reset();
    syncLoadoutMutation.reset();
    unequipAllMutation.reset();
    unequipOthersMutation.reset();
    baseConsumableMutation.reset();
  };

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 6 },
    }),
    // 손가락으로 밀면 스크롤되고, 길게 눌러야 드래그가 시작된다.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
  );

  const {
    handleDragStart: handleInventoryDragStart,
    handleDragEnd: handleInventoryDragEnd,
    moveSlots,
  } = useInventoryDrag(characterData, {
    deferCacheWrite: true,
    ignoreCombatLock: true,
    onCommitted: (updated) => {
      clearErrors();
      if (commitMode === "deferred") {
        onDraftChange?.(updated, stash);
        return;
      }
      syncMutation.mutate({ characterId: updated.raw.id, data: updated });
    },
    onRejectedConsumableEquip: () => {
      clearErrors();
      setLocalError(CONSUMABLE_EQUIP_ERROR_MESSAGE);
    },
  });

  const firstEmptySlot = backpack.find((slot) => !slot.weaponMaster);
  const activeIdStr = activeId ? String(activeId) : null;
  const isDraggingStash = Boolean(activeIdStr?.startsWith("stash:"));
  const isDraggingBackpack = Boolean(
    activeIdStr && backpack.some((slot) => slot.id === activeIdStr),
  );
  const isDraggingEquipment = Boolean(
    activeIdStr && equipment.some((slot) => slot.id === activeIdStr),
  );

  const canDropInEquipment = isDraggingStash || isDraggingBackpack;
  const canDropInBackpack = isDraggingStash || isDraggingEquipment;
  const canDropInStash = isDraggingBackpack || isDraggingEquipment;

  const isEquipmentTabOver =
    layout === "sticky-split" &&
    activeDockTab !== "equipment" &&
    canDropInEquipment &&
    overId === EQUIPMENT_TAB_DROPZONE_ID;
  const isBackpackTabOver =
    layout === "sticky-split" &&
    activeDockTab !== "backpack" &&
    canDropInBackpack &&
    overId === BACKPACK_TAB_DROPZONE_ID;

  useEffect(() => {
    if (layout !== "sticky-split" || !activeId) return;
    if (isEquipmentTabOver) {
      const timer = setTimeout(() => {
        setActiveDockTab("equipment");
      }, DOCK_TAB_AUTO_SWITCH_MS);
      return () => clearTimeout(timer);
    }
    if (isBackpackTabOver) {
      const timer = setTimeout(() => {
        setActiveDockTab("backpack");
      }, DOCK_TAB_AUTO_SWITCH_MS);
      return () => clearTimeout(timer);
    }
  }, [layout, activeId, isEquipmentTabOver, isBackpackTabOver]);

  const isBackpackOver =
    canDropInBackpack &&
    (overId === BACKPACK_DROPZONE_ID ||
      backpack.some((slot) => slot.id === overId));
  const isStashOver = canDropInStash && overId === STASH_DROPZONE_ID;

  const handleMoveToBackpack = (
    weaponMasterId: string,
    preferredSlotIndex?: number,
  ) => {
    if (!characterData || !character || isBusy) return;
    if (commitMode === "deferred") {
      const result = moveStashToBackpackDraft(
        characterData,
        stash,
        weaponMasterId,
        preferredSlotIndex,
      );
      if (!result.ok) {
        clearErrors();
        setLocalError(result.error);
        return;
      }
      clearErrors();
      onDraftChange?.(result.characterData, result.stash);
      return;
    }

    const targetSlotIndex =
      preferredSlotIndex !== undefined &&
      !backpack[preferredSlotIndex]?.weaponMaster
        ? preferredSlotIndex
        : (firstEmptySlot?.slotIndex ?? backpack.length);

    clearErrors();
    moveItemMutation.mutate({
      characterId: character.id,
      direction: "to_backpack",
      weaponMasterId,
      slotIndex: targetSlotIndex,
    });
  };

  const handleMoveToEquipment = (
    weaponMasterId: string,
    equipSlotIndex: number,
  ) => {
    if (!characterData || !character || isBusy) return;
    const result = moveStashToEquipmentDraft(
      characterData,
      stash,
      weaponMasterId,
      equipSlotIndex,
    );
    if (!result.ok) {
      clearErrors();
      setLocalError(result.error);
      return;
    }
    clearErrors();
    if (commitMode === "deferred") {
      onDraftChange?.(result.characterData, result.stash);
      return;
    }
    syncLoadoutMutation.mutate({
      characterId: character.id,
      characterData: result.characterData,
      stash: result.stash,
    });
  };

  const handleMoveToStash = (
    slotId: string,
    weaponMasterId?: string,
    slotIndex?: number,
  ) => {
    if (!characterData || !character || isBusy) return;
    if (commitMode === "deferred") {
      const result = moveSlotToStashDraft(characterData, stash, slotId);
      if (!result.ok) {
        clearErrors();
        setLocalError(result.error);
        return;
      }
      clearErrors();
      onDraftChange?.(result.characterData, result.stash);
      return;
    }

    const equipIndex = equipment.findIndex((slot) => slot.id === slotId);
    if (equipIndex !== -1) {
      const result = moveSlotToStashDraft(characterData, stash, slotId);
      if (!result.ok) {
        clearErrors();
        setLocalError(result.error);
        return;
      }
      clearErrors();
      syncLoadoutMutation.mutate({
        characterId: character.id,
        characterData: result.characterData,
        stash: result.stash,
      });
      return;
    }

    if (weaponMasterId === undefined || slotIndex === undefined) return;
    clearErrors();
    moveItemMutation.mutate({
      characterId: character.id,
      direction: "to_stash",
      weaponMasterId,
      slotIndex,
    });
  };

  const handleUnequipAll = () => {
    if (!characterData || !character || isBusy || equippedCount === 0) return;
    if (commitMode === "deferred") {
      const result = unequipAllDraft(characterData, stash);
      if (!result.ok) {
        clearErrors();
        setLocalError(result.error);
        return;
      }
      clearErrors();
      onDraftChange?.(result.characterData, result.stash);
      return;
    }

    clearErrors();
    unequipAllMutation.mutate(character.id);
  };

  const handleUseConsumable = (args: {
    source: "stash" | "backpack";
    weaponMasterId: string;
    slotIndex?: number;
  }) => {
    if (!characterData || !character || isBusy) return;
    clearErrors();

    if (commitMode !== "deferred") {
      baseConsumableMutation.mutate(
        args.source === "stash"
          ? {
              characterId: character.id,
              source: "stash",
              weaponMasterId: args.weaponMasterId,
            }
          : {
              characterId: character.id,
              source: "backpack",
              slotIndex: args.slotIndex ?? 0,
            },
      );
      return;
    }

    const serverCharacter = selectedUserId
      ? queryClient.getQueryData<CharacterData>(
          characterKey(selectedUserId, character.id),
        )
      : undefined;
    const serverStash = selectedUserId
      ? queryClient.getQueryData<StashItemResponse[]>(["stash", selectedUserId])
      : undefined;
    const serverRequest = resolveServerConsumableRequest({
      characterId: character.id,
      uiSource: args.source,
      weaponMasterId: args.weaponMasterId,
      uiSlotIndex: args.slotIndex,
      serverCharacter,
      serverStash,
    });

    baseConsumableMutation.mutate(serverRequest, {
      onSuccess: (result) => {
        // 연속 사용 시 서버 캐시도 즉시 정합성을 유지하도록 갱신
        if (selectedUserId && serverCharacter && serverStash) {
          const syncedServer = applyConsumableUseToDraft(
            serverCharacter,
            serverStash,
            {
              source: serverRequest.source,
              weaponMasterId: args.weaponMasterId,
              slotIndex:
                serverRequest.source === "backpack"
                  ? serverRequest.slotIndex
                  : undefined,
              result,
            },
          );
          queryClient.setQueryData<CharacterData>(
            characterKey(selectedUserId, character.id),
            syncedServer.characterData,
          );
          queryClient.setQueryData<StashItemResponse[]>(
            ["stash", selectedUserId],
            syncedServer.stash,
          );
        }
        onConsumableUsed?.({
          source: args.source,
          weaponMasterId: args.weaponMasterId,
          slotIndex: args.slotIndex,
          result,
        });
      },
    });
  };

  const handleUnequipOthers = () => {
    if (!character || isBusy || !hasOtherSurvivors) return;
    clearErrors();
    unequipOthersMutation.mutate(character.id, {
      onSuccess: (data) => {
        if (commitMode === "deferred" && data.recoveredItems.length > 0) {
          onRecoveredToStash?.(data.recoveredItems);
        }
      },
    });
  };

  const collisionDetection: CollisionDetection = (args) => {
    const source = String(args.active.id);
    const fromStash = source.startsWith("stash:");
    const fromEquipment = equipment.some((slot) => slot.id === source);
    const fromBackpack = backpack.some((slot) => slot.id === source);
    const candidates = {
      ...args,
      droppableContainers: args.droppableContainers.filter(({ id }) => {
        if (id === BACKPACK_DROPZONE_ID) return fromStash || fromEquipment;
        if (id === STASH_DROPZONE_ID) {
          return fromBackpack || fromEquipment;
        }
        if (id === EQUIPMENT_TAB_DROPZONE_ID) {
          return (
            layout === "sticky-split" &&
            activeDockTab !== "equipment" &&
            (fromStash || fromBackpack)
          );
        }
        if (id === BACKPACK_TAB_DROPZONE_ID) {
          return (
            layout === "sticky-split" &&
            activeDockTab !== "backpack" &&
            (fromStash || fromEquipment)
          );
        }
        return true;
      }),
    };
    const collisions = args.pointerCoordinates
      ? pointerWithin(candidates)
      : rectIntersection(candidates);
    // 개별 슬롯(장비/가방)과 탭 드롭존을 우선하고, 빈 여백일 때만 패널 드롭존을 선택한다.
    const specificSlot = collisions.find(
      (c) => c.id !== BACKPACK_DROPZONE_ID && c.id !== STASH_DROPZONE_ID,
    );
    return specificSlot ? [specificSlot] : collisions;
  };

  const resetDragUiState = () => {
    setOverId(null);
    setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  };

  const handleDragStart = (event: DragStartEvent) => {
    if (isBusy) return;
    suppressClickRef.current = true;
    handleInventoryDragStart(event);
  };

  const handleDragOver = (event: DragOverEvent) => {
    setOverId(event.over ? String(event.over.id) : null);
  };

  const handleDragCancel = () => {
    setActiveDragId(null);
    resetDragUiState();
  };

  const handleDragEnd = (event: DragEndEvent) => {
    resetDragUiState();

    if (isBusy || !characterData || !event.over) {
      setActiveDragId(null);
      return;
    }

    const draggedId = String(event.active.id);
    const dropTargetId = String(event.over.id);

    if (draggedId.startsWith("stash:")) {
      setActiveDragId(null);
      const weaponMasterId = draggedId.replace(/^stash:/, "");
      if (
        dropTargetId === BACKPACK_DROPZONE_ID ||
        dropTargetId === BACKPACK_TAB_DROPZONE_ID ||
        backpack.some((item) => item.id === dropTargetId)
      ) {
        if (dropTargetId === BACKPACK_TAB_DROPZONE_ID) {
          setActiveDockTab("backpack");
        }
        const targetSlot = backpack.find((slot) => slot.id === dropTargetId);
        handleMoveToBackpack(weaponMasterId, targetSlot?.slotIndex);
        return;
      }

      if (dropTargetId === EQUIPMENT_TAB_DROPZONE_ID) {
        setActiveDockTab("equipment");
        const firstEmptyEquipIndex = equipment.findIndex(
          (slot) => !slot.weaponMaster,
        );
        if (firstEmptyEquipIndex === -1) {
          setLocalError("장비 슬롯이 가득 찼습니다.");
          return;
        }
        handleMoveToEquipment(weaponMasterId, firstEmptyEquipIndex);
        return;
      }

      const equipIndex = equipment.findIndex(
        (slot) => slot.id === dropTargetId,
      );
      if (equipIndex !== -1) {
        handleMoveToEquipment(weaponMasterId, equipIndex);
      }
      return;
    }

    if (dropTargetId === STASH_DROPZONE_ID) {
      setActiveDragId(null);
      const draggedBackpackSlot = backpack.find(
        (slot) => slot.id === draggedId,
      );
      if (draggedBackpackSlot?.weaponMaster) {
        handleMoveToStash(
          draggedId,
          draggedBackpackSlot.weaponMaster.id,
          draggedBackpackSlot.slotIndex,
        );
        return;
      }

      const draggedEquipSlot = equipment.find((slot) => slot.id === draggedId);
      if (draggedEquipSlot?.weaponMaster) {
        handleMoveToStash(draggedId);
      }
      return;
    }

    if (
      (dropTargetId === BACKPACK_DROPZONE_ID ||
        dropTargetId === BACKPACK_TAB_DROPZONE_ID) &&
      isDraggingEquipment
    ) {
      if (dropTargetId === BACKPACK_TAB_DROPZONE_ID) {
        setActiveDockTab("backpack");
      }
      if (!firstEmptySlot) {
        setActiveDragId(null);
        setLocalError("가방 슬롯이 가득 찼습니다.");
        return;
      }
      handleInventoryDragEnd({
        ...event,
        over: { ...event.over, id: firstEmptySlot.id },
      });
      return;
    }

    if (dropTargetId === EQUIPMENT_TAB_DROPZONE_ID && isDraggingBackpack) {
      setActiveDockTab("equipment");
      const firstEmptyEquipSlot = equipment.find((slot) => !slot.weaponMaster);
      if (!firstEmptyEquipSlot) {
        setActiveDragId(null);
        setLocalError("장비 슬롯이 가득 찼습니다.");
        return;
      }
      handleInventoryDragEnd({
        ...event,
        over: { ...event.over, id: firstEmptyEquipSlot.id },
      });
      return;
    }

    handleInventoryDragEnd(event);
  };

  const activeStashItem = activeIdStr?.startsWith("stash:")
    ? stash.find((item) => `stash:${item.weaponMasterId}` === activeIdStr)
    : undefined;
  const activeSlotItem =
    characterData?.equipment.find((item) => item.id === activeId) ||
    characterData?.inventory.find((item) => item.id === activeId);
  const activeOverlayItem = activeSlotItem
    ? {
        name: activeSlotItem.name,
        itemId: activeSlotItem.masterId,
        iconKey: activeSlotItem.iconKey,
      }
    : activeStashItem
      ? {
          name: activeStashItem.weaponMaster.name,
          itemId: activeStashItem.weaponMasterId,
          iconKey: activeStashItem.weaponMaster.iconKey,
        }
      : null;

  const isSlotAnimating = animatingSlotIds.length > 0;
  useResultToast(localError, clearErrors, "negative", {
    key: "loadout-mutation-error",
  });

  const inspectedItem: InspectedItem | null = (() => {
    if (!inspectedTarget) return null;

    if (inspectedTarget.source === "stash") {
      const stashItem = stash.find(
        (entry) => entry.weaponMasterId === inspectedTarget.weaponMasterId,
      );
      if (!stashItem) return null;
      const firstEmptyEquipIndex =
        characterData?.raw.equipment.findIndex((slot) => !slot.weaponMaster) ??
        -1;
      const stashActions: ItemDetailAction[] = [];

      const isConsumable = Boolean(
        stashItem.weaponMaster.effect?.itemKind === "CONSUMABLE" ||
        stashItem.weaponMaster.effect?.consumable,
      );
      if (!isConsumable) {
        stashActions.push({
          label: "장착",
          tone: "primary",
          disabled: isBusy || firstEmptyEquipIndex < 0,
          onClick: () => {
            if (firstEmptyEquipIndex >= 0) {
              handleMoveToEquipment(
                stashItem.weaponMasterId,
                firstEmptyEquipIndex,
              );
            }
            setInspectedTarget(null);
          },
        });
      }

      if (isConsumable && characterData) {
        stashActions.push({
          label: "사용",
          tone: "primary",
          disabled: isBusy,
          onClick: () => {
            if (isBusy) return;
            handleUseConsumable({
              source: "stash",
              weaponMasterId: stashItem.weaponMasterId,
            });
            setInspectedTarget(null);
          },
        });
      }

      stashActions.push({
        label: "가방에 넣기",
        disabled: isBusy,
        onClick: () => {
          handleMoveToBackpack(stashItem.weaponMasterId);
          setInspectedTarget(null);
        },
      });

      if (onSearchMarket) {
        const itemKind = resolveStashItemKind(stashItem);
        stashActions.push({
          label: "거래소 검색",
          onClick: () => {
            setInspectedTarget(null);
            onSearchMarket(stashItem.weaponMaster.name, itemKind);
          },
        });
      }

      return {
        id: stashItem.id,
        masterId: stashItem.weaponMasterId,
        name: stashItem.weaponMaster.name,
        iconKey: stashItem.weaponMaster.iconKey,
        quantity: stashItem.quantity,
        weight: stashItem.weaponMaster.weight,
        value: stashItem.weaponMaster.value,
        weaponData: stashItem.weaponMaster,
        slotLabel: "거점 창고",
        actions: stashActions,
      };
    }

    const { baseItem, rawSlotIndex, firstEmptyEquipId, firstEmptyBackpackId } =
      resolveInspectedSlotDetails(inspectedTarget, characterData);
    const actions: ItemDetailAction[] = [];

    if (characterData) {
      if (inspectedTarget.source === "equipment") {
        actions.push({
          label: "가방으로 해제",
          disabled: isBusy || !firstEmptyBackpackId,
          onClick: () => {
            if (firstEmptyBackpackId) {
              moveSlots(inspectedTarget.item.id, firstEmptyBackpackId);
            }
            setInspectedTarget(null);
          },
        });
        actions.push({
          label: "창고로 보관",
          disabled: isBusy,
          onClick: () => {
            handleMoveToStash(inspectedTarget.item.id);
            setInspectedTarget(null);
          },
        });
      } else {
        const isConsumable = Boolean(
          baseItem.weaponData?.effect?.itemKind === "CONSUMABLE" ||
          baseItem.weaponData?.effect?.consumable,
        );
        if (isConsumable && rawSlotIndex !== undefined && baseItem.masterId) {
          const masterId = baseItem.masterId;
          actions.push({
            label: "사용",
            tone: "primary",
            disabled: isBusy,
            onClick: () => {
              if (isBusy) return;
              handleUseConsumable({
                source: "backpack",
                weaponMasterId: masterId,
                slotIndex: rawSlotIndex,
              });
              setInspectedTarget(null);
            },
          });
        } else if (!isConsumable) {
          actions.push({
            label: "장착",
            tone: "primary",
            disabled: isBusy || !firstEmptyEquipId,
            onClick: () => {
              if (firstEmptyEquipId) {
                moveSlots(inspectedTarget.item.id, firstEmptyEquipId);
              }
              setInspectedTarget(null);
            },
          });
        }
        actions.push({
          label: "창고로 보관",
          disabled: isBusy,
          onClick: () => {
            handleMoveToStash(
              inspectedTarget.item.id,
              baseItem.masterId,
              rawSlotIndex,
            );
            setInspectedTarget(null);
          },
        });
      }
    }

    if (onSearchMarket) {
      actions.push({
        label: "거래소 검색",
        onClick: () => {
          setInspectedTarget(null);
          onSearchMarket(baseItem.name);
        },
      });
    }

    return { ...baseItem, actions };
  })();

  const equipmentContent = (
    <div className={styles.equipmentRow}>
      <Equipment
        characterData={characterData}
        isLoading={isLoading}
        layout="grid"
      />
      <div className={styles.equipmentActions}>
        <button
          type="button"
          className={styles.equipmentActionButton}
          disabled={isBusy || equippedCount === 0}
          onClick={handleUnequipAll}
        >
          장비 일괄 해제
        </button>
        <button
          type="button"
          className={styles.equipmentActionButton}
          disabled={isBusy || !hasOtherSurvivors}
          onClick={handleUnequipOthers}
        >
          {unequipOthersMutation.isPending ? "해제 중…" : "타 생존자 장비 해제"}
        </button>
      </div>
    </div>
  );

  const backpackContent = isLoading ? (
    <div
      className={styles.slotGrid}
      aria-busy="true"
      aria-label="배치 가방 불러오는 중"
    >
      {BACKPACK_SKELETON_SLOTS.map((slotIndex) => (
        <div
          key={slotIndex}
          className={styles.skeletonSlot}
          aria-hidden="true"
        />
      ))}
    </div>
  ) : filledInventoryItems.length === 0 ? (
    <div className={styles.emptyDropArea({ over: isBackpackOver })}>
      가방이 비어 있습니다.
    </div>
  ) : (
    <div className={styles.slotGrid}>
      <SlotManager items={filledInventoryItems}>
        {(item) => (
          <BackpackSlot
            item={item}
            index={backpack.find((slot) => slot.id === item.id)?.slotIndex}
          />
        )}
      </SlotManager>
    </div>
  );

  const stashSection = (
    <LoadoutDropZone
      id={STASH_DROPZONE_ID}
      enabled={!isBusy}
      over={isStashOver}
      ready={canDropInStash && !isStashOver}
    >
      <div className={baseStyles.sectionHeader}>
        <h2 className={styles.stashTitle}>거점 공용 창고</h2>
        {stashRecovery ? (
          <QueryRecoverySheet
            title="창고를 불러오지 못했습니다"
            isRetrying={stashRecovery.isRetrying}
            onRetry={stashRecovery.onRetry}
          />
        ) : (
          <span className={baseStyles.sectionCode}>
            {isStashLoading
              ? "—"
              : `${stash.length.toLocaleString()}종 · 총 ${totalStashQuantity.toLocaleString()}개`}
          </span>
        )}
      </div>
      <div className={styles.stashToolbar}>
        <div
          className={styles.filterTabGroup}
          role="tablist"
          aria-label="창고 품목 분류"
        >
          {STASH_CATEGORY_FILTERS.map((filter) => (
            <button
              key={filter.id}
              type="button"
              role="tab"
              aria-selected={stashCategory === filter.id}
              disabled={isStashPending}
              className={styles.filterTab({
                active: stashCategory === filter.id,
              })}
              onClick={() => setStashCategory(filter.id)}
            >
              {filter.label}
            </button>
          ))}
        </div>
        <input
          type="search"
          className={styles.searchInput}
          placeholder="품목명 검색..."
          value={stashSearchText}
          disabled={isStashPending}
          onChange={(event) => setStashSearchText(event.target.value)}
          aria-label="창고 품목명 검색"
        />
      </div>
      {isStashPending ? (
        <div
          className={styles.stashGrid}
          aria-busy={isStashLoading || stashRecovery?.isRetrying}
          aria-label={
            stashRecovery && !stashRecovery.isRetrying
              ? "거점 공용 창고를 불러오지 못함"
              : "거점 공용 창고 불러오는 중"
          }
        >
          {STASH_SKELETON_SLOTS.map((slotIndex) => (
            <div
              key={slotIndex}
              className={styles.stashSkeleton}
              aria-hidden="true"
            />
          ))}
        </div>
      ) : stash.length === 0 ? (
        <div className={styles.emptyDropArea({ over: isStashOver })}>
          보관 중인 물품이 없습니다.
        </div>
      ) : filteredStash.length === 0 ? (
        <div className={styles.emptyDropArea({ over: isStashOver })}>
          <span>조건에 일치하는 물품이 없습니다.</span>
          {hasActiveStashFilter && (
            <button
              type="button"
              className={styles.resetFilterButton}
              onClick={handleResetStashFilters}
            >
              필터 초기화
            </button>
          )}
        </div>
      ) : (
        <div className={styles.stashGrid}>
          {filteredStash.map((item) => (
            <StashItemCard
              key={item.id}
              item={item}
              disabled={isBusy}
              onInspect={(targetItem) => {
                if (suppressClickRef.current) return;
                setInspectedTarget({
                  source: "stash",
                  weaponMasterId: targetItem.weaponMasterId,
                });
              }}
            />
          ))}
        </div>
      )}
    </LoadoutDropZone>
  );

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <SlotInteractionProvider
          onInspectSlot={(target) => setInspectedTarget(target)}
          isClickSuppressed={() => suppressClickRef.current}
        >
          <LayoutGroup id="base-inventory-group">
            {layout === "sticky-split" ? (
              <div className={styles.stickySplitArea}>
                <section
                  className={styles.stickyDock}
                  aria-label="배치 장비 및 가방"
                >
                  <div
                    className={styles.dockTabList}
                    role="tablist"
                    aria-label="장비 및 가방 전환"
                  >
                    <DockTabButton
                      id={EQUIPMENT_TAB_DROPZONE_ID}
                      droppableEnabled={
                        !isBusy && activeDockTab !== "equipment"
                      }
                      active={activeDockTab === "equipment"}
                      dropOver={isEquipmentTabOver}
                      dropReady={
                        activeDockTab !== "equipment" &&
                        canDropInEquipment &&
                        !isEquipmentTabOver
                      }
                      onClick={() => setActiveDockTab("equipment")}
                    >
                      <span className={styles.dockTabTitleRow}>
                        <span>배치 장비</span>
                        <span className={styles.dockTabMeta}>
                          {equippedCount}/{equipment.length || 6}
                        </span>
                      </span>
                      <span className={styles.dockTabWeight}>
                        {character?.weight ?? 0}/{character?.maxWeight ?? 0}kg
                      </span>
                    </DockTabButton>
                    <DockTabButton
                      id={BACKPACK_TAB_DROPZONE_ID}
                      droppableEnabled={!isBusy && activeDockTab !== "backpack"}
                      active={activeDockTab === "backpack"}
                      dropOver={isBackpackTabOver}
                      dropReady={
                        activeDockTab !== "backpack" &&
                        canDropInBackpack &&
                        !isBackpackTabOver
                      }
                      onClick={() => setActiveDockTab("backpack")}
                    >
                      <span className={styles.dockTabTitleRow}>
                        <span>배치 가방</span>
                        <span className={styles.dockTabMeta}>
                          · {filledInventoryItems.length}
                        </span>
                      </span>
                    </DockTabButton>
                  </div>

                  {activeDockTab === "equipment" ? (
                    equipmentContent
                  ) : (
                    <LoadoutDropZone
                      id={BACKPACK_DROPZONE_ID}
                      enabled={!isBusy}
                      over={isBackpackOver}
                      ready={canDropInBackpack && !isBackpackOver}
                      flush
                      style={{
                        overflow: isSlotAnimating ? "visible" : undefined,
                      }}
                    >
                      <div className={styles.dockBackpackScroll}>
                        {backpackContent}
                      </div>
                    </LoadoutDropZone>
                  )}
                </section>

                {stashSection}
              </div>
            ) : (
              <div className={baseStyles.inventoryStashArea}>
                {/* 1. 배치 장비 (6슬롯 고정, 3×2 + 일괄 해제 액션) */}
                <div className={baseStyles.sectionPanel}>
                  <h2 className={baseStyles.sectionHeader}>
                    <span>배치 장비</span>
                    <span className={baseStyles.sectionCode}>
                      {equippedCount}/{equipment.length || 6} ·{" "}
                      {character?.weight ?? 0}/{character?.maxWeight ?? 0}kg
                    </span>
                  </h2>
                  {equipmentContent}
                </div>

                {/* 2. 배치 가방 (아이템에 따라 동적 확장) */}
                <LoadoutDropZone
                  id={BACKPACK_DROPZONE_ID}
                  enabled={!isBusy}
                  over={isBackpackOver}
                  ready={canDropInBackpack && !isBackpackOver}
                  style={{ overflow: isSlotAnimating ? "visible" : undefined }}
                >
                  <h2 className={baseStyles.sectionHeader}>
                    <span>배치 가방</span>
                  </h2>
                  {backpackContent}
                </LoadoutDropZone>

                {/* 3. 거점 공용 창고 */}
                {stashSection}
              </div>
            )}

            <DragOverlay zIndex={1000} dropAnimation={null}>
              {activeOverlayItem && (
                <div className={styles.dragOverlay}>
                  <span className={styles.slotOverlay}>
                    <ItemSlotContent
                      {...activeOverlayItem}
                      showCraftTags={false}
                    />
                  </span>
                  <span className={styles.dragOverlayName}>
                    {activeOverlayItem.name}
                  </span>
                </div>
              )}
            </DragOverlay>
          </LayoutGroup>
        </SlotInteractionProvider>
      </DndContext>
      <ItemDetailModal
        item={inspectedItem}
        onClose={() => setInspectedTarget(null)}
      />
    </>
  );
}
