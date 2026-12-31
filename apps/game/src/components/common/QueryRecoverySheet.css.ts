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

export const description = style({
  margin: 0,
  fontSize: "13px",
  lineHeight: 1.5,
  color: vars.text.secondary,
  wordBreak: "keep-all",
});
