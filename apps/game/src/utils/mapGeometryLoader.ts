import type { MapBuilding } from "@webgame/types";
import { useEffect, useSyncExternalStore } from "react";
// eslint-disable-next-line import/no-unresolved
import { buildingsUrl, waterUrl } from "virtual:map-graph-assets";

import {
  createMapGeometryLoader,
  type MapGeometrySnapshot,
} from "./mapGeometryStore";

const defaultMapGeometryLoader = createMapGeometryLoader({
  buildingsUrl,
  waterUrl,
});

export const loadMapBuildings = defaultMapGeometryLoader.loadBuildings;
export const loadMapWater = defaultMapGeometryLoader.loadWater;
export const preloadMapGeometry = defaultMapGeometryLoader.preload;
export const triggerMapGeometryPreload =
  defaultMapGeometryLoader.triggerPreload;
export const getCachedMapBuildings =
  defaultMapGeometryLoader.getCachedBuildings;
export const getCachedMapWater = defaultMapGeometryLoader.getCachedWater;
export const getMapGeometrySnapshot = defaultMapGeometryLoader.getSnapshot;
export const subscribeMapGeometry = defaultMapGeometryLoader.subscribe;
export const resetMapGeometryCache = defaultMapGeometryLoader.reset;

export function useMapGeometry(): MapGeometrySnapshot {
  const snapshot = useSyncExternalStore(
    subscribeMapGeometry,
    getMapGeometrySnapshot,
    getMapGeometrySnapshot,
  );

  useEffect(() => {
    if (!snapshot.isLoaded) {
      triggerMapGeometryPreload();
    }
  }, [snapshot.isLoaded]);

  return snapshot;
}

export function useMapBuildings(): readonly MapBuilding[] {
  const snapshot = useSyncExternalStore(
    subscribeMapGeometry,
    getMapGeometrySnapshot,
    getMapGeometrySnapshot,
  );

  useEffect(() => {
    if (!snapshot.buildingsLoaded) {
      void loadMapBuildings().catch(() => undefined);
    }
  }, [snapshot.buildingsLoaded]);

  return snapshot.buildings;
}
