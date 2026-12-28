import assert from "node:assert/strict";
import { test } from "node:test";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  ghostSnapshots,
  ghostWeapons,
  monsterWeapons,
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
