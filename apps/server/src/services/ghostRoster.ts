import type { GhostMatch, RaidNavigationResult } from "@webgame/types";
import { seopoMapVersion } from "@webgame/types";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lt,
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
import { nodesCloserThanSet } from "../logic/roadDistances";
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
export interface CandidateSnapshot extends RouteStep {
  raidId: string;
  characterId: string;
  createdAt: Date;
}
export interface CandidateRaid {
  raidId: string;
  steps: CandidateSnapshot[];
  minTime: number;
  lastTime: number;
  singleCharacterId: string | null;
  windowStartIndex: number;
  cursorMinWindowTime: number;
}
export interface BestCandidate {
  characterId: string;
  sourceRaidId: string;
  createdAt: Date;
  id: string;
  raid: CandidateRaid;
}
interface CandidateCursor {
  createdAt: Date;
  characterId: string;
  id: string;
}
type TrackedEncounter =
  | { kind: "GHOST"; ghost: GhostMatch }
  | { kind: "NPC_GHOST"; patrolId: string; time: number };
const CANDIDATE_BATCH_LIMIT = gameRules.ghost.trackedCount * 8;
const MAX_CANDIDATE_PAGES = 10;
const trackedRouteColumns = {
  id: ghostSnapshots.id,
  raidId: ghostSnapshots.raidId,
  nodeId: ghostSnapshots.nodeId,
  time: ghostSnapshots.time,
};
const candidateLeadColumns = {
  id: ghostSnapshots.id,
  raidId: ghostSnapshots.raidId,
  characterId: ghostSnapshots.characterId,
  createdAt: ghostSnapshots.createdAt,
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

function isStrictlyAheadOfCursor(
  candidate: { createdAt: Date; characterId: string },
  cursor: CandidateCursor,
) {
  const createdDiff =
    candidate.createdAt.getTime() - cursor.createdAt.getTime();
  if (createdDiff !== 0) return createdDiff > 0;
  return compareTextAsc(candidate.characterId, cursor.characterId) < 0;
}

function compareCandidates(
  a: { createdAt: Date; characterId: string },
  b: { createdAt: Date; characterId: string },
) {
  return (
    b.createdAt.getTime() - a.createdAt.getTime() ||
    compareTextAsc(a.characterId, b.characterId)
  );
}

function selectTopCandidates(
  entries: Iterable<BestCandidate>,
  limit: number,
): BestCandidate[] {
  if (limit <= 0) return [];
  const top: BestCandidate[] = [];
  for (const entry of entries) {
    if (
      top.length === limit &&
      compareCandidates(entry, top[limit - 1]!) >= 0
    ) {
      continue;
    }
    let insertAt = top.length;
    while (insertAt > 0 && compareCandidates(entry, top[insertAt - 1]!) < 0) {
      insertAt--;
    }
    if (top.length < limit) {
      top.push(entry);
    }
    for (let i = top.length - 1; i > insertAt; i--) {
      top[i] = top[i - 1]!;
    }
    top[insertAt] = entry;
  }
  return top;
}

export function lowerBoundByTime(
  steps: readonly TimedStep[],
  value: number,
): number {
  let low = 0;
  let high = steps.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (steps[mid]!.time < value) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

export function collectBestCandidatesForWindow(
  raids: readonly CandidateRaid[],
  bestByCharacter: Map<string, BestCandidate>,
  options: {
    time: number;
    minWindowTime: number;
    maxWindowTime: number;
    initial: boolean;
    excluded: ReadonlySet<string>;
    nearbySet: ReadonlySet<string>;
  },
) {
  const { time, minWindowTime, maxWindowTime, initial, excluded, nearbySet } =
    options;
  const isInitialZero = initial && time <= 0;

  for (const candidateRaid of raids) {
    if (isInitialZero) {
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

    if (
      candidateRaid.singleCharacterId !== null &&
      excluded.has(candidateRaid.singleCharacterId)
    ) {
      continue;
    }

    const steps = candidateRaid.steps;
    let startIndex: number;
    if (isInitialZero) {
      startIndex = lowerBoundByTime(steps, 0);
      candidateRaid.windowStartIndex = startIndex;
      candidateRaid.cursorMinWindowTime = 0;
    } else if (
      candidateRaid.cursorMinWindowTime === -Infinity ||
      minWindowTime < candidateRaid.cursorMinWindowTime
    ) {
      startIndex = lowerBoundByTime(steps, minWindowTime);
      candidateRaid.windowStartIndex = startIndex;
      candidateRaid.cursorMinWindowTime = minWindowTime;
    } else {
      startIndex = candidateRaid.windowStartIndex;
      while (
        startIndex < steps.length &&
        steps[startIndex]!.time < minWindowTime
      ) {
        startIndex++;
      }
      candidateRaid.windowStartIndex = startIndex;
      candidateRaid.cursorMinWindowTime = minWindowTime;
    }

    const checkStepExclusion = candidateRaid.singleCharacterId === null;
    for (let i = startIndex; i < steps.length; i++) {
      const step = steps[i]!;
      if (isInitialZero) {
        if (step.time > 0) break;
      } else {
        if (step.time > maxWindowTime) break;
      }
      if (checkStepExclusion && excluded.has(step.characterId)) continue;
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
}

function upperBoundByTime(steps: readonly TimedStep[], value: number): number {
  let low = 0;
  let high = steps.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (steps[mid]!.time <= value) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

/**
 * `time` 오름차순으로 정렬된 `steps`에서 `targetTime`과 가장 가까운 유효 스텝을
 * O(log S) 이진 탐색으로 찾는다.
 *
 * 기존 선형 구현과 동일한 규칙을 유지한다:
 * - `targetTime > 0`이면 `step.time <= 0`인 스텝 제외
 * - `Math.abs(step.time - targetTime) <= matchWindowMinutes` 범위 내에서 최소 거리 선택
 * - 거리 동률 시 `step.time <= targetTime`인 과거·현재 스텝 우선
 * - 동일 `time` 중복 스텝은 가장 뒤 인덱스를 선택해 `previous` 참조까지 일치시킴
 */
export function findClosestStep<T extends TimedStep>(
  steps: readonly T[],
  targetTime: number,
  matchWindowMinutes = gameRules.ghost.matchWindowMinutes,
): { step: T; previous: T | undefined } | null {
  const length = steps.length;
  if (length === 0) return null;

  const rightStart = upperBoundByTime(steps, targetTime);
  const leftIndex = rightStart - 1;

  let leftDiff = Infinity;
  if (leftIndex >= 0) {
    const leftTime = steps[leftIndex]!.time;
    if (!(targetTime > 0 && leftTime <= 0)) {
      const diff = targetTime - leftTime;
      if (diff <= matchWindowMinutes) {
        leftDiff = diff;
      }
    }
  }

  let rightDiff = Infinity;
  if (rightStart < length) {
    const rightTime = steps[rightStart]!.time;
    if (!(targetTime > 0 && rightTime <= 0)) {
      const diff = rightTime - targetTime;
      if (diff <= matchWindowMinutes) {
        rightDiff = diff;
      }
    }
  }

  if (leftDiff === Infinity && rightDiff === Infinity) {
    return null;
  }

  // 거리가 같을 때는 step.time <= targetTime(leftIndex)을 우선한다.
  // leftIndex는 이미 동일 time 중복 스텝 중 가장 뒤 인덱스이다.
  let bestIndex: number;
  if (leftDiff <= rightDiff) {
    bestIndex = leftIndex;
  } else {
    // rightStart 측에 동일 time 중복 스텝이 있으면 가장 뒤 인덱스를 선택한다.
    const rightTime = steps[rightStart]!.time;
    bestIndex = upperBoundByTime(steps, rightTime) - 1;
  }

  return {
    step: steps[bestIndex]!,
    previous: bestIndex > 0 ? steps[bestIndex - 1] : undefined,
  };
}

export async function loadGhostRoster(
  tx: DbOrTx,
  raid: Pick<RaidSession, "id" | "version" | "ghostRoster">,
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
  const routes = new Map<string, RouteStep[]>();
  const patrols = patrolsForRaid(raid.id, raid.entryNodeId);
  const defeatedSet = new Set<string>(roster.defeatedCharacterIds);
  const excluded = new Set<string>(defeatedSet);
  for (const track of roster.tracks) {
    excluded.add(track.characterId);
  }
  let candidatesLoaded = false;
  let loadedMinWindowTime = Infinity;
  let loadedMaxEndWindowTime = -Infinity;
  let loadedExcludedList: string[] = [];
  let candidateRaids: CandidateRaid[] = [];
  const loadedRaidIds = new Set<string>();
  let candidateCursor: CandidateCursor | null = null;
  let candidatesExhausted = false;
  let candidatePagesLoaded = 0;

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

  /**
   * 1단계: (rulesVersion, mapVersion, createdAt, time) 인덱스를 활용해 최신 후보 raidId를
   * LIMIT 상한만큼 키셋 페이지네이션으로 선별하고,
   * 2단계: 선별된 소수 raidId의 전체 경로 스텝만 DB에서 조회해 적재한다.
   */
  async function loadNextCandidatePage(): Promise<CandidateRaid[]> {
    if (candidatesExhausted || candidatePagesLoaded >= MAX_CANDIDATE_PAGES) {
      return [];
    }

    const loadedRaidIdList = [...loadedRaidIds];
    const cursorFilter = candidateCursor
      ? or(
          lt(ghostSnapshots.createdAt, candidateCursor.createdAt),
          and(
            eq(ghostSnapshots.createdAt, candidateCursor.createdAt),
            gt(ghostSnapshots.characterId, candidateCursor.characterId),
          ),
          and(
            eq(ghostSnapshots.createdAt, candidateCursor.createdAt),
            eq(ghostSnapshots.characterId, candidateCursor.characterId),
            gt(ghostSnapshots.id, candidateCursor.id),
          ),
        )
      : undefined;

    const leadRows = await tx
      .select(candidateLeadColumns)
      .from(ghostSnapshots)
      .where(
        and(
          ...eligible,
          isNotNull(ghostSnapshots.raidId),
          isNotNull(ghostSnapshots.characterId),
          loadedExcludedList.length > 0
            ? notInArray(ghostSnapshots.characterId, loadedExcludedList)
            : undefined,
          loadedRaidIdList.length > 0
            ? notInArray(ghostSnapshots.raidId, loadedRaidIdList)
            : undefined,
          gte(ghostSnapshots.time, loadedMinWindowTime),
          lte(ghostSnapshots.time, loadedMaxEndWindowTime),
          cursorFilter,
        ),
      )
      .orderBy(
        desc(ghostSnapshots.createdAt),
        asc(ghostSnapshots.characterId),
        asc(ghostSnapshots.id),
      )
      .limit(CANDIDATE_BATCH_LIMIT);

    candidatePagesLoaded++;
    if (leadRows.length < CANDIDATE_BATCH_LIMIT) {
      candidatesExhausted = true;
    }

    const lastLead = leadRows[leadRows.length - 1];
    if (lastLead && lastLead.characterId) {
      candidateCursor = {
        createdAt: lastLead.createdAt,
        characterId: lastLead.characterId,
        id: lastLead.id,
      };
    }

    const newRaidIds: string[] = [];
    const seenNewRaidIds = new Set<string>();
    for (const row of leadRows) {
      if (!row.raidId || loadedRaidIds.has(row.raidId)) continue;
      if (seenNewRaidIds.has(row.raidId)) continue;
      seenNewRaidIds.add(row.raidId);
      newRaidIds.push(row.raidId);
    }

    if (newRaidIds.length === 0) {
      return [];
    }

    const rows = await tx
      .select(candidateSnapshotColumns)
      .from(ghostSnapshots)
      .where(
        and(
          ...eligible,
          isNotNull(ghostSnapshots.raidId),
          isNotNull(ghostSnapshots.characterId),
          inArray(ghostSnapshots.raidId, newRaidIds),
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

    const addedRaids: CandidateRaid[] = [];
    for (const raidId of newRaidIds) {
      loadedRaidIds.add(raidId);
      const steps = grouped.get(raidId);
      if (!steps || steps.length === 0) continue;
      const firstCharacterId = steps[0]!.characterId;
      let singleCharacterId: string | null = firstCharacterId;
      for (let i = 1; i < steps.length; i++) {
        if (steps[i]!.characterId !== firstCharacterId) {
          singleCharacterId = null;
          break;
        }
      }
      const candidateRaid: CandidateRaid = {
        raidId,
        steps,
        minTime: steps[0]!.time,
        lastTime: steps[steps.length - 1]!.time,
        singleCharacterId,
        windowStartIndex: 0,
        cursorMinWindowTime: -Infinity,
      };
      candidateRaids.push(candidateRaid);
      addedRaids.push(candidateRaid);
    }
    return addedRaids;
  }

  /** 경로 시간 범위에 해당하는 최신 후보 레이드 첫 배치를 2단계 제한 조회로 사전 로드한다. */
  async function loadCandidates(
    minWindowTime: number,
    maxEndWindowTime: number,
  ) {
    const maxHopTime = Math.max(
      lastTravelTime,
      maxEndWindowTime - matchWindowMinutes,
    );
    const permanentlyExcluded = new Set<string>(roster.defeatedCharacterIds);
    for (const track of roster.tracks) {
      if (track.lastTime >= maxHopTime) {
        permanentlyExcluded.add(track.characterId);
      }
    }

    loadedExcludedList = [...permanentlyExcluded];
    loadedMinWindowTime = minWindowTime;
    loadedMaxEndWindowTime = maxEndWindowTime;
    candidateRaids = [];
    loadedRaidIds.clear();
    candidateCursor = null;
    candidatesExhausted = false;
    candidatePagesLoaded = 0;
    candidatesLoaded = true;

    await loadNextCandidatePage();
  }

  function nearbyNodesFor(playerNode: number, minimumDistance: number) {
    return nodesCloserThanSet(playerNode, minimumDistance);
  }

  async function fill(time: number, playerNode: number, initial = false) {
    const vacancies = trackedCount - roster.tracks.length;
    if (vacancies <= 0) return;

    const isInitialZero = initial && time <= 0;
    const minWindowTime = isInitialZero
      ? 0
      : Math.max(1, time - matchWindowMinutes);
    const maxWindowTime = isInitialZero ? 0 : time + matchWindowMinutes;
    const preloadMaxEndTime =
      Math.max(lastTravelTime, time) + matchWindowMinutes;

    if (
      !candidatesLoaded ||
      minWindowTime < loadedMinWindowTime ||
      maxWindowTime > loadedMaxEndWindowTime
    ) {
      await loadCandidates(minWindowTime, preloadMaxEndTime);
    }

    if (candidateRaids.length === 0 && candidatesExhausted) return;

    const minimumDistance = initial
      ? gameRules.ghost.minimumEntryDistance
      : gameRules.ghost.minimumRefillDistance;
    const nearbySet = nearbyNodesFor(playerNode, minimumDistance);

    // SELECT DISTINCT ON (characterId) ... ORDER BY characterId ASC, createdAt DESC, id ASC
    const bestByCharacter = new Map<string, BestCandidate>();
    const scanOptions = {
      time,
      minWindowTime,
      maxWindowTime,
      initial,
      excluded,
      nearbySet,
    };

    function hasProvenTopVacancies() {
      if (bestByCharacter.size < vacancies) return false;
      if (!candidateCursor) return true;
      let aheadCount = 0;
      for (const entry of bestByCharacter.values()) {
        if (isStrictlyAheadOfCursor(entry, candidateCursor)) {
          aheadCount++;
          if (aheadCount >= vacancies) return true;
        }
      }
      return false;
    }

    collectBestCandidatesForWindow(
      candidateRaids,
      bestByCharacter,
      scanOptions,
    );

    while (
      !candidatesExhausted &&
      candidatePagesLoaded < MAX_CANDIDATE_PAGES &&
      !hasProvenTopVacancies()
    ) {
      const addedRaids = await loadNextCandidatePage();
      if (addedRaids.length > 0) {
        collectBestCandidatesForWindow(
          addedRaids,
          bestByCharacter,
          scanOptions,
        );
      }
    }

    if (bestByCharacter.size === 0) return;

    const candidates = selectTopCandidates(bestByCharacter.values(), vacancies);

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
      if (!isInitialZero) {
        const active = findClosestStep(steps, time);
        if (!active || nearbySet.has(active.step.nodeId)) continue;
      }
      routes.set(newTrack.sourceRaidId, steps);
      roster.tracks.push(newTrack);
      excluded.add(newTrack.characterId);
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
    let hasExpired = false;
    for (const track of roster.tracks) {
      if (track.lastTime < time) {
        hasExpired = true;
        break;
      }
    }
    if (hasExpired) {
      const remainingTracks: Track[] = [];
      for (const track of roster.tracks) {
        if (track.lastTime >= time) {
          remainingTracks.push(track);
        } else if (!defeatedSet.has(track.characterId)) {
          excluded.delete(track.characterId);
        }
      }
      roster.tracks = remainingTracks;
      for (const track of remainingTracks) {
        excluded.add(track.characterId);
      }
    }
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
    initialize(entryNodeId: number, initialTime = 0) {
      return fill(initialTime, entryNodeId, true);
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
      defeatedSet.add(characterId);
      excluded.add(characterId);
      roster.tracks = roster.tracks.filter(
        (track) => track.characterId !== characterId,
      );
    },
  };
}
