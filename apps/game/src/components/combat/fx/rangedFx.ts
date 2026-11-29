import { easeOut, pick, type Point, rand, segment, strokeCrescent } from "./fxMath";
import { bolt, flash, muzzle, radialBolts, ring, sparks, tracer, WHITE } from "./primitives";
import { type FxContext, runFx } from "./runFx";
import type { AttackFxInput, AttackFxPlayer } from "./types";

const MUZZLE_OFFSET = 14;

interface Path {
  muzzle: Point;
  distance: number;
  ux: number;
  uy: number;
  /** 진행 방향의 수직 단위 벡터 */
  nx: number;
  ny: number;
}

function resolvePath(input: AttackFxInput): Path {
  const ux = Math.cos(input.direction);
  const uy = Math.sin(input.direction);
  return {
    muzzle: { x: input.from.x + ux * MUZZLE_OFFSET, y: input.from.y + uy * MUZZLE_OFFSET },
    distance: Math.max(1, Math.hypot(input.to.x - input.from.x, input.to.y - input.from.y) - MUZZLE_OFFSET),
    ux,
    uy,
    nx: -uy,
    ny: ux,
  };
}

const offsetPoint = (point: Point, path: Path, side: number): Point => ({
  x: point.x + path.nx * side,
  y: point.y + path.ny * side,
});

/** 총탄이 박히며 튀는 반사 불꽃 */
function bulletHit(
  ctx: FxContext,
  at: Point,
  direction: number,
  delay: number,
  options: { count: number; colors: readonly number[]; flashRadius: number; flashColor: number },
) {
  flash(ctx, at, { radius: options.flashRadius, color: options.flashColor, delay });
  sparks(ctx, at, {
    delay,
    direction: direction + Math.PI,
    spread: 1.1,
    count: options.count,
    speed: [50, 120],
    life: [0.15, 0.28],
    size: [1, 1.6],
    colors: options.colors,
  });
}

const carbineBurst: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const travel = 0.1;
  for (let index = 0; index < 3; index++) {
    const delay = input.start + index * 0.07;
    const target = offsetPoint(input.to, path, rand(-4, 4));
    muzzle(ctx, path.muzzle, input.direction, { delay, length: 12, width: 7, color: 0xffc85a });
    tracer(ctx, path.muzzle, target, {
      delay,
      duration: travel,
      length: 18,
      width: 1.8,
      color: 0xffd27a,
    });
    bulletHit(ctx, target, input.direction, delay + travel, {
      count: 4,
      colors: [0xffe9a8, 0xffb347],
      flashRadius: 5,
      flashColor: 0xffd27a,
    });
  }
  return input.start + travel;
};

const aimedShot: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const optic = 0x9dffb0;
  const fireAt = input.start + 0.2;
  const travel = 0.08;

  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    delay: input.start,
    duration: 0.45,
    additive: true,
    draw: (g, t) => {
      const size = 26 - 14 * easeOut(segment(t, 0, 0.45));
      const fade = 1 - segment(t, 0.6, 1);
      const arm = 6;
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        const cx = sx * size;
        const cy = sy * size;
        g.moveTo(cx - sx * arm, cy)
          .lineTo(cx, cy)
          .lineTo(cx, cy - sy * arm)
          .stroke({ width: 1.4, color: optic, alpha: fade });
      }
      if (t > 0.44) {
        g.moveTo(-4, 0).lineTo(4, 0).moveTo(0, -4).lineTo(0, 4).stroke({ width: 1, color: optic, alpha: fade });
      }
    },
  });
  muzzle(ctx, path.muzzle, input.direction, { delay: fireAt, length: 16, width: 9, color: 0xfff1c1 });
  tracer(ctx, path.muzzle, input.to, {
    delay: fireAt,
    duration: travel,
    length: 26,
    width: 2.8,
    color: optic,
  });
  bulletHit(ctx, input.to, input.direction, fireAt + travel, {
    count: 8,
    colors: [WHITE, optic, 0xfff1c1],
    flashRadius: 10,
    flashColor: optic,
  });
  return fireAt + travel;
};

const markShot: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const mark = 0xffb347;
  const travel = 0.09;
  const hitAt = input.start + travel;
  muzzle(ctx, path.muzzle, input.direction, { delay: input.start, length: 14, width: 8, color: 0xffd27a });
  tracer(ctx, path.muzzle, input.to, {
    delay: input.start,
    duration: travel,
    length: 22,
    width: 2.2,
    color: mark,
  });
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    rotation: Math.PI / 4,
    delay: hitAt,
    duration: 0.6,
    additive: true,
    draw: (g, t) => {
      const settle = easeOut(segment(t, 0, 0.25));
      const size = 24 - 10 * settle + Math.sin(t * Math.PI * 6) * 1.5 * (1 - t);
      const fade = 1 - segment(t, 0.6, 1);
      const arm = 5;
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        const cx = sx * size;
        const cy = sy * size;
        g.moveTo(cx - sx * arm, cy)
          .lineTo(cx, cy)
          .lineTo(cx, cy - sy * arm)
          .stroke({ width: 1.6, color: mark, alpha: fade });
      }
      g.rect(-1.5, -1.5, 3, 3).fill({ color: mark, alpha: fade });
    },
  });
  bulletHit(ctx, input.to, input.direction, hitAt, {
    count: 6,
    colors: [WHITE, mark],
    flashRadius: 8,
    flashColor: mark,
  });
  return hitAt;
};

const twinShot: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const travel = 0.09;
  for (const side of [-5, 5]) {
    const origin = offsetPoint(path.muzzle, path, side);
    const target = offsetPoint(input.to, path, side * 0.4);
    muzzle(ctx, origin, input.direction, { delay: input.start, length: 12, width: 7, color: 0xffe08a });
    tracer(ctx, origin, target, {
      delay: input.start,
      duration: travel,
      length: 20,
      width: 2,
      color: 0xfff0a0,
    });
    bulletHit(ctx, target, input.direction, input.start + travel, {
      count: 5,
      colors: [WHITE, 0xfff0a0, 0xffc85a],
      flashRadius: 6,
      flashColor: 0xfff0a0,
    });
  }
  return input.start + travel;
};

const sniperShot: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const laser = 0xff4d4d;
  const fireAt = input.start + 0.25;
  const hitAt = fireAt + 0.02;

  // 조준: 두 갈래 레이저가 대상으로 수렴
  runFx(ctx, {
    delay: input.start,
    duration: 0.27,
    additive: true,
    scalable: false,
    draw: (g, t) => {
      const spread = 0.18 * (1 - easeOut(t));
      for (const side of [-1, 1]) {
        const angle = input.direction + spread * side;
        g.moveTo(path.muzzle.x, path.muzzle.y)
          .lineTo(path.muzzle.x + Math.cos(angle) * path.distance, path.muzzle.y + Math.sin(angle) * path.distance)
          .stroke({ width: 1, color: laser, alpha: 0.3 + 0.5 * t });
      }
      g.circle(input.to.x, input.to.y, 2 + 2 * Math.sin(t * Math.PI * 8)).fill({ color: laser, alpha: 0.8 });
    },
  });

  muzzle(ctx, path.muzzle, input.direction, { delay: fireAt, length: 26, width: 14, color: 0xffe0b0 });
  const trailEnd = { x: input.to.x + path.ux * 60, y: input.to.y + path.uy * 60 };
  runFx(ctx, {
    delay: fireAt,
    duration: 0.45,
    additive: true,
    scalable: false,
    draw: (g, t) => {
      const fade = 1 - t;
      g.moveTo(path.muzzle.x, path.muzzle.y)
        .lineTo(trailEnd.x, trailEnd.y)
        .stroke({ width: 8 * fade + 1, color: laser, alpha: 0.4 * fade, cap: "round" });
      g.moveTo(path.muzzle.x, path.muzzle.y)
        .lineTo(trailEnd.x, trailEnd.y)
        .stroke({ width: 3 * fade + 0.5, color: WHITE, alpha: fade, cap: "round" });
    },
  });
  flash(ctx, input.to, { radius: 16, color: laser, delay: hitAt, duration: 0.16 });
  ring(ctx, input.to, { delay: hitAt, from: 4, to: 22, width: 2, color: laser, duration: 0.3 });
  sparks(ctx, input.to, {
    delay: hitAt,
    direction: input.direction,
    spread: 0.35,
    count: 16,
    speed: [150, 280],
    life: [0.25, 0.45],
    size: [1.2, 2.2],
    colors: [WHITE, 0xffd0d0, laser],
  });
  return hitAt;
};

const chiliSpray: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const travel = 0.22;
  const puffs = Array.from({ length: 28 }, () => ({
    emitAt: rand(0, 0.25),
    angle: input.direction + rand(-0.22, 0.22),
    reach: rand(0.85, 1.1),
    color: pick([0xff5a36, 0xff9a3c, 0xffc06b]),
  }));

  runFx(ctx, {
    delay: input.start,
    duration: 0.25 + travel,
    scalable: false,
    draw: (g, _t, elapsed) => {
      for (const puff of puffs) {
        const p = (elapsed - puff.emitAt) / travel;
        if (p < 0 || p > 1) continue;
        const travelled = path.distance * puff.reach * easeOut(p);
        const x = path.muzzle.x + Math.cos(puff.angle) * travelled;
        const y = path.muzzle.y + Math.sin(puff.angle) * travelled;
        g.circle(x, y, 2 + 6 * p).fill({ color: puff.color, alpha: (1 - p * 0.6) * 0.6 });
      }
    },
  });

  const mist = Array.from({ length: 6 }, () => ({ x: rand(-10, 10), y: rand(-10, 10), color: pick([0xff6a3a, 0xff9a3c]) }));
  runFx(ctx, {
    x: input.to.x,
    y: input.to.y,
    delay: input.start + travel,
    duration: 0.55,
    draw: (g, t) => {
      for (const cloud of mist) {
        g.circle(cloud.x, cloud.y, 6 + 8 * easeOut(t)).fill({ color: cloud.color, alpha: 0.25 * (1 - t) });
      }
    },
  });
  return input.start + travel;
};

const heavyGun: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const travel = 0.09;
  for (let index = 0; index < 4; index++) {
    const delay = input.start + index * 0.055;
    const side = index % 2 === 0 ? -3 : 3;
    const origin = offsetPoint(path.muzzle, path, side);
    const target = offsetPoint(input.to, path, rand(-5, 5));
    muzzle(ctx, origin, input.direction, { delay, length: 18, width: 11, color: 0xffd27a });
    tracer(ctx, origin, target, { delay, duration: travel, length: 24, width: 3.2, color: 0xffc04d });
    bulletHit(ctx, target, input.direction, delay + travel, {
      count: 6,
      colors: [WHITE, 0xffd27a, 0xff9d3a],
      flashRadius: 7,
      flashColor: 0xffc04d,
    });
  }
  return input.start + travel;
};

const pulsePacket: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const cyan = 0x7fe3ff;
  const travel = 0.2;
  const positionAt = (p: number): Point => {
    const wobble = Math.sin(p * Math.PI * 6) * 5 * (1 - p);
    return {
      x: path.muzzle.x + path.ux * path.distance * p + path.nx * wobble,
      y: path.muzzle.y + path.uy * path.distance * p + path.ny * wobble,
    };
  };
  runFx(ctx, {
    delay: input.start,
    duration: travel,
    additive: true,
    scalable: false,
    draw: (g, t) => {
      for (let index = 5; index >= 1; index--) {
        const trail = positionAt(Math.max(0, t - index * 0.04));
        g.circle(trail.x, trail.y, 3 - index * 0.4).fill({ color: cyan, alpha: 0.5 - index * 0.08 });
      }
      const head = positionAt(t);
      g.circle(head.x, head.y, 7).fill({ color: cyan, alpha: 0.35 });
      g.circle(head.x, head.y, 3).fill({ color: WHITE, alpha: 1 });
    },
  });
  const hitAt = input.start + travel;
  ring(ctx, input.to, { delay: hitAt, from: 4, to: 18, width: 1.6, color: cyan, duration: 0.24 });
  radialBolts(ctx, input.to, {
    delay: hitAt,
    count: 3,
    radius: [8, 14],
    glowColor: cyan,
    width: 1,
    duration: 0.2,
  });
  return hitAt;
};

const resonanceWave: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const color = 0x9fb4ff;
  const travel = 0.24;
  for (let index = 0; index < 4; index++) {
    runFx(ctx, {
      delay: input.start + index * 0.05,
      duration: travel,
      additive: true,
      scalable: false,
      draw: (g, t) => {
        const radius = 8 + 6 * t;
        const along = path.distance * t;
        const cx = path.muzzle.x + path.ux * (along - radius);
        const cy = path.muzzle.y + path.uy * (along - radius);
        strokeCrescent(g, {
          cx,
          cy,
          radius,
          startAngle: input.direction - 0.8,
          endAngle: input.direction + 0.8,
          from: 0,
          to: 1,
          width: 2.4,
          color,
          alpha: 1 - 0.5 * t,
        });
      },
    });
  }
  const hitAt = input.start + travel;
  [0, 0.08, 0.16].forEach((offset, index) => {
    ring(ctx, input.to, {
      delay: hitAt + offset,
      from: 4,
      to: 22 + index * 8,
      width: 1.6,
      color,
      duration: 0.3,
    });
  });
  return hitAt;
};

const bipolarArc: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const hitAt = input.start + 0.02;
  for (const [bow, color] of [
    [18, 0xff5a5a],
    [-18, 0x5aa8ff],
  ] as const) {
    bolt(ctx, path.muzzle, input.to, {
      delay: input.start,
      duration: 0.32,
      glowColor: color,
      width: 1.6,
      jitter: 4,
      bow,
    });
  }
  flash(ctx, input.to, { radius: 14, color: 0xd6b4ff, delay: hitAt, duration: 0.16 });
  sparks(ctx, input.to, {
    delay: hitAt,
    direction: input.direction,
    spread: Math.PI,
    count: 8,
    speed: [60, 140],
    life: [0.15, 0.3],
    size: [0.8, 1.4],
    colors: [WHITE, 0xff8a8a, 0x8ac4ff],
  });
  return hitAt;
};

const arcZap: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const glow = 0x6fb8ff;
  bolt(ctx, path.muzzle, input.to, {
    delay: input.start,
    duration: 0.34,
    glowColor: glow,
    coreColor: 0xe9f8ff,
    width: 1.8,
    jitter: 7,
    pulses: 3,
    branches: 2,
  });
  ring(ctx, input.to, { delay: input.start, from: 4, to: 20, width: 1.6, color: glow, duration: 0.26 });
  radialBolts(ctx, input.to, {
    delay: input.start,
    count: 4,
    radius: [10, 18],
    glowColor: glow,
    width: 1.1,
    duration: 0.3,
  });
  return input.start;
};

const chemSpit: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const acid = 0xc6ff4d;
  const travel = 0.24;
  const side = Math.random() < 0.5 ? -1 : 1;
  const positionAt = (p: number): Point => {
    const lift = Math.sin(Math.PI * p) * path.distance * 0.15 * side;
    return {
      x: path.muzzle.x + path.ux * path.distance * p + path.nx * lift,
      y: path.muzzle.y + path.uy * path.distance * p + path.ny * lift,
    };
  };
  runFx(ctx, {
    delay: input.start,
    duration: travel,
    scalable: false,
    draw: (g, t) => {
      for (let index = 3; index >= 1; index--) {
        const trail = positionAt(Math.max(0, t - index * 0.05));
        g.circle(trail.x, trail.y, 2.5 - index * 0.5).fill({ color: acid, alpha: 0.5 });
      }
      const head = positionAt(t);
      g.circle(head.x, head.y, 4).fill({ color: acid, alpha: 1 });
    },
  });
  const hitAt = input.start + travel;
  ring(ctx, input.to, { delay: hitAt, from: 4, to: 18, width: 1.6, color: acid, duration: 0.26 });
  sparks(ctx, input.to, {
    delay: hitAt,
    direction: input.direction,
    spread: Math.PI,
    count: 10,
    speed: [40, 100],
    life: [0.3, 0.5],
    size: [1.4, 2.6],
    colors: [acid, 0xffe066],
    shape: "dot",
  });
  return hitAt;
};

const missile: AttackFxPlayer = (ctx, input) => {
  const path = resolvePath(input);
  const travel = 0.34;
  const side = Math.random() < 0.5 ? -1 : 1;
  const bend = rand(40, 70) * side;
  const control = {
    x: (path.muzzle.x + input.to.x) / 2 + path.nx * bend,
    y: (path.muzzle.y + input.to.y) / 2 + path.ny * bend,
  };
  const positionAt = (raw: number): Point => {
    const p = raw * raw * 0.4 + raw * 0.6;
    const inv = 1 - p;
    return {
      x: inv * inv * path.muzzle.x + 2 * inv * p * control.x + p * p * input.to.x,
      y: inv * inv * path.muzzle.y + 2 * inv * p * control.y + p * p * input.to.y,
    };
  };
  runFx(ctx, {
    delay: input.start,
    duration: travel,
    scalable: false,
    draw: (g, t) => {
      for (let index = 10; index >= 1; index--) {
        const trail = positionAt(Math.max(0, t - index * 0.03));
        g.circle(trail.x, trail.y, 1.5 + index * 0.4).fill({
          color: 0xc9c9c9,
          alpha: (1 - index / 10) * 0.45,
        });
      }
      const head = positionAt(t);
      g.circle(head.x, head.y, 3.2).fill({ color: 0xff9a3c, alpha: 1 });
      g.circle(head.x, head.y, 1.5).fill({ color: WHITE, alpha: 1 });
    },
  });
  const hitAt = input.start + travel;
  flash(ctx, input.to, { radius: 18, color: 0xffb347, delay: hitAt, duration: 0.16 });
  ring(ctx, input.to, { delay: hitAt, from: 6, to: 34, width: 3, color: 0xff8a3c, duration: 0.32 });
  sparks(ctx, input.to, {
    delay: hitAt,
    direction: input.direction,
    spread: Math.PI,
    count: 14,
    speed: [60, 160],
    life: [0.2, 0.4],
    size: [1.2, 2],
    colors: [0xffd27a, 0xff8a3c, 0xff5a36],
  });
  sparks(ctx, input.to, {
    delay: hitAt,
    direction: input.direction,
    spread: Math.PI,
    count: 6,
    speed: [15, 40],
    life: [0.4, 0.6],
    size: [3, 5],
    colors: [0x8a8a8a, 0x6a6a6a],
    shape: "dot",
    additive: false,
  });
  return hitAt;
};

export const RANGED_FX_PLAYERS = {
  CARBINE_BURST: carbineBurst,
  AIMED_SHOT: aimedShot,
  MARK_SHOT: markShot,
  TWIN_SHOT: twinShot,
  SNIPER_SHOT: sniperShot,
  CHILI_SPRAY: chiliSpray,
  HEAVY_GUN: heavyGun,
  PULSE_PACKET: pulsePacket,
  RESONANCE_WAVE: resonanceWave,
  BIPOLAR_ARC: bipolarArc,
  ARC_ZAP: arcZap,
  CHEM_SPIT: chemSpit,
  MISSILE: missile,
} as const satisfies Record<string, AttackFxPlayer>;
