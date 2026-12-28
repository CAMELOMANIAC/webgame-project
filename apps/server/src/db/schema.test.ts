import assert from "node:assert/strict";
import { test } from "node:test";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  ghostSnapshots,
  ghostWeapons,
  marketListings,
  monsterWeapons,
  raidSessions,
  stashItems,
} from "./schema";

type TableIndexColumns = ReturnType<
  typeof getTableConfig
>["indexes"][number]["config"]["columns"];

function getColumnNames(columns: TableIndexColumns): string[] {
  return columns.map((column) => {
    if ("name" in column && typeof column.name === "string") {
      return column.name;
    }
    throw new Error("Expected named index column");
  });
}

test("stashItems는 (userId, weaponMasterId) 비고유 복합 인덱스를 정의한다", () => {
  const { indexes } = getTableConfig(stashItems);
  const idx = indexes.find(
    (entry) => entry.config.name === "StashItem_userId_weaponMasterId_idx",
  );

  assert.ok(idx, "StashItem_userId_weaponMasterId_idx 인덱스가 존재해야 한다");
  assert.equal(idx.config.unique, false);
  assert.deepEqual(getColumnNames(idx.config.columns), [
    "userId",
    "weaponMasterId",
  ]);
});

test("monsterWeapons는 monsterId 보조 인덱스를 정의한다", () => {
  const { indexes } = getTableConfig(monsterWeapons);
  const idx = indexes.find(
    (entry) => entry.config.name === "MonsterWeapon_monsterId_idx",
  );

  assert.ok(idx, "MonsterWeapon_monsterId_idx 인덱스가 존재해야 한다");
  assert.equal(idx.config.unique, false);
  assert.deepEqual(getColumnNames(idx.config.columns), ["monsterId"]);
});

test("ghostWeapons는 snapshotId 보조 인덱스를 정의한다", () => {
  const { indexes } = getTableConfig(ghostWeapons);
  const idx = indexes.find(
    (entry) => entry.config.name === "GhostWeapon_snapshotId_idx",
  );

  assert.ok(idx, "GhostWeapon_snapshotId_idx 인덱스가 존재해야 한다");
  assert.equal(idx.config.unique, false);
  assert.deepEqual(getColumnNames(idx.config.columns), ["snapshotId"]);
});

test("ghostSnapshots는 (raidId, time, nodeId) 복합 유니크 인덱스를 정의한다", () => {
  const { indexes } = getTableConfig(ghostSnapshots);
  const idx = indexes.find(
    (entry) => entry.config.name === "GhostSnapshot_raidId_time_nodeId_key",
  );

  assert.ok(idx, "GhostSnapshot_raidId_time_nodeId_key 인덱스가 존재해야 한다");
  assert.equal(idx.config.unique, true);
  assert.deepEqual(getColumnNames(idx.config.columns), [
    "raidId",
    "time",
    "nodeId",
  ]);
  assert.equal(
    indexes.some(
      (entry) => entry.config.name === "GhostSnapshot_raidId_time_nodeId_idx",
    ),
    false,
    "기존 비고유 GhostSnapshot_raidId_time_nodeId_idx 인덱스는 제거되어야 한다",
  );
});

test("ghostSnapshots는 (rulesVersion, mapVersion, createdAt, time) 비고유 복합 인덱스를 정의한다", () => {
  const { indexes } = getTableConfig(ghostSnapshots);
  const idx = indexes.find(
    (entry) =>
      entry.config.name ===
      "GhostSnapshot_rulesVersion_mapVersion_createdAt_time_idx",
  );

  assert.ok(
    idx,
    "GhostSnapshot_rulesVersion_mapVersion_createdAt_time_idx 인덱스가 존재해야 한다",
  );
  assert.equal(idx.config.unique, false);
  assert.deepEqual(getColumnNames(idx.config.columns), [
    "rulesVersion",
    "mapVersion",
    "createdAt",
    "time",
  ]);
});

test("marketListings는 (sellerUserId, updatedAt)와 (highestBidderUserId, updatedAt) 복합 인덱스를 정의한다", () => {
  const { indexes } = getTableConfig(marketListings);

  const sellerIdx = indexes.find(
    (entry) => entry.config.name === "MarketListing_sellerUserId_updatedAt_idx",
  );
  assert.ok(
    sellerIdx,
    "MarketListing_sellerUserId_updatedAt_idx 인덱스가 존재해야 한다",
  );
  assert.equal(sellerIdx.config.unique, false);
  assert.deepEqual(getColumnNames(sellerIdx.config.columns), [
    "sellerUserId",
    "updatedAt",
  ]);

  const bidderIdx = indexes.find(
    (entry) =>
      entry.config.name === "MarketListing_highestBidderUserId_updatedAt_idx",
  );
  assert.ok(
    bidderIdx,
    "MarketListing_highestBidderUserId_updatedAt_idx 인덱스가 존재해야 한다",
  );
  assert.equal(bidderIdx.config.unique, false);
  assert.deepEqual(getColumnNames(bidderIdx.config.columns), [
    "highestBidderUserId",
    "updatedAt",
  ]);
});

test("raidSessions는 종료 세션 조회용 부분 복합 인덱스를 정의한다", () => {
  const { indexes } = getTableConfig(raidSessions);
  const idx = indexes.find(
    (entry) =>
      entry.config.name ===
      "RaidSession_ended_characterId_endedAt_startedAt_idx",
  );

  assert.ok(
    idx,
    "RaidSession_ended_characterId_endedAt_startedAt_idx 인덱스가 존재해야 한다",
  );
  assert.equal(idx.config.unique, false);
  assert.deepEqual(getColumnNames(idx.config.columns), [
    "characterId",
    "endedAt",
    "startedAt",
  ]);
  assert.ok(
    idx.config.where,
    "종료 상태(EXTRACTED, DEAD) 필터링 부분 조건이 정의되어야 한다",
  );
});
