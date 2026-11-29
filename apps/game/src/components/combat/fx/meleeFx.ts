import {
  easeIn,
  easeOut,
  type Point,
  polar,
  rand,
  segment,
  strokeCrescent,
  strokePath,
  zigzag,
} from "./fxMath";
import { flash, radialBolts, ring, sparks, WHITE } from "./primitives";
import { type FxContext, runFx } from "./runFx";
import type { AttackFxInput, AttackFxPlayer } from "./types";

interface SweepOptions {
  radius: number;
  /** 원호 중심을 공격 반대 방향으로 물리는 거리 */
  centerBack: number;
  /** 원호 반각(라디안) */
  arc: number;
  width: number;
  glow: number;
  core?: number;
  duration: number;
  delay?: number;
  rotation?: number;
  flip?: boolean;
  /** 궤적 반지름을 진동시키는 파동 진폭 */
  wobble?: number;
}

/** 대상을 가로지르는 초승달 베기 궤적 */
function sweep(ctx: FxContext, input: AttackFxInput, options: SweepOptions) {
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    rotation: input.direction + (options.rotation ?? 0),
    flip: options.flip,
    delay: input.start + (options.delay ?? 0),
    duration: options.duration,
    additive: true,
    draw: (g, t) => {
      const head = easeOut(segment(t, 0, 0.45));
      const tail = easeOut(segment(t, 0.25, 1));
      const alpha = 1 - segment(t, 0.55, 1);
      const wobble = options.wobble ?? 0;
      const base = {
        cx: -options.centerBack,
        cy: 0,
        radius: options.radius,
        startAngle: -options.arc,
        endAngle: options.arc,
        from: tail,
        to: head,
        radiusOffset:
          wobble > 0 ? (angle: number) => wobble * Math.sin(angle * 10 + t * 26) : undefined,
      };
      strokeCrescent(g, { ...base, width: options.width * 2.6, color: options.glow, alpha: alpha * 0.4 });
      strokeCrescent(g, { ...base, width: options.width, color: options.core ?? WHITE, alpha });
    },
  });
}

const randomFlip = () => Math.random() < 0.5;

/** 직선 찌르기: 대상 앞에서 뻗어 나가는 가는 선 */
function thrust(
  ctx: FxContext,
  input: AttackFxInput,
  options: {
    delay?: number;
    offsetY?: number;
    rotation?: number;
    from: number;
    to: number;
    width: number;
    glow: number;
    duration: number;
  },
) {
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    rotation: input.direction + (options.rotation ?? 0),
    delay: input.start + (options.delay ?? 0),
    duration: options.duration,
    additive: true,
    draw: (g, t) => {
      const grow = easeOut(segment(t, 0, 0.35));
      const fade = 1 - segment(t, 0.4, 1);
      const y = options.offsetY ?? 0;
      const head = options.from + (options.to - options.from) * grow;
      const tail = options.from + (head - options.from) * segment(t, 0.3, 1);
      g.moveTo(tail, y)
        .lineTo(head, y)
        .stroke({ width: options.width * 3, color: options.glow, alpha: fade * 0.35, cap: "round" });
      g.poly([tail, y, head - 5, y - options.width, head, y, head - 5, y + options.width]).fill({
        color: WHITE,
        alpha: fade,
      });
    },
  });
}

const bladeArc: AttackFxPlayer = (ctx, input) => {
  sweep(ctx, input, {
    radius: 30,
    centerBack: 22,
    arc: 1.1,
    width: 4,
    glow: 0x9fd8ff,
    duration: 0.24,
    rotation: rand(-0.4, 0.4),
    flip: randomFlip(),
  });
  flash(ctx, input.to, { radius: 8, color: 0x9fd8ff, delay: input.start + 0.04 });
  sparks(ctx, input.to, {
    delay: input.start + 0.04,
    direction: input.direction,
    spread: 1,
    count: 10,
    speed: [80, 170],
    life: [0.2, 0.36],
    size: [1, 1.8],
    colors: [WHITE, 0xbfe6ff, 0x8fc8ff],
  });
  return input.start;
};

const doubleStab: AttackFxPlayer = (ctx, input) => {
  [-4, 4].forEach((offsetY, index) => {
    const delay = index * 0.08;
    thrust(ctx, input, {
      delay,
      offsetY,
      rotation: rand(-0.15, 0.15),
      from: -26,
      to: 14,
      width: 1.6,
      glow: 0xa8e0ff,
      duration: 0.2,
    });
    sparks(ctx, input.to, {
      delay: input.start + delay + 0.04,
      direction: input.direction,
      spread: 0.6,
      count: 5,
      speed: [70, 140],
      life: [0.15, 0.25],
      size: [1, 1.5],
      colors: [WHITE, 0xcfeaff],
    });
  });
  return input.start;
};

const flurry: AttackFxPlayer = (ctx, input) => {
  const rotations = [-0.9, 0.8, 0];
  rotations.forEach((rotation, index) => {
    const delay = index * 0.06;
    const flip = index % 2 === 0;
    sweep({ ...ctx, alpha: ctx.alpha * 0.35 }, input, {
      radius: 25,
      centerBack: 18,
      arc: 0.95,
      width: 5,
      glow: 0x7ff0ff,
      duration: 0.22,
      delay: delay + 0.03,
      rotation,
      flip,
    });
    sweep(ctx, input, {
      radius: 20,
      centerBack: 14,
      arc: 0.9,
      width: 3,
      glow: 0x7ff0ff,
      duration: 0.18,
      delay,
      rotation,
      flip,
    });
    sparks(ctx, input.to, {
      delay: input.start + delay + 0.03,
      direction: input.direction + rotation,
      spread: 0.8,
      count: 4,
      speed: [70, 150],
      life: [0.15, 0.25],
      size: [0.8, 1.4],
      colors: [WHITE, 0x7ff0ff],
    });
  });
  return input.start;
};

const pierceThrust: AttackFxPlayer = (ctx, input) => {
  thrust(ctx, input, {
    from: -30,
    to: 70,
    width: 3,
    glow: 0xb8e4ff,
    duration: 0.32,
  });
  ring(ctx, input.to, { delay: input.start + 0.03, from: 3, to: 16, width: 2, color: 0xb8e4ff, duration: 0.2 });
  const exit = {
    x: input.to.x + Math.cos(input.direction) * 8,
    y: input.to.y + Math.sin(input.direction) * 8,
  };
  sparks(ctx, exit, {
    delay: input.start + 0.04,
    direction: input.direction,
    spread: 0.35,
    count: 12,
    speed: [140, 260],
    life: [0.2, 0.35],
    size: [1, 2],
    colors: [WHITE, 0xd6eeff, 0x8fc8ff],
  });
  return input.start;
};

const resonantSlash: AttackFxPlayer = (ctx, input) => {
  const color = 0x5ff5d2;
  sweep(ctx, input, {
    radius: 30,
    centerBack: 22,
    arc: 1.1,
    width: 4,
    glow: color,
    duration: 0.26,
    rotation: rand(-0.3, 0.3),
    flip: randomFlip(),
  });
  ring(ctx, input.to, { delay: input.start + 0.08, from: 6, to: 30, width: 2, color, duration: 0.32 });
  ring(ctx, input.to, { delay: input.start + 0.18, from: 6, to: 42, width: 1.4, color, duration: 0.36 });
  sparks(ctx, input.to, {
    delay: input.start + 0.04,
    direction: input.direction,
    spread: 1,
    count: 8,
    speed: [70, 150],
    life: [0.2, 0.34],
    size: [1, 1.6],
    colors: [WHITE, color],
  });
  return input.start;
};

const waveCrescent: AttackFxPlayer = (ctx, input) => {
  const color = 0x6fd8ff;
  sweep(ctx, input, {
    radius: 32,
    centerBack: 24,
    arc: 1.15,
    width: 4,
    glow: color,
    duration: 0.3,
    rotation: rand(-0.25, 0.25),
    flip: randomFlip(),
    wobble: 3.5,
  });
  [0.06, 0.14].forEach((delay) => {
    runFx(ctx, {
      x: input.to.x,
      y: input.to.y,
      rotation: input.direction,
      delay: input.start + delay,
      duration: 0.32,
      additive: true,
      draw: (g, t) => {
        const shift = 6 + 44 * easeOut(t);
        strokeCrescent(g, {
          cx: shift - 16,
          cy: 0,
          radius: 16,
          startAngle: -0.85,
          endAngle: 0.85,
          from: 0,
          to: 1,
          width: 2.4,
          color,
          alpha: 1 - t,
          radiusOffset: (angle) => 2.5 * Math.sin(angle * 12 + t * 30),
        });
      },
    });
  });
  flash(ctx, input.to, { radius: 10, color, delay: input.start + 0.04 });
  return input.start;
};

const wideSweep: AttackFxPlayer = (ctx, input) => {
  sweep(ctx, input, {
    radius: 42,
    centerBack: 32,
    arc: 1.6,
    width: 6,
    glow: 0xffe3a3,
    duration: 0.3,
    rotation: rand(-0.2, 0.2),
    flip: randomFlip(),
  });
  flash(ctx, input.to, { radius: 12, color: 0xffe3a3, delay: input.start + 0.05 });
  sparks(ctx, input.to, {
    delay: input.start + 0.05,
    direction: input.direction,
    spread: 1.4,
    count: 14,
    speed: [80, 180],
    life: [0.24, 0.4],
    size: [1.2, 2],
    colors: [WHITE, 0xffe3a3, 0xffc46b],
  });
  return input.start;
};

const iaiCut: AttackFxPlayer = (ctx, input) => {
  const red = 0xff2d55;
  const angle = input.direction + Math.PI / 2 + rand(-0.5, 0.5);
  const length = 38;
  const splitAt = input.start + 0.12;

  // 1단계: 머리카락처럼 가는 절단선이 먼저 지나간다
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    rotation: angle,
    delay: input.start,
    duration: 0.12,
    additive: true,
    draw: (g, t) => {
      const head = -length + 2 * length * easeOut(t);
      g.moveTo(-length, 0).lineTo(head, 0).stroke({ width: 1, color: WHITE, alpha: 1 });
    },
  });

  // 2단계: 절단선이 벌어지며 붉게 터진다
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    rotation: angle,
    delay: splitAt,
    duration: 0.38,
    additive: true,
    draw: (g, t) => {
      const split = 5 * easeOut(segment(t, 0, 0.4));
      const fade = 1 - segment(t, 0.3, 1);
      for (const side of [-1, 1]) {
        const y = split * side;
        g.moveTo(-length, y).lineTo(length, y).stroke({ width: 4, color: red, alpha: fade * 0.5 });
        g.moveTo(-length, y).lineTo(length, y).stroke({ width: 1.2, color: WHITE, alpha: fade });
      }
    },
  });
  flash(ctx, input.to, { radius: 22, color: red, delay: splitAt, duration: 0.16 });
  for (const direction of [angle, angle + Math.PI]) {
    sparks(ctx, input.to, {
      delay: splitAt,
      direction,
      spread: 0.25,
      count: 8,
      speed: [120, 240],
      life: [0.2, 0.36],
      size: [1, 1.8],
      colors: [WHITE, red, 0xff6f91],
    });
  }
  return splitAt;
};

const craterSmash: AttackFxPlayer = (ctx, input) => {
  const hot = 0xffa64d;
  flash(ctx, input.to, { radius: 22, color: 0xffd9a0, delay: input.start, duration: 0.16 });
  ring(ctx, input.to, { delay: input.start, from: 8, to: 64, width: 6, color: 0xffcf8a, duration: 0.42 });
  ring(ctx, input.to, { delay: input.start + 0.07, from: 6, to: 40, width: 3, color: WHITE, duration: 0.34 });

  const cracks: Point[][] = Array.from({ length: 7 }, (_, index) => {
    const angle = (Math.PI * 2 * index) / 7 + rand(-0.3, 0.3);
    const start = polar(angle, 6);
    const end = polar(angle, rand(28, 50));
    return zigzag(start.x, start.y, end.x, end.y, 4, 4);
  });
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    delay: input.start,
    duration: 0.6,
    additive: true,
    draw: (g, t) => {
      const grow = easeOut(segment(t, 0, 0.25));
      const fade = 1 - segment(t, 0.35, 1);
      for (const crack of cracks) {
        const points = crack.map((point) => ({ x: point.x * grow, y: point.y * grow }));
        strokePath(g, points, { width: 4, color: hot, alpha: fade * 0.35 });
        strokePath(g, points, { width: 1.6, color: 0xffe2b8, alpha: fade });
      }
    },
  });
  sparks(ctx, input.to, {
    delay: input.start,
    direction: input.direction,
    spread: Math.PI,
    count: 16,
    speed: [40, 120],
    life: [0.35, 0.6],
    size: [2, 4],
    colors: [0xb8ad9d, 0x8a7f70, 0xffcf8a],
    shape: "chunk",
  });
  return input.start;
};

const bluntHit: AttackFxPlayer = (ctx, input) => {
  flash(ctx, input.to, { radius: 12, color: 0xffd0a0, delay: input.start });
  ring(ctx, input.to, { delay: input.start, from: 6, to: 28, width: 3, color: WHITE, duration: 0.3 });
  ring(ctx, input.to, { delay: input.start, from: 4, to: 18, width: 1.5, color: 0xffb070, duration: 0.3 });
  sparks(ctx, input.to, {
    delay: input.start,
    direction: input.direction,
    spread: Math.PI,
    count: 10,
    speed: [30, 90],
    life: [0.35, 0.55],
    size: [2, 3.2],
    colors: [0x9a8f80, 0xb8ad9d, 0xffcf8a],
    shape: "chunk",
  });
  return input.start;
};

const shockBaton: AttackFxPlayer = (ctx, input) => {
  const blue = 0x8fd3ff;
  flash(ctx, input.to, { radius: 10, color: blue, delay: input.start });
  ring(ctx, input.to, { delay: input.start, from: 6, to: 24, width: 2, color: blue, duration: 0.26 });
  radialBolts(ctx, input.to, {
    delay: input.start,
    count: 4,
    radius: [16, 26],
    glowColor: 0x5ab8ff,
    width: 1.4,
    duration: 0.3,
  });
  sparks(ctx, input.to, {
    delay: input.start,
    direction: input.direction,
    spread: Math.PI,
    count: 8,
    speed: [60, 140],
    life: [0.15, 0.3],
    size: [0.8, 1.4],
    colors: [WHITE, blue],
  });
  return input.start;
};

const spinDischarge: AttackFxPlayer = (ctx, input) => {
  const violet = 0xb48cff;
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    delay: input.start,
    duration: 0.45,
    additive: true,
    draw: (g, t) => {
      const fade = 1 - segment(t, 0.6, 1);
      const rotation = t * 9;
      const radius = 20 + 4 * Math.sin(t * Math.PI);
      const arcSpan = 0.9;
      for (let index = 0; index < 3; index++) {
        const a0 = rotation + (index * Math.PI * 2) / 3;
        const a1 = a0 + arcSpan;
        g.moveTo(Math.cos(a0) * radius, Math.sin(a0) * radius)
          .arc(0, 0, radius, a0, a1)
          .stroke({ width: 3 * fade + 0.5, color: violet, alpha: fade });
        const end = polar(a1, radius);
        const next = polar(a0 + (Math.PI * 2) / 3, radius);
        strokePath(g, zigzag(end.x, end.y, next.x, next.y, 3, 3), {
          width: 1.2,
          color: WHITE,
          alpha: fade * 0.9,
        });
      }
    },
  });
  flash(ctx, input.to, { radius: 16, color: violet, delay: input.start + 0.3 });
  radialBolts(ctx, input.to, {
    delay: input.start + 0.3,
    count: 3,
    radius: [14, 24],
    glowColor: violet,
    width: 1.3,
    duration: 0.22,
    inner: 18,
  });
  return input.start;
};

const dischargeHammer: AttackFxPlayer = (ctx, input) => {
  flash(ctx, input.to, { radius: 18, color: 0xa8d8ff, delay: input.start, duration: 0.14 });
  ring(ctx, input.to, { delay: input.start, from: 8, to: 52, width: 5, color: 0x6fb8ff, duration: 0.38 });
  ring(ctx, input.to, { delay: input.start + 0.05, from: 6, to: 30, width: 2, color: WHITE, duration: 0.3 });
  radialBolts(ctx, input.to, {
    delay: input.start,
    count: 6,
    radius: [30, 48],
    glowColor: 0x4f9dff,
    width: 1.8,
    duration: 0.4,
    inner: 8,
  });
  sparks(ctx, input.to, {
    delay: input.start,
    direction: input.direction,
    spread: Math.PI,
    count: 8,
    speed: [30, 90],
    life: [0.3, 0.5],
    size: [2, 3],
    colors: [0x9a8f80, 0xb8ad9d],
    shape: "chunk",
  });
  return input.start;
};

const plateSlam: AttackFxPlayer = (ctx, input) => {
  const plateColor = 0xff6a4d;
  const lead = Math.min(input.start, 0.08);
  const impactAt = input.start;
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    rotation: input.direction,
    delay: input.start - lead,
    duration: 0.36,
    draw: (g, t) => {
      const slide = easeIn(segment(t, 0, 0.25));
      const x = -32 + 22 * slide;
      const fade = 1 - segment(t, 0.5, 1);
      g.rect(x - 3, -22, 6, 44)
        .fill({ color: plateColor, alpha: fade * 0.85 })
        .stroke({ width: 1.5, color: WHITE, alpha: fade });
      g.moveTo(x - 1, -14).lineTo(x - 1, 14).stroke({ width: 1, color: 0x3a1e18, alpha: fade * 0.6 });
      if (t > 0.25) {
        const impact = segment(t, 0.25, 0.7);
        g.moveTo(-6, -28)
          .lineTo(-6, 28)
          .stroke({ width: 3 * (1 - impact), color: WHITE, alpha: 1 - impact });
      }
    },
  });
  flash(ctx, input.to, { radius: 12, color: 0xffb3a3, delay: impactAt });
  sparks(ctx, input.to, {
    delay: impactAt,
    direction: input.direction,
    spread: 0.25,
    count: 12,
    speed: [120, 220],
    life: [0.25, 0.4],
    size: [1.2, 2],
    colors: [WHITE, 0xd0d6de, 0xff8a6d],
  });
  return impactAt;
};

const needleJab: AttackFxPlayer = (ctx, input) => {
  const green = 0x7dff9a;
  thrust(ctx, input, { from: -24, to: 6, width: 0.9, glow: green, duration: 0.22 });
  ring(ctx, input.to, { delay: input.start + 0.05, from: 3, to: 14, width: 1.2, color: green, duration: 0.24 });
  sparks(ctx, input.to, {
    delay: input.start + 0.05,
    direction: input.direction + Math.PI,
    spread: 1.2,
    count: 7,
    speed: [40, 100],
    life: [0.25, 0.4],
    size: [1, 2],
    colors: [green, 0xc8ffd4],
    shape: "dot",
  });
  return input.start;
};

const chemSplash: AttackFxPlayer = (ctx, input) => {
  const acid = 0xc6ff4d;
  flash(ctx, input.to, { radius: 8, color: acid, delay: input.start });
  ring(ctx, input.to, { delay: input.start, from: 4, to: 20, width: 1.6, color: acid, duration: 0.26 });
  sparks(ctx, input.to, {
    delay: input.start,
    direction: input.direction,
    spread: Math.PI,
    count: 12,
    speed: [40, 110],
    life: [0.3, 0.5],
    size: [1.5, 3],
    colors: [acid, 0xff9a3c, 0xffe066],
    shape: "dot",
  });
  return input.start;
};

const sparkJab: AttackFxPlayer = (ctx, input) => {
  const blue = 0x8fd3ff;
  flash(ctx, input.to, { radius: 8, color: blue, delay: input.start });
  radialBolts(ctx, input.to, {
    delay: input.start,
    count: 3,
    radius: [10, 16],
    glowColor: blue,
    width: 1.1,
    duration: 0.22,
  });
  sparks(ctx, input.to, {
    delay: input.start,
    direction: input.direction,
    spread: 1.2,
    count: 8,
    speed: [60, 140],
    life: [0.15, 0.28],
    size: [0.8, 1.4],
    colors: [WHITE, blue],
  });
  return input.start;
};

const swarmBite: AttackFxPlayer = (ctx, input) => {
  const ants = Array.from({ length: 8 }, () => {
    const angle = rand(0, Math.PI * 2);
    return {
      from: polar(angle, rand(22, 34)),
      to: polar(angle + rand(-0.6, 0.6), rand(1, 5)),
      lag: rand(0, 0.25),
    };
  });
  const lead = Math.min(input.start, 0.12);
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    delay: input.start - lead,
    duration: 0.42,
    draw: (g, t) => {
      for (const ant of ants) {
        const p = easeOut(segment(t, ant.lag, ant.lag + 0.4));
        const fade = 1 - segment(t, 0.7, 1);
        const x = ant.from.x + (ant.to.x - ant.from.x) * p;
        const y = ant.from.y + (ant.to.y - ant.from.y) * p;
        g.circle(x, y, 1.6).fill({ color: 0xe0c060, alpha: fade });
      }
      if (t > 0.35 && t < 0.9 && Math.random() < 0.7) {
        for (let index = 0; index < 3; index++) {
          const at = polar(rand(0, Math.PI * 2), rand(2, 8));
          const angle = rand(0, Math.PI * 2);
          g.moveTo(at.x, at.y)
            .lineTo(at.x + Math.cos(angle) * 4, at.y + Math.sin(angle) * 4)
            .stroke({ width: 1.2, color: 0xff5a5a, alpha: 0.9 });
        }
      }
    },
  });
  sparks(ctx, input.to, {
    delay: input.start + 0.06,
    direction: input.direction,
    spread: Math.PI,
    count: 6,
    speed: [20, 60],
    life: [0.2, 0.35],
    size: [0.8, 1.4],
    colors: [0xff5a5a, 0xe0c060],
    shape: "dot",
  });
  return input.start;
};

export const MELEE_FX_PLAYERS = {
  BLADE_ARC: bladeArc,
  DOUBLE_STAB: doubleStab,
  FLURRY: flurry,
  PIERCE_THRUST: pierceThrust,
  RESONANT_SLASH: resonantSlash,
  WAVE_CRESCENT: waveCrescent,
  WIDE_SWEEP: wideSweep,
  IAI_CUT: iaiCut,
  CRATER_SMASH: craterSmash,
  BLUNT_HIT: bluntHit,
  SHOCK_BATON: shockBaton,
  SPIN_DISCHARGE: spinDischarge,
  DISCHARGE_HAMMER: dischargeHammer,
  PLATE_SLAM: plateSlam,
  NEEDLE_JAB: needleJab,
  CHEM_SPLASH: chemSplash,
  SPARK_JAB: sparkJab,
  SWARM_BITE: swarmBite,
} as const satisfies Record<string, AttackFxPlayer>;
