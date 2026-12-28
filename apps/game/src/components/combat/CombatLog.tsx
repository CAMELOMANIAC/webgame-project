import {
  type BattleEvent,
  getCatalogItemById,
  getCatalogItemByName,
  STATUS_LABELS,
} from "@webgame/types";
import { useAtom, useAtomValue } from "jotai";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { RiArrowDownSLine } from "react-icons/ri";

import { selectedCombatantIdAtom } from "@/atoms/battleLayoutAtom";
import {
  combatRecentCombatantIdsAtom,
  combatRecentLogEntriesAtom,
  combatUnitOrderAtom,
  combatUnitsByIdAtom,
} from "@/atoms/combatProjectionAtom";
import {
  battlePlaybackSpeedAtom,
  currentTimeAtom,
  displayEventsAtom,
} from "@/atoms/globalAtom";
import {
  formatCombatLogEntry,
  getNextPlaybackSpeed,
  getPlaybackSpeedAriaLabel,
  getPlaybackSpeedMeta,
} from "@/utils/combatHudUtils";
import { resolveAutoFocusedUnitId } from "@/utils/combatProjection";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";
import { COMBAT_LABELS, STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./CombatLog.css";

const OVERLOAD_START_TICK = 40;

type OpenOverlayPanel = "loadout" | "log" | null;

interface CombatLogProps {
  characterId?: string;
}

const CombatLog = ({ characterId: characterIdProp }: CombatLogProps = {}) => {
  const reduceMotion = useReducedMotion();
  const widgetRef = useRef<HTMLDivElement | null>(null);
  const unitOrder = useAtomValue(combatUnitOrderAtom);
  const unitsById = useAtomValue(combatUnitsByIdAtom);
  const logEntries = useAtomValue(combatRecentLogEntriesAtom);
  const recentCombatantIds = useAtomValue(combatRecentCombatantIdsAtom);
  const displayEvents = useAtomValue(displayEventsAtom);
  const currentTime = useAtomValue(currentTimeAtom);
  const [playbackSpeed, setPlaybackSpeed] = useAtom(battlePlaybackSpeedAtom);
  const selectedCombatantId = useAtomValue(selectedCombatantIdAtom);
  const [openPanel, setOpenPanel] = useState<OpenOverlayPanel>(null);
  const { onInspectSlot } = useSlotInteraction();
  const { data: characterData } = useGetCharacter();
  const characterId = characterIdProp ?? characterData?.raw.id;
  const selfPlayer = characterId
    ? unitsById.get(characterId)?.combatant
    : undefined;

  const autoFocusedUnitId = useMemo(
    () =>
      resolveAutoFocusedUnitId(
        { unitOrder, unitsById, recentCombatantIds },
        characterId,
        { fallbackToDead: true },
      ),
    [unitOrder, unitsById, recentCombatantIds, characterId],
  );

  const activeUnit = useMemo(() => {
    const pinnedUnit =
      selectedCombatantId && selectedCombatantId !== characterId
        ? unitsById.get(selectedCombatantId)
        : undefined;
    const targetUnit =
      pinnedUnit && !pinnedUnit.isDead
        ? pinnedUnit
        : autoFocusedUnitId
          ? unitsById.get(autoFocusedUnitId)
          : undefined;

    if (!targetUnit) return null;

    const activeAttackSlot = displayEvents.find(
      (e): e is BattleEvent & { type: "ATTACK" } =>
        e.type === "ATTACK" && e.actorId === targetUnit.id,
    )?.weaponIndex;

    const isAlly = Boolean(
      selfPlayer && targetUnit.teamId === selfPlayer.teamId,
    );

    return {
      id: targetUnit.id,
      name: targetUnit.name,
      hp: targetUnit.hp,
      maxHp: targetUnit.maxHp,
      shield: targetUnit.shield,
      activeStatuses: targetUnit.activeStatuses,
      isDead: targetUnit.isDead,
      isAlly,
      equippedWeapons: targetUnit.equippedWeapons,
      activeAttackSlot,
      castingSlots: targetUnit.castingSlots,
    };
  }, [
    selectedCombatantId,
    characterId,
    unitsById,
    autoFocusedUnitId,
    displayEvents,
    selfPlayer,
  ]);

  const formattedEntries = useMemo(
    () =>
      [...logEntries]
        .reverse()
        .map((entry) =>
          formatCombatLogEntry(
            entry,
            unitsById,
            characterId,
            selfPlayer?.teamId,
          ),
        ),
    [logEntries, unitsById, characterId, selfPlayer?.teamId],
  );

  const latestEntry = formattedEntries[0] ?? null;
  const weaponCount = activeUnit?.equippedWeapons.length ?? 0;
  const effectiveOpenPanel: OpenOverlayPanel =
    openPanel === "loadout" && weaponCount === 0 ? null : openPanel;

  useEffect(() => {
    if (!effectiveOpenPanel) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        widgetRef.current &&
        target instanceof Node &&
        !widgetRef.current.contains(target)
      ) {
        setOpenPanel(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenPanel(null);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [effectiveOpenPanel]);

  const isOverload = currentTime >= OVERLOAD_START_TICK;
  const speedMeta = getPlaybackSpeedMeta(playbackSpeed);
  const speedAriaLabel = getPlaybackSpeedAriaLabel(playbackSpeed);

  const handleCycleSpeed = () => {
    setPlaybackSpeed(getNextPlaybackSpeed(playbackSpeed));
  };

  const handleToggleLoadout = () => {
    setOpenPanel((prev) => (prev === "loadout" ? null : "loadout"));
  };

  const handleToggleLog = () => {
    setOpenPanel((prev) => (prev === "log" ? null : "log"));
  };

  const overlayTransition = {
    duration: reduceMotion ? 0 : 0.16,
    ease: [0.4, 0, 0.2, 1] as const,
  };

  return (
    <div ref={widgetRef} className={styles.combatWidget}>
      <div className={styles.topRow}>
        <div className={styles.enemyColumn}>
          {activeUnit ? (
            <>
              <div className={styles.enemyNameRow}>
                <span className={styles.enemyName}>{activeUnit.name}</span>
                {activeUnit.activeStatuses.length > 0 && (
                  <div className={styles.statusList}>
                    {activeUnit.activeStatuses.map(([statusId, count]) => (
                      <span key={statusId} className={styles.enemyStatusChip}>
                        {STATUS_LABELS[statusId]} {count}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className={styles.enemyVitalsRow}>
                {activeUnit.shield > 0 && (
                  <span className={styles.enemyShieldText}>
                    {STAT_LABELS.shield} +{activeUnit.shield}
                  </span>
                )}
                <span
                  className={styles.enemyHpText({
                    tone: activeUnit.isAlly ? "ally" : "enemy",
                  })}
                >
                  {STAT_LABELS.hp} {activeUnit.hp}/{activeUnit.maxHp}
                </span>
              </div>
            </>
          ) : (
            <span className={styles.enemyFallback}>교전 대기</span>
          )}
        </div>

        <div className={styles.controlsGroup}>
          <button
            type="button"
            className={styles.speedButton({ active: speedMeta.active })}
            aria-label={speedAriaLabel}
            onClick={handleCycleSpeed}
          >
            {speedMeta.label}
          </button>
          <span className={styles.tickBadge({ overload: isOverload })}>
            {isOverload
              ? `${COMBAT_LABELS.overload} · T${String(currentTime).padStart(2, "0")}`
              : `T${String(currentTime).padStart(2, "0")}`}
          </span>
          {activeUnit && weaponCount > 0 && (
            <button
              type="button"
              className={styles.loadoutToggleButton({
                open: effectiveOpenPanel === "loadout",
              })}
              aria-expanded={effectiveOpenPanel === "loadout"}
              aria-label={`${activeUnit.name} 무장 ${weaponCount}개 ${effectiveOpenPanel === "loadout" ? "닫기" : "열기"}`}
              onClick={handleToggleLoadout}
            >
              무장 {weaponCount}
            </button>
          )}
        </div>
      </div>

      <button
        type="button"
        className={styles.tickerButton}
        aria-expanded={effectiveOpenPanel === "log"}
        aria-label={
          effectiveOpenPanel === "log"
            ? "최근 전투 로그 접기"
            : "최근 전투 로그 펼치기"
        }
        onClick={handleToggleLog}
      >
        <div className={styles.tickerSummary}>
          {latestEntry ? (
            <>
              {latestEntry.isGene && (
                <span className={styles.geneSourceBadge}>유전자</span>
              )}
              <span className={styles.tickerTitle}>{latestEntry.title}</span>
              {latestEntry.amountText && (
                <span
                  className={styles.actionLogAmount({
                    tone: latestEntry.amountTone,
                  })}
                >
                  {latestEntry.amountText}
                </span>
              )}
              <span className={styles.tickerSeparator} aria-hidden="true">
                ·
              </span>
              <span className={styles.tickerActor}>
                {latestEntry.actorName}
              </span>
            </>
          ) : (
            <span className={styles.tickerEmpty}>전투 로그 대기 중</span>
          )}
        </div>
        <RiArrowDownSLine
          size={16}
          aria-hidden="true"
          className={styles.tickerChevron({
            open: effectiveOpenPanel === "log",
          })}
        />
      </button>

      <AnimatePresence initial={false}>
        {effectiveOpenPanel === "loadout" && activeUnit && (
          <motion.div
            key="loadout-popover"
            role="region"
            aria-label={`${activeUnit.name} 장착 무장`}
            className={styles.overlaySheet}
            initial={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
            transition={overlayTransition}
          >
            <div className={styles.overlayHeader}>
              <span className={styles.overlayTitle}>
                {activeUnit.name} 무장 ({weaponCount})
              </span>
              <button
                type="button"
                className={styles.overlayCloseButton}
                onClick={() => setOpenPanel(null)}
              >
                닫기
              </button>
            </div>
            <div className={styles.enemyLoadoutGrid}>
              {activeUnit.equippedWeapons.map(({ slotIndex, weapon }) => {
                const state =
                  activeUnit.activeAttackSlot === slotIndex
                    ? "attacking"
                    : activeUnit.castingSlots.has(slotIndex)
                      ? "casting"
                      : "idle";
                const catalogItem =
                  getCatalogItemById(weapon.id) ??
                  getCatalogItemByName(weapon.name);
                return (
                  <button
                    key={`${activeUnit.id}-slot-${slotIndex}`}
                    type="button"
                    className={styles.enemyWeaponChip({ state })}
                    onClick={() =>
                      onInspectSlot?.({
                        source: "combatant",
                        index: slotIndex,
                        ownerName: activeUnit.name,
                        weaponData: weapon,
                        item: {
                          id: `${activeUnit.id}-slot-${slotIndex}`,
                          masterId: catalogItem?.id ?? weapon.id,
                          name: weapon.name,
                          iconKey: catalogItem?.iconKey,
                          weight: weapon.weight ?? catalogItem?.weight ?? 0,
                          value: catalogItem?.value ?? 0,
                        },
                      })
                    }
                  >
                    <span>{weapon.name}</span>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}

        {effectiveOpenPanel === "log" && (
          <motion.div
            key="log-sheet"
            role="region"
            aria-label="최근 전투 로그"
            className={styles.overlaySheet}
            initial={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
            transition={overlayTransition}
          >
            <div className={styles.overlayHeader}>
              <span className={styles.overlayTitle}>
                최근 전투 로그 ({formattedEntries.length})
              </span>
              <button
                type="button"
                className={styles.overlayCloseButton}
                onClick={() => setOpenPanel(null)}
              >
                닫기
              </button>
            </div>
            {formattedEntries.length > 0 ? (
              <ul className={styles.actionLogSheetList}>
                {formattedEntries.map((item) => (
                  <li
                    key={item.key}
                    className={styles.actionLogRow({ role: item.role })}
                  >
                    <div className={styles.actionLogRowLeft}>
                      {item.isGene && (
                        <span className={styles.geneSourceBadge}>유전자</span>
                      )}
                      <span className={styles.actionLogTitle}>
                        {item.title}
                      </span>
                    </div>
                    <div className={styles.actionLogRowRight}>
                      {item.amountText && (
                        <span
                          className={styles.actionLogAmount({
                            tone: item.amountTone,
                          })}
                        >
                          {item.amountText}
                        </span>
                      )}
                      <span className={styles.actionLogActor}>
                        {item.actorName}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.emptyLogMessage}>기록된 전투 이벤트 없음</p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default CombatLog;
