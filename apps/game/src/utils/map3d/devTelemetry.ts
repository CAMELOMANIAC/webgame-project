import type RBush from "rbush";

import type { Building3D } from "@/utils/map3d/geometryBuilders";
import { type RTreeBBoxItem, searchRTreeIndex } from "@/utils/rtreeCulling";

export interface DevVisibleBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DevStageTelemetry {
  targetX: number;
  targetZ: number;
  scale: number;
}

export interface DevBenchmarkStats {
  rTreeSearchTimes: number[];
  frameDeltas: number[];
  lastFrameTime: number;
}

export const EMPTY_VISIBLE_BOUNDS: DevVisibleBounds = {
  minX: 0,
  minY: 0,
  maxX: 0,
  maxY: 0,
};

export const EMPTY_VISIBLE_NODE_DATA: {
  indices: Set<number>;
  searchTimeMs: number;
} = {
  indices: new Set<number>(),
  searchTimeMs: 0,
};

export const EMPTY_VISIBLE_BUILDING_DATA: {
  buildings: Building3D[];
  searchTimeMs: number;
} = {
  buildings: [],
  searchTimeMs: 0,
};

export function computeDevVisibleBounds(
  showDevPanel: boolean,
  dimensions: { width: number; height: number },
  stageTelemetry: DevStageTelemetry,
): DevVisibleBounds {
  if (!showDevPanel) return EMPTY_VISIBLE_BOUNDS;
  const { width, height } = dimensions;
  const { targetX, targetZ, scale } = stageTelemetry;
  const safeScale = Math.max(0.2, scale);
  const halfW = width / (2 * safeScale) + 120;
  const halfH = height / (2 * safeScale) + 120;
  return {
    minX: targetX - halfW,
    minY: targetZ - halfH,
    maxX: targetX + halfW,
    maxY: targetZ + halfH,
  };
}

export function queryDevVisibleNodes<T extends { id: number }>(
  showDevPanel: boolean,
  nodesRTree: RBush<RTreeBBoxItem<T>>,
  visibleBounds: DevVisibleBounds,
  searchFn: typeof searchRTreeIndex = searchRTreeIndex,
): {
  indices: Set<number>;
  searchTimeMs: number;
} {
  if (!showDevPanel) return EMPTY_VISIBLE_NODE_DATA;
  const res = searchFn<T>(nodesRTree, visibleBounds);
  return {
    indices: new Set<number>(res.results.map((item) => item.id)),
    searchTimeMs: res.searchTimeMs,
  };
}

export function queryDevVisibleBuildings(
  showDevPanel: boolean,
  buildingsRTree: RBush<RTreeBBoxItem<Building3D>>,
  visibleBounds: DevVisibleBounds,
  searchFn: typeof searchRTreeIndex = searchRTreeIndex,
): {
  buildings: Building3D[];
  searchTimeMs: number;
} {
  if (!showDevPanel) return EMPTY_VISIBLE_BUILDING_DATA;
  const res = searchFn<Building3D>(buildingsRTree, visibleBounds);
  return {
    buildings: res.results,
    searchTimeMs: res.searchTimeMs,
  };
}

export function recordPanFrameDelta(
  showDevPanel: boolean,
  stats: DevBenchmarkStats,
  now: number,
): void {
  if (!showDevPanel) return;
  if (stats.lastFrameTime > 0) {
    stats.frameDeltas.push(now - stats.lastFrameTime);
  }
  stats.lastFrameTime = now;
}

export function flushPanBenchmarkLog(
  showDevPanel: boolean,
  stats: DevBenchmarkStats,
  totalBuildTimeMs: number,
  logFn: (message: string) => void = console.log,
): void {
  if (!showDevPanel) return;
  const { rTreeSearchTimes, frameDeltas } = stats;
  if (frameDeltas.length > 0) {
    const validDeltas = frameDeltas.filter((d) => d > 0);
    if (validDeltas.length > 0) {
      const avgDelta =
        validDeltas.reduce((a, b) => a + b, 0) / validDeltas.length;
      const maxDelta = Math.max(...validDeltas);
      const avgFps = 1000 / avgDelta;
      const minFps = 1000 / maxDelta;
      const avgSearchMs =
        rTreeSearchTimes.length > 0
          ? rTreeSearchTimes.reduce((a, b) => a + b, 0) /
            rTreeSearchTimes.length
          : 0;

      logFn(
        `[Three.js 3D + R-Tree Benchmark] Build: ${totalBuildTimeMs.toFixed(3)}ms | Cull: ${avgSearchMs.toFixed(3)}ms | Avg: ${avgFps.toFixed(1)} FPS | Min: ${minFps.toFixed(1)} FPS`,
      );
    }
    stats.rTreeSearchTimes = [];
    stats.frameDeltas = [];
    stats.lastFrameTime = 0;
  }
}
