import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { cornerBrackets, minTargetSize, vars } from "@/styles/theme.css";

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

export const recipeBackdropWrap = style({
  position: "absolute",
  inset: 0,
  overflow: "hidden",
  borderRadius: vars.radius.control,
  pointerEvents: "none",
  zIndex: 0,
});

export const recipeBackdrop = style({
  position: "absolute",
  top: "-18px",
  right: "-18px",
  bottom: "-18px",
  width: "136px",
  backgroundSize: "contain",
  backgroundPosition: "center",
  backgroundRepeat: "no-repeat",
  opacity: 0.45,
  pointerEvents: "none",
  zIndex: 0,
  maskImage:
    "linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.55) 40%, black 100%)",
  WebkitMaskImage:
    "linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.55) 40%, black 100%)",
});

export const recipeCardContent = style({
  position: "relative",
  zIndex: 1,
  display: "flex",
  flexDirection: "column",
  gap: "6px",
});

export const recipeHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const recipeTitleGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  minWidth: 0,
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

export const recipeName = style({
  fontSize: "13px",
  fontWeight: 600,
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const recipeDetailBtn = style({
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "26px",
  height: "26px",
  padding: 0,
  color: vars.text.secondary,
  backgroundColor: vars.surface.mid,
  border: `1px solid ${vars.border.subtle}`,
  borderRadius: vars.radius.badge,
  cursor: "pointer",
  transition: "border-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover": {
      color: vars.text.primary,
      borderColor: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
  },
});

export const recipeIngredientsRow = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "4px",
});

export const recipeBaseBadge = recipe({
  base: [
    minTargetSize,
    {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontFamily: vars.font.mono,
      fontSize: "11px",
      lineHeight: 1.2,
      padding: "2px 6px",
      borderRadius: vars.radius.badge,
      border: `1px solid ${vars.border.subtle}`,
      backgroundColor: vars.surface.high,
      cursor: "pointer",
      transition: "border-color 0.15s ease, opacity 0.15s ease",
    },
  ],
  variants: {
    owned: {
      true: {
        color: vars.text.secondary,
        selectors: {
          "&:hover": {
            borderColor: vars.text.primary,
          },
        },
      },
      false: {
        color: vars.color.negative,
        borderColor: vars.color.negative,
        backgroundColor: vars.color.negativeBg,
        opacity: 0.8,
        selectors: {
          "&:hover": {
            opacity: 1,
          },
        },
      },
    },
    selected: {
      true: {
        boxShadow: `0 0 0 1px ${vars.text.primary}`,
        borderColor: vars.text.primary,
        opacity: 1,
      },
      false: {},
    },
  },
  defaultVariants: {
    owned: false,
    selected: false,
  },
});

export const ingredientChip = recipe({
  base: [
    minTargetSize,
    {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: "11px",
      fontWeight: 500,
      lineHeight: 1.2,
      padding: "3px 7px",
      borderRadius: vars.radius.badge,
      cursor: "pointer",
      transition: "border-color 0.15s ease, opacity 0.15s ease",
    },
  ],
  variants: {
    owned: {
      true: {
        border: `1px solid ${vars.border.strong}`,
        backgroundColor: vars.surface.high,
        color: vars.text.primary,
        selectors: {
          "&:hover": {
            borderColor: vars.text.primary,
          },
        },
      },
      false: {
        border: `1px solid ${vars.color.negative}`,
        backgroundColor: vars.color.negativeBg,
        color: vars.color.negative,
        opacity: 0.78,
        selectors: {
          "&:hover": {
            opacity: 1,
          },
        },
      },
    },
    selected: {
      true: {
        boxShadow: `0 0 0 1px ${vars.text.primary}`,
        borderColor: vars.text.primary,
        opacity: 1,
      },
      false: {},
    },
  },
  defaultVariants: {
    owned: false,
    selected: false,
  },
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
