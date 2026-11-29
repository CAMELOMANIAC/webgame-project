import type { Point } from "./fxMath";
import type { FxContext } from "./runFx";

export interface AttackFxInput {
  from: Point;
  to: Point;
  /** from → to 방향(라디안) */
  direction: number;
  /** 근접: 돌진이 닿는 시각, 원거리: 발사 시각 (초) */
  start: number;
}

/** 연출을 재생하고 착탄 시각(초)을 돌려준다 */
export type AttackFxPlayer = (ctx: FxContext, input: AttackFxInput) => number;
