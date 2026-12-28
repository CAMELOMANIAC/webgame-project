import type { BattleEvent, BattleLog } from "@webgame/types";

export interface BattleTimelineIndex {
  eventsByTick: ReadonlyMap<number, readonly BattleEvent[]>;
  maxTimestamp: number;
  fullTickTransitionDurationByTick: ReadonlyMap<number, number>;
  firstTickEventDelayByTick: ReadonlyMap<number, number>;
  firstCooldownTickDurationByEventKey: ReadonlyMap<string, number>;
}

export const EMPTY_BATTLE_EVENTS: readonly BattleEvent[] = [];

export const EMPTY_BATTLE_TIMELINE_INDEX: BattleTimelineIndex = {
  eventsByTick: new Map(),
  maxTimestamp: 0,
  fullTickTransitionDurationByTick: new Map(),
  firstTickEventDelayByTick: new Map(),
  firstCooldownTickDurationByEventKey: new Map(),
};

function makeTickEventKey(tick: number, eventId: string): string {
  return `${tick}:${eventId}`;
}

export function buildBattleTimelineIndex(log: BattleLog | null): {
  flattenedTimeline: BattleEvent[];
  timelineIndex: BattleTimelineIndex;
} {
  if (!log || log.timeline.length === 0) {
    return {
      flattenedTimeline: [],
      timelineIndex: EMPTY_BATTLE_TIMELINE_INDEX,
    };
  }

  const flattenedTimeline: BattleEvent[] = [];
  const eventsByTick = new Map<number, BattleEvent[]>();
  let maxTimestamp = 0;

  for (const entry of log.timeline) {
    const tick = entry.timestamp;
    if (tick > maxTimestamp) {
      maxTimestamp = tick;
    }

    let tickList = eventsByTick.get(tick);
    if (!tickList) {
      tickList = [];
      eventsByTick.set(tick, tickList);
    }

    for (const rawEvent of entry.events) {
      const event: BattleEvent = { ...rawEvent, timestamp: tick };
      flattenedTimeline.push(event);
      tickList.push(event);
    }
  }

  const fullTickTransitionDurationByTick = new Map<number, number>();
  const firstTickEventDelayByTick = new Map<number, number>();
  const firstCooldownTickDurationByEventKey = new Map<string, number>();

  for (const [tick, tickEvents] of eventsByTick) {
    const count = tickEvents.length;
    if (count === 0) {
      fullTickTransitionDurationByTick.set(tick, 1);
      firstTickEventDelayByTick.set(tick, 0);
      continue;
    }

    const suffixDelay = new Array<number>(count);
    let runningDelay = 0;
    for (let i = count - 1; i >= 0; i--) {
      const current = tickEvents[i];
      const next = tickEvents[i + 1];
      const isImmediate =
        current?.type === "DEATH" || next?.type === "DEATH";
      if (!isImmediate) {
        runningDelay += 0.25;
      }
      suffixDelay[i] = runningDelay;
    }

    fullTickTransitionDurationByTick.set(tick, 1 + runningDelay);
    firstTickEventDelayByTick.set(tick, runningDelay);

    for (let i = 0; i < count; i++) {
      const event = tickEvents[i];
      if (!event) continue;
      const key = makeTickEventKey(tick, event.id);
      if (!firstCooldownTickDurationByEventKey.has(key)) {
        firstCooldownTickDurationByEventKey.set(key, suffixDelay[i] ?? 0);
      }
    }
  }

  return {
    flattenedTimeline,
    timelineIndex: {
      eventsByTick,
      maxTimestamp,
      fullTickTransitionDurationByTick,
      firstTickEventDelayByTick,
      firstCooldownTickDurationByEventKey,
    },
  };
}

/**
 * 사전 인덱싱된 타임라인 테이블에서 현재 틱의 남은 이벤트 재생 기준 쿨다운 전환 시간(초)을 O(1)로 조회한다.
 */
export function getIndexedTickTransitionDuration(
  timelineIndex: BattleTimelineIndex,
  tick: number,
  cooldownEventId: string | undefined,
  isFirstCooldownTick: boolean,
): number {
  if (!isFirstCooldownTick) {
    return timelineIndex.fullTickTransitionDurationByTick.get(tick) ?? 1;
  }

  if (cooldownEventId) {
    const exact = timelineIndex.firstCooldownTickDurationByEventKey.get(
      makeTickEventKey(tick, cooldownEventId),
    );
    if (exact !== undefined) {
      return exact;
    }
  }

  return timelineIndex.firstTickEventDelayByTick.get(tick) ?? 0;
}
