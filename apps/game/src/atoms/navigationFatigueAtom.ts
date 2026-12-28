import { atom } from "jotai";

import { battleLogAtom } from "@/atoms/globalAtom";
import {
  isNavigatingAtom,
  navigationProgressAtom,
  shortestPathAtom,
  targetBuildingIdAtom,
} from "@/atoms/raidAtom";
import { estimateSpentFatigueAtProgress } from "@/utils/pathfinding";

// 이동 진행률을 이산 피로도 소모량(optimisticSpentFatigue)으로 양자화하는 파생 atom
// pathfinding(map_graph.json)을 참조하므로 필드 전용 모듈로 분리해 엔트리 청크 유입을 방지한다.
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
