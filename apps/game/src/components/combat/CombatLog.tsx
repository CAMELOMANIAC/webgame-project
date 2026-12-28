import { useAtom, useAtomValue } from "jotai";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { RiArrowDownSLine } from "react-icons/ri";

import {
  combatRecentLogEntriesAtom,
  combatUnitsByIdAtom,
} from "@/atoms/combatProjectionAtom";
import { battlePlaybackSpeedAtom, currentTimeAtom } from "@/atoms/globalAtom";
import {
  formatCombatLogEntry,
  getNextPlaybackSpeed,
  getPlaybackSpeedAriaLabel,
  getPlaybackSpeedMeta,
} from "@/utils/combatHudUtils";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { COMBAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./CombatLog.css";

const OVERLOAD_START_TICK = 40;

interface CombatLogProps {
  characterId?: string;
}

const CombatLog = ({ characterId: characterIdProp }: CombatLogProps = {}) => {
  const reduceMotion = useReducedMotion();
  const widgetRef = useRef<HTMLDivElement | null>(null);
  const unitsById = useAtomValue(combatUnitsByIdAtom);
  const logEntries = useAtomValue(combatRecentLogEntriesAtom);
  const currentTime = useAtomValue(currentTimeAtom);
  const [playbackSpeed, setPlaybackSpeed] = useAtom(battlePlaybackSpeedAtom);
  const [isLogOpen, setIsLogOpen] = useState(false);
  const { data: characterData } = useGetCharacter();
  const characterId = characterIdProp ?? characterData?.raw.id;
  const selfPlayer = characterId
    ? unitsById.get(characterId)?.combatant
    : undefined;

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

  useEffect(() => {
    if (!isLogOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        widgetRef.current &&
        target instanceof Node &&
        !widgetRef.current.contains(target)
      ) {
        setIsLogOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsLogOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isLogOpen]);

  const isOverload = currentTime >= OVERLOAD_START_TICK;
  const speedMeta = getPlaybackSpeedMeta(playbackSpeed);
  const speedAriaLabel = getPlaybackSpeedAriaLabel(playbackSpeed);

  const handleCycleSpeed = () => {
    setPlaybackSpeed(getNextPlaybackSpeed(playbackSpeed));
  };

  const handleToggleLog = () => {
    setIsLogOpen((prev) => !prev);
  };

  const overlayTransition = {
    duration: reduceMotion ? 0 : 0.16,
    ease: [0.4, 0, 0.2, 1] as const,
  };

  return (
    <div ref={widgetRef} className={styles.combatWidget}>
      <div className={styles.topRow}>
        <span className={styles.panelTitle}>전투 로그</span>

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
        </div>
      </div>

      <button
        type="button"
        className={styles.tickerButton}
        aria-expanded={isLogOpen}
        aria-label={isLogOpen ? "최근 전투 로그 접기" : "최근 전투 로그 펼치기"}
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
          className={styles.tickerChevron({ open: isLogOpen })}
        />
      </button>

      <AnimatePresence initial={false}>
        {isLogOpen && (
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
                onClick={() => setIsLogOpen(false)}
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
