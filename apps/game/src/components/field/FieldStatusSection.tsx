import { useDroppable } from "@dnd-kit/core";
import { useAtomValue } from "jotai";
import { RiDeleteBinLine } from "react-icons/ri";

import { battleLogAtom } from "@/atoms/globalAtom";
import {
  isCombatAtom,
  isNavigatingAtom,
  navigationProgressAtom,
  shortestPathAtom,
  targetBuildingIdAtom,
} from "@/atoms/raidAtom";
import { RollingNumber } from "@/components/common/RollingValue";
import FieldCharacterInfo from "@/components/field/FieldCharacterInfo";
import { resolveFatigueStatus, resolveWeightStatus } from "@/utils/fieldStatus";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { estimateSpentFatigueAtProgress } from "@/utils/pathfinding";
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
  const isNavigating = useAtomValue(isNavigatingAtom);
  const navigationProgress = useAtomValue(navigationProgressAtom);
  const shortestPath = useAtomValue(shortestPathAtom);
  const targetBuildingId = useAtomValue(targetBuildingIdAtom);
  const { setNodeRef: setDiscardRef, isOver: isDiscardOver } = useDroppable({
    id: FIELD_DISCARD_DROP_ID,
    disabled: !discardMode,
  });
  const player = log?.initialState.players[0];
  const baseFatigue = data?.raw.fatigue ?? player?.fatigue;
  const maxFatigue = data?.raw.maxFatigue ?? player?.maxFatigue;
  const optimisticSpentFatigue =
    isNavigating && !log
      ? estimateSpentFatigueAtProgress(
          shortestPath,
          navigationProgress,
          shortestPath.length === 1 && targetBuildingId !== null,
        )
      : 0;
  const fatigue =
    baseFatigue !== undefined
      ? Math.max(0, baseFatigue - optimisticSpentFatigue)
      : undefined;
  const fatigueStatus = resolveFatigueStatus(fatigue, maxFatigue);
  const weight = data
    ? data.raw.equipment.reduce(
        (sum, item) => sum + (item.weaponMaster?.weight ?? 0),
        0,
      ) +
      data.raw.inventory.reduce(
        (sum, item) => sum + (item.weaponMaster?.weight ?? 0) * item.quantity,
        0,
      )
    : undefined;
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
        <div
          className={styles.compactWidget({ hidden: discardMode })}
          aria-hidden={discardMode}
        >
          <div className={styles.cellHeader}>
            <p className={styles.widgetLabel}>{STAT_LABELS.fatigue}</p>
            {fatigueStatus.badge && fatigueStatus.tone !== "default" && (
              <span
                className={styles.statusBadge({ tone: fatigueStatus.tone })}
              >
                {fatigueStatus.badge}
              </span>
            )}
          </div>
          <p
            className={styles.capacityText({
              tone: fatigueStatus.tone,
            })}
          >
            <RollingNumber value={fatigue} /> / {maxFatigue ?? "—"}
          </p>
        </div>
        <div
          className={styles.compactWidget({ hidden: discardMode })}
          aria-hidden={discardMode}
        >
          <div className={styles.cellHeader}>
            <p className={styles.widgetLabel}>WGT</p>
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
