import { useSyncExternalStore } from "react";

import {
  createVisibilityAwareInterval,
  type PageVisibilitySource,
  type VisibilityAwareTimerHandle,
} from "./pageVisibility.ts";

export const SHARED_SECOND_CLOCK_INTERVAL_MS = 1000;

type TimerId = ReturnType<typeof globalThis.setInterval>;

export interface SharedSecondClockOptions {
  intervalMs?: number;
  now?: () => number;
  setIntervalFn?: (callback: () => void, ms: number) => TimerId;
  clearIntervalFn?: (id: TimerId) => void;
  visibility?: PageVisibilitySource;
}

export interface SharedSecondClock {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => number;
  peekNow: () => number;
  getSubscriberCount: () => number;
  isRunning: () => boolean;
}

const noopSubscribe = () => () => {};

export function createSharedSecondClock(
  options: SharedSecondClockOptions = {},
): SharedSecondClock {
  const intervalMs = options.intervalMs ?? SHARED_SECOND_CLOCK_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());

  const listeners = new Set<() => void>();
  let currentNowMs = now();
  let activeInterval: VisibilityAwareTimerHandle | null = null;

  const tick = () => {
    currentNowMs = now();
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    if (activeInterval === null) {
      currentNowMs = now();
      activeInterval = createVisibilityAwareInterval({
        intervalMs,
        onTick: tick,
        visibility: options.visibility,
        setIntervalFn: options.setIntervalFn,
        clearIntervalFn: options.clearIntervalFn,
      });
    }

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && activeInterval !== null) {
        activeInterval.stop();
        activeInterval = null;
      }
    };
  };

  return {
    subscribe,
    getSnapshot: () => currentNowMs,
    peekNow: () => now(),
    getSubscriberCount: () => listeners.size,
    isRunning: () => activeInterval?.isRunning() ?? false,
  };
}

export const sharedSecondClock = createSharedSecondClock();

export function useSharedSecondClock(
  enabled: boolean,
  clock: SharedSecondClock = sharedSecondClock,
): number {
  const subscribedNowMs = useSyncExternalStore(
    enabled ? clock.subscribe : noopSubscribe,
    clock.getSnapshot,
    clock.getSnapshot,
  );
  return enabled ? subscribedNowMs : clock.peekNow();
}
