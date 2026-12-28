import {
  type BattleDeathCause,
  type BattleEvent,
  type BattleLog,
  COMBAT_LABELS,
  type DeathCauseKind,
  type PlayerState,
  STAT_LABELS,
  STATUS_LABELS,
  type StatusId,
} from "@webgame/types";

import { resolveCombatWeaponSource } from "./combatProjection.ts";

export type CombatOutcome = "VICTORY" | "DEFEAT" | "DRAW" | "RETREAT";

export interface CombatItemStatRow {
  key: string;
  slotIndex: number | null;
  name: string;
  isGene: boolean;
  isFallback: boolean;
  damage: number;
  dps: number;
  shield: number;
  heal: number;
  weaponData: NonNullable<PlayerState["weapons"][number]> | null;
}

export interface CombatantSummary {
  id: string;
  name: string;
  teamId: string;
  isPlayer: boolean;
  initialHp: number;
  maxHp: number;
  finalHp: number;
  totalDamage: number;
  totalDps: number;
  totalShield: number;
  totalHeal: number;
  items: CombatItemStatRow[];
  equippedWeapons: Array<{
    slotIndex: number;
    weapon: NonNullable<PlayerState["weapons"][number]>;
  }>;
}

export interface CombatDeathSummary {
  victimId: string;
  victimName: string;
  isPlayerVictim: boolean;
  timestamp: number;
  causeKind: DeathCauseKind | "UNKNOWN";
  killerName: string | null;
  sourceName: string;
  statusId?: StatusId;
  amount?: number;
  isGene: boolean;
  label: string;
}

export interface CombatSummary {
  outcome: CombatOutcome;
  playerDied: boolean;
  durationTicks: number;
  encounterLabel: string;
  player: CombatantSummary | null;
  opponents: CombatantSummary[];
  deaths: CombatDeathSummary[];
  primaryDeath: CombatDeathSummary | null;
}

export interface FormattedDeathCause {
  sourceName: string;
  killerName: string | null;
  isGene: boolean;
  shortLabel: string;
  detailLabel: string;
}

export function formatDeathCauseDetails(
  cause: BattleDeathCause | undefined,
  resolveCombatant: (id: string) => PlayerState | undefined,
): FormattedDeathCause {
  if (!cause) {
    return {
      sourceName: "원인 미상",
      killerName: null,
      isGene: false,
      shortLabel: "원인 미상",
      detailLabel: "원인 미상",
    };
  }

  const killer = cause.actorId ? resolveCombatant(cause.actorId) : undefined;
  const killerName = killer?.name ?? cause.actorId ?? null;
  const weaponSource = resolveCombatWeaponSource(killer, cause.weaponIndex);
  const isGene = Boolean(weaponSource?.isGene);

  if (cause.kind === "OVERLOAD") {
    const overloadDamageLabel = `${COMBAT_LABELS.overload} ${STAT_LABELS.damage}`;
    return {
      sourceName: overloadDamageLabel,
      killerName: null,
      isGene: false,
      shortLabel: COMBAT_LABELS.overload,
      detailLabel: overloadDamageLabel,
    };
  }

  if (cause.kind === "STATUS") {
    const statusLabel = cause.status
      ? `${STATUS_LABELS[cause.status]} 지속 피해`
      : "상태 이상 피해";
    const sourceName = weaponSource
      ? `${statusLabel} · ${weaponSource.name}`
      : statusLabel;
    return {
      sourceName,
      killerName,
      isGene,
      shortLabel: statusLabel,
      detailLabel: killerName ? `${sourceName} (${killerName})` : sourceName,
    };
  }

  if (cause.kind === "DETONATE") {
    const baseName = weaponSource ? `${weaponSource.name} 기폭` : "상태 기폭";
    return {
      sourceName: baseName,
      killerName,
      isGene,
      shortLabel: baseName,
      detailLabel: killerName ? `${baseName} (${killerName})` : baseName,
    };
  }

  if (cause.kind === "SUMMONER_DEATH") {
    const label = killerName ? `소환자 사망 (${killerName})` : "소환자 사망";
    return {
      sourceName: "소환자 사망",
      killerName,
      isGene: false,
      shortLabel: "소환자 사망",
      detailLabel: label,
    };
  }

  const weaponName = weaponSource?.name ?? "직접 공격";
  return {
    sourceName: weaponName,
    killerName,
    isGene,
    shortLabel: weaponName,
    detailLabel: killerName ? `${weaponName} (${killerName})` : weaponName,
  };
}

interface MutableItemBucket {
  key: string;
  slotIndex: number | null;
  name: string;
  isGene: boolean;
  isFallback: boolean;
  damage: number;
  shield: number;
  heal: number;
  weaponData: NonNullable<PlayerState["weapons"][number]> | null;
}

function getOrCreateBucket(
  bucketsByKey: Map<string, MutableItemBucket>,
  combatant: PlayerState,
  slotIndex: number | undefined,
): MutableItemBucket {
  if (slotIndex !== undefined) {
    const resolved = resolveCombatWeaponSource(combatant, slotIndex);
    const physical = combatant.weapons?.[slotIndex] ?? null;
    if (resolved) {
      const key = `slot-${slotIndex}`;
      const existing = bucketsByKey.get(key);
      if (existing) return existing;
      const created: MutableItemBucket = {
        key,
        slotIndex,
        name: resolved.name,
        isGene: resolved.isGene,
        isFallback: false,
        damage: 0,
        shield: 0,
        heal: 0,
        weaponData: physical,
      };
      bucketsByKey.set(key, created);
      return created;
    }
  }

  const fallbackKey = "other";
  const existingFallback = bucketsByKey.get(fallbackKey);
  if (existingFallback) return existingFallback;
  const fallback: MutableItemBucket = {
    key: fallbackKey,
    slotIndex: null,
    name: "기타",
    isGene: false,
    isFallback: true,
    damage: 0,
    shield: 0,
    heal: 0,
    weaponData: null,
  };
  bucketsByKey.set(fallbackKey, fallback);
  return fallback;
}

function resolveEncounterLabel(battleLog: BattleLog): string {
  const encounter = battleLog.encounter;
  if (!encounter) return "교전 기록";
  if (encounter.kind === "GHOST") {
    return encounter.name ? `고스트 · ${encounter.name}` : "고스트 조우";
  }
  if (encounter.kind === "NPC_GHOST") {
    return encounter.name ? `잔류 기록 · ${encounter.name}` : "잔류 기록 조우";
  }
  return encounter.name ? `적대 조우 · ${encounter.name}` : "적대 조우";
}

function resolveOutcome(
  battleLog: BattleLog,
  player: PlayerState | undefined,
  playerDied: boolean,
): CombatOutcome {
  if (battleLog.result.reason === "RETREAT_PENDING") {
    return "RETREAT";
  }
  if (player && battleLog.result.winnerTeamId === player.teamId) {
    return "VICTORY";
  }
  if (battleLog.result.winnerTeamId === null) {
    return playerDied ? "DEFEAT" : "DRAW";
  }
  return "DEFEAT";
}

export function buildCombatSummary(
  battleLog: BattleLog,
  playerId?: string,
): CombatSummary {
  const initialPlayers = battleLog.initialState.players;
  const primaryPlayer =
    (playerId
      ? initialPlayers.find((candidate) => candidate.id === playerId)
      : undefined) ?? initialPlayers[0];

  const combatantsById = new Map<string, PlayerState>();
  const summonOwnerById = new Map<
    string,
    { summonerId: string; weaponIndex: number }
  >();
  const bucketsByCombatantId = new Map<
    string,
    Map<string, MutableItemBucket>
  >();

  const ensureCombatantBuckets = (combatant: PlayerState) => {
    let map = bucketsByCombatantId.get(combatant.id);
    if (!map) {
      map = new Map<string, MutableItemBucket>();
      bucketsByCombatantId.set(combatant.id, map);
    }
    return map;
  };

  for (const combatant of initialPlayers) {
    combatantsById.set(combatant.id, combatant);
    const buckets = ensureCombatantBuckets(combatant);
    for (let i = 0; i < combatant.weapons.length; i++) {
      const weapon = combatant.weapons[i];
      if (!weapon) continue;
      buckets.set(`slot-${i}`, {
        key: `slot-${i}`,
        slotIndex: i,
        name: weapon.name,
        isGene: false,
        isFallback: false,
        damage: 0,
        shield: 0,
        heal: 0,
        weaponData: weapon,
      });
    }
    for (const virtualWeapon of combatant.virtualWeapons ?? []) {
      const key = `slot-${virtualWeapon.slotIndex}`;
      if (buckets.has(key)) continue;
      buckets.set(key, {
        key,
        slotIndex: virtualWeapon.slotIndex,
        name: virtualWeapon.name,
        isGene: true,
        isFallback: false,
        damage: 0,
        shield: 0,
        heal: 0,
        weaponData: null,
      });
    }
  }

  let maxTimelineTimestamp = 0;
  const flattenedEvents: BattleEvent[] = [];
  for (const entry of battleLog.timeline) {
    if (entry.timestamp > maxTimelineTimestamp) {
      maxTimelineTimestamp = entry.timestamp;
    }
    for (const rawEvent of entry.events) {
      const event: BattleEvent = { ...rawEvent, timestamp: entry.timestamp };
      flattenedEvents.push(event);
      if (event.type === "SUMMON") {
        combatantsById.set(event.combatant.id, event.combatant);
        summonOwnerById.set(event.combatant.id, {
          summonerId: event.summonerId,
          weaponIndex: event.weaponIndex,
        });
      }
    }
  }

  const durationTicks = Math.max(
    battleLog.result.durationTicks || 0,
    maxTimelineTimestamp,
    1,
  );

  const resolveAttributionOwner = (
    actorId: string | undefined,
    weaponIndex: number | undefined,
  ): { owner: PlayerState; slotIndex: number | undefined } | null => {
    if (!actorId) return null;
    const summonOwner = summonOwnerById.get(actorId);
    if (summonOwner) {
      const summoner = combatantsById.get(summonOwner.summonerId);
      if (summoner) {
        return { owner: summoner, slotIndex: summonOwner.weaponIndex };
      }
    }
    const actor = combatantsById.get(actorId);
    if (!actor) return null;
    return { owner: actor, slotIndex: weaponIndex };
  };

  const resolveFallbackDamageOwner = (targetId: string): PlayerState | null => {
    const target = combatantsById.get(targetId);
    if (!target) return null;
    const opposingInitial = initialPlayers.find(
      (candidate) => candidate.teamId !== target.teamId,
    );
    return opposingInitial ?? null;
  };

  const deaths: CombatDeathSummary[] = [];

  for (const event of flattenedEvents) {
    if (event.type === "DAMAGE") {
      if (event.isOverload || event.amount <= 0) continue;

      const resolved = resolveAttributionOwner(
        event.actorId,
        event.weaponIndex,
      );
      if (resolved) {
        const buckets = ensureCombatantBuckets(resolved.owner);
        const bucket = getOrCreateBucket(
          buckets,
          resolved.owner,
          resolved.slotIndex,
        );
        bucket.damage += event.amount;
      } else {
        // 레거시 이벤트(actorId/weaponIndex 누락)는 교전 상대의 '기타' 행으로 집계한다.
        const fallbackOwner = resolveFallbackDamageOwner(event.targetId);
        if (fallbackOwner) {
          const buckets = ensureCombatantBuckets(fallbackOwner);
          const bucket = getOrCreateBucket(buckets, fallbackOwner, undefined);
          bucket.damage += event.amount;
        }
      }
      continue;
    }

    if (event.type === "SHIELD") {
      if (event.amount <= 0) continue;
      const sourceId = event.actorId ?? event.targetId;
      const resolved = resolveAttributionOwner(sourceId, event.weaponIndex);
      if (resolved) {
        const buckets = ensureCombatantBuckets(resolved.owner);
        const bucket = getOrCreateBucket(
          buckets,
          resolved.owner,
          resolved.slotIndex,
        );
        bucket.shield += event.amount;
      }
      continue;
    }

    if (event.type === "HEAL") {
      if (event.amount <= 0) continue;
      const sourceId = event.actorId ?? event.targetId;
      const resolved = resolveAttributionOwner(sourceId, event.weaponIndex);
      if (resolved) {
        const buckets = ensureCombatantBuckets(resolved.owner);
        const bucket = getOrCreateBucket(
          buckets,
          resolved.owner,
          resolved.slotIndex,
        );
        bucket.heal += event.amount;
      }
      continue;
    }

    if (event.type === "DEATH") {
      const victim = combatantsById.get(event.playerId);
      const formattedCause = formatDeathCauseDetails(event.cause, (id) =>
        combatantsById.get(id),
      );
      deaths.push({
        victimId: event.playerId,
        victimName: victim?.name ?? event.playerId,
        isPlayerVictim: Boolean(
          primaryPlayer && event.playerId === primaryPlayer.id,
        ),
        timestamp: event.timestamp,
        causeKind: event.cause?.kind ?? "UNKNOWN",
        killerName: formattedCause.killerName,
        sourceName: formattedCause.sourceName,
        statusId: event.cause?.status,
        amount: event.cause?.amount,
        isGene: formattedCause.isGene,
        label: formattedCause.detailLabel,
      });
    }
  }

  const finalPlayersById = new Map<string, PlayerState>();
  for (const finalPlayer of battleLog.finalState.players) {
    finalPlayersById.set(finalPlayer.id, finalPlayer);
  }

  const buildCombatantSummary = (combatant: PlayerState): CombatantSummary => {
    const buckets = bucketsByCombatantId.get(combatant.id);
    const rows: CombatItemStatRow[] = [];
    if (buckets) {
      for (const bucket of buckets.values()) {
        if (
          bucket.isFallback &&
          bucket.damage === 0 &&
          bucket.shield === 0 &&
          bucket.heal === 0
        ) {
          continue;
        }
        if (
          bucket.isGene &&
          bucket.damage === 0 &&
          bucket.shield === 0 &&
          bucket.heal === 0
        ) {
          continue;
        }
        rows.push({
          key: bucket.key,
          slotIndex: bucket.slotIndex,
          name: bucket.name,
          isGene: bucket.isGene,
          isFallback: bucket.isFallback,
          damage: bucket.damage,
          dps: Number((bucket.damage / durationTicks).toFixed(1)),
          shield: bucket.shield,
          heal: bucket.heal,
          weaponData: bucket.weaponData,
        });
      }
    }

    rows.sort((a, b) => {
      if (a.isFallback !== b.isFallback) return a.isFallback ? 1 : -1;
      if (b.damage !== a.damage) return b.damage - a.damage;
      const aSupport = a.shield + a.heal;
      const bSupport = b.shield + b.heal;
      if (bSupport !== aSupport) return bSupport - aSupport;
      return (a.slotIndex ?? 99) - (b.slotIndex ?? 99);
    });

    const totalDamage = rows.reduce((sum, row) => sum + row.damage, 0);
    const totalShield = rows.reduce((sum, row) => sum + row.shield, 0);
    const totalHeal = rows.reduce((sum, row) => sum + row.heal, 0);
    const finalState = finalPlayersById.get(combatant.id);

    const equippedWeapons: CombatantSummary["equippedWeapons"] = [];
    for (let slotIndex = 0; slotIndex < combatant.weapons.length; slotIndex++) {
      const weapon = combatant.weapons[slotIndex];
      if (weapon) {
        equippedWeapons.push({ slotIndex, weapon });
      }
    }

    return {
      id: combatant.id,
      name: combatant.name,
      teamId: combatant.teamId,
      isPlayer: Boolean(primaryPlayer && combatant.id === primaryPlayer.id),
      initialHp: combatant.hp,
      maxHp: combatant.maxHp,
      finalHp: finalState?.hp ?? combatant.hp,
      totalDamage,
      totalDps: Number((totalDamage / durationTicks).toFixed(1)),
      totalShield,
      totalHeal,
      items: rows,
      equippedWeapons,
    };
  };

  const playerSummary = primaryPlayer
    ? buildCombatantSummary(primaryPlayer)
    : null;
  const opponents = initialPlayers
    .filter(
      (candidate) =>
        !primaryPlayer || candidate.teamId !== primaryPlayer.teamId,
    )
    .map(buildCombatantSummary);

  const playerDied = Boolean(playerSummary && playerSummary.finalHp <= 0);
  const outcome = resolveOutcome(battleLog, primaryPlayer, playerDied);

  const playerDeath = deaths.find((death) => death.isPlayerVictim) ?? null;
  const opponentIds = new Set(opponents.map((opponent) => opponent.id));
  const opponentDeath =
    deaths.find((death) => opponentIds.has(death.victimId)) ?? null;
  const primaryDeath = playerDeath ?? opponentDeath ?? deaths[0] ?? null;

  return {
    outcome,
    playerDied,
    durationTicks,
    encounterLabel: resolveEncounterLabel(battleLog),
    player: playerSummary,
    opponents,
    deaths,
    primaryDeath,
  };
}
