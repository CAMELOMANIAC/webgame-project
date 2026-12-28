import type { MapPoint } from "@webgame/types";

import {
  type BuildingGeometryInput,
  type BuildingsGeometryBuffers,
  computeBuildingsGeometryBuffers,
  computeWaterGeometryBuffers,
  type WaterGeometryBuffers,
} from "./geometryBufferBuilders";
import type {
  MapGeometryWorkerRequest,
  MapGeometryWorkerResponse,
} from "./mapGeometry.worker";

export interface GeometryWorkerLike {
  onmessage: ((event: { data: MapGeometryWorkerResponse }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  postMessage: (message: MapGeometryWorkerRequest) => void;
  terminate: () => void;
}

export interface MapGeometryBufferCacheOptions {
  createWorker?: () => GeometryWorkerLike | null;
  idleTerminateDelayMs?: number;
}

export interface MapGeometryBufferCache {
  getCachedBuildingsBuffers: (
    buildings: readonly BuildingGeometryInput[],
  ) => BuildingsGeometryBuffers | null;
  getCachedWaterBuffers: (
    water: readonly MapPoint[],
  ) => WaterGeometryBuffers | null;
  buildBuildingsBuffersAsync: (
    buildings: readonly BuildingGeometryInput[],
  ) => Promise<BuildingsGeometryBuffers>;
  buildWaterBuffersAsync: (
    water: readonly MapPoint[],
  ) => Promise<WaterGeometryBuffers>;
  reset: () => void;
}

interface PendingRequest {
  resolve: (value: BuildingsGeometryBuffers | WaterGeometryBuffers) => void;
  reject: (reason: Error) => void;
}

function createDefaultGeometryWorker(): GeometryWorkerLike | null {
  if (typeof Worker === "undefined") {
    return null;
  }
  try {
    return new Worker(new URL("./mapGeometry.worker.ts", import.meta.url), {
      type: "module",
    }) as unknown as GeometryWorkerLike;
  } catch {
    return null;
  }
}

const DEFAULT_IDLE_TERMINATE_DELAY_MS = 2000;

/**
 * 건물·수계 지오메트리 순수 TypedArray 버퍼를 Web Worker에서 비동기 계산하고
 * 결과를 싱글톤 메모리 캐시에 보관해 `/field` 재진입 시 0ms 재사용을 보장한다.
 * Worker를 지원하지 않는 환경(Node 테스트 등)에서는 동일한 순수 빌더로 폴백한다.
 */
export function createMapGeometryBufferCache(
  options: MapGeometryBufferCacheOptions = {},
): MapGeometryBufferCache {
  const createWorkerFn = options.createWorker ?? createDefaultGeometryWorker;
  const idleTerminateDelayMs =
    options.idleTerminateDelayMs ?? DEFAULT_IDLE_TERMINATE_DELAY_MS;

  let buildingsResolvedCache = new WeakMap<
    readonly BuildingGeometryInput[],
    BuildingsGeometryBuffers
  >();
  let buildingsInFlightCache = new WeakMap<
    readonly BuildingGeometryInput[],
    Promise<BuildingsGeometryBuffers>
  >();

  let waterResolvedCache = new WeakMap<
    readonly MapPoint[],
    WaterGeometryBuffers
  >();
  let waterInFlightCache = new WeakMap<
    readonly MapPoint[],
    Promise<WaterGeometryBuffers>
  >();

  let activeWorker: GeometryWorkerLike | null = null;
  let nextRequestId = 1;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const pendingRequests = new Map<number, PendingRequest>();

  const clearIdleTimer = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const terminateWorker = () => {
    clearIdleTimer();
    if (activeWorker) {
      activeWorker.onmessage = null;
      activeWorker.onerror = null;
      activeWorker.terminate();
      activeWorker = null;
    }
  };

  const scheduleIdleTermination = () => {
    clearIdleTimer();
    if (pendingRequests.size > 0 || !activeWorker) return;
    if (idleTerminateDelayMs <= 0) {
      terminateWorker();
      return;
    }
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (pendingRequests.size === 0) {
        terminateWorker();
      }
    }, idleTerminateDelayMs);
  };

  const failAllPending = (error: Error) => {
    for (const [, pending] of pendingRequests) {
      pending.reject(error);
    }
    pendingRequests.clear();
    terminateWorker();
  };

  const getOrCreateWorker = (): GeometryWorkerLike | null => {
    if (activeWorker) {
      clearIdleTimer();
      return activeWorker;
    }
    const worker = createWorkerFn();
    if (!worker) {
      return null;
    }
    worker.onmessage = (event) => {
      const msg = event.data;
      const pending = pendingRequests.get(msg.requestId);
      if (!pending) return;
      pendingRequests.delete(msg.requestId);

      if (msg.type === "error") {
        pending.reject(new Error(msg.message));
      } else {
        pending.resolve(msg.buffers);
      }

      if (pendingRequests.size === 0) {
        scheduleIdleTermination();
      }
    };
    worker.onerror = (event) => {
      failAllPending(new Error(event.message || "Map geometry worker failed"));
    };
    activeWorker = worker;
    return worker;
  };

  const dispatchToWorker = <
    T extends BuildingsGeometryBuffers | WaterGeometryBuffers,
  >(
    worker: GeometryWorkerLike,
    request: MapGeometryWorkerRequest,
  ): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      pendingRequests.set(request.requestId, {
        resolve: resolve as (
          value: BuildingsGeometryBuffers | WaterGeometryBuffers,
        ) => void,
        reject,
      });
      try {
        worker.postMessage(request);
      } catch (error: unknown) {
        pendingRequests.delete(request.requestId);
        reject(
          error instanceof Error
            ? error
            : new Error("Failed to post message to map geometry worker"),
        );
      }
    });
  };

  const getCachedBuildingsBuffers = (
    buildings: readonly BuildingGeometryInput[],
  ): BuildingsGeometryBuffers | null => {
    return buildingsResolvedCache.get(buildings) ?? null;
  };

  const getCachedWaterBuffers = (
    water: readonly MapPoint[],
  ): WaterGeometryBuffers | null => {
    return waterResolvedCache.get(water) ?? null;
  };

  const buildBuildingsBuffersAsync = (
    buildings: readonly BuildingGeometryInput[],
  ): Promise<BuildingsGeometryBuffers> => {
    const cached = buildingsResolvedCache.get(buildings);
    if (cached) {
      return Promise.resolve(cached);
    }
    const existing = buildingsInFlightCache.get(buildings);
    if (existing) {
      return existing;
    }

    const worker = getOrCreateWorker();
    const promise: Promise<BuildingsGeometryBuffers> = worker
      ? dispatchToWorker<BuildingsGeometryBuffers>(worker, {
          type: "buildBuildings",
          requestId: nextRequestId++,
          buildings: buildings.map((b) => ({
            id: b.id,
            coordinates: b.coordinates,
            extrudedHeight: b.extrudedHeight,
            isSpecial: b.isSpecial,
          })),
        }).catch(() => computeBuildingsGeometryBuffers(buildings))
      : Promise.resolve().then(() =>
          computeBuildingsGeometryBuffers(buildings),
        );

    const tracked = promise
      .then((buffers) => {
        buildingsResolvedCache.set(buildings, buffers);
        buildingsInFlightCache.delete(buildings);
        return buffers;
      })
      .catch((error: unknown) => {
        buildingsInFlightCache.delete(buildings);
        throw error;
      });

    buildingsInFlightCache.set(buildings, tracked);
    return tracked;
  };

  const buildWaterBuffersAsync = (
    water: readonly MapPoint[],
  ): Promise<WaterGeometryBuffers> => {
    const cached = waterResolvedCache.get(water);
    if (cached) {
      return Promise.resolve(cached);
    }
    const existing = waterInFlightCache.get(water);
    if (existing) {
      return existing;
    }

    const worker = getOrCreateWorker();
    const promise: Promise<WaterGeometryBuffers> = worker
      ? dispatchToWorker<WaterGeometryBuffers>(worker, {
          type: "buildWater",
          requestId: nextRequestId++,
          water,
        }).catch(() => computeWaterGeometryBuffers(water))
      : Promise.resolve().then(() => computeWaterGeometryBuffers(water));

    const tracked = promise
      .then((buffers) => {
        waterResolvedCache.set(water, buffers);
        waterInFlightCache.delete(water);
        return buffers;
      })
      .catch((error: unknown) => {
        waterInFlightCache.delete(water);
        throw error;
      });

    waterInFlightCache.set(water, tracked);
    return tracked;
  };

  const reset = () => {
    buildingsResolvedCache = new WeakMap();
    buildingsInFlightCache = new WeakMap();
    waterResolvedCache = new WeakMap();
    waterInFlightCache = new WeakMap();
    failAllPending(new Error("Map geometry buffer cache reset"));
  };

  return {
    getCachedBuildingsBuffers,
    getCachedWaterBuffers,
    buildBuildingsBuffersAsync,
    buildWaterBuffersAsync,
    reset,
  };
}

const defaultMapGeometryBufferCache = createMapGeometryBufferCache();

export const getCachedBuildingsGeometryBuffers =
  defaultMapGeometryBufferCache.getCachedBuildingsBuffers;
export const getCachedWaterGeometryBuffers =
  defaultMapGeometryBufferCache.getCachedWaterBuffers;
export const buildBuildingsGeometryBuffersAsync =
  defaultMapGeometryBufferCache.buildBuildingsBuffersAsync;
export const buildWaterGeometryBuffersAsync =
  defaultMapGeometryBufferCache.buildWaterBuffersAsync;
export const resetMapGeometryBufferCache = defaultMapGeometryBufferCache.reset;
