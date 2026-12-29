import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

const focusRing = {
  outline: `2px solid ${vars.text.primary}`,
  outlineOffset: "2px",
} as const;

export const inlineRetryButton = style({
  flexShrink: 0,
  alignSelf: "center",
  minHeight: "36px",
  padding: "0 12px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  fontSize: "12px",
  fontWeight: 600,
  lineHeight: 1.3,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      backgroundColor: vars.surface.high,
      borderColor: vars.text.primary,
    },
    "&:focus-visible": focusRing,
    "&:disabled": {
      opacity: 0.5,
      cursor: "not-allowed",
    },
  },
});

export const dialog = style({
  margin: "auto auto 0",
  padding: 0,
  width: "min(430px, 100vw)",
  maxWidth: "100vw",
  maxHeight: "calc(100dvh - 24px)",
  border: 0,
  borderTop: `1px solid ${vars.border.strong}`,
  borderRadius: `${vars.radius.panel} ${vars.radius.panel} 0 0`,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  boxShadow: "0 -12px 36px rgba(0, 0, 0, 0.65)",
  overscrollBehavior: "contain",
  // 누름을 막아 둔 영역(떠 있는 진행 버튼 등) 안에 놓여도 눌리게 한다.
  pointerEvents: "auto",
  selectors: {
    "&::backdrop": {
      backgroundColor: "rgba(9, 9, 11, 0.78)",
    },
  },
});

export const content = style({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  padding: "10px 16px max(18px, env(safe-area-inset-bottom))",
});

export const dragHandle = style({
  alignSelf: "center",
  width: "36px",
  height: "4px",
  borderRadius: "1px",
  backgroundColor: vars.border.grid,
});

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
});

export const title = style({
  margin: 0,
  fontSize: "18px",
  fontWeight: 700,
  lineHeight: 1.4,
  letterSpacing: "-0.02em",
  outline: "none",
  wordBreak: "keep-all",
});

export const closeButton = style({
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "44px",
  height: "44px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  fontSize: "20px",
  cursor: "pointer",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
    },
    "&:focus-visible": focusRing,
  },
});

export const description = style({
  margin: 0,
  fontSize: "13px",
  lineHeight: 1.5,
  color: vars.text.secondary,
  wordBreak: "keep-all",
});

export const actions = style({
  display: "flex",
  gap: "8px",
});

export const retryButton = style({
  flex: 1,
  minHeight: "44px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.text.primary}`,
  backgroundColor: vars.text.primary,
  color: vars.surface.base,
  fontSize: "13px",
  fontWeight: 700,
  cursor: "pointer",
  selectors: {
    "&:focus-visible": focusRing,
    "&:disabled": {
      opacity: 0.5,
      cursor: "not-allowed",
    },
  },
});

export const secondaryButton = style({
  flex: 1,
  minHeight: "44px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  fontSize: "13px",
  fontWeight: 600,
  cursor: "pointer",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
    },
    "&:focus-visible": focusRing,
  },
});
