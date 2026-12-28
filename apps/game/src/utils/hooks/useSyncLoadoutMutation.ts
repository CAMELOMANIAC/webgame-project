import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { StashMoveResponse } from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";

import { API_BASE_URL, apiFetch } from "../api";
import { type CharacterData, serializeLoadoutSlots } from "../characterData";
import {
  applyInventoryAndStashSnapshot,
  inventoryMutationKey,
  prepareOptimisticInventoryStash,
} from "../inventoryCache";
import { readApiResponse } from "../request";
import type { StashItemResponse } from "./useGetStash";

export interface SyncLoadoutParams {
  characterId: string;
  characterData: CharacterData;
  stash: StashItemResponse[];
}

/**
 * 캐릭터의 장비·가방과 공용 창고를 단일 요청으로 동기화하는 훅
 */
export const useSyncLoadoutMutation = () => {
  const queryClient = useQueryClient();
  const userId = useAtomValue(selectedUserIdAtom);

  return useMutation({
    mutationKey: inventoryMutationKey(userId),
    meta: { errorToastKey: "loadout-mutation-error" },
    mutationFn: async ({ characterId, characterData }: SyncLoadoutParams) => {
      const payload = serializeLoadoutSlots(characterData.raw);

      return readApiResponse<StashMoveResponse>(
        await apiFetch(
          `${API_BASE_URL}/character/${characterId}/loadout/sync`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        ),
      );
    },
    onMutate: async ({ characterId, characterData, stash }) =>
      prepareOptimisticInventoryStash(queryClient, userId, characterId, () => ({
        ok: true,
        characterData,
        stash,
      })),
    onError: (_error, { characterId }, context) => {
      if (userId && context) {
        applyInventoryAndStashSnapshot(
          queryClient,
          userId,
          characterId,
          context.previousCharacter.raw,
          context.previousStash,
        );
      }
    },
    onSuccess: ({ stash, ...snapshot }, { characterId }) => {
      if (!userId) return;
      applyInventoryAndStashSnapshot(
        queryClient,
        userId,
        characterId,
        snapshot,
        stash,
      );
    },
  });
};
