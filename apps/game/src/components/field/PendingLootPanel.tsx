import { useDraggable, useDroppable } from "@dnd-kit/core";
import { type PendingLootItem, resolveItemVisualTier } from "@webgame/types";
import { useAtomValue } from "jotai";
import { type MouseEvent, type PointerEvent, useRef, useState } from "react";

import { pinnedRecipeIdAtom } from "@/atoms/raidAtom";
import { pinnedIngredientDot } from "@/components/itemSlot/ItemSlot.css";
import { ItemSlotIcon } from "@/components/itemSlot/ItemSlotContent";
import TierMark from "@/components/itemSlot/TierMark";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";
import { useToast } from "@/utils/hooks/useToast";
import {
  createLootDragId,
  formatWeight,
  pickFittingLootIds,
  resolveLootSelection,
} from "@/utils/pendingLoot";
import { isItemPinnedForRecipe } from "@/utils/pinnedRecipe";

import * as styles from "./PendingLootPanel.css";

export const FIELD_LOOT_DROP_ID = "field-loot-drop";

const LONG_PRESS_MS = 450;
const LONG_PRESS_MOVE_TOLERANCE = 8;

export interface PendingLootPanelProps {
  pendingLoot: readonly PendingLootItem[];
  currentWeight: number;
  maxWeight: number;
  canAct: boolean;
  /** 가방이 열려 있으면 고르기 대신 끌어서 옮긴다. */
  isBackpackOpen: boolean;
  /** 가방·장비 아이템을 끄는 중이면 이 창에 내려놓을 수 있다. */
  acceptsDrop?: boolean;
  onClaimSelected: (lootIds: string[]) => void;
  onAbandonAll: () => void;
  onToggleBackpack: () => void;
}

export function PendingLootPanel({
  pendingLoot,
  currentWeight,
  maxWeight,
  canAct,
  isBackpackOpen,
  acceptsDrop = false,
  onClaimSelected,
  onAbandonAll,
  onToggleBackpack,
}: PendingLootPanelProps) {
  const toast = useToast();
  const { onInspectSlot } = useSlotInteraction();
  const { setNodeRef, isOver } = useDroppable({
    id: FIELD_LOOT_DROP_ID,
    disabled: !acceptsDrop,
  });

  // 처음 나온 전리품은 무게가 되는 만큼 골라 두고, 이후에는 직접 고른 상태를 지킨다.
  const [pick, setPick] = useState(() => ({
    knownIds: pendingLoot.map((item) => item.id),
    pickedIds: pickFittingLootIds(pendingLoot, currentWeight, maxWeight),
  }));
  const isNewLoot =
    pendingLoot.length > 0 &&
    pendingLoot.every((item) => !pick.knownIds.includes(item.id));
  const pickedIds = isNewLoot
    ? pickFittingLootIds(pendingLoot, currentWeight, maxWeight)
    : pick.pickedIds;
  if (isNewLoot) {
    setPick({ knownIds: pendingLoot.map((item) => item.id), pickedIds });
  }

  const selection = resolveLootSelection(
    pendingLoot,
    pickedIds,
    currentWeight,
    maxWeight,
  );
  const selectedCount = selection.selectedIds.length;
  const leftCount = pendingLoot.length - selectedCount;

  const inspect = (item: PendingLootItem) => {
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

  const toggle = (item: PendingLootItem, deficitWeight: number) => {
    const isSelected = selection.selectedIds.includes(item.id);
    if (!isSelected && deficitWeight > 0) {
      toast.negative(
        `${formatWeight(deficitWeight)}kg을 더 비워야 챙길 수 있습니다.`,
        { key: "loot-overweight" },
      );
      return;
    }
    setPick((prev) => ({
      ...prev,
      pickedIds: isSelected
        ? selection.selectedIds.filter((id) => id !== item.id)
        : [...selection.selectedIds, item.id],
    }));
  };

  return (
    <section
      ref={setNodeRef}
      aria-label="전리품"
      className={styles.container({ over: isOver })}
      data-testid="pending-loot-panel"
    >
      <div className={styles.header}>
        <h2 className={styles.title}>전리품</h2>
        <div className={styles.headerMeta}>
          <span className={styles.weightSummary}>
            {isBackpackOpen ? "적재" : "챙기면"}{" "}
            <strong className={styles.weightValue}>
              {formatWeight(
                isBackpackOpen ? currentWeight : selection.totalWeight,
              )}
              /{formatWeight(maxWeight)}kg
            </strong>
          </span>
          <button
            type="button"
            className={styles.backpackButton({ open: isBackpackOpen })}
            aria-pressed={isBackpackOpen}
            onClick={onToggleBackpack}
          >
            가방
          </button>
        </div>
      </div>

      <div className={styles.grid}>
        {selection.items.map(({ item, itemWeight, deficitWeight }) => (
          <LootCell
            key={item.id}
            item={item}
            itemWeight={itemWeight}
            isSelected={selection.selectedIds.includes(item.id)}
            isOverweight={deficitWeight > 0}
            isDragMode={isBackpackOpen}
            canAct={canAct}
            onToggle={() => toggle(item, deficitWeight)}
            onInspect={() => inspect(item)}
          />
        ))}
      </div>

      {!isBackpackOpen && (
        <div className={styles.actionRow}>
          <button
            type="button"
            className={styles.actionButton({
              tone: selectedCount > 0 ? "primary" : "secondary",
            })}
            disabled={!canAct}
            onClick={() =>
              selectedCount > 0
                ? onClaimSelected(selection.selectedIds)
                : onAbandonAll()
            }
          >
            {selectedCount > 0 ? `${selectedCount}개 챙기기` : "두고 가기"}
          </button>
          {leftCount > 0 && (
            <span className={styles.leftCount}>두고 갈 물건 {leftCount}개</span>
          )}
        </div>
      )}
    </section>
  );
}

interface LootCellProps {
  item: PendingLootItem;
  itemWeight: number;
  isSelected: boolean;
  isOverweight: boolean;
  isDragMode: boolean;
  canAct: boolean;
  onToggle: () => void;
  onInspect: () => void;
}

function LootCell({
  item,
  itemWeight,
  isSelected,
  isOverweight,
  isDragMode,
  canAct,
  onToggle,
  onInspect,
}: LootCellProps) {
  const pinnedRecipeId = useAtomValue(pinnedRecipeIdAtom);
  const { isClickSuppressed } = useSlotInteraction();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: createLootDragId(item.id),
    disabled: !isDragMode || !canAct,
  });
  const pressRef = useRef<{
    startedAt: number;
    x: number;
    y: number;
    isLong: boolean;
  } | null>(null);
  const ignoreClickRef = useRef(false);

  const clearPress = () => {
    pressRef.current = null;
  };

  // 누르는 도중에 시트를 열면 손을 떼는 동작이 바깥 누르기로 처리돼 곧바로 닫힌다.
  // 화면이 바빠도 짧은 탭을 길게 누른 것으로 오해하지 않게 이벤트 시각으로 잰다.
  const finishPress = (event: PointerEvent) => {
    const press = pressRef.current;
    clearPress();
    if (
      !press ||
      (!press.isLong && event.timeStamp - press.startedAt < LONG_PRESS_MS)
    ) {
      return;
    }
    ignoreClickRef.current = true;
    setTimeout(onInspect, 0);
  };

  // 고르기에서는 누르기가 선택이라 상세는 길게 누르거나 우클릭해서 연다.
  const pickHandlers = {
    role: "checkbox",
    "aria-checked": isSelected,
    onPointerDown: (event: PointerEvent) => {
      ignoreClickRef.current = false;
      pressRef.current = {
        startedAt: event.timeStamp,
        x: event.clientX,
        y: event.clientY,
        isLong: false,
      };
    },
    onPointerMove: (event: PointerEvent) => {
      const press = pressRef.current;
      if (
        press &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) >
          LONG_PRESS_MOVE_TOLERANCE
      ) {
        clearPress();
      }
    },
    onPointerUp: finishPress,
    onPointerCancel: clearPress,
    onContextMenu: (event: MouseEvent) => {
      event.preventDefault();
      if (pressRef.current) pressRef.current.isLong = true;
      else if (!ignoreClickRef.current) onInspect();
    },
  };

  const handleClick = (event: MouseEvent) => {
    if (isDragMode) {
      if (!isClickSuppressed?.()) onInspect();
      return;
    }
    // detail이 0이면 키보드로 누른 것이라 길게 누르기와 상관없다.
    if (ignoreClickRef.current && event.detail !== 0) {
      ignoreClickRef.current = false;
      return;
    }
    onToggle();
  };

  const state = isDragMode ? "drag" : isSelected ? "selected" : "unselected";
  const isPinned = isItemPinnedForRecipe(
    { id: item.weaponMasterId, name: item.name },
    pinnedRecipeId,
  );
  const quantityLabel = item.quantity > 1 ? ` ${item.quantity}개` : "";

  return (
    <button
      ref={setNodeRef}
      type="button"
      className={styles.cell({ state, dragging: isDragging })}
      {...(isDragMode ? { ...attributes, ...listeners } : pickHandlers)}
      aria-label={`${item.name}${quantityLabel} ${formatWeight(itemWeight)}kg`}
      onClick={handleClick}
    >
      <span
        className={styles.cellImage({ dimmed: state === "unselected" })}
        aria-hidden="true"
      >
        <ItemSlotIcon
          itemId={item.weaponMasterId}
          name={item.name}
          iconKey={item.iconKey}
        />
      </span>
      <TierMark
        tier={resolveItemVisualTier({
          id: item.weaponMasterId,
          name: item.name,
        })}
      />
      {isPinned && (
        <span
          className={pinnedIngredientDot({
            besideQuantity: true,
            placement: "bottom",
          })}
          aria-label="고정 레시피 재료"
          title="고정 레시피 재료"
        />
      )}
      <span
        className={styles.cellName({ dimmed: state === "unselected" })}
        aria-hidden="true"
      >
        {item.name}
      </span>
      <span
        className={styles.cellWeight({
          tone:
            state === "unselected"
              ? isOverweight
                ? "negative"
                : "dimmed"
              : "default",
        })}
        aria-hidden="true"
      >
        {item.quantity > 1 && (
          <span className={styles.cellQuantity}>×{item.quantity}</span>
        )}
        {formatWeight(itemWeight)}kg
      </span>
    </button>
  );
}
