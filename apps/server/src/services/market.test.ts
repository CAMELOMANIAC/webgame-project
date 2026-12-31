import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ALL_CATALOG_ITEMS,
  getCatalogItemById,
  NPC_BASE_SUPPLY_ITEM_IDS,
  resolveNpcAutoBuyMaxUnitPrice,
  resolveNpcInstantSellPrice,
  resolveNpcUndercutTriggerUnitPrice,
} from "@webgame/types";
import {
  closeDb,
  createDatabase,
  marketBids,
  marketListings,
  stashItems,
  users,
} from "../db";
import { InventoryError } from "./inventory";
import {
  AUCTION_SETTLEMENT_BATCH_LIMIT,
  AUCTION_SETTLEMENT_CONCURRENCY,
  buyoutMarketListing,
  cancelMarketListing,
  createMarketListing,
  ensureNpcBaseSupplyListings,
  getMarketAuctions,
  getMarketStash,
  getMarketState,
  instantSellMarketItem,
  instantSellMarketItemsBulk,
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
  t.after(() => closeDb(database));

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
  t.after(() => closeDb(database));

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
  t.after(() => closeDb(database));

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
  t.after(() => closeDb(database));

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
  t.after(() => closeDb(database));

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
  t.after(() => closeDb(database));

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
  t.after(() => closeDb(database));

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
  Reflect.set(database.query.marketBids, "findMany", async () =>
    trackParallel(() => []),
  );
  Reflect.set(database, "select", () => ({
    from: () => ({
      where: () => ({
        groupBy: async () => trackParallel(() => []),
      }),
    }),
  }));

  const state = await getMarketState(database, "user-1");

  assert.equal(state.credits, 1234);
  assert.equal(transactionCalls, 0);
  assert.equal(marketFindManyCalls, 3);
  assert.equal(
    maxConcurrent,
    6,
    "6개 독립 읽기 쿼리가 Promise.all로 동시 실행되어야 한다",
  );
  assert.ok(activeWhereCaptured, "활성 매물 조회 where 조건이 존재해야 한다");
});

test("getMarketState는 판매자·입찰자 매물이 겹쳐도 중복 없이 updatedAt 내림차순 최대 30건을 반환한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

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
  Reflect.set(database.query.marketBids, "findMany", async () => []);
  Reflect.set(database, "select", () => ({
    from: () => ({
      where: () => ({
        groupBy: async () => [],
      }),
    }),
  }));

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
  t.after(() => closeDb(database));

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
  t.after(() => closeDb(database));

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
  t.after(() => closeDb(database));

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

test("getMarketAuctions는 카탈로그 아이템에 대해 stashItems·weaponMaster 조인·weaponMasters 조회 없이 경량 응답을 반환한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const catalogItemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const catalogItem = getCatalogItemById(catalogItemId)!;
  const now = new Date();

  let stashQueryCalls = 0;
  let weaponMasterQueryCalls = 0;
  let weaponMasterJoinCalls = 0;

  Reflect.set(database, "select", () => {
    stashQueryCalls += 1;
    throw new Error("getMarketAuctions must not query stashItems via select");
  });
  Reflect.set(database.query.stashItems, "findMany", async () => {
    stashQueryCalls += 1;
    throw new Error("getMarketAuctions must not query stashItems.findMany");
  });
  Reflect.set(database.query.weaponMasters, "findMany", async () => {
    weaponMasterQueryCalls += 1;
    return [];
  });
  Reflect.set(database.query.users, "findFirst", async () => ({
    id: "user-1",
    credits: 2500,
  }));

  let callIdx = 0;
  Reflect.set(
    database.query.marketListings,
    "findMany",
    async (args?: { with?: Record<string, unknown> }) => {
      if (args?.with && "weaponMaster" in args.with) {
        weaponMasterJoinCalls += 1;
      }
      const idx = callIdx;
      callIdx += 1;
      if (idx === 0) {
        return [
          {
            id: "active-1",
            sellerUserId: null,
            isNpcSeller: true,
            weaponMasterId: catalogItemId,
            quantity: 2,
            startingBid: 200,
            currentBid: null,
            highestBidderUserId: null,
            bidCount: 0,
            status: "ACTIVE" as const,
            settledByNpc: false,
            endsAt: new Date(now.getTime() + 60_000),
            createdAt: now,
            updatedAt: now,
            seller: null,
          },
        ];
      }
      return [];
    },
  );
  Reflect.set(database.query.marketBids, "findMany", async () => []);

  const result = await getMarketAuctions(database, "user-1");

  assert.equal(stashQueryCalls, 0);
  assert.equal(weaponMasterJoinCalls, 0);
  assert.equal(weaponMasterQueryCalls, 0);
  assert.equal("stash" in result, false);
  assert.equal(result.credits, 2500);
  assert.equal(result.listings.length, 1);
  assert.equal(result.listings[0]!.name, catalogItem.name);
  assert.equal(result.listings[0]!.value, catalogItem.value);
  assert.equal(result.listings[0]!.iconKey, catalogItem.iconKey);
});

test("getMarketAuctions는 비카탈로그 weaponMasterId가 섞인 경우에만 단일 inArray 배치 폴백 조회로 메타데이터를 채운다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const catalogItemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const legacyItemId = "legacy-custom-relic-01";
  const now = new Date();

  let weaponMasterJoinCalls = 0;
  let weaponMasterBatchCalls = 0;

  Reflect.set(database.query.users, "findFirst", async () => ({
    id: "user-1",
    credits: 1000,
  }));
  Reflect.set(
    database.query.weaponMasters,
    "findMany",
    async (args?: { where?: unknown }) => {
      weaponMasterBatchCalls += 1;
      assert.ok(args?.where, "inArray where 조건이 전달되어야 한다");
      return [
        {
          id: legacyItemId,
          name: "구형 커스텀 유물",
          description: "레거시 DB 전용 아이템",
          weight: 5,
          value: 777,
          iconKey: "legacy-relic",
          damage: 25,
          effect: { itemKind: "EQUIPMENT", tags: ["MELEE", "TECH"] },
        },
      ];
    },
  );

  let callIdx = 0;
  Reflect.set(
    database.query.marketListings,
    "findMany",
    async (args?: { with?: Record<string, unknown> }) => {
      if (args?.with && "weaponMaster" in args.with) {
        weaponMasterJoinCalls += 1;
      }
      const idx = callIdx;
      callIdx += 1;
      if (idx === 0) {
        return [
          {
            id: "listing-catalog",
            sellerUserId: "other-user",
            isNpcSeller: false,
            weaponMasterId: catalogItemId,
            quantity: 1,
            startingBid: 100,
            currentBid: null,
            highestBidderUserId: null,
            bidCount: 0,
            status: "ACTIVE" as const,
            settledByNpc: false,
            endsAt: new Date(now.getTime() + 60_000),
            createdAt: now,
            updatedAt: now,
            seller: { nickname: "생존자A" },
          },
          {
            id: "listing-legacy",
            sellerUserId: "user-1",
            isNpcSeller: false,
            weaponMasterId: legacyItemId,
            quantity: 1,
            startingBid: 500,
            currentBid: null,
            highestBidderUserId: null,
            bidCount: 0,
            status: "ACTIVE" as const,
            settledByNpc: false,
            endsAt: new Date(now.getTime() + 120_000),
            createdAt: now,
            updatedAt: now,
            seller: { nickname: "나" },
          },
        ];
      }
      return [];
    },
  );
  Reflect.set(database.query.marketBids, "findMany", async () => []);

  const result = await getMarketAuctions(database, "user-1");

  assert.equal(weaponMasterJoinCalls, 0);
  assert.equal(weaponMasterBatchCalls, 1);
  assert.equal(result.listings.length, 2);

  const legacyView = result.listings.find((l) => l.id === "listing-legacy");
  assert.ok(legacyView);
  assert.equal(legacyView.name, "구형 커스텀 유물");
  assert.equal(legacyView.description, "레거시 DB 전용 아이템");
  assert.equal(legacyView.weight, 5);
  assert.equal(legacyView.value, 777);
  assert.equal(legacyView.iconKey, "legacy-relic");
  assert.equal(legacyView.damage, 25);
  assert.equal(legacyView.itemKind, "EQUIPMENT");
  assert.deepEqual(legacyView.tags, ["MELEE", "TECH"]);
});

test("getMarketStash는 SQL SUM 집계를 사용하고 quantity <= 0 제외·한국어 이름순 정렬·카탈로그 우선 폴백을 보장한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const idA = "med-bandage"; // 카탈로그
  const idB = "wpn_dagger"; // 카탈로그
  const legacyId = "legacy-custom-mat-01"; // 비카탈로그

  let rawFindManyCalls = 0;
  let selectGroupByCalls = 0;
  let weaponMasterBatchCalls = 0;

  Reflect.set(database.query.stashItems, "findMany", async () => {
    rawFindManyCalls += 1;
    throw new Error("getMarketStash must aggregate in SQL instead of findMany");
  });

  // SQL GROUP BY 결과 시뮬레이션 (다중 행이 합산된 상태 + 0 이하 방어 검증 포함)
  Reflect.set(database, "select", () => ({
    from: (table: unknown) => {
      assert.equal(table, stashItems);
      return {
        where: () => ({
          groupBy: async (col: unknown) => {
            selectGroupByCalls += 1;
            assert.equal(col, stashItems.weaponMasterId);
            return [
              { weaponMasterId: idB, quantity: 5 },
              { weaponMasterId: idA, quantity: 3 },
              { weaponMasterId: "food-energy-bar", quantity: 0 },
              { weaponMasterId: "mat-tape", quantity: -2 },
            ];
          },
        }),
      };
    },
  }));
  Reflect.set(database.query.weaponMasters, "findMany", async () => {
    weaponMasterBatchCalls += 1;
    return [];
  });

  // 1) 카탈로그 전용: weaponMasters 폴백 0회
  const catalogOnly = await getMarketStash(database, "user-1");
  assert.equal(rawFindManyCalls, 0);
  assert.equal(selectGroupByCalls, 1);
  assert.equal(weaponMasterBatchCalls, 0);
  assert.equal(catalogOnly.stash.length, 2);

  const expectedSorted = [getCatalogItemById(idA)!, getCatalogItemById(idB)!]
    .map((c) => c.name)
    .sort((a, b) => a.localeCompare(b, "ko"));
  assert.deepEqual(
    catalogOnly.stash.map((entry) => entry.name),
    expectedSorted,
  );

  // 2) 비카탈로그 아이템 혼합: 단일 inArray 배치 폴백 1회 + 한국어 이름순 정렬
  Reflect.set(database, "select", () => ({
    from: () => ({
      where: () => ({
        groupBy: async () => [
          { weaponMasterId: idB, quantity: 4 },
          { weaponMasterId: legacyId, quantity: 7 },
        ],
      }),
    }),
  }));
  Reflect.set(database.query.weaponMasters, "findMany", async () => {
    weaponMasterBatchCalls += 1;
    return [
      {
        id: legacyId,
        name: "가나다 커스텀 재료",
        description: "비카탈로그 재료",
        weight: 2,
        value: 200,
        iconKey: "legacy-mat",
        damage: 0,
        effect: { type: "MATERIAL", itemKind: "MATERIAL" },
      },
    ];
  });

  const mixed = await getMarketStash(database, "user-1");
  assert.equal(weaponMasterBatchCalls, 1);
  assert.equal(mixed.stash.length, 2);
  assert.equal(mixed.stash[0]!.weaponMasterId, legacyId);
  assert.equal(mixed.stash[0]!.quantity, 7);
  assert.equal(
    mixed.stash[0]!.instantSellPrice,
    resolveNpcInstantSellPrice(200),
  );
  assert.equal(
    mixed.stash[0]!.npcAutoBuyUnitPrice,
    resolveNpcAutoBuyMaxUnitPrice(200),
  );
  assert.equal(mixed.stash[0]!.itemKind, "MATERIAL");
});

test("벤치마크 회귀: 활성 매물 120건·창고 100건 픽스처에서 경매 폴링은 stash 쿼리 0회·weaponMaster 조인 0회이며 응답 JSON 크기를 유의미하게 절감한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const now = new Date();
  const catalogItems = ALL_CATALOG_ITEMS;
  assert.ok(catalogItems.length > 0);

  const activeRows = Array.from({ length: 120 }, (_, i) => {
    const item = catalogItems[i % catalogItems.length]!;
    return {
      id: `bench-listing-${i}`,
      sellerUserId: null,
      isNpcSeller: true,
      weaponMasterId: item.id,
      quantity: 1 + (i % 5),
      startingBid: item.value * (1 + (i % 5)),
      currentBid: null,
      highestBidderUserId: null,
      bidCount: 0,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: new Date(now.getTime() + (i + 1) * 10_000),
      createdAt: now,
      updatedAt: now,
      seller: null,
    };
  });

  // 100개 창고 품목 (카탈로그 아이템 + 고유 비카탈로그 없는 순수 카탈로그 100건 시뮬레이션)
  const aggregatedStashRows = Array.from({ length: 100 }, (_, i) => {
    const item = catalogItems[i % catalogItems.length]!;
    return {
      weaponMasterId: item.id,
      quantity: 1 + (i % 10),
    };
  });

  let totalQueries = 0;
  let stashQueries = 0;
  let weaponMasterJoins = 0;
  let weaponMasterFallbackQueries = 0;

  Reflect.set(database.query.users, "findFirst", async () => {
    totalQueries += 1;
    return { id: "user-bench", credits: 99999 };
  });
  Reflect.set(
    database.query.marketListings,
    "findMany",
    async (args?: { with?: Record<string, unknown>; limit?: number }) => {
      totalQueries += 1;
      if (args?.with && "weaponMaster" in args.with) {
        weaponMasterJoins += 1;
      }
      if (args?.limit === 120) {
        return activeRows;
      }
      return [];
    },
  );
  Reflect.set(database.query.marketBids, "findMany", async () => {
    totalQueries += 1;
    return [];
  });
  Reflect.set(database, "select", () => ({
    from: () => ({
      where: () => ({
        groupBy: async () => {
          totalQueries += 1;
          stashQueries += 1;
          return aggregatedStashRows;
        },
      }),
    }),
  }));
  Reflect.set(database.query.weaponMasters, "findMany", async () => {
    totalQueries += 1;
    weaponMasterFallbackQueries += 1;
    return [];
  });

  // 최적화 후: 15초 폴링 경로 (getMarketAuctions)
  const pollResponse = await getMarketAuctions(database, "user-bench");
  const pollMetrics = {
    totalQueries,
    stashQueries,
    weaponMasterJoins,
    weaponMasterFallbackQueries,
    jsonBytes: Buffer.byteLength(JSON.stringify(pollResponse), "utf8"),
  };

  // 변경 전 동등 응답 크기(기존 GET /market 전체 상태에 창고 100건 포함) 측정
  totalQueries = 0;
  stashQueries = 0;
  weaponMasterJoins = 0;
  weaponMasterFallbackQueries = 0;
  const fullStateResponse = await getMarketState(database, "user-bench");
  const legacyPayloadBytes = Buffer.byteLength(
    JSON.stringify(fullStateResponse),
    "utf8",
  );
  const savedBytes = legacyPayloadBytes - pollMetrics.jsonBytes;
  const reductionRatio = savedBytes / legacyPayloadBytes;

  // 회귀 가드: 최적화 되돌림 시 즉시 실패
  assert.equal(pollMetrics.totalQueries, 5, "폴링당 DB 쿼리는 5회여야 한다");
  assert.equal(
    pollMetrics.stashQueries,
    0,
    "폴링당 stashItems 쿼리는 0회여야 한다",
  );
  assert.equal(
    pollMetrics.weaponMasterJoins,
    0,
    "폴링당 weaponMaster 조인은 0회여야 한다",
  );
  assert.equal(
    pollMetrics.weaponMasterFallbackQueries,
    0,
    "카탈로그 아이템만 있을 때 weaponMasters 폴백 조회는 0회여야 한다",
  );
  assert.equal(
    "stash" in pollResponse,
    false,
    "폴링 응답에 stash 배열이 포함되지 않아야 한다",
  );
  assert.equal(pollResponse.listings.length, 120);
  assert.equal(fullStateResponse.stash.length, 100);
  assert.ok(
    savedBytes > 0 && reductionRatio >= 0.2,
    `응답 JSON 크기가 최소 20% 이상 절감되어야 한다 (before=${legacyPayloadBytes}B, after=${pollMetrics.jsonBytes}B, reduction=${(reductionRatio * 100).toFixed(1)}%)`,
  );
});

test("ensureNpcBaseSupplyListings는 11종의 모든 NPC 보급 매물에 buyoutPrice를 설정한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const insertedBatches: Array<Array<Record<string, unknown>>> = [];
  Reflect.set(database.query.marketListings, "findMany", async () => []);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => [],
        query: {
          marketListings: {
            findMany: async () => [],
          },
        },
        insert: (table: unknown) => ({
          values: (rows: Array<Record<string, unknown>>) => {
            if (table === marketListings) {
              insertedBatches.push(rows);
              return Promise.resolve();
            }
            return {
              onConflictDoNothing: async () => undefined,
            };
          },
        }),
      }),
  );

  const createdCount = await ensureNpcBaseSupplyListings(database);
  assert.equal(createdCount, NPC_BASE_SUPPLY_ITEM_IDS.length);
  assert.equal(insertedBatches.length, 1);
  assert.equal(insertedBatches[0]!.length, 11);
  for (const row of insertedBatches[0]!) {
    assert.equal(typeof row.buyoutPrice, "number");
    assert.equal(row.buyoutPrice, row.startingBid);
    assert.ok((row.buyoutPrice as number) > 0);
  }
});

test("createMarketListing은 buyoutPrice가 startingBid보다 낮으면 400 InventoryError를 던진다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  await assert.rejects(
    () =>
      createMarketListing(database, "user-1", {
        weaponMasterId: NPC_BASE_SUPPLY_ITEM_IDS[0]!,
        quantity: 1,
        startingBid: 200,
        buyoutPrice: 150,
      }),
    (error: unknown) =>
      error instanceof InventoryError && error.statusCode === 400,
  );
});

test("buyoutMarketListing은 MarketListing 우선 잠금 후 기존 최고 입찰자 환불·판매자 정산·창고 지급·SOLD 전환을 수행한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const itemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const item = getCatalogItemById(itemId)!;
  const now = new Date();
  const operations: string[] = [];
  const creditUpdates: Array<{ credits: number }> = [];
  const listingUpdates: Array<Record<string, unknown>> = [];
  const stashInserts: Array<Record<string, unknown>> = [];

  const listingRow = {
    id: "listing-buyout-1",
    sellerUserId: "user-seller",
    isNpcSeller: false,
    weaponMasterId: itemId,
    quantity: 2,
    startingBid: 200,
    buyoutPrice: 500,
    currentBid: 250,
    highestBidderUserId: "user-prev-bidder",
    bidCount: 1,
    status: "ACTIVE" as const,
    settledByNpc: false,
    endsAt: new Date(now.getTime() + 60_000),
    createdAt: now,
    seller: { nickname: "판매자" },
    weaponMaster: {
      id: item.id,
      name: item.name,
      description: item.description,
      weight: item.weight,
      value: item.value,
      iconKey: item.iconKey,
      damage: item.damage,
      effect: item.effect,
    },
  };

  const initialCredits: Record<string, number> = {
    "user-buyer": 1000,
    "user-prev-bidder": 300,
    "user-seller": 400,
  };
  let executeCall = 0;

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => {
          executeCall += 1;
          if (executeCall === 1) {
            operations.push("lockMarketListing");
            return [{ id: listingRow.id }];
          }
          const sortedIds = [
            "user-buyer",
            "user-prev-bidder",
            "user-seller",
          ].sort();
          const uid = sortedIds[executeCall - 2]!;
          operations.push(`lockUser:${uid}`);
          return [{ id: uid, credits: initialCredits[uid] }];
        },
        query: {
          marketListings: {
            findFirst: async () => listingRow,
          },
          characters: {
            findMany: async () => [],
          },
          stashItems: {
            findMany: async () => [],
          },
        },
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: async () => {
              if (table === users) {
                creditUpdates.push({ credits: Number(values.credits) });
              } else if (table === marketListings) {
                listingUpdates.push(values);
              }
            },
          }),
        }),
        insert: (table: unknown) => ({
          values: async (values: Record<string, unknown>) => {
            if (table === stashItems) {
              stashInserts.push(values);
            }
          },
        }),
      }),
  );

  const res = await buyoutMarketListing(database, "user-buyer", listingRow.id);

  assert.equal(res.status, "success");
  assert.equal(res.credits, 500);
  assert.equal(res.listing.status, "SOLD");
  assert.equal(res.listing.buyoutPrice, 500);
  assert.equal(operations[0], "lockMarketListing");
  assert.deepEqual(operations.slice(1), [
    "lockUser:user-buyer",
    "lockUser:user-prev-bidder",
    "lockUser:user-seller",
  ]);
  assert.deepEqual(creditUpdates, [
    { credits: 500 },
    { credits: 550 },
    { credits: 900 },
  ]);
  assert.equal(stashInserts.length, 1);
  assert.equal(listingUpdates[0]?.status, "SOLD");
});

test("getMarketAuctions는 MarketBid 이력으로 상회 입찰된 매물을 myListings에 포함하고 wasOutbid=true를 설정한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const itemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const now = new Date();
  const outbidListing = {
    id: "listing-outbid-1",
    sellerUserId: "other-seller",
    isNpcSeller: false,
    weaponMasterId: itemId,
    quantity: 1,
    startingBid: 100,
    buyoutPrice: 300,
    currentBid: 220,
    highestBidderUserId: "other-bidder",
    bidCount: 2,
    status: "ACTIVE" as const,
    settledByNpc: false,
    endsAt: new Date(now.getTime() + 60_000),
    createdAt: now,
    updatedAt: now,
    seller: { nickname: "판매자" },
  };

  let findManyIdx = 0;
  Reflect.set(database.query.users, "findFirst", async () => ({
    id: "user-1",
    credits: 1000,
  }));
  Reflect.set(database.query.marketListings, "findMany", async () => {
    const idx = findManyIdx;
    findManyIdx += 1;
    if (idx === 0) return [outbidListing];
    return [];
  });
  Reflect.set(database.query.marketBids, "findMany", async () => [
    {
      id: "bid-1",
      listingId: outbidListing.id,
      bidderUserId: "user-1",
      amount: 150,
      createdAt: now,
      listing: outbidListing,
    },
  ]);

  const result = await getMarketAuctions(database, "user-1");

  assert.equal(result.myListings.length, 1);
  assert.equal(result.myListings[0]!.id, outbidListing.id);
  assert.equal(result.myListings[0]!.wasOutbid, true);
  assert.equal(result.myListings[0]!.isHighestBidder, false);
  assert.equal(result.listings[0]!.wasOutbid, true);
});

test("instantSellMarketItemsBulk는 단일 트랜잭션으로 다중 품목을 일괄 매각하고 중복 ID를 합산한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const idA = "med-bandage";
  const idB = "food-energy-bar";
  const itemA = getCatalogItemById(idA)!;
  const itemB = getCatalogItemById(idB)!;

  const stashRows: MockStashRow[] = [
    { id: "r1", userId: "user-1", weaponMasterId: idA, quantity: 5 },
    { id: "r2", userId: "user-1", weaponMasterId: idB, quantity: 3 },
  ];
  let stashFindManyCalls = 0;
  let weaponMasterFindManyCalls = 0;
  let weaponMasterFindFirstCalls = 0;
  const creditUpdates: number[] = [];

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => [{ id: "user-1", credits: 100 }],
        query: {
          characters: { findMany: async () => [] },
          stashItems: {
            findMany: async () => {
              stashFindManyCalls += 1;
              return stashRows.map((r) => ({ ...r }));
            },
          },
          weaponMasters: {
            findMany: async () => {
              weaponMasterFindManyCalls += 1;
              return [];
            },
            findFirst: async () => {
              weaponMasterFindFirstCalls += 1;
              return undefined;
            },
          },
        },
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: async () => {
              if (table === users) {
                creditUpdates.push(Number(values.credits));
              }
            },
          }),
        }),
        delete: () => ({ where: async () => undefined }),
      }),
  );

  const res = await instantSellMarketItemsBulk(database, "user-1", {
    items: [
      { weaponMasterId: idA, quantity: 2 },
      { weaponMasterId: idA, quantity: 3 },
      { weaponMasterId: idB, quantity: 2 },
    ],
  });

  const expectedA = resolveNpcInstantSellPrice(itemA.value) * 5;
  const expectedB = resolveNpcInstantSellPrice(itemB.value) * 2;
  assert.equal(res.status, "success");
  assert.equal(res.soldItems.length, 2);
  assert.equal(res.soldItems[0]!.weaponMasterId, idA);
  assert.equal(res.soldItems[0]!.quantity, 5);
  assert.equal(res.soldItems[1]!.weaponMasterId, idB);
  assert.equal(res.soldItems[1]!.quantity, 2);
  assert.equal(res.totalPrice, expectedA + expectedB);
  assert.equal(res.credits, 100 + expectedA + expectedB);
  assert.deepEqual(creditUpdates, [100 + expectedA + expectedB]);
  assert.equal(stashFindManyCalls, 1);
  assert.equal(weaponMasterFindManyCalls, 0);
  assert.equal(weaponMasterFindFirstCalls, 0);
});

test("instantSellMarketItemsBulk는 20종 혼합 일괄 매각 시 품목 수와 무관하게 O(1) 배치 쿼리만 실행한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const catalogItems = ALL_CATALOG_ITEMS.slice(0, 12);
  assert.equal(catalogItems.length, 12);

  const customMasters: MockWeaponMaster[] = Array.from(
    { length: 8 },
    (_, idx) => ({
      id: `custom-bulk-loot-${idx + 1}`,
      name: `커스텀 전리품 ${idx + 1}`,
      description: null,
      weight: 1,
      value: 150 + idx * 25,
      iconKey: "loot-scrap",
      damage: 0,
      effect: null,
    }),
  );

  const allEntries: Array<{
    weaponMasterId: string;
    name: string;
    value: number;
    stashQty: number;
    sellQty: number;
  }> = [
    ...catalogItems.map((item, idx) => ({
      weaponMasterId: item.id,
      name: item.name,
      value: item.value,
      stashQty: idx % 2 === 0 ? 5 : 3,
      sellQty: idx % 2 === 0 ? 2 : 3, // 부분 매각 + 전량 매각 혼합
    })),
    ...customMasters.map((master, idx) => ({
      weaponMasterId: master.id,
      name: master.name,
      value: master.value,
      stashQty: idx % 2 === 0 ? 4 : 2,
      sellQty: idx % 2 === 0 ? 1 : 2, // 부분 매각 + 전량 매각 혼합
    })),
  ];
  assert.equal(allEntries.length, 20);

  const stashRows: MockStashRow[] = allEntries.map((entry, idx) => ({
    id: `stash-row-${idx + 1}`,
    userId: "user-1",
    weaponMasterId: entry.weaponMasterId,
    quantity: entry.stashQty,
  }));

  const counts = {
    stashFindMany: 0,
    stashUpdate: 0,
    stashDelete: 0,
    weaponMastersFindMany: 0,
    weaponMastersFindFirst: 0,
    usersUpdate: 0,
  };
  const creditUpdates: number[] = [];

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => [{ id: "user-1", credits: 500 }],
        query: {
          characters: { findMany: async () => [] },
          stashItems: {
            findMany: async () => {
              counts.stashFindMany += 1;
              return stashRows.map((row) => ({ ...row }));
            },
          },
          weaponMasters: {
            findMany: async () => {
              counts.weaponMastersFindMany += 1;
              return customMasters.map((master) => ({ ...master }));
            },
            findFirst: async () => {
              counts.weaponMastersFindFirst += 1;
              return undefined;
            },
          },
        },
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: async () => {
              if (table === stashItems) {
                counts.stashUpdate += 1;
              } else if (table === users) {
                counts.usersUpdate += 1;
                creditUpdates.push(Number(values.credits));
              }
            },
          }),
        }),
        delete: (table: unknown) => ({
          where: async () => {
            if (table === stashItems) {
              counts.stashDelete += 1;
            }
          },
        }),
      }),
  );

  const res = await instantSellMarketItemsBulk(database, "user-1", {
    items: allEntries.map((entry) => ({
      weaponMasterId: entry.weaponMasterId,
      quantity: entry.sellQty,
    })),
  });

  let expectedTotal = 0;
  for (let i = 0; i < allEntries.length; i += 1) {
    const entry = allEntries[i]!;
    const unitPrice = resolveNpcInstantSellPrice(entry.value);
    const totalPrice = unitPrice * entry.sellQty;
    expectedTotal += totalPrice;
    assert.deepEqual(res.soldItems[i], {
      weaponMasterId: entry.weaponMasterId,
      name: entry.name,
      quantity: entry.sellQty,
      unitPrice,
      totalPrice,
    });
  }

  assert.equal(res.status, "success");
  assert.equal(res.soldItems.length, 20);
  assert.equal(res.totalPrice, expectedTotal);
  assert.equal(res.credits, 500 + expectedTotal);
  assert.deepEqual(creditUpdates, [500 + expectedTotal]);

  assert.equal(counts.stashFindMany, 1);
  assert.ok(counts.stashUpdate <= 1 && counts.stashUpdate === 1);
  assert.ok(counts.stashDelete <= 1 && counts.stashDelete === 1);
  assert.ok(
    counts.weaponMastersFindMany <= 1 && counts.weaponMastersFindMany === 1,
  );
  assert.equal(counts.weaponMastersFindFirst, 0);
  assert.equal(counts.usersUpdate, 1);
});

test("instantSellMarketItemsBulk는 일부 품목 수량 부족 시 400 오류를 던지고 창고·크레딧을 변경하지 않는다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const idA = "med-bandage";
  const idB = "food-energy-bar";

  const counts = {
    stashFindMany: 0,
    stashUpdate: 0,
    stashDelete: 0,
    weaponMastersFindMany: 0,
    usersUpdate: 0,
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => [{ id: "user-1", credits: 250 }],
        query: {
          characters: { findMany: async () => [] },
          stashItems: {
            findMany: async () => {
              counts.stashFindMany += 1;
              return [
                {
                  id: "r1",
                  userId: "user-1",
                  weaponMasterId: idA,
                  quantity: 5,
                },
                {
                  id: "r2",
                  userId: "user-1",
                  weaponMasterId: idB,
                  quantity: 1,
                },
              ];
            },
          },
          weaponMasters: {
            findMany: async () => {
              counts.weaponMastersFindMany += 1;
              return [];
            },
          },
        },
        update: (table: unknown) => ({
          set: () => ({
            where: async () => {
              if (table === stashItems) counts.stashUpdate += 1;
              if (table === users) counts.usersUpdate += 1;
            },
          }),
        }),
        delete: (table: unknown) => ({
          where: async () => {
            if (table === stashItems) counts.stashDelete += 1;
          },
        }),
      }),
  );

  await assert.rejects(
    () =>
      instantSellMarketItemsBulk(database, "user-1", {
        items: [
          { weaponMasterId: idA, quantity: 3 },
          { weaponMasterId: idB, quantity: 2 },
        ],
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 400 &&
      error.message === "창고에 매각할 수량이 부족합니다.",
  );

  assert.equal(counts.stashFindMany, 1);
  assert.equal(counts.stashUpdate, 0);
  assert.equal(counts.stashDelete, 0);
  assert.equal(counts.weaponMastersFindMany, 0);
  assert.equal(counts.usersUpdate, 0);
});

test("instantSellMarketItemsBulk는 비카탈로그 품목의 마스터가 없으면 404 오류를 던지고 크레딧을 갱신하지 않는다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const missingId = "non-existent-master-item";
  const counts = {
    weaponMastersFindMany: 0,
    weaponMastersFindFirst: 0,
    usersUpdate: 0,
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => [{ id: "user-1", credits: 300 }],
        query: {
          characters: { findMany: async () => [] },
          stashItems: {
            findMany: async () => [
              {
                id: "r-missing",
                userId: "user-1",
                weaponMasterId: missingId,
                quantity: 2,
              },
            ],
          },
          weaponMasters: {
            findMany: async () => {
              counts.weaponMastersFindMany += 1;
              return [];
            },
            findFirst: async () => {
              counts.weaponMastersFindFirst += 1;
              return undefined;
            },
          },
        },
        update: (table: unknown) => ({
          set: () => ({
            where: async () => {
              if (table === users) counts.usersUpdate += 1;
            },
          }),
        }),
        delete: () => ({ where: async () => undefined }),
      }),
  );

  await assert.rejects(
    () =>
      instantSellMarketItemsBulk(database, "user-1", {
        items: [{ weaponMasterId: missingId, quantity: 2 }],
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 404 &&
      error.message === "아이템 정보를 찾을 수 없습니다.",
  );

  assert.equal(counts.weaponMastersFindMany, 1);
  assert.equal(counts.weaponMastersFindFirst, 0);
  assert.equal(counts.usersUpdate, 0);
});

test("placeMarketBid는 MarketBid 이력 행을 삽입한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const itemId = NPC_BASE_SUPPLY_ITEM_IDS[0]!;
  const item = getCatalogItemById(itemId)!;
  const now = new Date();
  const insertedBids: Array<Record<string, unknown>> = [];

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => [{ id: "user-bidder", credits: 1000 }],
        query: {
          marketListings: {
            findFirst: async () => ({
              id: "listing-bid-1",
              sellerUserId: "user-seller",
              isNpcSeller: false,
              weaponMasterId: itemId,
              quantity: 1,
              startingBid: 100,
              buyoutPrice: 500,
              currentBid: null,
              highestBidderUserId: null,
              bidCount: 0,
              status: "ACTIVE" as const,
              settledByNpc: false,
              endsAt: new Date(now.getTime() + 60_000),
              createdAt: now,
              seller: { nickname: "판매자" },
              weaponMaster: {
                id: item.id,
                name: item.name,
                description: item.description,
                weight: item.weight,
                value: item.value,
                iconKey: item.iconKey,
                damage: item.damage,
                effect: item.effect,
              },
            }),
          },
          characters: { findMany: async () => [] },
        },
        update: () => ({
          set: () => ({
            where: async () => undefined,
          }),
        }),
        insert: (table: unknown) => ({
          values: async (values: Record<string, unknown>) => {
            if (table === marketBids) {
              insertedBids.push(values);
            }
          },
        }),
      }),
  );

  const res = await placeMarketBid(database, "user-bidder", "listing-bid-1", {
    amount: 120,
  });

  assert.equal(res.status, "success");
  assert.equal(insertedBids.length, 1);
  assert.deepEqual(insertedBids[0], {
    listingId: "listing-bid-1",
    bidderUserId: "user-bidder",
    amount: 120,
  });
});
