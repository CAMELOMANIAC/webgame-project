import {
  type ItemKind,
  WEAPON_TAG_LABELS,
  type WeaponTag,
} from "@webgame/types";

export interface AuctionItemMetaInput {
  itemKind: ItemKind;
  damage: number;
  weight: number;
}

export function formatAuctionItemMeta(item: AuctionItemMetaInput): string {
  const parts: string[] = [];
  if (item.itemKind === "EQUIPMENT" && item.damage > 0) {
    parts.push(`ATK ${item.damage}`);
  }
  parts.push(`WT ${item.weight}`);
  return parts.join(" · ");
}

export function resolveAuctionTagLabels(tags: readonly WeaponTag[]): string[] {
  return tags
    .map((tag) => WEAPON_TAG_LABELS[tag] ?? tag)
    .filter((label) => label.length > 0);
}
