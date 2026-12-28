import { calculateLiveBaseRecovery } from "@webgame/types";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";

import { resolveSurvivorPortrait } from "@/assets/survivorPortraits";
import { pendingNavigationAtom } from "@/atoms/pendingNavigationAtom";
import { SurvivorPortraitFallback } from "@/components/common/SurvivorPortraitFallback";
import { useRecoveryClock } from "@/utils/hooks/useBaseRecovery";
import {
  useCharacterCollectionActions,
  useCharacterRoster,
} from "@/utils/hooks/useCharacterCollection";
import { useQueryErrorToast } from "@/utils/hooks/useQueryErrorToast";
import { STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./CharacterCollection.css";

export default function CharacterCollection({
  readOnly = false,
  title = "탐사 가능 인원",
  commitMode = "immediate",
  disabled = false,
  layout = "vertical",
  selectedCharacterId,
  onSelectCharacter,
}: {
  readOnly?: boolean;
  title?: string;
  commitMode?: "immediate" | "deferred";
  disabled?: boolean;
  layout?: "vertical" | "horizontal";
  selectedCharacterId?: string | null;
  onSelectCharacter?: (characterId: string) => void;
}) {
  const roster = useCharacterRoster();
  const { select } = useCharacterCollectionActions();
  const pending = useAtomValue(pendingNavigationAtom);
  const characters = roster.data?.characters ?? [];
  const [responseAtMs, setResponseAtMs] = useState(() => Date.now());
  useEffect(() => {
    setResponseAtMs(Date.now());
  }, [roster.dataUpdatedAt]);
  const hasRecovering = characters.some(
    (character) =>
      !character.isRaiding &&
      Boolean(character.returnedAt) &&
      (character.hp < character.maxHp ||
        character.fatigue < character.maxFatigue),
  );
  const nowMs = useRecoveryClock(hasRecovering, 1000);
  const elapsedSinceResponseMs = Math.max(0, nowMs - responseAtMs);
  const activeSelectedCharacterId =
    selectedCharacterId !== undefined
      ? selectedCharacterId
      : roster.data?.selectedCharacterId;
  const locked =
    disabled ||
    select.isPending ||
    characters.some(
      (character) =>
        character.isRaiding ||
        Object.values(pending).some(
          (entry) => entry.params.characterId === character.id,
        ),
    );
  useQueryErrorToast(roster.error, {
    key: "character-roster-error",
    onRetry: () => void roster.refetch(),
  });
  const Card = readOnly ? "div" : "button";

  if (layout === "horizontal") {
    return (
      <section className={styles.horizontalCollection} aria-label={title}>
        <div className={styles.collectionHeader}>
          <h2 className={styles.horizontalTitle}>
            {title} · {characters.length}
          </h2>
        </div>
        {roster.isPending ? (
          <p className={styles.description}>목록을 불러오는 중입니다.</p>
        ) : (
          <div
            className={styles.horizontalStrip}
            {...(!readOnly && {
              role: "radiogroup" as const,
              "aria-label": title,
            })}
          >
            {characters.map((character) => {
              const isSelected = activeSelectedCharacterId === character.id;
              const cardState = character.isRaiding
                ? "raiding"
                : isSelected
                  ? "selected"
                  : "idle";
              const live = calculateLiveBaseRecovery({
                hp: character.hp,
                maxHp: character.maxHp,
                fatigue: character.fatigue,
                maxFatigue: character.maxFatigue,
                isRaiding: character.isRaiding,
                returnedAt: character.returnedAt,
                serverTime: character.serverTime,
                elapsedSinceResponseMs,
              });
              const isCriticalHp = live.hp <= character.maxHp * 0.3;
              const statsTone = isCriticalHp
                ? "critical"
                : isSelected
                  ? "selected"
                  : "idle";
              return (
                <Card
                  key={character.id}
                  className={styles.horizontalCard({
                    state: cardState,
                    readOnly,
                  })}
                  {...(!readOnly && {
                    type: "button" as const,
                    role: "radio" as const,
                    "aria-checked": isSelected,
                    disabled: locked || isSelected,
                    onClick: () => {
                      if (commitMode === "deferred") {
                        onSelectCharacter?.(character.id);
                        return;
                      }
                      select.mutate(character.id);
                    },
                  })}
                >
                  <div className={styles.horizontalNameRow}>
                    <strong
                      className={styles.horizontalCardName({
                        selected: isSelected,
                      })}
                    >
                      {character.displayName ??
                        character.variant?.definition?.name ??
                        "생존자"}
                    </strong>
                    {live.hp <= 0 && (
                      <span className={styles.recoveryBadge}>회복 필요</span>
                    )}
                  </div>
                  <div className={styles.horizontalStats({ tone: statsTone })}>
                    <span>
                      {STAT_LABELS.hp} {live.hp}/{character.maxHp}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {STAT_LABELS.weight} {character.weight}/
                      {character.maxWeight}kg
                    </span>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    );
  }
  return (
    <section className={styles.collection} aria-label={title}>
      <div className={styles.collectionHeader}>
        <h2 className={styles.title}>
          {title} · {characters.length}
        </h2>
      </div>
      {roster.isPending && (
        <p className={styles.description}>목록을 불러오는 중입니다.</p>
      )}
      <div
        className={styles.list}
        {...(!readOnly && {
          role: "radiogroup" as const,
          "aria-label": title,
        })}
      >
        {characters.map((character) => {
          const isSelected = activeSelectedCharacterId === character.id;
          const cardState = character.isRaiding
            ? "raiding"
            : isSelected
              ? "selected"
              : "idle";
          const isExpanded = cardState === "selected";
          const live = calculateLiveBaseRecovery({
            hp: character.hp,
            maxHp: character.maxHp,
            fatigue: character.fatigue,
            maxFatigue: character.maxFatigue,
            isRaiding: character.isRaiding,
            returnedAt: character.returnedAt,
            serverTime: character.serverTime,
            elapsedSinceResponseMs,
          });
          const portrait = resolveSurvivorPortrait(character);
          return (
            <Card
              key={character.id}
              className={styles.characterButton({ state: cardState, readOnly })}
              {...(!readOnly && {
                type: "button" as const,
                role: "radio" as const,
                "aria-checked": isSelected,
                disabled: locked || isSelected,
                onClick: () => {
                  if (commitMode === "deferred") {
                    onSelectCharacter?.(character.id);
                    return;
                  }
                  select.mutate(character.id);
                },
              })}
            >
              <div className={styles.portraitLayer} aria-hidden="true">
                <div className={styles.portraitWrap({ expanded: isExpanded })}>
                  {portrait.kind === "image" ? (
                    <img
                      src={portrait.src}
                      alt=""
                      className={styles.portraitImage({ state: cardState })}
                    />
                  ) : (
                    <SurvivorPortraitFallback
                      monogram={portrait.monogram}
                      code={portrait.code}
                      variantKey={portrait.variantKey}
                      tone="dark"
                      state={cardState}
                      compact={!isExpanded}
                    />
                  )}
                </div>
              </div>
              <div
                className={styles.cardContent({
                  expanded: isExpanded,
                  readOnly,
                })}
              >
                {!readOnly && (
                  <span
                    className={styles.radioIndicator({
                      state: cardState,
                      expanded: isExpanded,
                    })}
                    aria-hidden="true"
                  />
                )}
                <div className={styles.nameRow}>
                  <strong className={styles.cardName}>
                    {character.displayName ??
                      character.variant?.definition?.name ??
                      "생존자"}
                  </strong>
                  {live.hp <= 0 && (
                    <span className={styles.recoveryBadge}>회복 필요</span>
                  )}
                </div>
                <div className={styles.statBlock({ expanded: isExpanded })}>
                  <span
                    className={live.hp <= 0 ? styles.statHpCritical : undefined}
                  >
                    {STAT_LABELS.hp} {live.hp}/{character.maxHp}
                  </span>
                  <span
                    className={styles.statDivider({ expanded: isExpanded })}
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span>
                    {STAT_LABELS.fatigue} {live.fatigue}/{character.maxFatigue}
                  </span>
                  <span
                    className={styles.statDivider({ expanded: isExpanded })}
                    aria-hidden="true"
                  >
                    ·
                  </span>
                  <span className={styles.statWeight}>
                    {STAT_LABELS.weight} {character.weight}/
                    {character.maxWeight}kg
                  </span>
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
