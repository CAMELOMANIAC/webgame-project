import { BUILDING_SCAN_RADIUS } from "@webgame/types";
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  GreaterDepth,
  Group,
  LessEqualDepth,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
} from "three";

// DESIGN.md 무채색 계기판 팔레트: 화이트 선두 엣지(#fafafa) + 징크 스캔 밴드(#e4e4e7 / #a1a1aa)
const SCAN_LEAD_HEX = 0xfafafa;
const SCAN_BAND_HEX = 0xe4e4e7;
const SCAN_ECHO_HEX = 0xa1a1aa;

const RING_Y = 0.28;
const PRIMARY_WAVE_DURATION_MS = 1250;
const ECHO_DELAY_MS = 160;
const BOUNDARY_FADE_MS = 1200;

function easeOutQuad(t: number): number {
  return 1 - (1 - t) * (1 - t);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * 단위 반경 원 둘레를 이산 점선 선분으로 생성한다.
 * scale 변환으로 실제 스캔 반경에 맞춰 사용하므로 라인 거리 재계산이 불필요하다.
 */
function buildDashedUnitCircleGeometry(
  segments = 64,
  duty = 0.52,
): BufferGeometry {
  const positions = new Float32Array(segments * 2 * 3);
  const step = (Math.PI * 2) / segments;
  for (let i = 0; i < segments; i++) {
    const a0 = i * step;
    const a1 = a0 + step * duty;
    const base = i * 6;
    positions[base] = Math.cos(a0);
    positions[base + 1] = 0;
    positions[base + 2] = Math.sin(a0);
    positions[base + 3] = Math.cos(a1);
    positions[base + 4] = 0;
    positions[base + 5] = Math.sin(a1);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(positions, 3));
  geo.computeBoundingSphere();
  return geo;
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
  onRevealBatch?: (buildingIds: number[]) => void;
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
  update: (nowMs: number) => boolean;
  isActive: () => boolean;
  cancel: () => void;
  dispose: () => void;
}

/**
 * 무채색 전술 펄스 스캔 컨트롤러 (절제형 미니멀).
 * - 선두 화이트 헤어라인(#fafafa) + 절제된 징크 스캔 밴드(#e4e4e7) (2-Pass X-Ray)
 * - 0.16초 지연 보조 에코 링(#a1a1aa)
 * - 최대 스캔 반경 점선 경계 잔상(1.2s 페이드 아웃)
 * - 파동이 탐색 불가 일반 건물 중심을 지나갈 때 배치 단위로 비활성화(딤) 콜백 호출
 * - 파동이 탐색 가능 일반 건물에 닿으면 발견 콜백 호출(외부에서 옥상 단발 핑 연결)
 */
export function createScanPulse3D(): ScanPulse3DController {
  const group = new Group();

  const edgeGeo = new RingGeometry(0.988, 1.0, 96);
  edgeGeo.rotateX(-Math.PI / 2);

  const bandGeo = new RingGeometry(0.915, 0.988, 96);
  bandGeo.rotateX(-Math.PI / 2);

  const echoGeo = new RingGeometry(0.975, 1.0, 96);
  echoGeo.rotateX(-Math.PI / 2);

  const boundaryGeo = buildDashedUnitCircleGeometry(72, 0.5);
  const boundaryMat = new LineBasicMaterial({
    color: SCAN_ECHO_HEX,
    transparent: true,
    opacity: 0,
    depthTest: true,
    depthWrite: false,
  });
  const boundaryLine = new LineSegments(boundaryGeo, boundaryMat);
  boundaryLine.visible = false;
  boundaryLine.renderOrder = 20;
  group.add(boundaryLine);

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
    boundaryLine.visible = false;
    boundaryMat.opacity = 0;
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

  const update = (nowMs: number): boolean => {
    if (!active) return false;

    const elapsedMs = Math.max(0, nowMs - startTimeMs);

    // 1. 주 스캔 파동 (얇은 화이트 헤어라인 + 절제된 징크 밴드)
    let primaryRadius = 0;
    let ringsAlive = false;
    if (elapsedMs <= PRIMARY_WAVE_DURATION_MS) {
      ringsAlive = true;
      const t = elapsedMs / PRIMARY_WAVE_DURATION_MS;
      const eased = easeOutQuad(t);
      primaryRadius = maxRadius * eased;
      // 외곽 구간(100~140)에서도 선두 엣지가 또렷이 도달하도록 smoothstep 테일 사용
      const attack = smoothstep(0, 0.08, t);
      const release = 1 - smoothstep(0.68, 1.0, t);
      const envelope = attack * (0.28 + 0.72 * release);
      setRingState(
        leadEdge,
        envelope > 0.005,
        originX,
        originZ,
        primaryRadius,
        0.72 * envelope,
        0.36 * envelope,
      );
      setRingState(
        scanBand,
        envelope > 0.005,
        originX,
        originZ,
        primaryRadius,
        0.14 * envelope,
        0.06 * envelope,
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
      const eased = easeOutQuad(t);
      const echoRadius = maxRadius * eased;
      const envelope = smoothstep(0, 0.1, t) * (1 - smoothstep(0.55, 1.0, t));
      setRingState(
        echoRing,
        envelope > 0.005,
        originX,
        originZ,
        echoRadius,
        0.14 * envelope,
        0.06 * envelope,
      );
    } else {
      setRingState(echoRing, false, 0, 0, 1, 0, 0);
    }

    // 3. 최대 반경 점선 경계 잔상 (스캔 중 옅게 표시 후 완료 뒤 1.2s 페이드 아웃)
    const boundaryEndMs = PRIMARY_WAVE_DURATION_MS + BOUNDARY_FADE_MS;
    if (elapsedMs <= boundaryEndMs) {
      ringsAlive = true;
      let boundaryAlpha = 0;
      if (elapsedMs <= PRIMARY_WAVE_DURATION_MS) {
        const t = elapsedMs / PRIMARY_WAVE_DURATION_MS;
        boundaryAlpha = 0.2 * smoothstep(0.15, 0.55, t);
      } else {
        const fadeT = (elapsedMs - PRIMARY_WAVE_DURATION_MS) / BOUNDARY_FADE_MS;
        boundaryAlpha = 0.2 * (1 - smoothstep(0, 1, fadeT));
      }
      boundaryLine.visible = boundaryAlpha > 0.005;
      if (boundaryLine.visible) {
        boundaryLine.position.set(originX, RING_Y, originZ);
        boundaryLine.scale.set(maxRadius, 1, maxRadius);
        boundaryMat.opacity = boundaryAlpha;
      }
    } else {
      boundaryLine.visible = false;
      boundaryMat.opacity = 0;
    }

    // 4. 파동에 닿은 탐색 불가 건물 배치 비활성화(딤)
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

    // 5. 파동에 닿은 탐색 가능 건물 배치 발견 알림 (옥상 윤곽 단발 핑 연결)
    const newlyRevealed: number[] = [];
    while (pendingReveals.length > 0) {
      const next = pendingReveals[0]!;
      if (next.distance <= primaryRadius) {
        pendingReveals.shift();
        newlyRevealed.push(next.buildingId);
      } else {
        break;
      }
    }
    if (newlyRevealed.length > 0) {
      callbacks.onRevealBatch?.(newlyRevealed);
      if (callbacks.onReveal) {
        for (const id of newlyRevealed) {
          callbacks.onReveal(id);
        }
      }
    }

    if (
      !ringsAlive &&
      pendingDims.length === 0 &&
      pendingReveals.length === 0
    ) {
      const done = callbacks.onComplete;
      active = false;
      callbacks = {};
      hideRings();
      done?.();
    }

    return active;
  };

  const dispose = () => {
    cancel();
    edgeGeo.dispose();
    bandGeo.dispose();
    echoGeo.dispose();
    boundaryGeo.dispose();
    boundaryMat.dispose();
    group.remove(boundaryLine);
    for (const r of [leadEdge, scanBand, echoRing]) {
      group.remove(r.frontMesh, r.occMesh);
      r.frontMat.dispose();
      r.occMat.dispose();
    }
  };

  return {
    group,
    trigger,
    update,
    isActive: () => active,
    cancel,
    dispose,
  };
}
