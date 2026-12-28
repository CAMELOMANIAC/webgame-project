import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const overlay = recipe({
  base: {
    position: "absolute",
    inset: 0,
    zIndex: 4,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: vars.surface.base,
    pointerEvents: "none",
    boxSizing: "border-box",
  },
  variants: {
    variant: {
      map: {
        // 상단 이동 패널과 하단 캐릭터 상태 카드·내비게이션 사이 중앙 캔버스 영역에 배치
        padding: "176px 20px 176px",
      },
      combat: {
        // 상단 전투 로그 및 조작 바 아래 중앙 영역에 배치
        padding: "160px 20px 32px",
      },
    },
  },
  defaultVariants: {
    variant: "map",
  },
});

export const card = style({
  width: "100%",
  maxWidth: "340px",
  borderRadius: vars.radius.panel,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.high,
  padding: "20px",
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  boxShadow: "0 12px 32px rgba(0, 0, 0, 0.48)",
  pointerEvents: "auto",
  color: vars.text.primary,
  fontFamily: vars.font.sans,
});

export const headerRow = style({
  display: "flex",
  alignItems: "center",
  gap: "10px",
});

export const iconBadge = style({
  width: "28px",
  height: "28px",
  borderRadius: vars.radius.control,
  backgroundColor: vars.color.negativeBg,
  border: `1px solid ${vars.border.negative}`,
  color: vars.color.negative,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  fontSize: "16px",
});

export const title = style({
  margin: 0,
  fontSize: "15px",
  fontWeight: vars.fontWeight.semibold,
  lineHeight: 1.35,
  letterSpacing: "-0.015em",
  color: vars.text.primary,
  wordBreak: "keep-all",
});

export const description = style({
  margin: 0,
  fontSize: vars.fontSize.body,
  fontWeight: vars.fontWeight.regular,
  lineHeight: 1.6,
  color: vars.text.secondary,
  wordBreak: "keep-all",
});

export const retryButton = style({
  width: "100%",
  padding: "10px 14px",
  borderRadius: vars.radius.card,
  border: "none",
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontSize: vars.fontSize.body,
  fontWeight: vars.fontWeight.semibold,
  lineHeight: 1.4,
  textAlign: "center",
  cursor: "pointer",
  transition: "background-color 0.15s ease",
  selectors: {
    "&:hover": {
      backgroundColor: vars.color.ctaHover,
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
  },
});

export const helpSection = style({
  paddingTop: "4px",
  borderTop: `1px solid ${vars.border.subtle}`,
});

export const helpToggle = style({
  width: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "8px 0 0",
  border: "none",
  backgroundColor: "transparent",
  color: vars.text.secondary,
  fontSize: vars.fontSize.ui,
  fontWeight: vars.fontWeight.medium,
  cursor: "pointer",
  textAlign: "left",
  transition: "color 0.15s ease",
  selectors: {
    "&:hover": {
      color: vars.text.primary,
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
      borderRadius: vars.radius.badge,
    },
  },
});

export const chevronIcon = recipe({
  base: {
    flexShrink: 0,
    fontSize: "16px",
    color: vars.text.muted,
    transition: "transform 0.2s ease",
  },
  variants: {
    open: {
      true: {
        transform: "rotate(180deg)",
      },
      false: {
        transform: "rotate(0deg)",
      },
    },
  },
  defaultVariants: {
    open: false,
  },
});

export const helpContent = style({
  margin: "8px 0 0",
  fontSize: vars.fontSize.ui,
  lineHeight: 1.55,
  color: vars.text.muted,
  wordBreak: "keep-all",
});
