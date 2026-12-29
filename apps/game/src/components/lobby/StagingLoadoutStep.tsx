import { useMemo } from "react";

import {
  LoadoutEditor,
  type StashRecovery,
} from "@/components/lobby/LoadoutEditor";
import * as styles from "@/routes/base/staging.css";
import { useBaseRecovery } from "@/utils/hooks/useBaseRecovery";
import { type CharacterData } from "@/utils/hooks/useGetCharacter";
import { type StashItemResponse } from "@/utils/hooks/useGetStash";
import {
  applyConsumableUseToDraft,
  mergeRecoveredIntoStash,
} from "@/utils/loadoutDraft";
import type { StagingLoadoutDraft } from "@/utils/stagingDraft";
import { evaluateStagingReadiness } from "@/utils/stagingReadiness";
import { formatFoodBuffLabel, STAT_LABELS } from "@/utils/uiCopy";

interface StagingStep2VitalsProps {
  character: CharacterData["raw"];
  entryDelayLabel: string;
}

function StagingStep2Vitals({
  character,
  entryDelayLabel,
}: StagingStep2VitalsProps) {
  const liveRecovery = useBaseRecovery(character);
  const readiness = useMemo(
    () =>
      evaluateStagingReadiness({
        character,
        liveHp: liveRecovery.hp,
        liveFatigue: liveRecovery.fatigue,
      }),
    [character, liveRecovery.hp, liveRecovery.fatigue],
  );
  const activeFoodBuffLabel = formatFoodBuffLabel(character.activeFoodBuff);

  return (
    <div className={styles.vitalsPanel} aria-label="생존자 출격 상태">
      <div className={styles.vitalsGrid}>
        <div className={styles.vitalCell}>
          <span className={styles.vitalLabel}>{STAT_LABELS.hp}</span>
          <span
            className={styles.vitalValue({
              tone: liveRecovery.hp < character.maxHp ? "negative" : "positive",
            })}
          >
            {liveRecovery.hp}/{character.maxHp}
          </span>
        </div>
        <div className={styles.vitalCell}>
          <span className={styles.vitalLabel}>{STAT_LABELS.fatigue}</span>
          <span
            className={styles.vitalValue({
              tone: readiness.warnings.some((w) => w.code === "LOW_FATIGUE")
                ? "negative"
                : "positive",
            })}
          >
            {liveRecovery.fatigue}/{character.maxFatigue}
          </span>
        </div>
        <div className={styles.vitalCell}>
          <span className={styles.vitalLabel}>소모품</span>
          <span
            className={styles.vitalValue({
              tone: readiness.consumableCount === 0 ? "negative" : "default",
            })}
          >
            {readiness.consumableCount}개
          </span>
        </div>
        <div className={styles.vitalCell}>
          <span className={styles.vitalLabel}>투입 지연</span>
          <span className={styles.vitalValue({ tone: "default" })}>
            +{entryDelayLabel}
          </span>
        </div>
      </div>
      {activeFoodBuffLabel && (
        <div className={styles.vitalBuffRow}>
          <span>식량 효과 활성</span>
          <span>{activeFoodBuffLabel}</span>
        </div>
      )}
    </div>
  );
}

export interface StagingLoadoutStepProps {
  character: CharacterData["raw"];
  entryDelayLabel: string;
  characterData: CharacterData | undefined;
  isLoading: boolean;
  isStashLoading: boolean;
  stash: StashItemResponse[];
  stashRecovery?: StashRecovery;
  disabled: boolean;
  onSetDraft: (nextDraft: StagingLoadoutDraft) => void;
  onUpdateDraft: (
    updater: (
      current: StagingLoadoutDraft | undefined,
    ) => StagingLoadoutDraft | undefined,
  ) => void;
}

export default function StagingLoadoutStep({
  character,
  entryDelayLabel,
  characterData,
  isLoading,
  isStashLoading,
  stash,
  stashRecovery,
  disabled,
  onSetDraft,
  onUpdateDraft,
}: StagingLoadoutStepProps) {
  return (
    <div className={styles.contentArea}>
      <StagingStep2Vitals
        character={character}
        entryDelayLabel={entryDelayLabel}
      />
      <LoadoutEditor
        characterData={characterData}
        isLoading={isLoading}
        isStashLoading={isStashLoading}
        stash={stash}
        stashRecovery={stashRecovery}
        disabled={disabled}
        commitMode="deferred"
        onDraftChange={(nextCharacterData, nextStash) => {
          onSetDraft({
            characterData: nextCharacterData,
            stash: nextStash,
          });
        }}
        onRecoveredToStash={(recoveredItems) => {
          onUpdateDraft(
            (current) =>
              current && {
                ...current,
                stash: mergeRecoveredIntoStash(
                  current.stash,
                  current.characterData.raw.userId,
                  recoveredItems,
                ),
              },
          );
        }}
        onConsumableUsed={({ source, weaponMasterId, slotIndex, result }) => {
          onUpdateDraft((current) => {
            if (!current) return current;
            return applyConsumableUseToDraft(
              current.characterData,
              current.stash,
              {
                source,
                weaponMasterId,
                slotIndex,
                result,
              },
            );
          });
        }}
      />
    </div>
  );
}
