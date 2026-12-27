import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  computeMarketExpiryRefetchDelayMs,
  computeServerClockOffsetMs,
  formatRemainingTime,
  MARKET_EXPIRED_RETRY_COOLDOWN_MS,
  MARKET_EXPIRY_SETTLE_BUFFER_MS,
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
