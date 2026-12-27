export const rawColors = {
  surfaceBase: "#09090b",
  surfaceLow: "#0c0c0f",
  surfaceMid: "#101013",
  surfaceHigh: "#141418",
  surfaceHud: "rgba(16, 16, 19, 0.9)",
  borderSubtle: "rgba(255, 255, 255, 0.07)",
  borderGrid: "#27272a",
  borderStrong: "rgba(255, 255, 255, 0.16)",
  borderPositive: "rgba(133, 173, 255, 0.35)",
  borderNegative: "rgba(255, 113, 98, 0.35)",
  textPrimary: "#fafafa",
  textSecondary: "#a1a1aa",
  textMuted: "#71717a",
  textDisabled: "#52525b",
  positive: "#85adff",
  positiveBg: "rgba(133, 173, 255, 0.12)",
  negative: "#ff7162",
  negativeBg: "rgba(255, 113, 98, 0.14)",
  negativeMuted: "#843d37",
  ctaBg: "#fafafa",
  ctaHover: "#e4e4e7",
  ctaFg: "#09090b",
} as const;

export const pixiColors = {
  textPrimary: 0xfafafa,
  positive: 0x85adff,
  negative: 0xff7162,
  surfaceBase: 0x09090b,
} as const;

export const rawFontSizes = {
  micro: "11px",
  ui: "12px",
  body: "13px",
  subhead: "14px",
  title: "16px",
  heading: "20px",
  display: "24px",
} as const;

export const rawFontSizePx = {
  micro: 11,
  ui: 12,
  body: 13,
  subhead: 14,
  title: 16,
  heading: 20,
  display: 24,
} as const;

export const rawFontWeights = {
  regular: "400",
  medium: "500",
  semibold: "600",
  bold: "700",
} as const;
