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

export interface PendingLootPanelProps {
  variant: "card" | "docked";
  pendingLoot: readonly PendingLootItem[];
  currentWeight: number;
  maxWeight: number;
  canAct: boolean;
  onClaimAll: () => void;
  onAbandonAll: () => void;
  onOpenBackpack?: () => void;
  defaultCollapsed?: boolean;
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
  defaultCollapsed = false,
}: PendingLootPanelProps) {
  const pinnedRecipeId = useAtomValue(pinnedRecipeIdAtom);
  const { onInspectSlot } = useSlotInteraction();
  const isDocked = variant === "docked";
  const pendingLootKey = useMemo(
    () => createPendingLootSignature(pendingLoot),
    [pendingLoot],
  );
  const [confirmingLootKey, setConfirmingLootKey] = useState<string | null>(
    null,
  );
  const [isCollapsed, setIsCollapsed] = useState(
    () => isDocked && defaultCollapsed,
  );
  const isConfirmingAbandon =
    confirmingLootKey !== null && confirmingLootKey === pendingLootKey;
  const isDockedCollapsed = isDocked && isCollapsed;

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
      data-testid={isDocked ? "docked-pending-loot-tray" : "field-loot-card"}
      data-collapsed={isDockedCollapsed ? "true" : undefined}
    >
      <div className={styles.header}>
        {isDocked ? (
          <button
            type="button"
            className={styles.headerToggleBtn}
            aria-expanded={!isDockedCollapsed}
            onClick={() => setIsCollapsed((prev) => !prev)}
          >
            <span className={styles.titleMarker} aria-hidden="true" />
            <h2 className={styles.title}>
              {isDockedCollapsed
                ? `전리품 회수 ${pendingLoot.length}건`
                : "전리품 회수"}
            </h2>
            <span className={styles.toggleMeta} aria-hidden="true">
              {isDockedCollapsed ? "▸" : "▾"}
            </span>
          </button>
        ) : (
          <div className={styles.titleGroup}>
            <span className={styles.titleMarker} aria-hidden="true" />
            <h2 className={styles.title}>전리품 회수</h2>
          </div>
        )}

        <div className={styles.headerMeta}>
          {isDockedCollapsed ? (
            <button
              type="button"
              className={styles.claimAllBtn({ size: "compact" })}
              disabled={!canAct || metrics.claimableCount === 0}
              onClick={onClaimAll}
            >
              모두 회수 ({metrics.claimableCount})
            </button>
          ) : (
            <>
              <span className={styles.weightSummary}>
                잔여{" "}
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
            </>
          )}
        </div>
      </div>

      {!isDockedCollapsed && (
        <>
          <div className={styles.slotStrip({ variant })}>
            {metrics.items.map(
              ({ item, itemWeight, canFitWeight, deficitWeight }) => {
                const isBlocked = !canFitWeight;
                const showDeficit = isBlocked && deficitWeight > 0;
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
                    className={styles.slotButton({ variant })}
                    aria-label={
                      isBlocked
                        ? `${item.name} ${formatWeight(itemWeight)}kg 무게 초과 +${formatWeight(deficitWeight)}kg`
                        : `${item.name} ${formatWeight(itemWeight)}kg`
                    }
                    onClick={() => handleInspectLoot(item)}
                  >
                    <div
                      className={styles.slotBox({
                        variant,
                        blocked: isBlocked,
                        pinned: isPinned,
                      })}
                    >
                      <div
                        className={slotStyles.tierPattern({ tier })}
                        aria-hidden="true"
                      />
                      {item.quantity > 1 && (
                        <span className={styles.lootSlotQty}>
                          ×{item.quantity}
                        </span>
                      )}
                      <div className={styles.slotIconWrap({ variant })}>
                        <ItemSlotIcon
                          itemId={item.weaponMasterId}
                          name={item.name}
                          iconKey={item.iconKey}
                          size={isDocked ? 26 : 32}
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
                      <span
                        className={styles.lootSlotBottomBadge({
                          overweight: showDeficit,
                        })}
                      >
                        {showDeficit
                          ? `+${formatWeight(deficitWeight)}kg`
                          : `${formatWeight(itemWeight)}kg`}
                      </span>
                    </div>
                    {!isDocked && (
                      <span
                        className={styles.slotName({ overweight: isBlocked })}
                      >
                        {item.name}
                      </span>
                    )}
                    {!isDocked && craftTagText && (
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

          <div className={styles.actionRow({ variant })}>
            <div className={styles.abandonGroup}>
              {isConfirmingAbandon ? (
                <>
                  <button
                    type="button"
                    className={styles.abandonConfirmBtn({ variant })}
                    disabled={!canAct}
                    onClick={() => {
                      setConfirmingLootKey(null);
                      onAbandonAll();
                    }}
                  >
                    포기 확인
                    <span className={styles.abandonConfirmCount}>
                      &nbsp;({pendingLoot.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    className={styles.abandonCancelBtn({ variant })}
                    onClick={() => setConfirmingLootKey(null)}
                  >
                    취소
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={styles.abandonTriggerBtn({ variant })}
                  disabled={!canAct}
                  onClick={() => setConfirmingLootKey(pendingLootKey)}
                >
                  전리품 포기
                </button>
              )}
            </div>

            <button
              type="button"
              className={styles.claimAllBtn({ size: variant })}
              disabled={!canAct || metrics.claimableCount === 0}
              onClick={onClaimAll}
            >
              모두 회수 ({metrics.claimableCount})
            </button>
          </div>
        </>
      )}
    </section>
  );
}
