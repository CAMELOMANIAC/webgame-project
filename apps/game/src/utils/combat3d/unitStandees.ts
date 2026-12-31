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
  SRGBColorSpace,
} from "three";

import { rawColors } from "@/styles/tokens";

import { COMBAT_LOOK_DOWN_RAD } from "./combatCamera";
import { buildNameplateSignature } from "./nameplateSignature";
import type {
  CombatUnitDescriptor,
  CombatUnitVisualAdapter,
  CombatUnitVitals,
} from "./types";

const cachedTextures: {
  enemySilhouette?: CanvasTexture;
  allyDrone?: CanvasTexture;
  enemyDrone?: CanvasTexture;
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

// 앞줄 적의 위치에서 화면 1px에 해당하는 전투 좌표 크기 (화면 높이 844px 기준)
const WORLD_PER_SCREEN_PX = 0.205;
// 카메라와 앞줄 적의 거리. 이보다 가까운 유닛의 이름 카드는 커지지 않게 줄인다.
const NAMEPLATE_REFERENCE_DISTANCE = 150;

/**
 * DESIGN.md 선택 코너 브래킷 ⌜ ⌟ (#fafafa). 크기가 달라도 선 굵기와 길이가 같도록 유닛마다 만든다.
 */
function createReticleTexture(
  worldWidth: number,
  worldHeight: number,
): CanvasTexture {
  const scale = 2;
  const w = Math.round((worldWidth / WORLD_PER_SCREEN_PX) * scale);
  const h = Math.round((worldHeight / WORLD_PER_SCREEN_PX) * scale);
  const line = 2 * scale;
  const arm = 14 * scale;
  const [canvas, ctx] = createCanvas(w, h);
  ctx.fillStyle = rawColors.textPrimary;
  ctx.fillRect(0, 0, arm, line);
  ctx.fillRect(0, 0, line, arm);
  ctx.fillRect(w - arm, h - line, arm, line);
  ctx.fillRect(w - line, h - arm, line, arm);
  return finalizeTexture(canvas);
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

const NAMEPLATE_OFFSET_Y = -5.2;
// 화면 px 기준 크기에 배율을 곱해 그린다.
const NAMEPLATE_SCALE = 3;
const NAMEPLATE_HEIGHT = 41;
const NAMEPLATE_PAD_X = 6;
const NAMEPLATE_MIN_TEXT_WIDTH = 46;
const NAMEPLATE_MAX_TEXT_WIDTH = 82;
const NAMEPLATE_NAME_FONT =
  '600 11px "Pretendard Variable", "Inter", sans-serif';
const NAMEPLATE_HP_FONT = '700 12px "JetBrains Mono", "Fira Code", monospace';

interface NameplateSurface {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: CanvasTexture;
  displayName: string;
  nameWidth: number;
  logicalWidth: number;
  textWidth: number;
  maxHp: number;
  maxHpTextWidth: number;
  worldWidth: number;
  worldHeight: number;
}

function createNameplateCanvasTexture(
  canvas: HTMLCanvasElement,
): CanvasTexture {
  const texture = finalizeTexture(canvas);
  // 지정하지 않으면 카드 배경과 글자색이 토큰보다 밝게 나온다.
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function drawNameplate(
  ctx: CanvasRenderingContext2D,
  displayName: string,
  isAlly: boolean,
  vitals: CombatUnitVitals,
  width: number,
  textWidth: number,
  maxHpTextWidth: number,
): void {
  const hasSetTransform = typeof ctx.setTransform === "function";
  if (hasSetTransform) {
    ctx.setTransform(NAMEPLATE_SCALE, 0, 0, NAMEPLATE_SCALE, 0, 0);
  } else {
    ctx.save();
    ctx.scale(NAMEPLATE_SCALE, NAMEPLATE_SCALE);
  }

  ctx.clearRect(0, 0, width, NAMEPLATE_HEIGHT);

  drawRoundedRect(ctx, 0.5, 0.5, width - 1, NAMEPLATE_HEIGHT - 1, 4);
  ctx.fillStyle = "rgba(13, 13, 16, 0.96)";
  ctx.fill();
  ctx.strokeStyle = "#3f3f46";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = NAMEPLATE_NAME_FONT;
  ctx.fillStyle = rawColors.textPrimary;
  ctx.fillText(displayName, width / 2, 11.5);

  const maxHp = Math.max(1, vitals.maxHp);
  const hp = Math.max(0, Math.min(maxHp, vitals.hp));
  const hpText = String(hp);
  const maxHpText = `/${maxHp}`;
  ctx.font = NAMEPLATE_HP_FONT;
  ctx.textAlign = "left";
  const hpTextWidth = ctx.measureText(hpText).width;
  const hpX = (width - hpTextWidth - maxHpTextWidth) / 2;
  ctx.fillText(hpText, hpX, 25);
  ctx.fillStyle = rawColors.textSecondary;
  ctx.fillText(maxHpText, hpX + hpTextWidth, 25);

  const barY = 33;
  const barHeight = 4;
  ctx.fillStyle = rawColors.borderGrid;
  ctx.fillRect(NAMEPLATE_PAD_X, barY, textWidth, barHeight);
  ctx.fillStyle = isAlly ? rawColors.positive : rawColors.negative;
  ctx.fillRect(NAMEPLATE_PAD_X, barY, (hp / maxHp) * textWidth, barHeight);

  if (!hasSetTransform) {
    ctx.restore();
  }
}

// 이름과 체력만 보여준다. 무장과 상태 이상은 유닛을 눌러 여는 시트에서 확인한다.
function createNameplateSurface(
  name: string,
  isAlly: boolean,
  vitals: CombatUnitVitals,
): NameplateSurface {
  const [canvas, ctx] = createCanvas(1, 1);

  ctx.font = NAMEPLATE_NAME_FONT;
  let displayName = name;
  while (
    displayName.length > 1 &&
    ctx.measureText(displayName === name ? name : `${displayName}…`).width >
      NAMEPLATE_MAX_TEXT_WIDTH
  ) {
    displayName = displayName.slice(0, -1).trimEnd();
  }
  if (displayName !== name) displayName = `${displayName}…`;
  const nameWidth = ctx.measureText(displayName).width;

  const maxHp = Math.max(1, vitals.maxHp);
  ctx.font = NAMEPLATE_HP_FONT;
  // 체력이 줄어도 카드 폭이 바뀌지 않도록 최대 체력 자릿수로 잰다.
  const hpWidth = ctx.measureText(`${maxHp}/${maxHp}`).width;
  const maxHpTextWidth = ctx.measureText(`/${maxHp}`).width;

  const textWidth = Math.max(
    NAMEPLATE_MIN_TEXT_WIDTH,
    Math.ceil(Math.max(nameWidth, hpWidth)),
  );
  const logicalWidth = textWidth + NAMEPLATE_PAD_X * 2;
  canvas.width = logicalWidth * NAMEPLATE_SCALE;
  canvas.height = NAMEPLATE_HEIGHT * NAMEPLATE_SCALE;

  drawNameplate(
    ctx,
    displayName,
    isAlly,
    vitals,
    logicalWidth,
    textWidth,
    maxHpTextWidth,
  );

  const texture = createNameplateCanvasTexture(canvas);

  return {
    canvas,
    ctx,
    texture,
    displayName,
    nameWidth,
    logicalWidth,
    textWidth,
    maxHp,
    maxHpTextWidth,
    worldWidth: logicalWidth * WORLD_PER_SCREEN_PX,
    worldHeight: NAMEPLATE_HEIGHT * WORLD_PER_SCREEN_PX,
  };
}

export class CombatStandee3D {
  public readonly group = new Group();
  public readonly hitMesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  public readonly unitId: string;

  private readonly isAlly: boolean;
  private readonly isSummon: boolean;
  private readonly baseScaleW: number;
  private readonly baseScaleH: number;

  private readonly ringGeo: RingGeometry;
  private readonly ringMat: MeshBasicMaterial;
  private readonly ringMesh: Mesh<RingGeometry, MeshBasicMaterial>;

  private readonly standeeMat: SpriteMaterial;
  private readonly standeeSprite: Sprite;
  private readonly tintNormal = new Color(0xffffff);
  private readonly tintFlash = new Color(0xffffff);

  private readonly reticleTexture: CanvasTexture;
  private readonly reticleMat: SpriteMaterial;
  private readonly reticleWidth: number;
  private readonly reticleHeight: number;
  private readonly reticleSprite: Sprite;

  private readonly nameplateCanvas: HTMLCanvasElement;
  private readonly nameplateCtx: CanvasRenderingContext2D;
  private readonly nameplateDisplayName: string;
  private readonly nameplateNameWidth: number;
  private nameplateLogicalWidth: number;
  private nameplateTextWidth: number;
  private nameplateMaxHp: number;
  private nameplateMaxHpTextWidth: number;
  private nameplateTexture: CanvasTexture;
  private nameplateSignature: string;
  private nameplateWidth: number;
  private nameplateHeight: number;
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

    // Nameplate sprite
    this.vitals = descriptor.vitals ?? DEFAULT_UNIT_VITALS;
    this.nameplateSignature = buildNameplateSignature(this.vitals);
    const np = createNameplateSurface(
      descriptor.name,
      this.isAlly,
      this.vitals,
    );
    this.nameplateCanvas = np.canvas;
    this.nameplateCtx = np.ctx;
    this.nameplateDisplayName = np.displayName;
    this.nameplateNameWidth = np.nameWidth;
    this.nameplateLogicalWidth = np.logicalWidth;
    this.nameplateTextWidth = np.textWidth;
    this.nameplateMaxHp = np.maxHp;
    this.nameplateMaxHpTextWidth = np.maxHpTextWidth;
    this.nameplateTexture = np.texture;
    this.nameplateMat = new SpriteMaterial({
      map: this.nameplateTexture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.nameplateSprite = new Sprite(this.nameplateMat);
    this.nameplateWidth = np.worldWidth;
    this.nameplateHeight = np.worldHeight;
    this.nameplateSprite.scale.set(np.worldWidth, np.worldHeight, 1);
    this.nameplateSprite.position.set(0, NAMEPLATE_OFFSET_Y, 0);
    this.nameplateSprite.userData.combatantId = descriptor.id;
    this.nameplateSprite.renderOrder = 32;
    this.group.add(this.nameplateSprite);

    // Selection corner reticle ⌜ ⌟: 유닛과 이름표를 함께 감싸고 이름표 위에 그린다.
    // 스프라이트의 위치는 카메라 기울기만큼 눌려 보이지만 크기는 그대로라, 화면 기준으로 위아래를 맞춘다.
    const pitchScale = Math.cos(COMBAT_LOOK_DOWN_RAD);
    const reticleTop = this.baseScaleH * (0.5 * pitchScale + 0.48);
    const reticleBottom =
      NAMEPLATE_OFFSET_Y * pitchScale - np.worldHeight / 2 - 1.5;
    this.reticleWidth = Math.max(this.baseScaleW * 1.1, np.worldWidth + 3);
    this.reticleHeight = reticleTop - reticleBottom;
    this.reticleTexture = createReticleTexture(
      this.reticleWidth,
      this.reticleHeight,
    );
    this.reticleMat = new SpriteMaterial({
      map: this.reticleTexture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
    });
    this.reticleSprite = new Sprite(this.reticleMat);
    this.reticleSprite.scale.set(this.reticleWidth, this.reticleHeight, 1);
    this.reticleSprite.position.set(
      0,
      (reticleTop + reticleBottom) / 2 / pitchScale,
      0,
    );
    this.reticleSprite.visible = false;
    this.reticleSprite.renderOrder = 33;
    this.group.add(this.reticleSprite);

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
    const nextSignature = buildNameplateSignature(this.vitals);
    if (nextSignature === this.nameplateSignature) return;
    this.nameplateSignature = nextSignature;

    const nextMaxHp = Math.max(1, this.vitals.maxHp);
    let resized = false;
    if (nextMaxHp !== this.nameplateMaxHp) {
      this.nameplateMaxHp = nextMaxHp;
      this.nameplateCtx.font = NAMEPLATE_HP_FONT;
      const hpWidth = this.nameplateCtx.measureText(
        `${nextMaxHp}/${nextMaxHp}`,
      ).width;
      this.nameplateMaxHpTextWidth = this.nameplateCtx.measureText(
        `/${nextMaxHp}`,
      ).width;

      const nextTextWidth = Math.max(
        NAMEPLATE_MIN_TEXT_WIDTH,
        Math.ceil(Math.max(this.nameplateNameWidth, hpWidth)),
      );
      const nextLogicalWidth = nextTextWidth + NAMEPLATE_PAD_X * 2;
      if (nextLogicalWidth !== this.nameplateLogicalWidth) {
        this.nameplateTextWidth = nextTextWidth;
        this.nameplateLogicalWidth = nextLogicalWidth;
        this.nameplateWidth = nextLogicalWidth * WORLD_PER_SCREEN_PX;
        this.nameplateCanvas.width = nextLogicalWidth * NAMEPLATE_SCALE;
        resized = true;
      }
    }

    drawNameplate(
      this.nameplateCtx,
      this.nameplateDisplayName,
      this.isAlly,
      this.vitals,
      this.nameplateLogicalWidth,
      this.nameplateTextWidth,
      this.nameplateMaxHpTextWidth,
    );

    if (resized) {
      const prevTex = this.nameplateTexture;
      this.nameplateTexture = createNameplateCanvasTexture(
        this.nameplateCanvas,
      );
      this.nameplateMat.map = this.nameplateTexture;
      this.nameplateMat.needsUpdate = true;
      prevTex.dispose();
    } else {
      this.nameplateTexture.needsUpdate = true;
    }
  }

  public setVitals(vitals: CombatUnitVitals): void {
    this.vitals = vitals;
    this.refreshNameplateIfChanged();
  }

  public setSelected(selected: boolean): void {
    if (this.isSelected === selected) return;
    this.isSelected = selected;
    this.reticleSprite.visible = selected && !this.isDead;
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
    cameraPos: { x: number; z: number },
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
      const pulse = animateAmbient ? 1 + Math.sin(nowSec * 4.2) * 0.02 : 1;
      this.reticleSprite.scale.set(
        this.reticleWidth * pulse,
        this.reticleHeight * pulse,
        1,
      );
    }

    this.group.position.set(
      this.currentX + this.knockX + this.lungeX,
      this.currentY,
      this.currentZ + this.knockZ + this.lungeZ,
    );

    // Orient invisible raycast hit plane toward camera horizontally
    const toCameraX = cameraPos.x - this.group.position.x;
    const toCameraZ = cameraPos.z - this.group.position.z;
    this.hitMesh.rotation.y = Math.atan2(toCameraX, toCameraZ);

    const nameplateScale = Math.min(
      1,
      Math.hypot(toCameraX, toCameraZ) / NAMEPLATE_REFERENCE_DISTANCE,
    );
    this.nameplateSprite.scale.set(
      this.nameplateWidth * nameplateScale,
      this.nameplateHeight * nameplateScale,
      1,
    );
    this.hitMesh.visible = !this.isDead;
    this.ringMesh.position.y = 0.25 - this.currentY;
  }

  public dispose(): void {
    this.ringGeo.dispose();
    this.ringMat.dispose();
    this.standeeMat.dispose();
    this.reticleTexture.dispose();
    this.reticleMat.dispose();
    this.nameplateTexture.dispose();
    this.nameplateMat.dispose();
    this.hitGeo.dispose();
    this.hitMat.dispose();
  }
}
