import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const dialog = style({
  margin: "auto auto 0",
  padding: 0,
  width: "min(430px, 100vw)",
  maxWidth: "100vw",
  maxHeight: "min(82dvh, calc(100dvh - 24px))",
  border: 0,
  borderTop: `1px solid ${vars.border.strong}`,
  borderRadius: `${vars.radius.panel} ${vars.radius.panel} 0 0`,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  boxShadow: "0 -12px 36px rgba(0, 0, 0, 0.65)",
  overflow: "hidden",
  selectors: {
    "&[open]": {
      display: "flex",
      flexDirection: "column",
    },
    "&:modal": {
      overscrollBehavior: "contain",
    },
    "&::backdrop": {
      backgroundColor: "rgba(9, 9, 11, 0.78)",
      overflow: "hidden",
      overscrollBehavior: "contain",
    },
  },
});

export const dragHandleWrap = style({
  width: "100%",
  display: "flex",
  justifyContent: "center",
  padding: "10px 0 4px",
  flexShrink: 0,
});

export const dragHandle = style({
  width: "36px",
  height: "4px",
  borderRadius: "1px",
  backgroundColor: vars.border.grid,
});

export const header = style({
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "12px",
  padding: "6px 16px 12px",
  flexShrink: 0,
});

export const titleMeta = style({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  minWidth: 0,
  flex: 1,
});

export const titleRow = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  minWidth: 0,
});

export const title = style({
  margin: 0,
  fontSize: "18px",
  fontWeight: 700,
  lineHeight: 1.3,
  letterSpacing: "-0.02em",
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const quantityBadge = style({
  flexShrink: 0,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.high,
  color: vars.text.secondary,
});

export const headerActions = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  flexShrink: 0,
});

export const backBtn = style({
  minWidth: "44px",
  height: "44px",
  padding: "0 10px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "3px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled), &:focus-visible:not(:disabled)": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.low,
      outline: "none",
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "not-allowed",
    },
  },
});

export const closeBtn = style({
  flexShrink: 0,
  width: "44px",
  height: "44px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  cursor: "pointer",
  fontSize: "20px",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled), &:focus-visible:not(:disabled)": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.low,
      outline: "none",
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "not-allowed",
    },
  },
});

export const tagRow = style({
  display: "flex",
  flexWrap: "wrap",
  gap: "6px",
});

export const tagBadge = style({
  display: "inline-flex",
  alignItems: "center",
  height: "24px",
  padding: "0 8px",
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  lineHeight: 1,
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.high,
  color: vars.text.secondary,
});

export const tabBar = style({
  display: "flex",
  alignItems: "center",
  gap: "20px",
  padding: "0 16px",
  borderBottom: `1px solid ${vars.border.subtle}`,
  flexShrink: 0,
});

export const tabButton = recipe({
  base: {
    minHeight: "36px",
    padding: "4px 0 10px",
    border: 0,
    borderBottom: "2px solid transparent",
    backgroundColor: "transparent",
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    cursor: "pointer",
    transition: "color 0.15s ease, border-color 0.15s ease",
    selectors: {
      "&:hover, &:focus-visible": {
        color: vars.text.primary,
        outline: "none",
      },
    },
  },
  variants: {
    active: {
      true: {
        color: vars.text.primary,
        borderBottomColor: vars.text.primary,
      },
      false: {
        color: vars.text.muted,
      },
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const scrollBody = style({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  padding: "14px 16px 16px",
  overflowY: "auto",
  flex: 1,
  minHeight: 0,
});

export const statsGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "1px",
  backgroundColor: vars.border.grid,
  border: `1px solid ${vars.border.grid}`,
  borderRadius: vars.radius.control,
  overflow: "hidden",
  flexShrink: 0,
});

export const statCell = style({
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  minWidth: 0,
  padding: "10px",
  backgroundColor: vars.surface.base,
});

export const statLabel = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
  whiteSpace: "nowrap",
});

export const statValue = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: "15px",
    fontWeight: 600,
    lineHeight: 1.2,
    fontVariantNumeric: "tabular-nums",
  },
  variants: {
    tone: {
      default: {
        color: vars.text.primary,
      },
      positive: {
        color: vars.color.positive,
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

export const synergyBox = style({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  padding: "12px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.high,
});

export const synergyHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const synergyLabel = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
});

export const synergyDot = style({
  width: "6px",
  height: "6px",
  borderRadius: "1px",
  backgroundColor: vars.color.positive,
  flexShrink: 0,
});

export const synergyText = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.body,
  fontWeight: 600,
  lineHeight: 1.45,
  color: vars.text.primary,
  fontVariantNumeric: "tabular-nums",
});

export const description = style({
  margin: 0,
  fontSize: vars.fontSize.ui,
  lineHeight: 1.55,
  color: vars.text.secondary,
});

export const sourceBox = style({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  padding: "12px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.high,
});

export const sourceLabel = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
});

export const sourceText = style({
  fontSize: vars.fontSize.body,
  lineHeight: 1.5,
  color: vars.text.primary,
});

export const craftSectionHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const craftTierBadge = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
});

export const craftFormulaRow = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "6px",
});

export const craftMaterialGroup = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
});

export const craftPlus = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
});

export const craftStaticBadge = style({
  fontSize: vars.fontSize.ui,
  lineHeight: 1.25,
  padding: "4px 8px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
  color: vars.text.secondary,
});

export const craftBadgeRow = style({
  display: "flex",
  flexWrap: "wrap",
  gap: "6px",
});

export const craftLinkBadge = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  minHeight: vars.minTargetSize,
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  lineHeight: 1.25,
  padding: "4px 8px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled), &:focus-visible:not(:disabled)": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.mid,
      outline: "none",
    },
    "&:disabled": {
      opacity: 0.6,
      cursor: "default",
    },
  },
});

export const footer = style({
  padding: "10px 16px 18px",
  borderTop: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  flexShrink: 0,
});

export const actionRow = style({
  display: "grid",
  gridAutoFlow: "column",
  gridAutoColumns: "minmax(0, 1fr)",
  gap: "8px",
});

export const actionButton = recipe({
  base: {
    minHeight: "44px",
    height: "44px",
    padding: "0 10px",
    borderRadius: vars.radius.control,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    cursor: "pointer",
    transition: "background-color 0.15s ease, border-color 0.15s ease",
    selectors: {
      "&:disabled": {
        opacity: 0.45,
        cursor: "not-allowed",
      },
      "&:focus-visible": {
        outline: `1px solid ${vars.text.primary}`,
        outlineOffset: "1px",
      },
    },
  },
  variants: {
    tone: {
      primary: {
        border: 0,
        backgroundColor: vars.color.ctaBg,
        color: vars.color.ctaFg,
        selectors: {
          "&:hover:not(:disabled)": {
            backgroundColor: vars.color.ctaHover,
          },
        },
      },
      default: {
        border: `1px solid ${vars.border.strong}`,
        backgroundColor: vars.surface.high,
        color: vars.text.primary,
        selectors: {
          "&:hover:not(:disabled)": {
            borderColor: vars.text.primary,
          },
        },
      },
      danger: {
        border: `1px solid ${vars.border.negative}`,
        backgroundColor: vars.color.negativeBg,
        color: vars.color.negative,
        selectors: {
          "&:hover:not(:disabled)": {
            borderColor: vars.color.negative,
          },
          "&:disabled": {
            opacity: 0.92,
            borderColor: vars.border.grid,
            backgroundColor: vars.surface.high,
            color: vars.color.negative,
            cursor: "not-allowed",
          },
        },
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});
