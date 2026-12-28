import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  createSharedSecondClock,
  SHARED_SECOND_CLOCK_INTERVAL_MS,
} from "./sharedClock.ts";

function createFakeTimerHarness(initialNowMs = 1_700_000_000_000) {
  let currentNowMs = initialNowMs;
  let nextTimerId = 1;
  let setIntervalCalls = 0;
  let clearIntervalCalls = 0;
  const activeIntervals = new Map<
    number,
    { callback: () => void; ms: number }
  >();

  const setIntervalFn = (callback: () => void, ms: number) => {
    setIntervalCalls += 1;
    const id = nextTimerId++;
    activeIntervals.set(id, { callback, ms });
    return id as unknown as ReturnType<typeof globalThis.setInterval>;
  };

  const clearIntervalFn = (id: ReturnType<typeof globalThis.setInterval>) => {
    clearIntervalCalls += 1;
    activeIntervals.delete(id as unknown as number);
  };

  const advanceBy = (ms: number) => {
    currentNowMs += ms;
    for (const entry of [...activeIntervals.values()]) {
      entry.callback();
    }
  };

  return {
    now: () => currentNowMs,
    setNow: (ms: number) => {
      currentNowMs = ms;
    },
    setIntervalFn,
    clearIntervalFn,
    advanceBy,
    getActiveIntervalCount: () => activeIntervals.size,
    getSetIntervalCalls: () => setIntervalCalls,
    getClearIntervalCalls: () => clearIntervalCalls,
    getActiveIntervals: () => [...activeIntervals.values()],
  };
}

describe("createSharedSecondClock", () => {
  it("creates only a single 1s interval for multiple subscribers and clears it when all unsubscribe", () => {
    const harness = createFakeTimerHarness(10_000);
    const clock = createSharedSecondClock({
      now: harness.now,
      setIntervalFn: harness.setIntervalFn,
      clearIntervalFn: harness.clearIntervalFn,
    });

    assert.equal(clock.isRunning(), false);
    assert.equal(clock.getSubscriberCount(), 0);
    assert.equal(harness.getActiveIntervalCount(), 0);

    const tickCounts = [0, 0, 0, 0, 0];
    const unsubscribers = tickCounts.map((_, index) =>
      clock.subscribe(() => {
        tickCounts[index] += 1;
      }),
    );

    assert.equal(clock.isRunning(), true);
    assert.equal(clock.getSubscriberCount(), 5);
    assert.equal(harness.getSetIntervalCalls(), 1);
    assert.equal(harness.getActiveIntervalCount(), 1);
    assert.equal(
      harness.getActiveIntervals()[0]?.ms,
      SHARED_SECOND_CLOCK_INTERVAL_MS,
    );

    harness.advanceBy(1000);
    assert.equal(clock.getSnapshot(), 11_000);
    assert.deepEqual(tickCounts, [1, 1, 1, 1, 1]);

    // Unsubscribing some listeners keeps the single shared interval alive
    unsubscribers[0]?.();
    unsubscribers[1]?.();
    // Double-unsubscribe is idempotent
    unsubscribers[1]?.();
    assert.equal(clock.getSubscriberCount(), 3);
    assert.equal(harness.getActiveIntervalCount(), 1);
    assert.equal(harness.getClearIntervalCalls(), 0);

    harness.advanceBy(1000);
    assert.equal(clock.getSnapshot(), 12_000);
    assert.deepEqual(tickCounts, [1, 1, 2, 2, 2]);

    // Unsubscribing the remaining listeners clears the interval immediately
    unsubscribers[2]?.();
    unsubscribers[3]?.();
    unsubscribers[4]?.();
    assert.equal(clock.getSubscriberCount(), 0);
    assert.equal(clock.isRunning(), false);
    assert.equal(harness.getActiveIntervalCount(), 0);
    assert.equal(harness.getClearIntervalCalls(), 1);
  });

  it("refreshes snapshot on re-subscribe after idle and exposes fresh peekNow while idle", () => {
    const harness = createFakeTimerHarness(50_000);
    const clock = createSharedSecondClock({
      now: harness.now,
      setIntervalFn: harness.setIntervalFn,
      clearIntervalFn: harness.clearIntervalFn,
    });

    // Advance time while idle (no subscribers)
    harness.setNow(110_000);
    assert.equal(clock.peekNow(), 110_000);
    assert.equal(harness.getSetIntervalCalls(), 0);

    // First subscriber refreshes snapshot immediately and starts a single interval
    let notified = 0;
    const unsubscribe = clock.subscribe(() => {
      notified += 1;
    });
    assert.equal(clock.getSnapshot(), 110_000);
    assert.equal(harness.getSetIntervalCalls(), 1);
    assert.equal(harness.getActiveIntervalCount(), 1);

    harness.advanceBy(1000);
    assert.equal(notified, 1);
    assert.equal(clock.getSnapshot(), 111_000);

    unsubscribe();
    assert.equal(harness.getActiveIntervalCount(), 0);
    assert.equal(harness.getClearIntervalCalls(), 1);
  });
});

describe("staging and market shared clock regressions", () => {
  it("removes top-level useBaseRecovery from ExpeditionStagingScreen and isolates it in StagingStep1Cta", () => {
    const stagingSource = readFileSync(
      new URL("../routes/base/staging.tsx", import.meta.url),
      "utf8",
    );

    const screenStart = stagingSource.indexOf(
      "function ExpeditionStagingScreen()",
    );
    assert.ok(screenStart > 0, "ExpeditionStagingScreen should exist");

    const screenBody = stagingSource.slice(screenStart);
    assert.equal(
      screenBody.includes("useBaseRecovery("),
      false,
      "ExpeditionStagingScreen must not call useBaseRecovery at top level",
    );
    assert.ok(
      stagingSource.includes("function StagingStep1Cta("),
      "StagingStep1Cta component should exist",
    );
    assert.ok(
      stagingSource.includes('key="staging-cta-step1"'),
      "staging-cta-step1 motion container key should be preserved",
    );
    assert.ok(
      screenBody.includes("<StagingStep1Cta"),
      "ExpeditionStagingScreen should render StagingStep1Cta for step 1",
    );
  });

  it("replaces per-card setInterval in market AuctionCountdown with useSharedSecondClock", () => {
    const marketSource = readFileSync(
      new URL("../routes/base/market.tsx", import.meta.url),
      "utf8",
    );
    const sheetSource = readFileSync(
      new URL("../components/lobby/MarketActionSheet.tsx", import.meta.url),
      "utf8",
    );

    const countdownStart = sheetSource.indexOf(
      "export function AuctionCountdown(",
    );
    const countdownEnd = sheetSource.indexOf(
      "interface MarketActionSheetProps",
    );
    assert.ok(countdownStart > 0 && countdownEnd > countdownStart);

    const countdownBody = sheetSource.slice(countdownStart, countdownEnd);
    assert.equal(
      countdownBody.includes("setInterval"),
      false,
      "AuctionCountdown must not register its own setInterval",
    );
    assert.equal(
      marketSource.includes("setInterval"),
      false,
      "market.tsx must not register per-card setInterval",
    );
    assert.ok(
      countdownBody.includes("useSharedSecondClock("),
      "AuctionCountdown should subscribe via useSharedSecondClock",
    );
  });

  it("delegates 1000ms useRecoveryClock to useSharedSecondClock while preserving custom interval fallback", () => {
    const recoveryHookSource = readFileSync(
      new URL("./hooks/useBaseRecovery.ts", import.meta.url),
      "utf8",
    );

    assert.ok(
      recoveryHookSource.includes("useSharedSecondClock("),
      "useRecoveryClock should use useSharedSecondClock for 1000ms ticks",
    );
    assert.ok(
      recoveryHookSource.includes("window.setInterval("),
      "useRecoveryClock should keep individual interval fallback for non-1000ms intervals",
    );
  });
});
