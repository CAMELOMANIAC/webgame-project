import {
  type JournalActiveObjective,
  type ShortestPathTree,
} from "@webgame/types";

import {
  estimatePathTravelMinutes,
  getReversePathFromTree,
  getShortestPathTree,
} from "@/utils/pathfinding";
import type { StagingEntryDetail } from "@/utils/stagingEntryDetails";

import { nodes as mapNodes } from "../../../../packages/types/src/assets/map_graph.json";

export interface StagingQuestNodeMarker {
  targetNodeId: number;
  node: { x: number; y: number };
  targetLabel: string;
  objectives: JournalActiveObjective[];
}

export interface StagingEntryQuestMatch {
  questId: string;
  title: string;
  targetNodeId: number;
  targetLabel: string;
  travelMinutesToTarget: number | null;
}

export interface StagingQuestAnnotations {
  questNodes: StagingQuestNodeMarker[];
  matchedByEntryNodeId: Map<number, StagingEntryQuestMatch[]>;
}

export function resolveStagingQuestAnnotations(params: {
  entryDetails: readonly StagingEntryDetail[];
  activeObjectives: readonly JournalActiveObjective[] | undefined;
  fatigue: number | undefined;
  getTree?: (startId: number) => ShortestPathTree;
}): StagingQuestAnnotations {
  const {
    entryDetails,
    activeObjectives,
    fatigue,
    getTree = getShortestPathTree,
  } = params;
  const questNodeMap = new Map<number, StagingQuestNodeMarker>();
  const matchedByEntryNodeId = new Map<number, StagingEntryQuestMatch[]>();

  if (!activeObjectives || activeObjectives.length === 0) {
    return { questNodes: [], matchedByEntryNodeId };
  }

  const validObjectives = activeObjectives.filter(
    (objective) =>
      objective.status !== "COMPLETE" &&
      mapNodes[objective.targetNodeId] !== undefined,
  );

  for (const objective of validObjectives) {
    const node = mapNodes[objective.targetNodeId];
    if (!node) continue;
    const existing = questNodeMap.get(objective.targetNodeId);
    if (existing) {
      existing.objectives.push(objective);
    } else {
      questNodeMap.set(objective.targetNodeId, {
        targetNodeId: objective.targetNodeId,
        node,
        targetLabel: objective.targetLabel,
        objectives: [objective],
      });
    }
  }

  if (entryDetails.length > 0) {
    for (const [targetNodeId, marker] of questNodeMap) {
      const tree = getTree(targetNodeId);
      let bestEntryNodeId: number | null = null;
      let bestTravelMinutes: number | null = null;
      let bestMetric = Number.POSITIVE_INFINITY;

      for (const entry of entryDetails) {
        const path =
          entry.nodeId === targetNodeId
            ? [entry.nodeId]
            : getReversePathFromTree(tree, entry.nodeId);
        if (path.length > 0) {
          const travelMinutes = estimatePathTravelMinutes(path, false, fatigue);
          if (travelMinutes < bestMetric) {
            bestMetric = travelMinutes;
            bestTravelMinutes = travelMinutes;
            bestEntryNodeId = entry.nodeId;
          }
        } else if (entry.node && bestTravelMinutes === null) {
          const dist = Math.hypot(
            entry.node.x - marker.node.x,
            entry.node.y - marker.node.y,
          );
          if (dist < bestMetric) {
            bestMetric = dist;
            bestEntryNodeId = entry.nodeId;
          }
        }
      }

      if (bestEntryNodeId !== null) {
        const existingMatches = matchedByEntryNodeId.get(bestEntryNodeId) ?? [];
        for (const objective of marker.objectives) {
          existingMatches.push({
            questId: objective.questId,
            title: objective.title,
            targetNodeId: objective.targetNodeId,
            targetLabel: objective.targetLabel,
            travelMinutesToTarget: bestTravelMinutes,
          });
        }
        matchedByEntryNodeId.set(bestEntryNodeId, existingMatches);
      }
    }
  }

  return {
    questNodes: Array.from(questNodeMap.values()),
    matchedByEntryNodeId,
  };
}
