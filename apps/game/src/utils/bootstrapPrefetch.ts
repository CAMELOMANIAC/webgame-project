import type { QueryClient } from "@tanstack/react-query";

import { createCharacterRosterQueryOptions } from "./hooks/useCharacterCollection";
import { createCreditsQueryOptions } from "./hooks/useGetCredits";
import { createStashQueryOptions } from "./hooks/useGetStash";
import { createJournalQueryOptions } from "./hooks/useJournal";
import { createRaidRulesQueryOptions } from "./hooks/useRaidRules";

const STASH_PREFETCH_PATHS = new Set([
  "/base/stash",
  "/base/quarters",
  "/base/staging",
  "/base/lab",
  "/field/user",
]);

const CREDITS_PREFETCH_PATHS = new Set(["/base/lab"]);

const RAID_RULES_PREFETCH_PATHS = new Set(["/base/staging", "/field"]);

export function prefetchBootstrapQueries(
  queryClient: QueryClient,
  userId: string,
  pathname: string,
) {
  const path = pathname.replace(/\/$/, "");

  void queryClient.prefetchQuery(createCharacterRosterQueryOptions(userId));
  void queryClient.prefetchQuery(createJournalQueryOptions(userId));

  if (STASH_PREFETCH_PATHS.has(path)) {
    void queryClient.prefetchQuery(createStashQueryOptions(userId));
  }
  if (CREDITS_PREFETCH_PATHS.has(path)) {
    void queryClient.prefetchQuery(createCreditsQueryOptions(userId));
  }
  if (RAID_RULES_PREFETCH_PATHS.has(path)) {
    void queryClient.prefetchQuery(createRaidRulesQueryOptions());
  }
}
