import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { StashMoveResponse } from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import type { DraftMoveResult } from "@/utils/loadoutDraft";

import type { CharacterData } from "../characterData";
import {
  applyInventoryAndStashSnapshot,
  inventoryMutationKey,
  prepareOptimisticInventoryStash,
} from "../inventoryCache";
import type { StashItemResponse } from "./useGetStash";

const DEFAULT_ERROR_TOAST_KEY = "loadout-mutation-error";

export interface OptimisticInventoryStashMutationOptions<TVariables> {
  getCharacterId: (variables: TVariables) => string;
  mutationFn: (variables: TVariables) => Promise<StashMoveResponse>;
  predict: (
    characterData: CharacterData,
    stash: StashItemResponse[],
    variables: TVariables,
  ) => DraftMoveResult;
  errorToastKey?: string;
}

/**
 * 인벤토리·창고 스냅샷을 낙관적으로 갱신하고 실패 시 롤백, 성공 시 서버 스냅샷으로 확정하는 공용 뮤테이션 훅
 */
export function useOptimisticInventoryStashMutation<TVariables>({
  getCharacterId,
  mutationFn,
  predict,
  errorToastKey = DEFAULT_ERROR_TOAST_KEY,
}: OptimisticInventoryStashMutationOptions<TVariables>) {
  const queryClient = useQueryClient();
  const userId = useAtomValue(selectedUserIdAtom);

  return useMutation({
    mutationKey: inventoryMutationKey(userId),
    meta: { errorToastKey },
    mutationFn,
    onMutate: async (variables) =>
      prepareOptimisticInventoryStash(
        queryClient,
        userId,
        getCharacterId(variables),
        (characterData, stash) => predict(characterData, stash, variables),
      ),
    onError: (_error, variables, context) => {
      if (userId && context) {
        applyInventoryAndStashSnapshot(
          queryClient,
          userId,
          getCharacterId(variables),
          context.previousCharacter.raw,
          context.previousStash,
        );
      }
    },
    onSuccess: ({ stash, ...snapshot }, variables) => {
      if (!userId) return;
      applyInventoryAndStashSnapshot(
        queryClient,
        userId,
        getCharacterId(variables),
        snapshot,
        stash,
      );
    },
  });
}
