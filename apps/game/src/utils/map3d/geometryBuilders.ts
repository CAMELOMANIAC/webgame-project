import {
  isHighRiskDistrict,
  MAP_DISTRICTS,
  type MapBuilding,
  type MapPoint,
} from "@webgame/types";
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  DynamicDrawUsage,
  FrontSide,
  Group,
  InstancedMesh,
  LinearFilter,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Plane,
  type Raycaster,
  RepeatWrapping,
  ShaderMaterial,
  ShapeUtils,
  Sphere,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
} from "three";

import { searchRTreeIndex } from "../rtreeCulling.ts";
import {
  type BuildingGeometryInput,
  type BuildingsGeometryBuffers,
  COLOR_DIMMED_ROOF,
  COLOR_DIMMED_WALL_BOTTOM,
  COLOR_DIMMED_WALL_TOP,
  COLOR_DISCOVERED_ROOF,
  COLOR_DISCOVERED_WALL_BOTTOM,
  COLOR_DISCOVERED_WALL_TOP,
  COLOR_NORMAL_ROOF,
  COLOR_NORMAL_WALL_BOTTOM,
  COLOR_NORMAL_WALL_TOP,
  COLOR_SPECIAL_ROOF,
  COLOR_SPECIAL_WALL_BOTTOM,
  COLOR_SPECIAL_WALL_TOP,
  computeBuildingsGeometryBuffers,
  computeBuildingXRayEdges,
  computeWaterGeometryBuffers,
  ensureOutwardWinding,
  getBuildingExtrudedHeight,
  MAX_EXTRUDED_HEIGHT,
  NORMAL_HEIGHT_SCALE,
  SPECIAL_HEIGHT_SCALE,
  type WaterGeometryBuffers,
} from "./geometryBufferBuilders.ts";

export {
  getBuildingExtrudedHeight,
  MAX_EXTRUDED_HEIGHT,
  NORMAL_HEIGHT_SCALE,
  SPECIAL_HEIGHT_SCALE,
};

export interface RoadNode2D {
  x: number;
  y: number;
}

export interface RoadEdge2D {
  source: number;
  target: number;
  type: "minor" | "major" | "main";
}

export interface Building3D extends MapBuilding {
  extrudedHeight: number;
  isSpecial: boolean;
}

interface BuildingVertexRange {
  startVertex: number;
  vertexCount: number;
}

export interface BuildingsResources {
  group: Group;
  solidMesh: Mesh<BufferGeometry, MeshLambertMaterial>;
  normalOutlines: LineSegments<BufferGeometry, LineBasicMaterial>;
  discoveredOutlines: LineSegments<BufferGeometry, LineBasicMaterial>;
  specialOutlines: LineSegments<BufferGeometry, LineBasicMaterial>;
  updateTint: (
    lootedIds: ReadonlySet<number>,
    lockedIds: ReadonlySet<number>,
    inactiveIds?: ReadonlySet<number>,
    discoveredIds?: ReadonlySet<number>,
  ) => void;
  markDimmed: (buildingIds: readonly number[]) => void;
  markDiscovered: (buildingId: number) => void;
  markDiscoveredBatch: (buildingIds: readonly number[]) => void;
  triggerRevealPing: (buildingId: number, nowMs: number) => void;
  updateRevealPings: (nowMs: number) => boolean;
  hasActiveRevealPings: () => boolean;
  clearRevealPings: () => void;
  setCombatXRayBuildings: (buildingIds: ReadonlySet<number>) => void;
  dispose: () => void;
}

const REVEAL_PING_DURATION_MS = 480;

export function assembleBuildingsResources(
  buffers: BuildingsGeometryBuffers,
  buildings:
    | readonly BuildingGeometryInput[]
    | ReadonlyMap<number, BuildingGeometryInput>,
): BuildingsResources {
  const buildingIndexById = new Map<number, number>();
  const buildingCount = buffers.buildingIds.length;
  for (let i = 0; i < buildingCount; i++) {
    buildingIndexById.set(buffers.buildingIds[i]!, i);
  }

  // 캐시된 순수 버퍼의 불변성을 유지하기 위해 런타임에 변이되는 position/color만 복제한다.
  const positionArray = new Float32Array(buffers.positions);
  const positionAttr = new BufferAttribute(positionArray, 3);
  const solidGeo = new BufferGeometry();
  solidGeo.setAttribute("position", positionAttr);
  solidGeo.setAttribute("normal", new BufferAttribute(buffers.normals, 3));
  const colorArray = new Float32Array(buffers.colors);
  const colorAttr = new BufferAttribute(colorArray, 3);
  solidGeo.setAttribute("color", colorAttr);
  solidGeo.boundingSphere = new Sphere(
    new Vector3(
      buffers.boundingSphere.centerX,
      buffers.boundingSphere.centerY,
      buffers.boundingSphere.centerZ,
    ),
    buffers.boundingSphere.radius,
  );

  const solidMat = new MeshLambertMaterial({
    vertexColors: true,
    side: DoubleSide,
  });
  const solidMesh = new Mesh(solidGeo, solidMat);
  solidMesh.renderOrder = 5;

  const normalOutlineGeo = new BufferGeometry();
  normalOutlineGeo.setAttribute(
    "position",
    new BufferAttribute(buffers.normalOutlinePositions, 3),
  );
  const normalOutlineMat = new LineBasicMaterial({
    color: 0x52525b,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  const normalOutlines = new LineSegments(normalOutlineGeo, normalOutlineMat);
  normalOutlines.renderOrder = 6;

  // 발견된 탐사 가능 일반 건물 정착 윤곽선 (무채색 헤어라인, 사전 할당 동적 VBO)
  const INITIAL_DISCOVERED_OUTLINE_VERTICES = 1024;
  let discoveredOutlineCapacityVertices = INITIAL_DISCOVERED_OUTLINE_VERTICES;
  let discoveredOutlinePosArray = new Float32Array(
    discoveredOutlineCapacityVertices * 3,
  );
  let discoveredOutlinePosAttr = new BufferAttribute(
    discoveredOutlinePosArray,
    3,
  );
  discoveredOutlinePosAttr.setUsage(DynamicDrawUsage);
  let discoveredOutlineFloatCount = 0;

  const discoveredOutlineGeo = new BufferGeometry();
  discoveredOutlineGeo.setAttribute("position", discoveredOutlinePosAttr);
  discoveredOutlineGeo.setDrawRange(0, 0);

  const ensureDiscoveredOutlineCapacity = (
    neededVertices: number,
    preserveExisting: boolean,
  ): boolean => {
    if (neededVertices <= discoveredOutlineCapacityVertices) return false;
    let nextCapacity = discoveredOutlineCapacityVertices;
    while (nextCapacity < neededVertices) {
      nextCapacity *= 2;
    }
    const nextArray = new Float32Array(nextCapacity * 3);
    if (preserveExisting && discoveredOutlineFloatCount > 0) {
      nextArray.set(
        discoveredOutlinePosArray.subarray(0, discoveredOutlineFloatCount),
        0,
      );
    }
    discoveredOutlineCapacityVertices = nextCapacity;
    discoveredOutlinePosArray = nextArray;
    discoveredOutlinePosAttr = new BufferAttribute(
      discoveredOutlinePosArray,
      3,
    );
    discoveredOutlinePosAttr.setUsage(DynamicDrawUsage);
    discoveredOutlineGeo.setAttribute("position", discoveredOutlinePosAttr);
    return true;
  };

  const discoveredOutlineMat = new LineBasicMaterial({
    color: 0xa1a1aa,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const discoveredOutlines = new LineSegments(
    discoveredOutlineGeo,
    discoveredOutlineMat,
  );
  discoveredOutlines.visible = false;
  discoveredOutlines.frustumCulled = false;
  discoveredOutlines.renderOrder = 7;

  // 스캔 파동 통과 순간 옥상 윤곽선 단발 핑 (1 드로우콜, 버텍스별 알파 감쇠)
  const INITIAL_PING_VERTICES = 256;
  let pingCapacityVertices = INITIAL_PING_VERTICES;
  let pingPosArray = new Float32Array(pingCapacityVertices * 3);
  let pingAlphaArray = new Float32Array(pingCapacityVertices);
  let pingPosAttr = new BufferAttribute(pingPosArray, 3);
  pingPosAttr.setUsage(DynamicDrawUsage);
  let pingAlphaAttr = new BufferAttribute(pingAlphaArray, 1);
  pingAlphaAttr.setUsage(DynamicDrawUsage);

  const pingGeo = new BufferGeometry();
  pingGeo.setAttribute("position", pingPosAttr);
  pingGeo.setAttribute("aAlpha", pingAlphaAttr);
  pingGeo.setDrawRange(0, 0);

  const ensurePingCapacity = (neededVertices: number) => {
    if (neededVertices <= pingCapacityVertices) return;
    let nextCapacity = pingCapacityVertices;
    while (nextCapacity < neededVertices) {
      nextCapacity *= 2;
    }
    pingCapacityVertices = nextCapacity;
    pingPosArray = new Float32Array(pingCapacityVertices * 3);
    pingAlphaArray = new Float32Array(pingCapacityVertices);
    pingPosAttr = new BufferAttribute(pingPosArray, 3);
    pingPosAttr.setUsage(DynamicDrawUsage);
    pingAlphaAttr = new BufferAttribute(pingAlphaArray, 1);
    pingAlphaAttr.setUsage(DynamicDrawUsage);
    pingGeo.setAttribute("position", pingPosAttr);
    pingGeo.setAttribute("aAlpha", pingAlphaAttr);
  };
  const pingMat = new ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    vertexShader: `
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        gl_FragColor = vec4(0.98, 0.98, 0.98, vAlpha);
      }
    `,
  });
  const pingLines = new LineSegments(pingGeo, pingMat);
  pingLines.visible = false;
  pingLines.frustumCulled = false;
  pingLines.renderOrder = 9;

  const specialOutlineGeo = new BufferGeometry();
  specialOutlineGeo.setAttribute(
    "position",
    new BufferAttribute(buffers.specialOutlinePositions, 3),
  );
  const specialOutlineMat = new LineBasicMaterial({
    color: 0xfafafa,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const specialOutlines = new LineSegments(
    specialOutlineGeo,
    specialOutlineMat,
  );
  specialOutlines.renderOrder = 8;

  const INITIAL_XRAY_VERTICES = 256;
  let xrayCapacityVertices = INITIAL_XRAY_VERTICES;
  let xrayPosArray = new Float32Array(xrayCapacityVertices * 3);
  let xrayPosAttr = new BufferAttribute(xrayPosArray, 3);
  xrayPosAttr.setUsage(DynamicDrawUsage);

  const xrayGeo = new BufferGeometry();
  xrayGeo.setAttribute("position", xrayPosAttr);
  xrayGeo.setDrawRange(0, 0);

  const ensureXRayCapacity = (neededVertices: number) => {
    if (neededVertices <= xrayCapacityVertices) return;
    let nextCapacity = xrayCapacityVertices;
    while (nextCapacity < neededVertices) {
      nextCapacity *= 2;
    }
    xrayCapacityVertices = nextCapacity;
    xrayPosArray = new Float32Array(xrayCapacityVertices * 3);
    xrayPosAttr = new BufferAttribute(xrayPosArray, 3);
    xrayPosAttr.setUsage(DynamicDrawUsage);
    xrayGeo.setAttribute("position", xrayPosAttr);
  };

  const xrayMat = new LineBasicMaterial({
    color: 0xfafafa,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  const xrayLines = new LineSegments(xrayGeo, xrayMat);
  xrayLines.visible = false;
  xrayLines.frustumCulled = false;
  xrayLines.renderOrder = 12;

  const group = new Group();
  group.add(
    solidMesh,
    normalOutlines,
    discoveredOutlines,
    specialOutlines,
    pingLines,
    xrayLines,
  );

  const {
    roofFlags,
    topWallFlags,
    vertexStarts,
    vertexCounts,
    isSpecialFlags,
    extrudedHeights,
    outlineSegments,
    outlineStarts,
    outlineLengths,
  } = buffers;

  let buildingInputById: ReadonlyMap<number, BuildingGeometryInput> | null =
    buildings instanceof Map ? buildings : null;
  const xrayEdgesCache = new Map<number, Float32Array>();

  const getLazyXRayEdges = (buildingId: number): Float32Array | null => {
    const cached = xrayEdgesCache.get(buildingId);
    if (cached !== undefined) {
      return cached.length > 0 ? cached : null;
    }
    if (!buildingInputById) {
      const map = new Map<number, BuildingGeometryInput>();
      for (const b of buildings as readonly BuildingGeometryInput[]) {
        map.set(b.id, b);
      }
      buildingInputById = map;
    }
    const building = buildingInputById.get(buildingId);
    if (!building) {
      return null;
    }
    const computed = computeBuildingXRayEdges(
      building.coordinates,
      building.extrudedHeight,
    );
    xrayEdgesCache.set(buildingId, computed);
    return computed.length > 0 ? computed : null;
  };

  const isSpecialBuilding = (buildingId: number): boolean => {
    const idx = buildingIndexById.get(buildingId);
    return idx !== undefined && isSpecialFlags[idx] === 1;
  };

  const getOutlineSegmentView = (buildingId: number): Float32Array | null => {
    const idx = buildingIndexById.get(buildingId);
    if (idx === undefined) return null;
    const len = outlineLengths[idx]!;
    if (len === 0) return null;
    const start = outlineStarts[idx]!;
    return outlineSegments.subarray(start, start + len);
  };

  let lastDimmedIds = new Set<number>();
  let lastDiscoveredIds = new Set<number>();
  const activePings = new Map<number, number>(); // buildingId -> startTimeMs

  type TintState = "normal" | "discovered" | "dimmed";
  const applyBuildingColor = (
    buildingId: number,
    state: TintState,
  ): BuildingVertexRange | undefined => {
    const bIdx = buildingIndexById.get(buildingId);
    if (bIdx === undefined) return undefined;
    const startVertex = vertexStarts[bIdx]!;
    const vertexCount = vertexCounts[bIdx]!;
    const isSpecial = isSpecialFlags[bIdx] === 1;
    const roofC =
      state === "dimmed"
        ? COLOR_DIMMED_ROOF
        : isSpecial
          ? COLOR_SPECIAL_ROOF
          : state === "discovered"
            ? COLOR_DISCOVERED_ROOF
            : COLOR_NORMAL_ROOF;
    const topWallC =
      state === "dimmed"
        ? COLOR_DIMMED_WALL_TOP
        : isSpecial
          ? COLOR_SPECIAL_WALL_TOP
          : state === "discovered"
            ? COLOR_DISCOVERED_WALL_TOP
            : COLOR_NORMAL_WALL_TOP;
    const bottomWallC =
      state === "dimmed"
        ? COLOR_DIMMED_WALL_BOTTOM
        : isSpecial
          ? COLOR_SPECIAL_WALL_BOTTOM
          : state === "discovered"
            ? COLOR_DISCOVERED_WALL_BOTTOM
            : COLOR_NORMAL_WALL_BOTTOM;

    const end = startVertex + vertexCount;
    for (let v = startVertex; v < end; v++) {
      const c = roofFlags[v] ? roofC : topWallFlags[v] ? topWallC : bottomWallC;
      const idx = v * 3;
      colorArray[idx] = c.r;
      colorArray[idx + 1] = c.g;
      colorArray[idx + 2] = c.b;
    }
    return { startVertex, vertexCount };
  };

  const appendDiscoveredOutlines = (addedIds: readonly number[]) => {
    let appendedFloats = 0;
    for (const id of addedIds) {
      const cached = getOutlineSegmentView(id);
      if (!cached || cached.length === 0) continue;
      appendedFloats += cached.length;
    }
    if (appendedFloats === 0) return;

    const appendFloatOffset = discoveredOutlineFloatCount;
    const nextFloatCount = appendFloatOffset + appendedFloats;
    const nextVertexCount = Math.floor(nextFloatCount / 3);
    const reallocated = ensureDiscoveredOutlineCapacity(nextVertexCount, true);

    let floatOffset = appendFloatOffset;
    for (const id of addedIds) {
      const cached = getOutlineSegmentView(id);
      if (!cached || cached.length === 0) continue;
      discoveredOutlinePosArray.set(cached, floatOffset);
      floatOffset += cached.length;
    }

    discoveredOutlineFloatCount = floatOffset;
    discoveredOutlineGeo.setDrawRange(0, Math.floor(floatOffset / 3));
    discoveredOutlinePosAttr.clearUpdateRanges();
    if (reallocated) {
      discoveredOutlinePosAttr.addUpdateRange(0, floatOffset);
    } else {
      discoveredOutlinePosAttr.addUpdateRange(
        appendFloatOffset,
        appendedFloats,
      );
    }
    discoveredOutlinePosAttr.needsUpdate = true;
    discoveredOutlines.visible = true;
  };

  const compactDiscoveredOutlines = () => {
    if (lastDiscoveredIds.size === 0) {
      discoveredOutlineFloatCount = 0;
      discoveredOutlineGeo.setDrawRange(0, 0);
      discoveredOutlines.visible = false;
      return;
    }

    let totalFloats = 0;
    for (const id of lastDiscoveredIds) {
      const cached = getOutlineSegmentView(id);
      if (!cached || cached.length === 0) continue;
      totalFloats += cached.length;
    }
    const totalVertices = Math.floor(totalFloats / 3);
    if (totalVertices === 0) {
      discoveredOutlineFloatCount = 0;
      discoveredOutlineGeo.setDrawRange(0, 0);
      discoveredOutlines.visible = false;
      return;
    }

    ensureDiscoveredOutlineCapacity(totalVertices, false);
    let floatOffset = 0;
    for (const id of lastDiscoveredIds) {
      const cached = getOutlineSegmentView(id);
      if (!cached || cached.length === 0) continue;
      discoveredOutlinePosArray.set(cached, floatOffset);
      floatOffset += cached.length;
    }

    discoveredOutlineFloatCount = floatOffset;
    discoveredOutlineGeo.setDrawRange(0, Math.floor(floatOffset / 3));
    discoveredOutlinePosAttr.clearUpdateRanges();
    discoveredOutlinePosAttr.addUpdateRange(0, floatOffset);
    discoveredOutlinePosAttr.needsUpdate = true;
    discoveredOutlines.visible = true;
  };

  const getState = (
    id: number,
    dimmedSet: ReadonlySet<number>,
    discoveredSet: ReadonlySet<number>,
  ): TintState => {
    if (dimmedSet.has(id)) return "dimmed";
    if (discoveredSet.has(id)) return "discovered";
    return "normal";
  };

  const updateTint = (
    lootedIds: ReadonlySet<number>,
    lockedIds: ReadonlySet<number>,
    inactiveIds?: ReadonlySet<number>,
    discoveredIds?: ReadonlySet<number>,
  ) => {
    const nextDimmed = new Set<number>();
    for (const id of lootedIds) nextDimmed.add(id);
    for (const id of lockedIds) nextDimmed.add(id);
    if (inactiveIds) {
      for (const id of inactiveIds) nextDimmed.add(id);
    }

    const nextDiscovered = new Set<number>();
    if (discoveredIds) {
      for (const id of discoveredIds) {
        if (isSpecialBuilding(id) || nextDimmed.has(id)) continue;
        nextDiscovered.add(id);
      }
    }

    const affected = new Set<number>();
    for (const id of lastDimmedIds) affected.add(id);
    for (const id of nextDimmed) affected.add(id);
    for (const id of lastDiscoveredIds) affected.add(id);
    for (const id of nextDiscovered) affected.add(id);

    let colorChanged = false;
    for (const id of affected) {
      const prevState = getState(id, lastDimmedIds, lastDiscoveredIds);
      const nextState = getState(id, nextDimmed, nextDiscovered);
      if (prevState !== nextState) {
        const range = applyBuildingColor(id, nextState);
        if (range) {
          if (!colorChanged) {
            colorAttr.clearUpdateRanges();
            colorChanged = true;
          }
          colorAttr.addUpdateRange(
            range.startVertex * 3,
            range.vertexCount * 3,
          );
        }
      }
    }

    let removedFromDiscovered = false;
    for (const id of lastDiscoveredIds) {
      if (!nextDiscovered.has(id)) {
        removedFromDiscovered = true;
        break;
      }
    }
    const addedToDiscovered: number[] = [];
    if (!removedFromDiscovered) {
      for (const id of nextDiscovered) {
        if (!lastDiscoveredIds.has(id)) {
          addedToDiscovered.push(id);
        }
      }
    }

    lastDimmedIds = nextDimmed;
    lastDiscoveredIds = nextDiscovered;

    if (colorChanged) {
      colorAttr.needsUpdate = true;
    }
    if (removedFromDiscovered) {
      compactDiscoveredOutlines();
    } else if (addedToDiscovered.length > 0) {
      appendDiscoveredOutlines(addedToDiscovered);
    }
  };

  const markDimmed = (buildingIds: readonly number[]) => {
    let colorChanged = false;
    let discoveredChanged = false;
    for (const id of buildingIds) {
      if (lastDimmedIds.has(id)) continue;
      const range = applyBuildingColor(id, "dimmed");
      lastDimmedIds.add(id);
      if (range) {
        if (!colorChanged) {
          colorAttr.clearUpdateRanges();
          colorChanged = true;
        }
        colorAttr.addUpdateRange(range.startVertex * 3, range.vertexCount * 3);
      }
      if (lastDiscoveredIds.delete(id)) {
        discoveredChanged = true;
      }
    }
    if (colorChanged) {
      colorAttr.needsUpdate = true;
    }
    if (discoveredChanged) {
      compactDiscoveredOutlines();
    }
  };

  const markDiscoveredBatch = (buildingIds: readonly number[]) => {
    let colorChanged = false;
    const newlyDiscovered: number[] = [];
    for (const id of buildingIds) {
      if (isSpecialBuilding(id) || lastDimmedIds.has(id)) continue;
      if (lastDiscoveredIds.has(id)) continue;
      lastDiscoveredIds.add(id);
      newlyDiscovered.push(id);
      const range = applyBuildingColor(id, "discovered");
      if (range) {
        if (!colorChanged) {
          colorAttr.clearUpdateRanges();
          colorChanged = true;
        }
        colorAttr.addUpdateRange(range.startVertex * 3, range.vertexCount * 3);
      }
    }
    if (colorChanged) {
      colorAttr.needsUpdate = true;
    }
    if (newlyDiscovered.length > 0) {
      appendDiscoveredOutlines(newlyDiscovered);
    }
  };

  const markDiscovered = (buildingId: number) => {
    markDiscoveredBatch([buildingId]);
  };

  const triggerRevealPing = (buildingId: number, nowMs: number) => {
    if (isSpecialBuilding(buildingId) || !getOutlineSegmentView(buildingId))
      return;
    activePings.set(buildingId, nowMs);
  };

  const updateRevealPings = (nowMs: number): boolean => {
    if (activePings.size === 0) {
      pingGeo.setDrawRange(0, 0);
      pingLines.visible = false;
      return false;
    }

    let totalVertices = 0;
    for (const [id, startedAt] of activePings) {
      const elapsed = nowMs - startedAt;
      if (elapsed >= REVEAL_PING_DURATION_MS) {
        activePings.delete(id);
        continue;
      }
      const cached = getOutlineSegmentView(id);
      if (!cached || cached.length < 3) {
        activePings.delete(id);
        continue;
      }
      totalVertices += Math.floor(cached.length / 3);
    }

    if (totalVertices === 0) {
      pingGeo.setDrawRange(0, 0);
      pingLines.visible = false;
      return false;
    }

    ensurePingCapacity(totalVertices);

    let vertexOffset = 0;
    for (const [id, startedAt] of activePings) {
      const cached = getOutlineSegmentView(id);
      if (!cached) continue;
      const elapsed = nowMs - startedAt;
      const t = Math.max(0, Math.min(1, elapsed / REVEAL_PING_DURATION_MS));
      // 네온/점멸 없이 #fafafa 0.85에서 0으로 부드럽게 감쇠 (정착 #a1a1aa 윤곽과 자연스럽게 합류)
      const alpha = 0.85 * Math.pow(1 - t, 1.6);
      const len = cached.length;
      for (let i = 0; i + 2 < len; i += 3) {
        const posIdx = vertexOffset * 3;
        pingPosArray[posIdx] = cached[i]!;
        pingPosArray[posIdx + 1] = cached[i + 1]! + 0.04;
        pingPosArray[posIdx + 2] = cached[i + 2]!;
        pingAlphaArray[vertexOffset] = alpha;
        vertexOffset += 1;
      }
    }

    pingGeo.setDrawRange(0, vertexOffset);
    pingPosAttr.needsUpdate = true;
    pingAlphaAttr.needsUpdate = true;
    pingLines.visible = true;
    return activePings.size > 0;
  };

  const clearRevealPings = () => {
    activePings.clear();
    pingGeo.setDrawRange(0, 0);
    pingLines.visible = false;
  };

  let lastXRayIds = new Set<number>();
  const setCombatXRayBuildings = (buildingIds: ReadonlySet<number>) => {
    if (lastXRayIds.size === buildingIds.size) {
      let identical = true;
      for (const id of buildingIds) {
        if (!lastXRayIds.has(id)) {
          identical = false;
          break;
        }
      }
      if (identical) return;
    }

    positionAttr.clearUpdateRanges();
    let posChanged = false;
    // Restore previously flattened buildings using extrudedHeight & roof/topWall flags
    for (const id of lastXRayIds) {
      if (buildingIds.has(id)) continue;
      const bIdx = buildingIndexById.get(id);
      if (bIdx === undefined) continue;
      const startVertex = vertexStarts[bIdx]!;
      const vertexCount = vertexCounts[bIdx]!;
      const h = extrudedHeights[bIdx]!;
      const endVertex = startVertex + vertexCount;
      for (let v = startVertex; v < endVertex; v++) {
        positionArray[v * 3 + 1] = roofFlags[v] || topWallFlags[v] ? h : 0;
      }
      positionAttr.addUpdateRange(startVertex * 3, vertexCount * 3);
      posChanged = true;
    }

    // Flatten newly occluded buildings into ground level
    for (const id of buildingIds) {
      if (lastXRayIds.has(id)) continue;
      const bIdx = buildingIndexById.get(id);
      if (bIdx === undefined) continue;
      const startVertex = vertexStarts[bIdx]!;
      const vertexCount = vertexCounts[bIdx]!;
      const offset = startVertex * 3;
      const count = vertexCount * 3;
      const end = offset + count;
      for (let i = offset; i < end; i += 3) {
        positionArray[i + 1] = 0.01;
      }
      positionAttr.addUpdateRange(offset, count);
      posChanged = true;
    }

    lastXRayIds = new Set(buildingIds);
    if (posChanged) {
      positionAttr.needsUpdate = true;
    }

    if (lastXRayIds.size === 0) {
      xrayGeo.setDrawRange(0, 0);
      xrayLines.visible = false;
      return;
    }

    let totalFloats = 0;
    for (const id of lastXRayIds) {
      const edges = getLazyXRayEdges(id);
      if (!edges) continue;
      totalFloats += edges.length;
    }
    const totalVertices = Math.floor(totalFloats / 3);
    if (totalVertices === 0) {
      xrayGeo.setDrawRange(0, 0);
      xrayLines.visible = false;
      return;
    }

    ensureXRayCapacity(totalVertices);
    let floatOffset = 0;
    for (const id of lastXRayIds) {
      const edges = getLazyXRayEdges(id);
      if (!edges || edges.length === 0) continue;
      xrayPosArray.set(edges, floatOffset);
      floatOffset += edges.length;
    }
    xrayGeo.setDrawRange(0, totalVertices);
    xrayPosAttr.clearUpdateRanges();
    xrayPosAttr.addUpdateRange(0, floatOffset);
    xrayPosAttr.needsUpdate = true;
    xrayLines.visible = true;
  };

  const dispose = () => {
    clearRevealPings();
    solidGeo.dispose();
    solidMat.dispose();
    normalOutlineGeo.dispose();
    normalOutlineMat.dispose();
    discoveredOutlineGeo.dispose();
    discoveredOutlineMat.dispose();
    pingGeo.dispose();
    pingMat.dispose();
    specialOutlineGeo.dispose();
    specialOutlineMat.dispose();
    xrayGeo.dispose();
    xrayMat.dispose();
  };

  return {
    group,
    solidMesh,
    normalOutlines,
    discoveredOutlines,
    specialOutlines,
    updateTint,
    markDimmed,
    markDiscovered,
    markDiscoveredBatch,
    triggerRevealPing,
    updateRevealPings,
    hasActiveRevealPings: () => activePings.size > 0,
    clearRevealPings,
    setCombatXRayBuildings,
    dispose,
  };
}

export function buildBuildingsResources(
  buildings: readonly Building3D[],
): BuildingsResources {
  const buffers = computeBuildingsGeometryBuffers(buildings);
  return assembleBuildingsResources(buffers, buildings);
}

export interface LockdownWarningOverlay {
  mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  updateBuildings: (warningBuildings: readonly Building3D[]) => boolean;
  setPulseAlpha: (alpha: number) => void;
  dispose: () => void;
}

export function buildLockdownWarningOverlay(): LockdownWarningOverlay {
  const geo = new BufferGeometry();
  const mat = new MeshBasicMaterial({
    color: 0x050507,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new Mesh(geo, mat);
  mesh.visible = false;
  mesh.renderOrder = 8;

  let lastSignature = "";

  const updateBuildings = (
    warningBuildings: readonly Building3D[],
  ): boolean => {
    if (warningBuildings.length === 0) {
      lastSignature = "";
      mesh.visible = false;
      return false;
    }
    const nextSignature = warningBuildings
      .map((b) => b.id)
      .sort((a, b) => a - b)
      .join(",");
    if (nextSignature === lastSignature) {
      return mesh.visible;
    }
    lastSignature = nextSignature;

    const positions: number[] = [];
    for (const b of warningBuildings) {
      if (b.coordinates.length < 3) continue;
      const pts = ensureOutwardWinding(b.coordinates);
      const y = b.extrudedHeight + 0.15;
      const contour = pts.map((p) => new Vector2(p.x, p.y));
      const tris = ShapeUtils.triangulateShape(contour, []);
      for (const tri of tris) {
        const a = pts[tri[0]!];
        const c1 = pts[tri[1]!];
        const c2 = pts[tri[2]!];
        if (!a || !c1 || !c2) continue;
        const crossY =
          (c1.y - a.y) * (c2.x - a.x) - (c1.x - a.x) * (c2.y - a.y);
        if (crossY >= 0) {
          positions.push(a.x, y, a.y, c1.x, y, c1.y, c2.x, y, c2.y);
        } else {
          positions.push(a.x, y, a.y, c2.x, y, c2.y, c1.x, y, c1.y);
        }
      }
      for (let i = 0; i < pts.length; i++) {
        const p1 = pts[i]!;
        const p2 = pts[(i + 1) % pts.length]!;
        positions.push(
          p1.x,
          0,
          p1.y,
          p2.x,
          0,
          p2.y,
          p2.x,
          y,
          p2.y,
          p1.x,
          0,
          p1.y,
          p2.x,
          y,
          p2.y,
          p1.x,
          y,
          p1.y,
        );
      }
    }
    geo.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(positions), 3),
    );
    geo.computeBoundingSphere();
    mesh.visible = positions.length > 0;
    return mesh.visible;
  };

  const setPulseAlpha = (alpha: number) => {
    mat.opacity = alpha;
  };

  const dispose = () => {
    lastSignature = "";
    geo.dispose();
    mat.dispose();
  };

  return { mesh, updateBuildings, setPulseAlpha, dispose };
}

export interface HoverBuildingOverlay {
  group: Group;
  setBuilding: (building: Building3D | null, isLocked: boolean) => void;
  clear: () => void;
  dispose: () => void;
}

export function buildHoverBuildingOverlay(): HoverBuildingOverlay {
  const fillGeo = new BufferGeometry();
  const fillMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: DoubleSide,
  });
  const fillMesh = new Mesh(fillGeo, fillMat);
  fillMesh.renderOrder = 10;

  const lineGeo = new BufferGeometry();
  const lineMat = new LineBasicMaterial({
    color: 0xfafafa,
    transparent: true,
    opacity: 1,
    depthWrite: false,
  });
  const lineMesh = new LineSegments(lineGeo, lineMat);
  lineMesh.renderOrder = 11;

  const group = new Group();
  group.visible = false;
  group.add(fillMesh, lineMesh);

  const MAX_HOVER_GEOMETRY_CACHE_SIZE = 128;
  const geometryCache = new Map<
    number,
    { fillPositions: Float32Array; linePositions: Float32Array }
  >();

  let currentId: number | null = null;
  let uploadedId: number | null = null;
  let currentLocked = false;

  const getCachedGeometryData = (building: Building3D) => {
    const cached = geometryCache.get(building.id);
    if (cached) {
      // LRU 갱신
      geometryCache.delete(building.id);
      geometryCache.set(building.id, cached);
      return cached;
    }

    const pts = ensureOutwardWinding(building.coordinates);
    const h = building.extrudedHeight + 0.22;
    const fillPositions: number[] = [];
    const linePositions: number[] = [];

    const contour = pts.map((p) => new Vector2(p.x, p.y));
    const tris = ShapeUtils.triangulateShape(contour, []);
    for (const tri of tris) {
      const a = pts[tri[0]!];
      const c1 = pts[tri[1]!];
      const c2 = pts[tri[2]!];
      if (!a || !c1 || !c2) continue;
      fillPositions.push(a.x, h, a.y, c1.x, h, c1.y, c2.x, h, c2.y);
    }

    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i]!;
      const p2 = pts[(i + 1) % pts.length]!;
      fillPositions.push(
        p1.x,
        0,
        p1.y,
        p2.x,
        0,
        p2.y,
        p2.x,
        h,
        p2.y,
        p1.x,
        0,
        p1.y,
        p2.x,
        h,
        p2.y,
        p1.x,
        h,
        p1.y,
      );
      linePositions.push(p1.x, h, p1.y, p2.x, h, p2.y);
    }

    const entry = {
      fillPositions: new Float32Array(fillPositions),
      linePositions: new Float32Array(linePositions),
    };
    geometryCache.set(building.id, entry);
    if (geometryCache.size > MAX_HOVER_GEOMETRY_CACHE_SIZE) {
      const oldestKey = geometryCache.keys().next().value;
      if (oldestKey !== undefined) {
        geometryCache.delete(oldestKey);
      }
    }
    return entry;
  };

  const clear = () => {
    currentId = null;
    group.visible = false;
  };

  const setBuilding = (building: Building3D | null, isLocked: boolean) => {
    if (!building || building.coordinates.length < 3) {
      clear();
      return;
    }
    if (
      currentId === building.id &&
      currentLocked === isLocked &&
      group.visible
    ) {
      return;
    }
    currentId = building.id;
    currentLocked = isLocked;

    if (uploadedId !== building.id) {
      const { fillPositions, linePositions } = getCachedGeometryData(building);
      fillGeo.setAttribute("position", new BufferAttribute(fillPositions, 3));
      fillGeo.computeBoundingSphere();
      lineGeo.setAttribute("position", new BufferAttribute(linePositions, 3));
      lineGeo.computeBoundingSphere();
      uploadedId = building.id;
    }

    // AGENTS.md / DESIGN.md: 일반 호버는 순백(#fafafa), 봉쇄 경고는 레드(#ff7162)
    if (isLocked) {
      fillMat.color.setHex(0xff7162);
      fillMat.opacity = 0.28;
      lineMat.color.setHex(0xff7162);
    } else {
      fillMat.color.setHex(0xffffff);
      fillMat.opacity = 0.16;
      lineMat.color.setHex(0xfafafa);
    }
    group.visible = true;
  };

  const dispose = () => {
    geometryCache.clear();
    currentId = null;
    uploadedId = null;
    fillGeo.dispose();
    fillMat.dispose();
    lineGeo.dispose();
    lineMat.dispose();
  };

  return { group, setBuilding, clear, dispose };
}

function appendRoadQuad(
  positions: number[],
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  halfWidth: number,
  y: number,
): void {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-5) return;
  const px = (-dz / len) * halfWidth;
  const pz = (dx / len) * halfWidth;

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
}

export interface RoadsResources {
  group: Group;
  dispose: () => void;
}

export function buildRoadsGroup(
  nodes: readonly RoadNode2D[],
  edges: readonly RoadEdge2D[],
): RoadsResources {
  const group = new Group();
  const configs: {
    type: RoadEdge2D["type"];
    width: number;
    color: number;
    opacity: number;
    y: number;
    renderOrder: number;
  }[] = [
    {
      type: "minor",
      width: 1.0,
      color: 0x6e6e78,
      opacity: 0.15,
      y: 0.06,
      renderOrder: 2,
    },
    {
      type: "major",
      width: 1.8,
      color: 0x9696a0,
      opacity: 0.22,
      y: 0.08,
      renderOrder: 3,
    },
    {
      type: "main",
      width: 2.8,
      color: 0xc8c8d2,
      opacity: 0.36,
      y: 0.1,
      renderOrder: 4,
    },
  ];

  const disposables: { dispose: () => void }[] = [];

  for (const cfg of configs) {
    const positions: number[] = [];
    const halfWidth = cfg.width * 0.5;
    for (const edge of edges) {
      if (edge.type !== cfg.type) continue;
      const start = nodes[edge.source];
      const end = nodes[edge.target];
      if (!start || !end) continue;
      appendRoadQuad(
        positions,
        start.x,
        start.y,
        end.x,
        end.y,
        halfWidth,
        cfg.y,
      );
    }
    if (positions.length === 0) continue;

    const geo = new BufferGeometry();
    geo.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(positions), 3),
    );
    geo.computeBoundingSphere();

    const mat = new MeshBasicMaterial({
      color: cfg.color,
      transparent: true,
      opacity: cfg.opacity,
      depthWrite: false,
      side: DoubleSide,
    });

    const mesh = new Mesh(geo, mat);
    mesh.renderOrder = cfg.renderOrder;
    group.add(mesh);
    disposables.push(geo, mat);
  }

  return {
    group,
    dispose: () => {
      for (const item of disposables) item.dispose();
    },
  };
}

export interface WaterResources {
  group: Group;
  dispose: () => void;
}

export function assembleWaterResources(
  buffers: WaterGeometryBuffers,
): WaterResources {
  const group = new Group();
  const disposables: { dispose: () => void }[] = [];

  if (buffers.fillPositions.length > 0 || buffers.linePositions.length > 0) {
    const fillGeo = new BufferGeometry();
    fillGeo.setAttribute(
      "position",
      new BufferAttribute(buffers.fillPositions, 3),
    );
    fillGeo.boundingSphere = new Sphere(
      new Vector3(
        buffers.boundingSphere.centerX,
        buffers.boundingSphere.centerY,
        buffers.boundingSphere.centerZ,
      ),
      buffers.boundingSphere.radius,
    );
    const fillMat = new MeshBasicMaterial({
      color: 0x1e1e20,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      side: DoubleSide,
    });
    const fillMesh = new Mesh(fillGeo, fillMat);
    fillMesh.renderOrder = 1;
    group.add(fillMesh);
    disposables.push(fillGeo, fillMat);

    const lineGeo = new BufferGeometry();
    lineGeo.setAttribute(
      "position",
      new BufferAttribute(buffers.linePositions, 3),
    );
    const lineMat = new LineBasicMaterial({
      color: 0x787880,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    const lineMesh = new LineSegments(lineGeo, lineMat);
    lineMesh.renderOrder = 1;
    group.add(lineMesh);
    disposables.push(lineGeo, lineMat);
  }

  return {
    group,
    dispose: () => {
      for (const item of disposables) item.dispose();
    },
  };
}

export function buildWaterMesh(water: readonly MapPoint[]): WaterResources {
  const buffers = computeWaterGeometryBuffers(water);
  return assembleWaterResources(buffers);
}

function createDiagonalHatchTexture(): CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = "#ff7162";
    ctx.lineWidth = 2.5;
    for (let offset = -size; offset < size * 2; offset += 16) {
      ctx.beginPath();
      ctx.moveTo(offset, 0);
      ctx.lineTo(offset + size, size);
      ctx.stroke();
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  return tex;
}

function createDistrictLabelSprite(text: string): {
  sprite: Sprite;
  texture: CanvasTexture;
  material: SpriteMaterial;
} {
  const font =
    '700 22px "JetBrains Mono", "SFMono-Regular", Consolas, monospace';
  const measureCanvas = document.createElement("canvas");
  const mctx = measureCanvas.getContext("2d");
  const paddingX = 20;
  const height = 44;
  let width = 180;
  if (mctx) {
    mctx.font = font;
    width = Math.max(
      80,
      Math.ceil(mctx.measureText(text).width) + paddingX * 2,
    );
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 6;
    ctx.strokeStyle = "#0a0a0c";
    ctx.strokeText(text, width / 2, height / 2);
    ctx.fillStyle = "#b0b7c4";
    ctx.fillText(text, width / 2, height / 2);
  }

  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;

  const material = new SpriteMaterial({
    map: texture,
    transparent: true,
    opacity: 0.68,
    depthTest: false,
    depthWrite: false,
  });

  const sprite = new Sprite(material);
  const worldHeight = 10;
  sprite.scale.set((width / height) * worldHeight, worldHeight, 1);
  sprite.renderOrder = 25;
  return { sprite, texture, material };
}

export interface DistrictsResources {
  group: Group;
  updateHighlight: (
    highlightedIds: readonly string[],
    visible: boolean,
  ) => void;
  updateLabelScale: (scaleMultiplier: number) => void;
  dispose: () => void;
}

export function buildDistrictsGroup(): DistrictsResources {
  const group = new Group();
  const disposables: { dispose: () => void }[] = [];

  // 1. 고위험 구역 빗금 폴리곤
  const hatchTex = createDiagonalHatchTexture();
  disposables.push(hatchTex);

  const highRiskPositions: number[] = [];
  const highRiskUvs: number[] = [];
  const uvScale = 0.04;
  for (const district of MAP_DISTRICTS) {
    if (!isHighRiskDistrict(district.id) || district.hull.length < 3) continue;
    const contour = district.hull.map((p) => new Vector2(p.x, p.y));
    const tris = ShapeUtils.triangulateShape(contour, []);
    for (const tri of tris) {
      const a = district.hull[tri[0]!];
      const b = district.hull[tri[1]!];
      const c = district.hull[tri[2]!];
      if (!a || !b || !c) continue;
      highRiskPositions.push(a.x, 0.04, a.y, b.x, 0.04, b.y, c.x, 0.04, c.y);
      highRiskUvs.push(
        a.x * uvScale,
        a.y * uvScale,
        b.x * uvScale,
        b.y * uvScale,
        c.x * uvScale,
        c.y * uvScale,
      );
    }
  }
  if (highRiskPositions.length > 0) {
    const hatchGeo = new BufferGeometry();
    hatchGeo.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(highRiskPositions), 3),
    );
    hatchGeo.setAttribute(
      "uv",
      new BufferAttribute(new Float32Array(highRiskUvs), 2),
    );
    const hatchMat = new MeshBasicMaterial({
      map: hatchTex,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: DoubleSide,
    });
    const hatchMesh = new Mesh(hatchGeo, hatchMat);
    hatchMesh.renderOrder = 1;
    group.add(hatchMesh);
    disposables.push(hatchGeo, hatchMat);
  }

  // 2. 구역 점선 경계
  const dashPositions: number[] = [];
  const drawnEdges = new Set<string>();
  for (const district of MAP_DISTRICTS) {
    const [first, ...rest] = district.hull;
    if (!first || rest.length < 2) continue;
    let start = first;
    for (const end of [...rest, first]) {
      const startKey = `${start.x},${start.y}`;
      const endKey = `${end.x},${end.y}`;
      const edgeKey =
        startKey < endKey ? `${startKey}:${endKey}` : `${endKey}:${startKey}`;
      if (!drawnEdges.has(edgeKey)) {
        dashPositions.push(start.x, 0.05, start.y, end.x, 0.05, end.y);
        drawnEdges.add(edgeKey);
      }
      start = end;
    }
  }
  if (dashPositions.length > 0) {
    const dashGeo = new BufferGeometry();
    dashGeo.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(dashPositions), 3),
    );
    const dashMat = new LineDashedMaterial({
      color: 0xa1a1aa,
      transparent: true,
      opacity: 0.3,
      dashSize: 4,
      gapSize: 7,
      depthWrite: false,
    });
    const dashLines = new LineSegments(dashGeo, dashMat);
    dashLines.computeLineDistances();
    dashLines.renderOrder = 3;
    group.add(dashLines);
    disposables.push(dashGeo, dashMat);
  }

  // 3. 구역 하이라이트 동적 레이어
  const highlightFillGeo = new BufferGeometry();
  const highlightFillMat = new MeshBasicMaterial({
    color: 0x85adff,
    transparent: true,
    opacity: 0.06,
    depthWrite: false,
    side: DoubleSide,
  });
  const highlightFillMesh = new Mesh(highlightFillGeo, highlightFillMat);
  highlightFillMesh.renderOrder = 4;

  const highlightLineGeo = new BufferGeometry();
  const highlightLineMat = new LineBasicMaterial({
    color: 0x85adff,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const highlightLineMesh = new LineSegments(
    highlightLineGeo,
    highlightLineMat,
  );
  highlightLineMesh.renderOrder = 5;

  group.add(highlightFillMesh, highlightLineMesh);
  disposables.push(
    highlightFillGeo,
    highlightFillMat,
    highlightLineGeo,
    highlightLineMat,
  );

  // 4. 구역 지명 빌보드 스프라이트
  const labelEntries = new Map<
    string,
    { sprite: Sprite; baseWidth: number; baseHeight: number }
  >();
  for (const district of MAP_DISTRICTS) {
    const { sprite, texture, material } = createDistrictLabelSprite(
      district.name,
    );
    sprite.position.set(district.labelX, 18, district.labelY);
    group.add(sprite);
    labelEntries.set(district.id, {
      sprite,
      baseWidth: sprite.scale.x,
      baseHeight: sprite.scale.y,
    });
    disposables.push(texture, material);
  }

  const districtGeometryCache = new Map<
    string,
    { fill: readonly number[]; line: readonly number[] }
  >();
  let lastVisible: boolean | null = null;
  let lastHighlightedKey: string | null = null;

  const getDistrictHighlightGeometry = (
    district: (typeof MAP_DISTRICTS)[number],
  ) => {
    const cached = districtGeometryCache.get(district.id);
    if (cached) return cached;

    const fill: number[] = [];
    const line: number[] = [];
    const contour = district.hull.map((p) => new Vector2(p.x, p.y));
    const tris = ShapeUtils.triangulateShape(contour, []);
    for (const tri of tris) {
      const a = district.hull[tri[0]!];
      const b = district.hull[tri[1]!];
      const c = district.hull[tri[2]!];
      if (!a || !b || !c) continue;
      fill.push(a.x, 0.055, a.y, b.x, 0.055, b.y, c.x, 0.055, c.y);
    }

    for (let i = 0; i < district.hull.length; i++) {
      const p1 = district.hull[i]!;
      const p2 = district.hull[(i + 1) % district.hull.length]!;
      line.push(p1.x, 0.07, p1.y, p2.x, 0.07, p2.y);
    }

    const entry = { fill, line };
    districtGeometryCache.set(district.id, entry);
    return entry;
  };

  const updateHighlight = (
    highlightedIds: readonly string[],
    visible: boolean,
  ) => {
    const highlightedSet = new Set(highlightedIds);
    const nextKey = Array.from(highlightedSet).sort().join("\u001f");
    if (lastVisible === visible && lastHighlightedKey === nextKey) {
      return;
    }
    lastVisible = visible;
    lastHighlightedKey = nextKey;

    highlightFillMesh.visible = visible;
    highlightLineMesh.visible = visible;

    const fillPositions: number[] = [];
    const linePositions: number[] = [];

    for (const district of MAP_DISTRICTS) {
      const isHighlighted = highlightedSet.has(district.id);
      const entry = labelEntries.get(district.id);
      if (entry) {
        entry.sprite.visible = visible;
        entry.sprite.material.opacity = isHighlighted ? 1 : 0.65;
      }
      if (!visible || !isHighlighted || district.hull.length < 3) continue;

      const geom = getDistrictHighlightGeometry(district);
      for (const v of geom.fill) {
        fillPositions.push(v);
      }
      for (const v of geom.line) {
        linePositions.push(v);
      }
    }

    highlightFillGeo.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(fillPositions), 3),
    );
    highlightLineGeo.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(linePositions), 3),
    );
    highlightFillMesh.visible = visible && fillPositions.length > 0;
    highlightLineMesh.visible = visible && linePositions.length > 0;
  };

  const updateLabelScale = (scaleMultiplier: number) => {
    const clamped = Math.max(0.75, Math.min(3.5, scaleMultiplier));
    for (const entry of labelEntries.values()) {
      entry.sprite.scale.set(
        entry.baseWidth * clamped,
        entry.baseHeight * clamped,
        1,
      );
    }
  };

  return {
    group,
    updateHighlight,
    updateLabelScale,
    dispose: () => {
      districtGeometryCache.clear();
      lastVisible = null;
      lastHighlightedKey = null;
      for (const item of disposables) item.dispose();
    },
  };
}

export interface NodesInstancedResources {
  mesh: InstancedMesh;
  dispose: () => void;
}

export function buildNodesInstancedMesh(
  nodes: readonly RoadNode2D[],
  radius = 3.2,
): NodesInstancedResources {
  // 간단한 10각형 원판 지오메트리 (1,131개 인스턴스 드로우콜 1회)
  const segments = 10;
  const positions: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a1 = (i / segments) * Math.PI * 2;
    const a2 = ((i + 1) / segments) * Math.PI * 2;
    positions.push(
      0,
      0,
      0,
      Math.cos(a1) * radius,
      0,
      Math.sin(a1) * radius,
      Math.cos(a2) * radius,
      0,
      Math.sin(a2) * radius,
    );
  }
  const geo = new BufferGeometry();
  geo.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions), 3),
  );
  const mat = new MeshBasicMaterial({
    color: 0x8e95a5,
    side: DoubleSide,
    depthWrite: false,
  });

  const mesh = new InstancedMesh(geo, mat, nodes.length);
  const matrix = new Matrix4();
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    matrix.makeTranslation(n.x, 0.14, n.y);
    mesh.setMatrixAt(i, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.visible = false;
  mesh.renderOrder = 6;

  return {
    mesh,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

function pointInPolygon2D(
  x: number,
  y: number,
  polygon: readonly MapPoint[],
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i]!.x;
    const yi = polygon[i]!.y;
    const xj = polygon[j]!.x;
    const yj = polygon[j]!.y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

const topPlane = new Plane(new Vector3(0, 1, 0), -MAX_EXTRUDED_HEIGHT);
const zeroPlane = new Plane(new Vector3(0, 1, 0), 0);
const rayTopHit = new Vector3();
const rayZeroHit = new Vector3();
const tempTriA = new Vector3();
const tempTriB = new Vector3();
const tempTriC = new Vector3();
const tempIntersect = new Vector3();

/**
 * R-Tree로 레이의 XZ 수평 투영과 겹치는 소수의 건물 후보만 추린 뒤,
 * 옥상 평면 및 각 외벽 쿼드와 레이의 정확한 3D 교차 거리(t)를 계산한다.
 */
export function raycastBuildingPrism(
  raycaster: Raycaster,
  buildingsRTree: Parameters<typeof searchRTreeIndex<Building3D>>[0],
  isExcluded?: (building: Building3D) => boolean,
): Building3D | null {
  const ray = raycaster.ray;
  const hitTop = ray.intersectPlane(topPlane, rayTopHit);
  const hitZero = ray.intersectPlane(zeroPlane, rayZeroHit);
  if (!hitZero) return null;

  const startX = hitTop ? hitTop.x : ray.origin.x;
  const startZ = hitTop ? hitTop.z : ray.origin.z;

  const minX = Math.min(startX, hitZero.x) - 1;
  const maxX = Math.max(startX, hitZero.x) + 1;
  const minY = Math.min(startZ, hitZero.z) - 1;
  const maxY = Math.max(startZ, hitZero.z) + 1;

  const candidates = searchRTreeIndex<Building3D>(buildingsRTree, {
    minX,
    minY,
    maxX,
    maxY,
  }).results;

  let closestBuilding: Building3D | null = null;
  let closestDist = Infinity;

  for (const b of candidates) {
    if (isExcluded?.(b)) continue;
    const pts = b.coordinates;
    if (pts.length < 3) continue;
    const h = b.extrudedHeight;

    // 1. 옥상 평면(Y = h) 교차 검사
    if (Math.abs(ray.direction.y) > 1e-6) {
      const t = (h - ray.origin.y) / ray.direction.y;
      if (t >= 0 && t < closestDist) {
        const hx = ray.origin.x + ray.direction.x * t;
        const hz = ray.origin.z + ray.direction.z * t;
        if (pointInPolygon2D(hx, hz, pts)) {
          closestDist = t;
          closestBuilding = b;
        }
      }
    }

    // 2. 외벽 쿼드 교차 검사
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i]!;
      const p2 = pts[(i + 1) % pts.length]!;
      tempTriA.set(p1.x, 0, p1.y);
      tempTriB.set(p2.x, 0, p2.y);
      tempTriC.set(p2.x, h, p2.y);
      if (
        ray.intersectTriangle(
          tempTriA,
          tempTriB,
          tempTriC,
          false,
          tempIntersect,
        )
      ) {
        const dist = ray.origin.distanceTo(tempIntersect);
        if (dist < closestDist) {
          closestDist = dist;
          closestBuilding = b;
        }
      }
      tempTriB.set(p2.x, h, p2.y);
      tempTriC.set(p1.x, h, p1.y);
      if (
        ray.intersectTriangle(
          tempTriA,
          tempTriB,
          tempTriC,
          false,
          tempIntersect,
        )
      ) {
        const dist = ray.origin.distanceTo(tempIntersect);
        if (dist < closestDist) {
          closestDist = dist;
          closestBuilding = b;
        }
      }
    }
  }

  return closestBuilding;
}
