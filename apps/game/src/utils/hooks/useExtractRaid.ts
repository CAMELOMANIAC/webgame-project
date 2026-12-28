import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ExtractRaidResult } from "@webgame/types";
import { useAtomValue, useSetAtom } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import {
  enemyNoiseSignalsAtom,
  unacknowledgedRaidResultsAtom,
} from "@/atoms/raidAtom";

import { API_BASE_URL, apiFetch } from "../api";
import { beginRaidOutro } from "../raidOutro";
import { readApiResponse } from "../request";
import { lastRaidSummaryKey, raidActionInput } from "./raidSessionUtils";
import { characterKey } from "./useCharacterCollection";
import type { CharacterData } from "./useGetCharacter";

export const useExtractRaid = () => {
  const queryClient = useQueryClient();
  const userId = useAtomValue(selectedUserIdAtom);
  const setRaidResults = useSetAtom(unacknowledgedRaidResultsAtom);
  const setNoiseSignals = useSetAtom(enemyNoiseSignalsAtom);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["character", userId] });
    void queryClient.invalidateQueries({ queryKey: ["stash", userId] });
    void queryClient.invalidateQueries({ queryKey: ["characters", userId] });
    void queryClient.invalidateQueries({ queryKey: ["journal", userId] });
  };

  return useMutation({
    mutationFn: async (characterId: string) => {
      const character = queryClient.getQueryData<CharacterData>(
        characterKey(userId, characterId),
      );
      const body = raidActionInput(character);
      return readApiResponse<ExtractRaidResult>(
        await apiFetch(
          `${API_BASE_URL}/character/${characterId}/raid/extract`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
        ),
      );
    },
    onSuccess: (result, characterId) => {
      setNoiseSignals(null);
      if (userId) {
        queryClient.setQueryData(
          lastRaidSummaryKey(userId, characterId),
          result.summary,
        );
        beginRaidOutro();
        setRaidResults((results) => ({ ...results, [userId]: "EXTRACTED" }));
      }
      queryClient.setQueryData(
        characterKey(userId, characterId),
        (old: CharacterData | undefined) =>
          old
            ? {
                ...old,
                raw: {
                  ...old.raw,
                  isRaiding: false,
                  activeRaid: null,
                  activeRaidId: null,
                  currentNodeId: 0,
                  time: 0,
                },
              }
            : old,
      );
      refresh();
    },
    onError: refresh,
  });
};
