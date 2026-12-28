import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

export const cooldownOverlay = style({
  position: "absolute",
  inset: 0,
  borderRadius: "5px",
  background:
    "conic-gradient(rgba(9, 9, 11, 0.84) calc(var(--cooldown-percent, 0) * 360deg), rgba(9, 9, 11, 0.35) 0deg)",
  pointerEvents: "none",
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  zIndex: 2,
});

export const cooldownText = style({
  fontFamily: vars.font.mono,
  color: vars.text.primary,
  fontSize: "13px",
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
});

export const castBar = style({
  position: "absolute",
  bottom: "2px",
  left: "3px",
  right: "3px",
  height: "3px",
  backgroundColor: vars.border.grid,
  borderRadius: "1px",
  overflow: "hidden",
  zIndex: 3,
  pointerEvents: "none",
});

export const castProgress = style({
  height: "100%",
  backgroundColor: vars.color.positive,
});

export const castBadge = style({
  position: "absolute",
  top: "2px",
  right: "2px",
  zIndex: 4,
  padding: "1px 3px",
  borderRadius: vars.radius.badge,
  backgroundColor: vars.surface.base,
  border: `1px solid ${vars.border.positive}`,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  lineHeight: 1.05,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
  pointerEvents: "none",
});

export const synergyRing = recipe({
  base: {
    position: "absolute",
    inset: 0,
    borderRadius: vars.radius.control,
    pointerEvents: "none",
    zIndex: 4,
  },
  variants: {
    role: {
      source: {
        border: `1px solid ${vars.border.strong}`,
        backgroundColor: "rgba(250, 250, 250, 0.05)",
      },
      target: {
        border: `1px solid ${vars.text.primary}`,
        backgroundColor: "rgba(250, 250, 250, 0.1)",
      },
    },
  },
});

export const synergyFloat = style({
  position: "absolute",
  left: "50%",
  top: "-6px",
  transform: "translateX(-50%)",
  zIndex: 10,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "2px",
  pointerEvents: "none",
  whiteSpace: "nowrap",
});

export const synergyPill = style({
  padding: "1px 4px",
  borderRadius: vars.radius.badge,
  backgroundColor: "rgba(9, 9, 11, 0.94)",
  border: `1px solid ${vars.border.strong}`,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  lineHeight: 1.15,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
  boxShadow: "0 2px 6px rgba(0, 0, 0, 0.7)",
});

export const previewRing = recipe({
  base: {
    position: "absolute",
    inset: "-1px",
    borderRadius: vars.radius.control,
    pointerEvents: "none",
    zIndex: 5,
    transition: "border-color 0.12s ease, background-color 0.12s ease",
  },
  variants: {
    role: {
      focus: {
        border: `1.5px solid ${vars.text.primary}`,
        backgroundColor: "rgba(250, 250, 250, 0.05)",
      },
      target: {
        border: `1.5px solid ${vars.text.primary}`,
        backgroundColor: "rgba(250, 250, 250, 0.1)",
        boxShadow: "inset 0 0 0 1px rgba(250, 250, 250, 0.25)",
      },
      source: {
        border: `1px dashed ${vars.text.primary}`,
        backgroundColor: "rgba(250, 250, 250, 0.06)",
      },
    },
  },
});

export const previewBadgeWrap = style({
  position: "absolute",
  left: "50%",
  top: "-7px",
  transform: "translateX(-50%)",
  zIndex: 11,
  pointerEvents: "none",
  whiteSpace: "nowrap",
});

export const previewBadge = recipe({
  base: {
    display: "inline-block",
    padding: "1px 4px",
    borderRadius: vars.radius.badge,
    backgroundColor: "rgba(9, 9, 11, 0.95)",
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.micro,
    fontWeight: 700,
    lineHeight: 1.1,
    fontVariantNumeric: "tabular-nums",
    boxShadow: "0 2px 6px rgba(0, 0, 0, 0.7)",
  },
  variants: {
    role: {
      focus: {
        border: `1px solid ${vars.text.primary}`,
        color: vars.text.primary,
      },
      target: {
        border: `1px solid ${vars.text.primary}`,
        color: vars.color.positive,
      },
      source: {
        border: `1px solid ${vars.border.strong}`,
        color: vars.text.secondary,
      },
    },
  },
});
