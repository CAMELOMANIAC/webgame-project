import type { MarketAuctionListing, MarketListingStatus } from "@webgame/types";

export type ListingStatusSnapshot = Pick<MarketAuctionListing, "id" | "status">;

/**
 * 이전 폴링에서 ACTIVE였던 내 거래 매물이 SOLD 또는 EXPIRED로 정산되었는지 판별한다.
 * 낙찰 지급 또는 유찰 반환으로 창고 변경이 발생했을 때만 거래소 창고 쿼리를 무효화하기 위해 사용한다.
 */
export function hasSettledListingTransition(
  prevStatuses: ReadonlyMap<string, MarketListingStatus> | null,
  nextListings: readonly ListingStatusSnapshot[],
): boolean {
  if (!prevStatuses || prevStatuses.size === 0) {
    return false;
  }
  for (const listing of nextListings) {
    if (
      prevStatuses.get(listing.id) === "ACTIVE" &&
      (listing.status === "SOLD" || listing.status === "EXPIRED")
    ) {
      return true;
    }
  }
  return false;
}

export function buildListingStatusMap(
  listings: readonly ListingStatusSnapshot[],
): Map<string, MarketListingStatus> {
  return new Map(listings.map((listing) => [listing.id, listing.status]));
}

export type ListingOutbidSnapshot = Pick<
  MarketAuctionListing,
  "id" | "name" | "status" | "wasOutbid"
>;

export function buildListingOutbidMap(
  listings: readonly Pick<MarketAuctionListing, "id" | "wasOutbid">[],
): Map<string, boolean> {
  return new Map(listings.map((listing) => [listing.id, listing.wasOutbid]));
}

/**
 * 이전 폴링에서 상회 입찰되지 않았던 매물이 ACTIVE 상태에서 wasOutbid=true로 전환된 목록을 반환한다.
 */
export function findNewlyOutbidListings<T extends ListingOutbidSnapshot>(
  prevOutbidMap: ReadonlyMap<string, boolean> | null,
  nextListings: readonly T[],
): T[] {
  if (!prevOutbidMap || prevOutbidMap.size === 0) {
    return [];
  }
  return nextListings.filter(
    (listing) =>
      listing.status === "ACTIVE" &&
      listing.wasOutbid &&
      prevOutbidMap.get(listing.id) === false,
  );
}
