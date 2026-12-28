import type { BattleLog } from "@webgame/types";
import { useAtom, useSetAtom } from "jotai";
import { useCallback } from "react";

import { buildBattleTimelineIndex } from "@/utils/battleTimelineIndex";

import {
  battleLogAtom,
  battleTimelineIndexAtom,
  flattenedTimelineAtom,
} from "../../atoms/globalAtom";

export function useBattleData() {
  const [battleLog, setBattleLog] = useAtom(battleLogAtom);
  const setFlattenedTimeline = useSetAtom(flattenedTimelineAtom);
  const setTimelineIndex = useSetAtom(battleTimelineIndexAtom);

  const setBattleLogData = useCallback(
    (log: BattleLog | null) => {
      setBattleLog(log);
      const { flattenedTimeline, timelineIndex } =
        buildBattleTimelineIndex(log);
      setFlattenedTimeline(flattenedTimeline);
      setTimelineIndex(timelineIndex);
    },
    [setBattleLog, setFlattenedTimeline, setTimelineIndex],
  );

  return { battleLog, setBattleLog: setBattleLogData };
}
