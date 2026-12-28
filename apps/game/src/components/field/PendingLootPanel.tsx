import {
  CRAFT_TAG_LABELS,
  getItemCraftTags,
  type PendingLootItem,
  resolveItemVisualTier,
} from "@webgame/types";
import { useAtomValue } from "jotai";
import { useMemo, useState } from "react";

import { pinnedRecipeIdAtom } from "@/atoms/raidAtom";
import * as slotStyles from "@/components/itemSlot/ItemSlot.css";
import { ItemSlotIcon } from "@/components/itemSlot/ItemSlotContent";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";
import {
  calculatePendingLootMetrics,
  createPendingLootSignature,
  formatWeight,
} from "@/utils/pendingLoot";
import { isItemPinnedForRecipe } from "@/utils/pinnedRecipe";

import * as styles from "./PendingLootPanel.css";

interface PendingLootPanelProps {
  variant: "card" | "docked";
  pendingLoot: readonly PendingLootItem[];
  currentWeight: number;
  maxWeight: number;
  canAct: boolean;
  onClaimAll: () => void;
  onAbandonAll: () => void;
  onOpenBackpack?: () => void;
}

export function PendingLootPanel({
  variant,
  pendingLoot,
  currentWeight,
  maxWeight,
  canAct,
  onClaimAll,
  onAbandonAll,
  onOpenBackpack,
}: PendingLootPanelProps) {
  const pinnedRecipeId = useAtomValue(pinnedRecipeIdAtom);
  const { onInspectSlot } = useSlotInteraction();
  const pendingLootKey = useMemo(
    () => createPendingLootSignature(pendingLoot),
    [pendingLoot],
  );
  const [confirmingLootKey, setConfirmingLootKey] = useState<string | null>(
    null,
  );
  const isConfirmingAbandon =
    confirmingLootKey !== null && confirmingLootKey === pendingLootKey;

  const metrics = useMemo(
    () => calculatePendingLootMetrics(pendingLoot, currentWeight, maxWeight),
    [pendingLoot, currentWeight, maxWeight],
  );

  const handleInspectLoot = (item: PendingLootItem) => {
    onInspectSlot?.({
      source: "pendingLoot",
      lootId: item.id,
      item: {
        id: item.id,
        masterId: item.weaponMasterId,
        name: item.name,
        iconKey: item.iconKey,
        quantity: item.quantity,
        weight: item.weight,
        value: item.value,
      },
    });
  };

  return (
    <section
      aria-label="전리품 회수"
      className={styles.container({ variant })}
      data-testid={
        variant === "docked" ? "docked-pending-loot-tray" : "field-loot-card"
      }
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <span className={styles.titleMarker} aria-hidden="true" />
          <h2 className={styles.title}>전리품 회수</h2>
        </div>

        <div className={styles.headerMeta}>
          <span className={styles.weightSummary}>
            적재{" "}
            <strong className={styles.weightValue({ tone: "default" })}>
              {formatWeight(metrics.currentWeight)}
            </strong>{" "}
            / {formatWeight(metrics.maxWeight)}kg · 잔여{" "}
            <strong
              className={styles.weightValue({
                tone: metrics.remainingWeight <= 0 ? "negative" : "default",
              })}
            >
              {formatWeight(metrics.remainingWeight)}kg
            </strong>
          </span>
          {onOpenBackpack && (
            <button
              type="button"
              className={styles.backpackShortcutBtn}
              onClick={onOpenBackpack}
            >
              가방
            </button>
          )}
        </div>
      </div>

      <div className={styles.slotStrip}>
        {metrics.items.map(
          ({ item, itemWeight, canFitWeight, deficitWeight }) => {
            const isBlocked = !canFitWeight;
            const tier = resolveItemVisualTier({
              id: item.weaponMasterId,
              name: item.name,
            });
            const isPinned = isItemPinnedForRecipe(
              { id: item.weaponMasterId, name: item.name },
              pinnedRecipeId,
            );
            const craftTags = getItemCraftTags({
              id: item.weaponMasterId,
              name: item.name,
            });
            const craftTagText =
              craftTags.length > 0
                ? craftTags.map((tag) => CRAFT_TAG_LABELS[tag]).join("·")
                : null;

            return (
              <button
                key={item.id}
                type="button"
                className={styles.slotButton}
                aria-label={
                  isBlocked
                    ? `${item.name} ${formatWeight(itemWeight)}kg 무게 초과 +${formatWeight(deficitWeight)}kg`
                    : `${item.name} ${formatWeight(itemWeight)}kg`
                }
                onClick={() => handleInspectLoot(item)}
              >
                <div
                  className={styles.slotBox({
                    blocked: isBlocked,
                    pinned: isPinned,
                  })}
                >
                  <div
                    className={slotStyles.tierPattern({ tier })}
                    aria-hidden="true"
                  />
                  <span
                    className={styles.lootSlotWeight({ overweight: isBlocked })}
                  >
                    {formatWeight(itemWeight)}kg
                  </span>
                  {item.quantity > 1 && (
                    <span className={styles.lootSlotQty}>×{item.quantity}</span>
                  )}
                  <div className={styles.slotIconWrap}>
                    <ItemSlotIcon
                      itemId={item.weaponMasterId}
                      name={item.name}
                      iconKey={item.iconKey}
                      size={32}
                    />
                  </div>
                  {isPinned && (
                    <span
                      className={styles.lootSlotPinnedBadge}
                      data-testid="pending-loot-pinned-badge"
                    >
                      목표
                    </span>
                  )}
                  {isBlocked && deficitWeight > 0 && (
                    <span className={styles.lootSlotDeficit}>
                      +{formatWeight(deficitWeight)}kg
                    </span>
                  )}
                </div>
                <span className={styles.slotName({ overweight: isBlocked })}>
                  {item.name}
                </span>
                {craftTagText && (
                  <span
                    className={styles.slotCraftTag}
                    data-testid="pending-loot-craft-tag"
                  >
                    {craftTagText}
                  </span>
                )}
              </button>
            );
          },
        )}
      </div>

      <div className={styles.actionRow}>
        <button
          type="button"
          className={styles.claimAllBtn}
          disabled={!canAct || metrics.claimableCount === 0}
          onClick={onClaimAll}
        >
          모두 회수 ({metrics.claimableCount})
        </button>

        <div className={styles.abandonGroup}>
          {isConfirmingAbandon ? (
            <>
              <button
                type="button"
                className={styles.abandonConfirmBtn}
                disabled={!canAct}
                onClick={() => {
                  setConfirmingLootKey(null);
                  onAbandonAll();
                }}
              >
                포기 확인 ({pendingLoot.length})
              </button>
              <button
                type="button"
                className={styles.abandonCancelBtn}
                onClick={() => setConfirmingLootKey(null)}
              >
                취소
              </button>
            </>
          ) : (
            <button
              type="button"
              className={styles.abandonTriggerBtn}
              disabled={!canAct}
              onClick={() => setConfirmingLootKey(pendingLootKey)}
            >
              전리품 포기
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
