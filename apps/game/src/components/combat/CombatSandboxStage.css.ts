import { style } from "@vanilla-extract/css";

export const stageContainer = style({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  overflow: "hidden",
});

export const canvasHost = style({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  cursor: "pointer",
});
