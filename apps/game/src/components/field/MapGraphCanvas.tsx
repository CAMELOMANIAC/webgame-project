import type { UseMutationResult } from "@tanstack/react-query";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type BattleLog,
  BUILDING_SCAN_RADIUS,
  classifyPathSegmentRisk,
  getBuildingDistrict,
  getRecipeById,
  isBuildingLockedDown,
  type MapBuilding,
  type MapPoint,
  type PathSegmentRisk,
  type RaidPathRiskResult,
  resolveBuildingMaxCraftTier,
} from "@webgame/types";
import { getDefaultStore, useAtom, useAtomValue, useSetAtom } from "jotai";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
} from "three";

import compass from "@/assets/compass.svg";
import { selectedUserIdAtom } from "@/atoms/authAtom";
import {
  combatForegroundSignalAtom,
  combatPlaybackRateAtom,
  selectedCombatantIdAtom,
} from "@/atoms/battleLayoutAtom";
import { battleLogAtom } from "@/atoms/globalAtom";
import {
  pendingNavigationAtom,
  pendingNavigationKey,
} from "@/atoms/pendingNavigationAtom";
import {
  currentNodeIdAtom,
  enemyNoiseSignalsAtom,
  focusPlayerTriggerAtom,
  focusRouteTargetAtom,
  followPlayerAtom,
  highlightedDistrictIdsAtom,
  isInventoryDirtyAtom,
  isNavigatingAtom,
  navigationProgressAtom,
  navigationStartTimeAtom,
  pendingInitialScanRaidIdAtom,
  pinnedRecipeIdAtom,
  playerCoordsAtom,
  playerRotationAtom,
  raidNoiseState,
  raidOutroAtom,
  requestedBuildingIdAtom,
  requestedNodeIdAtom,
  shortestPathAtom,
  startNavigationTriggerAtom,
  targetBuildingIdAtom,
  targetNodeIdAtom,
} from "@/atoms/raidAtom";
import { WebGLFallbackCard } from "@/components/common/WebGLFallbackCard";
import { API_BASE_URL, apiFetch } from "@/utils/api";
import {
  characterKey,
  type SerializedLoadoutSlots,
  serializeLoadoutSlots,
} from "@/utils/characterData";
import {
  applyCombatCamera,
  COMBAT_FOG_COLOR,
  computeBaseCombatCameraXZ,
  computeCombatFogDensity,
  createCombatViewTransition,
  restoreMapCameraProjection,
} from "@/utils/combat3d/combatCamera";
import { CombatScene3DController } from "@/utils/combat3d/combatSceneController";
import { createCombatOcclusionTracker } from "@/utils/combat3d/occlusion";
import {
  chooseStreetYaw,
  collectRoadYaws,
} from "@/utils/combat3d/streetDirection";
import type { CombatAnchor3D } from "@/utils/combat3d/types";
import { useCombatSceneStoreSync } from "@/utils/combat3d/useCombatSceneStoreSync";
import { getBuildingCenter } from "@/utils/getBuildingCenter";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import type {
  NavigateRaidParams,
  NavigateRaidResponse,
} from "@/utils/hooks/useNavigateRaid";
import { useRaidRules } from "@/utils/hooks/useRaidRules";
import {
  createBuildingStaticIndex,
  createInactiveNormalBuildingsTracker,
  createRaidLockdownIndex,
  EMPTY_BUILDING_STATIC_INDEX,
  isBuildingLockedDownInIndex,
  queryRaidLockdownState,
} from "@/utils/map3d/buildingOverlayIndex";
import {
  applyCameraStateToPerspectiveCamera,
  AUTO_RETURN_DELAY_MS,
  buildScreenRay,
  CAMERA_FOV_DEG,
  type CameraSnapshot3D,
  cameraSnapshotToState,
  type CameraState3D,
  cameraStateToSnapshot,
  clampPitch,
  clampScale,
  clampTarget,
  computeFogDensity,
  computeNavigationTargetXZ,
  computeZoomPitchCap,
  DEFAULT_NAV_PITCH_RAD,
  DEFAULT_NAV_SCALE,
  degToRad,
  distanceForScale,
  FOG_VISIBLE_MIN_SCALE,
  type MapBounds,
  MIN_ZOOM_SCALE,
  samplePathLookAheadYaw,
  scaleForDistance,
  screenToGroundPoint,
  shortestAngleDelta,
  stepYawSmoothly,
} from "@/utils/map3d/cameraController";
import type {
  BuildingsGeometryBuffers,
  WaterGeometryBuffers,
} from "@/utils/map3d/geometryBufferBuilders";
import {
  assembleBuildingsResources,
  assembleWaterResources,
  buildDistrictsGroup,
  buildHoverBuildingOverlay,
  type Building3D,
  type BuildingsResources,
  buildLockdownWarningOverlay,
  buildNodesInstancedMesh,
  buildRoadsGroup,
  type DistrictsResources,
  getBuildingExtrudedHeight,
  type HoverBuildingOverlay,
  type LockdownWarningOverlay,
  type NodesInstancedResources,
  raycastBuildingPrism,
  type RoadEdge2D,
  type RoadNode2D,
  type WaterResources,
} from "@/utils/map3d/geometryBuilders";
import { createHoverRaycastScheduler } from "@/utils/map3d/hoverScheduler";
import {
  createLockdownWarningPulseScheduler,
  type LockdownWarningPulseScheduler,
} from "@/utils/map3d/lockdownPulseScheduler";
import {
  buildBuildingsGeometryBuffersAsync,
  buildWaterGeometryBuffersAsync,
  getCachedBuildingsGeometryBuffers,
  getCachedWaterGeometryBuffers,
} from "@/utils/map3d/mapGeometryBufferCache";
import {
  createNoiseRipple3D,
  type NoiseRipple3DController,
} from "@/utils/map3d/noiseRipple3d";
import {
  createNoiseWaveScheduler,
  type NoiseWaveScheduler,
} from "@/utils/map3d/noiseWaveScheduler";
import {
  createOnDemandRenderScheduler,
  type OnDemandRenderScheduler,
} from "@/utils/map3d/renderScheduler";
import {
  createScanPulse3D,
  type ScanDimTarget,
  type ScanPulse3DController,
  type ScanRevealTarget,
} from "@/utils/map3d/scanPulse3d";
import {
  type CraftFacilityMarkers3D,
  createCraftFacilityMarkers3D,
  createExitMarkers3D,
  createFogOfWarOverlay3D,
  createPathRibbon3D,
  createPlayerMarker3D,
  createTargetMarker3D,
  type ExitMarkers3D,
  type FogOfWarOverlay3D,
  type PathRibbon3D,
  type PlayerMarker3D,
  type TargetMarker3D,
} from "@/utils/map3d/tacticalOverlays";
import { useMapGeometry } from "@/utils/mapGeometryLoader";
import { EMPTY_MAP_BUILDINGS } from "@/utils/mapGeometryStore";
import { findShortestPath } from "@/utils/pathfinding";
import { filterEligibleCraftBuildings } from "@/utils/pinnedRecipe";
import {
  OUTRO_ZOOM_SECONDS,
  registerLiveMapCameraReader,
  registerLiveMapNodeCoordsReader,
} from "@/utils/raidOutro";
import { readApiResponse } from "@/utils/request";
import { createRTreeIndex, searchRTreeIndex } from "@/utils/rtreeCulling";
import { formatBuildingTooltipTitle } from "@/utils/uiCopy";
import {
  bindWebGLContextEvents,
  createSafeWebGLRenderer,
  disposeWebGLRenderer,
  type WebGLFaultState,
} from "@/utils/webglRenderer";

import {
  edges as rawEdges,
  nodes as rawNodes,
} from "../../../../../packages/types/src/assets/map_graph.json";
import * as styles from "./MapGraphCanvas.css";

interface IndexedNode {
  id: number;
  x: number;
  y: number;
}

interface CameraTween {
  start: CameraState3D;
  end: CameraState3D;
  startTime: number;
  durationMs: number;
  onFinish?: () => void;
}

const BUILDING_CATEGORY_KO: Record<string, string> = {
  COMMERCIAL: "상업",
  PUBLIC: "공공",
  MEDICAL: "의료",
  LOGISTICS: "물류",
  INFRA: "기반",
  CULTURAL: "문화",
};

const nodes = rawNodes as RoadNode2D[];
const edges = rawEdges as unknown as RoadEdge2D[];

// 탐사 종료 연출 최종 카메라: 높은 시점(1.35배율, 18°, 정북 yaw = 0°)으로 줌아웃
const OUTRO_END_SCALE = 1.35;
const OUTRO_END_PITCH_RAD = degToRad(18);

function resolveOutroStartState(
  focus: { x: number; y: number },
  startCamera: CameraSnapshot3D | undefined,
  viewportHeight: number,
  fallbackYawRad: number,
): CameraState3D {
  if (startCamera) {
    return cameraSnapshotToState(startCamera, viewportHeight);
  }
  const clamped = clampTarget(focus.x, focus.y, MAP_BOUNDS);
  return {
    targetX: clamped.targetX,
    targetZ: clamped.targetZ,
    distance: distanceForScale(DEFAULT_NAV_SCALE, viewportHeight),
    pitch: DEFAULT_NAV_PITCH_RAD,
    yaw: fallbackYawRad,
  };
}

function resolveOutroEndState(
  focus: { x: number; y: number },
  viewportHeight: number,
): CameraState3D {
  const clamped = clampTarget(focus.x, focus.y, MAP_BOUNDS);
  return {
    targetX: clamped.targetX,
    targetZ: clamped.targetZ,
    distance: distanceForScale(OUTRO_END_SCALE, viewportHeight),
    pitch: OUTRO_END_PITCH_RAD,
    yaw: 0,
  };
}

const DEFAULT_NODE_RADIUS = 4;

const MAP_BOUNDS: MapBounds = nodes.reduce(
  (acc, node) => ({
    minX: Math.min(acc.minX, node.x),
    maxX: Math.max(acc.maxX, node.x),
    minY: Math.min(acc.minY, node.y),
    maxY: Math.max(acc.maxY, node.y),
  }),
  { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
);

interface ProcessedBuildingsData {
  buildings: Building3D[];
  buildingsById: Map<number, Building3D>;
  specialBuildings: readonly Building3D[];
  centerByBuildingId: ReadonlyMap<number, MapPoint>;
  maxCraftTierByBuildingId: ReadonlyMap<number, 1 | 2>;
  buildingsRTree: ReturnType<typeof createRTreeIndex<Building3D>>["tree"];
  buildingTreeBuildTimeMs: number;
}

const EMPTY_PROCESSED_BUILDINGS: ProcessedBuildingsData = (() => {
  const emptyTree = createRTreeIndex<Building3D>([], () => ({
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
  }));
  return {
    buildings: [],
    buildingsById: new Map(),
    specialBuildings: EMPTY_BUILDING_STATIC_INDEX.specialBuildings,
    centerByBuildingId: EMPTY_BUILDING_STATIC_INDEX.centerByBuildingId,
    maxCraftTierByBuildingId:
      EMPTY_BUILDING_STATIC_INDEX.maxCraftTierByBuildingId,
    buildingsRTree: emptyTree.tree,
    buildingTreeBuildTimeMs: 0,
  };
})();

let lastRawBuildingsRef: readonly MapBuilding[] = EMPTY_MAP_BUILDINGS;
let lastProcessedBuildings: ProcessedBuildingsData = EMPTY_PROCESSED_BUILDINGS;

function getProcessedBuildings(
  rawBuildings: readonly MapBuilding[],
): ProcessedBuildingsData {
  if (rawBuildings.length === 0) {
    return EMPTY_PROCESSED_BUILDINGS;
  }
  if (rawBuildings === lastRawBuildingsRef) {
    return lastProcessedBuildings;
  }

  const processed: Building3D[] = rawBuildings.map((b) => ({
    ...b,
    extrudedHeight: getBuildingExtrudedHeight(b),
    isSpecial: Boolean(b.category),
  }));
  const buildingsById = new Map(processed.map((b) => [b.id, b]));
  const staticIndex = createBuildingStaticIndex(processed);
  const buildingsRTreeResult = createRTreeIndex(processed, (b) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of b.coordinates) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  });

  lastRawBuildingsRef = rawBuildings;
  lastProcessedBuildings = {
    buildings: processed,
    buildingsById,
    specialBuildings: staticIndex.specialBuildings,
    centerByBuildingId: staticIndex.centerByBuildingId,
    maxCraftTierByBuildingId: staticIndex.maxCraftTierByBuildingId,
    buildingsRTree: buildingsRTreeResult.tree,
    buildingTreeBuildTimeMs: buildingsRTreeResult.buildTimeMs,
  };
  return lastProcessedBuildings;
}

// 2D R-tree (rbush) 인덱스 구축 (STR Bulk-loading 1회 사전 생성)
const indexedNodes: IndexedNode[] = nodes.map((n, idx) => ({
  id: idx,
  x: n.x,
  y: n.y,
}));

const nodesRTreeResult = createRTreeIndex(indexedNodes, (item) => ({
  minX: item.x,
  minY: item.y,
  maxX: item.x,
  maxY: item.y,
}));

const nodeTreeBuildTimeMs = nodesRTreeResult.buildTimeMs;
const nodesRTree = nodesRTreeResult.tree;

const buildCoordPath = (
  path: number[],
  startPos: { x: number; y: number },
  targetB: Building3D | null,
) => {
  const coordPath: { x: number; y: number }[] = [];
  if (path.length <= 1) {
    if (path.length !== 1 || !targetB || targetB.roadNodeId !== path[0]) {
      return coordPath;
    }
    const destination = getBuildingCenter(targetB);
    return Math.hypot(destination.x - startPos.x, destination.y - startPos.y) >
      0.1
      ? [startPos, destination]
      : coordPath;
  }

  const startNode = nodes[path[0]!];
  if (startNode) {
    const dx = startPos.x - startNode.x;
    const dy = startPos.y - startNode.y;
    if (Math.hypot(dx, dy) > 2) {
      coordPath.push({ x: startPos.x, y: startPos.y });
    }
  }

  for (const idx of path) {
    const node = nodes[idx];
    if (node) {
      coordPath.push({ x: node.x, y: node.y });
    }
  }

  if (targetB) {
    coordPath.push(getBuildingCenter(targetB));
  }

  return coordPath;
};

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

interface SceneHandles {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  fog: FogExp2;
  buildings: BuildingsResources | null;
  roadsGroup: ReturnType<typeof buildRoadsGroup>;
  waterGroup: WaterResources | null;
  districts: DistrictsResources;
  nodesMesh: NodesInstancedResources;
  lockdownWarning: LockdownWarningOverlay;
  scanPulse: ScanPulse3DController;
  hoverOverlay: HoverBuildingOverlay;
  pathRibbon: PathRibbon3D;
  playerMarker: PlayerMarker3D;
  targetMarker: TargetMarker3D;
  exitMarkers: ExitMarkers3D;
  craftFacilityMarkers: CraftFacilityMarkers3D;
  fogOverlay: FogOfWarOverlay3D;
  noiseRipple: NoiseRipple3DController;
  combatController: CombatScene3DController;
}

interface MapGraphCanvasProps {
  isCombat?: boolean;
  fallbackMode?: "inline" | "silent";
  navigateRaid: UseMutationResult<
    NavigateRaidResponse,
    Error,
    NavigateRaidParams
  >;
  triggerCombat: (log: BattleLog) => void;
}

const MapGraphCanvas = ({
  isCombat = false,
  fallbackMode = "inline",
  navigateRaid,
  triggerCombat,
}: MapGraphCanvasProps) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const handlesRef = useRef<SceneHandles | null>(null);
  const {
    buildings: rawBuildings,
    water,
    buildingsLoaded,
    waterLoaded,
  } = useMapGeometry();
  const processedBuildings = getProcessedBuildings(rawBuildings);
  const {
    buildings,
    buildingsById,
    specialBuildings,
    centerByBuildingId,
    maxCraftTierByBuildingId,
    buildingsRTree,
    buildingTreeBuildTimeMs,
  } = processedBuildings;
  const buildingsRef = useRef(buildings);
  buildingsRef.current = buildings;
  const buildingsByIdRef = useRef(buildingsById);
  buildingsByIdRef.current = buildingsById;
  const buildingsRTreeRef = useRef(buildingsRTree);
  buildingsRTreeRef.current = buildingsRTree;
  const buildingTreeBuildTimeMsRef = useRef(buildingTreeBuildTimeMs);
  buildingTreeBuildTimeMsRef.current = buildingTreeBuildTimeMs;
  const waterRef = useRef(water);
  waterRef.current = water;
  const mountedBuildingsRef = useRef<readonly Building3D[] | null>(null);
  const mountedWaterRef = useRef<readonly MapPoint[] | null>(null);
  const buildingsBuildTokenRef = useRef(0);
  const waterBuildTokenRef = useRef(0);

  // 3D 카메라 상태 (렌더 루프에서 직접 갱신 — 드래그/회전/줌 시 React 리렌더 0회)
  const cameraStateRef = useRef<CameraState3D>({
    targetX: (MAP_BOUNDS.minX + MAP_BOUNDS.maxX) / 2,
    targetZ: (MAP_BOUNDS.minY + MAP_BOUNDS.maxY) / 2,
    distance: 260,
    pitch: DEFAULT_NAV_PITCH_RAD,
    yaw: 0,
  });
  const cameraTweenRef = useRef<CameraTween | null>(null);
  const manualOverrideRef = useRef(false);
  const manualIdleSinceRef = useRef<number | null>(null);
  const activePointerCountRef = useRef(0);
  const wasCombatRef = useRef(isCombat);
  const combatAnchorRef = useRef<CombatAnchor3D>({
    originX: 0,
    originZ: 0,
    yawRad: 0,
  });
  const combatViewRef = useRef(createCombatViewTransition());
  const lastXRayIdsRef = useRef<Set<number>>(new Set());
  const combatOcclusionTrackerRef = useRef(createCombatOcclusionTracker());
  const combatSignalSeqRef = useRef(0);
  const visibleDiscoveredIdsRef = useRef<Set<number>>(new Set());
  const visibleScannedNodeIdsRef = useRef<Set<number>>(new Set());
  const pulseDimmedIdsRef = useRef<Set<number>>(new Set());
  const scanMaskActiveRef = useRef(false);
  const syncBuildingOverlaysRef = useRef<() => void>(() => undefined);

  const renderSchedulerRef = useRef<OnDemandRenderScheduler | null>(null);
  const noiseSchedulerRef = useRef<NoiseWaveScheduler | null>(null);
  const lockdownPulseSchedulerRef =
    useRef<LockdownWarningPulseScheduler | null>(null);
  const requestRender = useCallback(() => {
    renderSchedulerRef.current?.requestRender();
  }, []);

  const [isSceneReady, setIsSceneReady] = useState(false);
  const [webglFault, setWebglFault] = useState<WebGLFaultState | null>(null);
  const [rendererEpoch, setRendererEpoch] = useState(0);
  const handleRetryWebGL = useCallback(() => {
    setWebglFault(null);
    setRendererEpoch((prev) => prev + 1);
  }, []);
  const focusPlayerTrigger = useAtomValue(focusPlayerTriggerAtom);
  const battleLog = useAtomValue(battleLogAtom);
  const playbackSpeed = useAtomValue(combatPlaybackRateAtom);
  const [selectedCombatantId, setSelectedCombatantId] = useAtom(
    selectedCombatantIdAtom,
  );
  const setForegroundSignal = useSetAtom(combatForegroundSignalAtom);
  const outro = useAtomValue(raidOutroAtom);
  const outroActive = outro !== null;
  const outroFocus = outro?.focus;
  const outroPhase = outro?.phase;
  const outroStartCamera = outro?.startCamera;
  const outroZoomStartedRef = useRef(false);
  const focusRouteTarget = useAtomValue(focusRouteTargetAtom);
  const highlightedDistrictIds = useAtomValue(highlightedDistrictIdsAtom);
  const pinnedRecipeId = useAtomValue(pinnedRecipeIdAtom);
  const [startNavigationTrigger, setStartNavigationTrigger] = useAtom(
    startNavigationTriggerAtom,
  );
  const lastNavigationTriggerRef = useRef(startNavigationTrigger);

  const { data: characterData } = useGetCharacter();
  const characterDataRef = useRef(characterData);
  characterDataRef.current = characterData;
  const exploration = characterData?.raw.activeRaid?.exploration;
  const explorationRef = useRef(exploration);
  useEffect(() => {
    explorationRef.current = exploration;
  }, [exploration]);

  const [noiseSignals, setNoiseSignals] = useAtom(enemyNoiseSignalsAtom);
  const activeRaidId = characterData?.raw.activeRaid?.id;
  const activeRaidTime = characterData?.raw.activeRaid?.time ?? 0;
  const activeRaidIdRef = useRef(activeRaidId);
  const activeRaidTimeRef = useRef(activeRaidTime);
  activeRaidIdRef.current = activeRaidId;
  activeRaidTimeRef.current = activeRaidTime;

  // 레이드당 1회 봉쇄 일정 인덱스 구축 (전체 4,187개 건물 매 틱 선형 스캔 제거)
  const raidLockdownIndex = useMemo(
    () =>
      createRaidLockdownIndex(buildings, specialBuildings, activeRaidId ?? ""),
    [buildings, specialBuildings, activeRaidId],
  );
  const raidLockdownIndexRef = useRef(raidLockdownIndex);
  raidLockdownIndexRef.current = raidLockdownIndex;

  // 노드별 스캔 반경 일반 건물 증분 추적기 (레이드/건물 전환 시 캐시 즉시 초기화)
  const inactiveBuildingsTracker = useMemo(
    () =>
      createInactiveNormalBuildingsTracker({
        nodes,
        buildingsRTree,
        centerByBuildingId,
      }),
    [buildingsRTree, centerByBuildingId],
  );
  const lastTrackerRaidIdRef = useRef<string | undefined>(activeRaidId);
  if (lastTrackerRaidIdRef.current !== activeRaidId) {
    lastTrackerRaidIdRef.current = activeRaidId;
    inactiveBuildingsTracker.reset();
  }

  const activeNoiseAreas = useMemo(
    () =>
      !isCombat && noiseSignals && noiseSignals.raidId === activeRaidId
        ? noiseSignals.areas
        : [],
    [activeRaidId, isCombat, noiseSignals],
  );
  const noiseAreasRef = useRef(activeNoiseAreas);
  noiseAreasRef.current = activeNoiseAreas;

  const queryClient = useQueryClient();
  const [isInventoryDirty, setIsInventoryDirty] = useAtom(isInventoryDirtyAtom);
  const [pendingInitialScanRaidId, setPendingInitialScanRaidId] = useAtom(
    pendingInitialScanRaidIdAtom,
  );
  const navigateRaidResponseRef = useRef<NavigateRaidResponse | null>(null);

  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const dimensionsRef = useRef(dimensions);
  dimensionsRef.current = dimensions;

  const [stageTelemetry, setStageTelemetry] = useState({
    targetX: 0,
    targetZ: 0,
    scale: DEFAULT_NAV_SCALE,
  });

  const [showNodes, setShowNodes] = useState(false);
  const [showEdges, setShowEdges] = useState(true);
  const [showBuildings, setShowBuildings] = useState(true);
  const [isOptionsExpanded, setIsOptionsExpanded] = useState(false);
  const [isStatusExpanded, setIsStatusExpanded] = useState(true);

  const showNodesRef = useRef(showNodes);
  const showBuildingsRef = useRef(showBuildings);
  const isCombatRef = useRef(isCombat);
  const outroActiveRef = useRef(outroActive);
  outroActiveRef.current = outroActive;

  useEffect(() => {
    showNodesRef.current = showNodes;
    if (handlesRef.current) {
      handlesRef.current.nodesMesh.mesh.visible = showNodes;
      handlesRef.current.hoverOverlay.clear();
      requestRender();
    }
  }, [showNodes, requestRender]);

  useEffect(() => {
    if (handlesRef.current) {
      handlesRef.current.roadsGroup.group.visible = showEdges;
      requestRender();
    }
  }, [showEdges, requestRender]);

  useEffect(() => {
    showBuildingsRef.current = showBuildings;
    if (handlesRef.current) {
      if (handlesRef.current.buildings) {
        handlesRef.current.buildings.group.visible = showBuildings;
      }
      handlesRef.current.hoverOverlay.clear();
      requestRender();
    }
  }, [showBuildings, requestRender]);

  const [showDevPanel] = useState(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const isDevParam = params.get("dev") === "true";
      const isDevStorage = localStorage.getItem("dev_mode") === "true";
      return !!(import.meta.env.DEV && (isDevParam || isDevStorage));
    }
    return false;
  });

  const [currentNodeId, setCurrentNodeId] = useAtom(currentNodeIdAtom);
  const [pendingNavigations] = useAtom(pendingNavigationAtom);
  const [targetNodeId, setTargetNodeId] = useAtom(targetNodeIdAtom);
  const [targetBuildingId, setTargetBuildingId] = useAtom(targetBuildingIdAtom);
  const [requestedNodeId, setRequestedNodeId] = useAtom(requestedNodeIdAtom);
  const [requestedBuildingId, setRequestedBuildingId] = useAtom(
    requestedBuildingIdAtom,
  );
  const { data: raidRules } = useRaidRules();
  const raidRulesRef = useRef(raidRules);
  useEffect(() => {
    raidRulesRef.current = raidRules;
  }, [raidRules]);

  const selectTargetRef = useRef<
    (nodeId: number, targetB?: Building3D) => void
  >(() => undefined);
  const [shortestPath, setShortestPath] = useAtom(shortestPathAtom);
  const [isNavigating, setIsNavigating] = useAtom(isNavigatingAtom);
  const setNavigationProgress = useSetAtom(navigationProgressAtom);
  const setNavigationStartTime = useSetAtom(navigationStartTimeAtom);
  const [playerRotation, setPlayerRotation] = useAtom(playerRotationAtom);
  const playerRotationRef = useRef(playerRotation);
  const cameraTargetYawRef = useRef(degToRad(playerRotation));
  const markerDisplayDegRef = useRef(playerRotation);

  // 이동 중에는 setNavigationProgress 리렌더가 오래된 playerRotation 값으로 ref를 덮어쓰지 않도록 차단한다.
  useEffect(() => {
    if (!isNavigatingBoolRef.current) {
      playerRotationRef.current = playerRotation;
      cameraTargetYawRef.current = degToRad(playerRotation);
      markerDisplayDegRef.current = playerRotation;
    }
  }, [playerRotation]);

  useEffect(() => {
    isCombatRef.current = isCombat;
    const handles = handlesRef.current;
    if (handles) {
      handles.exitMarkers.setVisible(!isCombat);
      handles.craftFacilityMarkers.setVisible(!isCombat);
      handles.playerMarker.setVisible(
        !isCombat && Boolean(playerCoordsRef.current),
      );
      handles.noiseRipple.group.visible = !isCombat;
      if (isCombat) {
        handles.hoverOverlay.clear();
        handles.scanPulse.cancel();
        handles.buildings?.finishScanTransitions();
        pulseDimmedIdsRef.current.clear();
        scanMaskActiveRef.current = false;
      } else {
        handles.combatController.reset();
        setSelectedCombatantId(null);
      }
      requestRender();
    }
  }, [isCombat, requestRender, setSelectedCombatantId]);

  const isNavigatingBoolRef = useRef(isNavigating);
  const lockCameraYawRef = useRef(false);
  useEffect(() => {
    isNavigatingBoolRef.current = isNavigating;
    requestRender();
  }, [isNavigating, requestRender]);

  const [playerCoords, setPlayerCoords] = useAtom(playerCoordsAtom);
  const playerCoordsRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isInitializedRef = useRef(false);
  const zoomTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentPathStepRef = useRef<number>(1);
  const targetBuilding = useMemo(
    () =>
      targetBuildingId !== null
        ? (buildingsById.get(targetBuildingId) ?? null)
        : null,
    [targetBuildingId, buildingsById],
  );
  const navigationPathCoordsRef = useRef<{ x: number; y: number }[]>([]);

  const benchmarkStatsRef = useRef<{
    rTreeSearchTimes: number[];
    frameDeltas: number[];
    lastFrameTime: number;
  }>({
    rTreeSearchTimes: [],
    frameDeltas: [],
    lastFrameTime: 0,
  });

  const [followPlayer, setFollowPlayer] = useAtom(followPlayerAtom);
  const followPlayerRef = useRef(true);
  useEffect(() => {
    followPlayerRef.current = followPlayer;
  }, [followPlayer]);

  useEffect(() => {
    return () => {
      if (zoomTimeoutRef.current) {
        clearTimeout(zoomTimeoutRef.current);
      }
    };
  }, []);

  const syncTelemetry = () => {
    const state = cameraStateRef.current;
    const h = dimensionsRef.current.height || 1;
    setStageTelemetry({
      targetX: state.targetX,
      targetZ: state.targetZ,
      scale: scaleForDistance(state.distance, h),
    });
  };

  const startCameraTween = useCallback(
    (end: CameraState3D, durationMs: number, onFinish?: () => void) => {
      cameraTweenRef.current = {
        start: { ...cameraStateRef.current },
        end: { ...end },
        startTime: performance.now(),
        durationMs: Math.max(1, durationMs),
        onFinish,
      };
      requestRender();
    },
    [requestRender],
  );

  const cancelCameraTween = () => {
    cameraTweenRef.current = null;
  };

  const hasActiveRaid =
    characterData?.raw.isRaiding &&
    characterData.raw.activeRaid?.status === "ACTIVE";

  const startNavigation = (path: number[], targetB?: Building3D | null) => {
    if (!hasActiveRaid || isNavigating || isCombat) return;
    if (
      characterData &&
      pendingNavigations[
        pendingNavigationKey(characterData.raw.userId, characterData.raw.id)
      ]
    ) {
      return;
    }
    if (!characterData?.raw.id) {
      console.warn(
        "[Navigation] characterData not ready, skipping navigation start.",
      );
      return;
    }

    const tBuilding = targetB !== undefined ? targetB : targetBuilding;
    const startPos = playerCoordsRef.current ?? nodes[currentNodeId];
    if (!startPos || path[0] !== currentNodeId) return;

    const coords = buildCoordPath(path, startPos, tBuilding);
    if (coords.length <= 1) return;

    // 이동 시작 시 수동 탐색 모드를 해제하고 기본 3D Heading-up 구도로 즉시 복귀
    cancelCameraTween();
    manualOverrideRef.current = false;
    manualIdleSinceRef.current = null;

    navigateRaidResponseRef.current = null;
    navigationPathCoordsRef.current = coords;
    if (path.length > 1) {
      visibleDiscoveredIdsRef.current = new Set(
        explorationRef.current?.discoveredBuildingIds ?? [],
      );
      visibleScannedNodeIdsRef.current = new Set(
        explorationRef.current?.scannedNodeIds ?? [],
      );
      pulseDimmedIdsRef.current.clear();
      scanMaskActiveRef.current = true;
      handlesRef.current?.scanPulse.cancel();
    }
    setTargetNodeId(path[path.length - 1]!);
    setShortestPath(path);
    setNavigationStartTime(characterData.raw.activeRaid?.time ?? 0);
    setIsNavigating(true);

    const dirtySlots: Partial<SerializedLoadoutSlots> = isInventoryDirty
      ? serializeLoadoutSlots(characterData.raw)
      : {};

    navigateRaid.mutate(
      {
        characterId: characterData.raw.id,
        path,
        destinationBuildingId: tBuilding?.id,
        equipment: dirtySlots.equipment,
        inventory: dirtySlots.inventory,
      },
      {
        onSuccess: (res) => {
          if (
            getDefaultStore().get(selectedUserIdAtom) !==
            characterData.raw.userId
          )
            return;
          navigateRaidResponseRef.current = res;
          setIsInventoryDirty(false);
        },
        onError: (err) => {
          if (
            getDefaultStore().get(selectedUserIdAtom) !==
            characterData.raw.userId
          )
            return;
          console.error("Failed to pre-roll encounters:", err);
          scanMaskActiveRef.current = false;
          pulseDimmedIdsRef.current.clear();
          syncBuildingOverlaysRef.current();
          setTargetNodeId(null);
          lockCameraYawRef.current = false;
          setIsNavigating(false);
          void queryClient.invalidateQueries({
            queryKey: characterKey(
              characterData.raw.userId,
              characterData.raw.id,
            ),
          });
        },
      },
    );
  };

  const handleTargetSelect = (targetId: number, targetB?: Building3D) => {
    if (isNavigating || isCombat || !hasActiveRaid) {
      return;
    }
    if (targetB) {
      if (
        isBuildingLockedDown(
          targetB,
          activeRaidTimeRef.current,
          activeRaidIdRef.current ?? "",
        )
      ) {
        return;
      }
    }
    const startPos = playerCoordsRef.current ?? nodes[currentNodeId];
    const path = findShortestPath(currentNodeId, targetId);
    const nextBuilding = targetB ?? null;
    if (!startPos || buildCoordPath(path, startPos, nextBuilding).length <= 1) {
      setTargetBuildingId(null);
      setTargetNodeId(null);
      return;
    }
    setTargetBuildingId(nextBuilding?.id ?? null);
    setTargetNodeId(targetId);
  };

  selectTargetRef.current = handleTargetSelect;

  useEffect(() => {
    if (requestedNodeId === null || isNavigating || isCombat) return;
    const requestedBuilding =
      requestedBuildingId !== null
        ? (buildingsById.get(requestedBuildingId) ?? undefined)
        : undefined;
    setRequestedNodeId(null);
    setRequestedBuildingId(null);
    selectTargetRef.current(requestedNodeId, requestedBuilding);
  }, [
    requestedNodeId,
    requestedBuildingId,
    buildingsById,
    isNavigating,
    isCombat,
    setRequestedNodeId,
    setRequestedBuildingId,
  ]);

  useEffect(() => {
    if (startNavigationTrigger === lastNavigationTriggerRef.current) return;
    lastNavigationTriggerRef.current = startNavigationTrigger;
    if (startNavigationTrigger === 0) return;
    setStartNavigationTrigger(0);
    if (targetNodeId === null || shortestPath.length === 0) return;
    startNavigation(shortestPath, targetBuilding);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startNavigationTrigger]);

  const resetHoverHud = useCallback(() => {
    const el = document.getElementById("hud-hover-detail");
    if (el) {
      el.style.display = "none";
      el.innerHTML = "";
    }
    handlesRef.current?.hoverOverlay.clear();
    requestRender();
  }, [requestRender]);

  // 1. ResizeObserver로 컨테이너 크기 추적
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setDimensions({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
    };
  }, []);

  // 1.5. Three.js 3D 씬 초기화 및 단일 rAF 렌더 루프
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const initW = Math.max(1, containerRef.current?.clientWidth || 1);
    const initH = Math.max(1, containerRef.current?.clientHeight || 1);

    const rendererResult = createSafeWebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    if (!rendererResult.ok) {
      setIsSceneReady(false);
      setWebglFault(rendererResult.fault);
      return;
    }

    const renderer = rendererResult.renderer;
    setWebglFault(null);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.setClearColor(0x09090b, 1);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    host.appendChild(renderer.domElement);

    const scene = new Scene();
    const mapFogColor = new Color(0x09090b);
    const combatFogColor = new Color(COMBAT_FOG_COLOR);
    const fog = new FogExp2(0x09090b, 0.0005);
    scene.fog = fog;

    const camera = new PerspectiveCamera(
      CAMERA_FOV_DEG,
      initW / initH,
      1,
      6000,
    );
    const initialOutro = getDefaultStore().get(raidOutroAtom);
    if (initialOutro) {
      const initialState =
        initialOutro.phase === "settled"
          ? resolveOutroEndState(initialOutro.focus, initH)
          : resolveOutroStartState(
              initialOutro.focus,
              initialOutro.startCamera,
              initH,
              degToRad(playerRotationRef.current),
            );
      cameraStateRef.current = initialState;
      applyCameraStateToPerspectiveCamera(camera, initialState);
    } else {
      cameraStateRef.current.distance = distanceForScale(
        DEFAULT_NAV_SCALE,
        initH,
      );
    }

    // Style A 매트 징크 빌딩 입체감을 살리는 절제된 2점 조명
    const hemiLight = new HemisphereLight(0xd4d4dc, 0x18181b, 0.95);
    const dirLight = new DirectionalLight(0xffffff, 0.65);
    dirLight.position.set(350, 600, 280);
    scene.add(hemiLight, dirLight);

    const initialWater = waterRef.current;
    const cachedWaterBuffers =
      initialWater.length > 0
        ? getCachedWaterGeometryBuffers(initialWater)
        : null;
    let waterGroup: WaterResources | null = null;
    if (cachedWaterBuffers) {
      waterGroup = assembleWaterResources(cachedWaterBuffers);
      scene.add(waterGroup.group);
      mountedWaterRef.current = initialWater;
    } else {
      mountedWaterRef.current = null;
    }

    const districts = buildDistrictsGroup();
    scene.add(districts.group);

    const roadsGroup = buildRoadsGroup(nodes, edges);
    roadsGroup.group.visible = showEdges;
    scene.add(roadsGroup.group);

    const initialBuildings = buildingsRef.current;
    const cachedBuildingsBuffers =
      initialBuildings.length > 0
        ? getCachedBuildingsGeometryBuffers(initialBuildings)
        : null;
    let buildingsRes: BuildingsResources | null = null;
    if (cachedBuildingsBuffers) {
      buildingsRes = assembleBuildingsResources(
        cachedBuildingsBuffers,
        buildingsByIdRef.current,
      );
      buildingsRes.group.visible = showBuildingsRef.current;
      scene.add(buildingsRes.group);
      mountedBuildingsRef.current = initialBuildings;
    } else {
      mountedBuildingsRef.current = null;
    }

    const nodesMesh = buildNodesInstancedMesh(nodes, DEFAULT_NODE_RADIUS * 0.8);
    nodesMesh.mesh.visible = showNodesRef.current;
    scene.add(nodesMesh.mesh);

    const lockdownWarning = buildLockdownWarningOverlay();
    scene.add(lockdownWarning.mesh);

    const scanPulse = createScanPulse3D();
    scene.add(scanPulse.group);

    const hoverOverlay = buildHoverBuildingOverlay();
    scene.add(hoverOverlay.group);

    const exitMarkers = createExitMarkers3D();
    exitMarkers.setVisible(!isCombatRef.current);
    scene.add(exitMarkers.group);

    const craftFacilityMarkers = createCraftFacilityMarkers3D();
    craftFacilityMarkers.setVisible(!isCombatRef.current);
    scene.add(craftFacilityMarkers.group);

    const pathRibbon = createPathRibbon3D();
    scene.add(pathRibbon.group);

    const targetMarker = createTargetMarker3D();
    scene.add(targetMarker.group);

    const fogOverlay = createFogOfWarOverlay3D();
    scene.add(fogOverlay.mesh);

    const noiseRipple = createNoiseRipple3D();
    noiseRipple.group.visible = !isCombatRef.current;
    scene.add(noiseRipple.group);

    const playerMarker = createPlayerMarker3D(compass);
    playerMarker.setScaleForView(DEFAULT_NAV_SCALE);
    playerMarker.setVisible(false);
    scene.add(playerMarker.group);

    const combatController = new CombatScene3DController({
      onForegroundSignal: (type) => {
        combatSignalSeqRef.current += 1;
        setForegroundSignal({ type, seq: combatSignalSeqRef.current });
      },
    });
    scene.add(combatController.group);

    const handles: SceneHandles = {
      renderer,
      scene,
      camera,
      fog,
      buildings: buildingsRes,
      roadsGroup,
      waterGroup,
      districts,
      nodesMesh,
      lockdownWarning,
      scanPulse,
      hoverOverlay,
      pathRibbon,
      playerMarker,
      targetMarker,
      exitMarkers,
      craftFacilityMarkers,
      fogOverlay,
      noiseRipple,
      combatController,
    };
    handlesRef.current = handles;
    setIsSceneReady(true);

    let lastTime = performance.now();
    let isContinuous = false;
    let isContextLost = false;

    const noiseScheduler = createNoiseWaveScheduler({
      ripple: noiseRipple,
      requestRender,
    });
    noiseSchedulerRef.current = noiseScheduler;

    const lockdownPulseScheduler = createLockdownWarningPulseScheduler({
      requestRender,
    });
    lockdownPulseSchedulerRef.current = lockdownPulseScheduler;

    const renderFrame = (now: number): boolean => {
      if (isContextLost) {
        isContinuous = false;
        return false;
      }
      const dt = isContinuous
        ? Math.min(0.1, Math.max(0, (now - lastTime) / 1000))
        : 0;
      lastTime = now;

      const state = cameraStateRef.current;
      const vh = Math.max(
        1,
        dimensionsRef.current.height || host.clientHeight || 1,
      );

      // 1. 이동 중 수동 조작 후 무조작 3.5초 경과 시 기본 3D 구도로 자동 복귀
      if (
        isNavigatingBoolRef.current &&
        manualOverrideRef.current &&
        activePointerCountRef.current === 0 &&
        manualIdleSinceRef.current !== null &&
        now - manualIdleSinceRef.current >= AUTO_RETURN_DELAY_MS
      ) {
        manualOverrideRef.current = false;
        manualIdleSinceRef.current = null;
      }

      // 2. 진행 중인 카메라 트윈(교전 전환/복귀, 포커스, 아웃트로)
      const tween = cameraTweenRef.current;
      if (tween) {
        const rawT = Math.min(1, (now - tween.startTime) / tween.durationMs);
        const eased = easeInOutQuad(rawT);
        state.targetX =
          tween.start.targetX +
          (tween.end.targetX - tween.start.targetX) * eased;
        state.targetZ =
          tween.start.targetZ +
          (tween.end.targetZ - tween.start.targetZ) * eased;
        state.distance =
          tween.start.distance +
          (tween.end.distance - tween.start.distance) * eased;
        state.pitch =
          tween.start.pitch + (tween.end.pitch - tween.start.pitch) * eased;
        state.yaw =
          tween.start.yaw +
          shortestAngleDelta(tween.start.yaw, tween.end.yaw) * eased;

        if (rawT >= 1) {
          cameraTweenRef.current = null;
          tween.onFinish?.();
        }
      } else if (
        isNavigatingBoolRef.current &&
        followPlayerRef.current &&
        !manualOverrideRef.current &&
        !isCombatRef.current &&
        !outroActiveRef.current
      ) {
        // 3. 이동 중 자동 추적 & Heading-up (선행 각도 + 감쇠·최대 각속도 제한)
        const posLerp = 1 - Math.exp(-5.5 * dt);
        const targetDist = distanceForScale(DEFAULT_NAV_SCALE, vh);
        const targetPitch = DEFAULT_NAV_PITCH_RAD;
        const playerPos = playerCoordsRef.current;

        if (!lockCameraYawRef.current) {
          state.yaw = stepYawSmoothly(
            state.yaw,
            cameraTargetYawRef.current,
            dt,
          );
        }
        state.distance += (targetDist - state.distance) * posLerp;
        state.pitch += (targetPitch - state.pitch) * posLerp;

        // 전방 선행 오프셋은 현재 회전 중인 state.yaw 기준으로 계산해 코너 쏠림을 방지한다.
        const navTarget = computeNavigationTargetXZ(
          playerPos.x,
          playerPos.y,
          state.yaw,
          state.pitch,
          state.distance,
        );
        state.targetX += (navTarget.targetX - state.targetX) * posLerp;
        state.targetZ += (navTarget.targetZ - state.targetZ) * posLerp;
      }

      // 3.5. 이동 중 플레이어 나침반 마커 방향도 부드럽게 보간
      if (isNavigatingBoolRef.current) {
        const markerLerp = 1 - Math.exp(-10 * dt);
        const curRad = degToRad(markerDisplayDegRef.current);
        const targetRad = degToRad(playerRotationRef.current);
        const nextDeg =
          ((curRad + shortestAngleDelta(curRad, targetRad) * markerLerp) *
            180) /
          Math.PI;
        markerDisplayDegRef.current = nextDeg;
        playerMarker.setRotationDeg(nextDeg);
      }

      // 4. 봉쇄 임박 소등 펄스 (저빈도 타이머/모션 축소 대응 알파 적용)
      if (lockdownPulseScheduler.isActive() && !isCombatRef.current) {
        lockdownWarning.setPulseAlpha(lockdownPulseScheduler.computeAlpha(now));
      }

      // 4.5. 건물 스캔 펄스, 스캔 전환, 공용 적 소음 리플 업데이트
      let scanPulseActive = false;
      let scanTransitionsActive = false;
      let noisePulsingActive = false;
      if (!isCombatRef.current) {
        scanPulseActive = scanPulse.update(now);
        scanTransitionsActive = handles.buildings
          ? handles.buildings.updateScanTransitions(now)
          : false;
        noisePulsingActive = noiseScheduler.update(
          now,
          navigatingStateRef.current,
        );
      }

      // 5. 카메라·안개·오버레이 크기 동기화
      const combatView = combatViewRef.current;
      const streetAmount = combatView.update(now);
      if (streetAmount > 0 || combatView.isActive()) {
        const anchor = combatAnchorRef.current;
        const offsets = combatController.update(dt, now / 1000, camera);
        applyCombatCamera(camera, anchor, offsets, vh, {
          mapState: state,
          amount: streetAmount,
        });
        const currentBuildingId =
          characterDataRef.current?.raw.activeRaid?.currentBuildingId ?? null;
        const occlusionResult = combatOcclusionTrackerRef.current.update(
          computeBaseCombatCameraXZ(anchor),
          combatController.getFocusWorldPoints(),
          buildingsRTreeRef.current,
          currentBuildingId,
        );
        if (occlusionResult.changed) {
          lastXRayIdsRef.current = occlusionResult.occludedIds;
          handles.buildings?.setCombatXRayBuildings(
            occlusionResult.occludedIds,
          );
        }
      } else {
        combatOcclusionTrackerRef.current.reset();
        if (lastXRayIdsRef.current.size > 0) {
          lastXRayIdsRef.current = new Set();
          handles.buildings?.setCombatXRayBuildings(lastXRayIdsRef.current);
        }
        restoreMapCameraProjection(camera);
        applyCameraStateToPerspectiveCamera(camera, state);
      }
      handles.buildings?.setStreetView(streetAmount);
      // 바닥에 깔리는 지도용 표시는 눈높이에서 알아볼 수 없어 숨긴다.
      districts.group.visible = streetAmount < 0.3;
      lockdownWarning.mesh.visible = streetAmount < 0.3;

      const eqScale = scaleForDistance(state.distance, vh);
      fog.density = computeCombatFogDensity(
        computeFogDensity(state.distance, state.pitch),
        camera.position.y,
        streetAmount,
      );
      fog.color.lerpColors(mapFogColor, combatFogColor, streetAmount);
      renderer.setClearColor(fog.color, 1);
      fogOverlay.setVisible(
        !isCombatRef.current &&
          Boolean(playerCoordsRef.current) &&
          eqScale >= FOG_VISIBLE_MIN_SCALE,
      );
      playerMarker.setScaleForView(eqScale);
      districts.updateLabelScale(DEFAULT_NAV_SCALE / Math.max(0.5, eqScale));

      renderer.render(scene, camera);

      const keepRunning =
        cameraTweenRef.current !== null ||
        combatView.isActive() ||
        (isNavigatingBoolRef.current && !isCombatRef.current) ||
        scanPulseActive ||
        scanTransitionsActive ||
        noisePulsingActive ||
        (isCombatRef.current && combatController.hasActiveAnimations());
      isContinuous = keepRunning;
      return keepRunning;
    };

    const renderScheduler = createOnDemandRenderScheduler({
      onRender: renderFrame,
    });
    renderSchedulerRef.current = renderScheduler;

    const handleVisibilityChange = () => {
      const hidden = document.visibilityState === "hidden";
      if (hidden) {
        isContinuous = false;
        noiseScheduler.pause();
        lockdownPulseScheduler.pause();
        renderScheduler.handleVisibilityChange(true);
      } else if (!isContextLost) {
        noiseScheduler.resume(performance.now());
        lockdownPulseScheduler.resume();
        renderScheduler.handleVisibilityChange(false);
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const unbindContextEvents = bindWebGLContextEvents(renderer.domElement, {
      onContextLost: () => {
        isContextLost = true;
        isContinuous = false;
        noiseScheduler.pause();
        lockdownPulseScheduler.pause();
        renderScheduler.handleVisibilityChange(true);
        setIsSceneReady(false);
        setWebglFault({ reason: "context-lost" });
      },
      onContextRestored: () => {
        isContextLost = false;
        setWebglFault(null);
        setRendererEpoch((prev) => prev + 1);
      },
    });

    renderScheduler.requestRender();

    return () => {
      unbindContextEvents();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      lockdownPulseScheduler.dispose();
      lockdownPulseSchedulerRef.current = null;
      noiseScheduler.dispose();
      noiseSchedulerRef.current = null;
      renderScheduler.dispose();
      renderSchedulerRef.current = null;
      setIsSceneReady(false);
      handlesRef.current = null;
      mountedBuildingsRef.current = null;
      mountedWaterRef.current = null;
      buildingsBuildTokenRef.current += 1;
      waterBuildTokenRef.current += 1;
      combatController.dispose();
      handles.buildings?.dispose();
      roadsGroup.dispose();
      handles.waterGroup?.dispose();
      districts.dispose();
      nodesMesh.dispose();
      lockdownWarning.dispose();
      scanPulse.dispose();
      hoverOverlay.dispose();
      pathRibbon.dispose();
      playerMarker.dispose();
      targetMarker.dispose();
      exitMarkers.dispose();
      craftFacilityMarkers.dispose();
      fogOverlay.dispose();
      noiseRipple.destroy();
      disposeWebGLRenderer(renderer, host);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendererEpoch]);

  // 1.55. 비동기 정적 JSON(water, buildings) 로드 완료 시 Web Worker + 버퍼 캐시로 3D 메시 조립
  useEffect(() => {
    const handles = handlesRef.current;
    if (!isSceneReady || !handles || !waterLoaded || water.length === 0) return;
    if (mountedWaterRef.current === water && handles.waterGroup) return;

    const attachWater = (buffers: WaterGeometryBuffers) => {
      if (handlesRef.current !== handles) return;
      if (handles.waterGroup) {
        handles.scene.remove(handles.waterGroup.group);
        handles.waterGroup.dispose();
      }
      const nextWaterGroup = assembleWaterResources(buffers);
      handles.scene.add(nextWaterGroup.group);
      handles.waterGroup = nextWaterGroup;
      mountedWaterRef.current = water;
      requestRender();
    };

    const cached = getCachedWaterGeometryBuffers(water);
    if (cached) {
      attachWater(cached);
      return;
    }

    let cancelled = false;
    const requestToken = ++waterBuildTokenRef.current;
    void buildWaterGeometryBuffersAsync(water)
      .then((buffers) => {
        if (
          cancelled ||
          requestToken !== waterBuildTokenRef.current ||
          handlesRef.current !== handles
        ) {
          return;
        }
        attachWater(buffers);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [isSceneReady, waterLoaded, water, requestRender]);

  useEffect(() => {
    const handles = handlesRef.current;
    if (!isSceneReady || !handles || !buildingsLoaded || buildings.length === 0)
      return;
    if (mountedBuildingsRef.current === buildings && handles.buildings) return;

    const attachBuildings = (buffers: BuildingsGeometryBuffers) => {
      if (handlesRef.current !== handles) return;
      if (handles.buildings) {
        handles.scene.remove(handles.buildings.group);
        handles.buildings.dispose();
      }
      const nextBuildingsRes = assembleBuildingsResources(
        buffers,
        buildingsByIdRef.current,
      );
      nextBuildingsRes.group.visible = showBuildingsRef.current;
      handles.scene.add(nextBuildingsRes.group);
      handles.buildings = nextBuildingsRes;
      mountedBuildingsRef.current = buildings;
      syncBuildingOverlaysRef.current();
      if (isCombatRef.current && lastXRayIdsRef.current.size > 0) {
        nextBuildingsRes.setCombatXRayBuildings(lastXRayIdsRef.current);
      }
      requestRender();
    };

    const cached = getCachedBuildingsGeometryBuffers(buildings);
    if (cached) {
      attachBuildings(cached);
      return;
    }

    let cancelled = false;
    const requestToken = ++buildingsBuildTokenRef.current;
    void buildBuildingsGeometryBuffersAsync(buildings)
      .then((buffers) => {
        if (
          cancelled ||
          requestToken !== buildingsBuildTokenRef.current ||
          handlesRef.current !== handles
        ) {
          return;
        }
        attachBuildings(buffers);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [isSceneReady, buildingsLoaded, buildings, requestRender]);

  // 1.6. 렌더러 리사이즈 동기화
  useEffect(() => {
    const handles = handlesRef.current;
    if (
      !isSceneReady ||
      !handles ||
      dimensions.width <= 0 ||
      dimensions.height <= 0
    )
      return;
    handles.renderer.setSize(dimensions.width, dimensions.height);
    handles.camera.aspect = dimensions.width / dimensions.height;
    handles.camera.updateProjectionMatrix();
    requestRender();
  }, [isSceneReady, dimensions.width, dimensions.height, requestRender]);

  // 1.7. 탈출구(EXIT) 마커 동기화
  useEffect(() => {
    const handles = handlesRef.current;
    if (!isSceneReady || !handles) return;
    const exitPositions = (raidRules?.extractionNodeIds ?? [])
      .map((nodeId) => nodes[nodeId])
      .filter((n): n is RoadNode2D => Boolean(n))
      .map((n) => ({ x: n.x, z: n.y }));
    handles.exitMarkers.setNodes(exitPositions);
    requestRender();
  }, [isSceneReady, raidRules, requestRender]);

  // 1.8. 포인터 인터랙션 (좌드래그 팬, 우클릭/Shift/2손가락 회전·기울기, 핀치/휠 줌, 3D 레이캐스팅)
  useEffect(() => {
    const host = canvasHostRef.current;
    const handles = handlesRef.current;
    if (!isSceneReady || !host || !handles) return;

    const { camera } = handles;
    const activePointers = new Map<
      number,
      { clientX: number; clientY: number }
    >();

    let mode: "none" | "pan" | "orbit" | "twoFinger" = "none";
    let hasMovedBeyondThreshold = false;
    let dragStartClientX = 0;
    let dragStartClientY = 0;
    let panAnchorGround: { x: number; z: number } | null = null;
    let orbitStartYaw = 0;
    let orbitStartPitch = 0;

    let twoFingerStartDist = 0;
    let twoFingerStartScale = DEFAULT_NAV_SCALE;
    let twoFingerPrevAngle = 0;
    let twoFingerStartCenterY = 0;
    let twoFingerStartPitch = DEFAULT_NAV_PITCH_RAD;
    let twoFingerAnchorGround: { x: number; z: number } | null = null;

    let hoveredKey: string | null = null;

    const getViewportHeight = () => Math.max(1, host.clientHeight || 1);

    const markManualStart = () => {
      cancelCameraTween();
      manualOverrideRef.current = true;
      manualIdleSinceRef.current = null;
    };

    const markManualEnd = () => {
      if (isNavigatingBoolRef.current && activePointers.size === 0) {
        manualIdleSinceRef.current = performance.now();
      }
    };

    const applyZoomAtScreenPoint = (
      nextScaleRaw: number,
      clientX: number,
      clientY: number,
      anchorGround: { x: number; z: number } | null,
    ) => {
      const rect = host.getBoundingClientRect();
      const vh = getViewportHeight();
      const state = cameraStateRef.current;
      const nextScale = clampScale(nextScaleRaw);
      state.distance = distanceForScale(nextScale, vh);

      // 크게 줌아웃 시 자동으로 탑다운(0°)으로 세워줌
      const pitchCap = computeZoomPitchCap(nextScale);
      if (state.pitch > pitchCap) {
        state.pitch = pitchCap;
      }

      if (anchorGround) {
        applyCameraStateToPerspectiveCamera(camera, state);
        const after = screenToGroundPoint(clientX, clientY, rect, camera);
        if (after) {
          const clamped = clampTarget(
            state.targetX + (anchorGround.x - after.x),
            state.targetZ + (anchorGround.z - after.z),
            MAP_BOUNDS,
          );
          state.targetX = clamped.targetX;
          state.targetZ = clamped.targetZ;
        }
      }
      applyCameraStateToPerspectiveCamera(camera, state);
      requestRender();
    };

    const findHitTarget = (clientX: number, clientY: number) => {
      const rect = host.getBoundingClientRect();
      const ground = screenToGroundPoint(clientX, clientY, rect, camera);
      const eqScale = scaleForDistance(
        cameraStateRef.current.distance,
        getViewportHeight(),
      );

      // 1. 탈출구(EXIT) 노드 우선 검사 (반경 11)
      if (ground) {
        const exitIds = raidRulesRef.current?.extractionNodeIds ?? [];
        for (const exitId of exitIds) {
          const n = nodes[exitId];
          if (!n) continue;
          const dx = ground.x - n.x;
          const dz = ground.z - n.y;
          if (dx * dx + dz * dz <= 11 * 11) {
            return { type: "exit" as const, nodeId: exitId, node: n };
          }
        }
      }

      // 2. 도로 노드 검사 (showNodes 활성화 시)
      if (ground && showNodesRef.current) {
        const hitRadius = DEFAULT_NODE_RADIUS + 4;
        const candidates = searchRTreeIndex<IndexedNode>(nodesRTree, {
          minX: ground.x - hitRadius,
          minY: ground.z - hitRadius,
          maxX: ground.x + hitRadius,
          maxY: ground.z + hitRadius,
        }).results;

        let closestNode: IndexedNode | null = null;
        let minDistSq = hitRadius * hitRadius;
        for (const item of candidates) {
          const dx = ground.x - item.x;
          const dz = ground.z - item.y;
          const dSq = dx * dx + dz * dz;
          if (dSq <= minDistSq) {
            minDistSq = dSq;
            closestNode = item;
          }
        }
        if (closestNode) {
          return {
            type: "node" as const,
            nodeId: closestNode.id,
            node: closestNode,
          };
        }
      }

      // 3. 3D 건물 프리즘 레이캐스팅 (showBuildings && fog 배율 이상)
      if (showBuildingsRef.current && eqScale >= FOG_VISIBLE_MIN_SCALE) {
        const ray = buildScreenRay(clientX, clientY, rect, camera);
        if (ray) {
          const hitBuilding = raycastBuildingPrism(
            ray,
            buildingsRTreeRef.current,
            (b) =>
              isBuildingLockedDown(
                b,
                activeRaidTimeRef.current,
                activeRaidIdRef.current ?? "",
              ),
          );
          if (hitBuilding) {
            return { type: "building" as const, building: hitBuilding };
          }
        }
      }

      return null;
    };

    const evaluateHover = (clientX: number, clientY: number) => {
      if (
        isCombatRef.current ||
        outroActiveRef.current ||
        isNavigatingBoolRef.current ||
        mode !== "none"
      ) {
        return;
      }

      // 호버 판정 (3D R-Tree + 건물 프리즘 교차)
      const hit = findHitTarget(clientX, clientY);
      if (!hit) {
        if (hoveredKey !== null) {
          hoveredKey = null;
          handles.hoverOverlay.clear();
          host.style.cursor = "default";
          resetHoverHud();
        }
        return;
      }

      if (hit.type === "exit") {
        const nextKey = `exit-${hit.nodeId}`;
        if (hoveredKey !== nextKey) {
          hoveredKey = nextKey;
          handles.hoverOverlay.clear();
          host.style.cursor = "pointer";
          resetHoverHud();
        }
        return;
      }

      if (hit.type === "node") {
        const nextKey = `node-${hit.nodeId}`;
        if (hoveredKey !== nextKey) {
          hoveredKey = nextKey;
          handles.hoverOverlay.clear();
          requestRender();
          host.style.cursor = "pointer";
          const el = document.getElementById("hud-hover-detail");
          if (el) el.style.display = "none";
        }
        return;
      }

      if (hit.type === "building") {
        const b = hit.building;
        const nextKey = `building-${b.id}`;
        if (hoveredKey !== nextKey) {
          hoveredKey = nextKey;
          const isLocked = isBuildingLockedDown(
            b,
            activeRaidTimeRef.current,
            activeRaidIdRef.current ?? "",
          );
          handles.hoverOverlay.setBuilding(b, isLocked);
          requestRender();
          host.style.cursor = isLocked ? "not-allowed" : "pointer";

          const el = document.getElementById("hud-hover-detail");
          if (el) {
            const district = getBuildingDistrict(b);
            const exp = explorationRef.current;
            const isCrafted = exp?.usedCraftBuildingIds.includes(b.id) ?? false;
            const isLooted = exp?.lootedBuildingIds.includes(b.id) ?? false;
            const categoryKo = b.category
              ? (BUILDING_CATEGORY_KO[b.category] ?? b.category)
              : null;
            const craftTierLabel = b.category
              ? resolveBuildingMaxCraftTier(b) >= 2
                ? "T1·T2 조합가능"
                : "T1 전용 조합"
              : null;
            const title = formatBuildingTooltipTitle(b.name, categoryKo);
            const statusFlags = isLocked
              ? "봉쇄됨 (진입 불가)"
              : [
                  isLooted ? "수색완료" : null,
                  b.category ? (isCrafted ? "조합소진" : craftTierLabel) : null,
                ]
                  .filter(Boolean)
                  .join(" / ");
            el.style.display = "block";
            el.innerHTML = `
              <div style="color: ${isLocked ? "#ff7162" : "#fafafa"}; font-size: 11px; font-weight: 700; margin-bottom: 2px; letter-spacing: 0.4px;">
                ${title}
              </div>
              <div style="font-size: 11px; color: #b0b3be; font-family: monospace; line-height: 1.4;">
                ${district.name}${statusFlags ? `<br /><span style="color: ${isLocked ? "#ff7162" : "#e2e4ea"};">${statusFlags}</span>` : ""}
              </div>
            `;
          }
        }
      }
    };

    const hoverScheduler = createHoverRaycastScheduler({
      onEvaluate: evaluateHover,
    });

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleCombatClick = (e: MouseEvent) => {
      if (outroActiveRef.current || !isCombatRef.current) return;
      const rect = host.getBoundingClientRect();
      const picked = handles.combatController.pickUnitAt(
        e.clientX,
        e.clientY,
        rect,
        camera,
      );
      setSelectedCombatantId(picked);
    };

    const handlePointerDown = (e: PointerEvent) => {
      hoverScheduler.cancel();
      if (outroActiveRef.current) return;
      if (isCombatRef.current) return;
      if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 2) return;

      activePointers.set(e.pointerId, {
        clientX: e.clientX,
        clientY: e.clientY,
      });
      activePointerCountRef.current = activePointers.size;
      host.setPointerCapture(e.pointerId);

      const rect = host.getBoundingClientRect();
      const state = cameraStateRef.current;

      if (activePointers.size === 2) {
        markManualStart();
        const [p1, p2] = Array.from(activePointers.values());
        if (p1 && p2) {
          mode = "twoFinger";
          hasMovedBeyondThreshold = true;
          twoFingerStartDist = Math.max(
            1,
            Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY),
          );
          twoFingerStartScale = scaleForDistance(
            state.distance,
            getViewportHeight(),
          );
          twoFingerPrevAngle = Math.atan2(
            p2.clientY - p1.clientY,
            p2.clientX - p1.clientX,
          );
          twoFingerStartCenterY = (p1.clientY + p2.clientY) / 2;
          twoFingerStartPitch = state.pitch;
          const centerX = (p1.clientX + p2.clientX) / 2;
          const centerY = (p1.clientY + p2.clientY) / 2;
          twoFingerAnchorGround = screenToGroundPoint(
            centerX,
            centerY,
            rect,
            camera,
          );
        }
        return;
      }

      if (activePointers.size === 1) {
        hasMovedBeyondThreshold = false;
        dragStartClientX = e.clientX;
        dragStartClientY = e.clientY;
        const isOrbitGesture =
          e.pointerType === "mouse" && (e.button === 2 || e.shiftKey);

        if (isOrbitGesture) {
          mode = "orbit";
          orbitStartYaw = state.yaw;
          orbitStartPitch = state.pitch;
          markManualStart();
        } else {
          mode = "pan";
          panAnchorGround = screenToGroundPoint(
            e.clientX,
            e.clientY,
            rect,
            camera,
          );
        }
        benchmarkStatsRef.current.lastFrameTime = performance.now();
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (isCombatRef.current || outroActiveRef.current) {
        hoverScheduler.cancel();
        return;
      }

      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, {
          clientX: e.clientX,
          clientY: e.clientY,
        });
      }

      const state = cameraStateRef.current;

      if (mode === "twoFinger" && activePointers.size >= 2) {
        const [p1, p2] = Array.from(activePointers.values());
        if (p1 && p2) {
          const currentDist = Math.max(
            1,
            Math.hypot(p2.clientX - p1.clientX, p2.clientY - p1.clientY),
          );
          const currentAngle = Math.atan2(
            p2.clientY - p1.clientY,
            p2.clientX - p1.clientX,
          );
          const centerX = (p1.clientX + p2.clientX) / 2;
          const centerY = (p1.clientY + p2.clientY) / 2;

          // 두 손가락 회전(yaw, 직전 프레임 누적 델타로 ±180° 경계 점프 방지) + 상하 기울기(pitch) + 핀치 줌
          const angleDelta = shortestAngleDelta(
            twoFingerPrevAngle,
            currentAngle,
          );
          twoFingerPrevAngle = currentAngle;
          state.yaw -= angleDelta;
          const dyPitch = twoFingerStartCenterY - centerY;
          const nextScale =
            twoFingerStartScale * (currentDist / twoFingerStartDist);
          const pitchCap = computeZoomPitchCap(clampScale(nextScale));
          state.pitch = Math.min(
            pitchCap,
            clampPitch(twoFingerStartPitch + dyPitch * 0.006),
          );

          applyZoomAtScreenPoint(
            nextScale,
            centerX,
            centerY,
            twoFingerAnchorGround,
          );
        }
        return;
      }

      if (mode === "orbit") {
        const dx = e.clientX - dragStartClientX;
        const dy = e.clientY - dragStartClientY;
        if (!hasMovedBeyondThreshold && Math.hypot(dx, dy) > 4) {
          hasMovedBeyondThreshold = true;
        }
        if (hasMovedBeyondThreshold) {
          const eqScale = scaleForDistance(state.distance, getViewportHeight());
          const pitchCap = computeZoomPitchCap(eqScale);
          state.yaw = orbitStartYaw + dx * 0.0065;
          state.pitch = Math.min(
            pitchCap,
            clampPitch(orbitStartPitch - dy * 0.0055),
          );
          applyCameraStateToPerspectiveCamera(camera, state);
          requestRender();
        }
        return;
      }

      if (mode === "pan") {
        const dx = e.clientX - dragStartClientX;
        const dy = e.clientY - dragStartClientY;
        if (!hasMovedBeyondThreshold && Math.hypot(dx, dy) > 4) {
          hasMovedBeyondThreshold = true;
          markManualStart();
        }
        if (hasMovedBeyondThreshold && panAnchorGround) {
          const rect = host.getBoundingClientRect();
          const currentGround = screenToGroundPoint(
            e.clientX,
            e.clientY,
            rect,
            camera,
          );
          if (currentGround) {
            const clamped = clampTarget(
              state.targetX + (panAnchorGround.x - currentGround.x),
              state.targetZ + (panAnchorGround.z - currentGround.z),
              MAP_BOUNDS,
            );
            state.targetX = clamped.targetX;
            state.targetZ = clamped.targetZ;
            applyCameraStateToPerspectiveCamera(camera, state);
            requestRender();
          }

          const now = performance.now();
          if (benchmarkStatsRef.current.lastFrameTime > 0) {
            benchmarkStatsRef.current.frameDeltas.push(
              now - benchmarkStatsRef.current.lastFrameTime,
            );
          }
          benchmarkStatsRef.current.lastFrameTime = now;
        }
        return;
      }

      if (isNavigatingBoolRef.current) {
        hoverScheduler.cancel();
        return;
      }

      hoverScheduler.schedule(e.clientX, e.clientY);
    };

    const handlePointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      activePointerCountRef.current = activePointers.size;
      if (host.hasPointerCapture(e.pointerId)) {
        host.releasePointerCapture(e.pointerId);
      }

      if (mode === "twoFinger") {
        if (activePointers.size === 1) {
          const remaining = Array.from(activePointers.values())[0]!;
          const rect = host.getBoundingClientRect();
          mode = "pan";
          hasMovedBeyondThreshold = true;
          dragStartClientX = remaining.clientX;
          dragStartClientY = remaining.clientY;
          panAnchorGround = screenToGroundPoint(
            remaining.clientX,
            remaining.clientY,
            rect,
            camera,
          );
          return;
        }
        mode = "none";
        markManualEnd();
        syncTelemetry();
        return;
      }

      const prevMode = mode;
      mode = "none";
      panAnchorGround = null;

      if (prevMode === "none") return;

      if (hasMovedBeyondThreshold) {
        markManualEnd();
        syncTelemetry();

        const { rTreeSearchTimes, frameDeltas } = benchmarkStatsRef.current;
        if (frameDeltas.length > 0) {
          const validDeltas = frameDeltas.filter((d) => d > 0);
          if (validDeltas.length > 0) {
            const avgDelta =
              validDeltas.reduce((a, b) => a + b, 0) / validDeltas.length;
            const maxDelta = Math.max(...validDeltas);
            const avgFps = 1000 / avgDelta;
            const minFps = 1000 / maxDelta;
            const avgSearchMs =
              rTreeSearchTimes.length > 0
                ? rTreeSearchTimes.reduce((a, b) => a + b, 0) /
                  rTreeSearchTimes.length
                : 0;
            const totalBuildTimeMs =
              nodeTreeBuildTimeMs + buildingTreeBuildTimeMsRef.current;

            console.log(
              `[Three.js 3D + R-Tree Benchmark] Build: ${totalBuildTimeMs.toFixed(3)}ms | Cull: ${avgSearchMs.toFixed(3)}ms | Avg: ${avgFps.toFixed(1)} FPS | Min: ${minFps.toFixed(1)} FPS`,
            );
          }
          benchmarkStatsRef.current.rTreeSearchTimes = [];
          benchmarkStatsRef.current.frameDeltas = [];
          benchmarkStatsRef.current.lastFrameTime = 0;
        }
        return;
      }

      // 탭/클릭 선택
      if (
        isCombatRef.current ||
        isNavigatingBoolRef.current ||
        prevMode === "orbit"
      ) {
        return;
      }
      const hit = findHitTarget(e.clientX, e.clientY);
      if (!hit) return;

      if (hit.type === "exit" || hit.type === "node") {
        selectTargetRef.current(hit.nodeId);
      } else if (hit.type === "building") {
        selectTargetRef.current(hit.building.roadNodeId, hit.building);
      }
    };

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (isCombatRef.current || outroActiveRef.current) return;

      markManualStart();
      const rect = host.getBoundingClientRect();
      const vh = getViewportHeight();
      const state = cameraStateRef.current;
      const oldScale = scaleForDistance(state.distance, vh);
      const anchor = screenToGroundPoint(e.clientX, e.clientY, rect, camera);
      const scaleBy = 1.15;
      const nextScale = e.deltaY < 0 ? oldScale * scaleBy : oldScale / scaleBy;
      applyZoomAtScreenPoint(nextScale, e.clientX, e.clientY, anchor);

      if (isNavigatingBoolRef.current && activePointers.size === 0) {
        manualIdleSinceRef.current = performance.now();
      }

      if (zoomTimeoutRef.current) clearTimeout(zoomTimeoutRef.current);
      zoomTimeoutRef.current = setTimeout(() => {
        syncTelemetry();
      }, 150);
    };

    const handlePointerLeave = () => {
      hoverScheduler.cancel();
      if (hoveredKey !== null) {
        hoveredKey = null;
        handles.hoverOverlay.clear();
        host.style.cursor = "default";
        resetHoverHud();
      }
    };

    host.addEventListener("contextmenu", handleContextMenu);
    host.addEventListener("click", handleCombatClick);
    host.addEventListener("pointerdown", handlePointerDown);
    host.addEventListener("pointermove", handlePointerMove);
    host.addEventListener("pointerup", handlePointerUp);
    host.addEventListener("pointercancel", handlePointerUp);
    host.addEventListener("pointerleave", handlePointerLeave);
    host.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      hoverScheduler.dispose();
      host.removeEventListener("contextmenu", handleContextMenu);
      host.removeEventListener("click", handleCombatClick);
      host.removeEventListener("pointerdown", handlePointerDown);
      host.removeEventListener("pointermove", handlePointerMove);
      host.removeEventListener("pointerup", handlePointerUp);
      host.removeEventListener("pointercancel", handlePointerUp);
      host.removeEventListener("pointerleave", handlePointerLeave);
      host.removeEventListener("wheel", handleWheel);
    };
  }, [isSceneReady, requestRender, resetHoverHud, setSelectedCombatantId]);

  // 2. 최초 마운트 시 캐릭터 위치 기준 기본 3D 내비게이션 구도(52°, scale 3.0) 정렬
  const hasInitialCameraAlignRef = useRef(false);
  useEffect(() => {
    if (hasInitialCameraAlignRef.current) return;
    if (!isSceneReady || dimensions.width === 0 || dimensions.height === 0)
      return;
    if (!isInitializedRef.current) return;
    if (isNavigating || isCombat || outroActive) return;

    const playerPos =
      playerCoordsRef.current ||
      (nodes[currentNodeId]
        ? { x: nodes[currentNodeId]!.x, y: nodes[currentNodeId]!.y }
        : null);
    if (!playerPos) return;

    hasInitialCameraAlignRef.current = true;
    const dist = distanceForScale(DEFAULT_NAV_SCALE, dimensions.height);
    const yaw = degToRad(playerRotationRef.current);
    const target = computeNavigationTargetXZ(
      playerPos.x,
      playerPos.y,
      yaw,
      DEFAULT_NAV_PITCH_RAD,
      dist,
    );

    cameraStateRef.current = {
      targetX: target.targetX,
      targetZ: target.targetZ,
      distance: dist,
      pitch: DEFAULT_NAV_PITCH_RAD,
      yaw,
    };
    requestRender();
    syncTelemetry();
  }, [
    isSceneReady,
    dimensions.width,
    dimensions.height,
    currentNodeId,
    playerCoords,
    isNavigating,
    isCombat,
    outroActive,
    requestRender,
  ]);

  // 2.1. 교전 진입 시 도로를 바라보는 눈높이 구도로 내려가고, 종료 시 52° 내비게이션 구도로 복귀
  useEffect(() => {
    if (!isSceneReady || dimensions.width === 0 || dimensions.height === 0)
      return;

    const playerPos =
      playerCoordsRef.current ||
      playerCoords ||
      (nodes[currentNodeId]
        ? { x: nodes[currentNodeId]!.x, y: nodes[currentNodeId]!.y }
        : { x: 0, y: 0 });
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const yaw = degToRad(playerRotationRef.current);
    const dist = distanceForScale(DEFAULT_NAV_SCALE, dimensions.height);
    const navState: CameraState3D = {
      ...computeNavigationTargetXZ(
        playerPos.x,
        playerPos.y,
        yaw,
        DEFAULT_NAV_PITCH_RAD,
        dist,
      ),
      distance: dist,
      pitch: DEFAULT_NAV_PITCH_RAD,
      yaw,
    };

    if (isCombat) {
      const enteredFromMap = !wasCombatRef.current;
      wasCombatRef.current = true;
      manualOverrideRef.current = false;
      manualIdleSinceRef.current = null;
      combatAnchorRef.current = {
        originX: playerPos.x,
        originZ: playerPos.y,
        yawRad: chooseStreetYaw({
          origin: playerPos,
          preferredYaw: yaw,
          roadYaws: collectRoadYaws(playerPos, nodes, edges),
          buildingsRTree: buildingsRTreeRef.current,
          ignoredBuildingId:
            characterDataRef.current?.raw.activeRaid?.currentBuildingId ?? null,
        }),
      };

      cancelCameraTween();
      const viewChanged = combatViewRef.current.setCombat(
        true,
        performance.now(),
        !enteredFromMap || reduceMotion,
      );
      // 전투 중인 화면을 다시 열면 돌아갈 지도 시점이 없으므로 플레이어 위치로 맞춘다.
      if (viewChanged && !enteredFromMap) cameraStateRef.current = navState;
      requestRender();
    } else if (wasCombatRef.current && !outroActive) {
      wasCombatRef.current = false;
      combatViewRef.current.setCombat(false, performance.now(), reduceMotion);
      startCameraTween(navState, 600, syncTelemetry);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isSceneReady,
    isCombat,
    dimensions.width,
    dimensions.height,
    currentNodeId,
    playerCoords,
  ]);

  // 2.1.5. 3D 전투 컨트롤러 상태 동기화 (고빈도 전투 이벤트는 Jotai store.sub으로 직접 구독)
  useCombatSceneStoreSync({
    isSceneReady,
    isCombat,
    battleLog,
    characterId: characterData?.raw.id,
    selectedUnitId: selectedCombatantId,
    playbackSpeed,
    getController: () => handlesRef.current?.combatController,
    getAnchor: () => combatAnchorRef.current,
    requestRender,
  });

  // 탐사 종료 직전 라이브 카메라 상태 및 노드 좌표를 캡처할 수 있도록 리더 등록
  useEffect(() => {
    if (outroActive) return;
    const unregisterCamera = registerLiveMapCameraReader(() => {
      const vh = Math.max(
        1,
        dimensionsRef.current.height || containerRef.current?.clientHeight || 1,
      );
      return cameraStateToSnapshot(cameraStateRef.current, vh);
    });
    const unregisterNodeCoords = registerLiveMapNodeCoordsReader((nodeId) => {
      const node = nodes[nodeId];
      return node ? { x: node.x, y: node.y } : null;
    });
    return () => {
      unregisterCamera();
      unregisterNodeCoords();
    };
  }, [outroActive]);

  // 2.1.5. 탐사 종료 연출: 현재 카메라 상태에서 높은 정북 시점(1.35배율, 18°, yaw = 0°)으로 부드럽게 줌아웃
  useEffect(() => {
    if (outroPhase !== "zoomOut") {
      outroZoomStartedRef.current = false;
    }

    if (
      !isSceneReady ||
      !outroFocus ||
      !outroPhase ||
      dimensions.width === 0 ||
      dimensions.height === 0
    ) {
      return;
    }

    const startState = resolveOutroStartState(
      outroFocus,
      outroStartCamera,
      dimensions.height,
      degToRad(playerRotationRef.current),
    );
    const endState = resolveOutroEndState(outroFocus, dimensions.height);

    if (outroPhase === "fadeHud" || outroPhase === "hold") {
      cancelCameraTween();
      cameraStateRef.current = startState;
      requestRender();
      syncTelemetry();
      return;
    }
    if (outroPhase === "settled") {
      cancelCameraTween();
      cameraStateRef.current = endState;
      requestRender();
      syncTelemetry();
      return;
    }

    if (outroZoomStartedRef.current) {
      if (cameraTweenRef.current) {
        cameraTweenRef.current.end = endState;
      } else {
        cameraStateRef.current = endState;
        syncTelemetry();
      }
      requestRender();
      return;
    }

    outroZoomStartedRef.current = true;
    startCameraTween(endState, OUTRO_ZOOM_SECONDS * 1000, syncTelemetry);
  }, [
    isSceneReady,
    outroFocus,
    outroStartCamera,
    outroPhase,
    dimensions.width,
    dimensions.height,
    requestRender,
    startCameraTween,
  ]);

  // 2.2. 캐릭터 HUD 클릭 시 플레이어 기본 3D 구도로 즉시 복귀
  useEffect(() => {
    if (focusPlayerTrigger === 0) return;
    if (
      !isSceneReady ||
      isCombat ||
      dimensions.width === 0 ||
      dimensions.height === 0
    ) {
      return;
    }

    const playerPos =
      playerCoordsRef.current ||
      playerCoords ||
      (nodes[currentNodeId]
        ? { x: nodes[currentNodeId]!.x, y: nodes[currentNodeId]!.y }
        : null);
    if (!playerPos) return;

    manualOverrideRef.current = false;
    manualIdleSinceRef.current = null;
    const dist = distanceForScale(DEFAULT_NAV_SCALE, dimensions.height);
    const yaw = degToRad(playerRotationRef.current);
    const target = computeNavigationTargetXZ(
      playerPos.x,
      playerPos.y,
      yaw,
      DEFAULT_NAV_PITCH_RAD,
      dist,
    );

    startCameraTween(
      {
        targetX: target.targetX,
        targetZ: target.targetZ,
        distance: dist,
        pitch: DEFAULT_NAV_PITCH_RAD,
        yaw,
      },
      450,
      syncTelemetry,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPlayerTrigger]);

  // 2.3. 추천 목적지 선택 시 출발지~도착지 경로가 한눈에 들어오도록 이동·축소
  useEffect(() => {
    if (!focusRouteTarget) return;
    if (
      !isSceneReady ||
      isCombat ||
      dimensions.width === 0 ||
      dimensions.height === 0
    ) {
      return;
    }

    const path = findShortestPath(currentNodeId, focusRouteTarget.nodeId);
    const routeNodeIds =
      path.length > 0 ? path : [currentNodeId, focusRouteTarget.nodeId];
    const points: { x: number; y: number }[] = [];
    const startPos = playerCoordsRef.current || playerCoords;
    if (startPos) points.push(startPos);
    for (const id of routeNodeIds) {
      const n = nodes[id];
      if (n) points.push({ x: n.x, y: n.y });
    }
    if (points.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const pt of points) {
      minX = Math.min(minX, pt.x);
      maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y);
      maxY = Math.max(maxY, pt.y);
    }

    const availW = Math.max(120, dimensions.width - 120);
    const availH = Math.max(120, dimensions.height - 280);
    const rawScale = Math.min(
      availW / Math.max(maxX - minX, 80),
      availH / Math.max(maxY - minY, 80),
    );
    const targetScale = Math.max(
      MIN_ZOOM_SCALE,
      Math.min(DEFAULT_NAV_SCALE, rawScale),
    );
    const targetPitch = Math.min(
      DEFAULT_NAV_PITCH_RAD,
      computeZoomPitchCap(targetScale),
    );
    const centerX = (minX + maxX) / 2;
    const centerZ = (minY + maxY) / 2;
    const clamped = clampTarget(centerX, centerZ, MAP_BOUNDS);

    manualOverrideRef.current = true;
    manualIdleSinceRef.current = null;
    startCameraTween(
      {
        targetX: clamped.targetX,
        targetZ: clamped.targetZ,
        distance: distanceForScale(targetScale, dimensions.height),
        pitch: targetPitch,
        yaw: 0,
      },
      520,
      syncTelemetry,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRouteTarget]);

  // [BENCHMARK] 컬링 연산 시간(ms) 상태 (개발자 패널용)
  const [cullingTimeMs, setCullingTimeMs] = useState<number>(0);

  const visibleBounds = useMemo(() => {
    const { width, height } = dimensions;
    const { targetX, targetZ, scale } = stageTelemetry;
    const safeScale = Math.max(0.2, scale);
    const halfW = width / (2 * safeScale) + 120;
    const halfH = height / (2 * safeScale) + 120;
    return {
      minX: targetX - halfW,
      minY: targetZ - halfH,
      maxX: targetX + halfW,
      maxY: targetZ + halfH,
    };
  }, [stageTelemetry, dimensions]);

  const visibleNodeData = useMemo(() => {
    const res = searchRTreeIndex<IndexedNode>(nodesRTree, visibleBounds);
    return {
      indices: new Set<number>(res.results.map((item) => item.id)),
      searchTimeMs: res.searchTimeMs,
    };
  }, [visibleBounds]);

  const visibleBuildingData = useMemo(() => {
    const res = searchRTreeIndex<Building3D>(buildingsRTree, visibleBounds);
    return {
      buildings: res.results,
      searchTimeMs: res.searchTimeMs,
    };
  }, [buildingsRTree, visibleBounds]);

  const visibleNodeIndices = visibleNodeData.indices;
  const visibleBuildings = visibleBuildingData.buildings;

  useEffect(() => {
    const totalMs =
      visibleNodeData.searchTimeMs + visibleBuildingData.searchTimeMs;
    setCullingTimeMs(totalMs);
    benchmarkStatsRef.current.rTreeSearchTimes.push(totalMs);
  }, [visibleNodeData, visibleBuildingData]);

  // 스캔된 노드 반경 내 탐색 불가(탐색해도 나오지 않는) 일반 건물 증분 수집
  const collectInactiveNormalBuildings = (
    scannedNodeIds: Iterable<number>,
    discoveredSet: ReadonlySet<number>,
    incremental = true,
  ): Set<number> => {
    return incremental
      ? inactiveBuildingsTracker.collectIncremental(
          scannedNodeIds,
          discoveredSet,
        )
      : inactiveBuildingsTracker.collectWithCache(
          scannedNodeIds,
          discoveredSet,
        );
  };

  // 건물 수색 완료 / 봉쇄 / 스캔 비활성화 틴트 및 봉쇄 임박 경고 펄스 동기화
  const syncBuildingOverlays = () => {
    const handles = handlesRef.current;
    if (!handles) return;

    const currentExp = explorationRef.current;
    const lootedSet = new Set(currentExp?.lootedBuildingIds ?? []);
    const effectiveDiscoveredSet = scanMaskActiveRef.current
      ? visibleDiscoveredIdsRef.current
      : new Set(currentExp?.discoveredBuildingIds ?? []);
    const effectiveScannedNodeIds = scanMaskActiveRef.current
      ? visibleScannedNodeIdsRef.current
      : new Set(currentExp?.scannedNodeIds ?? []);
    const inactiveSet = collectInactiveNormalBuildings(
      effectiveScannedNodeIds,
      effectiveDiscoveredSet,
      true,
    );
    if (scanMaskActiveRef.current) {
      for (const id of pulseDimmedIdsRef.current) {
        inactiveSet.add(id);
      }
    }
    const raidTime = activeRaidTimeRef.current;
    const combatNow = isCombatRef.current;

    const { lockedSet, warningBuildings } = queryRaidLockdownState(
      raidLockdownIndexRef.current,
      raidTime,
      combatNow,
    );

    if (handles.buildings) {
      handles.buildings.updateTint(
        lootedSet,
        lockedSet,
        inactiveSet,
        effectiveDiscoveredSet,
      );
    }
    const hasWarnings = handles.lockdownWarning.updateBuildings(
      combatNow ? [] : warningBuildings,
    );
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const nowMs = performance.now();
    lockdownPulseSchedulerRef.current?.sync({
      active: hasWarnings,
      isCombat: combatNow,
      reducedMotion,
      nowMs,
    });
    if (hasWarnings && !combatNow) {
      handles.lockdownWarning.setPulseAlpha(
        lockdownPulseSchedulerRef.current?.computeAlpha(nowMs) ?? 0.48,
      );
    } else {
      handles.lockdownWarning.setPulseAlpha(0);
    }
    requestRender();
  };
  syncBuildingOverlaysRef.current = syncBuildingOverlays;

  const triggerScanPulseAt = (
    originX: number,
    originZ: number,
    discoveredIds: readonly number[],
    preKnownDiscovered: ReadonlySet<number>,
    preScannedNodeIds: ReadonlySet<number>,
    lootedIds: ReadonlySet<number>,
    raidTime: number,
    raidId: string,
  ) => {
    const handles = handlesRef.current;
    if (!handles) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      scanMaskActiveRef.current = false;
      pulseDimmedIdsRef.current.clear();
      syncBuildingOverlaysRef.current();
      return;
    }

    const discoveredSet = new Set(discoveredIds);
    const alreadyInactiveSet = collectInactiveNormalBuildings(
      preScannedNodeIds,
      preKnownDiscovered,
      false,
    );
    const queryMargin = BUILDING_SCAN_RADIUS + 20;
    const candidates = searchRTreeIndex<Building3D>(buildingsRTree, {
      minX: originX - queryMargin,
      minY: originZ - queryMargin,
      maxX: originX + queryMargin,
      maxY: originZ + queryMargin,
    }).results;

    const dimTargets: ScanDimTarget[] = [];
    const revealTargets: ScanRevealTarget[] = [];
    for (const b of candidates) {
      if (b.category) continue;
      if (lootedIds.has(b.id) || isBuildingLockedDown(b, raidTime, raidId))
        continue;
      const center = getBuildingCenter(b);
      const distance = Math.hypot(center.x - originX, center.y - originZ);
      if (distance > BUILDING_SCAN_RADIUS) continue;

      if (discoveredSet.has(b.id)) {
        if (!preKnownDiscovered.has(b.id)) {
          revealTargets.push({
            buildingId: b.id,
            distance,
          });
        }
      } else if (!alreadyInactiveSet.has(b.id)) {
        dimTargets.push({
          buildingId: b.id,
          distance,
        });
      }
    }

    handles.scanPulse.trigger(originX, originZ, dimTargets, revealTargets, {
      onDimBatch: (buildingIds) => {
        for (const id of buildingIds) {
          pulseDimmedIdsRef.current.add(id);
        }
        if (handles.buildings) {
          handles.buildings.markDimmed(buildingIds, performance.now());
        }
        requestRender();
      },
      onRevealBatch: (buildingIds) => {
        for (const id of buildingIds) {
          visibleDiscoveredIdsRef.current.add(id);
        }
        if (handles.buildings) {
          handles.buildings.markDiscoveredBatch(buildingIds, performance.now());
        }
        requestRender();
      },
      onComplete: () => {
        scanMaskActiveRef.current = false;
        pulseDimmedIdsRef.current.clear();
        syncBuildingOverlaysRef.current();
        requestRender();
      },
    });
    requestRender();
  };

  useEffect(() => {
    if (!isSceneReady) return;
    syncBuildingOverlaysRef.current();
  }, [isSceneReady, isCombat, exploration, activeRaidTime, activeRaidId]);

  // 레이드 시작 직후 첫 진입 시 1회성 초기 스캔 펄스 발동
  useEffect(() => {
    if (
      !isSceneReady ||
      isCombat ||
      isNavigating ||
      !activeRaidId ||
      pendingInitialScanRaidId !== activeRaidId
    ) {
      return;
    }
    const pos = playerCoordsRef.current;
    if (!pos || (pos.x === 0 && pos.y === 0)) return;
    setPendingInitialScanRaidId(null);

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      scanMaskActiveRef.current = false;
      pulseDimmedIdsRef.current.clear();
      syncBuildingOverlaysRef.current();
      return;
    }

    const originNode = nodes[currentNodeId] ?? pos;
    visibleDiscoveredIdsRef.current = new Set();
    visibleScannedNodeIdsRef.current = new Set();
    pulseDimmedIdsRef.current.clear();
    scanMaskActiveRef.current = true;
    syncBuildingOverlaysRef.current();
    triggerScanPulseAt(
      originNode.x,
      originNode.y,
      exploration?.discoveredBuildingIds ?? [],
      new Set(),
      new Set(),
      new Set(exploration?.lootedBuildingIds ?? []),
      activeRaidTime,
      activeRaidId,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isSceneReady,
    isCombat,
    isNavigating,
    activeRaidId,
    pendingInitialScanRaidId,
    playerCoords,
    exploration,
  ]);

  // 구역 하이라이트 동기화
  useEffect(() => {
    const handles = handlesRef.current;
    if (!isSceneReady || !handles) return;
    handles.districts.updateHighlight(highlightedDistrictIds, !isCombat);
    requestRender();
  }, [isSceneReady, isCombat, highlightedDistrictIds, requestRender]);

  // 고정 레시피와 일치하는 미사용·미봉쇄 제작 시설 상시 마커 동기화
  useEffect(() => {
    const handles = handlesRef.current;
    if (!isSceneReady || !handles) return;
    const pinnedRecipe = pinnedRecipeId
      ? getRecipeById(pinnedRecipeId)
      : undefined;
    if (!pinnedRecipe || isCombat) {
      handles.craftFacilityMarkers.setFacilities([]);
      handles.craftFacilityMarkers.setVisible(false);
      requestRender();
      return;
    }
    const eligibleBuildings = filterEligibleCraftBuildings(
      specialBuildings,
      pinnedRecipe,
      exploration?.usedCraftBuildingIds ?? [],
      (b) =>
        isBuildingLockedDownInIndex(raidLockdownIndex, b.id, activeRaidTime),
      (b) =>
        maxCraftTierByBuildingId.get(b.id) ?? resolveBuildingMaxCraftTier(b),
    );
    const categoryKo =
      BUILDING_CATEGORY_KO[pinnedRecipe.buildingCategory] ??
      pinnedRecipe.buildingCategory;
    handles.craftFacilityMarkers.setFacilities(
      eligibleBuildings.flatMap((b) => {
        let cx = 0;
        let cz = 0;
        if (b.coordinates.length > 0) {
          const center = centerByBuildingId.get(b.id) ?? getBuildingCenter(b);
          cx = center.x;
          cz = center.y;
        } else {
          const roadNode = nodes[b.roadNodeId];
          if (!roadNode) return [];
          cx = roadNode.x;
          cz = roadNode.y;
        }
        const maxTier =
          maxCraftTierByBuildingId.get(b.id) ?? resolveBuildingMaxCraftTier(b);
        return [
          {
            x: cx,
            z: cz,
            height: b.extrudedHeight,
            label: `${categoryKo} T${maxTier}`,
          },
        ];
      }),
    );
    handles.craftFacilityMarkers.setVisible(true);
    requestRender();
  }, [
    isSceneReady,
    isCombat,
    pinnedRecipeId,
    specialBuildings,
    centerByBuildingId,
    maxCraftTierByBuildingId,
    raidLockdownIndex,
    exploration?.usedCraftBuildingIds,
    activeRaidTime,
    requestRender,
  ]);

  // 최단 경로 계산
  useEffect(() => {
    if (targetNodeId !== null) {
      const path = findShortestPath(currentNodeId, targetNodeId);
      setShortestPath(path);
    } else {
      setShortestPath([]);
      setTargetBuildingId(null);
    }
  }, [currentNodeId, targetNodeId, setShortestPath, setTargetBuildingId]);

  const activeBuildingId =
    characterData?.raw.activeRaid?.currentBuildingId ?? null;
  // 전투 종료나 대기 상태 복귀 시 이미 목적지에 도달해 있으면 목적지 선택을 정리한다.
  useEffect(() => {
    if (isNavigating || isCombat || targetNodeId === null) return;
    if (currentNodeId !== targetNodeId) return;
    if (targetBuildingId === null || activeBuildingId === targetBuildingId) {
      setTargetNodeId(null);
      setTargetBuildingId(null);
    }
  }, [
    isNavigating,
    isCombat,
    targetNodeId,
    targetBuildingId,
    currentNodeId,
    activeBuildingId,
    setTargetNodeId,
    setTargetBuildingId,
  ]);

  const shortestCoordPath = useMemo(() => {
    const startPos = playerCoords ?? nodes[currentNodeId];
    if (!startPos) return [];
    return buildCoordPath(shortestPath, startPos, targetBuilding);
  }, [currentNodeId, playerCoords, shortestPath, targetBuilding]);

  const shortestPathPoints = useMemo(
    () => shortestCoordPath.flatMap(({ x, y }) => [x, y]),
    [shortestCoordPath],
  );

  const characterId = characterData?.raw.id;
  const activeRaidVersion = characterData?.raw.activeRaid?.version;
  const pathKey = shortestPath.join(",");
  const pathRiskQuery = useQuery({
    queryKey: [
      "raid-path-risk",
      characterId,
      activeRaidId,
      activeRaidVersion,
      pathKey,
    ],
    queryFn: async ({ signal }) => {
      if (!characterId || shortestPath.length < 2) return null;
      return readApiResponse<RaidPathRiskResult>(
        await apiFetch(
          `${API_BASE_URL}/character/${characterId}/raid/path-risk`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: shortestPath }),
            signal,
          },
        ),
      );
    },
    enabled: Boolean(
      characterId &&
      activeRaidId &&
      !isNavigating &&
      !isCombat &&
      shortestPath.length >= 2,
    ),
    staleTime: 10000,
  });

  const coordSegmentRisks = useMemo<PathSegmentRisk[] | undefined>(() => {
    const riskData = pathRiskQuery.data;
    const serverRisks =
      riskData && riskData.raidId === activeRaidId
        ? riskData.segmentRisks
        : undefined;
    if (!serverRisks || shortestCoordPath.length < 2) return undefined;

    const totalSegs = shortestCoordPath.length - 1;
    const firstNode = nodes[shortestPath[0]!];
    const hasStartOffset =
      shortestPath.length > 0 &&
      (Math.abs(shortestCoordPath[0]!.x - (firstNode?.x ?? 0)) > 0.1 ||
        Math.abs(shortestCoordPath[0]!.y - (firstNode?.y ?? 0)) > 0.1);
    const risks: PathSegmentRisk[] = [];
    for (let segIdx = 0; segIdx < totalSegs; segIdx += 1) {
      if (hasStartOffset && segIdx === 0) {
        risks.push(serverRisks[0] ?? "safe");
      } else {
        const hopIdx = hasStartOffset ? segIdx - 1 : segIdx;
        risks.push(
          serverRisks[hopIdx] ?? serverRisks[serverRisks.length - 1] ?? "safe",
        );
      }
    }
    return risks;
  }, [activeRaidId, pathRiskQuery.data, shortestCoordPath, shortestPath]);

  const coordSegmentRisksRef = useRef<PathSegmentRisk[] | undefined>(
    coordSegmentRisks,
  );
  coordSegmentRisksRef.current = coordSegmentRisks;

  // 3D 최단 경로 리본 및 목적지 마커 동기화
  useEffect(() => {
    const handles = handlesRef.current;
    if (!isSceneReady || !handles) return;

    if (!isNavigating) {
      if (targetNodeId === null || isCombat) {
        handles.pathRibbon.clear();
      } else {
        handles.pathRibbon.update(
          shortestPathPoints,
          activeNoiseAreas,
          coordSegmentRisks,
        );
      }
    }

    if (targetNodeId !== null && !isCombat) {
      const tx = targetBuilding
        ? getBuildingCenter(targetBuilding).x
        : (nodes[targetNodeId]?.x ?? 0);
      const ty = targetBuilding
        ? getBuildingCenter(targetBuilding).y
        : (nodes[targetNodeId]?.y ?? 0);
      handles.targetMarker.setPosition(tx, ty);
      handles.targetMarker.setVisible(true);
    } else {
      handles.targetMarker.setVisible(false);
    }
    requestRender();
  }, [
    activeNoiseAreas,
    coordSegmentRisks,
    isSceneReady,
    isNavigating,
    isCombat,
    shortestPathPoints,
    targetNodeId,
    targetBuilding,
    requestRender,
  ]);

  // 플레이어 마커 & 시야 안개 동기화
  useEffect(() => {
    const handles = handlesRef.current;
    if (!isSceneReady || !handles || !playerCoords) return;
    playerCoordsRef.current = playerCoords;
    handles.fogOverlay.setPosition(playerCoords.x, playerCoords.y);
    handles.playerMarker.setPosition(playerCoords.x, playerCoords.y);
    handles.playerMarker.setVisible(!isCombat);
    requestRender();
  }, [isSceneReady, playerCoords, isCombat, requestRender]);

  useEffect(() => {
    const handles = handlesRef.current;
    if (!isSceneReady || !handles || isNavigatingBoolRef.current) return;
    handles.playerMarker.setRotationDeg(playerRotation);
    requestRender();
  }, [isSceneReady, playerRotation, requestRender]);

  // 서버 DB의 currentNodeId 동기화
  useEffect(() => {
    if (characterData && !isNavigating && !isCombat && !outroActive) {
      const serverNodeId = characterData.raw.currentNodeId;
      if (typeof serverNodeId === "number" && nodes[serverNodeId]) {
        if (serverNodeId !== currentNodeId || !isInitializedRef.current) {
          setCurrentNodeId(serverNodeId);
          const buildingId = characterData.raw.activeRaid?.currentBuildingId;
          const matchedBuilding = buildings.find(
            (b) =>
              b.roadNodeId === serverNodeId &&
              (buildingId === undefined || b.id === buildingId),
          );
          const initPos = matchedBuilding
            ? getBuildingCenter(matchedBuilding)
            : { x: nodes[serverNodeId]!.x, y: nodes[serverNodeId]!.y };

          setPlayerCoords(initPos);
          playerCoordsRef.current = initPos;
          isInitializedRef.current = true;
        } else if (buildingsLoaded) {
          const buildingId = characterData.raw.activeRaid?.currentBuildingId;
          if (buildingId != null) {
            const matchedBuilding = buildingsById.get(buildingId);
            if (
              matchedBuilding &&
              matchedBuilding.roadNodeId === serverNodeId
            ) {
              const center = getBuildingCenter(matchedBuilding);
              if (
                Math.hypot(
                  playerCoordsRef.current.x - center.x,
                  playerCoordsRef.current.y - center.y,
                ) > 0.1
              ) {
                setPlayerCoords(center);
                playerCoordsRef.current = center;
              }
            }
          }
        }
      }
    }
  }, [
    characterData,
    isNavigating,
    isCombat,
    outroActive,
    currentNodeId,
    buildings,
    buildingsById,
    buildingsLoaded,
    setCurrentNodeId,
    setPlayerCoords,
  ]);

  const navigatingStateRef = useRef(isNavigating);
  navigatingStateRef.current = isNavigating;

  // 3D 근거리 소음 파동 정리
  useEffect(() => {
    return () => {
      noiseSchedulerRef.current?.clear();
      requestRender();
    };
  }, [activeRaidId, isCombat, isSceneReady, requestRender]);

  // 3D 근거리 소음 파동 제어 (단일 공용 스케줄러 + 유휴 next-due 타이머 + 모션 축소 대응)
  useEffect(() => {
    const scheduler = noiseSchedulerRef.current;
    if (!isSceneReady || !scheduler) return;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    scheduler.syncAreas(activeNoiseAreas, performance.now(), {
      isCombat,
      isNavigating: navigatingStateRef.current,
      reducedMotion,
    });
  }, [activeRaidId, isCombat, isSceneReady, activeNoiseAreas]);

  // 5.5. 등속 이동 보간 루프 (1-Hop Gate + 조우 처리 + 남은 경로 갱신)
  useEffect(() => {
    if (
      !isNavigating ||
      targetNodeId === null ||
      shortestPath.length === 0 ||
      isCombat
    ) {
      return;
    }

    const displayCoords = navigationPathCoordsRef.current;
    const fullPath = shortestPath;
    const hasRoadHops = fullPath.length > 1;
    if (displayCoords.length <= 1) return;
    lockCameraYawRef.current = !hasRoadHops;

    const hasStartPos =
      displayCoords.length > 0 &&
      fullPath.length > 0 &&
      (Math.abs(displayCoords[0]!.x - (nodes[fullPath[0]!]?.x ?? 0)) > 0.1 ||
        Math.abs(displayCoords[0]!.y - (nodes[fullPath[0]!]?.y ?? 0)) > 0.1);

    // 서버 응답이 조우를 포함하더라도 표시용 경로는 자르지 않고 내부 중단 지점만 분리해 관리한다.
    let stopCoordCount = displayCoords.length;
    let stopNodeId: number | undefined = fullPath[fullPath.length - 1];

    currentPathStepRef.current = 1;

    const startC = displayCoords[0];
    const nextC = displayCoords[1];
    if (startC && nextC) {
      const dx = nextC.x - startC.x;
      const dy = nextC.y - startC.y;
      const initialAngleDeg =
        Math.hypot(dx, dy) > 0.5
          ? (Math.atan2(dy, dx) * 180) / Math.PI + 90
          : playerRotationRef.current;
      playerRotationRef.current = initialAngleDeg;
      markerDisplayDegRef.current = initialAngleDeg;
      if (hasRoadHops) {
        cameraTargetYawRef.current = samplePathLookAheadYaw(
          displayCoords,
          startC,
          1,
          degToRad(initialAngleDeg),
        );
      }
      setPlayerRotation(initialAngleDeg);
      handlesRef.current?.playerMarker.setRotationDeg(initialAngleDeg);
    }

    let totalDistance = 0;
    for (let i = 0; i < displayCoords.length - 1; i++) {
      const c1 = displayCoords[i];
      const c2 = displayCoords[i + 1];
      if (c1 && c2) {
        totalDistance += Math.hypot(c2.x - c1.x, c2.y - c1.y);
      }
    }

    let accumulatedDistance = 0;
    let lastReportedProgress = 0;
    setNavigationProgress(0);
    let animId = 0;
    let lastTime = performance.now();
    let hopGateWaitStart: number | null = null;
    let cameraCatchUpStart: number | null = null;
    const minSpeed = 20;
    const maxSpeed = 120;

    const updatePlayerMarkerAndFog = (
      px: number,
      py: number,
      angleDeg?: number,
    ) => {
      const handles = handlesRef.current;
      if (!handles) return;
      handles.playerMarker.setPosition(px, py);
      handles.fogOverlay.setPosition(px, py);
      if (angleDeg !== undefined) {
        playerRotationRef.current = angleDeg;
      }
      requestRender();
    };

    const hasCameraArrived = (px: number, py: number) => {
      if (!followPlayerRef.current || manualOverrideRef.current) return true;
      const state = cameraStateRef.current;
      const vh = Math.max(1, dimensionsRef.current.height || 1);
      const navDist = distanceForScale(DEFAULT_NAV_SCALE, vh);
      const target = computeNavigationTargetXZ(
        px,
        py,
        state.yaw,
        DEFAULT_NAV_PITCH_RAD,
        navDist,
      );
      return (
        Math.hypot(
          state.targetX - target.targetX,
          state.targetZ - target.targetZ,
        ) < 1.5 && Math.abs(state.distance - navDist) < 4
      );
    };

    const initialRisks = coordSegmentRisksRef.current;
    const initialNoiseAreas = noiseAreasRef.current;
    const navSegmentRisks: PathSegmentRisk[] = [];
    for (let segIdx = 0; segIdx < displayCoords.length - 1; segIdx += 1) {
      const p1 = displayCoords[segIdx]!;
      const p2 = displayCoords[segIdx + 1]!;
      navSegmentRisks.push(
        initialRisks?.[segIdx] ??
          classifyPathSegmentRisk(p1.x, p1.y, p2.x, p2.y, initialNoiseAreas),
      );
    }

    const flatDisplayCoords = new Float64Array(displayCoords.length * 2);
    for (let i = 0; i < displayCoords.length; i += 1) {
      const coord = displayCoords[i]!;
      flatDisplayCoords[i * 2] = coord.x;
      flatDisplayCoords[i * 2 + 1] = coord.y;
    }
    const scratchRemainingPoints: number[] = [];
    const scratchRemainingRisks: PathSegmentRisk[] = [];

    const syncRemainingPathRibbon = (
      startStepIdx: number,
      riskStartIdx: number,
      headX?: number,
      headY?: number,
    ) => {
      const remainingCoordCount = Math.max(
        0,
        displayCoords.length - startStepIdx,
      );
      const hasHead = headX !== undefined && headY !== undefined;
      const pointOffset = hasHead ? 2 : 0;
      scratchRemainingPoints.length = pointOffset + remainingCoordCount * 2;
      if (hasHead) {
        scratchRemainingPoints[0] = headX;
        scratchRemainingPoints[1] = headY;
      }
      const flatStart = startStepIdx * 2;
      for (let i = 0; i < remainingCoordCount * 2; i += 1) {
        scratchRemainingPoints[pointOffset + i] =
          flatDisplayCoords[flatStart + i]!;
      }

      const remainingRiskCount = Math.max(
        0,
        navSegmentRisks.length - riskStartIdx,
      );
      scratchRemainingRisks.length = remainingRiskCount;
      for (let i = 0; i < remainingRiskCount; i += 1) {
        scratchRemainingRisks[i] = navSegmentRisks[riskStartIdx + i]!;
      }

      handlesRef.current?.pathRibbon.update(
        scratchRemainingPoints,
        noiseAreasRef.current,
        scratchRemainingRisks,
      );
      requestRender();
    };

    const tick = (time: number) => {
      const deltaTime = (time - lastTime) / 1000;
      lastTime = time;

      const stepIdx = currentPathStepRef.current;

      if (stepIdx >= stopCoordCount) {
        const res = navigateRaidResponseRef.current;
        const isEncounterStop = Boolean(
          res &&
          res.encounterTriggered &&
          res.stopNodeId === stopNodeId &&
          res.battleLog,
        );
        const finalPos = displayCoords[stopCoordCount - 1];
        if (finalPos !== undefined) {
          if (!isEncounterStop) {
            if (cameraCatchUpStart === null) {
              cameraCatchUpStart = performance.now();
            }
            const forceArrived = performance.now() - cameraCatchUpStart > 2000;

            if (!hasCameraArrived(finalPos.x, finalPos.y) && !forceArrived) {
              playerCoordsRef.current = finalPos;
              updatePlayerMarkerAndFog(finalPos.x, finalPos.y);
              animId = requestAnimationFrame(tick);
              return;
            }

            cameraCatchUpStart = null;
          }

          if (stopNodeId !== undefined) setCurrentNodeId(stopNodeId);
          setPlayerCoords(finalPos);
          if (stopCoordCount > 1) {
            const prevPos = displayCoords[stopCoordCount - 2];
            if (
              prevPos &&
              Math.hypot(finalPos.x - prevPos.x, finalPos.y - prevPos.y) > 0.5
            ) {
              const finalAngle =
                (Math.atan2(finalPos.y - prevPos.y, finalPos.x - prevPos.x) *
                  180) /
                  Math.PI +
                90;
              playerRotationRef.current = finalAngle;
              markerDisplayDegRef.current = finalAngle;
              if (hasRoadHops) {
                cameraTargetYawRef.current = degToRad(finalAngle);
              }
              setPlayerRotation(finalAngle);
            }
          }
        }
        if (!isEncounterStop) {
          setTargetNodeId(null);
          setTargetBuildingId(null);
        }
        lockCameraYawRef.current = false;
        setIsNavigating(false);
        syncTelemetry();

        if (isEncounterStop && res?.battleLog) {
          scanMaskActiveRef.current = false;
          pulseDimmedIdsRef.current.clear();
          handlesRef.current?.scanPulse.cancel();
          triggerCombat(res.battleLog);
        } else {
          if (res && !res.encounterTriggered) {
            setNoiseSignals(raidNoiseState(res.raid.id, res));
          }
          if (hasRoadHops && finalPos) {
            const nextExp = res?.raid.exploration ?? explorationRef.current;
            const nextDiscovered = nextExp?.discoveredBuildingIds ?? [];
            const nextLooted = new Set(nextExp?.lootedBuildingIds ?? []);
            const preKnown = new Set(visibleDiscoveredIdsRef.current);
            const preScanned = new Set(visibleScannedNodeIdsRef.current);
            const originNode =
              (stopNodeId !== undefined ? nodes[stopNodeId] : undefined) ??
              finalPos;
            triggerScanPulseAt(
              originNode.x,
              originNode.y,
              nextDiscovered,
              preKnown,
              preScanned,
              nextLooted,
              res?.raid.time ?? activeRaidTimeRef.current,
              res?.raid.id ?? activeRaidIdRef.current ?? "",
            );
          } else {
            scanMaskActiveRef.current = false;
            pulseDimmedIdsRef.current.clear();
            syncBuildingOverlaysRef.current();
          }
        }
        return;
      }

      const nextPos = displayCoords[stepIdx];
      if (nextPos === undefined) {
        lockCameraYawRef.current = false;
        setIsNavigating(false);
        return;
      }

      let currentPos = playerCoordsRef.current;
      if (!currentPos || (currentPos.x === 0 && currentPos.y === 0)) {
        const prevPos = displayCoords[stepIdx - 1];
        if (prevPos) {
          currentPos = { x: prevPos.x, y: prevPos.y };
          playerCoordsRef.current = currentPos;
        } else {
          lockCameraYawRef.current = false;
          setIsNavigating(false);
          return;
        }
      }

      const dx = nextPos.x - currentPos.x;
      const dy = nextPos.y - currentPos.y;
      const distance = Math.hypot(dx, dy);
      const angleDeg =
        distance > 0.5 ? (Math.atan2(dy, dx) * 180) / Math.PI + 90 : undefined;

      const progress =
        totalDistance > 0
          ? Math.min(1.0, Math.max(0.0, accumulatedDistance / totalDistance))
          : 1.0;
      if (
        progress - lastReportedProgress >= 0.01 ||
        (progress >= 1.0 && lastReportedProgress < 1.0)
      ) {
        lastReportedProgress = progress;
        setNavigationProgress(progress);
      }
      const speedFactor = Math.sin(progress * Math.PI);
      const currentSpeed = minSpeed + (maxSpeed - minSpeed) * speedFactor;

      const responseGateStepIdx = hasRoadHops && hasStartPos ? 2 : 1;
      let finalSpeed = currentSpeed;
      if (hasRoadHops && stepIdx === responseGateStepIdx) {
        finalSpeed = currentSpeed * 0.3;
        if (navigateRaidResponseRef.current === null) {
          const prevNode = nodes[fullPath[0] ?? currentNodeId];
          const nextNode = nodes[fullPath[1]!];
          if (prevNode && nextNode) {
            const hopTotalDistance = Math.hypot(
              nextNode.x - prevNode.x,
              nextNode.y - prevNode.y,
            );
            if (hopTotalDistance > 0) {
              const ratio = distance / hopTotalDistance;
              if (ratio < 0.7) {
                const easedFactor = Math.sin(((ratio / 0.7) * Math.PI) / 2);
                finalSpeed = 2 + (finalSpeed - 2) * easedFactor;
              }
            }
          }
        }
      }

      const step = finalSpeed * deltaTime;

      if (distance <= step) {
        if (stepIdx === responseGateStepIdx) {
          if (navigateRaidResponseRef.current === null) {
            if (hopGateWaitStart === null) hopGateWaitStart = performance.now();
            if (performance.now() - hopGateWaitStart > 15000) {
              console.warn(
                "[1-Hop Gate] Server response timed out; stopping navigation.",
              );
              scanMaskActiveRef.current = false;
              pulseDimmedIdsRef.current.clear();
              syncBuildingOverlaysRef.current();
              setTargetNodeId(null);
              lockCameraYawRef.current = false;
              setIsNavigating(false);
              const activeCharacter = characterDataRef.current?.raw;
              if (activeCharacter) {
                void queryClient.invalidateQueries({
                  queryKey: characterKey(
                    activeCharacter.userId,
                    activeCharacter.id,
                  ),
                });
              }
              hopGateWaitStart = null;
              return;
            }
            const holdPos = { x: nextPos.x, y: nextPos.y };
            playerCoordsRef.current = holdPos;
            updatePlayerMarkerAndFog(holdPos.x, holdPos.y, angleDeg);
            animId = requestAnimationFrame(tick);
            return;
          }
          hopGateWaitStart = null;

          const res = navigateRaidResponseRef.current;
          if (
            hasRoadHops &&
            res?.encounterTriggered &&
            res.stopNodeId !== undefined
          ) {
            const stopIndex = fullPath.indexOf(res.stopNodeId, 1);
            if (stopIndex !== -1) {
              stopNodeId = fullPath[stopIndex];
              stopCoordCount = stopIndex + (hasStartPos ? 2 : 1);
            }
          }
        }

        const hopRes = navigateRaidResponseRef.current;
        const pathIdx = hasStartPos ? stepIdx - 1 : stepIdx;
        if (hopRes?.hopNoiseSignals && pathIdx >= 1) {
          const hopAreas = hopRes.hopNoiseSignals[pathIdx - 1];
          if (hopAreas) {
            setNoiseSignals(
              hopAreas.length
                ? { raidId: hopRes.raid.id, areas: hopAreas }
                : null,
            );
          }
        }

        const arrivedPos = { x: nextPos.x, y: nextPos.y };
        playerCoordsRef.current = arrivedPos;
        accumulatedDistance += distance;

        updatePlayerMarkerAndFog(arrivedPos.x, arrivedPos.y, angleDeg);
        if (hasRoadHops) {
          cameraTargetYawRef.current = samplePathLookAheadYaw(
            displayCoords,
            arrivedPos,
            stepIdx + 1,
            cameraTargetYawRef.current,
          );
        }

        syncRemainingPathRibbon(stepIdx, stepIdx);

        currentPathStepRef.current += 1;
        animId = requestAnimationFrame(tick);
      } else {
        const ratio = distance > 0 ? step / distance : 0;
        const newPos = {
          x: currentPos.x + dx * ratio,
          y: currentPos.y + dy * ratio,
        };

        playerCoordsRef.current = newPos;
        accumulatedDistance += step;

        updatePlayerMarkerAndFog(newPos.x, newPos.y, angleDeg);
        if (hasRoadHops) {
          cameraTargetYawRef.current = samplePathLookAheadYaw(
            displayCoords,
            newPos,
            stepIdx,
            cameraTargetYawRef.current,
          );
        }

        syncRemainingPathRibbon(
          stepIdx,
          Math.max(0, stepIdx - 1),
          newPos.x,
          newPos.y,
        );

        animId = requestAnimationFrame(tick);
      }
    };

    animId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(animId);
      setNavigationProgress(0);
      setNavigationStartTime(null);
      handlesRef.current?.pathRibbon.clear();
      requestRender();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNavigating, isCombat]);

  return (
    <div className={styles.canvasContainer} ref={containerRef}>
      {!isCombat && showDevPanel && (
        <div
          className={styles.infoPanel}
          onMouseDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          <div
            className={styles.expandableHeader}
            onClick={() => setIsStatusExpanded(!isStatusExpanded)}
            style={{ marginTop: 0, paddingTop: 0, borderTop: "none" }}
          >
            <span className={styles.sectionLabel}>NETWORK MATRIX 3D</span>
            <span className={styles.expandIcon({ expanded: isStatusExpanded })}>
              ▼
            </span>
          </div>

          <div
            className={styles.expandableContent({ expanded: isStatusExpanded })}
          >
            <div className={styles.metricRow} style={{ marginTop: "12px" }}>
              <span className={styles.metricLabel}>Total Nodes / Edges</span>
              <span className={styles.metricValue}>
                {nodes.length} / {edges.length}
              </span>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Total Buildings</span>
              <span className={styles.metricValue}>{buildings.length}</span>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Culling CPU Time</span>
              <span className={styles.metricValue}>
                {cullingTimeMs.toFixed(3)} ms
              </span>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Visible Nodes (R-Tree)</span>
              <span className={styles.metricValue}>
                {showNodes ? visibleNodeIndices.size : 0} (
                {showNodes
                  ? Math.round((visibleNodeIndices.size / nodes.length) * 100)
                  : 0}
                %)
              </span>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>
                Visible Buildings (R-Tree)
              </span>
              <span className={styles.metricValue}>
                {showBuildings ? visibleBuildings.length : 0} (
                {showBuildings && buildings.length > 0
                  ? Math.round(
                      (visibleBuildings.length / buildings.length) * 100,
                    )
                  : 0}
                %)
              </span>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Zoom Factor</span>
              <span className={styles.metricValue}>
                {Math.round(stageTelemetry.scale * 100)}%
              </span>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Viewport Area</span>
              <span className={styles.metricValue}>
                {dimensions.width}x{dimensions.height}
              </span>
            </div>
          </div>

          <div
            className={styles.expandableHeader}
            onClick={() => setIsOptionsExpanded(!isOptionsExpanded)}
          >
            <span className={styles.sectionLabel}>Rendering Config</span>
            <span
              className={styles.expandIcon({ expanded: isOptionsExpanded })}
            >
              ▼
            </span>
          </div>

          <div
            className={styles.expandableContent({
              expanded: isOptionsExpanded,
            })}
          >
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Display Nodes</span>
              <button
                type="button"
                className={styles.toggleButton({ active: showNodes })}
                onClick={() => {
                  setShowNodes(!showNodes);
                  resetHoverHud();
                }}
              >
                {showNodes ? "ON" : "OFF"}
              </button>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Display Edges</span>
              <button
                type="button"
                className={styles.toggleButton({ active: showEdges })}
                onClick={() => setShowEdges(!showEdges)}
              >
                {showEdges ? "ON" : "OFF"}
              </button>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Display Buildings</span>
              <button
                type="button"
                className={styles.toggleButton({ active: showBuildings })}
                onClick={() => {
                  setShowBuildings(!showBuildings);
                  resetHoverHud();
                }}
              >
                {showBuildings ? "ON" : "OFF"}
              </button>
            </div>
            <div className={styles.metricRow}>
              <span className={styles.metricLabel}>Track Player</span>
              <button
                type="button"
                className={styles.toggleButton({ active: followPlayer })}
                onClick={() => setFollowPlayer(!followPlayer)}
              >
                {followPlayer ? "ON" : "OFF"}
              </button>
            </div>
          </div>

          <div
            className={styles.hoverDetail}
            id="hud-hover-detail"
            style={{ display: "none" }}
          />

          <div className={styles.controlHint}>
            Drag: Pan · R-Drag/2F: Rotate·Tilt · Wheel/Pinch: Zoom
          </div>
        </div>
      )}

      {!isCombat && showDevPanel && targetNodeId !== null && (
        <div
          className={styles.navigationPanel}
          onMouseDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          <div className={styles.navInfoArea}>
            <span
              className={styles.sectionLabel}
              style={{ display: "block", marginBottom: "4px" }}
            >
              Navigation Matrix
            </span>
            <div
              className={styles.metricRow}
              style={{
                margin: 0,
                display: "flex",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              <div
                style={{ display: "flex", gap: "4px", alignItems: "center" }}
              >
                <span className={styles.metricLabel}>Current:</span>
                <span className={styles.metricValue}>
                  Node #{currentNodeId}
                </span>
              </div>
              <div
                style={{ display: "flex", gap: "4px", alignItems: "center" }}
              >
                <span className={styles.metricLabel}>Target:</span>
                <span className={styles.metricValue}>Node #{targetNodeId}</span>
              </div>
              <div
                style={{ display: "flex", gap: "4px", alignItems: "center" }}
              >
                <span className={styles.metricLabel}>Cost:</span>
                <span className={styles.metricValue}>
                  {shortestPath.length > 0
                    ? `${shortestPath.length - 1} hops`
                    : "UNREACHABLE"}
                </span>
              </div>
            </div>
          </div>

          <div className={styles.navButtonArea}>
            <button
              type="button"
              className={styles.navButton({ primary: true })}
              disabled={shortestPathPoints.length < 4 || isNavigating}
              onClick={() => startNavigation(shortestPath, targetBuilding)}
            >
              {isNavigating ? "IN TRANSIT..." : "START NAVIGATION"}
            </button>
            <button
              type="button"
              className={styles.navButton({ primary: false })}
              disabled={isNavigating}
              onClick={() => {
                setTargetNodeId(null);
                setTargetBuildingId(null);
              }}
            >
              CANCEL
            </button>
          </div>
        </div>
      )}

      <div
        ref={canvasHostRef}
        style={{
          width: "100%",
          height: "100%",
          touchAction: "none",
          pointerEvents: "auto",
        }}
      />
      {webglFault && fallbackMode !== "silent" && (
        <WebGLFallbackCard
          variant="map"
          reason={webglFault.reason}
          onRetry={handleRetryWebGL}
        />
      )}
    </div>
  );
};

export default memo(MapGraphCanvas, (prevProps, nextProps) => {
  return (
    prevProps.isCombat === nextProps.isCombat &&
    prevProps.fallbackMode === nextProps.fallbackMode
  );
});
