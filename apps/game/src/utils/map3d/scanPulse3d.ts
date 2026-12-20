import { BUILDING_SCAN_RADIUS } from "@webgame/types";
import {
  DoubleSide,
  GreaterDepth,
  Group,
  LessEqualDepth,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
} from "three";

// DESIGN.md 무채색 계기판 팔레트: 화이트 선두 엣지(#fafafa) + 징크 스캔 밴드(#e4e4e7 / #a1a1aa)
const SCAN_LEAD_HEX = 0xfafafa;
const SCAN_BAND_HEX = 0xe4e4e7;
const SCAN_ECHO_HEX = 0xa1a1aa;

const RING_Y = 0.28;
const PRIMARY_WAVE_DURATION_MS = 1150;
const ECHO_DELAY_MS = 160;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export interface ScanDimTarget {
  buildingId: number;
  distance: number;
}

export interface ScanRevealTarget {
  buildingId: number;
  distance: number;
}

export interface ScanPulseCallbacks {
  onDimBatch?: (buildingIds: number[]) => void;
  onReveal?: (buildingId: number) => void;
  onComplete?: () => void;
}

export interface ScanPulse3DController {
  group: Group;
  trigger: (
    originX: number,
    originZ: number,
    dimTargets: readonly ScanDimTarget[],
    revealTargets: readonly ScanRevealTarget[],
    callbacks?: ScanPulseCallbacks,
    radius?: number,
  ) => void;
  update: (nowMs: number) => void;
  cancel: () => void;
  dispose: () => void;
}

/**
 * 무채색 전술 펄스 스캔 컨트롤러.
 * - 선두 화이트 엣지(#fafafa) + 징크 스캔 밴드(#e4e4e7) (2-Pass X-Ray)
 * - 0.16초 지연 보조 에코 링(#a1a1aa)
 * - 파동이 탐색 불가 일반 건물 중심을 지나갈 때 배치 단위로 즉시 비활성화(딤) 콜백 호출
 * - 파동이 탐색 가능 일반 건물에 닿으면 별도 깜빡임/외곽선 없이 발견 콜백만 호출
 */
export function createScanPulse3D(): ScanPulse3DController {
  const group = new Group();

  const edgeGeo = new RingGeometry(0.975, 1.0, 96);
  edgeGeo.rotateX(-Math.PI / 2);

  const bandGeo = new RingGeometry(0.84, 0.975, 96);
  bandGeo.rotateX(-Math.PI / 2);

  const echoGeo = new RingGeometry(0.96, 1.0, 96);
  echoGeo.rotateX(-Math.PI / 2);

  const makeRingPair = (
    geo: RingGeometry,
    colorHex: number,
    frontOrder: number,
    occOrder: number,
  ) => {
    const frontMat = new MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthFunc: LessEqualDepth,
      depthWrite: false,
      side: DoubleSide,
    });
    const occMat = new MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthFunc: GreaterDepth,
      depthWrite: false,
      side: DoubleSide,
    });
    const frontMesh = new Mesh(geo, frontMat);
    frontMesh.visible = false;
    frontMesh.renderOrder = frontOrder;
    const occMesh = new Mesh(geo, occMat);
    occMesh.visible = false;
    occMesh.renderOrder = occOrder;
    group.add(frontMesh, occMesh);
    return { frontMesh, occMesh, frontMat, occMat };
  };

  const leadEdge = makeRingPair(edgeGeo, SCAN_LEAD_HEX, 22, 23);
  const scanBand = makeRingPair(bandGeo, SCAN_BAND_HEX, 20, 21);
  const echoRing = makeRingPair(echoGeo, SCAN_ECHO_HEX, 20, 21);

  const setRingState = (
    ring: ReturnType<typeof makeRingPair>,
    visible: boolean,
    originX: number,
    originZ: number,
    radius: number,
    frontAlpha: number,
    occAlpha: number,
  ) => {
    ring.frontMesh.visible = visible;
    ring.occMesh.visible = visible;
    if (!visible) return;
    const safeR = Math.max(0.5, radius);
    ring.frontMesh.position.set(originX, RING_Y, originZ);
    ring.occMesh.position.set(originX, RING_Y, originZ);
    ring.frontMesh.scale.set(safeR, 1, safeR);
    ring.occMesh.scale.set(safeR, 1, safeR);
    ring.frontMat.opacity = frontAlpha;
    ring.occMat.opacity = occAlpha;
  };

  let active = false;
  let startTimeMs = 0;
  let originX = 0;
  let originZ = 0;
  let maxRadius = BUILDING_SCAN_RADIUS;
  let pendingDims: ScanDimTarget[] = [];
  let pendingReveals: ScanRevealTarget[] = [];
  let callbacks: ScanPulseCallbacks = {};

  const hideRings = () => {
    setRingState(leadEdge, false, 0, 0, 1, 0, 0);
    setRingState(scanBand, false, 0, 0, 1, 0, 0);
    setRingState(echoRing, false, 0, 0, 1, 0, 0);
  };

  const cancel = () => {
    active = false;
    pendingDims = [];
    pendingReveals = [];
    callbacks = {};
    hideRings();
  };

  const trigger = (
    nextOriginX: number,
    nextOriginZ: number,
    dimTargets: readonly ScanDimTarget[],
    revealTargets: readonly ScanRevealTarget[],
    nextCallbacks: ScanPulseCallbacks = {},
    radius = BUILDING_SCAN_RADIUS,
  ) => {
    cancel();
    active = true;
    startTimeMs = performance.now();
    originX = nextOriginX;
    originZ = nextOriginZ;
    maxRadius = radius;
    pendingDims = [...dimTargets].sort((a, b) => a.distance - b.distance);
    pendingReveals = [...revealTargets].sort((a, b) => a.distance - b.distance);
    callbacks = nextCallbacks;
  };

  const update = (nowMs: number) => {
    if (!active) return;

    const elapsedMs = Math.max(0, nowMs - startTimeMs);

    // 1. 주 스캔 파동 (화이트 엣지 + 징크 밴드)
    let primaryRadius = 0;
    let ringsAlive = false;
    if (elapsedMs <= PRIMARY_WAVE_DURATION_MS) {
      ringsAlive = true;
      const t = elapsedMs / PRIMARY_WAVE_DURATION_MS;
      const eased = easeOutCubic(t);
      primaryRadius = maxRadius * eased;
      const envelope = Math.min(1, t / 0.08) * Math.pow(1 - t, 0.85);
      setRingState(
        leadEdge,
        envelope > 0.005,
        originX,
        originZ,
        primaryRadius,
        0.82 * envelope,
        0.36 * envelope,
      );
      setRingState(
        scanBand,
        envelope > 0.005,
        originX,
        originZ,
        primaryRadius,
        0.24 * envelope,
        0.1 * envelope,
      );
    } else {
      primaryRadius = maxRadius;
      setRingState(leadEdge, false, 0, 0, 1, 0, 0);
      setRingState(scanBand, false, 0, 0, 1, 0, 0);
    }

    // 2. 보조 에코 링
    const echoElapsedMs = elapsedMs - ECHO_DELAY_MS;
    if (echoElapsedMs >= 0 && echoElapsedMs <= PRIMARY_WAVE_DURATION_MS) {
      ringsAlive = true;
      const t = echoElapsedMs / PRIMARY_WAVE_DURATION_MS;
      const eased = easeOutCubic(t);
      const echoRadius = maxRadius * eased;
      const envelope = Math.min(1, t / 0.1) * (1 - t);
      setRingState(
        echoRing,
        envelope > 0.005,
        originX,
        originZ,
        echoRadius,
        0.2 * envelope,
        0.08 * envelope,
      );
    } else {
      setRingState(echoRing, false, 0, 0, 1, 0, 0);
    }

    // 3. 파동에 닿은 탐색 불가 건물 배치 비활성화(딤)
    const newlyDimmed: number[] = [];
    while (pendingDims.length > 0) {
      const next = pendingDims[0]!;
      if (next.distance <= primaryRadius) {
        pendingDims.shift();
        newlyDimmed.push(next.buildingId);
      } else {
        break;
      }
    }
    if (newlyDimmed.length > 0) {
      callbacks.onDimBatch?.(newlyDimmed);
    }

    // 4. 파동에 닿은 탐색 가능 건물 발견 알림 (별도 깜빡임/외곽선 없음)
    while (pendingReveals.length > 0) {
      const next = pendingReveals[0]!;
      if (next.distance <= primaryRadius) {
        pendingReveals.shift();
        callbacks.onReveal?.(next.buildingId);
      } else {
        break;
      }
    }

    if (!ringsAlive && pendingDims.length === 0 && pendingReveals.length === 0) {
      const done = callbacks.onComplete;
      active = false;
      callbacks = {};
      hideRings();
      done?.();
    }
  };

  const dispose = () => {
    cancel();
    edgeGeo.dispose();
    bandGeo.dispose();
    echoGeo.dispose();
    for (const r of [leadEdge, scanBand, echoRing]) {
      group.remove(r.frontMesh, r.occMesh);
      r.frontMat.dispose();
      r.occMat.dispose();
    }
  };

  return { group, trigger, update, cancel, dispose };
}
