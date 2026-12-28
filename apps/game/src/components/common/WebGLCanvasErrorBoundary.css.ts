import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

export const silentBackdrop = style({
  position: "absolute",
  inset: 0,
  backgroundColor: vars.surface.base,
  pointerEvents: "none",
});
