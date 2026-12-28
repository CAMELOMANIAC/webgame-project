import type {
  RaidActionInput,
  RaidLootActionInput,
  RaidLootActionResult,
} from "@webgame/types";

import { useRaidActionMutation } from "./useRaidActionMutation";

export interface LootActionParams
  extends
    Omit<
      RaidLootActionInput,
      keyof RaidActionInput | "equipment" | "inventory"
    >,
    Partial<RaidActionInput> {
  characterId: string;
}

export interface UseLootActionOptions {
  suppressErrorToast?: boolean;
}

export const useLootAction = (options?: UseLootActionOptions) =>
  useRaidActionMutation<RaidLootActionResult, LootActionParams>({
    endpoint: "/raid/loot/action",
    clearDirtyInventory: "whenSent",
    getExtraRawPatch: (result) => ({ weight: result.weight }),
    suppressErrorToast: options?.suppressErrorToast,
  });
