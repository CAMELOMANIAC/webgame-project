import {
  useMutation,
  type UseMutationResult,
  useQueryClient,
} from "@tanstack/react-query";
import type { RaidActionInput, RaidView } from "@webgame/types";
import { getDefaultStore, useAtomValue, useSetAtom } from "jotai";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import { isInventoryDirtyAtom } from "@/atoms/raidAtom";

import { API_BASE_URL, apiFetch } from "../api";
import {
  ApiError,
  requestJsonWithTimeout,
  SESSION_REQUIRED_MESSAGE,
} from "../request";
import { raidActionInput } from "./raidSessionUtils";
import { characterKey } from "./useCharacterCollection";
import type { CharacterData, CharacterResponse } from "./useGetCharacter";

export interface RaidActionParamsBase extends Partial<RaidActionInput> {
  characterId: string;
}

interface SerializedDirtyLoadout {
  equipment?: { weaponMasterId: string; slotIndex: number }[];
  inventory?: {
    weaponMasterId: string;
    slotIndex: number;
    quantity: number;
  }[];
}

interface RaidActionMutationBaseOptions<TResult extends { raid: RaidView }> {
  endpoint: string;
  getExtraRawPatch?: (result: TResult) => Partial<CharacterResponse>;
}

export interface AlwaysClearRaidActionOptions<
  TResponse extends { raid: RaidView },
> extends RaidActionMutationBaseOptions<TResponse> {
  clearDirtyInventory: "always";
}

export interface ConditionalClearRaidActionOptions<
  TResponse extends { raid: RaidView },
> extends RaidActionMutationBaseOptions<
  TResponse & { sentDirtyInventory?: boolean }
> {
  clearDirtyInventory: "whenSent";
}

type RaidActionMutationResult<TResponse extends { raid: RaidView }> =
  TResponse & { sentDirtyInventory?: boolean };

export function useRaidActionMutation<
  TResponse extends { raid: RaidView },
  TParams extends RaidActionParamsBase,
>(
  options: AlwaysClearRaidActionOptions<TResponse>,
): UseMutationResult<TResponse, Error, TParams>;
export function useRaidActionMutation<
  TResponse extends { raid: RaidView },
  TParams extends RaidActionParamsBase,
>(
  options: ConditionalClearRaidActionOptions<TResponse>,
): UseMutationResult<
  TResponse & { sentDirtyInventory?: boolean },
  Error,
  TParams
>;
export function useRaidActionMutation<
  TResponse extends { raid: RaidView },
  TParams extends RaidActionParamsBase,
>(
  options:
    | AlwaysClearRaidActionOptions<TResponse>
    | ConditionalClearRaidActionOptions<TResponse>,
): UseMutationResult<RaidActionMutationResult<TResponse>, Error, TParams> {
  const queryClient = useQueryClient();
  const userId = useAtomValue(selectedUserIdAtom);
  const setIsInventoryDirty = useSetAtom(isInventoryDirtyAtom);

  return useMutation<RaidActionMutationResult<TResponse>, Error, TParams>({
    mutationFn: async (params) => {
      if (!userId) {
        throw new ApiError(SESSION_REQUIRED_MESSAGE, 401, "AUTH_REQUIRED");
      }
      const characterData = queryClient.getQueryData<CharacterData>(
        characterKey(userId, params.characterId),
      );
      const { characterId, ...rest } = params;
      const body: Omit<TParams, "characterId"> &
        RaidActionInput &
        SerializedDirtyLoadout = {
        ...rest,
        raidId: params.raidId ?? "",
        expectedVersion: params.expectedVersion ?? 0,
        requestId: params.requestId ?? "",
      };
      if (
        !params.raidId ||
        params.expectedVersion === undefined ||
        !params.requestId
      ) {
        const input = raidActionInput(characterData);
        body.raidId = params.raidId ?? input.raidId;
        body.expectedVersion = params.expectedVersion ?? input.expectedVersion;
        body.requestId = params.requestId ?? input.requestId;
      }

      const isInventoryDirty = getDefaultStore().get(isInventoryDirtyAtom);
      if (isInventoryDirty && characterData) {
        body.equipment = characterData.raw.equipment
          .filter((w) => w.weaponMaster !== null)
          .map((w) => ({
            weaponMasterId: w.weaponMaster!.id,
            slotIndex: w.slotIndex,
          }));
        body.inventory = characterData.raw.inventory
          .filter((i) => i.weaponMaster !== null)
          .map((i) => ({
            weaponMasterId: i.weaponMaster!.id,
            slotIndex: i.slotIndex,
            quantity: i.quantity,
          }));
      }

      const res = await requestJsonWithTimeout<TResponse>((signal) =>
        apiFetch(
          `${API_BASE_URL}/character/${characterId}${options.endpoint}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal,
          },
        ),
      );

      if (options.clearDirtyInventory === "whenSent") {
        return { ...res, sentDirtyInventory: isInventoryDirty };
      }
      return res;
    },
    onSuccess: (result, params) => {
      if (
        options.clearDirtyInventory === "always" ||
        result.sentDirtyInventory
      ) {
        setIsInventoryDirty(false);
      }
      queryClient.setQueryData(
        characterKey(userId, params.characterId),
        (old: CharacterData | undefined) => {
          if (!old) return old;
          const isActive = result.raid.status === "ACTIVE";
          return {
            ...old,
            raw: {
              ...old.raw,
              ...(options.getExtraRawPatch?.(result) ?? {}),
              time: isActive ? result.raid.time : 0,
              activeRaid: isActive ? result.raid : null,
              activeRaidId: isActive ? result.raid.id : null,
              isRaiding: isActive,
              currentNodeId: isActive ? result.raid.currentNodeId : 0,
            },
          };
        },
      );
      void queryClient.invalidateQueries({
        queryKey: characterKey(userId, params.characterId),
      });
    },
  });
}
