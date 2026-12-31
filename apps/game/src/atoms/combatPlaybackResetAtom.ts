import { atom } from "jotai";

import {
  battleLogAtom,
  battleTimelineIndexAtom,
  currentTimeAtom,
  displayEventsAtom,
  flattenedTimelineAtom,
  processedEventsAtom,
} from "@/atoms/globalAtom";
import type { CombatProjectionState } from "@/utils/combatProjection";
import { EMPTY_BATTLE_TIMELINE_INDEX } from "@/utils/emptyBattleTimelineIndex";

const EMPTY_STRING_SET: ReadonlySet<string> = new Set();

export function createEmptyCombatProjectionState(): CombatProjectionState {
  return {
    primaryPlayerId: null,
    playerVitals: null,
    retreatGauge: 0,
    unitOrder: [],
    unitsById: new Map(),
    summonedUnits: [],
    deadUnitIds: EMPTY_STRING_SET,
    recentCombatantIds: [],
    slotsByActorId: new Map(),
    recentLogEntries: [],
    pendingAttack: null,
    nextSequence: 0,
  };
}

export const combatProjectionAtom = atom<CombatProjectionState>(
  createEmptyCombatProjectionState(),
);

export const clearCombatPlaybackStateAtom = atom(null, (_get, set) => {
  set(battleLogAtom, null);
  set(flattenedTimelineAtom, []);
  set(battleTimelineIndexAtom, EMPTY_BATTLE_TIMELINE_INDEX);
  set(currentTimeAtom, 0);
  set(displayEventsAtom, []);
  set(processedEventsAtom, []);
  set(combatProjectionAtom, createEmptyCombatProjectionState());
});
