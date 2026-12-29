import type {
  BattleEvent,
  BattleLog,
  PlayerState,
  StatusId,
} from "@webgame/types";

export const MAX_RECENT_COMBAT_LOG_ENTRIES = 10;

export type CombatLogDisplayEvent = Extract<
  BattleEvent,
  {
    type:
      | "ATTACK"
      | "SHIELD"
      | "HEAL"
      | "SUMMON"
      | "SYNERGY"
      | "STATUS_APPLY"
      | "STATUS_TICK"
      | "DETONATE"
      | "REACTIVE_PROC"
      | "CAST_CANCEL"
      | "DAMAGE"
      | "DEATH";
  }
>;

export interface PlayerCombatVitals {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  shield: number;
  stamina: number;
  maxStamina: number;
}

export interface SlotCombatProjection {
  lastCastStart: { timestamp: number; duration: number } | null;
  lastCastEndTimestamp: number | null;
  lastCooldown: { id: string; timestamp: number; duration: number } | null;
  hasteReductionSinceLastCooldown: number;
  lastTargetSynergy: (BattleEvent & { type: "SYNERGY" }) | null;
  lastSourceSynergy: (BattleEvent & { type: "SYNERGY" }) | null;
}

export interface EquippedWeaponEntry {
  slotIndex: number;
  weapon: NonNullable<PlayerState["weapons"][number]>;
}

export interface ResolvedCombatWeaponSource {
  name: string;
  isGene: boolean;
  source: "EQUIPMENT" | "GENE_ACTIVE" | "GENE_REACTIVE";
}

export function resolveCombatWeaponSource(
  combatant: PlayerState | undefined,
  slotIndex: number | undefined,
): ResolvedCombatWeaponSource | null {
  if (!combatant || slotIndex === undefined) return null;
  const physical = combatant.weapons?.[slotIndex];
  if (physical) {
    return {
      name: physical.name,
      isGene: false,
      source: "EQUIPMENT",
    };
  }
  const virtual = combatant.virtualWeapons?.find(
    (entry) => entry.slotIndex === slotIndex,
  );
  if (virtual) {
    return {
      name: virtual.name,
      isGene: true,
      source: virtual.source,
    };
  }
  return null;
}

export interface UnitCombatProjection {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  shield: number;
  stamina: number;
  teamId: string;
  isDead: boolean;
  statuses: Readonly<Partial<Record<StatusId, number>>>;
  activeStatuses: readonly [StatusId, number][];
  castingSlots: ReadonlySet<number>;
  equippedWeapons: readonly EquippedWeaponEntry[];
  combatant: PlayerState;
}

export interface CombatLogEntry {
  event: CombatLogDisplayEvent;
  damageAmount: number | null;
  sequence: number;
}

export interface PendingAttackLogEntry {
  event: BattleEvent & { type: "ATTACK" };
  sequence: number;
}

export interface CombatProjectionState {
  primaryPlayerId: string | null;
  playerVitals: PlayerCombatVitals | null;
  retreatGauge: number;
  unitOrder: readonly string[];
  unitsById: ReadonlyMap<string, UnitCombatProjection>;
  summonedUnits: readonly PlayerState[];
  deadUnitIds: ReadonlySet<string>;
  recentCombatantIds: readonly string[];
  slotsByActorId: ReadonlyMap<string, readonly (SlotCombatProjection | null)[]>;
  recentLogEntries: readonly CombatLogEntry[];
  pendingAttack: PendingAttackLogEntry | null;
  nextSequence: number;
}

const EMPTY_SLOT_PROJECTION: SlotCombatProjection = {
  lastCastStart: null,
  lastCastEndTimestamp: null,
  lastCooldown: null,
  hasteReductionSinceLastCooldown: 0,
  lastTargetSynergy: null,
  lastSourceSynergy: null,
};

const EMPTY_SET: ReadonlySet<number> = new Set();
const EMPTY_STRING_SET: ReadonlySet<string> = new Set();
const EMPTY_STATUSES: Readonly<Partial<Record<StatusId, number>>> = {};
const EMPTY_ACTIVE_STATUSES: readonly [StatusId, number][] = [];

function buildEquippedWeapons(
  weapons: PlayerState["weapons"],
): EquippedWeaponEntry[] {
  const result: EquippedWeaponEntry[] = [];
  for (let slotIndex = 0; slotIndex < weapons.length; slotIndex++) {
    const weapon = weapons[slotIndex];
    if (weapon) {
      result.push({ slotIndex, weapon });
    }
  }
  return result;
}

function createUnitProjection(combatant: PlayerState): UnitCombatProjection {
  return {
    id: combatant.id,
    name: combatant.name,
    hp: combatant.hp,
    maxHp: combatant.maxHp,
    shield: combatant.shield ?? 0,
    stamina: combatant.stamina,
    teamId: combatant.teamId,
    isDead: combatant.hp <= 0,
    statuses: EMPTY_STATUSES,
    activeStatuses: EMPTY_ACTIVE_STATUSES,
    castingSlots: EMPTY_SET,
    equippedWeapons: buildEquippedWeapons(combatant.weapons),
    combatant,
  };
}

function buildActiveStatuses(
  statuses: Readonly<Partial<Record<StatusId, number>>>,
): [StatusId, number][] {
  return (Object.entries(statuses) as [StatusId, number][]).filter(
    ([, count]) => count > 0,
  );
}

function pushFrontUnique(
  list: readonly string[],
  id: string,
): readonly string[] {
  if (list[0] === id) return list;
  const next: string[] = [id];
  for (let i = 0; i < list.length; i++) {
    const existing = list[i];
    if (existing !== undefined && existing !== id) {
      next.push(existing);
    }
  }
  return next;
}

function updateRecentCombatantIds(
  current: readonly string[],
  event: BattleEvent,
): readonly string[] {
  let next = current;
  // actorId는 같은 이벤트 내에서 targetId보다 우선순위가 높으므로 targetId를 먼저 올리고 actorId를 맨 앞으로 올린다.
  if ("targetId" in event && event.targetId) {
    next = pushFrontUnique(next, event.targetId);
  }
  if ("actorId" in event && event.actorId) {
    next = pushFrontUnique(next, event.actorId);
  }
  return next;
}

function isDirectLogEntry(
  event: BattleEvent,
): event is Exclude<CombatLogDisplayEvent, { type: "ATTACK" }> {
  if (
    event.type === "SHIELD" ||
    event.type === "HEAL" ||
    event.type === "SUMMON" ||
    event.type === "STATUS_APPLY" ||
    event.type === "DETONATE" ||
    event.type === "REACTIVE_PROC" ||
    event.type === "DEATH"
  ) {
    return true;
  }

  if (event.type === "STATUS_TICK") {
    return Boolean(event.amount && event.amount > 0);
  }

  if (event.type === "CAST_CANCEL") {
    return event.reason === "INTERRUPT";
  }

  if (event.type === "DAMAGE") {
    return Boolean(event.isOverload);
  }

  if (event.type === "SYNERGY") {
    return Boolean(
      event.hasteTicks ||
      event.damageBonus ||
      event.critChanceBonus ||
      event.shieldBonus ||
      event.staminaRestore ||
      event.modifier,
    );
  }

  return false;
}

function insertLogEntryOrdered(
  entries: readonly CombatLogEntry[],
  entry: CombatLogEntry,
): readonly CombatLogEntry[] {
  const len = entries.length;
  if (len === 0 || entries[len - 1]!.sequence < entry.sequence) {
    if (len < MAX_RECENT_COMBAT_LOG_ENTRIES) {
      return [...entries, entry];
    }
    return [...entries.slice(len - MAX_RECENT_COMBAT_LOG_ENTRIES + 1), entry];
  }

  const next = [...entries];
  let insertAt = next.length;
  while (insertAt > 0 && next[insertAt - 1]!.sequence > entry.sequence) {
    insertAt--;
  }
  next.splice(insertAt, 0, entry);
  if (next.length > MAX_RECENT_COMBAT_LOG_ENTRIES) {
    return next.slice(next.length - MAX_RECENT_COMBAT_LOG_ENTRIES);
  }
  return next;
}

function updateSlotForActor(
  slotsByActorId: ReadonlyMap<string, readonly (SlotCombatProjection | null)[]>,
  actorId: string,
  slotIndex: number,
  updater: (current: SlotCombatProjection) => SlotCombatProjection,
): ReadonlyMap<string, readonly (SlotCombatProjection | null)[]> {
  if (slotIndex < 0) return slotsByActorId;

  const existingSlots = slotsByActorId.get(actorId);
  const currentSlot = existingSlots?.[slotIndex] ?? EMPTY_SLOT_PROJECTION;
  const nextSlot = updater(currentSlot);
  if (nextSlot === currentSlot) return slotsByActorId;

  const nextSlots = existingSlots ? [...existingSlots] : [];
  while (nextSlots.length <= slotIndex) {
    nextSlots.push(null);
  }
  nextSlots[slotIndex] = nextSlot;

  const nextMap = new Map(slotsByActorId);
  nextMap.set(actorId, nextSlots);
  return nextMap;
}

export function createInitialCombatProjection(
  log: BattleLog | null,
): CombatProjectionState {
  if (!log) {
    return {
      primaryPlayerId: null,
      playerVitals: null,
      retreatGauge: 0,
      unitOrder: [],
      unitsById: new Map(),
      summonedUnits: [],
      deadUnitIds: EMPTY_STRING_SET,
      recentCombatantIds: [],
      slotsByActorId: new Map(),
      recentLogEntries: [],
      pendingAttack: null,
      nextSequence: 0,
    };
  }

  const unitOrder: string[] = [];
  const unitsById = new Map<string, UnitCombatProjection>();

  for (const player of log.initialState.players) {
    if (unitsById.has(player.id)) continue;
    unitOrder.push(player.id);
    unitsById.set(player.id, createUnitProjection(player));
  }

  const primaryPlayer = log.initialState.players[0];
  const playerVitals: PlayerCombatVitals | null = primaryPlayer
    ? {
        id: primaryPlayer.id,
        name: primaryPlayer.name,
        hp: primaryPlayer.hp,
        maxHp: primaryPlayer.maxHp,
        shield: primaryPlayer.shield ?? 0,
        stamina: primaryPlayer.stamina,
        maxStamina: primaryPlayer.maxStamina,
      }
    : null;

  return {
    primaryPlayerId: primaryPlayer?.id ?? null,
    playerVitals,
    retreatGauge: 0,
    unitOrder,
    unitsById,
    summonedUnits: [],
    deadUnitIds: EMPTY_STRING_SET,
    recentCombatantIds: [],
    slotsByActorId: new Map(),
    recentLogEntries: [],
    pendingAttack: null,
    nextSequence: 0,
  };
}

export function applyBattleEventToProjection(
  state: CombatProjectionState,
  event: BattleEvent,
): CombatProjectionState {
  const sequence = state.nextSequence;
  let playerVitals = state.playerVitals;
  let retreatGauge = state.retreatGauge;
  let unitOrder = state.unitOrder;
  let unitsById = state.unitsById;
  let summonedUnits = state.summonedUnits;
  let deadUnitIds = state.deadUnitIds;
  let slotsByActorId = state.slotsByActorId;
  let recentLogEntries = state.recentLogEntries;
  let pendingAttack = state.pendingAttack;

  const recentCombatantIds = updateRecentCombatantIds(
    state.recentCombatantIds,
    event,
  );

  // 1. 대기 중인 ATTACK 로그 항목의 후속 DAMAGE 매칭 처리
  if (pendingAttack !== null) {
    if (event.timestamp !== pendingAttack.event.timestamp) {
      pendingAttack = null;
    } else if (event.type === "ATTACK") {
      pendingAttack = { event, sequence };
    } else if (
      event.type === "DAMAGE" &&
      event.targetId === pendingAttack.event.targetId
    ) {
      recentLogEntries = insertLogEntryOrdered(recentLogEntries, {
        event: pendingAttack.event,
        damageAmount: event.amount,
        sequence: pendingAttack.sequence,
      });
      pendingAttack = null;
    }
  } else if (event.type === "ATTACK") {
    pendingAttack = { event, sequence };
  }

  // 2. 직접 로그 항목 추가
  if (isDirectLogEntry(event)) {
    recentLogEntries = insertLogEntryOrdered(recentLogEntries, {
      event,
      damageAmount: null,
      sequence,
    });
  }

  // 3. 이벤트 타입별 O(1) 증분 상태 갱신
  switch (event.type) {
    case "SUMMON": {
      summonedUnits = [...summonedUnits, event.combatant];
      if (!unitsById.has(event.combatant.id)) {
        unitOrder = [...unitOrder, event.combatant.id];
        const nextUnits = new Map(unitsById);
        nextUnits.set(
          event.combatant.id,
          createUnitProjection(event.combatant),
        );
        unitsById = nextUnits;
      }
      break;
    }

    case "SHIELD": {
      const unit = unitsById.get(event.targetId);
      if (unit && unit.shield !== event.currentShield) {
        const nextUnits = new Map(unitsById);
        nextUnits.set(event.targetId, { ...unit, shield: event.currentShield });
        unitsById = nextUnits;
      }
      if (
        playerVitals &&
        event.targetId === state.primaryPlayerId &&
        playerVitals.shield !== event.currentShield
      ) {
        playerVitals = { ...playerVitals, shield: event.currentShield };
      }
      break;
    }

    case "DAMAGE": {
      if (event.retreatGauge !== undefined) {
        retreatGauge = event.retreatGauge;
      }
      const nextShield = event.remainingShield ?? 0;
      const unit = unitsById.get(event.targetId);
      if (
        unit &&
        (unit.hp !== event.remainingHp || unit.shield !== nextShield)
      ) {
        const nextUnits = new Map(unitsById);
        nextUnits.set(event.targetId, {
          ...unit,
          hp: event.remainingHp,
          shield: nextShield,
        });
        unitsById = nextUnits;
      }
      if (
        playerVitals &&
        event.targetId === state.primaryPlayerId &&
        (playerVitals.hp !== event.remainingHp ||
          playerVitals.shield !== nextShield)
      ) {
        playerVitals = {
          ...playerVitals,
          hp: event.remainingHp,
          shield: nextShield,
        };
      }
      break;
    }

    case "HEAL": {
      const unit = unitsById.get(event.targetId);
      if (unit && unit.hp !== event.remainingHp) {
        const nextUnits = new Map(unitsById);
        nextUnits.set(event.targetId, { ...unit, hp: event.remainingHp });
        unitsById = nextUnits;
      }
      if (
        playerVitals &&
        event.targetId === state.primaryPlayerId &&
        playerVitals.hp !== event.remainingHp
      ) {
        playerVitals = { ...playerVitals, hp: event.remainingHp };
      }
      break;
    }

    case "STAMINA_CHANGE": {
      const unit = unitsById.get(event.playerId);
      if (unit && unit.stamina !== event.currentStamina) {
        const nextUnits = new Map(unitsById);
        nextUnits.set(event.playerId, {
          ...unit,
          stamina: event.currentStamina,
        });
        unitsById = nextUnits;
      }
      if (
        playerVitals &&
        event.playerId === state.primaryPlayerId &&
        playerVitals.stamina !== event.currentStamina
      ) {
        playerVitals = { ...playerVitals, stamina: event.currentStamina };
      }
      break;
    }

    case "STATUS_APPLY": {
      const unit = unitsById.get(event.targetId);
      if (unit && unit.statuses[event.status] !== event.totalStacks) {
        const nextStatuses: Partial<Record<StatusId, number>> = {
          ...unit.statuses,
          [event.status]: event.totalStacks,
        };
        const nextUnits = new Map(unitsById);
        nextUnits.set(event.targetId, {
          ...unit,
          statuses: nextStatuses,
          activeStatuses: buildActiveStatuses(nextStatuses),
        });
        unitsById = nextUnits;
      }
      break;
    }

    case "STATUS_TICK": {
      const unit = unitsById.get(event.targetId);
      if (unit) {
        const prevCount = unit.statuses[event.status];
        const nextCount =
          event.remainingStacks > 0 ? event.remainingStacks : undefined;
        if (prevCount !== nextCount) {
          const nextStatuses: Partial<Record<StatusId, number>> = {
            ...unit.statuses,
          };
          if (nextCount !== undefined) {
            nextStatuses[event.status] = nextCount;
          } else {
            delete nextStatuses[event.status];
          }
          const nextUnits = new Map(unitsById);
          nextUnits.set(event.targetId, {
            ...unit,
            statuses: nextStatuses,
            activeStatuses: buildActiveStatuses(nextStatuses),
          });
          unitsById = nextUnits;
        }
      }
      break;
    }

    case "DEATH": {
      if (!deadUnitIds.has(event.playerId)) {
        const nextDead = new Set(deadUnitIds);
        nextDead.add(event.playerId);
        deadUnitIds = nextDead;
      }
      const unit = unitsById.get(event.playerId);
      if (unit && (unit.hp !== 0 || !unit.isDead)) {
        const nextUnits = new Map(unitsById);
        nextUnits.set(event.playerId, { ...unit, hp: 0, isDead: true });
        unitsById = nextUnits;
      }
      break;
    }

    case "CAST_START": {
      const unit = unitsById.get(event.actorId);
      if (unit && !unit.castingSlots.has(event.weaponIndex)) {
        const nextCasting = new Set(unit.castingSlots);
        nextCasting.add(event.weaponIndex);
        const nextUnits = new Map(unitsById);
        nextUnits.set(event.actorId, { ...unit, castingSlots: nextCasting });
        unitsById = nextUnits;
      }
      slotsByActorId = updateSlotForActor(
        slotsByActorId,
        event.actorId,
        event.weaponIndex,
        (slot) => ({
          ...slot,
          lastCastStart: {
            timestamp: event.timestamp,
            duration: event.duration,
          },
        }),
      );
      break;
    }

    case "CAST_COMPLETE":
    case "CAST_CANCEL": {
      const unit = unitsById.get(event.actorId);
      if (unit && unit.castingSlots.has(event.weaponIndex)) {
        const nextCasting = new Set(unit.castingSlots);
        nextCasting.delete(event.weaponIndex);
        const nextUnits = new Map(unitsById);
        nextUnits.set(event.actorId, { ...unit, castingSlots: nextCasting });
        unitsById = nextUnits;
      }
      slotsByActorId = updateSlotForActor(
        slotsByActorId,
        event.actorId,
        event.weaponIndex,
        (slot) => ({
          ...slot,
          lastCastEndTimestamp: event.timestamp,
        }),
      );
      break;
    }

    case "COOLDOWN": {
      slotsByActorId = updateSlotForActor(
        slotsByActorId,
        event.actorId,
        event.weaponIndex,
        (slot) => ({
          ...slot,
          lastCooldown: {
            id: event.id,
            timestamp: event.timestamp,
            duration: event.duration,
          },
          hasteReductionSinceLastCooldown: 0,
        }),
      );
      break;
    }

    case "SYNERGY": {
      // source 슬롯 갱신
      slotsByActorId = updateSlotForActor(
        slotsByActorId,
        event.actorId,
        event.sourceSlotIndex,
        (slot) => ({
          ...slot,
          lastSourceSynergy: event,
        }),
      );

      // target 슬롯들 갱신 (시너지 배지 + 쿨다운 이후 가속 누적)
      const hasteTicks =
        event.hasteTicks && event.hasteTicks > 0 ? event.hasteTicks : 0;
      for (const targetSlotIndex of event.targetSlotIndices) {
        slotsByActorId = updateSlotForActor(
          slotsByActorId,
          event.actorId,
          targetSlotIndex,
          (slot) => {
            const shouldAddHaste =
              hasteTicks > 0 &&
              slot.lastCooldown !== null &&
              event.timestamp > slot.lastCooldown.timestamp;
            return {
              ...slot,
              lastTargetSynergy: event,
              hasteReductionSinceLastCooldown: shouldAddHaste
                ? slot.hasteReductionSinceLastCooldown + hasteTicks
                : slot.hasteReductionSinceLastCooldown,
            };
          },
        );
      }
      break;
    }

    case "ATTACK":
    case "DETONATE":
    case "REACTIVE_PROC":
    case "BATTLE_END":
      break;
  }

  return {
    primaryPlayerId: state.primaryPlayerId,
    playerVitals,
    retreatGauge,
    unitOrder,
    unitsById,
    summonedUnits,
    deadUnitIds,
    recentCombatantIds,
    slotsByActorId,
    recentLogEntries,
    pendingAttack,
    nextSequence: sequence + 1,
  };
}

export function getSlotProjection(
  state: CombatProjectionState,
  actorId: string | undefined,
  slotIndex: number,
): SlotCombatProjection | null {
  if (!actorId) return null;
  return state.slotsByActorId.get(actorId)?.[slotIndex] ?? null;
}

// 가속으로 줄어든 만큼을 뺀 남은 재사용 틱. 쓸 수 있으면 0
export function getRemainingCooldownTicks(
  slot: SlotCombatProjection | null,
  currentTime: number,
): number {
  if (!slot?.lastCooldown) return 0;
  const { timestamp, duration } = slot.lastCooldown;
  const elapsed =
    currentTime - timestamp + slot.hasteReductionSinceLastCooldown;
  return Math.max(0, duration - elapsed);
}

export function resolveAutoFocusedUnitId(
  state: Pick<
    CombatProjectionState,
    "unitOrder" | "unitsById" | "recentCombatantIds"
  >,
  characterId: string | undefined,
  options: { fallbackToDead: boolean },
): string | null {
  const selfUnit = characterId ? state.unitsById.get(characterId) : undefined;
  const selfTeamId = selfUnit?.teamId;

  let firstAliveEnemyId: string | null = null;
  let firstAliveUnitId: string | null = null;
  let firstAnyUnitId: string | null = null;

  for (const id of state.unitOrder) {
    if (id === characterId) continue;
    const unit = state.unitsById.get(id);
    if (!unit) continue;
    if (firstAnyUnitId === null) {
      firstAnyUnitId = id;
    }
    if (!unit.isDead) {
      if (firstAliveUnitId === null) {
        firstAliveUnitId = id;
      }
      const isAlly = Boolean(selfTeamId && unit.teamId === selfTeamId);
      if (!isAlly && firstAliveEnemyId === null) {
        firstAliveEnemyId = id;
      }
    }
  }

  if (firstAliveUnitId === null) {
    return options.fallbackToDead ? firstAnyUnitId : null;
  }

  for (const id of state.recentCombatantIds) {
    if (id === characterId) continue;
    const unit = state.unitsById.get(id);
    if (unit && !unit.isDead) {
      return id;
    }
  }

  return firstAliveEnemyId ?? firstAliveUnitId;
}
