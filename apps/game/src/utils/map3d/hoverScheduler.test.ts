import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { createHoverRaycastScheduler } from "./hoverScheduler.ts";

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

describe("HoverRaycastScheduler", () => {
  it("coalesces multiple pointer moves within a single frame into 1 evaluation with latest coordinates", () => {
    const raf = createFakeRafQueue();
    const evaluated: Array<{ clientX: number; clientY: number }> = [];
    let rectReadCount = 0;
    let findHitTargetCount = 0;

    const findHitTarget = (clientX: number, clientY: number) => {
      rectReadCount += 1;
      findHitTargetCount += 1;
      evaluated.push({ clientX, clientY });
    };

    const scheduler = createHoverRaycastScheduler({
      onEvaluate: findHitTarget,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    // 1프레임 내 4회 연속 pointermove (기존: getBoundingClientRect 8회, findHitTarget 4회)
    scheduler.schedule(100, 200);
    scheduler.schedule(110, 205);
    scheduler.schedule(120, 210);
    scheduler.schedule(135, 225);

    assert.equal(raf.pending.size, 1);
    assert.equal(raf.maxConcurrent, 1);
    assert.equal(scheduler.isScheduled(), true);
    assert.deepEqual(scheduler.getPendingPoint(), {
      clientX: 135,
      clientY: 225,
    });
    assert.equal(rectReadCount, 0);
    assert.equal(findHitTargetCount, 0);

    raf.flushNext(16);

    assert.equal(raf.pending.size, 0);
    assert.equal(scheduler.isScheduled(), false);
    assert.equal(scheduler.getPendingPoint(), null);
    // 병합 후: getBoundingClientRect 1회, findHitTarget 1회, 최신 좌표로만 판정
    assert.equal(rectReadCount, 1);
    assert.equal(findHitTargetCount, 1);
    assert.deepEqual(evaluated, [{ clientX: 135, clientY: 225 }]);

    // 다음 프레임에서 새 입력이 들어오면 정상적으로 재예약된다
    scheduler.schedule(240, 310);
    assert.equal(raf.pending.size, 1);
    raf.flushNext(32);
    assert.equal(findHitTargetCount, 2);
    assert.deepEqual(evaluated[1], { clientX: 240, clientY: 310 });
  });

  it("cancels pending rAF and clears coordinates when cancel() is called before frame flush", () => {
    const raf = createFakeRafQueue();
    let evaluateCalls = 0;

    const scheduler = createHoverRaycastScheduler({
      onEvaluate: () => {
        evaluateCalls += 1;
      },
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    scheduler.schedule(50, 60);
    scheduler.schedule(75, 85);
    assert.equal(raf.pending.size, 1);
    assert.equal(scheduler.isScheduled(), true);

    scheduler.cancel();

    assert.equal(raf.pending.size, 0);
    assert.equal(scheduler.isScheduled(), false);
    assert.equal(scheduler.getPendingPoint(), null);

    raf.flushNext(16);
    assert.equal(evaluateCalls, 0);

    // cancel 이후 재사용 가능
    scheduler.schedule(90, 95);
    assert.equal(raf.pending.size, 1);
    raf.flushNext(32);
    assert.equal(evaluateCalls, 1);
  });

  it("disposes cleanly and ignores subsequent schedule calls", () => {
    const raf = createFakeRafQueue();
    let evaluateCalls = 0;

    const scheduler = createHoverRaycastScheduler({
      onEvaluate: () => {
        evaluateCalls += 1;
      },
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
    });

    scheduler.schedule(10, 20);
    scheduler.dispose();

    assert.equal(raf.pending.size, 0);
    assert.equal(scheduler.isScheduled(), false);
    assert.equal(scheduler.getPendingPoint(), null);

    scheduler.schedule(30, 40);
    assert.equal(raf.pending.size, 0);
    raf.flushNext(16);
    assert.equal(evaluateCalls, 0);
  });
});

describe("Field route and MapGraphCanvas hover regression guards", () => {
  it("uses useSetAtom for write-only raid atoms in apps/game/src/routes/field/index.tsx", () => {
    const fieldRouteSource = readFileSync(
      new URL("../../routes/field/index.tsx", import.meta.url),
      "utf8",
    );

    assert.match(
      fieldRouteSource,
      /import\s*\{[^}]*\buseSetAtom\b[^}]*\}\s*from\s*["']jotai["']/,
    );
    assert.match(
      fieldRouteSource,
      /const\s+setTargetNodeId\s*=\s*useSetAtom\(targetNodeIdAtom\)/,
    );
    assert.match(
      fieldRouteSource,
      /const\s+setTargetBuildingId\s*=\s*useSetAtom\(targetBuildingIdAtom\)/,
    );
    assert.match(
      fieldRouteSource,
      /const\s+setShortestPath\s*=\s*useSetAtom\(shortestPathAtom\)/,
    );
    assert.match(
      fieldRouteSource,
      /const\s+setStartNavigationTrigger\s*=\s*useSetAtom\(startNavigationTriggerAtom\)/,
    );

    assert.doesNotMatch(fieldRouteSource, /useAtom\(targetNodeIdAtom\)/);
    assert.doesNotMatch(fieldRouteSource, /useAtom\(targetBuildingIdAtom\)/);
    assert.doesNotMatch(fieldRouteSource, /useAtom\(shortestPathAtom\)/);
    assert.doesNotMatch(
      fieldRouteSource,
      /useAtom\(startNavigationTriggerAtom\)/,
    );
  });

  it("removes eager getBoundingClientRect from handlePointerMove and coalesces hover via rAF scheduler", () => {
    const canvasSource = readFileSync(
      new URL("../../components/field/MapGraphCanvas.tsx", import.meta.url),
      "utf8",
    );

    assert.match(canvasSource, /createHoverRaycastScheduler/);
    assert.match(
      canvasSource,
      /hoverScheduler\.schedule\(e\.clientX,\s*e\.clientY\)/,
    );
    assert.match(canvasSource, /hoverScheduler\.cancel\(\)/);
    assert.match(canvasSource, /hoverScheduler\.dispose\(\)/);

    // handlePointerMove 진입부(mode === "pan" 분기 이전)에서 getBoundingClientRect를 선행 호출하지 않아야 한다
    const pointerMoveStart = canvasSource.indexOf("const handlePointerMove =");
    const panBranchStart = canvasSource.indexOf(
      'if (mode === "pan")',
      pointerMoveStart,
    );
    assert.ok(pointerMoveStart !== -1 && panBranchStart > pointerMoveStart);
    const pointerMovePrelude = canvasSource.slice(
      pointerMoveStart,
      panBranchStart,
    );
    assert.doesNotMatch(pointerMovePrelude, /getBoundingClientRect/);

    // hover 콜백이 전투/아웃트로/내비게이션/드래그 상태 전환을 가드해야 한다
    const evaluateHoverStart = canvasSource.indexOf("const evaluateHover =");
    const findHitCallInHover = canvasSource.indexOf(
      "findHitTarget(clientX, clientY)",
      evaluateHoverStart,
    );
    assert.ok(
      evaluateHoverStart !== -1 && findHitCallInHover > evaluateHoverStart,
    );
    const hoverGuardBlock = canvasSource.slice(
      evaluateHoverStart,
      findHitCallInHover,
    );
    assert.match(hoverGuardBlock, /isCombatRef\.current/);
    assert.match(hoverGuardBlock, /outroActiveRef\.current/);
    assert.match(hoverGuardBlock, /isNavigatingBoolRef\.current/);
    assert.match(hoverGuardBlock, /mode\s*!==\s*["']none["']/);
  });
});
