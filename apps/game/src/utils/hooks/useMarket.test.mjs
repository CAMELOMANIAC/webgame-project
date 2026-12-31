import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import {
  getCatalogItemById,
  getItemKind,
  hydrateMarketAuctionListing,
  hydrateMarketAuctionsResponse,
} from "@webgame/types";

import {
  canBuyoutListing,
  resolveBuyoutBalance,
  sortMarketListings,
  validateMarketSearch,
} from "../marketListing.ts";
import {
  buildListingOutbidMap,
  buildListingStatusMap,
  findNewlyOutbidListings,
  hasSettledListingTransition,
} from "../marketSettlement.ts";

describe("hasSettledListingTransition", () => {
  test("초기 로드(이전 스냅샷 없음)에서는 정산 전환으로 판단하지 않는다", () => {
    assert.equal(
      hasSettledListingTransition(null, [
        { id: "l-1", status: "SOLD" },
        { id: "l-2", status: "EXPIRED" },
      ]),
      false,
    );
    assert.equal(
      hasSettledListingTransition(new Map(), [{ id: "l-1", status: "SOLD" }]),
      false,
    );
  });

  test("ACTIVE 상태였던 매물이 SOLD 또는 EXPIRED로 바뀌면 true를 반환한다", () => {
    const prev = buildListingStatusMap([
      { id: "l-1", status: "ACTIVE" },
      { id: "l-2", status: "ACTIVE" },
    ]);

    assert.equal(
      hasSettledListingTransition(prev, [
        { id: "l-1", status: "SOLD" },
        { id: "l-2", status: "ACTIVE" },
      ]),
      true,
    );

    assert.equal(
      hasSettledListingTransition(prev, [
        { id: "l-1", status: "ACTIVE" },
        { id: "l-2", status: "EXPIRED" },
      ]),
      true,
    );
  });

  test("ACTIVE 유지·CANCELLED·이미 정산된 매물 유지 시 false를 반환한다", () => {
    const prev = buildListingStatusMap([
      { id: "l-1", status: "ACTIVE" },
      { id: "l-2", status: "SOLD" },
    ]);

    assert.equal(
      hasSettledListingTransition(prev, [
        { id: "l-1", status: "ACTIVE" },
        { id: "l-2", status: "SOLD" },
      ]),
      false,
    );

    assert.equal(
      hasSettledListingTransition(prev, [
        { id: "l-1", status: "CANCELLED" },
        { id: "l-2", status: "SOLD" },
      ]),
      false,
    );
  });
});

describe("거래소 폴링·창고 쿼리 분리 회귀 검증", () => {
  test("MarketScreen은 useMarket 대신 조건부 폴링 useMarketAuctions와 비폴링 useMarketStash, 가시성 인식 만료 스케줄러를 사용한다", () => {
    const marketScreenSource = readFileSync(
      new URL("../../routes/base/market.tsx", import.meta.url),
      "utf8",
    );
    const marketHookSource = readFileSync(
      new URL("./useMarket.ts", import.meta.url),
      "utf8",
    );

    assert.match(
      marketScreenSource,
      /useMarketAuctions\(\{\s*poll:\s*\(data\)\s*=>\s*shouldPollMarketAuctions\(tab,\s*data\),?\s*\}\)/,
    );
    assert.match(marketScreenSource, /scheduleMarketExpiryRefetch\(/);
    assert.doesNotMatch(
      marketScreenSource,
      /window\.setTimeout\(/,
      "MarketScreen은 원시 window.setTimeout 대신 가시성 인식 만료 스케줄러를 사용해야 한다",
    );
    assert.match(marketScreenSource, /useMarketStash\(\)/);
    assert.doesNotMatch(marketScreenSource, /\buseMarket\(/);
    assert.match(marketScreenSource, /hasSettledListingTransition/);
    assert.match(marketScreenSource, /marketStashQueryKey/);

    assert.match(marketHookSource, /resolveMarketPollInterval/);
    assert.match(marketHookSource, /\/market\/auctions/);
    assert.match(marketHookSource, /hydrateMarketAuctionsResponse/);
    assert.match(marketHookSource, /\/market\/stash/);
    assert.match(
      marketHookSource,
      /export function useMarketStash\(\)[\s\S]*?staleTime:\s*Infinity/,
    );
    const stashHookMatch = marketHookSource.match(
      /export function useMarketStash\(\)[\s\S]*?\n\}/,
    );
    assert.ok(stashHookMatch, "useMarketStash 함수 정의를 찾을 수 있어야 한다");
    assert.doesNotMatch(
      stashHookMatch[0],
      /refetchInterval/,
      "useMarketStash는 폴링(refetchInterval)을 설정하지 않아야 한다",
    );
  });
});

describe("sortMarketListings", () => {
  const listings = [
    {
      id: "l-bulk-cheap-unit",
      startingBid: 300,
      currentBid: null,
      quantity: 5, // 단가 60, 총액 300
      endsAt: "2026-01-01T00:05:00.000Z",
    },
    {
      id: "l-single-cheap-total",
      startingBid: 100,
      currentBid: null,
      quantity: 1, // 단가 100, 총액 100
      endsAt: "2026-01-01T00:04:00.000Z",
    },
    {
      id: "l-soonest",
      startingBid: 500,
      currentBid: 600,
      quantity: 2, // 단가 300, 총액 600
      endsAt: "2026-01-01T00:01:00.000Z",
    },
  ];

  test("UNIT_PRICE_ASC는 단가 오름차순으로 정렬한다", () => {
    const sorted = sortMarketListings(listings, "UNIT_PRICE_ASC");
    assert.deepEqual(
      sorted.map((item) => item.id),
      ["l-bulk-cheap-unit", "l-single-cheap-total", "l-soonest"],
    );
  });

  test("즉시 구매가 가능하면 화면에 보이는 즉시 구매가로 정렬한다", () => {
    const base = {
      currentBid: null,
      quantity: 1,
      isMine: false,
      endsAt: "2026-01-01T00:05:00.000Z",
    };
    const sorted = sortMarketListings(
      [
        { ...base, id: "low-start", startingBid: 30, buyoutPrice: 60 },
        { ...base, id: "low-buyout", startingBid: 40, buyoutPrice: 45 },
        { ...base, id: "bid-only", startingBid: 50, buyoutPrice: null },
        {
          ...base,
          id: "bid-over",
          startingBid: 10,
          currentBid: 70,
          buyoutPrice: 20,
        },
      ],
      "TOTAL_PRICE_ASC",
    );
    assert.deepEqual(
      sorted.map((item) => item.id),
      ["low-buyout", "bid-only", "low-start", "bid-over"],
    );
  });

  test("즉시 구매 가능 여부와 최고 입찰자 환불을 반영한 잔액을 계산한다", () => {
    const listing = { buyoutPrice: 60, currentBid: 50, isMine: false };
    assert.equal(canBuyoutListing(listing), true);
    assert.equal(canBuyoutListing({ ...listing, isMine: true }), false);
    assert.equal(canBuyoutListing({ ...listing, currentBid: 60 }), false);
    assert.deepEqual(
      resolveBuyoutBalance({ ...listing, isHighestBidder: true }, 20),
      { refund: 50, remaining: 10 },
    );
    assert.deepEqual(
      resolveBuyoutBalance({ ...listing, isHighestBidder: false }, 20),
      { refund: 0, remaining: -40 },
    );
  });

  test("TOTAL_PRICE_ASC는 총액 오름차순으로 정렬한다", () => {
    const sorted = sortMarketListings(listings, "TOTAL_PRICE_ASC");
    assert.deepEqual(
      sorted.map((item) => item.id),
      ["l-single-cheap-total", "l-bulk-cheap-unit", "l-soonest"],
    );
  });

  test("ENDS_AT_ASC는 마감 임박순으로 정렬한다", () => {
    const sorted = sortMarketListings(listings, "ENDS_AT_ASC");
    assert.deepEqual(
      sorted.map((item) => item.id),
      ["l-soonest", "l-single-cheap-total", "l-bulk-cheap-unit"],
    );
  });
});

describe("findNewlyOutbidListings", () => {
  test("이전 폴링에서 wasOutbid=false였던 ACTIVE 매물이 true로 전환된 경우만 감지한다", () => {
    const prev = buildListingOutbidMap([
      { id: "l-1", wasOutbid: false },
      { id: "l-2", wasOutbid: true },
      { id: "l-3", wasOutbid: false },
    ]);

    const detected = findNewlyOutbidListings(prev, [
      { id: "l-1", name: "전술 단검", status: "ACTIVE", wasOutbid: true },
      { id: "l-2", name: "이미 상회됨", status: "ACTIVE", wasOutbid: true },
      { id: "l-3", name: "종료된 매물", status: "SOLD", wasOutbid: true },
    ]);

    assert.deepEqual(
      detected.map((item) => item.id),
      ["l-1"],
    );
  });
});

describe("validateMarketSearch", () => {
  test("유효한 q, category, tab 파라미터만 허용하고 공백/잘못된 값은 무시한다", () => {
    assert.deepEqual(
      validateMarketSearch({
        q: "  멸균 생체 젤 ",
        category: "MATERIAL",
        tab: "AUCTIONS",
      }),
      {
        q: "멸균 생체 젤",
        category: "MATERIAL",
        tab: "AUCTIONS",
      },
    );
    assert.deepEqual(
      validateMarketSearch({
        q: "   ",
        category: "INVALID",
        tab: "UNKNOWN",
      }),
      {
        q: undefined,
        category: undefined,
        tab: undefined,
      },
    );
  });
});

describe("hydrateMarketAuctionListing / hydrateMarketAuctionsResponse", () => {
  const baseWire = {
    id: "listing-1",
    weaponMasterId: "wpn_dagger",
    quantity: 2,
    startingBid: 100,
    buyoutPrice: 250,
    currentBid: 120,
    minNextBid: 126,
    bidCount: 1,
    isNpcSeller: false,
    sellerLabel: "생존자A",
    isMine: false,
    isHighestBidder: false,
    wasOutbid: true,
    status: "ACTIVE",
    settledByNpc: false,
    endsAt: "2026-01-01T00:05:00.000Z",
  };

  test("정적 카탈로그 아이템 와이어 응답을 @webgame/types 메타데이터로 정확히 복원한다", () => {
    const catalog = getCatalogItemById("wpn_dagger");
    assert.ok(catalog);

    const hydrated = hydrateMarketAuctionListing(baseWire);
    assert.equal(hydrated.id, baseWire.id);
    assert.equal(hydrated.weaponMasterId, "wpn_dagger");
    assert.equal(hydrated.name, catalog.name);
    assert.equal(hydrated.description, catalog.description);
    assert.equal(hydrated.weight, catalog.weight);
    assert.equal(hydrated.value, catalog.value);
    assert.equal(hydrated.iconKey, catalog.iconKey);
    assert.equal(hydrated.itemKind, getItemKind({ effect: catalog.effect }));
    assert.equal(hydrated.damage, catalog.damage);
    assert.deepEqual(hydrated.tags, [...catalog.tags]);
    assert.equal(hydrated.wasOutbid, true);
    assert.equal(hydrated.minNextBid, 126);
  });

  test("비카탈로그 아이템은 fallbackMeta를 우선 적용해 모든 표시 필드를 복원한다", () => {
    const response = hydrateMarketAuctionsResponse({
      credits: 1500,
      serverTime: "2026-01-01T00:00:00.000Z",
      listings: [
        {
          ...baseWire,
          id: "listing-legacy",
          weaponMasterId: "legacy-custom-relic-99",
          fallbackMeta: {
            name: "구형 유물",
            description: "레거시 DB 전용 아이템",
            weight: 4,
            value: 600,
            iconKey: "legacy-relic",
            itemKind: "EQUIPMENT",
            damage: 18,
            tags: ["MELEE", "TECH"],
          },
        },
      ],
      myListings: [],
    });

    assert.equal(response.credits, 1500);
    assert.equal(response.listings.length, 1);
    const legacy = response.listings[0];
    assert.equal(legacy.name, "구형 유물");
    assert.equal(legacy.description, "레거시 DB 전용 아이템");
    assert.equal(legacy.weight, 4);
    assert.equal(legacy.value, 600);
    assert.equal(legacy.iconKey, "legacy-relic");
    assert.equal(legacy.itemKind, "EQUIPMENT");
    assert.equal(legacy.damage, 18);
    assert.deepEqual(legacy.tags, ["MELEE", "TECH"]);
  });

  test("카탈로그와 fallbackMeta 모두 없는 미지 weaponMasterId도 예외 없이 안전 기본값으로 복원한다", () => {
    const hydrated = hydrateMarketAuctionListing({
      ...baseWire,
      id: "listing-unknown",
      weaponMasterId: "unknown-future-item-id",
    });

    assert.equal(hydrated.name, "unknown-future-item-id");
    assert.equal(hydrated.description, "");
    assert.equal(hydrated.weight, 0);
    assert.equal(hydrated.value, 0);
    assert.equal(hydrated.iconKey, "");
    assert.equal(hydrated.itemKind, "EQUIPMENT");
    assert.equal(hydrated.damage, 0);
    assert.deepEqual(hydrated.tags, []);
  });
});
