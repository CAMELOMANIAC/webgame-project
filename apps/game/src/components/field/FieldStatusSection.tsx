import { useDroppable } from "@dnd-kit/core";
import { useAtomValue } from "jotai";
import { useMemo } from "react";
import { RiDeleteBinLine } from "react-icons/ri";

import { battleLogAtom } from "@/atoms/globalAtom";
import { isCombatAtom } from "@/atoms/raidAtom";
import { RollingNumber } from "@/components/common/RollingValue";
import FieldCharacterInfo from "@/components/field/FieldCharacterInfo";
import { FieldFatigueWidget } from "@/components/field/FieldFatigueWidget";
import { resolveWeightStatus } from "@/utils/fieldStatus";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./FieldStatusSection.css";

export const FIELD_DISCARD_DROP_ID = "field-discard-drop";

interface FieldStatusSectionProps {
  discardMode?: boolean;
}

const FieldStatusSection = ({
  discardMode = false,
}: FieldStatusSectionProps) => {
  const { data } = useGetCharacter();
  const log = useAtomValue(battleLogAtom);
  const isCombat = useAtomValue(isCombatAtom);
  const { setNodeRef: setDiscardRef, isOver: isDiscardOver } = useDroppable({
    id: FIELD_DISCARD_DROP_ID,
    disabled: !discardMode,
  });
  const player = log?.initialState.players[0];
  const baseFatigue = data?.raw.fatigue ?? player?.fatigue;
  const maxFatigue = data?.raw.maxFatigue ?? player?.maxFatigue;
  const equipment = data?.raw.equipment;
  const inventory = data?.raw.inventory;
  const weight = useMemo(() => {
    if (!equipment || !inventory) return undefined;
    return (
      equipment.reduce(
        (sum, item) => sum + (item.weaponMaster?.weight ?? 0),
        0,
      ) +
      inventory.reduce(
        (sum, item) => sum + (item.weaponMaster?.weight ?? 0) * item.quantity,
        0,
      )
    );
  }, [equipment, inventory]);
  const displayWeight = player?.weight ?? weight;
  const maxWeight = player?.maxWeight ?? data?.raw.maxWeight;
  const weightStatus = resolveWeightStatus(displayWeight, maxWeight);
  return (
    <section className={styles.statusSection({ combat: isCombat })}>
      <div className={styles.primaryCol}>
        <FieldCharacterInfo />
      </div>
      <div
        className={styles.sideCol({ combat: isCombat })}
        aria-hidden={isCombat}
      >
        <FieldFatigueWidget
          baseFatigue={baseFatigue}
          maxFatigue={maxFatigue}
          discardMode={discardMode}
        />
        <div
          className={styles.compactWidget({ hidden: discardMode })}
          aria-hidden={discardMode}
        >
          <div className={styles.cellHeader}>
            <p className={styles.widgetLabel}>{STAT_LABELS.weight}</p>
            {weightStatus.badge && weightStatus.tone !== "default" && (
              <span className={styles.statusBadge({ tone: weightStatus.tone })}>
                {weightStatus.badge}
              </span>
            )}
          </div>
          <p className={styles.capacityText({ tone: weightStatus.tone })}>
            <RollingNumber value={displayWeight} /> / {maxWeight ?? "—"} kg
          </p>
        </div>
        {discardMode && (
          <div
            ref={setDiscardRef}
            className={styles.discardWidget({ active: isDiscardOver })}
          >
            <RiDeleteBinLine size={20} aria-hidden="true" />
            <span className={styles.discardLabel}>아이템 버리기</span>
          </div>
        )}
      </div>
    </section>
  );
};

export default FieldStatusSection;
