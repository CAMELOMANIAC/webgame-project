import type { StashMoveResponse } from "@webgame/types";

import { API_BASE_URL, apiFetch } from "../api";
import { type CharacterData, serializeLoadoutSlots } from "../characterData";
import { readApiResponse } from "../request";
import type { StashItemResponse } from "./useGetStash";
import { useOptimisticInventoryStashMutation } from "./useOptimisticInventoryStashMutation";

export interface SyncLoadoutParams {
  characterId: string;
  characterData: CharacterData;
  stash: StashItemResponse[];
}

/**
 * 캐릭터의 장비·가방과 공용 창고를 단일 요청으로 동기화하는 훅
 */
export const useSyncLoadoutMutation = () =>
  useOptimisticInventoryStashMutation<SyncLoadoutParams>({
    getCharacterId: ({ characterId }) => characterId,
    mutationFn: async ({ characterId, characterData }) => {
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
    predict: (_characterData, _stash, { characterData, stash }) => ({
      ok: true,
      characterData,
      stash,
    }),
  });
