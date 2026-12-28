import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const dialog = style({
  margin: "auto",
  padding: 0,
  width: "min(340px, calc(100vw - 32px))",
  maxHeight: "calc(100dvh - 32px)",
  border: `1px solid ${vars.border.strong}`,
  borderRadius: vars.radius.panel,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  boxShadow: "0 20px 48px rgba(0, 0, 0, 0.65)",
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

export const content = style({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  padding: "14px",
  overflowY: "auto",
});

export const hero = style({
  position: "relative",
  margin: "-14px -14px 0",
  padding: "14px 14px 12px",
  display: "flex",
  flexDirection: "column",
  justifyContent: "space-between",
  gap: "10px",
  overflow: "hidden",
  flexShrink: 0,
});

export const heroImageWrap = style({
  position: "absolute",
  inset: 0,
  zIndex: 0,
  pointerEvents: "none",
  overflow: "hidden",
  WebkitMaskImage:
    "linear-gradient(180deg, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.75) 55%, rgba(0, 0, 0, 0) 100%)",
  maskImage:
    "linear-gradient(180deg, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.75) 55%, rgba(0, 0, 0, 0) 100%)",
  selectors: {
    "&::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      background:
        "linear-gradient(180deg, rgba(14, 15, 18, 0.3) 0%, rgba(14, 15, 18, 0) 100%)",
    },
  },
});

export const heroImage = style({
  position: "absolute",
  top: "50%",
  right: "8px",
  display: "block",
  width: "140px",
  height: "140px",
  objectFit: "contain",
  transform: "translateY(-50%)",
  opacity: 0.36,
  filter: "saturate(0.75) contrast(1.06)",
});

export const header = style({
  position: "relative",
  zIndex: 1,
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "10px",
});

export const titleMeta = style({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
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
  fontSize: "15px",
  fontWeight: 700,
  letterSpacing: "-0.02em",
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const quantityBadge = style({
  flexShrink: 0,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  padding: "1px 5px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.high,
  color: vars.text.secondary,
});

export const headerActions = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  flexShrink: 0,
});

export const backBtn = style({
  height: "28px",
  padding: "0 8px",
  display: "inline-flex",
  alignItems: "center",
  gap: "3px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
  color: vars.text.secondary,
  fontSize: "11px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "border-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover, &:focus-visible": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
  },
});

export const closeBtn = style({
  flexShrink: 0,
  width: "28px",
  height: "28px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
  color: vars.text.secondary,
  cursor: "pointer",
  fontSize: "16px",
  transition: "border-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.border.strong,
      color: vars.text.primary,
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "not-allowed",
    },
  },
});

export const tagRow = style({
  position: "relative",
  zIndex: 1,
  display: "flex",
  flexWrap: "wrap",
  gap: "4px",
});

export const tagBadge = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  lineHeight: 1.2,
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.high,
  color: vars.text.secondary,
});

export const statsGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "1px",
  backgroundColor: vars.border.grid,
  border: `1px solid ${vars.border.subtle}`,
  borderRadius: vars.radius.control,
  overflow: "hidden",
});

export const statCell = style({
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  padding: "7px 8px",
  backgroundColor: vars.surface.low,
});

export const statLabel = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  color: vars.text.muted,
});

export const statValue = style({
  fontFamily: vars.font.mono,
  fontSize: "12px",
  fontWeight: 600,
  color: vars.text.primary,
  fontVariantNumeric: "tabular-nums",
});

export const synergyBox = style({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  padding: "8px 10px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
});

export const synergyLabel = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  color: vars.text.muted,
});

export const synergyText = style({
  fontFamily: vars.font.mono,
  fontSize: "12px",
  fontWeight: 600,
  color: vars.text.primary,
  fontVariantNumeric: "tabular-nums",
});

export const description = style({
  margin: 0,
  fontSize: "12px",
  lineHeight: 1.55,
  color: vars.text.secondary,
});

export const sourceBox = style({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  padding: "8px 10px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
});

export const sourceLabel = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  color: vars.text.muted,
});

export const sourceText = style({
  fontSize: "12px",
  lineHeight: 1.45,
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
  fontSize: "11px",
  color: vars.text.muted,
  fontVariantNumeric: "tabular-nums",
});

export const craftFormulaRow = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "4px",
  marginTop: "2px",
});

export const craftMaterialGroup = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
});

export const craftPlus = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  color: vars.text.muted,
});

export const craftStaticBadge = style({
  fontSize: "11px",
  lineHeight: 1.25,
  padding: "3px 7px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.secondary,
});

export const craftBadgeRow = style({
  display: "flex",
  flexWrap: "wrap",
  gap: "5px",
  marginTop: "2px",
});

export const craftLinkBadge = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "3px",
  fontSize: "11px",
  fontWeight: 600,
  lineHeight: 1.25,
  padding: "3px 7px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled), &:focus-visible:not(:disabled)": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.mid,
    },
    "&:disabled": {
      opacity: 0.6,
      cursor: "default",
    },
  },
});

export const actionRow = style({
  display: "flex",
  gap: "8px",
  paddingTop: "4px",
});

export const noticeBox = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    padding: "8px 10px",
    borderRadius: vars.radius.control,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.ui,
    lineHeight: 1.4,
    fontVariantNumeric: "tabular-nums",
  },
  variants: {
    tone: {
      default: {
        border: `1px solid ${vars.border.strong}`,
        backgroundColor: vars.surface.low,
        color: vars.text.secondary,
      },
      negative: {
        border: `1px solid ${vars.border.negative}`,
        backgroundColor: vars.color.negativeBg,
        color: vars.color.negative,
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export const actionButton = recipe({
  base: {
    flex: 1,
    padding: "9px 12px",
    borderRadius: vars.radius.control,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "background-color 0.15s ease, border-color 0.15s ease",
    selectors: {
      "&:disabled": {
        opacity: 0.4,
        cursor: "not-allowed",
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
          "&:focus-visible": {
            outline: `1px solid ${vars.text.primary}`,
            outlineOffset: "1px",
          },
        },
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});
