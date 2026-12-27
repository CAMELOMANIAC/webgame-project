import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const container = recipe({
  base: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    zIndex: 0,
    overflow: "hidden",
    background: "transparent",
  },
  variants: {
    interactive: {
      true: { pointerEvents: "auto" },
      false: { pointerEvents: "none" },
    },
  },
  defaultVariants: {
    interactive: false,
  },
});

export const redFlashOverlay = recipe({
  base: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    pointerEvents: "none",
    zIndex: 10,
    boxSizing: "border-box",
    backgroundColor: vars.color.negativeBg,
    border: `2px solid ${vars.color.negative}`,
    transition: "opacity 0.12s ease-out",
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
