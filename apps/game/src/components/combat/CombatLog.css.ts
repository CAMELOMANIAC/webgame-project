import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { fieldWidget, minTargetSize, vars } from "@/styles/theme.css";

export const combatWidget = style([
  fieldWidget({ tone: "default" }),
  {
    gap: "6px",
    padding: "8px 12px 10px",
  },
]);

export const topRow = style({
  display: "flex",
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  minWidth: 0,
});

export const panelTitle = style({
  fontSize: "13px",
  fontWeight: 600,
  lineHeight: "18px",
  color: vars.text.primary,
  whiteSpace: "nowrap",
});

export const controlsGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "4px",
  flexShrink: 0,
});

export const speedGroup = style({
  display: "flex",
  gap: "2px",
});

export const speedButton = recipe({
  base: [
    minTargetSize,
    {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      minWidth: "26px",
      height: "24px",
      padding: "0 5px",
      fontFamily: vars.font.mono,
      fontVariantNumeric: "tabular-nums",
      fontSize: vars.fontSize.micro,
      fontWeight: 700,
      lineHeight: 1,
      borderRadius: vars.radius.badge,
      border: `1px solid ${vars.border.grid}`,
      backgroundColor: vars.surface.high,
      color: vars.text.secondary,
      cursor: "pointer",
      whiteSpace: "nowrap",
      transition:
        "border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease",
      selectors: {
        "&:hover": {
          borderColor: vars.text.primary,
          color: vars.text.primary,
        },
        "&:focus-visible": {
          borderColor: vars.text.primary,
          outline: `1px solid ${vars.text.primary}`,
          outlineOffset: "1px",
        },
      },
    },
  ],
  variants: {
    active: {
      true: {
        borderColor: vars.color.ctaBg,
        backgroundColor: vars.color.ctaBg,
        color: vars.color.ctaFg,
        selectors: {
          "&:hover": {
            borderColor: vars.color.ctaHover,
            backgroundColor: vars.color.ctaHover,
            color: vars.color.ctaFg,
          },
          "&:focus-visible": {
            borderColor: vars.text.primary,
            color: vars.color.ctaFg,
          },
        },
      },
      false: {},
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const tickBadge = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    height: "24px",
    padding: "0 6px",
    fontFamily: vars.font.mono,
    fontVariantNumeric: "tabular-nums",
    fontSize: vars.fontSize.micro,
    fontWeight: 700,
    lineHeight: 1,
    borderRadius: vars.radius.badge,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.low,
    color: vars.text.secondary,
    letterSpacing: "0.04em",
    whiteSpace: "nowrap",
  },
  variants: {
    overload: {
      true: {
        borderColor: vars.color.negative,
        color: vars.color.negative,
      },
      false: {},
    },
  },
  defaultVariants: {
    overload: false,
  },
});

export const logList = style({
  display: "flex",
  gap: "6px",
  margin: 0,
  padding: 0,
  listStyle: "none",
  overflowX: "auto",
  overscrollBehaviorX: "contain",
  scrollbarWidth: "none",
  selectors: {
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
  },
});

const LOG_CARD_HEIGHT = "48px";

export const logCard = recipe({
  base: {
    flex: "none",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    gap: "2px",
    width: "128px",
    height: LOG_CARD_HEIGHT,
    padding: "0 8px",
    boxSizing: "border-box",
    backgroundColor: vars.surface.low,
    border: `1px solid ${vars.border.grid}`,
    borderRadius: vars.radius.badge,
  },
  variants: {
    role: {
      self: {
        borderLeft: `2px solid ${vars.color.positive}`,
      },
      ally: {
        borderLeft: `2px solid ${vars.text.primary}`,
      },
      enemy: {
        borderLeft: `2px solid ${vars.color.negative}`,
      },
    },
  },
  defaultVariants: {
    role: "enemy",
  },
});

export const logCardRow = style({
  display: "flex",
  alignItems: "center",
  gap: "5px",
  minWidth: 0,
});

export const geneSourceBadge = style({
  flexShrink: 0,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1.1,
  padding: "1px 3px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  color: vars.text.secondary,
});

export const logTitle = style({
  fontSize: vars.fontSize.ui,
  lineHeight: "17px",
  fontWeight: 600,
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const logAmount = recipe({
  base: {
    flex: 1,
    minWidth: 0,
    fontFamily: vars.font.mono,
    fontVariantNumeric: "tabular-nums",
    fontSize: vars.fontSize.ui,
    lineHeight: "16px",
    fontWeight: 700,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  variants: {
    tone: {
      damage: { color: vars.color.negative },
      heal: { color: vars.color.positive },
      shield: { color: vars.text.primary },
      neutral: { color: vars.text.secondary },
    },
  },
  defaultVariants: {
    tone: "neutral",
  },
});

export const logActor = style({
  flexShrink: 0,
  maxWidth: "56px",
  fontSize: vars.fontSize.ui,
  lineHeight: "16px",
  color: vars.text.secondary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const emptyLogMessage = style({
  margin: 0,
  height: LOG_CARD_HEIGHT,
  lineHeight: LOG_CARD_HEIGHT,
  fontSize: vars.fontSize.ui,
  color: vars.text.secondary,
});
