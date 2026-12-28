import { style } from "@vanilla-extract/css";

import { vars } from "@/styles/theme.css";

export const recipeBrowserScroll = style({
  display: "flex",
  flexDirection: "column",
  maxHeight: "260px",
  overflowY: "auto",
  paddingRight: "2px",
  scrollbarWidth: "thin",
});

export const pinnedSummaryRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "8px",
  padding: "6px 8px",
  borderRadius: vars.radius.control,
  border: `1px solid ${vars.border.positive}`,
  backgroundColor: vars.color.positiveBg,
  fontSize: "12px",
});

export const pinnedSummaryText = style({
  fontFamily: vars.font.mono,
  fontSize: "11px",
  fontWeight: 600,
  fontVariantNumeric: "tabular-nums",
  color: vars.color.positive,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
});

export const unpinButton = style({
  flexShrink: 0,
  padding: "2px 6px",
  borderRadius: vars.radius.badge,
  border: `1px solid ${vars.border.strong}`,
  backgroundColor: vars.surface.mid,
  color: vars.text.secondary,
  fontSize: "11px",
  fontWeight: 600,
  cursor: "pointer",
  transition: "border-color 0.15s ease, color 0.15s ease",
  selectors: {
    "&:hover": {
      borderColor: vars.text.primary,
      color: vars.text.primary,
    },
  },
});
