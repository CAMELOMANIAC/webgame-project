import { applyExhaustedTravelMinutes, FATIGUE_RULES } from "./fatigue";

export interface RoadNodePoint {
  readonly x: number;
  readonly y: number;
}

export interface RoadTravelRules {
  readonly stepUnitMinutes: number;
  readonly maxEdgeMinutes: number;
  readonly distancePerStepUnit: number;
  readonly buildingMoveMinutes: number;
}

export const TRAVEL_RULES = {
  stepUnitMinutes: 10,
  maxEdgeMinutes: 30,
  distancePerStepUnit: 40,
  buildingMoveMinutes: 10,
} as const satisfies RoadTravelRules;

export interface PathFatigueCostOptions {
  readonly hasTargetBuilding?: boolean;
  readonly rules?: RoadTravelRules;
}

export interface PathTravelMinutesOptions {
  readonly hasTargetBuilding?: boolean;
  readonly fatigue?: number;
  readonly rules?: RoadTravelRules;
}

export function calculateBaseRoadTravelMinutes(
  nodes: readonly RoadNodePoint[],
  from: number,
  to: number,
  rules: RoadTravelRules = TRAVEL_RULES,
): number {
  const {
    stepUnitMinutes,
    maxEdgeMinutes,
    distancePerStepUnit,
    buildingMoveMinutes,
  } = rules;
  if (from === to) return buildingMoveMinutes;
  const fromNode = nodes[from];
  const toNode = nodes[to];
  if (!fromNode || !toNode) return stepUnitMinutes;
  const length = Math.hypot(fromNode.x - toNode.x, fromNode.y - toNode.y);
  const rawMinutes = Math.round(length / distancePerStepUnit) * stepUnitMinutes;
  return Math.min(maxEdgeMinutes, Math.max(stepUnitMinutes, rawMinutes));
}

export function calculateRoadTravelMinutes(
  nodes: readonly RoadNodePoint[],
  from: number,
  to: number,
  fatigue?: number,
  rules: RoadTravelRules = TRAVEL_RULES,
): number {
  return applyExhaustedTravelMinutes(
    calculateBaseRoadTravelMinutes(nodes, from, to, rules),
    fatigue,
  );
}

export function calculateRoadFatigueCost(
  nodes: readonly RoadNodePoint[],
  from: number,
  to: number,
  rules: RoadTravelRules = TRAVEL_RULES,
): number {
  if (from === to) return FATIGUE_RULES.buildingMoveFatigueCost;
  const baseMinutes = calculateBaseRoadTravelMinutes(nodes, from, to, rules);
  const steps = Math.max(1, Math.round(baseMinutes / rules.stepUnitMinutes));
  return steps * FATIGUE_RULES.fatiguePerStepUnit;
}

export function calculatePathFatigueCost(
  nodes: readonly RoadNodePoint[],
  path: readonly number[],
  options?: PathFatigueCostOptions,
): number {
  if (path.length === 0) return 0;
  if (path.length === 1) {
    return options?.hasTargetBuilding
      ? FATIGUE_RULES.buildingMoveFatigueCost
      : 0;
  }
  const rules = options?.rules ?? TRAVEL_RULES;
  let total = 0;
  for (let index = 1; index < path.length; index++) {
    total += calculateRoadFatigueCost(
      nodes,
      path[index - 1]!,
      path[index]!,
      rules,
    );
  }
  return total;
}

export function calculatePathTravelMinutes(
  nodes: readonly RoadNodePoint[],
  path: readonly number[],
  options?: PathTravelMinutesOptions,
): number {
  const rules = options?.rules ?? TRAVEL_RULES;
  if (path.length === 0) return 0;
  if (path.length === 1) {
    return options?.hasTargetBuilding
      ? applyExhaustedTravelMinutes(rules.buildingMoveMinutes, options.fatigue)
      : 0;
  }
  let total = 0;
  for (let index = 1; index < path.length; index++) {
    total += calculateRoadTravelMinutes(
      nodes,
      path[index - 1]!,
      path[index]!,
      options?.fatigue,
      rules,
    );
  }
  return total;
}
