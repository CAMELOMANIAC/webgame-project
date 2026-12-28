import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getCatalogItemById,
  NPC_BASE_SUPPLY_ITEM_IDS,
  resolveNpcAutoBuyMaxUnitPrice,
  resolveNpcInstantSellPrice,
  resolveNpcUndercutTriggerUnitPrice,
} from "@webgame/types";
import { createDatabase, marketListings, stashItems, users } from "../db";
import { InventoryError } from "./inventory";
import {
  AUCTION_SETTLEMENT_BATCH_LIMIT,
  AUCTION_SETTLEMENT_CONCURRENCY,
  cancelMarketListing,
  createMarketListing,
  getMarketState,
  instantSellMarketItem,
  placeMarketBid,
  settleExpiredAuctions,
} from "./market";

interface MockStashRow {
  id: string;
  userId: string;
  weaponMasterId: string;
  quantity: number;
}

interface MockWeaponMaster {
  id: string;
  name: string;
  description: string | null;
  weight: number;
  value: number;
  iconKey: string;
  damage: number;
  effect: unknown;
}

function createTestDb() {
  return createDatabase("postgresql://test:test@127.0.0.1:1/webgame_test");
}

function createMockMarketTx(options: {
  credits: number;
  stashRows: MockStashRow[];
  weaponMaster: MockWeaponMaster;
  existingNpcListing?: { id: string } | undefined;
}) {
  const operations: string[] = [];
  const stashUpdates: Array<{ quantity: number }> = [];
  const stashDeletes: number[] = [];
  const insertedListings: Array<Record<string, unknown>> = [];
  const userCreditUpdates: Array<{ credits: number }> = [];
  let weaponMasterLookups = 0;

  const tx = {
    execute: async () => {
      operations.push("lockUserCredits");
      return [{ id: "user-1", credits: options.credits }];
    },
    query: {
      characters: {
        findMany: async () => {
          operations.push("assertUserNotRaiding");
          return [];
        },
      },
      stashItems: {
        findMany: async () => {
          operations.push("stashItems.findMany");
          return options.stashRows.map((row) => ({ ...row }));
        },
      },
      weaponMasters: {
        findFirst: async () => {
          weaponMasterLookups += 1;
          operations.push("weaponMasters.findFirst");
          return {
            value: options.weaponMaster.value,
            name: options.weaponMaster.name,
          };
        },
      },
      marketListings: {
        findFirst: async (args?: { with?: unknown }) => {
          if (args?.with) {
            const first = insertedListings[0];
            if (!first) return undefined;
            const now = new Date();
            return {
              id: "listing-1",
              sellerUserId: first.sellerUserId as string | null,
              isNpcSeller: Boolean(first.isNpcSeller),
              weaponMasterId: first.weaponMasterId as string,
              quantity: first.quantity as number,
              startingBid: first.startingBid as number,
              currentBid: null,
              highestBidderUserId: null,
              bidCount: 0,
              status: "ACTIVE" as const,
              settledByNpc: false,
              endsAt: first.endsAt as Date,
              createdAt: now,
              seller: { nickname: "생존자" },
              weaponMaster: options.weaponMaster,
            };
          }
          return options.existingNpcListing;
        },
      },
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (table === stashItems) {
            operations.push("stashItems.update");
            stashUpdates.push({ quantity: Number(values.quantity) });
          } else if (table === users) {
            operations.push("users.update");
            userCreditUpdates.push({ credits: Number(values.credits) });
          }
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === stashItems) {
          operations.push("stashItems.delete");
          stashDeletes.push(stashDeletes.length + 1);
        }
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === marketListings) {
          operations.push("marketListings.insert");
          insertedListings.push(values);
        }
        return {
          returning: async () => [{ id: "listing-1", ...values }],
        };
      },
    }),
  };

  return {
    tx,
    operations,
    stashUpdates,
    stashDeletes,
    insertedListings,
    userCreditUpdates,
    getWeaponMasterLookups: () => weaponMasterLookups,
  };
}

test("createMarketListing은 removeFromStash로 다중 행 창고를 정리하고 트랜잭션 순서를 유지한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const catalogItemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const catalogItem = getCatalogItemById(catalogItemId)!;
  const mockState = createMockMarketTx({
    credits: 1000,
    stashRows: [
      {
        id: "row-1",
        userId: "user-1",
        weaponMasterId: catalogItemId,
        quantity: 2,
      },
      {
        id: "row-2",
        userId: "user-1",
        weaponMasterId: catalogItemId,
        quantity: 3,
      },
    ],
    weaponMaster: {
      id: catalogItem.id,
      name: catalogItem.name,
      description: catalogItem.description,
      weight: catalogItem.weight,
      value: catalogItem.value,
      iconKey: catalogItem.iconKey,
      damage: catalogItem.damage,
      effect: catalogItem.effect,
    },
  });

  Reflect.set(database.query.marketListings, "findMany", async () => []);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockState.tx),
  );

  const result = await createMarketListing(database, "user-1", {
    weaponMasterId: catalogItemId,
    quantity: 3,
    startingBid: 100,
  });

  assert.equal(result.status, "success");
  assert.equal(result.listing.quantity, 3);
  assert.deepEqual(mockState.stashUpdates, [{ quantity: 2 }]);
  assert.equal(mockState.stashDeletes.length, 1);
  assert.equal(mockState.getWeaponMasterLookups(), 0);
  assert.deepEqual(mockState.operations.slice(0, 6), [
    "lockUserCredits",
    "assertUserNotRaiding",
    "stashItems.findMany",
    "stashItems.update",
    "stashItems.delete",
    "marketListings.insert",
  ]);
});

test("createMarketListing은 수량 부족 시 400 InventoryError를 던지고 상태를 변경하지 않는다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const catalogItemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const catalogItem = getCatalogItemById(catalogItemId)!;
  const mockState = createMockMarketTx({
    credits: 1000,
    stashRows: [
      {
        id: "row-1",
        userId: "user-1",
        weaponMasterId: catalogItemId,
        quantity: 2,
      },
    ],
    weaponMaster: {
      id: catalogItem.id,
      name: catalogItem.name,
      description: catalogItem.description,
      weight: catalogItem.weight,
      value: catalogItem.value,
      iconKey: catalogItem.iconKey,
      damage: catalogItem.damage,
      effect: catalogItem.effect,
    },
  });

  Reflect.set(database.query.marketListings, "findMany", async () => []);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockState.tx),
  );

  await assert.rejects(
    () =>
      createMarketListing(database, "user-1", {
        weaponMasterId: catalogItemId,
        quantity: 3,
        startingBid: 100,
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 400 &&
      error.message === "창고에 경매 등록할 수량이 부족합니다.",
  );

  assert.equal(mockState.stashUpdates.length, 0);
  assert.equal(mockState.stashDeletes.length, 0);
  assert.equal(mockState.insertedListings.length, 0);
  assert.equal(mockState.userCreditUpdates.length, 0);
});

test("createMarketListing은 카탈로그에 없는 아이템의 value를 weaponMasters에서 폴백 조회한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const customWeaponMaster: MockWeaponMaster = {
    id: "custom-non-catalog-item",
    name: "커스텀 유물",
    description: "테스트용 비카탈로그 아이템",
    weight: 1,
    value: 200,
    iconKey: "relic",
    damage: 0,
    effect: null,
  };
  const mockState = createMockMarketTx({
    credits: 1000,
    stashRows: [
      {
        id: "row-1",
        userId: "user-1",
        weaponMasterId: customWeaponMaster.id,
        quantity: 1,
      },
    ],
    weaponMaster: customWeaponMaster,
  });

  Reflect.set(database.query.marketListings, "findMany", async () => []);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockState.tx),
  );

  const highStartingBid =
    resolveNpcUndercutTriggerUnitPrice(customWeaponMaster.value) + 50;
  const result = await createMarketListing(database, "user-1", {
    weaponMasterId: customWeaponMaster.id,
    quantity: 1,
    startingBid: highStartingBid,
  });

  assert.equal(result.status, "success");
  assert.equal(result.npcUndercutSpawned, true);
  assert.equal(mockState.getWeaponMasterLookups(), 1);
  assert.equal(mockState.stashDeletes.length, 1);
  assert.equal(mockState.stashUpdates.length, 0);
  assert.equal(mockState.insertedListings.length, 2);
});

test("instantSellMarketItem은 removeFromStash로 다중 행 창고를 정리하고 크레딧을 정산한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const catalogItemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const catalogItem = getCatalogItemById(catalogItemId)!;
  const mockState = createMockMarketTx({
    credits: 500,
    stashRows: [
      {
        id: "row-1",
        userId: "user-1",
        weaponMasterId: catalogItemId,
        quantity: 2,
      },
      {
        id: "row-2",
        userId: "user-1",
        weaponMasterId: catalogItemId,
        quantity: 3,
      },
    ],
    weaponMaster: {
      id: catalogItem.id,
      name: catalogItem.name,
      description: catalogItem.description,
      weight: catalogItem.weight,
      value: catalogItem.value,
      iconKey: catalogItem.iconKey,
      damage: catalogItem.damage,
      effect: catalogItem.effect,
    },
  });

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockState.tx),
  );

  const result = await instantSellMarketItem(database, "user-1", {
    weaponMasterId: catalogItemId,
    quantity: 4,
  });

  const expectedUnitPrice = resolveNpcInstantSellPrice(catalogItem.value);
  const expectedTotalPrice = expectedUnitPrice * 4;

  assert.equal(result.status, "success");
  assert.equal(result.credits, 500 + expectedTotalPrice);
  assert.deepEqual(result.soldItem, {
    weaponMasterId: catalogItemId,
    name: catalogItem.name,
    quantity: 4,
    unitPrice: expectedUnitPrice,
    totalPrice: expectedTotalPrice,
  });
  assert.deepEqual(mockState.stashUpdates, [{ quantity: 1 }]);
  assert.equal(mockState.stashDeletes.length, 1);
  assert.deepEqual(mockState.userCreditUpdates, [
    { credits: 500 + expectedTotalPrice },
  ]);
  assert.equal(mockState.getWeaponMasterLookups(), 0);
  assert.deepEqual(mockState.operations, [
    "lockUserCredits",
    "assertUserNotRaiding",
    "stashItems.findMany",
    "stashItems.update",
    "stashItems.delete",
    "users.update",
  ]);
});

test("instantSellMarketItem은 수량 부족 시 400 InventoryError를 던지고 상태를 변경하지 않는다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const catalogItemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const catalogItem = getCatalogItemById(catalogItemId)!;
  const mockState = createMockMarketTx({
    credits: 500,
    stashRows: [
      {
        id: "row-1",
        userId: "user-1",
        weaponMasterId: catalogItemId,
        quantity: 1,
      },
    ],
    weaponMaster: {
      id: catalogItem.id,
      name: catalogItem.name,
      description: catalogItem.description,
      weight: catalogItem.weight,
      value: catalogItem.value,
      iconKey: catalogItem.iconKey,
      damage: catalogItem.damage,
      effect: catalogItem.effect,
    },
  });

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockState.tx),
  );

  await assert.rejects(
    () =>
      instantSellMarketItem(database, "user-1", {
        weaponMasterId: catalogItemId,
        quantity: 2,
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 400 &&
      error.message === "창고에 매각할 수량이 부족합니다.",
  );

  assert.equal(mockState.stashUpdates.length, 0);
  assert.equal(mockState.stashDeletes.length, 0);
  assert.equal(mockState.userCreditUpdates.length, 0);
});

test("instantSellMarketItem은 카탈로그에 없는 아이템의 value와 name을 weaponMasters에서 폴백 조회한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const customWeaponMaster: MockWeaponMaster = {
    id: "custom-non-catalog-sell-item",
    name: "고대 부품",
    description: "테스트용 비카탈로그 매각 아이템",
    weight: 2,
    value: 350,
    iconKey: "part",
    damage: 0,
    effect: null,
  };
  const mockState = createMockMarketTx({
    credits: 200,
    stashRows: [
      {
        id: "row-1",
        userId: "user-1",
        weaponMasterId: customWeaponMaster.id,
        quantity: 2,
      },
    ],
    weaponMaster: customWeaponMaster,
  });

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockState.tx),
  );

  const result = await instantSellMarketItem(database, "user-1", {
    weaponMasterId: customWeaponMaster.id,
    quantity: 2,
  });

  const expectedUnitPrice = resolveNpcInstantSellPrice(
    customWeaponMaster.value,
  );
  const expectedTotalPrice = expectedUnitPrice * 2;

  assert.equal(result.status, "success");
  assert.equal(result.credits, 200 + expectedTotalPrice);
  assert.deepEqual(result.soldItem, {
    weaponMasterId: customWeaponMaster.id,
    name: customWeaponMaster.name,
    quantity: 2,
    unitPrice: expectedUnitPrice,
    totalPrice: expectedTotalPrice,
  });
  assert.equal(mockState.getWeaponMasterLookups(), 1);
  assert.equal(mockState.stashDeletes.length, 1);
  assert.equal(mockState.stashUpdates.length, 0);
  assert.deepEqual(mockState.operations, [
    "lockUserCredits",
    "assertUserNotRaiding",
    "stashItems.findMany",
    "stashItems.delete",
    "weaponMasters.findFirst",
    "users.update",
  ]);
});

test("getMarketState는 정산·NPC 보충 쓰기 없이 5개 읽기 쿼리를 병렬 실행한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  let transactionCalls = 0;
  Reflect.set(database, "transaction", async () => {
    transactionCalls += 1;
    throw new Error("getMarketState must not open a transaction");
  });

  let inFlight = 0;
  let maxConcurrent = 0;
  let marketFindManyCalls = 0;
  let activeWhereCaptured: unknown;

  const trackParallel = async <T>(fn: () => T): Promise<T> => {
    inFlight += 1;
    maxConcurrent = Math.max(maxConcurrent, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 10));
    inFlight -= 1;
    return fn();
  };

  Reflect.set(database.query.users, "findFirst", async () =>
    trackParallel(() => ({ id: "user-1", credits: 1234 })),
  );
  Reflect.set(
    database.query.marketListings,
    "findMany",
    async (args?: { where?: unknown; limit?: number }) =>
      trackParallel(() => {
        marketFindManyCalls += 1;
        if (args?.limit === 120) {
          activeWhereCaptured = args.where;
        }
        return [];
      }),
  );
  Reflect.set(database.query.stashItems, "findMany", async () =>
    trackParallel(() => []),
  );

  const state = await getMarketState(database, "user-1");

  assert.equal(state.credits, 1234);
  assert.equal(transactionCalls, 0);
  assert.equal(marketFindManyCalls, 3);
  assert.equal(
    maxConcurrent,
    5,
    "5개 독립 읽기 쿼리가 Promise.all로 동시 실행되어야 한다",
  );
  assert.ok(activeWhereCaptured, "활성 매물 조회 where 조건이 존재해야 한다");
});

test("getMarketState는 판매자·입찰자 매물이 겹쳐도 중복 없이 updatedAt 내림차순 최대 30건을 반환한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const catalogItemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const catalogItem = getCatalogItemById(catalogItemId)!;
  const weaponMaster: MockWeaponMaster = {
    id: catalogItem.id,
    name: catalogItem.name,
    description: catalogItem.description,
    weight: catalogItem.weight,
    value: catalogItem.value,
    iconKey: catalogItem.iconKey,
    damage: catalogItem.damage,
    effect: catalogItem.effect,
  };

  const baseMs = Date.UTC(2026, 0, 1, 0, 0, 0);
  const makeRow = (
    id: string,
    updatedOffsetSec: number,
    overrides: Partial<{
      sellerUserId: string | null;
      highestBidderUserId: string | null;
    }> = {},
  ) => ({
    id,
    sellerUserId: overrides.sellerUserId ?? "user-1",
    isNpcSeller: false,
    weaponMasterId: catalogItemId,
    quantity: 1,
    startingBid: 100,
    currentBid: 120,
    highestBidderUserId: overrides.highestBidderUserId ?? null,
    bidCount: 1,
    status: "ACTIVE" as const,
    settledByNpc: false,
    endsAt: new Date(baseMs + 3_600_000),
    createdAt: new Date(baseMs),
    updatedAt: new Date(baseMs + updatedOffsetSec * 1_000),
    seller: { nickname: "생존자" },
    weaponMaster,
  });

  // 판매자 매물 20건(짝수 초 100..62) + 중복 매물 2건(초 99, 95)
  const sellerRows = [
    makeRow("dup-high", 99, {
      sellerUserId: "user-1",
      highestBidderUserId: "user-1",
    }),
    makeRow("dup-mid", 95, {
      sellerUserId: "user-1",
      highestBidderUserId: "user-1",
    }),
    ...Array.from({ length: 20 }, (_, i) =>
      makeRow(`seller-${i}`, 100 - i * 2, {
        sellerUserId: "user-1",
        highestBidderUserId: "other-user",
      }),
    ),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  // 입찰자 매물 20건(홀수 초 97..59) + 동일한 중복 매물 2건(초 99, 95)
  const bidderRows = [
    makeRow("dup-high", 99, {
      sellerUserId: "user-1",
      highestBidderUserId: "user-1",
    }),
    makeRow("dup-mid", 95, {
      sellerUserId: "user-1",
      highestBidderUserId: "user-1",
    }),
    ...Array.from({ length: 20 }, (_, i) =>
      makeRow(`bidder-${i}`, 97 - i * 2, {
        sellerUserId: "other-seller",
        highestBidderUserId: "user-1",
      }),
    ),
  ].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

  let callIndex = 0;
  Reflect.set(database.query.users, "findFirst", async () => ({
    id: "user-1",
    credits: 500,
  }));
  Reflect.set(database.query.marketListings, "findMany", async () => {
    const idx = callIndex;
    callIndex += 1;
    if (idx === 0) return [];
    if (idx === 1) return sellerRows;
    return bidderRows;
  });
  Reflect.set(database.query.stashItems, "findMany", async () => []);

  const state = await getMarketState(database, "user-1");

  const expectedIds = [
    ...new Map(
      [...sellerRows, ...bidderRows].map((row) => [row.id, row]),
    ).values(),
  ]
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, 30)
    .map((row) => row.id);

  assert.equal(state.myListings.length, 30);
  assert.equal(
    new Set(state.myListings.map((item) => item.id)).size,
    30,
    "중복 매물이 제거되어야 한다",
  );
  assert.deepEqual(
    state.myListings.map((item) => item.id),
    expectedIds,
    "updatedAt 내림차순 상위 30건 순서가 정확히 일치해야 한다",
  );
});

test("createMarketListing·placeMarketBid·cancelMarketListing은 동기 정산을 호출하지 않으며 cancelMarketListing은 만료 매물을 409로 거부한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  let expiredScanCalls = 0;
  Reflect.set(database.query.marketListings, "findFirst", async () => {
    expiredScanCalls += 1;
    return { id: "expired-1" };
  });
  Reflect.set(database.query.marketListings, "findMany", async () => {
    expiredScanCalls += 1;
    return [{ id: "expired-1" }];
  });

  const past = new Date(Date.now() - 10_000);
  const expiredListing = {
    id: "listing-expired",
    sellerUserId: "user-1",
    isNpcSeller: false,
    weaponMasterId: NPC_BASE_SUPPLY_ITEM_IDS[0]!,
    quantity: 1,
    startingBid: 100,
    currentBid: null,
    highestBidderUserId: null,
    bidCount: 0,
    status: "ACTIVE" as const,
    settledByNpc: false,
    endsAt: past,
    createdAt: new Date(Date.now() - 60_000),
    seller: { nickname: "판매자" },
    weaponMaster: {
      id: NPC_BASE_SUPPLY_ITEM_IDS[0]!,
      name: "단검",
      description: "",
      weight: 1,
      value: 100,
      iconKey: "WEAPON",
      damage: 10,
      effect: null,
    },
  };

  let activeUserId = "user-1";
  const mockTx = {
    execute: async () => [{ id: activeUserId, credits: 1000 }],
    query: {
      marketListings: {
        findFirst: async () => expiredListing,
      },
    },
    update: () => {
      throw new Error("만료 매물은 수정되지 않아야 한다");
    },
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  await assert.rejects(
    () => cancelMarketListing(database, "user-1", expiredListing.id),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 409 &&
      error.code === "MARKET_LISTING_CLOSED",
  );

  activeUserId = "user-2";
  await assert.rejects(
    () =>
      placeMarketBid(database, "user-2", expiredListing.id, { amount: 150 }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 409 &&
      error.code === "MARKET_LISTING_CLOSED",
  );

  assert.equal(
    expiredScanCalls,
    0,
    "HTTP 경로에서 settleExpiredAuctions가 호출되지 않아야 한다",
  );
});

test("settleExpiredAuctions는 FOR UPDATE SKIP LOCKED로 선점하며 4가지 정산 분기를 모두 유지한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const itemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const item = getCatalogItemById(itemId)!;
  const autoBuyMax = resolveNpcAutoBuyMaxUnitPrice(item.value);
  const now = new Date();
  const past = new Date(now.getTime() - 5_000);

  const listings = [
    // 1. 최고 입찰자 존재 -> 낙찰자 창고 지급 + 판매자 크레딧 정산
    {
      id: "listing-bidder",
      sellerUserId: "seller-1",
      isNpcSeller: false,
      weaponMasterId: itemId,
      quantity: 1,
      startingBid: 50,
      currentBid: 200,
      highestBidderUserId: "bidder-1",
      bidCount: 1,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
      createdAt: past,
      weaponMaster: { value: item.value },
    },
    // 2. 무입찰 + 유저 매물 + 시작가 <= 기준가 -> NPC 자동 매입
    {
      id: "listing-npc-autobuy",
      sellerUserId: "seller-2",
      isNpcSeller: false,
      weaponMasterId: itemId,
      quantity: 1,
      startingBid: autoBuyMax,
      currentBid: null,
      highestBidderUserId: null,
      bidCount: 0,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
      createdAt: past,
      weaponMaster: { value: item.value },
    },
    // 3. 무입찰 + 고가 유저 매물 -> 유찰 후 판매자 창고 반환
    {
      id: "listing-high-return",
      sellerUserId: "seller-3",
      isNpcSeller: false,
      weaponMasterId: itemId,
      quantity: 2,
      startingBid: autoBuyMax * 2 + 100,
      currentBid: null,
      highestBidderUserId: null,
      bidCount: 0,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
      createdAt: past,
      weaponMaster: { value: item.value },
    },
    // 4. 무입찰 + NPC 매물 -> 만료 처리
    {
      id: "listing-npc-expire",
      sellerUserId: null,
      isNpcSeller: true,
      weaponMasterId: itemId,
      quantity: 1,
      startingBid: 100,
      currentBid: null,
      highestBidderUserId: null,
      bidCount: 0,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
      createdAt: past,
      weaponMaster: { value: item.value },
    },
  ];

  const queue = [...listings];
  const skipLockedCalls: Array<{ strength: string; skipLocked?: boolean }> = [];
  const listingUpdates: Array<Record<string, unknown>> = [];
  const userCreditUpdates: Array<{ credits: number }> = [];
  const stashInserts: Array<Record<string, unknown>> = [];

  Reflect.set(database.query.marketListings, "findFirst", async () => ({
    id: queue[0]?.id ?? "none",
  }));

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      let claimed: (typeof listings)[number] | undefined;
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: () => ({
                  for: async (
                    strength: string,
                    config?: { skipLocked?: boolean },
                  ) => {
                    skipLockedCalls.push({
                      strength,
                      skipLocked: config?.skipLocked,
                    });
                    claimed = queue.shift();
                    return claimed ? [{ id: claimed.id }] : [];
                  },
                }),
              }),
            }),
          }),
        }),
        execute: async () => [
          { id: claimed?.sellerUserId ?? "bidder-1", credits: 100 },
        ],
        query: {
          marketListings: {
            findFirst: async () => claimed,
          },
          stashItems: {
            findMany: async () => [],
          },
        },
        insert: (table: unknown) => ({
          values: async (values: Record<string, unknown>) => {
            if (table === stashItems) {
              stashInserts.push(values);
            }
          },
        }),
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: async () => {
              if (table === marketListings) {
                listingUpdates.push(values);
              } else if (table === users) {
                userCreditUpdates.push({ credits: Number(values.credits) });
              }
            },
          }),
        }),
      };
      return cb(tx);
    },
  );

  const settled = await settleExpiredAuctions(database, now);

  assert.equal(settled, 4);
  // 4건 정산 + 워커별 빈 선점(종료)까지 FOR UPDATE SKIP LOCKED 호출
  assert.equal(skipLockedCalls.length, 4 + AUCTION_SETTLEMENT_CONCURRENCY);
  for (const call of skipLockedCalls) {
    assert.equal(call.strength, "update");
    assert.equal(call.skipLocked, true);
  }
  const sortUpdates = (rows: Array<Record<string, unknown>>) =>
    [...rows].sort((a, b) =>
      JSON.stringify(a).localeCompare(JSON.stringify(b)),
    );
  assert.deepEqual(
    sortUpdates(listingUpdates),
    sortUpdates([
      { status: "SOLD", settledByNpc: false },
      { status: "SOLD", currentBid: autoBuyMax, settledByNpc: true },
      { status: "EXPIRED", settledByNpc: false },
      { status: "EXPIRED", settledByNpc: false },
    ]),
  );
  assert.equal(stashInserts.length, 2);
  assert.deepEqual(stashInserts.map((entry) => entry.userId).sort(), [
    "bidder-1",
    "seller-3",
  ]);
  assert.equal(userCreditUpdates.length, 2);
});

test("settleExpiredAuctions는 제한된 병렬 워커로 배치 상한 내에서 정산하고 개별 매물 오류를 격리한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const itemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const item = getCatalogItemById(itemId)!;
  const now = new Date();
  const past = new Date(now.getTime() - 5_000);

  // 배치 상한(50)보다 많은 60건의 만료 매물 중 2건에서 오류를 주입한다.
  const totalListings = AUCTION_SETTLEMENT_BATCH_LIMIT + 10;
  const failingIds = new Set(["listing-3", "listing-17"]);
  const queue = Array.from({ length: totalListings }, (_, index) => ({
    id: `listing-${index}`,
    sellerUserId: null,
    isNpcSeller: true,
    weaponMasterId: itemId,
    quantity: 1,
    startingBid: 100,
    currentBid: null,
    highestBidderUserId: null,
    bidCount: 0,
    status: "ACTIVE" as const,
    settledByNpc: false,
    endsAt: past,
    createdAt: past,
    weaponMaster: { value: item.value },
  }));

  let inFlight = 0;
  let maxConcurrent = 0;
  const settledIds: string[] = [];
  const loggedErrors: string[] = [];
  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    loggedErrors.push(args.map(String).join(" "));
  };
  t.after(() => {
    console.error = originalConsoleError;
  });

  Reflect.set(database.query.marketListings, "findFirst", async () => ({
    id: queue[0]?.id ?? "none",
  }));

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      try {
        let claimed: (typeof queue)[number] | undefined;
        const tx = {
          select: () => ({
            from: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    for: async () => {
                      await new Promise((resolve) => setTimeout(resolve, 4));
                      claimed = queue.shift();
                      return claimed ? [{ id: claimed.id }] : [];
                    },
                  }),
                }),
              }),
            }),
          }),
          execute: async () => [],
          query: {
            marketListings: {
              findFirst: async () => {
                if (claimed && failingIds.has(claimed.id)) {
                  throw new Error(`simulated failure for ${claimed.id}`);
                }
                return claimed;
              },
            },
            stashItems: {
              findMany: async () => [],
            },
          },
          update: () => ({
            set: () => ({
              where: async () => {
                if (claimed) {
                  settledIds.push(claimed.id);
                }
              },
            }),
          }),
        };
        return await cb(tx);
      } finally {
        inFlight -= 1;
      }
    },
  );

  const settledCount = await settleExpiredAuctions(database, now);

  assert.equal(settledCount, AUCTION_SETTLEMENT_BATCH_LIMIT - failingIds.size);
  assert.equal(
    settledIds.length,
    AUCTION_SETTLEMENT_BATCH_LIMIT - failingIds.size,
  );
  assert.equal(queue.length, totalListings - AUCTION_SETTLEMENT_BATCH_LIMIT);
  assert.equal(
    maxConcurrent,
    AUCTION_SETTLEMENT_CONCURRENCY,
    `동시 실행 워커 수는 AUCTION_SETTLEMENT_CONCURRENCY(${AUCTION_SETTLEMENT_CONCURRENCY})로 제한되어야 한다`,
  );
  assert.equal(loggedErrors.length, failingIds.size);
  for (const failedId of failingIds) {
    assert.ok(
      loggedErrors.some((msg) => msg.includes(`listing=${failedId}`)),
      `실패한 매물(${failedId}) 로그가 기록되어야 한다`,
    );
  }
});
