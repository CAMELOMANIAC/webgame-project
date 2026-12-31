import type { BattleEvent } from "@webgame/types";

export interface BattleTimelineIndex {
  eventsByTick: ReadonlyMap<number, readonly BattleEvent[]>;
  maxTimestamp: number;
  fullTickTransitionDurationByTick: ReadonlyMap<number, number>;
  firstTickEventDelayByTick: ReadonlyMap<number, number>;
  firstCooldownTickDurationByEventKey: ReadonlyMap<string, number>;
}

export const EMPTY_BATTLE_TIMELINE_INDEX: BattleTimelineIndex = {
  eventsByTick: new Map(),
  maxTimestamp: 0,
  fullTickTransitionDurationByTick: new Map(),
  firstTickEventDelayByTick: new Map(),
  firstCooldownTickDurationByEventKey: new Map(),
};
