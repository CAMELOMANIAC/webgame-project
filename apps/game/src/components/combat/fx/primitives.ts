import {
  bell,
  easeOut,
  easeOutQuad,
  pick,
  type Point,
  polar,
  rand,
  segment,
  strokeBolt,
  zigzag,
} from "./fxMath";
import { type FxContext, runFx } from "./runFx";

export const WHITE = 0xffffff;

interface TimedOptions {
  delay?: number;
}

/** 착탄 순간 퍼졌다 사라지는 원형 섬광 */
export function flash(
  ctx: FxContext,
  at: Point,
  options: TimedOptions & { radius: number; color?: number; duration?: number },
) {
  const color = options.color ?? WHITE;
  runFx(ctx, {
    x: at.x,
    y: at.y,
    delay: options.delay,
    duration: options.duration ?? 0.12,
    additive: true,
    draw: (g, t) => {
      const fade = 1 - t;
      g.circle(0, 0, options.radius * (0.55 + 0.45 * easeOut(t))).fill({
        color,
        alpha: fade * 0.45,
      });
      g.circle(0, 0, options.radius * 0.45 * fade).fill({ color: WHITE, alpha: fade });
    },
  });
}

/** 바깥으로 퍼지는 충격 링 */
export function ring(
  ctx: FxContext,
  at: Point,
  options: TimedOptions & {
    from: number;
    to: number;
    width: number;
    color: number;
    duration?: number;
    additive?: boolean;
  },
) {
  runFx(ctx, {
    x: at.x,
    y: at.y,
    delay: options.delay,
    duration: options.duration ?? 0.3,
    additive: options.additive ?? true,
    draw: (g, t) => {
      const p = easeOut(t);
      const fade = 1 - t;
      g.circle(0, 0, options.from + (options.to - options.from) * p).stroke({
        width: Math.max(0.6, options.width * fade),
        color: options.color,
        alpha: fade,
      });
    },
  });
}

export interface SparkOptions extends TimedOptions {
  /** 기준 방향(라디안) */
  direction: number;
  /** 기준 방향 기준 퍼짐 반각. Math.PI면 전방위 */
  spread: number;
  count: number;
  speed: [number, number];
  life: [number, number];
  size: [number, number];
  colors: readonly number[];
  shape?: "streak" | "chunk" | "dot";
  /** 아래로 떨어지는 가속도(px/s²) */
  gravity?: number;
  additive?: boolean;
}

/** 방향성 파편/불꽃 입자 */
export function sparks(ctx: FxContext, at: Point, options: SparkOptions) {
  const particles = Array.from({ length: options.count }, () => {
    const angle = options.direction + rand(-options.spread, options.spread);
    const speed = rand(...options.speed);
    return {
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: rand(...options.life),
      size: rand(...options.size),
      color: pick(options.colors),
    };
  });
  const total = Math.max(...particles.map((particle) => particle.life));
  const shape = options.shape ?? "streak";
  const gravity = options.gravity ?? 0;

  runFx(ctx, {
    x: at.x,
    y: at.y,
    delay: options.delay,
    duration: total,
    additive: options.additive ?? shape !== "chunk",
    draw: (g, _t, elapsed) => {
      for (const particle of particles) {
        const t = elapsed / particle.life;
        if (t >= 1) continue;
        // 초반에 빠르게 튀고 점점 느려지는 이동
        const travel = easeOutQuad(t) * particle.life * 0.6;
        const px = particle.vx * travel;
        const py = particle.vy * travel + 0.5 * gravity * elapsed * elapsed;
        const alpha = 1 - t;
        if (shape === "streak") {
          const tail = 0.05 * (1 - t);
          g.moveTo(px, py)
            .lineTo(px - particle.vx * tail, py - particle.vy * tail)
            .stroke({ width: particle.size, color: particle.color, alpha, cap: "round" });
        } else if (shape === "dot") {
          g.circle(px, py, particle.size * (1 - t * 0.4)).fill({
            color: particle.color,
            alpha,
          });
        } else {
          const size = particle.size * (1 - t * 0.5);
          g.rect(px - size / 2, py - size / 2, size, size).fill({
            color: particle.color,
            alpha,
          });
        }
      }
    },
  });
}

/** 총구 화염: 진행 방향으로 뻗는 삼각 섬광 */
export function muzzle(
  ctx: FxContext,
  at: Point,
  direction: number,
  options: TimedOptions & { length: number; width: number; color: number },
) {
  runFx(ctx, {
    x: at.x,
    y: at.y,
    rotation: direction,
    delay: options.delay,
    duration: 0.08,
    additive: true,
    scalable: false,
    draw: (g, t) => {
      const fade = 1 - t;
      const length = options.length * (0.6 + 0.4 * t);
      const half = options.width / 2;
      g.poly([0, -half, length, 0, 0, half]).fill({ color: options.color, alpha: fade });
      g.poly([0, -half * 0.5, length * 0.6, 0, 0, half * 0.5]).fill({
        color: WHITE,
        alpha: fade,
      });
      g.circle(0, 0, half * 1.2 * fade).fill({ color: options.color, alpha: fade * 0.6 });
    },
  });
}

/** 출발점→도착점으로 날아가는 꼬리 달린 예광탄. 도착까지 걸리는 시간(초)을 돌려준다 */
export function tracer(
  ctx: FxContext,
  from: Point,
  to: Point,
  options: TimedOptions & {
    duration: number;
    length: number;
    width: number;
    color: number;
    coreColor?: number;
    /** 도착 후 목표 뒤로 더 날아가는 비율 */
    overshoot?: number;
  },
) {
  const overshoot = options.overshoot ?? 0;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy) || 1;
  const ux = dx / distance;
  const uy = dy / distance;
  const travel = distance * (1 + overshoot);

  runFx(ctx, {
    delay: options.delay,
    duration: options.duration * (1 + overshoot),
    additive: true,
    scalable: false,
    draw: (g, t) => {
      const head = travel * t;
      const tail = Math.max(0, head - options.length);
      const fade = overshoot > 0 && head > distance ? 1 - (head - distance) / (travel - distance) : 1;
      const hx = from.x + ux * head;
      const hy = from.y + uy * head;
      const tx = from.x + ux * tail;
      const ty = from.y + uy * tail;
      g.moveTo(tx, ty)
        .lineTo(hx, hy)
        .stroke({ width: options.width * 2.4, color: options.color, alpha: 0.35 * fade, cap: "round" });
      g.moveTo(tx, ty)
        .lineTo(hx, hy)
        .stroke({
          width: options.width,
          color: options.coreColor ?? WHITE,
          alpha: fade,
          cap: "round",
        });
    },
  });
  return options.duration;
}

/** 중심에서 사방으로 뻗는 번개 가닥 (매 프레임 모양이 바뀌어 지직거림) */
export function radialBolts(
  ctx: FxContext,
  at: Point,
  options: TimedOptions & {
    count: number;
    radius: [number, number];
    glowColor: number;
    coreColor?: number;
    width: number;
    duration: number;
    /** 가닥이 시작하는 안쪽 반지름 */
    inner?: number;
  },
) {
  const bolts = Array.from({ length: options.count }, (_, index) => ({
    angle: (Math.PI * 2 * index) / options.count + rand(-0.35, 0.35),
    length: rand(...options.radius),
  }));
  runFx(ctx, {
    x: at.x,
    y: at.y,
    delay: options.delay,
    duration: options.duration,
    additive: true,
    draw: (g, t) => {
      const grow = easeOut(segment(t, 0, 0.35));
      const fade = 1 - segment(t, 0.4, 1);
      // 깜빡임: 일정 확률로 프레임을 비워 전기 느낌을 준다
      if (Math.random() < 0.18 && t < 0.9) return;
      for (const bolt of bolts) {
        const start = polar(bolt.angle, options.inner ?? 4);
        const end = polar(bolt.angle, (options.inner ?? 4) + bolt.length * grow);
        const points = zigzag(start.x, start.y, end.x, end.y, 4, 3.5);
        strokeBolt(g, points, options.glowColor, options.coreColor ?? WHITE, options.width, fade);
      }
    },
  });
}

/** 두 지점 사이를 잇는 번개 (매 프레임 재생성) */
export function bolt(
  ctx: FxContext,
  from: Point,
  to: Point,
  options: TimedOptions & {
    duration: number;
    glowColor: number;
    coreColor?: number;
    width: number;
    jitter: number;
    bow?: number;
    /** 켜짐/꺼짐 박자 수 (0이면 계속 켜짐) */
    pulses?: number;
    branches?: number;
  },
) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y);
  const segments = Math.max(5, Math.round(distance / 16));
  runFx(ctx, {
    delay: options.delay,
    duration: options.duration,
    additive: true,
    scalable: false,
    draw: (g, t) => {
      const pulses = options.pulses ?? 0;
      if (pulses > 0) {
        const phase = (t * pulses) % 1;
        if (phase > 0.7) return;
      }
      const fade = 1 - segment(t, 0.55, 1);
      const points = zigzag(from.x, from.y, to.x, to.y, segments, options.jitter, options.bow ?? 0);
      strokeBolt(g, points, options.glowColor, options.coreColor ?? WHITE, options.width, fade);

      for (let index = 0; index < (options.branches ?? 0); index++) {
        const base = points[1 + Math.floor(Math.random() * (points.length - 2))];
        if (!base) continue;
        const angle = Math.atan2(to.y - from.y, to.x - from.x) + rand(-1.1, 1.1);
        const reach = rand(10, 22);
        const branch = zigzag(
          base.x,
          base.y,
          base.x + Math.cos(angle) * reach,
          base.y + Math.sin(angle) * reach,
          3,
          3,
        );
        strokeBolt(g, branch, options.glowColor, options.coreColor ?? WHITE, options.width * 0.6, fade * 0.8);
      }
    },
  });
}

/** 공통: 짧게 반짝이고 사라지는 종 모양 알파 */
export const pulseAlpha = (t: number) => bell(t);
