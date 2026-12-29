import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import {
  appShellContainerName,
  cornerBrackets,
  fieldWidget,
  vars,
} from "@/styles/theme.css";

export const container = recipe({
  base: [
    fieldWidget({ tone: "default" }),
    {
      flexDirection: "column",
      justifyContent: "flex-start",
      alignItems: "stretch",
      height: "auto",
      boxSizing: "border-box",
      padding: "12px 14px",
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

export const headerMeta = style({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  flexShrink: 0,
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

export const backpackButton = recipe({
  base: {
    height: "32px",
    padding: "0 12px",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.strong}`,
    backgroundColor: vars.surface.high,
    color: vars.text.primary,
    fontSize: "12px",
    fontWeight: 600,
    lineHeight: 1,
    whiteSpace: "nowrap",
    cursor: "pointer",
    transition: "border-color 0.15s ease",
    selectors: {
      "&:hover, &:focus-visible": {
        borderColor: vars.text.primary,
      },
    },
  },
  variants: {
    open: {
      true: { borderColor: vars.text.primary },
      false: {},
    },
  },
  defaultVariants: {
    open: false,
  },
});

export const grid = style({
  display: "grid",
  gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
  gap: "8px",
  // 두 줄까지 그대로 보이고, 더 많으면 세 번째 줄이 걸쳐 보이며 스크롤된다.
  maxHeight: "200px",
  overflowY: "auto",
  // 스크롤 영역이 칸의 코너 브래킷을 자르지 않게 1px 여유를 둔다.
  margin: "-1px",
  padding: "1px",
  "@container": {
    [`${appShellContainerName} (max-width: 359px)`]: {
      gap: "6px",
    },
  },
});

export const cell = recipe({
  base: {
    position: "relative",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    boxSizing: "border-box",
    minWidth: 0,
    width: "100%",
    aspectRatio: "1 / 1",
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

export const cellName = recipe({
  base: {
    position: "absolute",
    top: 0,
    right: 0,
    left: 0,
    // 코너 브래킷(zIndex 2)을 가리지 않게 한 단계 아래에 둔다.
    zIndex: 1,
    maxHeight: "33px",
    padding: "2px 1px 1px",
    boxSizing: "border-box",
    overflow: "hidden",
    borderRadius: `${vars.radius.badge} ${vars.radius.badge} 0 0`,
    backgroundColor: "rgba(9, 9, 11, 0.78)",
    fontSize: "12px",
    fontWeight: 500,
    lineHeight: "15px",
    letterSpacing: "-0.03em",
    textAlign: "center",
    wordBreak: "keep-all",
    "@container": {
      [`${appShellContainerName} (max-width: 359px)`]: {
        letterSpacing: "-0.05em",
      },
    },
  },
  variants: {
    dimmed: {
      true: { color: vars.text.secondary },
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
    right: "4px",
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
  marginRight: "4px",
  color: vars.color.positive,
});

export const actionRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
});

export const actionButton = recipe({
  base: {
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

export const leftCount = style({
  fontSize: "12px",
  lineHeight: "18px",
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});

export const backpackDropArea = style({
  display: "flex",
  flex: 1,
  minHeight: 0,
  width: "100%",
});
