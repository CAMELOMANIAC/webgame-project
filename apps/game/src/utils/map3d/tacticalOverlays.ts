import {
  BUILDING_SCAN_RADIUS,
  classifyPathSegmentRisk,
  type EnemyNoiseSignal,
  type PathSegmentRisk,
} from "@webgame/types";
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  GreaterDepth,
  Group,
  LessEqualDepth,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  Sprite,
  SpriteMaterial,
} from "three";

import { degToRad } from "./cameraController";

const XRAY_PASS1_ORDER = 20;
const XRAY_PASS2_ORDER = 21;
const XRAY_OCCLUDED_OPACITY = 0.38;

/**
 * 2-Pass X-Ray 머티리얼 쌍을 생성한다.
 * Pass 1: 건물에 가려지지 않은 구간(LessEqualDepth) 정상 불투명도.
 * Pass 2: 건물 뒤에 가려진 구간(GreaterDepth) 은은한 반투명 실루엣.
 */
function createXRayMaterialPair(options: {
  color?: number;
  vertexColors?: boolean;
  map?: CanvasTexture;
  baseOpacity?: number;
  occludedOpacity?: number;
}): { front: MeshBasicMaterial; occluded: MeshBasicMaterial } {
  const {
    color = 0xffffff,
    vertexColors = false,
    map,
    baseOpacity = 1,
    occludedOpacity = XRAY_OCCLUDED_OPACITY,
  } = options;

  const front = new MeshBasicMaterial({
    color,
    vertexColors,
    map,
    transparent: baseOpacity < 1 || Boolean(map),
    opacity: baseOpacity,
    depthTest: true,
    depthFunc: LessEqualDepth,
    depthWrite: false,
    side: DoubleSide,
  });

  const occluded = new MeshBasicMaterial({
    color,
    vertexColors,
    map,
    transparent: true,
    opacity: occludedOpacity,
    depthTest: true,
    depthFunc: GreaterDepth,
    depthWrite: false,
    side: DoubleSide,
  });

  return { front, occluded };
}

// 범례(FieldNavTargetSection)와 통일: 안전 경로 #fafafa, 중간 위험 #a84a42, 고위험 #ff7162
const PATH_STYLE_BY_RISK: Record<PathSegmentRisk, { width: number; color: Color }> = {
  safe: { width: 4.5, color: new Color("#fafafa") },
  medium: { width: 4.5, color: new Color("#a84a42") },
  high: { width: 6.0, color: new Color("#ff7162") },
};

function appendDisk(
  positions: number[],
  colors: number[],
  cx: number,
  cz: number,
  y: number,
  radius: number,
  color: Color,
  segments = 10,
): void {
  for (let i = 0; i < segments; i++) {
    const a1 = (i / segments) * Math.PI * 2;
    const a2 = ((i + 1) / segments) * Math.PI * 2;
    positions.push(
      cx,
      y,
      cz,
      cx + Math.cos(a1) * radius,
      y,
      cz + Math.sin(a1) * radius,
      cx + Math.cos(a2) * radius,
      y,
      cz + Math.sin(a2) * radius,
    );
    colors.push(
      color.r,
      color.g,
      color.b,
      color.r,
      color.g,
      color.b,
      color.r,
      color.g,
      color.b,
    );
  }
}

export interface PathRibbon3D {
  group: Group;
  update: (
    points: readonly number[],
    noiseAreas?: readonly EnemyNoiseSignal[],
    segmentRisks?: readonly PathSegmentRisk[],
  ) => void;
  clear: () => void;
  dispose: () => void;
}

export function createPathRibbon3D(): PathRibbon3D {
  const geo = new BufferGeometry();
  const { front, occluded } = createXRayMaterialPair({
    vertexColors: true,
    baseOpacity: 1,
    occludedOpacity: 0.36,
  });

  const frontMesh = new Mesh(geo, front);
  frontMesh.renderOrder = XRAY_PASS1_ORDER;

  const occludedMesh = new Mesh(geo, occluded);
  occludedMesh.renderOrder = XRAY_PASS2_ORDER;

  const group = new Group();
  group.visible = false;
  group.add(frontMesh, occludedMesh);

  const clear = () => {
    group.visible = false;
  };

  const update = (
    points: readonly number[],
    noiseAreas: readonly EnemyNoiseSignal[] = [],
    segmentRisks?: readonly PathSegmentRisk[],
  ) => {
    if (points.length < 4) {
      clear();
      return;
    }

    const positions: number[] = [];
    const colors: number[] = [];
    const baseY = 0.2;

    const segCount = Math.floor((points.length - 2) / 2);
    for (const tier of ["safe", "medium", "high"] as const) {
      const style = PATH_STYLE_BY_RISK[tier];
      const halfW = style.width * 0.5;
      const y = baseY + (tier === "high" ? 0.04 : tier === "medium" ? 0.02 : 0);

      for (let segIdx = 0; segIdx < segCount; segIdx++) {
        const i = segIdx * 2;
        const x1 = points[i]!;
        const z1 = points[i + 1]!;
        const x2 = points[i + 2]!;
        const z2 = points[i + 3]!;
        const risk =
          segmentRisks?.[segIdx] ??
          classifyPathSegmentRisk(x1, z1, x2, z2, [...noiseAreas]);
        if (risk !== tier) continue;

        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 1e-4) continue;
        const px = (-dz / len) * halfW;
        const pz = (dx / len) * halfW;
        const c = style.color;

        positions.push(
          x1 + px,
          y,
          z1 + pz,
          x2 + px,
          y,
          z2 + pz,
          x2 - px,
          y,
          z2 - pz,
          x1 + px,
          y,
          z1 + pz,
          x2 - px,
          y,
          z2 - pz,
          x1 - px,
          y,
          z1 - pz,
        );
        for (let k = 0; k < 6; k++) {
          colors.push(c.r, c.g, c.b);
        }

        // 세그먼트 끝부분 원형 조인트 캡
        appendDisk(positions, colors, x1, z1, y, halfW, c);
        appendDisk(positions, colors, x2, z2, y, halfW, c);
      }
    }

    if (positions.length === 0) {
      clear();
      return;
    }

    geo.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute("color", new BufferAttribute(new Float32Array(colors), 3));
    geo.computeBoundingSphere();
    group.visible = true;
  };

  const dispose = () => {
    geo.dispose();
    front.dispose();
    occluded.dispose();
  };

  return { group, update, clear, dispose };
}

export interface PlayerMarker3D {
  group: Group;
  setPosition: (x: number, z: number) => void;
  setRotationDeg: (angleDeg: number) => void;
  setScaleForView: (equivalentScale: number) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function createPlayerMarker3D(compassUrl: string): PlayerMarker3D {
  const geo = new PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);

  const canvas = document.createElement("canvas");
  canvas.width = 146;
  canvas.height = 146;
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;

  let disposed = false;
  const img = new window.Image();
  img.crossOrigin = "anonymous";
  img.onload = () => {
    if (disposed) return;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, 146, 146);
      ctx.drawImage(img, 0, 0, 146, 146);
      texture.needsUpdate = true;
    }
  };
  img.src = compassUrl;

  const material = new MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
    side: DoubleSide,
  });

  const mesh = new Mesh(geo, material);
  mesh.renderOrder = 30;

  const group = new Group();
  group.visible = false;
  group.position.set(0, 0.34, 0);
  group.add(mesh);

  const setPosition = (x: number, z: number) => {
    group.position.set(x, 0.34, z);
  };

  const setRotationDeg = (angleDeg: number) => {
    // 2D angleDeg=0(북쪽, -Z) 기준으로 시계 방향 회전 → Three.js Y축 음의 회전
    group.rotation.y = -degToRad(angleDeg);
  };

  const setScaleForView = (equivalentScale: number) => {
    const safeScale = Math.max(0.2, equivalentScale);
    const size = 50 / safeScale;
    group.scale.set(size, 1, size);
  };

  const setVisible = (visible: boolean) => {
    group.visible = visible;
  };

  const dispose = () => {
    disposed = true;
    geo.dispose();
    texture.dispose();
    material.dispose();
  };

  return { group, setPosition, setRotationDeg, setScaleForView, setVisible, dispose };
}

export interface TargetMarker3D {
  group: Group;
  setPosition: (x: number, z: number) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function createTargetMarker3D(): TargetMarker3D {
  const ringGeo = new RingGeometry(8.5, 10.5, 32);
  ringGeo.rotateX(-Math.PI / 2);

  const dotGeo = new RingGeometry(0, 3.0, 20);
  dotGeo.rotateX(-Math.PI / 2);

  const { front, occluded } = createXRayMaterialPair({
    color: 0xfafafa,
    baseOpacity: 1,
    occludedOpacity: 0.42,
  });

  const ringFront = new Mesh(ringGeo, front);
  ringFront.renderOrder = XRAY_PASS1_ORDER + 1;
  const ringOcc = new Mesh(ringGeo, occluded);
  ringOcc.renderOrder = XRAY_PASS2_ORDER + 1;

  const dotFront = new Mesh(dotGeo, front);
  dotFront.renderOrder = XRAY_PASS1_ORDER + 1;
  const dotOcc = new Mesh(dotGeo, occluded);
  dotOcc.renderOrder = XRAY_PASS2_ORDER + 1;

  const group = new Group();
  group.visible = false;
  group.position.set(0, 0.28, 0);
  group.add(ringFront, ringOcc, dotFront, dotOcc);

  return {
    group,
    setPosition: (x, z) => group.position.set(x, 0.28, z),
    setVisible: (visible) => {
      group.visible = visible;
    },
    dispose: () => {
      ringGeo.dispose();
      dotGeo.dispose();
      front.dispose();
      occluded.dispose();
    },
  };
}

function createExitLabelSprite(): {
  sprite: Sprite;
  texture: CanvasTexture;
  material: SpriteMaterial;
} {
  const width = 96;
  const height = 40;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.font = '700 22px "JetBrains Mono", "SFMono-Regular", Consolas, monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#09090b";
    ctx.strokeText("EXIT", width / 2, height / 2);
    ctx.fillStyle = "#85adff";
    ctx.fillText("EXIT", width / 2, height / 2);
  }
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;

  const material = new SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new Sprite(material);
  sprite.scale.set(16, (height / width) * 16, 1);
  sprite.renderOrder = 26;
  return { sprite, texture, material };
}

export interface ExitMarkers3D {
  group: Group;
  setNodes: (positions: readonly { x: number; z: number }[]) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function createExitMarkers3D(): ExitMarkers3D {
  const group = new Group();
  const ringGeo = new RingGeometry(7.2, 9.4, 28);
  ringGeo.rotateX(-Math.PI / 2);

  // DESIGN.md: 안전/탈출 지점은 택티컬 블루(#85adff) 사용
  const { front, occluded } = createXRayMaterialPair({
    color: 0x85adff,
    baseOpacity: 1,
    occludedOpacity: 0.42,
  });

  const labelRes = createExitLabelSprite();
  let childItems: Group[] = [];

  const clearChildren = () => {
    for (const item of childItems) {
      group.remove(item);
    }
    childItems = [];
  };

  const setNodes = (positions: readonly { x: number; z: number }[]) => {
    clearChildren();
    for (const pos of positions) {
      const markerGroup = new Group();
      markerGroup.position.set(pos.x, 0.25, pos.z);

      const rf = new Mesh(ringGeo, front);
      rf.renderOrder = XRAY_PASS1_ORDER;
      const ro = new Mesh(ringGeo, occluded);
      ro.renderOrder = XRAY_PASS2_ORDER;

      const label = new Sprite(labelRes.material);
      label.scale.copy(labelRes.sprite.scale);
      label.position.set(0, 14, 0);
      label.renderOrder = 26;

      markerGroup.add(rf, ro, label);
      group.add(markerGroup);
      childItems.push(markerGroup);
    }
  };

  return {
    group,
    setNodes,
    setVisible: (visible) => {
      group.visible = visible;
    },
    dispose: () => {
      clearChildren();
      ringGeo.dispose();
      front.dispose();
      occluded.dispose();
      labelRes.texture.dispose();
      labelRes.material.dispose();
    },
  };
}

export interface FogOfWarOverlay3D {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  setPosition: (x: number, z: number) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

export function createFogOfWarOverlay3D(): FogOfWarOverlay3D {
  const texSize = 1024;
  const half = texSize / 2;
  const worldRadius = 2000;
  // 스캔 반경(BUILDING_SCAN_RADIUS=140) 내부의 건물이 50% 암막에 묻히지 않도록 안개 경계를 정렬
  const gradEndWorldRadius = Math.round(BUILDING_SCAN_RADIUS * 1.75); // 245
  const gradEndTexRadius = gradEndWorldRadius * (half / worldRadius);

  const canvas = document.createElement("canvas");
  canvas.width = texSize;
  canvas.height = texSize;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(half, half, 0, half, half, gradEndTexRadius);
    grad.addColorStop(0, "rgba(6, 7, 10, 0)");
    grad.addColorStop(0.34, "rgba(6, 7, 10, 0)"); // ~83까지 완전 투명
    grad.addColorStop(0.57, "rgba(6, 7, 10, 0.18)"); // 스캔 경계(~140)에서 얕게 시작
    grad.addColorStop(0.86, "rgba(6, 7, 10, 0.5)"); // ~211에서 최대 암막 도달
    grad.addColorStop(1, "rgba(6, 7, 10, 0.5)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, texSize, texSize);
  }

  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;

  const geo = new PlaneGeometry(worldRadius * 2, worldRadius * 2);
  geo.rotateX(-Math.PI / 2);

  const mat = new MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const mesh = new Mesh(geo, mat);
  mesh.position.set(0, 19, 0);
  mesh.renderOrder = 15;
  mesh.visible = false;

  return {
    mesh,
    setPosition: (x, z) => mesh.position.set(x, 19, z),
    setVisible: (visible) => {
      mesh.visible = visible;
    },
    dispose: () => {
      geo.dispose();
      texture.dispose();
      mat.dispose();
    },
  };
}
