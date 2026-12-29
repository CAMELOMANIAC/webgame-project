import { style } from "@vanilla-extract/css";

export const pageTransition = style({
  transition: "padding-bottom 450ms cubic-bezier(0.4, 0, 0.2, 1)",
  "@media": {
    "(prefers-reduced-motion: reduce)": { transition: "none" },
  },
});

export const fieldPanels = style({
  position: "relative",
  zIndex: 1,
  display: "grid",
  // 가방 칸이 좁은 화면보다 넓어도 다른 패널까지 밀려나지 않게 한다.
  gridTemplateColumns: "minmax(0, 1fr)",
  gridTemplateRows: "auto minmax(0, 1fr) auto minmax(0, 0fr)",
  flex: 1,
  minHeight: 0,
  width: "100%",
  pointerEvents: "none",
  transition: "grid-template-rows 450ms cubic-bezier(0.4, 0, 0.2, 1)",
  selectors: {
    '&[data-backpack="true"]': {
      gridTemplateRows: "auto minmax(0, 0fr) auto minmax(0, 1fr)",
    },
  },
  "@media": {
    "(prefers-reduced-motion: reduce)": { transition: "none" },
  },
});

export const backpackBackdrop = style({
  position: "absolute",
  inset: 0,
  zIndex: 0,
  backgroundColor: "rgba(12, 12, 15, 0.92)",
});

// 가방을 여닫아도 전리품 창은 맨 위 제자리를 지키고 아래 패널만 움직인다.
export const fieldLoot = style({
  gridRow: 1,
  minHeight: 0,
  pointerEvents: "auto",
  boxSizing: "border-box",
  padding: "16px 16px 0",
  // 가방을 열 때 능력치 카드가 이 창 뒤로 지나가게 한다.
  position: "relative",
  zIndex: 1,
});

export const fieldStatus = style({
  display: "flex",
  flexDirection: "column",
  justifyContent: "flex-end",
});

export const fieldHeader = style({
  gridRow: 2,
  minHeight: 0,
  position: "relative",
});

export const fieldInfo = style({
  gridRow: 3,
  pointerEvents: "auto",
});

export const backpackPanel = style({
  gridRow: 4,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  pointerEvents: "auto",
});
