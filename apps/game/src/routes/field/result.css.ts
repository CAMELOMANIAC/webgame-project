import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const wrapper = style({
  width: "100%",
  maxWidth: "520px",
  margin: "auto",
  padding: "16px 16px 20px",
  display: "flex",
  flexDirection: "column",
  gap: "16px",
});

export const panel = style({
  background: vars.surface.mid,
  border: `1px solid ${vars.border.strong}`,
  borderRadius: vars.radius.panel,
  display: "flex",
  flexDirection: "column",
});

export const panelBody = style({
  padding: "20px 20px 14px",
  display: "flex",
  flexDirection: "column",
  gap: "14px",
});

export const headerBlock = style({
  display: "flex",
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px",
});

export const title = recipe({
  base: {
    margin: 0,
    fontSize: vars.fontSize.display,
    fontWeight: 700,
    lineHeight: 1.2,
    letterSpacing: "-0.02em",
  },
  variants: {
    tone: {
      positive: { color: vars.color.positive },
      negative: { color: vars.color.negative },
    },
  },
});

export const missionBadge = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "4px 8px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.positive}`,
  backgroundColor: vars.color.positiveBg,
  color: vars.color.positive,
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  lineHeight: 1.2,
  whiteSpace: "nowrap",
  flexShrink: 0,
});

export const summaryGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "1px",
  backgroundColor: vars.border.grid,
  border: `1px solid ${vars.border.subtle}`,
  borderRadius: vars.radius.control,
  overflow: "hidden",
});

export const summaryCell = style({
  backgroundColor: vars.surface.low,
  padding: "10px 12px",
  display: "flex",
  flexDirection: "column",
  gap: "4px",
});

export const cellLabel = style({
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
});

export const cellValue = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.body,
    fontWeight: 600,
    color: vars.text.primary,
    fontVariantNumeric: "tabular-nums",
  },
  variants: {
    tone: {
      default: { color: vars.text.primary },
      positive: { color: vars.color.positive },
      negative: { color: vars.color.negative },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export const sectionBox = style({
  display: "flex",
  flexDirection: "column",
  gap: "1px",
  backgroundColor: vars.border.grid,
  border: `1px solid ${vars.border.subtle}`,
  borderRadius: vars.radius.control,
  overflow: "hidden",
});

export const sectionHeaderBtn = style({
  width: "100%",
  minHeight: vars.minTargetSize,
  border: 0,
  backgroundColor: vars.surface.high,
  padding: "10px 12px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  textAlign: "left",
  cursor: "pointer",
  transition: "background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      backgroundColor: vars.surface.mid,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "-1px",
    },
    "&:disabled": {
      cursor: "default",
    },
  },
});

export const sectionTitle = style({
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  color: vars.text.primary,
  letterSpacing: "0.01em",
});

export const sectionMeta = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});

export const sectionMetaNegative = style({
  color: vars.color.negative,
});

export const showMoreBtn = style({
  width: "100%",
  minHeight: "34px",
  border: 0,
  backgroundColor: vars.surface.high,
  color: vars.text.secondary,
  padding: "8px 12px",
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer",
  transition: "background-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover": {
      backgroundColor: vars.surface.mid,
      color: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "-1px",
      color: vars.text.primary,
    },
  },
});

export const loadingRow = style({
  backgroundColor: vars.surface.low,
  padding: "12px",
  fontSize: vars.fontSize.ui,
  color: vars.text.muted,
  textAlign: "center",
});

export const recoveryContainer = style({
  backgroundColor: vars.surface.low,
  padding: "12px",
});

export const itemRow = style({
  backgroundColor: vars.surface.low,
  padding: "8px 12px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px",
});

export const itemMain = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minWidth: 0,
});

export const itemThumb = style({
  width: "26px",
  height: "26px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  objectFit: "contain",
  padding: "2px",
  flexShrink: 0,
});

export const itemName = style({
  fontSize: vars.fontSize.ui,
  fontWeight: 500,
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const itemQty = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
  fontVariantNumeric: "tabular-nums",
  flexShrink: 0,
});

export const itemValue = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    flexShrink: 0,
  },
  variants: {
    tone: {
      positive: { color: vars.color.positive },
      negative: { color: vars.color.negative },
    },
  },
});

export const combatRow = style({
  backgroundColor: vars.surface.low,
  padding: "8px 12px",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const combatMain = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minWidth: 0,
});

export const combatTime = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
  fontVariantNumeric: "tabular-nums",
  flexShrink: 0,
});

export const combatName = style({
  fontSize: vars.fontSize.ui,
  fontWeight: 500,
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const combatSub = style({
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
  flexShrink: 0,
});

export const outcomeTag = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: 600,
    flexShrink: 0,
  },
  variants: {
    outcome: {
      WIN: { color: vars.color.positive },
      RETREAT: { color: vars.text.secondary },
      LOSS: { color: vars.color.negative },
    },
  },
});

export const emptyRow = style({
  backgroundColor: vars.surface.low,
  padding: "12px",
  fontSize: vars.fontSize.ui,
  color: vars.text.muted,
  textAlign: "center",
});

export const stickyActionBar = style({
  position: "sticky",
  bottom: 0,
  zIndex: 2,
  backgroundColor: vars.surface.mid,
  borderTop: `1px solid ${vars.border.subtle}`,
  padding: "12px 20px calc(12px + env(safe-area-inset-bottom, 0px))",
  borderBottomLeftRadius: vars.radius.panel,
  borderBottomRightRadius: vars.radius.panel,
});

export const returnButton = style({
  width: "100%",
  minHeight: "46px",
  padding: "10px 14px",
  border: 0,
  borderRadius: vars.radius.control,
  background: vars.color.ctaBg,
  color: vars.color.ctaFg,
  cursor: "pointer",
  fontSize: vars.fontSize.body,
  fontWeight: 700,
  selectors: {
    "&:hover": { background: vars.color.ctaHover },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "3px",
    },
  },
});

export const outroRoot = style({
  position: "relative",
  display: "flex",
  flex: 1,
  width: "100%",
  height: "100%",
  minHeight: 0,
});
