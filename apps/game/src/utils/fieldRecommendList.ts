import {
  type CraftingRecipe,
  type CraftMaterialStock,
  matchesRecipeBase,
  pickDefaultCraftMaterials,
} from "@webgame/types";

import type { RecommendedDestination } from "@/utils/recommendedDestinations";

export interface OwnedWeaponSummary {
  id: string;
  name: string;
}

export interface VisibleRecommendedDestinationsResult<
  T extends RecommendedDestination & { isCurrent: boolean },
> {
  coreDestinations: T[];
  hiddenCount: number;
  visibleDestinations: T[];
}

export interface VisibleCraftingRecipesResult {
  sortedRecipes: CraftingRecipe[];
  upgradeableRecipes: CraftingRecipe[];
  visibleRecipes: CraftingRecipe[];
  hasHiddenRecipes: boolean;
}

export function selectVisibleRecommendedDestinations<
  T extends RecommendedDestination & { isCurrent: boolean },
>(
  recommendedDestinations: readonly T[],
  usedCraftBuildingIds: readonly number[] | undefined,
  showAllDestinations: boolean,
): VisibleRecommendedDestinationsResult<T> {
  const usedCraftSet = new Set(usedCraftBuildingIds ?? []);
  const seenFacilityCategories = new Set<string>();
  const coreDestinations = recommendedDestinations.filter((d) => {
    if (
      d.category === "MISSION" ||
      d.category === "EXTRACTION" ||
      d.isCurrent
    ) {
      return true;
    }
    if (d.buildingCategory) {
      if (d.buildingId !== undefined && usedCraftSet.has(d.buildingId)) {
        return false;
      }
      if (seenFacilityCategories.has(d.buildingCategory)) {
        return false;
      }
      seenFacilityCategories.add(d.buildingCategory);
      return true;
    }
    return false;
  });
  const hiddenCount = recommendedDestinations.length - coreDestinations.length;
  const visibleDestinations = showAllDestinations
    ? [...recommendedDestinations]
    : coreDestinations;

  return {
    coreDestinations,
    hiddenCount,
    visibleDestinations,
  };
}

export function selectVisibleCraftingRecipes(
  recipes: readonly CraftingRecipe[],
  ownedWeapons: readonly OwnedWeaponSummary[],
  materialStock: readonly CraftMaterialStock[],
  showAllRecipes: boolean,
): VisibleCraftingRecipesResult {
  const sortedRecipes = [...recipes].sort((a, b) => {
    const aBase = ownedWeapons.some((w) => matchesRecipeBase(a, w));
    const bBase = ownedWeapons.some((w) => matchesRecipeBase(b, w));
    const aMats = pickDefaultCraftMaterials(a, materialStock) !== null;
    const bMats = pickDefaultCraftMaterials(b, materialStock) !== null;
    const aScore = (aBase ? 2 : 0) + (aBase && aMats ? 1 : 0);
    const bScore = (bBase ? 2 : 0) + (bBase && bMats ? 1 : 0);
    return bScore - aScore;
  });
  const upgradeableRecipes = sortedRecipes.filter((recipe) =>
    ownedWeapons.some((w) => matchesRecipeBase(recipe, w)),
  );
  const visibleRecipes = showAllRecipes ? sortedRecipes : upgradeableRecipes;
  const hasHiddenRecipes = sortedRecipes.length > upgradeableRecipes.length;

  return {
    sortedRecipes,
    upgradeableRecipes,
    visibleRecipes,
    hasHiddenRecipes,
  };
}
