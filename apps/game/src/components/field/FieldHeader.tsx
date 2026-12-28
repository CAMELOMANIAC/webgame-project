import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import CombatLog from "@/components/combat/CombatLog";
import FieldNavTargetSection from "@/components/field/FieldNavTargetSection";
import { inheritMotionDiv } from "@/styles/theme.css";
import { useBattleOccluder } from "@/utils/hooks/useBattleOccluder";

import * as styles from "./FieldHeader.css";

interface FieldHeaderProps {
  isCombat: boolean;
}

export function FieldHeader({ isCombat }: FieldHeaderProps) {
  const reduceMotion = useReducedMotion();
  const combatInfoRef = useBattleOccluder("top");
  const exit = { y: reduceMotion ? 0 : 12, opacity: 0 };
  const transition = {
    type: "spring" as const,
    duration: reduceMotion ? 0 : 0.45,
    bounce: 0,
  };
  return (
    <AnimatePresence initial={false}>
      {isCombat ? (
        <motion.div
          ref={combatInfoRef}
          className={inheritMotionDiv}
          initial={{
            x: reduceMotion ? 0 : "100%",
            opacity: 0,
            overflow: "hidden",
          }}
          animate={{
            x: 0,
            y: 0,
            opacity: 1,
            transitionEnd: { overflow: "visible" },
          }}
          exit={{ ...exit, overflow: "hidden" }}
          transition={transition}
          style={{ position: "absolute" }}
          key="combatInfo"
        >
          <div className={styles.topLayout({ combat: true })}>
            <CombatLog />
          </div>
        </motion.div>
      ) : (
        <motion.div
          className={inheritMotionDiv}
          initial={{ x: reduceMotion ? 0 : "-100%", opacity: 0 }}
          animate={{ x: 0, y: 0, opacity: 1 }}
          exit={exit}
          transition={transition}
          style={{ overflow: "hidden", position: "absolute" }}
          key="fieldNavTargetSection"
        >
          <div className={styles.topLayout({ combat: false })}>
            <FieldNavTargetSection />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
