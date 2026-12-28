import { useDraggable, useDroppable } from "@dnd-kit/core";
import type { Item } from "@webgame/types";
import { useAtomValue } from "jotai";

import { isCombatAtom, pinnedRecipeIdAtom } from "@/atoms/raidAtom";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";
import { formatSlotAriaLabel } from "@/utils/itemSlotLabel";
import { isItemPinnedForRecipe } from "@/utils/pinnedRecipe";

import * as styles from "./ItemSlot.css";
import ItemSlotContent from "./ItemSlotContent";

interface BackpackProps {
  item: Item;
  index?: number;
}

const BackpackSlot = ({ item, index }: BackpackProps) => {
  const isCombat = useAtomValue(isCombatAtom);
  const pinnedRecipeId = useAtomValue(pinnedRecipeIdAtom);
  const { onInspectSlot, isClickSuppressed } = useSlotInteraction();
  const isEmpty = item?.id.toString().includes("empty");

  const isPinnedIngredient =
    !isEmpty &&
    isItemPinnedForRecipe(
      { id: item.masterId, name: item.name },
      pinnedRecipeId,
    );

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: item?.id,
    disabled: isCombat,
  });

  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: item?.id,
    disabled: isCombat || isEmpty,
  });

  const combinedRef = (node: HTMLElement | null) => {
    setDropRef(node);
    setDragRef(node);
  };

  const slotState = isOver
    ? "casting"
    : isEmpty
      ? "empty"
      : isPinnedIngredient
        ? "pinned"
        : "occupied";

  return (
    <div
      ref={combinedRef}
      className={`${styles.slot({ state: slotState })} ${isDragging ? styles.dragging : ""} ${isCombat || isEmpty ? styles.staticSlot : ""}`}
      onClick={() => {
        if (isEmpty || isClickSuppressed?.()) return;
        onInspectSlot?.({ source: "backpack", item, index });
      }}
      {...attributes}
      {...listeners}
      aria-label={
        isEmpty ? undefined : formatSlotAriaLabel(item.name, item.quantity)
      }
    >
      {!isEmpty && (
        <ItemSlotContent
          name={item.name}
          itemId={item.masterId}
          iconKey={item.iconKey}
          quantity={item.quantity}
          isPinnedIngredient={isPinnedIngredient}
        />
      )}
    </div>
  );
};

export default BackpackSlot;
