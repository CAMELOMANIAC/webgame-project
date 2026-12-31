import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "./theme.css";

export const textRetryButton = style({
  minHeight: vars.minTargetSize,
  padding: "8px 14px",
  border: "none",
  borderRadius: vars.radius.control,
  backgroundColor: "transparent",
  color: vars.text.primary,
  fontSize: "13px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "color 0.15s ease, opacity 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      textDecoration: "underline",
      textUnderlineOffset: "3px",
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
    "&:disabled": {
      color: vars.text.disabled,
      cursor: "not-allowed",
    },
  },
});

export const subpageHeader = style({
  position: "sticky",
  top: 0,
  zIndex: 20,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px",
  margin: "0 -16px",
  padding: "16px 16px 14px",
  backgroundColor: vars.surface.base,
  borderBottom: `1px solid ${vars.border.subtle}`,
});

export const subpageHeaderLeft = style({
  display: "flex",
  alignItems: "center",
  gap: "12px",
  minWidth: 0,
});

export const backButton = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "36px",
  height: "36px",
  border: `1px solid ${vars.border.strong}`,
  borderRadius: vars.radius.control,
  background: vars.surface.mid,
  color: vars.text.primary,
  fontSize: "16px",
  cursor: "pointer",
  transition: "background-color 0.15s ease, border-color 0.15s ease",
  flexShrink: 0,
  selectors: {
    "&:hover": {
      background: vars.surface.high,
      borderColor: vars.border.subtle,
    },
    "&:focus-visible": {
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
  },
});

export const backArrow = style({
  lineHeight: 1,
});

export const portraitImage = recipe({
  base: {
    width: "100%",
    height: "100%",
    display: "block",
    objectFit: "cover",
    objectPosition: "top center",
    userSelect: "none",
  },
  variants: {
    dead: {
      true: {
        filter: "grayscale(100%) contrast(0.95)",
        opacity: 0.72,
      },
      false: {},
    },
  },
  defaultVariants: {
    dead: false,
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
