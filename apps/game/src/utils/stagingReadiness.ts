import {
  getCatalogItemById,
  isConsumableWeaponEffect,
  type JournalActiveObjective,
  type ShortestPathTree,
} from "@webgame/types";

import { FATIGUE_WARNING_RATIO } from "@/utils/fieldStatus";
import type { CharacterResponse } from "@/utils/hooks/useGetCharacter";
import {
  estimatePathTravelMinutes,
  getReversePathFromTree,
  getShortestPathTree,
} from "@/utils/pathfinding";
import type { StagingEntryDetail } from "@/utils/stagingEntryDetails";
import { STAT_LABELS } from "@/utils/uiCopy";

import { nodes as mapNodes } from "../../../../packages/types/src/assets/map_graph.json";

export type StagingReadinessWarningCode =
  | "UNARMED"
  | "INJURED"
  | "LOW_FATIGUE"
  | "NO_CONSUMABLES";

export interface StagingReadinessWarning {
  code: StagingReadinessWarningCode;
  label: string;
  detail: string;
  telemetry: string;
}

export interface StagingReadinessEvaluation {
  isReady: boolean;
  warnings: StagingReadinessWarning[];
  equippedCount: number;
  consumableCount: number;
}

function isInventorySlotConsumable(
  slot: CharacterResponse["inventory"][number],
): boolean {
  if (!slot.weaponMaster || slot.quantity <= 0) return false;
  if (isConsumableWeaponEffect(slot.weaponMaster.effect)) return true;
  if (slot.weaponMaster.effect?.itemKind === "CONSUMABLE") return true;
  const catalog = getCatalogItemById(slot.weaponMaster.id);
  return catalog?.effect.itemKind === "CONSUMABLE";
}

export function evaluateStagingReadiness(params: {
  character: Pick<
    CharacterResponse,
    "hp" | "maxHp" | "fatigue" | "maxFatigue" | "equipment" | "inventory"
  >;
  liveHp?: number;
  liveFatigue?: number;
}): StagingReadinessEvaluation {
  const { character } = params;
  const hp = params.liveHp ?? character.hp;
  const fatigue = params.liveFatigue ?? character.fatigue;
  const warnings: StagingReadinessWarning[] = [];

  const equippedCount = character.equipment.filter(
    (slot) => slot.weaponMaster !== null,
  ).length;
  if (equippedCount === 0) {
    warnings.push({
      code: "UNARMED",
      label: "비무장 상태",
      detail: "장착된 장비 없이 진입합니다.",
      telemetry: "장비 0/6",
    });
  }

  if (hp < character.maxHp) {
    warnings.push({
      code: "INJURED",
      label: "체력 미회복",
      detail: "부상 상태로 진입합니다.",
      telemetry: `${STAT_LABELS.hp} ${hp}/${character.maxHp}`,
    });
  }

  const isExhausted = fatigue <= 0;
  const isLowFatigue =
    isExhausted ||
    (character.maxFatigue > 0 &&
      fatigue / character.maxFatigue <= FATIGUE_WARNING_RATIO);
  if (isLowFatigue) {
    warnings.push({
      code: "LOW_FATIGUE",
      label: isExhausted ? "탈진 상태" : "피로도 부족",
      detail: isExhausted
        ? "이동 시간 증가 및 전투 재사용 지연이 적용됩니다."
        : "탐사 중 탈진 위험이 높습니다.",
      telemetry: `ENG ${fatigue}/${character.maxFatigue}`,
    });
  }

  const consumableCount = character.inventory.reduce(
    (total, slot) =>
      total + (isInventorySlotConsumable(slot) ? slot.quantity : 0),
    0,
  );
  if (consumableCount === 0) {
    warnings.push({
      code: "NO_CONSUMABLES",
      label: "소모품 미휴대",
      detail: "가방에 회복·식량 소모품이 없습니다.",
      telemetry: "소모품 0개",
    });
  }

  return {
    isReady: warnings.length === 0,
    warnings,
    equippedCount,
    consumableCount,
  };
}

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
