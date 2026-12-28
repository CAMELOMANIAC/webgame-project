import { STATUS_LABELS, type StatusId } from "@webgame/types";
import {
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  RingGeometry,
  Sprite,
  SpriteMaterial,
} from "three";

import { rawColors } from "@/styles/tokens";

import {
  buildNameplateSignature,
  MAX_NAMEPLATE_STATUS_BADGES,
} from "./nameplateSignature";
import type {
  CombatUnitDescriptor,
  CombatUnitVisualAdapter,
  CombatUnitVitals,
} from "./types";

export { buildNameplateSignature };

const cachedTextures: {
  enemySilhouette?: CanvasTexture;
  allyDrone?: CanvasTexture;
  enemyDrone?: CanvasTexture;
  reticle?: CanvasTexture;
} = {};

function createCanvas(
  w: number,
  h: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("2D canvas context unavailable");
  }
  return [canvas, ctx];
}

function finalizeTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const tex = new CanvasTexture(canvas);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 다크 옵시디언 모노크롬 전술 실루엣 + #ff7162 림라이트 (적 기본 스탠디)
 */
export function getEnemySilhouetteTexture(): CanvasTexture {
  if (cachedTextures.enemySilhouette) return cachedTextures.enemySilhouette;
  const [canvas, ctx] = createCanvas(160, 240);
  const rim = rawColors.negative;

  ctx.clearRect(0, 0, 160, 240);

  // Subtle rim aura strictly tight to silhouette
  ctx.save();
  ctx.shadowColor = rim;
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#111116";
  ctx.strokeStyle = rim;
  ctx.lineWidth = 3.5;
  ctx.lineJoin = "round";

  // Tactical humanoid body
  ctx.beginPath();
  ctx.moveTo(54, 232);
  ctx.lineTo(58, 148);
  ctx.lineTo(44, 128);
  ctx.lineTo(42, 84);
  ctx.lineTo(62, 68);
  ctx.lineTo(98, 68);
  ctx.lineTo(118, 84);
  ctx.lineTo(116, 128);
  ctx.lineTo(102, 148);
  ctx.lineTo(106, 232);
  ctx.lineTo(86, 232);
  ctx.lineTo(80, 162);
  ctx.lineTo(74, 232);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head / helmet
  ctx.beginPath();
  ctx.arc(80, 44, 21, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Inner armor seams (subtle monochrome detail)
  ctx.strokeStyle = "rgba(255, 255, 255, 0.14)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(62, 92);
  ctx.lineTo(98, 92);
  ctx.moveTo(66, 114);
  ctx.lineTo(94, 114);
  ctx.moveTo(80, 74);
  ctx.lineTo(80, 140);
  ctx.stroke();

  // Weapon silhouette diagonal across torso
  ctx.strokeStyle = "#27272a";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(52, 118);
  ctx.lineTo(126, 98);
  ctx.stroke();
  ctx.strokeStyle = "rgba(255, 113, 98, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(96, 106);
  ctx.lineTo(128, 97);
  ctx.stroke();

  // Visor glint
  ctx.fillStyle = rim;
  ctx.fillRect(67, 40, 26, 4);

  cachedTextures.enemySilhouette = finalizeTexture(canvas);
  return cachedTextures.enemySilhouette;
}

/**
 * 아군/적 소환수(드론/터렛) 실루엣 텍스처
 */
export function getSummonSilhouetteTexture(isAlly: boolean): CanvasTexture {
  const cacheKey = isAlly ? "allyDrone" : "enemyDrone";
  if (cachedTextures[cacheKey]) return cachedTextures[cacheKey]!;

  const [canvas, ctx] = createCanvas(128, 128);
  const rim = isAlly ? rawColors.positive : rawColors.negative;

  ctx.save();
  ctx.shadowColor = rim;
  ctx.shadowBlur = 10;
  ctx.fillStyle = "#141418";
  ctx.strokeStyle = rim;
  ctx.lineWidth = 3.5;
  ctx.lineJoin = "round";

  // Hex tactical drone hull
  ctx.beginPath();
  ctx.moveTo(16, 62);
  ctx.lineTo(38, 42);
  ctx.lineTo(90, 42);
  ctx.lineTo(112, 62);
  ctx.lineTo(90, 82);
  ctx.lineTo(38, 82);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Rotor rings
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(6, 50);
  ctx.lineTo(30, 50);
  ctx.moveTo(98, 50);
  ctx.lineTo(122, 50);
  ctx.stroke();
  ctx.restore();

  // Optical core
  ctx.fillStyle = rim;
  ctx.fillRect(52, 58, 24, 8);
  ctx.fillStyle = rawColors.textPrimary;
  ctx.fillRect(59, 60, 10, 4);

  const tex = finalizeTexture(canvas);
  cachedTextures[cacheKey] = tex;
  return tex;
}

/**
 * DESIGN.md 선택 코너 리틱클 브래킷 ⌜ ⌟ (#fafafa)
 */
export function getReticleTexture(): CanvasTexture {
  if (cachedTextures.reticle) return cachedTextures.reticle;
  const [canvas, ctx] = createCanvas(160, 200);
  const pad = 12;
  const arm = 30;
  const right = 160 - pad;
  const bottom = 200 - pad;

  // Faint frame
  ctx.strokeStyle = "rgba(250, 250, 250, 0.2)";
  ctx.lineWidth = 2;
  ctx.strokeRect(pad, pad, right - pad, bottom - pad);

  // Crisp ⌜ ⌟ corners
  ctx.strokeStyle = rawColors.textPrimary;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(pad, pad + arm);
  ctx.lineTo(pad, pad);
  ctx.lineTo(pad + arm, pad);
  ctx.moveTo(right - arm, bottom);
  ctx.lineTo(right, bottom);
  ctx.lineTo(right, bottom - arm);
  ctx.stroke();

  cachedTextures.reticle = finalizeTexture(canvas);
  return cachedTextures.reticle;
}

export const defaultCombatUnitVisualAdapter: CombatUnitVisualAdapter = {
  resolveTexture: (unit: CombatUnitDescriptor) => {
    if (unit.isSummon) {
      return getSummonSilhouetteTexture(unit.team === "ally");
    }
    return getEnemySilhouetteTexture();
  },
};

const DEFAULT_UNIT_VITALS: CombatUnitVitals = {
  hp: 1,
  maxHp: 1,
  shield: 0,
  activeStatuses: [],
  isCasting: false,
};

const STATUS_BADGE_THEME: Record<
  StatusId,
  { bg: string; border: string; text: string }
> = {
  OVERHEAT: {
    bg: "rgba(245, 158, 11, 0.18)",
    border: "rgba(251, 191, 36, 0.55)",
    text: "#fcd34d",
  },
  CORROSION: {
    bg: "rgba(16, 185, 129, 0.18)",
    border: "rgba(52, 211, 153, 0.52)",
    text: "#6ee7b7",
  },
  JAM: {
    bg: "rgba(255, 113, 98, 0.16)",
    border: "rgba(255, 113, 98, 0.52)",
    text: "#ff9b90",
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function createNameplateTexture(
  name: string,
  isAlly: boolean,
  vitals: CombatUnitVitals,
  isSelected: boolean,
): {
  texture: CanvasTexture;
  aspect: number;
  worldHeight: number;
  offsetY: number;
} {
  const visibleStatuses = vitals.activeStatuses.slice(
    0,
    MAX_NAMEPLATE_STATUS_BADGES,
  );
  const hasFooterRow = visibleStatuses.length > 0 || vitals.isCasting;

  const w = 228;
  const h = hasFooterRow ? 92 : 62;
  const padX = 12;
  const [canvas, ctx] = createCanvas(w, h);

  // Obsidian tactical card background
  drawRoundedRect(ctx, 2, 2, w - 4, h - 4, 10);
  ctx.fillStyle = "rgba(13, 14, 18, 0.96)";
  ctx.fill();

  ctx.strokeStyle = isSelected
    ? "rgba(250, 250, 250, 0.9)"
    : "rgba(255, 255, 255, 0.24)";
  ctx.lineWidth = isSelected ? 3 : 2;
  ctx.stroke();

  // Row 1: Unit name (left) + tabular HP numeric readout (right)
  const hpText = `${Math.max(0, vitals.hp)}/${Math.max(0, vitals.maxHp)}`;
  const hpFont = '700 15px "JetBrains Mono", "Fira Code", monospace';
  ctx.font = hpFont;
  const hpTextW = ctx.measureText(hpText).width;

  const nameFont = '700 18px "Pretendard Variable", "Inter", sans-serif';
  ctx.font = nameFont;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = isAlly ? rawColors.positive : rawColors.negative;

  const maxNameW = Math.max(56, w - padX * 2 - hpTextW - 8);
  let displayName = name;
  if (ctx.measureText(displayName).width > maxNameW) {
    while (
      displayName.length > 1 &&
      ctx.measureText(`${displayName}…`).width > maxNameW
    ) {
      displayName = displayName.slice(0, -1);
    }
    displayName = `${displayName}…`;
  }
  ctx.fillText(displayName, padX, 22);

  ctx.font = hpFont;
  ctx.textAlign = "right";
  ctx.fillStyle = rawColors.textPrimary;
  ctx.fillText(hpText, w - padX, 22);

  // Row 2: HP bar + Shield overlay bar
  const barX = padX;
  const barY = 39;
  const barW = w - padX * 2;
  const barH = 11;

  drawRoundedRect(ctx, barX, barY, barW, barH, 6);
  ctx.fillStyle = "#07080a";
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
  ctx.lineWidth = 1;
  ctx.stroke();

  const safeMaxHp = Math.max(1, vitals.maxHp);
  const clampedHp = Math.max(0, Math.min(safeMaxHp, vitals.hp));
  const clampedShield = Math.max(0, vitals.shield);
  const totalPool = Math.max(safeMaxHp, clampedHp + clampedShield);
  const hpFillW = (clampedHp / totalPool) * barW;
  const shieldFillW = (clampedShield / totalPool) * barW;

  ctx.save();
  drawRoundedRect(ctx, barX + 1, barY + 1, barW - 2, barH - 2, 5);
  if (typeof ctx.clip === "function") {
    ctx.clip();
  }

  if (hpFillW > 0) {
    ctx.fillStyle = isAlly ? rawColors.positive : rawColors.negative;
    ctx.fillRect(barX, barY, hpFillW, barH);
  }

  if (shieldFillW > 0) {
    const shieldW = Math.max(4, shieldFillW);
    const shieldStartX = Math.min(barX + barW - shieldW, barX + hpFillW);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(shieldStartX, barY, shieldW, barH);
  }
  ctx.restore();

  // Row 3: Abbreviated status badges + Casting highlight
  if (hasFooterRow) {
    const chipY = 60;
    const chipH = 22;
    const chipGap = 6;
    let cursorX = padX;

    const chipFont = '600 13px "Pretendard Variable", "Inter", sans-serif';
    ctx.font = chipFont;
    ctx.textBaseline = "middle";

    // Reserve space for casting badge on the right when casting
    const castLabel = "시전 중";
    const castBadgeW = vitals.isCasting
      ? Math.max(66, Math.ceil(ctx.measureText(castLabel).width + 18))
      : 0;
    const maxStatusRightX = vitals.isCasting
      ? w - padX - castBadgeW - chipGap
      : w - padX;

    for (const [statusId, count] of visibleStatuses) {
      const label = `${STATUS_LABELS[statusId]} ${count}`;
      const badgeW = Math.ceil(ctx.measureText(label).width + 14);
      if (cursorX + badgeW > maxStatusRightX && cursorX > padX) {
        break;
      }
      const theme = STATUS_BADGE_THEME[statusId];
      drawRoundedRect(ctx, cursorX, chipY, badgeW, chipH, 5);
      ctx.fillStyle = theme.bg;
      ctx.fill();
      ctx.strokeStyle = theme.border;
      ctx.lineWidth = 1.25;
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = theme.text;
      ctx.fillText(label, cursorX + badgeW / 2, chipY + chipH / 2 + 0.5);
      cursorX += badgeW + chipGap;
    }

    if (vitals.isCasting) {
      const castX = w - padX - castBadgeW;
      ctx.save();
      ctx.shadowColor = "rgba(133, 173, 255, 0.45)";
      ctx.shadowBlur = 8;
      drawRoundedRect(ctx, castX, chipY, castBadgeW, chipH, 5);
      ctx.fillStyle = "rgba(59, 130, 246, 0.24)";
      ctx.fill();
      ctx.strokeStyle = "rgba(133, 173, 255, 0.72)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      ctx.textAlign = "center";
      ctx.fillStyle = "#dbeafe";
      ctx.fillText(castLabel, castX + castBadgeW / 2, chipY + chipH / 2 + 0.5);
    }
  }

  const worldHeight = hasFooterRow ? 7.0 : 4.9;
  const offsetY = hasFooterRow ? -4.8 : -3.7;
  return {
    texture: finalizeTexture(canvas),
    aspect: w / h,
    worldHeight,
    offsetY,
  };
}

export function disposeSharedStandeeTextures(): void {
  Object.values(cachedTextures).forEach((tex) => tex?.dispose());
  delete cachedTextures.enemySilhouette;
  delete cachedTextures.allyDrone;
  delete cachedTextures.enemyDrone;
  delete cachedTextures.reticle;
}

export class CombatStandee3D {
  public readonly group = new Group();
  public readonly hitMesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  public readonly unitId: string;

  private readonly isAlly: boolean;
  private readonly isSummon: boolean;
  private readonly unitName: string;
  private readonly baseScaleW: number;
  private readonly baseScaleH: number;

  private readonly ringGeo: RingGeometry;
  private readonly ringMat: MeshBasicMaterial;
  private readonly ringMesh: Mesh<RingGeometry, MeshBasicMaterial>;

  private readonly standeeMat: SpriteMaterial;
  private readonly standeeSprite: Sprite;
  private readonly tintNormal = new Color(0xffffff);
  private readonly tintFlash = new Color(0xffffff);

  private readonly reticleMat: SpriteMaterial;
  private readonly reticleSprite: Sprite;

  private nameplateTexture: CanvasTexture;
  private nameplateSignature: string;
  private vitals: CombatUnitVitals;
  private readonly nameplateMat: SpriteMaterial;
  public readonly nameplateSprite: Sprite;

  private readonly hitGeo: PlaneGeometry;
  private readonly hitMat: MeshBasicMaterial;

  private currentX: number;
  private currentY: number;
  private currentZ: number;
  private targetX: number;
  private targetY: number;
  private targetZ: number;

  private knockX = 0;
  private knockZ = 0;
  private lungeX = 0;
  private lungeZ = 0;
  private lungeProgress = -1;
  private lungeTargetX = 0;
  private lungeTargetZ = 0;

  private flashAmount = 0;
  private isSelected = false;
  private isDead = false;
  private deathProgress = 0;
  private introProgress = 0;

  constructor(
    descriptor: CombatUnitDescriptor,
    spawnPos: { x: number; y: number; z: number },
    targetPos: { x: number; y: number; z: number },
    adapter: CombatUnitVisualAdapter = defaultCombatUnitVisualAdapter,
  ) {
    this.unitId = descriptor.id;
    this.unitName = descriptor.name;
    this.isAlly = descriptor.team === "ally";
    this.isSummon = descriptor.isSummon;

    this.baseScaleW = this.isSummon ? 12 : 16;
    this.baseScaleH = this.isSummon ? 12 : 24;

    this.currentX = spawnPos.x;
    this.currentY = spawnPos.y;
    this.currentZ = spawnPos.z;
    this.targetX = targetPos.x;
    this.targetY = targetPos.y;
    this.targetZ = targetPos.z;
    this.group.position.set(spawnPos.x, spawnPos.y, spawnPos.z);

    // Ground ring
    const ringRadius = this.isSummon ? 6.2 : 8.4;
    this.ringGeo = new RingGeometry(ringRadius - 1.3, ringRadius, 28);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.ringMat = new MeshBasicMaterial({
      color: this.isAlly ? 0x85adff : 0xff7162,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: DoubleSide,
    });
    this.ringMesh = new Mesh(this.ringGeo, this.ringMat);
    this.ringMesh.position.y = 0.25;
    this.ringMesh.renderOrder = 22;
    this.group.add(this.ringMesh);

    // Standee billboard sprite
    const standeeTex = adapter.resolveTexture(descriptor);
    this.standeeMat = new SpriteMaterial({
      map: standeeTex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      color: this.tintNormal.clone(),
    });
    this.standeeSprite = new Sprite(this.standeeMat);
    this.standeeSprite.scale.set(this.baseScaleW, this.baseScaleH, 1);
    this.standeeSprite.position.set(0, this.baseScaleH * 0.5, 0);
    this.standeeSprite.renderOrder = 30;
    this.group.add(this.standeeSprite);

    // Selection corner reticle ⌜ ⌟
    this.reticleMat = new SpriteMaterial({
      map: getReticleTexture(),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.reticleSprite = new Sprite(this.reticleMat);
    this.reticleSprite.scale.set(
      this.baseScaleW * 1.18,
      this.baseScaleH * 1.08,
      1,
    );
    this.reticleSprite.position.set(0, this.baseScaleH * 0.5, 0);
    this.reticleSprite.visible = false;
    this.reticleSprite.renderOrder = 31;
    this.group.add(this.reticleSprite);

    // Nameplate sprite
    this.vitals = descriptor.vitals ?? DEFAULT_UNIT_VITALS;
    this.nameplateSignature = buildNameplateSignature(this.vitals, false);
    const np = createNameplateTexture(
      this.unitName,
      this.isAlly,
      this.vitals,
      false,
    );
    this.nameplateTexture = np.texture;
    this.nameplateMat = new SpriteMaterial({
      map: this.nameplateTexture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.nameplateSprite = new Sprite(this.nameplateMat);
    this.nameplateSprite.scale.set(
      np.worldHeight * np.aspect,
      np.worldHeight,
      1,
    );
    this.nameplateSprite.position.set(0, np.offsetY, 0);
    this.nameplateSprite.userData.combatantId = descriptor.id;
    this.nameplateSprite.renderOrder = 32;
    this.group.add(this.nameplateSprite);

    // Invisible raycast hit target (billboard-ish sphere/plane)
    this.hitGeo = new PlaneGeometry(
      this.baseScaleW * 1.3,
      this.baseScaleH * 1.2,
    );
    this.hitMat = new MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: DoubleSide,
    });
    this.hitMesh = new Mesh(this.hitGeo, this.hitMat);
    this.hitMesh.position.set(0, this.baseScaleH * 0.5, 0);
    this.hitMesh.userData.combatantId = descriptor.id;
    this.group.add(this.hitMesh);
  }

  public setTargetPosition(x: number, y: number, z: number): void {
    this.targetX = x;
    this.targetY = y;
    this.targetZ = z;
  }

  public getWorldPosition(): { x: number; y: number; z: number } {
    return {
      x: this.currentX + this.knockX + this.lungeX,
      y: this.currentY + this.baseScaleH * 0.55,
      z: this.currentZ + this.knockZ + this.lungeZ,
    };
  }

  public getGroundPosition(): { x: number; z: number } {
    return {
      x: this.currentX + this.knockX + this.lungeX,
      z: this.currentZ + this.knockZ + this.lungeZ,
    };
  }

  private refreshNameplateIfChanged(): void {
    const nextSignature = buildNameplateSignature(this.vitals, this.isSelected);
    if (nextSignature === this.nameplateSignature) return;
    this.nameplateSignature = nextSignature;

    const prevTex = this.nameplateTexture;
    const next = createNameplateTexture(
      this.unitName,
      this.isAlly,
      this.vitals,
      this.isSelected,
    );
    this.nameplateTexture = next.texture;
    this.nameplateMat.map = this.nameplateTexture;
    this.nameplateMat.needsUpdate = true;
    this.nameplateSprite.scale.set(
      next.worldHeight * next.aspect,
      next.worldHeight,
      1,
    );
    this.nameplateSprite.position.y = next.offsetY;
    prevTex.dispose();
  }

  public setVitals(vitals: CombatUnitVitals): void {
    this.vitals = vitals;
    this.refreshNameplateIfChanged();
  }

  public setSelected(selected: boolean): void {
    if (this.isSelected === selected) return;
    this.isSelected = selected;
    this.reticleSprite.visible = selected && !this.isDead;
    this.refreshNameplateIfChanged();
  }

  public getPickTargets(): Object3D[] {
    if (this.isDead) return [];
    return [this.hitMesh, this.nameplateSprite];
  }

  public triggerKnockback(dirX: number, dirZ: number, strength = 6.5): void {
    const len = Math.hypot(dirX, dirZ) || 1;
    this.knockX += (dirX / len) * strength;
    this.knockZ += (dirZ / len) * strength;
  }

  public triggerLunge(targetX: number, targetZ: number): void {
    this.lungeTargetX = targetX;
    this.lungeTargetZ = targetZ;
    this.lungeProgress = 0;
  }

  public triggerHitFlash(): void {
    this.flashAmount = 1;
  }

  public setDead(dead: boolean): void {
    this.isDead = dead;
    if (dead) {
      this.reticleSprite.visible = false;
    }
  }

  public isFullyGone(): boolean {
    return this.isDead && this.deathProgress >= 1;
  }

  public hasTransientAnimation(): boolean {
    if (this.introProgress < 1) return true;
    if (
      Math.abs(this.targetX - this.currentX) > 0.01 ||
      Math.abs(this.targetY - this.currentY) > 0.01 ||
      Math.abs(this.targetZ - this.currentZ) > 0.01
    ) {
      return true;
    }
    if (Math.hypot(this.knockX, this.knockZ) > 0.05) return true;
    if (this.lungeProgress >= 0) return true;
    if (this.isDead && this.deathProgress < 1) return true;
    if (this.flashAmount > 0.01) return true;
    return false;
  }

  public hasAmbientAnimation(): boolean {
    if (this.isDead) return false;
    return this.isSummon || this.isSelected;
  }

  public hasActiveAnimation(includeAmbient = false): boolean {
    if (this.hasTransientAnimation()) return true;
    if (includeAmbient && this.hasAmbientAnimation()) return true;
    return false;
  }

  public update(
    dt: number,
    nowSec: number,
    cameraWorldPos: { x: number; z: number },
    animateAmbient = true,
  ): void {
    // Intro slide-in
    if (this.introProgress < 1) {
      this.introProgress = Math.min(1, this.introProgress + dt * 2.6);
    }
    const posLerp = 1 - Math.exp(-8 * dt);
    this.currentX += (this.targetX - this.currentX) * posLerp;
    this.currentY += (this.targetY - this.currentY) * posLerp;
    this.currentZ += (this.targetZ - this.currentZ) * posLerp;
    if (Math.abs(this.targetX - this.currentX) <= 0.01) {
      this.currentX = this.targetX;
    }
    if (Math.abs(this.targetY - this.currentY) <= 0.01) {
      this.currentY = this.targetY;
    }
    if (Math.abs(this.targetZ - this.currentZ) <= 0.01) {
      this.currentZ = this.targetZ;
    }

    // Spring knockback decay
    const kbDecay = Math.exp(-10 * dt);
    this.knockX *= kbDecay;
    this.knockZ *= kbDecay;
    if (Math.hypot(this.knockX, this.knockZ) <= 0.05) {
      this.knockX = 0;
      this.knockZ = 0;
    }

    // Melee lunge toward target and return
    if (this.lungeProgress >= 0) {
      this.lungeProgress += dt * 2.8;
      if (this.lungeProgress >= 1) {
        this.lungeProgress = -1;
        this.lungeX = 0;
        this.lungeZ = 0;
      } else {
        const curve =
          this.lungeProgress < 0.38
            ? this.lungeProgress / 0.38
            : 1 - (this.lungeProgress - 0.38) / 0.62;
        const dx = this.lungeTargetX - this.currentX;
        const dz = this.lungeTargetZ - this.currentZ;
        this.lungeX = dx * curve * 0.62;
        this.lungeZ = dz * curve * 0.62;
      }
    }

    // Hover bob for drones
    const bob =
      this.isSummon && animateAmbient
        ? Math.sin(nowSec * 3.4 + this.targetX * 0.1) * 1.4
        : 0;

    // Death collapse / fade
    if (this.isDead) {
      this.deathProgress = Math.min(1, this.deathProgress + dt * 2.2);
    }
    const aliveAlpha = 1 - this.deathProgress;
    const opacity = this.introProgress * aliveAlpha;

    const collapseScaleY = 1 - this.deathProgress * 0.72;
    this.standeeSprite.scale.set(
      this.baseScaleW * (1 + this.flashAmount * 0.08),
      this.baseScaleH * collapseScaleY,
      1,
    );
    this.standeeSprite.position.y =
      this.baseScaleH * 0.5 * collapseScaleY + bob;

    // Hit flash tinting
    this.flashAmount = Math.max(0, this.flashAmount - dt * 5.2);
    if (this.flashAmount > 0.05) {
      this.tintFlash.setRGB(
        1,
        0.78 + (1 - this.flashAmount) * 0.22,
        0.78 + (1 - this.flashAmount) * 0.22,
      );
      this.standeeMat.color.copy(this.tintFlash);
      this.standeeMat.opacity = opacity;
    } else {
      this.standeeMat.color.copy(this.tintNormal);
      this.standeeMat.opacity = opacity;
    }

    this.ringMat.opacity = 0.72 * opacity;
    this.nameplateMat.opacity = opacity;
    this.reticleMat.opacity = opacity;
    this.reticleSprite.visible = this.isSelected && !this.isDead;
    if (this.reticleSprite.visible) {
      const pulse = animateAmbient
        ? 1.02 + Math.sin(nowSec * 4.2) * 0.04
        : 1.02;
      this.reticleSprite.scale.set(
        this.baseScaleW * 1.18 * pulse,
        this.baseScaleH * 1.08 * pulse,
        1,
      );
    }

    this.group.position.set(
      this.currentX + this.knockX + this.lungeX,
      this.currentY,
      this.currentZ + this.knockZ + this.lungeZ,
    );

    // Orient invisible raycast hit plane toward camera horizontally
    this.hitMesh.lookAt(
      cameraWorldPos.x,
      this.currentY + this.baseScaleH * 0.5,
      cameraWorldPos.z,
    );
    this.hitMesh.visible = !this.isDead;
    this.ringMesh.position.y = 0.25 - this.currentY;
  }

  public dispose(): void {
    this.ringGeo.dispose();
    this.ringMat.dispose();
    this.standeeMat.dispose();
    this.reticleMat.dispose();
    this.nameplateTexture.dispose();
    this.nameplateMat.dispose();
    this.hitGeo.dispose();
    this.hitMat.dispose();
  }
}
