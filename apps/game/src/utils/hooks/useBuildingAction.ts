import type {
  BuildingActionInput,
  BuildingActionResult,
  RaidActionInput,
} from "@webgame/types";

import { useRaidActionMutation } from "./useRaidActionMutation";

export interface BuildingActionParams
  extends
    Omit<BuildingActionInput, keyof RaidActionInput>,
    Partial<RaidActionInput> {
  characterId: string;
}

export const useBuildingAction = () =>
  useRaidActionMutation<BuildingActionResult, BuildingActionParams>({
    endpoint: "/raid/building/action",
    clearDirtyInventory: "always",
  });
