import { type Container, Graphics, Ticker } from "pixi.js";

/** 한 번의 공격 연출이 공유하는 재생 환경 */
export interface FxContext {
  parent: Container;
  /** 전체 투명도 배율 (이중 발동 잔상 등) */
  alpha: number;
  /** 국소 연출(착탄 지점 기준)의 크기 배율 */
  scale: number;
}

export interface FxSpec {
  x?: number;
  y?: number;
  rotation?: number;
  /** 좌우(진행 방향 기준) 반전 */
  flip?: boolean;
  /** 시작 지연(초) */
  delay?: number;
  /** 재생 시간(초) */
  duration: number;
  /** 가산 혼합으로 빛나는 느낌을 줄지 여부 */
  additive?: boolean;
  /** false면 ctx.scale을 적용하지 않음 (월드 좌표로 그리는 탄도·궤적용) */
  scalable?: boolean;
  /** t: 0~1 선형 진행도, elapsed: 경과 시간(초) */
  draw: (g: Graphics, t: number, elapsed: number) => void;
}

/**
 * Graphics 하나를 만들어 지정 시간 동안 매 프레임 다시 그린 뒤 스스로 파괴한다.
 * React 생명주기와 분리되어 있어 다음 전투 이벤트로 넘어가도 연출이 끊기지 않는다.
 * 부모 레이어가 파괴되면 다음 프레임에 함께 정리된다.
 */
export function runFx(ctx: FxContext, spec: FxSpec): void {
  const { parent } = ctx;
  if (parent.destroyed) return;

  const g = new Graphics();
  g.position.set(spec.x ?? 0, spec.y ?? 0);
  g.rotation = spec.rotation ?? 0;
  const scale = spec.scalable === false ? 1 : ctx.scale;
  g.scale.set(scale, spec.flip ? -scale : scale);
  g.alpha = ctx.alpha;
  if (spec.additive) g.blendMode = "add";
  g.visible = false;
  parent.addChild(g);

  const startAt = performance.now() + (spec.delay ?? 0) * 1000;
  const durationMs = Math.max(1, spec.duration * 1000);

  const tick = () => {
    if (g.destroyed) {
      Ticker.shared.remove(tick);
      return;
    }
    const now = performance.now();
    if (now < startAt) return;

    const elapsedMs = now - startAt;
    const t = Math.min(1, elapsedMs / durationMs);
    g.visible = true;
    g.clear();
    spec.draw(g, t, elapsedMs / 1000);

    if (t >= 1) {
      Ticker.shared.remove(tick);
      g.destroy();
    }
  };

  Ticker.shared.add(tick);
}
