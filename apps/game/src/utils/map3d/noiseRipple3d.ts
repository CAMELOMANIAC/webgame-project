import type { EnemyNoiseSignal } from "@webgame/types";
import {
  GreaterDepth,
  Group,
  LessEqualDepth,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
} from "three";

type RippleWaveState = { radiusScale: number; strength: number };

const DISPLAY_RADIUS_SCALE = 0.77;
const RING_Y = 0.24;
const NOISE_COLOR = 0xff7162;

interface RippleRingObject {
  frontMesh: Mesh<RingGeometry, MeshBasicMaterial>;
  occludedMesh: Mesh<RingGeometry, MeshBasicMaterial>;
  frontMat: MeshBasicMaterial;
  occludedMat: MeshBasicMaterial;
  displayRadius: number;
  baseX: number;
  baseZ: number;
  maxAlpha: number;
}

interface RipplePair {
  primary: RippleRingObject;
  echo: RippleRingObject;
}

export interface NoiseRipple3DController {
  group: Group;
  ensureArea: (key: string, area: EnemyNoiseSignal) => void;
  removeArea: (key: string) => void;
  randomizeOffset: (key: string, jitterPx: number) => void;
  updatePair: (
    key: string,
    primary?: RippleWaveState,
    echo?: RippleWaveState,
  ) => void;
  show: (wave: RippleWaveState) => void;
  clear: () => void;
  destroy: () => void;
}

/**
 * 3D 지면 소음 파동 컨트롤러.
 * 2-Pass X-Ray(Pass 1 정상 + Pass 2 건물 뒤 은은한 투과)로 펄스 레드(#ff7162) 링을 렌더링한다.
 */
export function createNoiseRipple3D(): NoiseRipple3DController {
  const group = new Group();
  const primaryGeo = new RingGeometry(0.92, 1.0, 48);
  primaryGeo.rotateX(-Math.PI / 2);

  const echoGeo = new RingGeometry(0.94, 1.0, 48);
  echoGeo.rotateX(-Math.PI / 2);

  const pairs = new Map<string, RipplePair>();

  const createRing = (
    area: EnemyNoiseSignal,
    isEcho: boolean,
  ): RippleRingObject => {
    const geo = isEcho ? echoGeo : primaryGeo;
    const frontMat = new MeshBasicMaterial({
      color: NOISE_COLOR,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthFunc: LessEqualDepth,
      depthWrite: false,
    });
    const occludedMat = new MeshBasicMaterial({
      color: NOISE_COLOR,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthFunc: GreaterDepth,
      depthWrite: false,
    });

    const frontMesh = new Mesh(geo, frontMat);
    frontMesh.renderOrder = 20;
    frontMesh.visible = false;
    frontMesh.position.set(area.x, RING_Y, area.y);

    const occludedMesh = new Mesh(geo, occludedMat);
    occludedMesh.renderOrder = 21;
    occludedMesh.visible = false;
    occludedMesh.position.set(area.x, RING_Y, area.y);

    group.add(frontMesh, occludedMesh);

    return {
      frontMesh,
      occludedMesh,
      frontMat,
      occludedMat,
      displayRadius: area.radius * DISPLAY_RADIUS_SCALE,
      baseX: area.x,
      baseZ: area.y,
      maxAlpha: isEcho ? 0.24 : 0.42,
    };
  };

  const applyRingState = (ring: RippleRingObject, state?: RippleWaveState) => {
    if (!state || state.strength <= 0.005) {
      ring.frontMesh.visible = false;
      ring.occludedMesh.visible = false;
      return;
    }
    const r = Math.max(0.5, ring.displayRadius * state.radiusScale);
    ring.frontMesh.scale.set(r, 1, r);
    ring.occludedMesh.scale.set(r, 1, r);
    const alpha = Math.min(1, ring.maxAlpha * state.strength);
    ring.frontMat.opacity = alpha;
    ring.occludedMat.opacity = alpha * 0.45;
    ring.frontMesh.visible = true;
    ring.occludedMesh.visible = true;
  };

  const disposeRing = (ring: RippleRingObject) => {
    group.remove(ring.frontMesh, ring.occludedMesh);
    ring.frontMat.dispose();
    ring.occludedMat.dispose();
  };

  const ensureArea = (key: string, area: EnemyNoiseSignal) => {
    if (pairs.has(key)) return;
    pairs.set(key, {
      primary: createRing(area, false),
      echo: createRing(area, true),
    });
  };

  const removeArea = (key: string) => {
    const pair = pairs.get(key);
    if (!pair) return;
    disposeRing(pair.primary);
    disposeRing(pair.echo);
    pairs.delete(key);
  };

  const randomizeOffset = (key: string, jitterPx: number) => {
    const pair = pairs.get(key);
    if (!pair) return;
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.random() * jitterPx;
    const ox = Math.cos(angle) * dist;
    const oz = Math.sin(angle) * dist;
    pair.primary.frontMesh.position.set(
      pair.primary.baseX + ox,
      RING_Y,
      pair.primary.baseZ + oz,
    );
    pair.primary.occludedMesh.position.set(
      pair.primary.baseX + ox,
      RING_Y,
      pair.primary.baseZ + oz,
    );
    pair.echo.frontMesh.position.set(
      pair.echo.baseX + ox,
      RING_Y,
      pair.echo.baseZ + oz,
    );
    pair.echo.occludedMesh.position.set(
      pair.echo.baseX + ox,
      RING_Y,
      pair.echo.baseZ + oz,
    );
  };

  const updatePair = (
    key: string,
    primary?: RippleWaveState,
    echo?: RippleWaveState,
  ) => {
    const pair = pairs.get(key);
    if (!pair) return;
    applyRingState(pair.primary, primary);
    applyRingState(pair.echo, echo);
  };

  const show = (wave: RippleWaveState) => {
    for (const pair of pairs.values()) {
      applyRingState(pair.primary, wave);
      applyRingState(pair.echo, undefined);
    }
  };

  const clear = () => {
    for (const pair of pairs.values()) {
      disposeRing(pair.primary);
      disposeRing(pair.echo);
    }
    pairs.clear();
  };

  const destroy = () => {
    clear();
    primaryGeo.dispose();
    echoGeo.dispose();
  };

  return {
    group,
    ensureArea,
    removeArea,
    randomizeOffset,
    updatePair,
    show,
    clear,
    destroy,
  };
}
