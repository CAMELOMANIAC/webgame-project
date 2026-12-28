import { useQuery } from "@tanstack/react-query";
import type { JournalView } from "@webgame/types";
import { useAtomValue } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";

import { API_BASE_URL, apiFetch } from "../api";
import { readApiResponse } from "../request";

export const journalKey = (userId: string | null | undefined) =>
  ["journal", userId] as const;

export function createJournalQueryOptions(userId: string | null | undefined) {
  return {
    queryKey: journalKey(userId),
    queryFn: async ({ signal }: { signal?: AbortSignal }) =>
      readApiResponse<JournalView>(
        await apiFetch(`${API_BASE_URL}/user/${userId}/journal`, { signal }),
      ),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  };
}

export function useJournal() {
  const userId = useAtomValue(selectedUserIdAtom);
  return useQuery<JournalView>({
    ...createJournalQueryOptions(userId),
    enabled: !!userId,
  });
}
