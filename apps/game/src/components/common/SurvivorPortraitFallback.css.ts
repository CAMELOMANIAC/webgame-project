import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const root = recipe({
  base: {
    position: "relative",
    width: "100%",
    height: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    userSelect: "none",
    transition: "opacity 0.15s ease, filter 0.15s ease",
  },
  variants: {
    tone: {
      dark: {
        background:
          "linear-gradient(160deg, rgba(250, 250, 250, 0.09) 0%, rgba(250, 250, 250, 0.02) 100%)",
        color: vars.text.primary,
      },
      light: {
        background:
          "linear-gradient(160deg, rgba(9, 9, 11, 0.09) 0%, rgba(9, 9, 11, 0.03) 100%)",
        color: vars.color.ctaFg,
      },
    },
    state: {
      default: {},
      selected: {
        opacity: 0.94,
      },
      idle: {
        opacity: 0.48,
        filter: "grayscale(45%)",
      },
      raiding: {
        opacity: 0.36,
        filter: "grayscale(65%)",
      },
    },
    dead: {
      true: {
        filter: "grayscale(100%) contrast(0.95)",
        opacity: 0.72,
      },
      false: {},
    },
  },
  defaultVariants: {
    tone: "dark",
    state: "default",
    dead: false,
  },
});

export const silhouette = recipe({
  base: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
  },
  variants: {
    tone: {
      dark: {
        color: "rgba(250, 250, 250, 0.16)",
      },
      light: {
        color: "rgba(9, 9, 11, 0.15)",
      },
    },
  },
  defaultVariants: {
    tone: "dark",
  },
});

export const badge = recipe({
  base: {
    position: "relative",
    zIndex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "2px",
    padding: "4px 6px",
    borderRadius: vars.radius.badge,
    textAlign: "center",
  },
  variants: {
    tone: {
      dark: {
        backgroundColor: "rgba(9, 9, 11, 0.64)",
        border: `1px solid ${vars.border.strong}`,
        color: vars.text.primary,
      },
      light: {
        backgroundColor: "rgba(250, 250, 250, 0.82)",
        border: "1px solid rgba(9, 9, 11, 0.24)",
        color: vars.color.ctaFg,
      },
    },
  },
  defaultVariants: {
    tone: "dark",
  },
});

export const monogram = style({
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.bold,
  lineHeight: 1.1,
  letterSpacing: "0.02em",
});

export const code = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: vars.fontWeight.medium,
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1.1,
    letterSpacing: "0.04em",
  },
  variants: {
    tone: {
      dark: {
        color: vars.text.secondary,
      },
      light: {
        color: "rgba(9, 9, 11, 0.65)",
      },
    },
  },
  defaultVariants: {
    tone: "dark",
  },
});
