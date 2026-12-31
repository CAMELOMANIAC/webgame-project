import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

export const content = style({
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  padding: "0 16px",
  overflowY: "auto",
  minHeight: 0,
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
