import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const retreatHost = style({
  paddingBottom: "8px",
});

export const body = style({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  padding: "16px 16px max(20px, env(safe-area-inset-bottom))",
  overflowY: "auto",
});

export const chipList = style({
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
});

export const statusChip = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "5px 10px",
    borderRadius: vars.radius.badge,
    fontFamily: vars.font.mono,
    fontVariantNumeric: "tabular-nums",
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.low,
  },
  variants: {
    status: {
      OVERHEAT: {
        borderColor: vars.border.warning,
        backgroundColor: vars.color.warningBg,
        color: vars.color.warning,
      },
      CORROSION: {
        borderColor: "rgba(52, 211, 153, 0.52)",
        backgroundColor: "rgba(16, 185, 129, 0.16)",
        color: "#6ee7b7",
      },
      JAM: {
        borderColor: vars.border.negative,
        backgroundColor: vars.color.negativeBg,
        color: vars.color.negative,
      },
    },
  },
});
