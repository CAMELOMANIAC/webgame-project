import { globalStyle } from "@vanilla-extract/css";
import { recipe } from "@vanilla-extract/recipes";

export const topLayout = recipe({
  base: {
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-start",
    flex: 1,
    width: "100%",
    height: "100%",
    minHeight: 0,
  },
  variants: {
    combat: {
      false: {
        gap: "12px",
        padding: "16px 16px 12px",
      },
      true: {
        gap: "6px",
        padding: "8px 8px 0",
      },
    },
  },
  defaultVariants: {
    combat: false,
  },
});

globalStyle(`${topLayout.classNames.base} > *`, { pointerEvents: "auto" });
