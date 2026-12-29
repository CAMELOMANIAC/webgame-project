import { useAtomValue, useSetAtom } from "jotai";
import { useMemo } from "react";

import { combatPlaybackRateAtom } from "@/atoms/battleLayoutAtom";
import {
  combatRecentLogEntriesAtom,
  combatUnitsByIdAtom,
} from "@/atoms/combatProjectionAtom";
import { battlePlaybackSpeedAtom, currentTimeAtom } from "@/atoms/globalAtom";
import {
  formatCombatLogEntry,
  PLAYBACK_SPEED_OPTIONS,
} from "@/utils/combatHudUtils";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { COMBAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./CombatLog.css";

const OVERLOAD_START_TICK = 40;

interface CombatLogProps {
  characterId?: string;
}

const CombatLog = ({ characterId: characterIdProp }: CombatLogProps = {}) => {
  const unitsById = useAtomValue(combatUnitsByIdAtom);
  const logEntries = useAtomValue(combatRecentLogEntriesAtom);
  const currentTime = useAtomValue(currentTimeAtom);
  const playbackRate = useAtomValue(combatPlaybackRateAtom);
  const setPlaybackSpeed = useSetAtom(battlePlaybackSpeedAtom);
  const { data: characterData } = useGetCharacter();
  const characterId = characterIdProp ?? characterData?.raw.id;
  const selfTeamId = characterId
    ? unitsById.get(characterId)?.combatant.teamId
    : undefined;

  const formattedEntries = useMemo(
    () =>
      [...logEntries]
        .reverse()
        .map((entry) =>
          formatCombatLogEntry(entry, unitsById, characterId, selfTeamId),
        ),
    [logEntries, unitsById, characterId, selfTeamId],
  );

  const isOverload = currentTime >= OVERLOAD_START_TICK;
  const tickLabel = `T${String(currentTime).padStart(2, "0")}`;

  return (
    <div className={styles.combatWidget}>
      <div className={styles.topRow}>
        <span className={styles.panelTitle}>전투 로그</span>

        <div className={styles.controlsGroup}>
          <div
            className={styles.speedGroup}
            role="group"
            aria-label="전투 재생 속도"
          >
            {PLAYBACK_SPEED_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={styles.speedButton({
                  active: playbackRate === option.value,
                })}
                aria-label={option.ariaLabel}
                aria-pressed={playbackRate === option.value}
                onClick={() => setPlaybackSpeed(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <span className={styles.tickBadge({ overload: isOverload })}>
            {isOverload
              ? `${COMBAT_LABELS.overload} · ${tickLabel}`
              : tickLabel}
          </span>
        </div>
      </div>

      {formattedEntries.length > 0 ? (
        <ul className={styles.logList} aria-label="최근 전투 로그" tabIndex={0}>
          {formattedEntries.map((item) => (
            <li key={item.key} className={styles.logCard({ role: item.role })}>
              <div className={styles.logCardRow}>
                {item.isGene && (
                  <span className={styles.geneSourceBadge}>유전자</span>
                )}
                <span className={styles.logTitle}>{item.title}</span>
              </div>
              <div className={styles.logCardRow}>
                <span className={styles.logAmount({ tone: item.amountTone })}>
                  {item.amountText}
                </span>
                <span className={styles.logActor}>
                  {item.role === "enemy" ? "적" : item.actorName}
                </span>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.emptyLogMessage}>교전을 시작했습니다</p>
      )}
    </div>
  );
};

export default CombatLog;
