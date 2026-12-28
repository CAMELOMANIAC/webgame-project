import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  createFileRoute,
  useNavigate,
  useSearch,
} from "@tanstack/react-router";
import { useAtom, useAtomValue } from "jotai";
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
import { WebGLCanvasErrorBoundary } from "@/components/common/WebGLCanvasErrorBoundary";
import { FieldBackground } from "@/components/field/FieldBackground";
import { FieldCombatController } from "@/components/field/FieldCombatController";
import { FieldHeader } from "@/components/field/FieldHeader";
import FieldStatusSection, {
  FIELD_DISCARD_DROP_ID,
} from "@/components/field/FieldStatusSection";
import NavigationRecovery from "@/components/field/NavigationRecovery";
import { PendingLootPanel } from "@/components/field/PendingLootPanel";
import Backpack from "@/components/itemSlot/Backpack";
import Equipment from "@/components/itemSlot/Equipment";
import ItemDetailModal, {
  type InspectedItem,
  type ItemDetailAction,
} from "@/components/itemSlot/ItemDetailModal";
import { SlotInteractionProvider } from "@/components/itemSlot/SlotInteractionContext";
import { inheritMotionDiv, page } from "@/styles/theme.css";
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
import { CONSUMABLE_EQUIP_ERROR_MESSAGE } from "@/utils/loadoutDraft";
import { triggerMapGeometryPreload } from "@/utils/mapGeometryLoader";
import { calculatePendingLootMetrics, formatWeight } from "@/utils/pendingLoot";
import { OUTRO_HUD_FADE_SECONDS } from "@/utils/raidOutroConstants";

import * as styles from "./index.css";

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
  const lootAction = useLootAction();
  const raidConsumable = useRaidConsumable({ onEncounter: triggerCombat });
  const [activeId, setActiveId] = useAtom(activeDragIdAtom);
  const [inspectedTarget, setInspectedTarget] =
    useState<SlotInspectTarget | null>(null);
  const suppressClickRef = useRef(false);
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );
  const animatingSlotIds = useAtomValue(animatingSlotIdsAtom);
  const isSlotAnimating = animatingSlotIds.length > 0;
  const fieldInfoRef = useBattleOccluder("bottom");

  const [isNavigating, setIsNavigating] = useAtom(isNavigatingAtom);
  const [, setTargetNodeId] = useAtom(targetNodeIdAtom);
  const [, setTargetBuildingId] = useAtom(targetBuildingIdAtom);
  const [, setShortestPath] = useAtom(shortestPathAtom);
  const [, setStartNavigationTrigger] = useAtom(startNavigationTriggerAtom);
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

  const hideFieldInfo = isRecommendOpen && !isCombat && tab !== "backpack";
  const showDiscardDropZone =
    showBackpack && Boolean(activeId) && !isCombat && !isNavigating;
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
  const canActLoot = Boolean(
    characterData && !isCombat && !isNavigating && !lootAction.isPending,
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

  const handleFieldDragEnd = (event: DragEndEvent) => {
    resetSuppressClick();
    if (
      showDiscardDropZone &&
      event.over?.id === FIELD_DISCARD_DROP_ID &&
      characterData
    ) {
      setActiveId(null);
      if (lootAction.isPending) return;
      const activeIdStr = event.active.id.toString();
      const invSlot = characterData.raw.inventory.find(
        (i) => i.id === activeIdStr && i.weaponMaster !== null,
      );
      if (invSlot) {
        lootAction.mutate({
          characterId: characterData.raw.id,
          action: "DISCARD_BACKPACK",
          backpackSlotIndex: invSlot.slotIndex,
        });
        return;
      }
      const eqSlot = characterData.raw.equipment.find(
        (w) => w.id === activeIdStr && w.weaponMaster !== null,
      );
      if (eqSlot) {
        lootAction.mutate({
          characterId: characterData.raw.id,
          action: "DISCARD_EQUIPMENT",
          equipmentSlotIndex: eqSlot.slotIndex,
        });
        return;
      }
      return;
    }
    handleDragEnd(event);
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

      const metrics = calculatePendingLootMetrics(
        [liveLoot],
        currentWeight,
        maxWeight,
      );
      const itemMetric = metrics.items[0];
      const canFitWeight = itemMetric?.canFitWeight ?? false;
      const deficitWeight = itemMetric?.deficitWeight ?? 0;
      const itemWeight =
        itemMetric?.itemWeight ?? liveLoot.weight * liveLoot.quantity;

      if (canFitWeight) {
        if (!isCombat && !isNavigating) {
          actions.push({
            label: "회수",
            tone: "primary",
            disabled: lootAction.isPending,
            onClick: () => {
              lootAction.mutate({
                characterId: characterData.raw.id,
                action: "CLAIM_ITEM",
                lootId: liveLoot.id,
              });
              setInspectedTarget(null);
            },
          });
        }
        return { ...baseItem, actions };
      }

      const notice = {
        tone: "negative" as const,
        text: `적재 한도 초과 (+${formatWeight(deficitWeight)}kg 부족 · 잔여 ${formatWeight(metrics.remainingWeight)}kg / 필요 ${formatWeight(itemWeight)}kg)`,
      };

      if (!showBackpack) {
        actions.push({
          label: "가방 열기",
          tone: "primary",
          onClick: () => {
            setInspectedTarget(null);
            void navigate({ to: "/field", search: { tab: "backpack" } });
          },
        });
      } else {
        actions.push({
          label: "가방에서 정리",
          tone: "default",
          onClick: () => setInspectedTarget(null),
        });
      }

      return { ...baseItem, notice, actions };
    }

    if (!isCombat && !isNavigating && characterData) {
      if (inspectedTarget.source === "equipment") {
        actions.push({
          label: "가방으로 해제",
          disabled: !firstEmptyBackpackId,
          onClick: () => {
            if (firstEmptyBackpackId) {
              moveSlots(inspectedTarget.item.id, firstEmptyBackpackId);
            }
            setInspectedTarget(null);
          },
        });
        if (characterData.raw.isRaiding && rawSlotIndex !== undefined) {
          actions.push({
            label: "버리기",
            disabled: lootAction.isPending,
            onClick: () => {
              lootAction.mutate({
                characterId: characterData.raw.id,
                action: "DISCARD_EQUIPMENT",
                equipmentSlotIndex: rawSlotIndex,
              });
              setInspectedTarget(null);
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
            label: "사용",
            tone: "primary",
            disabled: raidConsumable.isPending,
            onClick: () => {
              raidConsumable.mutate({
                characterId: characterData.raw.id,
                slotIndex: rawSlotIndex,
              });
              setInspectedTarget(null);
            },
          });
        } else if (!isConsumable) {
          actions.push({
            label: "장착",
            tone: "primary",
            disabled: !firstEmptyEquipId,
            onClick: () => {
              if (firstEmptyEquipId) {
                moveSlots(inspectedTarget.item.id, firstEmptyEquipId);
              }
              setInspectedTarget(null);
            },
          });
        }
        if (characterData.raw.isRaiding && rawSlotIndex !== undefined) {
          actions.push({
            label: "버리기",
            disabled: lootAction.isPending,
            onClick: () => {
              lootAction.mutate({
                characterId: characterData.raw.id,
                action: "DISCARD_BACKPACK",
                backpackSlotIndex: rawSlotIndex,
              });
              setInspectedTarget(null);
            },
          });
        }
      }
    }

    return { ...baseItem, actions };
  })();

  const handleInspectSlot = useCallback((target: SlotInspectTarget) => {
    setInspectedTarget(target);
  }, []);

  const isClickSuppressed = useCallback(() => suppressClickRef.current, []);

  const activeItem =
    characterData?.equipment.find((item) => item.id === activeId) ||
    characterData?.inventory.find((item) => item.id === activeId);

  return (
    <div
      className={`${page} ${styles.pageTransition}`}
      style={
        showBackpack
          ? { paddingBottom: 0 }
          : isCombat
            ? { paddingBottom: 12 }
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
                    <FieldStatusSection discardMode={showDiscardDropZone} />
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
                    {hasPendingLoot && characterData && (
                      <PendingLootPanel
                        variant="docked"
                        pendingLoot={pendingLoot}
                        currentWeight={currentWeight}
                        maxWeight={maxWeight}
                        canAct={canActLoot}
                        onClaimAll={() => {
                          if (!canActLoot) return;
                          lootAction.mutate({
                            characterId: characterData.raw.id,
                            action: "CLAIM_ALL",
                          });
                        }}
                        onAbandonAll={() => {
                          if (!canActLoot) return;
                          lootAction.mutate({
                            characterId: characterData.raw.id,
                            action: "ABANDON_ALL",
                          });
                        }}
                      />
                    )}
                    <Backpack
                      characterData={characterData}
                      isLoading={isLoading}
                      isError={isError}
                      isRetrying={isFetching}
                      onRetry={() => void refetch()}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
            <DragOverlay dropAnimation={null}>
              {activeId && (
                <div className={styles.slotOverlay}>{activeItem?.name}</div>
              )}
            </DragOverlay>
          </LayoutGroup>
        </SlotInteractionProvider>
      </DndContext>
      <ItemDetailModal
        item={inspectedItem}
        onClose={() => setInspectedTarget(null)}
      />
    </div>
  );
}
