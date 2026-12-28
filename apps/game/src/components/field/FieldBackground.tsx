import type { UseMutationResult } from "@tanstack/react-query";
import type { BattleLog } from "@webgame/types";

import MapGraphCanvas from "@/components/field/MapGraphCanvas";
import type { NavigateRaidResponse } from "@/utils/hooks/useNavigateRaid";

import * as styles from "./FieldBackground.css";

interface FieldBackgroundProps {
  isCombat: boolean;
  navigateRaid: UseMutationResult<
    NavigateRaidResponse,
    Error,
    { characterId: string; path: number[] }
  >;
  triggerCombat: (log: BattleLog) => void;
}

export function FieldBackground({
  isCombat,
  navigateRaid,
  triggerCombat,
}: FieldBackgroundProps) {
  return (
    <div className={styles.container}>
      <div className={styles.mapLayer}>
        <MapGraphCanvas
          isCombat={isCombat}
          navigateRaid={navigateRaid}
          triggerCombat={triggerCombat}
        />
      </div>
    </div>
  );
}
