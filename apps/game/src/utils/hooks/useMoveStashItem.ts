import type { StashMoveResponse } from "@webgame/types";

import { applyImmediateStashMove } from "@/utils/loadoutDraft";

import { API_BASE_URL, apiFetch } from "../api";
import { readApiResponse } from "../request";
import { useOptimisticInventoryStashMutation } from "./useOptimisticInventoryStashMutation";

interface MoveItemVariables {
  characterId: string;
  direction: "to_backpack" | "to_stash";
  weaponMasterId: string;
  slotIndex: number;
}

export const useMoveStashItem = () =>
  useOptimisticInventoryStashMutation<MoveItemVariables>({
    getCharacterId: ({ characterId }) => characterId,
    mutationFn: async ({ characterId, ...move }) =>
      readApiResponse<StashMoveResponse>(
        await apiFetch(
          `${API_BASE_URL}/character/${characterId}/inventory/move`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(move),
          },
        ),
      ),
    predict: applyImmediateStashMove,
  });
