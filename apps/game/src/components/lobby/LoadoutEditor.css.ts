import { keyframes, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import {
  itemLabelBadge,
  itemSlotSize,
} from "@/components/itemSlot/ItemSlot.css";
import {
  appShellContainerName,
  cornerBrackets,
  vars,
} from "@/styles/theme.css";

const skeletonPulse = keyframes({
  "0%, 100%": {
    opacity: 0.45,
  },
  "50%": {
    opacity: 0.85,
  },
});

export const equipmentRow = style({
  display: "flex",
  alignItems: "stretch",
  gap: "8px",
  paddingTop: "4px",
  "@container": {
    [`${appShellContainerName} (max-width: 319px)`]: {
      flexDirection: "column",
    },
  },
});

export const equipmentActions = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  gap: "8px",
});

export const equipmentActionButton = style({
  flex: 1,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: "44px",
  padding: "6px 8px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  fontSize: "12px",
  fontWeight: 600,
  lineHeight: 1.25,
  textAlign: "center",
  whiteSpace: "normal",
  wordBreak: "keep-all",
  cursor: "pointer",
  transition: "background-color 0.15s ease, border-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      backgroundColor: vars.surface.high,
      borderColor: vars.text.primary,
    },
    "&:focus-visible": {
      outline: "2px solid rgba(250, 250, 250, 0.72)",
      outlineOffset: "2px",
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "default",
      borderColor: vars.border.subtle,
    },
  },
});

export const equipmentStrip = style({
  padding: "4px 0 0",
  flexWrap: "wrap",
  justifyContent: "flex-start",
  gap: "8px",
  "@container": {
    [`${appShellContainerName} (max-width: 440px)`]: {
      gap: "6px",
    },
  },
});

export const panelDropZone = recipe({
  base: {
    background: vars.surface.mid,
    border: `1px solid ${vars.border.subtle}`,
    borderRadius: "10px",
    padding: "16px",
    transition: "border-color 0.15s ease, background-color 0.15s ease",
  },
  variants: {
    over: {
      true: {
        borderColor: vars.text.primary,
        backgroundColor: vars.surface.high,
      },
      false: {},
    },
    ready: {
      true: {
        borderColor: vars.border.strong,
      },
      false: {},
    },
    flush: {
      true: {
        background: "transparent",
        border: "1px solid transparent",
        borderRadius: vars.radius.control,
        padding: "2px",
      },
      false: {},
    },
  },
  compoundVariants: [
    {
      variants: { flush: true, over: true },
      style: {
        borderColor: vars.text.primary,
        backgroundColor: vars.surface.high,
      },
    },
    {
      variants: { flush: true, ready: true },
      style: {
        borderColor: vars.border.strong,
      },
    },
  ],
  defaultVariants: {
    over: false,
    ready: false,
    flush: false,
  },
});

export const slotGrid = style([equipmentStrip, { display: "flex" }]);

export const stashTitle = style({
  margin: 0,
  fontSize: "inherit",
  fontWeight: "inherit",
});

export const stashGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
  gap: "6px",
  paddingTop: "4px",
});

export const stashItem = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    minWidth: 0,
    padding: 0,
    border: 0,
    borderRadius: vars.radius.control,
    backgroundColor: "transparent",
    color: vars.text.primary,
    // 세로로 밀면 스크롤되게 두고, 길게 누를 때 글자 선택이나 메뉴가 뜨지 않게 한다.
    touchAction: "manipulation",
    userSelect: "none",
    WebkitTouchCallout: "none",
    cursor: "grab",
    selectors: {
      "&:focus-visible": {
        outline: `2px solid ${vars.text.primary}`,
        outlineOffset: "2px",
      },
      "&:disabled": {
        opacity: 0.4,
        cursor: "default",
      },
    },
  },
  variants: {
    dragging: {
      true: {
        opacity: 0.25,
        cursor: "grabbing",
      },
      false: {},
    },
  },
  defaultVariants: {
    dragging: false,
  },
});

export const stashItemTile = recipe({
  base: [
    cornerBrackets({ tone: "default" }),
    {
      position: "relative",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      boxSizing: "border-box",
      width: "100%",
      aspectRatio: "1 / 1",
      borderRadius: vars.radius.control,
      border: `1px solid ${vars.border.grid}`,
      backgroundColor: vars.surface.low,
      transition: "border-color 0.15s ease",
      selectors: {
        "button:hover:not(:disabled) > &": {
          borderColor: vars.text.primary,
        },
      },
    },
  ],
  variants: {
    pinned: {
      true: {
        borderColor: vars.border.positive,
      },
      false: {},
    },
  },
  defaultVariants: {
    pinned: false,
  },
});

// 가방·장착 칸의 재료 라벨과 같은 모양으로 이름을 붙인다.
export const stashItemName = style([
  itemLabelBadge,
  {
    // 이름은 재료 라벨보다 길어서 자르지 않고 두 줄까지 보여준다.
    maxWidth: "calc(100% - 4px)",
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    whiteSpace: "normal",
    // 띄어쓰기에서만 줄을 바꾸면 긴 이름이 두 줄에 다 들어가지 않는다.
    wordBreak: "normal",
    overflowWrap: "anywhere",
    fontFamily: "inherit",
    letterSpacing: "-0.06em",
    textAlign: "left",
  },
]);

export const emptyDropArea = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "10px",
    minHeight: "84px",
    padding: "16px",
    borderRadius: vars.radius.control,
    border: "1px dashed rgba(255, 255, 255, 0.14)",
    backgroundColor: vars.surface.low,
    color: vars.text.muted,
    fontSize: "12px",
    textAlign: "center",
    lineHeight: 1.5,
    transition: "border-color 0.15s ease, background-color 0.15s ease",
  },
  variants: {
    over: {
      true: {
        borderColor: vars.text.primary,
        backgroundColor: vars.surface.high,
        color: vars.text.primary,
      },
      false: {},
    },
  },
  defaultVariants: {
    over: false,
  },
});

export const stashToolbar = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  marginBottom: "10px",
});

export const filterTabGroup = style({
  display: "inline-flex",
  flexWrap: "wrap",
  gap: "4px",
});

export const filterTab = recipe({
  base: {
    padding: "5px 9px",
    borderRadius: vars.radius.badge,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.low,
    color: vars.text.muted,
    fontSize: "11px",
    fontWeight: 600,
    lineHeight: 1.2,
    cursor: "pointer",
    transition:
      "border-color 0.12s ease, color 0.12s ease, background-color 0.12s ease",
    selectors: {
      "&:hover:not(:disabled)": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
      "&:focus-visible": {
        outline: `1px solid ${vars.text.primary}`,
        outlineOffset: "1px",
      },
      "&:disabled": {
        opacity: 0.45,
        cursor: "default",
      },
    },
  },
  variants: {
    active: {
      true: {
        borderColor: vars.text.primary,
        color: vars.text.primary,
        backgroundColor: vars.surface.high,
      },
      false: {},
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const searchInput = style({
  flex: "1 1 130px",
  minWidth: "110px",
  maxWidth: "180px",
  padding: "5px 9px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.control}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  fontSize: "12px",
  lineHeight: 1.3,
  "::placeholder": {
    color: vars.text.muted,
  },
  ":focus": {
    outline: "none",
    borderColor: vars.text.primary,
  },
  ":disabled": {
    opacity: 0.45,
    cursor: "default",
  },
});

export const resetFilterButton = style({
  padding: "6px 12px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  fontSize: "11px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "border-color 0.12s ease, background-color 0.12s ease",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.high,
    },
    "&:focus-visible": {
      outline: `1px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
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

export const stashSkeleton = style({
  aspectRatio: "1 / 1",
  borderRadius: vars.radius.control,
  backgroundColor: vars.border.grid,
  animation: `${skeletonPulse} 1.4s ease-in-out infinite`,
});

export const stickySplitArea = style({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  minWidth: 0,
});

export const stickyDock = style({
  position: "sticky",
  top: "73px",
  zIndex: 9,
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  padding: "10px 12px",
  backgroundColor: vars.surface.mid,
  border: `1px solid ${vars.border.subtle}`,
  borderRadius: vars.radius.panel,
  boxShadow: `0 -6px 0 0 ${vars.surface.base}`,
});

export const dockTabList = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "6px",
});

export const dockTabButton = recipe({
  base: {
    position: "relative",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: "2px",
    minHeight: "40px",
    padding: "6px 8px",
    borderRadius: vars.radius.control,
    fontSize: vars.fontSize.micro,
    fontWeight: 600,
    lineHeight: 1.25,
    textAlign: "center",
    cursor: "pointer",
    transition:
      "background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease",
    selectors: {
      "&:hover:not(:disabled)": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
      "&:focus-visible": {
        outline: `2px solid ${vars.text.primary}`,
        outlineOffset: "1px",
      },
    },
  },
  variants: {
    active: {
      true: [
        cornerBrackets({ tone: "default" }),
        {
          backgroundColor: vars.surface.high,
          border: `1px solid ${vars.text.primary}`,
          color: vars.text.primary,
        },
      ],
      false: [
        cornerBrackets({ tone: "none" }),
        {
          backgroundColor: vars.surface.low,
          border: `1px solid ${vars.border.subtle}`,
          color: vars.text.secondary,
        },
      ],
    },
    dropOver: {
      true: {
        borderColor: vars.text.primary,
        backgroundColor: vars.surface.high,
        color: vars.text.primary,
      },
      false: {},
    },
    dropReady: {
      true: {
        borderColor: vars.border.strong,
      },
      false: {},
    },
  },
  defaultVariants: {
    active: false,
    dropOver: false,
    dropReady: false,
  },
});

export const dockTabTitleRow = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "4px",
  fontVariantNumeric: "tabular-nums",
});

export const dockTabMeta = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 500,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.secondary,
});

export const dockTabWeight = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 500,
  fontVariantNumeric: "tabular-nums",
  color: vars.color.positive,
});

export const dockBackpackScroll = style({
  maxHeight: "140px",
  overflowY: "auto",
  paddingTop: "2px",
});
