import { globalStyle } from "@vanilla-extract/css";

import { vars } from "./theme.css";

globalStyle("*, *::before, *::after", {
  boxSizing: "border-box",
});

globalStyle("html", {
  margin: 0,
  padding: 0,
  boxSizing: "border-box",
  backgroundColor: vars.surface.base,
  fontFamily: vars.font.sans,
  fontSize: vars.fontSize.title,
  color: vars.text.primary,
  WebkitFontSmoothing: "antialiased",
  MozOsxFontSmoothing: "grayscale",
});

globalStyle("body", {
  width: "100%",
  maxWidth: "390px",
  height: "100%",
  display: "flex",
  justifyContent: "center",
  alignItems: "center",
  margin: "auto",
  backgroundColor: vars.surface.base,
  borderRight: `1px solid ${vars.border.subtle}`,
  borderLeft: `1px solid ${vars.border.subtle}`,
  flexDirection: "column",
  fontSize: vars.fontSize.title,
});

globalStyle("#root", {
  width: "100%",
  height: "100vh",
  display: "flex",
  flexGrow: 1,
  flexDirection: "column",
});

globalStyle("button", {
  border: "none",
  background: "none",
  padding: 0,
  margin: 0,
  boxShadow: "none",
  font: "inherit",
  color: "inherit",
  cursor: "pointer",
  appearance: "none",
});

globalStyle("button:focus-visible", {
  outline: `2px solid ${vars.text.primary}`,
  outlineOffset: "2px",
});

globalStyle("p", {
  margin: 0,
});

globalStyle("ul, ol", {
  listStyle: "none",
  padding: 0,
  margin: 0,
});

globalStyle("a", {
  textDecoration: "none",
  color: "inherit",
});
