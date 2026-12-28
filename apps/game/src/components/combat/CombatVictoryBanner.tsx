import { motion, useReducedMotion } from "motion/react";

import * as styles from "./CombatVictoryBanner.css";

interface CombatVictoryBannerProps {
  onSkip: () => void;
}

export function CombatVictoryBanner({ onSkip }: CombatVictoryBannerProps) {
  const reduceMotion = useReducedMotion();

  return (
    <button
      type="button"
      className={styles.overlayButton}
      aria-label="전투 승리 — 탭하여 즉시 복귀"
      onClick={onSkip}
    >
      <motion.div
        className={styles.bannerCard}
        initial={
          reduceMotion
            ? { opacity: 1, y: 0, scale: 1 }
            : { opacity: 0, y: 8, scale: 0.96 }
        }
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{
          duration: reduceMotion ? 0 : 0.2,
          ease: [0.4, 0, 0.2, 1],
        }}
      >
        <span className={styles.codeLabel}>VICTORY</span>
        <span className={styles.title}>전투 승리</span>
        <span className={styles.hint}>탭하여 즉시 복귀</span>
      </motion.div>
    </button>
  );
}
