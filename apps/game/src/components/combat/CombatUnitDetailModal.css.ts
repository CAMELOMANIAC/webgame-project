import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const dialog = style({
  margin: "auto auto 0",
  padding: 0,
  width: "min(430px, 100vw)",
  maxWidth: "100vw",
  maxHeight: "min(78dvh, calc(100dvh - 24px))",
  border: 0,
  backgroundColor: "transparent",
  color: vars.text.primary,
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
      // 뒤에 있는 유닛의 선택 브래킷이 보이도록 다른 시트보다 옅게 덮는다.
      backgroundColor: "rgba(9, 9, 11, 0.4)",
      overflow: "hidden",
      overscrollBehavior: "contain",
    },
  },
});

export const retreatHost = style({
  paddingBottom: "8px",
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

export const header = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "12px",
  padding: "6px 16px 12px",
  borderBottom: `1px solid ${vars.border.subtle}`,
  flexShrink: 0,
});

export const title = style({
  margin: 0,
  fontSize: "18px",
  fontWeight: 700,
  lineHeight: 1.3,
  letterSpacing: "-0.02em",
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const closeButton = style({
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
  flexShrink: 0,
  transition: "border-color 0.15s ease, background-color 0.15s ease",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
      backgroundColor: vars.surface.selected,
    },
    "&:focus-visible": {
      borderColor: vars.text.primary,
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "1px",
    },
  },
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
