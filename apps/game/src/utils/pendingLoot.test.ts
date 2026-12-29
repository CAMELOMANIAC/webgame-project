import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PendingLootItem } from "@webgame/types";

import {
  calculatePendingLootMetrics,
  createLootDragId,
  createPendingLootSignature,
  formatWeight,
  parseLootDragId,
  pickFittingLootIds,
  resolveLootSelection,
} from "./pendingLoot.ts";

const makeLoot = (
  overrides: Partial<PendingLootItem> & { id: string; weight: number },
): PendingLootItem => ({
  weaponMasterId: overrides.id,
  name: overrides.name ?? overrides.id,
  quantity: overrides.quantity ?? 1,
  value: overrides.value ?? 10,
  iconKey: overrides.iconKey ?? "DAGGER",
  source: overrides.source ?? "SEARCH",
  ...overrides,
});

describe("pendingLoot utilities", () => {
  it("computes remaining weight, deficit, and claimable count accurately", () => {
    const loot: PendingLootItem[] = [
      makeLoot({ id: "medkit", name: "응급 키트", weight: 1.0 }),
      makeLoot({ id: "plate", name: "중형 방탄판", weight: 4.0 }),
      makeLoot({ id: "dagger", name: "전술 단검", weight: 1.2 }),
    ];

    const metrics = calculatePendingLootMetrics(loot, 53.5, 55);

    assert.equal(metrics.currentWeight, 53.5);
    assert.equal(metrics.maxWeight, 55);
    assert.equal(metrics.remainingWeight, 1.5);
    assert.equal(metrics.claimableCount, 1);

    assert.equal(metrics.items[0]?.canFitWeight, true);
    assert.equal(metrics.items[0]?.deficitWeight, 0);

    assert.equal(metrics.items[1]?.canFitWeight, false);
    assert.equal(metrics.items[1]?.deficitWeight, 2.5);

    assert.equal(metrics.items[2]?.canFitWeight, true);
    assert.equal(metrics.items[2]?.deficitWeight, 0);
  });

  it("updates claimability immediately when weight is freed up", () => {
    const loot: PendingLootItem[] = [
      makeLoot({ id: "plate", name: "중형 방탄판", weight: 4.0 }),
      makeLoot({ id: "ammo", name: "탄약", weight: 0.5, quantity: 2 }),
    ];

    const before = calculatePendingLootMetrics(loot, 53.5, 55);
    assert.equal(before.items[0]?.canFitWeight, false);
    assert.equal(before.items[0]?.deficitWeight, 2.5);
    assert.equal(before.claimableCount, 1);

    const afterDiscard = calculatePendingLootMetrics(loot, 50.0, 55);
    assert.equal(afterDiscard.remainingWeight, 5);
    assert.equal(afterDiscard.items[0]?.canFitWeight, true);
    assert.equal(afterDiscard.items[0]?.deficitWeight, 0);
    assert.equal(afterDiscard.items[1]?.canFitWeight, true);
    assert.equal(afterDiscard.claimableCount, 2);
  });

  it("handles floating-point precision safely", () => {
    const loot: PendingLootItem[] = [
      makeLoot({ id: "ration", weight: 0.3, quantity: 1 }),
    ];
    const metrics = calculatePendingLootMetrics(loot, 54.7, 55);
    assert.equal(metrics.remainingWeight, 0.3);
    assert.equal(metrics.items[0]?.canFitWeight, true);
    assert.equal(metrics.items[0]?.deficitWeight, 0);
    assert.equal(formatWeight(metrics.remainingWeight), "0.3");
  });

  it("changes signature when pending loot changes", () => {
    const lootA = [
      makeLoot({ id: "a", weight: 1 }),
      makeLoot({ id: "b", weight: 2 }),
    ];
    const lootB = [makeLoot({ id: "b", weight: 2 })];
    const lootC = [
      makeLoot({ id: "a", weight: 1, quantity: 2 }),
      makeLoot({ id: "b", weight: 2 }),
    ];

    assert.notEqual(
      createPendingLootSignature(lootA),
      createPendingLootSignature(lootB),
    );
    assert.notEqual(
      createPendingLootSignature(lootA),
      createPendingLootSignature(lootC),
    );
  });

  it("computes total item weight and deficit for stacked overweight items when remaining weight is zero", () => {
    const loot: PendingLootItem[] = [
      makeLoot({
        id: "battery",
        name: "군용 비상 배터리",
        weight: 1.5,
        quantity: 3,
      }),
    ];

    const metrics = calculatePendingLootMetrics(loot, 55, 55);
    assert.equal(metrics.remainingWeight, 0);
    assert.equal(metrics.claimableCount, 0);
    assert.equal(metrics.items[0]?.itemWeight, 4.5);
    assert.equal(metrics.items[0]?.canFitWeight, false);
    assert.equal(metrics.items[0]?.deficitWeight, 4.5);
  });

  it("picks loot that fits in order and skips items the player dropped", () => {
    const loot = [
      makeLoot({ id: "heavy", weight: 30 }),
      makeLoot({ id: "a", weight: 2, quantity: 2 }),
      makeLoot({ id: "dropped", weight: 1, source: "DROP" }),
      makeLoot({ id: "b", weight: 1 }),
    ];
    assert.deepEqual(pickFittingLootIds(loot, 40, 45), ["a", "b"]);
  });

  it("resolves the selection total and the deficit of unselected loot", () => {
    const loot = [
      makeLoot({ id: "a", weight: 3 }),
      makeLoot({ id: "b", weight: 6 }),
    ];
    const selection = resolveLootSelection(loot, ["a", "gone"], 45, 50);
    assert.deepEqual(selection.selectedIds, ["a"]);
    assert.equal(selection.totalWeight, 48);
    assert.equal(selection.items[0]?.deficitWeight, 0);
    assert.equal(selection.items[1]?.deficitWeight, 4);

    // 가방이 무거워져 더는 들어가지 않으면 고른 것에서 빠진다.
    assert.deepEqual(
      resolveLootSelection(loot, ["a", "b"], 45, 50).selectedIds,
      ["a"],
    );
  });

  it("round-trips loot drag ids and ignores bag slot ids", () => {
    assert.equal(parseLootDragId(createLootDragId("x-1")), "x-1");
    assert.equal(parseLootDragId("empty-inv-0"), null);
  });
});
