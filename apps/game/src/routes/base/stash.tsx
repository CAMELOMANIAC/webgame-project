import { useIsMutating } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useAtomValue } from "jotai";

import choPortrait from "@/assets/cho-portrait.png";
import { selectedUserIdAtom } from "@/atoms/authAtom";
import { BaseScreen } from "@/components/lobby/BaseScreen";
import CharacterCollection from "@/components/lobby/CharacterCollection";
import { LoadoutEditor } from "@/components/lobby/LoadoutEditor";
import { characterSelectionKey } from "@/utils/hooks/useCharacterCollection";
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
  const stashQuery = useGetStash();
  const stash = stashQuery.data ?? [];
  const error = stashQuery.error ?? characterQuery.error;
  useQueryErrorToast(error, {
    key: "base-stash-error",
    onRetry: stashQuery.isError ? () => void stashQuery.refetch() : undefined,
  });

  return (
    <BaseScreen title="거점" portraitSrc={choPortrait} compactHeader>
      <CharacterCollection
        layout="horizontal"
        disabled={isSavingInventory || isSelecting}
      />
      <LoadoutEditor
        layout="sticky-split"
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
