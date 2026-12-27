import { style } from "@vanilla-extract/css";

import { appShellContainerName, vars } from "@/styles/theme.css";

export const main = style({
  display: "flex",
  flexDirection: "column",
  flexGrow: 1,
  alignItems: "center",
  justifyContent: "flex-start",
  position: "relative",
  width: "100%",
  height: "100%",
  minHeight: 0,
  overflow: "hidden",
  containerType: "inline-size",
  containerName: appShellContainerName,
});

export const skipLink = style({
  position: "absolute",
  width: "1px",
  height: "1px",
  padding: 0,
  margin: "-1px",
  overflow: "hidden",
  clip: "rect(0, 0, 0, 0)",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
  border: 0,
  selectors: {
    "&:focus, &:focus-visible": {
      top: "8px",
      left: "8px",
      width: "auto",
      height: "auto",
      margin: 0,
      padding: "8px 12px",
      overflow: "visible",
      clip: "auto",
      clipPath: "none",
      zIndex: 1000,
      backgroundColor: vars.color.ctaBg,
      color: vars.color.ctaFg,
      borderRadius: vars.radius.control,
      fontSize: vars.fontSize.ui,
      fontWeight: vars.fontWeight.semibold,
      outline: `2px solid ${vars.text.primary}`,
      outlineOffset: "2px",
    },
  },
});

export const outletWrapper = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  position: "relative",
  width: "100%",
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  selectors: {
    "&:focus": {
      outline: "none",
    },
  },
});

export const devMain = style({
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "flex-start",
  position: "relative",
  width: "100%",
  flex: 1,
  minHeight: 0,
  overflow: "hidden",
  selectors: {
    "&:focus": {
      outline: "none",
    },
  },
});
