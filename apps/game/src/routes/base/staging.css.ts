import { style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { cornerBrackets, vars } from "@/styles/theme.css";

export const container = style({
  display: "flex",
  flexDirection: "column",
  width: "100%",
  maxWidth: "1200px",
  margin: "0 auto",
  padding: "0 16px 148px",
  color: vars.text.primary,
  gap: "16px",
});

export const headerTop = style({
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

export const headerTitleGroup = style({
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
  },
});

export const backArrow = style({
  lineHeight: 1,
});

export const title = style({
  margin: 0,
  fontSize: "22px",
  fontWeight: 700,
  letterSpacing: "-0.02em",
  color: vars.text.primary,
});

export const stepIndicator = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  flexShrink: 0,
});

export const stepBadge = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.ui,
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
  letterSpacing: "0.06em",
  display: "inline-flex",
  alignItems: "baseline",
  gap: "4px",
  padding: "3px 8px",
  borderRadius: vars.radius.badge,
  backgroundColor: vars.surface.mid,
  border: `1px solid ${vars.border.subtle}`,
  whiteSpace: "nowrap",
});

export const stepNumber = style({
  fontSize: vars.fontSize.ui,
  fontWeight: 700,
  color: vars.text.primary,
});

export const stepTotal = style({
  fontSize: vars.fontSize.micro,
  color: vars.text.muted,
});

export const stepDescription = style({
  margin: 0,
  color: vars.text.secondary,
  fontSize: vars.fontSize.ui,
  fontWeight: 500,
  lineHeight: 1.4,
  whiteSpace: "nowrap",
});

export const contentArea = style({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  minWidth: 0,
});

export const floatingCtaContainer = style({
  position: "fixed",
  bottom: "82px",
  left: "16px",
  right: "16px",
  zIndex: 25,
  display: "flex",
  justifyContent: "center",
  pointerEvents: "none",
});

export const floatingCtaButton = style({
  minHeight: "48px",
  minWidth: "220px",
  maxWidth: "356px",
  width: "100%",
  padding: "0 24px",
  border: 0,
  borderRadius: vars.radius.control,
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontSize: "14px",
  fontWeight: 700,
  letterSpacing: "-0.01em",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  pointerEvents: "auto",
  boxShadow:
    "0 8px 24px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(250, 250, 250, 0.16)",
  transition:
    "background-color 0.15s ease, transform 0.1s ease, opacity 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      backgroundColor: vars.color.ctaHover,
    },
    "&:active:not(:disabled)": {
      transform: "scale(0.98)",
    },
    "&:disabled": {
      backgroundColor: vars.surface.high,
      color: vars.text.secondary,
      boxShadow: `0 8px 24px rgba(0, 0, 0, 0.45), 0 0 0 1px ${vars.border.strong}`,
      cursor: "not-allowed",
    },
  },
});

export const entryGrid = style({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: "8px",
});

export const entryCard = recipe({
  base: {
    width: "100%",
    padding: "14px 16px",
    borderRadius: vars.radius.control,
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: "6px",
    textAlign: "left",
    cursor: "pointer",
    transition: "background-color 0.15s ease, border-color 0.15s ease",
    selectors: {
      "&:hover:not(:disabled)": {
        backgroundColor: vars.surface.high,
        borderColor: "rgba(250, 250, 250, 0.24)",
      },
      "&:disabled": {
        opacity: 0.55,
        cursor: "default",
      },
    },
  },
  variants: {
    selected: {
      true: [
        cornerBrackets({ tone: "default" }),
        {
          border: "1px solid rgba(250, 250, 250, 0.36)",
          backgroundColor: vars.surface.high,
        },
      ],
      false: [
        cornerBrackets({ tone: "none" }),
        {
          border: `1px solid ${vars.border.subtle}`,
          backgroundColor: vars.surface.low,
        },
      ],
    },
  },
  defaultVariants: {
    selected: false,
  },
});

export const entryHeader = style({
  width: "100%",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
});

export const entryTitleGroup = style({
  display: "flex",
  alignItems: "center",
  gap: "8px",
  minWidth: 0,
});

export const entryCode = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  lineHeight: "14px",
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  backgroundColor: vars.surface.mid,
  border: `1px solid ${vars.border.strong}`,
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
  flexShrink: 0,
});

export const entryBadge = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  color: vars.color.positive,
  backgroundColor: vars.color.positiveBg,
});

export const entryName = style({
  fontSize: "15px",
  fontWeight: 700,
  color: vars.text.primary,
  letterSpacing: "-0.01em",
});

export const entryMeta = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  color: vars.text.secondary,
  fontVariantNumeric: "tabular-nums",
});

export const entryMaterials = style({
  fontSize: "12px",
  color: vars.text.muted,
  lineHeight: 1.4,
});

export const entryMinimapWrap = style({
  position: "relative",
  width: "100%",
  aspectRatio: "1850 / 820",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.low,
  boxSizing: "border-box",
  overflow: "hidden",
});

export const entryMinimapSvg = style({
  display: "block",
  width: "100%",
  height: "100%",
});

export const entryMinimapDistrict = style({
  fill: "rgba(255, 255, 255, 0.03)",
  stroke: vars.border.strong,
  strokeWidth: 1,
  strokeLinejoin: "round",
});

export const entryMinimapRoute = style({
  fill: "none",
  stroke: vars.text.primary,
  strokeOpacity: 0.7,
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
});

const entryMinimapChip = style({
  position: "absolute",
  transform: "translate(-50%, -50%)",
  padding: "1px 4px",
  borderRadius: vars.radius.badge,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  lineHeight: "14px",
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
});

export const entryMinimapExtraction = style([
  entryMinimapChip,
  {
    color: vars.color.positive,
    backgroundColor: vars.surface.low,
    border: `1px solid ${vars.border.positive}`,
    pointerEvents: "none",
  },
]);

export const entryMinimapMarker = recipe({
  base: [
    entryMinimapChip,
    {
      cursor: "pointer",
      transition: "border-color 0.15s ease, color 0.15s ease",
      selectors: {
        "&:disabled": {
          cursor: "default",
        },
      },
    },
  ],
  variants: {
    selected: {
      true: {
        zIndex: 1,
        color: vars.color.ctaFg,
        backgroundColor: vars.text.primary,
        border: `1px solid ${vars.text.primary}`,
      },
      false: {
        color: vars.text.secondary,
        backgroundColor: vars.surface.high,
        border: `1px solid ${vars.border.strong}`,
        selectors: {
          "&:hover:not(:disabled)": {
            borderColor: vars.text.primary,
            color: vars.text.primary,
          },
        },
      },
    },
  },
  defaultVariants: {
    selected: false,
  },
});

export const entryMinimapQuestNode = style({
  fill: vars.color.positive,
  stroke: vars.surface.base,
  strokeWidth: 2,
});

export const entryMinimapQuestChip = style([
  entryMinimapChip,
  {
    color: vars.color.positive,
    backgroundColor: vars.surface.mid,
    border: `1px solid ${vars.border.positive}`,
    pointerEvents: "none",
    zIndex: 2,
  },
]);

export const entryBadges = style({
  display: "flex",
  alignItems: "center",
  gap: "6px",
  flexShrink: 0,
});

export const entryQuestBadge = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  color: vars.color.positive,
  backgroundColor: vars.color.positiveBg,
  border: `1px solid ${vars.border.positive}`,
  fontVariantNumeric: "tabular-nums",
});

export const entryQuestList = style({
  width: "100%",
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  paddingTop: "6px",
  marginTop: "2px",
  borderTop: `1px solid ${vars.border.subtle}`,
});

export const entryQuestItem = style({
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: "8px",
  fontSize: vars.fontSize.ui,
  lineHeight: 1.4,
  color: vars.color.positive,
});

export const entryQuestTitle = style({
  minWidth: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  fontWeight: 600,
});

export const entryQuestTime = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  color: vars.color.positive,
  flexShrink: 0,
});

export const vitalsPanel = style({
  display: "flex",
  flexDirection: "column",
  gap: "1px",
  backgroundColor: vars.border.grid,
  border: `1px solid ${vars.border.subtle}`,
  borderRadius: vars.radius.control,
  overflow: "hidden",
});

export const vitalsGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "1px",
  backgroundColor: vars.border.grid,
});

export const vitalCell = style({
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  padding: "10px 12px",
  backgroundColor: vars.surface.mid,
  minWidth: 0,
});

export const vitalLabel = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 600,
  color: vars.text.muted,
  letterSpacing: "0.04em",
});

export const vitalValue = recipe({
  base: {
    fontFamily: vars.font.mono,
    fontSize: vars.fontSize.subhead,
    fontWeight: 700,
    fontVariantNumeric: "tabular-nums",
    letterSpacing: "-0.01em",
  },
  variants: {
    tone: {
      default: { color: vars.text.primary },
      positive: { color: vars.color.positive },
      negative: { color: vars.color.negative },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export const vitalBuffRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "8px 12px",
  backgroundColor: vars.surface.low,
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  color: vars.color.positive,
  fontVariantNumeric: "tabular-nums",
});

export const readinessDialog = style({
  margin: "auto",
  padding: 0,
  width: "min(380px, calc(100vw - 32px))",
  maxHeight: "calc(100dvh - 32px)",
  border: `1px solid ${vars.border.negative}`,
  borderRadius: vars.radius.panel,
  backgroundColor: vars.surface.mid,
  color: vars.text.primary,
  boxShadow: "0 20px 48px rgba(0, 0, 0, 0.72)",
  selectors: {
    "&[open]": {
      display: "flex",
      flexDirection: "column",
    },
    "&:modal": {
      overscrollBehavior: "contain",
    },
    "&::backdrop": {
      backgroundColor: "rgba(9, 9, 11, 0.82)",
      overflow: "hidden",
      overscrollBehavior: "contain",
    },
  },
});

export const readinessContent = style({
  display: "flex",
  flexDirection: "column",
  gap: "14px",
  padding: "16px",
  overflowY: "auto",
});

export const readinessHeader = style({
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "10px",
});

export const readinessTitleGroup = style({
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  minWidth: 0,
});

export const readinessBadge = style({
  alignSelf: "flex-start",
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.micro,
  fontWeight: 700,
  letterSpacing: "0.04em",
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  color: vars.color.negative,
  backgroundColor: vars.color.negativeBg,
  border: `1px solid ${vars.border.negative}`,
  fontVariantNumeric: "tabular-nums",
});

export const readinessTitle = style({
  margin: 0,
  fontSize: vars.fontSize.title,
  fontWeight: 700,
  letterSpacing: "-0.02em",
  color: vars.text.primary,
});

export const readinessCloseBtn = style({
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: "28px",
  height: "28px",
  padding: 0,
  border: `1px solid ${vars.border.strong}`,
  borderRadius: vars.radius.control,
  backgroundColor: vars.surface.low,
  color: vars.text.secondary,
  fontSize: "14px",
  cursor: "pointer",
  flexShrink: 0,
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
  },
});

export const readinessList = style({
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: "1px",
  backgroundColor: vars.border.grid,
  border: `1px solid ${vars.border.negative}`,
  borderRadius: vars.radius.control,
  overflow: "hidden",
});

export const readinessItem = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "10px",
  padding: "10px 12px",
  backgroundColor: vars.surface.low,
});

export const readinessItemBody = style({
  display: "flex",
  flexDirection: "column",
  gap: "2px",
  minWidth: 0,
});

export const readinessItemLabel = style({
  fontSize: vars.fontSize.body,
  fontWeight: 600,
  color: vars.color.negative,
});

export const readinessItemDetail = style({
  fontSize: vars.fontSize.ui,
  color: vars.text.secondary,
  lineHeight: 1.4,
});

export const readinessTelemetry = style({
  fontFamily: vars.font.mono,
  fontSize: vars.fontSize.ui,
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
  color: vars.color.negative,
  whiteSpace: "nowrap",
  flexShrink: 0,
});

export const readinessActions = style({
  display: "flex",
  flexDirection: "column",
  gap: "8px",
});

export const readinessBackBtn = style({
  width: "100%",
  minHeight: "42px",
  padding: "0 14px",
  border: 0,
  borderRadius: vars.radius.control,
  backgroundColor: vars.color.ctaBg,
  color: vars.color.ctaFg,
  fontSize: vars.fontSize.body,
  fontWeight: 700,
  cursor: "pointer",
  selectors: {
    "&:hover": {
      backgroundColor: vars.color.ctaHover,
    },
  },
});

export const readinessOverrideBtn = style({
  width: "100%",
  minHeight: "40px",
  padding: "0 14px",
  border: `1px solid ${vars.border.negative}`,
  borderRadius: vars.radius.control,
  backgroundColor: vars.color.negativeBg,
  color: vars.color.negative,
  fontSize: vars.fontSize.body,
  fontWeight: 700,
  cursor: "pointer",
  selectors: {
    "&:hover:not(:disabled)": {
      borderColor: vars.color.negative,
      backgroundColor: vars.surface.high,
    },
    "&:disabled": {
      opacity: 0.5,
      cursor: "not-allowed",
    },
  },
});
