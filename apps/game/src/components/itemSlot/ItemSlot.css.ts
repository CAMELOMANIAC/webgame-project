import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { cornerBrackets, vars } from "@/styles/theme.css";

export const itemSlotSize = "52px";

const occupiedSlotSurface = {
  backgroundColor: "#141418",
  boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.04)",
} as const;

export const slot = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
    width: itemSlotSize,
    aspectRatio: "1 / 1",
    borderRadius: vars.radius.control,
    color: vars.text.primary,
    userSelect: "none",
    touchAction: "none",
    overflow: "visible",
    transition: "border-color 0.15s ease, background-color 0.15s ease",
    cursor: "grab",
    selectors: {
      "&:active": {
        cursor: "grabbing",
      },
    },
  },
  variants: {
    state: {
      empty: [
        cornerBrackets({ tone: "none" }),
        {
          border: `1px solid ${vars.border.subtle}`,
          backgroundColor: "rgba(12, 12, 15, 0.78)",
          selectors: {
            "&:hover": {
              borderColor: "rgba(255, 255, 255, 0.12)",
            },
          },
        },
      ],
      casting: [
        cornerBrackets({ tone: "default" }),
        {
          border: `1px solid ${vars.text.primary}`,
          ...occupiedSlotSurface,
          selectors: {
            "&:hover": {
              borderColor: vars.text.primary,
            },
          },
        },
      ],
      attacking: [
        cornerBrackets({ tone: "default" }),
        {
          border: "1px solid #fafafa",
          ...occupiedSlotSurface,
        },
      ],
      occupied: [
        cornerBrackets({ tone: "default" }),
        {
          border: `1px solid ${vars.border.strong}`,
          ...occupiedSlotSurface,
          selectors: {
            "&:hover": {
              borderColor: vars.text.primary,
            },
          },
        },
      ],
      pinned: [
        cornerBrackets({ tone: "default" }),
        {
          border: `1px solid ${vars.border.positive}`,
          ...occupiedSlotSurface,
          selectors: {
            "&:hover": {
              borderColor: vars.text.primary,
            },
          },
        },
      ],
    },
  },
  defaultVariants: {
    state: "occupied",
  },
});

export const quantityBadge = recipe({
  base: {
    position: "absolute",
    right: "3px",
    zIndex: 2,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    lineHeight: 1,
    color: vars.color.positive,
    fontVariantNumeric: "tabular-nums",
    textShadow: "0 1px 2px rgba(0, 0, 0, 0.9)",
    pointerEvents: "none",
  },
  variants: {
    placement: {
      top: { top: "2px" },
      bottom: { bottom: "3px" },
    },
  },
  defaultVariants: {
    placement: "top",
  },
});

export const craftTagBadge = style({
  position: "absolute",
  top: "2px",
  left: "2px",
  zIndex: 2,
  maxWidth: "calc(100% - 16px)",
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 500,
  lineHeight: 1.1,
  letterSpacing: "-0.04em",
  padding: "0 2px",
  borderRadius: "2px",
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: "rgba(9, 9, 11, 0.88)",
  color: vars.text.secondary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  pointerEvents: "none",
});

export const pinnedIngredientDot = recipe({
  base: {
    position: "absolute",
    right: "3px",
    zIndex: 2,
    width: "6px",
    height: "6px",
    borderRadius: "2px",
    backgroundColor: vars.color.positive,
    border: `1px solid ${vars.surface.base}`,
    pointerEvents: "none",
  },
  variants: {
    besideQuantity: {
      true: {},
      false: {},
    },
    placement: {
      top: {},
      bottom: {},
    },
  },
  compoundVariants: [
    {
      variants: { placement: "top", besideQuantity: false },
      style: { top: "3px" },
    },
    {
      variants: { placement: "top", besideQuantity: true },
      style: { top: "14px" },
    },
    {
      variants: { placement: "bottom", besideQuantity: false },
      style: { bottom: "3px" },
    },
    {
      variants: { placement: "bottom", besideQuantity: true },
      style: { bottom: "16px" },
    },
  ],
  defaultVariants: {
    besideQuantity: false,
    placement: "top",
  },
});

export const dragging = style({ opacity: 0.25, cursor: "grabbing" });

export const dimmed = style({ cursor: "not-allowed" });

export const staticSlot = style({
  cursor: "default",
  touchAction: "pan-y",
  selectors: { "&:active": { cursor: "default" } },
});

export const itemImage = style({
  position: "relative",
  zIndex: 1,
  display: "block",
  width: "100%",
  height: "100%",
  padding: "2px",
  boxSizing: "border-box",
  objectFit: "contain",
  pointerEvents: "none",
  userSelect: "none",
  filter:
    "saturate(0.55) contrast(1.04) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.85))",
});

export const fallbackIcon = style({
  position: "relative",
  zIndex: 1,
});

export const tierPattern = recipe({
  base: {
    position: "absolute",
    inset: 0,
    borderRadius: "inherit",
    pointerEvents: "none",
    zIndex: 0,
  },
  variants: {
    tier: {
      MATERIAL: {
        backgroundImage: "none",
      },
      CONSUMABLE: {
        backgroundImage:
          "radial-gradient(rgba(255, 255, 255, 0.07) 1px, transparent 1px)",
        backgroundSize: "6px 6px",
      },
      T1: {
        backgroundImage:
          "repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.045) 0px, rgba(255, 255, 255, 0.045) 1px, transparent 1px, transparent 6px)",
      },
      T2: {
        backgroundImage:
          "repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.04) 0px, rgba(255, 255, 255, 0.04) 1px, transparent 1px, transparent 6px), repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.04) 0px, rgba(255, 255, 255, 0.04) 1px, transparent 1px, transparent 6px)",
      },
      UNIQUE: {
        backgroundImage:
          "repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.05) 0px, rgba(255, 255, 255, 0.05) 1px, transparent 1px, transparent 6px), repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.05) 0px, rgba(255, 255, 255, 0.05) 1px, transparent 1px, transparent 6px)",
      },
    },
  },
  defaultVariants: {
    tier: "T1",
  },
});
