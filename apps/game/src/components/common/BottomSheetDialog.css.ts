import { keyframes, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

const sheetSlideUp = keyframes({
  "0%": {
    opacity: 0,
    transform: "translateY(16px)",
  },
  "100%": {
    opacity: 1,
    transform: "translateY(0)",
  },
});

const focusRing = {
  outline: `2px solid ${vars.text.primary}`,
  outlineOffset: "2px",
} as const;

export const dialog = recipe({
  base: {
    margin: "auto auto 0",
    padding: 0,
    width: "min(430px, 100vw)",
    maxWidth: "100vw",
    color: vars.text.primary,
    overflow: "hidden",
    // 누름을 막아 둔 영역(떠 있는 진행 버튼 등) 안에 놓여도 눌리게 한다.
    pointerEvents: "auto",
    selectors: {
      "&[open]": {
        display: "flex",
        flexDirection: "column",
        animation: `${sheetSlideUp} 0.16s ease-out`,
      },
      "&:modal": {
        overscrollBehavior: "contain",
      },
      "&::backdrop": {
        overflow: "hidden",
        overscrollBehavior: "contain",
      },
    },
    "@media": {
      "(prefers-reduced-motion: reduce)": {
        selectors: {
          "&[open]": {
            animation: "none",
          },
        },
      },
    },
  },
  variants: {
    maxHeight: {
      full: {
        maxHeight: "calc(100dvh - 24px)",
      },
      tall: {
        maxHeight: "min(82dvh, calc(100dvh - 24px))",
      },
      large: {
        maxHeight: "min(78dvh, calc(100dvh - 24px))",
      },
      medium: {
        maxHeight: "min(70dvh, calc(100dvh - 24px))",
      },
    },
    backdrop: {
      default: {
        selectors: {
          "&::backdrop": {
            backgroundColor: "rgba(9, 9, 11, 0.78)",
          },
        },
      },
      subtle: {
        selectors: {
          "&::backdrop": {
            // 뒤에 있는 유닛의 선택 브래킷이 보이도록 다른 시트보다 옅게 덮는다.
            backgroundColor: "rgba(9, 9, 11, 0.4)",
          },
        },
      },
    },
    surface: {
      panel: {
        border: 0,
        borderTop: `1px solid ${vars.border.strong}`,
        borderRadius: `${vars.radius.panel} ${vars.radius.panel} 0 0`,
        backgroundColor: vars.surface.mid,
        boxShadow: "0 -12px 36px rgba(0, 0, 0, 0.65)",
      },
      transparent: {
        border: 0,
        backgroundColor: "transparent",
        boxShadow: "none",
      },
    },
    disableSelection: {
      true: {
        userSelect: "none",
      },
      false: {},
    },
  },
  defaultVariants: {
    maxHeight: "full",
    backdrop: "default",
    surface: "panel",
    disableSelection: false,
  },
});

export const panel = style({
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  borderTop: `1px solid ${vars.border.strong}`,
  borderRadius: `${vars.radius.panel} ${vars.radius.panel} 0 0`,
  backgroundColor: vars.surface.mid,
  boxShadow: "0 -12px 36px rgba(0, 0, 0, 0.68)",
});

export const dragHandleWrap = style({
  width: "100%",
  display: "flex",
  justifyContent: "center",
  padding: "10px 0 4px",
  flexShrink: 0,
});

export const dragHandle = style({
  width: "36px",
  height: "4px",
  borderRadius: "1px",
  backgroundColor: vars.border.grid,
});

export const header = recipe({
  base: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
    flexShrink: 0,
  },
  variants: {
    hasDragHandle: {
      true: {
        padding: "6px 16px 12px",
      },
      false: {
        padding: "16px 16px 12px",
      },
    },
    hasMeta: {
      true: {
        alignItems: "flex-start",
      },
      false: {},
    },
    divider: {
      true: {
        borderBottom: `1px solid ${vars.border.subtle}`,
      },
      false: {},
    },
  },
  defaultVariants: {
    hasDragHandle: false,
    hasMeta: false,
    divider: false,
  },
});

export const titleMeta = style({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  minWidth: 0,
  flex: 1,
});

export const titleRow = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minWidth: 0,
});

export const title = style({
  margin: 0,
  fontSize: "18px",
  fontWeight: 700,
  lineHeight: 1.35,
  letterSpacing: "-0.02em",
  color: vars.text.primary,
  outline: "none",
  wordBreak: "keep-all",
});

export const headerActions = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  flexShrink: 0,
});

export const closeButton = style({
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "44px",
  height: "44px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  color: vars.text.primary,
  fontSize: "20px",
  cursor: "pointer",
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.low,
    },
    "&:focus-visible:not(:disabled)": {
      borderColor: vars.text.primary,
      ...focusRing,
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "not-allowed",
    },
  },
});

export const body = style({
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  padding: "0 16px",
  overflowY: "auto",
  minHeight: 0,
});

export const actions = recipe({
  base: {
    display: "flex",
    padding: "12px 16px max(18px, env(safe-area-inset-bottom))",
    flexShrink: 0,
  },
  variants: {
    direction: {
      row: {
        flexDirection: "row",
        gap: "8px",
      },
      column: {
        flexDirection: "column",
        gap: "10px",
      },
    },
  },
  defaultVariants: {
    direction: "row",
  },
});

export const actionButton = recipe({
  base: {
    flex: 1,
    width: "100%",
    minHeight: "44px",
    borderRadius: vars.radius.control,
    fontSize: "13px",
    cursor: "pointer",
    transition: "background-color 0.12s ease, border-color 0.12s ease",
    selectors: {
      "&:focus-visible": focusRing,
      "&:disabled": {
        opacity: 0.45,
        cursor: "not-allowed",
      },
    },
  },
  variants: {
    tone: {
      primary: {
        border: `1px solid ${vars.color.ctaBg}`,
        backgroundColor: vars.color.ctaBg,
        color: vars.color.ctaFg,
        fontWeight: 700,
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
        fontWeight: 600,
        selectors: {
          "&:hover:not(:disabled)": {
            borderColor: vars.text.primary,
          },
        },
      },
    },
  },
  defaultVariants: {
    tone: "secondary",
  },
});
