import type { BattleEvent, BattleLog } from "@webgame/types";
import { atom } from "jotai";

import {
  type BattleTimelineIndex,
  EMPTY_BATTLE_TIMELINE_INDEX,
} from "@/utils/emptyBattleTimelineIndex";

export type BattlePlaybackSpeed = 0 | 0.5 | 1 | 2;

export const battleLogAtom = atom<BattleLog | null>(null);
export const flattenedTimelineAtom = atom<BattleEvent[]>([]);
export const battleTimelineIndexAtom = atom<BattleTimelineIndex>(
  EMPTY_BATTLE_TIMELINE_INDEX,
);
export const processedEventsAtom = atom<BattleEvent[]>([]);
export const currentTimeAtom = atom<number>(0);
export const battlePlaybackSpeedAtom = atom<BattlePlaybackSpeed>(1);
export const displayEventsAtom = atom<BattleEvent[]>([]);
export const combatSessionIdAtom = atom<number>(0);
