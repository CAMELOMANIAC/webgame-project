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

export function createPendingLootSignature(
  pendingLoot: readonly PendingLootItem[],
): string {
  return pendingLoot.map((item) => `${item.id}:${item.quantity}`).join("|");
}
