import type { WeaponData, WeaponEffect } from "@webgame/types";
import * as webgameTypes from "@webgame/types";

const {
  formatSlotModifierLabel,
  getGeneById,
  getWeaponTags,
  resolveSynergyTargets,
  STAT_LABELS,
  WEAPON_TAG_LABELS,
} = webgameTypes;

export type PreviewSlotRole = "focus" | "target" | "source";

export interface SlotPreviewHighlight {
  role: PreviewSlotRole;
  badge?: string;
}

export interface EquipmentSynergyPreview {
  focusSlotIndex: number;
  outgoingTargets: number[];
  incomingSources: number[];
  slotHighlights: ReadonlyMap<number, SlotPreviewHighlight>;
}

export interface LoadoutSynergySummaryItem {
  id: string;
  kind: "PER_TAG" | "GENE_TAG" | "WEIGHT_RATIO";
  label: string;
  detail: string;
  met: boolean;
}

function formatOutgoingEffectBadge(effect?: WeaponEffect): string | undefined {
  if (!effect) return undefined;
  const parts: string[] = [];
  if (effect.target) {
    if (effect.hasteTicks) parts.push(`-${effect.hasteTicks}t`);
    if (effect.damageBonus) {
      parts.push(`+${effect.damageBonus} ${STAT_LABELS.damage}`);
    }
    if (effect.critChanceBonus) {
      parts.push(
        `+${Math.round(effect.critChanceBonus * 100)}% ${STAT_LABELS.crit}`,
      );
    }
    if (effect.shieldBonus) {
      parts.push(`+${effect.shieldBonus} ${STAT_LABELS.shield}`);
    }
    if (effect.grantModifier) {
      parts.push(formatSlotModifierLabel(effect.grantModifier));
    }
  }
  if (parts.length === 0 && effect.reactive) {
    if (effect.reactive.hasteTicks)
      parts.push(`-${effect.reactive.hasteTicks}t`);
    if (effect.reactive.grantModifier) {
      parts.push(formatSlotModifierLabel(effect.reactive.grantModifier));
    }
  }
  if (parts.length === 0) return undefined;
  return parts.slice(0, 2).join(" ");
}

function getWeaponOutgoingTargets(
  weapons: ReadonlyArray<WeaponData | null>,
  sourceSlotIndex: number,
): number[] {
  const source = weapons[sourceSlotIndex];
  if (!source?.effect) return [];
  const targets = new Set<number>();

  if (source.effect.target) {
    for (const idx of resolveSynergyTargets(
      weapons,
      sourceSlotIndex,
      source.effect.target,
      source.effect.targetTag,
      weapons.length,
    )) {
      targets.add(idx);
    }
  }

  if (source.effect.reactive?.hasteTarget) {
    for (const idx of resolveSynergyTargets(
      weapons,
      sourceSlotIndex,
      source.effect.reactive.hasteTarget,
      source.effect.reactive.targetTag,
      weapons.length,
    )) {
      targets.add(idx);
    }
  }

  return Array.from(targets);
}

function getWeaponAdjacentReactiveWatchers(
  weapons: ReadonlyArray<WeaponData | null>,
  slotIndex: number,
): number[] {
  const weapon = weapons[slotIndex];
  if (weapon?.effect?.reactive?.on !== "ADJACENT_USE") return [];
  return resolveSynergyTargets(
    weapons,
    slotIndex,
    "ADJACENT",
    undefined,
    weapons.length,
  );
}

export function computeEquipmentSynergyPreview(
  weapons: ReadonlyArray<WeaponData | null>,
  focusSlotIndex: number | null,
): EquipmentSynergyPreview | null {
  if (
    focusSlotIndex === null ||
    focusSlotIndex < 0 ||
    focusSlotIndex >= weapons.length ||
    !weapons[focusSlotIndex]
  ) {
    return null;
  }

  const outgoingTargets = getWeaponOutgoingTargets(weapons, focusSlotIndex);
  const incomingSourcesSet = new Set<number>();

  for (let i = 0; i < weapons.length; i++) {
    if (i === focusSlotIndex || !weapons[i]) continue;
    const otherOutgoing = getWeaponOutgoingTargets(weapons, i);
    if (otherOutgoing.includes(focusSlotIndex)) {
      incomingSourcesSet.add(i);
    }
  }

  // If the focused slot has ADJACENT_USE reactive, adjacent slots trigger it (incoming sources)
  for (const adjIdx of getWeaponAdjacentReactiveWatchers(
    weapons,
    focusSlotIndex,
  )) {
    incomingSourcesSet.add(adjIdx);
  }

  // If another slot has ADJACENT_USE reactive and watches the focused slot, it's an outgoing trigger target
  const outgoingSet = new Set<number>(outgoingTargets);
  for (let i = 0; i < weapons.length; i++) {
    if (i === focusSlotIndex || !weapons[i]) continue;
    if (
      getWeaponAdjacentReactiveWatchers(weapons, i).includes(focusSlotIndex)
    ) {
      outgoingSet.add(i);
    }
  }

  const finalOutgoing = Array.from(outgoingSet);
  const finalIncoming = Array.from(incomingSourcesSet);

  const slotHighlights = new Map<number, SlotPreviewHighlight>();
  const focusWeapon = weapons[focusSlotIndex];
  const outgoingBadge = formatOutgoingEffectBadge(focusWeapon?.effect);

  if (finalOutgoing.length > 0 || finalIncoming.length > 0) {
    slotHighlights.set(focusSlotIndex, {
      role: "focus",
      badge: finalOutgoing.length > 0 ? "발신" : "수신",
    });
  }

  for (const targetIdx of finalOutgoing) {
    slotHighlights.set(targetIdx, {
      role: "target",
      badge: outgoingBadge ?? "수신",
    });
  }

  for (const sourceIdx of finalIncoming) {
    if (!slotHighlights.has(sourceIdx)) {
      const srcBadge = formatOutgoingEffectBadge(weapons[sourceIdx]?.effect);
      slotHighlights.set(sourceIdx, {
        role: "source",
        badge: srcBadge ? `발신 ${srcBadge}` : "발신",
      });
    }
  }

  return {
    focusSlotIndex,
    outgoingTargets: finalOutgoing,
    incomingSources: finalIncoming,
    slotHighlights,
  };
}

function arrayMoveImmutable<T>(
  list: readonly T[],
  from: number,
  to: number,
): T[] {
  const copy = [...list];
  const [moved] = copy.splice(from, 1);
  if (moved !== undefined) {
    copy.splice(to, 0, moved);
  }
  return copy;
}

export interface DragProjectionInput {
  weapons: ReadonlyArray<WeaponData | null>;
  slotIds: readonly string[];
  activeId: string | null;
  overId: string | null;
  resolveExternalWeapon?: (activeId: string) => {
    weapon: WeaponData;
    weightDelta: number;
  } | null;
  baseWeight: number;
}

export interface DragProjectionResult {
  projectedWeapons: Array<WeaponData | null>;
  projectedWeight: number;
  /** Maps projected slot index -> original rendered slot index */
  projectedToOriginalIndex: number[];
  dragFocusProjectedIndex: number | null;
}

export function projectEquipmentForDrag({
  weapons,
  slotIds,
  activeId,
  overId,
  resolveExternalWeapon,
  baseWeight,
}: DragProjectionInput): DragProjectionResult {
  const defaultMap = weapons.map((_, idx) => idx);
  if (!activeId) {
    return {
      projectedWeapons: [...weapons],
      projectedWeight: baseWeight,
      projectedToOriginalIndex: defaultMap,
      dragFocusProjectedIndex: null,
    };
  }

  const activeIndex = slotIds.indexOf(activeId);
  const overIndex = overId ? slotIds.indexOf(overId) : -1;

  // Case 1: Dragging an already-equipped item within equipment slots
  if (activeIndex >= 0) {
    if (overIndex >= 0 && overIndex !== activeIndex) {
      return {
        projectedWeapons: arrayMoveImmutable(weapons, activeIndex, overIndex),
        projectedWeight: baseWeight,
        projectedToOriginalIndex: arrayMoveImmutable(
          defaultMap,
          activeIndex,
          overIndex,
        ),
        dragFocusProjectedIndex: overIndex,
      };
    }
    return {
      projectedWeapons: [...weapons],
      projectedWeight: baseWeight,
      projectedToOriginalIndex: defaultMap,
      dragFocusProjectedIndex: activeIndex,
    };
  }

  // Case 2: Dragging an external item (backpack/stash) over an equipment slot
  if (overIndex >= 0 && resolveExternalWeapon) {
    const resolved = resolveExternalWeapon(activeId);
    if (resolved) {
      const nextWeapons = [...weapons];
      const replacedWeight = nextWeapons[overIndex]?.weight ?? 0;
      nextWeapons[overIndex] = resolved.weapon;
      const weightDelta =
        resolved.weightDelta > 0
          ? resolved.weightDelta - replacedWeight
          : resolved.weightDelta;
      return {
        projectedWeapons: nextWeapons,
        projectedWeight: Math.max(0, baseWeight + weightDelta),
        projectedToOriginalIndex: defaultMap,
        dragFocusProjectedIndex: overIndex,
      };
    }
  }

  return {
    projectedWeapons: [...weapons],
    projectedWeight: baseWeight,
    projectedToOriginalIndex: defaultMap,
    dragFocusProjectedIndex: null,
  };
}

export interface LoadoutSynergySummaryInput {
  weapons: ReadonlyArray<WeaponData | null>;
  geneIds?: readonly string[] | null;
  weight: number;
  maxWeight: number;
}

export function computeLoadoutSynergySummary({
  weapons,
  geneIds,
  weight,
  maxWeight,
}: LoadoutSynergySummaryInput): LoadoutSynergySummaryItem[] {
  const items: LoadoutSynergySummaryItem[] = [];
  const equipped = weapons.filter((w): w is WeaponData => Boolean(w));

  const countTag = (
    tag: WeaponData["tags"] extends (infer U)[] | undefined ? U : never,
  ) =>
    equipped.reduce(
      (acc, w) => (getWeaponTags(w).includes(tag) ? acc + 1 : acc),
      0,
    );

  // 1. Equipment perTag bonuses
  const seenPerTag = new Set<string>();
  for (let i = 0; i < weapons.length; i++) {
    const weapon = weapons[i];
    const perTag = weapon?.effect?.perTag;
    if (!weapon || !perTag) continue;
    const count = countTag(perTag.tag);
    const parts: string[] = [];
    if (perTag.damageBonus) {
      parts.push(`+${perTag.damageBonus * count} ${STAT_LABELS.damage}`);
    }
    if (perTag.shieldGain) {
      parts.push(`+${perTag.shieldGain * count} ${STAT_LABELS.shield}`);
    }
    if (perTag.healAmount) {
      parts.push(`+${perTag.healAmount * count} ${STAT_LABELS.hp}`);
    }
    if (perTag.staminaRestore) {
      parts.push(`+${perTag.staminaRestore * count} ${STAT_LABELS.stamina}`);
    }
    if (parts.length === 0) continue;
    const dedupeKey = `${weapon.id}:${perTag.tag}:${parts.join("/")}`;
    if (seenPerTag.has(dedupeKey)) continue;
    seenPerTag.add(dedupeKey);
    const tagLabel = WEAPON_TAG_LABELS[perTag.tag] ?? perTag.tag;
    items.push({
      id: `per-tag-${i}-${perTag.tag}`,
      kind: "PER_TAG",
      label: `[${tagLabel}] ×${count}`,
      detail: parts.join(" "),
      met: count > 0,
    });
  }

  // 2. Gene perEquippedTag & weightRatioBonus
  const weightRatio = maxWeight > 0 ? weight / maxWeight : 0;
  for (const geneId of geneIds ?? []) {
    const gene = getGeneById(geneId);
    const passive = gene?.passive;
    if (!gene || !passive) continue;

    if (passive.perEquippedTag) {
      const rule = passive.perEquippedTag;
      const count = countTag(rule.tag);
      const parts: string[] = [];
      if (rule.critChanceBonus) {
        parts.push(
          `+${Math.round(rule.critChanceBonus * count * 100)}% ${STAT_LABELS.crit}`,
        );
      }
      if (rule.meleeDamageBonus) {
        parts.push(`근접 +${rule.meleeDamageBonus * count}`);
      }
      if (rule.rangedDamageBonus) {
        parts.push(`원거리 +${rule.rangedDamageBonus * count}`);
      }
      if (rule.startingShield) {
        parts.push(`+${rule.startingShield * count} ${STAT_LABELS.shield}`);
      }
      if (parts.length > 0) {
        const tagLabel = WEAPON_TAG_LABELS[rule.tag] ?? rule.tag;
        items.push({
          id: `gene-tag-${gene.id}-${rule.tag}`,
          kind: "GENE_TAG",
          label: `[${tagLabel}] ×${count}`,
          detail: parts.join(" "),
          met: count > 0,
        });
      }
    }

    if (passive.weightRatioBonus) {
      const rule = passive.weightRatioBonus;
      const met = weightRatio >= rule.minWeightRatio;
      const currentPct = Math.round(weightRatio * 100);
      const minPct = Math.round(rule.minWeightRatio * 100);
      const parts: string[] = [];
      if (rule.startingShield) {
        parts.push(`+${rule.startingShield} ${STAT_LABELS.shield}`);
      }
      if (rule.meleeDamageBonus) parts.push(`근접 +${rule.meleeDamageBonus}`);
      if (rule.rangedDamageBonus) {
        parts.push(`원거리 +${rule.rangedDamageBonus}`);
      }
      items.push({
        id: `gene-weight-${gene.id}`,
        kind: "WEIGHT_RATIO",
        label: `${STAT_LABELS.weight} ${currentPct}%/${minPct}%`,
        detail: met ? parts.join(" ") : "미달",
        met,
      });
    }
  }

  return items;
}
