import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { appShellContainerName, vars } from "@/styles/theme.css";

export const setupPage = style({
  display: "flex",
  justifyContent: "center",
  alignItems: "flex-start",
  width: "100%",
  minHeight: "100vh",
  padding: "24px 16px",
  backgroundColor: vars.surface.base,
  color: vars.text.primary,
  overflowY: "auto",
});

export const setupPanel = style({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  width: "100%",
  maxWidth: "760px",
  padding: "20px",
  borderRadius: vars.radius.card,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
});

export const titleRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const title = style({
  margin: 0,
  fontSize: "15px",
  fontWeight: 700,
  letterSpacing: "0.06em",
  fontFamily: vars.font.mono,
});

export const statusBadge = style({
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: vars.fontSize.micro,
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  color: vars.text.secondary,
});

export const section = style({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  paddingTop: "12px",
  borderTop: `1px solid ${vars.border.subtle}`,
});

export const sectionTitle = style({
  margin: 0,
  fontSize: "11px",
  fontWeight: 700,
  letterSpacing: "0.06em",
  color: vars.text.secondary,
  fontFamily: vars.font.mono,
});

export const presetGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(4, 1fr)",
  gap: "6px",
  "@container": {
    [`${appShellContainerName} (max-width: 640px)`]: {
      gridTemplateColumns: "1fr 1fr",
    },
  },
});

export const teamsGrid = style({
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: "16px",
  "@container": {
    [`${appShellContainerName} (max-width: 720px)`]: {
      gridTemplateColumns: "1fr",
    },
  },
});

export const teamCard = style({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  padding: "12px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.base,
});

export const presetButton = recipe({
  base: {
    padding: "8px 10px",
    fontSize: "11px",
    fontWeight: 600,
    borderRadius: vars.radius.badge,
    border: `1px solid ${vars.border.subtle}`,
    backgroundColor: vars.surface.base,
    color: vars.text.secondary,
    cursor: "pointer",
    textAlign: "left",
    transition: "border-color 0.15s ease, color 0.15s ease",
    selectors: {
      "&:hover": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
      "&:focus-visible": {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
    },
  },
  variants: {
    active: {
      true: {
        borderColor: vars.text.primary,
        color: vars.text.primary,
      },
      false: {},
    },
  },
  defaultVariants: {
    active: false,
  },
});

export const statRow = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
});

export const statLabel = style({
  fontSize: "11px",
  fontFamily: vars.font.mono,
  color: vars.text.secondary,
  minWidth: "28px",
});

export const numberInput = style({
  width: "84px",
  padding: "4px 6px",
  fontSize: "12px",
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.control}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  selectors: {
    "&:focus": {
      outline: "none",
      borderColor: vars.text.primary,
    },
  },
});

export const slotList = style({
  display: "flex",
  flexDirection: "column",
  gap: "4px",
});

export const slotRow = style({
  display: "grid",
  gridTemplateColumns: "22px 1fr",
  alignItems: "center",
  gap: "6px",
});

export const slotIndex = style({
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: vars.fontSize.micro,
  color: vars.text.secondary,
});

export const select = style({
  width: "100%",
  padding: "5px 6px",
  fontSize: "11px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.control}`,
  backgroundColor: vars.surface.low,
  color: vars.text.primary,
  selectors: {
    "&:focus": {
      outline: "none",
      borderColor: vars.text.primary,
    },
  },
});

export const actionRow = style({
  display: "flex",
  gap: "8px",
  paddingTop: "12px",
  borderTop: `1px solid ${vars.border.subtle}`,
});

export const primaryButton = style({
  flex: 1,
  padding: "10px 14px",
  fontSize: "12px",
  fontWeight: 700,
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.text.primary}`,
  backgroundColor: vars.text.primary,
  color: vars.surface.base,
  cursor: "pointer",
  selectors: {
    "&:disabled": {
      opacity: 0.5,
      cursor: "not-allowed",
    },
  },
});

export const secondaryButton = style({
  padding: "6px 10px",
  fontSize: "11px",
  fontWeight: 600,
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.base,
  color: vars.text.primary,
  cursor: "pointer",
  whiteSpace: "nowrap",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
    },
    "&:disabled": {
      opacity: 0.4,
      cursor: "not-allowed",
    },
  },
});

export const errorText = style({
  margin: 0,
  fontSize: "11px",
  color: vars.color.negative,
});

export const battlePage = style({
  position: "relative",
  width: "100%",
  height: "100vh",
  overflow: "hidden",
  backgroundColor: vars.surface.base,
  color: vars.text.primary,
});

export const topHud = style({
  position: "absolute",
  top: 0,
  left: 0,
  right: 0,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: "8px",
  padding: "12px 16px 8px",
  zIndex: 10,
  pointerEvents: "none",
});

export const topHudInner = style({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
  width: "100%",
  maxWidth: "460px",
  pointerEvents: "auto",
});

export const battleControlBar = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "6px 10px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
});

export const controlGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
});

export const vitalsGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "10px",
  fontFamily: vars.font.mono,
  fontVariantNumeric: "tabular-nums",
  fontSize: "11px",
  fontWeight: 700,
});

export const positiveText = style({
  color: vars.color.positive,
});

export const negativeText = style({
  color: vars.color.negative,
});
