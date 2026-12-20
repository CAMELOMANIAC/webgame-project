import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from "three";

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface CameraState3D {
  /** 지면(XZ) 상의 타겟 월드 X (= map 2D x) */
  targetX: number;
  /** 지면(XZ) 상의 타겟 월드 Z (= map 2D y) */
  targetZ: number;
  /** 2D 배율 환산 거리 (Three.js 월드 단위) */
  distance: number;
  /** 탑다운(0) ~ 수평(PI/2) 사이 기울기 라디안 */
  pitch: number;
  /** 북쪽(-Z)이 0인 시계 방향 회전 라디안 (= angleDeg * PI / 180) */
  yaw: number;
}

export interface CameraSnapshot3D {
  /** 지면(XZ) 상의 타겟 월드 X (= map 2D x) */
  targetX: number;
  /** 지면(XZ) 상의 타겟 월드 Z (= map 2D y) */
  targetZ: number;
  /** 뷰포트 높이에 독립적인 2D 환산 배율 */
  scale: number;
  /** 탑다운(0) ~ 수평(PI/2) 사이 기울기 라디안 */
  pitch: number;
  /** 북쪽(-Z)이 0인 시계 방향 회전 라디안 */
  yaw: number;
}

export const CAMERA_FOV_DEG = 42;
const HALF_FOV_TAN = Math.tan((CAMERA_FOV_DEG * Math.PI) / 360);

export const DEFAULT_NAV_SCALE = 3.0;
export const MIN_ZOOM_SCALE = 0.2;
export const MAX_ZOOM_SCALE = 10.0;
export const FOG_VISIBLE_MIN_SCALE = 1.0;

export const DEFAULT_NAV_PITCH_RAD = (52 * Math.PI) / 180;
export const MIN_PITCH_RAD = 0;
export const MAX_PITCH_RAD = (68 * Math.PI) / 180;

export const AUTO_RETURN_DELAY_MS = 3500;

/** 크게 줌아웃할수록 자동으로 탑다운(0°)으로 세워지는 기준 스케일 범위 */
const AUTO_TOPDOWN_FULL_SCALE = 1.4;
const AUTO_TOPDOWN_FLAT_SCALE = 0.65;

/** 52° 내비게이션 구도에서 플레이어 앞쪽을 조금 더 보여주기 위한 전방 선행 비율 */
export const HEADING_LEAD_RATIO = 0.12;

/** 이동 중 Heading-up 회전 감쇠 계수 (위치 추적 5.5보다 부드럽게 분리) */
export const NAV_YAW_DAMPING = 2.2;
/** 이동 중 카메라 최대 회전 속도 (rad/s, 초당 최대 85°) */
export const MAX_NAV_YAW_SPEED_RAD_PER_SEC = (85 * Math.PI) / 180;
/** 코너를 미리 선회하고 미세 세그먼트 노이즈를 거르기 위한 경로 선행 샘플링 거리 */
export const NAV_LOOKAHEAD_DISTANCE = 32;
/** 목적지 직전에서 급회전을 막기 위한 최소 유효 방향 거리 */
export const NAV_MIN_HEADING_DIST = 4;

export function distanceForScale(scale: number, viewportHeight: number): number {
  const safeScale = Math.max(MIN_ZOOM_SCALE, Math.min(MAX_ZOOM_SCALE, scale));
  const safeHeight = Math.max(1, viewportHeight);
  return safeHeight / (2 * safeScale * HALF_FOV_TAN);
}

export function scaleForDistance(distance: number, viewportHeight: number): number {
  const safeDist = Math.max(1e-3, distance);
  const safeHeight = Math.max(1, viewportHeight);
  return Math.max(
    MIN_ZOOM_SCALE,
    Math.min(MAX_ZOOM_SCALE, safeHeight / (2 * safeDist * HALF_FOV_TAN)),
  );
}

export function clampPitch(pitch: number): number {
  return Math.max(MIN_PITCH_RAD, Math.min(MAX_PITCH_RAD, pitch));
}

export function clampScale(scale: number): number {
  return Math.max(MIN_ZOOM_SCALE, Math.min(MAX_ZOOM_SCALE, scale));
}

export function cameraStateToSnapshot(
  state: CameraState3D,
  viewportHeight: number,
): CameraSnapshot3D {
  return {
    targetX: state.targetX,
    targetZ: state.targetZ,
    scale: scaleForDistance(state.distance, viewportHeight),
    pitch: state.pitch,
    yaw: state.yaw,
  };
}

export function cameraSnapshotToState(
  snapshot: CameraSnapshot3D,
  viewportHeight: number,
): CameraState3D {
  return {
    targetX: snapshot.targetX,
    targetZ: snapshot.targetZ,
    distance: distanceForScale(snapshot.scale, viewportHeight),
    pitch: clampPitch(snapshot.pitch),
    yaw: snapshot.yaw,
  };
}

/**
 * 현재 배율에서 허용되는 최대 기울기(pitch)를 반환한다.
 * scale <= 0.65이면 0(탑다운), scale >= 1.4이면 MAX_PITCH_RAD, 사이는 smoothstep 보간.
 */
export function computeZoomPitchCap(scale: number): number {
  if (scale >= AUTO_TOPDOWN_FULL_SCALE) return MAX_PITCH_RAD;
  if (scale <= AUTO_TOPDOWN_FLAT_SCALE) return 0;
  const t =
    (scale - AUTO_TOPDOWN_FLAT_SCALE) /
    (AUTO_TOPDOWN_FULL_SCALE - AUTO_TOPDOWN_FLAT_SCALE);
  const smooth = t * t * (3 - 2 * t);
  return smooth * MAX_PITCH_RAD;
}

/** 각도 차이를 [-PI, PI] 범위로 정규화한다 (360° 역회전 방지). */
export function shortestAngleDelta(fromRad: number, toRad: number): number {
  let diff = (toRad - fromRad) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** 진행 방향(yawRad) 기준 수평 전방 단위 벡터 (북쪽 -Z가 0°). */
export function yawToForwardXZ(yawRad: number): { fwdX: number; fwdZ: number } {
  return {
    fwdX: Math.sin(yawRad),
    fwdZ: -Math.cos(yawRad),
  };
}

/**
 * CameraState3D를 Three.js PerspectiveCamera에 반영한다.
 * camera.up을 진행 방향 벡터로 두면 pitch === 0 탑다운에서도 짐벌 락이 발생하지 않는다.
 */
export function applyCameraStateToPerspectiveCamera(
  camera: PerspectiveCamera,
  state: CameraState3D,
): void {
  const { fwdX, fwdZ } = yawToForwardXZ(state.yaw);
  const horizDist = state.distance * Math.sin(state.pitch);
  const vertDist = state.distance * Math.cos(state.pitch);

  camera.position.set(
    state.targetX - fwdX * horizDist,
    vertDist,
    state.targetZ - fwdZ * horizDist,
  );
  camera.up.set(fwdX, 0, fwdZ);
  camera.lookAt(state.targetX, 0, state.targetZ);
  camera.updateMatrixWorld();
}

const groundPlane = new Plane(new Vector3(0, 1, 0), 0);
const raycaster = new Raycaster();
const ndcPointer = new Vector2();
const hitPoint = new Vector3();

/** 화면 좌표를 Y = 0 지면 월드 좌표로 투영한다. */
export function screenToGroundPoint(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  camera: PerspectiveCamera,
): { x: number; z: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(ndcPointer, camera);
  const intersected = raycaster.ray.intersectPlane(groundPlane, hitPoint);
  if (!intersected) return null;

  // 수평선에 너무 가까운 레이에서 지나치게 먼 좌표로 튀는 것을 방지
  const maxDist = 4000;
  const dx = intersected.x - camera.position.x;
  const dz = intersected.z - camera.position.z;
  const dist = Math.hypot(dx, dz);
  if (!Number.isFinite(dist) || dist > maxDist) {
    if (!Number.isFinite(dist) || dist === 0) return null;
    const ratio = maxDist / dist;
    return {
      x: camera.position.x + dx * ratio,
      z: camera.position.z + dz * ratio,
    };
  }
  return { x: intersected.x, z: intersected.z };
}

/** 화면 좌표에서 Y = 0 지면으로 쏘는 Three.js 레이를 계산한다. */
export function buildScreenRay(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  camera: PerspectiveCamera,
): Raycaster | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndcPointer, camera);
  return raycaster;
}

export function clampTarget(
  x: number,
  z: number,
  bounds: MapBounds,
): { targetX: number; targetZ: number } {
  if (!Number.isFinite(bounds.minX)) {
    return { targetX: x, targetZ: z };
  }
  return {
    targetX: Math.max(bounds.minX, Math.min(bounds.maxX, x)),
    targetZ: Math.max(bounds.minY, Math.min(bounds.maxY, z)),
  };
}

/**
 * 탑다운(pitch = 0, yaw = 0) 교전 전환 시 플레이어가 battleCenter 화면 좌표에
 * 정확히 위치하도록 카메라 타겟 XZ를 계산한다.
 */
export function projectGroundOffsetForBattleCenter(
  playerX: number,
  playerZ: number,
  focusX: number,
  focusY: number,
  viewportW: number,
  viewportH: number,
  scale: number,
): { targetX: number; targetZ: number } {
  const safeScale = Math.max(MIN_ZOOM_SCALE, scale);
  return {
    targetX: playerX - (focusX - viewportW / 2) / safeScale,
    targetZ: playerZ - (focusY - viewportH / 2) / safeScale,
  };
}

/**
 * 이동 중 Heading-up 내비게이션 구도에서 전방 시야를 확보하기 위한 타겟 오프셋.
 */
export function computeNavigationTargetXZ(
  playerX: number,
  playerZ: number,
  yawRad: number,
  pitchRad: number,
  distance: number,
): { targetX: number; targetZ: number } {
  const lead = distance * HEADING_LEAD_RATIO * Math.sin(pitchRad);
  const { fwdX, fwdZ } = yawToForwardXZ(yawRad);
  return {
    targetX: playerX + fwdX * lead,
    targetZ: playerZ + fwdZ * lead,
  };
}

/**
 * 원근 카메라의 3D 지평선 안개 밀도를 배율과 기울기에 따라 동적 조절한다.
 * 근접 3D 틸트 뷰에서는 부드러운 지평선 페이드를, 줌아웃/탑다운에서는 안개를 약화시킨다.
 */
export function computeFogDensity(distance: number, pitchRad: number): number {
  const tiltFactor = Math.sin(pitchRad);
  if (tiltFactor < 0.08) return 0;
  return (tiltFactor * 0.42) / Math.max(120, distance);
}

/**
 * 지수 감쇠와 최대 각속도(초당 85°) 제한을 결합해 코너에서 카메라가
 * 훅 꺾이지 않고 부드럽게 선회하도록 다음 yaw를 계산한다.
 */
export function stepYawSmoothly(
  currentYaw: number,
  targetYaw: number,
  dt: number,
): number {
  if (dt <= 0) return currentYaw;
  const diff = shortestAngleDelta(currentYaw, targetYaw);
  const dampedStep = diff * (1 - Math.exp(-NAV_YAW_DAMPING * dt));
  const maxStep = MAX_NAV_YAW_SPEED_RAD_PER_SEC * dt;
  const clampedStep = Math.max(-maxStep, Math.min(maxStep, dampedStep));
  return currentYaw + clampedStep;
}

/**
 * 현재 위치에서 경로를 따라 lookAheadDist만큼 앞선 지점의 진행 방향(yawRad)을 반환한다.
 * 미세한 교차로 분할점/건물 진출입 꺾임 노이즈를 완화하고 코너를 미리 선회하게 만든다.
 */
export function samplePathLookAheadYaw(
  coords: readonly { x: number; y: number }[],
  currentPos: { x: number; y: number },
  nextStepIdx: number,
  fallbackYaw: number,
  lookAheadDist = NAV_LOOKAHEAD_DISTANCE,
): number {
  let prevX = currentPos.x;
  let prevY = currentPos.y;
  let remaining = Math.max(0, lookAheadDist);
  let targetX = currentPos.x;
  let targetY = currentPos.y;

  for (let i = Math.max(0, nextStepIdx); i < coords.length; i++) {
    const pt = coords[i];
    if (!pt) continue;
    const dx = pt.x - prevX;
    const dy = pt.y - prevY;
    const segLen = Math.hypot(dx, dy);
    if (segLen >= remaining && segLen > 1e-5) {
      const t = remaining / segLen;
      targetX = prevX + dx * t;
      targetY = prevY + dy * t;
      break;
    }
    remaining -= segLen;
    prevX = pt.x;
    prevY = pt.y;
    targetX = pt.x;
    targetY = pt.y;
  }

  const outDx = targetX - currentPos.x;
  const outDy = targetY - currentPos.y;
  if (Math.hypot(outDx, outDy) < NAV_MIN_HEADING_DIST) {
    return fallbackYaw;
  }
  return degToRad((Math.atan2(outDy, outDx) * 180) / Math.PI + 90);
}
