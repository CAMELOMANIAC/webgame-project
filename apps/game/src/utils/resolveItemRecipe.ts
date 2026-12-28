import {
  type CatalogWeaponMaster,
  CRAFT_TAG_LABELS,
  CRAFTING_RECIPES,
  type CraftTag,
  getCatalogItemById,
  matchesRecipeBase,
} from "@webgame/types";

import { BUILDING_CATEGORY_LABELS } from "./buildingCategoryLabels";

export interface ItemRecipeInfo {
  recipeId: string;
  tier: 1 | 2 | 3;
  buildingLabel: string;
  baseEquipmentId: string;
  baseName: string;
  baseCatalog?: CatalogWeaponMaster;
  materialLabels: string[];
}

export function resolveItemRecipe(
  itemId: string | undefined,
): ItemRecipeInfo | null {
  if (!itemId) return null;
  const recipe = CRAFTING_RECIPES.find((r) => r.resultEquipmentId === itemId);
  if (!recipe) return null;

  const baseCatalog = getCatalogItemById(recipe.baseEquipmentId);
  return {
    recipeId: recipe.id,
    tier: recipe.tier,
    buildingLabel: BUILDING_CATEGORY_LABELS[recipe.buildingCategory],
    baseEquipmentId: recipe.baseEquipmentId,
    baseName: baseCatalog?.name ?? recipe.baseEquipmentId,
    baseCatalog,
    materialLabels: recipe.materialSlots.map((tag) => CRAFT_TAG_LABELS[tag]),
  };
}

export interface ItemCraftTarget {
  recipeId: string;
  resultEquipmentId: string;
  resultName: string;
  resultCatalog?: CatalogWeaponMaster;
}

export function resolveItemCraftTargets(params: {
  id?: string;
  name: string;
  craftTags?: readonly CraftTag[];
}): ItemCraftTarget[] {
  const craftTags = params.craftTags ?? [];
  const itemRef = { id: params.id ?? "", name: params.name };

  return CRAFTING_RECIPES.flatMap((recipe) => {
    const isBase = matchesRecipeBase(recipe, itemRef);
    const isMaterial = craftTags.some((tag) =>
      recipe.materialSlots.includes(tag),
    );
    if (!isBase && !isMaterial) return [];

    const resultCatalog = getCatalogItemById(recipe.resultEquipmentId);
    const resultName = resultCatalog?.name ?? recipe.resultEquipmentId;

    return [
      {
        recipeId: recipe.id,
        resultEquipmentId: recipe.resultEquipmentId,
        resultName,
        resultCatalog,
      },
    ];
  });
}
