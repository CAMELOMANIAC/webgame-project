import {
  type ItemKind,
  type MarketAuctionListing,
  STAT_LABELS,
  WEAPON_TAG_LABELS,
  type WeaponTag,
} from "@webgame/types";

export type AuctionSortMode =
  | "UNIT_PRICE_ASC"
  | "TOTAL_PRICE_ASC"
  | "ENDS_AT_ASC";

export type MarketTab = "AUCTIONS" | "SELL" | "MY_TRADES";
export type MarketCategoryFilter = "ALL" | ItemKind;

export interface MarketSearch {
  q?: string;
  category?: MarketCategoryFilter;
  tab?: MarketTab;
}

const VALID_MARKET_TABS: readonly MarketTab[] = [
  "AUCTIONS",
  "SELL",
  "MY_TRADES",
];
const VALID_CATEGORIES: readonly MarketCategoryFilter[] = [
  "ALL",
  "EQUIPMENT",
  "CONSUMABLE",
  "MATERIAL",
];

export function validateMarketSearch(
  search: Record<string, unknown>,
): MarketSearch {
  const rawQ = typeof search.q === "string" ? search.q.trim() : "";
  const rawCategory =
    typeof search.category === "string" ? search.category : undefined;
  const rawTab = typeof search.tab === "string" ? search.tab : undefined;

  return {
    q: rawQ.length > 0 ? rawQ : undefined,
    category: VALID_CATEGORIES.includes(rawCategory as MarketCategoryFilter)
      ? (rawCategory as MarketCategoryFilter)
      : undefined,
    tab: VALID_MARKET_TABS.includes(rawTab as MarketTab)
      ? (rawTab as MarketTab)
      : undefined,
  };
}

export interface AuctionItemMetaInput {
  itemKind: ItemKind;
  damage: number;
  weight: number;
}

export function formatAuctionItemMeta(item: AuctionItemMetaInput): string {
  const parts: string[] = [];
  if (item.itemKind === "EQUIPMENT" && item.damage > 0) {
    parts.push(`${STAT_LABELS.damage} ${item.damage}`);
  }
  parts.push(`${STAT_LABELS.weight} ${item.weight}`);
  return parts.join(" · ");
}

export function resolveAuctionTagLabels(tags: readonly WeaponTag[]): string[] {
  return tags
    .map((tag) => WEAPON_TAG_LABELS[tag] ?? tag)
    .filter((label) => label.length > 0);
}

export function resolveListingTotalPrice(
  listing: Pick<MarketAuctionListing, "currentBid" | "startingBid">,
): number {
  return listing.currentBid ?? listing.startingBid;
}

export function resolveListingUnitPrice(
  listing: Pick<
    MarketAuctionListing,
    "currentBid" | "startingBid" | "quantity"
  >,
): number {
  return resolveListingTotalPrice(listing) / Math.max(1, listing.quantity);
}

export function sortMarketListings<
  T extends Pick<
    MarketAuctionListing,
    "id" | "currentBid" | "startingBid" | "quantity" | "endsAt"
  >,
>(listings: readonly T[], sortMode: AuctionSortMode): T[] {
  return [...listings].sort((a, b) => {
    if (sortMode === "UNIT_PRICE_ASC") {
      const unitDiff = resolveListingUnitPrice(a) - resolveListingUnitPrice(b);
      if (unitDiff !== 0) return unitDiff;
      const totalDiff =
        resolveListingTotalPrice(a) - resolveListingTotalPrice(b);
      if (totalDiff !== 0) return totalDiff;
    } else if (sortMode === "TOTAL_PRICE_ASC") {
      const totalDiff =
        resolveListingTotalPrice(a) - resolveListingTotalPrice(b);
      if (totalDiff !== 0) return totalDiff;
      const unitDiff = resolveListingUnitPrice(a) - resolveListingUnitPrice(b);
      if (unitDiff !== 0) return unitDiff;
    }
    const endsDiff = Date.parse(a.endsAt) - Date.parse(b.endsAt);
    if (Number.isFinite(endsDiff) && endsDiff !== 0) return endsDiff;
    return a.id.localeCompare(b.id);
  });
}

export interface BidSheetValidation {
  invalid: boolean;
  label: string;
}

export function getBidSheetValidation(
  parsedBid: number,
  minNextBid: number,
  credits: number,
  isRebid: boolean,
): BidSheetValidation {
  if (!Number.isFinite(parsedBid) || parsedBid < minNextBid) {
    return {
      invalid: true,
      label: `최소 ${minNextBid.toLocaleString()} CR`,
    };
  }
  if (credits < parsedBid) {
    return {
      invalid: true,
      label: "크레딧 부족",
    };
  }
  return {
    invalid: false,
    label: `${parsedBid.toLocaleString()} CR ${isRebid ? "재입찰하기" : "입찰하기"}`,
  };
}
