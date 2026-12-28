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

export const wrapper = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
  },
  variants: {
    layout: {
      row: {
        width: "100%",
      },
      grid: {
        width: "fit-content",
        flexShrink: 0,
        gap: "6px",
      },
    },
  },
  defaultVariants: {
    layout: "row",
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
    combat: {
      false: {},
      true: {},
    },
  },
  compoundVariants: [
    {
      variants: {
        layout: "row",
        combat: true,
      },
      style: {
        padding: "6px 12px 8px",
      },
    },
  ],
  defaultVariants: {
    layout: "row",
    combat: false,
  },
});

export const synergySummaryBar = recipe({
  base: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "4px",
    pointerEvents: "none",
  },
  variants: {
    layout: {
      row: {
        padding: "0 16px 10px",
      },
      grid: {
        maxWidth: "168px",
        padding: 0,
      },
    },
  },
  defaultVariants: {
    layout: "row",
  },
});

export const synergySummaryChip = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    padding: "2px 5px",
    borderRadius: vars.radius.badge,
    backgroundColor: vars.surface.low,
    border: `1px solid ${vars.border.subtle}`,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    lineHeight: 1.2,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  variants: {
    met: {
      true: {
        borderColor: vars.border.strong,
      },
      false: {
        opacity: 0.72,
      },
    },
  },
  defaultVariants: {
    met: false,
  },
});

export const synergySummaryLabel = style({
  color: vars.text.secondary,
  fontWeight: 600,
});

export const synergySummaryDetail = recipe({
  base: {
    fontWeight: 700,
  },
  variants: {
    met: {
      true: {
        color: vars.color.positive,
      },
      false: {
        color: vars.text.muted,
      },
    },
  },
  defaultVariants: {
    met: false,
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
