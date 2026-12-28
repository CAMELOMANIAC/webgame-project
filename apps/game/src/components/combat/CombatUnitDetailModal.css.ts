import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { minTargetSize, vars } from "@/styles/theme.css";

export const dialog = style({
  margin: "auto auto 0",
  padding: 0,
  width: "min(430px, 100vw)",
  maxWidth: "100vw",
  maxHeight: "min(78dvh, calc(100dvh - 24px))",
  border: 0,
  borderTop: `1px solid ${vars.border.strong}`,
  borderRadius: `${vars.radius.panel} ${vars.radius.panel} 0 0`,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  boxShadow: "0 -12px 36px rgba(0, 0, 0, 0.68)",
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
      backgroundColor: "rgba(9, 9, 11, 0.76)",
      overflow: "hidden",
      overscrollBehavior: "contain",
    },
  },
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
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "12px",
  padding: "6px 16px 12px",
  borderBottom: `1px solid ${vars.border.subtle}`,
  flexShrink: 0,
});

export const titleGroup = style({
  display: "flex",
  flexDirection: "column",
  gap: "6px",
  minWidth: 0,
  flex: 1,
});

export const badgeRow = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  flexWrap: "wrap",
});

export const roleBadge = recipe({
  base: {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 6px",
    borderRadius: vars.radius.badge,
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: 700,
    lineHeight: 1.2,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.high,
  },
  variants: {
    tone: {
      ally: {
        borderColor: vars.border.positive,
        color: vars.color.positive,
        backgroundColor: vars.color.positiveBg,
      },
      enemy: {
        borderColor: vars.border.negative,
        color: vars.color.negative,
        backgroundColor: vars.color.negativeBg,
      },
    },
  },
  defaultVariants: {
    tone: "enemy",
  },
});

export const deadBadge = style({
  display: "inline-flex",
  alignItems: "center",
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  lineHeight: 1.2,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.low,
  color: vars.text.secondary,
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

export const section = style({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
});

export const sectionHeader = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const sectionLabel = style({
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
  color: vars.text.secondary,
});

export const vitalsNumbers = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: vars.fontSize.subhead,
  fontWeight: 700,
});

export const hpValue = recipe({
  base: {},
  variants: {
    tone: {
      ally: { color: vars.color.positive },
      enemy: { color: vars.color.negative },
    },
  },
  defaultVariants: {
    tone: "enemy",
  },
});

export const shieldValue = style({
  padding: "2px 7px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.positive}`,
  backgroundColor: vars.color.positiveBg,
  color: vars.color.positive,
  fontSize: vars.fontSize.ui,
});

export const barTrack = style({
  width: "100%",
  height: "10px",
  borderRadius: vars.radius.badge,
  backgroundColor: vars.surface.base,
  border: `1px solid ${vars.border.subtle}`,
  overflow: "hidden",
  display: "flex",
});

export const hpBarFill = recipe({
  base: {
    height: "100%",
    transition: "width 0.18s ease",
    "@media": {
      "(prefers-reduced-motion: reduce)": {
        transition: "none",
      },
    },
  },
  variants: {
    tone: {
      ally: { backgroundColor: vars.color.positive },
      enemy: { backgroundColor: vars.color.negative },
    },
  },
  defaultVariants: {
    tone: "enemy",
  },
});

export const shieldBarFill = style({
  height: "100%",
  backgroundColor: "#38bdf8",
  transition: "width 0.18s ease",
  "@media": {
    "(prefers-reduced-motion: reduce)": {
      transition: "none",
    },
  },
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

export const castingChip = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "5px 10px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.positive}`,
  backgroundColor: vars.color.positiveBg,
  color: vars.color.positive,
  fontSize: vars.fontSize.ui,
  fontWeight: 600,
});

export const weaponChip = recipe({
  base: [
    minTargetSize,
    {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: "6px",
      minHeight: "38px",
      padding: "6px 12px",
      borderRadius: vars.radius.control,
      border: `1px solid ${vars.border.strong}`,
      backgroundColor: vars.surface.low,
      color: vars.text.primary,
      fontSize: vars.fontSize.body,
      fontWeight: 600,
      whiteSpace: "nowrap",
      transition: "border-color 0.15s ease, background-color 0.15s ease",
    },
  ],
  variants: {
    interactive: {
      true: {
        cursor: "pointer",
        selectors: {
          "&:hover": {
            borderColor: vars.text.primary,
            backgroundColor: vars.surface.high,
          },
          "&:focus-visible": {
            borderColor: vars.text.primary,
            outline: `2px solid ${vars.text.primary}`,
            outlineOffset: "1px",
          },
        },
      },
      false: {
        cursor: "default",
      },
    },
    state: {
      idle: {},
      attacking: {
        borderColor: vars.text.primary,
        backgroundColor: vars.surface.selected,
      },
      casting: {
        borderColor: vars.border.positive,
        backgroundColor: vars.color.positiveBg,
        color: vars.color.positive,
      },
    },
  },
  defaultVariants: {
    interactive: false,
    state: "idle",
  },
});

export const weaponStateTag = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  opacity: 0.9,
});

export const emptyText = style({
  margin: 0,
  fontSize: vars.fontSize.ui,
  color: vars.text.muted,
});
