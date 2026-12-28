import type { MapBuilding, MapPoint } from "@webgame/types";

export interface MapGeometrySnapshot {
  buildings: readonly MapBuilding[];
  water: readonly MapPoint[];
  buildingsLoaded: boolean;
  waterLoaded: boolean;
  isLoaded: boolean;
}

export interface MapGeometryLoaderOptions {
  buildingsUrl: string;
  waterUrl: string;
  fetcher?: typeof fetch;
}

export interface MapGeometryLoader {
  loadBuildings: () => Promise<readonly MapBuilding[]>;
  loadWater: () => Promise<readonly MapPoint[]>;
  preload: () => Promise<{
    buildings: readonly MapBuilding[];
    water: readonly MapPoint[];
  }>;
  triggerPreload: () => void;
  getCachedBuildings: () => readonly MapBuilding[] | null;
  getCachedWater: () => readonly MapPoint[] | null;
  getSnapshot: () => MapGeometrySnapshot;
  subscribe: (listener: () => void) => () => void;
  reset: () => void;
}

export const EMPTY_MAP_BUILDINGS: readonly MapBuilding[] = [];
export const EMPTY_MAP_WATER: readonly MapPoint[] = [];

async function fetchJsonAsset<T>(
  url: string,
  fetcher: typeof fetch,
  label: string,
): Promise<T> {
  const response = await fetcher(url);
  if (!response.ok) {
    throw new Error(
      `Failed to load map geometry asset (${label}): HTTP ${response.status}`,
    );
  }
  return (await response.json()) as T;
}

/**
 * 정적 지도 JSON 에셋(buildings, water)을 브라우저 fetch + response.json()으로
 * 1회만 비동기 로드하고 싱글톤 Promise + 메모리 캐시로 재사용하는 로더를 생성한다.
 * 로드 실패 시 캐시된 Promise를 즉시 초기화해 다음 호출에서 재시도할 수 있게 한다.
 */
export function createMapGeometryLoader(
  options: MapGeometryLoaderOptions,
): MapGeometryLoader {
  let buildingsCache: readonly MapBuilding[] | null = null;
  let waterCache: readonly MapPoint[] | null = null;
  let buildingsPromise: Promise<readonly MapBuilding[]> | null = null;
  let waterPromise: Promise<readonly MapPoint[]> | null = null;
  let snapshot: MapGeometrySnapshot = {
    buildings: EMPTY_MAP_BUILDINGS,
    water: EMPTY_MAP_WATER,
    buildingsLoaded: false,
    waterLoaded: false,
    isLoaded: false,
  };
  const listeners = new Set<() => void>();

  const resolveFetcher = (): typeof fetch => {
    const fn = options.fetcher ?? globalThis.fetch;
    if (typeof fn !== "function") {
      throw new Error("Global fetch is not available to load map geometry.");
    }
    return fn;
  };

  const emitChange = () => {
    snapshot = {
      buildings: buildingsCache ?? EMPTY_MAP_BUILDINGS,
      water: waterCache ?? EMPTY_MAP_WATER,
      buildingsLoaded: buildingsCache !== null,
      waterLoaded: waterCache !== null,
      isLoaded: buildingsCache !== null && waterCache !== null,
    };
    for (const listener of listeners) {
      listener();
    }
  };

  const loadBuildings = (): Promise<readonly MapBuilding[]> => {
    if (buildingsCache !== null) {
      return Promise.resolve(buildingsCache);
    }
    if (!buildingsPromise) {
      buildingsPromise = fetchJsonAsset<MapBuilding[]>(
        options.buildingsUrl,
        resolveFetcher(),
        "buildings",
      )
        .then((data) => {
          buildingsCache = Array.isArray(data) ? data : EMPTY_MAP_BUILDINGS;
          emitChange();
          return buildingsCache;
        })
        .catch((error: unknown) => {
          buildingsPromise = null;
          throw error;
        });
    }
    return buildingsPromise;
  };

  const loadWater = (): Promise<readonly MapPoint[]> => {
    if (waterCache !== null) {
      return Promise.resolve(waterCache);
    }
    if (!waterPromise) {
      waterPromise = fetchJsonAsset<MapPoint[]>(
        options.waterUrl,
        resolveFetcher(),
        "water",
      )
        .then((data) => {
          waterCache = Array.isArray(data) ? data : EMPTY_MAP_WATER;
          emitChange();
          return waterCache;
        })
        .catch((error: unknown) => {
          waterPromise = null;
          throw error;
        });
    }
    return waterPromise;
  };

  const preload = async () => {
    const [buildings, water] = await Promise.all([
      loadBuildings(),
      loadWater(),
    ]);
    return { buildings, water };
  };

  const triggerPreload = () => {
    void preload().catch(() => undefined);
  };

  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const reset = () => {
    buildingsCache = null;
    waterCache = null;
    buildingsPromise = null;
    waterPromise = null;
    emitChange();
  };

  return {
    loadBuildings,
    loadWater,
    preload,
    triggerPreload,
    getCachedBuildings: () => buildingsCache,
    getCachedWater: () => waterCache,
    getSnapshot: () => snapshot,
    subscribe,
    reset,
  };
}
