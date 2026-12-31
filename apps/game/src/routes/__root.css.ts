import { keyframes, style } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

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

const routeEnter = keyframes({
  from: { opacity: 0, transform: "translateY(8px)" },
  to: { opacity: 1, transform: "translateY(0)" },
});

export const routeContent = recipe({
  base: {
    width: "100%",
    height: "100%",
  },
  variants: {
    animate: {
      true: {
        animation: `${routeEnter} 0.2s cubic-bezier(0.22, 1, 0.36, 1) both`,
        "@media": {
          "(prefers-reduced-motion: reduce)": {
            animation: "none",
            transition: "none",
            transform: "none",
          },
        },
      },
      false: {},
    },
  },
  defaultVariants: {
    animate: false,
  },
});

export const globalNavWrapper = recipe({
  base: {
    position: "relative",
    width: "100%",
    zIndex: 30,
    opacity: 1,
    transform: "translateY(0)",
    pointerEvents: "auto",
    transition:
      "opacity var(--global-nav-transition-duration, 0.25s) ease-out, transform var(--global-nav-transition-duration, 0.25s) ease-out",
    "@media": {
      "(prefers-reduced-motion: reduce)": {
        animation: "none",
        transition: "none",
        transform: "none",
      },
    },
  },
  variants: {
    hidden: {
      true: {
        opacity: 0,
        transform: "translateY(20px)",
        pointerEvents: "none",
        "@media": {
          "(prefers-reduced-motion: reduce)": {
            animation: "none",
            transition: "none",
            transform: "none",
          },
        },
      },
      false: {},
    },
  },
  defaultVariants: {
    hidden: false,
  },
});
