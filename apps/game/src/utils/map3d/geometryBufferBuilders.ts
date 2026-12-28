import type { MapBuilding, MapPoint } from "@webgame/types";
import { Color, ShapeUtils, Vector2 } from "three";

export interface BuildingGeometryInput {
  id: number;
  coordinates: readonly MapPoint[];
  extrudedHeight: number;
  isSpecial: boolean;
}

export interface BoundingSphereData {
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
}

export interface BuildingsGeometryBuffers {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  normalOutlinePositions: Float32Array;
  specialOutlinePositions: Float32Array;
  roofFlags: Uint8Array;
  topWallFlags: Uint8Array;
  buildingIds: Int32Array;
  vertexStarts: Uint32Array;
  vertexCounts: Uint32Array;
  isSpecialFlags: Uint8Array;
  extrudedHeights: Float32Array;
  outlineSegments: Float32Array;
  outlineStarts: Uint32Array;
  outlineLengths: Uint32Array;
  boundingSphere: BoundingSphereData;
}

export interface WaterGeometryBuffers {
  fillPositions: Float32Array;
  linePositions: Float32Array;
  boundingSphere: BoundingSphereData;
}

export const NORMAL_HEIGHT_SCALE = 0.28;
export const SPECIAL_HEIGHT_SCALE = 0.38;
export const MAX_EXTRUDED_HEIGHT = 42 * SPECIAL_HEIGHT_SCALE;

export function getBuildingExtrudedHeight(building: MapBuilding): number {
  const isSpecial = Boolean(building.category);
  return (
    building.height * (isSpecial ? SPECIAL_HEIGHT_SCALE : NORMAL_HEIGHT_SCALE)
  );
}

// Style A — 다크 내비게이션 솔리드 (매트 징크 불투명 + 접지 AO)
export const COLOR_NORMAL_ROOF = new Color("#222228");
export const COLOR_NORMAL_WALL_TOP = new Color("#17171d");
export const COLOR_NORMAL_WALL_BOTTOM = new Color("#0b0b0e");

export const COLOR_DISCOVERED_ROOF = new Color("#2d2d37");
export const COLOR_DISCOVERED_WALL_TOP = new Color("#202029");
export const COLOR_DISCOVERED_WALL_BOTTOM = new Color("#0d0d12");

export const COLOR_SPECIAL_ROOF = new Color("#2b2b34");
export const COLOR_SPECIAL_WALL_TOP = new Color("#1d1d24");
export const COLOR_SPECIAL_WALL_BOTTOM = new Color("#0c0c10");

export const COLOR_DIMMED_ROOF = new Color("#0d0d11");
export const COLOR_DIMMED_WALL_TOP = new Color("#08080b");
export const COLOR_DIMMED_WALL_BOTTOM = new Color("#060608");

/** XZ 평면 다각형의 부호 면적을 구한다. */
function polygonSignedAreaXZ(points: readonly MapPoint[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    area += a.x * b.y - b.x * a.y;
  }
  return area * 0.5;
}

/**
 * 다각형 정점을 XZ 평면 기준 위에서(+Y) 봤을 때 반시계(양의 면적) 방향으로 정규화한다.
 * 외벽 법선이 항상 바깥쪽을 향하도록 보장한다.
 */
export function ensureOutwardWinding(points: readonly MapPoint[]): MapPoint[] {
  if (points.length < 3) return [...points];
  // XZ 평면에서 +Y가 위일 때 (b - a) x (0, 1, 0)이 바깥을 향하도록 면적 부호 확인
  if (polygonSignedAreaXZ(points) > 0) {
    return [...points].reverse();
  }
  return [...points];
}

function pushVertex(
  positions: number[],
  normals: number[],
  colors: number[],
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  color: Color,
): void {
  positions.push(x, y, z);
  normals.push(nx, ny, nz);
  colors.push(color.r, color.g, color.b);
}

/**
 * 삼각형 (a, b, c)의 Y 법선이 항상 +Y(위쪽)를 향하도록 세 점을 추가한다.
 */
function pushUpwardTriangle(
  positions: number[],
  normals: number[],
  colors: number[],
  a: MapPoint,
  b: MapPoint,
  c: MapPoint,
  y: number,
  color: Color,
): void {
  const crossY = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y);
  if (crossY >= 0) {
    pushVertex(positions, normals, colors, a.x, y, a.y, 0, 1, 0, color);
    pushVertex(positions, normals, colors, b.x, y, b.y, 0, 1, 0, color);
    pushVertex(positions, normals, colors, c.x, y, c.y, 0, 1, 0, color);
  } else {
    pushVertex(positions, normals, colors, a.x, y, a.y, 0, 1, 0, color);
    pushVertex(positions, normals, colors, c.x, y, c.y, 0, 1, 0, color);
    pushVertex(positions, normals, colors, b.x, y, b.y, 0, 1, 0, color);
  }
}

/**
 * 전투 X-Ray 대상 건물의 와이어프레임 세그먼트(바닥선, 옥상선, 수직 기둥)를 지연 계산한다.
 */
export function computeBuildingXRayEdges(
  coordinates: readonly MapPoint[],
  extrudedHeight: number,
): Float32Array {
  if (coordinates.length < 3) {
    return new Float32Array(0);
  }
  const pts = ensureOutwardWinding(coordinates);
  const h = extrudedHeight;
  const xrayEdges: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % pts.length]!;
    const dx = p2.x - p1.x;
    const dz = p2.y - p1.y;
    const len = Math.hypot(dx, dz);
    if (len < 1e-5) continue;

    xrayEdges.push(
      p1.x,
      0.15,
      p1.y,
      p2.x,
      0.15,
      p2.y,
      p1.x,
      h,
      p1.y,
      p2.x,
      h,
      p2.y,
      p1.x,
      0.15,
      p1.y,
      p1.x,
      h,
      p1.y,
    );
  }
  return new Float32Array(xrayEdges);
}

function computeBoundingSphereFromPositions(
  positions: Float32Array,
): BoundingSphereData {
  if (positions.length < 3) {
    return { centerX: 0, centerY: 0, centerZ: 0, radius: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i]!;
    const y = positions[i + 1]!;
    const z = positions[i + 2]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const centerX = (minX + maxX) * 0.5;
  const centerY = (minY + maxY) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;
  let maxRadiusSq = 0;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const dx = positions[i]! - centerX;
    const dy = positions[i + 1]! - centerY;
    const dz = positions[i + 2]! - centerZ;
    const distSq = dx * dx + dy * dy + dz * dz;
    if (distSq > maxRadiusSq) maxRadiusSq = distSq;
  }
  return {
    centerX,
    centerY,
    centerZ,
    radius: Math.sqrt(maxRadiusSq),
  };
}

/**
 * 건물 폴리곤을 순수 데이터(TypedArray 버퍼 및 인덱스 메타데이터)로 삼각분할·변환한다.
 * Three.js Mesh/Material 없이 Web Worker 또는 메인 스레드 폴백에서 동일하게 실행할 수 있다.
 */
export function computeBuildingsGeometryBuffers(
  buildings: readonly BuildingGeometryInput[],
): BuildingsGeometryBuffers {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];

  const normalOutlinePositions: number[] = [];
  const specialOutlinePositions: number[] = [];
  const outlineSegmentsList: number[] = [];

  const isRoofVertexFlags: number[] = [];
  const isTopWallVertexFlags: number[] = [];

  const buildingIdsList: number[] = [];
  const vertexStartsList: number[] = [];
  const vertexCountsList: number[] = [];
  const isSpecialFlagsList: number[] = [];
  const extrudedHeightsList: number[] = [];
  const outlineStartsList: number[] = [];
  const outlineLengthsList: number[] = [];

  for (const b of buildings) {
    if (b.coordinates.length < 3) continue;
    const pts = ensureOutwardWinding(b.coordinates);
    const h = b.extrudedHeight;
    const roofColor = b.isSpecial ? COLOR_SPECIAL_ROOF : COLOR_NORMAL_ROOF;
    const wallTopColor = b.isSpecial
      ? COLOR_SPECIAL_WALL_TOP
      : COLOR_NORMAL_WALL_TOP;
    const wallBottomColor = b.isSpecial
      ? COLOR_SPECIAL_WALL_BOTTOM
      : COLOR_NORMAL_WALL_BOTTOM;

    const startVertex = positions.length / 3;

    // 1. 옥상 삼각분할
    const contour = pts.map((p) => new Vector2(p.x, p.y));
    const triangles = ShapeUtils.triangulateShape(contour, []);
    for (const tri of triangles) {
      const a = pts[tri[0]!];
      const c1 = pts[tri[1]!];
      const c2 = pts[tri[2]!];
      if (!a || !c1 || !c2) continue;
      pushUpwardTriangle(positions, normals, colors, a, c1, c2, h, roofColor);
      isRoofVertexFlags.push(1, 1, 1);
      isTopWallVertexFlags.push(0, 0, 0);
    }

    // 2. 외벽 쿼드 (상/하단 AO 버텍스 컬러 보간)
    const outlineArr = b.isSpecial
      ? specialOutlinePositions
      : normalOutlinePositions;
    const outlineY = h + (b.isSpecial ? 0.12 : 0.06);
    const outlineStart = outlineSegmentsList.length;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i]!;
      const p2 = pts[(i + 1) % pts.length]!;
      const dx = p2.x - p1.x;
      const dz = p2.y - p1.y;
      const len = Math.hypot(dx, dz);
      if (len < 1e-5) continue;

      // 반시계(p1 -> p2, y가 +Z)에서 바깥쪽 법선은 (-dz, 0, dx) 방향의 정규화 벡터
      const nx = -dz / len;
      const nz = dx / len;

      // 삼각형 1: (p1,0) -> (p2,0) -> (p2,h)
      pushVertex(
        positions,
        normals,
        colors,
        p1.x,
        0,
        p1.y,
        nx,
        0,
        nz,
        wallBottomColor,
      );
      pushVertex(
        positions,
        normals,
        colors,
        p2.x,
        0,
        p2.y,
        nx,
        0,
        nz,
        wallBottomColor,
      );
      pushVertex(
        positions,
        normals,
        colors,
        p2.x,
        h,
        p2.y,
        nx,
        0,
        nz,
        wallTopColor,
      );
      isRoofVertexFlags.push(0, 0, 0);
      isTopWallVertexFlags.push(0, 0, 1);

      // 삼각형 2: (p1,0) -> (p2,h) -> (p1,h)
      pushVertex(
        positions,
        normals,
        colors,
        p1.x,
        0,
        p1.y,
        nx,
        0,
        nz,
        wallBottomColor,
      );
      pushVertex(
        positions,
        normals,
        colors,
        p2.x,
        h,
        p2.y,
        nx,
        0,
        nz,
        wallTopColor,
      );
      pushVertex(
        positions,
        normals,
        colors,
        p1.x,
        h,
        p1.y,
        nx,
        0,
        nz,
        wallTopColor,
      );
      isRoofVertexFlags.push(0, 0, 0);
      isTopWallVertexFlags.push(0, 1, 1);

      outlineArr.push(p1.x, outlineY, p1.y, p2.x, outlineY, p2.y);
      if (!b.isSpecial) {
        outlineSegmentsList.push(p1.x, h + 0.1, p1.y, p2.x, h + 0.1, p2.y);
      }
    }

    const vertexCount = positions.length / 3 - startVertex;
    const outlineLength = b.isSpecial
      ? 0
      : outlineSegmentsList.length - outlineStart;

    buildingIdsList.push(b.id);
    vertexStartsList.push(startVertex);
    vertexCountsList.push(vertexCount);
    isSpecialFlagsList.push(b.isSpecial ? 1 : 0);
    extrudedHeightsList.push(h);
    outlineStartsList.push(outlineStart);
    outlineLengthsList.push(outlineLength);
  }

  const positionsArray = new Float32Array(positions);
  return {
    positions: positionsArray,
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    normalOutlinePositions: new Float32Array(normalOutlinePositions),
    specialOutlinePositions: new Float32Array(specialOutlinePositions),
    roofFlags: new Uint8Array(isRoofVertexFlags),
    topWallFlags: new Uint8Array(isTopWallVertexFlags),
    buildingIds: new Int32Array(buildingIdsList),
    vertexStarts: new Uint32Array(vertexStartsList),
    vertexCounts: new Uint32Array(vertexCountsList),
    isSpecialFlags: new Uint8Array(isSpecialFlagsList),
    extrudedHeights: new Float32Array(extrudedHeightsList),
    outlineSegments: new Float32Array(outlineSegmentsList),
    outlineStarts: new Uint32Array(outlineStartsList),
    outlineLengths: new Uint32Array(outlineLengthsList),
    boundingSphere: computeBoundingSphereFromPositions(positionsArray),
  };
}

/**
 * 수계 폴리곤을 순수 TypedArray 버퍼(채움 삼각형, 윤곽선)로 삼각분할·변환한다.
 */
export function computeWaterGeometryBuffers(
  water: readonly MapPoint[],
): WaterGeometryBuffers {
  if (water.length < 3) {
    return {
      fillPositions: new Float32Array(0),
      linePositions: new Float32Array(0),
      boundingSphere: { centerX: 0, centerY: 0, centerZ: 0, radius: 0 },
    };
  }

  const y = 0.02;
  const contour = water.map((p) => new Vector2(p.x, p.y));
  const tris = ShapeUtils.triangulateShape(contour, []);
  const fillPositions: number[] = [];
  for (const tri of tris) {
    const a = water[tri[0]!];
    const b = water[tri[1]!];
    const c = water[tri[2]!];
    if (!a || !b || !c) continue;
    fillPositions.push(a.x, y, a.y, b.x, y, b.y, c.x, y, c.y);
  }

  const linePositions: number[] = [];
  for (let i = 0; i < water.length; i++) {
    const p1 = water[i]!;
    const p2 = water[(i + 1) % water.length]!;
    linePositions.push(p1.x, y + 0.01, p1.y, p2.x, y + 0.01, p2.y);
  }

  const fillPositionsArray = new Float32Array(fillPositions);
  return {
    fillPositions: fillPositionsArray,
    linePositions: new Float32Array(linePositions),
    boundingSphere: computeBoundingSphereFromPositions(fillPositionsArray),
  };
}

export function collectBuildingsTransferables(
  buffers: BuildingsGeometryBuffers,
): ArrayBuffer[] {
  return Array.from(
    new Set<ArrayBuffer>([
      buffers.positions.buffer as ArrayBuffer,
      buffers.normals.buffer as ArrayBuffer,
      buffers.colors.buffer as ArrayBuffer,
      buffers.normalOutlinePositions.buffer as ArrayBuffer,
      buffers.specialOutlinePositions.buffer as ArrayBuffer,
      buffers.roofFlags.buffer as ArrayBuffer,
      buffers.topWallFlags.buffer as ArrayBuffer,
      buffers.buildingIds.buffer as ArrayBuffer,
      buffers.vertexStarts.buffer as ArrayBuffer,
      buffers.vertexCounts.buffer as ArrayBuffer,
      buffers.isSpecialFlags.buffer as ArrayBuffer,
      buffers.extrudedHeights.buffer as ArrayBuffer,
      buffers.outlineSegments.buffer as ArrayBuffer,
      buffers.outlineStarts.buffer as ArrayBuffer,
      buffers.outlineLengths.buffer as ArrayBuffer,
    ]),
  );
}

export function collectWaterTransferables(
  buffers: WaterGeometryBuffers,
): ArrayBuffer[] {
  return Array.from(
    new Set<ArrayBuffer>([
      buffers.fillPositions.buffer as ArrayBuffer,
      buffers.linePositions.buffer as ArrayBuffer,
    ]),
  );
}
