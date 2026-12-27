import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getCatalogItemById,
  NPC_BASE_SUPPLY_ITEM_IDS,
  resolveNpcInstantSellPrice,
  resolveNpcUndercutTriggerUnitPrice,
} from "@webgame/types";
import { createDatabase, marketListings, stashItems, users } from "../db";
import { InventoryError } from "./inventory";
import { createMarketListing, instantSellMarketItem } from "./market";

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
