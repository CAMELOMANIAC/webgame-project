import { Container, Graphics } from "pixi.js";
import { useEffect } from "react";

import { usePixiParent } from "@/utils/pixiContext";
import { Easings, runTween, type TweenHandle } from "@/utils/pixiTween";

export type TacticalPulseVariant =
  | "DETONATE"
  | "INTERRUPT"
  | "CORROSION"
  | "OVERHEAT"
  | "JAM"
  | "REACTIVE";

interface TacticalPulseEffectProps {
  x: number;
  y: number;
  variant: TacticalPulseVariant;
  delay?: number;
}

const COLOR_POSITIVE = 0x85adff;
const COLOR_NEGATIVE = 0xff7162;
const COLOR_WHITE = 0xfafafa;

const DURATION_BY_VARIANT: Record<TacticalPulseVariant, number> = {
  DETONATE: 0.46,
  INTERRUPT: 0.38,
  CORROSION: 0.36,
  OVERHEAT: 0.38,
  JAM: 0.34,
  REACTIVE: 0.42,
};

const TacticalPulseEffect = ({
  x,
  y,
  variant,
  delay = 0,
}: TacticalPulseEffectProps) => {
  const parent = usePixiParent();

  useEffect(() => {
    if (!parent || parent.destroyed) return;

    const group = new Container();
    group.position.set(x, y);
    group.visible = false;
    parent.addChild(group);

    const g = new Graphics();
    group.addChild(g);

    const duration = DURATION_BY_VARIANT[variant];
    let handle: TweenHandle | null = null;
    let delayTimer: ReturnType<typeof setTimeout> | null = null;

    const startTween = () => {
      if (group.destroyed) return;
      group.visible = true;
      handle = runTween({
        duration,
        easing: Easings.EaseOut,
        onUpdate: (p) => {
        if (g.destroyed) return;
        g.clear();
        const fade = Math.max(0, 1 - p);

        switch (variant) {
          case "DETONATE": {
            const outerR = 10 + 58 * p;
            const innerR = 6 + 38 * Math.min(1, p * 1.25);
            if (p < 0.3) {
              const flashAlpha = (1 - p / 0.3) * 0.7;
              g.circle(0, 0, 18 * (1 - p)).fill({
                color: COLOR_WHITE,
                alpha: flashAlpha,
              });
            }
            g.circle(0, 0, outerR).stroke({
              color: COLOR_NEGATIVE,
              width: Math.max(1, 3.5 * fade),
              alpha: fade * 0.95,
            });
            g.circle(0, 0, innerR).stroke({
              color: COLOR_WHITE,
              width: Math.max(0.8, 2 * fade),
              alpha: fade * 0.8,
            });
            for (let i = 0; i < 8; i++) {
              const angle = (Math.PI * 2 * i) / 8 + 0.25;
              const startR = 12 + 26 * p;
              const endR = startR + 14 * fade;
              g.moveTo(Math.cos(angle) * startR, Math.sin(angle) * startR)
                .lineTo(Math.cos(angle) * endR, Math.sin(angle) * endR)
                .stroke({
                  color: i % 2 === 0 ? COLOR_NEGATIVE : COLOR_WHITE,
                  width: 1.8 * fade,
                  alpha: fade,
                });
            }
            break;
          }
          case "INTERRUPT": {
            const arm = 10 + 18 * p;
            g.moveTo(-arm, -arm)
              .lineTo(arm, arm)
              .moveTo(arm, -arm)
              .lineTo(-arm, arm)
              .stroke({
                color: COLOR_NEGATIVE,
                width: Math.max(1.2, 3 * fade),
                alpha: fade,
              });
            g.circle(0, 0, 14 + 26 * p).stroke({
              color: COLOR_WHITE,
              width: Math.max(0.8, 1.8 * fade),
              alpha: fade * 0.85,
            });
            break;
          }
          case "CORROSION": {
            const r = 12 + 26 * p;
            const segments = 6;
            for (let i = 0; i < segments; i++) {
              const a1 = (Math.PI * 2 * i) / segments + p * 0.6;
              const a2 = a1 + Math.PI / 4;
              g.moveTo(Math.cos(a1) * r, Math.sin(a1) * r)
                .lineTo(Math.cos(a2) * r, Math.sin(a2) * r)
                .stroke({
                  color: COLOR_NEGATIVE,
                  width: 2 * fade,
                  alpha: fade * 0.9,
                });
            }
            break;
          }
          case "OVERHEAT": {
            const r = 10 + 24 * p;
            g.circle(0, 0, r).stroke({
              color: COLOR_NEGATIVE,
              width: Math.max(1, 2.2 * fade),
              alpha: fade * 0.85,
            });
            for (let i = 0; i < 6; i++) {
              const sx = (i - 2.5) * 7;
              const sy = 4 - 28 * p - (i % 2) * 5;
              g.moveTo(sx, sy + 8 * fade)
                .lineTo(sx, sy)
                .stroke({
                  color: i % 2 === 0 ? COLOR_NEGATIVE : COLOR_WHITE,
                  width: 1.5,
                  alpha: fade,
                });
            }
            break;
          }
          case "JAM": {
            const shift = Math.sin(p * Math.PI * 6) * 8 * fade;
            for (let i = -1; i <= 1; i++) {
              const yOff = i * 9;
              const halfW = 14 + 14 * p;
              g.moveTo(-halfW + shift * (i === 0 ? -1 : 1), yOff)
                .lineTo(halfW + shift * (i === 0 ? -1 : 1), yOff)
                .stroke({
                  color: i === 0 ? COLOR_WHITE : COLOR_POSITIVE,
                  width: i === 0 ? 2 : 1.4,
                  alpha: fade * 0.9,
                });
            }
            break;
          }
          case "REACTIVE": {
            const r = 12 + 34 * p;
            g.circle(0, 0, r).stroke({
              color: COLOR_POSITIVE,
              width: Math.max(1, 2.6 * fade),
              alpha: fade * 0.95,
            });
            for (let i = 0; i < 4; i++) {
              const angle = (Math.PI / 2) * i;
              const startR = r - 4;
              const endR = r + 7;
              g.moveTo(Math.cos(angle) * startR, Math.sin(angle) * startR)
                .lineTo(Math.cos(angle) * endR, Math.sin(angle) * endR)
                .stroke({
                  color: COLOR_WHITE,
                  width: 1.6,
                  alpha: fade,
                });
            }
            break;
          }
        }
      },
        onFinish: () => {
          if (!group.destroyed) {
            group.visible = false;
          }
        },
      });
    };

    if (delay > 0) {
      delayTimer = setTimeout(startTween, delay * 1000);
    } else {
      startTween();
    }

    return () => {
      if (delayTimer) {
        clearTimeout(delayTimer);
      }
      handle?.destroy();
      if (!group.destroyed) {
        group.destroy({ children: true });
      }
    };
  }, [parent, x, y, variant, delay]);

  return null;
};

export default TacticalPulseEffect;
