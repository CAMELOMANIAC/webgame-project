import type {
  BattleLog,
  EnemyNoiseSignal,
  RaidNoiseSignals,
} from "@webgame/types";
import { atom } from "jotai";
import { atomWithStorage, createJSONStorage } from "jotai/utils";

import { battleLogAtom } from "@/atoms/globalAtom";
import type { CameraSnapshot3D } from "@/utils/map3d/cameraController";
import { estimateSpentFatigueAtProgress } from "@/utils/pathfinding";

// 현재 전투(전투 애니메이션 재생) 중인지 여부
export const isCombatAtom = atom<boolean>(false);

export type RaidEndStatus = "EXTRACTED" | "DEAD";
type UnacknowledgedRaidResults = Partial<Record<string, RaidEndStatus>>;

export const unacknowledgedRaidResultsAtom =
  atomWithStorage<UnacknowledgedRaidResults>(
    "webgame.unacknowledgedRaidResults",
    {},
    createJSONStorage<UnacknowledgedRaidResults>(() => sessionStorage),
    { getOnInit: true },
  );

// 탐사 종료 연출: 종료 시점의 플레이어 위치와 지도 카메라 단계
export interface RaidOutro {
  focus: { x: number; y: number };
  phase: "fadeHud" | "hold" | "zoomOut" | "settled";
  /** 종료 직전 3D 카메라 스냅샷 (자연스러운 아웃트로 전환용) */
  startCamera?: CameraSnapshot3D;
}
export const raidOutroAtom = atom<RaidOutro | null>(null);

// 플레이어의 현재 노드 ID
export const currentNodeIdAtom = atom<number>(0);

// 플레이어의 목적지 노드 ID
export const targetNodeIdAtom = atom<number | null>(null);
export const targetBuildingIdAtom = atom<number | null>(null);
export const requestedNodeIdAtom = atom<number | null>(null);
export const requestedBuildingIdAtom = atom<number | null>(null);

// 이동 버튼 클릭 시 선택된 경로로 이동을 시작하는 트리거 카운터
export const startNavigationTriggerAtom = atom<number>(0);

// 플레이어가 현재 이동 중인지 여부
export const isNavigatingAtom = atom<boolean>(false);

export const enemyNoiseSignalsAtom = atom<{
  raidId: string;
  areas: EnemyNoiseSignal[];
} | null>(null);

export function raidNoiseState(raidId: string, result: RaidNoiseSignals) {
  const areas =
    result.noiseSignals ?? (result.noiseSignal ? [result.noiseSignal] : []);
  return areas.length ? { raidId, areas } : null;
}

// A* 계산된 경로 배열
export const shortestPathAtom = atom<number[]>([]);

// 플레이어의 실시간 픽셀 좌표 (Konva 렌더링용)
export const playerCoordsAtom = atom<{ x: number; y: number } | null>(null);

// 카메라 추적 여부
export const followPlayerAtom = atom<boolean>(true);

// 캐릭터 HUD 클릭 시 카메라를 플레이어 위치로 이동시키는 트리거 카운터
export const focusPlayerTriggerAtom = atom<number>(0);

// 추천 목적지 패널 열림 여부
export const isRecommendDestinationsOpenAtom = atom<boolean>(false);

// 추천 목적지 선택 시 경로 전체가 한눈에 들어오도록 카메라를 맞추는 트리거
export const focusRouteTargetAtom = atom<{
  nodeId: number;
  seq: number;
} | null>(null);

// 이동 애니메이션 진행률 (0 ~ 1)
export const navigationProgressAtom = atom<number>(0);

export function computeNavigationElapsedMinutes(
  isMoving: boolean,
  travelMinutes: number,
  progress: number,
): number {
  if (!isMoving || travelMinutes <= 0) return 0;
  return Math.min(travelMinutes, Math.floor(travelMinutes * progress));
}

// 이동 진행률을 정수 경과 분(elapsedMinutes)으로 양자화하는 파생 atom 생성기
export function createNavigationElapsedMinutesAtom(travelMinutes: number) {
  return atom<number>((get) => {
    const isMoving = get(isNavigatingAtom);
    if (!isMoving || travelMinutes <= 0) return 0;
    const progress = get(navigationProgressAtom);
    return computeNavigationElapsedMinutes(isMoving, travelMinutes, progress);
  });
}

// 이동 진행률을 이산 피로도 소모량(optimisticSpentFatigue)으로 양자화하는 파생 atom
export const optimisticSpentFatigueAtom = atom<number>((get) => {
  const isNavigating = get(isNavigatingAtom);
  const log = get(battleLogAtom);
  if (!isNavigating || log) return 0;
  const shortestPath = get(shortestPathAtom);
  const navigationProgress = get(navigationProgressAtom);
  const targetBuildingId = get(targetBuildingIdAtom);
  return estimateSpentFatigueAtProgress(
    shortestPath,
    navigationProgress,
    shortestPath.length === 1 && targetBuildingId !== null,
  );
});

// 이동 시작 시점의 레이드 경과 시간 (분 단위, 이동 중 서버 응답으로 인한 선반영 방지)
export const navigationStartTimeAtom = atom<number | null>(null);

// 플레이어의 현재 방향 회전 각도 (도 단위, 0도 = 북쪽)
export const playerRotationAtom = atom<number>(0);

// 인벤토리 변경 사항이 서버에 동기화되지 않고 남아있는지 여부
export const isInventoryDirtyAtom = atom<boolean>(false);

// 현재 드래그 중인 아이템 ID (DragOverlay와 SlotManager 간 layoutId 충돌 방지용)
export const activeDragIdAtom = atom<string | number | null>(null);

// 슬롯 간 이동 애니메이션이 진행 중인 아이템 ID 목록 (z-index 및 overflow 클리핑 해제용)
export const animatingSlotIdsAtom = atom<string[]>([]);

export type NavListMode = "BUILDING" | "ITEM";

// 필드 네비게이터 추천 목록 모드 (건물 / 아이템 조합)
export const navListModeAtom = atom<NavListMode>("BUILDING");

// 지도에 강조 표시할 구역 ID 목록
export const highlightedDistrictIdsAtom = atom<string[]>([]);

// 필드 네비게이터에서 목표 조합으로 고정(Pin)한 레시피 ID
export const pinnedRecipeIdAtom = atom<string | null>(null);

// 건물 이벤트에서 발생한 NPC 전투 로그 (FieldCombat 훅이 감지하여 즉시 재생)
export const pendingBuildingCombatAtom = atom<BattleLog | null>(null);

// "그냥 넘어간다"/"빠져나간다"로 닫은 건물 카드 키 (raidId:buildingId)
export const dismissedBuildingKeysAtom = atom<Record<string, true>>({});

// 레이드 시작 직후 첫 진입 시 1회성 초기 스캔 펄스를 발동할 레이드 ID
export const pendingInitialScanRaidIdAtom = atom<string | null>(null);
