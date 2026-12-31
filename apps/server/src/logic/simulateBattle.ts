import {
  aggregateGenePassives,
  type BattleCombatant,
  type BattleDeathCause,
  type BattleEvent,
  type BattleLog,
  type BattleLogEntry,
  type DetonateEffect,
  FATIGUE_RULES,
  getWeaponTags,
  type PlayerState,
  type PlayerVirtualWeapon,
  type ReactiveTriggerEvent,
  resolveGeneActiveWeapons,
  resolveSynergyTargets,
  type SlotModifier,
  type StatusId,
  type WeaponData,
  type WeaponTag,
} from "@webgame/types";

export const MAX_SUMMON_COUNT_PER_USE = 10;
export const MAX_ACTIVE_SUMMONS_PER_SUMMONER = 10;
export const MAX_TOTAL_SUMMONS_PER_BATTLE = 64;
export const MAX_TOTAL_COMBATANTS = 64;
export const MAX_NTH_HIT_DAMAGE_MULTIPLIER = 5;
export const MAX_NTH_HIT_BONUS_DAMAGE = 200;
export const MAX_EXECUTE_MULTIPLIER = 5;
export const MAX_EXECUTE_BONUS_DAMAGE = 200;
export const MAX_SHIELD_DAMAGE_RATIO = 2;
export const MAX_SHIELD_DAMAGE_BONUS = 200;
export const MAX_RAMP_STACKS = 20;
export const MAX_RAMP_BONUS = 200;
export const LOW_HP_TARGET_RATIO = 0.25;
export const DEFAULT_MAIN_AGGRO_WEIGHT = 1.0;
export const DEFAULT_SUMMON_AGGRO_WEIGHT = 0.85;
const AGGRO_WEIGHT_SCORE_SCALE = 15;
export const MAX_JAM_FROZEN_SLOTS = 1;
export const MAX_GENE_ACTIVE_USES_PER_TICK = 1;
export const INTERRUPT_STAMINA_REFUND_RATIO = 0.5;
export const INTERRUPT_IMMUNITY_TICKS = 6;
export const HASTE_OVERFLOW_DAMAGE_PER_TICK = 2;
export const MAX_HASTE_OVERFLOW_DAMAGE_BONUS = 6;
export const HASTE_OVERFLOW_CRIT_PER_TICK = 0.08;
export const MAX_HASTE_OVERFLOW_CRIT_BONUS = 0.24;

interface SimulationOptions {
  retreat?: {
    playerId: string;
    multiplier: number;
    onReady: (damageEventId: string, state: PlayerState[]) => void;
  };

  random?: () => number;
  maxTicks?: number;
}

interface SimWeapon extends Omit<WeaponData, "tags"> {
  tags: readonly WeaponTag[];
  currentCooldown: number;
  castingTicksRemaining: number;
  castStaminaPaid: number;
  interruptImmuneUntilTick: number;
  isTriggered: boolean;
  activationCount: number;
  reactiveCounter: number;
  reactiveProcsThisTick: number;
  pendingDamageBonus: number;
  pendingCritBonus: number;
  pendingHasteDamageBonus: number;
  pendingHasteCritBonus: number;
  pendingShieldBonus: number;
  pendingModifiers: SlotModifier[];
  rampStacks: number;
  rampDamageBonus: number;
  rampShieldBonus: number;
}

function applyHasteToWeapon(targetWeapon: SimWeapon, hasteTicks: number): void {
  if (hasteTicks <= 0) return;
  let used = 0;
  let overflow = 0;
  if (targetWeapon.castingTicksRemaining > 0) {
    const reducible = Math.max(0, targetWeapon.castingTicksRemaining - 1);
    used = Math.min(reducible, hasteTicks);
    targetWeapon.castingTicksRemaining -= used;
    overflow = hasteTicks - used;
  } else {
    used = Math.min(targetWeapon.currentCooldown, hasteTicks);
    targetWeapon.currentCooldown -= used;
    overflow = hasteTicks - used;
  }
  if (
    overflow > 0 &&
    targetWeapon.damage > 0 &&
    targetWeapon.activationCount > 0
  ) {
    targetWeapon.pendingHasteDamageBonus = Math.min(
      MAX_HASTE_OVERFLOW_DAMAGE_BONUS,
      targetWeapon.pendingHasteDamageBonus +
        overflow * HASTE_OVERFLOW_DAMAGE_PER_TICK,
    );
    targetWeapon.pendingHasteCritBonus = Math.min(
      MAX_HASTE_OVERFLOW_CRIT_BONUS,
      targetWeapon.pendingHasteCritBonus +
        overflow * HASTE_OVERFLOW_CRIT_PER_TICK,
    );
  }
}

function upsertSlotModifier(
  modifiers: SlotModifier[],
  next: SlotModifier,
): void {
  const existingIdx = modifiers.findIndex((m) => m.kind === next.kind);
  if (existingIdx < 0) {
    modifiers.push(next);
    return;
  }
  const prev = modifiers[existingIdx]!;
  if (prev.kind === "ECHO" && next.kind === "ECHO") {
    modifiers[existingIdx] = {
      kind: "ECHO",
      powerRatio: Math.max(prev.powerRatio ?? 0.6, next.powerRatio ?? 0.6),
    };
  } else if (prev.kind === "SHIELD_PIERCE" && next.kind === "SHIELD_PIERCE") {
    modifiers[existingIdx] = {
      kind: "SHIELD_PIERCE",
      ratio: Math.max(prev.ratio, next.ratio),
    };
  } else if (prev.kind === "INTERRUPT" && next.kind === "INTERRUPT") {
    modifiers[existingIdx] = {
      kind: "INTERRUPT",
      bonusDamage: Math.max(prev.bonusDamage ?? 0, next.bonusDamage ?? 0),
    };
  } else {
    modifiers[existingIdx] = next;
  }
}

function consumeSlotModifier<K extends SlotModifier["kind"]>(
  modifiers: SlotModifier[],
  kind: K,
): Extract<SlotModifier, { kind: K }> | undefined {
  const idx = modifiers.findIndex((m) => m.kind === kind);
  if (idx < 0) return undefined;
  const [removed] = modifiers.splice(idx, 1);
  return removed as Extract<SlotModifier, { kind: K }>;
}

interface SimCombatant extends Omit<BattleCombatant, "weapons"> {
  shield: number;
  statuses: Partial<Record<StatusId, number>>;
  statusSourceTeams?: Partial<Record<StatusId, string>>;
  statusSources?: Partial<
    Record<StatusId, { actorId: string; weaponIndex?: number }>
  >;
  weapons: Array<SimWeapon | null>;
  equippedSlotCount: number;
  currentGeneActiveIndex: number;
  geneCritChanceBonus?: number;
  geneSummonAliveMeleeBonus?: number;
  geneSummonAliveRangedBonus?: number;
  isSummon?: boolean;
  summonerId?: string;
  summonMasterId?: string;
  aggroWeight?: number;
}

function capturePlayers(players: SimCombatant[]): PlayerState[] {
  return players.map((player) => {
    const virtualWeapons: PlayerVirtualWeapon[] = [];
    for (let i = player.equippedSlotCount; i < player.weapons.length; i++) {
      const weapon = player.weapons[i];
      if (!weapon) continue;
      virtualWeapons.push({
        slotIndex: i,
        id: weapon.id,
        name: weapon.name,
        source: weapon.id.startsWith("gene-react-")
          ? "GENE_REACTIVE"
          : "GENE_ACTIVE",
        tags: [...weapon.tags],
      });
    }
    return {
      id: player.id,
      teamId: player.teamId,
      name: player.displayName ?? player.id,
      hp: player.hp,
      maxHp: player.maxHp,
      shield: player.shield,
      stamina: player.stamina,
      maxStamina: player.maxStamina,
      ...(player.fatigue !== undefined ? { fatigue: player.fatigue } : {}),
      ...(player.maxFatigue !== undefined
        ? { maxFatigue: player.maxFatigue }
        : {}),
      weight: player.weight,
      maxWeight: player.maxWeight,
      time: player.time,
      ...(player.isSummon ? { isSummon: true } : {}),
      ...(player.summonerId ? { summonerId: player.summonerId } : {}),
      weapons: player.weapons
        .slice(0, player.equippedSlotCount)
        .map((weapon) =>
          weapon
            ? {
                id: weapon.id,
                name: weapon.name,
                damage: weapon.damage,
                staminaCost: weapon.staminaCost,
                cooldownTicks: weapon.cooldownTicks,
                castTicks: weapon.castTicks,
                weight: weapon.weight,
                tags: [...weapon.tags],
              }
            : null,
        ),
      ...(virtualWeapons.length > 0 ? { virtualWeapons } : {}),
    };
  });
}

function aliveTeams(players: SimCombatant[]): Set<string> {
  const teams = new Set<string>();
  for (const player of players) {
    if (player.hp > 0) teams.add(player.teamId);
  }
  return teams;
}

function hasMultipleAliveTeams(players: SimCombatant[]): boolean {
  let firstTeamId: string | undefined;
  for (const player of players) {
    if (player.hp <= 0) continue;
    if (firstTeamId === undefined) {
      firstTeamId = player.teamId;
    } else if (player.teamId !== firstTeamId) {
      return true;
    }
  }
  return false;
}

function hasAnyAliveCombatant(players: SimCombatant[]): boolean {
  for (const player of players) {
    if (player.hp > 0) return true;
  }
  return false;
}

function hasActiveSummonBySummoner(
  players: SimCombatant[],
  summonerId: string,
): boolean {
  for (const p of players) {
    if (p.hp > 0 && p.isSummon && p.summonerId === summonerId) {
      return true;
    }
  }
  return false;
}

function getEffectiveSummonMaxActive(maxActive?: number): number {
  if (maxActive === undefined || !Number.isFinite(maxActive)) {
    return MAX_ACTIVE_SUMMONS_PER_SUMMONER;
  }
  return Math.min(
    Math.max(0, Math.floor(maxActive)),
    MAX_ACTIVE_SUMMONS_PER_SUMMONER,
  );
}

function meetsHpThreshold(
  actor: SimCombatant,
  hpThreshold: number,
  strictBelowFull = false,
): boolean {
  if (actor.hp <= 0) return false;
  if (strictBelowFull && hpThreshold >= 1) {
    return actor.hp < actor.maxHp;
  }
  return actor.hp <= actor.maxHp * hpThreshold + 1e-9;
}

function canUseEffect(
  actor: SimCombatant,
  weapon: SimWeapon,
  players: SimCombatant[],
  pendingSummons: SimCombatant[],
  summonCounter: number,
) {
  const effect = weapon.effect;
  const hasAction =
    weapon.damage > 0 ||
    Boolean(effect?.amount) ||
    Boolean(effect?.shieldGain) ||
    Boolean(effect?.target) ||
    Boolean(effect?.staminaRestore) ||
    Boolean(effect?.perTag) ||
    Boolean(effect?.summon) ||
    Boolean(effect?.applyStatus) ||
    Boolean(effect?.detonate) ||
    Boolean(effect?.nthHitBonus) ||
    Boolean(effect?.shieldDamageRatio);
  if (!hasAction) return false;
  if (effect?.oncePerBattle && weapon.isTriggered) return false;
  if (
    effect?.type === "SUMMON" &&
    effect.summon &&
    weapon.damage <= 0 &&
    !effect.amount &&
    !effect.shieldGain &&
    !effect.target &&
    !effect.staminaRestore &&
    !effect.perTag
  ) {
    const summonDef = effect.summon;
    const targetShield = summonDef.shieldOnSummon ?? 0;
    let activeCount = 0;
    let summonerActiveCount = 0;
    let needsRefresh = false;
    const scanSummons = (list: SimCombatant[]) => {
      for (const p of list) {
        if (p.hp <= 0 || p.summonerId !== actor.id) continue;
        if (p.isSummon) {
          summonerActiveCount++;
        }
        if (p.summonMasterId === summonDef.id) {
          activeCount++;
          if (p.hp < p.maxHp || p.shield < targetShield) {
            needsRefresh = true;
          }
        }
      }
    };
    scanSummons(players);
    scanSummons(pendingSummons);
    if (summonDef.respawnOnlyWhenEmpty && activeCount > 0) {
      return false;
    }
    const effectiveMaxActive = getEffectiveSummonMaxActive(summonDef.maxActive);
    const isAtCapacity =
      activeCount >= effectiveMaxActive ||
      summonerActiveCount >= MAX_ACTIVE_SUMMONS_PER_SUMMONER ||
      summonCounter >= MAX_TOTAL_SUMMONS_PER_BATTLE ||
      players.length + pendingSummons.length >= MAX_TOTAL_COMBATANTS;
    if (isAtCapacity) {
      if (activeCount > 0 && summonDef.healOnReactivate) {
        if (!needsRefresh) return false;
      } else {
        return false;
      }
    }
  }
  const isPureHeal =
    effect?.type === "HEAL" &&
    weapon.damage <= 0 &&
    !effect.shieldGain &&
    !effect.target &&
    !effect.staminaRestore &&
    !effect.perTag;
  if (effect?.hpThreshold !== undefined) {
    return meetsHpThreshold(actor, effect.hpThreshold, isPureHeal);
  }
  if (isPureHeal) {
    return actor.hp > 0 && actor.hp < actor.maxHp;
  }
  return true;
}

function getAggroWeight(combatant: SimCombatant): number {
  if (
    combatant.aggroWeight !== undefined &&
    Number.isFinite(combatant.aggroWeight) &&
    combatant.aggroWeight > 0
  ) {
    return combatant.aggroWeight;
  }
  return combatant.isSummon
    ? DEFAULT_SUMMON_AGGRO_WEIGHT
    : DEFAULT_MAIN_AGGRO_WEIGHT;
}

function getSafeHpRatio(combatant: SimCombatant): number {
  if (!Number.isFinite(combatant.maxHp) || combatant.maxHp <= 0) {
    return 1;
  }
  return Math.max(0, Math.min(1, combatant.hp / combatant.maxHp));
}

function findTarget(
  actor: SimCombatant,
  weapon: SimWeapon,
  players: SimCombatant[],
  random: () => number,
) {
  if (weapon.strategy === "RANDOM") {
    let enemyCount = 0;
    let totalWeight = 0;
    let lastEnemy: SimCombatant | undefined;
    for (const player of players) {
      if (player.teamId === actor.teamId || player.hp <= 0) continue;
      enemyCount++;
      totalWeight += getAggroWeight(player);
      lastEnemy = player;
    }
    if (enemyCount === 0) {
      return undefined;
    }
    if (totalWeight <= 0) {
      let targetIndex = Math.floor(random() * enemyCount);
      for (const player of players) {
        if (player.teamId === actor.teamId || player.hp <= 0) continue;
        if (targetIndex === 0) return player;
        targetIndex--;
      }
      return lastEnemy;
    }
    let roll = random() * totalWeight;
    for (const player of players) {
      if (player.teamId === actor.teamId || player.hp <= 0) continue;
      roll -= getAggroWeight(player);
      if (roll < 0) {
        return player;
      }
    }
    return lastEnemy;
  }
  let bestEnemy: SimCombatant | undefined;
  let bestScore = -Infinity;
  for (const enemy of players) {
    if (enemy.teamId === actor.teamId || enemy.hp <= 0) continue;
    const hpRatio = getSafeHpRatio(enemy);
    let score =
      100 + (hpRatio <= LOW_HP_TARGET_RATIO ? 50 : 0) + (1 - hpRatio) * 10;
    if (weapon.strategy === "WEAKEST") score += (1 - hpRatio) * 50;
    if (weapon.strategy === "STRONGEST") score += hpRatio * 50;
    score += (getAggroWeight(enemy) - 1) * AGGRO_WEIGHT_SCORE_SCALE;
    score += random() * 15;
    if (bestEnemy === undefined || score > bestScore) {
      bestEnemy = enemy;
      bestScore = score;
    }
  }
  return bestEnemy;
}

/** 서버가 실행하는 전투 규칙. 입력과 난수 원본을 변경하지 않는다. */
export function simulateBattle(
  players: BattleCombatant[],
  { random = Math.random, maxTicks = 5000, retreat }: SimulationOptions = {},
): BattleLog {
  if (!Number.isInteger(maxTicks) || maxTicks < 1)
    throw new Error("Invalid tick limit");
  if (new Set(players.map((player) => player.id)).size !== players.length) {
    throw new Error("Duplicate combatant id");
  }

  const simPlayers: SimCombatant[] = players.map((player) => {
    const buff = (player.fatigue ?? 1) > 0 ? player.activeFoodBuff : null;
    const genePassives = aggregateGenePassives(player.geneIds, {
      equippedWeapons: player.weapons,
      weight: player.weight,
      maxWeight: player.maxWeight,
    });
    const maxHpBonus = buff?.maxHpBonus ?? 0;
    const startingShieldBonus = buff?.startingShieldBonus ?? 0;
    const maxHp = player.maxHp + maxHpBonus;
    const hp = Math.min(maxHp, player.hp + maxHpBonus);
    const buildSimWeapon = (weapon: WeaponData): SimWeapon => {
      const tags = getWeaponTags(weapon);
      let damage = weapon.damage;
      let cooldownTicks = weapon.cooldownTicks;
      if (buff) {
        if (
          weapon.damage > 0 &&
          tags.includes("MELEE") &&
          buff.meleeDamageBonus
        ) {
          damage += buff.meleeDamageBonus;
        }
        if (tags.includes("RANGED") && buff.rangedCooldownReductionTicks) {
          cooldownTicks = Math.max(
            1,
            cooldownTicks - buff.rangedCooldownReductionTicks,
          );
        }
        if (
          weapon.damage > 0 &&
          buff.tagDamageBonus &&
          tags.includes(buff.tagDamageBonus.tag)
        ) {
          damage += buff.tagDamageBonus.amount;
        }
      }
      if (damage > 0) {
        if (tags.includes("MELEE") && genePassives.meleeDamageBonus) {
          damage += genePassives.meleeDamageBonus;
        }
        if (tags.includes("RANGED") && genePassives.rangedDamageBonus) {
          damage += genePassives.rangedDamageBonus;
        }
      }
      let tagPct = 0;
      for (const tag of tags) {
        tagPct += genePassives.tagBonusPct[tag] ?? 0;
      }
      const tagMult = tagPct > 0 ? 1 + tagPct / 100 : 1;
      if (tagMult > 1 && damage > 0) {
        damage = Math.max(1, Math.round(damage * tagMult));
      }
      const effect = weapon.effect ? { ...weapon.effect } : undefined;
      if (effect && tagMult > 1) {
        if (effect.amount && effect.amount > 0) {
          effect.amount = Math.max(1, Math.round(effect.amount * tagMult));
        }
        if (effect.shieldGain && effect.shieldGain > 0) {
          effect.shieldGain = Math.max(
            1,
            Math.round(effect.shieldGain * tagMult),
          );
        }
      }
      return {
        ...weapon,
        damage,
        cooldownTicks,
        tags,
        effect,
        currentCooldown: Math.max(
          0,
          Math.floor(weapon.initialCooldownTicks ?? 0),
        ),
        castingTicksRemaining: 0,
        castStaminaPaid: 0,
        interruptImmuneUntilTick: 0,
        isTriggered: false,
        activationCount: 0,
        reactiveCounter: 0,
        reactiveProcsThisTick: 0,
        pendingDamageBonus: 0,
        pendingCritBonus: 0,
        pendingHasteDamageBonus: 0,
        pendingHasteCritBonus: 0,
        pendingShieldBonus: 0,
        pendingModifiers: [],
        rampStacks: 0,
        rampDamageBonus: 0,
        rampShieldBonus: 0,
      };
    };
    const equippedWeapons = player.weapons.map((weapon) =>
      weapon ? buildSimWeapon(weapon) : null,
    );
    const geneActiveWeapons = resolveGeneActiveWeapons(player.geneIds).map(
      (geneWeapon) => buildSimWeapon(geneWeapon),
    );
    const equippedSlotCount = equippedWeapons.length;
    const initialWeaponIndex =
      equippedSlotCount > 0
        ? (((player.currentWeaponIndex ?? 0) % equippedSlotCount) +
            equippedSlotCount) %
          equippedSlotCount
        : 0;
    return {
      ...player,
      hp,
      maxHp,
      shield: genePassives.startingShield + startingShieldBonus,
      statuses: {},
      geneCritChanceBonus: genePassives.critChanceBonus,
      geneSummonAliveMeleeBonus: genePassives.summonAliveMeleeBonus,
      geneSummonAliveRangedBonus: genePassives.summonAliveRangedBonus,
      weapons: [...equippedWeapons, ...geneActiveWeapons],
      equippedSlotCount,
      currentWeaponIndex: initialWeaponIndex,
      currentGeneActiveIndex: 0,
    };
  });
  const simPlayerById = new Map<string, SimCombatant>();
  for (const player of simPlayers) {
    simPlayerById.set(player.id, player);
  }
  const initialState = { players: capturePlayers(simPlayers) };
  const timeline: BattleLogEntry[] = [];
  let eventCounter = 0;
  let summonCounter = 0;
  let currentTick = 0;
  const retreatTargetInitial = retreat
    ? simPlayerById.get(retreat.playerId)
    : undefined;
  const retreatStartingHp = retreatTargetInitial
    ? Math.max(1, retreatTargetInitial.hp)
    : 1;
  const retreatMaxHp = retreatTargetInitial
    ? Math.max(1, retreatTargetInitial.maxHp)
    : 1;
  const missingHpRatio = Math.max(
    0,
    Math.min(1, (retreatMaxHp - retreatStartingHp) / retreatMaxHp),
  );
  const initialRetreatGauge = Math.min(50, missingHpRatio * 50);
  const SHIELD_RETREAT_DAMAGE_WEIGHT = 0.5;
  let retreatGauge = initialRetreatGauge;
  let retreatDamage = 0;
  let retreatCheckpointEmitted = false;
  const teamDirectDamage = new Map<string, number>();
  let overloadSimultaneousDeathTeams: string[] = [];
  const deadUnitIds = new Set<string>(
    simPlayers.filter((player) => player.hp <= 0).map((player) => player.id),
  );
  const lastFatalCauseByUnitId = new Map<string, BattleDeathCause>();
  const generateId = () => `event-${eventCounter++}`;

  while (hasMultipleAliveTeams(simPlayers) && currentTick < maxTicks) {
    currentTick++;
    const events: BattleEvent[] = [];
    const pendingSummons: SimCombatant[] = [];
    const queuedOffenseActions: Array<() => void> = [];
    let pendingRetreatEventId: string | null = null;
    let pendingRetreatSnapshot: PlayerState[] | null = null;
    let inActionPhase = false;
    let reactiveDepth = 0;
    const MAX_REACTIVE_DEPTH = 3;
    const MAX_REACTIVE_PROCS_PER_TICK = 2;
    for (const unit of simPlayers) {
      for (const w of unit.weapons) {
        if (w) w.reactiveProcsThisTick = 0;
      }
    }
    const sustainMultiplier =
      currentTick < 30 ? 1 : Math.max(0, 10 - (currentTick - 30)) / 10;
    const emit = (event: BattleEvent) => events.push(event);
    const changeStamina = (actor: SimCombatant, stamina: number) => {
      if (actor.stamina === stamina) return;
      actor.stamina = stamina;
      emit({
        id: generateId(),
        type: "STAMINA_CHANGE",
        playerId: actor.id,
        currentStamina: stamina,
        timestamp: currentTick,
      });
    };

    const handleUnitDeath = (unit: SimCombatant) => {
      if (deadUnitIds.has(unit.id)) return;
      deadUnitIds.add(unit.id);
      const cause = lastFatalCauseByUnitId.get(unit.id);
      emit({
        id: generateId(),
        type: "DEATH",
        playerId: unit.id,
        ...(cause ? { cause } : {}),
        timestamp: currentTick,
      });
      unit.weapons.forEach((w, idx) => {
        if (w && w.castingTicksRemaining > 0) {
          emit({
            id: generateId(),
            type: "CAST_CANCEL",
            actorId: unit.id,
            weaponIndex: idx,
            reason: "DEATH",
            timestamp: currentTick,
          });
          w.castingTicksRemaining = 0;
          w.castStaminaPaid = 0;
        }
      });
      const killDependentSummons = (list: SimCombatant[]) => {
        for (const dependent of list) {
          if (
            dependent.summonerId === unit.id &&
            dependent.hp > 0 &&
            !deadUnitIds.has(dependent.id)
          ) {
            dependent.hp = 0;
            dependent.shield = 0;
            deadUnitIds.add(dependent.id);
            emit({
              id: generateId(),
              type: "DEATH",
              playerId: dependent.id,
              cause: { kind: "SUMMONER_DEATH", actorId: unit.id },
              timestamp: currentTick,
            });
            dependent.weapons.forEach((w, idx) => {
              if (w && w.castingTicksRemaining > 0) {
                emit({
                  id: generateId(),
                  type: "CAST_CANCEL",
                  actorId: dependent.id,
                  weaponIndex: idx,
                  reason: "DEATH",
                  timestamp: currentTick,
                });
                w.castingTicksRemaining = 0;
                w.castStaminaPaid = 0;
              }
            });
          }
        }
      };
      killDependentSummons(simPlayers);
      killDependentSummons(pendingSummons);
      if (unit.isSummon && unit.summonerId) {
        const summoner = simPlayerById.get(unit.summonerId);
        if (summoner && summoner.hp > 0) {
          dispatchReactive(summoner, "SUMMON_DEATH");
        }
      }
    };

    const resolveDeaths = () => {
      let progressed = true;
      while (progressed) {
        progressed = false;
        for (const unit of simPlayers) {
          if (unit.hp <= 0 && !deadUnitIds.has(unit.id)) {
            progressed = true;
            handleUnitDeath(unit);
          }
        }
      }
    };

    const applyStatus = (
      target: SimCombatant,
      status: StatusId,
      stacks: number,
      sourceId?: string,
      weaponIndex?: number,
      fromReactive = false,
    ) => {
      if (stacks <= 0 || target.hp <= 0) return;
      const sourceUnit = sourceId ? simPlayerById.get(sourceId) : undefined;
      const source =
        !fromReactive && sourceUnit && sourceUnit.teamId !== target.teamId
          ? sourceUnit
          : undefined;
      const foodStatusBonus =
        source && (source.fatigue ?? 1) > 0
          ? (source.activeFoodBuff?.statusBonusStacks ?? 0)
          : 0;
      const effectiveStacks = stacks + Math.max(0, foodStatusBonus);
      const totalStacks = (target.statuses[status] ?? 0) + effectiveStacks;
      target.statuses[status] = totalStacks;
      if (sourceUnit && sourceUnit.teamId !== target.teamId) {
        if (!target.statusSourceTeams) target.statusSourceTeams = {};
        target.statusSourceTeams[status] = sourceUnit.teamId;
        if (!target.statusSources) target.statusSources = {};
        target.statusSources[status] = {
          actorId: sourceUnit.id,
          ...(weaponIndex !== undefined ? { weaponIndex } : {}),
        };
      }
      emit({
        id: generateId(),
        type: "STATUS_APPLY",
        targetId: target.id,
        status,
        stacks: effectiveStacks,
        totalStacks,
        ...(sourceId ? { sourceId } : {}),
        ...(weaponIndex !== undefined ? { weaponIndex } : {}),
        timestamp: currentTick,
      });
      if (source) {
        const sourceWeapon =
          weaponIndex !== undefined ? source.weapons[weaponIndex] : undefined;
        dispatchReactive(source, "STATUS_APPLY", {
          sourceSlotIndex: weaponIndex,
          sourceTags: sourceWeapon ? sourceWeapon.tags : undefined,
          status,
          target,
        });
      }
    };

    const applyDirectDamage = (
      target: SimCombatant,
      amount: number,
      options: {
        shieldPierce?: number;
        isCritical?: boolean;
        attacker?: SimCombatant;
        actorId?: string;
        weaponIndex?: number;
        attackerTeamId?: string;
        status?: StatusId;
        isDetonate?: boolean;
        deferDeath?: boolean;
      } = {},
    ) => {
      if (amount <= 0 || target.hp <= 0) return;
      const actorId = options.attacker?.id ?? options.actorId;
      const attackerTeamId = options.attacker?.teamId ?? options.attackerTeamId;
      if (attackerTeamId && attackerTeamId !== target.teamId) {
        teamDirectDamage.set(
          attackerTeamId,
          (teamDirectDamage.get(attackerTeamId) ?? 0) + amount,
        );
      }
      const clampedPierce = Math.max(0, Math.min(1, options.shieldPierce ?? 0));
      const previousShield = target.shield;
      const shieldableAmount = Math.floor(amount * (1 - clampedPierce));
      const absorbedShield = Math.min(target.shield, shieldableAmount);
      target.shield -= absorbedShield;
      const hpDamage = amount - absorbedShield;
      const previousHp = target.hp;
      target.hp = Math.max(0, target.hp - hpDamage);
      const tracksRetreat = retreat?.playerId === target.id;
      const wasReady = retreatGauge >= 100;
      if (tracksRetreat) {
        const effectiveRetreatDamage =
          previousHp -
          target.hp +
          absorbedShield * SHIELD_RETREAT_DAMAGE_WEIGHT;
        retreatDamage += effectiveRetreatDamage;
        const retreatThreshold = Math.max(
          1,
          Math.min(target.maxHp * 0.4, retreatStartingHp * 0.5),
        );
        retreatGauge = Math.min(
          100,
          initialRetreatGauge +
            (retreatDamage * retreat.multiplier * 100) / retreatThreshold,
        );
      }
      const damageEventId = generateId();
      emit({
        id: damageEventId,
        type: "DAMAGE",
        targetId: target.id,
        ...(actorId ? { actorId } : {}),
        ...(options.weaponIndex !== undefined
          ? { weaponIndex: options.weaponIndex }
          : {}),
        amount,
        remainingHp: target.hp,
        isCritical: options.isCritical ?? false,
        ...(absorbedShield > 0 ? { absorbedShield } : {}),
        ...(target.shield > 0 || absorbedShield > 0
          ? { remainingShield: target.shield }
          : {}),
        ...(tracksRetreat && { retreatGauge }),
        timestamp: currentTick,
      });
      if (
        tracksRetreat &&
        !wasReady &&
        !retreatCheckpointEmitted &&
        retreatGauge >= 100 &&
        target.hp > 0 &&
        pendingRetreatEventId === null
      ) {
        pendingRetreatEventId = damageEventId;
        pendingRetreatSnapshot = capturePlayers(simPlayers);
      }
      if (target.hp <= 0) {
        if (previousHp > 0) {
          lastFatalCauseByUnitId.set(target.id, {
            kind: options.status
              ? "STATUS"
              : options.isDetonate
                ? "DETONATE"
                : "WEAPON",
            ...(actorId ? { actorId } : {}),
            ...(options.weaponIndex !== undefined
              ? { weaponIndex: options.weaponIndex }
              : {}),
            ...(options.status ? { status: options.status } : {}),
            amount,
          });
        }
        if (!options.deferDeath) {
          handleUnitDeath(target);
        }
      } else {
        if (previousShield > 0 && target.shield === 0) {
          dispatchReactive(target, "SHIELD_BREAK", {
            attacker: options.attacker,
          });
        }
        if (
          target.hp > 0 &&
          options.attacker &&
          options.attacker.teamId !== target.teamId
        ) {
          dispatchReactive(target, "ON_HIT_TAKEN", {
            attacker: options.attacker,
          });
        }
      }
    };

    const runDetonate = (
      source: SimCombatant,
      sourceWeaponIndex: number,
      target: SimCombatant,
      detonateEffect: DetonateEffect,
      deferDeath = inActionPhase,
    ) => {
      if (target.hp <= 0) return;
      const detonateStatuses: StatusId[] = detonateEffect.statuses ?? [
        "CORROSION",
        "OVERHEAT",
      ];
      let consumedStacks = 0;
      const cleared: StatusId[] = [];
      for (const statusId of detonateStatuses) {
        const s = target.statuses[statusId] ?? 0;
        if (s > 0) {
          consumedStacks += s;
          delete target.statuses[statusId];
          cleared.push(statusId);
        }
      }
      if (consumedStacks > 0) {
        const detonateDamage = consumedStacks * detonateEffect.damagePerStack;
        emit({
          id: generateId(),
          type: "DETONATE",
          actorId: source.id,
          targetId: target.id,
          weaponIndex: sourceWeaponIndex,
          consumedStacks,
          damage: detonateDamage,
          timestamp: currentTick,
        });
        applyDirectDamage(target, detonateDamage, {
          attacker: source,
          weaponIndex: sourceWeaponIndex,
          isDetonate: true,
          deferDeath,
        });
        for (const statusId of cleared) {
          emit({
            id: generateId(),
            type: "STATUS_TICK",
            targetId: target.id,
            status: statusId,
            remainingStacks: 0,
            remainingHp: target.hp,
            timestamp: currentTick,
          });
        }
      }
    };

    const dispatchReactive = (
      owner: SimCombatant,
      trigger: ReactiveTriggerEvent,
      context?: {
        sourceSlotIndex?: number;
        sourceTags?: readonly WeaponTag[];
        status?: StatusId;
        target?: SimCombatant;
        attacker?: SimCombatant;
      },
    ) => {
      const allowZeroHp =
        inActionPhase &&
        (trigger === "ADJACENT_USE" ||
          trigger === "EQUIPPED_USE" ||
          trigger === "ALLY_CRIT" ||
          trigger === "ON_SELF_CRIT" ||
          trigger === "STATUS_APPLY");
      if (
        (!allowZeroHp && owner.hp <= 0) ||
        (!inActionPhase && !hasMultipleAliveTeams(simPlayers)) ||
        reactiveDepth >= MAX_REACTIVE_DEPTH
      ) {
        return;
      }
      for (let idx = 0; idx < owner.weapons.length; idx++) {
        if (
          (!allowZeroHp && owner.hp <= 0) ||
          (!inActionPhase && !hasMultipleAliveTeams(simPlayers))
        ) {
          break;
        }
        const w = owner.weapons[idx];
        const reactive = w?.effect?.reactive;
        if (!w || !reactive || reactive.on !== trigger) continue;
        if (w.reactiveProcsThisTick >= MAX_REACTIVE_PROCS_PER_TICK) continue;
        if (trigger === "ON_SELF_CRIT") {
          if (
            context?.sourceSlotIndex === undefined ||
            idx !== context.sourceSlotIndex
          ) {
            continue;
          }
        }
        if (trigger === "ADJACENT_USE") {
          if (
            context?.sourceSlotIndex === undefined ||
            !resolveSynergyTargets(
              owner.weapons,
              idx,
              "ADJACENT",
              undefined,
              owner.equippedSlotCount,
            ).includes(context.sourceSlotIndex)
          ) {
            continue;
          }
        }
        if (reactive.triggerTag) {
          const tags = context?.sourceTags;
          if (!tags || !tags.includes(reactive.triggerTag)) {
            continue;
          }
        }
        if (reactive.triggerTags && reactive.triggerTags.length > 0) {
          const tags = context?.sourceTags;
          if (!tags || !reactive.triggerTags.some((t) => tags.includes(t))) {
            continue;
          }
        }
        if (reactive.triggerStatuses && reactive.triggerStatuses.length > 0) {
          if (
            !context?.status ||
            !reactive.triggerStatuses.includes(context.status)
          ) {
            continue;
          }
        }
        w.reactiveCounter += 1;
        const every = reactive.every ?? 1;
        if (w.reactiveCounter % every !== 0) continue;

        w.reactiveProcsThisTick += 1;
        reactiveDepth += 1;
        try {
          emit({
            id: generateId(),
            type: "REACTIVE_PROC",
            actorId: owner.id,
            weaponIndex: idx,
            trigger,
            timestamp: currentTick,
          });
          if (reactive.selfHasteTicks && reactive.selfHasteTicks > 0) {
            w.currentCooldown = Math.max(
              0,
              w.currentCooldown - reactive.selfHasteTicks,
            );
          }
          if (reactive.staminaRestore && reactive.staminaRestore > 0) {
            changeStamina(
              owner,
              Math.min(
                owner.maxStamina,
                owner.stamina + reactive.staminaRestore,
              ),
            );
          }
          if (reactive.shieldGain && reactive.shieldGain > 0) {
            const gain = Math.floor(reactive.shieldGain * sustainMultiplier);
            if (gain > 0) {
              owner.shield += gain;
              emit({
                id: generateId(),
                type: "SHIELD",
                targetId: owner.id,
                actorId: owner.id,
                amount: gain,
                currentShield: owner.shield,
                weaponIndex: idx,
                timestamp: currentTick,
              });
            }
          }
          if (
            reactive.healAmount &&
            reactive.healAmount > 0 &&
            owner.hp > 0 &&
            owner.hp < owner.maxHp
          ) {
            const healGain = Math.floor(
              reactive.healAmount * sustainMultiplier,
            );
            if (healGain > 0) {
              const beforeHp = owner.hp;
              owner.hp = Math.min(owner.maxHp, owner.hp + healGain);
              emit({
                id: generateId(),
                type: "HEAL",
                targetId: owner.id,
                actorId: owner.id,
                weaponIndex: idx,
                amount: owner.hp - beforeHp,
                remainingHp: owner.hp,
                timestamp: currentTick,
              });
            }
          }
          if (
            reactive.hasteTarget &&
            ((reactive.hasteTicks && reactive.hasteTicks > 0) ||
              reactive.grantModifier)
          ) {
            const targets = resolveSynergyTargets(
              owner.weapons,
              idx,
              reactive.hasteTarget,
              reactive.targetTag,
              owner.equippedSlotCount,
            );
            for (const targetIdx of targets) {
              const targetWeapon = owner.weapons[targetIdx];
              if (!targetWeapon) continue;
              if (reactive.hasteTicks && reactive.hasteTicks > 0) {
                applyHasteToWeapon(targetWeapon, reactive.hasteTicks);
              }
              if (reactive.grantModifier) {
                upsertSlotModifier(
                  targetWeapon.pendingModifiers,
                  reactive.grantModifier,
                );
              }
            }
            if (targets.length > 0) {
              emit({
                id: generateId(),
                type: "SYNERGY",
                actorId: owner.id,
                sourceSlotIndex: idx,
                targetSlotIndices: targets,
                ...(reactive.hasteTicks
                  ? { hasteTicks: reactive.hasteTicks }
                  : {}),
                ...(reactive.grantModifier
                  ? { modifier: reactive.grantModifier }
                  : {}),
                timestamp: currentTick,
              });
            }
          }
          if (reactive.damage && reactive.damage > 0) {
            const target =
              context?.attacker &&
              context.attacker.hp > 0 &&
              context.attacker.teamId !== owner.teamId
                ? context.attacker
                : findTarget(owner, w, simPlayers, random);
            if (target) {
              emit({
                id: generateId(),
                type: "ATTACK",
                actorId: owner.id,
                targetId: target.id,
                weaponIndex: idx,
                timestamp: currentTick,
              });
              applyDirectDamage(target, reactive.damage, {
                attacker: owner,
                weaponIndex: idx,
                deferDeath: inActionPhase,
              });
            }
          }
          if (reactive.applyStatus) {
            const statusTarget =
              context?.target &&
              context.target.hp > 0 &&
              context.target.teamId !== owner.teamId
                ? context.target
                : context?.attacker &&
                    context.attacker.hp > 0 &&
                    context.attacker.teamId !== owner.teamId
                  ? context.attacker
                  : findTarget(owner, w, simPlayers, random);
            if (statusTarget) {
              applyStatus(
                statusTarget,
                reactive.applyStatus.status,
                reactive.applyStatus.stacks,
                owner.id,
                idx,
                true,
              );
            }
          }
          if (reactive.detonate) {
            const detonateTarget =
              context?.target &&
              context.target.hp > 0 &&
              context.target.teamId !== owner.teamId
                ? context.target
                : context?.attacker &&
                    context.attacker.hp > 0 &&
                    context.attacker.teamId !== owner.teamId
                  ? context.attacker
                  : findTarget(owner, w, simPlayers, random);
            if (detonateTarget) {
              runDetonate(
                owner,
                idx,
                detonateTarget,
                reactive.detonate,
                inActionPhase,
              );
            }
          }
        } finally {
          reactiveDepth -= 1;
        }
      }
    };

    const useWeapon = (
      actor: SimCombatant,
      weaponIndex: number,
      weapon: SimWeapon,
    ) => {
      weapon.activationCount += 1;
      const eff = weapon.effect;
      if (eff) {
        weapon.isTriggered = true;
      }

      const triggerEvery = eff?.triggerEveryNHits ?? 1;
      const effectTriggered = weapon.activationCount % triggerEvery === 0;
      const hpThresholdMet =
        eff?.hpThreshold === undefined ||
        meetsHpThreshold(actor, eff.hpThreshold, false);
      const activeNthHitBonus = effectTriggered ? eff?.nthHitBonus : undefined;
      const currentRampDamage = weapon.rampDamageBonus;
      const currentRampShield = weapon.rampShieldBonus;
      const perTagRule = eff?.perTag;
      let perTagCount = 0;
      if (perTagRule) {
        const limit = Math.min(actor.equippedSlotCount, actor.weapons.length);
        for (let i = 0; i < limit; i++) {
          const w = actor.weapons[i];
          if (w && w.tags.includes(perTagRule.tag)) {
            perTagCount++;
          }
        }
      }
      const perTagDamage = (perTagRule?.damageBonus ?? 0) * perTagCount;
      const perTagShield = (perTagRule?.shieldGain ?? 0) * perTagCount;
      const perTagHeal = (perTagRule?.healAmount ?? 0) * perTagCount;
      const perTagStamina = (perTagRule?.staminaRestore ?? 0) * perTagCount;

      const selfShieldGain =
        effectTriggered && hpThresholdMet
          ? (eff?.shieldGain ?? 0) + perTagShield + currentRampShield
          : 0;
      const totalShieldGain = Math.floor(
        (selfShieldGain + weapon.pendingShieldBonus) * sustainMultiplier,
      );
      weapon.pendingShieldBonus = 0;
      if (totalShieldGain > 0) {
        actor.shield += totalShieldGain;
        emit({
          id: generateId(),
          type: "SHIELD",
          targetId: actor.id,
          actorId: actor.id,
          amount: totalShieldGain,
          currentShield: actor.shield,
          weaponIndex,
          timestamp: currentTick,
        });
      }

      const canHeal =
        eff?.type === "HEAL" &&
        eff.amount !== undefined &&
        eff.amount > 0 &&
        (eff.hpThreshold !== undefined
          ? meetsHpThreshold(actor, eff.hpThreshold, true)
          : actor.hp < actor.maxHp);
      const healPower = Math.floor(
        ((canHeal ? (eff.amount ?? 0) : 0) + perTagHeal) * sustainMultiplier,
      );
      if (healPower > 0 && actor.hp > 0 && actor.hp < actor.maxHp) {
        const beforeHp = actor.hp;
        actor.hp = Math.min(actor.maxHp, actor.hp + healPower);
        emit({
          id: generateId(),
          type: "HEAL",
          targetId: actor.id,
          actorId: actor.id,
          weaponIndex,
          amount: actor.hp - beforeHp,
          remainingHp: actor.hp,
          timestamp: currentTick,
        });
      }

      const executeAttackHit = (
        target: SimCombatant,
        hitDamage: number,
        critChance: number,
        shieldPierce: number,
        isEcho: boolean,
      ) => {
        const isCritical = random() < critChance;
        let amount = isCritical ? Math.floor(hitDamage * 1.5) : hitDamage;
        const corrosion = target.statuses.CORROSION ?? 0;
        if (corrosion > 0) {
          amount += corrosion * 2;
          const nextCorrosion = corrosion - 1;
          if (nextCorrosion > 0) {
            target.statuses.CORROSION = nextCorrosion;
          } else {
            delete target.statuses.CORROSION;
          }
          emit({
            id: generateId(),
            type: "STATUS_TICK",
            targetId: target.id,
            status: "CORROSION",
            remainingStacks: nextCorrosion,
            remainingHp: target.hp,
            timestamp: currentTick,
          });
        }
        emit({
          id: generateId(),
          type: "ATTACK",
          actorId: actor.id,
          targetId: target.id,
          weaponIndex,
          ...(isEcho ? { isEcho: true } : {}),
          timestamp: currentTick,
        });
        applyDirectDamage(target, amount, {
          shieldPierce,
          isCritical,
          attacker: actor,
          weaponIndex,
          deferDeath: true,
        });
        if (isCritical) {
          dispatchReactive(actor, "ON_SELF_CRIT", {
            sourceSlotIndex: weaponIndex,
            target,
          });
          dispatchReactive(actor, "ALLY_CRIT", {
            sourceSlotIndex: weaponIndex,
            sourceTags: weapon.tags,
            target,
          });
        }
      };

      const baseDamage = weapon.damage + perTagDamage + currentRampDamage;
      const hasAttackAction =
        baseDamage > 0 ||
        (activeNthHitBonus?.bonusDamage ?? 0) > 0 ||
        Boolean(eff?.shieldDamageRatio && eff.shieldDamageRatio > 0);
      if (hasAttackAction) {
        const pierceMod = consumeSlotModifier(
          weapon.pendingModifiers,
          "SHIELD_PIERCE",
        );
        const interruptMod = consumeSlotModifier(
          weapon.pendingModifiers,
          "INTERRUPT",
        );
        const echoMod = consumeSlotModifier(weapon.pendingModifiers, "ECHO");
        const pendingDamageBonus = weapon.pendingDamageBonus;
        const pendingCritBonus = weapon.pendingCritBonus;
        const pendingHasteDamageBonus = weapon.pendingHasteDamageBonus;
        const pendingHasteCritBonus = weapon.pendingHasteCritBonus;
        weapon.pendingDamageBonus = 0;
        weapon.pendingCritBonus = 0;
        weapon.pendingHasteDamageBonus = 0;
        weapon.pendingHasteCritBonus = 0;

        queuedOffenseActions.push(() => {
          const target = findTarget(actor, weapon, simPlayers, random);
          if (!target) return;

          let interruptBonusDamage = 0;
          if (interruptMod) {
            let interrupted = false;
            target.weapons.forEach((w, idx) => {
              if (
                w &&
                w.castingTicksRemaining > 0 &&
                currentTick >= w.interruptImmuneUntilTick
              ) {
                w.castingTicksRemaining = 0;
                const refund = Math.floor(
                  w.castStaminaPaid * INTERRUPT_STAMINA_REFUND_RATIO,
                );
                w.castStaminaPaid = 0;
                if (refund > 0) {
                  changeStamina(
                    target,
                    Math.min(target.maxStamina, target.stamina + refund),
                  );
                }
                w.interruptImmuneUntilTick =
                  currentTick + INTERRUPT_IMMUNITY_TICKS;
                interrupted = true;
                emit({
                  id: generateId(),
                  type: "CAST_CANCEL",
                  actorId: target.id,
                  weaponIndex: idx,
                  reason: "INTERRUPT",
                  timestamp: currentTick,
                });
              }
            });
            if (interrupted && interruptMod.bonusDamage) {
              interruptBonusDamage = interruptMod.bonusDamage;
            }
          }

          const hasActiveSummon =
            ((actor.geneSummonAliveMeleeBonus ?? 0) > 0 ||
              (actor.geneSummonAliveRangedBonus ?? 0) > 0) &&
            hasActiveSummonBySummoner(simPlayers, actor.id);
          const weaponTags = weapon.tags;
          const summonAliveMeleeBonus =
            hasActiveSummon && weaponTags.includes("MELEE")
              ? (actor.geneSummonAliveMeleeBonus ?? 0)
              : 0;
          const summonAliveRangedBonus =
            hasActiveSummon && weaponTags.includes("RANGED")
              ? (actor.geneSummonAliveRangedBonus ?? 0)
              : 0;
          let attackDamage =
            baseDamage +
            pendingDamageBonus +
            pendingHasteDamageBonus +
            interruptBonusDamage +
            summonAliveMeleeBonus +
            summonAliveRangedBonus;
          if (activeNthHitBonus) {
            if (activeNthHitBonus.damageMultiplier !== undefined) {
              const clampedMult = Math.min(
                Math.max(0, activeNthHitBonus.damageMultiplier),
                MAX_NTH_HIT_DAMAGE_MULTIPLIER,
              );
              attackDamage = Math.round(attackDamage * clampedMult);
            }
            if (
              activeNthHitBonus.bonusDamage &&
              activeNthHitBonus.bonusDamage > 0
            ) {
              attackDamage += Math.min(
                activeNthHitBonus.bonusDamage,
                MAX_NTH_HIT_BONUS_DAMAGE,
              );
            }
          }

          let shieldBonusDamage = 0;
          if (
            eff?.shieldDamageRatio &&
            eff.shieldDamageRatio > 0 &&
            actor.shield > 0
          ) {
            const clampedRatio = Math.min(
              eff.shieldDamageRatio,
              MAX_SHIELD_DAMAGE_RATIO,
            );
            const shieldCap = Math.min(
              eff.shieldDamageMaxBonus ?? MAX_SHIELD_DAMAGE_BONUS,
              MAX_SHIELD_DAMAGE_BONUS,
            );
            shieldBonusDamage = Math.min(
              Math.floor(actor.shield * clampedRatio + 1e-9),
              shieldCap,
            );
          }

          let executeBonusDamage = 0;
          if (
            eff?.executeScaling &&
            eff.executeScaling.missingHpDamageMultiplier > 0 &&
            attackDamage > 0
          ) {
            const targetHpRatio = getSafeHpRatio(target);
            const executeThresholdMet =
              eff.executeScaling.hpThreshold === undefined ||
              targetHpRatio <= eff.executeScaling.hpThreshold + 1e-9;
            if (executeThresholdMet) {
              const missingHpRatio = 1 - targetHpRatio;
              const clampedMult = Math.min(
                eff.executeScaling.missingHpDamageMultiplier,
                MAX_EXECUTE_MULTIPLIER,
              );
              const executeCap = Math.min(
                eff.executeScaling.maxBonusDamage ?? MAX_EXECUTE_BONUS_DAMAGE,
                MAX_EXECUTE_BONUS_DAMAGE,
              );
              executeBonusDamage = Math.min(
                Math.floor(attackDamage * missingHpRatio * clampedMult + 1e-9),
                executeCap,
              );
            }
          }

          const totalDamage =
            attackDamage + shieldBonusDamage + executeBonusDamage;
          const foodCritBonus =
            (actor.fatigue ?? 1) > 0
              ? (actor.activeFoodBuff?.critChanceBonus ?? 0)
              : 0;
          const selfCritBonus = !eff?.target ? (eff?.critChanceBonus ?? 0) : 0;
          const critChance = Math.min(
            1,
            0.1 +
              foodCritBonus +
              (actor.geneCritChanceBonus ?? 0) +
              selfCritBonus +
              pendingCritBonus +
              pendingHasteCritBonus,
          );

          const shieldPierce = Math.max(
            eff?.shieldPierce ?? 0,
            pierceMod?.ratio ?? 0,
          );

          if (totalDamage > 0) {
            executeAttackHit(
              target,
              totalDamage,
              critChance,
              shieldPierce,
              false,
            );
          }

          if (eff?.applyStatus && target.hp > 0) {
            applyStatus(
              target,
              eff.applyStatus.status,
              eff.applyStatus.stacks,
              actor.id,
              weaponIndex,
            );
          }

          if (activeNthHitBonus?.applyStatus && target.hp > 0) {
            applyStatus(
              target,
              activeNthHitBonus.applyStatus.status,
              activeNthHitBonus.applyStatus.stacks,
              actor.id,
              weaponIndex,
            );
          }

          if (eff?.detonate && effectTriggered && target.hp > 0) {
            runDetonate(actor, weaponIndex, target, eff.detonate, true);
          }

          if (activeNthHitBonus?.detonate && target.hp > 0) {
            runDetonate(
              actor,
              weaponIndex,
              target,
              activeNthHitBonus.detonate,
              true,
            );
          }

          if (echoMod && totalDamage > 0) {
            const echoTarget =
              target.hp > 0
                ? target
                : findTarget(actor, weapon, simPlayers, random);
            if (echoTarget) {
              const echoDamage = Math.max(
                1,
                Math.round(totalDamage * (echoMod.powerRatio ?? 0.6)),
              );
              executeAttackHit(
                echoTarget,
                echoDamage,
                critChance,
                shieldPierce,
                true,
              );
            }
          }
        });
      }

      if (eff && effectTriggered && hpThresholdMet) {
        const staminaRestore = (eff.staminaRestore ?? 0) + perTagStamina;
        if (staminaRestore > 0) {
          changeStamina(
            actor,
            Math.min(actor.maxStamina, actor.stamina + staminaRestore),
          );
        }
        const targetSlotIndices = eff.target
          ? resolveSynergyTargets(
              actor.weapons,
              weaponIndex,
              eff.target,
              eff.targetTag,
              actor.equippedSlotCount,
            )
          : [];
        if (targetSlotIndices.length > 0) {
          for (const targetIdx of targetSlotIndices) {
            const targetWeapon = actor.weapons[targetIdx];
            if (!targetWeapon) continue;
            if (eff.hasteTicks && eff.hasteTicks > 0) {
              applyHasteToWeapon(targetWeapon, eff.hasteTicks);
            }
            if (eff.damageBonus && eff.damageBonus > 0) {
              targetWeapon.pendingDamageBonus += eff.damageBonus;
            }
            if (eff.critChanceBonus && eff.critChanceBonus > 0) {
              targetWeapon.pendingCritBonus += eff.critChanceBonus;
            }
            if (eff.shieldBonus && eff.shieldBonus > 0) {
              targetWeapon.pendingShieldBonus += eff.shieldBonus;
            }
            if (eff.grantModifier) {
              upsertSlotModifier(
                targetWeapon.pendingModifiers,
                eff.grantModifier,
              );
            }
          }
        }
        if (staminaRestore > 0 || targetSlotIndices.length > 0) {
          emit({
            id: generateId(),
            type: "SYNERGY",
            actorId: actor.id,
            sourceSlotIndex: weaponIndex,
            targetSlotIndices,
            ...(eff.hasteTicks ? { hasteTicks: eff.hasteTicks } : {}),
            ...(eff.damageBonus ? { damageBonus: eff.damageBonus } : {}),
            ...(eff.critChanceBonus
              ? { critChanceBonus: eff.critChanceBonus }
              : {}),
            ...(eff.shieldBonus ? { shieldBonus: eff.shieldBonus } : {}),
            ...(staminaRestore > 0 ? { staminaRestore } : {}),
            ...(eff.grantModifier && targetSlotIndices.length > 0
              ? { modifier: eff.grantModifier }
              : {}),
            timestamp: currentTick,
          });
        }
      }

      if (eff?.type === "SUMMON" && eff.summon) {
        const summonDef = eff.summon;
        let currentActive = 0;
        let summonerActiveCount = 0;
        const countSummons = (list: SimCombatant[]) => {
          for (const p of list) {
            if (p.hp <= 0 || p.summonerId !== actor.id) continue;
            if (p.isSummon) {
              summonerActiveCount++;
            }
            if (p.summonMasterId === summonDef.id) {
              currentActive++;
            }
          }
        };
        countSummons(simPlayers);
        countSummons(pendingSummons);
        const canSpawn = !summonDef.respawnOnlyWhenEmpty || currentActive === 0;
        const rawCount = summonDef.count ?? 1;
        const desiredCount = Number.isFinite(rawCount)
          ? Math.min(
              Math.max(0, Math.floor(rawCount)),
              MAX_SUMMON_COUNT_PER_USE,
            )
          : 0;
        const effectiveMaxActive = getEffectiveSummonMaxActive(
          summonDef.maxActive,
        );
        const availablePerType = Math.max(
          0,
          effectiveMaxActive - currentActive,
        );
        const availableForSummoner = Math.max(
          0,
          MAX_ACTIVE_SUMMONS_PER_SUMMONER - summonerActiveCount,
        );
        const availableGlobal = Math.max(
          0,
          Math.min(
            MAX_TOTAL_SUMMONS_PER_BATTLE - summonCounter,
            MAX_TOTAL_COMBATANTS - (simPlayers.length + pendingSummons.length),
          ),
        );
        const availableSlots = Math.min(
          availablePerType,
          availableForSummoner,
          availableGlobal,
        );
        const spawnCount = canSpawn
          ? Math.min(desiredCount, availableSlots)
          : 0;

        const foodSummonDamageBonus =
          (actor.fatigue ?? 1) > 0
            ? (actor.activeFoodBuff?.summonDamageBonus ?? 0)
            : 0;
        const summonAttackDamage =
          summonDef.damage > 0
            ? summonDef.damage + Math.max(0, foodSummonDamageBonus)
            : summonDef.damage;
        const summonWeaponTags = getWeaponTags({
          id: `${summonDef.id}-attack`,
          name: summonDef.name,
          tags: summonDef.tags,
        });

        for (let i = 0; i < spawnCount; i++) {
          const summonId = `${actor.id}:summon:${summonDef.id}:${summonCounter++}`;
          const summonShield = Math.floor(
            (summonDef.shieldOnSummon ?? 0) * sustainMultiplier,
          );
          const summonWeapons: Array<SimWeapon | null> = [
            {
              id: `${summonDef.id}-attack`,
              name: summonDef.name,
              damage: summonAttackDamage,
              staminaCost: 0,
              cooldownTicks: summonDef.cooldownTicks,
              castTicks: 0,
              weight: 0,
              value: 0,
              strategy: summonDef.strategy,
              tags: summonWeaponTags,
              currentCooldown: 0,
              castingTicksRemaining: 0,
              castStaminaPaid: 0,
              interruptImmuneUntilTick: 0,
              isTriggered: false,
              activationCount: 0,
              reactiveCounter: 0,
              reactiveProcsThisTick: 0,
              pendingDamageBonus: 0,
              pendingCritBonus: 0,
              pendingHasteDamageBonus: 0,
              pendingHasteCritBonus: 0,
              pendingShieldBonus: 0,
              pendingModifiers: [],
              rampStacks: 0,
              rampDamageBonus: 0,
              rampShieldBonus: 0,
            },
          ];
          const summonUnit: SimCombatant = {
            id: summonId,
            displayName: summonDef.name,
            teamId: actor.teamId,
            hp: summonDef.hp,
            maxHp: summonDef.hp,
            shield: summonShield,
            statuses: {},
            stamina: 100,
            maxStamina: 100,
            staminaRegen: 10,
            weight: 0,
            maxWeight: 10,
            time: actor.time,
            currentWeaponIndex: 0,
            currentGeneActiveIndex: 0,
            isSummon: true,
            summonerId: actor.id,
            summonMasterId: summonDef.id,
            aggroWeight: summonDef.aggroWeight,
            weapons: summonWeapons,
            equippedSlotCount: summonWeapons.length,
          };
          pendingSummons.push(summonUnit);
          emit({
            id: generateId(),
            type: "SUMMON",
            summonerId: actor.id,
            weaponIndex,
            combatant: capturePlayers([summonUnit])[0]!,
            timestamp: currentTick,
          });
        }

        if (
          spawnCount === 0 &&
          currentActive > 0 &&
          summonDef.healOnReactivate
        ) {
          const scaledHeal = Math.floor(
            summonDef.healOnReactivate * sustainMultiplier,
          );
          const targetShield = Math.floor(
            (summonDef.shieldOnSummon ?? 0) * sustainMultiplier,
          );
          const refreshActiveSummons = (list: SimCombatant[]) => {
            for (const summon of list) {
              if (
                summon.hp <= 0 ||
                summon.summonerId !== actor.id ||
                summon.summonMasterId !== summonDef.id
              ) {
                continue;
              }
              if (scaledHeal > 0 && summon.hp < summon.maxHp) {
                const beforeHp = summon.hp;
                summon.hp = Math.min(summon.maxHp, summon.hp + scaledHeal);
                emit({
                  id: generateId(),
                  type: "HEAL",
                  targetId: summon.id,
                  actorId: actor.id,
                  weaponIndex,
                  amount: summon.hp - beforeHp,
                  remainingHp: summon.hp,
                  timestamp: currentTick,
                });
              }
              if (targetShield > summon.shield) {
                const shieldGain = targetShield - summon.shield;
                summon.shield = targetShield;
                emit({
                  id: generateId(),
                  type: "SHIELD",
                  targetId: summon.id,
                  actorId: actor.id,
                  amount: shieldGain,
                  currentShield: summon.shield,
                  weaponIndex,
                  timestamp: currentTick,
                });
              }
            }
          };
          refreshActiveSummons(simPlayers);
          refreshActiveSummons(pendingSummons);
        }
      }

      if (eff?.rampPerTrigger && hpThresholdMet) {
        const maxStacks = Math.min(
          eff.rampPerTrigger.maxStacks ?? MAX_RAMP_STACKS,
          MAX_RAMP_STACKS,
        );
        const maxBonus = Math.min(
          eff.rampPerTrigger.maxBonus ?? MAX_RAMP_BONUS,
          MAX_RAMP_BONUS,
        );
        if (weapon.rampStacks < maxStacks) {
          weapon.rampStacks += 1;
          if (
            eff.rampPerTrigger.damageBonus &&
            eff.rampPerTrigger.damageBonus > 0
          ) {
            weapon.rampDamageBonus = Math.min(
              maxBonus,
              weapon.rampDamageBonus + eff.rampPerTrigger.damageBonus,
            );
          }
          if (
            eff.rampPerTrigger.shieldGain &&
            eff.rampPerTrigger.shieldGain > 0
          ) {
            weapon.rampShieldBonus = Math.min(
              maxBonus,
              weapon.rampShieldBonus + eff.rampPerTrigger.shieldGain,
            );
          }
        }
      }

      const effectiveCooldown =
        actor.fatigue !== undefined && actor.fatigue <= 0
          ? weapon.cooldownTicks + FATIGUE_RULES.exhaustedCooldownBonusTicks
          : weapon.cooldownTicks;
      weapon.currentCooldown = effectiveCooldown;
      if (weaponIndex < actor.equippedSlotCount) {
        actor.currentWeaponIndex = (weaponIndex + 1) % actor.equippedSlotCount;
      } else {
        const geneActiveCount = actor.weapons.length - actor.equippedSlotCount;
        if (geneActiveCount > 0) {
          actor.currentGeneActiveIndex =
            (weaponIndex - actor.equippedSlotCount + 1) % geneActiveCount;
        }
      }
      emit({
        id: generateId(),
        type: "COOLDOWN",
        actorId: actor.id,
        weaponIndex,
        duration: effectiveCooldown,
        timestamp: currentTick,
      });

      if (weaponIndex < actor.equippedSlotCount) {
        const sourceTags = weapon.tags;
        queuedOffenseActions.push(() => {
          dispatchReactive(actor, "ADJACENT_USE", {
            sourceSlotIndex: weaponIndex,
            sourceTags,
          });
          dispatchReactive(actor, "EQUIPPED_USE", {
            sourceSlotIndex: weaponIndex,
            sourceTags,
          });
        });
      }
    };

    // 1단계(준비): 틱 시작 시 생존 액터 스냅샷 확정 후 JAM 소모·쿨다운 감소·스태미나 회복 일괄 수행
    const activeActors = simPlayers.filter((actor) => actor.hp > 0);
    for (const actor of activeActors) {
      const jamStacks = actor.statuses.JAM ?? 0;
      const equippedSlotCount = Math.min(
        actor.equippedSlotCount,
        actor.weapons.length,
      );
      let hasCoolingWeapon = false;
      for (let idx = 0; idx < equippedSlotCount; idx++) {
        const weapon = actor.weapons[idx];
        if (
          weapon &&
          weapon.castingTicksRemaining === 0 &&
          weapon.currentCooldown > 0
        ) {
          hasCoolingWeapon = true;
          break;
        }
      }
      if (jamStacks > 0 && hasCoolingWeapon) {
        const nextJam = jamStacks - 1;
        if (nextJam > 0) {
          actor.statuses.JAM = nextJam;
        } else {
          delete actor.statuses.JAM;
        }
        emit({
          id: generateId(),
          type: "STATUS_TICK",
          targetId: actor.id,
          status: "JAM",
          remainingStacks: nextJam,
          remainingHp: actor.hp,
          timestamp: currentTick,
        });
        const frozenIndices = new Set<number>();
        const startJamIndex =
          ((actor.currentWeaponIndex % equippedSlotCount) + equippedSlotCount) %
          equippedSlotCount;
        for (
          let offset = 0;
          offset < equippedSlotCount &&
          frozenIndices.size < MAX_JAM_FROZEN_SLOTS;
          offset++
        ) {
          const idx = (startJamIndex + offset) % equippedSlotCount;
          const weapon = actor.weapons[idx];
          if (
            weapon &&
            weapon.castingTicksRemaining === 0 &&
            weapon.currentCooldown > 0
          ) {
            frozenIndices.add(idx);
          }
        }
        for (let idx = 0; idx < actor.weapons.length; idx++) {
          if (frozenIndices.has(idx)) continue;
          const weapon = actor.weapons[idx];
          if (weapon && weapon.castingTicksRemaining === 0) {
            weapon.currentCooldown = Math.max(0, weapon.currentCooldown - 1);
          }
        }
      } else {
        for (const weapon of actor.weapons) {
          if (weapon && weapon.castingTicksRemaining === 0) {
            weapon.currentCooldown = Math.max(0, weapon.currentCooldown - 1);
          }
        }
      }
      changeStamina(
        actor,
        Math.min(actor.maxStamina, actor.stamina + actor.staminaRegen),
      );
    }

    // 2단계(행동): 1단계 시작 시 생존했던 모든 액터의 캐스팅 완료 및 무기·유전자 액티브 발동 동시 실행
    const executeReadySlot = (
      actor: SimCombatant,
      weaponIndex: number,
      weapon: SimWeapon,
      onInsufficientStamina: () => void,
      onCastStart: () => void,
    ): "EXECUTED" | "STAMINA_SHORTAGE" => {
      const hasFreeStamina = weapon.pendingModifiers.some(
        (m) => m.kind === "FREE_STAMINA",
      );
      const effectiveStaminaCost = hasFreeStamina ? 0 : weapon.staminaCost;
      if (actor.stamina < effectiveStaminaCost) {
        onInsufficientStamina();
        return "STAMINA_SHORTAGE";
      }
      if (hasFreeStamina) {
        consumeSlotModifier(weapon.pendingModifiers, "FREE_STAMINA");
      }
      if (effectiveStaminaCost > 0) {
        changeStamina(actor, actor.stamina - effectiveStaminaCost);
      }
      const hasInstantCast =
        weapon.castTicks > 0 &&
        weapon.pendingModifiers.some((m) => m.kind === "INSTANT_CAST");
      if (hasInstantCast) {
        consumeSlotModifier(weapon.pendingModifiers, "INSTANT_CAST");
        useWeapon(actor, weaponIndex, weapon);
      } else if (weapon.castTicks > 0) {
        weapon.castingTicksRemaining = weapon.castTicks;
        weapon.castStaminaPaid = effectiveStaminaCost;
        onCastStart();
        emit({
          id: generateId(),
          type: "CAST_START",
          actorId: actor.id,
          weaponIndex,
          duration: weapon.castTicks,
          timestamp: currentTick,
        });
      } else {
        useWeapon(actor, weaponIndex, weapon);
      }
      return "EXECUTED";
    };

    inActionPhase = true;
    for (const actor of activeActors) {
      for (
        let weaponIndex = 0;
        weaponIndex < actor.weapons.length;
        weaponIndex++
      ) {
        const weapon = actor.weapons[weaponIndex];
        if (!weapon || weapon.castingTicksRemaining <= 0) continue;
        weapon.castingTicksRemaining--;
        if (weapon.castingTicksRemaining <= 0) {
          weapon.castStaminaPaid = 0;
          emit({
            id: generateId(),
            type: "CAST_COMPLETE",
            actorId: actor.id,
            weaponIndex,
            timestamp: currentTick,
          });
          useWeapon(actor, weaponIndex, weapon);
        }
      }

      // 2-1. 장착 무기 순환 패스 (0 .. equippedSlotCount - 1)
      const equippedSlotCount = Math.min(
        actor.equippedSlotCount,
        actor.weapons.length,
      );
      if (equippedSlotCount > 0) {
        const startIndex =
          ((actor.currentWeaponIndex % equippedSlotCount) + equippedSlotCount) %
          equippedSlotCount;
        for (let offset = 0; offset < equippedSlotCount; offset++) {
          const weaponIndex = (startIndex + offset) % equippedSlotCount;
          const weapon = actor.weapons[weaponIndex];
          if (
            !weapon ||
            weapon.castingTicksRemaining > 0 ||
            weapon.currentCooldown > 0 ||
            !canUseEffect(
              actor,
              weapon,
              simPlayers,
              pendingSummons,
              summonCounter,
            )
          )
            continue;
          executeReadySlot(
            actor,
            weaponIndex,
            weapon,
            () => {
              actor.currentWeaponIndex = weaponIndex;
            },
            () => {
              actor.currentWeaponIndex = (weaponIndex + 1) % equippedSlotCount;
            },
          );
          break;
        }
      }

      // 2-2. 유전자 액티브 전용 실행 패스 (equippedSlotCount .. weapons.length - 1)
      const geneActiveCount = actor.weapons.length - equippedSlotCount;
      if (geneActiveCount > 0) {
        const startGeneIndex =
          ((actor.currentGeneActiveIndex % geneActiveCount) + geneActiveCount) %
          geneActiveCount;
        let geneActivationsThisTick = 0;
        for (
          let offset = 0;
          offset < geneActiveCount &&
          geneActivationsThisTick < MAX_GENE_ACTIVE_USES_PER_TICK;
          offset++
        ) {
          const geneOffset = (startGeneIndex + offset) % geneActiveCount;
          const weaponIndex = equippedSlotCount + geneOffset;
          const weapon = actor.weapons[weaponIndex];
          if (
            !weapon ||
            weapon.castingTicksRemaining > 0 ||
            weapon.currentCooldown > 0 ||
            !canUseEffect(
              actor,
              weapon,
              simPlayers,
              pendingSummons,
              summonCounter,
            )
          )
            continue;
          const outcome = executeReadySlot(
            actor,
            weaponIndex,
            weapon,
            () => {
              actor.currentGeneActiveIndex = geneOffset;
            },
            () => {
              actor.currentGeneActiveIndex = (geneOffset + 1) % geneActiveCount;
            },
          );
          if (outcome === "STAMINA_SHORTAGE") {
            break;
          }
          geneActivationsThisTick++;
        }
      }
    }
    for (const executeOffense of queuedOffenseActions) {
      executeOffense();
    }
    inActionPhase = false;

    // 3단계(정산): 사망 일괄 처리, pendingSummons 합류, OVERHEAT, 과부하 피해 및 퇴각 체크포인트 확정
    resolveDeaths();
    if (pendingSummons.length > 0) {
      for (const summon of pendingSummons) {
        simPlayers.push(summon);
        simPlayerById.set(summon.id, summon);
      }
    }
    if (currentTick % 2 === 0 && hasMultipleAliveTeams(simPlayers)) {
      const overheatUnits = simPlayers.filter(
        (unit) => unit.hp > 0 && (unit.statuses.OVERHEAT ?? 0) > 0,
      );
      for (const unit of overheatUnits) {
        const overheatStacks = unit.statuses.OVERHEAT ?? 0;
        if (overheatStacks <= 0) continue;
        const burnDamage = overheatStacks * 2;
        const nextStacks = overheatStacks - 1;
        const burnSourceTeamId = unit.statusSourceTeams?.OVERHEAT;
        const burnSource = unit.statusSources?.OVERHEAT;
        if (nextStacks > 0) {
          unit.statuses.OVERHEAT = nextStacks;
        } else {
          delete unit.statuses.OVERHEAT;
          if (unit.statusSourceTeams) delete unit.statusSourceTeams.OVERHEAT;
          if (unit.statusSources) delete unit.statusSources.OVERHEAT;
        }
        applyDirectDamage(unit, burnDamage, {
          attackerTeamId: burnSourceTeamId,
          actorId: burnSource?.actorId,
          weaponIndex: burnSource?.weaponIndex,
          status: "OVERHEAT",
          deferDeath: true,
        });
        emit({
          id: generateId(),
          type: "STATUS_TICK",
          targetId: unit.id,
          status: "OVERHEAT",
          amount: burnDamage,
          remainingStacks: nextStacks,
          remainingHp: unit.hp,
          timestamp: currentTick,
        });
      }
      resolveDeaths();
    }
    if (
      currentTick >= 40 &&
      currentTick % 5 === 0 &&
      hasMultipleAliveTeams(simPlayers) &&
      simPlayers.some((u) => u.weapons.some((w) => w !== null))
    ) {
      const teamsBeforeOverload = aliveTeams(simPlayers);
      const overloadPercent = Math.floor((currentTick - 35) / 5) * 12;
      for (const unit of simPlayers) {
        if (unit.hp <= 0) continue;
        const overloadDamage = Math.max(
          1,
          Math.ceil((unit.maxHp * overloadPercent) / 100),
        );
        const previousHp = unit.hp;
        unit.hp = Math.max(0, unit.hp - overloadDamage);
        if (previousHp > 0 && unit.hp <= 0) {
          lastFatalCauseByUnitId.set(unit.id, {
            kind: "OVERLOAD",
            amount: overloadDamage,
          });
        }
        emit({
          id: generateId(),
          type: "DAMAGE",
          targetId: unit.id,
          amount: overloadDamage,
          remainingHp: unit.hp,
          isCritical: false,
          isOverload: true,
          timestamp: currentTick,
        });
      }
      resolveDeaths();
      if (!hasAnyAliveCombatant(simPlayers)) {
        overloadSimultaneousDeathTeams = [...teamsBeforeOverload];
      }
    }
    if (
      retreat &&
      pendingRetreatEventId !== null &&
      pendingRetreatSnapshot !== null &&
      !retreatCheckpointEmitted
    ) {
      retreatCheckpointEmitted = true;
      retreat.onReady(pendingRetreatEventId, pendingRetreatSnapshot);
    }
    if (events.length > 0) timeline.push({ timestamp: currentTick, events });
  }

  const teams = aliveTeams(simPlayers);
  let winnerTeamId: string | null =
    teams.size === 1 ? ([...teams][0] ?? null) : null;
  let reason: BattleLog["result"]["reason"] =
    teams.size === 1 ? "VICTORY" : teams.size === 0 ? "DRAW" : "MAX_TICKS";

  if (teams.size === 0 && overloadSimultaneousDeathTeams.length > 1) {
    let bestTeamId: string | null = null;
    let bestDamage = -1;
    let isTie = false;
    for (const teamId of overloadSimultaneousDeathTeams) {
      const dmg = teamDirectDamage.get(teamId) ?? 0;
      if (dmg > bestDamage) {
        bestDamage = dmg;
        bestTeamId = teamId;
        isTie = false;
      } else if (dmg === bestDamage) {
        isTie = true;
      }
    }
    if (!isTie && bestTeamId !== null) {
      winnerTeamId = bestTeamId;
      reason = "VICTORY";
    }
  }

  const result: BattleLog["result"] = {
    winnerTeamId,
    reason,
    durationTicks: currentTick,
  };
  const endEvent: BattleEvent = {
    id: generateId(),
    type: "BATTLE_END",
    timestamp: currentTick,
    winnerTeamId: result.winnerTeamId,
    reason: result.reason,
  };
  const lastEntry = timeline[timeline.length - 1];
  if (lastEntry?.timestamp === currentTick) lastEntry.events.push(endEvent);
  else timeline.push({ timestamp: currentTick, events: [endEvent] });

  return {
    initialState,
    timeline,
    finalState: { players: capturePlayers(simPlayers) },
    result,
  };
}
