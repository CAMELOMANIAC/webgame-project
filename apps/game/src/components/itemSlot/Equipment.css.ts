import { keyframes, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { itemSlotSize } from "@/components/itemSlot/ItemSlot.css";
import { vars } from "@/styles/theme.css";

const skeletonPulse = keyframes({
  "0%, 100%": {
    opacity: 0.45,
  },
  "50%": {
    opacity: 0.85,
  },
});

export const container = recipe({
  base: {
    gap: "6px",
  },
  variants: {
    layout: {
      row: {
        width: "100%",
        display: "flex",
        flexWrap: "nowrap",
        flexDirection: "row",
        justifyContent: "space-between",
        padding: "10px 16px 16px",
      },
      grid: {
        width: "fit-content",
        display: "grid",
        gridTemplateColumns: "repeat(3, 52px)",
        padding: 0,
        flexShrink: 0,
      },
    },
  },
  defaultVariants: {
    layout: "row",
  },
});

export const skeletonSlot = style({
  width: itemSlotSize,
  aspectRatio: "1 / 1",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
  animation: `${skeletonPulse} 1.4s ease-in-out infinite`,
});
