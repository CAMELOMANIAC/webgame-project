import { keyframes, style } from "@vanilla-extract/css";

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
  // 여는 버튼을 빠르게 두 번 누를 때 시트 글자가 선택되지 않게 한다.
  userSelect: "none",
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
  gap: "14px",
  padding: "18px 16px max(20px, env(safe-area-inset-bottom))",
  overflowY: "auto",
});

export const title = style({
  margin: 0,
  fontSize: "16px",
  fontWeight: 700,
  letterSpacing: "-0.015em",
});

export const summary = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "1px",
  margin: 0,
  border: `1px solid ${vars.border.grid}`,
  borderRadius: vars.radius.control,
  backgroundColor: vars.border.grid,
  overflow: "hidden",
});

export const summaryCell = style({
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  padding: "7px 10px",
  backgroundColor: vars.surface.low,
});

export const summaryLabel = style({
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
});

export const summaryValue = style({
  margin: 0,
  fontFamily: vars.font.mono,
  fontSize: "13px",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
});

export const description = style({
  margin: 0,
  fontSize: "12px",
  lineHeight: 1.5,
  color: vars.text.secondary,
  wordBreak: "keep-all",
});

export const warning = style({
  margin: 0,
  padding: "8px 10px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.negative}`,
  backgroundColor: vars.color.negativeBg,
  color: vars.color.negative,
  fontSize: vars.fontSize.ui,
  fontWeight: 500,
  fontVariantNumeric: "tabular-nums",
});

export const actions = style({
  display: "flex",
  flexDirection: "column",
  gap: "10px",
});

const actionBase = style({
  width: "100%",
  minHeight: "44px",
  borderRadius: vars.radius.control,
  fontSize: "13px",
  cursor: "pointer",
  selectors: {
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "default",
    },
  },
});

export const confirmBtn = style([
  actionBase,
  {
    border: `1px solid ${vars.color.ctaBg}`,
    backgroundColor: vars.color.ctaBg,
    color: vars.color.ctaFg,
    fontWeight: 700,
    transition: "background-color 0.12s ease",
    selectors: {
      "&:hover:not(:disabled)": {
        backgroundColor: vars.color.ctaHover,
      },
    },
  },
]);

export const cancelBtn = style([
  actionBase,
  {
    border: `1px solid ${vars.border.strong}`,
    backgroundColor: vars.surface.high,
    color: vars.text.primary,
    fontWeight: 600,
    transition: "border-color 0.12s ease",
    selectors: {
      "&:hover:not(:disabled)": {
        borderColor: vars.text.primary,
      },
    },
  },
]);
