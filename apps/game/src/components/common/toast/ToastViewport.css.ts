import { keyframes, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

const enter = keyframes({
  from: { opacity: 0, transform: "translateY(-14px) scale(0.96)" },
  to: { opacity: 1, transform: "translateY(0) scale(1)" },
});

const exit = keyframes({
  from: { opacity: 1, transform: "translateY(0) scale(1)" },
  to: { opacity: 0, transform: "translateY(-10px) scale(0.96)" },
});

export const viewport = style({
  position: "absolute",
  top: "var(--toast-top-inset, 16px)",
  left: "16px",
  right: "16px",
  zIndex: 1100,
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  pointerEvents: "none",
});

export const card = recipe({
  base: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
    padding: "10px 12px",
    borderRadius: vars.radius.control,
    border: `1px solid ${vars.border.strong}`,
    backgroundColor: vars.surface.high,
    boxShadow: "0 12px 28px rgba(0, 0, 0, 0.48)",
  },
  variants: {
    state: {
      entering: {
        pointerEvents: "auto",
        animation: `${enter} 0.22s cubic-bezier(0.22, 1, 0.36, 1) both`,
        "@media": {
          "(prefers-reduced-motion: reduce)": {
            animation: "none",
          },
        },
      },
      exiting: {
        pointerEvents: "none",
        animation: `${exit} 0.18s ease-in forwards`,
        "@media": {
          "(prefers-reduced-motion: reduce)": {
            animation: "none",
            opacity: 0,
          },
        },
      },
    },
  },
  defaultVariants: {
    state: "entering",
  },
});

const toneColor = {
  positive: vars.color.positive,
  negative: vars.color.negative,
  neutral: vars.text.muted,
} as const;

export const dot = recipe({
  base: {
    flexShrink: 0,
    width: "6px",
    height: "6px",
    borderRadius: "50%",
  },
  variants: {
    tone: {
      positive: { backgroundColor: toneColor.positive },
      negative: { backgroundColor: toneColor.negative },
      neutral: { backgroundColor: toneColor.neutral },
    },
  },
});

export const message = recipe({
  base: {
    margin: 0,
    flex: 1,
    minWidth: 0,
    fontSize: "12px",
    fontWeight: 500,
    lineHeight: 1.45,
    wordBreak: "keep-all",
    overflowWrap: "anywhere",
  },
  variants: {
    tone: {
      positive: { color: vars.text.primary },
      negative: { color: vars.color.negative },
      neutral: { color: vars.text.secondary },
    },
    singleLine: {
      true: {
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      },
      false: {},
    },
  },
  defaultVariants: {
    singleLine: false,
  },
});

const focusRing = {
  outline: `2px solid ${vars.text.primary}`,
  outlineOffset: "2px",
} as const;

export const messageButton = style({
  flex: 1,
  minWidth: 0,
  display: "flex",
  alignItems: "center",
  gap: "10px",
  padding: "2px 4px",
  margin: "-2px -4px",
  border: "1px solid transparent",
  borderRadius: vars.radius.badge,
  background: "transparent",
  textAlign: "left",
  cursor: "pointer",
  selectors: {
    "&:hover": { borderColor: vars.text.primary },
    "&:focus-visible": focusRing,
  },
});

export const messagePortrait = style({
  width: "36px",
  height: "36px",
  flexShrink: 0,
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.low,
  objectFit: "cover",
});

export const messagePortraitFallback = style({
  width: "36px",
  height: "36px",
  flexShrink: 0,
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
  letterSpacing: "0.05em",
});

export const speaker = style({
  flex: 1,
  minWidth: 0,
  fontSize: "12px",
  fontWeight: 600,
  color: vars.text.primary,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const actionButton = style({
  flexShrink: 0,
  minHeight: vars.minTargetSize,
  padding: "4px 8px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  fontSize: "12px",
  fontWeight: 500,
  whiteSpace: "nowrap",
  cursor: "pointer",
  selectors: {
    "&:hover": { borderColor: vars.text.primary },
    "&:focus-visible": focusRing,
  },
});

export const closeButton = style({
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "24px",
  height: "24px",
  padding: 0,
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: "transparent",
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
  fontSize: "11px",
  lineHeight: 1,
  cursor: "pointer",
  selectors: {
    "&:hover": { color: vars.text.primary, borderColor: vars.text.primary },
    "&:focus-visible": focusRing,
  },
});
