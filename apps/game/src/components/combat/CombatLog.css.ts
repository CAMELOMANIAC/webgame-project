import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { fieldWidget, minTargetSize, vars } from "@/styles/theme.css";

export const combatWidget = style([
  fieldWidget({ tone: "default" }),
  {
    position: "relative",
    gap: 0,
    padding: 0,
    overflow: "visible",
  },
]);

export const topRow = style({
  display: "flex",
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "6px 10px",
  borderBottom: `1px solid ${vars.border.subtle}`,
  minWidth: 0,
});

export const enemyColumn = style({
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  minWidth: 0,
  flex: 1,
});

export const enemyNameRow = style({
  display: "flex",
  alignItems: "center",
  gap: "5px",
  minWidth: 0,
});

export const enemyName = style({
  fontSize: "13px",
  fontWeight: 600,
  lineHeight: "18px",
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
});

export const enemyFallback = style({
  fontSize: "12px",
  fontWeight: 600,
  lineHeight: "18px",
  color: vars.text.secondary,
  whiteSpace: "nowrap",
});

export const statusList = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  flexShrink: 0,
});

export const enemyStatusChip = style({
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: "14px",
  padding: "1px 4px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.negative}`,
  backgroundColor: vars.surface.low,
  color: vars.color.negative,
  whiteSpace: "nowrap",
});

export const enemyVitalsRow = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minWidth: 0,
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: "14px",
  whiteSpace: "nowrap",
});

export const enemyShieldText = style({
  color: vars.color.positive,
});

export const enemyHpText = recipe({
  base: {},
  variants: {
    tone: {
      enemy: { color: vars.color.negative },
      ally: { color: vars.text.primary },
    },
  },
  defaultVariants: {
    tone: "enemy",
  },
});

export const controlsGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "4px",
  flexShrink: 0,
});

export const speedButton = recipe({
  base: [
    minTargetSize,
    {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      minWidth: "30px",
      height: "24px",
      padding: "0 6px",
      fontFamily: vars.font.mono,
      fontVariantNumeric: "tabular-nums",
      fontSize: vars.fontSize.micro,
      fontWeight: 700,
      lineHeight: 1,
      borderRadius: vars.radius.badge,
      border: `1px solid ${vars.border.strong}`,
      backgroundColor: vars.surface.high,
      color: vars.text.primary,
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

export const loadoutToggleButton = recipe({
  base: [
    minTargetSize,
    {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      height: "24px",
      padding: "0 6px",
      fontFamily: vars.font.mono,
      fontVariantNumeric: "tabular-nums",
      fontSize: vars.fontSize.micro,
      fontWeight: 600,
      lineHeight: 1,
      borderRadius: vars.radius.badge,
      border: `1px solid ${vars.border.subtle}`,
      backgroundColor: vars.surface.high,
      color: vars.text.primary,
      cursor: "pointer",
      whiteSpace: "nowrap",
      transition: "border-color 0.15s ease, background-color 0.15s ease",
      selectors: {
        "&:hover": {
          borderColor: vars.text.primary,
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
    open: {
      true: {
        borderColor: vars.text.primary,
        backgroundColor: vars.surface.selected,
      },
      false: {},
    },
  },
  defaultVariants: {
    open: false,
  },
});

export const tickerButton = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  width: "100%",
  height: "27px",
  padding: "0 10px",
  border: "none",
  borderBottomLeftRadius: vars.radius.control,
  borderBottomRightRadius: vars.radius.control,
  backgroundColor: "rgba(12, 12, 15, 0.72)",
  color: vars.text.secondary,
  textAlign: "left",
  cursor: "pointer",
  transition: "background-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover": {
      backgroundColor: vars.surface.high,
      color: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "-1px",
    },
  },
});

export const tickerSummary = style({
  display: "flex",
  alignItems: "center",
  gap: "5px",
  minWidth: 0,
  flex: 1,
  overflow: "hidden",
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: vars.fontSize.micro,
  lineHeight: "16px",
  whiteSpace: "nowrap",
});

export const tickerTitle = style({
  color: vars.text.primary,
  fontWeight: 600,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const tickerSeparator = style({
  color: vars.text.muted,
  flexShrink: 0,
});

export const tickerActor = style({
  color: vars.text.secondary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
});

export const tickerEmpty = style({
  color: vars.text.muted,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
});

export const tickerChevron = recipe({
  base: {
    flexShrink: 0,
    color: vars.text.secondary,
    transition: "transform 0.18s ease",
    "@media": {
      "(prefers-reduced-motion: reduce)": {
        transition: "none",
      },
    },
  },
  variants: {
    open: {
      true: {
        transform: "rotate(180deg)",
        color: vars.text.primary,
      },
      false: {
        transform: "rotate(0deg)",
      },
    },
  },
  defaultVariants: {
    open: false,
  },
});

export const overlaySheet = style({
  position: "absolute",
  top: "calc(100% + 4px)",
  left: 0,
  right: 0,
  zIndex: 30,
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  padding: "8px 10px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.mid,
  boxShadow: "0 12px 24px rgba(0, 0, 0, 0.52)",
});

export const overlayHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  paddingBottom: "6px",
  borderBottom: `1px solid ${vars.border.subtle}`,
});

export const overlayTitle = style({
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  color: vars.text.primary,
  letterSpacing: "0.03em",
});

export const overlayCloseButton = style([
  minTargetSize,
  {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    height: "24px",
    padding: "0 6px",
    borderRadius: vars.radius.badge,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.low,
    color: vars.text.secondary,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: 600,
    cursor: "pointer",
    selectors: {
      "&:hover": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
      "&:focus-visible": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
    },
  },
]);

export const enemyLoadoutGrid = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "6px",
});

export const enemyWeaponChip = recipe({
  base: [
    minTargetSize,
    {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "4px",
      padding: "4px 8px",
      borderRadius: vars.radius.badge,
      backgroundColor: vars.surface.low,
      border: `1px solid ${vars.border.subtle}`,
      fontSize: vars.fontSize.micro,
      fontWeight: 600,
      color: vars.text.secondary,
      whiteSpace: "nowrap",
      flexShrink: 0,
      cursor: "pointer",
      transition: "border-color 0.15s ease, color 0.15s ease",
      selectors: {
        "&:hover": {
          borderColor: vars.text.primary,
          color: vars.text.primary,
        },
        "&:focus-visible": {
          borderColor: vars.text.primary,
          color: vars.text.primary,
        },
      },
    },
  ],
  variants: {
    state: {
      idle: {},
      attacking: {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
      casting: {
        borderColor: vars.color.positive,
        color: vars.color.positive,
      },
    },
  },
  defaultVariants: {
    state: "idle",
  },
});

export const actionLogSheetList = style({
  listStyle: "none",
  padding: 0,
  margin: 0,
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  maxHeight: "200px",
  overflowY: "auto",
});

export const actionLogRow = recipe({
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "8px",
    padding: "5px 8px",
    backgroundColor: vars.surface.low,
    border: `1px solid ${vars.border.subtle}`,
    borderRadius: vars.radius.badge,
    minWidth: 0,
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

export const actionLogRowLeft = style({
  display: "flex",
  alignItems: "center",
  gap: "5px",
  minWidth: 0,
  flex: 1,
});

export const actionLogRowRight = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  flexShrink: 0,
});

export const geneSourceBadge = style({
  flexShrink: 0,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  lineHeight: 1.1,
  padding: "1px 3px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.secondary,
  whiteSpace: "nowrap",
});

export const actionLogTitle = style({
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  color: vars.text.primary,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const actionLogAmount = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontVariantNumeric: "tabular-nums",
    fontSize: vars.fontSize.micro,
    fontWeight: 700,
    flexShrink: 0,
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

export const actionLogActor = style({
  fontSize: vars.fontSize.micro,
  fontWeight: 500,
  color: vars.text.secondary,
  maxWidth: "96px",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const emptyLogMessage = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
  padding: "6px 2px",
});
