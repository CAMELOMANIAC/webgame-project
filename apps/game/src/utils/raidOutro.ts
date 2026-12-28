import { getDefaultStore } from "jotai";

import {
  currentNodeIdAtom,
  playerCoordsAtom,
  raidOutroAtom,
} from "@/atoms/raidAtom";
import type { CameraSnapshot3D } from "@/utils/map3d/cameraController";

import {
  OUTRO_HOLD_SECONDS,
  OUTRO_HUD_FADE_SECONDS,
  OUTRO_ZOOM_SECONDS,
} from "./raidOutroConstants";

export { OUTRO_HOLD_SECONDS, OUTRO_HUD_FADE_SECONDS, OUTRO_ZOOM_SECONDS };

let fadeTimer: ReturnType<typeof setTimeout> | null = null;
let liveCameraReader: (() => CameraSnapshot3D | null) | null = null;
let liveNodeCoordsReader:
  | ((nodeId: number) => { x: number; y: number } | null)
  | null = null;

/** 현재 마운트된 필드 지도의 라이브 카메라 상태를 읽는 함수를 등록한다. */
export function registerLiveMapCameraReader(
  reader: () => CameraSnapshot3D | null,
): () => void {
  liveCameraReader = reader;
  return () => {
    if (liveCameraReader === reader) {
      liveCameraReader = null;
    }
  };
}

/** 현재 마운트된 필드 지도의 노드 좌표 조회 함수를 등록한다. */
export function registerLiveMapNodeCoordsReader(
  reader: (nodeId: number) => { x: number; y: number } | null,
): () => void {
  liveNodeCoordsReader = reader;
  return () => {
    if (liveNodeCoordsReader === reader) {
      liveNodeCoordsReader = null;
    }
  };
}

/** 탐사 종료(탈출/사망) 직전 플레이어 위치를 기록해 종료 연출을 시작한다 */
export function beginRaidOutro() {
  const store = getDefaultStore();
  const coords = store.get(playerCoordsAtom);
  const focus =
    coords ?? liveNodeCoordsReader?.(store.get(currentNodeIdAtom)) ?? null;
  if (!focus) return;

  const startCamera = liveCameraReader?.() ?? undefined;

  if (fadeTimer) {
    clearTimeout(fadeTimer);
    fadeTimer = null;
  }

  store.set(raidOutroAtom, { focus, phase: "fadeHud", startCamera });
  fadeTimer = setTimeout(() => {
    fadeTimer = null;
    const current = store.get(raidOutroAtom);
    if (current && current.phase === "fadeHud") {
      store.set(raidOutroAtom, { ...current, phase: "hold" });
    }
  }, OUTRO_HUD_FADE_SECONDS * 1000);
}
