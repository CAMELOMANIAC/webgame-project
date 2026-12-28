import type { StatusId } from "@webgame/types";
import type { CanvasTexture } from "three";

export interface CombatAnchor3D {
  /** 플레이어 기준 월드 X (= map 2D x) */
  originX: number;
  /** 플레이어 기준 월드 Z (= map 2D y) */
  originZ: number;
  /** 북쪽(-Z)이 0인 시계 방향 회전 라디안 */
  yawRad: number;
}

export interface CombatCameraOffsets {
  offsetX: number;
  offsetZ: number;
  zoomMultiplier: number;
  shakeX: number;
  shakeY: number;
}

export interface CombatUnitVitals {
  hp: number;
  maxHp: number;
  shield: number;
  activeStatuses: readonly [StatusId, number][];
  isCasting: boolean;
}

export interface CombatUnitDescriptor {
  id: string;
  name: string;
  team: "ally" | "enemy";
  isSummon: boolean;
  vitals?: CombatUnitVitals;
}

/**
 * 추후 생존자/적 아키타입별 일러스트 빌보드 텍스처로
 * 구조 변경 없이 교체하기 위한 시각 어댑터 인터페이스.
 */
export interface CombatUnitVisualAdapter {
  resolveTexture: (unit: CombatUnitDescriptor) => CanvasTexture;
}

export type CombatForegroundSignalType = "LUNGE" | "HIT" | "DEATH";

export type TacticalPulseKind =
  | "DETONATE"
  | "INTERRUPT"
  | "CORROSION"
  | "OVERHEAT"
  | "JAM"
  | "REACTIVE";

export type CombatPopupTone =
  | "damage"
  | "critical"
  | "shield"
  | "heal"
  | "status"
  | "reactive";

export interface FormationSlot3D {
  x: number;
  y: number;
  z: number;
  isAlly: boolean;
  isSummon: boolean;
}
