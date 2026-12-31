import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { cornerBrackets, vars } from "@/styles/theme.css";

export const browserList = style({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  width: "100%",
});

export const emptyMessage = style({
  margin: 0,
  padding: "12px 4px",
  fontSize: "12px",
  color: vars.text.muted,
  textAlign: "center",
});

export const recipeCard = recipe({
  base: {
    position: "relative",
    width: "100%",
    padding: "10px 12px",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.low,
    color: vars.text.primary,
    display: "flex",
    flexDirection: "column",
    gap: "7px",
    flexShrink: 0,
    textAlign: "left",
    cursor: "pointer",
    overflow: "visible",
    transition: "background-color 0.15s ease, border-color 0.15s ease",
    selectors: {
      "&:hover": {
        backgroundColor: vars.surface.high,
        borderColor: vars.text.primary,
      },
      "&:focus-visible": {
        outline: `1px solid ${vars.text.primary}`,
        outlineOffset: "1px",
      },
    },
  },
  variants: {
    active: {
      true: [
        cornerBrackets({ tone: "default" }),
        {
          borderColor: vars.text.primary,
          backgroundColor: vars.surface.high,
        },
      ],
      false: [cornerBrackets({ tone: "none" })],
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const tierTag = style({
  flexShrink: 0,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  lineHeight: 1.2,
  fontVariantNumeric: "tabular-nums",
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.secondary,
  whiteSpace: "nowrap",
});

export const pinnedBadge = style({
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  lineHeight: 1.2,
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.positive}`,
  backgroundColor: vars.color.positiveBg,
  color: vars.color.positive,
  whiteSpace: "nowrap",
});

export const showMoreBtn = style({
  width: "100%",
  padding: "7px 10px",
  borderRadius: vars.radius.control,
  border: `1px dashed ${vars.border.strong}`,
  backgroundColor: "transparent",
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer",
  transition: "border-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
  },
});
