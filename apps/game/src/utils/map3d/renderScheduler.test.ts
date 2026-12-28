import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import type { EnemyNoiseSignal } from "@webgame/types";

import { createNoiseWaveScheduler } from "./noiseWaveScheduler.ts";
import { createOnDemandRenderScheduler } from "./renderScheduler.ts";

interface FakeRafQueue {
  pending: Map<number, FrameRequestCallback>;
  nextId: number;
  requestFrame: (cb: FrameRequestCallback) => number;
  cancelFrame: (id: number) => void;
  flushNext: (nowMs: number) => number;
  maxConcurrent: number;
}

function createFakeRafQueue(): FakeRafQueue {
  const queue: FakeRafQueue = {
    pending: new Map(),
    nextId: 1,
    maxConcurrent: 0,
    requestFrame: (cb) => {
      const id = queue.nextId++;
      queue.pending.set(id, cb);
      if (queue.pending.size > queue.maxConcurrent) {
        queue.maxConcurrent = queue.pending.size;
      }
      return id;
    },
    cancelFrame: (id) => {
      queue.pending.delete(id);
    },
    flushNext: (nowMs) => {
      const entries = Array.from(queue.pending.entries());
      queue.pending.clear();
      for (const [, cb] of entries) {
        cb(nowMs);
      }
      return entries.length;
    },
  };
  return queue;
}

interface FakeTimerQueue {
  pending: Map<number, { dueMs: number; cb: () => void }>;
  nextId: number;
  maxConcurrent: number;
  nowMs: number;
  setTimer: (cb: () => void, delayMs: number) => number;
  clearTimer: (id: number) => void;
  advanceTo: (targetMs: number) => void;
}

function createFakeTimerQueue(initialMs = 0): FakeTimerQueue {
  const queue: FakeTimerQueue = {
    pending: new Map(),
    nextId: 1,
    maxConcurrent: 0,
    nowMs: initialMs,
    setTimer: (cb, delayMs) => {
      const id = queue.nextId++;
      queue.pending.set(id, {
        dueMs: queue.nowMs + Math.max(0, delayMs),
        cb,
      });
      if (queue.pending.size > queue.maxConcurrent) {
        queue.maxConcurrent = queue.pending.size;
      }
      return id;
    },
    clearTimer: (id) => {
      queue.pending.delete(id);
    },
    advanceTo: (targetMs) => {
      queue.nowMs = targetMs;
      while (true) {
        let nextDue: [number, { dueMs: number; cb: () => void }] | null = null;
        for (const entry of queue.pending.entries()) {
          if (entry[1].dueMs <= targetMs) {
            if (!nextDue || entry[1].dueMs < nextDue[1].dueMs) {
              nextDue = entry;
            }
          }
        }
        if (!nextDue) break;
        queue.pending.delete(nextDue[0]);
        nextDue[1].cb();
      }
    },
  };
  return queue;
}

function createMockNoiseRipple() {
  const activeAreas = new Set<string>();
  const lastPairs = new Map<
    string,
    {
      primary?: { radiusScale: number; strength: number };
      echo?: { radiusScale: number; strength: number };
    }
  >();
  let showCalls = 0;
  let jitterCalls = 0;
  let clearCalls = 0;

  return {
    activeAreas,
    lastPairs,
    get showCalls() {
      return showCalls;
    },
    get jitterCalls() {
      return jitterCalls;
    },
    get clearCalls() {
      return clearCalls;
    },
    controller: {
      group: {} as never,
      ensureArea: (key: string) => {
        activeAreas.add(key);
      },
      removeArea: (key: string) => {
        activeAreas.delete(key);
        lastPairs.delete(key);
      },
      randomizeOffset: () => {
        jitterCalls += 1;
      },
      updatePair: (
        key: string,
        primary?: { radiusScale: number; strength: number },
        echo?: { radiusScale: number; strength: number },
      ) => {
        lastPairs.set(key, { primary, echo });
      },
      show: () => {
        showCalls += 1;
      },
      clear: () => {
        clearCalls += 1;
        activeAreas.clear();
        lastPairs.clear();
      },
      destroy: () => {
        activeAreas.clear();
        lastPairs.clear();
      },
    },
  };
}

describe("OnDemandRenderScheduler", () => {
  it("renders once on dirty request and drops to 0 renders when idle", () => {
    const raf = createFakeRafQueue();
    let renderCount = 0;

    const scheduler = createOnDemandRenderScheduler({
      onRender: () => {
        renderCount += 1;
        return false;
      },
      isDocumentHidden: () => false,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    // Multiple rapid dirty inputs coalesce into a single rAF
    scheduler.requestRender();
    scheduler.requestRender();
    scheduler.requestRender();
    assert.equal(raf.pending.size, 1);

    raf.flushNext(16);
    assert.equal(renderCount, 1);
    assert.equal(raf.pending.size, 0);
    assert.equal(scheduler.isScheduled(), false);

    // Subsequent idle ticks perform 0 renders
    raf.flushNext(32);
    raf.flushNext(48);
    assert.equal(renderCount, 1);
  });

  it("keeps rendering during a camera tween and stops on the final settled frame", () => {
    const raf = createFakeRafQueue();
    let renderCount = 0;
    const tweenStartMs = 100;
    const tweenDurationMs = 650;
    let tweenActive = true;

    const scheduler = createOnDemandRenderScheduler({
      onRender: (nowMs) => {
        renderCount += 1;
        if (tweenActive && nowMs - tweenStartMs >= tweenDurationMs) {
          tweenActive = false;
        }
        return tweenActive;
      },
      isDocumentHidden: () => false,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    scheduler.requestRender();
    raf.flushNext(100);
    raf.flushNext(400);
    assert.equal(scheduler.isScheduled(), true);

    // Final settled frame at 750ms
    raf.flushNext(750);
    assert.equal(renderCount, 3);
    assert.equal(scheduler.isScheduled(), false);
    assert.equal(raf.pending.size, 0);

    // Settled combat: 0 additional renders
    raf.flushNext(900);
    assert.equal(renderCount, 3);
  });

  it("cancels pending frames when document becomes hidden and resumes cleanly when visible", () => {
    const raf = createFakeRafQueue();
    let hidden = false;
    let animating = true;
    let renderCount = 0;

    const scheduler = createOnDemandRenderScheduler({
      onRender: () => {
        renderCount += 1;
        return animating;
      },
      isDocumentHidden: () => hidden,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    scheduler.requestRender();
    raf.flushNext(16);
    assert.equal(renderCount, 1);
    assert.equal(raf.pending.size, 1);

    // Tab becomes hidden -> cancels pending rAF and ignores new requests
    hidden = true;
    scheduler.handleVisibilityChange(true);
    assert.equal(raf.pending.size, 0);

    scheduler.requestRender();
    assert.equal(raf.pending.size, 0);
    raf.flushNext(32);
    assert.equal(renderCount, 1);

    // Tab becomes visible again -> triggers refresh and resumes animation
    hidden = false;
    scheduler.handleVisibilityChange(false);
    assert.equal(raf.pending.size, 1);

    animating = false;
    raf.flushNext(48);
    assert.equal(renderCount, 2);
    assert.equal(raf.pending.size, 0);
  });
});

describe("NoiseWaveScheduler (unified loop)", () => {
  const makeAreas = (count: number): EnemyNoiseSignal[] =>
    Array.from({ length: count }, (_, idx) => ({
      x: idx * 100,
      y: idx * 50,
      radius: 40,
    }));

  it("runs 5 active noise areas in 1 shared rAF loop during pulses and 0 rAF loops + 1 wake timer when idle", () => {
    const raf = createFakeRafQueue();
    const timers = createFakeTimerQueue(1000);
    const mockRipple = createMockNoiseRipple();
    let hidden = false;
    let renderCount = 0;

    const renderScheduler = createOnDemandRenderScheduler({
      onRender: (nowMs) => {
        renderCount += 1;
        return noiseScheduler.update(nowMs, false);
      },
      isDocumentHidden: () => hidden,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    // Deterministic random: first area waits 100ms, next 4 wait 450ms; post-pulse delay = 850ms
    const noiseScheduler = createNoiseWaveScheduler({
      ripple: mockRipple.controller,
      requestRender: renderScheduler.requestRender,
      isDocumentHidden: () => hidden,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      random: () => 0.5,
    });

    noiseScheduler.syncAreas(makeAreas(5), 1000, {
      isCombat: false,
      isNavigating: false,
      reducedMotion: false,
    });

    assert.equal(noiseScheduler.getEntryCount(), 5);
    assert.equal(raf.pending.size, 0);
    assert.equal(timers.pending.size, 1);

    // Wake timer fires at 1100ms (area 0 due)
    timers.advanceTo(1100);
    assert.equal(raf.pending.size, 1);
    assert.equal(timers.pending.size, 0);

    // Tick during active pulses (areas 1-4 join at 1450ms)
    raf.flushNext(1100);
    assert.equal(noiseScheduler.hasActivePulses(), true);
    assert.equal(raf.pending.size, 1);
    assert.equal(timers.pending.size, 0);

    raf.flushNext(1450);
    assert.equal(noiseScheduler.hasActivePulses(), true);
    assert.equal(raf.pending.size, 1);

    // At 2800ms (1450 + 1350ms), all 5 pulses have finished
    raf.flushNext(2800);
    assert.equal(noiseScheduler.hasActivePulses(), false);
    assert.equal(raf.pending.size, 0);
    assert.equal(timers.pending.size, 1);

    // Never more than 1 rAF loop and never more than 1 wake timer across all 5 areas
    assert.equal(raf.maxConcurrent, 1);
    assert.equal(timers.maxConcurrent, 1);
    assert.ok(renderCount >= 3);

    // Pause on visibility hidden cancels wake timer
    hidden = true;
    noiseScheduler.pause();
    renderScheduler.handleVisibilityChange(true);
    assert.equal(timers.pending.size, 0);
    assert.equal(raf.pending.size, 0);

    // Resume on visibility visible restores single wake timer
    hidden = false;
    noiseScheduler.resume(2900);
    assert.equal(timers.pending.size, 1);

    noiseScheduler.dispose();
    renderScheduler.dispose();
  });

  it("renders static rings once without timers or rAF loops under prefers-reduced-motion", () => {
    const raf = createFakeRafQueue();
    const timers = createFakeTimerQueue(0);
    const mockRipple = createMockNoiseRipple();
    let renderCount = 0;

    const renderScheduler = createOnDemandRenderScheduler({
      onRender: (nowMs) => {
        renderCount += 1;
        return noiseScheduler.update(nowMs, false);
      },
      isDocumentHidden: () => false,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    const noiseScheduler = createNoiseWaveScheduler({
      ripple: mockRipple.controller,
      requestRender: renderScheduler.requestRender,
      isDocumentHidden: () => false,
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    });

    noiseScheduler.syncAreas(makeAreas(3), 0, {
      isCombat: false,
      isNavigating: false,
      reducedMotion: true,
    });

    assert.equal(mockRipple.showCalls, 1);
    assert.equal(timers.pending.size, 0);
    assert.equal(raf.pending.size, 1);

    raf.flushNext(16);
    assert.equal(renderCount, 1);
    assert.equal(raf.pending.size, 0);
    assert.equal(timers.pending.size, 0);

    noiseScheduler.dispose();
    renderScheduler.dispose();
  });
});

describe("MapGraphCanvas on-demand regression guard", () => {
  it("uses OnDemandRenderScheduler and NoiseWaveScheduler instead of unconditional rAF loops", () => {
    const source = readFileSync(
      new URL("../../components/field/MapGraphCanvas.tsx", import.meta.url),
      "utf8",
    );

    assert.match(source, /createOnDemandRenderScheduler/);
    assert.match(source, /createNoiseWaveScheduler/);
    assert.match(source, /visibilitychange/);
    assert.doesNotMatch(source, /requestAnimationFrame\(renderLoop\)/);
    assert.doesNotMatch(source, /requestAnimationFrame\(step\)/);
  });
});
