import { type ReactNode, useMemo } from "react";

import {
  SlotInteractionContext,
  type SlotInteractionContextValue,
} from "@/utils/hooks/useSlotInteraction";

export function SlotInteractionProvider({
  onInspectSlot,
  isClickSuppressed,
  children,
}: SlotInteractionContextValue & { children: ReactNode }) {
  const value = useMemo(
    () => ({ onInspectSlot, isClickSuppressed }),
    [onInspectSlot, isClickSuppressed],
  );

  return (
    <SlotInteractionContext.Provider value={value}>
      {children}
    </SlotInteractionContext.Provider>
  );
}
