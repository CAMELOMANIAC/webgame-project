import { formatWeight, roundWeight } from "./pendingLoot.ts";

export type FieldDiscardSource = "equipment" | "backpack";

export interface FieldDiscardNoticeInput {
  name: string;
  quantity?: number;
  weight: number;
}

export interface FieldDiscardConfirmationCheckInput {
  armedKey: string | null;
  currentKey: string | null;
  isCombat: boolean;
  isNavigating: boolean;
  isRaiding: boolean;
}

export interface FieldExtractionConfirmationCheckInput {
  confirmingLootKey: string | null;
  currentLootKey: string;
  pendingLootCount: number;
  isCombat: boolean;
  isMoving: boolean;
  canExtract: boolean;
}

export function createFieldDiscardKey(
  source: FieldDiscardSource,
  itemId: string,
  slotIndex: number,
): string {
  return `${source}:${itemId}:${slotIndex}`;
}

export function isFieldDiscardConfirmationActive({
  armedKey,
  currentKey,
  isCombat,
  isNavigating,
  isRaiding,
}: FieldDiscardConfirmationCheckInput): boolean {
  return Boolean(
    armedKey !== null &&
    currentKey !== null &&
    armedKey === currentKey &&
    !isCombat &&
    !isNavigating &&
    isRaiding,
  );
}

export function formatFieldDiscardNotice({
  name,
  quantity = 1,
  weight,
}: FieldDiscardNoticeInput): string {
  const normalizedQty = Math.max(1, quantity);
  const totalWeight = roundWeight(Math.max(0, weight) * normalizedQty);
  const meta =
    normalizedQty > 1
      ? `×${normalizedQty} · ${formatWeight(totalWeight)}kg`
      : `${formatWeight(totalWeight)}kg`;

  return `${name} (${meta})을(를) 영구 폐기합니다. 폐기한 아이템은 되돌릴 수 없습니다.`;
}

export function shouldConfirmFieldExtraction(
  pendingLootCount: number,
): boolean {
  return pendingLootCount > 0;
}

export function isFieldExtractionConfirmationActive({
  confirmingLootKey,
  currentLootKey,
  pendingLootCount,
  isCombat,
  isMoving,
  canExtract,
}: FieldExtractionConfirmationCheckInput): boolean {
  return Boolean(
    confirmingLootKey !== null &&
    pendingLootCount > 0 &&
    confirmingLootKey === currentLootKey &&
    !isCombat &&
    !isMoving &&
    canExtract,
  );
}

export function formatExtractionLootLossWarning(
  pendingLootCount: number,
): string {
  return `미수령 전리품 ${pendingLootCount}개가 영구 삭제됩니다`;
}
