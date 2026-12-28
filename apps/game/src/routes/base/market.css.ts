import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const layout = style({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  width: "100%",
});

export const toolbar = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px",
});

export const tabGroup = style({
  display: "inline-flex",
  flexWrap: "wrap",
  gap: "6px",
});

export const modeTab = recipe({
  base: {
    padding: "8px 14px",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.grid}`,
    backgroundColor: vars.surface.mid,
    color: vars.text.secondary,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    transition:
      "border-color 0.12s ease, color 0.12s ease, background-color 0.12s ease",
    ":hover": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
    ":focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
  },
  variants: {
    active: {
      true: {
        borderColor: vars.text.primary,
        backgroundColor: vars.surface.high,
        color: vars.text.primary,
      },
      false: {},
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const filterTab = recipe({
  base: {
    padding: "6px 10px",
    borderRadius: vars.radius.badge,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.low,
    color: vars.text.muted,
    fontSize: "11px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "border-color 0.12s ease, color 0.12s ease",
    ":hover": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
    ":focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
  },
  variants: {
    active: {
      true: {
        borderColor: vars.text.primary,
        color: vars.text.primary,
        backgroundColor: vars.surface.high,
      },
      false: {},
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const searchInput = style({
  flex: "1 1 180px",
  maxWidth: "240px",
  padding: "7px 10px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.control}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  fontSize: "12px",
  "::placeholder": {
    color: vars.text.muted,
  },
  ":focus": {
    outline: "none",
    borderColor: vars.text.primary,
  },
});

export const tableShell = style({
  display: "flex",
  flexDirection: "column",
  border: `1px solid ${vars.border.grid}`,
  borderRadius: vars.radius.control,
  backgroundColor: vars.surface.mid,
  overflow: "hidden",
});

export const auctionRow = style({
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  padding: "12px 14px",
  borderBottom: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  transition: "background-color 0.12s ease",
  ":hover": {
    backgroundColor: vars.surface.high,
  },
  selectors: {
    "&:last-child": {
      borderBottom: "none",
    },
  },
});

export const rowHeader = style({
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "10px",
  minWidth: 0,
});

export const rowItemGroup = style({
  display: "flex",
  alignItems: "flex-start",
  gap: "10px",
  minWidth: 0,
  flex: 1,
});

export const rowStatsGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "12px",
  flexShrink: 0,
});

export const thumbBtn = style({
  width: "40px",
  height: "40px",
  padding: 0,
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.low,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflow: "hidden",
  flexShrink: 0,
  cursor: "pointer",
  transition: "border-color 0.12s ease, background-color 0.12s ease",
  ":hover": {
    borderColor: vars.text.primary,
    backgroundColor: vars.surface.high,
  },
  ":focus-visible": {
    outline: `1px solid ${vars.text.primary}`,
    outlineOffset: "1px",
    borderColor: vars.text.primary,
  },
});

export const thumbImg = style({
  width: "32px",
  height: "32px",
  objectFit: "contain",
});

export const thumbFallback = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
});

export const itemInfo = style({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  minWidth: 0,
});

export const itemTitleRow = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  flexWrap: "wrap",
});

export const itemNameBtn = style({
  padding: 0,
  border: "none",
  backgroundColor: "transparent",
  fontSize: "13px",
  fontWeight: 600,
  color: vars.text.primary,
  textAlign: "left",
  cursor: "pointer",
  borderRadius: vars.radius.badge,
  transition: "color 0.12s ease",
  ":hover": {
    textDecoration: "underline",
    textUnderlineOffset: "3px",
  },
  ":focus-visible": {
    outline: `1px solid ${vars.text.primary}`,
    outlineOffset: "2px",
  },
});

export const qtyPill = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontVariantNumeric: "tabular-nums",
  color: vars.text.secondary,
});

export const badge = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    padding: "1px 5px",
    borderRadius: vars.radius.badge,
    border: `1px solid ${vars.border.grid}`,
    color: vars.text.secondary,
    backgroundColor: vars.surface.low,
  },
  variants: {
    tone: {
      neutral: {},
      positive: {
        borderColor: vars.border.positive,
        color: vars.color.positive,
        backgroundColor: vars.color.positiveBg,
      },
      negative: {
        borderColor: vars.border.negative,
        color: vars.color.negative,
        backgroundColor: vars.color.negativeBg,
      },
    },
  },
  defaultVariants: {
    tone: "neutral",
  },
});

export const itemMeta = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontVariantNumeric: "tabular-nums",
  color: vars.text.muted,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});

export const itemTagRow = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "4px",
  marginTop: "2px",
});

export const itemTagChip = style({
  display: "inline-flex",
  alignItems: "center",
  padding: "1px 6px",
  fontSize: vars.fontSize.micro,
  fontWeight: vars.fontWeight.medium,
  lineHeight: 1.35,
  color: vars.text.secondary,
  backgroundColor: vars.surface.low,
  border: `1px solid ${vars.border.grid}`,
  borderRadius: vars.radius.badge,
  whiteSpace: "nowrap",
});

export const statCell = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: "2px",
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  flexShrink: 0,
});

export const statSub = style({
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
  whiteSpace: "nowrap",
});

export const statVal = recipe({
  base: {
    fontSize: "13px",
    fontWeight: 600,
    color: vars.text.primary,
    whiteSpace: "nowrap",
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

export const actionCell = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: "6px",
});

export const numberInput = style({
  width: "76px",
  height: "28px",
  padding: "0 8px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.control}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  fontFamily: vars.font.mono,
  fontSize: "12px",
  fontVariantNumeric: "tabular-nums",
  textAlign: "right",
  ":focus": {
    outline: "none",
    borderColor: vars.text.primary,
  },
});

export const numberInputInvalid = style({
  borderColor: vars.color.negative,
  ":focus": {
    outline: "none",
    borderColor: vars.color.negative,
  },
});

export const qtyStepper = style({
  display: "inline-flex",
  alignItems: "center",
  border: `1px solid ${vars.border.control}`,
  borderRadius: vars.radius.badge,
  backgroundColor: vars.surface.low,
  overflow: "hidden",
});

export const qtyBtn = style({
  width: "24px",
  height: "28px",
  border: "none",
  backgroundColor: "transparent",
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
  fontSize: "12px",
  cursor: "pointer",
  ":hover": {
    color: vars.text.primary,
    backgroundColor: vars.surface.high,
  },
  ":disabled": {
    color: vars.text.disabled,
    cursor: "not-allowed",
  },
});

export const qtyDisplay = style({
  minWidth: "28px",
  textAlign: "center",
  fontFamily: vars.font.mono,
  fontSize: "12px",
  fontVariantNumeric: "tabular-nums",
  color: vars.text.primary,
  borderLeft: `1px solid ${vars.border.subtle}`,
  borderRight: `1px solid ${vars.border.subtle}`,
  padding: "0 4px",
});

export const secondaryBtn = style({
  height: "28px",
  padding: "0 10px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.low,
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.12s ease, color 0.12s ease",
  ":hover": {
    borderColor: vars.text.primary,
    color: vars.text.primary,
  },
  ":focus-visible": {
    outline: `1px solid ${vars.text.primary}`,
    outlineOffset: "1px",
  },
  ":disabled": {
    color: vars.text.disabled,
    cursor: "not-allowed",
  },
});

export const dangerBtn = style({
  height: "28px",
  padding: "0 10px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.negative}`,
  backgroundColor: vars.color.negativeBg,
  color: vars.color.negative,
  fontSize: "12px",
  fontWeight: 700,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.12s ease, background-color 0.12s ease",
  ":hover": {
    borderColor: vars.color.negative,
  },
  ":focus-visible": {
    outline: `1px solid ${vars.text.primary}`,
    outlineOffset: "1px",
  },
  ":disabled": {
    borderColor: vars.border.grid,
    backgroundColor: vars.surface.low,
    color: vars.text.disabled,
    cursor: "not-allowed",
  },
});

export const primaryBtn = style({
  height: "28px",
  minWidth: "60px",
  padding: "0 12px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.color.ctaBg}`,
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontSize: "12px",
  fontWeight: 700,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "background-color 0.12s ease",
  ":hover": {
    backgroundColor: vars.color.ctaHover,
  },
  ":focus-visible": {
    outline: `1px solid ${vars.text.primary}`,
    outlineOffset: "2px",
  },
  ":disabled": {
    borderColor: vars.border.grid,
    backgroundColor: vars.surface.low,
    color: vars.text.disabled,
    cursor: "not-allowed",
  },
});

export const bidControlRow = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
});

export const emptyState = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: "10px",
  padding: "28px 16px",
  textAlign: "center",
  fontSize: "12px",
  color: vars.text.muted,
});

export const emptyStateText = style({
  margin: 0,
  fontSize: "12px",
  color: vars.text.muted,
});

export const sortBar = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "8px 14px",
  borderBottom: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.low,
});

export const sortGroup = style({
  display: "inline-flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "6px",
});

export const sortLabel = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  color: vars.text.muted,
  marginRight: "2px",
});

export const buyoutBtn = style({
  height: "28px",
  padding: "0 10px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.color.ctaBg}`,
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "background-color 0.12s ease",
  ":hover": {
    backgroundColor: vars.color.ctaHover,
  },
  ":focus-visible": {
    outline: `1px solid ${vars.text.primary}`,
    outlineOffset: "2px",
  },
  ":disabled": {
    borderColor: vars.border.grid,
    backgroundColor: vars.surface.low,
    color: vars.text.disabled,
    cursor: "not-allowed",
  },
});

export const maxQtyBtn = style({
  height: "28px",
  padding: "0 7px",
  border: "none",
  borderLeft: `1px solid ${vars.border.subtle}`,
  backgroundColor: "transparent",
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  cursor: "pointer",
  ":hover": {
    color: vars.text.primary,
    backgroundColor: vars.surface.high,
  },
  ":focus-visible": {
    outline: `1px solid ${vars.text.primary}`,
    outlineOffset: "-1px",
  },
  ":disabled": {
    color: vars.text.disabled,
    cursor: "not-allowed",
  },
});

export const bulkBar = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "10px 14px",
  borderBottom: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.low,
});

export const bulkSelectLabel = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "8px",
  fontSize: "12px",
  color: vars.text.secondary,
  cursor: "pointer",
  userSelect: "none",
  ":hover": {
    color: vars.text.primary,
  },
});

export const bulkCheckbox = style({
  width: "15px",
  height: "15px",
  margin: 0,
  accentColor: vars.text.primary,
  cursor: "pointer",
  flexShrink: 0,
});

export const bulkActions = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "6px",
});

export const bulkSummary = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontVariantNumeric: "tabular-nums",
  color: vars.text.secondary,
});

export const outbidCountPill = style({
  display: "inline-flex",
  alignItems: "center",
  marginLeft: "5px",
  padding: "0 5px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.negative}`,
  backgroundColor: vars.color.negativeBg,
  color: vars.color.negative,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontVariantNumeric: "tabular-nums",
});

export const sellInputsWrap = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "6px",
  marginRight: "auto",
});

export const sellFieldGroup = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
});
