import { useQuery } from "@tanstack/react-query";
import type { UserCreditsResponse } from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";

import { API_BASE_URL, apiFetch } from "../api";
import { readApiResponse } from "../request";

export const creditsQueryKey = (userId: string | null | undefined) =>
  ["credits", userId] as const;

export function useGetCredits(requestedUserId?: string) {
  const selectedUserId = useAtomValue(selectedUserIdAtom);
  const userId = requestedUserId ?? selectedUserId;

  return useQuery<UserCreditsResponse>({
    enabled: Boolean(userId),
    queryKey: creditsQueryKey(userId),
    queryFn: async ({ signal }) => {
      const response = await apiFetch(
        `${API_BASE_URL}/user/${encodeURIComponent(userId!)}/credits`,
        { signal },
      );
      return readApiResponse<UserCreditsResponse>(
        response,
        "크레딧 정보를 불러오지 못했습니다.",
      );
    },
  });
}
