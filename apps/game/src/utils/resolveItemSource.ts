import {
  BASE_EQUIPMENTS,
  type CatalogWeaponMaster,
  CRAFT_TAG_LABELS,
  CRAFTING_MATERIALS,
  CRAFTING_RECIPES,
  type CraftTag,
  type DistrictKind,
  findEnemyArchetypesByDropId,
  findMaterialDistricts,
  getCatalogItemById,
  matchesRecipeBase,
  STORY_BUILDING_EVENTS,
} from "@webgame/types";

import { BUILDING_CATEGORY_LABELS } from "./buildingCategoryLabels";

const DISTRICT_KIND_LABELS: Record<DistrictKind, string> = {
  RESIDENTIAL: "주거 구역",
  COMMERCIAL: "상업 구역",
  INDUSTRIAL: "산업·물류 구역",
  MEDICAL: "의료 구역",
  INFRA: "기반 시설 구역",
};

export function resolveItemSource(itemId: string | undefined): string | null {
  if (!itemId) return null;

  const recipe = CRAFTING_RECIPES.find((r) => r.resultEquipmentId === itemId);
  if (recipe) {
    const categoryLabel = BUILDING_CATEGORY_LABELS[recipe.buildingCategory];
    const baseName =
      getCatalogItemById(recipe.baseEquipmentId)?.name ??
      recipe.baseEquipmentId;
    const materialNames = recipe.materialSlots
      .map((tag) => CRAFT_TAG_LABELS[tag])
      .join(" + ");
    return `${categoryLabel} 건물 조합 (${recipe.tier}단계) · ${baseName} + ${materialNames}`;
  }

  const districts = findMaterialDistricts(itemId);
  if (districts.length > 0) {
    return `탐사 수색 · ${districts.map((d) => d.name).join(", ")}`;
  }

  const guaranteedDroppers = findEnemyArchetypesByDropId(itemId).filter(
    (archetype) => archetype.guaranteedRewardId === itemId,
  );
  if (guaranteedDroppers.length > 0) {
    const npcNames = guaranteedDroppers.map((npc) => npc.name).join(", ");
    const districtLabels = Array.from(
      new Set(
        guaranteedDroppers.flatMap((npc) =>
          npc.districtKinds.map((kind) => DISTRICT_KIND_LABELS[kind]),
        ),
      ),
    ).join(", ");
    return `적 처치 확정 드롭 · ${npcNames} (${districtLabels})`;
  }

  const storyEvents = STORY_BUILDING_EVENTS.filter((event) =>
    event.choices?.some((choice) =>
      choice.outcomes?.some((outcome) =>
        outcome.rewardItemIds?.includes(itemId),
      ),
    ),
  );
  if (storyEvents.length > 0) {
    return `건물 이벤트 · ${storyEvents.map((e) => e.title).join(", ")}`;
  }

  if (BASE_EQUIPMENTS.some((eq) => eq.id === itemId)) {
    return "기본 장비 · 초기 지급 / 적 드롭";
  }

  if (itemId === "hanlim-relief-carbine") {
    return "기업 보급 · 초기 지급 / 적 드롭";
  }

  if (itemId === "hanlim-control-baton") {
    return "기업 제식 · 순찰 요원 드롭";
  }

  if (CRAFTING_MATERIALS.some((mat) => mat.id === itemId)) {
    return "의료 · 생체 재료 · 탐사 / 이벤트";
  }

  return null;
}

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
