import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

export const panel = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  width: "100%",
  boxSizing: "border-box",
  padding: "12px 14px",
  backgroundColor: vars.surface.low,
  border: `1px solid ${vars.border.negative}`,
  borderRadius: vars.radius.control,
  "@media": {
    "(max-width: 320px)": {
      flexWrap: "wrap",
    },
  },
});

export const content = style({
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  minWidth: 0,
  flex: "1 1 0",
});

export const title = style({
  margin: 0,
  fontSize: "13px",
  fontWeight: 600,
  lineHeight: 1.4,
  color: vars.color.negative,
  wordBreak: "keep-all",
});

export const description = style({
  margin: 0,
  fontSize: "12px",
  fontWeight: 400,
  lineHeight: 1.5,
  color: vars.text.secondary,
  wordBreak: "keep-all",
});

export const retryButton = style({
  flexShrink: 0,
  padding: "7px 12px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  fontFamily: vars.font.mono,
  fontSize: "12px",
  fontWeight: 600,
  lineHeight: 1.3,
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      backgroundColor: vars.surface.high,
      borderColor: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
    "&:disabled": {
      opacity: 0.5,
      cursor: "not-allowed",
    },
  },
});
