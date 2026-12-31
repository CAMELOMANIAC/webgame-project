import { useAtomValue, useSetAtom } from "jotai";
import { motion } from "motion/react";
import { memo, useMemo } from "react";

import { resolveSurvivorPortrait } from "@/assets/survivorPortraits";
import { playerCombatVitalsAtom } from "@/atoms/combatProjectionAtom";
import { focusPlayerTriggerAtom, isCombatAtom } from "@/atoms/raidAtom";
import { RollingNumber } from "@/components/common/RollingValue";
import { SurvivorPortraitFallback } from "@/components/common/SurvivorPortraitFallback";
import { portraitImage } from "@/styles/controls.css";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { formatFoodBuffLabel, STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./FieldCharacterInfo.css";

const SEGMENT_COUNT = 10;

const FieldCharacterInfo = memo(() => {
  const playerCombatVitals = useAtomValue(playerCombatVitalsAtom);
  const isCombat = useAtomValue(isCombatAtom);
  const setFocusPlayerTrigger = useSetAtom(focusPlayerTriggerAtom);
  const { data: characterData } = useGetCharacter();

  const stats = useMemo(() => {
    if (playerCombatVitals) {
      return {
        hp: playerCombatVitals.hp,
        shield: playerCombatVitals.shield,
        stamina: playerCombatVitals.stamina,
        maxHp: playerCombatVitals.maxHp,
        maxStamina: playerCombatVitals.maxStamina,
        name: playerCombatVitals.name,
      };
    }

    if (characterData) {
      return {
        hp: characterData.raw.hp,
        shield: 0,
        stamina: characterData.raw.stamina,
        maxHp: characterData.raw.maxHp,
        maxStamina: characterData.raw.maxStamina,
        name: characterData.raw.displayName,
      };
    }

    return null;
  }, [playerCombatVitals, characterData]);

  if (!stats) return null;

  const hpRatio = stats.maxHp > 0 ? Math.max(0, stats.hp / stats.maxHp) : 0;
  const staminaRatio =
    stats.maxStamina > 0 ? Math.max(0, stats.stamina / stats.maxStamina) : 0;
  const filledHpSegments = Math.ceil(hpRatio * SEGMENT_COUNT);
  const filledStaminaSegments = Math.ceil(staminaRatio * SEGMENT_COUNT);
  const hpTone = hpRatio <= 0.3 ? "negative" : "positive";

  const activeBuff = characterData?.raw.activeFoodBuff;
  const buffLabel = formatFoodBuffLabel(activeBuff);
  const isBuffActive = (characterData?.raw.fatigue ?? 0) > 0;
  const portrait = resolveSurvivorPortrait(
    characterData?.raw ?? { displayName: stats.name },
  );

  return (
    <button
      type="button"
      className={styles.container({ combat: isCombat })}
      onClick={() => setFocusPlayerTrigger((n) => n + 1)}
    >
      <div className={styles.headerRow({ combat: isCombat })}>
        {!isCombat && (
          <motion.div
            layoutId="survivor-combat-billboard"
            className={styles.portraitWrap}
            aria-hidden="true"
          >
            {portrait.kind === "image" ? (
              <img
                src={portrait.src}
                alt=""
                className={portraitImage({ dead: stats.hp <= 0 })}
              />
            ) : (
              <SurvivorPortraitFallback
                monogram={portrait.monogram}
                code={portrait.code}
                variantKey={portrait.variantKey}
                tone="dark"
                dead={stats.hp <= 0}
              />
            )}
          </motion.div>
        )}
        {buffLabel && (
          <span className={styles.buffPill({ active: isBuffActive })}>
            {buffLabel}
          </span>
        )}
        <p className={styles.name}>{stats.name}</p>
      </div>

      <div className={styles.gaugeSection}>
        <div className={styles.labelRow}>
          <p className={styles.metricLabel}>{STAT_LABELS.hp}</p>
          <div className={styles.metricValueGroup}>
            {stats.shield > 0 && (
              <p className={styles.shieldValue}>
                {STAT_LABELS.shield} +{stats.shield}
              </p>
            )}
            <p className={styles.metricValue({ critical: hpRatio <= 0.3 })}>
              <RollingNumber value={stats.hp} />/{stats.maxHp}
            </p>
          </div>
        </div>
        <div className={styles.segmentTrack}>
          {Array.from({ length: SEGMENT_COUNT }).map((_, idx) => (
            <span
              key={`hp-${idx}`}
              className={styles.segmentCell({
                state: idx < filledHpSegments ? hpTone : "empty",
              })}
            />
          ))}
        </div>
      </div>

      <div className={styles.gaugeSection}>
        <div className={styles.labelRow}>
          <p className={styles.metricLabel}>{STAT_LABELS.stamina}</p>
          <p className={styles.metricValue({ critical: false })}>
            <RollingNumber value={stats.stamina} />/{stats.maxStamina}
          </p>
        </div>
        <div className={styles.segmentTrack}>
          {Array.from({ length: SEGMENT_COUNT }).map((_, idx) => (
            <span
              key={`stm-${idx}`}
              className={styles.segmentCell({
                state: idx < filledStaminaSegments ? "neutral" : "empty",
              })}
            />
          ))}
        </div>
      </div>
    </button>
  );
});

FieldCharacterInfo.displayName = "FieldCharacterInfo";

export default FieldCharacterInfo;
