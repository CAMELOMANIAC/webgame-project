import { style } from "@vanilla-extract/css";

import { cornerBrackets, vars } from "@/styles/theme.css";

export const container = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "5px",
  width: "72px",
  touchAction: "none",
  cursor: "grabbing",
  pointerEvents: "none",
});

export const tile = style([
  cornerBrackets({ tone: "default" }),
  {
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxSizing: "border-box",
    width: "64px",
    height: "64px",
    border: `1px solid ${vars.text.primary}`,
    borderRadius: vars.radius.control,
    backgroundColor: vars.surface.high,
    boxShadow: "0 12px 24px rgba(0, 0, 0, 0.45)",
  },
]);

export const name = style({
  padding: "2px 7px",
  borderRadius: vars.radius.badge,
  backgroundColor: vars.text.primary,
  color: vars.surface.base,
  fontSize: "12px",
  fontWeight: 700,
  lineHeight: "17px",
  whiteSpace: "nowrap",
});
