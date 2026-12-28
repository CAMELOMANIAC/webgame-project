import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_CATALOG_ITEMS, type CatalogWeaponMaster } from "@webgame/types";
import type { DbOrTx } from "../db";
import {
  ensureCatalogWeaponMastersByIds,
  toWeaponMasterInsertRow,
  upsertCatalogWeaponMasters,
} from "./catalogWeapons";
import { weaponMasters } from "./schema";

interface CapturedInsertCall {
  table: unknown;
  rows: (typeof weaponMasters.$inferInsert)[];
  conflictMode?: "doUpdate" | "doNothing";
  conflictConfig?: {
    target?: unknown;
    set?: Record<string, unknown>;
  };
}

function createMockDbOrTx(options?: { throwOnConflict?: Error }) {
  const calls: CapturedInsertCall[] = [];

  const mockDb = {
    insert(table: unknown) {
      return {
        values(rows: (typeof weaponMasters.$inferInsert)[]) {
          const call: CapturedInsertCall = { table, rows };
          calls.push(call);
          return {
            async onConflictDoUpdate(config: {
              target: unknown;
              set: Record<string, unknown>;
            }) {
              call.conflictMode = "doUpdate";
              call.conflictConfig = config;
              if (options?.throwOnConflict) {
                throw options.throwOnConflict;
              }
            },
            async onConflictDoNothing(config?: { target?: unknown }) {
              call.conflictMode = "doNothing";
              call.conflictConfig = config;
              if (options?.throwOnConflict) {
                throw options.throwOnConflict;
              }
            },
          };
        },
      };
    },
  };

  return {
    dbOrTx: mockDb as unknown as DbOrTx,
    calls,
  };
}

test("toWeaponMasterInsertRow는 11개 weaponMasters 컬럼만 정확히 매핑한다", () => {
  const sample: CatalogWeaponMaster = {
    id: "wpn_test_sample",
    name: "테스트 무기",
    aliases: ["legacy_alias"],
    damage: 25,
    staminaCost: 8,
    cooldownTicks: 12,
    castTicks: 3,
    weight: 4,
    value: 150,
    description: "테스트용 설명",
    iconKey: "WEAPON_TEST",
    strategy: "WEAKEST",
    tags: ["MELEE", "BLADE"],
    craftTags: ["BIND"],
    effect: {
      itemKind: "EQUIPMENT",
      tags: ["MELEE", "BLADE"],
    },
  };

  const row = toWeaponMasterInsertRow(sample);

  assert.deepEqual(row, {
    id: "wpn_test_sample",
    name: "테스트 무기",
    damage: 25,
    staminaCost: 8,
    cooldownTicks: 12,
    castTicks: 3,
    weight: 4,
    value: 150,
    description: "테스트용 설명",
    iconKey: "WEAPON_TEST",
    effect: sample.effect,
  });
  assert.deepEqual(Object.keys(row).sort(), [
    "castTicks",
    "cooldownTicks",
    "damage",
    "description",
    "effect",
    "iconKey",
    "id",
    "name",
    "staminaCost",
    "value",
    "weight",
  ]);
});

test("upsertCatalogWeaponMasters는 빈 목록일 때 쿼리를 실행하지 않는다", async () => {
  const { dbOrTx, calls } = createMockDbOrTx();

  const count = await upsertCatalogWeaponMasters(dbOrTx, []);

  assert.equal(count, 0);
  assert.equal(calls.length, 0);
});

test("upsertCatalogWeaponMasters는 11개 컬럼을 매핑하고 10개 비키 컬럼에 대해 onConflictDoUpdate를 실행한다", async () => {
  const { dbOrTx, calls } = createMockDbOrTx();
  const sampleItems = ALL_CATALOG_ITEMS.slice(0, 2);
  assert.equal(sampleItems.length, 2);

  const count = await upsertCatalogWeaponMasters(dbOrTx, sampleItems);

  assert.equal(count, 2);
  assert.equal(calls.length, 1);
  const call = calls[0]!;
  assert.equal(call.table, weaponMasters);
  assert.deepEqual(call.rows, sampleItems.map(toWeaponMasterInsertRow));
  assert.equal(call.conflictMode, "doUpdate");
  assert.equal(call.conflictConfig?.target, weaponMasters.id);
  assert.deepEqual(Object.keys(call.conflictConfig?.set ?? {}).sort(), [
    "castTicks",
    "cooldownTicks",
    "damage",
    "description",
    "effect",
    "iconKey",
    "name",
    "staminaCost",
    "value",
    "weight",
  ]);
});

test("ensureCatalogWeaponMastersByIds는 중복·미등록 ID를 제거하고 id 오름차순으로 onConflictDoNothing을 실행한다", async () => {
  const { dbOrTx, calls } = createMockDbOrTx();
  const sampleItems = ALL_CATALOG_ITEMS.slice(0, 3);
  assert.equal(sampleItems.length, 3);
  const sortedItems = [...sampleItems].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const [firstItem, secondItem, thirdItem] = sortedItems;
  assert.ok(firstItem);
  assert.ok(secondItem);
  assert.ok(thirdItem);

  const count = await ensureCatalogWeaponMastersByIds(dbOrTx, [
    thirdItem.id,
    "unknown_item_id_1",
    firstItem.id,
    secondItem.id,
    thirdItem.id,
    "unknown_item_id_2",
    firstItem.id,
  ]);

  assert.equal(count, 3);
  assert.equal(calls.length, 1);
  const call = calls[0]!;
  assert.equal(call.table, weaponMasters);
  assert.equal(call.conflictMode, "doNothing");
  assert.equal(call.conflictConfig?.target, weaponMasters.id);
  assert.deepEqual(
    call.rows.map((row) => row.id),
    [firstItem.id, secondItem.id, thirdItem.id],
  );
  assert.deepEqual(call.rows, [
    toWeaponMasterInsertRow(firstItem),
    toWeaponMasterInsertRow(secondItem),
    toWeaponMasterInsertRow(thirdItem),
  ]);
});

test("ensureCatalogWeaponMastersByIds는 빈 배열이나 알 수 없는 ID만 있을 때 no-op으로 동작한다", async () => {
  const { dbOrTx, calls } = createMockDbOrTx();

  assert.equal(await ensureCatalogWeaponMastersByIds(dbOrTx, []), 0);
  assert.equal(
    await ensureCatalogWeaponMastersByIds(dbOrTx, [
      "does_not_exist_1",
      "does_not_exist_2",
    ]),
    0,
  );
  assert.equal(calls.length, 0);
});

test("ensureCatalogWeaponMastersByIds는 데이터베이스 오류를 그대로 전파한다", async () => {
  const expectedError = new Error("db upsert failed");
  const { dbOrTx } = createMockDbOrTx({ throwOnConflict: expectedError });
  const firstItem = ALL_CATALOG_ITEMS[0];
  assert.ok(firstItem);

  await assert.rejects(
    () => ensureCatalogWeaponMastersByIds(dbOrTx, [firstItem.id]),
    expectedError,
  );
});
