import type { BattleEvent, BattleLog } from "@webgame/types";
import { atom } from "jotai";
import { selectAtom } from "jotai/utils";

import {
  clearCombatPlaybackStateAtom,
  combatProjectionAtom,
} from "@/atoms/combatPlaybackResetAtom";
import { processedEventsAtom } from "@/atoms/globalAtom";
import {
  applyBattleEventToProjection,
  createInitialCombatProjection,
} from "@/utils/combatProjection";

export { clearCombatPlaybackStateAtom, combatProjectionAtom };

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

export const combatUnitsByIdAtom = selectAtom(
  combatProjectionAtom,
  (state) => state.unitsById,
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
