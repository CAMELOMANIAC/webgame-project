import assert from "node:assert/strict";
import { test } from "node:test";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { TransactionClient } from "../db";
import {
  claimExpiredMarketListing,
  lockCharacters,
  lockMarketListing,
  lockMarketListings,
  lockUsers,
  lockUsersWithCredits,
} from "./locks";

const pgDialect = new PgDialect();

function compileSql(query: SQL): { sql: string; params: unknown[] } {
  return pgDialect.sqlToQuery(query);
}

test("lockUsers·lockUsersWithCredits·lockCharacters·lockMarketListings는 빈 배열 입력 시 DB 쿼리를 실행하지 않는다", async () => {
  let executeCalls = 0;
  const tx = {
    execute: async () => {
      executeCalls += 1;
      return [];
    },
  } as unknown as TransactionClient;

  await lockUsers(tx, []);
  const credits = await lockUsersWithCredits(tx, []);
  await lockCharacters(tx, []);
  const listingIds = await lockMarketListings(tx, []);

  assert.equal(executeCalls, 0);
  assert.equal(credits.size, 0);
  assert.deepEqual(listingIds, []);
});

test("다중 행 잠금 헬퍼 4종은 다중 ID 전달 시 단일 배치 SELECT ... ORDER BY id COLLATE C ASC FOR [NO KEY] UPDATE 쿼리만 실행한다", async () => {
  const executed: Array<{ sql: string; params: unknown[] }> = [];
  let nextRows: Record<string, unknown>[] = [];
  const tx = {
    execute: async (query: SQL) => {
      executed.push(compileSql(query));
      return nextRows;
    },
  } as unknown as TransactionClient;

  // 1) lockUsers: 중복 제거 + 오름차순 정렬 + 단일 FOR NO KEY UPDATE
  nextRows = [{ id: "u-1" }, { id: "u-2" }, { id: "u-3" }];
  await lockUsers(tx, ["u-3", "u-1", "u-2", "u-1"]);
  assert.equal(executed.length, 1);
  assert.match(
    executed[0]!.sql,
    /SELECT "id" FROM "User" WHERE "id" = ANY\(ARRAY\[.*\]::text\[\]\) ORDER BY "id" COLLATE "C" ASC FOR NO KEY UPDATE/,
  );
  assert.deepEqual(executed[0]!.params, ["u-1", "u-2", "u-3"]);

  // 2) lockUsersWithCredits: 단일 FOR NO KEY UPDATE + Map<string, number> 반환
  executed.length = 0;
  nextRows = [
    { id: "u-1", credits: 250.9 },
    { id: "u-2", credits: -10 },
    { id: "u-3", credits: 1000 },
  ];
  const creditsMap = await lockUsersWithCredits(tx, [
    "u-3",
    "u-2",
    "u-1",
    "u-2",
  ]);
  assert.equal(executed.length, 1);
  assert.match(
    executed[0]!.sql,
    /SELECT "id", "credits" FROM "User" WHERE "id" = ANY\(ARRAY\[.*\]::text\[\]\) ORDER BY "id" COLLATE "C" ASC FOR NO KEY UPDATE/,
  );
  assert.deepEqual(executed[0]!.params, ["u-1", "u-2", "u-3"]);
  assert.deepEqual(
    [...creditsMap.entries()],
    [
      ["u-1", 250],
      ["u-2", 0],
      ["u-3", 1000],
    ],
  );

  // 3) lockCharacters: 단일 FOR UPDATE
  executed.length = 0;
  nextRows = [{ id: "c-1" }, { id: "c-2" }];
  await lockCharacters(tx, ["c-2", "c-1", "c-2"]);
  assert.equal(executed.length, 1);
  assert.match(
    executed[0]!.sql,
    /SELECT "id" FROM "Character" WHERE "id" = ANY\(ARRAY\[.*\]::text\[\]\) ORDER BY "id" COLLATE "C" ASC FOR UPDATE/,
  );
  assert.deepEqual(executed[0]!.params, ["c-1", "c-2"]);

  // 4) lockMarketListings: 단일 FOR UPDATE + 잠긴 ID 배열 반환
  executed.length = 0;
  nextRows = [{ id: "m-1" }, { id: "m-3" }];
  const lockedListingIds = await lockMarketListings(tx, [
    "m-3",
    "m-1",
    "m-2",
    "m-1",
  ]);
  assert.equal(executed.length, 1);
  assert.match(
    executed[0]!.sql,
    /SELECT "id" FROM "MarketListing" WHERE "id" = ANY\(ARRAY\[.*\]::text\[\]\) ORDER BY "id" COLLATE "C" ASC FOR UPDATE/,
  );
  assert.deepEqual(executed[0]!.params, ["m-1", "m-2", "m-3"]);
  assert.deepEqual(lockedListingIds, ["m-1", "m-3"]);
});

test("lockMarketListing과 claimExpiredMarketListing은 잠금 획득 시점에 MarketListing 전체 행을 반환한다", async () => {
  const now = new Date();
  const sampleListing = {
    id: "listing-full-1",
    sellerUserId: "seller-1",
    isNpcSeller: false,
    weaponMasterId: "wpn_dagger",
    quantity: 2,
    startingBid: 100,
    buyoutPrice: 300,
    currentBid: 150,
    highestBidderUserId: "bidder-1",
    bidCount: 1,
    status: "ACTIVE" as const,
    settledByNpc: false,
    endsAt: new Date(now.getTime() - 1_000),
    createdAt: now,
    updatedAt: now,
  };

  let lockStrength: string | undefined;
  let claimConfig: { skipLocked?: boolean } | undefined;
  let selectArgCount = -1;

  const tx = {
    select: (...args: unknown[]) => {
      selectArgCount = args.length;
      return {
        from: () => ({
          where: () => ({
            limit: () => ({
              for: async (strength: string) => {
                lockStrength = strength;
                return [sampleListing];
              },
            }),
            orderBy: () => ({
              limit: () => ({
                for: async (
                  strength: string,
                  config?: { skipLocked?: boolean },
                ) => {
                  lockStrength = strength;
                  claimConfig = config;
                  return [sampleListing];
                },
              }),
            }),
          }),
        }),
      };
    },
  } as unknown as TransactionClient;

  const locked = await lockMarketListing(tx, sampleListing.id);
  assert.equal(selectArgCount, 0);
  assert.equal(lockStrength, "update");
  assert.deepEqual(locked, sampleListing);

  const claimed = await claimExpiredMarketListing(tx, now);
  assert.equal(selectArgCount, 0);
  assert.equal(lockStrength, "update");
  assert.deepEqual(claimConfig, { skipLocked: true });
  assert.deepEqual(claimed, sampleListing);
});
