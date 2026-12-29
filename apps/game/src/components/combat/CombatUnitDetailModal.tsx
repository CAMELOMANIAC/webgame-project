import { STATUS_LABELS } from "@webgame/types";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useId, useRef } from "react";
import { RiCloseLine } from "react-icons/ri";

import {
  combatSheetRetreatHostAtom,
  selectedCombatantIdAtom,
} from "@/atoms/battleLayoutAtom";
import { combatUnitsByIdAtom } from "@/atoms/combatProjectionAtom";
import { CombatUnitWeaponSlots } from "@/components/combat/CombatUnitWeaponSlots";

import * as styles from "./CombatUnitDetailModal.css";

interface CombatUnitDetailModalProps {
  isCombat: boolean;
}

export function CombatUnitDetailModal({
  isCombat,
}: CombatUnitDetailModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [selectedCombatantId, setSelectedCombatantId] = useAtom(
    selectedCombatantIdAtom,
  );
  const unitsById = useAtomValue(combatUnitsByIdAtom);
  const setRetreatHost = useSetAtom(combatSheetRetreatHostAtom);
  const selectedUnit =
    isCombat && selectedCombatantId
      ? (unitsById.get(selectedCombatantId) ?? null)
      : null;
  const isOpen = selectedUnit !== null;

  const handleClose = useCallback(() => {
    setSelectedCombatantId(null);
  }, [setSelectedCombatantId]);

  useEffect(() => {
    if (!isCombat && selectedCombatantId !== null) {
      setSelectedCombatantId(null);
    }
  }, [isCombat, selectedCombatantId, setSelectedCombatantId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return;
    }

    if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const rect = dialog.getBoundingClientRect();
      return (
        e.clientX < rect.left ||
        e.clientX > rect.right ||
        e.clientY < rect.top ||
        e.clientY > rect.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, []);

  const closedByAttrs = {
    closedby: "any",
  } as React.DialogHTMLAttributes<HTMLDialogElement>;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={styles.dialog}
      onClose={handleClose}
      onClick={(event) => {
        // 퇴각 버튼 주변의 빈 곳은 시트 바깥으로 본다.
        if (
          event.target instanceof Element &&
          !event.target.closest("button, [data-sheet-panel]")
        ) {
          dialogRef.current?.close();
        }
      }}
      {...closedByAttrs}
    >
      {selectedUnit && (
        <>
          <div ref={setRetreatHost} className={styles.retreatHost} />
          <div className={styles.panel} data-sheet-panel="">
            <div className={styles.dragHandleWrap} aria-hidden="true">
              <div className={styles.dragHandle} />
            </div>

            <header className={styles.header}>
              <h2 id={titleId} className={styles.title}>
                {selectedUnit.name}
              </h2>
              <button
                type="button"
                className={styles.closeButton}
                aria-label="무장 시트 닫기"
                onClick={() => dialogRef.current?.close()}
              >
                <RiCloseLine size={20} aria-hidden="true" />
              </button>
            </header>

            <div className={styles.body}>
              {selectedUnit.activeStatuses.length > 0 && (
                <div className={styles.chipList}>
                  {selectedUnit.activeStatuses.map(([statusId, count]) => (
                    <span
                      key={statusId}
                      className={styles.statusChip({ status: statusId })}
                    >
                      {STATUS_LABELS[statusId]} {count}
                    </span>
                  ))}
                </div>
              )}
              <CombatUnitWeaponSlots unit={selectedUnit} />
            </div>
          </div>
        </>
      )}
    </dialog>
  );
}
