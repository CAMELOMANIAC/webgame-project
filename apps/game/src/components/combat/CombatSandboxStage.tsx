import type { BattleLog } from "@webgame/types";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BoxGeometry,
  DirectionalLight,
  EdgesGeometry,
  FogExp2,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
} from "three";

import {
  combatForegroundSignalAtom,
  selectedCombatantIdAtom,
} from "@/atoms/battleLayoutAtom";
import { combatUnitsByIdAtom } from "@/atoms/combatProjectionAtom";
import {
  battlePlaybackSpeedAtom,
  displayEventsAtom,
  processedEventsAtom,
} from "@/atoms/globalAtom";
import { CombatForegroundOverlay } from "@/components/combat/CombatForegroundOverlay";
import { CombatUnitDetailModal } from "@/components/combat/CombatUnitDetailModal";
import { WebGLFallbackCard } from "@/components/common/WebGLFallbackCard";
import { CombatScene3DController } from "@/utils/combat3d/combatSceneController";
import {
  COMBAT_NAV_SCALE,
  COMBAT_PITCH_RAD,
  computeCombatCameraTarget,
} from "@/utils/combat3d/formation";
import type { CombatAnchor3D } from "@/utils/combat3d/types";
import {
  applyCameraStateToPerspectiveCamera,
  CAMERA_FOV_DEG,
  distanceForScale,
} from "@/utils/map3d/cameraController";
import {
  bindWebGLContextEvents,
  createSafeWebGLRenderer,
  disposeWebGLRenderer,
  type WebGLFaultState,
} from "@/utils/webglRenderer";

import * as styles from "./CombatSandboxStage.css";

interface CombatSandboxStageProps {
  battleLog: BattleLog | null | undefined;
  characterId: string;
  playerHp: number;
  playerMaxHp: number;
}

const SANDBOX_ANCHOR: CombatAnchor3D = {
  originX: 0,
  originZ: 0,
  yawRad: 0,
};

interface StageBlockSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  xray?: boolean;
}

const STAGE_BUILDINGS: readonly StageBlockSpec[] = [
  // Front-left occluding building (X-Ray wireframe showcase)
  { x: -46, z: -26, w: 28, d: 26, h: 28, xray: true },
  // Left canyon
  { x: -64, z: -72, w: 30, d: 36, h: 36 },
  { x: -60, z: -120, w: 34, d: 38, h: 46 },
  // Right canyon
  { x: 52, z: -24, w: 28, d: 30, h: 30 },
  { x: 62, z: -70, w: 32, d: 38, h: 42 },
  { x: 60, z: -122, w: 36, d: 40, h: 50 },
  // Far skyline
  { x: -18, z: -165, w: 34, d: 28, h: 52 },
  { x: 26, z: -170, w: 30, d: 28, h: 44 },
];

function buildMiniStreetStage(): { group: Group; dispose: () => void } {
  const group = new Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // Road slab
  const roadGeo = new PlaneGeometry(72, 240);
  roadGeo.rotateX(-Math.PI / 2);
  const roadMat = new MeshBasicMaterial({ color: 0x0e0e12 });
  const roadMesh = new Mesh(roadGeo, roadMat);
  roadMesh.position.set(0, 0, -70);
  group.add(roadMesh);
  disposables.push(roadGeo, roadMat);

  // Sidewalks
  const walkGeo = new PlaneGeometry(16, 240);
  walkGeo.rotateX(-Math.PI / 2);
  const walkMat = new MeshBasicMaterial({ color: 0x131318 });
  const leftWalk = new Mesh(walkGeo, walkMat);
  leftWalk.position.set(-44, 0.05, -70);
  const rightWalk = new Mesh(walkGeo, walkMat);
  rightWalk.position.set(44, 0.05, -70);
  group.add(leftWalk, rightWalk);
  disposables.push(walkGeo, walkMat);

  // Center dashed road markings
  const dashGeo = new PlaneGeometry(1.1, 7);
  dashGeo.rotateX(-Math.PI / 2);
  const dashMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.16,
  });
  for (let z = 12; z >= -140; z -= 16) {
    const dash = new Mesh(dashGeo, dashMat);
    dash.position.set(0, 0.08, z);
    group.add(dash);
  }
  disposables.push(dashGeo, dashMat);

  // Buildings
  const solidMat = new MeshLambertMaterial({ color: 0x1d1d24 });
  const edgeMat = new LineBasicMaterial({
    color: 0x71717a,
    transparent: true,
    opacity: 0.24,
  });
  const xrayEdgeMat = new LineBasicMaterial({
    color: 0xfafafa,
    transparent: true,
    opacity: 0.28,
  });
  disposables.push(solidMat, edgeMat, xrayEdgeMat);

  for (const spec of STAGE_BUILDINGS) {
    const boxGeo = new BoxGeometry(spec.w, spec.h, spec.d);
    const edgesGeo = new EdgesGeometry(boxGeo);
    disposables.push(boxGeo, edgesGeo);

    if (spec.xray) {
      const wire = new LineSegments(edgesGeo, xrayEdgeMat);
      wire.position.set(spec.x, spec.h / 2, spec.z);
      wire.renderOrder = 10;
      group.add(wire);
    } else {
      const mesh = new Mesh(boxGeo, solidMat);
      mesh.position.set(spec.x, spec.h / 2, spec.z);
      const wire = new LineSegments(edgesGeo, edgeMat);
      wire.position.set(spec.x, spec.h / 2, spec.z);
      group.add(mesh, wire);
    }
  }

  return {
    group,
    dispose: () => {
      for (const item of disposables) item.dispose();
    },
  };
}

export function CombatSandboxStage({
  battleLog,
  characterId,
  playerHp,
  playerMaxHp,
}: CombatSandboxStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<CombatScene3DController | null>(null);
  const cameraRef = useRef<PerspectiveCamera | null>(null);

  const processedEvents = useAtomValue(processedEventsAtom);
  const displayEvents = useAtomValue(displayEventsAtom);
  const unitsById = useAtomValue(combatUnitsByIdAtom);
  const playbackSpeed = useAtomValue(battlePlaybackSpeedAtom);
  const [selectedUnitId, setSelectedUnitId] = useAtom(selectedCombatantIdAtom);
  const setForegroundSignal = useSetAtom(combatForegroundSignalAtom);
  const signalSeqRef = useRef(0);
  const [webglFault, setWebglFault] = useState<WebGLFaultState | null>(null);
  const [rendererEpoch, setRendererEpoch] = useState(0);
  const handleRetryWebGL = useCallback(() => {
    setWebglFault(null);
    setRendererEpoch((prev) => prev + 1);
  }, []);

  useEffect(() => {
    setSelectedUnitId(null);
  }, [battleLog, setSelectedUnitId]);

  useEffect(() => {
    const host = hostRef.current;
    const container = containerRef.current;
    if (!host || !container) return;

    const initW = Math.max(1, container.clientWidth || 390);
    const initH = Math.max(1, container.clientHeight || 720);

    const rendererResult = createSafeWebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    if (!rendererResult.ok) {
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
    scene.fog = new FogExp2(0x09090b, 0.0055);

    const camera = new PerspectiveCamera(
      CAMERA_FOV_DEG,
      initW / initH,
      1,
      2000,
    );
    cameraRef.current = camera;

    const hemiLight = new HemisphereLight(0xd4d4dc, 0x18181b, 0.95);
    const dirLight = new DirectionalLight(0xffffff, 0.65);
    dirLight.position.set(120, 260, 140);
    scene.add(hemiLight, dirLight);

    const streetStage = buildMiniStreetStage();
    scene.add(streetStage.group);

    const controller = new CombatScene3DController({
      onForegroundSignal: (type) => {
        signalSeqRef.current += 1;
        setForegroundSignal({ type, seq: signalSeqRef.current });
      },
    });
    scene.add(controller.group);
    controllerRef.current = controller;

    const handleResize = () => {
      const w = Math.max(1, container.clientWidth || 1);
      const h = Math.max(1, container.clientHeight || 1);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    const handleClick = (e: MouseEvent) => {
      const rect = host.getBoundingClientRect();
      const picked = controller.pickUnitAt(e.clientX, e.clientY, rect, camera);
      setSelectedUnitId(picked);
    };
    host.addEventListener("click", handleClick);

    let rafId = 0;
    let lastTime = performance.now();
    let isContextLost = false;

    const loop = (now: number) => {
      if (isContextLost) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      const vh = Math.max(1, container.clientHeight || 1);
      const baseDist = distanceForScale(COMBAT_NAV_SCALE, vh);
      const baseTarget = computeCombatCameraTarget(
        SANDBOX_ANCHOR,
        baseDist,
        -0.04,
      );

      const offsets = controller.update(dt, now / 1000, camera);
      applyCameraStateToPerspectiveCamera(camera, {
        targetX: baseTarget.targetX + offsets.offsetX + offsets.shakeX,
        targetZ: baseTarget.targetZ + offsets.offsetZ + offsets.shakeY,
        distance: baseDist / Math.max(1, offsets.zoomMultiplier),
        pitch: COMBAT_PITCH_RAD,
        yaw: SANDBOX_ANCHOR.yawRad,
      });

      renderer.render(scene, camera);
    };
    rafId = requestAnimationFrame(loop);

    const unbindContextEvents = bindWebGLContextEvents(renderer.domElement, {
      onContextLost: () => {
        isContextLost = true;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        setWebglFault({ reason: "context-lost" });
      },
      onContextRestored: () => {
        isContextLost = false;
        setWebglFault(null);
        setRendererEpoch((prev) => prev + 1);
      },
    });

    return () => {
      unbindContextEvents();
      if (rafId) {
        cancelAnimationFrame(rafId);
      }
      ro.disconnect();
      host.removeEventListener("click", handleClick);
      controller.dispose();
      controllerRef.current = null;
      cameraRef.current = null;
      streetStage.dispose();
      disposeWebGLRenderer(renderer, host);
    };
  }, [setForegroundSignal, setSelectedUnitId, rendererEpoch]);

  useEffect(() => {
    controllerRef.current?.syncState({
      isCombat: Boolean(battleLog),
      battleLog,
      characterId,
      anchor: SANDBOX_ANCHOR,
      processedEvents,
      displayEvents,
      unitsById,
      selectedUnitId,
      playbackSpeed,
    });
  }, [
    battleLog,
    characterId,
    processedEvents,
    displayEvents,
    unitsById,
    selectedUnitId,
    playbackSpeed,
    rendererEpoch,
  ]);

  return (
    <div ref={containerRef} className={styles.stageContainer}>
      <div ref={hostRef} className={styles.canvasHost} />
      <CombatForegroundOverlay
        isCombat={Boolean(battleLog)}
        playerHp={playerHp}
        playerMaxHp={playerMaxHp}
        bottomOffsetPx={24}
      />
      <CombatUnitDetailModal
        isCombat={Boolean(battleLog)}
        characterId={characterId}
      />
      {webglFault && (
        <WebGLFallbackCard
          variant="combat"
          reason={webglFault.reason}
          onRetry={handleRetryWebGL}
        />
      )}
    </div>
  );
}
