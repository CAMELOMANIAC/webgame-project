import type { BattleLog } from "@webgame/types";
import { useStore } from "jotai";
import { useCallback, useEffect, useRef } from "react";

import { combatUnitsByIdAtom } from "@/atoms/combatProjectionAtom";
import { displayEventsAtom, processedEventsAtom } from "@/atoms/globalAtom";

import type { CombatSceneSyncParams } from "./combatSceneController";
import type { CombatAnchor3D } from "./types";

export interface CombatSceneSyncTarget {
  syncState(params: CombatSceneSyncParams): void;
}

export interface UseCombatSceneStoreSyncOptions {
  isSceneReady: boolean;
  isCombat: boolean;
  battleLog: BattleLog | null | undefined;
  characterId: string | undefined;
  selectedUnitId: string | null;
  playbackSpeed: number;
  getController: () => CombatSceneSyncTarget | null | undefined;
  getAnchor: () => CombatAnchor3D;
  requestRender: () => void;
}

/**
 * 고빈도 전투 이벤트 atom(`processedEventsAtom`, `displayEventsAtom`)을
 * React 렌더링 경로 밖에서 Jotai `store.sub`/`store.get`으로 명령형 구독하고,
 * 저빈도 전투 상태 전환 시에도 최신 스냅샷으로 3D 전투 컨트롤러를 동기화한다.
 */
export function useCombatSceneStoreSync({
  isSceneReady,
  isCombat,
  battleLog,
  characterId,
  selectedUnitId,
  playbackSpeed,
  getController,
  getAnchor,
  requestRender,
}: UseCombatSceneStoreSyncOptions): void {
  const store = useStore();
  const pendingSyncRef = useRef(false);

  const latestRef = useRef({
    isCombat,
    battleLog,
    characterId,
    selectedUnitId,
    playbackSpeed,
    getController,
    getAnchor,
  });
  latestRef.current = {
    isCombat,
    battleLog,
    characterId,
    selectedUnitId,
    playbackSpeed,
    getController,
    getAnchor,
  };

  const syncFromStore = useCallback(() => {
    pendingSyncRef.current = false;
    const latest = latestRef.current;
    const controller = latest.getController();
    if (!controller) return;

    controller.syncState({
      isCombat: latest.isCombat,
      battleLog: latest.battleLog,
      characterId: latest.characterId,
      anchor: latest.getAnchor(),
      processedEvents: store.get(processedEventsAtom),
      displayEvents: store.get(displayEventsAtom),
      unitsById: store.get(combatUnitsByIdAtom),
      selectedUnitId: latest.selectedUnitId,
      playbackSpeed: latest.playbackSpeed,
    });
    requestRender();
  }, [requestRender, store]);

  // 저빈도 상태 전환(전투 시작/종료, battleLog 교체, 포커스 선택, 배속 변경, 씬 준비) 동기화
  useEffect(() => {
    if (!isSceneReady) return;
    syncFromStore();
  }, [
    isSceneReady,
    isCombat,
    battleLog,
    characterId,
    selectedUnitId,
    playbackSpeed,
    syncFromStore,
  ]);

  // 고빈도 전투 이벤트 atom 명령형 구독 (동일 틱 연속 업데이트는 microtask로 1회 병합)
  useEffect(() => {
    if (!isSceneReady) return;
    let disposed = false;

    const scheduleSync = () => {
      if (disposed || pendingSyncRef.current) return;
      pendingSyncRef.current = true;
      queueMicrotask(() => {
        if (disposed || !pendingSyncRef.current) return;
        syncFromStore();
      });
    };

    const unsubProcessed = store.sub(processedEventsAtom, scheduleSync);
    const unsubDisplay = store.sub(displayEventsAtom, scheduleSync);
    const unsubUnits = store.sub(combatUnitsByIdAtom, scheduleSync);

    return () => {
      disposed = true;
      pendingSyncRef.current = false;
      unsubProcessed();
      unsubDisplay();
      unsubUnits();
    };
  }, [isSceneReady, store, syncFromStore]);
}
