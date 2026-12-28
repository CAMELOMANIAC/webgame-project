import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  type BuildingCategory,
  getCraftTagMaterials,
  getRecipeById,
} from "@webgame/types";

import {
  filterEligibleCraftBuildings,
  formatUnavailableFacilityMessage,
  getPinnedRecipeProgress,
  isCraftSlotOwned,
  isItemPinnedForRecipe,
} from "./pinnedRecipe.ts";

describe("pinnedRecipe utilities", () => {
  it("matches direct and precursor chain ingredients and base weapons", () => {
    const t2Recipe = getRecipeById("rcp-log-2a");
    assert.ok(t2Recipe);

    const highStrengthMat = getCraftTagMaterials("HIGH_STRENGTH")[0];
    const bindMat = getCraftTagMaterials("BIND")[0];
    const opticMat = getCraftTagMaterials("OPTIC").find(
      (m) =>
        !m.craftTags?.includes("BIND") &&
        !m.craftTags?.includes("CONDUCT") &&
        !m.craftTags?.includes("HIGH_STRENGTH"),
    );

    assert.ok(highStrengthMat);
    assert.ok(bindMat);

    // T2 direct material
    assert.equal(
      isItemPinnedForRecipe(
        { id: highStrengthMat.id, name: highStrengthMat.name },
        t2Recipe.id,
      ),
      true,
    );
    // T1 precursor material
    assert.equal(
      isItemPinnedForRecipe(
        { id: bindMat.id, name: bindMat.name },
        t2Recipe.id,
      ),
      true,
    );
    // Base weapon in precursor chain
    assert.equal(
      isItemPinnedForRecipe(
        { id: "wpn_dagger", name: "전술 단검" },
        t2Recipe.id,
      ),
      true,
    );
    // Unrelated material
    if (opticMat) {
      assert.equal(
        isItemPinnedForRecipe(
          { id: opticMat.id, name: opticMat.name },
          t2Recipe.id,
        ),
        false,
      );
    }
    // Null pinned recipe
    assert.equal(
      isItemPinnedForRecipe(
        { id: highStrengthMat.id, name: highStrengthMat.name },
        null,
      ),
      false,
    );
  });

  it("computes recipe progress counts and missing tags accurately", () => {
    const recipe = getRecipeById("rcp-log-1");
    assert.ok(recipe); // materialSlots: ["BIND", "CONDUCT"], base: wpn_dagger

    const bindOnlyMat = getCraftTagMaterials("BIND").find(
      (m) => !m.craftTags?.includes("CONDUCT"),
    );
    const conductOnlyMat = getCraftTagMaterials("CONDUCT").find(
      (m) => !m.craftTags?.includes("BIND"),
    );
    assert.ok(bindOnlyMat);
    assert.ok(conductOnlyMat);

    const partial = getPinnedRecipeProgress(
      recipe,
      [{ id: "wpn_dagger", name: "전술 단검" }],
      [{ id: bindOnlyMat.id, quantity: 1, value: bindOnlyMat.value }],
    );
    assert.equal(partial.hasBase, true);
    assert.equal(partial.collectedMaterialCount, 1);
    assert.equal(partial.totalMaterialCount, 2);
    assert.deepEqual(partial.missingTags, ["CONDUCT"]);
    assert.equal(partial.isReadyToCraft, false);

    const ready = getPinnedRecipeProgress(
      recipe,
      [{ id: "wpn_dagger", name: "전술 단검" }],
      [
        { id: bindOnlyMat.id, quantity: 1, value: bindOnlyMat.value },
        { id: conductOnlyMat.id, quantity: 1, value: conductOnlyMat.value },
      ],
    );
    assert.equal(ready.collectedMaterialCount, 2);
    assert.deepEqual(ready.missingTags, []);
    assert.equal(ready.isReadyToCraft, true);
    assert.equal(
      isCraftSlotOwned(recipe, 0, [
        { id: bindOnlyMat.id, quantity: 1, value: bindOnlyMat.value },
      ]),
      true,
    );
  });

  it("filters eligible crafting buildings by category, tier, used, and lockdown state", () => {
    const t2Recipe = getRecipeById("rcp-log-2a");
    assert.ok(t2Recipe);

    const buildings: {
      id: number;
      category?: BuildingCategory;
      maxTier: number;
      locked: boolean;
    }[] = [
      { id: 1, category: "LOGISTICS", maxTier: 2, locked: false },
      { id: 2, category: "LOGISTICS", maxTier: 1, locked: false }, // tier too low
      { id: 3, category: "LOGISTICS", maxTier: 2, locked: true }, // locked down
      { id: 4, category: "LOGISTICS", maxTier: 2, locked: false }, // used
      { id: 5, category: "MEDICAL", maxTier: 2, locked: false }, // wrong category
    ];

    const eligible = filterEligibleCraftBuildings(
      buildings,
      t2Recipe,
      [4],
      (b) => b.locked,
      (b) => b.maxTier,
    );

    assert.deepEqual(
      eligible.map((b) => b.id),
      [1],
    );
  });

  it("formats dry institutional Korean warning message for unavailable facilities", () => {
    assert.equal(
      formatUnavailableFacilityMessage("LOGISTICS", 1),
      "이용 가능한 물류 제작 시설(T1+)이 남아 있지 않습니다.",
    );
    assert.equal(
      formatUnavailableFacilityMessage("MEDICAL", 2),
      "이용 가능한 의료 제작 시설(T2+)이 남아 있지 않습니다.",
    );
  });
});
