import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { itemSlotSize } from "@/components/itemSlot/ItemSlot.css";
import { cornerBrackets, fieldWidget, vars } from "@/styles/theme.css";

export const container = recipe({
  base: [
    fieldWidget({ tone: "default" }),
    {
      flexDirection: "column",
      justifyContent: "flex-start",
      alignItems: "stretch",
      height: "auto",
      boxSizing: "border-box",
      padding: "12px 10px",
      gap: "10px",
      color: vars.text.primary,
      transition: "border-color 0.15s ease, background-color 0.15s ease",
    },
  ],
  variants: {
    over: {
      true: {
        borderColor: vars.text.primary,
        backgroundColor: vars.surface.high,
      },
      false: {},
    },
  },
  defaultVariants: {
    over: false,
  },
});

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  minWidth: 0,
});

export const title = style({
  margin: 0,
  fontSize: vars.fontSize.subhead,
  fontWeight: 700,
  color: vars.text.primary,
  letterSpacing: "-0.02em",
  whiteSpace: "nowrap",
});

export const weightSummary = style({
  fontSize: "12px",
  lineHeight: "18px",
  color: vars.text.secondary,
  whiteSpace: "nowrap",
});

export const weightValue = style({
  fontFamily: vars.font.mono,
  fontWeight: 700,
  color: vars.text.primary,
  fontVariantNumeric: "tabular-nums",
});

export const grid = style({
  display: "grid",
  // 가방·장착 칸과 같은 크기로 두고, 화면 폭에 맞춰 칸 수만 바뀐다.
  gridTemplateColumns: `repeat(auto-fill, ${itemSlotSize})`,
  justifyContent: "space-between",
  gap: "6px 4px",
  // 두 줄까지 그대로 보이고, 더 많으면 세 번째 줄이 걸쳐 보이며 스크롤된다.
  maxHeight: "138px",
  overflowY: "auto",
  overscrollBehavior: "contain",
  // 스크롤 영역이 칸의 코너 브래킷을 자르지 않게 1px 여유를 둔다.
  margin: "-1px",
  padding: "1px",
});

export const cell = recipe({
  base: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxSizing: "border-box",
    width: itemSlotSize,
    height: itemSlotSize,
    padding: 0,
    borderRadius: vars.radius.control,
    backgroundColor: vars.surface.low,
    color: vars.text.primary,
    // 밀면 스크롤되게 두고, 길게 누를 때 글자 선택이나 메뉴가 뜨지 않게 한다.
    touchAction: "manipulation",
    userSelect: "none",
    WebkitTouchCallout: "none",
    cursor: "pointer",
    transition: "border-color 0.15s ease",
    selectors: {
      "&:focus-visible": {
        outline: `2px solid ${vars.text.primary}`,
        outlineOffset: "-3px",
      },
    },
  },
  variants: {
    state: {
      selected: { border: `1.5px solid ${vars.text.primary}` },
      unselected: { border: `1.5px solid ${vars.border.strong}` },
      drag: [
        cornerBrackets({ tone: "default" }),
        {
          border: `1px solid ${vars.border.grid}`,
          cursor: "grab",
        },
      ],
    },
    dragging: {
      true: { opacity: 0.25, cursor: "grabbing" },
      false: {},
    },
  },
  defaultVariants: {
    state: "unselected",
    dragging: false,
  },
});

export const cellImage = recipe({
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    height: "100%",
    minHeight: 0,
  },
  variants: {
    dimmed: {
      true: { opacity: 0.35 },
      false: {},
    },
  },
  defaultVariants: {
    dimmed: false,
  },
});

export const cellWeight = recipe({
  base: {
    position: "absolute",
    right: "3px",
    bottom: "3px",
    zIndex: 2,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: 600,
    lineHeight: 1,
    fontVariantNumeric: "tabular-nums",
    textShadow: "0 1px 2px rgba(0, 0, 0, 0.95), 0 0 3px rgba(0, 0, 0, 0.95)",
    pointerEvents: "none",
  },
  variants: {
    tone: {
      default: { color: vars.text.primary },
      dimmed: { color: vars.text.secondary },
      negative: { color: vars.color.negative },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export const cellQuantity = style({
  position: "absolute",
  top: "3px",
  right: "3px",
  zIndex: 2,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  lineHeight: 1,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
  textShadow: "0 1px 2px rgba(0, 0, 0, 0.95), 0 0 3px rgba(0, 0, 0, 0.95)",
  pointerEvents: "none",
});

export const actionButton = recipe({
  base: {
    alignSelf: "flex-start",
    height: "40px",
    padding: "0 16px",
    borderRadius: vars.radius.control,
    fontSize: "13px",
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "background-color 0.15s ease, border-color 0.15s ease",
    selectors: {
      "&:disabled": {
        opacity: 0.4,
        cursor: "default",
      },
    },
  },
  variants: {
    tone: {
      primary: {
        border: `1px solid ${vars.color.ctaBg}`,
        backgroundColor: vars.color.ctaBg,
        color: vars.color.ctaFg,
        selectors: {
          "&:hover:not(:disabled)": {
            backgroundColor: vars.color.ctaHover,
          },
        },
      },
      secondary: {
        border: `1px solid ${vars.border.strong}`,
        backgroundColor: vars.surface.high,
        color: vars.text.primary,
        selectors: {
          "&:hover:not(:disabled)": {
            borderColor: vars.text.primary,
          },
        },
      },
    },
  },
  defaultVariants: {
    tone: "primary",
  },
});

export const backpackDropArea = style({
  display: "flex",
  flex: 1,
  minHeight: 0,
  width: "100%",
});
