import { useQuery } from "@tanstack/react-query";
import type { UserCreditsResponse } from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";

import { API_BASE_URL, apiFetch } from "../api";
import { readApiResponse } from "../request";

export const CREDITS_STALE_TIME_MS = 30_000;

export const creditsQueryKey = (userId: string | null | undefined) =>
  ["credits", userId] as const;

export function createCreditsQueryOptions(userId: string | null | undefined) {
  return {
    queryKey: creditsQueryKey(userId),
    queryFn: async ({ signal }: { signal?: AbortSignal }) => {
      const response = await apiFetch(
        `${API_BASE_URL}/user/${encodeURIComponent(userId!)}/credits`,
        { signal },
      );
      return readApiResponse<UserCreditsResponse>(
        response,
        "크레딧 정보를 불러오지 못했습니다.",
      );
    },
    staleTime: CREDITS_STALE_TIME_MS,
  };
}

export function useGetCredits(requestedUserId?: string) {
  const selectedUserId = useAtomValue(selectedUserIdAtom);
  const userId = requestedUserId ?? selectedUserId;

  return useQuery<UserCreditsResponse>({
    ...createCreditsQueryOptions(userId),
    enabled: Boolean(userId),
  });
}
