import {
  type BattleEvent,
  formatSlotModifierLabel,
  getCatalogItemById,
  getCatalogItemByName,
  REACTIVE_TRIGGER_LABELS,
  STATUS_LABELS,
} from "@webgame/types";
import { useAtom, useAtomValue } from "jotai";
import { AnimatePresence, motion } from "motion/react";
import { useMemo } from "react";

import { selectedCombatantIdAtom } from "@/atoms/battleLayoutAtom";
import {
  combatRecentCombatantIdsAtom,
  combatRecentLogEntriesAtom,
  combatUnitOrderAtom,
  combatUnitsByIdAtom,
} from "@/atoms/combatProjectionAtom";
import {
  type BattlePlaybackSpeed,
  battlePlaybackSpeedAtom,
  currentTimeAtom,
  displayEventsAtom,
} from "@/atoms/globalAtom";
import {
  resolveAutoFocusedUnitId,
  resolveCombatWeaponSource,
} from "@/utils/combatProjection";
import { useGetCharacter } from "@/utils/hooks/useGetCharacter";
import { useSlotInteraction } from "@/utils/hooks/useSlotInteraction";

import * as styles from "./CombatLog.css";

const OVERLOAD_START_TICK = 40;

const PLAYBACK_SPEED_OPTIONS: readonly {
  value: BattlePlaybackSpeed;
  label: string;
  ariaLabel: string;
}[] = [
  { value: 0, label: "||", ariaLabel: "전투 일시정지" },
  { value: 0.5, label: "0.5x", ariaLabel: "0.5배속 재생" },
  { value: 1, label: "1x", ariaLabel: "1배속 재생" },
  { value: 2, label: "2x", ariaLabel: "2배속 재생" },
];

interface CombatLogProps {
  characterId?: string;
}

const CombatLog = ({ characterId: characterIdProp }: CombatLogProps = {}) => {
  const unitOrder = useAtomValue(combatUnitOrderAtom);
  const unitsById = useAtomValue(combatUnitsByIdAtom);
  const logEntries = useAtomValue(combatRecentLogEntriesAtom);
  const recentCombatantIds = useAtomValue(combatRecentCombatantIdsAtom);
  const displayEvents = useAtomValue(displayEventsAtom);
  const currentTime = useAtomValue(currentTimeAtom);
  const [playbackSpeed, setPlaybackSpeed] = useAtom(battlePlaybackSpeedAtom);
  const selectedCombatantId = useAtomValue(selectedCombatantIdAtom);
  const { onInspectSlot } = useSlotInteraction();
  const { data: characterData } = useGetCharacter();
  const characterId = characterIdProp ?? characterData?.raw.id;
  const selfPlayer = characterId
    ? unitsById.get(characterId)?.combatant
    : undefined;

  const autoFocusedUnitId = useMemo(
    () =>
      resolveAutoFocusedUnitId(
        { unitOrder, unitsById, recentCombatantIds },
        characterId,
        { fallbackToDead: true },
      ),
    [unitOrder, unitsById, recentCombatantIds, characterId],
  );

  const activeUnit = useMemo(() => {
    const pinnedUnit =
      selectedCombatantId && selectedCombatantId !== characterId
        ? unitsById.get(selectedCombatantId)
        : undefined;
    const targetUnit =
      pinnedUnit && !pinnedUnit.isDead
        ? pinnedUnit
        : autoFocusedUnitId
          ? unitsById.get(autoFocusedUnitId)
          : undefined;

    if (!targetUnit) return null;

    const activeAttackSlot = displayEvents.find(
      (e): e is BattleEvent & { type: "ATTACK" } =>
        e.type === "ATTACK" && e.actorId === targetUnit.id,
    )?.weaponIndex;

    const isAlly = Boolean(
      selfPlayer && targetUnit.teamId === selfPlayer.teamId,
    );

    return {
      id: targetUnit.id,
      name: targetUnit.name,
      hp: targetUnit.hp,
      maxHp: targetUnit.maxHp,
      shield: targetUnit.shield,
      activeStatuses: targetUnit.activeStatuses,
      isDead: targetUnit.isDead,
      isAlly,
      equippedWeapons: targetUnit.equippedWeapons,
      activeAttackSlot,
      castingSlots: targetUnit.castingSlots,
    };
  }, [
    selectedCombatantId,
    characterId,
    unitsById,
    autoFocusedUnitId,
    displayEvents,
    selfPlayer,
  ]);

  const isOverload = currentTime >= OVERLOAD_START_TICK;

  return (
    <div className={styles.combatWidget}>
      <div className={styles.headerRow}>
        <div className={styles.headerLeft}>
          <h3 className={styles.subTitle}>전투 로그</h3>
        </div>
        <div className={styles.headerRight}>
          <div
            className={styles.speedControlGroup}
            role="group"
            aria-label="전투 재생 속도"
          >
            {PLAYBACK_SPEED_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={styles.speedButton({
                  active: playbackSpeed === option.value,
                })}
                aria-label={option.ariaLabel}
                aria-pressed={playbackSpeed === option.value}
                onClick={() => setPlaybackSpeed(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <span className={styles.tickBadge({ overload: isOverload })}>
            {isOverload
              ? `OVERLOAD · T${String(currentTime).padStart(2, "0")}`
              : `T${String(currentTime).padStart(2, "0")}`}
          </span>
        </div>
      </div>

      {activeUnit && (
        <div className={styles.enemyTelemetry}>
          <div className={styles.enemyMetaRow}>
            <div className={styles.enemyIdentity}>
              <span className={styles.enemyName}>{activeUnit.name}</span>
            </div>
            <div className={styles.enemyVitals}>
              {activeUnit.activeStatuses.map(([statusId, count]) => (
                <span key={statusId} className={styles.enemyStatusChip}>
                  {STATUS_LABELS[statusId]} {count}
                </span>
              ))}
              {activeUnit.shield > 0 && (
                <span className={styles.enemyShieldText}>
                  SHD +{activeUnit.shield}
                </span>
              )}
              <span
                className={styles.enemyHpText({
                  tone: activeUnit.isAlly ? "ally" : "enemy",
                })}
              >
                HP {activeUnit.hp}/{activeUnit.maxHp}
              </span>
            </div>
          </div>

          {activeUnit.equippedWeapons.length > 0 && (
            <div className={styles.enemyLoadoutRow}>
              {activeUnit.equippedWeapons.map(({ slotIndex, weapon }) => {
                const state =
                  activeUnit.activeAttackSlot === slotIndex
                    ? "attacking"
                    : activeUnit.castingSlots.has(slotIndex)
                      ? "casting"
                      : "idle";
                const catalogItem =
                  getCatalogItemById(weapon.id) ??
                  getCatalogItemByName(weapon.name);
                return (
                  <button
                    key={`${activeUnit.id}-slot-${slotIndex}`}
                    type="button"
                    className={styles.enemyWeaponChip({ state })}
                    onClick={() =>
                      onInspectSlot?.({
                        source: "combatant",
                        index: slotIndex,
                        ownerName: activeUnit.name,
                        weaponData: weapon,
                        item: {
                          id: `${activeUnit.id}-slot-${slotIndex}`,
                          masterId: catalogItem?.id ?? weapon.id,
                          name: weapon.name,
                          iconKey: catalogItem?.iconKey,
                          weight: weapon.weight ?? catalogItem?.weight ?? 0,
                          value: catalogItem?.value ?? 0,
                        },
                      })
                    }
                  >
                    <span>{weapon.name}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <ul className={styles.actionLogList}>
        <AnimatePresence initial={false} mode="popLayout">
          {[...logEntries].reverse().map(({ event, damageAmount }) => {
            const participantId =
              "actorId" in event
                ? event.actorId
                : event.type === "SUMMON"
                  ? event.summonerId
                  : event.type === "SHIELD" ||
                      event.type === "HEAL" ||
                      event.type === "DAMAGE" ||
                      event.type === "STATUS_APPLY" ||
                      event.type === "STATUS_TICK"
                    ? event.targetId
                    : null;
            const actorPlayer = participantId
              ? unitsById.get(participantId)?.combatant
              : undefined;
            const actorName =
              event.type === "DAMAGE" && event.isOverload
                ? `OVERLOAD → ${actorPlayer?.name ?? participantId ?? "대상"}`
                : (actorPlayer?.name ?? participantId ?? "SYSTEM");
            const role: "self" | "ally" | "enemy" =
              actorPlayer && actorPlayer.id === characterId
                ? "self"
                : actorPlayer &&
                    selfPlayer &&
                    actorPlayer.teamId === selfPlayer.teamId
                  ? "ally"
                  : "enemy";

            const weaponSource =
              event.type === "SYNERGY"
                ? resolveCombatWeaponSource(actorPlayer, event.sourceSlotIndex)
                : event.type === "ATTACK" ||
                    event.type === "CAST_CANCEL" ||
                    event.type === "DETONATE" ||
                    event.type === "REACTIVE_PROC" ||
                    event.type === "SHIELD"
                  ? resolveCombatWeaponSource(actorPlayer, event.weaponIndex)
                  : null;

            const title =
              event.type === "ATTACK"
                ? `${weaponSource?.name ?? "공격"}${event.isEcho ? " · 연쇄" : ""}`
                : event.type === "CAST_CANCEL"
                  ? `${weaponSource?.name ?? "시전"} 중단`
                  : event.type === "STATUS_APPLY"
                    ? `${STATUS_LABELS[event.status]} 부여`
                    : event.type === "STATUS_TICK"
                      ? `${STATUS_LABELS[event.status]} 지속 피해`
                      : event.type === "DETONATE"
                        ? `${weaponSource?.name ?? "기폭"} · 기폭`
                        : event.type === "REACTIVE_PROC"
                          ? `${weaponSource?.name ?? "반응"} · ${REACTIVE_TRIGGER_LABELS[event.trigger]}`
                          : event.type === "DAMAGE" && event.isOverload
                            ? "과부하 피해"
                            : event.type === "SYNERGY"
                              ? (weaponSource?.name ?? "장비 발동")
                              : event.type === "SHIELD"
                                ? (weaponSource?.name ?? "보호막")
                                : event.type === "HEAL"
                                  ? "회복"
                                  : event.type === "SUMMON"
                                    ? `소환 · ${event.combatant.name}`
                                    : "전투";

            const synergyParts: string[] = [];
            if (event.type === "SYNERGY") {
              if (event.hasteTicks)
                synergyParts.push(`가속 -${event.hasteTicks}t`);
              if (event.damageBonus)
                synergyParts.push(`피해 +${event.damageBonus}`);
              if (event.critChanceBonus) {
                synergyParts.push(
                  `치명타 +${Math.round(event.critChanceBonus * 100)}%`,
                );
              }
              if (event.shieldBonus)
                synergyParts.push(`보호막 +${event.shieldBonus}`);
              if (event.staminaRestore) {
                synergyParts.push(`기력 +${event.staminaRestore}`);
              }
              if (event.modifier) {
                synergyParts.push(formatSlotModifierLabel(event.modifier));
              }
            }

            const amountText =
              event.type === "ATTACK"
                ? damageAmount !== null
                  ? `-${damageAmount}`
                  : ""
                : event.type === "CAST_CANCEL"
                  ? "시전방해"
                  : event.type === "STATUS_APPLY"
                    ? `+${event.stacks} (${event.totalStacks})`
                    : event.type === "STATUS_TICK"
                      ? event.amount
                        ? `-${event.amount}`
                        : ""
                      : event.type === "DETONATE"
                        ? `-${event.damage} (×${event.consumedStacks})`
                        : event.type === "REACTIVE_PROC"
                          ? "반응"
                          : event.type === "DAMAGE"
                            ? `-${event.amount}`
                            : event.type === "SYNERGY"
                              ? synergyParts.join(" · ")
                              : event.type === "SUMMON"
                                ? ""
                                : `+${event.amount}`;

            const amountTone: "damage" | "heal" | "shield" | "neutral" =
              event.type === "ATTACK"
                ? damageAmount !== null && damageAmount > 0
                  ? "damage"
                  : "neutral"
                : event.type === "DAMAGE" ||
                    event.type === "DETONATE" ||
                    event.type === "STATUS_TICK"
                  ? "damage"
                  : event.type === "HEAL"
                    ? "heal"
                    : event.type === "SHIELD"
                      ? "shield"
                      : "neutral";

            return (
              <motion.li
                key={`${event.id}-${event.timestamp}`}
                className={styles.actionLogItem({ role })}
                layout
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 12 }}
              >
                <div className={styles.actionLogText}>
                  <div className={styles.actionLogHeader}>
                    {weaponSource?.isGene && (
                      <span className={styles.geneSourceBadge}>유전자</span>
                    )}
                    <span className={styles.actionLogTitle}>{title}</span>
                  </div>
                  <div className={styles.actionLogFooter}>
                    {amountText && (
                      <span
                        className={styles.actionLogAmount({ tone: amountTone })}
                      >
                        {amountText}
                      </span>
                    )}
                    <p className={styles.actionLogActor}>{actorName}</p>
                  </div>
                </div>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
  );
};

export default CombatLog;
