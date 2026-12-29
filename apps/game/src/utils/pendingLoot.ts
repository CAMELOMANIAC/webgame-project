import type { PendingLootItem } from "@webgame/types";

const WEIGHT_EPSILON = 1e-6;

export function roundWeight(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatWeight(value: number): string {
  const rounded = roundWeight(value);
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export interface PendingLootItemMetric {
  item: PendingLootItem;
  itemWeight: number;
  canFitWeight: boolean;
  deficitWeight: number;
}

export interface PendingLootMetrics {
  currentWeight: number;
  maxWeight: number;
  remainingWeight: number;
  claimableCount: number;
  items: PendingLootItemMetric[];
}

export function calculatePendingLootMetrics(
  pendingLoot: readonly PendingLootItem[],
  currentWeight: number,
  maxWeight: number,
): PendingLootMetrics {
  const normalizedCurrent = roundWeight(Math.max(0, currentWeight));
  const normalizedMax = roundWeight(Math.max(0, maxWeight));
  const remainingWeight = roundWeight(
    Math.max(0, normalizedMax - normalizedCurrent),
  );

  let simulatedWeight = normalizedCurrent;
  let claimableCount = 0;

  const items: PendingLootItemMetric[] = pendingLoot.map((item) => {
    const itemWeight = roundWeight(item.weight * item.quantity);
    const canFitWeight =
      normalizedCurrent + itemWeight <= normalizedMax + WEIGHT_EPSILON;
    const deficitWeight = canFitWeight
      ? 0
      : roundWeight(Math.max(0, itemWeight - remainingWeight));

    if (simulatedWeight + itemWeight <= normalizedMax + WEIGHT_EPSILON) {
      claimableCount += 1;
      simulatedWeight = roundWeight(simulatedWeight + itemWeight);
    }

    return {
      item,
      itemWeight,
      canFitWeight,
      deficitWeight,
    };
  });

  return {
    currentWeight: normalizedCurrent,
    maxWeight: normalizedMax,
    remainingWeight,
    claimableCount,
    items,
  };
}

/** 앞에서부터 무게가 되는 만큼 고른다. 직접 내려놓은 물건은 다시 고르지 않는다. */
export function pickFittingLootIds(
  pendingLoot: readonly PendingLootItem[],
  currentWeight: number,
  maxWeight: number,
): string[] {
  let total = currentWeight;
  const ids: string[] = [];
  for (const item of pendingLoot) {
    if (item.source === "DROP") continue;
    const next = total + item.weight * item.quantity;
    if (next > maxWeight + WEIGHT_EPSILON) continue;
    total = next;
    ids.push(item.id);
  }
  return ids;
}

export interface LootSelection {
  /** 고른 전리품 중 지금 무게에 들어가는 것 */
  selectedIds: string[];
  /** 고른 전리품을 모두 챙겼을 때의 적재 무게 */
  totalWeight: number;
  items: {
    item: PendingLootItem;
    itemWeight: number;
    /** 고르지 않은 전리품을 더 챙기려면 비워야 하는 무게 */
    deficitWeight: number;
  }[];
}

export function resolveLootSelection(
  pendingLoot: readonly PendingLootItem[],
  pickedIds: readonly string[],
  currentWeight: number,
  maxWeight: number,
): LootSelection {
  let total = currentWeight;
  const selectedIds: string[] = [];
  for (const item of pendingLoot) {
    if (!pickedIds.includes(item.id)) continue;
    const next = total + item.weight * item.quantity;
    if (next > maxWeight + WEIGHT_EPSILON) continue;
    total = next;
    selectedIds.push(item.id);
  }
  return {
    selectedIds,
    totalWeight: roundWeight(total),
    items: pendingLoot.map((item) => {
      const itemWeight = roundWeight(item.weight * item.quantity);
      return {
        item,
        itemWeight,
        deficitWeight: selectedIds.includes(item.id)
          ? 0
          : roundWeight(Math.max(0, total + itemWeight - maxWeight)),
      };
    }),
  };
}

const LOOT_DRAG_PREFIX = "loot:";

export function createLootDragId(lootId: string): string {
  return `${LOOT_DRAG_PREFIX}${lootId}`;
}

export function parseLootDragId(dragId: string): string | null {
  return dragId.startsWith(LOOT_DRAG_PREFIX)
    ? dragId.slice(LOOT_DRAG_PREFIX.length)
    : null;
}

export function createPendingLootSignature(
  pendingLoot: readonly PendingLootItem[],
): string {
  return pendingLoot.map((item) => `${item.id}:${item.quantity}`).join("|");
}
