import type { ItemKind } from "@webgame/types";

export type MarketTab = "AUCTIONS" | "SELL" | "MY_TRADES";
export type MarketCategoryFilter = "ALL" | ItemKind;

export interface MarketSearch {
  q?: string;
  category?: MarketCategoryFilter;
  tab?: MarketTab;
}

export const VALID_MARKET_TABS: readonly MarketTab[] = [
  "AUCTIONS",
  "SELL",
  "MY_TRADES",
];
export const VALID_CATEGORIES: readonly MarketCategoryFilter[] = [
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
