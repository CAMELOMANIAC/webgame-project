import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createVisibilityAwareDeadlineTimer,
  createVisibilityAwareInterval,
  isPageHidden,
  type PageVisibilityListener,
  type PageVisibilitySource,
  subscribePageVisibility,
} from "./pageVisibility.ts";

function createFakeVisibilitySource(initialHidden = false) {
  let hidden = initialHidden;
  const listeners = new Set<PageVisibilityListener>();

  const source: PageVisibilitySource = {
    isHidden: () => hidden,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  return {
    source,
    setHidden: (nextHidden: boolean) => {
      hidden = nextHidden;
      for (const listener of [...listeners]) {
        listener(hidden);
      }
    },
    getListenerCount: () => listeners.size,
  };
}

function createFakeIntervalHarness() {
  let nextId = 1;
  let setCalls = 0;
  let clearCalls = 0;
  const active = new Map<number, { callback: () => void; ms: number }>();

  return {
    setIntervalFn: (callback: () => void, ms: number) => {
      setCalls += 1;
      const id = nextId++;
      active.set(id, { callback, ms });
      return id as unknown as ReturnType<typeof globalThis.setInterval>;
    },
    clearIntervalFn: (id: ReturnType<typeof globalThis.setInterval>) => {
      clearCalls += 1;
      active.delete(id as unknown as number);
    },
    fireAll: () => {
      for (const entry of [...active.values()]) {
        entry.callback();
      }
    },
    getActiveCount: () => active.size,
    getSetCalls: () => setCalls,
    getClearCalls: () => clearCalls,
  };
}

function createFakeTimeoutHarness(initialNowMs = 10_000) {
  let nowMs = initialNowMs;
  let nextId = 1;
  let setCalls = 0;
  let clearCalls = 0;
  const active = new Map<number, { callback: () => void; fireAtMs: number }>();

  return {
    now: () => nowMs,
    setTimeoutFn: (callback: () => void, ms: number) => {
      setCalls += 1;
      const id = nextId++;
      active.set(id, { callback, fireAtMs: nowMs + ms });
      return id as unknown as ReturnType<typeof globalThis.setTimeout>;
    },
    clearTimeoutFn: (id: ReturnType<typeof globalThis.setTimeout>) => {
      clearCalls += 1;
      active.delete(id as unknown as number);
    },
    advanceBy: (ms: number) => {
      nowMs += ms;
      for (const [id, entry] of [...active.entries()]) {
        if (entry.fireAtMs <= nowMs) {
          active.delete(id);
          entry.callback();
        }
      }
    },
    getActiveCount: () => active.size,
    getSetCalls: () => setCalls,
    getClearCalls: () => clearCalls,
  };
}

describe("pageVisibility Node fallback and source helpers", () => {
  it("falls back safely to visible (hidden = false) when document is unavailable", () => {
    assert.equal(typeof document, "undefined");
    assert.equal(isPageHidden(), false);

    let called = 0;
    const unsubscribe = subscribePageVisibility(() => {
      called += 1;
    });
    assert.equal(typeof unsubscribe, "function");
    unsubscribe();
    assert.equal(called, 0);
  });

  it("delegates isPageHidden and subscribePageVisibility to an injected source", () => {
    const fake = createFakeVisibilitySource(false);
    const events: boolean[] = [];

    assert.equal(isPageHidden(fake.source), false);
    const unsubscribe = subscribePageVisibility((hidden) => {
      events.push(hidden);
    }, fake.source);

    assert.equal(fake.getListenerCount(), 1);
    fake.setHidden(true);
    assert.equal(isPageHidden(fake.source), true);
    fake.setHidden(false);
    assert.equal(isPageHidden(fake.source), false);
    assert.deepEqual(events, [true, false]);

    unsubscribe();
    assert.equal(fake.getListenerCount(), 0);
  });
});

describe("createVisibilityAwareInterval", () => {
  it("pauses on hidden, fires 0 ticks while hidden, syncs immediately on visible, and cleans up on stop", () => {
    const visibility = createFakeVisibilitySource(false);
    const timers = createFakeIntervalHarness();
    let ticks = 0;

    const handle = createVisibilityAwareInterval({
      intervalMs: 1000,
      onTick: () => {
        ticks += 1;
      },
      visibility: visibility.source,
      setIntervalFn: timers.setIntervalFn,
      clearIntervalFn: timers.clearIntervalFn,
    });

    assert.equal(handle.isRunning(), true);
    assert.equal(timers.getActiveCount(), 1);
    assert.equal(visibility.getListenerCount(), 1);

    timers.fireAll();
    assert.equal(ticks, 1);

    // Hide tab -> interval cleared, no ticks while hidden
    visibility.setHidden(true);
    assert.equal(handle.isRunning(), false);
    assert.equal(timers.getActiveCount(), 0);
    assert.equal(timers.getClearCalls(), 1);
    timers.fireAll();
    assert.equal(ticks, 1);

    // Return to visible -> immediate sync tick + interval restarted
    visibility.setHidden(false);
    assert.equal(ticks, 2);
    assert.equal(handle.isRunning(), true);
    assert.equal(timers.getActiveCount(), 1);
    assert.equal(timers.getSetCalls(), 2);

    timers.fireAll();
    assert.equal(ticks, 3);

    // Stop -> clears interval and visibility listener (idempotent)
    handle.stop();
    handle.stop();
    assert.equal(handle.isRunning(), false);
    assert.equal(timers.getActiveCount(), 0);
    assert.equal(visibility.getListenerCount(), 0);
  });

  it("does not start interval if created while hidden, and does not leak if stopped during resume tick", () => {
    const visibility = createFakeVisibilitySource(true);
    const timers = createFakeIntervalHarness();
    let ticks = 0;

    const handle = createVisibilityAwareInterval({
      intervalMs: 500,
      onTick: () => {
        ticks += 1;
        handle.stop();
      },
      visibility: visibility.source,
      setIntervalFn: timers.setIntervalFn,
      clearIntervalFn: timers.clearIntervalFn,
    });

    assert.equal(handle.isRunning(), false);
    assert.equal(timers.getActiveCount(), 0);
    assert.equal(timers.getSetCalls(), 0);

    visibility.setHidden(false);
    assert.equal(ticks, 1);
    assert.equal(handle.isRunning(), false);
    assert.equal(timers.getActiveCount(), 0);
    assert.equal(timers.getSetCalls(), 0);
    assert.equal(visibility.getListenerCount(), 0);
  });
});

describe("createVisibilityAwareDeadlineTimer", () => {
  it("cancels timeout on hidden and immediately fires one-time catch-up when deadline passed while hidden", () => {
    const visibility = createFakeVisibilitySource(false);
    const timers = createFakeTimeoutHarness(1_000);
    const deadlineMs = 31_000;
    let expiredCount = 0;

    const handle = createVisibilityAwareDeadlineTimer({
      getDelayMs: () => deadlineMs - timers.now(),
      onExpire: () => {
        expiredCount += 1;
      },
      visibility: visibility.source,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    });

    assert.equal(handle.isRunning(), true);
    assert.equal(timers.getActiveCount(), 1);
    assert.equal(visibility.getListenerCount(), 1);

    // Hide after 5s -> timeout cancelled
    timers.advanceBy(5_000);
    visibility.setHidden(true);
    assert.equal(handle.isRunning(), false);
    assert.equal(timers.getActiveCount(), 0);
    assert.equal(timers.getClearCalls(), 1);

    // Advance past deadline while hidden -> 0 executions
    timers.advanceBy(60_000);
    assert.equal(expiredCount, 0);

    // Return to visible -> immediate catch-up execution once and listener cleaned up
    visibility.setHidden(false);
    assert.equal(expiredCount, 1);
    assert.equal(handle.isRunning(), false);
    assert.equal(timers.getActiveCount(), 0);
    assert.equal(visibility.getListenerCount(), 0);

    // Subsequent hide/show does not re-fire
    visibility.setHidden(true);
    visibility.setHidden(false);
    assert.equal(expiredCount, 1);
  });

  it("reschedules remaining time when returning before deadline and cleans up on stop", () => {
    const visibility = createFakeVisibilitySource(false);
    const timers = createFakeTimeoutHarness(1_000);
    const deadlineMs = 31_000;
    let expiredCount = 0;

    const handle = createVisibilityAwareDeadlineTimer({
      getDelayMs: () => deadlineMs - timers.now(),
      onExpire: () => {
        expiredCount += 1;
      },
      visibility: visibility.source,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    });

    timers.advanceBy(5_000); // now = 6_000
    visibility.setHidden(true);
    timers.advanceBy(10_000); // now = 16_000
    visibility.setHidden(false); // 15_000ms remaining

    assert.equal(expiredCount, 0);
    assert.equal(handle.isRunning(), true);
    assert.equal(timers.getActiveCount(), 1);

    timers.advanceBy(14_999);
    assert.equal(expiredCount, 0);
    timers.advanceBy(1);
    assert.equal(expiredCount, 1);
    assert.equal(visibility.getListenerCount(), 0);

    handle.stop();
  });
});
