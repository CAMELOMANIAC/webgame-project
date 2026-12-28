import { useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  BattleLog,
  RaidNavigationLookup,
  RaidNavigationResult,
} from "@webgame/types";
import { getDefaultStore, useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useRef } from "react";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import {
  pendingNavigationAtom,
  pendingNavigationKey,
} from "@/atoms/pendingNavigationAtom";
import {
  currentNodeIdAtom,
  enemyNoiseSignalsAtom,
  isCombatAtom,
  isInventoryDirtyAtom,
  isNavigatingAtom,
  playerCoordsAtom,
  raidNoiseState,
  targetBuildingIdAtom,
  targetNodeIdAtom,
} from "@/atoms/raidAtom";
import { API_BASE_URL, apiFetch } from "@/utils/api";
import { getBuildingCenter } from "@/utils/getBuildingCenter";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";
import type { useNavigateRaid } from "@/utils/hooks/useNavigateRaid";
import { useToast } from "@/utils/hooks/useToast";
import {
  getCachedMapBuildings,
  loadMapBuildings,
} from "@/utils/mapGeometryLoader";
import { ApiError, requestJsonWithTimeout } from "@/utils/request";

import { nodes as mapNodes } from "../../../../../packages/types/src/assets/map_graph.json";

const NAV_RECOVERY_TOAST_KEY = "navigation-recovery";

interface Props {
  character: CharacterData | undefined;
  navigation: ReturnType<typeof useNavigateRaid>;
  triggerCombat: (log: BattleLog) => void;
}

export default function NavigationRecovery({
  character,
  navigation,
  triggerCombat,
}: Props) {
  const userId = useAtomValue(selectedUserIdAtom);
  const [pending, setPending] = useAtom(pendingNavigationAtom);
  const isMoving = useAtomValue(isNavigatingAtom);
  const isCombat = useAtomValue(isCombatAtom);
  const setNode = useSetAtom(currentNodeIdAtom);
  const setNoiseSignals = useSetAtom(enemyNoiseSignalsAtom);
  const setCoords = useSetAtom(playerCoordsAtom);
  const setTarget = useSetAtom(targetNodeIdAtom);
  const setTargetBuilding = useSetAtom(targetBuildingIdAtom);
  const setDirty = useSetAtom(isInventoryDirtyAtom);
  const queryClient = useQueryClient();
  const characterId = character?.raw.id;
  const key = pendingNavigationKey(userId, characterId);
  const params = pending[key]?.params;
  const { raidId, expectedVersion, requestId } = params ?? {};
  const canRecover =
    !!params && character?.raw.userId === userId && !isMoving && !isCombat;
  const lookup = useQuery({
    queryKey: [
      "navigation-result",
      userId,
      characterId,
      raidId,
      requestId,
      expectedVersion,
    ],
    enabled: canRecover && !navigation.isPending,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () => {
      const query = new URLSearchParams({
        raidId: raidId ?? "",
        expectedVersion: String(expectedVersion),
        requestId: requestId ?? "",
      });
      return requestJsonWithTimeout<RaidNavigationLookup>((signal) =>
        apiFetch(
          `${API_BASE_URL}/character/${characterId}/raid/navigate/result?${query}`,
          { signal },
        ),
      );
    },
  });

  const clearRequest = useCallback(() => {
    setPending((records) => {
      if (records[key]?.params.requestId !== requestId) return records;
      const remaining = { ...records };
      delete remaining[key];
      return remaining;
    });
  }, [key, requestId, setPending]);

  const applyResult = useCallback(
    (result: RaidNavigationResult) => {
      const store = getDefaultStore();
      const currentRequest = store.get(pendingNavigationAtom)[key];
      if (
        store.get(selectedUserIdAtom) !== userId ||
        (currentRequest && currentRequest.params.requestId !== requestId)
      )
        return;
      const nodeId = result.stopNodeId ?? result.raid.currentNodeId;
      const destinationBuildingId = result.raid.currentBuildingId;
      const cachedBuildings = getCachedMapBuildings();
      const building =
        destinationBuildingId == null
          ? undefined
          : cachedBuildings?.find(
              (entry) =>
                entry.id === destinationBuildingId &&
                entry.roadNodeId === nodeId,
            );
      setNode(nodeId);
      const node = mapNodes[nodeId];
      setCoords(
        building
          ? getBuildingCenter(building)
          : node
            ? { x: node.x, y: node.y }
            : null,
      );
      if (destinationBuildingId != null && !cachedBuildings) {
        void loadMapBuildings()
          .then((loadedBuildings) => {
            if (
              store.get(selectedUserIdAtom) !== userId ||
              store.get(currentNodeIdAtom) !== nodeId ||
              store.get(isNavigatingAtom)
            ) {
              return;
            }
            const matched = loadedBuildings.find(
              (entry) =>
                entry.id === destinationBuildingId &&
                entry.roadNodeId === nodeId,
            );
            if (matched) {
              setCoords(getBuildingCenter(matched));
            }
          })
          .catch(() => undefined);
      }
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ["journal", userId] });
      if (result.battleLog) {
        const originalTargetNodeId =
          params?.path[params.path.length - 1] ?? null;
        const originalTargetBuildingId = params?.destinationBuildingId ?? null;
        setTarget(originalTargetNodeId);
        setTargetBuilding(originalTargetBuildingId);
        triggerCombat(result.battleLog);
      } else {
        setTarget(null);
        setTargetBuilding(null);
        setNoiseSignals(raidNoiseState(result.raid.id, result));
        clearRequest();
        void queryClient.invalidateQueries({ queryKey: ["character", userId] });
      }
    },
    [
      clearRequest,
      key,
      params,
      queryClient,
      requestId,
      setCoords,
      setDirty,
      setNode,
      setNoiseSignals,
      setTarget,
      setTargetBuilding,
      triggerCombat,
      userId,
    ],
  );

  const lookupStatus = lookup.data?.status;
  const result = lookup.data?.result;
  useEffect(() => {
    if (
      !canRecover ||
      lookup.isFetching ||
      lookup.isError ||
      navigation.isPending
    )
      return;
    if (result) {
      applyResult(result);
    } else if (lookupStatus === "SUPERSEDED") {
      // 이미 반영된 뒤 지나간 요청이므로 기록만 지우고 현재 서버 상태를 다시 불러온다.
      clearRequest();
      void queryClient.invalidateQueries({ queryKey: ["character", userId] });
    }
  }, [
    applyResult,
    canRecover,
    clearRequest,
    lookup.isError,
    lookup.isFetching,
    lookupStatus,
    navigation.isPending,
    queryClient,
    result,
    userId,
  ]);

  const toast = useToast();
  const notProcessed = lookup.isSuccess && lookupStatus === "NOT_PROCESSED";
  const mutationError =
    navigation.variables?.requestId === requestId ? navigation.error : null;
  const isRejected = (err: Error | null) =>
    err instanceof ApiError && [400, 403, 404, 409].includes(err.status);
  const error =
    lookup.error ??
    (notProcessed && isRejected(mutationError) ? mutationError : null);
  const rejected = isRejected(error);
  const retryMove = !error && notProcessed;
  const shouldShowToast =
    canRecover &&
    Boolean(params) &&
    !lookup.isFetching &&
    !navigation.isPending &&
    Boolean(error || retryMove);

  const actionHandlerRef = useRef<() => void>(() => undefined);
  actionHandlerRef.current = () => {
    if (rejected) {
      void queryClient.invalidateQueries({
        queryKey: ["character", userId],
      });
      setDirty(false);
      setCoords(null);
      setTarget(null);
      setTargetBuilding(null);
      clearRequest();
      navigation.reset();
    } else if (retryMove && params) {
      navigation.mutate(params, {
        onSuccess: applyResult,
        onError: () => void lookup.refetch(),
      });
    } else {
      void lookup.refetch();
    }
  };

  const toastMessage = rejected
    ? "이동 요청 거부됨"
    : retryMove
      ? "미처리 이동 요청"
      : "이동 결과 확인 실패";
  const actionLabel = rejected
    ? "상태 복구"
    : retryMove
      ? "다시 시도"
      : "다시 확인";

  useEffect(() => {
    if (!shouldShowToast) {
      toast.dismissByKey(NAV_RECOVERY_TOAST_KEY);
      return;
    }
    toast.negative(toastMessage, {
      dedupeKey: NAV_RECOVERY_TOAST_KEY,
      persistent: true,
      actionLabel,
      onAction: () => actionHandlerRef.current(),
    });
  }, [actionLabel, shouldShowToast, toast, toastMessage]);

  useEffect(() => {
    return () => {
      toast.dismissByKey(NAV_RECOVERY_TOAST_KEY);
    };
  }, [toast]);

  return null;
}
