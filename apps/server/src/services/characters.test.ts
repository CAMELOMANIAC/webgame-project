import assert from "node:assert/strict";
import { test } from "node:test";
import { CHARACTER_VARIANT_CATALOG } from "@webgame/types";
import { characterDefinitions, characterVariants, type Database } from "../db";
import {
  ensureCharacterVariantCatalog,
  syncCharacterVariantCatalog,
} from "./characters";

interface CapturedInsertCall {
  table: unknown;
  rows: Record<string, unknown>[];
  conflictMode?: "doUpdate" | "doNothing";
  conflictConfig?: {
    target?: unknown;
    set?: Record<string, unknown>;
  };
}

function createMockDb() {
  const calls: CapturedInsertCall[] = [];

  const mockDb = {
    insert(table: unknown) {
      return {
        values(rows: Record<string, unknown>[]) {
          const call: CapturedInsertCall = { table, rows };
          calls.push(call);
          return {
            async onConflictDoUpdate(config: {
              target: unknown;
              set: Record<string, unknown>;
            }) {
              call.conflictMode = "doUpdate";
              call.conflictConfig = config;
            },
            async onConflictDoNothing(config?: { target?: unknown }) {
              call.conflictMode = "doNothing";
              call.conflictConfig = config;
            },
          };
        },
      };
    },
  };

  return {
    db: mockDb as unknown as Database,
    calls,
  };
}

test("ensureCharacterVariantCatalog는 characterDefinitions와 characterVariants 모두에 onConflictDoNothing을 사용한다", async () => {
  const { db, calls } = createMockDb();

  await ensureCharacterVariantCatalog(db);

  assert.equal(calls.length, 2);

  const defCall = calls[0]!;
  assert.equal(defCall.table, characterDefinitions);
  assert.equal(defCall.conflictMode, "doNothing");
  assert.equal(defCall.conflictConfig?.target, characterDefinitions.id);
  const defIds = defCall.rows.map((row) => String(row.id));
  assert.deepEqual(defIds, [...defIds].sort());

  const variantCall = calls[1]!;
  assert.equal(variantCall.table, characterVariants);
  assert.equal(variantCall.conflictMode, "doNothing");
  assert.equal(variantCall.conflictConfig?.target, characterVariants.id);
  assert.equal(variantCall.rows.length, CHARACTER_VARIANT_CATALOG.length);
  const variantIds = variantCall.rows.map((row) => String(row.id));
  assert.deepEqual(variantIds, [...variantIds].sort());
});

test("syncCharacterVariantCatalog는 characterVariants의 5개 스탯 컬럼에 onConflictDoUpdate를 실행한다", async () => {
  const { db, calls } = createMockDb();

  await syncCharacterVariantCatalog(db);

  assert.equal(calls.length, 2);

  const defCall = calls[0]!;
  assert.equal(defCall.table, characterDefinitions);
  assert.equal(defCall.conflictMode, "doNothing");
  assert.equal(defCall.conflictConfig?.target, characterDefinitions.id);

  const variantCall = calls[1]!;
  assert.equal(variantCall.table, characterVariants);
  assert.equal(variantCall.conflictMode, "doUpdate");
  assert.equal(variantCall.conflictConfig?.target, characterVariants.id);
  assert.deepEqual(Object.keys(variantCall.conflictConfig?.set ?? {}).sort(), [
    "maxFatigue",
    "maxHp",
    "maxStamina",
    "maxWeight",
    "staminaRegen",
  ]);
});
