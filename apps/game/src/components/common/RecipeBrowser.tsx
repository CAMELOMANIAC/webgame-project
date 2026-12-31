import {
  CRAFT_TAG_LABELS,
  CRAFTING_RECIPES,
  type CraftingRecipe,
  type CraftMaterialStock,
  getCatalogItemById,
  matchesRecipeBase,
  pickDefaultCraftMaterials,
} from "@webgame/types";
import { type MouseEvent, useMemo, useState } from "react";
import { RiSearchLine } from "react-icons/ri";

import { resolveItemImageSrc } from "@/assets/items";
import type { InspectedItem } from "@/components/itemSlot/ItemDetailModal";
import { BUILDING_CATEGORY_LABELS } from "@/utils/buildingCategoryLabels";
import { isCraftSlotOwned } from "@/utils/pinnedRecipe";

import * as styles from "./RecipeBrowser.css";
import * as recipeCardStyles from "./recipeCard.css";

export interface RecipeBrowserProps {
  ownedWeapons: readonly { id: string; name: string }[];
  materialStock: readonly CraftMaterialStock[];
  pinnedRecipeId: string | null;
  selectedMaterialId?: string | null;
  defaultShowAll?: boolean;
  /** 보유량을 아직 모를 때 재료를 '없음'으로 표시하지 않는다. */
  isStockUnknown?: boolean;
  onSelectRecipe: (recipe: CraftingRecipe) => void;
  onSelectBaseEquipment?: (
    e: MouseEvent<HTMLButtonElement>,
    recipe: CraftingRecipe,
  ) => void;
  onSelectIngredient?: (
    e: MouseEvent<HTMLButtonElement>,
    recipe: CraftingRecipe,
    slotIndex: number,
  ) => void;
  onInspectResultItem?: (item: InspectedItem) => void;
}

export function RecipeBrowser({
  ownedWeapons,
  materialStock,
  pinnedRecipeId,
  selectedMaterialId = null,
  defaultShowAll = false,
  isStockUnknown = false,
  onSelectRecipe,
  onSelectBaseEquipment,
  onSelectIngredient,
  onInspectResultItem,
}: RecipeBrowserProps) {
  const [showAllRecipes, setShowAllRecipes] = useState(defaultShowAll);

  const sortedRecipes = useMemo(
    () =>
      [...CRAFTING_RECIPES].sort((a, b) => {
        const aPinned = a.id === pinnedRecipeId ? 4 : 0;
        const bPinned = b.id === pinnedRecipeId ? 4 : 0;
        const aBase = ownedWeapons.some((w) => matchesRecipeBase(a, w));
        const bBase = ownedWeapons.some((w) => matchesRecipeBase(b, w));
        const aMats = pickDefaultCraftMaterials(a, materialStock) !== null;
        const bMats = pickDefaultCraftMaterials(b, materialStock) !== null;
        const aScore = aPinned + (aBase ? 2 : 0) + (aBase && aMats ? 1 : 0);
        const bScore = bPinned + (bBase ? 2 : 0) + (bBase && bMats ? 1 : 0);
        return bScore - aScore;
      }),
    [materialStock, ownedWeapons, pinnedRecipeId],
  );

  const upgradeableRecipes = useMemo(
    () =>
      sortedRecipes.filter(
        (recipe) =>
          recipe.id === pinnedRecipeId ||
          ownedWeapons.some((w) => matchesRecipeBase(recipe, w)),
      ),
    [ownedWeapons, pinnedRecipeId, sortedRecipes],
  );

  const visibleRecipes = showAllRecipes ? sortedRecipes : upgradeableRecipes;
  const hasHiddenRecipes = sortedRecipes.length > upgradeableRecipes.length;

  return (
    <div className={styles.browserList} data-testid="recipe-browser">
      {visibleRecipes.length === 0 ? (
        <p className={styles.emptyMessage}>
          현재 보유 장비로 업그레이드 가능한 레시피가 없습니다.
        </p>
      ) : (
        visibleRecipes.map((recipe) => {
          const resultCatalog = getCatalogItemById(recipe.resultEquipmentId);
          const resultName = resultCatalog?.name ?? recipe.resultEquipmentId;
          const baseName =
            getCatalogItemById(recipe.baseEquipmentId)?.name ??
            recipe.baseEquipmentId;
          const itemBackdrop = resolveItemImageSrc(
            recipe.resultEquipmentId,
            resultName,
          );
          const hasBase = ownedWeapons.some((w) =>
            matchesRecipeBase(recipe, w),
          );
          const isCardSelected = pinnedRecipeId === recipe.id;

          return (
            <div
              key={recipe.id}
              role="button"
              tabIndex={0}
              aria-pressed={isCardSelected}
              data-testid={`recipe-card-${recipe.id}`}
              className={styles.recipeCard({
                active: isCardSelected,
              })}
              onClick={() => onSelectRecipe(recipe)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectRecipe(recipe);
                }
              }}
            >
              {itemBackdrop && (
                <span
                  aria-hidden="true"
                  className={recipeCardStyles.recipeBackdropWrap}
                >
                  <span
                    className={recipeCardStyles.recipeBackdrop}
                    style={{
                      backgroundImage: `url(${itemBackdrop})`,
                    }}
                  />
                </span>
              )}
              <div className={recipeCardStyles.recipeCardContent}>
                <div className={recipeCardStyles.recipeHeader}>
                  <div className={recipeCardStyles.recipeTitleGroup}>
                    <span className={styles.tierTag}>
                      T{recipe.tier} ·{" "}
                      {BUILDING_CATEGORY_LABELS[recipe.buildingCategory]}
                    </span>
                    <span className={recipeCardStyles.recipeName}>
                      {resultName}
                    </span>
                    {isCardSelected && (
                      <span className={styles.pinnedBadge}>고정됨</span>
                    )}
                  </div>
                  {resultCatalog && onInspectResultItem && (
                    <button
                      type="button"
                      className={recipeCardStyles.recipeDetailBtn}
                      aria-label={`${resultName} 상세 보기`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onInspectResultItem({
                          id: resultCatalog.id,
                          masterId: resultCatalog.id,
                          name: resultCatalog.name,
                          iconKey: resultCatalog.iconKey,
                          weight: resultCatalog.weight,
                          value: resultCatalog.value,
                          weaponData: resultCatalog,
                        });
                      }}
                    >
                      <RiSearchLine size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className={recipeCardStyles.recipeIngredientsRow}>
                  <button
                    type="button"
                    className={recipeCardStyles.recipeBaseBadge({
                      interactive: true,
                      owned: hasBase || isStockUnknown,
                      selected:
                        isCardSelected &&
                        selectedMaterialId === recipe.baseEquipmentId,
                    })}
                    onClick={(e) => {
                      if (onSelectBaseEquipment) {
                        onSelectBaseEquipment(e, recipe);
                      } else {
                        e.stopPropagation();
                        onSelectRecipe(recipe);
                      }
                    }}
                  >
                    {baseName}
                  </button>
                  {recipe.materialSlots.map((tag, slotIndex) => {
                    const hasMat = isCraftSlotOwned(
                      recipe,
                      slotIndex,
                      materialStock,
                    );
                    const isMatSelected =
                      isCardSelected &&
                      selectedMaterialId === `slot:${slotIndex}`;
                    return (
                      <button
                        key={`${tag}-${slotIndex}`}
                        type="button"
                        className={recipeCardStyles.ingredientChip({
                          interactive: true,
                          owned: hasMat || isStockUnknown,
                          selected: isMatSelected,
                        })}
                        onClick={(e) => {
                          if (onSelectIngredient) {
                            onSelectIngredient(e, recipe, slotIndex);
                          } else {
                            e.stopPropagation();
                            onSelectRecipe(recipe);
                          }
                        }}
                      >
                        {CRAFT_TAG_LABELS[tag]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })
      )}
      {hasHiddenRecipes && (
        <button
          type="button"
          className={styles.showMoreBtn}
          onClick={() => setShowAllRecipes((prev) => !prev)}
        >
          {showAllRecipes
            ? "보유 장비 업그레이드만 보기"
            : `전체 레시피 보기 (${sortedRecipes.length})`}
        </button>
      )}
    </div>
  );
}
