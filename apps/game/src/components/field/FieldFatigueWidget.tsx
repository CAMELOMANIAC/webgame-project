import { useAtomValue } from "jotai";
import { memo } from "react";

import { optimisticSpentFatigueAtom } from "@/atoms/navigationFatigueAtom";
import { RollingNumber } from "@/components/common/RollingValue";
import { resolveFatigueStatus } from "@/utils/fieldStatus";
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
  const fatigueStatus = resolveFatigueStatus(fatigue, maxFatigue);

  return (
    <div
      className={styles.compactWidget({ hidden: discardMode })}
      aria-hidden={discardMode}
    >
      <div className={styles.cellHeader}>
        <p className={styles.widgetLabel}>{STAT_LABELS.fatigue}</p>
        {fatigueStatus.badge && fatigueStatus.tone !== "default" && (
          <span className={styles.statusBadge({ tone: fatigueStatus.tone })}>
            {fatigueStatus.badge}
          </span>
        )}
      </div>
      <p
        className={styles.capacityText({
          tone: fatigueStatus.tone,
        })}
      >
        <RollingNumber value={fatigue} /> / {maxFatigue ?? "—"}
      </p>
    </div>
  );
});
