import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Line,
  LinearFilter,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";

import { rawColors, rawFontWeights } from "@/styles/tokens";
import type { AttackEffectKind } from "@/utils/attackEffect";

import type { CombatPopupTone, TacticalPulseKind } from "./types";

interface ActiveEffect {
  life: number;
  maxLife: number;
  delay: number;
  update: (t: number, dt: number) => void;
  dispose: () => void;
}

interface PopupTextureEntry {
  texture: CanvasTexture;
  aspect: number;
  refCount: number;
}

interface PopupSlot {
  sprite: Sprite;
  material: SpriteMaterial;
  active: boolean;
  life: number;
  maxLife: number;
  delay: number;
  baseY: number;
  baseH: number;
  aspect: number;
  textureKey: string | null;
  spawnOrder: number;
}

interface SparkSlot {
  active: boolean;
  life: number;
  maxLife: number;
  delay: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  g: number;
  b: number;
  spawnOrder: number;
}

const COLOR_WHITE = 0xfafafa;
const COLOR_BLUE = 0x85adff;
const COLOR_RED = 0xff7162;

export const POPUP_TEXTURE_CACHE_MAX = 64;
export const POPUP_POOL_SIZE = 32;
export const MAX_SPARK_PARTICLES = 160;

function getPopupTextureKey(label: string, tone: CombatPopupTone): string {
  return `${tone}\0${label}`;
}

function createPopupTexture(
  label: string,
  tone: CombatPopupTone,
  measureCtx: CanvasRenderingContext2D | null,
): { texture: CanvasTexture; aspect: number } {
  const isCritical = tone === "critical";
  const fontSize = isCritical ? 34 : 26;
  const weight = isCritical ? rawFontWeights.bold : rawFontWeights.semibold;
  const font = `${weight} ${fontSize}px "JetBrains Mono", "SFMono-Regular", Consolas, monospace`;

  let tw = label.length * fontSize * 0.65;
  if (measureCtx) {
    measureCtx.font = font;
    tw = measureCtx.measureText(label).width;
  }

  const w = Math.max(64, Math.ceil(tw + 24));
  const h = fontSize + 20;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";

    // Shadow outline for legibility against bright sparks & buildings
    ctx.strokeStyle = "rgba(9, 9, 11, 0.92)";
    ctx.lineWidth = isCritical ? 7 : 5;
    ctx.strokeText(label, w / 2, h / 2);

    ctx.fillStyle =
      tone === "shield" || tone === "heal" || tone === "reactive"
        ? rawColors.positive
        : tone === "critical" || tone === "status"
          ? rawColors.negative
          : rawColors.textPrimary;
    ctx.fillText(label, w / 2, h / 2);
  }

  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  return { texture, aspect: w / h };
}

function createSlashArcTexture(): CanvasTexture {
  const size = 160;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-0.6);
    ctx.strokeStyle = rawColors.positive;
    ctx.lineWidth = 14;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, 56, -1.05, 1.05);
    ctx.stroke();

    ctx.strokeStyle = rawColors.textPrimary;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, 56, -0.92, 0.92);
    ctx.stroke();
  }
  const tex = new CanvasTexture(canvas);
  tex.minFilter = LinearFilter;
  tex.magFilter = LinearFilter;
  return tex;
}

export class CombatVfx3D {
  public readonly group = new Group();
  private effects: ActiveEffect[] = [];
  private slashTex: CanvasTexture;
  private sharedRingGeo: RingGeometry;
  private sharedPlaneGeo: PlaneGeometry;
  private measureCtx: CanvasRenderingContext2D | null;
  private popupTextureCache = new Map<string, PopupTextureEntry>();
  private popupPool: PopupSlot[] = [];
  private popupSpawnSeq = 0;
  private activePopupCount = 0;
  private sparkMat: MeshBasicMaterial;
  private sparkMesh: InstancedMesh<PlaneGeometry, MeshBasicMaterial>;
  private sparkSlots: SparkSlot[];
  private sparkSpawnSeq = 0;
  private activeSparkCount = 0;
  private readonly tmpMatrix = new Matrix4();
  private readonly tmpPos = new Vector3();
  private readonly tmpQuat = new Quaternion();
  private readonly tmpScale = new Vector3();
  private readonly tmpColor = new Color();

  constructor() {
    this.slashTex = createSlashArcTexture();
    this.sharedRingGeo = new RingGeometry(0.82, 1, 32);
    this.sharedRingGeo.rotateX(-Math.PI / 2);
    this.sharedPlaneGeo = new PlaneGeometry(1, 1);
    this.measureCtx = document.createElement("canvas").getContext("2d");

    this.sparkMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.sparkMesh = new InstancedMesh(
      this.sharedPlaneGeo,
      this.sparkMat,
      MAX_SPARK_PARTICLES,
    );
    this.sparkMesh.count = 0;
    this.sparkMesh.visible = false;
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 37;
    this.sparkMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.sparkMesh.setColorAt(0, this.tmpColor.setHex(COLOR_WHITE));
    if (this.sparkMesh.instanceColor) {
      this.sparkMesh.instanceColor.setUsage(DynamicDrawUsage);
    }
    this.group.add(this.sparkMesh);

    this.sparkSlots = Array.from({ length: MAX_SPARK_PARTICLES }, () => ({
      active: false,
      life: 0,
      maxLife: 0.36,
      delay: 0,
      px: 0,
      py: 0,
      pz: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      r: 1,
      g: 1,
      b: 1,
      spawnOrder: 0,
    }));
  }

  private addEffect(effect: ActiveEffect): void {
    this.effects.push(effect);
  }

  private acquirePopupTexture(
    label: string,
    tone: CombatPopupTone,
  ): { key: string; entry: PopupTextureEntry } {
    const key = getPopupTextureKey(label, tone);
    const cached = this.popupTextureCache.get(key);
    if (cached) {
      // Refresh LRU recency
      this.popupTextureCache.delete(key);
      this.popupTextureCache.set(key, cached);
      cached.refCount += 1;
      return { key, entry: cached };
    }

    const { texture, aspect } = createPopupTexture(
      label,
      tone,
      this.measureCtx,
    );
    const entry: PopupTextureEntry = {
      texture,
      aspect,
      refCount: 1,
    };
    this.popupTextureCache.set(key, entry);
    this.evictPopupTextureCache();
    return { key, entry };
  }

  private releasePopupTexture(key: string | null): void {
    if (!key) return;
    const entry = this.popupTextureCache.get(key);
    if (!entry) return;
    entry.refCount = Math.max(0, entry.refCount - 1);
    this.evictPopupTextureCache();
  }

  private evictPopupTextureCache(): void {
    if (this.popupTextureCache.size <= POPUP_TEXTURE_CACHE_MAX) return;
    for (const [key, entry] of this.popupTextureCache) {
      if (this.popupTextureCache.size <= POPUP_TEXTURE_CACHE_MAX) break;
      if (entry.refCount > 0) continue;
      entry.texture.dispose();
      this.popupTextureCache.delete(key);
    }
  }

  private acquirePopupSlot(): PopupSlot {
    for (const slot of this.popupPool) {
      if (!slot.active) {
        return slot;
      }
    }

    if (this.popupPool.length < POPUP_POOL_SIZE) {
      const material = new SpriteMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new Sprite(material);
      sprite.visible = false;
      sprite.renderOrder = 40;
      this.group.add(sprite);
      const slot: PopupSlot = {
        sprite,
        material,
        active: false,
        life: 0,
        maxLife: 0.85,
        delay: 0.04,
        baseY: 0,
        baseH: 4.8,
        aspect: 1,
        textureKey: null,
        spawnOrder: 0,
      };
      this.popupPool.push(slot);
      return slot;
    }

    // Pool is at fixed cap: recycle the oldest active popup slot
    let oldest = this.popupPool[0]!;
    for (let i = 1; i < this.popupPool.length; i++) {
      const candidate = this.popupPool[i]!;
      if (candidate.spawnOrder < oldest.spawnOrder) {
        oldest = candidate;
      }
    }
    this.releasePopupSlot(oldest);
    return oldest;
  }

  private releasePopupSlot(slot: PopupSlot): void {
    if (!slot.active) return;
    slot.active = false;
    slot.sprite.visible = false;
    slot.material.map = null;
    this.releasePopupTexture(slot.textureKey);
    slot.textureKey = null;
    this.activePopupCount = Math.max(0, this.activePopupCount - 1);
  }

  public spawnAttackFx(
    kind: AttackEffectKind,
    from: Vector3,
    to: Vector3,
    isEnemyAttack: boolean,
    isEcho = false,
  ): void {
    const accent = isEnemyAttack ? COLOR_RED : COLOR_BLUE;
    const baseDelay = isEcho ? 0.12 : 0;

    if (kind === "SLASH") {
      this.spawnSlashArc(to, accent, baseDelay);
      this.spawnSparks(to, 10, accent, baseDelay + 0.03);
      if (isEcho) {
        this.spawnGroundRing(to.x, to.z, COLOR_WHITE, 14, 0.34, baseDelay);
      }
      return;
    }

    if (kind === "BLUNT") {
      this.spawnGroundRing(to.x, to.z, accent, 18, 0.42, baseDelay);
      this.spawnSparks(to, 14, COLOR_WHITE, baseDelay + 0.02);
      return;
    }

    if (kind === "BURST") {
      const count = isEcho ? 2 : 3;
      for (let i = 0; i < count; i++) {
        const jitter = new Vector3(
          (Math.random() - 0.5) * 4,
          (Math.random() - 0.5) * 3,
          (Math.random() - 0.5) * 4,
        );
        const endPt = to.clone().add(jitter);
        const d = baseDelay + i * 0.065;
        this.spawnBeam(from, endPt, accent, 0.65, 0.18, d);
        this.spawnSparks(endPt, 6, accent, d + 0.05);
      }
      return;
    }

    // SNIPE
    this.spawnAimLine(
      from,
      to,
      isEnemyAttack ? COLOR_RED : COLOR_BLUE,
      baseDelay,
    );
    this.spawnBeam(from, to, accent, 1.3, 0.32, baseDelay + 0.16);
    this.spawnSlashArc(to, COLOR_WHITE, baseDelay + 0.16);
    this.spawnSparks(to, 16, COLOR_WHITE, baseDelay + 0.16);
  }

  public spawnTacticalPulse(kind: TacticalPulseKind, pos: Vector3): void {
    switch (kind) {
      case "DETONATE":
        this.spawnGroundRing(pos.x, pos.z, COLOR_RED, 28, 0.52, 0);
        this.spawnGroundRing(pos.x, pos.z, COLOR_BLUE, 21, 0.46, 0.07);
        this.spawnSparks(pos, 20, COLOR_RED, 0);
        break;
      case "INTERRUPT":
        this.spawnGroundRing(pos.x, pos.z, COLOR_RED, 19, 0.36, 0);
        this.spawnSparks(pos, 10, COLOR_WHITE, 0);
        break;
      case "REACTIVE":
        this.spawnGroundRing(pos.x, pos.z, COLOR_BLUE, 20, 0.42, 0);
        break;
      case "CORROSION":
      case "OVERHEAT":
      case "JAM":
      default:
        this.spawnGroundRing(pos.x, pos.z, COLOR_RED, 13, 0.34, 0);
        break;
    }
  }

  public spawnPopup(pos: Vector3, label: string, tone: CombatPopupTone): void {
    const slot = this.acquirePopupSlot();
    const { key, entry } = this.acquirePopupTexture(label, tone);
    const { sprite, material } = slot;

    material.map = entry.texture;
    material.opacity = 1;
    material.needsUpdate = true;

    const jitterX = (Math.random() - 0.5) * 6;
    const baseY = pos.y + 8;
    const isCritical = tone === "critical";
    const baseH = isCritical ? 6.8 : 4.8;

    sprite.position.set(pos.x + jitterX, baseY, pos.z);
    sprite.scale.set(baseH * entry.aspect, baseH, 1);
    sprite.visible = false;
    sprite.renderOrder = 40;

    slot.active = true;
    slot.life = 0;
    slot.maxLife = isCritical ? 1.05 : 0.85;
    slot.delay = 0.04;
    slot.baseY = baseY;
    slot.baseH = baseH;
    slot.aspect = entry.aspect;
    slot.textureKey = key;
    slot.spawnOrder = ++this.popupSpawnSeq;
    this.activePopupCount += 1;
  }

  private spawnSlashArc(pos: Vector3, tint: number, delay: number): void {
    const mat = new SpriteMaterial({
      map: this.slashTex,
      color: tint,
      transparent: true,
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
    const sprite = new Sprite(mat);
    sprite.position.copy(pos);
    sprite.visible = false;
    sprite.renderOrder = 36;
    sprite.material.rotation = (Math.random() - 0.5) * 0.9;
    this.group.add(sprite);

    this.addEffect({
      life: 0,
      maxLife: 0.3,
      delay,
      update: (t) => {
        sprite.visible = true;
        const s = 14 + t * 14;
        sprite.scale.set(s, s, 1);
        mat.opacity = Math.max(0, 1 - t);
      },
      dispose: () => {
        this.group.remove(sprite);
        mat.dispose();
      },
    });
  }

  private spawnAimLine(
    from: Vector3,
    to: Vector3,
    color: number,
    delay: number,
  ): void {
    const geo = new BufferGeometry();
    geo.setAttribute(
      "position",
      new Float32BufferAttribute([from.x, from.y, from.z, to.x, to.y, to.z], 3),
    );
    const mat = new LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.7,
      depthTest: false,
      depthWrite: false,
    });
    const line = new Line(geo, mat);
    line.visible = false;
    line.renderOrder = 34;
    this.group.add(line);

    this.addEffect({
      life: 0,
      maxLife: 0.2,
      delay,
      update: (t) => {
        line.visible = true;
        mat.opacity = 0.75 * (1 - t);
      },
      dispose: () => {
        this.group.remove(line);
        geo.dispose();
        mat.dispose();
      },
    });
  }

  private spawnBeam(
    from: Vector3,
    to: Vector3,
    color: number,
    thickness: number,
    maxLife: number,
    delay: number,
  ): void {
    const dir = new Vector3().subVectors(to, from);
    const len = Math.max(1, dir.length());
    const mid = new Vector3().addVectors(from, to).multiplyScalar(0.5);

    const outerGeo = new BufferGeometry();
    outerGeo.setAttribute(
      "position",
      new Float32BufferAttribute([from.x, from.y, from.z, to.x, to.y, to.z], 3),
    );
    const outerMat = new LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const outerLine = new Line(outerGeo, outerMat);
    outerLine.visible = false;
    outerLine.renderOrder = 35;

    const coreMat = new MeshBasicMaterial({
      color: COLOR_WHITE,
      transparent: true,
      opacity: 0.95,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const beamMesh = new Mesh(this.sharedPlaneGeo, coreMat);
    beamMesh.position.copy(mid);
    beamMesh.scale.set(thickness, len, 1);
    const up = new Vector3(0, 1, 0);
    beamMesh.quaternion.setFromUnitVectors(up, dir.normalize());
    beamMesh.visible = false;
    beamMesh.renderOrder = 35;

    this.group.add(outerLine, beamMesh);

    this.addEffect({
      life: 0,
      maxLife,
      delay,
      update: (t) => {
        outerLine.visible = true;
        beamMesh.visible = true;
        const fade = Math.max(0, 1 - t);
        outerMat.opacity = fade;
        coreMat.opacity = fade;
        beamMesh.scale.x = thickness * (1 - t * 0.55);
      },
      dispose: () => {
        this.group.remove(outerLine, beamMesh);
        outerGeo.dispose();
        outerMat.dispose();
        coreMat.dispose();
      },
    });
  }

  private spawnGroundRing(
    x: number,
    z: number,
    color: number,
    maxRadius: number,
    maxLife: number,
    delay: number,
  ): void {
    const mat = new MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      side: DoubleSide,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const ring = new Mesh(this.sharedRingGeo, mat);
    ring.position.set(x, 0.4, z);
    ring.scale.set(2, 1, 2);
    ring.visible = false;
    ring.renderOrder = 25;
    this.group.add(ring);

    this.addEffect({
      life: 0,
      maxLife,
      delay,
      update: (t) => {
        ring.visible = true;
        const eased = 1 - (1 - t) ** 3;
        const r = 3 + maxRadius * eased;
        ring.scale.set(r, 1, r);
        mat.opacity = Math.max(0, 1 - t);
      },
      dispose: () => {
        this.group.remove(ring);
        mat.dispose();
      },
    });
  }

  private acquireSparkSlot(): SparkSlot {
    for (let i = 0; i < this.sparkSlots.length; i++) {
      const slot = this.sparkSlots[i]!;
      if (!slot.active) {
        return slot;
      }
    }

    // Recycle oldest active spark slot when pool reaches capacity
    let oldest = this.sparkSlots[0]!;
    for (let i = 1; i < this.sparkSlots.length; i++) {
      const candidate = this.sparkSlots[i]!;
      if (candidate.spawnOrder < oldest.spawnOrder) {
        oldest = candidate;
      }
    }
    return oldest;
  }

  private spawnSparks(
    origin: Vector3,
    count: number,
    color: number,
    delay: number,
  ): void {
    this.tmpColor.setHex(color);
    const { r, g, b } = this.tmpColor;

    for (let i = 0; i < count; i++) {
      const slot = this.acquireSparkSlot();
      const wasActive = slot.active;
      const ang = Math.random() * Math.PI * 2;
      const spd = 14 + Math.random() * 28;

      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.36;
      slot.delay = delay;
      slot.px = origin.x;
      slot.py = origin.y;
      slot.pz = origin.z;
      slot.vx = Math.cos(ang) * spd;
      slot.vy = 8 + Math.random() * 24;
      slot.vz = Math.sin(ang) * spd;
      slot.r = r;
      slot.g = g;
      slot.b = b;
      slot.spawnOrder = ++this.sparkSpawnSeq;
      if (!wasActive) {
        this.activeSparkCount += 1;
      }
    }
  }

  private updatePopups(dt: number): void {
    if (this.activePopupCount === 0) return;

    for (let i = 0; i < this.popupPool.length; i++) {
      const slot = this.popupPool[i]!;
      if (!slot.active) continue;
      if (slot.delay > 0) {
        slot.delay -= dt;
        continue;
      }
      slot.life += dt;
      const t = Math.min(1, slot.life / slot.maxLife);
      const { sprite, material } = slot;
      sprite.visible = true;
      const rise = t * 14;
      sprite.position.y = slot.baseY + rise;
      const popScale =
        t < 0.16 ? 0.65 + (t / 0.16) * 0.55 : 1.2 - ((t - 0.16) / 0.84) * 0.2;
      sprite.scale.set(
        slot.baseH * slot.aspect * popScale,
        slot.baseH * popScale,
        1,
      );
      material.opacity = t > 0.6 ? Math.max(0, 1 - (t - 0.6) / 0.4) : 1;

      if (slot.life >= slot.maxLife) {
        this.releasePopupSlot(slot);
      }
    }
  }

  private updateSparks(dt: number): void {
    if (this.activeSparkCount === 0) {
      if (this.sparkMesh.visible || this.sparkMesh.count !== 0) {
        this.sparkMesh.count = 0;
        this.sparkMesh.visible = false;
      }
      return;
    }

    let visibleCount = 0;
    let remainingActive = 0;

    for (let i = 0; i < this.sparkSlots.length; i++) {
      const slot = this.sparkSlots[i]!;
      if (!slot.active) continue;
      if (slot.delay > 0) {
        slot.delay -= dt;
        remainingActive += 1;
        continue;
      }
      slot.life += dt;
      if (slot.life >= slot.maxLife) {
        slot.active = false;
        continue;
      }
      remainingActive += 1;

      const t = Math.min(1, slot.life / slot.maxLife);
      slot.px += slot.vx * dt;
      slot.py = Math.max(0.2, slot.py + slot.vy * dt);
      slot.vy -= 55 * dt;
      slot.pz += slot.vz * dt;

      const s = 1.4 * (1 - t * 0.55);
      this.tmpPos.set(slot.px, slot.py, slot.pz);
      this.tmpScale.set(s, s, s);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.sparkMesh.setMatrixAt(visibleCount, this.tmpMatrix);

      const fade = Math.max(0, 1 - t);
      this.tmpColor.setRGB(slot.r * fade, slot.g * fade, slot.b * fade);
      this.sparkMesh.setColorAt(visibleCount, this.tmpColor);
      visibleCount += 1;
    }

    this.activeSparkCount = remainingActive;
    this.sparkMesh.count = visibleCount;
    this.sparkMesh.visible = visibleCount > 0;
    if (visibleCount > 0) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) {
        this.sparkMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  public update(dt: number): void {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i]!;
      if (fx.delay > 0) {
        fx.delay -= dt;
        continue;
      }
      fx.life += dt;
      const t = Math.min(1, fx.life / fx.maxLife);
      fx.update(t, dt);
      if (fx.life >= fx.maxLife) {
        fx.dispose();
        this.effects.splice(i, 1);
      }
    }
    this.updatePopups(dt);
    this.updateSparks(dt);
  }

  public hasActiveEffects(): boolean {
    return (
      this.effects.length > 0 ||
      this.activePopupCount > 0 ||
      this.activeSparkCount > 0
    );
  }

  public clear(): void {
    for (const fx of this.effects) fx.dispose();
    this.effects = [];

    for (const slot of this.popupPool) {
      this.releasePopupSlot(slot);
    }
    this.activePopupCount = 0;

    for (const slot of this.sparkSlots) {
      slot.active = false;
    }
    this.activeSparkCount = 0;
    this.sparkMesh.count = 0;
    this.sparkMesh.visible = false;
  }

  public dispose(): void {
    this.clear();

    for (const slot of this.popupPool) {
      this.group.remove(slot.sprite);
      slot.material.dispose();
    }
    this.popupPool = [];

    for (const entry of this.popupTextureCache.values()) {
      entry.texture.dispose();
    }
    this.popupTextureCache.clear();
    this.measureCtx = null;

    this.group.remove(this.sparkMesh);
    this.sparkMesh.dispose();
    this.sparkMat.dispose();

    this.slashTex.dispose();
    this.sharedRingGeo.dispose();
    this.sharedPlaneGeo.dispose();
  }
}
