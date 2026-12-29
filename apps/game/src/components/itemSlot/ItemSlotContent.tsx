import {
  CRAFT_TAG_LABELS,
  getItemCraftTags,
  resolveItemVisualTier,
} from "@webgame/types";
import {
  GiBattleAxe,
  GiBowieKnife,
  GiBroadsword,
  GiRegeneration,
  GiRifle,
  GiShardSword,
  GiTargetArrows,
  GiWizardStaff,
} from "react-icons/gi";

import { resolveItemImageSrc } from "@/assets/items";

import * as styles from "./ItemSlot.css";

const icons = {
  DAGGER: GiBowieKnife,
  SWORD: GiBroadsword,
  RIFLE: GiRifle,
  AXE: GiBattleAxe,
  STAFF: GiWizardStaff,
  HEAL: GiRegeneration,
  TARGET: GiTargetArrows,
};

interface ItemSlotIconProps {
  itemId?: string;
  name?: string;
  iconKey?: string;
  size?: number;
}

export function ItemSlotIcon({
  itemId,
  name,
  iconKey,
  size = 38,
}: ItemSlotIconProps) {
  const imageSrc = resolveItemImageSrc(itemId, name);
  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt=""
        aria-hidden="true"
        draggable={false}
        className={styles.itemImage}
      />
    );
  }
  const Icon = icons[iconKey as keyof typeof icons] ?? GiShardSword;
  return (
    <Icon
      size={Math.min(size, 20)}
      className={styles.fallbackIcon}
      aria-hidden="true"
    />
  );
}

interface ItemSlotContentProps {
  name: string;
  itemId?: string;
  iconKey?: string;
  quantity?: number;
  isPinnedIngredient?: boolean;
  showCraftTags?: boolean;
  /** 위쪽에 이름을 겹쳐 놓는 칸에서는 수량·고정 표시를 아래로 내린다. */
  badgePlacement?: "top" | "bottom";
}

export default function ItemSlotContent({
  name,
  itemId,
  iconKey,
  quantity = 1,
  isPinnedIngredient = false,
  showCraftTags = true,
  badgePlacement = "top",
}: ItemSlotContentProps) {
  const tier = resolveItemVisualTier({ id: itemId, name });
  const craftTags = showCraftTags ? getItemCraftTags({ id: itemId, name }) : [];
  const craftTagText =
    craftTags.length > 0
      ? craftTags.map((tag) => CRAFT_TAG_LABELS[tag]).join("·")
      : null;

  return (
    <>
      <div className={styles.tierPattern({ tier })} aria-hidden="true" />
      {craftTagText && (
        <span className={styles.craftTagBadge} data-testid="craft-tag-badge">
          {craftTagText}
        </span>
      )}
      {isPinnedIngredient && (
        <span
          className={styles.pinnedIngredientDot({
            besideQuantity: quantity > 1,
            placement: badgePlacement,
          })}
          data-testid="pinned-ingredient-badge"
          aria-label="고정 레시피 재료"
          title="고정 레시피 재료"
        />
      )}
      <ItemSlotIcon itemId={itemId} name={name} iconKey={iconKey} size={38} />
      {quantity > 1 && (
        <span
          className={styles.quantityBadge({ placement: badgePlacement })}
          aria-hidden="true"
        >
          ×{quantity}
        </span>
      )}
    </>
  );
}
