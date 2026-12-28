import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";

import {
  type CharacterData,
  characterKey,
  createCharacterQueryOptions,
  createSelectedCharacterQueryOptions,
} from "../characterData";
import { useCharacterRoster } from "./useCharacterCollection";

export type { CharacterData, CharacterResponse } from "../characterData";
export {
  createCharacterQueryOptions,
  createSelectedCharacterQueryOptions,
} from "../characterData";

export const useGetCharacter = (
  requestedUserId?: string,
  selectedCharacterIdOverride?: string | null,
  options?: { enabled?: boolean },
) => {
  const queryClient = useQueryClient();
  const selectedUserId = useAtomValue(selectedUserIdAtom);
  const userId = requestedUserId ?? selectedUserId;
  const isOverride = selectedCharacterIdOverride !== undefined;
  const isEnabled = options?.enabled ?? true;

  const roster = useCharacterRoster(userId ?? undefined, {
    enabled: !isOverride && isEnabled,
  });
  const rosterSelectedId = roster.data?.selectedCharacterId;

  const selectedCharacterQuery = useQuery<CharacterData>({
    ...createSelectedCharacterQueryOptions(queryClient, userId),
    enabled: Boolean(!isOverride && userId && isEnabled && !rosterSelectedId),
  });

  const characterId = isOverride
    ? selectedCharacterIdOverride
    : (rosterSelectedId ?? selectedCharacterQuery.data?.raw.id ?? null);

  const hasCachedCharacter = Boolean(
    userId &&
    characterId &&
    queryClient.getQueryData<CharacterData>(characterKey(userId, characterId)),
  );
  const waitingForSelectedCharacter =
    !isOverride && selectedCharacterQuery.isFetching && !hasCachedCharacter;

  const characterQuery = useQuery<CharacterData>({
    ...createCharacterQueryOptions(queryClient, userId, characterId),
    enabled: Boolean(
      userId && characterId && isEnabled && !waitingForSelectedCharacter,
    ),
  });

  if (isOverride) {
    return characterQuery;
  }

  const matchingSelectedData =
    selectedCharacterQuery.data &&
    (!characterId || selectedCharacterQuery.data.raw.id === characterId)
      ? selectedCharacterQuery.data
      : undefined;
  const resolvedData = characterQuery.data ?? matchingSelectedData;
  const isLoading =
    !resolvedData &&
    (characterQuery.isLoading ||
      selectedCharacterQuery.isLoading ||
      waitingForSelectedCharacter);
  const isError =
    !resolvedData &&
    (characterQuery.isError ||
      (selectedCharacterQuery.isError && !characterId));
  const error = characterQuery.error ?? selectedCharacterQuery.error;
  const isFetching =
    characterQuery.isFetching || selectedCharacterQuery.isFetching;

  return {
    ...characterQuery,
    data: resolvedData,
    isLoading,
    isError,
    isFetching,
    error,
    refetch: async () => {
      if (!characterId) {
        const [selectedResult] = await Promise.all([
          selectedCharacterQuery.refetch(),
          roster.refetch(),
        ]);
        return selectedResult;
      }
      await roster.refetch();
      return characterQuery.refetch();
    },
  };
};
