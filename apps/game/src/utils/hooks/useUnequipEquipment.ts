import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { StashMoveResponse, UnequipOthersResponse } from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import { unequipAllDraft } from "@/utils/loadoutDraft";

import { API_BASE_URL, apiFetch } from "../api";
import {
  applyUnequipOthersSnapshot,
  cancelInventoryQueries,
  inventoryMutationKey,
} from "../inventoryCache";
import { readApiResponse } from "../request";
import { useOptimisticInventoryStashMutation } from "./useOptimisticInventoryStashMutation";

export function useUnequipAllEquipment() {
  return useOptimisticInventoryStashMutation<string>({
    getCharacterId: (characterId) => characterId,
    mutationFn: async (characterId) =>
      readApiResponse<StashMoveResponse>(
        await apiFetch(
          `${API_BASE_URL}/character/${characterId}/equipment/unequip-all`,
          { method: "POST" },
        ),
      ),
    predict: unequipAllDraft,
  });
}

export function useUnequipOtherEquipment() {
  const queryClient = useQueryClient();
  const userId = useAtomValue(selectedUserIdAtom);

  return useMutation({
    mutationKey: inventoryMutationKey(userId),
    mutationFn: async (characterId: string) =>
      readApiResponse<UnequipOthersResponse>(
        await apiFetch(
          `${API_BASE_URL}/character/${characterId}/equipment/unequip-others`,
          { method: "POST" },
        ),
      ),
    onMutate: async () => {
      if (userId) await cancelInventoryQueries(queryClient, userId);
    },
    onSuccess: (data) => {
      if (userId) applyUnequipOthersSnapshot(queryClient, userId, data);
    },
  });
}
