import {
  createContainer,
  createGlobalTheme,
  style,
} from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

import { rawColors, rawFontSizes, rawFontWeights } from "./tokens";

export { rawColors, rawFontSizes, rawFontWeights };

export const appShellContainerName = createContainer();

export const vars = createGlobalTheme(":root", {
  font: {
    sans: '"Pretendard Variable", "Inter", -apple-system, BlinkMacSystemFont, sans-serif',
    // 앞의 고정폭 글꼴에는 한글이 없어, 한글은 Pretendard로 받는다.
    mono: '"JetBrains Mono", "SFMono-Regular", Consolas, ui-monospace, "Pretendard Variable", monospace',
  },
  fontSize: {
    micro: rawFontSizes.micro,
    ui: rawFontSizes.ui,
    body: rawFontSizes.body,
    subhead: rawFontSizes.subhead,
    title: rawFontSizes.title,
    heading: rawFontSizes.heading,
    display: rawFontSizes.display,
  },
  fontWeight: {
    regular: rawFontWeights.regular,
    medium: rawFontWeights.medium,
    semibold: rawFontWeights.semibold,
    bold: rawFontWeights.bold,
  },
  surface: {
    base: rawColors.surfaceBase,
    low: rawColors.surfaceLow,
    mid: rawColors.surfaceMid,
    high: rawColors.surfaceHigh,
    selected: rawColors.surfaceHigh,
    hud: rawColors.surfaceHud,
  },
  border: {
    subtle: rawColors.borderSubtle,
    grid: rawColors.borderGrid,
    strong: rawColors.borderStrong,
    control: rawColors.borderControl,
    positive: rawColors.borderPositive,
    warning: rawColors.borderWarning,
    negative: rawColors.borderNegative,
  },
  text: {
    primary: rawColors.textPrimary,
    secondary: rawColors.textSecondary,
    muted: rawColors.textMuted,
    disabled: rawColors.textDisabled,
  },
  color: {
    positive: rawColors.positive,
    positiveBg: rawColors.positiveBg,
    warning: rawColors.warning,
    warningBg: rawColors.warningBg,
    negative: rawColors.negative,
    negativeBg: rawColors.negativeBg,
    ctaBg: rawColors.ctaBg,
    ctaHover: rawColors.ctaHover,
    ctaFg: rawColors.ctaFg,
  },
  radius: {
    panel: "10px",
    card: "8px",
    control: "6px",
    badge: "4px",
  },
  minTargetSize: "24px",
});

export const minTargetSize = style({
  minWidth: vars.minTargetSize,
  minHeight: vars.minTargetSize,
});

export const negativeMutedColor = rawColors.negativeMuted;

export const cornerBrackets = recipe({
  base: {
    position: "relative",
    selectors: {
      "&::before, &::after": {
        content: '""',
        position: "absolute",
        width: "6px",
        height: "6px",
        pointerEvents: "none",
        zIndex: 2,
      },
      "&::before": {
        top: "-1px",
        left: "-1px",
      },
      "&::after": {
        right: "-1px",
        bottom: "-1px",
      },
    },
  },
  variants: {
    tone: {
      default: {
        selectors: {
          "&::before": {
            borderTop: `1.5px solid ${vars.text.primary}`,
            borderLeft: `1.5px solid ${vars.text.primary}`,
          },
          "&::after": {
            borderRight: `1.5px solid ${vars.text.primary}`,
            borderBottom: `1.5px solid ${vars.text.primary}`,
          },
        },
      },
      negative: {
        selectors: {
          "&::before": {
            borderTop: `1.5px solid ${vars.color.negative}`,
            borderLeft: `1.5px solid ${vars.color.negative}`,
          },
          "&::after": {
            borderRight: `1.5px solid ${vars.color.negative}`,
            borderBottom: `1.5px solid ${vars.color.negative}`,
          },
        },
      },
      none: {
        selectors: {
          "&::before, &::after": {
            display: "none",
          },
        },
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});

export const page = style({
  display: "flex",
  flexDirection: "column",
  flex: 1,
  alignItems: "flex-start",
  justifyContent: "flex-start",
  position: "relative",
  width: "100%",
  height: "100%",
  minHeight: 0,
  paddingBottom: "78px",
  backgroundColor: vars.surface.base,
});

export const inheritMotionDiv = style({
  width: "100%",
});

export const fieldWidget = recipe({
  base: {
    display: "flex",
    position: "relative",
    width: "100%",
    height: "100%",
    backgroundColor: vars.surface.hud,
    boxSizing: "border-box",
    flexDirection: "column",
    justifyContent: "center",
    padding: "14px 16px",
    backdropFilter: "blur(12px)",
    borderRadius: vars.radius.control,
    color: vars.text.primary,
  },
  variants: {
    tone: {
      default: {
        border: "1px solid rgba(255, 255, 255, 0.12)",
      },
    },
  },
  defaultVariants: {
    tone: "default",
  },
});
