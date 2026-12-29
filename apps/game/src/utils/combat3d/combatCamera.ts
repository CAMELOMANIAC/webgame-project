import type { PerspectiveCamera } from "three";

import {
  CAMERA_FOV_DEG,
  type CameraState3D,
  degToRad,
  shortestAngleDelta,
  yawToForwardXZ,
} from "@/utils/map3d/cameraController";

import type { CombatAnchor3D, CombatCameraOffsets } from "./types";

/**
 * 전투 좌표(적 키 24)를 지도 건물에 맞는 사람 크기(2.4)로 줄이는 배율.
 * 전투 씬은 앵커를 중심으로 이 배율만큼 줄어든다.
 */
export const COMBAT_WORLD_SCALE = 0.1;
/** 눈높이 전투 구도의 세로 시야각 */
export const COMBAT_FOV_DEG = 60;
/** 눈높이 시점이 수평보다 아래를 보는 각도 */
export const COMBAT_LOOK_DOWN_RAD = (13 * Math.PI) / 180;
const COMBAT_EYE_HEIGHT = 2.4;
const COMBAT_CAMERA_BACK = 10;
/** 카메라를 왼쪽으로 비켜 적이 생존자 오른쪽 위에 보이게 한다. */
const COMBAT_CAMERA_SIDE = -0.45;

/** 하단 전투 패널 높이(px). 화면 높이와 관계없이 일정하다. */
const COMBAT_HUD_HEIGHT_PX = 232;
/** 화면 높이 중 앞줄 적의 이름 카드 아래쪽부터 생존자 키만큼을 뺀 나머지 비율 */
const COMBAT_FREE_HEIGHT_RATIO = 0.271;

const COMBAT_NEAR = 0.2;
const MAP_NEAR = 1;

export const COMBAT_FOG_COLOR = 0x202025;
export const COMBAT_FOG_DENSITY = 0.016;
/** 이 높이보다 위에서는 거리 안개를 옅게 해 전환 중 화면이 뿌옇게 덮이지 않게 한다. */
const COMBAT_FOG_CLEAR_HEIGHT = 12;

const COMBAT_ENTER_MS = 800;
const COMBAT_LEAVE_MS = 600;

const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

/** 확대·흔들림을 뺀 눈높이 카메라의 월드 XZ 좌표. 가림 판정이 매 프레임 바뀌지 않게 한다. */
export function computeBaseCombatCameraXZ(anchor: CombatAnchor3D): {
  x: number;
  z: number;
} {
  const { fwdX, fwdZ } = yawToForwardXZ(anchor.yawRad);
  return {
    x: anchor.originX - fwdX * COMBAT_CAMERA_BACK - fwdZ * COMBAT_CAMERA_SIDE,
    z: anchor.originZ - fwdZ * COMBAT_CAMERA_BACK + fwdX * COMBAT_CAMERA_SIDE,
  };
}

/**
 * 화면이 낮으면 하단 패널이 차지하는 비율이 커져 생존자가 적의 이름 카드를 가린다.
 * 모자라는 만큼 시선을 더 내려 적을 위로 올린다.
 */
export function computeCombatLookDown(viewportHeight: number): number {
  const shortagePx = Math.max(
    0,
    COMBAT_HUD_HEIGHT_PX - viewportHeight * COMBAT_FREE_HEIGHT_RATIO,
  );
  const pxPerTan =
    Math.max(1, viewportHeight) / (2 * Math.tan(degToRad(COMBAT_FOV_DEG) / 2));
  return COMBAT_LOOK_DOWN_RAD + Math.atan(shortagePx / pxPerTan);
}

interface CameraPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  lookDown: number;
  fovDeg: number;
}

function computeStreetPose(
  anchor: CombatAnchor3D,
  offsets: CombatCameraOffsets,
  viewportHeight: number,
): CameraPose {
  const base = computeBaseCombatCameraXZ(anchor);
  const { fwdX, fwdZ } = yawToForwardXZ(anchor.yawRad);
  const shakeRight = offsets.shakeX * COMBAT_WORLD_SCALE;
  return {
    x: base.x + offsets.offsetX * COMBAT_WORLD_SCALE - fwdZ * shakeRight,
    y: COMBAT_EYE_HEIGHT + offsets.shakeY * COMBAT_WORLD_SCALE,
    z: base.z + offsets.offsetZ * COMBAT_WORLD_SCALE + fwdX * shakeRight,
    yaw: anchor.yawRad,
    lookDown: computeCombatLookDown(viewportHeight),
    fovDeg: COMBAT_FOV_DEG,
  };
}

function computeMapPose(state: CameraState3D): CameraPose {
  const { fwdX, fwdZ } = yawToForwardXZ(state.yaw);
  const horizDist = state.distance * Math.sin(state.pitch);
  return {
    x: state.targetX - fwdX * horizDist,
    y: state.distance * Math.cos(state.pitch),
    z: state.targetZ - fwdZ * horizDist,
    yaw: state.yaw,
    lookDown: Math.PI / 2 - state.pitch,
    fovDeg: CAMERA_FOV_DEG,
  };
}

// 수평으로 먼저 다가간 뒤 내려앉아 길가 건물을 뚫고 지나가지 않는다.
function blendPose(from: CameraPose, to: CameraPose, t: number): CameraPose {
  const approach = 1 - (1 - t) ** 3;
  return {
    x: lerp(from.x, to.x, approach),
    y: lerp(from.y, to.y, t),
    z: lerp(from.z, to.z, approach),
    yaw: from.yaw + shortestAngleDelta(from.yaw, to.yaw) * t,
    lookDown: lerp(from.lookDown, to.lookDown, t),
    fovDeg: lerp(from.fovDeg, to.fovDeg, t),
  };
}

/** 눈높이 전투 시점을 적용한다. transition이 있으면 지도 시점에서 amount(0~1)만큼 옮겨 간다. */
export function applyCombatCamera(
  camera: PerspectiveCamera,
  anchor: CombatAnchor3D,
  offsets: CombatCameraOffsets,
  viewportHeight: number,
  transition?: { mapState: CameraState3D; amount: number },
): void {
  const street = computeStreetPose(anchor, offsets, viewportHeight);
  const pose =
    transition && transition.amount < 1
      ? blendPose(
          computeMapPose(transition.mapState),
          street,
          transition.amount,
        )
      : street;

  camera.position.set(pose.x, pose.y, pose.z);
  camera.up.set(0, 1, 0);
  camera.rotation.set(-pose.lookDown, -pose.yaw, 0, "YXZ");

  const halfFovTan =
    Math.tan(degToRad(pose.fovDeg) / 2) / Math.max(1, offsets.zoomMultiplier);
  camera.fov = (Math.atan(halfFovTan) * 360) / Math.PI;
  camera.near = COMBAT_NEAR;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

/** 전투 카메라가 바꾼 시야각과 근평면을 지도 카메라 값으로 되돌린다. */
export function restoreMapCameraProjection(camera: PerspectiveCamera): void {
  if (camera.fov === CAMERA_FOV_DEG && camera.near === MAP_NEAR) return;
  camera.fov = CAMERA_FOV_DEG;
  camera.near = MAP_NEAR;
  camera.updateProjectionMatrix();
}

export function computeCombatFogDensity(
  mapDensity: number,
  cameraHeight: number,
  amount: number,
): number {
  const street =
    COMBAT_FOG_DENSITY *
    Math.min(1, COMBAT_FOG_CLEAR_HEIGHT / Math.max(1, cameraHeight));
  return lerp(mapDensity, street, amount);
}

export interface CombatViewTransition {
  /** 전투 시점으로 들어가거나 지도로 돌아간다. 목표가 바뀌면 true를 반환한다. */
  setCombat: (inCombat: boolean, nowMs: number, instant: boolean) => boolean;
  /** 0(지도) ~ 1(눈높이) */
  update: (nowMs: number) => number;
  isActive: () => boolean;
}

export function createCombatViewTransition(): CombatViewTransition {
  let from = 0;
  let to = 0;
  let amount = 0;
  let startedAt = 0;
  let durationMs = 0;

  return {
    setCombat(inCombat, nowMs, instant) {
      const next = inCombat ? 1 : 0;
      if (next === to) return false;
      from = amount;
      to = next;
      startedAt = nowMs;
      durationMs = instant ? 0 : inCombat ? COMBAT_ENTER_MS : COMBAT_LEAVE_MS;
      if (instant) amount = next;
      return true;
    },
    update(nowMs) {
      if (amount === to) return amount;
      const t =
        durationMs > 0
          ? Math.max(0, Math.min(1, (nowMs - startedAt) / durationMs))
          : 1;
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      amount = t >= 1 ? to : lerp(from, to, eased);
      return amount;
    },
    isActive: () => amount !== to,
  };
}
