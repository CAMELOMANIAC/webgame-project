import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type BattleCombatant,
  classifyPathSegmentRisk,
  seopoMapVersion,
} from "@webgame/types";
import { PgDialect } from "drizzle-orm/pg-core";
import mapData from "../../../../packages/types/src/assets/map_graph.json";
import type { Database, DbOrTx, GhostSnapshot, RaidSession } from "../db";
import { findEnemyNoiseSignals } from "../logic/ghostNoise";
import { patrolsForRaid } from "../logic/ghostPatrols";
import {
  clearNodesCloserThanCache,
  getNodesCloserThanCacheStats,
  nodesCloserThan,
  pathTravelVisits,
} from "../logic/roadDistances";
import { gameRules } from "../logic/rules";
import {
  type BestCandidate,
  type CandidateRaid,
  type CandidateSnapshot,
  collectBestCandidatesForWindow,
  createGhostTracker,
  findClosestStep,
  type GhostRoster,
  lowerBoundByTime,
} from "./ghostRoster";
import { toGhostMatch } from "./ghosts";
import { getRaidPathRisks } from "./raid";

const pgDialect = new PgDialect();

function makeCombatant(id: string, displayName: string): BattleCombatant {
  return {
    id,
    displayName,
    teamId: "TeamB",
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    weight: 10,
    maxWeight: 50,
    time: 0,
    variantId: "legacy-origin",
    geneIds: [],
    currentWeaponIndex: 0,
    weapons: [null, null, null, null, null, null],
  };
}

function makeSnapshot(
  overrides: Partial<GhostSnapshot> & {
    id: string;
    raidId: string;
    characterId: string;
    nodeId: string;
    time: number;
    createdAt: Date;
  },
): GhostSnapshot {
  return {
    userId: `user-${overrides.characterId}`,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    weight: 10,
    maxWeight: 50,
    rulesVersion: gameRules.ghost.rulesVersion,
    mapVersion: seopoMapVersion,
    variantId: "legacy-origin",
    combatant: makeCombatant(
      overrides.characterId,
      `Ghost-${overrides.characterId}`,
    ),
    ...overrides,
  };
}

/**
 * 인접 도로 간선을 따라 정확히 `hopCount` 홉(노드 수 `hopCount + 1`) 길이의 유효한 경로를 생성한다.
 */
function buildWalkPath(startNodeId: number, hopCount: number): number[] {
  const adjacency = new Map<number, number[]>();
  for (const edge of mapData.edges) {
    let a = adjacency.get(edge.source);
    if (!a) {
      a = [];
      adjacency.set(edge.source, a);
    }
    a.push(edge.target);
    let b = adjacency.get(edge.target);
    if (!b) {
      b = [];
      adjacency.set(edge.target, b);
    }
    b.push(edge.source);
  }
  const path = [startNodeId];
  let prev = -1;
  let current = startNodeId;
  for (let hop = 0; hop < hopCount; hop++) {
    const neighbors = adjacency.get(current) ?? [];
    assert.ok(neighbors.length > 0, `Node ${current} has no neighbors`);
    const next = neighbors.find((n) => n !== prev) ?? neighbors[0]!;
    path.push(next);
    prev = current;
    current = next;
  }
  return path;
}

function findFarNodeId(fromNodeId: number, minDistance: number): number {
  const nearby = new Set(nodesCloserThan(fromNodeId, minDistance));
  for (let id = 0; id < mapData.nodes.length; id++) {
    if (!nearby.has(String(id))) return id;
  }
  throw new Error(`No node farther than ${minDistance} from ${fromNodeId}`);
}

interface QueryLog {
  kind:
    | "tracked-routes"
    | "candidate-ids"
    | "candidate-steps"
    | "snapshot-by-id";
  sql?: string;
  orderBySql?: string;
  limit?: number;
  rowsReturned?: number;
  raidIdsCount?: number;
  params?: unknown[];
}

function parseParamDate(value: unknown): Date {
  return value instanceof Date ? value : new Date(String(value));
}

function parseNotInList(
  sqlText: string,
  params: unknown[],
  columnName: string,
): Set<string> {
  const result = new Set<string>();
  const pattern = new RegExp(
    `"GhostSnapshot"\\."${columnName}"\\s+not in\\s*\\(([^)]+)\\)`,
    "i",
  );
  const match = sqlText.match(pattern);
  if (!match) return result;
  for (const p of match[1]!.matchAll(/\$(\d+)/g)) {
    result.add(String(params[Number(p[1]!) - 1]));
  }
  return result;
}

function parseInList(
  sqlText: string,
  params: unknown[],
  columnName: string,
): Set<string> | null {
  const pattern = new RegExp(
    `"GhostSnapshot"\\."${columnName}"\\s+in\\s*\\(([^)]+)\\)`,
    "i",
  );
  const match = sqlText.match(pattern);
  if (!match) return null;
  const result = new Set<string>();
  for (const p of match[1]!.matchAll(/\$(\d+)/g)) {
    result.add(String(params[Number(p[1]!) - 1]));
  }
  return result;
}

/**
 * Drizzle `DbOrTx` 인터페이스의 고스트 스냅샷 조회 경로를 인메모리로 에뮬레이션하며
 * 실행된 쿼리 횟수, SQL 구조, LIMIT 상한, 반환 행 수를 기록한다.
 */
function createInMemoryGhostDb(options: {
  snapshots: GhostSnapshot[];
  currentRaidId: string;
  now: Date;
  characterRecord?: {
    id: string;
    userId: string;
    fatigue: number;
    activeRaid: RaidSession;
  };
}) {
  const queries: QueryLog[] = [];
  let transactionCalls = 0;
  let executeCalls = 0;
  const { rulesVersion, maxAgeDays } = gameRules.ghost;
  const oldest = new Date(options.now.getTime() - maxAgeDays * 86400000);

  const isEligible = (row: GhostSnapshot) =>
    row.raidId !== null &&
    row.raidId !== options.currentRaidId &&
    row.rulesVersion === rulesVersion &&
    row.mapVersion === seopoMapVersion &&
    row.hp > 0 &&
    row.combatant !== null &&
    row.createdAt.getTime() >= oldest.getTime() &&
    row.createdAt.getTime() <= options.now.getTime();

  const db = {
    transaction() {
      transactionCalls++;
      throw new Error(
        "getRaidPathRisks must not open a serializable transaction",
      );
    },
    execute() {
      executeCalls++;
      throw new Error("Read-only path risk query must not run FOR UPDATE");
    },
    selectDistinct() {
      throw new Error(
        "Unbounded selectDistinct candidate subquery must not be used; use two-stage bounded candidate loading",
      );
    },
    select(fields: Record<string, unknown>) {
      const hasCharacterId = "characterId" in fields;
      const hasNodeId = "nodeId" in fields;
      const isCandidateLeadQuery = hasCharacterId && !hasNodeId;
      const isCandidateStepsQuery = hasCharacterId && hasNodeId;

      return {
        from() {
          return {
            where(whereClause: unknown) {
              const compiled = pgDialect.sqlToQuery(
                whereClause as Parameters<typeof pgDialect.sqlToQuery>[0],
              );

              const executeCandidateLead = (
                orderByClauses: unknown[],
                limitCount?: number,
              ) => {
                const orderBySql = orderByClauses
                  .map(
                    (clause) =>
                      pgDialect.sqlToQuery(
                        clause as Parameters<typeof pgDialect.sqlToQuery>[0],
                      ).sql,
                  )
                  .join(", ");

                const timeMatches = [
                  ...compiled.sql.matchAll(
                    /"GhostSnapshot"\."time"\s*(>=|<=)\s*\$(\d+)/g,
                  ),
                ];
                let minTime = 0;
                let maxTime = Infinity;
                for (const m of timeMatches) {
                  const op = m[1]!;
                  const val = Number(compiled.params[Number(m[2]!) - 1]);
                  if (op === ">=") minTime = val;
                  if (op === "<=") maxTime = val;
                }

                const excludedCharacterIds = parseNotInList(
                  compiled.sql,
                  compiled.params,
                  "characterId",
                );
                const excludedRaidIds = parseNotInList(
                  compiled.sql,
                  compiled.params,
                  "raidId",
                );

                // Parse keyset cursor:
                // ("createdAt" < $a or ("createdAt" = $b and "characterId" > $c) or ("createdAt" = $d and "characterId" = $e and "id" > $f))
                const cursorMatch = compiled.sql.match(
                  /"GhostSnapshot"\."createdAt"\s*<\s*\$(\d+)\s+or\s+\("GhostSnapshot"\."createdAt"\s*=\s*\$(\d+)\s+and\s+"GhostSnapshot"\."characterId"\s*>\s*\$(\d+)\)(?:\s+or\s+\("GhostSnapshot"\."createdAt"\s*=\s*\$(\d+)\s+and\s+"GhostSnapshot"\."characterId"\s*=\s*\$(\d+)\s+and\s+"GhostSnapshot"\."id"\s*>\s*\$(\d+)\))?/i,
                );
                const cursor = cursorMatch
                  ? {
                      createdAt: parseParamDate(
                        compiled.params[Number(cursorMatch[1]!) - 1],
                      ),
                      characterId: String(
                        compiled.params[Number(cursorMatch[3]!) - 1],
                      ),
                      id: cursorMatch[6]
                        ? String(compiled.params[Number(cursorMatch[6]!) - 1])
                        : undefined,
                    }
                  : null;

                let matching = options.snapshots
                  .filter((row) => {
                    if (!isEligible(row) || !row.raidId || !row.characterId) {
                      return false;
                    }
                    if (excludedCharacterIds.has(row.characterId)) return false;
                    if (excludedRaidIds.has(row.raidId)) return false;
                    if (row.time < minTime || row.time > maxTime) return false;
                    if (cursor) {
                      const rowTime = row.createdAt.getTime();
                      const cursorTime = cursor.createdAt.getTime();
                      if (rowTime > cursorTime) return false;
                      if (rowTime === cursorTime) {
                        if (row.characterId < cursor.characterId) return false;
                        if (row.characterId === cursor.characterId) {
                          if (!cursor.id || row.id <= cursor.id) return false;
                        }
                      }
                    }
                    return true;
                  })
                  .sort(
                    (a, b) =>
                      b.createdAt.getTime() - a.createdAt.getTime() ||
                      (a.characterId! < b.characterId!
                        ? -1
                        : a.characterId! > b.characterId!
                          ? 1
                          : 0) ||
                      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
                  );

                if (limitCount !== undefined) {
                  matching = matching.slice(0, limitCount);
                }

                const result = matching.map((row) => ({
                  id: row.id,
                  raidId: row.raidId,
                  characterId: row.characterId,
                  createdAt: row.createdAt,
                }));

                queries.push({
                  kind: "candidate-ids",
                  sql: compiled.sql,
                  orderBySql,
                  limit: limitCount,
                  rowsReturned: result.length,
                  params: compiled.params,
                });

                return result;
              };

              return {
                orderBy(...orderByClauses: unknown[]) {
                  if (isCandidateLeadQuery) {
                    return {
                      limit(limitCount: number) {
                        return Promise.resolve().then(() =>
                          executeCandidateLead(orderByClauses, limitCount),
                        );
                      },
                      then(
                        onFulfilled?: (value: unknown) => unknown,
                        onRejected?: (reason: unknown) => unknown,
                      ) {
                        return Promise.resolve()
                          .then(() =>
                            executeCandidateLead(orderByClauses, undefined),
                          )
                          .then(onFulfilled, onRejected);
                      },
                    };
                  }

                  return Promise.resolve().then(() => {
                    if (isCandidateStepsQuery) {
                      const raidIds = parseInList(
                        compiled.sql,
                        compiled.params,
                        "raidId",
                      );
                      assert.ok(
                        raidIds !== null,
                        "Stage 2 candidate-steps query must filter by an explicit bounded raidId IN (...) list",
                      );
                      const result = options.snapshots
                        .filter(
                          (row) =>
                            isEligible(row) &&
                            row.raidId !== null &&
                            row.characterId !== null &&
                            raidIds.has(row.raidId),
                        )
                        .sort(
                          (a, b) =>
                            a.time - b.time ||
                            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
                        )
                        .map((row) => ({
                          id: row.id,
                          raidId: row.raidId,
                          characterId: row.characterId,
                          nodeId: row.nodeId,
                          time: row.time,
                          createdAt: row.createdAt,
                        }));
                      queries.push({
                        kind: "candidate-steps",
                        sql: compiled.sql,
                        params: compiled.params,
                        raidIdsCount: raidIds.size,
                        rowsReturned: result.length,
                      });
                      return result;
                    }

                    // Parse per-track (raidId = $a and createdAt <= $b and time <= $c) clauses
                    const trackPattern =
                      /"GhostSnapshot"\."raidId"\s*=\s*\$(\d+)\s+and\s+"GhostSnapshot"\."createdAt"\s*<=\s*\$(\d+)\s+and\s+"GhostSnapshot"\."time"\s*<=\s*\$(\d+)/g;
                    const trackBounds: {
                      raidId: string;
                      recordedThrough: Date;
                      lastTime: number;
                    }[] = [];
                    for (const m of compiled.sql.matchAll(trackPattern)) {
                      const raidId = String(compiled.params[Number(m[1]!) - 1]);
                      const recordedThrough = parseParamDate(
                        compiled.params[Number(m[2]!) - 1],
                      );
                      const lastTime = Number(
                        compiled.params[Number(m[3]!) - 1],
                      );
                      trackBounds.push({ raidId, recordedThrough, lastTime });
                    }
                    const result = options.snapshots
                      .filter(
                        (row) =>
                          isEligible(row) &&
                          row.raidId !== null &&
                          trackBounds.some(
                            (b) =>
                              row.raidId === b.raidId &&
                              row.createdAt.getTime() <=
                                b.recordedThrough.getTime() &&
                              row.time <= b.lastTime,
                          ),
                      )
                      .sort(
                        (a, b) =>
                          a.time - b.time ||
                          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
                      )
                      .map((row) => ({
                        id: row.id,
                        raidId: row.raidId,
                        nodeId: row.nodeId,
                        time: row.time,
                      }));
                    queries.push({
                      kind: "tracked-routes",
                      sql: compiled.sql,
                      params: compiled.params,
                      rowsReturned: result.length,
                    });
                    return result;
                  });
                },
              };
            },
          };
        },
      };
    },
    query: {
      ghostSnapshots: {
        async findFirst(args: { where: unknown }) {
          const compiled = pgDialect.sqlToQuery(
            args.where as Parameters<typeof pgDialect.sqlToQuery>[0],
          );
          queries.push({
            kind: "snapshot-by-id",
            sql: compiled.sql,
            params: compiled.params,
          });
          const id = String(compiled.params[0]);
          return options.snapshots.find((row) => row.id === id);
        },
      },
      characters: {
        async findFirst() {
          return options.characterRecord;
        },
      },
      raidCommands: {
        async findMany() {
          return [];
        },
      },
    },
  };

  return {
    db: db as unknown as Database & DbOrTx,
    queries,
    get transactionCalls() {
      return transactionCalls;
    },
    get executeCalls() {
      return executeCalls;
    },
  };
}

/**
 * 기준 구현(홉별 SQL 평가)과 100% 동일한 동작을 하는 순수 참조 시뮬레이터.
 * 회귀 테스트에서 최적화 구현의 결과를 기준 구현과 비교하는 데 사용한다.
 */
function createReferenceTracker(
  snapshots: GhostSnapshot[],
  roster: GhostRoster,
  raid: Pick<RaidSession, "id" | "entryNodeId">,
  now: Date,
) {
  const { trackedCount, maxAgeDays, rulesVersion, matchWindowMinutes } =
    gameRules.ghost;
  const oldest = new Date(now.getTime() - maxAgeDays * 86400000);
  const patrols = patrolsForRaid(raid.id, raid.entryNodeId);

  const isEligible = (row: GhostSnapshot) =>
    row.raidId !== null &&
    row.raidId !== raid.id &&
    row.rulesVersion === rulesVersion &&
    row.mapVersion === seopoMapVersion &&
    row.hp > 0 &&
    row.combatant !== null &&
    row.createdAt.getTime() >= oldest.getTime() &&
    row.createdAt.getTime() <= now.getTime();

  function routeFor(track: GhostRoster["tracks"][number]) {
    const recordedThrough = new Date(track.recordedThrough).getTime();
    return snapshots
      .filter(
        (row) =>
          isEligible(row) &&
          row.raidId === track.sourceRaidId &&
          row.createdAt.getTime() <= recordedThrough &&
          row.time <= track.lastTime,
      )
      .sort(
        (a, b) => a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
  }

  function findClosestStep<T extends { nodeId: string; time: number }>(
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
    active: {
      step: { nodeId: string; time: number };
      previous?: { nodeId: string; time: number };
    } | null,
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

  function fill(time: number, playerNode: number, initial = false) {
    const vacancies = trackedCount - roster.tracks.length;
    if (vacancies <= 0) return;

    const excluded = new Set([
      ...roster.defeatedCharacterIds,
      ...roster.tracks.map((t) => t.characterId),
    ]);
    const minWindowTime = initial ? 0 : Math.max(1, time - matchWindowMinutes);
    const maxWindowTime = initial ? 0 : time + matchWindowMinutes;
    const minimumDistance = initial
      ? gameRules.ghost.minimumEntryDistance
      : gameRules.ghost.minimumRefillDistance;
    const nearbyNodes = nodesCloserThan(playerNode, minimumDistance);

    const matching = snapshots.filter((s) => {
      if (!isEligible(s) || !s.raidId || !s.characterId) return false;
      if (excluded.has(s.characterId)) return false;
      if (
        initial
          ? s.time !== 0
          : s.time < minWindowTime || s.time > maxWindowTime
      ) {
        return false;
      }
      if (nearbyNodes.includes(s.nodeId)) return false;
      const hasLater = snapshots.some(
        (l) =>
          isEligible(l) &&
          l.raidId === s.raidId &&
          (initial ? l.time > 0 : l.time >= time),
      );
      return hasLater;
    });

    // DISTINCT ON (characterId) ORDER BY characterId ASC, createdAt DESC, id ASC
    matching.sort(
      (a, b) =>
        (a.characterId! < b.characterId!
          ? -1
          : a.characterId! > b.characterId!
            ? 1
            : 0) ||
        b.createdAt.getTime() - a.createdAt.getTime() ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    const distinct: GhostSnapshot[] = [];
    const seen = new Set<string>();
    for (const s of matching) {
      if (seen.has(s.characterId!)) continue;
      seen.add(s.characterId!);
      distinct.push(s);
    }
    distinct.sort(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() ||
        (a.characterId! < b.characterId!
          ? -1
          : a.characterId! > b.characterId!
            ? 1
            : 0),
    );
    for (const candidate of distinct.slice(0, vacancies)) {
      const raidSteps = snapshots.filter(
        (r) => isEligible(r) && r.raidId === candidate.raidId,
      );
      if (raidSteps.length === 0) continue;
      const lastTime = Math.max(...raidSteps.map((r) => r.time));
      const newTrack = {
        sourceRaidId: candidate.raidId!,
        characterId: candidate.characterId!,
        lastTime,
        recordedThrough: now.toISOString(),
      };
      if (!initial) {
        const steps = routeFor(newTrack);
        const active = findClosestStep(steps, time);
        if (!active || nearbyNodes.includes(active.step.nodeId)) continue;
      }
      roster.tracks.push(newTrack);
    }
  }

  function activePatrols() {
    const vacancies = trackedCount - roster.tracks.length;
    return patrols
      .filter((p) => !roster.defeatedPatrolIds?.includes(p.id))
      .slice(0, Math.max(0, vacancies));
  }

  function advance(to: number, time: number) {
    roster.tracks = roster.tracks.filter((t) => t.lastTime >= time);
    fill(time, to);
  }

  return {
    initialize(entryNodeId: number) {
      fill(0, entryNodeId, true);
    },
    advance,
    match(from: number, to: number, time: number, safeArrival: boolean) {
      advance(to, time);
      if (safeArrival) return null;
      for (const track of roster.tracks) {
        const active = findClosestStep(routeFor(track), time);
        if (!active || !crosses(active, from, to)) continue;
        const ghost = toGhostMatch(active.step);
        if (ghost) return { kind: "GHOST" as const, ghost };
      }
      for (const patrol of activePatrols()) {
        const active = findClosestStep(patrol.stepsNear(time), time);
        if (active && crosses(active, from, to)) {
          return {
            kind: "NPC_GHOST" as const,
            patrolId: patrol.id,
            time: active.step.time,
          };
        }
      }
      return null;
    },
    noiseSignalsAt(playerNodeId: number, time: number) {
      const positions = new Set<string>();
      for (const track of roster.tracks) {
        const active = findClosestStep(routeFor(track), time);
        if (active) positions.add(active.step.nodeId);
      }
      for (const patrol of activePatrols()) {
        const active = findClosestStep(patrol.stepsNear(time), time);
        if (active) positions.add(active.step.nodeId);
      }
      return findEnemyNoiseSignals(playerNodeId, positions);
    },
  };
}

test("200홉 경로 미리보기(getRaidPathRisks)는 필터 탈락 스냅샷이 있어도 상수(<=3회) 고스트 쿼리만 실행하고 직렬화 트랜잭션을 열지 않는다", async () => {
  const now = new Date("2026-12-27T12:00:00.000Z");
  const path = buildWalkPath(0, 199);
  const visits = pathTravelVisits(path, 10, 100);
  const currentRaidId = "raid-player-200";

  // 모든 홉의 30분 창 안에 스냅샷이 존재하지만, nearbyNodes(플레이어 노드와 동일) 또는 laterStep(시간 부족)으로
  // 매 홉마다 영입에 탈락하는 최악의 시나리오를 구성한다.
  const snapshots: GhostSnapshot[] = [
    // 기존 추적 고스트 1개
    makeSnapshot({
      id: "snap-tracked-1",
      raidId: "raid-tracked-1",
      characterId: "char-tracked-1",
      nodeId: String(findFarNodeId(0, 300)),
      time: visits[5]!.time,
      createdAt: new Date(now.getTime() - 60_000),
    }),
    // 홉마다 플레이어 바로 위(nearbyNodes 필터 탈락)에 존재하는 후보 스냅샷들
    ...visits.slice(0, 30).map((visit, idx) =>
      makeSnapshot({
        id: `snap-nearby-${idx}`,
        raidId: "raid-always-nearby",
        characterId: "char-always-nearby",
        nodeId: String(visit.nodeId),
        time: visit.time,
        createdAt: new Date(now.getTime() - 30_000),
      }),
    ),
    // laterStep 필터에 걸리는 과거 종료 스냅샷(창 하단에는 걸치지만 time >= hopTime 만족 불가)
    makeSnapshot({
      id: "snap-ended-early",
      raidId: "raid-ended-early",
      characterId: "char-ended-early",
      nodeId: String(findFarNodeId(0, 300)),
      time: Math.max(1, visits[0]!.time - 10),
      createdAt: new Date(now.getTime() - 20_000),
    }),
  ];

  const raidSession = {
    id: currentRaidId,
    characterId: "char-player",
    status: "ACTIVE",
    version: 1,
    entryNodeId: 0,
    currentNodeId: 0,
    time: 10,
    currentBuildingId: null,
    pendingRetreat: null,
    encounterTravel: null,
    ghostRoster: {
      tracks: [
        {
          sourceRaidId: "raid-tracked-1",
          characterId: "char-tracked-1",
          lastTime: visits.at(-1)!.time,
          recordedThrough: now.toISOString(),
        },
      ],
      defeatedCharacterIds: [],
    },
    startedAt: now,
    mapVersion: seopoMapVersion,
    endedAt: null,
  } satisfies RaidSession;

  const harness = createInMemoryGhostDb({
    snapshots,
    currentRaidId,
    now,
    characterRecord: {
      id: "char-player",
      userId: "user-player",
      fatigue: 100,
      activeRaid: raidSession,
    },
  });

  const result = await getRaidPathRisks(
    harness.db,
    "user-player",
    "char-player",
    path,
  );

  assert.equal(result.raidId, currentRaidId);
  assert.equal(result.segmentRisks.length, path.length - 1);
  assert.equal(
    harness.transactionCalls,
    0,
    "getRaidPathRisks는 serializable 트랜잭션을 사용하지 않아야 한다",
  );
  assert.equal(
    harness.executeCalls,
    0,
    "getRaidPathRisks는 FOR UPDATE 잠금을 실행하지 않아야 한다",
  );
  assert.ok(
    harness.queries.length <= 3,
    `200홉 경로 미리보기 고스트 쿼리는 3회 이하여야 하지만 ${harness.queries.length}회 실행됨`,
  );
  assert.equal(
    harness.queries.filter((q) => q.kind === "tracked-routes").length,
    1,
  );
  assert.equal(
    harness.queries.filter((q) => q.kind === "candidate-ids").length,
    1,
  );
  assert.equal(
    harness.queries.filter((q) => q.kind === "candidate-steps").length,
    1,
  );
});

test("2,000홉 navigate 루프에서는 조우가 없을 때 match와 noiseSignalsAt이 DB 쿼리를 0회 실행하고, 조우 시에만 +1회 조회한다", async () => {
  const now = new Date("2026-12-27T12:00:00.000Z");
  const path = buildWalkPath(0, 1999);
  const visits = pathTravelVisits(path, 10, 100);
  const lastTravelTime = visits.at(-1)!.time;
  const currentRaidId = "raid-player-2000";
  const farNode = findFarNodeId(0, 350);

  const snapshots: GhostSnapshot[] = [
    makeSnapshot({
      id: "snap-tracked-a",
      raidId: "raid-tracked-a",
      characterId: "char-tracked-a",
      nodeId: String(farNode),
      time: 20,
      createdAt: new Date(now.getTime() - 100_000),
    }),
    makeSnapshot({
      id: "snap-cand-1",
      raidId: "raid-cand-1",
      characterId: "char-cand-1",
      nodeId: String(farNode),
      time: 30,
      createdAt: new Date(now.getTime() - 50_000),
    }),
    makeSnapshot({
      id: "snap-cand-2",
      raidId: "raid-cand-1",
      characterId: "char-cand-1",
      nodeId: String(farNode),
      time: lastTravelTime,
      createdAt: new Date(now.getTime() - 40_000),
    }),
  ];

  // 1) 조우가 없는 2,000홉 루프
  const noEncounterHarness = createInMemoryGhostDb({
    snapshots,
    currentRaidId,
    now,
  });
  const rosterNoEncounter: GhostRoster = {
    tracks: [
      {
        sourceRaidId: "raid-tracked-a",
        characterId: "char-tracked-a",
        lastTime: 20,
        recordedThrough: now.toISOString(),
      },
    ],
    defeatedCharacterIds: [],
  };
  const tracker = createGhostTracker(
    noEncounterHarness.db,
    rosterNoEncounter,
    "user-player",
    lastTravelTime,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  await tracker.preload(visits[0]!.time);
  const queriesAfterPreload = noEncounterHarness.queries.length;
  assert.ok(
    queriesAfterPreload <= 3,
    `사전 로드 쿼리는 3회 이하여야 함 (실제: ${queriesAfterPreload})`,
  );

  for (let i = 1; i < path.length; i++) {
    const visit = visits[i - 1]!;
    const encounter = await tracker.match(
      path[i - 1]!,
      visit.nodeId,
      visit.time,
      visit.nodeId === gameRules.startNodeId,
    );
    // 순찰 고스트와 우연히 조우할 수 있으므로 player ghost 조우가 아닌지만 확인
    assert.notEqual(encounter?.kind, "GHOST");
    await tracker.noiseSignalsAt(visit.nodeId, visit.time);
  }
  assert.equal(
    noEncounterHarness.queries.length,
    queriesAfterPreload,
    "조우가 없는 2,000홉 루프 내부에서 match와 noiseSignalsAt은 DB 쿼리를 0회 실행해야 한다",
  );

  // 2) 후반 홉에서 실제 GHOST 조우가 발생하는 경우: 전체 스냅샷 1회만 추가 조회
  let encounterHop = 1200;
  while (visits[encounterHop - 1]!.nodeId === gameRules.startNodeId) {
    encounterHop++;
  }
  const encounterVisit = visits[encounterHop - 1]!;
  const encounterSnapshots: GhostSnapshot[] = [
    ...snapshots,
    makeSnapshot({
      id: "snap-encounter-hit",
      raidId: "raid-tracked-a",
      characterId: "char-tracked-a",
      nodeId: String(encounterVisit.nodeId),
      time: encounterVisit.time,
      createdAt: new Date(now.getTime() - 10_000),
    }),
  ];
  const encounterHarness = createInMemoryGhostDb({
    snapshots: encounterSnapshots,
    currentRaidId,
    now,
  });
  const rosterEncounter: GhostRoster = {
    tracks: [
      {
        sourceRaidId: "raid-tracked-a",
        characterId: "char-tracked-a",
        lastTime: encounterVisit.time,
        recordedThrough: now.toISOString(),
      },
    ],
    defeatedCharacterIds: [],
  };
  const encounterTracker = createGhostTracker(
    encounterHarness.db,
    rosterEncounter,
    "user-player",
    lastTravelTime,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  await encounterTracker.preload(visits[0]!.time);
  const preloadCount = encounterHarness.queries.length;

  let hit = false;
  for (let i = 1; i <= encounterHop; i++) {
    const visit = visits[i - 1]!;
    const encounter = await encounterTracker.match(
      path[i - 1]!,
      visit.nodeId,
      visit.time,
      visit.nodeId === gameRules.startNodeId,
    );
    if (encounter?.kind === "GHOST") {
      hit = true;
      assert.equal(encounter.ghost.id, "snap-encounter-hit");
      break;
    }
  }
  assert.equal(hit, true, "목표 홉에서 GHOST 조우가 발생해야 한다");
  assert.equal(
    encounterHarness.queries.length,
    preloadCount + 1,
    "실제 GHOST 조우가 발생할 때만 toGhostMatch용 스냅샷 조회 1회가 추가되어야 한다",
  );
  assert.ok(encounterHarness.queries.length <= 4);
});

test("로스터가 가득 차 있고 만료되는 트랙이 없으면 후보 사전 로드 쿼리를 실행하지 않는다", async () => {
  const now = new Date("2026-12-27T12:00:00.000Z");
  const currentRaidId = "raid-full-roster";
  const farNode = findFarNodeId(0, 350);
  const tracks: GhostRoster["tracks"] = [];
  const snapshots: GhostSnapshot[] = [];

  for (let i = 0; i < gameRules.ghost.trackedCount; i++) {
    const raidId = `raid-full-${i}`;
    const characterId = `char-full-${i}`;
    tracks.push({
      sourceRaidId: raidId,
      characterId,
      lastTime: 200,
      recordedThrough: now.toISOString(),
    });
    snapshots.push(
      makeSnapshot({
        id: `snap-full-${i}`,
        raidId,
        characterId,
        nodeId: String(farNode),
        time: 50,
        createdAt: new Date(now.getTime() - 10_000),
      }),
    );
  }

  const harness = createInMemoryGhostDb({ snapshots, currentRaidId, now });
  const tracker = createGhostTracker(
    harness.db,
    { tracks, defeatedCharacterIds: [] },
    "user-player",
    100,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  await tracker.preload(10);
  await tracker.advance(0, 50);
  await tracker.noiseSignalsAt(0, 50);

  assert.equal(harness.queries.length, 1);
  assert.equal(harness.queries[0]!.kind, "tracked-routes");
});

test("회귀 테스트: 배치 사전 로드 구현은 영입 우선순위, 만료 재영입, 엣지 교차, 소음 신호, 구간 위험도에서 기준 구현과 정확히 일치한다", async () => {
  const now = new Date("2026-12-27T12:00:00.000Z");
  const currentRaidId = "raid-equivalence";
  const path = buildWalkPath(0, 25);
  const visits = pathTravelVisits(path, 0, 100);
  const lastTravelTime = visits.at(-1)!.time;
  const farA = findFarNodeId(0, 250);
  const farB = findFarNodeId(farA, 250);

  const tiedTime = new Date(now.getTime() - 60_000);
  const newerTime = new Date(now.getTime() - 30_000);
  const olderTime = new Date(now.getTime() - 120_000);
  const expiredAge = new Date(
    now.getTime() - (gameRules.ghost.maxAgeDays + 1) * 86400000,
  );

  // 엣지 교차(from -> to, 고스트는 step.nodeId === from & previous.nodeId === to)를 유도할 스텝
  const crossHop = 12;
  const crossFrom = path[crossHop - 1]!;
  const crossTo = path[crossHop]!;
  const crossTime = visits[crossHop - 1]!.time;

  const snapshots: GhostSnapshot[] = [
    // 동률 createdAt에서 characterId 오름차순 우선순위 테스트 (char-a < char-b)
    makeSnapshot({
      id: "snap-b-0",
      raidId: "raid-b",
      characterId: "char-b",
      nodeId: String(farA),
      time: 0,
      createdAt: tiedTime,
    }),
    makeSnapshot({
      id: "snap-b-1",
      raidId: "raid-b",
      characterId: "char-b",
      nodeId: String(farB),
      time: 40,
      createdAt: tiedTime,
    }),
    makeSnapshot({
      id: "snap-a-0",
      raidId: "raid-a",
      characterId: "char-a",
      nodeId: String(farA),
      time: 0,
      createdAt: tiedTime,
    }),
    makeSnapshot({
      id: "snap-a-1",
      raidId: "raid-a",
      characterId: "char-a",
      nodeId: String(farB),
      time: 50,
      createdAt: tiedTime,
    }),
    // 같은 캐릭터의 두 레이드: createdAt 내림차순으로 raid-c-new 선택, 동률 시 id 오름차순
    makeSnapshot({
      id: "snap-c-old-0",
      raidId: "raid-c-old",
      characterId: "char-c",
      nodeId: String(farA),
      time: 0,
      createdAt: olderTime,
    }),
    makeSnapshot({
      id: "snap-c-old-1",
      raidId: "raid-c-old",
      characterId: "char-c",
      nodeId: String(farB),
      time: lastTravelTime,
      createdAt: olderTime,
    }),
    makeSnapshot({
      id: "snap-c-new-0",
      raidId: "raid-c-new",
      characterId: "char-c",
      nodeId: String(farA),
      time: 0,
      createdAt: newerTime,
    }),
    makeSnapshot({
      id: "snap-c-new-1",
      raidId: "raid-c-new",
      characterId: "char-c",
      nodeId: String(farB),
      time: 30,
      createdAt: newerTime,
    }),
    // laterStep 없는 t=0 단독 스냅샷 (초기 영입 제외)
    makeSnapshot({
      id: "snap-only-zero",
      raidId: "raid-only-zero",
      characterId: "char-only-zero",
      nodeId: String(farA),
      time: 0,
      createdAt: newerTime,
    }),
    // maxAgeDays 초과 스냅샷 (제외)
    makeSnapshot({
      id: "snap-too-old-0",
      raidId: "raid-too-old",
      characterId: "char-too-old",
      nodeId: String(farA),
      time: 0,
      createdAt: expiredAge,
    }),
    makeSnapshot({
      id: "snap-too-old-1",
      raidId: "raid-too-old",
      characterId: "char-too-old",
      nodeId: String(farB),
      time: 60,
      createdAt: expiredAge,
    }),
    // 중반 영입 후 엣지 교차 발생 고스트 (previous 스텝이 minWindowTime 이전일 수 있음)
    makeSnapshot({
      id: "snap-cross-prev",
      raidId: "raid-cross",
      characterId: "char-cross",
      nodeId: String(crossTo),
      time: Math.max(1, crossTime - 40),
      createdAt: newerTime,
    }),
    makeSnapshot({
      id: "snap-cross-hit",
      raidId: "raid-cross",
      characterId: "char-cross",
      nodeId: String(crossFrom),
      time: crossTime,
      createdAt: newerTime,
    }),
    makeSnapshot({
      id: "snap-cross-after",
      raidId: "raid-cross",
      characterId: "char-cross",
      nodeId: String(farB),
      time: crossTime + 40,
      createdAt: newerTime,
    }),
  ];

  // 1) navigateRaid 시퀀스(initialize -> 홉별 match + noiseSignalsAt) 동등성 검증
  const optRoster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const refRoster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const harness = createInMemoryGhostDb({ snapshots, currentRaidId, now });
  const optTracker = createGhostTracker(
    harness.db,
    optRoster,
    "user-player",
    lastTravelTime,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  const refTracker = createReferenceTracker(
    snapshots,
    refRoster,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );

  await optTracker.initialize(0);
  refTracker.initialize(0);
  await optTracker.preload(visits[0]!.time);
  assert.deepEqual(
    optRoster,
    refRoster,
    "초기 영입 로스터가 기준 구현과 일치해야 한다",
  );

  for (let i = 1; i < path.length; i++) {
    const visit = visits[i - 1]!;
    const optMatch = await optTracker.match(
      path[i - 1]!,
      visit.nodeId,
      visit.time,
      visit.nodeId === gameRules.startNodeId,
    );
    const refMatch = refTracker.match(
      path[i - 1]!,
      visit.nodeId,
      visit.time,
      visit.nodeId === gameRules.startNodeId,
    );
    assert.deepEqual(
      optMatch,
      refMatch,
      `홉 ${i}의 match 결과가 기준 구현과 일치해야 한다`,
    );
    assert.deepEqual(
      optRoster,
      refRoster,
      `홉 ${i}의 로스터 상태가 기준 구현과 일치해야 한다`,
    );

    const optNoise = await optTracker.noiseSignalsAt(visit.nodeId, visit.time);
    const refNoise = refTracker.noiseSignalsAt(visit.nodeId, visit.time);
    assert.deepEqual(
      optNoise,
      refNoise,
      `홉 ${i}의 noiseSignalsAt 결과가 기준 구현과 일치해야 한다`,
    );
  }

  // 2) getRaidPathRisks 구간 위험도 동등성 검증
  const raidSession = {
    id: currentRaidId,
    characterId: "char-player",
    status: "ACTIVE",
    version: 0,
    entryNodeId: 0,
    currentNodeId: 0,
    time: 0,
    currentBuildingId: null,
    pendingRetreat: null,
    encounterTravel: null,
    ghostRoster: null,
    startedAt: now,
    mapVersion: seopoMapVersion,
    endedAt: null,
  } satisfies RaidSession;
  const riskHarness = createInMemoryGhostDb({
    snapshots,
    currentRaidId,
    now,
    characterRecord: {
      id: "char-player",
      userId: "user-player",
      fatigue: 100,
      activeRaid: raidSession,
    },
  });
  const optRisks = await getRaidPathRisks(
    riskHarness.db,
    "user-player",
    "char-player",
    path,
  );

  const refRiskRoster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const refRiskTracker = createReferenceTracker(
    snapshots,
    refRiskRoster,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  refRiskTracker.initialize(0);
  const expectedRisks = [];
  for (let i = 1; i < path.length; i++) {
    const fromNode = mapData.nodes[path[i - 1]!]!;
    const toNode = mapData.nodes[path[i]!]!;
    const visit = visits[i - 1]!;
    refRiskTracker.advance(visit.nodeId, visit.time);
    const hopAreas = refRiskTracker.noiseSignalsAt(visit.nodeId, visit.time);
    expectedRisks.push(
      classifyPathSegmentRisk(
        fromNode.x,
        fromNode.y,
        toNode.x,
        toNode.y,
        hopAreas,
      ),
    );
  }

  assert.deepEqual(optRisks.segmentRisks, expectedRisks);
  assert.ok(riskHarness.queries.length <= 2);
});

test("회귀 테스트: 600개 대규모 7일 레이드 데이터셋에서 2단계 제한 조회는 LIMIT 상한만 로드하고 기준 구현과 100% 일치한다", async () => {
  const now = new Date("2026-12-27T12:00:00.000Z");
  const currentRaidId = "raid-player-scale";
  const path = buildWalkPath(0, 15);
  const visits = pathTravelVisits(path, 0, 100);
  const lastTravelTime = visits.at(-1)!.time;
  const farNodeA = findFarNodeId(0, 300);
  const farNodeB = findFarNodeId(farNodeA, 200);

  const raidCount = 600;
  const stepsPerRaid = 6;
  const snapshots: GhostSnapshot[] = [];
  for (let r = 0; r < raidCount; r++) {
    const raidId = `raid-scale-${String(r).padStart(4, "0")}`;
    const characterId = `char-scale-${String(r).padStart(4, "0")}`;
    const baseCreatedAt = new Date(now.getTime() - (r + 1) * 60_000);
    for (let s = 0; s < stepsPerRaid; s++) {
      snapshots.push(
        makeSnapshot({
          id: `snap-scale-${r}-${s}`,
          raidId,
          characterId,
          nodeId: String(s % 2 === 0 ? farNodeA : farNodeB),
          time: s * 30,
          createdAt: new Date(baseCreatedAt.getTime() + s * 100),
        }),
      );
    }
  }

  const optRoster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const refRoster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const harness = createInMemoryGhostDb({ snapshots, currentRaidId, now });
  const optTracker = createGhostTracker(
    harness.db,
    optRoster,
    "user-player",
    lastTravelTime,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  const refTracker = createReferenceTracker(
    snapshots,
    refRoster,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );

  await optTracker.initialize(0);
  refTracker.initialize(0);
  await optTracker.preload(visits[0]!.time);
  assert.deepEqual(optRoster, refRoster);

  for (let i = 1; i < path.length; i++) {
    const visit = visits[i - 1]!;
    const optMatch = await optTracker.match(
      path[i - 1]!,
      visit.nodeId,
      visit.time,
      visit.nodeId === gameRules.startNodeId,
    );
    const refMatch = refTracker.match(
      path[i - 1]!,
      visit.nodeId,
      visit.time,
      visit.nodeId === gameRules.startNodeId,
    );
    assert.deepEqual(optMatch, refMatch);
    assert.deepEqual(optRoster, refRoster);

    const optNoise = await optTracker.noiseSignalsAt(visit.nodeId, visit.time);
    const refNoise = refTracker.noiseSignalsAt(visit.nodeId, visit.time);
    assert.deepEqual(optNoise, refNoise);
  }

  const stage1Queries = harness.queries.filter(
    (q) => q.kind === "candidate-ids",
  );
  const stage2Queries = harness.queries.filter(
    (q) => q.kind === "candidate-steps",
  );
  assert.ok(
    stage1Queries.length >= 1,
    "1단계 후보 제한 조회가 실행되어야 한다",
  );
  assert.equal(stage2Queries.length, stage1Queries.length);

  const maxBatchLimit = gameRules.ghost.trackedCount * 8;
  for (const q of stage1Queries) {
    assert.ok(
      q.limit !== undefined && q.limit <= maxBatchLimit,
      `1단계 후보 조회는 명시적 LIMIT(<=${maxBatchLimit})을 사용해야 함 (실제: ${q.limit})`,
    );
    assert.ok(
      q.orderBySql?.includes('"GhostSnapshot"."createdAt" desc'),
      `1단계 후보 조회는 createdAt DESC 최신순 정렬을 포함해야 함 (실제: ${q.orderBySql})`,
    );
    assert.ok((q.rowsReturned ?? 0) <= maxBatchLimit);
  }

  const totalStage2Rows = stage2Queries.reduce(
    (sum, q) => sum + (q.rowsReturned ?? 0),
    0,
  );
  const totalStage2Raids = stage2Queries.reduce(
    (sum, q) => sum + (q.raidIdsCount ?? 0),
    0,
  );
  assert.ok(
    totalStage2Raids < raidCount / 5,
    `2단계 경로 로드 대상 raidId 수는 전체(${raidCount}) 대비 소수로 제한되어야 함 (실제: ${totalStage2Raids})`,
  );
  assert.ok(
    totalStage2Rows < snapshots.length / 5,
    `2단계 반환 행 수는 전체 스냅샷(${snapshots.length}) 대비 상수 상한 내여야 함 (실제: ${totalStage2Rows})`,
  );

  // getRaidPathRisks도 동일한 600개 데이터셋에서 기준 구현과 완전히 일치하고 제한 조회만 수행한다.
  const raidSession = {
    id: currentRaidId,
    characterId: "char-player",
    status: "ACTIVE",
    version: 0,
    entryNodeId: 0,
    currentNodeId: 0,
    time: 0,
    currentBuildingId: null,
    pendingRetreat: null,
    encounterTravel: null,
    ghostRoster: null,
    startedAt: now,
    mapVersion: seopoMapVersion,
    endedAt: null,
  } satisfies RaidSession;
  const riskHarness = createInMemoryGhostDb({
    snapshots,
    currentRaidId,
    now,
    characterRecord: {
      id: "char-player",
      userId: "user-player",
      fatigue: 100,
      activeRaid: raidSession,
    },
  });
  const optRisks = await getRaidPathRisks(
    riskHarness.db,
    "user-player",
    "char-player",
    path,
  );
  const refRiskRoster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const refRiskTracker = createReferenceTracker(
    snapshots,
    refRiskRoster,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  refRiskTracker.initialize(0);
  const expectedRisks = [];
  for (let i = 1; i < path.length; i++) {
    const fromNode = mapData.nodes[path[i - 1]!]!;
    const toNode = mapData.nodes[path[i]!]!;
    const visit = visits[i - 1]!;
    refRiskTracker.advance(visit.nodeId, visit.time);
    const hopAreas = refRiskTracker.noiseSignalsAt(visit.nodeId, visit.time);
    expectedRisks.push(
      classifyPathSegmentRisk(
        fromNode.x,
        fromNode.y,
        toNode.x,
        toNode.y,
        hopAreas,
      ),
    );
  }
  assert.deepEqual(optRisks.segmentRisks, expectedRisks);
  assert.equal(riskHarness.transactionCalls, 0);
  assert.equal(riskHarness.executeCalls, 0);
});

test("회귀 테스트: 상위 후보가 nearbySet·lastTime 필터로 대거 탈락하면 키셋 커서로 다음 배치를 이어 조회해 기준 구현과 일치한다", async () => {
  const now = new Date("2026-12-27T12:00:00.000Z");
  const currentRaidId = "raid-player-keyset";
  const farNode = findFarNodeId(0, 300);
  const snapshots: GhostSnapshot[] = [];

  // 최신 40개: 플레이어 시작 위치(node 0) 바로 위라 nearbySet 필터에서 전원 탈락
  for (let i = 0; i < 40; i++) {
    const createdAt = new Date(now.getTime() - (i + 1) * 10_000);
    snapshots.push(
      makeSnapshot({
        id: `snap-near-${i}-0`,
        raidId: `raid-near-${i}`,
        characterId: `char-near-${i}`,
        nodeId: "0",
        time: 0,
        createdAt,
      }),
      makeSnapshot({
        id: `snap-near-${i}-1`,
        raidId: `raid-near-${i}`,
        characterId: `char-near-${i}`,
        nodeId: String(farNode),
        time: 40,
        createdAt,
      }),
    );
  }

  // 그다음 30개: t=0 단독 스냅샷이라 lastTime <= 0 조건에서 전원 탈락
  for (let i = 0; i < 30; i++) {
    const createdAt = new Date(now.getTime() - (50 + i) * 10_000);
    snapshots.push(
      makeSnapshot({
        id: `snap-short-${i}-0`,
        raidId: `raid-short-${i}`,
        characterId: `char-short-${i}`,
        nodeId: String(farNode),
        time: 0,
        createdAt,
      }),
    );
  }

  // 그다음 10개: 원거리 유효 후보 (2페이지 이후에 위치)
  for (let i = 0; i < 10; i++) {
    const createdAt = new Date(now.getTime() - (100 + i) * 10_000);
    snapshots.push(
      makeSnapshot({
        id: `snap-valid-${i}-0`,
        raidId: `raid-valid-${i}`,
        characterId: `char-valid-${i}`,
        nodeId: String(farNode),
        time: 0,
        createdAt,
      }),
      makeSnapshot({
        id: `snap-valid-${i}-1`,
        raidId: `raid-valid-${i}`,
        characterId: `char-valid-${i}`,
        nodeId: String(farNode),
        time: 60,
        createdAt,
      }),
    );
  }

  const optRoster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const refRoster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const harness = createInMemoryGhostDb({ snapshots, currentRaidId, now });
  const optTracker = createGhostTracker(
    harness.db,
    optRoster,
    "user-player",
    0,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  const refTracker = createReferenceTracker(
    snapshots,
    refRoster,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );

  await optTracker.initialize(0);
  refTracker.initialize(0);

  assert.equal(optRoster.tracks.length, gameRules.ghost.trackedCount);
  assert.deepEqual(
    optRoster,
    refRoster,
    "키셋 페이지네이션 보충 결과가 기준 구현과 정확히 일치해야 한다",
  );
  const stage1Queries = harness.queries.filter(
    (q) => q.kind === "candidate-ids",
  );
  assert.ok(
    stage1Queries.length >= 2,
    `첫 배치 탈락 후 키셋 커서 기반 추가 페이지 조회가 실행되어야 함 (실제: ${stage1Queries.length}회)`,
  );
});

function referenceLinearFindClosestStep<
  T extends { nodeId: string; time: number },
>(steps: readonly T[], targetTime: number, matchWindowMinutes: number) {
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

test("findClosestStep 이진 탐색은 빈 배열, targetTime===0, step.time<=0 필터링, 경계값, 타이브레이킹, 중복 time, previous 참조에서 선형 구현과 100% 일치한다", () => {
  const window = gameRules.ghost.matchWindowMinutes; // 30
  interface Step {
    id: string;
    nodeId: string;
    time: number;
  }

  const cases: { name: string; steps: Step[]; targets: number[] }[] = [
    {
      name: "빈 배열",
      steps: [],
      targets: [-10, 0, 10, 100],
    },
    {
      name: "targetTime === 0 및 음수/0/양수 스텝",
      steps: [
        { id: "s0", nodeId: "1", time: -31 },
        { id: "s1", nodeId: "2", time: -30 },
        { id: "s2", nodeId: "3", time: -5 },
        { id: "s3", nodeId: "4", time: 0 },
        { id: "s4", nodeId: "5", time: 0 },
        { id: "s5", nodeId: "6", time: 5 },
        { id: "s6", nodeId: "7", time: 30 },
        { id: "s7", nodeId: "8", time: 31 },
      ],
      targets: [-35, -30, -5, -1, 0, 1, 5, 30, 35],
    },
    {
      name: "targetTime > 0일 때 step.time <= 0 필터링 및 previous 보존",
      steps: [
        { id: "z0", nodeId: "10", time: -10 },
        { id: "z1", nodeId: "11", time: 0 },
        { id: "z2", nodeId: "12", time: 0 },
        { id: "p0", nodeId: "13", time: 15 },
      ],
      targets: [0, 1, 10, 15, 45, 46],
    },
    {
      name: "동일 거리 타이브레이킹(과거·현재 우선) 및 양측 중복 time",
      steps: [
        { id: "a0", nodeId: "1", time: 10 },
        { id: "a1", nodeId: "2", time: 10 },
        { id: "b0", nodeId: "3", time: 20 },
        { id: "b1", nodeId: "4", time: 20 },
        { id: "b2", nodeId: "5", time: 20 },
        { id: "c0", nodeId: "6", time: 30 },
        { id: "c1", nodeId: "7", time: 30 },
      ],
      targets: [-21, -20, 5, 10, 15, 16, 20, 25, 26, 30, 60, 61],
    },
    {
      name: "matchWindowMinutes 경계값 정확 비교",
      steps: [
        { id: "w0", nodeId: "1", time: 100 },
        { id: "w1", nodeId: "2", time: 160 },
      ],
      targets: [69, 70, 130, 131, 190, 191],
    },
  ];

  for (const tc of cases) {
    for (const targetTime of tc.targets) {
      const actual = findClosestStep(tc.steps, targetTime, window);
      const expected = referenceLinearFindClosestStep(
        tc.steps,
        targetTime,
        window,
      );
      assert.deepEqual(
        actual,
        expected,
        `[${tc.name}] targetTime=${targetTime} mismatch`,
      );
    }
  }

  // 결정론적 의사난수 퍼즈 비교 (정렬된 중복 포함 배열 200종)
  let seed = 0x5eed1234;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let trial = 0; trial < 200; trial++) {
    const len = Math.floor(nextRand() * 40);
    const steps: Step[] = [];
    let currentTime = -20;
    for (let i = 0; i < len; i++) {
      // 30% 확률로 동일 time 중복 생성
      if (nextRand() >= 0.3) {
        currentTime += Math.floor(nextRand() * 25);
      }
      steps.push({
        id: `r-${trial}-${i}`,
        nodeId: String(i),
        time: currentTime,
      });
    }
    for (let q = 0; q < 15; q++) {
      const targetTime = Math.floor(nextRand() * (currentTime + 80)) - 30;
      const actual = findClosestStep(steps, targetTime, window);
      const expected = referenceLinearFindClosestStep(
        steps,
        targetTime,
        window,
      );
      assert.deepEqual(
        actual,
        expected,
        `fuzz trial=${trial}, targetTime=${targetTime} mismatch`,
      );
    }
  }
});

test("findClosestStep은 대용량 스텝 배열(100,000개)에서 O(log S) 횟수의 원소 접근만 수행한다", () => {
  const size = 100_000;
  const rawSteps = Array.from({ length: size }, (_, i) => ({
    id: `step-${i}`,
    nodeId: String(i % 100),
    time: i * 2 + 1,
  }));

  let indexReads = 0;
  const trackedSteps = new Proxy(rawSteps, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && /^\d+$/.test(prop)) {
        indexReads++;
      }
      return Reflect.get(target, prop, receiver);
    },
  });

  // 정확한 일치, 좌/우 후보, 범위 밖 등 다양한 타깃 조회
  const targets = [1, 50_000, 123_456, 199_999, 500_000];
  for (const target of targets) {
    indexReads = 0;
    const actual = findClosestStep(trackedSteps, target, 30);
    const expected = referenceLinearFindClosestStep(rawSteps, target, 30);
    assert.deepEqual(actual, expected);
    // log2(100_000) ≈ 17, 최대 2회 이진 탐색 + 결과/previous 접근 => 60회 미만
    assert.ok(
      indexReads < 60,
      `O(log S) 탐색이어야 하지만 ${indexReads}회 원소 접근이 발생함 (target=${target})`,
    );
  }
});

test("patrolsForRaid의 stepsNear는 모든 순찰대와 시각에서 time 오름차순을 유지한다", () => {
  const patrols = patrolsForRaid("raid-order-check", 0);
  for (const patrol of patrols) {
    for (const time of [0, 15, 60, 240, 1500]) {
      const steps = patrol.stepsNear(time);
      for (let i = 1; i < steps.length; i++) {
        assert.ok(
          steps[i]!.time >= steps[i - 1]!.time,
          `patrol=${patrol.id}, time=${time}에서 스텝이 오름차순이 아님`,
        );
      }
    }
  }
});

test("회귀 테스트: 다중 고스트·장거리 스텝 200홉 getRaidPathRisks는 기준 구현과 일치하고 워밍업 후 Dijkstra를 0회 재실행한다", async () => {
  clearNodesCloserThanCache();
  const now = new Date("2026-12-27T12:00:00.000Z");
  const currentRaidId = "raid-player-memo-200";
  const path = buildWalkPath(0, 199);
  const visits = pathTravelVisits(path, 10, 100);
  const farNodeA = findFarNodeId(0, 350);
  const farNodeB = findFarNodeId(farNodeA, 250);

  // 다중 고스트(5명 -> 빈자리 1개로 매 홉 fill/nearbyNodesFor 호출 유발) + 각 400스텝
  const snapshots: GhostSnapshot[] = [];
  const tracks: GhostRoster["tracks"] = [];
  for (let g = 0; g < 5; g++) {
    const raidId = `raid-long-${g}`;
    const characterId = `char-long-${g}`;
    for (let s = 0; s < 400; s++) {
      snapshots.push(
        makeSnapshot({
          id: `snap-long-${g}-${s}`,
          raidId,
          characterId,
          nodeId: String(s % 2 === 0 ? farNodeA : farNodeB),
          time: s * 10 + 1,
          createdAt: new Date(now.getTime() - (g + 1) * 60_000),
        }),
      );
    }
    tracks.push({
      sourceRaidId: raidId,
      characterId,
      lastTime: 400 * 10 + 100,
      recordedThrough: now.toISOString(),
    });
  }

  const makeRaidSession = (): RaidSession => ({
    id: currentRaidId,
    characterId: "char-player",
    status: "ACTIVE",
    version: 1,
    entryNodeId: 0,
    currentNodeId: 0,
    time: 10,
    currentBuildingId: null,
    pendingRetreat: null,
    encounterTravel: null,
    ghostRoster: {
      tracks: structuredClone(tracks),
      defeatedCharacterIds: [],
    },
    startedAt: now,
    mapVersion: seopoMapVersion,
    endedAt: null,
  });

  // 1회차 워밍업 호출
  const warmupHarness = createInMemoryGhostDb({
    snapshots,
    currentRaidId,
    now,
    characterRecord: {
      id: "char-player",
      userId: "user-player",
      fatigue: 100,
      activeRaid: makeRaidSession(),
    },
  });
  const firstResult = await getRaidPathRisks(
    warmupHarness.db,
    "user-player",
    "char-player",
    path,
  );
  const statsAfterWarmup = getNodesCloserThanCacheStats();
  assert.ok(
    statsAfterWarmup.computations > 0,
    "워밍업 호출에서 최소 1회 이상 Dijkstra 계산이 수행되어야 한다",
  );

  // 2회차 동일 경로 호출: 요청 간 모듈 캐시 재사용으로 추가 Dijkstra 0회
  const secondHarness = createInMemoryGhostDb({
    snapshots,
    currentRaidId,
    now,
    characterRecord: {
      id: "char-player",
      userId: "user-player",
      fatigue: 100,
      activeRaid: makeRaidSession(),
    },
  });
  const secondResult = await getRaidPathRisks(
    secondHarness.db,
    "user-player",
    "char-player",
    path,
  );
  const statsAfterSecond = getNodesCloserThanCacheStats();
  assert.equal(
    statsAfterSecond.computations,
    statsAfterWarmup.computations,
    "워밍업 이후 200홉 getRaidPathRisks 재호출 시 추가 Dijkstra 실행 횟수는 0회여야 한다",
  );
  assert.deepEqual(secondResult, firstResult);

  // 기준 구현(createReferenceTracker)과 100% 동일한 구간 위험도 산출 검증
  const refRoster: GhostRoster = {
    tracks: structuredClone(tracks),
    defeatedCharacterIds: [],
  };
  const refTracker = createReferenceTracker(
    snapshots,
    refRoster,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  const expectedRisks = [];
  for (let i = 1; i < path.length; i++) {
    const fromNode = mapData.nodes[path[i - 1]!]!;
    const toNode = mapData.nodes[path[i]!]!;
    const visit = visits[i - 1]!;
    refTracker.advance(visit.nodeId, visit.time);
    const hopAreas = refTracker.noiseSignalsAt(visit.nodeId, visit.time);
    expectedRisks.push(
      classifyPathSegmentRisk(
        fromNode.x,
        fromNode.y,
        toNode.x,
        toNode.y,
        hopAreas,
      ),
    );
  }
  assert.deepEqual(firstResult.segmentRisks, expectedRisks);
});

test("lowerBoundByTime은 빈 배열, 중복 time, 경계값, 대용량 배열(100,000개) O(log S) 탐색에서 정확히 동작한다", () => {
  assert.equal(lowerBoundByTime([], 0), 0);
  assert.equal(lowerBoundByTime([], 100), 0);

  const steps = [
    { nodeId: "1", time: -10 },
    { nodeId: "2", time: 0 },
    { nodeId: "3", time: 0 },
    { nodeId: "4", time: 15 },
    { nodeId: "5", time: 15 },
    { nodeId: "6", time: 15 },
    { nodeId: "7", time: 40 },
  ];
  assert.equal(lowerBoundByTime(steps, -20), 0);
  assert.equal(lowerBoundByTime(steps, -10), 0);
  assert.equal(lowerBoundByTime(steps, -1), 1);
  assert.equal(lowerBoundByTime(steps, 0), 1);
  assert.equal(lowerBoundByTime(steps, 1), 3);
  assert.equal(lowerBoundByTime(steps, 15), 3);
  assert.equal(lowerBoundByTime(steps, 16), 6);
  assert.equal(lowerBoundByTime(steps, 40), 6);
  assert.equal(lowerBoundByTime(steps, 41), 7);

  const large = Array.from({ length: 100_000 }, (_, i) => ({
    nodeId: String(i % 10),
    time: i * 3,
  }));
  let reads = 0;
  const tracked = new Proxy(large, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && /^\d+$/.test(prop)) {
        reads++;
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  const idx = lowerBoundByTime(tracked, 180_001);
  assert.equal(idx, 60_001);
  assert.ok(
    reads < 25,
    `lowerBoundByTime은 O(log S)여야 하지만 ${reads}회 접근함`,
  );
});

test("동등성 테스트: 단조 증가 홉, 비단조 시간 호출, initial 호출, 동일 createdAt 동률, 다중 페이지 키셋 커서 경계, 혼합 캐릭터 레이드에서 기준 구현과 100% 일치한다", async () => {
  const now = new Date("2026-12-27T12:00:00.000Z");
  const currentRaidId = "raid-eq-current";
  const farNode = findFarNodeId(0, 350);
  const farNodeStr = String(farNode);
  const tiedCreatedAt = new Date(now.getTime() - 120_000);

  const snapshots: GhostSnapshot[] = [];

  // 1) 동일 createdAt 동률 캐릭터들 (characterId ASC 및 동일 캐릭터 id ASC 검증)
  for (const charSuffix of ["c", "a", "b"]) {
    const raidId = `raid-tie-${charSuffix}`;
    const characterId = `char-tie-${charSuffix}`;
    // 동일 캐릭터 내 동일 createdAt에서 id가 더 작은 스냅샷을 우선 선택해야 함
    snapshots.push(
      makeSnapshot({
        id: `snap-tie-${charSuffix}-z`,
        raidId,
        characterId,
        nodeId: farNodeStr,
        time: 0,
        createdAt: tiedCreatedAt,
      }),
      makeSnapshot({
        id: `snap-tie-${charSuffix}-a`,
        raidId,
        characterId,
        nodeId: farNodeStr,
        time: 0,
        createdAt: tiedCreatedAt,
      }),
      makeSnapshot({
        id: `snap-tie-${charSuffix}-later`,
        raidId,
        characterId,
        nodeId: farNodeStr,
        time: 90,
        createdAt: tiedCreatedAt,
      }),
    );
  }

  // 2) 다중 페이지 키셋 커서 경계: 1페이지(48건) 이상을 플레이어 근접 노드로 채워
  //    hasProvenTopVacancies가 false를 반환하고 2페이지로 넘어가도록 유도한다.
  for (let i = 0; i < 60; i++) {
    const raidId = `raid-near-page-${String(i).padStart(3, "0")}`;
    const characterId = `char-near-page-${String(i).padStart(3, "0")}`;
    // 앞쪽 48개는 tiedCreatedAt보다 최신이지만 nodeId="0"이라 nearbySet에서 탈락
    const createdAt = new Date(now.getTime() - (i + 1) * 1000);
    snapshots.push(
      makeSnapshot({
        id: `snap-near-${i}-0`,
        raidId,
        characterId,
        nodeId: "0",
        time: 0,
        createdAt,
      }),
      makeSnapshot({
        id: `snap-near-${i}-1`,
        raidId,
        characterId,
        nodeId: "0",
        time: 120,
        createdAt,
      }),
      makeSnapshot({
        id: `snap-near-${i}-2`,
        raidId,
        characterId,
        nodeId: "0",
        time: 260,
        createdAt,
      }),
    );
  }

  // 3) 2페이지 이후에 존재하는 원거리 후보들 (비단조 시간대 포함: 60, 120, 200, 260)
  for (let i = 0; i < 12; i++) {
    const raidId = `raid-far-page2-${String(i).padStart(2, "0")}`;
    const characterId = `char-far-page2-${String(i).padStart(2, "0")}`;
    // 일부는 동일 createdAt 동률 부여
    const createdAt = new Date(
      now.getTime() - 200_000 - Math.floor(i / 2) * 5_000,
    );
    const times = [40, 80, 120, 160, 200, 260];
    for (const t of times) {
      snapshots.push(
        makeSnapshot({
          id: `snap-far2-${i}-${t}`,
          raidId,
          characterId,
          nodeId: farNodeStr,
          time: t,
          createdAt,
        }),
      );
    }
  }

  // 4) 혼합 캐릭터 레이드 픽스처 (singleCharacterId === null):
  //    char-mixed-excluded는 제외되어도 같은 레이드의 char-mixed-valid는 영입 가능해야 함
  const mixedCreatedAt = new Date(now.getTime() - 90_000);
  snapshots.push(
    makeSnapshot({
      id: "snap-mixed-1",
      raidId: "raid-mixed-chars",
      characterId: "char-mixed-excluded",
      nodeId: farNodeStr,
      time: 80,
      createdAt: mixedCreatedAt,
    }),
    makeSnapshot({
      id: "snap-mixed-2",
      raidId: "raid-mixed-chars",
      characterId: "char-mixed-valid",
      nodeId: farNodeStr,
      time: 120,
      createdAt: mixedCreatedAt,
    }),
    makeSnapshot({
      id: "snap-mixed-3",
      raidId: "raid-mixed-chars",
      characterId: "char-mixed-valid",
      nodeId: farNodeStr,
      time: 260,
      createdAt: mixedCreatedAt,
    }),
  );

  const optRoster: GhostRoster = {
    tracks: [],
    defeatedCharacterIds: ["char-mixed-excluded"],
  };
  const refRoster: GhostRoster = {
    tracks: [],
    defeatedCharacterIds: ["char-mixed-excluded"],
  };

  const harness = createInMemoryGhostDb({
    snapshots,
    currentRaidId,
    now,
  });
  const optTracker = createGhostTracker(
    harness.db,
    optRoster,
    "user-player",
    260,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );
  const refTracker = createReferenceTracker(
    snapshots,
    refRoster,
    { id: currentRaidId, entryNodeId: 0 },
    now,
  );

  // Step 1: initial === true (time = 0)
  await optTracker.initialize(0);
  refTracker.initialize(0);
  assert.deepEqual(optRoster, refRoster, "initialize 결과 불일치");

  // Step 2: 단조 증가 홉 (time = 100 -> 기존 tie 트랙 만료 후 재영입, 혼합 캐릭터 포함)
  await optTracker.advance(0, 100);
  refTracker.advance(0, 100);
  assert.deepEqual(optRoster, refRoster, "time=100 단조 홉 불일치");

  // Step 3: defeat 호출 후 제외 집합 동기화 검증
  const defeatedTarget = optRoster.tracks[0]!.characterId;
  optTracker.defeat(defeatedTarget);
  refRoster.defeatedCharacterIds.push(defeatedTarget);
  refRoster.tracks = refRoster.tracks.filter(
    (track) => track.characterId !== defeatedTarget,
  );

  // Step 4: 더 높은 시각(200)으로 전진해 커서를 밀어냄
  await optTracker.advance(0, 200);
  refTracker.advance(0, 200);
  assert.deepEqual(optRoster, refRoster, "time=200 전진 불일치");

  // Step 5: 트랙 1개 제거 후 비단조 시간 호출 (time=200 -> initial(0) -> time=80 -> time=120)
  const removedChar =
    optRoster.tracks[optRoster.tracks.length - 1]!.characterId;
  optTracker.defeat(removedChar);
  refRoster.defeatedCharacterIds.push(removedChar);
  refRoster.tracks = refRoster.tracks.filter(
    (track) => track.characterId !== removedChar,
  );

  await optTracker.initialize(0);
  refTracker.initialize(0);
  assert.deepEqual(optRoster, refRoster, "중간 initial(0) 재호출 불일치");

  await optTracker.advance(0, 80);
  refTracker.advance(0, 80);
  assert.deepEqual(optRoster, refRoster, "비단조 감소(time=80) 불일치");

  await optTracker.advance(0, 120);
  refTracker.advance(0, 120);
  assert.deepEqual(
    optRoster,
    refRoster,
    "비단조 이후 단조 재전진(time=120) 불일치",
  );
});

test("성능 회귀 테스트: 25홉·60스텝·480개 후보 레이드에서 이진 탐색·단조 슬라이딩 커서·레이드 단위 제외 필터가 스텝 비교 횟수를 80% 이상 절감한다", () => {
  const now = new Date("2026-12-27T12:00:00.000Z");
  const raidCount = 480;
  const stepsPerRaid = 60;
  const hopTimes = Array.from({ length: 25 }, (_, i) => 1000 + i * 15);
  const matchWindowMinutes = gameRules.ghost.matchWindowMinutes;
  const excluded = new Set(
    Array.from({ length: 10 }, (_, i) => `char-bench-${i}`),
  );
  const nearbySet = new Set(["0"]);

  let optimizedStepReads = 0;
  let excludedRaidStepReads = 0;
  const optimizedRaids: CandidateRaid[] = [];
  const legacyRaids: CandidateRaid[] = [];

  for (let r = 0; r < raidCount; r++) {
    const raidId = `raid-bench-${r}`;
    const characterId = `char-bench-${r}`;
    const createdAt = new Date(now.getTime() - r * 1000);
    const rawSteps: CandidateSnapshot[] = Array.from(
      { length: stepsPerRaid },
      (_, s) => ({
        id: `snap-bench-${r}-${s}`,
        raidId,
        characterId,
        nodeId: "0",
        time: (s + 1) * 30,
        createdAt,
      }),
    );

    const isExcluded = excluded.has(characterId);
    const proxiedSteps = new Proxy(rawSteps, {
      get(target, prop, receiver) {
        if (typeof prop === "string" && /^\d+$/.test(prop)) {
          optimizedStepReads++;
          if (isExcluded) excludedRaidStepReads++;
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    optimizedRaids.push({
      raidId,
      steps: proxiedSteps,
      minTime: rawSteps[0]!.time,
      lastTime: rawSteps[rawSteps.length - 1]!.time,
      singleCharacterId: characterId,
      windowStartIndex: 0,
      cursorMinWindowTime: -Infinity,
    });
    legacyRaids.push({
      raidId,
      steps: rawSteps,
      minTime: rawSteps[0]!.time,
      lastTime: rawSteps[rawSteps.length - 1]!.time,
      singleCharacterId: characterId,
      windowStartIndex: 0,
      cursorMinWindowTime: -Infinity,
    });
  }

  let legacyStepComparisons = 0;
  for (const time of hopTimes) {
    const minWindowTime = Math.max(1, time - matchWindowMinutes);
    const maxWindowTime = time + matchWindowMinutes;
    for (const raid of legacyRaids) {
      if (
        raid.lastTime < time ||
        raid.minTime > maxWindowTime ||
        raid.lastTime < minWindowTime
      ) {
        continue;
      }
      for (const step of raid.steps) {
        legacyStepComparisons++;
        if (step.time > maxWindowTime) break;
        if (step.time < minWindowTime) continue;
        if (excluded.has(step.characterId)) continue;
        if (nearbySet.has(step.nodeId)) continue;
      }
    }
  }

  for (const time of hopTimes) {
    const bestByCharacter = new Map<string, BestCandidate>();
    collectBestCandidatesForWindow(optimizedRaids, bestByCharacter, {
      time,
      minWindowTime: Math.max(1, time - matchWindowMinutes),
      maxWindowTime: time + matchWindowMinutes,
      initial: false,
      excluded,
      nearbySet,
    });
  }

  assert.equal(
    excludedRaidStepReads,
    0,
    "singleCharacterId가 excluded에 포함된 레이드는 스텝 루프에 진입하지 않아야 한다",
  );
  const reductionRatio = 1 - optimizedStepReads / legacyStepComparisons;
  assert.ok(
    reductionRatio >= 0.85,
    `스텝 비교 절감률이 85% 이상이어야 하지만 ${(reductionRatio * 100).toFixed(2)}%임 (legacy=${legacyStepComparisons}, optimized=${optimizedStepReads})`,
  );
});

test("tracker.initialize(entryNodeId, initialTime)는 투입 지연 시각대의 고스트를 적재하고 첫 이동에서 만료·재충전하지 않는다", async () => {
  const now = new Date("2026-04-01T12:00:00.000Z");
  const entryNodeId = 0;
  const initialTime = 210;
  const firstMoveTime = 215;

  // entryNodeId에서 충분히 먼 노드(최소 진입 거리 이상)를 찾는다.
  const entryPos = mapData.nodes[entryNodeId]!;
  const farNode = mapData.nodes.findIndex(
    (node) =>
      Math.hypot(node.x - entryPos.x, node.y - entryPos.y) >=
      gameRules.ghost.minimumEntryDistance + 40,
  );
  assert.ok(farNode >= 0);

  const snapshots = [
    // 0분대에만 활동하고 이미 종료된 고스트 (t=210 초기화에서 제외되어야 함)
    makeSnapshot({
      id: "snap-early-0",
      raidId: "raid-early-only",
      characterId: "char-early-only",
      nodeId: String(farNode),
      time: 0,
      createdAt: new Date(now.getTime() - 10_000),
    }),
    makeSnapshot({
      id: "snap-early-30",
      raidId: "raid-early-only",
      characterId: "char-early-only",
      nodeId: String(farNode),
      time: 30,
      createdAt: new Date(now.getTime() - 9_000),
    }),
    // t=210 시간대에 활동 중이고 첫 이동(t=215) 이후까지 생존하는 고스트
    makeSnapshot({
      id: "snap-late-208",
      raidId: "raid-late-active",
      characterId: "char-late-active",
      nodeId: String(farNode),
      time: 208,
      createdAt: new Date(now.getTime() - 5_000),
    }),
    makeSnapshot({
      id: "snap-late-230",
      raidId: "raid-late-active",
      characterId: "char-late-active",
      nodeId: String(farNode),
      time: 230,
      createdAt: new Date(now.getTime() - 4_000),
    }),
  ];

  const roster: GhostRoster = { tracks: [], defeatedCharacterIds: [] };
  const harness = createInMemoryGhostDb({
    snapshots,
    currentRaidId: "raid-current-delayed",
    now,
  });
  const tracker = createGhostTracker(
    harness.db,
    roster,
    "user-player",
    firstMoveTime,
    { id: "raid-current-delayed", entryNodeId },
    now,
  );

  await tracker.initialize(entryNodeId, initialTime);

  assert.equal(roster.tracks.length, 1);
  assert.equal(roster.tracks[0]?.sourceRaidId, "raid-late-active");
  assert.equal(roster.tracks[0]?.characterId, "char-late-active");
  assert.ok(roster.tracks[0]!.lastTime >= initialTime);

  const trackSnapshotBeforeMove = structuredClone(roster.tracks);
  await tracker.advance(entryNodeId, firstMoveTime);

  assert.deepEqual(
    roster.tracks,
    trackSnapshotBeforeMove,
    "첫 이동 시 초기 적재된 고스트 트랙이 즉시 만료·재충전되지 않아야 한다",
  );
});
