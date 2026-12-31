import type { MarketTab } from "./marketListing.ts";
import {
  createVisibilityAwareDeadlineTimer,
  type PageVisibilitySource,
  type VisibilityAwareTimerHandle,
} from "./pageVisibility.ts";

export const MARKET_POLL_INTERVAL_MS = 15_000;
export const MARKET_EXPIRY_SETTLE_BUFFER_MS = 500;
export const MARKET_EXPIRED_RETRY_COOLDOWN_MS = 2_000;

const MAX_SET_TIMEOUT_DELAY_MS = 2_147_483_647;

export interface MarketExpiryListingLike {
  endsAt: string;
  status?: string;
}

export interface MarketExpiryDelayParams {
  listings: ReadonlyArray<MarketExpiryListingLike>;
  serverTime: string | null | undefined;
  dataUpdatedAt: number;
  nowMs: number;
  settleBufferMs?: number;
  expiredRetryCooldownMs?: number;
}

/**
 * Computes `serverMs - dataUpdatedAt` so that `clientNowMs + offsetMs`
 * estimates the current server timestamp. Falls back to `0` when `serverTime`
 * is missing/invalid or `dataUpdatedAt` is unavailable.
 */
export function computeServerClockOffsetMs(
  serverTime: string | null | undefined,
  dataUpdatedAt: number,
): number {
  if (!serverTime || !Number.isFinite(dataUpdatedAt) || dataUpdatedAt <= 0) {
    return 0;
  }
  const serverMs = Date.parse(serverTime);
  if (!Number.isFinite(serverMs)) {
    return 0;
  }
  return serverMs - dataUpdatedAt;
}

/**
 * Computes the delay (ms) until the earliest active listing expires according
 * to server time, plus `settleBufferMs`.
 *
 * - Returns `null` when there are no active listings with a valid `endsAt`.
 * - Returns `expiredRetryCooldownMs` (default 2000ms) when the earliest active
 *   listing is already at or past server time, preventing immediate refetch loops.
 */
export function computeMarketExpiryRefetchDelayMs({
  listings,
  serverTime,
  dataUpdatedAt,
  nowMs,
  settleBufferMs = MARKET_EXPIRY_SETTLE_BUFFER_MS,
  expiredRetryCooldownMs = MARKET_EXPIRED_RETRY_COOLDOWN_MS,
}: MarketExpiryDelayParams): number | null {
  let earliestEndsAtMs = Number.POSITIVE_INFINITY;

  for (const listing of listings) {
    if (listing.status !== undefined && listing.status !== "ACTIVE") {
      continue;
    }
    const endsAtMs = Date.parse(listing.endsAt);
    if (Number.isFinite(endsAtMs) && endsAtMs < earliestEndsAtMs) {
      earliestEndsAtMs = endsAtMs;
    }
  }

  if (!Number.isFinite(earliestEndsAtMs)) {
    return null;
  }

  const offsetMs = computeServerClockOffsetMs(serverTime, dataUpdatedAt);
  const estimatedServerNowMs = nowMs + offsetMs;

  if (earliestEndsAtMs <= estimatedServerNowMs) {
    return expiredRetryCooldownMs;
  }

  const delayMs = earliestEndsAtMs - estimatedServerNowMs + settleBufferMs;
  return Math.min(MAX_SET_TIMEOUT_DELAY_MS, delayMs);
}

export function formatRemainingTime(
  endsAtIso: string,
  serverNowMs: number,
): string {
  const endsAtMs = Date.parse(endsAtIso);
  const diffSec = Number.isFinite(endsAtMs)
    ? Math.max(0, Math.floor((endsAtMs - serverNowMs) / 1000))
    : 0;
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export type MarketPollOption<TData = unknown> =
  | boolean
  | ((data: TData | undefined) => boolean);

export function resolveMarketPollInterval<TData>(
  poll: MarketPollOption<TData> | undefined,
  data: TData | undefined,
): number | false {
  if (typeof poll === "function") {
    return poll(data) ? MARKET_POLL_INTERVAL_MS : false;
  }
  return poll ? MARKET_POLL_INTERVAL_MS : false;
}

export function shouldPollMarketAuctions(
  tab: MarketTab,
  data: { myListings: ReadonlyArray<{ status: string }> } | undefined,
): boolean {
  if (tab !== "SELL") {
    return true;
  }
  return (
    data?.myListings.some((listing) => listing.status === "ACTIVE") ?? false
  );
}

export interface ScheduleMarketExpiryRefetchParams {
  responseKey: string;
  listings: ReadonlyArray<MarketExpiryListingLike>;
  serverTime: string | null | undefined;
  dataUpdatedAt: number;
  hasRefetchedResponseKey: (responseKey: string) => boolean;
  onRefetch: (responseKey: string) => void;
  now?: () => number;
  visibility?: PageVisibilitySource;
  setTimeoutFn?: (
    callback: () => void,
    ms: number,
  ) => ReturnType<typeof globalThis.setTimeout>;
  clearTimeoutFn?: (id: ReturnType<typeof globalThis.setTimeout>) => void;
  settleBufferMs?: number;
  expiredRetryCooldownMs?: number;
}

export function scheduleMarketExpiryRefetch({
  responseKey,
  listings,
  serverTime,
  dataUpdatedAt,
  hasRefetchedResponseKey,
  onRefetch,
  now = () => Date.now(),
  visibility,
  setTimeoutFn,
  clearTimeoutFn,
  settleBufferMs = MARKET_EXPIRY_SETTLE_BUFFER_MS,
  expiredRetryCooldownMs = MARKET_EXPIRED_RETRY_COOLDOWN_MS,
}: ScheduleMarketExpiryRefetchParams): VisibilityAwareTimerHandle {
  if (hasRefetchedResponseKey(responseKey)) {
    return {
      stop: () => {},
      isRunning: () => false,
    };
  }

  return createVisibilityAwareDeadlineTimer({
    visibility,
    setTimeoutFn,
    clearTimeoutFn,
    getDelayMs: ({ resumedFromHidden }) => {
      if (hasRefetchedResponseKey(responseKey)) {
        return null;
      }
      return computeMarketExpiryRefetchDelayMs({
        listings,
        serverTime,
        dataUpdatedAt,
        nowMs: now(),
        settleBufferMs,
        expiredRetryCooldownMs: resumedFromHidden ? 0 : expiredRetryCooldownMs,
      });
    },
    onExpire: () => {
      if (hasRefetchedResponseKey(responseKey)) {
        return;
      }
      onRefetch(responseKey);
    },
  });
}
