import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const backdrop = style({
  position: "fixed",
  inset: 0,
  zIndex: 60,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "16px 12px",
  backgroundColor: "rgba(9, 9, 11, 0.78)",
  pointerEvents: "auto",
});

export const panel = style({
  display: "flex",
  flexDirection: "column",
  width: "min(440px, 100%)",
  maxHeight: "calc(100dvh - 32px)",
  backgroundColor: vars.surface.mid,
  border: `1px solid ${vars.border.strong}`,
  borderRadius: vars.radius.panel,
  color: vars.text.primary,
  overflow: "hidden",
});

export const header = style({
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "12px",
  padding: "14px 16px 12px",
  backgroundColor: vars.surface.low,
  borderBottom: `1px solid ${vars.border.grid}`,
  flexShrink: 0,
});

export const headerMeta = style({
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  minWidth: 0,
});

export const reportCode = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: vars.fontWeight.medium,
  color: vars.text.muted,
  letterSpacing: "0.04em",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

export const outcomeRow = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
});

export const outcomeTitle = recipe({
  base: {
    margin: 0,
    fontFamily: vars.font.sans,
    fontSize: vars.fontSize.heading,
    fontWeight: vars.fontWeight.bold,
    lineHeight: 1.2,
  },
  variants: {
    outcome: {
      VICTORY: { color: vars.color.positive },
      DEFEAT: { color: vars.color.negative },
      DRAW: { color: vars.text.primary },
      RETREAT: { color: vars.text.secondary },
    },
  },
  defaultVariants: {
    outcome: "DRAW",
  },
});

export const durationBadge = style({
  flexShrink: 0,
  padding: "4px 8px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.mid,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: vars.fontWeight.medium,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.secondary,
  whiteSpace: "nowrap",
});

export const body = style({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  padding: "12px 16px 14px",
  overflowY: "auto",
  overscrollBehavior: "contain",
});

export const kpiGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: "1px",
  backgroundColor: vars.border.grid,
  border: `1px solid ${vars.border.grid}`,
  borderRadius: vars.radius.badge,
  overflow: "hidden",
});

export const kpiCell = style({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  padding: "8px 10px",
  backgroundColor: vars.surface.mid,
  minWidth: 0,
});

export const kpiLabel = style({
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.micro,
  fontWeight: vars.fontWeight.medium,
  color: vars.text.muted,
  whiteSpace: "nowrap",
});

export const kpiValue = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.subhead,
    fontWeight: vars.fontWeight.semibold,
    fontVariantNumeric: "tabular-nums",
    lineHeight: 1.2,
  },
  variants: {
    tone: {
      neutral: { color: vars.text.primary },
      positive: { color: vars.color.positive },
      negative: { color: vars.color.negative },
    },
  },
  defaultVariants: {
    tone: "neutral",
  },
});

export const deathBanner = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "4px",
    padding: "10px 12px",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.grid}`,
    backgroundColor: vars.surface.low,
  },
  variants: {
    danger: {
      true: {
        borderColor: vars.border.negative,
        backgroundColor: vars.color.negativeBg,
      },
      false: {
        borderColor: vars.border.strong,
        backgroundColor: vars.surface.low,
      },
    },
  },
  defaultVariants: {
    danger: false,
  },
});

export const deathBannerHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const deathBannerLabel = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: vars.fontWeight.semibold,
    letterSpacing: "0.03em",
  },
  variants: {
    danger: {
      true: { color: vars.color.negative },
      false: { color: vars.text.secondary },
    },
  },
  defaultVariants: {
    danger: false,
  },
});

export const deathTick = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.muted,
});

export const deathDetailRow = style({
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: "8px",
});

export const deathDetailText = style({
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.body,
  fontWeight: vars.fontWeight.medium,
  color: vars.text.primary,
  minWidth: 0,
  wordBreak: "keep-all",
});

export const deathAmount = style({
  flexShrink: 0,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.semibold,
  fontVariantNumeric: "tabular-nums",
  color: vars.color.negative,
});

export const section = style({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
});

export const sectionHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const sectionTitle = style({
  margin: 0,
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.semibold,
  color: vars.text.secondary,
});

export const sectionMeta = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.muted,
});

export const weaponChipList = style({
  display: "flex",
  flexWrap: "wrap",
  gap: "6px",
});

export const weaponChip = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  minHeight: "28px",
  padding: "4px 9px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.medium,
  cursor: "pointer",
  transition: "border-color 0.14s ease, background-color 0.14s ease",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.high,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.high,
    },
  },
});

export const weaponChipSlot = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.muted,
});

export const emptyText = style({
  margin: 0,
  padding: "8px 10px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.ui,
  color: vars.text.muted,
});

export const statsGrid = style({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1.8fr) repeat(4, minmax(42px, 0.7fr))",
  gap: "1px",
  backgroundColor: vars.border.grid,
  border: `1px solid ${vars.border.grid}`,
  borderRadius: vars.radius.badge,
  overflow: "hidden",
});

export const statsHeaderCell = recipe({
  base: {
    padding: "6px 7px",
    backgroundColor: vars.surface.low,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: vars.fontWeight.semibold,
    color: vars.text.muted,
    whiteSpace: "nowrap",
  },
  variants: {
    align: {
      left: { textAlign: "left" },
      right: { textAlign: "right" },
    },
  },
  defaultVariants: {
    align: "left",
  },
});

export const statsNameCell = style({
  display: "flex",
  alignItems: "center",
  gap: "5px",
  padding: "7px 8px",
  backgroundColor: vars.surface.mid,
  minWidth: 0,
});

export const inspectableItemButton = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  padding: 0,
  margin: 0,
  border: "none",
  background: "none",
  color: vars.text.primary,
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.medium,
  textAlign: "left",
  cursor: "pointer",
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  selectors: {
    "&:hover": {
      textDecoration: "underline",
      textUnderlineOffset: "2px",
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "2px",
      borderRadius: "2px",
    },
  },
});

export const staticItemName = style({
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.medium,
  color: vars.text.secondary,
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const geneTag = style({
  flexShrink: 0,
  padding: "1px 4px",
  borderRadius: "3px",
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: vars.fontWeight.medium,
  color: vars.text.secondary,
});

export const statsNumberCell = recipe({
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    padding: "7px 7px",
    backgroundColor: vars.surface.mid,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.ui,
    fontWeight: vars.fontWeight.medium,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  variants: {
    tone: {
      muted: { color: vars.text.disabled },
      neutral: { color: vars.text.primary },
      positive: { color: vars.color.positive },
      negative: { color: vars.color.negative },
    },
  },
  defaultVariants: {
    tone: "neutral",
  },
});

export const footer = style({
  padding: "12px 16px",
  backgroundColor: vars.surface.low,
  borderTop: `1px solid ${vars.border.grid}`,
  flexShrink: 0,
});

export const primaryCta = style({
  width: "100%",
  minHeight: "40px",
  padding: "10px 14px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.color.ctaBg}`,
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.body,
  fontWeight: vars.fontWeight.semibold,
  cursor: "pointer",
  transition: "background-color 0.14s ease",
  selectors: {
    "&:hover": {
      backgroundColor: vars.color.ctaHover,
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
  },
});
