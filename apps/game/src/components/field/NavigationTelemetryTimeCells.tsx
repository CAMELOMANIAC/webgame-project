import { formatRaidTime } from "@webgame/types";
import { useAtomValue } from "jotai";
import { memo, useMemo } from "react";

import { createNavigationElapsedMinutesAtom } from "@/atoms/raidAtom";
import { RollingText } from "@/components/common/RollingValue";
import { EXHAUSTED_MULTIPLIER_LABEL } from "@/utils/uiCopy";

import * as styles from "./FieldNavTargetSection.css";

interface NavigationTelemetryTimeCellsProps {
  currentTime: number;
  travelMinutes: number;
  baseTravelMinutes: number;
  isMoving: boolean;
  isExhausted: boolean;
}

export const NavigationTelemetryTimeCells = memo(
  function NavigationTelemetryTimeCells({
    currentTime,
    travelMinutes,
    baseTravelMinutes,
    isMoving,
    isExhausted,
  }: NavigationTelemetryTimeCellsProps) {
    const elapsedMinutesAtom = useMemo(
      () => createNavigationElapsedMinutesAtom(travelMinutes),
      [travelMinutes],
    );
    const elapsedMinutes = useAtomValue(elapsedMinutesAtom);
    const displayCurrentTime = currentTime + elapsedMinutes;
    const displayRemainingMinutes = Math.max(0, travelMinutes - elapsedMinutes);

    return (
      <>
        <div className={styles.telemetryCell}>
          <span className={styles.cellLabel}>경과 시간</span>
          <RollingText
            className={styles.cellValue}
            value={formatRaidTime(displayCurrentTime)}
            direction={isMoving ? "up" : undefined}
          />
        </div>
        <div className={styles.telemetryCell}>
          <span className={styles.cellLabel}>예상 소모</span>
          <span className={styles.cellValueRow}>
            <RollingText
              className={styles.cellValue}
              value={
                travelMinutes > 0
                  ? `+${formatRaidTime(
                      isExhausted && !isMoving
                        ? baseTravelMinutes
                        : displayRemainingMinutes,
                    )}`
                  : "—"
              }
              direction={isMoving && travelMinutes > 0 ? "down" : undefined}
            />
            {isExhausted && !isMoving && travelMinutes > 0 && (
              <span className={styles.exhaustedMultiplier}>
                {EXHAUSTED_MULTIPLIER_LABEL}
              </span>
            )}
          </span>
        </div>
      </>
    );
  },
);
