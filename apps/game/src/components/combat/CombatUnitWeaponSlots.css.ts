import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

export const slotRow = style({
  display: "flex",
  justifyContent: "space-between",
});

export const weaponButton = style({
  selectors: {
    "&&": {
      padding: 0,
      cursor: "pointer",
      touchAction: "manipulation",
    },
    "&&:disabled": {
      cursor: "default",
    },
    "&&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
  },
});

export const cooldown = style({
  position: "absolute",
  inset: 0,
  zIndex: 2,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: "5px",
  backgroundColor: "rgba(9, 9, 11, 0.78)",
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: vars.fontSize.title,
  fontWeight: 700,
});
