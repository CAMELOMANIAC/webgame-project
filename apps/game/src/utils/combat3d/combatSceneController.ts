import {
  type BattleEvent,
  type BattleLog,
  COMBAT_LABELS,
  type PlayerState,
  REACTIVE_TRIGGER_LABELS,
  STAT_LABELS,
  STATUS_LABELS,
} from "@webgame/types";
import {
  Group,
  type PerspectiveCamera,
  Raycaster,
  Vector2,
  Vector3,
} from "three";

import {
  type AttackEffectKind,
  resolveAttackEffect,
} from "@/utils/attackEffect";
import type { UnitCombatProjection } from "@/utils/combatProjection";
import { yawToForwardXZ } from "@/utils/map3d/cameraController";

import { CombatVfx3D } from "./combatVfx3d";
import {
  computeCombatFormation,
  computePlayerMuzzleWorldPos,
} from "./formation";
import type {
  CombatAnchor3D,
  CombatCameraOffsets,
  CombatForegroundSignalType,
  CombatUnitVisualAdapter,
  CombatUnitVitals,
  TacticalPulseKind,
} from "./types";
import {
  CombatStandee3D,
  defaultCombatUnitVisualAdapter,
} from "./unitStandees";

const SHAKE_BY_EFFECT: Readonly<Record<AttackEffectKind, number>> = {
  SLASH: 2.2,
  BLUNT: 3.4,
  BURST: 1.5,
  SNIPE: 3.8,
};

export interface CombatSceneSyncParams {
  isCombat: boolean;
  battleLog: BattleLog | null | undefined;
  characterId: string | undefined;
  anchor: CombatAnchor3D;
  processedEvents: readonly BattleEvent[];
  displayEvents: readonly BattleEvent[];
  unitsById?: ReadonlyMap<string, UnitCombatProjection>;
  selectedUnitId: string | null;
  playbackSpeed: number;
}

export interface CombatScene3DControllerOptions {
  adapter?: CombatUnitVisualAdapter;
  onForegroundSignal?: (type: CombatForegroundSignalType) => void;
  isReducedMotion?: () => boolean;
}

function defaultIsReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Three.js Scene에 마운트해 MapGraphCanvas와 CombatSandboxStage 양쪽에서
 * 재사용하는 3D 전투 씬 컨트롤러.
 */
export class CombatScene3DController {
  public readonly group = new Group();
  private readonly standees = new Map<string, CombatStandee3D>();
  private readonly vfx = new CombatVfx3D();
  private readonly adapter: CombatUnitVisualAdapter;
  private readonly onForegroundSignal?: (
    type: CombatForegroundSignalType,
  ) => void;
  private readonly isReducedMotion: () => boolean;

  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();

  private activeBattleRef: BattleLog | null | undefined = null;
  private totalEventCount = 0;
  private isPlaybackComplete = false;
  private lastProcessedIndex = 0;
  private readonly deadIds = new Set<string>();
  private readonly summonedUnits: PlayerState[] = [];
  private readonly unitById = new Map<string, PlayerState>();
  private readonly lastFocusRankByUnitId = new Map<string, number>();
  private seenEventIds = new Set<string>();
  private lastAnchor: CombatAnchor3D = { originX: 0, originZ: 0, yawRad: 0 };
  private lastPlaybackSpeed = 1;

  private shakeMag = 0;
  private shakeX = 0;
  private shakeY = 0;
  private focusZoom = 1;
  private targetOffsetX = 0;
  private targetOffsetZ = 0;

  constructor(options: CombatScene3DControllerOptions = {}) {
    this.adapter = options.adapter ?? defaultCombatUnitVisualAdapter;
    this.onForegroundSignal = options.onForegroundSignal;
    this.isReducedMotion = options.isReducedMotion ?? defaultIsReducedMotion;
    this.group.add(this.vfx.group);
    this.group.visible = false;
  }

  public syncState(params: CombatSceneSyncParams): void {
    const {
      isCombat,
      battleLog,
      characterId,
      anchor,
      processedEvents,
      displayEvents,
      unitsById,
      selectedUnitId,
      playbackSpeed,
    } = params;

    this.lastAnchor = anchor;
    this.lastPlaybackSpeed = playbackSpeed;

    if (!isCombat || !battleLog) {
      if (
        this.group.visible ||
        this.standees.size > 0 ||
        this.activeBattleRef !== null ||
        this.lastProcessedIndex > 0
      ) {
        this.reset();
      }
      return;
    }

    this.group.visible = true;

    if (battleLog !== this.activeBattleRef) {
      this.activeBattleRef = battleLog;
      let totalEvents = 0;
      for (const entry of battleLog.timeline) {
        totalEvents += entry.events.length;
      }
      this.totalEventCount = totalEvents;
      this.resetIncrementalState(battleLog);
      this.seenEventIds.clear();
      this.clearStandees();
      this.vfx.clear();
      this.shakeMag = 0;
      this.focusZoom = 1;
      this.targetOffsetX = 0;
      this.targetOffsetZ = 0;
    } else if (processedEvents.length < this.lastProcessedIndex) {
      this.resetIncrementalState(battleLog);
    }

    for (let i = this.lastProcessedIndex; i < processedEvents.length; i++) {
      const ev = processedEvents[i]!;
      if (ev.type === "DEATH") {
        this.deadIds.add(ev.playerId);
      } else if (ev.type === "SUMMON") {
        this.summonedUnits.push(ev.combatant);
        this.unitById.set(ev.combatant.id, ev.combatant);
      }
      if ("targetId" in ev) {
        this.lastFocusRankByUnitId.set(ev.targetId, i * 2);
      }
      if ("actorId" in ev && ev.actorId) {
        this.lastFocusRankByUnitId.set(ev.actorId, i * 2 + 1);
      }
    }
    this.lastProcessedIndex = processedEvents.length;
    this.isPlaybackComplete =
      this.totalEventCount === 0 ||
      processedEvents.length >= this.totalEventCount;

    const selfPlayer = battleLog.initialState.players.find(
      (p) => p.id === characterId,
    );
    const selfTeamId = selfPlayer?.teamId;

    const formation = computeCombatFormation(
      anchor,
      battleLog,
      characterId,
      this.summonedUnits,
      this.deadIds,
    );

    // Create/update standees for all placed units
    const { fwdX, fwdZ } = yawToForwardXZ(anchor.yawRad);
    for (const [unitId, slot] of formation.entries()) {
      const unit = this.unitById.get(unitId);
      if (!unit) continue;
      const projected = unitsById?.get(unitId);
      const vitals: CombatUnitVitals = projected
        ? {
            hp: projected.hp,
            maxHp: projected.maxHp,
            shield: projected.shield,
            activeStatuses: projected.activeStatuses,
            isCasting: projected.castingSlots.size > 0,
          }
        : {
            hp: unit.hp,
            maxHp: unit.maxHp,
            shield: unit.shield ?? 0,
            activeStatuses: [],
            isCasting: false,
          };

      let standee = this.standees.get(unitId);
      if (!standee) {
        const spawnX = slot.x + fwdX * 16;
        const spawnZ = slot.z + fwdZ * 16;
        standee = new CombatStandee3D(
          {
            id: unit.id,
            name: unit.name,
            team: slot.isAlly ? "ally" : "enemy",
            isSummon: slot.isSummon,
            vitals,
          },
          { x: spawnX, y: slot.y, z: spawnZ },
          { x: slot.x, y: slot.y, z: slot.z },
          this.adapter,
        );
        this.standees.set(unitId, standee);
        this.group.add(standee.group);
      } else {
        standee.setTargetPosition(slot.x, slot.y, slot.z);
        standee.setVitals(vitals);
      }
      standee.setDead(false);
    }

    // Mark dead standees for collapse/fade
    for (const [unitId, standee] of this.standees.entries()) {
      if (this.deadIds.has(unitId)) {
        standee.setDead(true);
      }
    }

    // Resolve focused combatant ID (selected or latest alive actor/target)
    const aliveIds = new Set(formation.keys());
    let focusedId: string | null =
      selectedUnitId && aliveIds.has(selectedUnitId) ? selectedUnitId : null;
    if (!focusedId && aliveIds.size > 0) {
      let bestRank = -1;
      for (const unitId of aliveIds) {
        const rank = this.lastFocusRankByUnitId.get(unitId);
        if (rank !== undefined && rank > bestRank) {
          bestRank = rank;
          focusedId = unitId;
        }
      }
    }
    if (!focusedId) {
      for (const [id, slot] of formation.entries()) {
        if (!slot.isAlly) {
          focusedId = id;
          break;
        }
      }
    }
    for (const [unitId, standee] of this.standees.entries()) {
      standee.setSelected(unitId === focusedId);
    }

    // Trigger VFX & signals for newly arrived display events
    const muzzle = computePlayerMuzzleWorldPos(anchor);
    const muzzleVec = new Vector3(muzzle.x, muzzle.y, muzzle.z);

    const resolveVec = (unitId: string): Vector3 => {
      if (unitId === characterId) return muzzleVec.clone();
      const standee = this.standees.get(unitId);
      if (standee) {
        const pos = standee.getWorldPosition();
        return new Vector3(pos.x, pos.y, pos.z);
      }
      return muzzleVec.clone();
    };

    for (const event of displayEvents) {
      if (this.seenEventIds.has(event.id)) continue;
      this.seenEventIds.add(event.id);

      switch (event.type) {
        case "ATTACK": {
          const attacker = this.unitById.get(event.actorId);
          const weapon = attacker?.weapons[event.weaponIndex];
          const kind = resolveAttackEffect(weapon);
          const isPlayerActor = event.actorId === characterId;
          const isEnemyActor = Boolean(
            attacker && selfTeamId && attacker.teamId !== selfTeamId,
          );
          const from = resolveVec(event.actorId);
          const to = resolveVec(event.targetId);

          this.vfx.spawnAttackFx(
            kind,
            from,
            to,
            isEnemyActor,
            Boolean(event.isEcho),
          );

          const baseShake = SHAKE_BY_EFFECT[kind];
          this.shakeMag = Math.max(
            this.shakeMag,
            isPlayerActor || event.isEcho ? baseShake : baseShake * 0.65,
          );

          if (kind === "SNIPE" || event.isEcho) {
            this.focusZoom = Math.max(
              this.focusZoom,
              event.isEcho ? 1.18 : 1.14,
            );
            this.shiftFocusToward(to.x, to.z, 0.25);
          }

          if (isPlayerActor && (kind === "SLASH" || kind === "BLUNT")) {
            this.onForegroundSignal?.("LUNGE");
          }

          const actorStandee = this.standees.get(event.actorId);
          if (actorStandee && (kind === "SLASH" || kind === "BLUNT")) {
            actorStandee.triggerLunge(to.x, to.z);
          }

          const targetStandee = this.standees.get(event.targetId);
          if (targetStandee) {
            targetStandee.triggerKnockback(
              to.x - from.x,
              to.z - from.z,
              kind === "SNIPE" ? 7.5 : 4.2,
            );
          }
          break;
        }

        case "DAMAGE": {
          const pos = resolveVec(event.targetId);
          const isPlayerTarget = event.targetId === characterId;
          const absorbed = event.absorbedShield ?? 0;

          if (isPlayerTarget && event.amount > 0) {
            this.shakeMag = Math.max(this.shakeMag, 4.2);
            this.onForegroundSignal?.("HIT");
          } else if (event.isCritical && !isPlayerTarget) {
            this.shakeMag = Math.max(this.shakeMag, 3.6);
            this.focusZoom = Math.max(this.focusZoom, 1.16);
          }

          const targetStandee = this.standees.get(event.targetId);
          if (targetStandee) {
            targetStandee.triggerHitFlash();
          }

          let label: string;
          let tone: "damage" | "critical" | "shield" = event.isCritical
            ? "critical"
            : "damage";
          if (absorbed > 0 && event.amount === 0) {
            label = `${STAT_LABELS.shield} -${absorbed}`;
            tone = "shield";
          } else if (absorbed > 0) {
            label = event.isCritical
              ? `${COMBAT_LABELS.critAlert} -${event.amount} (${STAT_LABELS.shield} -${absorbed})`
              : `-${event.amount} (${STAT_LABELS.shield} -${absorbed})`;
          } else {
            label = event.isCritical
              ? `${COMBAT_LABELS.critAlert} -${event.amount}`
              : `-${event.amount}`;
          }
          this.vfx.spawnPopup(pos, label, tone);
          break;
        }

        case "SHIELD": {
          const pos = resolveVec(event.targetId);
          this.vfx.spawnPopup(
            pos,
            `+${event.amount} ${STAT_LABELS.shield}`,
            "shield",
          );
          break;
        }

        case "HEAL": {
          const pos = resolveVec(event.targetId);
          this.vfx.spawnPopup(
            pos,
            `+${event.amount} ${STAT_LABELS.hp}`,
            "heal",
          );
          break;
        }

        case "DETONATE": {
          const pos = resolveVec(event.targetId);
          this.vfx.spawnTacticalPulse("DETONATE", pos);
          this.vfx.spawnPopup(pos, `기폭 -${event.damage}`, "critical");
          this.shakeMag = Math.max(this.shakeMag, 4.6);
          this.focusZoom = Math.max(this.focusZoom, 1.22);
          this.shiftFocusToward(pos.x, pos.z, 0.35);
          break;
        }

        case "CAST_CANCEL": {
          if (event.reason === "INTERRUPT") {
            const pos = resolveVec(event.actorId);
            this.vfx.spawnTacticalPulse("INTERRUPT", pos);
            this.vfx.spawnPopup(pos, "시전방해", "status");
            this.shakeMag = Math.max(this.shakeMag, 2.8);
          }
          break;
        }

        case "STATUS_APPLY": {
          const pos = resolveVec(event.targetId);
          const pulseKind: TacticalPulseKind = event.status;
          this.vfx.spawnTacticalPulse(pulseKind, pos);
          this.vfx.spawnPopup(
            pos,
            `${STATUS_LABELS[event.status]} +${event.stacks}`,
            "status",
          );
          break;
        }

        case "STATUS_TICK": {
          if (event.status === "OVERHEAT" && event.amount && event.amount > 0) {
            const pos = resolveVec(event.targetId);
            this.vfx.spawnTacticalPulse("OVERHEAT", pos);
            this.vfx.spawnPopup(pos, `과열 -${event.amount}`, "status");
          }
          break;
        }

        case "REACTIVE_PROC": {
          const pos = resolveVec(event.actorId);
          this.vfx.spawnTacticalPulse("REACTIVE", pos);
          this.vfx.spawnPopup(
            pos,
            `반응 · ${REACTIVE_TRIGGER_LABELS[event.trigger]}`,
            "reactive",
          );
          this.focusZoom = Math.max(this.focusZoom, 1.12);
          break;
        }

        case "DEATH": {
          if (event.playerId === characterId) {
            this.onForegroundSignal?.("DEATH");
          }
          break;
        }

        default:
          break;
      }
    }
  }

  private shiftFocusToward(
    worldX: number,
    worldZ: number,
    weight: number,
  ): void {
    this.targetOffsetX = (worldX - this.lastAnchor.originX) * weight;
    this.targetOffsetZ = (worldZ - this.lastAnchor.originZ) * weight;
  }

  private shouldAnimateAmbient(): boolean {
    if (this.lastPlaybackSpeed === 0) return false;
    if (this.isPlaybackComplete) return false;
    if (this.isReducedMotion()) return false;
    return true;
  }

  public update(
    dt: number,
    nowSec: number,
    camera: PerspectiveCamera,
  ): CombatCameraOffsets {
    const fxDt =
      dt *
      (this.lastPlaybackSpeed === 0
        ? 0
        : Math.min(2.5, this.lastPlaybackSpeed));

    const animateAmbient = this.shouldAnimateAmbient();
    const camPos = { x: camera.position.x, z: camera.position.z };
    for (const [id, standee] of this.standees.entries()) {
      standee.update(dt, nowSec, camPos, animateAmbient);
      if (standee.isFullyGone()) {
        this.group.remove(standee.group);
        standee.dispose();
        this.standees.delete(id);
      }
    }

    this.vfx.update(fxDt > 0 ? fxDt : dt);

    // Damped focus zoom & offset return
    const focusLerp = 1 - Math.exp(-5.0 * dt);
    this.focusZoom += (1 - this.focusZoom) * focusLerp;
    this.targetOffsetX += (0 - this.targetOffsetX) * focusLerp;
    this.targetOffsetZ += (0 - this.targetOffsetZ) * focusLerp;
    if (Math.abs(1 - this.focusZoom) <= 0.001) this.focusZoom = 1;
    if (Math.abs(this.targetOffsetX) <= 0.02) this.targetOffsetX = 0;
    if (Math.abs(this.targetOffsetZ) <= 0.02) this.targetOffsetZ = 0;

    // Damped shake decay
    if (this.shakeMag > 0.08) {
      const angle = Math.random() * Math.PI * 2;
      this.shakeX = Math.cos(angle) * this.shakeMag;
      this.shakeY = Math.sin(angle) * this.shakeMag;
      this.shakeMag *= Math.exp(-12 * dt);
    } else {
      this.shakeMag = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    }

    return {
      offsetX: this.targetOffsetX,
      offsetZ: this.targetOffsetZ,
      zoomMultiplier: this.focusZoom,
      shakeX: this.shakeX,
      shakeY: this.shakeY,
    };
  }

  public hasActiveAnimations(): boolean {
    if (!this.group.visible) return false;
    if (this.vfx.hasActiveEffects()) return true;
    if (
      this.shakeMag > 0.08 ||
      Math.abs(this.focusZoom - 1) > 0.001 ||
      Math.abs(this.targetOffsetX) > 0.02 ||
      Math.abs(this.targetOffsetZ) > 0.02
    ) {
      return true;
    }
    const includeAmbient = this.shouldAnimateAmbient();
    for (const standee of this.standees.values()) {
      if (standee.hasActiveAnimation(includeAmbient)) return true;
    }
    return false;
  }

  public pickUnitAt(
    clientX: number,
    clientY: number,
    rect: DOMRect,
    camera: PerspectiveCamera,
  ): string | null {
    if (rect.width <= 0 || rect.height <= 0 || this.standees.size === 0) {
      return null;
    }
    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, camera);

    const targets = Array.from(this.standees.values()).flatMap((s) =>
      s.getPickTargets(),
    );
    const hits = this.raycaster.intersectObjects(targets, false);
    const hitId = hits[0]?.object.userData.combatantId;
    return typeof hitId === "string" ? hitId : null;
  }

  public getFocusWorldPoints(): Array<{ x: number; z: number }> {
    const pts: Array<{ x: number; z: number }> = [
      { x: this.lastAnchor.originX, z: this.lastAnchor.originZ },
    ];
    for (const standee of this.standees.values()) {
      pts.push(standee.getGroundPosition());
    }
    return pts;
  }

  private resetIncrementalState(battleLog: BattleLog | null): void {
    this.lastProcessedIndex = 0;
    this.deadIds.clear();
    this.summonedUnits.length = 0;
    this.unitById.clear();
    this.lastFocusRankByUnitId.clear();
    if (battleLog) {
      for (const player of battleLog.initialState.players) {
        this.unitById.set(player.id, player);
      }
    }
  }

  private clearStandees(): void {
    for (const standee of this.standees.values()) {
      this.group.remove(standee.group);
      standee.dispose();
    }
    this.standees.clear();
  }

  public reset(): void {
    this.activeBattleRef = null;
    this.totalEventCount = 0;
    this.isPlaybackComplete = false;
    this.resetIncrementalState(null);
    this.seenEventIds.clear();
    this.clearStandees();
    this.vfx.clear();
    this.shakeMag = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.focusZoom = 1;
    this.targetOffsetX = 0;
    this.targetOffsetZ = 0;
    this.group.visible = false;
  }

  public dispose(): void {
    this.reset();
    this.vfx.dispose();
  }
}
