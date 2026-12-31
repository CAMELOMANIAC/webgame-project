import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  computeMarketExpiryRefetchDelayMs,
  computeServerClockOffsetMs,
  formatRemainingTime,
  MARKET_EXPIRED_RETRY_COOLDOWN_MS,
  MARKET_EXPIRY_SETTLE_BUFFER_MS,
  MARKET_POLL_INTERVAL_MS,
  resolveMarketPollInterval,
  scheduleMarketExpiryRefetch,
  shouldPollMarketAuctions,
} from "./marketClock.ts";

describe("computeServerClockOffsetMs", () => {
  test("정상 동기화된 시계에서 오프셋 0을 반환한다", () => {
    const serverMs = Date.parse("2026-12-27T10:00:00.000Z");
    assert.equal(
      computeServerClockOffsetMs("2026-12-27T10:00:00.000Z", serverMs),
      0,
    );
  });

  test("클라이언트 시계가 서버보다 빠를 때(forward skew) 음수 오프셋을 반환한다", () => {
    const serverMs = Date.parse("2026-12-27T10:00:00.000Z");
    const clientAheadMs = serverMs + 5 * 60 * 1000;
    assert.equal(
      computeServerClockOffsetMs("2026-12-27T10:00:00.000Z", clientAheadMs),
      -5 * 60 * 1000,
    );
  });

  test("클라이언트 시계가 서버보다 느릴 때 양수 오프셋을 반환한다", () => {
    const serverMs = Date.parse("2026-12-27T10:00:00.000Z");
    const clientBehindMs = serverMs - 30_000;
    assert.equal(
      computeServerClockOffsetMs("2026-12-27T10:00:00.000Z", clientBehindMs),
      30_000,
    );
  });

  test("serverTime이 누락되었거나 유효하지 않으면 0으로 폴백한다", () => {
    const nowMs = Date.parse("2026-12-27T10:00:00.000Z");
    assert.equal(computeServerClockOffsetMs(undefined, nowMs), 0);
    assert.equal(computeServerClockOffsetMs(null, nowMs), 0);
    assert.equal(computeServerClockOffsetMs("", nowMs), 0);
    assert.equal(computeServerClockOffsetMs("not-a-timestamp", nowMs), 0);
    assert.equal(
      computeServerClockOffsetMs("2026-12-27T10:00:00.000Z", 0),
      0,
    );
  });
});

describe("computeMarketExpiryRefetchDelayMs", () => {
  test("정상 시계에서 가장 빠른 활성 매물의 endsAt + 500ms 지연을 반환한다", () => {
    const serverTime = "2026-12-27T10:00:00.000Z";
    const serverMs = Date.parse(serverTime);

    const delayMs = computeMarketExpiryRefetchDelayMs({
      listings: [
        { endsAt: "2026-12-27T10:03:00.000Z", status: "ACTIVE" },
        { endsAt: "2026-12-27T10:01:00.000Z", status: "ACTIVE" },
        { endsAt: "2026-12-27T10:00:10.000Z", status: "SOLD" },
      ],
      serverTime,
      dataUpdatedAt: serverMs,
      nowMs: serverMs + 5_000,
    });

    assert.equal(delayMs, 55_000 + MARKET_EXPIRY_SETTLE_BUFFER_MS);
  });

  test("빠른 클라이언트 시계(forward skew)에서도 조기 만료로 오판하지 않고 서버 시각 기준으로 지연을 계산한다", () => {
    const serverTime = "2026-12-27T10:00:00.000Z";
    const serverMs = Date.parse(serverTime);
    const clientSkewMs = 10 * 60 * 1000; // 클라이언트가 10분 빠름
    const dataUpdatedAt = serverMs + clientSkewMs;

    // 로컬 시각은 이미 endsAt(10:02:00)을 8분 지났지만 서버 시각 기준으로는 2분 남음
    const delayMs = computeMarketExpiryRefetchDelayMs({
      listings: [{ endsAt: "2026-12-27T10:02:00.000Z", status: "ACTIVE" }],
      serverTime,
      dataUpdatedAt,
      nowMs: dataUpdatedAt + 10_000,
    });

    assert.equal(delayMs, 110_000 + MARKET_EXPIRY_SETTLE_BUFFER_MS);
  });

  test("serverTime 누락 시 시계 오프셋 0으로 폴백해 로컬 시각 기준으로 지연을 계산한다", () => {
    const nowMs = Date.parse("2026-12-27T10:00:00.000Z");

    const delayMs = computeMarketExpiryRefetchDelayMs({
      listings: [{ endsAt: "2026-12-27T10:00:30.000Z" }],
      serverTime: undefined,
      dataUpdatedAt: nowMs,
      nowMs,
    });

    assert.equal(delayMs, 30_000 + MARKET_EXPIRY_SETTLE_BUFFER_MS);
  });

  test("가장 빠른 활성 매물이 이미 serverTime을 지났다면 즉시 재조회하지 않고 2000ms 쿨다운을 반환한다", () => {
    const serverTime = "2026-12-27T10:05:00.000Z";
    const serverMs = Date.parse(serverTime);

    const delayMs = computeMarketExpiryRefetchDelayMs({
      listings: [
        { endsAt: "2026-12-27T10:04:59.000Z", status: "ACTIVE" },
        { endsAt: "2026-12-27T10:08:00.000Z", status: "ACTIVE" },
      ],
      serverTime,
      dataUpdatedAt: serverMs,
      nowMs: serverMs,
    });

    assert.equal(delayMs, MARKET_EXPIRED_RETRY_COOLDOWN_MS);
  });

  test("활성 매물이 없거나 endsAt이 유효하지 않으면 null을 반환한다", () => {
    const serverTime = "2026-12-27T10:00:00.000Z";
    const serverMs = Date.parse(serverTime);

    assert.equal(
      computeMarketExpiryRefetchDelayMs({
        listings: [],
        serverTime,
        dataUpdatedAt: serverMs,
        nowMs: serverMs,
      }),
      null,
    );

    assert.equal(
      computeMarketExpiryRefetchDelayMs({
        listings: [
          { endsAt: "2026-12-27T10:01:00.000Z", status: "SOLD" },
          { endsAt: "invalid-date", status: "ACTIVE" },
        ],
        serverTime,
        dataUpdatedAt: serverMs,
        nowMs: serverMs,
      }),
      null,
    );
  });
});

describe("formatRemainingTime", () => {
  test("남은 시간을 MM:SS 형식으로 포맷하고 0 미만은 00:00으로 고정한다", () => {
    const serverNowMs = Date.parse("2026-12-27T10:00:00.000Z");
    assert.equal(
      formatRemainingTime("2026-12-27T10:04:05.000Z", serverNowMs),
      "04:05",
    );
    assert.equal(
      formatRemainingTime("2026-12-27T09:59:00.000Z", serverNowMs),
      "00:00",
    );
    assert.equal(formatRemainingTime("invalid", serverNowMs), "00:00");
  });
});

function createFakeVisibilitySource(initialHidden = false) {
  let hidden = initialHidden;
  const listeners = new Set();

  return {
    source: {
      isHidden: () => hidden,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    setHidden: (nextHidden) => {
      hidden = nextHidden;
      for (const listener of [...listeners]) {
        listener(hidden);
      }
    },
    getListenerCount: () => listeners.size,
  };
}

function createFakeTimeoutHarness(initialNowMs) {
  let nowMs = initialNowMs;
  let nextId = 1;
  const active = new Map();

  return {
    now: () => nowMs,
    setTimeoutFn: (callback, ms) => {
      const id = nextId++;
      active.set(id, { callback, fireAtMs: nowMs + ms });
      return id;
    },
    clearTimeoutFn: (id) => {
      active.delete(id);
    },
    advanceBy: (ms) => {
      nowMs += ms;
      for (const [id, entry] of [...active.entries()]) {
        if (entry.fireAtMs <= nowMs) {
          active.delete(id);
          entry.callback();
        }
      }
    },
    getActiveCount: () => active.size,
  };
}

describe("scheduleMarketExpiryRefetch", () => {
  test("탭이 숨겨진 동안 만료 타이머가 refetch를 호출하지 않고, 숨김 중 만료 경과 시 복귀 즉시 응답당 1회 캐치업 실행한다", () => {
    const serverTime = "2026-12-27T10:00:00.000Z";
    const serverMs = Date.parse(serverTime);
    const visibility = createFakeVisibilitySource(false);
    const timers = createFakeTimeoutHarness(serverMs);
    let refetchedKey = null;
    let refetchCalls = 0;

    const handle = scheduleMarketExpiryRefetch({
      responseKey: `${serverMs}:${serverTime}`,
      listings: [{ endsAt: "2026-12-27T10:00:30.000Z", status: "ACTIVE" }],
      serverTime,
      dataUpdatedAt: serverMs,
      hasRefetchedResponseKey: (key) => refetchedKey === key,
      onRefetch: (key) => {
        refetchedKey = key;
        refetchCalls += 1;
      },
      now: timers.now,
      visibility: visibility.source,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    });

    assert.equal(timers.getActiveCount(), 1);

    // 10초 후 탭 숨김 -> 예약 타이머 취소
    timers.advanceBy(10_000);
    visibility.setHidden(true);
    assert.equal(timers.getActiveCount(), 0);

    // 60초 경과(만료 시각 초과)해도 숨김 중에는 호출 0회
    timers.advanceBy(60_000);
    assert.equal(refetchCalls, 0);

    // 탭 복귀 즉시 1회 캐치업 refetch 실행 및 리스너 정리
    visibility.setHidden(false);
    assert.equal(refetchCalls, 1);
    assert.equal(timers.getActiveCount(), 0);
    assert.equal(visibility.getListenerCount(), 0);

    // 동일 responseKey로 다시 숨김/복귀해도 중복 호출 없음
    visibility.setHidden(true);
    visibility.setHidden(false);
    assert.equal(refetchCalls, 1);

    handle.stop();
  });

  test("이미 만료된 매물의 2초 쿨다운 재시도도 숨김 중에는 실행되지 않고 복귀 즉시 1회 캐치업한다", () => {
    const serverTime = "2026-12-27T10:05:00.000Z";
    const serverMs = Date.parse(serverTime);
    const visibility = createFakeVisibilitySource(false);
    const timers = createFakeTimeoutHarness(serverMs);
    let refetchedKey = null;
    let refetchCalls = 0;

    const handle = scheduleMarketExpiryRefetch({
      responseKey: `${serverMs}:${serverTime}`,
      listings: [{ endsAt: "2026-12-27T10:04:59.000Z", status: "ACTIVE" }],
      serverTime,
      dataUpdatedAt: serverMs,
      hasRefetchedResponseKey: (key) => refetchedKey === key,
      onRefetch: (key) => {
        refetchedKey = key;
        refetchCalls += 1;
      },
      now: timers.now,
      visibility: visibility.source,
      setTimeoutFn: timers.setTimeoutFn,
      clearTimeoutFn: timers.clearTimeoutFn,
    });

    // 포그라운드에서는 즉시 루프를 막기 위해 2초 쿨다운 예약
    assert.equal(refetchCalls, 0);
    assert.equal(timers.getActiveCount(), 1);

    // 500ms 후 탭 숨김 -> 2초 쿨다운 취소
    timers.advanceBy(500);
    visibility.setHidden(true);
    assert.equal(timers.getActiveCount(), 0);

    // 숨김 상태에서 10초가 지나도 호출 0회
    timers.advanceBy(10_000);
    assert.equal(refetchCalls, 0);

    // 복귀 즉시 1회 캐치업 refetch 실행
    visibility.setHidden(false);
    assert.equal(refetchCalls, 1);
    assert.equal(visibility.getListenerCount(), 0);

    handle.stop();
  });
});

describe("shouldPollMarketAuctions & resolveMarketPollInterval", () => {
  test("SELL 탭에서 활성 내 매물이 없으면 폴링을 비활성화하고, 활성 내 매물이 있거나 다른 탭이면 15초 폴링을 활성화한다", () => {
    const emptySellData = {
      myListings: [
        { status: "SOLD" },
        { status: "EXPIRED" },
        { status: "CANCELLED" },
      ],
    };
    const activeSellData = {
      myListings: [{ status: "SOLD" }, { status: "ACTIVE" }],
    };

    assert.equal(shouldPollMarketAuctions("SELL", undefined), false);
    assert.equal(shouldPollMarketAuctions("SELL", emptySellData), false);
    assert.equal(shouldPollMarketAuctions("SELL", activeSellData), true);
    assert.equal(shouldPollMarketAuctions("AUCTIONS", emptySellData), true);
    assert.equal(shouldPollMarketAuctions("MY_TRADES", emptySellData), true);

    assert.equal(
      resolveMarketPollInterval(
        (data) => shouldPollMarketAuctions("SELL", data),
        emptySellData,
      ),
      false,
    );
    assert.equal(
      resolveMarketPollInterval(
        (data) => shouldPollMarketAuctions("SELL", data),
        activeSellData,
      ),
      MARKET_POLL_INTERVAL_MS,
    );
    assert.equal(
      resolveMarketPollInterval(
        (data) => shouldPollMarketAuctions("AUCTIONS", data),
        emptySellData,
      ),
      MARKET_POLL_INTERVAL_MS,
    );
    assert.equal(resolveMarketPollInterval(true, undefined), MARKET_POLL_INTERVAL_MS);
    assert.equal(resolveMarketPollInterval(false, undefined), false);
  });
});
