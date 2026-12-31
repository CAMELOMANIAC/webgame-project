import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type {
  BattleEvent,
  BattleLog,
  BattleLogEntry,
  RetreatDecisionResult,
  RetreatResolution,
} from "@webgame/types";
import { getDefaultStore, useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { selectedUserIdAtom } from "@/atoms/authAtom";
import { combatPlaybackRateAtom } from "@/atoms/battleLayoutAtom";
import {
  appendCombatEventAtom,
  clearCombatPlaybackStateAtom,
  resetCombatProjectionAtom,
  retreatGaugeAtom,
} from "@/atoms/combatProjectionAtom";
import {
  battleLogAtom,
  battlePlaybackSpeedAtom,
  battleTimelineIndexAtom,
  combatSessionIdAtom,
  currentTimeAtom,
  displayEventsAtom,
  processedEventsAtom,
} from "@/atoms/globalAtom";
import {
  pendingNavigationAtom,
  pendingNavigationKey,
} from "@/atoms/pendingNavigationAtom";
import {
  currentNodeIdAtom,
  enemyNoiseSignalsAtom,
  isCombatAtom,
  isNavigatingAtom,
  pendingBuildingCombatAtom,
  playerCoordsAtom,
  shortestPathAtom,
  targetBuildingIdAtom,
  targetNodeIdAtom,
  unacknowledgedRaidResultsAtom,
} from "@/atoms/raidAtom";
import { API_BASE_URL, apiFetch } from "@/utils/api";
import { EMPTY_BATTLE_EVENTS } from "@/utils/battleTimelineIndex";
import { getBuildingCenter } from "@/utils/getBuildingCenter";
import { useBattleData } from "@/utils/hooks/useBattleData";
import type { CharacterData } from "@/utils/hooks/useGetCharacter";
import { useNavigateRaid } from "@/utils/hooks/useNavigateRaid";
import { raidNoiseKey } from "@/utils/hooks/useRaidNoise";
import {
  getCachedMapBuildings,
  loadMapBuildings,
} from "@/utils/mapGeometryLoader";
import { beginRaidOutro } from "@/utils/raidOutro";
import { requestJsonWithTimeout } from "@/utils/request";
import { openBattleTimeline } from "@/utils/retreatBattle";

import { nodes as mapNodes } from "../../../../../packages/types/src/assets/map_graph.json";
import { characterKey } from "./useCharacterCollection";

const VICTORY_TRANSITION_MS = 1_100;

export function useStartFieldCombat() {
  const { setBattleLog } = useBattleData();
  const setTime = useSetAtom(currentTimeAtom);
  const setPlaybackSpeed = useSetAtom(battlePlaybackSpeedAtom);
  const setDisplayEvents = useSetAtom(displayEventsAtom);
  const setProcessedEvents = useSetAtom(processedEventsAtom);
  const resetCombatProjection = useSetAtom(resetCombatProjectionAtom);
  const setNoiseSignals = useSetAtom(enemyNoiseSignalsAtom);
  const setIsCombat = useSetAtom(isCombatAtom);
  const setCombatSessionId = useSetAtom(combatSessionIdAtom);

  return useCallback(
    (log: BattleLog) => {
      setBattleLog(log);
      setTime(0);
      setPlaybackSpeed((prev) => (prev === 0 ? 1 : prev));
      setDisplayEvents([]);
      setProcessedEvents([]);
      resetCombatProjection(log);
      setNoiseSignals(null);
      setCombatSessionId((prev) => prev + 1);
      setIsCombat(true);
    },
    [
      setBattleLog,
      setTime,
      setPlaybackSpeed,
      setDisplayEvents,
      setProcessedEvents,
      resetCombatProjection,
      setNoiseSignals,
      setCombatSessionId,
      setIsCombat,
    ],
  );
}

export function useFieldCombat(characterData: CharacterData | undefined) {
  const navigate = useNavigate();
  const [isCombat, setIsCombat] = useAtom(isCombatAtom);
  const { setBattleLog } = useBattleData();
  const startFieldCombat = useStartFieldCombat();

  const [time, setTime] = useAtom(currentTimeAtom);
  const playbackSpeed = useAtomValue(combatPlaybackRateAtom);
  const battleLog = useAtomValue(battleLogAtom);
  const timelineIndex = useAtomValue(battleTimelineIndexAtom);
  const setDisplayEvents = useSetAtom(displayEventsAtom);
  const appendCombatEvent = useSetAtom(appendCombatEventAtom);
  const clearCombatPlaybackState = useSetAtom(clearCombatPlaybackStateAtom);
  const retreatGauge = useAtomValue(retreatGaugeAtom);
  const combatSessionId = useAtomValue(combatSessionIdAtom);

  const setCurrentNodeId = useSetAtom(currentNodeIdAtom);
  const setIsNavigating = useSetAtom(isNavigatingAtom);
  const setTargetNodeId = useSetAtom(targetNodeIdAtom);
  const setTargetBuildingId = useSetAtom(targetBuildingIdAtom);
  const setShortestPath = useSetAtom(shortestPathAtom);
  const setPlayerCoords = useSetAtom(playerCoordsAtom);
  const setRaidResults = useSetAtom(unacknowledgedRaidResultsAtom);
  const [pendingNavigation, setPendingNavigation] = useAtom(
    pendingNavigationAtom,
  );
  const isMoving = useAtomValue(isNavigatingAtom);
  const [retreatClosedState, setRetreatClosedState] = useState<
    "CONTINUED" | "EXPIRED" | null
  >(null);
  const [retreatWindow, setRetreatWindow] = useState<{
    endsAt: number;
    durationMs: number;
  }>();
  const [retreatOpened, setRetreatOpened] = useState(false);
  const [retreatPending, setRetreatPending] = useState(false);
  const queuedDecisionRef = useRef<"RETREAT" | "CONTINUE" | null>(null);
  const [retreatOutcome, setRetreatOutcome] = useState<{
    battleId: string;
    resolution: RetreatResolution;
    closedState: "CONTINUED" | "EXPIRED";
    continuation: Awaited<ReturnType<typeof openBattleTimeline>> | null;
  }>();

  const [isProcessing, setIsProcessing] = useState(false);
  const [combatSummaryOpen, setCombatSummaryOpen] = useState(false);
  const [isVictoryTransition, setIsVictoryTransition] = useState(false);
  const [retreatPrefixTimeline, setRetreatPrefixTimeline] = useState<
    BattleLogEntry[]
  >([]);
  const pendingEventsRef = useRef<BattleEvent[]>([]);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const victoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSessionIdRef = useRef(combatSessionId);

  const clearVictoryTimer = useCallback(() => {
    if (victoryTimerRef.current) {
      clearTimeout(victoryTimerRef.current);
      victoryTimerRef.current = null;
    }
  }, []);
  const queryClient = useQueryClient();
  const userId = characterData?.raw.userId;
  const characterId = characterData?.raw.id;
  const retreat = battleLog?.retreat;
  const lastTimestamp = timelineIndex.maxTimestamp;
  const waitingForRetreat =
    isCombat && !!retreat && time > lastTimestamp && !isProcessing;
  const atRetreatCheckpoint =
    isCombat && !!retreat && (retreatGauge >= 100 || waitingForRetreat);
  const battleEndpoint = `${API_BASE_URL}/character/${characterId}/raid/battle`;

  useEffect(() => {
    if (lastSessionIdRef.current === combatSessionId) return;
    lastSessionIdRef.current = combatSessionId;
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    clearVictoryTimer();
    pendingEventsRef.current = [];
    queuedDecisionRef.current = null;
    setRetreatWindow(undefined);
    setRetreatOpened(false);
    setRetreatPending(false);
    setRetreatOutcome(undefined);
    setRetreatClosedState(null);
    setIsProcessing(false);
    setCombatSummaryOpen(false);
    setIsVictoryTransition(false);
    setRetreatPrefixTimeline([]);
  }, [combatSessionId, clearVictoryTimer]);

  useEffect(() => {
    return () => {
      clearVictoryTimer();
    };
  }, [clearVictoryTimer]);

  const decision = useMutation({
    meta: { errorToastKey: "combat-retreat-decision-error" },
    mutationFn: ({
      action,
    }: {
      action: "OPEN" | "RETREAT" | "CONTINUE";
      reason?: "CONTINUED" | "EXPIRED";
    }) =>
      requestJsonWithTimeout<RetreatDecisionResult>((signal) =>
        apiFetch(`${battleEndpoint}/decision`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            raidId: retreat?.raidId,
            battleId: retreat?.battleId,
            action,
          }),
          signal,
        }),
      ),
    onSuccess: async (decisionResult, variables) => {
      const store = getDefaultStore();
      const isCurrentBattle = () =>
        store.get(selectedUserIdAtom) === userId &&
        store.get(battleLogAtom)?.retreat?.battleId === retreat?.battleId;
      if (!retreat || !isCurrentBattle()) return;
      if (!decisionResult.resolution) {
        setRetreatOpened(true);
        setRetreatWindow({
          endsAt: performance.now() + decisionResult.remainingMs,
          durationMs: decisionResult.windowMs,
        });
        if (variables.action === "OPEN" && queuedDecisionRef.current) {
          const queuedAction = queuedDecisionRef.current;
          queuedDecisionRef.current = null;
          decision.mutate(
            queuedAction === "CONTINUE"
              ? { action: "CONTINUE", reason: "CONTINUED" }
              : { action: queuedAction },
          );
        } else if (variables.action !== "OPEN") {
          setRetreatPending(false);
        }
        return;
      }
      const continuation =
        decisionResult.resolution.decision === "CONTINUE"
          ? await openBattleTimeline(retreat, decisionResult.resolution.key)
          : null;
      if (isCurrentBattle()) {
        setRetreatPending(false);
        setRetreatOutcome({
          battleId: retreat.battleId,
          resolution: decisionResult.resolution,
          closedState: variables.reason ?? "EXPIRED",
          continuation,
        });
      }
    },
    onError: () => {
      queuedDecisionRef.current = null;
      setRetreatPending(false);
    },
  });

  useEffect(() => {
    // Let the hit that filled the gauge finish animating before applying the decision.
    if (
      !waitingForRetreat ||
      !battleLog ||
      !retreatOutcome ||
      retreatOutcome.battleId !== retreat?.battleId ||
      getDefaultStore().get(selectedUserIdAtom) !== userId
    )
      return;
    const { resolution, closedState, continuation } = retreatOutcome;
    const { raid } = resolution;
    queryClient.setQueryData(
      characterKey(userId, characterId),
      (old: CharacterData | undefined) =>
        old
          ? {
              ...old,
              raw: {
                ...old.raw,
                ...(resolution.decision === "RETREAT"
                  ? {
                      hp: resolution.hp,
                      stamina: resolution.stamina,
                      ...(resolution.fatigue !== undefined
                        ? { fatigue: resolution.fatigue }
                        : {}),
                    }
                  : {}),
                // The field stays mounted until the final death animation finishes.
                activeRaid:
                  raid.status === "ACTIVE" ? raid : old.raw.activeRaid,
                currentNodeId: raid.currentNodeId,
              },
            }
          : old,
    );
    void queryClient.invalidateQueries({ queryKey: ["journal", userId] });
    if (resolution.decision === "RETREAT") {
      const cachedBuildings = getCachedMapBuildings();
      const building =
        raid.currentBuildingId == null
          ? undefined
          : cachedBuildings?.find(({ id }) => id === raid.currentBuildingId);
      const node = mapNodes[raid.currentNodeId];
      setCurrentNodeId(raid.currentNodeId);
      setPlayerCoords(
        building
          ? getBuildingCenter(building)
          : node
            ? { x: node.x, y: node.y }
            : null,
      );
      if (raid.currentBuildingId != null && !cachedBuildings) {
        const targetBuildingId = raid.currentBuildingId;
        const targetNodeId = raid.currentNodeId;
        void loadMapBuildings()
          .then((loadedBuildings) => {
            const store = getDefaultStore();
            if (
              store.get(selectedUserIdAtom) !== userId ||
              store.get(currentNodeIdAtom) !== targetNodeId ||
              store.get(isNavigatingAtom)
            ) {
              return;
            }
            const matched = loadedBuildings.find(
              ({ id }) => id === targetBuildingId,
            );
            if (matched) {
              setPlayerCoords(getBuildingCenter(matched));
            }
          })
          .catch(() => undefined);
      }
      setRetreatPrefixTimeline(battleLog.timeline);
      setBattleLog({ ...battleLog, retreat: undefined, timeline: [] });
      setCombatSummaryOpen(true);
      return;
    }
    if (!continuation) return;
    setRetreatClosedState(closedState);
    setRetreatPrefixTimeline(battleLog.timeline);
    const firstTick = continuation.timeline[0];
    if (firstTick) {
      pendingEventsRef.current = [...firstTick.events];
      setTime(firstTick.timestamp);
      setIsProcessing(true);
    }
    setBattleLog({
      ...battleLog,
      retreat: undefined,
      ...continuation,
    });
  }, [
    battleLog,
    characterId,
    queryClient,
    retreat?.battleId,
    retreatOutcome,
    setBattleLog,
    setCurrentNodeId,
    setPlayerCoords,
    setTime,
    userId,
    waitingForRetreat,
  ]);
  const {
    mutate: sendDecision,
    isPending: sendingDecision,
    isError: decisionFailed,
  } = decision;

  useEffect(() => {
    if (
      !atRetreatCheckpoint ||
      retreatWindow ||
      retreatOutcome ||
      retreatClosedState
    )
      return;
    // 게이지가 100%에 도달하자마자 낙관적 카운트다운을 시작한다.
    setRetreatWindow({ endsAt: performance.now() + 5_000, durationMs: 5_000 });
  }, [atRetreatCheckpoint, retreatClosedState, retreatOutcome, retreatWindow]);

  useEffect(() => {
    if (
      !atRetreatCheckpoint ||
      sendingDecision ||
      retreatOutcome ||
      (retreatOpened && retreatPending)
    )
      return;
    if (!retreatOpened) {
      const timer = setTimeout(
        () => sendDecision({ action: "OPEN" }),
        decisionFailed ? 1_000 : 0,
      );
      return () => clearTimeout(timer);
    }
    if (!retreatWindow) return;
    const delay = Math.max(0, retreatWindow.endsAt - performance.now());
    const timer = setTimeout(
      () => sendDecision({ action: "CONTINUE", reason: "EXPIRED" }),
      Math.max(delay, decisionFailed ? 1_000 : 0),
    );
    return () => clearTimeout(timer);
  }, [
    atRetreatCheckpoint,
    decisionFailed,
    retreatOpened,
    retreatOutcome,
    retreatPending,
    retreatWindow,
    sendDecision,
    sendingDecision,
  ]);

  const pendingBattle = useQuery({
    queryKey: ["pending-battle", userId, characterId],
    enabled:
      !!characterId &&
      !!characterData?.raw.isRaiding &&
      !isCombat &&
      !isMoving &&
      !pendingNavigation[pendingNavigationKey(userId, characterId)],
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    queryFn: () =>
      requestJsonWithTimeout<{ battleLog: BattleLog | null }>((signal) =>
        apiFetch(battleEndpoint, { signal }),
      ),
  });

  const finalizeCombat = useCallback(
    (log: BattleLog) => {
      clearVictoryTimer();

      const initialPlayer = log.initialState.players[0];
      const finalPlayer = log.finalState.players.find(
        (player) => player.id === initialPlayer?.id,
      );
      const playerDied = finalPlayer !== undefined && finalPlayer.hp <= 0;

      if (playerDied && userId) {
        beginRaidOutro();
        setRaidResults((results) => ({ ...results, [userId]: "DEAD" }));
      }

      const raid = characterData?.raw.activeRaid;
      const noiseQuery = {
        queryKey: raidNoiseKey(userId, characterId, raid?.id),
        exact: true,
      };
      if (raid) void queryClient.resetQueries(noiseQuery);
      setCombatSummaryOpen(false);
      setIsVictoryTransition(false);
      setRetreatPrefixTimeline([]);
      setIsCombat(false);
      if (characterData)
        setPendingNavigation((pending) => {
          const remaining = { ...pending };
          delete remaining[pendingNavigationKey(userId, characterData.raw.id)];
          return remaining;
        });

      // 서버가 확정한 전투 결과를 사용하고, 화면에서 최종 수치를 재계산하지 않는다.
      if (finalPlayer && !playerDied) {
        queryClient.setQueryData(
          characterKey(userId, characterData?.raw.id),
          (old: CharacterData | undefined) => {
            if (!old) return old;
            return {
              ...old,
              raw: {
                ...old.raw,
                hp: finalPlayer.hp,
                stamina: old.raw.maxStamina,
              },
            };
          },
        );
      }

      // 전투 관련 전역 상태 초기화 (선택한 재생 배속은 유지)
      clearCombatPlaybackState();

      // 캐릭터 정보 및 창고 정보 갱신
      void queryClient
        .invalidateQueries({ queryKey: ["character", userId] })
        .then(() => {
          // 복구한 전투는 재생이 끝난 뒤에야 클라이언트의 탐사 버전이 갱신될 수 있다.
          const updatedRaid = queryClient.getQueryData<CharacterData>(
            characterKey(userId, characterId),
          )?.raw.activeRaid;
          if (
            !playerDied &&
            raid &&
            updatedRaid?.id === raid.id &&
            updatedRaid.version !== raid.version
          ) {
            void queryClient.resetQueries(noiseQuery);
          }
        });
      queryClient.invalidateQueries({ queryKey: ["characters", userId] });
      queryClient.invalidateQueries({ queryKey: ["stash", userId] });
      queryClient.invalidateQueries({ queryKey: ["journal", userId] });

      if (playerDied) {
        queryClient.setQueryData(
          characterKey(userId, characterData?.raw.id),
          (old: CharacterData | undefined) => {
            if (!old) return old;
            return {
              ...old,
              raw: {
                ...old.raw,
                isRaiding: false,
                activeRaid: null,
                activeRaidId: null,
                hp: old.raw.maxHp,
                stamina: old.raw.maxStamina,
                fatigue: old.raw.maxFatigue,
              },
            };
          },
        );

        // 클라이언트 탐사 상태 강제 초기화
        setCurrentNodeId(0);
        setIsNavigating(false);
        setTargetNodeId(null);
        setTargetBuildingId(null);
        setShortestPath([]);
        setPlayerCoords(null);
      } else {
        navigate({ to: "/field" }); // 맵으로 복구
      }
    },
    [
      characterData,
      characterId,
      clearCombatPlaybackState,
      clearVictoryTimer,
      navigate,
      queryClient,
      setCurrentNodeId,
      setIsCombat,
      setIsNavigating,
      setPendingNavigation,
      setPlayerCoords,
      setRaidResults,
      setShortestPath,
      setTargetBuildingId,
      setTargetNodeId,
      userId,
    ],
  );

  const dismissCombatSummary = useCallback(() => {
    if (!combatSummaryOpen || !battleLog) return;
    finalizeCombat(battleLog);
  }, [battleLog, combatSummaryOpen, finalizeCombat]);

  const skipVictoryTransition = useCallback(() => {
    if (!isVictoryTransition || !battleLog) return;
    finalizeCombat(battleLog);
  }, [battleLog, finalizeCombat, isVictoryTransition]);

  useEffect(() => {
    if (!isVictoryTransition || !battleLog) return;
    clearVictoryTimer();
    victoryTimerRef.current = setTimeout(() => {
      victoryTimerRef.current = null;
      finalizeCombat(battleLog);
    }, VICTORY_TRANSITION_MS);
    return () => {
      clearVictoryTimer();
    };
  }, [battleLog, clearVictoryTimer, finalizeCombat, isVictoryTransition]);

  // 전투 타이머 로직: 재생 배율에 맞춰 다음 틱으로 넘어가려 시도
  useEffect(() => {
    if (
      !isCombat ||
      !battleLog ||
      isProcessing ||
      waitingForRetreat ||
      combatSummaryOpen ||
      isVictoryTransition
    )
      return;

    const maxTimestamp = timelineIndex.maxTimestamp;
    if (time > maxTimestamp) {
      const initialPlayer = battleLog.initialState.players[0];
      const finalPlayer = battleLog.finalState.players.find(
        (player) => player.id === initialPlayer?.id,
      );
      const playerDied = finalPlayer !== undefined && finalPlayer.hp <= 0;
      if (playerDied) {
        setCombatSummaryOpen(true);
      } else {
        setIsVictoryTransition(true);
      }
      return;
    }

    if (playbackSpeed === 0) return;

    const currentTickEvents =
      timelineIndex.eventsByTick.get(time) ?? EMPTY_BATTLE_EVENTS;
    const tickDelayMs =
      (currentTickEvents.length > 0 ? 1000 : 280) / playbackSpeed;

    const timer = setTimeout(() => {
      if (currentTickEvents.length > 0) {
        pendingEventsRef.current = [...currentTickEvents];
        setIsProcessing(true);
      } else {
        setTime((prev) => prev + 1);
      }
    }, tickDelayMs);

    return () => clearTimeout(timer);
  }, [
    isCombat,
    battleLog,
    combatSummaryOpen,
    isVictoryTransition,
    setTime,
    time,
    playbackSpeed,
    timelineIndex,
    isProcessing,
    waitingForRetreat,
  ]);

  // 이벤트 순차 처리 로직
  useEffect(() => {
    if (!isProcessing || playbackSpeed === 0) return;

    const processNextEvent = () => {
      if (pendingEventsRef.current.length > 0) {
        const nextEvent = pendingEventsRef.current.shift();
        if (nextEvent) {
          setDisplayEvents([nextEvent]);

          // 시각적으로 처리된 이벤트 리스트 및 증분 프로젝션 갱신
          appendCombatEvent(nextEvent);

          // 사망(DEATH) 이벤트는 연출 딜레이 없이 즉시 다음으로 진행
          const nextPeek = pendingEventsRef.current[0];
          const isImmediate =
            nextEvent.type === "DEATH" || nextPeek?.type === "DEATH";
          const delay = isImmediate ? 0 : 250 / playbackSpeed;

          timeoutRef.current = setTimeout(processNextEvent, delay);
        }
      } else {
        setIsProcessing(false);
        setDisplayEvents([]);
        setTime((prev) => prev + 1);
      }
    };

    processNextEvent();

    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, [
    isProcessing,
    playbackSpeed,
    setTime,
    setDisplayEvents,
    time,
    appendCombatEvent,
  ]);

  const triggerCombat = useCallback(
    (log: BattleLog) => {
      startFieldCombat(log);
    },
    [startFieldCombat],
  );

  useEffect(() => {
    const log = pendingBattle.data?.battleLog;
    if (
      characterData?.raw.isRaiding &&
      !isCombat &&
      !isMoving &&
      !pendingBattle.isFetching &&
      !pendingBattle.isError &&
      log &&
      !pendingNavigation[pendingNavigationKey(userId, characterId)]
    ) {
      queryClient.setQueryData(["pending-battle", userId, characterId], {
        battleLog: null,
      });
      triggerCombat(log);
    }
  }, [
    characterData?.raw.isRaiding,
    characterId,
    isCombat,
    isMoving,
    pendingBattle.data,
    pendingBattle.isError,
    pendingBattle.isFetching,
    pendingNavigation,
    queryClient,
    triggerCombat,
    userId,
  ]);

  const [pendingBuildingCombat, setPendingBuildingCombat] = useAtom(
    pendingBuildingCombatAtom,
  );

  useEffect(() => {
    if (!pendingBuildingCombat || isCombat) return;
    setPendingBuildingCombat(null);
    triggerCombat(pendingBuildingCombat);
  }, [
    pendingBuildingCombat,
    setPendingBuildingCombat,
    isCombat,
    triggerCombat,
  ]);

  const navigateRaid = useNavigateRaid();

  useEffect(() => {
    if (isCombat) {
      navigate({ to: "/field" });
    }
  }, [isCombat, navigate]);

  const chooseRetreat = useCallback(() => {
    if (!atRetreatCheckpoint || retreatPending || retreatOutcome) return;
    setRetreatPending(true);
    if (!retreatOpened) {
      queuedDecisionRef.current = "RETREAT";
      return;
    }
    sendDecision({ action: "RETREAT" });
  }, [
    atRetreatCheckpoint,
    retreatOpened,
    retreatOutcome,
    retreatPending,
    sendDecision,
  ]);

  const continueCombat = useCallback(() => {
    if (!atRetreatCheckpoint || retreatPending || retreatOutcome) return;
    setRetreatPending(true);
    if (!retreatOpened) {
      queuedDecisionRef.current = "CONTINUE";
      return;
    }
    sendDecision({ action: "CONTINUE", reason: "CONTINUED" });
  }, [
    atRetreatCheckpoint,
    retreatOpened,
    retreatOutcome,
    retreatPending,
    sendDecision,
  ]);

  const summaryBattleLog = useMemo(() => {
    if (!combatSummaryOpen || !battleLog) return null;
    if (retreatPrefixTimeline.length === 0) return battleLog;
    return {
      ...battleLog,
      timeline: [...retreatPrefixTimeline, ...battleLog.timeline],
    };
  }, [battleLog, combatSummaryOpen, retreatPrefixTimeline]);

  return {
    isCombat,
    setIsCombat,
    battleLog,
    isCombatSummaryOpen: combatSummaryOpen,
    summaryBattleLog,
    dismissCombatSummary,
    isVictoryTransition,
    skipVictoryTransition,
    navigateRaid,
    triggerCombat,
    retreatGauge,
    retreatClosedState,
    retreatWindow: retreat ? retreatWindow : undefined,
    retreatPending,
    retreatReady:
      atRetreatCheckpoint &&
      !!retreatWindow &&
      retreatWindow.endsAt > performance.now() &&
      !retreatPending &&
      !retreatOutcome,
    chooseRetreat,
    continueCombat,
  };
}
