import { useMemo } from "react";

import { resolveSurvivorPortrait } from "@/assets/survivorPortraits";
import { SurvivorPortraitFallback } from "@/components/common/SurvivorPortraitFallback";
import * as cardStyles from "@/components/lobby/CharacterCollection.css";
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

interface StagingSurvivorCardProps {
  character: CharacterData["raw"];
  entryDelayLabel: string;
}

function StagingSurvivorCard({
  character,
  entryDelayLabel,
}: StagingSurvivorCardProps) {
  const liveRecovery = useBaseRecovery(character);
  const warningCodes = useMemo(
    () =>
      evaluateStagingReadiness({
        character,
        liveHp: liveRecovery.hp,
        liveFatigue: liveRecovery.fatigue,
      }).warnings.map((warning) => warning.code),
    [character, liveRecovery.hp, liveRecovery.fatigue],
  );
  const portrait = resolveSurvivorPortrait(character);
  const activeFoodBuffLabel = formatFoodBuffLabel(character.activeFoodBuff);

  return (
    <section className={styles.survivorCard} aria-label="준비 중인 생존자">
      <div className={cardStyles.portraitLayer} aria-hidden="true">
        <div className={cardStyles.portraitWrap({ expanded: true })}>
          {portrait.kind === "image" ? (
            <img
              src={portrait.src}
              alt=""
              className={cardStyles.portraitImage({ state: "selected" })}
            />
          ) : (
            <SurvivorPortraitFallback
              monogram={portrait.monogram}
              code={portrait.code}
              variantKey={portrait.variantKey}
              tone="dark"
              state="selected"
            />
          )}
        </div>
      </div>
      <div className={cardStyles.cardContent({ expanded: true })}>
        <strong className={cardStyles.cardName}>
          {character.displayName || "생존자"}
        </strong>
        <div className={cardStyles.statBlock({ expanded: true })}>
          <span
            className={
              warningCodes.includes("INJURED")
                ? cardStyles.statHpCritical
                : undefined
            }
          >
            {STAT_LABELS.hp} {liveRecovery.hp}/{character.maxHp}
          </span>
          <span
            className={
              warningCodes.includes("LOW_FATIGUE")
                ? cardStyles.statHpCritical
                : undefined
            }
          >
            {STAT_LABELS.fatigue} {liveRecovery.fatigue}/{character.maxFatigue}
          </span>
          <span>투입 지연 +{entryDelayLabel}</span>
          {activeFoodBuffLabel && (
            <span className={styles.survivorBuff}>{activeFoodBuffLabel}</span>
          )}
        </div>
      </div>
    </section>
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
      <StagingSurvivorCard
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
