import { style } from "@vanilla-extract/css";

import { appShellContainerName } from "@/styles/theme.css";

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
});
