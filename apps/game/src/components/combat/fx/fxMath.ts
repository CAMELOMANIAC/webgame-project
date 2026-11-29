import type { Graphics } from "pixi.js";

export const rand = (min: number, max: number) => min + Math.random() * (max - min);

export const pick = <T>(items: readonly T[]): T =>
  items[Math.floor(Math.random() * items.length)] as T;

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** 전체 진행도 t 중 [from, to] 구간을 0~1로 재매핑 */
export const segment = (t: number, from: number, to: number) =>
  clamp01((t - from) / Math.max(0.0001, to - from));

export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeOutQuad = (t: number) => 1 - (1 - t) * (1 - t);
export const easeIn = (t: number) => t * t * t;

/** 0→1→0 형태의 종 모양 곡선 */
export const bell = (t: number) => Math.sin(Math.PI * clamp01(t));

export interface Point {
  x: number;
  y: number;
}

export const polar = (angle: number, radius: number): Point => ({
  x: Math.cos(angle) * radius,
  y: Math.sin(angle) * radius,
});

export interface StrokeStyle {
  width: number;
  color: number;
  alpha?: number;
}

/**
 * (x1,y1)→(x2,y2) 사이를 지그재그로 꺾은 번개 경로 좌표.
 * bow: 경로 중간을 수직 방향으로 휘게 하는 양(+/- 방향 지정)
 */
export function zigzag(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  segments: number,
  jitter: number,
  bow = 0,
): Point[] {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length;
  const ny = dx / length;
  const points: Point[] = [{ x: x1, y: y1 }];
  for (let index = 1; index < segments; index++) {
    const ratio = index / segments;
    const offset = rand(-jitter, jitter) + Math.sin(Math.PI * ratio) * bow;
    points.push({
      x: x1 + dx * ratio + nx * offset,
      y: y1 + dy * ratio + ny * offset,
    });
  }
  points.push({ x: x2, y: y2 });
  return points;
}

export function strokePath(g: Graphics, points: readonly Point[], style: StrokeStyle) {
  const [first, ...rest] = points;
  if (!first || rest.length === 0) return;
  g.moveTo(first.x, first.y);
  for (const point of rest) g.lineTo(point.x, point.y);
  g.stroke({ ...style, cap: "round", join: "round" });
}

/** 바깥 글로우 + 안쪽 코어 2겹으로 번개 경로를 그린다 */
export function strokeBolt(
  g: Graphics,
  points: readonly Point[],
  glowColor: number,
  coreColor: number,
  width: number,
  alpha: number,
) {
  strokePath(g, points, { width: width * 3, color: glowColor, alpha: alpha * 0.35 });
  strokePath(g, points, { width, color: coreColor, alpha });
}

/**
 * 원호를 따라 가운데가 두꺼운 초승달 모양 궤적을 그린다.
 * from/to: 0~1 구간 중 실제로 보이는 부분
 */
export function strokeCrescent(
  g: Graphics,
  options: {
    cx: number;
    cy: number;
    radius: number;
    startAngle: number;
    endAngle: number;
    from: number;
    to: number;
    width: number;
    color: number;
    alpha: number;
    /** 각도(라디안)를 받아 반지름 보정값을 돌려주는 함수 (파동 등) */
    radiusOffset?: (angle: number) => number;
  },
) {
  const { cx, cy, radius, startAngle, endAngle, from, to, width, color, alpha } = options;
  if (to <= from) return;
  const steps = 18;
  const span = endAngle - startAngle;
  let prev: Point | null = null;
  for (let index = 0; index <= steps; index++) {
    const ratio = from + ((to - from) * index) / steps;
    const angle = startAngle + span * ratio;
    const r = radius + (options.radiusOffset?.(angle) ?? 0);
    const point = { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r };
    if (prev) {
      // 보이는 구간의 머리 쪽으로 갈수록 두꺼워지고, 원호 양 끝은 가늘게
      const local = index / steps;
      const taper = Math.sin(Math.PI * ratio) * (0.35 + 0.65 * local);
      g.moveTo(prev.x, prev.y)
        .lineTo(point.x, point.y)
        .stroke({ width: Math.max(0.4, width * taper), color, alpha, cap: "round" });
    }
    prev = point;
  }
}
