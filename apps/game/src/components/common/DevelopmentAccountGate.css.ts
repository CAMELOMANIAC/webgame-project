import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

export const unauthenticatedMain = style({
  display: "flex",
  flexDirection: "column",
  flex: 1,
  width: "100%",
  minHeight: 0,
  overflowY: "auto",
  selectors: {
    "&:focus": {
      outline: "none",
    },
  },
});

export const accountPanel = style({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  width: "min(100%, 480px)",
  padding: "40px 20px",
  margin: "auto",
  color: vars.text.primary,
});

export const panelTitle = style({
  margin: "4px 0 6px",
  fontSize: "22px",
  fontWeight: 700,
  letterSpacing: "-0.02em",
});

export const panelText = style({
  fontSize: "13px",
  color: vars.text.secondary,
  lineHeight: 1.5,
});

export const headerBlock = style({
  paddingBottom: "12px",
  borderBottom: `1px solid ${vars.border.subtle}`,
});

export const userList = style({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
});

export const userButton = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  width: "100%",
  padding: "14px 16px",
  border: "1px solid rgba(255, 255, 255, 0.1)",
  borderRadius: vars.radius.control,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  fontSize: "13px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "background-color 0.15s ease, border-color 0.15s ease",
  selectors: {
    "&:hover": {
      backgroundColor: vars.surface.high,
      borderColor: vars.text.primary,
    },
  },
});

export const retryWrap = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "16px 0",
});

export const retryButton = style({
  minHeight: vars.minTargetSize,
  padding: "8px 14px",
  border: "none",
  borderRadius: vars.radius.control,
  backgroundColor: "transparent",
  color: vars.text.primary,
  fontSize: "13px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "color 0.15s ease, opacity 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      textDecoration: "underline",
      textUnderlineOffset: "3px",
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
    "&:disabled": {
      color: vars.text.disabled,
      cursor: "not-allowed",
    },
  },
});
