import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { fieldWidget, vars } from "@/styles/theme.css";

export const container = recipe({
  base: [
    fieldWidget({ tone: "default" }),
    {
      flex: 1,
      flexDirection: "column",
      justifyContent: "space-between",
      gap: "8px",
      padding: "12px",
      cursor: "pointer",
      textAlign: "left",
      font: "inherit",
      color: "inherit",
    },
  ],
  variants: {
    combat: {
      false: {},
      true: {
        gap: "6px",
        padding: "8px 10px",
      },
    },
  },
  defaultVariants: {
    combat: false,
  },
});

export const headerRow = recipe({
  base: {
    position: "relative",
    display: "flex",
    flexDirection: "row",
    justifyContent: "flex-end",
    alignItems: "center",
    width: "100%",
    paddingBottom: "6px",
    borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
    transition: "padding-left 420ms cubic-bezier(0.22, 1, 0.36, 1)",
    "@media": {
      "(prefers-reduced-motion: reduce)": {
        transition: "none",
      },
    },
  },
  variants: {
    combat: {
      false: {
        paddingLeft: "90px",
      },
      true: {
        paddingLeft: "0px",
      },
    },
  },
  defaultVariants: {
    combat: false,
  },
});

export const portraitWrap = style({
  position: "absolute",
  left: "-4px",
  bottom: 0,
  width: "90px",
  height: "90px",
  overflow: "hidden",
  pointerEvents: "none",
});

export const portraitImage = recipe({
  base: {
    width: "100%",
    height: "100%",
    display: "block",
    objectFit: "cover",
    objectPosition: "top center",
    userSelect: "none",
  },
  variants: {
    dead: {
      true: {
        filter: "grayscale(100%) contrast(0.95)",
        opacity: 0.72,
      },
      false: {},
    },
  },
  defaultVariants: {
    dead: false,
  },
});

export const name = style({
  fontSize: "13px",
  fontWeight: 700,
  color: vars.text.primary,
  textAlign: "right",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const gaugeSection = style({
  display: "flex",
  flexDirection: "column",
  width: "100%",
  gap: "4px",
});

export const labelRow = style({
  width: "100%",
  display: "flex",
  flexDirection: "row",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "4px",
  minWidth: 0,
});

export const metricLabel = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 500,
  color: vars.text.muted,
  whiteSpace: "nowrap",
});

export const metricValueGroup = style({
  display: "flex",
  flexDirection: "row",
  alignItems: "center",
  gap: "6px",
  minWidth: 0,
});

export const shieldValue = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});

export const metricValue = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: "12px",
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  variants: {
    critical: {
      true: { color: vars.color.negative },
      false: { color: vars.text.primary },
    },
  },
  defaultVariants: {
    critical: false,
  },
});

export const segmentTrack = style({
  display: "grid",
  gridTemplateColumns: "repeat(10, 1fr)",
  gap: "2px",
  width: "100%",
});

export const segmentCell = recipe({
  base: {
    height: "6px",
    borderRadius: "1px",
    transition: "background-color 0.2s ease",
  },
  variants: {
    state: {
      empty: { backgroundColor: vars.border.grid },
      neutral: { backgroundColor: vars.text.primary },
      secondary: { backgroundColor: vars.text.secondary },
      positive: { backgroundColor: vars.color.positive },
      negative: { backgroundColor: vars.color.negative },
    },
  },
  defaultVariants: {
    state: "empty",
  },
});

export const buffPill = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 6px",
    fontFamily: vars.font.mono,
    fontVariantNumeric: "tabular-nums",
    fontSize: vars.fontSize.micro,
    lineHeight: 1.2,
    letterSpacing: "0.04em",
    border: `1px solid ${vars.border.grid}`,
    borderRadius: "2px",
    marginRight: "6px",
  },
  variants: {
    active: {
      true: {
        color: vars.color.positive,
        borderColor: vars.text.primary,
      },
      false: {
        color: vars.text.muted,
        opacity: 0.65,
      },
    },
  },
  defaultVariants: {
    active: true,
  },
});
