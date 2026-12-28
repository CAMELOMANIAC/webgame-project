import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const overlay = style({
  position: "fixed",
  inset: 0,
  zIndex: 100,
  display: "flex",
  justifyContent: "center",
  backgroundColor: vars.surface.base,
  color: vars.text.primary,
});

export const column = style({
  width: "100%",
  maxWidth: "390px",
  height: "100%",
  backgroundColor: vars.surface.low,
  borderLeft: `1px solid ${vars.border.subtle}`,
  borderRight: `1px solid ${vars.border.subtle}`,
});

export const container = style({
  minHeight: "100%",
  padding: "0 20px 32px",
});

export const header = style({
  marginBottom: 0,
  paddingTop: "18px",
  paddingBottom: "16px",
  backgroundColor: vars.surface.low,
});

export const eyebrow = style({
  letterSpacing: "0.12em",
  textTransform: "uppercase",
  marginBottom: "4px",
});

export const headerTitle = style({
  fontSize: vars.fontSize.heading,
  margin: 0,
});

export const body = style({
  flex: 1,
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  padding: "32px 0",
});

export const faultSummary = style({
  marginBottom: "24px",
});

export const codeBadge = style({
  display: "inline-flex",
  alignItems: "center",
  padding: "4px 10px",
  marginBottom: "16px",
  borderRadius: vars.radius.badge,
  backgroundColor: vars.color.negativeBg,
  border: `1px solid ${vars.border.negative}`,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.medium,
  letterSpacing: "0.06em",
  fontVariantNumeric: "tabular-nums",
  color: vars.color.negative,
});

export const faultTitle = style({
  margin: "0 0 8px",
  fontSize: "18px",
  fontWeight: vars.fontWeight.semibold,
  lineHeight: 1.4,
  letterSpacing: "-0.015em",
  color: vars.text.primary,
  wordBreak: "keep-all",
});

export const faultDescription = style({
  margin: 0,
  fontSize: vars.fontSize.subhead,
  fontWeight: vars.fontWeight.regular,
  lineHeight: 1.65,
  color: vars.text.secondary,
  wordBreak: "keep-all",
});

export const diagnosticDrawer = style({
  marginBottom: "24px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  overflow: "hidden",
});

export const diagnosticToggle = style({
  width: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "10px 14px",
  textAlign: "left",
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.medium,
  color: vars.text.secondary,
  transition: "background-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover": {
      backgroundColor: vars.surface.high,
      color: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "-2px",
    },
  },
});

export const chevronIcon = recipe({
  base: {
    flexShrink: 0,
    fontSize: "16px",
    color: vars.text.muted,
    transition: "transform 0.2s ease",
  },
  variants: {
    open: {
      true: {
        transform: "rotate(180deg)",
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

export const diagnosticDetails = style({
  borderTop: `1px solid ${vars.border.subtle}`,
  padding: "10px 14px",
  backgroundColor: vars.surface.base,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: vars.fontWeight.regular,
  lineHeight: 1.7,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.secondary,
  wordBreak: "break-all",
});

export const actions = style({
  display: "flex",
  flexDirection: "column",
  gap: "10px",
});

export const primaryAction = style({
  width: "100%",
  padding: "12px 16px",
  borderRadius: vars.radius.control,
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontSize: vars.fontSize.subhead,
  fontWeight: vars.fontWeight.semibold,
  lineHeight: 1.4,
  textAlign: "center",
  transition: "background-color 0.15s ease",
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

export const secondaryAction = style({
  width: "100%",
  padding: "12px 16px",
  borderRadius: vars.radius.control,
  backgroundColor: vars.surface.mid,
  border: `1px solid ${vars.border.strong}`,
  color: vars.text.primary,
  fontSize: vars.fontSize.subhead,
  fontWeight: vars.fontWeight.medium,
  lineHeight: 1.4,
  textAlign: "center",
  transition: "background-color 0.15s ease, border-color 0.15s ease",
  selectors: {
    "&:hover": {
      backgroundColor: vars.surface.high,
      borderColor: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
  },
});
