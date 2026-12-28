import {
  type BattleLog,
  getCatalogItemById,
  getCatalogItemByName,
  type PlayerState,
  STAT_LABELS,
} from "@webgame/types";
import { Fragment, useMemo } from "react";

import {
  buildCombatSummary,
  type CombatantSummary,
  type CombatOutcome,
} from "@/utils/combatSummary";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";

import * as styles from "./CombatSummaryOverlay.css";

interface CombatSummaryOverlayProps {
  battleLog: BattleLog;
  characterId?: string;
  onDismiss: () => void;
}

const OUTCOME_LABELS: Record<CombatOutcome, string> = {
  VICTORY: "교전 승리",
  DEFEAT: "교전 패배",
  DRAW: "교전 무승부",
  RETREAT: "퇴각 완료",
};

function formatDps(dps: number): string {
  return dps > 0 ? dps.toFixed(1) : "0.0";
}

function formatMetric(value: number): string {
  return value > 0 ? String(value) : "-";
}

export function CombatSummaryOverlay({
  battleLog,
  characterId,
  onDismiss,
}: CombatSummaryOverlayProps) {
  const { onInspectSlot } = useSlotInteraction();
  const summary = useMemo(
    () => buildCombatSummary(battleLog, characterId),
    [battleLog, characterId],
  );

  const inspectWeapon = (
    ownerId: string,
    ownerName: string,
    slotIndex: number,
    weapon: NonNullable<PlayerState["weapons"][number]>,
  ) => {
    const catalogItem =
      getCatalogItemById(weapon.id) ?? getCatalogItemByName(weapon.name);
    onInspectSlot?.({
      source: "combatant",
      index: slotIndex,
      ownerName,
      weaponData: weapon,
      item: {
        id: `${ownerId}-slot-${slotIndex}`,
        masterId: catalogItem?.id ?? weapon.id,
        name: weapon.name,
        iconKey: catalogItem?.iconKey,
        weight: weapon.weight ?? catalogItem?.weight ?? 0,
        value: catalogItem?.value ?? 0,
      },
    });
  };

  const renderStatsSection = (combatant: CombatantSummary, heading: string) => (
    <section key={combatant.id} className={styles.section}>
      <div className={styles.sectionHeader}>
        <h3 className={styles.sectionTitle}>{heading}</h3>
        <span className={styles.sectionMeta}>
          {STAT_LABELS.hp} {combatant.finalHp}/{combatant.maxHp}
        </span>
      </div>
      {combatant.items.length > 0 ? (
        <div className={styles.statsGrid} role="table" aria-label={heading}>
          <div
            className={styles.statsHeaderCell({ align: "left" })}
            role="columnheader"
          >
            아이템
          </div>
          <div
            className={styles.statsHeaderCell({ align: "right" })}
            role="columnheader"
          >
            {STAT_LABELS.damage}
          </div>
          <div
            className={styles.statsHeaderCell({ align: "right" })}
            role="columnheader"
          >
            DPS
          </div>
          <div
            className={styles.statsHeaderCell({ align: "right" })}
            role="columnheader"
          >
            {STAT_LABELS.shield}
          </div>
          <div
            className={styles.statsHeaderCell({ align: "right" })}
            role="columnheader"
          >
            회복
          </div>

          {combatant.items.map((row) => (
            <Fragment key={`${combatant.id}-${row.key}`}>
              <div className={styles.statsNameCell} role="cell">
                {row.isGene && <span className={styles.geneTag}>유전자</span>}
                {row.weaponData && row.slotIndex !== null && onInspectSlot ? (
                  <button
                    type="button"
                    className={styles.inspectableItemButton}
                    onClick={() =>
                      inspectWeapon(
                        combatant.id,
                        combatant.name,
                        row.slotIndex!,
                        row.weaponData!,
                      )
                    }
                  >
                    {row.name}
                  </button>
                ) : (
                  <span className={styles.staticItemName}>{row.name}</span>
                )}
              </div>
              <div
                className={styles.statsNumberCell({
                  tone: row.damage > 0 ? "neutral" : "muted",
                })}
                role="cell"
              >
                {formatMetric(row.damage)}
              </div>
              <div
                className={styles.statsNumberCell({
                  tone: row.dps > 0 ? "neutral" : "muted",
                })}
                role="cell"
              >
                {row.damage > 0 ? formatDps(row.dps) : "-"}
              </div>
              <div
                className={styles.statsNumberCell({
                  tone: row.shield > 0 ? "positive" : "muted",
                })}
                role="cell"
              >
                {formatMetric(row.shield)}
              </div>
              <div
                className={styles.statsNumberCell({
                  tone: row.heal > 0 ? "positive" : "muted",
                })}
                role="cell"
              >
                {formatMetric(row.heal)}
              </div>
            </Fragment>
          ))}
        </div>
      ) : (
        <p className={styles.emptyText}>기록된 장비 통계 없음</p>
      )}
    </section>
  );

  const primaryOpponent = summary.opponents[0];
  const ctaLabel = summary.playerDied ? "탐사 결과 확인" : "전술 지도로 복귀";

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="combat-summary-title"
    >
      <div className={styles.panel}>
        <header className={styles.header}>
          <div className={styles.headerMeta}>
            <span className={styles.reportCode}>
              COMBAT REPORT // {summary.encounterLabel}
            </span>
            <div className={styles.outcomeRow}>
              <h2
                id="combat-summary-title"
                className={styles.outcomeTitle({ outcome: summary.outcome })}
              >
                {OUTCOME_LABELS[summary.outcome]}
              </h2>
            </div>
          </div>
          <span className={styles.durationBadge}>
            T{String(summary.durationTicks).padStart(2, "0")} ·{" "}
            {summary.durationTicks}초
          </span>
        </header>

        <div className={styles.body}>
          {summary.player && (
            <div className={styles.kpiGrid}>
              <div className={styles.kpiCell}>
                <span className={styles.kpiLabel}>총 {STAT_LABELS.damage}</span>
                <span className={styles.kpiValue({ tone: "neutral" })}>
                  {summary.player.totalDamage}
                </span>
              </div>
              <div className={styles.kpiCell}>
                <span className={styles.kpiLabel}>평균 DPS</span>
                <span className={styles.kpiValue({ tone: "neutral" })}>
                  {formatDps(summary.player.totalDps)}
                </span>
              </div>
              <div className={styles.kpiCell}>
                <span className={styles.kpiLabel}>{STAT_LABELS.shield}</span>
                <span
                  className={styles.kpiValue({
                    tone:
                      summary.player.totalShield > 0 ? "positive" : "neutral",
                  })}
                >
                  {summary.player.totalShield}
                </span>
              </div>
              <div className={styles.kpiCell}>
                <span className={styles.kpiLabel}>회복</span>
                <span
                  className={styles.kpiValue({
                    tone: summary.player.totalHeal > 0 ? "positive" : "neutral",
                  })}
                >
                  {summary.player.totalHeal}
                </span>
              </div>
            </div>
          )}

          {summary.primaryDeath && (
            <div
              className={styles.deathBanner({
                danger: summary.primaryDeath.isPlayerVictim,
              })}
            >
              <div className={styles.deathBannerHeader}>
                <span
                  className={styles.deathBannerLabel({
                    danger: summary.primaryDeath.isPlayerVictim,
                  })}
                >
                  {summary.primaryDeath.isPlayerVictim
                    ? "치명타 원인"
                    : `결정타 · ${summary.primaryDeath.victimName}`}
                </span>
                <span className={styles.deathTick}>
                  T{String(summary.primaryDeath.timestamp).padStart(2, "0")}
                </span>
              </div>
              <div className={styles.deathDetailRow}>
                <span className={styles.deathDetailText}>
                  {summary.primaryDeath.label}
                </span>
                {summary.primaryDeath.amount !== undefined && (
                  <span className={styles.deathAmount}>
                    -{summary.primaryDeath.amount}
                  </span>
                )}
              </div>
            </div>
          )}

          {summary.opponents.length > 0 && (
            <section className={styles.section}>
              <div className={styles.sectionHeader}>
                <h3 className={styles.sectionTitle}>
                  상대 무장
                  {primaryOpponent ? ` · ${primaryOpponent.name}` : ""}
                </h3>
                <span className={styles.sectionMeta}>상세 조회 가능</span>
              </div>
              {summary.opponents.some(
                (opponent) => opponent.equippedWeapons.length > 0,
              ) ? (
                <div className={styles.weaponChipList}>
                  {summary.opponents.flatMap((opponent) =>
                    opponent.equippedWeapons.map(({ slotIndex, weapon }) => (
                      <button
                        key={`${opponent.id}-loadout-${slotIndex}`}
                        type="button"
                        className={styles.weaponChip}
                        onClick={() =>
                          inspectWeapon(
                            opponent.id,
                            opponent.name,
                            slotIndex,
                            weapon,
                          )
                        }
                      >
                        <span className={styles.weaponChipSlot}>
                          {String(slotIndex + 1).padStart(2, "0")}
                        </span>
                        <span>{weapon.name}</span>
                      </button>
                    )),
                  )}
                </div>
              ) : (
                <p className={styles.emptyText}>장착된 상대 무장 없음</p>
              )}
            </section>
          )}

          {summary.player &&
            renderStatsSection(
              summary.player,
              `내 무장 통계 · ${summary.player.name}`,
            )}

          {summary.opponents.map((opponent) =>
            renderStatsSection(opponent, `상대 무장 통계 · ${opponent.name}`),
          )}
        </div>

        <footer className={styles.footer}>
          <button
            type="button"
            className={styles.primaryCta}
            onClick={onDismiss}
          >
            {ctaLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
