import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

import { itemSlotSize } from "./ItemSlot.css";

export const container = style({
  width: "100%",
  height: "100%",
  minHeight: 0,
  display: "flex",
  flex: 1,
  flexDirection: "column",
  position: "relative",
  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
});

export const header = style({
  position: "relative",
  zIndex: 2,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "12px 16px 10px",
  borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
});

export const title = style({
  fontSize: "13px",
  fontWeight: 600,
  color: vars.text.primary,
  margin: 0,
});

export const slotUsage = style({
  fontFamily: vars.font.mono,
  fontSize: "12px",
  fontWeight: 500,
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
  lineHeight: 1,
});

export const statusBox = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "8px",
  padding: "24px",
  color: vars.text.secondary,
  fontSize: "12px",
});

export const recoveryWrap = style({
  padding: "16px",
});

export const gridContainer = style({
  position: "relative",
  width: "100%",
  height: "100%",
  display: "grid",
  gridTemplateColumns: `repeat(6, ${itemSlotSize})`,
  justifyContent: "space-between",
  alignContent: "start",
  gap: "6px",
  padding: "12px 16px 94px",
  overflowY: "auto",
});
