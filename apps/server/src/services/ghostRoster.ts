import type { GhostMatch, RaidNavigationResult } from "@webgame/types";
import { seopoMapVersion } from "@webgame/types";
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lte,
  ne,
  notInArray,
  or,
} from "drizzle-orm";
import {
  type DbOrTx,
  ghostSnapshots,
  raidCommands,
  type RaidSession,
} from "../db";
import { findEnemyNoiseSignals } from "../logic/ghostNoise";
import { patrolsForRaid } from "../logic/ghostPatrols";
import { nodesCloserThan } from "../logic/roadDistances";
import { gameRules } from "../logic/rules";
import { toGhostMatch } from "./ghosts";

export type GhostRoster = NonNullable<RaidSession["ghostRoster"]>;
type Track = GhostRoster["tracks"][number];
interface TimedStep {
  nodeId: string;
  time: number;
}
interface RouteStep extends TimedStep {
  id: string;
}
interface CandidateSnapshot extends RouteStep {
  raidId: string;
  characterId: string;
  createdAt: Date;
}
interface CandidateRaid {
  raidId: string;
  steps: CandidateSnapshot[];
  minTime: number;
  lastTime: number;
}
type TrackedEncounter =
  | { kind: "GHOST"; ghost: GhostMatch }
  | { kind: "NPC_GHOST"; patrolId: string; time: number };
const trackedRouteColumns = {
  id: ghostSnapshots.id,
  raidId: ghostSnapshots.raidId,
  nodeId: ghostSnapshots.nodeId,
  time: ghostSnapshots.time,
};
const candidateSnapshotColumns = {
  id: ghostSnapshots.id,
  raidId: ghostSnapshots.raidId,
  characterId: ghostSnapshots.characterId,
  nodeId: ghostSnapshots.nodeId,
  time: ghostSnapshots.time,
  createdAt: ghostSnapshots.createdAt,
};

function compareTextAsc(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export async function loadGhostRoster(
  tx: DbOrTx,
  raid: RaidSession,
) {
  if (raid.ghostRoster) return raid.ghostRoster;

  const defeatedCharacterIds = new Set<string>();
  if (raid.version > 0) {
    // 기존 탐사의 전투 결과에서도 이미 쓰러뜨린 개체를 제외한다.
    const commands = await tx.query.raidCommands.findMany({
      where: and(
        eq(raidCommands.raidId, raid.id),
        eq(raidCommands.kind, "NAVIGATE"),
      ),
      columns: { response: true },
    });
    for (const command of commands) {
      const { battleLog } = command.response as Pick<
        RaidNavigationResult,
        "battleLog"
      >;
      const encounter = battleLog?.encounter;
      if (
        encounter?.kind === "GHOST" &&
        encounter.sourceCharacterId &&
        battleLog?.result.winnerTeamId === "TeamA" &&
        !battleLog.playerDied
      ) {
        defeatedCharacterIds.add(encounter.sourceCharacterId);
      }
    }
  }
  return {
    tracks: [],
    defeatedCharacterIds: [...defeatedCharacterIds],
  } satisfies GhostRoster;
}

export function createGhostTracker(
  tx: DbOrTx,
  roster: GhostRoster,
  _userId: string,
  lastTravelTime: number,
  raid: Pick<RaidSession, "id" | "entryNodeId">,
  now = new Date(),
) {
  const { trackedCount, maxAgeDays, rulesVersion, matchWindowMinutes } =
    gameRules.ghost;
  const oldest = new Date(now.getTime() - maxAgeDays * 86400000);
  const eligible = [
    ne(ghostSnapshots.raidId, raid.id),
    eq(ghostSnapshots.rulesVersion, rulesVersion),
    eq(ghostSnapshots.mapVersion, seopoMapVersion),
    gt(ghostSnapshots.hp, 0),
    isNotNull(ghostSnapshots.combatant),
    gte(ghostSnapshots.createdAt, oldest),
    lte(ghostSnapshots.createdAt, now),
  ];
  const nearby = new Map<string, Set<string>>();
  const routes = new Map<string, RouteStep[]>();
  const patrols = patrolsForRaid(raid.id, raid.entryNodeId);
  let candidatesLoaded = false;
  let loadedMinWindowTime = Infinity;
  let loadedMaxEndWindowTime = -Infinity;
  let candidateRaids: CandidateRaid[] = [];

  function findClosestStep<T extends TimedStep>(
    steps: T[],
    targetTime: number,
  ) {
    let bestIndex = -1;
    let bestDiff = Infinity;
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!;
      if (targetTime > 0 && step.time <= 0) continue;
      const diff = Math.abs(step.time - targetTime);
      if (diff > matchWindowMinutes) continue;
      if (
        diff < bestDiff ||
        (diff === bestDiff &&
          bestIndex !== -1 &&
          step.time <= targetTime &&
          steps[bestIndex]!.time > targetTime) ||
        (diff === bestDiff &&
          bestIndex !== -1 &&
          step.time <= targetTime === steps[bestIndex]!.time <= targetTime)
      ) {
        bestDiff = diff;
        bestIndex = index;
      }
    }
    if (bestIndex === -1) return null;
    return {
      step: steps[bestIndex]!,
      previous: bestIndex > 0 ? steps[bestIndex - 1] : undefined,
    };
  }

  function crosses(
    active: { step: TimedStep; previous?: TimedStep } | null,
    from: number,
    to: number,
  ) {
    if (!active) return false;
    return (
      active.step.nodeId === String(to) ||
      (from !== to &&
        active.step.nodeId === String(from) &&
        active.previous?.nodeId === String(to))
    );
  }

  /** 아직 경로가 캐시되지 않은 추적 고스트들의 경로를 단일 쿼리로 일괄 로드한다. */
  async function ensureTrackedRoutesLoaded() {
    const missing = roster.tracks.filter(
      (track) => !routes.has(track.sourceRaidId),
    );
    if (missing.length === 0) return;

    const trackFilters = missing.map((track) =>
      and(
        eq(ghostSnapshots.raidId, track.sourceRaidId),
        lte(ghostSnapshots.createdAt, new Date(track.recordedThrough)),
        lte(ghostSnapshots.time, track.lastTime),
      ),
    );
    for (const track of missing) {
      routes.set(track.sourceRaidId, []);
    }

    const rows = await tx
      .select(trackedRouteColumns)
      .from(ghostSnapshots)
      .where(and(...eligible, or(...trackFilters)))
      .orderBy(asc(ghostSnapshots.time), asc(ghostSnapshots.id));

    for (const row of rows) {
      if (!row.raidId) continue;
      routes.get(row.raidId)?.push({
        id: row.id,
        nodeId: row.nodeId,
        time: row.time,
      });
    }
  }

  /** 경로 시간 범위에 해당하는 적격 후보 고스트 레이드와 경로 스텝을 한 번의 배치 쿼리로 사전 로드한다. */
  async function loadCandidates(minWindowTime: number, maxEndWindowTime: number) {
    const maxHopTime = Math.max(lastTravelTime, maxEndWindowTime - matchWindowMinutes);
    const permanentlyExcluded = new Set<string>(roster.defeatedCharacterIds);
    for (const track of roster.tracks) {
      if (track.lastTime >= maxHopTime) {
        permanentlyExcluded.add(track.characterId);
      }
    }
    const excludedList = [...permanentlyExcluded];

    const candidateRaidIds = tx
      .selectDistinct({ raidId: ghostSnapshots.raidId })
      .from(ghostSnapshots)
      .where(
        and(
          ...eligible,
          isNotNull(ghostSnapshots.raidId),
          isNotNull(ghostSnapshots.characterId),
          excludedList.length > 0
            ? notInArray(ghostSnapshots.characterId, excludedList)
            : undefined,
          gte(ghostSnapshots.time, minWindowTime),
          lte(ghostSnapshots.time, maxEndWindowTime),
        ),
      );

    const rows = await tx
      .select(candidateSnapshotColumns)
      .from(ghostSnapshots)
      .where(
        and(
          ...eligible,
          isNotNull(ghostSnapshots.raidId),
          isNotNull(ghostSnapshots.characterId),
          inArray(ghostSnapshots.raidId, candidateRaidIds),
        ),
      )
      .orderBy(asc(ghostSnapshots.time), asc(ghostSnapshots.id));

    const grouped = new Map<string, CandidateSnapshot[]>();
    for (const row of rows) {
      if (!row.raidId || !row.characterId) continue;
      let steps = grouped.get(row.raidId);
      if (!steps) {
        steps = [];
        grouped.set(row.raidId, steps);
      }
      steps.push({
        id: row.id,
        raidId: row.raidId,
        characterId: row.characterId,
        nodeId: row.nodeId,
        time: row.time,
        createdAt: row.createdAt,
      });
    }

    candidateRaids = [];
    for (const [raidId, steps] of grouped) {
      if (steps.length === 0) continue;
      candidateRaids.push({
        raidId,
        steps,
        minTime: steps[0]!.time,
        lastTime: steps[steps.length - 1]!.time,
      });
    }
    candidatesLoaded = true;
    loadedMinWindowTime = minWindowTime;
    loadedMaxEndWindowTime = maxEndWindowTime;
  }

  function nearbyNodesFor(playerNode: number, minimumDistance: number) {
    const distanceKey = `${playerNode}:${minimumDistance}`;
    let nearbySet = nearby.get(distanceKey);
    if (!nearbySet) {
      nearbySet = new Set(nodesCloserThan(playerNode, minimumDistance));
      nearby.set(distanceKey, nearbySet);
    }
    return nearbySet;
  }

  async function fill(time: number, playerNode: number, initial = false) {
    const vacancies = trackedCount - roster.tracks.length;
    if (vacancies <= 0) return;

    const minWindowTime = initial ? 0 : Math.max(1, time - matchWindowMinutes);
    const maxWindowTime = initial ? 0 : time + matchWindowMinutes;
    const preloadMaxEndTime = Math.max(lastTravelTime, time) + matchWindowMinutes;

    if (
      !candidatesLoaded ||
      minWindowTime < loadedMinWindowTime ||
      maxWindowTime > loadedMaxEndWindowTime
    ) {
      await loadCandidates(minWindowTime, preloadMaxEndTime);
    }

    if (candidateRaids.length === 0) return;

    const excluded = new Set<string>(roster.defeatedCharacterIds);
    for (const track of roster.tracks) {
      excluded.add(track.characterId);
    }

    const minimumDistance = initial
      ? gameRules.ghost.minimumEntryDistance
      : gameRules.ghost.minimumRefillDistance;
    const nearbySet = nearbyNodesFor(playerNode, minimumDistance);

    // SELECT DISTINCT ON (characterId) ... ORDER BY characterId ASC, createdAt DESC, id ASC
    const bestByCharacter = new Map<
      string,
      {
        characterId: string;
        sourceRaidId: string;
        createdAt: Date;
        id: string;
        raid: CandidateRaid;
      }
    >();

    for (const candidateRaid of candidateRaids) {
      if (initial) {
        if (candidateRaid.lastTime <= 0 || candidateRaid.minTime > 0) continue;
      } else {
        if (
          candidateRaid.lastTime < time ||
          candidateRaid.minTime > maxWindowTime ||
          candidateRaid.lastTime < minWindowTime
        ) {
          continue;
        }
      }

      for (const step of candidateRaid.steps) {
        if (initial) {
          if (step.time > 0) break;
          if (step.time !== 0) continue;
        } else {
          if (step.time > maxWindowTime) break;
          if (step.time < minWindowTime) continue;
        }
        if (excluded.has(step.characterId)) continue;
        if (nearbySet.has(step.nodeId)) continue;

        const existing = bestByCharacter.get(step.characterId);
        if (
          !existing ||
          step.createdAt.getTime() > existing.createdAt.getTime() ||
          (step.createdAt.getTime() === existing.createdAt.getTime() &&
            compareTextAsc(step.id, existing.id) < 0)
        ) {
          bestByCharacter.set(step.characterId, {
            characterId: step.characterId,
            sourceRaidId: candidateRaid.raidId,
            createdAt: step.createdAt,
            id: step.id,
            raid: candidateRaid,
          });
        }
      }
    }

    if (bestByCharacter.size === 0) return;

    const candidates = [...bestByCharacter.values()]
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          compareTextAsc(a.characterId, b.characterId),
      )
      .slice(0, vacancies);

    for (const candidate of candidates) {
      const steps: RouteStep[] = candidate.raid.steps.map((step) => ({
        id: step.id,
        nodeId: step.nodeId,
        time: step.time,
      }));
      const newTrack: Track = {
        sourceRaidId: candidate.sourceRaidId,
        characterId: candidate.characterId,
        lastTime: candidate.raid.lastTime,
        recordedThrough: now.toISOString(),
      };
      if (!initial) {
        const active = findClosestStep(steps, time);
        if (!active || nearbySet.has(active.step.nodeId)) continue;
      }
      routes.set(newTrack.sourceRaidId, steps);
      roster.tracks.push(newTrack);
    }
  }

  function activePatrols() {
    const vacancies = trackedCount - roster.tracks.length;
    return patrols
      .filter((patrol) => !roster.defeatedPatrolIds?.includes(patrol.id))
      .slice(0, Math.max(0, vacancies));
  }

  /** 도착 시각 기준으로 기록이 끝난 고스트를 빼고 빈자리를 채운다. */
  async function advance(to: number, time: number) {
    roster.tracks = roster.tracks.filter((track) => track.lastTime >= time);
    await fill(time, to);
  }

  /** 홉 루프 진입 전에 현재 추적 경로와 필요한 후보 풀을 미리 일괄 로드한다. */
  async function preload(minStartTime?: number) {
    await ensureTrackedRoutesLoaded();
    const needsCandidates =
      roster.tracks.length < trackedCount ||
      roster.tracks.some((track) => track.lastTime < lastTravelTime);
    if (!needsCandidates) return;

    const minWindowTime =
      minStartTime === undefined || minStartTime <= 0
        ? 0
        : Math.max(1, minStartTime - matchWindowMinutes);
    const maxEndWindowTime = lastTravelTime + matchWindowMinutes;
    if (
      !candidatesLoaded ||
      minWindowTime < loadedMinWindowTime ||
      maxEndWindowTime > loadedMaxEndWindowTime
    ) {
      await loadCandidates(minWindowTime, maxEndWindowTime);
    }
  }

  return {
    preload,
    initialize(entryNodeId: number) {
      return fill(0, entryNodeId, true);
    },
    advance,
    async match(
      from: number,
      to: number,
      time: number,
      safeArrival: boolean,
    ): Promise<TrackedEncounter | null> {
      await advance(to, time);
      if (safeArrival) return null;

      await ensureTrackedRoutesLoaded();

      for (const track of roster.tracks) {
        const steps = routes.get(track.sourceRaidId) ?? [];
        const active = findClosestStep(steps, time);
        if (!active || !crosses(active, from, to)) continue;
        const snapshot = await tx.query.ghostSnapshots.findFirst({
          where: eq(ghostSnapshots.id, active.step.id),
        });
        const ghost = snapshot && toGhostMatch(snapshot);
        if (ghost) return { kind: "GHOST", ghost };
      }

      for (const patrol of activePatrols()) {
        const active = findClosestStep(patrol.stepsNear(time), time);
        if (active && crosses(active, from, to))
          return {
            kind: "NPC_GHOST",
            patrolId: patrol.id,
            time: active.step.time,
          };
      }
      return null;
    },
    async noiseSignalsAt(playerNodeId: number, time: number) {
      await ensureTrackedRoutesLoaded();

      const positions = new Set<string>();
      for (const track of roster.tracks) {
        const steps = routes.get(track.sourceRaidId) ?? [];
        const active = findClosestStep(steps, time);
        if (active) positions.add(active.step.nodeId);
      }
      for (const patrol of activePatrols()) {
        const active = findClosestStep(patrol.stepsNear(time), time);
        if (active) positions.add(active.step.nodeId);
      }
      return findEnemyNoiseSignals(playerNodeId, positions);
    },
    defeatPatrol(patrolId: string) {
      (roster.defeatedPatrolIds ??= []).push(patrolId);
    },
    defeat(characterId: string) {
      roster.defeatedCharacterIds.push(characterId);
      roster.tracks = roster.tracks.filter(
        (track) => track.characterId !== characterId,
      );
    },
  };
}
