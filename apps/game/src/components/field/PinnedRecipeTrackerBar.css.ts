import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { fieldWidget, vars } from "@/styles/theme.css";

export const trackerBar = style([
  fieldWidget({ tone: "default" }),
  {
    display: "flex",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    width: "100%",
    padding: "8px 10px",
    borderRadius: vars.radius.control,
    color: vars.text.primary,
    boxSizing: "border-box",
    flexShrink: 0,
  },
]);

export const leftGroup = style({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  minWidth: 0,
  flex: 1,
});

export const topRow = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  minWidth: 0,
});

export const statusDot = style({
  width: "6px",
  height: "6px",
  borderRadius: "2px",
  backgroundColor: vars.color.positive,
  flexShrink: 0,
});

export const recipeName = style({
  fontSize: "12px",
  fontWeight: 600,
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const tierBadge = style({
  flexShrink: 0,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  lineHeight: 1.1,
  fontVariantNumeric: "tabular-nums",
  padding: "2px 5px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.secondary,
  whiteSpace: "nowrap",
});

export const progressRow = style({
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "6px",
  minWidth: 0,
});

export const countText = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: "11px",
    fontWeight: 600,
    lineHeight: 1.2,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  variants: {
    complete: {
      true: {
        color: vars.color.positive,
      },
      false: {
        color: vars.text.secondary,
      },
    },
  },
  defaultVariants: {
    complete: false,
  },
});

export const missingTag = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 500,
  lineHeight: 1.1,
  padding: "1px 5px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.negative}`,
  backgroundColor: vars.color.negativeBg,
  color: vars.color.negative,
  whiteSpace: "nowrap",
});

export const baseStatus = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: "11px",
    fontWeight: 500,
    lineHeight: 1.1,
    whiteSpace: "nowrap",
  },
  variants: {
    owned: {
      true: {
        color: vars.text.muted,
      },
      false: {
        color: vars.color.negative,
      },
    },
  },
  defaultVariants: {
    owned: false,
  },
});

export const actionsGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "4px",
  flexShrink: 0,
});

export const routeBtn = style({
  height: "26px",
  padding: "0 8px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "4px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.high,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "default",
    },
  },
});

export const unpinBtn = style({
  width: "26px",
  height: "26px",
  padding: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: "transparent",
  color: vars.text.secondary,
  cursor: "pointer",
  transition: "border-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
  },
});
