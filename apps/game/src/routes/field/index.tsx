import {
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  createFileRoute,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
} from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  activeDragIdAtom,
  animatingSlotIdsAtom,
  isCombatAtom,
  isNavigatingAtom,
  isRecommendDestinationsOpenAtom,
  raidOutroAtom,
  shortestPathAtom,
  startNavigationTriggerAtom,
  targetBuildingIdAtom,
  targetNodeIdAtom,
} from "@/atoms/raidAtom";
import { CombatForegroundOverlay } from "@/components/combat/CombatForegroundOverlay";
import { CombatUnitDetailModal } from "@/components/combat/CombatUnitDetailModal";
import { WebGLCanvasErrorBoundary } from "@/components/common/WebGLCanvasErrorBoundary";
import {
  BackpackDropArea,
  FIELD_BACKPACK_DROP_ID,
} from "@/components/field/BackpackDropArea";
import { FieldBackground } from "@/components/field/FieldBackground";
import { FieldCombatController } from "@/components/field/FieldCombatController";
import { FieldHeader } from "@/components/field/FieldHeader";
import FieldStatusSection, {
  FIELD_DISCARD_DROP_ID,
} from "@/components/field/FieldStatusSection";
import NavigationRecovery from "@/components/field/NavigationRecovery";
import {
  FIELD_LOOT_DROP_ID,
  PendingLootPanel,
} from "@/components/field/PendingLootPanel";
import Backpack from "@/components/itemSlot/Backpack";
import DragItemOverlay from "@/components/itemSlot/DragItemOverlay";
import Equipment from "@/components/itemSlot/Equipment";
import ItemDetailModal, {
  type InspectedItem,
  type ItemDetailAction,
} from "@/components/itemSlot/ItemDetailModal";
import { SlotInteractionProvider } from "@/components/itemSlot/SlotInteractionContext";
import { inheritMotionDiv, page } from "@/styles/theme.css";
import {
  createFieldDiscardKey,
  isFieldDiscardConfirmationActive,
} from "@/utils/fieldConfirmations";
import { useBattleOccluder } from "@/utils/hooks/useBattleOccluder";
import { useRaidConsumable } from "@/utils/hooks/useConsumable";
import { useStartFieldCombat } from "@/utils/hooks/useFieldCombat";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { useInventoryDrag } from "@/utils/hooks/useInventoryDrag";
import { useLootAction } from "@/utils/hooks/useLootAction";
import { useNavigateRaid } from "@/utils/hooks/useNavigateRaid";
import { useRaidNoise } from "@/utils/hooks/useRaidNoise";
import { useResultToast } from "@/utils/hooks/useResultToast";
import {
  resolveInspectedSlotDetails,
  type SlotInspectTarget,
} from "@/utils/hooks/useSlotInteraction";
import { useToast } from "@/utils/hooks/useToast";
import { CONSUMABLE_EQUIP_ERROR_MESSAGE } from "@/utils/loadoutDraft";
import { triggerMapGeometryPreload } from "@/utils/mapGeometryLoader";
import {
  calculatePendingLootMetrics,
  formatWeight,
  parseLootDragId,
} from "@/utils/pendingLoot";
import { OUTRO_HUD_FADE_SECONDS } from "@/utils/raidOutroConstants";
import { getLocalizedErrorMessage } from "@/utils/request";

import * as styles from "./index.css";

type FieldModalActionType =
  | "CLAIM_ITEM"
  | "DISCARD_EQUIPMENT"
  | "USE_CONSUMABLE"
  | "DISCARD_BACKPACK";

interface FieldModalActionError {
  action: FieldModalActionType;
  message: string;
}

const MODAL_ACTION_FALLBACK_ERROR =
  "요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.";

type FieldSearch = {
  tab?: string;
};

export const Route = createFileRoute("/field/")({
  beforeLoad: () => {
    triggerMapGeometryPreload();
  },
  validateSearch: (search: Record<string, unknown>): FieldSearch => {
    return {
      tab: search.tab as string | undefined,
    };
  },
  component: RouteComponent,
});

function RouteComponent() {
  const navigate = useNavigate();
  const { tab } = useSearch({ from: "/field/" });
  const showBackpack = tab === "backpack";
  const outro = useAtomValue(raidOutroAtom);
  const reduceMotion = useReducedMotion();
  const exitOffset = reduceMotion ? 0 : 12;
  // 같은 데이터로 두 슬롯 목록을 함께 갱신해야 layoutId 이동 전환이 이어진다.
  const {
    data: characterData,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useGetCharacter();

  useRaidNoise();

  const [dragError, setDragError] = useState<string | null>(null);
  useResultToast(dragError, () => setDragError(null));

  const [isCombat, setIsCombat] = useAtom(isCombatAtom);
  const navigateRaid = useNavigateRaid();
  const triggerCombat = useStartFieldCombat();
  const { handleDragStart, handleDragEnd, moveSlots } = useInventoryDrag(
    characterData,
    {
      onRejectedConsumableEquip: () =>
        setDragError(CONSUMABLE_EQUIP_ERROR_MESSAGE),
    },
  );
  const toast = useToast();
  const lootAction = useLootAction();
  const modalLootAction = useLootAction({ suppressErrorToast: true });
  const raidConsumable = useRaidConsumable({
    onEncounter: triggerCombat,
    suppressErrorToast: true,
  });
  const [activeId, setActiveId] = useAtom(activeDragIdAtom);
  const [inspectedTarget, setInspectedTarget] =
    useState<SlotInspectTarget | null>(null);
  const [armedDiscard, setArmedDiscard] = useState<{
    key: string;
    closeOnCancel: boolean;
  } | null>(null);
  const [pendingModalAction, setPendingModalAction] =
    useState<FieldModalActionType | null>(null);
  const [modalActionError, setModalActionError] =
    useState<FieldModalActionError | null>(null);
  const isModalActionPending =
    pendingModalAction !== null ||
    modalLootAction.isPending ||
    raidConsumable.isPending;
  const isLootActionPending = lootAction.isPending || modalLootAction.isPending;
  const suppressClickRef = useRef(false);
  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 6 },
    }),
    // 창고와 같이 손가락으로는 길게 눌러야 드래그가 시작된다.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
  );
  const animatingSlotIds = useAtomValue(animatingSlotIdsAtom);
  const isSlotAnimating = animatingSlotIds.length > 0;
  const fieldInfoRef = useBattleOccluder("bottom");

  const [isNavigating, setIsNavigating] = useAtom(isNavigatingAtom);
  const setTargetNodeId = useSetAtom(targetNodeIdAtom);
  const setTargetBuildingId = useSetAtom(targetBuildingIdAtom);
  const setShortestPath = useSetAtom(shortestPathAtom);
  const setStartNavigationTrigger = useSetAtom(startNavigationTriggerAtom);
  const [isRecommendOpen, setIsRecommendOpen] = useAtom(
    isRecommendDestinationsOpenAtom,
  );

  useEffect(() => {
    return () => {
      setIsNavigating(false);
      setIsCombat(false);
      setTargetNodeId(null);
      setTargetBuildingId(null);
      setShortestPath([]);
      setStartNavigationTrigger(0);
      setIsRecommendOpen(false);
    };
  }, [
    setIsNavigating,
    setIsCombat,
    setTargetNodeId,
    setTargetBuildingId,
    setShortestPath,
    setStartNavigationTrigger,
    setIsRecommendOpen,
  ]);

  useEffect(() => {
    if (isCombat || tab === "backpack") {
      setIsRecommendOpen(false);
    }
  }, [isCombat, tab, setIsRecommendOpen]);

  useEffect(() => {
    if (isCombat || isNavigating || !characterData?.raw.isRaiding) {
      setArmedDiscard(null);
    }
  }, [isCombat, isNavigating, characterData?.raw.isRaiding]);

  const hideFieldInfo = isRecommendOpen && !isCombat && tab !== "backpack";
  const pendingLoot =
    characterData?.raw.activeRaid?.exploration?.pendingLoot ?? [];
  const currentWeight = characterData?.raw.weight ?? 0;
  const maxWeight = characterData?.raw.maxWeight ?? 0;
  const hasPendingLoot = Boolean(
    pendingLoot.length > 0 &&
    !isNavigating &&
    !isCombat &&
    characterData?.raw.isRaiding,
  );
  const activeLootId = activeId ? parseLootDragId(String(activeId)) : null;
  const isDraggingOwnItem =
    showBackpack &&
    Boolean(activeId) &&
    !activeLootId &&
    !isCombat &&
    !isNavigating;
  // 가방을 열면 능력치 카드는 전리품 창 뒤로 들어가 장착 슬롯과 가방에 자리를 내준다.
  const isStatusCovered = showBackpack && hasPendingLoot;
  const showDiscardDropZone = isDraggingOwnItem && !isStatusCovered;
  const canActLoot = Boolean(
    characterData && !isCombat && !isNavigating && !isLootActionPending,
  );

  const resetSuppressClick = () => {
    setTimeout(() => {
      suppressClickRef.current = false;
    }, 0);
  };

  const handleFieldDragStart = (event: DragStartEvent) => {
    suppressClickRef.current = true;
    handleDragStart(event);
  };

  const handleFieldDragCancel = () => {
    setActiveId(null);
    resetSuppressClick();
  };

  // 전리품 창과 가방은 넓어서 손끝이 들어온 곳을 기준으로 판정한다.
  // 전리품은 가방에만 들어가므로 장착 슬롯이나 다른 영역은 반응하지 않게 한다.
  const detectFieldCollision: CollisionDetection = (args) => {
    if (!parseLootDragId(String(args.active.id))) {
      const lootPanel = pointerWithin(args).filter(
        ({ id }) => id === FIELD_LOOT_DROP_ID,
      );
      if (lootPanel.length > 0) return lootPanel;
      return rectIntersection({
        ...args,
        droppableContainers: args.droppableContainers.filter(
          ({ id }) => id !== FIELD_LOOT_DROP_ID,
        ),
      });
    }
    const backpackSlotIds = new Set<string>([
      FIELD_BACKPACK_DROP_ID,
      ...(characterData?.raw.inventory.map((slot) => slot.id) ?? []),
    ]);
    return pointerWithin({
      ...args,
      droppableContainers: args.droppableContainers.filter((container) =>
        backpackSlotIds.has(String(container.id)),
      ),
    });
  };

  const claimDraggedLoot = (lootId: string) => {
    const loot = pendingLoot.find((item) => item.id === lootId);
    if (!loot || !canActLoot || !characterData) return;
    const [metric] = calculatePendingLootMetrics(
      [loot],
      currentWeight,
      maxWeight,
    ).items;
    if (metric && !metric.canFitWeight) {
      toast.negative(
        `${formatWeight(metric.deficitWeight)}kg을 더 비워야 챙길 수 있습니다.`,
        { key: "loot-overweight" },
      );
      return;
    }
    lootAction.mutate({
      characterId: characterData.raw.id,
      action: "CLAIM_ITEM",
      lootId,
    });
  };

  const dropDraggedItem = (itemId: string) => {
    if (!canActLoot || !characterData) return;
    const { inventory, equipment } = characterData.raw;
    const backpackSlot = inventory.find(
      (slot) => slot.id === itemId && slot.weaponMaster,
    );
    const equipmentSlot = equipment.find(
      (slot) => slot.id === itemId && slot.weaponMaster,
    );
    if (!backpackSlot && !equipmentSlot) return;
    lootAction.mutate({
      characterId: characterData.raw.id,
      action: "DROP_ITEM",
      ...(backpackSlot
        ? { backpackSlotIndex: backpackSlot.slotIndex }
        : { equipmentSlotIndex: equipmentSlot?.slotIndex }),
    });
  };

  const handleFieldDragEnd = (event: DragEndEvent) => {
    resetSuppressClick();
    const draggedLootId = parseLootDragId(String(event.active.id));
    if (draggedLootId) {
      setActiveId(null);
      if (event.over) claimDraggedLoot(draggedLootId);
      return;
    }
    if (event.over?.id === FIELD_LOOT_DROP_ID) {
      setActiveId(null);
      dropDraggedItem(String(event.active.id));
      return;
    }
    if (
      showDiscardDropZone &&
      event.over?.id === FIELD_DISCARD_DROP_ID &&
      characterData
    ) {
      setActiveId(null);
      if (isLootActionPending || !characterData.raw.isRaiding) return;
      const activeIdStr = event.active.id.toString();
      const invSlot = characterData.raw.inventory.find(
        (i) => i.id === activeIdStr && i.weaponMaster !== null,
      );
      if (invSlot) {
        const uiInvItem = characterData.inventory.find(
          (item) => item.id === activeIdStr,
        );
        if (!uiInvItem) return;
        setModalActionError(null);
        setPendingModalAction(null);
        setInspectedTarget({
          source: "backpack",
          item: uiInvItem,
          index: invSlot.slotIndex,
          weaponData: invSlot.weaponMaster ?? undefined,
        });
        setArmedDiscard({
          key: createFieldDiscardKey("backpack", invSlot.id, invSlot.slotIndex),
          closeOnCancel: true,
        });
        return;
      }
      const eqSlot = characterData.raw.equipment.find(
        (w) => w.id === activeIdStr && w.weaponMaster !== null,
      );
      if (eqSlot) {
        const uiEqItem = characterData.equipment.find(
          (item) => item.id === activeIdStr,
        );
        if (!uiEqItem) return;
        setModalActionError(null);
        setPendingModalAction(null);
        setInspectedTarget({
          source: "equipment",
          item: uiEqItem,
          index: eqSlot.slotIndex,
          weaponData: eqSlot.weaponMaster ?? undefined,
        });
        setArmedDiscard({
          key: createFieldDiscardKey("equipment", eqSlot.id, eqSlot.slotIndex),
          closeOnCancel: true,
        });
        return;
      }
      return;
    }
    handleDragEnd(event);
  };

  const resolveModalActionLabel = (
    actionType: FieldModalActionType,
    defaultLabel: string,
    pendingLabel: string,
  ) => {
    if (pendingModalAction === actionType) return pendingLabel;
    if (modalActionError?.action === actionType) return "다시 시도";
    return defaultLabel;
  };

  const inspectedItem: InspectedItem | null = (() => {
    if (!inspectedTarget) return null;
    const { baseItem, rawSlotIndex, firstEmptyEquipId, firstEmptyBackpackId } =
      resolveInspectedSlotDetails(inspectedTarget, characterData);
    const actions: ItemDetailAction[] = [];

    if (inspectedTarget.source === "combatant") {
      return { ...baseItem, actions: [] };
    }

    if (inspectedTarget.source === "pendingLoot") {
      const targetLootId = inspectedTarget.lootId ?? inspectedTarget.item.id;
      const liveLoot = pendingLoot.find((item) => item.id === targetLootId);
      if (!liveLoot || !characterData) return null;
      // 지도에서는 전리품 창에서 골라 챙기므로 상세에는 정보만 보여준다.
      if (!showBackpack) return { ...baseItem, actions };

      const metrics = calculatePendingLootMetrics(
        [liveLoot],
        currentWeight,
        maxWeight,
      );
      const itemMetric = metrics.items[0];
      const canFitWeight = itemMetric?.canFitWeight ?? false;
      const deficitWeight = itemMetric?.deficitWeight ?? 0;

      if (canFitWeight) {
        if (!isCombat && !isNavigating) {
          actions.push({
            label: resolveModalActionLabel("CLAIM_ITEM", "회수", "회수 중…"),
            tone: "primary",
            disabled: isModalActionPending || lootAction.isPending,
            onClick: () => {
              if (isModalActionPending || lootAction.isPending) return;
              setModalActionError(null);
              setPendingModalAction("CLAIM_ITEM");
              modalLootAction.mutate(
                {
                  characterId: characterData.raw.id,
                  action: "CLAIM_ITEM",
                  lootId: liveLoot.id,
                },
                {
                  onSuccess: () => {
                    setPendingModalAction(null);
                    setModalActionError(null);
                    setInspectedTarget(null);
                  },
                  onError: (error) => {
                    const message = getLocalizedErrorMessage(
                      error,
                      MODAL_ACTION_FALLBACK_ERROR,
                    );
                    setPendingModalAction(null);
                    setModalActionError({
                      action: "CLAIM_ITEM",
                      message,
                    });
                    toast.negative(message);
                  },
                },
              );
            },
          });
        }
        return { ...baseItem, actions };
      }

      actions.push({
        label: `적재 불가 · +${formatWeight(deficitWeight)}kg 초과`,
        tone: "danger",
        disabled: true,
        onClick: () => {},
      });

      actions.push({
        label: "닫기",
        tone: "primary",
        disabled: isModalActionPending,
        onClick: () => {
          setModalActionError(null);
          setInspectedTarget(null);
        },
      });

      return { ...baseItem, overweight: true, actions };
    }

    if (!isCombat && !isNavigating && characterData) {
      const discardSource =
        inspectedTarget.source === "equipment" ? "equipment" : "backpack";
      const currentDiscardKey =
        characterData.raw.isRaiding && rawSlotIndex !== undefined
          ? createFieldDiscardKey(
              discardSource,
              inspectedTarget.item.id,
              rawSlotIndex,
            )
          : null;
      const isDiscardArmed = isFieldDiscardConfirmationActive({
        armedKey: armedDiscard?.key ?? null,
        currentKey: currentDiscardKey,
        isCombat,
        isNavigating,
        isRaiding: characterData.raw.isRaiding,
      });

      if (isDiscardArmed && rawSlotIndex !== undefined) {
        const discardActionType: FieldModalActionType =
          discardSource === "equipment"
            ? "DISCARD_EQUIPMENT"
            : "DISCARD_BACKPACK";
        actions.push(
          {
            label: resolveModalActionLabel(
              discardActionType,
              "영구 폐기 확인",
              "폐기 중…",
            ),
            tone: "danger",
            disabled: isModalActionPending || lootAction.isPending,
            onClick: () => {
              if (isModalActionPending || lootAction.isPending) return;
              setModalActionError(null);
              setPendingModalAction(discardActionType);
              modalLootAction.mutate(
                discardSource === "equipment"
                  ? {
                      characterId: characterData.raw.id,
                      action: "DISCARD_EQUIPMENT",
                      equipmentSlotIndex: rawSlotIndex,
                    }
                  : {
                      characterId: characterData.raw.id,
                      action: "DISCARD_BACKPACK",
                      backpackSlotIndex: rawSlotIndex,
                    },
                {
                  onSuccess: () => {
                    setPendingModalAction(null);
                    setModalActionError(null);
                    setArmedDiscard(null);
                    setInspectedTarget(null);
                  },
                  onError: (error) => {
                    const message = getLocalizedErrorMessage(
                      error,
                      MODAL_ACTION_FALLBACK_ERROR,
                    );
                    setPendingModalAction(null);
                    setModalActionError({
                      action: discardActionType,
                      message,
                    });
                    toast.negative(message);
                  },
                },
              );
            },
          },
          {
            label: "취소",
            tone: "default",
            disabled: isModalActionPending || lootAction.isPending,
            onClick: () => {
              if (isModalActionPending || lootAction.isPending) return;
              const shouldClose = armedDiscard?.closeOnCancel ?? false;
              setArmedDiscard(null);
              setModalActionError(null);
              if (shouldClose) {
                setInspectedTarget(null);
              }
            },
          },
        );
        return { ...baseItem, actions };
      }

      if (inspectedTarget.source === "equipment") {
        actions.push({
          label: firstEmptyBackpackId ? "가방으로 해제" : "가방 가득 참",
          disabled: isModalActionPending || !firstEmptyBackpackId,
          onClick: () => {
            if (isModalActionPending) return;
            if (firstEmptyBackpackId) {
              moveSlots(inspectedTarget.item.id, firstEmptyBackpackId);
            }
            setArmedDiscard(null);
            setModalActionError(null);
            setInspectedTarget(null);
          },
        });
        if (currentDiscardKey) {
          actions.push({
            label: "버리기",
            disabled: isModalActionPending || lootAction.isPending,
            onClick: () => {
              if (isModalActionPending || lootAction.isPending) return;
              setModalActionError(null);
              setArmedDiscard({
                key: currentDiscardKey,
                closeOnCancel: false,
              });
            },
          });
        }
      } else {
        const isConsumable = Boolean(
          baseItem.weaponData?.effect?.itemKind === "CONSUMABLE" ||
          baseItem.weaponData?.effect?.consumable,
        );
        if (
          isConsumable &&
          characterData.raw.isRaiding &&
          rawSlotIndex !== undefined
        ) {
          actions.push({
            label: resolveModalActionLabel(
              "USE_CONSUMABLE",
              "사용",
              "사용 중…",
            ),
            tone: "primary",
            disabled: isModalActionPending,
            onClick: () => {
              if (isModalActionPending) return;
              setModalActionError(null);
              setPendingModalAction("USE_CONSUMABLE");
              raidConsumable.mutate(
                {
                  characterId: characterData.raw.id,
                  slotIndex: rawSlotIndex,
                },
                {
                  onSuccess: () => {
                    setPendingModalAction(null);
                    setModalActionError(null);
                    setArmedDiscard(null);
                    setInspectedTarget(null);
                  },
                  onError: (error) => {
                    const message = getLocalizedErrorMessage(
                      error,
                      MODAL_ACTION_FALLBACK_ERROR,
                    );
                    setPendingModalAction(null);
                    setModalActionError({
                      action: "USE_CONSUMABLE",
                      message,
                    });
                    toast.negative(message);
                  },
                },
              );
            },
          });
        } else if (!isConsumable) {
          actions.push({
            label: firstEmptyEquipId ? "장착" : "장비 슬롯 가득 참",
            tone: "primary",
            disabled: isModalActionPending || !firstEmptyEquipId,
            onClick: () => {
              if (isModalActionPending) return;
              if (firstEmptyEquipId) {
                moveSlots(inspectedTarget.item.id, firstEmptyEquipId);
              }
              setArmedDiscard(null);
              setModalActionError(null);
              setInspectedTarget(null);
            },
          });
        }
        if (currentDiscardKey) {
          actions.push({
            label: "버리기",
            disabled: isModalActionPending || lootAction.isPending,
            onClick: () => {
              if (isModalActionPending || lootAction.isPending) return;
              setModalActionError(null);
              setArmedDiscard({
                key: currentDiscardKey,
                closeOnCancel: false,
              });
            },
          });
        }
      }
    }

    return { ...baseItem, actions };
  })();

  const handleInspectSlot = useCallback((target: SlotInspectTarget) => {
    setArmedDiscard(null);
    setModalActionError(null);
    setPendingModalAction(null);
    setInspectedTarget(target);
  }, []);

  const handleCloseInspectModal = useCallback(() => {
    if (isModalActionPending) return;
    setArmedDiscard(null);
    setInspectedTarget(null);
    setModalActionError(null);
  }, [isModalActionPending]);

  const isClickSuppressed = useCallback(() => suppressClickRef.current, []);

  const activeSlotItem =
    characterData?.equipment.find((item) => item.id === activeId) ||
    characterData?.inventory.find((item) => item.id === activeId);
  const activeLoot = activeLootId
    ? pendingLoot.find((item) => item.id === activeLootId)
    : undefined;
  const activeOverlayItem = activeSlotItem
    ? {
        name: activeSlotItem.name,
        itemId: activeSlotItem.masterId,
        iconKey: activeSlotItem.iconKey,
      }
    : activeLoot
      ? {
          name: activeLoot.name,
          itemId: activeLoot.weaponMasterId,
          iconKey: activeLoot.iconKey,
        }
      : null;

  return (
    <div
      className={`${page} ${styles.pageTransition}`}
      style={
        showBackpack
          ? { paddingBottom: 0 }
          : isCombat
            ? { paddingBottom: 8 }
            : undefined
      }
    >
      <NavigationRecovery
        character={characterData}
        navigation={navigateRaid}
        triggerCombat={triggerCombat}
      />
      <WebGLCanvasErrorBoundary variant="map">
        <FieldBackground
          isCombat={isCombat}
          navigateRaid={navigateRaid}
          triggerCombat={triggerCombat}
        />
      </WebGLCanvasErrorBoundary>
      <AnimatePresence initial={false}>
        {showBackpack && (
          <motion.div
            key="backpackBackdrop"
            className={styles.backpackBackdrop}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.45,
              ease: [0.4, 0, 0.2, 1],
            }}
            style={{ pointerEvents: showBackpack ? "auto" : "none" }}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>
      <DndContext
        sensors={sensors}
        collisionDetection={detectFieldCollision}
        onDragStart={handleFieldDragStart}
        onDragEnd={handleFieldDragEnd}
        onDragCancel={handleFieldDragCancel}
      >
        <SlotInteractionProvider
          onInspectSlot={handleInspectSlot}
          isClickSuppressed={isClickSuppressed}
        >
          <LayoutGroup id="inventory-group">
            <CombatForegroundOverlay
              isCombat={isCombat}
              fallbackHp={characterData?.raw.hp}
              fallbackMaxHp={characterData?.raw.maxHp}
            />
            <CombatUnitDetailModal isCombat={isCombat} />
            <motion.div
              className={styles.fieldPanels}
              data-backpack={showBackpack}
              animate={{ opacity: outro ? 0 : 1 }}
              transition={{
                duration: reduceMotion ? 0 : OUTRO_HUD_FADE_SECONDS,
                ease: "easeOut",
              }}
              style={outro ? { pointerEvents: "none" } : undefined}
            >
              <AnimatePresence initial={false}>
                {hasPendingLoot && characterData && (
                  <motion.div
                    className={`${inheritMotionDiv} ${styles.fieldLoot}`}
                    key="pendingLoot"
                    initial={{ x: reduceMotion ? 0 : "100%", opacity: 0 }}
                    animate={{ x: 0, opacity: 1 }}
                    exit={{ x: reduceMotion ? 0 : "100%", opacity: 0 }}
                    transition={{
                      type: "spring",
                      duration: reduceMotion ? 0 : 0.35,
                      bounce: 0,
                    }}
                  >
                    <PendingLootPanel
                      pendingLoot={pendingLoot}
                      currentWeight={currentWeight}
                      maxWeight={maxWeight}
                      canAct={canActLoot}
                      isBackpackOpen={showBackpack}
                      acceptsDrop={isDraggingOwnItem}
                      onClaimSelected={(lootIds) => {
                        if (!canActLoot) return;
                        lootAction.mutate({
                          characterId: characterData.raw.id,
                          action: "CLAIM_SELECTED",
                          lootIds,
                        });
                      }}
                      onAbandonAll={() => {
                        if (!canActLoot) return;
                        lootAction.mutate({
                          characterId: characterData.raw.id,
                          action: "ABANDON_ALL",
                        });
                      }}
                      onToggleBackpack={() =>
                        void navigate({
                          to: "/field",
                          search: showBackpack ? {} : { tab: "backpack" },
                        })
                      }
                    />
                  </motion.div>
                )}
                {!showBackpack && (
                  <motion.div
                    className={`${inheritMotionDiv} ${styles.fieldHeader}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: exitOffset }}
                    transition={{
                      type: "spring",
                      duration: reduceMotion ? 0 : 0.45,
                      bounce: 0,
                    }}
                    key="fieldNavHeader"
                  >
                    <FieldHeader isCombat={isCombat} />
                  </motion.div>
                )}
                {!hideFieldInfo && (
                  <motion.div
                    ref={fieldInfoRef}
                    className={`${inheritMotionDiv} ${styles.fieldInfo}`}
                    key="fieldInfo"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1, y: 0 }}
                    exit={{ height: 0, opacity: 0, y: exitOffset }}
                    transition={{
                      duration: reduceMotion ? 0 : 0.45,
                      ease: [0.4, 0, 0.2, 1],
                    }}
                  >
                    <FieldCombatController characterData={characterData} />
                    <motion.div
                      className={styles.fieldStatus}
                      initial={false}
                      animate={
                        isStatusCovered
                          ? { height: 0, opacity: 0 }
                          : { height: "auto", opacity: 1 }
                      }
                      transition={{
                        duration: reduceMotion ? 0 : 0.45,
                        ease: [0.4, 0, 0.2, 1],
                      }}
                      inert={isStatusCovered}
                    >
                      <FieldStatusSection discardMode={showDiscardDropZone} />
                    </motion.div>
                    <AnimatePresence initial={false}>
                      {(isCombat || showBackpack) && (
                        <motion.div
                          key="fieldEquipment"
                          initial={{
                            height: 0,
                            opacity: 0,
                            overflow: "hidden",
                          }}
                          animate={{
                            height: "auto",
                            opacity: 1,
                            transitionEnd: { overflow: "visible" },
                          }}
                          exit={{ height: 0, opacity: 0, overflow: "hidden" }}
                          transition={{
                            duration: reduceMotion ? 0 : 0.35,
                            ease: [0.4, 0, 0.2, 1],
                          }}
                        >
                          <Equipment
                            characterData={characterData}
                            isLoading={isLoading}
                          />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                )}
                {showBackpack && (
                  <motion.div
                    className={`${inheritMotionDiv} ${styles.backpackPanel}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{
                      type: "spring",
                      duration: reduceMotion ? 0 : 0.45,
                      bounce: 0,
                    }}
                    style={{ overflow: isSlotAnimating ? "visible" : "hidden" }}
                    key="stash"
                  >
                    <BackpackDropArea enabled={Boolean(activeLootId)}>
                      <Backpack
                        characterData={characterData}
                        isLoading={isLoading}
                        isError={isError}
                        isRetrying={isFetching}
                        onRetry={() => void refetch()}
                      />
                    </BackpackDropArea>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
            <DragOverlay dropAnimation={null}>
              {activeOverlayItem && <DragItemOverlay {...activeOverlayItem} />}
            </DragOverlay>
          </LayoutGroup>
        </SlotInteractionProvider>
      </DndContext>
      <ItemDetailModal
        item={inspectedItem}
        preventClose={isModalActionPending}
        onClose={handleCloseInspectModal}
      />
    </div>
  );
}
