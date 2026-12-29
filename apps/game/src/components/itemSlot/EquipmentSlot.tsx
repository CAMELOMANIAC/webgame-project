import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  formatSlotModifierLabel,
  getCatalogItemById,
  isConsumableWeaponEffect,
  type Item,
  resolveCatalogWeaponData,
} from "@webgame/types";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import {
  animate,
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
} from "motion/react";
import { useEffect, useMemo } from "react";

import { combatPlaybackRateAtom } from "@/atoms/battleLayoutAtom";
import { combatProjectionAtom } from "@/atoms/combatProjectionAtom";
import { battleTimelineIndexAtom, currentTimeAtom } from "@/atoms/globalAtom";
import { activeDragIdAtom, isCombatAtom } from "@/atoms/raidAtom";
import { getIndexedTickTransitionDuration } from "@/utils/battleTimelineIndex";
import {
  getRemainingCooldownTicks,
  getSlotProjection,
} from "@/utils/combatProjection";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";
import { formatSlotAriaLabel } from "@/utils/itemSlotLabel";
import type { PreviewSlotRole } from "@/utils/synergyPreview";
import { COMBAT_LABELS, STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./EquipmentSlot.css";
import * as slotStyles from "./ItemSlot.css";
import ItemSlotContent from "./ItemSlotContent";

interface CooldownOverlayProps {
  targetProgress: number;
  duration: number;
  remainingCooldown: number;
  paused: boolean;
}

function CooldownOverlay({
  targetProgress,
  duration,
  remainingCooldown,
  paused,
}: CooldownOverlayProps) {
  const progress = useMotionValue(1);
  const background = useMotionTemplate`conic-gradient(rgba(9, 9, 11, 0.84) calc(${progress} * 360deg), rgba(9, 9, 11, 0.35) 0deg)`;

  useEffect(() => {
    if (paused) return;
    const controls = animate(progress, targetProgress, {
      duration,
      ease: "linear",
    });
    return () => controls.stop();
  }, [progress, targetProgress, duration, paused]);

  return (
    <motion.div className={styles.cooldownOverlay} style={{ background }}>
      <span className={styles.cooldownText}>
        {Math.ceil(remainingCooldown)}
      </span>
    </motion.div>
  );
}

interface EquipmentSlotProps {
  item: Item;
  index: number;
  characterData: CharacterData | undefined;
  previewRole?: PreviewSlotRole | null;
  previewBadge?: string | null;
  onPreviewEnter?: () => void;
  onPreviewLeave?: () => void;
  onPreviewFocus?: () => void;
  onPreviewBlur?: () => void;
}

const EquipmentSlot = ({
  item,
  index,
  characterData,
  previewRole = null,
  previewBadge = null,
  onPreviewEnter,
  onPreviewLeave,
  onPreviewFocus,
  onPreviewBlur,
}: EquipmentSlotProps) => {
  const isCombat = useAtomValue(isCombatAtom);
  const activeDragId = useAtomValue(activeDragIdAtom);
  const currentTime = useAtomValue(currentTimeAtom);
  const playbackSpeed = useAtomValue(combatPlaybackRateAtom);
  const timelineIndex = useAtomValue(battleTimelineIndexAtom);
  const actorId = characterData?.raw.id;
  const slotProjectionAtom = useMemo(
    () =>
      selectAtom(combatProjectionAtom, (state) =>
        getSlotProjection(state, actorId, index),
      ),
    [actorId, index],
  );
  const slotProjection = useAtomValue(slotProjectionAtom);
  const { onInspectSlot, isClickSuppressed } = useSlotInteraction();

  const isEmpty = item.id.toString().includes("empty");
  const rawEquipmentItem = characterData?.raw.equipment[index];
  const weapon = rawEquipmentItem?.weaponMaster;
  const resolvedWeapon = weapon
    ? resolveCatalogWeaponData({
        ...weapon,
        description: weapon.description ?? undefined,
        effect: weapon.effect ?? undefined,
      })
    : undefined;

  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
    activeIndex,
    overIndex,
  } = useSortable({
    id: item.id,
    disabled: isCombat ? true : isEmpty ? { draggable: true } : false,
  });

  const activeDragIdStr = activeDragId ? String(activeDragId) : null;
  const isDraggingConsumable = (() => {
    if (!activeDragIdStr || isCombat) return false;
    if (activeDragIdStr.startsWith("stash:")) {
      const masterId = activeDragIdStr.slice("stash:".length);
      return isConsumableWeaponEffect(getCatalogItemById(masterId)?.effect);
    }
    const draggedInv = characterData?.raw.inventory.find(
      (inv) => inv.id === activeDragIdStr,
    );
    return isConsumableWeaponEffect(draggedInv?.weaponMaster?.effect);
  })();

  const isSortingEquipment = activeIndex >= 0 && overIndex >= 0;
  const isExternalOver =
    isOver && activeIndex === -1 && !isCombat && !isDraggingConsumable;

  const style = {
    transform: isSortingEquipment
      ? CSS.Transform.toString(transform)
      : undefined,
    transition: isSortingEquipment ? transition : undefined,
    zIndex: isDragging ? 1 : undefined,
    opacity: isDragging ? 0.25 : isDraggingConsumable ? 0.35 : 1,
  };

  let isCasting = false;
  let castProgress = 0;
  let castRemainingTicks = 0;
  let isOnCooldown = false;
  let cooldownKey: string | undefined;
  let cooldownProgress = 0;
  let cooldownTransitionDuration = 0.95;
  let remainingCooldown = 0;
  let isAttacking = false;
  let synergyRole: "source" | "target" | null = null;
  let synergyKey: string | null = null;
  let synergySummary: string | null = null;

  if (isCombat && resolvedWeapon && actorId && slotProjection) {
    const targetSynergy =
      slotProjection.lastTargetSynergy?.timestamp === currentTime
        ? slotProjection.lastTargetSynergy
        : null;
    const sourceSynergy =
      slotProjection.lastSourceSynergy?.timestamp === currentTime
        ? slotProjection.lastSourceSynergy
        : null;

    if (targetSynergy) {
      synergyRole = "target";
      synergyKey = `${targetSynergy.id}-${targetSynergy.timestamp}`;
      const parts: string[] = [];
      if (targetSynergy.hasteTicks) parts.push(`-${targetSynergy.hasteTicks}t`);
      if (targetSynergy.damageBonus) {
        parts.push(`+${targetSynergy.damageBonus} ${STAT_LABELS.damage}`);
      }
      if (targetSynergy.critChanceBonus) {
        parts.push(
          `+${Math.round(targetSynergy.critChanceBonus * 100)}% ${STAT_LABELS.crit}`,
        );
      }
      if (targetSynergy.shieldBonus) {
        parts.push(`+${targetSynergy.shieldBonus} ${STAT_LABELS.shield}`);
      }
      if (targetSynergy.modifier) {
        parts.push(formatSlotModifierLabel(targetSynergy.modifier));
      }
      synergySummary = parts.length > 0 ? parts.join(" ") : COMBAT_LABELS.buff;
    } else if (sourceSynergy) {
      synergyRole = "source";
      synergyKey = `${sourceSynergy.id}-${sourceSynergy.timestamp}`;
      if (
        sourceSynergy.staminaRestore &&
        sourceSynergy.targetSlotIndices.length === 0
      ) {
        synergySummary = `+${sourceSynergy.staminaRestore} ${STAT_LABELS.stamina}`;
      }
    }

    const { lastCastStart, lastCastEndTimestamp, lastCooldown } =
      slotProjection;

    if (lastCastStart) {
      if (
        lastCastEndTimestamp === null ||
        lastCastEndTimestamp < lastCastStart.timestamp
      ) {
        const castDuration = lastCastStart.duration;
        const elapsed = currentTime - lastCastStart.timestamp;
        if (elapsed < castDuration) {
          isCasting = true;
          castProgress = elapsed / castDuration;
          castRemainingTicks = Math.max(1, castDuration - elapsed);
        }
      }
    }

    if (lastCooldown) {
      const hasteReduction = slotProjection.hasteReductionSinceLastCooldown;
      const cooldownDuration = lastCooldown.duration;
      remainingCooldown = getRemainingCooldownTicks(
        slotProjection,
        currentTime,
      );
      if (remainingCooldown > 0) {
        isOnCooldown = true;
        cooldownKey = lastCooldown.id;

        const endTick =
          lastCooldown.timestamp + cooldownDuration - hasteReduction;
        let totalCooldownTime = 0;
        let remainingTimeAfterTick = 0;

        for (let tick = lastCooldown.timestamp; tick < endTick; tick++) {
          const stepDuration = getIndexedTickTransitionDuration(
            timelineIndex,
            tick,
            lastCooldown.id,
            tick === lastCooldown.timestamp,
          );
          totalCooldownTime += stepDuration;
          if (tick > currentTime) {
            remainingTimeAfterTick += stepDuration;
          }
          if (tick === currentTime) {
            cooldownTransitionDuration =
              playbackSpeed > 0 ? stepDuration / playbackSpeed : 0;
          }
        }

        cooldownProgress =
          totalCooldownTime > 0
            ? Math.max(0, remainingTimeAfterTick / totalCooldownTime)
            : 0;
      }

      if (currentTime === lastCooldown.timestamp) {
        isAttacking = true;
      }
    }
  }

  const slotState = isExternalOver
    ? "casting"
    : isEmpty
      ? "empty"
      : isAttacking
        ? "attacking"
        : isCasting
          ? "casting"
          : "occupied";

  return (
    <motion.div
      ref={setNodeRef}
      style={style}
      className={`${slotStyles.slot({ state: slotState })} ${isDraggingConsumable ? slotStyles.dimmed : ""}`}
      animate={
        isAttacking
          ? {
              scale: [1, 1.08, 1],
              borderColor: [
                "rgba(255, 255, 255, 0.16)",
                "#fafafa",
                "rgba(255, 255, 255, 0.16)",
              ],
            }
          : synergyRole === "target"
            ? {
                y: [0, -5, 0],
              }
            : {}
      }
      transition={{ duration: 0.25, ease: "easeOut" }}
      onClick={() => {
        if (isEmpty || isClickSuppressed?.()) return;
        onInspectSlot?.({ source: "equipment", item, index });
      }}
      onPointerEnter={() => {
        if (!isCombat && !isEmpty) onPreviewEnter?.();
      }}
      onPointerLeave={() => {
        if (!isCombat) onPreviewLeave?.();
      }}
      onFocus={() => {
        if (!isCombat && !isEmpty) onPreviewFocus?.();
      }}
      onBlur={() => {
        if (!isCombat) onPreviewBlur?.();
      }}
      {...attributes}
      {...listeners}
      aria-label={
        isEmpty ? undefined : formatSlotAriaLabel(item.name, item.quantity)
      }
    >
      {!isCombat && previewRole && (
        <div
          className={styles.previewRing({ role: previewRole })}
          aria-hidden="true"
        />
      )}

      {!isCombat && previewRole && previewBadge && (
        <div className={styles.previewBadgeWrap} aria-hidden="true">
          <span className={styles.previewBadge({ role: previewRole })}>
            {previewBadge}
          </span>
        </div>
      )}

      {!isEmpty && (
        <>
          <ItemSlotContent
            name={item.name}
            itemId={resolvedWeapon?.id ?? item.masterId}
            iconKey={resolvedWeapon?.iconKey}
          />

          {isOnCooldown && (
            <CooldownOverlay
              key={cooldownKey}
              targetProgress={cooldownProgress}
              duration={cooldownTransitionDuration}
              remainingCooldown={remainingCooldown}
              paused={playbackSpeed === 0}
            />
          )}

          {isCasting && (
            <>
              <span className={styles.castBadge}>{castRemainingTicks}t</span>
              <div className={styles.castBar}>
                <motion.div
                  className={styles.castProgress}
                  animate={{ width: `${castProgress * 100}%` }}
                  transition={{ duration: 0.95, ease: "linear" }}
                  style={{ width: `${castProgress * 100}%` }}
                />
              </div>
            </>
          )}

          <AnimatePresence>
            {synergyRole && synergyKey && (
              <motion.div
                key={`ring-${synergyKey}`}
                className={styles.synergyRing({ role: synergyRole })}
                initial={{ opacity: 0.95 }}
                animate={{ opacity: [0.95, 0.45, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.7, ease: "easeOut" }}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {synergySummary && synergyKey && (
              <motion.div
                key={`float-${synergyKey}`}
                className={styles.synergyFloat}
                initial={{ opacity: 0, y: 2 }}
                animate={{ opacity: 1, y: -14 }}
                exit={{ opacity: 0, y: -22 }}
                transition={{ duration: 0.65, ease: "easeOut" }}
              >
                <span className={styles.synergyPill}>{synergySummary}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </motion.div>
  );
};

export default EquipmentSlot;
