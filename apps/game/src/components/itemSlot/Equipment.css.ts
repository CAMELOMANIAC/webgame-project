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
    flexWrap: "nowrap",
    alignItems: "center",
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

export const synergyTriggerButton = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  minHeight: vars.minTargetSize,
  height: "24px",
  maxWidth: "100%",
  padding: "0 8px",
  borderRadius: vars.radius.badge,
  backgroundColor: vars.surface.mid,
  border: `1px solid ${vars.border.strong}`,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  color: vars.text.primary,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover, &:focus-visible": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.high,
      outline: "none",
    },
  },
});

export const synergyTriggerDot = recipe({
  base: {
    width: "6px",
    height: "6px",
    borderRadius: "1px",
    flexShrink: 0,
  },
  variants: {
    active: {
      true: {
        backgroundColor: vars.color.positive,
      },
      false: {
        backgroundColor: vars.text.muted,
      },
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const synergyTriggerCount = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontVariantNumeric: "tabular-nums",
  },
  variants: {
    active: {
      true: {
        color: vars.color.positive,
      },
      false: {
        color: vars.text.muted,
      },
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const synergyDialog = style({
  margin: "auto auto 0",
  padding: 0,
  width: "min(430px, 100vw)",
  maxWidth: "100vw",
  maxHeight: "min(70dvh, calc(100dvh - 24px))",
  border: 0,
  borderTop: `1px solid ${vars.border.strong}`,
  borderRadius: `${vars.radius.panel} ${vars.radius.panel} 0 0`,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  boxShadow: "0 -12px 36px rgba(0, 0, 0, 0.65)",
  overflow: "hidden",
  selectors: {
    "&[open]": {
      display: "flex",
      flexDirection: "column",
    },
    "&:modal": {
      overscrollBehavior: "contain",
    },
    "&::backdrop": {
      backgroundColor: "rgba(9, 9, 11, 0.78)",
      overflow: "hidden",
      overscrollBehavior: "contain",
    },
  },
});

export const synergySheetHandleWrap = style({
  display: "flex",
  justifyContent: "center",
  padding: "10px 0 4px",
  flexShrink: 0,
});

export const synergySheetHandle = style({
  width: "36px",
  height: "4px",
  borderRadius: "1px",
  backgroundColor: vars.border.grid,
});

export const synergySheetHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  padding: "6px 16px 12px",
  borderBottom: `1px solid ${vars.border.subtle}`,
  flexShrink: 0,
});

export const synergySheetTitleGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minWidth: 0,
});

export const synergySheetTitle = style({
  margin: 0,
  fontSize: vars.fontSize.title,
  fontWeight: 700,
  letterSpacing: "-0.02em",
  color: vars.text.primary,
});

export const synergySheetSummaryBadge = style({
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
});

export const synergySheetCloseBtn = style({
  flexShrink: 0,
  width: "44px",
  height: "44px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  cursor: "pointer",
  fontSize: "20px",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover, &:focus-visible": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.low,
      outline: "none",
    },
  },
});

export const synergySheetList = style({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  padding: "14px 16px 20px",
  margin: 0,
  listStyle: "none",
  overflowY: "auto",
});

export const synergySheetItem = recipe({
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "10px",
    padding: "10px 12px",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.low,
  },
  variants: {
    met: {
      true: {
        borderColor: vars.border.strong,
        backgroundColor: vars.surface.high,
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

export const synergySheetItemLeft = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minWidth: 0,
});

export const synergySheetItemLabel = style({
  fontSize: vars.fontSize.body,
  fontWeight: 600,
  color: vars.text.primary,
});

export const synergySheetItemDetail = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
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
