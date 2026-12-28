import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { fieldWidget, vars } from "@/styles/theme.css";

export const container = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    boxSizing: "border-box",
    color: vars.text.primary,
  },
  variants: {
    variant: {
      card: [
        fieldWidget({ tone: "default" }),
        {
          height: "auto",
          maxHeight: "100%",
          minHeight: 0,
          justifyContent: "flex-start",
          alignItems: "stretch",
          padding: "14px",
          flex: 0,
          gap: "10px",
          overflowY: "auto",
        },
      ],
      docked: {
        flexShrink: 0,
        padding: "10px 14px",
        gap: "8px",
        backgroundColor: vars.surface.low,
        borderTop: `1px solid ${vars.border.subtle}`,
        borderBottom: `1px solid ${vars.border.strong}`,
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  flexWrap: "wrap",
});

export const titleGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  minWidth: 0,
});

export const titleMarker = style({
  width: "6px",
  height: "6px",
  flexShrink: 0,
  backgroundColor: vars.text.primary,
});

export const title = style({
  margin: 0,
  fontSize: "14px",
  fontWeight: 700,
  color: vars.text.primary,
  letterSpacing: "-0.02em",
  whiteSpace: "nowrap",
});

export const headerMeta = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  marginLeft: "auto",
});

export const weightSummary = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  lineHeight: 1.2,
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});

export const weightValue = recipe({
  base: {
    fontWeight: 600,
  },
  variants: {
    tone: {
      default: {
        color: vars.text.primary,
      },
      negative: {
        color: vars.color.negative,
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export const backpackShortcutBtn = style({
  height: "24px",
  padding: "0 8px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover, &:focus-visible": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.mid,
    },
  },
});

export const slotStrip = style({
  display: "flex",
  alignItems: "flex-start",
  flexWrap: "nowrap",
  gap: "8px",
  overflowX: "auto",
  overflowY: "hidden",
  padding: "2px 0",
  scrollbarWidth: "thin",
});

export const slotButton = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "4px",
  padding: 0,
  border: 0,
  background: "transparent",
  flexShrink: 0,
  width: "60px",
  cursor: "pointer",
  userSelect: "none",
  selectors: {
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "2px",
      borderRadius: vars.radius.control,
    },
  },
});

export const slotBox = recipe({
  base: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "60px",
    height: "60px",
    borderRadius: vars.radius.control,
    overflow: "hidden",
    transition: "border-color 0.15s ease, background-color 0.15s ease",
  },
  variants: {
    blocked: {
      false: {
        border: `1px solid ${vars.border.strong}`,
        backgroundColor: vars.surface.high,
        boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.04)",
        selectors: {
          [`${slotButton}:hover &`]: {
            borderColor: vars.text.primary,
          },
        },
      },
      true: {
        border: `1px solid ${vars.border.negative}`,
        backgroundColor: vars.color.negativeBg,
        selectors: {
          [`${slotButton}:hover &`]: {
            borderColor: vars.color.negative,
          },
        },
      },
    },
    pinned: {
      true: {},
      false: {},
    },
  },
  compoundVariants: [
    {
      variants: { blocked: false, pinned: true },
      style: {
        border: `1px solid ${vars.border.positive}`,
        backgroundColor: vars.surface.high,
        selectors: {
          [`${slotButton}:hover &`]: {
            borderColor: vars.text.primary,
          },
        },
      },
    },
  ],
  defaultVariants: {
    blocked: false,
    pinned: false,
  },
});

export const slotIconWrap = style({
  position: "relative",
  zIndex: 1,
  width: "34px",
  height: "34px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  marginTop: "6px",
});

export const lootSlotWeight = recipe({
  base: {
    position: "absolute",
    top: "3px",
    left: "4px",
    zIndex: 2,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: 500,
    lineHeight: 1,
    fontVariantNumeric: "tabular-nums",
    textShadow: "0 1px 2px rgba(0, 0, 0, 0.9)",
    pointerEvents: "none",
  },
  variants: {
    overweight: {
      false: {
        color: vars.text.secondary,
      },
      true: {
        color: vars.color.negative,
      },
    },
  },
  defaultVariants: {
    overweight: false,
  },
});

export const lootSlotQty = style({
  position: "absolute",
  top: "3px",
  right: "4px",
  zIndex: 2,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
  textShadow: "0 1px 2px rgba(0, 0, 0, 0.9)",
  pointerEvents: "none",
});

export const lootSlotDeficit = style({
  position: "absolute",
  bottom: "3px",
  right: "4px",
  zIndex: 2,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  color: vars.color.negative,
  fontVariantNumeric: "tabular-nums",
  textShadow: "0 1px 2px rgba(0, 0, 0, 0.95)",
  pointerEvents: "none",
});

export const lootSlotPinnedBadge = style({
  position: "absolute",
  bottom: "3px",
  left: "4px",
  zIndex: 2,
  display: "inline-flex",
  alignItems: "center",
  gap: "3px",
  padding: "1px 4px",
  borderRadius: "2px",
  border: `1px solid ${vars.border.positive}`,
  backgroundColor: "rgba(9, 9, 11, 0.9)",
  color: vars.color.positive,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  pointerEvents: "none",
});

export const slotCraftTag = style({
  maxWidth: "100%",
  padding: "1px 4px",
  borderRadius: "2px",
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 500,
  lineHeight: 1.1,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const slotName = recipe({
  base: {
    width: "100%",
    fontSize: vars.fontSize.micro,
    fontWeight: 500,
    lineHeight: 1.2,
    textAlign: "center",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  variants: {
    overweight: {
      false: {
        color: vars.text.secondary,
      },
      true: {
        color: vars.color.negative,
      },
    },
  },
  defaultVariants: {
    overweight: false,
  },
});

export const actionRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  paddingTop: "8px",
  borderTop: `1px solid ${vars.border.subtle}`,
});

export const claimAllBtn = style({
  height: "36px",
  padding: "0 14px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  border: 0,
  borderRadius: vars.radius.control,
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      backgroundColor: vars.color.ctaHover,
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "default",
    },
  },
});

export const abandonGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  marginLeft: "auto",
});

export const abandonTriggerBtn = style({
  height: "36px",
  padding: "0 12px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.secondary,
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "default",
    },
  },
});

export const abandonConfirmBtn = style({
  height: "36px",
  padding: "0 12px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.negative}`,
  backgroundColor: vars.color.negativeBg,
  color: vars.color.negative,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.15s ease, opacity 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.color.negative,
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "default",
    },
  },
});

export const abandonCancelBtn = style({
  height: "36px",
  padding: "0 10px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.secondary,
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
  },
});
