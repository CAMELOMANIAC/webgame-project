import { useIsMutating } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  type CraftingRecipe,
  type CraftMaterialStock,
  getCatalogItemById,
  getRecipeById,
  type ItemKind,
} from "@webgame/types";
import { useAtom, useAtomValue } from "jotai";
import { useMemo, useState } from "react";

import choPortrait from "@/assets/cho-portrait.png";
import { selectedUserIdAtom } from "@/atoms/authAtom";
import { pinnedRecipeIdAtom } from "@/atoms/raidAtom";
import { RecipeBrowser } from "@/components/common/RecipeBrowser";
import ItemDetailModal, {
  type InspectedItem,
} from "@/components/itemSlot/ItemDetailModal";
import { BaseScreen } from "@/components/lobby/BaseScreen";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import CharacterCollection from "@/components/lobby/CharacterCollection";
import { LoadoutEditor } from "@/components/lobby/LoadoutEditor";
import { BUILDING_CATEGORY_LABELS } from "@/utils/buildingCategoryLabels";
import {
  characterSelectionKey,
  useCharacterRoster,
} from "@/utils/hooks/useCharacterCollection";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { useGetStash } from "@/utils/hooks/useGetStash";
import { useQueryErrorToast } from "@/utils/hooks/useQueryErrorToast";
import { inventoryMutationKey } from "@/utils/inventoryCache";

import * as styles from "./stash.css";

export const Route = createFileRoute("/base/stash")({ component: StashScreen });

function StashScreen() {
  const navigate = useNavigate();
  const userId = useAtomValue(selectedUserIdAtom);
  const [pinnedRecipeId, setPinnedRecipeId] = useAtom(pinnedRecipeIdAtom);
  const [inspectedRecipeItem, setInspectedRecipeItem] =
    useState<InspectedItem | null>(null);
  const isSelecting =
    useIsMutating({ mutationKey: characterSelectionKey(userId) }) > 0;
  const isSavingInventory =
    useIsMutating({ mutationKey: inventoryMutationKey(userId) }) > 0;
  const characterQuery = useGetCharacter();
  const rosterQuery = useCharacterRoster();
  const stashQuery = useGetStash();
  const stash = useMemo(() => stashQuery.data ?? [], [stashQuery.data]);
  const totalCharacters = rosterQuery.data?.characters.length ?? 0;
  const totalStashItems = stash.reduce((acc, item) => acc + item.quantity, 0);
  const error = stashQuery.error ?? characterQuery.error;
  useQueryErrorToast(error, {
    key: "base-stash-error",
    onRetry: stashQuery.isError ? () => void stashQuery.refetch() : undefined,
  });

  const characterRaw = characterQuery.data?.raw;

  const { ownedWeapons, materialStock } = useMemo(() => {
    const weaponList: { id: string; name: string }[] = [];
    const counts = new Map<string, number>();

    for (const eq of characterRaw?.equipment ?? []) {
      if (eq.weaponMaster) {
        weaponList.push({
          id: eq.weaponMaster.id,
          name: eq.weaponMaster.name,
        });
        counts.set(
          eq.weaponMaster.id,
          (counts.get(eq.weaponMaster.id) ?? 0) + 1,
        );
      }
    }
    for (const inv of characterRaw?.inventory ?? []) {
      if (inv.weaponMaster) {
        weaponList.push({
          id: inv.weaponMaster.id,
          name: inv.weaponMaster.name,
        });
        counts.set(
          inv.weaponMaster.id,
          (counts.get(inv.weaponMaster.id) ?? 0) + inv.quantity,
        );
      }
    }
    for (const stashItem of stash) {
      weaponList.push({
        id: stashItem.weaponMasterId,
        name: stashItem.weaponMaster.name,
      });
      counts.set(
        stashItem.weaponMasterId,
        (counts.get(stashItem.weaponMasterId) ?? 0) + stashItem.quantity,
      );
    }

    const stock: CraftMaterialStock[] = [];
    for (const [id, quantity] of counts) {
      const catalog = getCatalogItemById(id);
      if (!catalog?.craftTags?.length) continue;
      stock.push({ id, quantity, value: catalog.value });
    }

    return { ownedWeapons: weaponList, materialStock: stock };
  }, [characterRaw?.equipment, characterRaw?.inventory, stash]);

  const pinnedRecipe = pinnedRecipeId
    ? getRecipeById(pinnedRecipeId)
    : undefined;
  const pinnedResultName = pinnedRecipe
    ? (getCatalogItemById(pinnedRecipe.resultEquipmentId)?.name ??
      pinnedRecipe.resultEquipmentId)
    : null;

  const handleSelectRecipe = (recipe: CraftingRecipe) => {
    setPinnedRecipeId((prev) => (prev === recipe.id ? null : recipe.id));
  };

  const handleSearchMarket = (itemName: string, category?: ItemKind) => {
    void navigate({
      to: "/base/market",
      search: {
        q: itemName,
        ...(category ? { category } : {}),
        tab: "AUCTIONS",
      },
    });
  };

  const inspectedRecipeItemWithActions: InspectedItem | null =
    inspectedRecipeItem
      ? {
          ...inspectedRecipeItem,
          actions: [
            ...(inspectedRecipeItem.actions ?? []),
            {
              label: "거래소 검색",
              onClick: () => {
                const targetName = inspectedRecipeItem.name;
                setInspectedRecipeItem(null);
                handleSearchMarket(targetName);
              },
            },
          ],
        }
      : null;

  return (
    <BaseScreen
      title="거점"
      portraitSrc={choPortrait}
      headerExtra={
        <>
          <span className={baseStyles.headerChip}>
            <span className={baseStyles.headerChipLabel}>총 인원</span>
            {totalCharacters}명
          </span>
          <span className={baseStyles.headerChip}>
            <span className={baseStyles.headerChipLabel}>창고</span>
            {stashQuery.isLoading
              ? "—"
              : `${totalStashItems.toLocaleString()}개`}
          </span>
        </>
      }
    >
      <CharacterCollection disabled={isSavingInventory || isSelecting} />
      <LoadoutEditor
        characterData={characterQuery.data}
        isLoading={characterQuery.isLoading}
        isStashLoading={stashQuery.isLoading}
        stash={stash}
        disabled={
          isSelecting || isSavingInventory || stashQuery.data === undefined
        }
        onSearchMarket={handleSearchMarket}
      />
      <section
        className={baseStyles.sectionPanel}
        aria-label="목표 조합 레시피"
      >
        <h2 className={baseStyles.sectionHeader}>
          <span>목표 조합 레시피</span>
          <span className={baseStyles.sectionCode}>
            {pinnedRecipe
              ? `T${pinnedRecipe.tier} · ${BUILDING_CATEGORY_LABELS[pinnedRecipe.buildingCategory]}`
              : "미고정"}
          </span>
        </h2>
        {pinnedRecipe && pinnedResultName && (
          <div className={styles.pinnedSummaryRow}>
            <span className={styles.pinnedSummaryText}>
              고정: {pinnedResultName}
            </span>
            <button
              type="button"
              className={styles.unpinButton}
              onClick={() => handleSearchMarket(pinnedResultName)}
            >
              거래소 검색
            </button>
            <button
              type="button"
              className={styles.unpinButton}
              onClick={() => setPinnedRecipeId(null)}
            >
              해제
            </button>
          </div>
        )}
        <div className={styles.recipeBrowserScroll}>
          <RecipeBrowser
            ownedWeapons={ownedWeapons}
            materialStock={materialStock}
            pinnedRecipeId={pinnedRecipeId}
            defaultShowAll
            onSelectRecipe={handleSelectRecipe}
            onInspectResultItem={setInspectedRecipeItem}
          />
        </div>
      </section>
      <ItemDetailModal
        item={inspectedRecipeItemWithActions}
        onClose={() => setInspectedRecipeItem(null)}
      />
    </BaseScreen>
  );
}
