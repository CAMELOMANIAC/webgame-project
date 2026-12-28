import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

export const overlayButton = style({
  position: "fixed",
  inset: 0,
  zIndex: 40,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "20px",
  border: "none",
  backgroundColor: "rgba(9, 9, 11, 0.34)",
  cursor: "pointer",
  selectors: {
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "-4px",
    },
  },
});

export const bannerCard = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "6px",
  minWidth: "220px",
  maxWidth: "min(320px, calc(100vw - 40px))",
  padding: "18px 28px",
  borderRadius: vars.radius.panel,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: "rgba(16, 16, 19, 0.94)",
  boxShadow: "0 16px 40px rgba(0, 0, 0, 0.65)",
});

export const codeLabel = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  letterSpacing: "0.14em",
  color: vars.color.positive,
});

export const title = style({
  fontSize: vars.fontSize.heading,
  fontWeight: 700,
  lineHeight: 1.25,
  letterSpacing: "-0.02em",
  color: vars.text.primary,
});

export const hint = style({
  fontSize: vars.fontSize.micro,
  fontWeight: 500,
  color: vars.text.secondary,
});
