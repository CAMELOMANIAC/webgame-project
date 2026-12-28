import { useIsMutating } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useAtomValue } from "jotai";

import choPortrait from "@/assets/cho-portrait.png";
import { selectedUserIdAtom } from "@/atoms/authAtom";
import { BaseScreen } from "@/components/lobby/BaseScreen";
import * as baseStyles from "@/components/lobby/BaseScreen.css";
import CharacterCollection from "@/components/lobby/CharacterCollection";
import { LoadoutEditor } from "@/components/lobby/LoadoutEditor";
import {
  characterSelectionKey,
  useCharacterRoster,
} from "@/utils/hooks/useCharacterCollection";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { useGetStash } from "@/utils/hooks/useGetStash";
import { useQueryErrorToast } from "@/utils/hooks/useQueryErrorToast";
import { inventoryMutationKey } from "@/utils/inventoryCache";

export const Route = createFileRoute("/base/stash")({ component: StashScreen });

function StashScreen() {
  const userId = useAtomValue(selectedUserIdAtom);
  const isSelecting =
    useIsMutating({ mutationKey: characterSelectionKey(userId) }) > 0;
  const isSavingInventory =
    useIsMutating({ mutationKey: inventoryMutationKey(userId) }) > 0;
  const characterQuery = useGetCharacter();
  const rosterQuery = useCharacterRoster();
  const stashQuery = useGetStash();
  const stash = stashQuery.data ?? [];
  const totalCharacters = rosterQuery.data?.characters.length ?? 0;
  const totalStashItems = stash.reduce((acc, item) => acc + item.quantity, 0);
  const error = stashQuery.error ?? characterQuery.error;
  useQueryErrorToast(error, {
    key: "base-stash-error",
    onRetry: stashQuery.isError ? () => void stashQuery.refetch() : undefined,
  });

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
      />
    </BaseScreen>
  );
}
