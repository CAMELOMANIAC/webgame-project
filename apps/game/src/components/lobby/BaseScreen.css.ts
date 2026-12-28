import { createContainer, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { vars } from "@/styles/theme.css";

const lobbyContainerName = createContainer();

export const lobbyContainer = style({
  display: "flex",
  flexDirection: "column",
  width: "100%",
  maxWidth: "1200px",
  minWidth: 0,
  containerType: "inline-size",
  containerName: lobbyContainerName,
  color: vars.text.primary,
  margin: "0 auto",
  padding: "0 16px 92px",
});

export const headerArea = style({
  position: "sticky",
  top: 0,
  zIndex: 10,
  overflow: "hidden",
  marginBottom: "20px",
  paddingTop: "20px",
  paddingBottom: "16px",
  backgroundColor: vars.surface.base,
  borderBottom: `1px solid ${vars.border.subtle}`,
  transition: "padding 0.2s ease",
});

export const headerAreaScrolled = style({
  paddingTop: "10px",
  paddingBottom: "10px",
});

export const headerAreaCompact = style({
  display: "flex",
  alignItems: "center",
  height: "52px",
  boxSizing: "border-box",
  marginBottom: "10px",
  paddingTop: "8px",
  paddingBottom: "8px",
});

export const headerContent = recipe({
  base: {
    position: "relative",
    zIndex: 1,
    minHeight: 0,
    width: "100%",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    transition: "min-height 0.2s ease, padding-right 0.2s ease",
  },
  variants: {
    withPortrait: {
      true: {
        paddingRight: "96px",
        minHeight: "80px",
        "@container": {
          [`${lobbyContainerName} (min-width: 520px)`]: {
            paddingRight: "136px",
          },
        },
      },
      false: {},
    },
    compact: {
      true: {
        minHeight: "32px",
      },
      false: {},
    },
  },
  compoundVariants: [
    {
      variants: { withPortrait: true, compact: true },
      style: {
        minHeight: "32px",
        paddingRight: "56px",
      },
    },
  ],
  defaultVariants: {
    withPortrait: false,
    compact: false,
  },
});

export const headerPortraitWrap = recipe({
  base: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    width: "108px",
    zIndex: 0,
    pointerEvents: "none",
    overflow: "hidden",
    WebkitMaskImage:
      "linear-gradient(to right, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.85) 45%, rgba(0, 0, 0, 1) 100%)",
    maskImage:
      "linear-gradient(to right, rgba(0, 0, 0, 0) 0%, rgba(0, 0, 0, 0.85) 45%, rgba(0, 0, 0, 1) 100%)",
    transition: "opacity 0.2s ease",
    "@container": {
      [`${lobbyContainerName} (min-width: 520px)`]: {
        width: "148px",
      },
    },
  },
  variants: {
    hidden: {
      true: {
        opacity: 0,
      },
      false: {
        opacity: 1,
      },
    },
    compact: {
      true: {
        width: "64px",
      },
      false: {},
    },
  },
  defaultVariants: {
    hidden: false,
    compact: false,
  },
});

export const headerPortraitImage = style({
  width: "100%",
  height: "100%",
  objectFit: "cover",
  objectPosition: "top center",
  display: "block",
  opacity: 0.34,
});

export const subTitle = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 500,
  color: vars.text.muted,
  letterSpacing: "0.05em",
  fontVariantNumeric: "tabular-nums",
});

export const mainTitle = style({
  fontSize: "22px",
  fontWeight: 700,
  color: vars.text.primary,
  letterSpacing: "-0.02em",
  margin: "0 0 6px",
  transition: "font-size 0.2s ease, margin 0.2s ease",
});

export const mainTitleCompact = style({
  fontSize: "17px",
  margin: "0 0 4px",
});

export const headerChipRow = style({
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "6px",
  marginTop: "2px",
});

export const headerChip = style({
  display: "inline-flex",
  alignItems: "center",
  gap: "6px",
  padding: "4px 9px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.subtle}`,
  backgroundColor: vars.surface.mid,
  fontFamily: vars.font.mono,
  fontSize: "12px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  color: vars.text.primary,
});

export const headerChipLabel = style({
  fontSize: "11px",
  fontWeight: 500,
  color: vars.text.muted,
});

export const leadText = style({
  fontSize: "12px",
  color: vars.text.secondary,
  lineHeight: 1.5,
  margin: "0 0 12px",
});

export const facilityGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: "10px",
});

export const facilityCard = style({
  position: "relative",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  justifyContent: "space-between",
  minHeight: "96px",
  padding: "14px",
  borderRadius: "10px",
  background: vars.surface.mid,
  border: `1px solid ${vars.border.subtle}`,
  color: vars.text.primary,
  textDecoration: "none",
  transition: "background-color 0.15s ease, border-color 0.15s ease",
  ":hover": {
    background: vars.surface.high,
    borderColor: vars.text.primary,
  },
  ":focus-visible": {
    outline: `2px solid ${vars.text.primary}`,
    outlineOffset: "2px",
  },
});

export const facilityPortraitWrap = style({
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  width: "108px",
  zIndex: 0,
  pointerEvents: "none",
  overflow: "hidden",
  WebkitMaskImage:
    "linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.85) 40%, #000 42%)",
  maskImage:
    "linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.85) 40%, #000 42%)",
});

export const facilityPortraitImage = style({
  width: "100%",
  height: "100%",
  objectFit: "cover",
  objectPosition: "top center",
  display: "block",
  opacity: 1,
});

export const facilityCardContent = style({
  position: "relative",
  zIndex: 1,
  display: "flex",
  flexDirection: "column",
  gap: "3px",
  paddingRight: "64px",
});

export const facilityTitle = style({
  margin: 0,
  fontSize: "14px",
  fontWeight: 700,
  color: vars.text.primary,
});

export const missionLink = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  padding: "10px 12px",
  borderRadius: vars.radius.control,
  background: vars.surface.mid,
  border: `1px solid ${vars.border.subtle}`,
  color: vars.text.primary,
  fontSize: "12px",
  fontWeight: 600,
  transition: "background-color 0.15s ease, border-color 0.15s ease",
  ":hover": {
    background: vars.surface.high,
    borderColor: vars.border.strong,
  },
});

export const mainGrid = style({
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr)",
  gap: "16px",
  alignItems: "start",
  "@container": {
    [`${lobbyContainerName} (min-width: 760px)`]: {
      gridTemplateColumns: "minmax(0, 340px) minmax(0, 1fr)",
    },
  },
});

export const inventoryStashArea = style({
  display: "flex",
  flexDirection: "column",
  gap: "16px",
  minWidth: 0,
});

export const sectionPanel = style({
  position: "relative",
  overflow: "hidden",
  background: vars.surface.mid,
  border: `1px solid ${vars.border.subtle}`,
  borderRadius: "10px",
  padding: "16px",
});

export const sectionHeader = style({
  fontSize: "14px",
  fontWeight: 600,
  color: vars.text.primary,
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  margin: "0 0 12px",
  paddingBottom: "10px",
  borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
});

export const sectionCode = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 500,
  color: vars.text.muted,
  fontVariantNumeric: "tabular-nums",
});

export const itemGrid = style({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 104px), 1fr))",
  gap: "8px",
});

export const smallAction = style({
  padding: "7px 10px",
  border: "1px solid rgba(255, 255, 255, 0.14)",
  borderRadius: "6px",
  background: "#18181b",
  color: vars.text.primary,
  fontSize: "11px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "background-color 0.15s ease",
  selectors: {
    "&:hover:not(:disabled)": {
      background: "#27272a",
    },
  },
  ":disabled": {
    opacity: 0.4,
    cursor: "default",
  },
});

export const itemName = style({
  fontSize: "12px",
  fontWeight: 600,
  color: vars.text.primary,
  margin: "4px 0 2px",
  overflow: "hidden",
  textOverflow: "ellipsis",
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
});

export const quantityBadge = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  color: vars.color.positive,
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
});

export const emptyMessage = style({
  gridColumn: "1 / -1",
  textAlign: "center",
  fontSize: "12px",
  color: vars.text.muted,
  padding: "24px 0",
});

export const scrollPage = style({
  overflowY: "auto",
  paddingBottom: 0,
});

export const previewItem = style({
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "8px",
  padding: "8px",
  background: vars.surface.low,
  border: `1px solid ${vars.border.subtle}`,
  borderRadius: vars.radius.control,
});
