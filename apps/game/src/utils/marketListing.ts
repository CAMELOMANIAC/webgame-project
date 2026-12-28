import {
  type ItemKind,
  STAT_LABELS,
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
    parts.push(`${STAT_LABELS.damage} ${item.damage}`);
  }
  parts.push(`${STAT_LABELS.weight} ${item.weight}`);
  return parts.join(" · ");
}

export function resolveAuctionTagLabels(tags: readonly WeaponTag[]): string[] {
  return tags
    .map((tag) => WEAPON_TAG_LABELS[tag] ?? tag)
    .filter((label) => label.length > 0);
}

export interface BidSheetValidation {
  invalid: boolean;
  label: string;
}

export function getBidSheetValidation(
  parsedBid: number,
  minNextBid: number,
  credits: number,
  isRebid: boolean,
): BidSheetValidation {
  if (!Number.isFinite(parsedBid) || parsedBid < minNextBid) {
    return {
      invalid: true,
      label: `최소 ${minNextBid.toLocaleString()} CR`,
    };
  }
  if (credits < parsedBid) {
    return {
      invalid: true,
      label: "크레딧 부족",
    };
  }
  return {
    invalid: false,
    label: `${parsedBid.toLocaleString()} CR ${isRebid ? "재입찰하기" : "입찰하기"}`,
  };
}
