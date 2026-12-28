import { EXHAUSTED_STATUS_BADGE_LABEL } from "./uiCopy.ts";

export type FieldStatusTone = "default" | "warning" | "negative";

export interface FieldStatusIndicator {
  tone: FieldStatusTone;
  badge: string | null;
}

export const WEIGHT_WARNING_RATIO = 0.8;
export const WEIGHT_CRITICAL_RATIO = 1.0;
export const FATIGUE_WARNING_RATIO = 0.2;

export function resolveFatigueStatus(
  fatigue: number | undefined,
  maxFatigue: number | undefined,
): FieldStatusIndicator {
  if (fatigue === undefined) {
    return { tone: "default", badge: null };
  }
  if (fatigue <= 0) {
    return { tone: "negative", badge: EXHAUSTED_STATUS_BADGE_LABEL };
  }
  if (
    maxFatigue !== undefined &&
    maxFatigue > 0 &&
    fatigue / maxFatigue <= FATIGUE_WARNING_RATIO
  ) {
    return { tone: "warning", badge: "주의" };
  }
  return { tone: "default", badge: null };
}

export function resolveWeightStatus(
  weight: number | undefined,
  maxWeight: number | undefined,
): FieldStatusIndicator {
  if (weight === undefined || maxWeight === undefined || maxWeight <= 0) {
    return { tone: "default", badge: null };
  }
  const ratio = weight / maxWeight;
  if (ratio >= WEIGHT_CRITICAL_RATIO) {
    return { tone: "negative", badge: "한도" };
  }
  if (ratio >= WEIGHT_WARNING_RATIO) {
    return { tone: "warning", badge: "주의" };
  }
  return { tone: "default", badge: null };
}
