import type { MapPoint } from "@webgame/types";

import {
  type BuildingGeometryInput,
  type BuildingsGeometryBuffers,
  collectBuildingsTransferables,
  collectWaterTransferables,
  computeBuildingsGeometryBuffers,
  computeWaterGeometryBuffers,
  type WaterGeometryBuffers,
} from "./geometryBufferBuilders";

export type MapGeometryWorkerRequest =
  | {
      type: "buildBuildings";
      requestId: number;
      buildings: readonly BuildingGeometryInput[];
    }
  | {
      type: "buildWater";
      requestId: number;
      water: readonly MapPoint[];
    };

export type MapGeometryWorkerResponse =
  | {
      type: "buildingsResult";
      requestId: number;
      buffers: BuildingsGeometryBuffers;
    }
  | {
      type: "waterResult";
      requestId: number;
      buffers: WaterGeometryBuffers;
    }
  | {
      type: "error";
      requestId: number;
      message: string;
    };

interface WorkerGlobalScopeLike {
  onmessage: ((event: MessageEvent<MapGeometryWorkerRequest>) => void) | null;
  postMessage: (
    message: MapGeometryWorkerResponse,
    transfer?: Transferable[],
  ) => void;
}

const workerScope = self as unknown as WorkerGlobalScopeLike;

workerScope.onmessage = (event: MessageEvent<MapGeometryWorkerRequest>) => {
  const message = event.data;
  try {
    if (message.type === "buildBuildings") {
      const buffers = computeBuildingsGeometryBuffers(message.buildings);
      const transferables = collectBuildingsTransferables(buffers);
      workerScope.postMessage(
        {
          type: "buildingsResult",
          requestId: message.requestId,
          buffers,
        },
        transferables,
      );
      return;
    }

    if (message.type === "buildWater") {
      const buffers = computeWaterGeometryBuffers(message.water);
      const transferables = collectWaterTransferables(buffers);
      workerScope.postMessage(
        {
          type: "waterResult",
          requestId: message.requestId,
          buffers,
        },
        transferables,
      );
    }
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error ? error.message : "Unknown geometry worker error";
    workerScope.postMessage({
      type: "error",
      requestId: message.requestId,
      message: errorMessage,
    });
  }
};
