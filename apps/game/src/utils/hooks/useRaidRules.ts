import { useQuery } from "@tanstack/react-query";

import { API_BASE_URL, apiFetch } from "../api";
import { readApiResponse } from "../request";

interface RaidRules {
  extractionNodeIds: number[];
  entryNodeIds: number[];
  startNodeId: number;
}

export function createRaidRulesQueryOptions() {
  return {
    queryKey: ["raid-rules"] as const,
    queryFn: async ({ signal }: { signal?: AbortSignal }) =>
      readApiResponse<RaidRules>(
        await apiFetch(`${API_BASE_URL}/raid/rules`, { signal }),
      ),
    staleTime: Infinity,
  };
}

export function useRaidRules() {
  return useQuery(createRaidRulesQueryOptions());
}
