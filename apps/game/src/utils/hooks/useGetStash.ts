import { useQuery } from "@tanstack/react-query";
import type { StashItemData } from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";

import { API_BASE_URL, apiFetch } from "../api";
import { readApiResponse } from "../request";

export type StashItemResponse = StashItemData;

export const stashQueryKey = (userId: string | null | undefined) =>
  ["stash", userId] as const;

export function createStashQueryOptions(userId: string | null | undefined) {
  return {
    queryKey: stashQueryKey(userId),
    queryFn: async ({
      signal,
    }: {
      signal?: AbortSignal;
    }): Promise<StashItemResponse[]> => {
      const response = await apiFetch(`${API_BASE_URL}/user/${userId}/stash`, {
        signal,
      });
      return readApiResponse<StashItemResponse[]>(
        response,
        "보관함 정보를 불러오지 못했습니다.",
      );
    },
    staleTime: Infinity,
  };
}

export const useGetStash = (requestedUserId?: string) => {
  const selectedUserId = useAtomValue(selectedUserIdAtom);
  const userId = requestedUserId ?? selectedUserId;
  return useQuery<StashItemResponse[]>({
    ...createStashQueryOptions(userId),
    enabled: !!userId,
  });
};
