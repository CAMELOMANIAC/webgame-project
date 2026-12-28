import { keyframes, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

const sheetSlideUp = keyframes({
  "0%": {
    opacity: 0,
    transform: "translateY(16px)",
  },
  "100%": {
    opacity: 1,
    transform: "translateY(0)",
  },
});

export const dialog = style({
  margin: "auto auto 0 auto",
  padding: 0,
  width: "min(440px, 100vw)",
  maxWidth: "100vw",
  maxHeight: "calc(100dvh - 24px)",
  border: `1px solid ${vars.border.strong}`,
  borderBottom: "none",
  borderRadius: `${vars.radius.panel} ${vars.radius.panel} 0 0`,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  boxShadow: "0 -12px 40px rgba(0, 0, 0, 0.65)",
  selectors: {
    "&[open]": {
      display: "flex",
      flexDirection: "column",
      animation: `${sheetSlideUp} 0.16s ease-out`,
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
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      selectors: {
        "&[open]": {
          animation: "none",
        },
      },
    },
  },
});

export const content = style({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  padding: "16px 16px max(18px, env(safe-area-inset-bottom))",
  overflowY: "auto",
});

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px",
  paddingBottom: "10px",
  borderBottom: `1px solid ${vars.border.subtle}`,
});

export const title = style({
  margin: 0,
  fontSize: "15px",
  fontWeight: 700,
  letterSpacing: "-0.015em",
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const closeIconBtn = style({
  flexShrink: 0,
  width: "36px",
  height: "36px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
  color: vars.text.secondary,
  fontSize: "18px",
  cursor: "pointer",
  transition: "border-color 0.12s ease, color 0.12s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "not-allowed",
    },
  },
});

export const modeSwitchRow = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "6px",
});

export const modeSwitchBtn = recipe({
  base: {
    minHeight: "38px",
    padding: "8px 12px",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.grid}`,
    backgroundColor: vars.surface.low,
    color: vars.text.secondary,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
    transition:
      "border-color 0.12s ease, color 0.12s ease, background-color 0.12s ease",
    selectors: {
      "&:hover:not(:disabled)": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
      "&:focus-visible": {
        outline: `1px solid ${vars.text.primary}`,
        outlineOffset: "1px",
      },
      "&:disabled": {
        opacity: 0.45,
        cursor: "not-allowed",
      },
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

export const summaryCard = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  padding: "10px 12px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.low,
});

export const summaryCol = style({
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  minWidth: 0,
});

export const summaryColRight = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: "2px",
  flexShrink: 0,
});

export const summaryLabel = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  color: vars.text.muted,
});

export const summaryValue = style({
  fontFamily: vars.font.mono,
  fontSize: "14px",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.primary,
});

export const summarySub = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontVariantNumeric: "tabular-nums",
  color: vars.text.secondary,
});

export const fieldSection = style({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
});

export const fieldRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px",
});

export const fieldLabel = style({
  fontSize: "12px",
  fontWeight: 600,
  color: vars.text.secondary,
});

export const bidInputRow = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
});

export const quickStepBtn = style({
  minWidth: "48px",
  height: "42px",
  padding: "0 10px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.control}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  fontFamily: vars.font.mono,
  fontSize: "12px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer",
  flexShrink: 0,
  transition: "border-color 0.12s ease, background-color 0.12s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.high,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
    "&:disabled": {
      opacity: 0.45,
      cursor: "not-allowed",
    },
  },
});

export const inputUnitWrap = style({
  position: "relative",
  flex: 1,
  minWidth: 0,
});

export const numberInput = style({
  width: "100%",
  height: "42px",
  padding: "0 36px 0 12px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.control}`,
  backgroundColor: vars.surface.base,
  color: vars.text.primary,
  fontFamily: vars.font.mono,
  fontSize: "15px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  textAlign: "right",
  boxSizing: "border-box",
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

export const inputUnitSuffix = style({
  position: "absolute",
  right: "11px",
  top: "50%",
  transform: "translateY(-50%)",
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  color: vars.text.muted,
  pointerEvents: "none",
});

export const balanceRow = style({
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: "6px",
});

export const balanceText = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: "11px",
    fontVariantNumeric: "tabular-nums",
  },
  variants: {
    negative: {
      true: {
        color: vars.color.negative,
      },
      false: {
        color: vars.text.secondary,
      },
    },
  },
  defaultVariants: {
    negative: false,
  },
});

export const qtyStepper = style({
  display: "inline-flex",
  alignItems: "center",
  border: `1px solid ${vars.border.control}`,
  borderRadius: vars.radius.control,
  backgroundColor: vars.surface.low,
  overflow: "hidden",
});

export const qtyBtn = style({
  width: "40px",
  height: "38px",
  border: "none",
  backgroundColor: "transparent",
  color: vars.text.primary,
  fontFamily: vars.font.mono,
  fontSize: "15px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "background-color 0.12s ease, color 0.12s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      backgroundColor: vars.surface.high,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "-1px",
    },
    "&:disabled": {
      color: vars.text.disabled,
      cursor: "not-allowed",
    },
  },
});

export const qtyDisplay = style({
  minWidth: "48px",
  textAlign: "center",
  fontFamily: vars.font.mono,
  fontSize: "13px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.primary,
  borderLeft: `1px solid ${vars.border.subtle}`,
  borderRight: `1px solid ${vars.border.subtle}`,
  padding: "0 8px",
});

export const maxQtyBtn = style({
  height: "38px",
  padding: "0 10px",
  border: "none",
  borderLeft: `1px solid ${vars.border.subtle}`,
  backgroundColor: "transparent",
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "background-color 0.12s ease, color 0.12s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      color: vars.text.primary,
      backgroundColor: vars.surface.high,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "-1px",
    },
    "&:disabled": {
      color: vars.text.disabled,
      cursor: "not-allowed",
    },
  },
});

export const payoutRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "10px 12px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
});

export const payoutValue = style({
  fontFamily: vars.font.mono,
  fontSize: "15px",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  color: vars.color.positive,
});

export const actionsStack = style({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  paddingTop: "4px",
});

export const primaryCta = style({
  width: "100%",
  minHeight: "44px",
  padding: "10px 14px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.color.ctaBg}`,
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontFamily: vars.font.mono,
  fontSize: "13px",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer",
  transition: "background-color 0.12s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      backgroundColor: vars.color.ctaHover,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
    "&:disabled": {
      borderColor: vars.border.grid,
      backgroundColor: vars.surface.low,
      color: vars.text.muted,
      cursor: "not-allowed",
    },
  },
});

export const dangerCta = style({
  width: "100%",
  minHeight: "44px",
  padding: "10px 14px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.negative}`,
  backgroundColor: vars.color.negativeBg,
  color: vars.color.negative,
  fontFamily: vars.font.mono,
  fontSize: "13px",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  cursor: "pointer",
  transition: "border-color 0.12s ease, background-color 0.12s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.color.negative,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
    "&:disabled": {
      borderColor: vars.border.grid,
      backgroundColor: vars.surface.low,
      color: vars.text.disabled,
      cursor: "not-allowed",
    },
  },
});

export const secondaryCta = style({
  width: "100%",
  minHeight: "40px",
  padding: "9px 14px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.grid}`,
  backgroundColor: vars.surface.low,
  color: vars.text.secondary,
  fontSize: "12px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "border-color 0.12s ease, color 0.12s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
    "&:disabled": {
      color: vars.text.disabled,
      cursor: "not-allowed",
    },
  },
});
