import {
  isBuildingLockedDown,
  type JournalActiveObjective,
  type ShortestPathTree,
} from "@webgame/types";
import { useMemo } from "react";

import {
  estimatePathFatigueCost,
  estimatePathTravelMinutes,
  getPathFromTree,
  getShortestPathTree,
} from "@/utils/pathfinding";
import {
  type RecommendedDestination,
  useBuildingDestinationIndex,
} from "@/utils/recommendedDestinations";

export interface RecommendedDestinationItem extends RecommendedDestination {
  isCurrent: boolean;
  travelMinutes: number;
  fatigueCost: number;
}

export interface UseFieldNavDestinationsParams {
  nodeId: number;
  activeObjectives: readonly JournalActiveObjective[] | undefined;
  extractionNodeIds: readonly number[] | undefined;
  startNodeId: number | undefined;
  currentLandmarkId: number | undefined;
  fatigue: number | undefined;
  raidTime: number;
  raidId: string;
  getTree?: (startId: number) => ShortestPathTree;
}

export interface FieldNavDestinationsResult {
  shortestPathTree: ShortestPathTree;
  recommendedDestinations: RecommendedDestinationItem[];
}

export function useFieldNavDestinations({
  nodeId,
  activeObjectives,
  extractionNodeIds,
  startNodeId,
  currentLandmarkId,
  fatigue,
  raidTime,
  raidId,
  getTree = getShortestPathTree,
}: UseFieldNavDestinationsParams): FieldNavDestinationsResult {
  const { allBuildingsById, staticRecommendedDestinations } =
    useBuildingDestinationIndex();

  // 1단계: 현재 노드 기준 단일 출발지 최단 경로 트리만 nodeId에 의존
  const shortestPathTree = useMemo(() => getTree(nodeId), [getTree, nodeId]);

  // 2단계: 후보 목적지 목록과 경로 복원 (피로도, 레이드 시간, 현재 건물 변경과 분리)
  const candidateRoutes = useMemo(() => {
    const candidates: RecommendedDestination[] = [];

    for (const objective of activeObjectives ?? []) {
      if (objective.status !== "ACTIVE") continue;
      candidates.push({
        id: `mission-${objective.targetNodeId}`,
        nodeId: objective.targetNodeId,
        name: objective.targetLabel,
        category: "MISSION",
      });
    }
    for (const extractionId of extractionNodeIds ?? []) {
      candidates.push({
        id: `extraction-${extractionId}`,
        nodeId: extractionId,
        name:
          extractionId === (startNodeId ?? 0) ? "임시 대피 구역" : "탈출 구역",
        category: "EXTRACTION",
      });
    }
    for (const staticDest of staticRecommendedDestinations) {
      candidates.push(staticDest);
    }

    return candidates.map((dest) => {
      const path = getPathFromTree(shortestPathTree, dest.nodeId);
      return {
        dest,
        path,
        fatigueCost: estimatePathFatigueCost(
          path,
          dest.buildingId !== undefined,
        ),
      };
    });
  }, [
    shortestPathTree,
    activeObjectives,
    extractionNodeIds,
    startNodeId,
    staticRecommendedDestinations,
  ]);

  // 3단계: 봉쇄 필터링, 현재 위치 판정, 피로도 반영 이동 시간 계산 및 정렬
  const recommendedDestinations = useMemo(() => {
    const items: RecommendedDestinationItem[] = [];
    for (const { dest, path, fatigueCost } of candidateRoutes) {
      if (dest.buildingId !== undefined) {
        const building = allBuildingsById.get(dest.buildingId);
        if (building && isBuildingLockedDown(building, raidTime, raidId)) {
          continue;
        }
      }
      const isCurrent =
        dest.buildingId !== undefined
          ? currentLandmarkId === dest.buildingId
          : dest.nodeId === nodeId;
      items.push({
        ...dest,
        isCurrent,
        travelMinutes: isCurrent
          ? 0
          : estimatePathTravelMinutes(
              path,
              dest.buildingId !== undefined,
              fatigue,
            ),
        fatigueCost: isCurrent ? 0 : fatigueCost,
      });
    }
    return items.sort((a, b) => a.travelMinutes - b.travelMinutes);
  }, [
    candidateRoutes,
    allBuildingsById,
    nodeId,
    currentLandmarkId,
    fatigue,
    raidTime,
    raidId,
  ]);

  return { shortestPathTree, recommendedDestinations };
}
