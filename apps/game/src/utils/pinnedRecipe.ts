import {
  type BuildingCategory,
  canFillCraftSlot,
  type CraftingRecipe,
  type CraftMaterialStock,
  type CraftTag,
  getCatalogItemById,
  getRecipeChainForTarget,
  listCraftSlotCandidates,
  matchesRecipeBase,
  pickDefaultCraftMaterials,
} from "@webgame/types";

import { BUILDING_CATEGORY_LABELS } from "./buildingCategoryLabels.ts";

/** 레시피 슬롯을 보유 재료로 채울 수 있는지 슬롯별로 판정합니다. */
export function isCraftSlotOwned(
  recipe: CraftingRecipe,
  index: number,
  stock: readonly CraftMaterialStock[],
): boolean {
  if (pickDefaultCraftMaterials(recipe, stock)) return true;
  const tag = recipe.materialSlots[index];
  if (!tag) return false;
  const needed = recipe.materialSlots
    .slice(0, index + 1)
    .filter((slotTag) => slotTag === tag).length;
  const available = listCraftSlotCandidates(tag, stock).reduce(
    (sum, entry) => sum + entry.quantity,
    0,
  );
  return available >= needed;
}

/** 아이템이 고정 레시피(또는 선행 조합 단계)의 기본 장비나 재료 슬롯에 해당하는지 판정합니다. */
export function isItemPinnedForRecipe(
  item: { id?: string; name?: string } | null | undefined,
  pinnedRecipeId: string | null,
): boolean {
  if (!item || !pinnedRecipeId) return false;
  const chain = getRecipeChainForTarget(pinnedRecipeId);
  for (const recipe of chain) {
    if (recipe.materialSlots.some((tag) => canFillCraftSlot(item, tag))) {
      return true;
    }
    if (
      item.id &&
      matchesRecipeBase(recipe, { id: item.id, name: item.name ?? "" })
    ) {
      return true;
    }
    if (
      item.name &&
      (getCatalogItemById(recipe.baseEquipmentId)?.name === item.name ||
        recipe.compatibleBaseNames.includes(item.name))
    ) {
      return true;
    }
  }
  return false;
}

export interface PinnedRecipeProgress {
  hasBase: boolean;
  collectedMaterialCount: number;
  totalMaterialCount: number;
  missingTags: CraftTag[];
  isReadyToCraft: boolean;
}

/** 고정 레시피의 기본 장비 보유 여부와 재료 슬롯 수집 진행도를 계산합니다. */
export function getPinnedRecipeProgress(
  recipe: CraftingRecipe,
  ownedWeapons: readonly { id: string; name: string }[],
  materialStock: readonly CraftMaterialStock[],
): PinnedRecipeProgress {
  const hasBase = ownedWeapons.some((weapon) =>
    matchesRecipeBase(recipe, weapon),
  );
  const totalMaterialCount = recipe.materialSlots.length;
  const missingTags: CraftTag[] = [];
  let collectedMaterialCount = 0;

  for (let index = 0; index < totalMaterialCount; index += 1) {
    const tag = recipe.materialSlots[index];
    if (!tag) continue;
    if (isCraftSlotOwned(recipe, index, materialStock)) {
      collectedMaterialCount += 1;
    } else {
      missingTags.push(tag);
    }
  }

  return {
    hasBase,
    collectedMaterialCount,
    totalMaterialCount,
    missingTags,
    isReadyToCraft: hasBase && missingTags.length === 0,
  };
}

/** 고정 레시피의 제작 카테고리·티어를 충족하고 미사용·미봉쇄 상태인 건물만 필터링합니다. */
export function filterEligibleCraftBuildings<
  T extends { id: number; category?: BuildingCategory },
>(
  buildings: readonly T[],
  recipe: CraftingRecipe,
  usedCraftBuildingIds: readonly number[],
  isLockedDown: (building: T) => boolean,
  getMaxTier: (building: T) => number,
): T[] {
  const usedSet = new Set(usedCraftBuildingIds);
  return buildings.filter((building) => {
    if (building.category !== recipe.buildingCategory) return false;
    if (usedSet.has(building.id)) return false;
    if (isLockedDown(building)) return false;
    if (getMaxTier(building) < recipe.tier) return false;
    return true;
  });
}

/** 이용 가능한 제작 시설이 남아 있지 않을 때 표시할 경고 토스트 문구를 생성합니다. */
export function formatUnavailableFacilityMessage(
  buildingCategory: CraftingRecipe["buildingCategory"],
  requiredTier: CraftingRecipe["tier"] = 1,
): string {
  const categoryLabel = BUILDING_CATEGORY_LABELS[buildingCategory];
  return `이용 가능한 ${categoryLabel} 제작 시설(T${requiredTier}+)이 남아 있지 않습니다.`;
}
