import {
  CRAFT_TAG_LABELS,
  type CraftingRecipe,
  type CraftMaterialStock,
  getCatalogItemById,
} from "@webgame/types";
import { RiCloseLine, RiCompass3Line } from "react-icons/ri";

import { BUILDING_CATEGORY_LABELS } from "@/utils/buildingCategoryLabels";
import { getPinnedRecipeProgress } from "@/utils/pinnedRecipe";

import * as styles from "./PinnedRecipeTrackerBar.css";

interface PinnedRecipeTrackerBarProps {
  recipe: CraftingRecipe;
  ownedWeapons: readonly { id: string; name: string }[];
  materialStock: readonly CraftMaterialStock[];
  canRoute: boolean;
  onRouteToFacility: (recipe: CraftingRecipe) => void;
  onUnpin: () => void;
}

export function PinnedRecipeTrackerBar({
  recipe,
  ownedWeapons,
  materialStock,
  canRoute,
  onRouteToFacility,
  onUnpin,
}: PinnedRecipeTrackerBarProps) {
  const resultName =
    getCatalogItemById(recipe.resultEquipmentId)?.name ??
    recipe.resultEquipmentId;
  const baseName =
    getCatalogItemById(recipe.baseEquipmentId)?.name ?? recipe.baseEquipmentId;
  const progress = getPinnedRecipeProgress(recipe, ownedWeapons, materialStock);

  return (
    <div
      className={styles.trackerBar}
      role="region"
      aria-label="고정 레시피 추적"
      data-testid="pinned-recipe-tracker"
    >
      <div className={styles.leftGroup}>
        <div className={styles.topRow}>
          <span className={styles.statusDot} aria-hidden="true" />
          <span className={styles.recipeName}>{resultName}</span>
          <span className={styles.tierBadge}>
            T{recipe.tier} · {BUILDING_CATEGORY_LABELS[recipe.buildingCategory]}
          </span>
        </div>
        <div className={styles.progressRow}>
          <span
            className={styles.countText({
              complete:
                progress.collectedMaterialCount === progress.totalMaterialCount,
            })}
          >
            재료 {progress.collectedMaterialCount}/{progress.totalMaterialCount}
          </span>
          <span className={styles.baseStatus({ owned: progress.hasBase })}>
            {progress.hasBase ? "기반 확보" : `기반 필요: ${baseName}`}
          </span>
          {progress.missingTags.map((tag, index) => (
            <span key={`${tag}-${index}`} className={styles.missingTag}>
              {CRAFT_TAG_LABELS[tag]}
            </span>
          ))}
        </div>
      </div>

      <div className={styles.actionsGroup}>
        <button
          type="button"
          className={styles.routeBtn}
          disabled={!canRoute}
          onClick={() => onRouteToFacility(recipe)}
          aria-label={`${BUILDING_CATEGORY_LABELS[recipe.buildingCategory]} 시설 경로 안내`}
          data-testid="pinned-recipe-route-btn"
        >
          <RiCompass3Line size={12} aria-hidden="true" />
          <span>시설 안내</span>
        </button>
        <button
          type="button"
          className={styles.unpinBtn}
          onClick={onUnpin}
          aria-label="고정 레시피 해제"
          data-testid="pinned-recipe-unpin-btn"
        >
          <RiCloseLine size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
