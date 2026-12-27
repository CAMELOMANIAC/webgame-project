import type { BattleEvent, BattleLog } from "@webgame/types";
import { atom } from "jotai";
import { selectAtom } from "jotai/utils";

import {
  battleLogAtom,
  battleTimelineIndexAtom,
  currentTimeAtom,
  displayEventsAtom,
  flattenedTimelineAtom,
  processedEventsAtom,
} from "@/atoms/globalAtom";
import { EMPTY_BATTLE_TIMELINE_INDEX } from "@/utils/battleTimelineIndex";
import {
  applyBattleEventToProjection,
  type CombatProjectionState,
  createInitialCombatProjection,
} from "@/utils/combatProjection";

export const combatProjectionAtom = atom<CombatProjectionState>(
  createInitialCombatProjection(null),
);

export const retreatGaugeAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.retreatGauge,
);

export const playerCombatVitalsAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.playerVitals,
);

export const combatRecentLogEntriesAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.recentLogEntries,
);

export const combatUnitOrderAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.unitOrder,
);

export const combatUnitsByIdAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.unitsById,
);

export const combatDeadUnitIdsAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.deadUnitIds,
);

export const combatSummonedUnitsAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.summonedUnits,
);

export const combatRecentCombatantIdsAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.recentCombatantIds,
);

export const resetCombatProjectionAtom = atom(
  null,
  (_get, set, log: BattleLog | null) => {
    set(combatProjectionAtom, createInitialCombatProjection(log));
  },
);

export const appendCombatEventAtom = atom(
  null,
  (_get, set, event: BattleEvent) => {
    set(processedEventsAtom, (prev) => [...prev, event]);
    set(combatProjectionAtom, (prev) =>
      applyBattleEventToProjection(prev, event),
    );
  },
);

export const clearCombatPlaybackStateAtom = atom(null, (_get, set) => {
  set(battleLogAtom, null);
  set(flattenedTimelineAtom, []);
  set(battleTimelineIndexAtom, EMPTY_BATTLE_TIMELINE_INDEX);
  set(currentTimeAtom, 0);
  set(displayEventsAtom, []);
  set(processedEventsAtom, []);
  set(combatProjectionAtom, createInitialCombatProjection(null));
});
