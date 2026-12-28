import { useSyncExternalStore } from "react";

export const SHARED_SECOND_CLOCK_INTERVAL_MS = 1000;

type TimerId = ReturnType<typeof globalThis.setInterval>;

export interface SharedSecondClockOptions {
  intervalMs?: number;
  now?: () => number;
  setIntervalFn?: (callback: () => void, ms: number) => TimerId;
  clearIntervalFn?: (id: TimerId) => void;
}

export interface SharedSecondClock {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => number;
  peekNow: () => number;
  getSubscriberCount: () => number;
  isRunning: () => boolean;
}

const defaultSetInterval = (callback: () => void, ms: number): TimerId =>
  globalThis.setInterval(callback, ms);

const defaultClearInterval = (id: TimerId): void => {
  globalThis.clearInterval(id);
};

const noopSubscribe = () => () => {};

export function createSharedSecondClock(
  options: SharedSecondClockOptions = {},
): SharedSecondClock {
  const intervalMs = options.intervalMs ?? SHARED_SECOND_CLOCK_INTERVAL_MS;
  const now = options.now ?? (() => Date.now());
  const setIntervalFn = options.setIntervalFn ?? defaultSetInterval;
  const clearIntervalFn = options.clearIntervalFn ?? defaultClearInterval;

  const listeners = new Set<() => void>();
  let currentNowMs = now();
  let intervalId: TimerId | null = null;

  const tick = () => {
    currentNowMs = now();
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    if (intervalId === null) {
      currentNowMs = now();
      intervalId = setIntervalFn(tick, intervalMs);
    }

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && intervalId !== null) {
        clearIntervalFn(intervalId);
        intervalId = null;
      }
    };
  };

  return {
    subscribe,
    getSnapshot: () => currentNowMs,
    peekNow: () => now(),
    getSubscriberCount: () => listeners.size,
    isRunning: () => intervalId !== null,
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
