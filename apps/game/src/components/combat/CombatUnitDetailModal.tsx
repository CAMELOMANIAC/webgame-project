import { STATUS_LABELS } from "@webgame/types";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect } from "react";

import {
  combatSheetRetreatHostAtom,
  selectedCombatantIdAtom,
} from "@/atoms/battleLayoutAtom";
import { combatUnitsByIdAtom } from "@/atoms/combatProjectionAtom";
import { CombatUnitWeaponSlots } from "@/components/combat/CombatUnitWeaponSlots";
import { BottomSheetDialog } from "@/components/common/BottomSheetDialog";

import * as styles from "./CombatUnitDetailModal.css";

interface CombatUnitDetailModalProps {
  isCombat: boolean;
}

export function CombatUnitDetailModal({
  isCombat,
}: CombatUnitDetailModalProps) {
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

  return (
    <BottomSheetDialog
      open={isOpen}
      renderContent={isOpen}
      onClose={handleClose}
      maxHeight="large"
      backdrop="subtle"
      surface="transparent"
      showDragHandle
      headerDivider
      title={selectedUnit?.name}
      closeLabel="무장 시트 닫기"
      topSlot={<div ref={setRetreatHost} className={styles.retreatHost} />}
    >
      {selectedUnit && (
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
      )}
    </BottomSheetDialog>
  );
}
