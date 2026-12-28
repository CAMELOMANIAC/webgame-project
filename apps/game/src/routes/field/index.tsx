import {
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useAtom, useAtomValue } from "jotai";
import {
  AnimatePresence,
  LayoutGroup,
  motion,
  useReducedMotion,
} from "motion/react";
import { useEffect, useRef, useState } from "react";

import { processedEventsAtom } from "@/atoms/globalAtom";
import {
  activeDragIdAtom,
  animatingSlotIdsAtom,
  isNavigatingAtom,
  isRecommendDestinationsOpenAtom,
  raidOutroAtom,
  shortestPathAtom,
  startNavigationTriggerAtom,
  targetBuildingIdAtom,
  targetNodeIdAtom,
} from "@/atoms/raidAtom";
import { CombatForegroundOverlay } from "@/components/combat/CombatForegroundOverlay";
import { RetreatButton } from "@/components/combat/RetreatButton";
import { FieldBackground } from "@/components/field/FieldBackground";
import { FieldHeader } from "@/components/field/FieldHeader";
import FieldStatusSection, {
  FIELD_DISCARD_DROP_ID,
} from "@/components/field/FieldStatusSection";
import NavigationRecovery from "@/components/field/NavigationRecovery";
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
import { useFieldCombat } from "@/utils/hooks/useFieldCombat";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { useInventoryDrag } from "@/utils/hooks/useInventoryDrag";
import { useLootAction } from "@/utils/hooks/useLootAction";
import { useRaidNoise } from "@/utils/hooks/useRaidNoise";
import { useResultToast } from "@/utils/hooks/useResultToast";
import {
  resolveInspectedSlotDetails,
  type SlotInspectTarget,
} from "@/utils/hooks/useSlotInteraction";
import { CONSUMABLE_EQUIP_ERROR_MESSAGE } from "@/utils/loadoutDraft";
import { OUTRO_HUD_FADE_SECONDS } from "@/utils/raidOutroConstants";

import * as styles from "./index.css";

type FieldSearch = {
  tab?: string;
};

export const Route = createFileRoute("/field/")({
  validateSearch: (search: Record<string, unknown>): FieldSearch => {
    return {
      tab: search.tab as string | undefined,
    };
  },
  component: RouteComponent,
});

function RouteComponent() {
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

  const {
    isCombat,
    setIsCombat,
    battleLog,
    navigateRaid,
    triggerCombat,
    retreatGauge,
    retreatReady,
    retreatClosedState,
    retreatWindow,
    retreatPending,
    chooseRetreat,
    continueCombat,
  } = useFieldCombat(characterData);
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
  const processedEvents = useAtomValue(processedEventsAtom);
  const animatingSlotIds = useAtomValue(animatingSlotIdsAtom);
  const isSlotAnimating = animatingSlotIds.length > 0;
  const fieldInfoRef = useBattleOccluder("bottom");

  const playerCombatVitals = (() => {
    if (battleLog) {
      const player =
        battleLog.initialState.players.find(
          (p) => p.id === characterData?.raw.id,
        ) ?? battleLog.initialState.players[0];
      if (player) {
        let hp = player.hp;
        for (const ev of processedEvents) {
          if (ev.type === "DAMAGE" && ev.targetId === player.id) {
            hp = ev.remainingHp;
          } else if (ev.type === "HEAL" && ev.targetId === player.id) {
            hp = ev.remainingHp;
          }
        }
        return { hp, maxHp: player.maxHp };
      }
    }
    return {
      hp: characterData?.raw.hp ?? 1,
      maxHp: characterData?.raw.maxHp ?? 1,
    };
  })();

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
      <FieldBackground
        isCombat={isCombat}
        navigateRaid={navigateRaid}
        triggerCombat={triggerCombat}
      />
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
          onInspectSlot={(target) => setInspectedTarget(target)}
          isClickSuppressed={() => suppressClickRef.current}
        >
          <LayoutGroup id="inventory-group">
            <CombatForegroundOverlay
              isCombat={isCombat}
              playerHp={playerCombatVitals.hp}
              playerMaxHp={playerCombatVitals.maxHp}
              retreatGauge={retreatGauge}
              isRetreatSpotlight={retreatReady}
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
                    {isCombat && (
                      <RetreatButton
                        gauge={retreatGauge}
                        closedState={retreatClosedState}
                        countdown={retreatWindow}
                        pending={retreatPending}
                        onRetreat={retreatReady ? chooseRetreat : undefined}
                        onContinue={retreatReady ? continueCombat : undefined}
                      />
                    )}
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
