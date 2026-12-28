import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { rawColors } from "@/styles/tokens";

export const overlayRoot = style({
  position: "absolute",
  inset: 0,
  pointerEvents: "none",
  overflow: "hidden",
  zIndex: 0,
});

export const spotlightDim = recipe({
  base: {
    position: "absolute",
    inset: 0,
    background:
      "radial-gradient(circle at 50% 62%, rgba(6, 6, 9, 0.18) 0%, rgba(6, 6, 9, 0.62) 72%, rgba(6, 6, 9, 0.8) 100%)",
    transition: "opacity 320ms cubic-bezier(0.4, 0, 0.2, 1)",
    "@media": {
      "(prefers-reduced-motion: reduce)": {
        transition: "none",
      },
    },
  },
  variants: {
    active: {
      true: { opacity: 1 },
      false: { opacity: 0 },
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const dangerVignette = style({
  position: "absolute",
  inset: 0,
  background:
    "radial-gradient(ellipse at 50% 50%, rgba(255, 113, 98, 0) 42%, rgba(255, 113, 98, 0.44) 100%)",
  transition: "opacity 260ms ease",
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      transition: "none",
    },
  },
});

export const deathVignette = recipe({
  base: {
    position: "absolute",
    inset: 0,
    background:
      "radial-gradient(ellipse at 50% 46%, rgba(16, 16, 20, 0.22) 24%, rgba(9, 9, 11, 0.88) 100%)",
    transition: "opacity 320ms ease",
    "@media": {
      "(prefers-reduced-motion: reduce)": {
        transition: "none",
      },
    },
  },
  variants: {
    active: {
      true: { opacity: 1 },
      false: { opacity: 0 },
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const hitFlash = recipe({
  base: {
    position: "absolute",
    inset: 0,
    backgroundColor: "rgba(255, 113, 98, 0.22)",
    transition: "opacity 140ms ease",
    "@media": {
      "(prefers-reduced-motion: reduce)": {
        transition: "none",
      },
    },
  },
  variants: {
    visible: {
      true: { opacity: 1 },
      false: { opacity: 0 },
    },
  },
  defaultVariants: {
    visible: false,
  },
});

export const billboardActor = style({
  position: "absolute",
  left: "4px",
  width: "104px",
  height: "130px",
  transformOrigin: "bottom center",
  pointerEvents: "none",
  filter: `brightness(0.9) contrast(1.06) drop-shadow(0 -2px 10px rgba(133, 173, 255, 0.2))`,
  transition: "filter 180ms ease",
});

export const billboardActorHit = style({
  filter: `brightness(1.08) contrast(1.1) drop-shadow(0 0 14px rgba(255, 113, 98, 0.92)) drop-shadow(-3px -2px 0 ${rawColors.negative})`,
});

export const billboardActorDead = style({
  filter: "grayscale(100%) brightness(0.68) contrast(1.05)",
});

export const billboardImage = style({
  width: "100%",
  height: "100%",
  display: "block",
  objectFit: "contain",
  objectPosition: "bottom center",
  userSelect: "none",
});

export const billboardFade = style({
  position: "absolute",
  left: 0,
  right: 0,
  bottom: 0,
  height: "44%",
  background: `linear-gradient(to top, ${rawColors.surfaceBase} 0%, rgba(9, 9, 11, 0.55) 45%, rgba(9, 9, 11, 0) 100%)`,
  pointerEvents: "none",
});
