import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { appShellContainerName, fieldWidget, vars } from "@/styles/theme.css";

export const container = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    boxSizing: "border-box",
    color: vars.text.primary,
  },
  variants: {
    variant: {
      card: [
        fieldWidget({ tone: "default" }),
        {
          height: "auto",
          maxHeight: "100%",
          minHeight: 0,
          justifyContent: "flex-start",
          alignItems: "stretch",
          padding: "14px",
          flex: 0,
          gap: "10px",
          overflowY: "auto",
        },
      ],
      docked: {
        flexShrink: 0,
        padding: "8px 12px",
        gap: "6px",
        backgroundColor: vars.surface.low,
        borderTop: `1px solid ${vars.border.subtle}`,
        borderBottom: `1px solid ${vars.border.strong}`,
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  flexWrap: "nowrap",
  minWidth: 0,
});

export const titleGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  minWidth: 0,
});

export const headerToggleBtn = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  minHeight: vars.minTargetSize,
  minWidth: 0,
  padding: "2px 4px 2px 0",
  border: 0,
  borderRadius: vars.radius.badge,
  background: "transparent",
  color: vars.text.primary,
  cursor: "pointer",
  selectors: {
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
  },
});

export const titleMarker = style({
  width: "6px",
  height: "6px",
  flexShrink: 0,
  backgroundColor: vars.text.primary,
});

export const title = style({
  margin: 0,
  fontSize: vars.fontSize.subhead,
  fontWeight: 700,
  color: vars.text.primary,
  letterSpacing: "-0.02em",
  whiteSpace: "nowrap",
});

export const toggleMeta = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});

export const headerMeta = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  marginLeft: "auto",
  flexShrink: 0,
});

export const weightSummary = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  lineHeight: 1.2,
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});

export const weightValue = recipe({
  base: {
    fontWeight: 600,
  },
  variants: {
    tone: {
      default: {
        color: vars.text.primary,
      },
      negative: {
        color: vars.color.negative,
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export const backpackShortcutBtn = style({
  height: vars.minTargetSize,
  padding: "0 8px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  whiteSpace: "nowrap",
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover, &:focus-visible": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.mid,
    },
  },
});

export const slotStrip = recipe({
  base: {
    display: "flex",
    alignItems: "flex-start",
    flexWrap: "nowrap",
    overflowX: "auto",
    overflowY: "hidden",
    padding: "2px 0",
    scrollbarWidth: "thin",
  },
  variants: {
    variant: {
      card: {
        gap: "8px",
      },
      docked: {
        gap: "6px",
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});

export const slotButton = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
    padding: 0,
    border: 0,
    background: "transparent",
    flexShrink: 0,
    cursor: "pointer",
    userSelect: "none",
    selectors: {
      "&:focus-visible": {
        outline: `1px solid ${vars.text.primary}`,
        outlineOffset: "2px",
        borderRadius: vars.radius.control,
      },
    },
  },
  variants: {
    variant: {
      card: {
        width: "60px",
      },
      docked: {
        width: "48px",
        gap: 0,
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});

export const slotBox = recipe({
  base: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: vars.radius.control,
    overflow: "hidden",
    transition: "border-color 0.15s ease, background-color 0.15s ease",
  },
  variants: {
    variant: {
      card: {
        width: "60px",
        height: "60px",
      },
      docked: {
        width: "48px",
        height: "48px",
      },
    },
    blocked: {
      false: {
        border: `1px solid ${vars.border.strong}`,
        backgroundColor: vars.surface.high,
        boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.04)",
        selectors: {
          "button:hover &": {
            borderColor: vars.text.primary,
          },
        },
      },
      true: {
        border: `1px solid ${vars.border.negative}`,
        backgroundColor: vars.color.negativeBg,
        selectors: {
          "button:hover &": {
            borderColor: vars.color.negative,
          },
        },
      },
    },
    pinned: {
      true: {},
      false: {},
    },
  },
  compoundVariants: [
    {
      variants: { blocked: false, pinned: true },
      style: {
        border: `1px solid ${vars.border.positive}`,
        backgroundColor: vars.surface.high,
        selectors: {
          "button:hover &": {
            borderColor: vars.text.primary,
          },
        },
      },
    },
  ],
  defaultVariants: {
    variant: "card",
    blocked: false,
    pinned: false,
  },
});

export const slotIconWrap = recipe({
  base: {
    position: "relative",
    zIndex: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  variants: {
    variant: {
      card: {
        width: "34px",
        height: "34px",
      },
      docked: {
        width: "28px",
        height: "28px",
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});

export const lootSlotQty = style({
  position: "absolute",
  top: "3px",
  right: "4px",
  zIndex: 2,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
  textShadow: "0 1px 2px rgba(0, 0, 0, 0.9)",
  pointerEvents: "none",
});

export const lootSlotBottomBadge = recipe({
  base: {
    position: "absolute",
    bottom: "3px",
    right: "4px",
    zIndex: 2,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: 600,
    lineHeight: 1,
    fontVariantNumeric: "tabular-nums",
    textShadow: "0 1px 2px rgba(0, 0, 0, 0.95)",
    pointerEvents: "none",
  },
  variants: {
    overweight: {
      false: {
        color: vars.text.secondary,
      },
      true: {
        color: vars.color.negative,
      },
    },
  },
  defaultVariants: {
    overweight: false,
  },
});

export const lootSlotPinnedBadge = style({
  position: "absolute",
  bottom: "3px",
  left: "4px",
  zIndex: 2,
  display: "inline-flex",
  alignItems: "center",
  gap: "3px",
  padding: "1px 4px",
  borderRadius: "2px",
  border: `1px solid ${vars.border.positive}`,
  backgroundColor: "rgba(9, 9, 11, 0.9)",
  color: vars.color.positive,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  pointerEvents: "none",
});

export const slotCraftTag = style({
  maxWidth: "100%",
  padding: "1px 4px",
  borderRadius: "2px",
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 500,
  lineHeight: 1.1,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const slotName = recipe({
  base: {
    width: "100%",
    fontSize: vars.fontSize.micro,
    fontWeight: 500,
    lineHeight: 1.2,
    textAlign: "center",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  variants: {
    overweight: {
      false: {
        color: vars.text.secondary,
      },
      true: {
        color: vars.color.negative,
      },
    },
  },
  defaultVariants: {
    overweight: false,
  },
});

export const actionRow = recipe({
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: "12px",
    borderTop: `1px solid ${vars.border.subtle}`,
  },
  variants: {
    variant: {
      card: {
        paddingTop: "8px",
      },
      docked: {
        paddingTop: "6px",
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});

export const claimAllBtn = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    border: 0,
    borderRadius: vars.radius.control,
    backgroundColor: vars.color.ctaBg,
    color: vars.color.ctaFg,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "background-color 0.15s ease",
    selectors: {
      "&:hover:not(:disabled)": {
        backgroundColor: vars.color.ctaHover,
      },
      "&:disabled": {
        opacity: 0.4,
        cursor: "default",
      },
    },
  },
  variants: {
    size: {
      card: {
        height: "36px",
        padding: "0 14px",
      },
      docked: {
        height: "30px",
        padding: "0 12px",
      },
      compact: {
        height: "26px",
        padding: "0 10px",
        fontSize: vars.fontSize.micro,
      },
    },
  },
  defaultVariants: {
    size: "card",
  },
});

export const abandonGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
});

// 포기를 연달아 눌러도 확인되지 않게, 취소가 포기 버튼과 같은 자리·폭을 차지한다.
const abandonSwapWidth = { card: "88px", docked: "80px" };

export const abandonTriggerBtn = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.strong}`,
    backgroundColor: vars.surface.mid,
    color: vars.text.secondary,
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "border-color 0.15s ease, color 0.15s ease",
    selectors: {
      "&:hover:not(:disabled)": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
      "&:disabled": {
        opacity: 0.4,
        cursor: "default",
      },
    },
  },
  variants: {
    variant: {
      card: {
        minWidth: abandonSwapWidth.card,
        height: "36px",
        padding: "0 12px",
      },
      docked: {
        minWidth: abandonSwapWidth.docked,
        height: "30px",
        padding: "0 10px",
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});

// 세 버튼이 한 줄에 들어가지 않는 폭에서는 확인 버튼의 개수를 숨긴다.
const narrowPanel = `${appShellContainerName} (max-width: 389px)`;

export const abandonConfirmBtn = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.negative}`,
    backgroundColor: vars.color.negativeBg,
    color: vars.color.negative,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "border-color 0.15s ease, opacity 0.15s ease",
    "@container": {
      // variants의 padding보다 우선하도록 선택자를 한 번 더 겹친다.
      [narrowPanel]: {
        selectors: {
          "&&": { padding: "0 6px" },
        },
      },
    },
    selectors: {
      "&:hover:not(:disabled)": {
        borderColor: vars.color.negative,
      },
      "&:disabled": {
        opacity: 0.4,
        cursor: "default",
      },
    },
  },
  variants: {
    variant: {
      card: {
        height: "36px",
        padding: "0 12px",
      },
      docked: {
        height: "30px",
        padding: "0 10px",
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});

export const abandonConfirmCount = style({
  "@container": {
    [narrowPanel]: { display: "none" },
  },
});

export const abandonCancelBtn = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.mid,
    color: vars.text.secondary,
    fontSize: vars.fontSize.ui,
    fontWeight: 600,
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "border-color 0.15s ease, color 0.15s ease",
    selectors: {
      "&:hover": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
    },
  },
  variants: {
    variant: {
      card: {
        minWidth: abandonSwapWidth.card,
        height: "36px",
        padding: "0 10px",
      },
      docked: {
        minWidth: abandonSwapWidth.docked,
        height: "30px",
        padding: "0 8px",
      },
    },
  },
  defaultVariants: {
    variant: "card",
  },
});
