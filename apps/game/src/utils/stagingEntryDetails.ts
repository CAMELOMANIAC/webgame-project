import {
  getCatalogItemById,
  MAP_DISTRICTS,
  type ShortestPathTree,
} from "@webgame/types";
import { useMemo } from "react";

import {
  estimatePathFatigueCost,
  estimatePathTravelMinutes,
  getReversePathFromTree,
  getShortestPathTree,
} from "@/utils/pathfinding";

import { nodes as mapNodes } from "../../../../packages/types/src/assets/map_graph.json";

export interface StagingEntryDetail {
  nodeId: number;
  node: { x: number; y: number } | undefined;
  path: number[];
  districtName: string;
  travelMinutes: number;
  fatigueCost: number;
  materialNames: string[];
}

export interface UseStagingEntryDetailsParams {
  startNodeCandidates: readonly number[];
  extractionNodeId: number;
  fatigue: number | undefined;
  getTree?: (startId: number) => ShortestPathTree;
}

export function useStagingEntryDetails({
  startNodeCandidates,
  extractionNodeId,
  fatigue,
  getTree = getShortestPathTree,
}: UseStagingEntryDetailsParams): StagingEntryDetail[] {
  // 탈출 지점을 루트로 하는 단일 역방향 최단 경로 트리를 1회만 계산
  const extractionPathTree = useMemo(
    () => (startNodeCandidates.length > 0 ? getTree(extractionNodeId) : null),
    [extractionNodeId, getTree, startNodeCandidates.length],
  );

  // 후보 진입 지점별 역방향 경로 복원 및 정적 메타데이터 메모이제이션
  const entryRouteDetails = useMemo(() => {
    if (!extractionPathTree) return [];
    return startNodeCandidates.map((nodeId) => {
      const node = mapNodes[nodeId];
      const nearestDistrict = node
        ? [...MAP_DISTRICTS].sort(
            (a, b) =>
              Math.hypot(node.x - a.seedX, node.y - a.seedY) -
              Math.hypot(node.x - b.seedX, node.y - b.seedY),
          )[0]
        : undefined;
      const path =
        nodeId === extractionNodeId
          ? [nodeId]
          : getReversePathFromTree(extractionPathTree, nodeId);
      const fatigueCost = estimatePathFatigueCost(path, false);
      const materialNames = (nearestDistrict?.materialIds ?? [])
        .filter((id) => id.startsWith("mat-"))
        .slice(0, 4)
        .map((id) => getCatalogItemById(id)?.name ?? id);
      return {
        nodeId,
        node,
        path,
        districtName: nearestDistrict?.name ?? "외곽 진입 구역",
        fatigueCost,
        materialNames,
      };
    });
  }, [startNodeCandidates, extractionNodeId, extractionPathTree]);

  // 피로도 반영 이동 시간만 별도 메모이제이션
  return useMemo(
    () =>
      entryRouteDetails.map((entry) => ({
        ...entry,
        travelMinutes: estimatePathTravelMinutes(entry.path, false, fatigue),
      })),
    [entryRouteDetails, fatigue],
  );
}
