import { useAtomValue } from "jotai";
import { memo } from "react";

import { optimisticSpentFatigueAtom } from "@/atoms/raidAtom";
import { RollingNumber } from "@/components/common/RollingValue";
import { STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./FieldStatusSection.css";

interface FieldFatigueWidgetProps {
  baseFatigue: number | undefined;
  maxFatigue: number | undefined;
  discardMode: boolean;
}

export const FieldFatigueWidget = memo(function FieldFatigueWidget({
  baseFatigue,
  maxFatigue,
  discardMode,
}: FieldFatigueWidgetProps) {
  const optimisticSpentFatigue = useAtomValue(optimisticSpentFatigueAtom);
  const fatigue =
    baseFatigue !== undefined
      ? Math.max(0, baseFatigue - optimisticSpentFatigue)
      : undefined;
  const isExhausted = fatigue !== undefined && fatigue <= 0;

  return (
    <div
      className={styles.compactWidget({ hidden: discardMode })}
      aria-hidden={discardMode}
    >
      <div className={styles.cellHeader}>
        <p className={styles.widgetLabel}>{STAT_LABELS.fatigue}</p>
      </div>
      <p
        className={styles.capacityText({
          tone: isExhausted ? "negative" : "default",
        })}
      >
        <RollingNumber value={fatigue} /> / {maxFatigue ?? "—"}
      </p>
    </div>
  );
});
