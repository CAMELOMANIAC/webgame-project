import { useDroppable } from "@dnd-kit/core";
import type { ReactNode } from "react";

import * as styles from "./PendingLootPanel.css";

export const FIELD_BACKPACK_DROP_ID = "field-backpack-drop";

interface BackpackDropAreaProps {
  enabled: boolean;
  children: ReactNode;
}

/** 칸 사이 빈틈에 놓아도 전리품이 가방에 들어가게 가방 전체를 받는 영역으로 둔다. */
export function BackpackDropArea({ enabled, children }: BackpackDropAreaProps) {
  const { setNodeRef } = useDroppable({
    id: FIELD_BACKPACK_DROP_ID,
    disabled: !enabled,
  });

  return (
    <div ref={setNodeRef} className={styles.backpackDropArea}>
      {children}
    </div>
  );
}
