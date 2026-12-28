import {
  type BattleEvent,
  getCatalogItemById,
  getCatalogItemByName,
  STATUS_LABELS,
} from "@webgame/types";
import { useAtom, useAtomValue } from "jotai";
import { useCallback, useEffect, useId, useMemo, useRef } from "react";
import { RiCloseLine } from "react-icons/ri";

import { selectedCombatantIdAtom } from "@/atoms/battleLayoutAtom";
import { combatUnitsByIdAtom } from "@/atoms/combatProjectionAtom";
import { displayEventsAtom } from "@/atoms/globalAtom";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";

import * as styles from "./CombatUnitDetailModal.css";

interface CombatUnitDetailModalProps {
  isCombat: boolean;
  characterId?: string;
}

export function CombatUnitDetailModal({
  isCombat,
  characterId,
}: CombatUnitDetailModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [selectedCombatantId, setSelectedCombatantId] = useAtom(
    selectedCombatantIdAtom,
  );
  const unitsById = useAtomValue(combatUnitsByIdAtom);
  const displayEvents = useAtomValue(displayEventsAtom);
  const { onInspectSlot } = useSlotInteraction();

  const selfPlayer = characterId
    ? unitsById.get(characterId)?.combatant
    : undefined;

  const selectedUnit = useMemo(() => {
    if (!isCombat || !selectedCombatantId) return null;
    const unit = unitsById.get(selectedCombatantId);
    if (!unit) return null;

    const activeAttackSlot = displayEvents.find(
      (e): e is BattleEvent & { type: "ATTACK" } =>
        e.type === "ATTACK" && e.actorId === unit.id,
    )?.weaponIndex;

    const isAlly = Boolean(
      (selfPlayer && unit.teamId === selfPlayer.teamId) ||
      unit.combatant.summonerId === characterId,
    );
    const isSummon = Boolean(unit.combatant.summonerId);

    const castingWeapons = unit.equippedWeapons.filter(({ slotIndex }) =>
      unit.castingSlots.has(slotIndex),
    );

    return {
      ...unit,
      isAlly,
      isSummon,
      activeAttackSlot,
      castingWeapons,
    };
  }, [
    isCombat,
    selectedCombatantId,
    unitsById,
    displayEvents,
    selfPlayer,
    characterId,
  ]);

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

    if (selectedUnit) {
      if (!dialog.open) {
        dialog.showModal();
      }
      return;
    }

    if (dialog.open) {
      dialog.close();
    }
  }, [selectedUnit]);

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

  const safeMaxHp = Math.max(1, selectedUnit?.maxHp ?? 1);
  const clampedHp = Math.max(0, Math.min(safeMaxHp, selectedUnit?.hp ?? 0));
  const clampedShield = Math.max(0, selectedUnit?.shield ?? 0);
  const totalPool = Math.max(safeMaxHp, clampedHp + clampedShield);
  const hpPct = (clampedHp / totalPool) * 100;
  const shieldPct = (clampedShield / totalPool) * 100;

  const roleLabel = selectedUnit
    ? selectedUnit.isSummon
      ? selectedUnit.isAlly
        ? "아군 소환수"
        : "적 소환수"
      : selectedUnit.isAlly
        ? "아군"
        : "적"
    : "";

  const tone = selectedUnit?.isAlly ? "ally" : "enemy";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className={styles.dialog}
      onClose={handleClose}
      {...closedByAttrs}
    >
      {selectedUnit && (
        <>
          <div className={styles.dragHandleWrap} aria-hidden="true">
            <div className={styles.dragHandle} />
          </div>

          <header className={styles.header}>
            <div className={styles.titleGroup}>
              <div className={styles.badgeRow}>
                <span className={styles.roleBadge({ tone })}>{roleLabel}</span>
                {selectedUnit.isDead && (
                  <span className={styles.deadBadge}>전투 불능</span>
                )}
              </div>
              <h2 id={titleId} className={styles.title}>
                {selectedUnit.name}
              </h2>
            </div>

            <button
              type="button"
              className={styles.closeButton}
              aria-label="유닛 상세 닫기"
              onClick={() => dialogRef.current?.close()}
            >
              <RiCloseLine size={20} aria-hidden="true" />
            </button>
          </header>

          <div className={styles.body}>
            <section className={styles.section} aria-label="체력 및 보호막">
              <div className={styles.sectionHeader}>
                <span className={styles.sectionLabel}>체력 · 보호막</span>
                <div className={styles.vitalsNumbers}>
                  <span className={styles.hpValue({ tone })}>
                    HP {Math.max(0, selectedUnit.hp)}/{selectedUnit.maxHp}
                  </span>
                  {selectedUnit.shield > 0 && (
                    <span className={styles.shieldValue}>
                      SHD +{selectedUnit.shield}
                    </span>
                  )}
                </div>
              </div>
              <div className={styles.barTrack} aria-hidden="true">
                {hpPct > 0 && (
                  <div
                    className={styles.hpBarFill({ tone })}
                    style={{ width: `${hpPct}%` }}
                  />
                )}
                {shieldPct > 0 && (
                  <div
                    className={styles.shieldBarFill}
                    style={{ width: `${shieldPct}%` }}
                  />
                )}
              </div>
            </section>

            {selectedUnit.castingWeapons.length > 0 && (
              <section className={styles.section} aria-label="시전 상태">
                <span className={styles.sectionLabel}>시전 상태</span>
                <div className={styles.chipList}>
                  {selectedUnit.castingWeapons.map(({ slotIndex, weapon }) => (
                    <span
                      key={`${selectedUnit.id}-casting-${slotIndex}`}
                      className={styles.castingChip}
                    >
                      시전 중 · {weapon.name}
                    </span>
                  ))}
                </div>
              </section>
            )}

            <section className={styles.section} aria-label="활성 상태이상">
              <span className={styles.sectionLabel}>활성 상태이상</span>
              {selectedUnit.activeStatuses.length > 0 ? (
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
              ) : (
                <p className={styles.emptyText}>활성 상태이상 없음</p>
              )}
            </section>

            <section className={styles.section} aria-label="장착 무장">
              <span className={styles.sectionLabel}>
                장착 무장 ({selectedUnit.equippedWeapons.length})
              </span>
              {selectedUnit.equippedWeapons.length > 0 ? (
                <div className={styles.chipList}>
                  {selectedUnit.equippedWeapons.map(({ slotIndex, weapon }) => {
                    const state =
                      selectedUnit.activeAttackSlot === slotIndex
                        ? "attacking"
                        : selectedUnit.castingSlots.has(slotIndex)
                          ? "casting"
                          : "idle";
                    const stateLabel =
                      state === "attacking"
                        ? "공격"
                        : state === "casting"
                          ? "시전"
                          : null;

                    if (onInspectSlot) {
                      const catalogItem =
                        getCatalogItemById(weapon.id) ??
                        getCatalogItemByName(weapon.name);
                      return (
                        <button
                          key={`${selectedUnit.id}-slot-${slotIndex}`}
                          type="button"
                          className={styles.weaponChip({
                            interactive: true,
                            state,
                          })}
                          aria-label={`${selectedUnit.name} 무장 ${weapon.name} 상세 보기`}
                          onClick={() =>
                            onInspectSlot({
                              source: "combatant",
                              index: slotIndex,
                              ownerName: selectedUnit.name,
                              weaponData: weapon,
                              item: {
                                id: `${selectedUnit.id}-slot-${slotIndex}`,
                                masterId: catalogItem?.id ?? weapon.id,
                                name: weapon.name,
                                iconKey: catalogItem?.iconKey,
                                weight:
                                  weapon.weight ?? catalogItem?.weight ?? 0,
                                value: catalogItem?.value ?? 0,
                              },
                            })
                          }
                        >
                          <span>{weapon.name}</span>
                          {stateLabel && (
                            <span className={styles.weaponStateTag}>
                              {stateLabel}
                            </span>
                          )}
                        </button>
                      );
                    }

                    return (
                      <span
                        key={`${selectedUnit.id}-slot-${slotIndex}`}
                        className={styles.weaponChip({
                          interactive: false,
                          state,
                        })}
                      >
                        <span>{weapon.name}</span>
                        {stateLabel && (
                          <span className={styles.weaponStateTag}>
                            {stateLabel}
                          </span>
                        )}
                      </span>
                    );
                  })}
                </div>
              ) : (
                <p className={styles.emptyText}>장착된 무장 없음</p>
              )}
            </section>
          </div>
        </>
      )}
    </dialog>
  );
}
