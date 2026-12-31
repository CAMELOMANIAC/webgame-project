import assert from "node:assert/strict";
import { test } from "node:test";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  ALL_CATALOG_ITEMS,
  CRAFTING_RECIPES,
  CRAFTING_MATERIALS,
  FATIGUE_RULES,
  getBuildingDistrict,
  getCatalogItemById,
  isBuildingLockedDown,
  type MapBuilding,
  matchesRecipeBase,
  type RaidBattleResult,
  type RaidNavigationResult,
  type RaidSettlementSummary,
  resolveBuildingIntroEvent,
  resolveBuildingMaxCraftTier,
} from "@webgame/types";
import mapData from "../../../../packages/types/src/assets/map_graph.json";
import {
  characters,
  characterWeapons,
  closeDb,
  createDatabase,
  ghostSnapshots,
  questDeliveries,
  questProgresses,
  raidCommands,
  raidInventoryItems,
  raidSessions,
  type TransactionClient,
  weaponMasters,
} from "../db";
import type {
  ResolvedPendingRetreat,
  UnsettledPendingRetreat,
} from "../logic/retreat";
import { nodesCloserThan } from "../logic/roadDistances";
import { gameRules } from "../logic/rules";
import { InventoryError } from "./inventory";
import {
  consumeAnyBackpackItemsInTransaction,
  consumeBackpackItemsInTransaction,
  decideRaidBattle,
  executeRaidBuildingAction,
  executeRaidLootAction,
  expireRaidBattles,
  extractionNodeIds,
  extractRaid,
  fightRaidMonster,
  getLastRaidSummary,
  getPendingRaidBattle,
  getRaidNavigationResult,
  getRaidNoiseSignals,
  getRaidPathRisks,
  navigateRaid,
  startRaid,
  useRaidConsumable,
} from "./raid";

function createTestDb() {
  return createDatabase("postgresql://test:test@127.0.0.1:1/webgame_test");
}

function createBaseRaid(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    characterId: "char-1",
    status: "ACTIVE" as const,
    version: 3,
    entryNodeId: 0,
    currentNodeId: extractionNodeIds[0] ?? 0,
    time: 25,
    currentBuildingId: null,
    pendingRetreat: null,
    encounterTravel: {
      visitedEdges: [],
      remainingDistance: 0,
      lootedBuildingIds: [],
      districtLootCounts: {},
      usedCraftBuildingIds: [],
      buildingEvents: {},
      completedEventIds: [],
      pendingLoot: [],
      searchableBuildingIds: [],
      discoveredBuildingIds: [],
      scannedNodeIds: [0],
      combatRecords: [],
      missionRecovered: false,
    },
    ghostRoster: {
      tracks: [],
      defeatedCharacterIds: [],
      defeatedPatrolIds: [],
    },
    startedAt: new Date("2026-01-01T00:00:00.000Z"),
    mapVersion: "seopo-prototype-1",
    endedAt: null,
    ...overrides,
  };
}

function createBaseCharacter(
  activeRaid: ReturnType<typeof createBaseRaid> | null,
) {
  return {
    id: "char-1",
    userId: "user-1",
    variantId: "legacy-origin",
    name: "테스터",
    hp: 60,
    maxHp: 100,
    stamina: 80,
    maxStamina: 100,
    staminaRegen: 10,
    fatigue: 50,
    maxFatigue: 100,
    weight: 5,
    maxWeight: 50,
    isRaiding: Boolean(activeRaid),
    activeRaidId: activeRaid?.id ?? null,
    currentNodeId: activeRaid?.currentNodeId ?? 0,
    time: activeRaid?.time ?? 0,
    activeFoodBuff: null,
    returnedAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    activeRaid,
  };
}

test("getLastRaidSummary는 settlementSummary가 있는 최신 종료 세션에서 불필요한 JSONB 컬럼 없이 1회만 조회한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const storedSummary: RaidSettlementSummary = {
    raidId: "raid-ended-modern",
    status: "EXTRACTED",
    elapsedMinutes: 42,
    recoveredItems: [],
    lostItems: [],
    totalRecoveredValue: 300,
    totalLostValue: 0,
    combatRecords: [],
    encountersCount: 0,
    defeatedCount: 0,
    missionRecovered: true,
  };

  let raidFindFirstCalls = 0;
  const selectFieldSets: string[][] = [];

  Reflect.set(database.query.characters, "findFirst", async () => ({
    id: "char-1",
    userId: "user-1",
  }));
  Reflect.set(database.query.raidSessions, "findFirst", async () => {
    raidFindFirstCalls += 1;
    throw new Error("getLastRaidSummary must not call raidSessions.findFirst");
  });
  Reflect.set(database, "select", (fields: Record<string, unknown>) => {
    selectFieldSets.push(Object.keys(fields));
    return {
      from: () => ({
        where: () => ({
          orderBy: () => ({
            limit: async () => [
              {
                id: "raid-ended-modern",
                status: "EXTRACTED" as const,
                time: 42,
                settlementSummary: storedSummary,
              },
            ],
          }),
        }),
      }),
    };
  });

  const summary = await getLastRaidSummary(database, "user-1", "char-1");

  assert.deepEqual(summary, storedSummary);
  assert.equal(raidFindFirstCalls, 0);
  assert.equal(selectFieldSets.length, 1);
  assert.ok(!selectFieldSets[0]!.includes("ghostRoster"));
  assert.ok(!selectFieldSets[0]!.includes("pendingRetreat"));
  assert.ok(!selectFieldSets[0]!.includes("encounterTravel"));
  assert.ok(selectFieldSets[0]!.includes("settlementSummary"));
});

test("getLastRaidSummary는 settlementSummary가 없는 레거시 종료 세션에서 ghostRoster·pendingRetreat 없이 폴백 정산을 수행한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const selectFieldSets: string[][] = [];

  Reflect.set(database.query.characters, "findFirst", async () => ({
    id: "char-1",
    userId: "user-1",
  }));
  Reflect.set(database, "select", (fields: Record<string, unknown>) => {
    const callIdx = selectFieldSets.length;
    selectFieldSets.push(Object.keys(fields));
    if (callIdx === 0) {
      return {
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async () => [
                {
                  id: "raid-ended-legacy",
                  status: "EXTRACTED" as const,
                  time: 18,
                  settlementSummary: null,
                },
              ],
            }),
          }),
        }),
      };
    }
    return {
      from: () => ({
        where: () => ({
          limit: async () => [
            {
              entryNodeId: 0,
              currentNodeId: 0,
              currentBuildingId: null,
              encounterTravel: {
                visitedEdges: [],
                remainingDistance: 0,
                searchableBuildingIds: [],
                discoveredBuildingIds: [],
                scannedNodeIds: [0],
                combatRecords: [
                  {
                    enemyName: "순찰대",
                    enemyKind: "NPC" as const,
                    outcome: "WIN" as const,
                    timeMinutes: 10,
                  },
                ],
                missionRecovered: true,
              },
            },
          ],
        }),
      }),
    };
  });

  const summary = await getLastRaidSummary(database, "user-1", "char-1");

  assert.deepEqual(summary, {
    raidId: "raid-ended-legacy",
    status: "EXTRACTED",
    elapsedMinutes: 18,
    recoveredItems: [],
    lostItems: [],
    totalRecoveredValue: 0,
    totalLostValue: 0,
    combatRecords: [
      {
        enemyName: "순찰대",
        enemyKind: "NPC",
        outcome: "WIN",
        timeMinutes: 10,
      },
    ],
    encountersCount: 1,
    defeatedCount: 1,
    missionRecovered: true,
  });
  assert.equal(selectFieldSets.length, 2);
  for (const fieldSet of selectFieldSets) {
    assert.ok(!fieldSet.includes("ghostRoster"));
    assert.ok(!fieldSet.includes("pendingRetreat"));
  }
});

test("getRaidNavigationResult는 activeRaid가 일치하면 raidSessions를 재조회하지 않고 불일치 시에만 폴백 조회한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const activeRaid = createBaseRaid();
  let raidFindFirstCalls = 0;

  Reflect.set(database.query.characters, "findFirst", async () =>
    createBaseCharacter(activeRaid),
  );
  Reflect.set(database.query.raidSessions, "findFirst", async () => {
    raidFindFirstCalls += 1;
    return createBaseRaid({
      id: "22222222-2222-4222-8222-222222222222",
      status: "EXTRACTED",
    });
  });
  Reflect.set(database.query.raidCommands, "findFirst", async () => undefined);

  const matched = await getRaidNavigationResult(database, "user-1", "char-1", {
    raidId: activeRaid.id,
    expectedVersion: activeRaid.version,
    requestId: "33333333-3333-4333-8333-333333333333",
  });
  assert.equal(matched.status, "NOT_PROCESSED");
  assert.equal(raidFindFirstCalls, 0);

  await assert.rejects(() =>
    getRaidNavigationResult(database, "user-1", "char-1", {
      raidId: "22222222-2222-4222-8222-222222222222",
      expectedVersion: activeRaid.version,
      requestId: "44444444-4444-4444-8444-444444444444",
    }),
  );
  assert.equal(raidFindFirstCalls, 1);
});

test("extractRaid는 활성 세션 일치 경로에서 raidSessions와 ownedCharacter를 중복 조회하지 않는다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const activeRaid = createBaseRaid({
    currentNodeId: extractionNodeIds[0] ?? 0,
  });
  const character = createBaseCharacter(activeRaid);

  let executeCalls = 0;
  let characterFindFirstCalls = 0;
  let raidFindFirstCalls = 0;

  const mockTx = {
    execute: async () => {
      executeCalls += 1;
      return [{ id: "char-1" }];
    },
    query: {
      characters: {
        findFirst: async () => {
          characterFindFirstCalls += 1;
          return character;
        },
      },
      raidSessions: {
        findFirst: async () => {
          raidFindFirstCalls += 1;
          return activeRaid;
        },
      },
      raidCommands: {
        findFirst: async () => undefined,
      },
      raidInventoryItems: {
        findMany: async () => [],
      },
      characterWeapons: {
        findMany: async () => [],
      },
      questProgresses: {
        findMany: async () => [],
      },
    },
    delete: () => ({
      where: async () => {},
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          const updated = {
            ...activeRaid,
            ...values,
            version: activeRaid.version + 1,
          };
          return Object.assign(Promise.resolve(undefined), {
            returning: async () => (table === raidSessions ? [updated] : []),
          });
        },
      }),
    }),
    insert: () => ({
      values: async () => {},
    }),
  };

  Reflect.set(database.query.raidCommands, "findFirst", async () => undefined);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  const result = await extractRaid(database, "user-1", "char-1", {
    raidId: activeRaid.id,
    expectedVersion: activeRaid.version,
    requestId: "55555555-5555-4555-8555-555555555555",
  });

  assert.equal(result.status, "success");
  assert.equal(result.raid.status, "EXTRACTED");
  assert.equal(raidFindFirstCalls, 0);
  assert.equal(characterFindFirstCalls, 1);
  // EXTRACT는 USER_AND_CHARACTER: lockUser 1회 + ownedCharacter FOR UPDATE 1회 = 총 2회
  assert.equal(executeCalls, 2);
});

test("useRaidConsumable은 활성 세션 일치 경로에서 raidSessions와 ownedCharacter를 중복 조회하지 않는다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const activeRaid = createBaseRaid();
  const character = createBaseCharacter(activeRaid);

  let executeCalls = 0;
  let characterFindFirstCalls = 0;
  let raidFindFirstCalls = 0;

  const mockTx = {
    execute: async () => {
      executeCalls += 1;
      return [{ id: "char-1" }];
    },
    query: {
      characters: {
        findFirst: async () => {
          characterFindFirstCalls += 1;
          return character;
        },
      },
      raidSessions: {
        findFirst: async () => {
          raidFindFirstCalls += 1;
          return activeRaid;
        },
      },
      raidCommands: {
        findFirst: async () => undefined,
      },
      raidInventoryItems: {
        findFirst: async () => ({
          id: "inv-1",
          characterId: "char-1",
          weaponMasterId: "medkit",
          slotIndex: 0,
          quantity: 1,
          weaponMaster: {
            id: "medkit",
            name: "구급상자",
            weight: 1,
            value: 50,
            effect: {
              consumable: {
                category: "MEDICAL",
                hpRestore: 25,
                fatigueRestore: 10,
                useMinutes: 0,
              },
            },
          },
        }),
        findMany: async () => [],
      },
      characterWeapons: {
        findMany: async () => [],
      },
      questProgresses: {
        findMany: async () => [],
      },
    },
    delete: () => ({
      where: async () => {},
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          const updated = {
            ...activeRaid,
            ...values,
            version: activeRaid.version + 1,
          };
          return Object.assign(Promise.resolve(undefined), {
            returning: async () => (table === raidSessions ? [updated] : []),
          });
        },
      }),
    }),
    insert: () => ({
      values: async () => {},
    }),
  };

  Reflect.set(database.query.raidCommands, "findFirst", async () => undefined);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  const result = await useRaidConsumable(database, "user-1", "char-1", {
    raidId: activeRaid.id,
    expectedVersion: activeRaid.version,
    requestId: "66666666-6666-4666-8666-666666666666",
    slotIndex: 0,
  });

  assert.equal(result.status, "success");
  assert.equal(result.hp, 85);
  assert.equal(result.fatigue, 60);
  assert.equal(raidFindFirstCalls, 0);
  assert.equal(characterFindFirstCalls, 1);
  // USE_ITEM은 CHARACTER_ONLY: lockUser 없이 ownedCharacter FOR UPDATE 1회만 실행
  assert.equal(executeCalls, 1);
});

test("decideRaidBattle은 활성 세션 일치 시 raidSessions를 재조회하지 않고 불일치 시에만 폴백 조회한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const resolvedRetreat = {
    id: "battle-1",
    ready: true,
    deadline: Date.now() + 10_000,
    returnNodeId: 0,
    returnBuildingId: null,
    hp: 50,
    rewardIds: [],
    fullLog: {},
    resolution: {
      outcome: "RETREATED" as const,
    },
  };

  const activeRaid = createBaseRaid({
    pendingRetreat: resolvedRetreat,
  });
  let currentCharacter = createBaseCharacter(activeRaid);
  let raidFindFirstCalls = 0;

  const mockTx = {
    execute: async () => [{ id: "char-1" }],
    query: {
      characters: {
        findFirst: async () => currentCharacter,
      },
      raidSessions: {
        findFirst: async () => {
          raidFindFirstCalls += 1;
          return createBaseRaid({
            id: "77777777-7777-4777-8777-777777777777",
            pendingRetreat: resolvedRetreat,
          });
        },
      },
    },
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  const matched = await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    activeRaid.id,
    "battle-1",
    "OPEN",
  );
  assert.deepEqual(matched, { resolution: resolvedRetreat.resolution });
  assert.equal(raidFindFirstCalls, 0);

  currentCharacter = createBaseCharacter(null);
  const fallback = await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    "77777777-7777-4777-8777-777777777777",
    "battle-1",
    "OPEN",
  );
  assert.deepEqual(fallback, { resolution: resolvedRetreat.resolution });
  assert.equal(raidFindFirstCalls, 1);
});

function createMinimalBattleResult(
  overrides: Partial<RaidBattleResult> = {},
): RaidBattleResult {
  return {
    initialState: { players: [] },
    timeline: [],
    finalState: { players: [] },
    result: {
      winnerTeamId: "TeamA",
      reason: "VICTORY",
      durationTicks: 10,
    },
    playerDied: false,
    rewardItemName: null,
    ...overrides,
  };
}

function createUnsettledRetreat(
  overrides: Partial<UnsettledPendingRetreat> = {},
): UnsettledPendingRetreat {
  const id = overrides.id ?? "battle-slim-1";
  const openingLog = createMinimalBattleResult({
    result: {
      winnerTeamId: null,
      reason: "RETREAT_PENDING",
      durationTicks: 4,
    },
    retreat: {
      battleId: id,
      raidId: "11111111-1111-4111-8111-111111111111",
      iv: "aXYtMTItYnl0ZXM=",
      ciphertext: "Y2lwaGVydGV4dC1wYXlsb2Fk".repeat(50),
    },
  });
  return {
    id,
    openingLog,
    fullLog: createMinimalBattleResult(),
    key: "c2VjcmV0LWtleS0zMi1ieXRlcw==",
    rewardIds: ["medkit"],
    hp: 45,
    returnNodeId: 0,
    returnBuildingId: null,
    missionEncounter: false,
    deadline: Date.now() + 30_000,
    ready: true,
    ...overrides,
  };
}

test("getRaidNoiseSignals와 getRaidPathRisks는 pendingRetreat·encounterTravel을 제외한 컬럼만 프로젝션 조회한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const capturedActiveRaidOptions: unknown[] = [];

  Reflect.set(
    database.query.characters,
    "findFirst",
    async (options: { with?: { activeRaid?: unknown } }) => {
      capturedActiveRaidOptions.push(options?.with?.activeRaid);
      return createBaseCharacter(
        createBaseRaid({
          status: "EXTRACTED",
        }),
      );
    },
  );

  const noise = await getRaidNoiseSignals(database, "user-1", "char-1");
  assert.deepEqual(noise, { noiseSignals: [], raidId: null });

  const risks = await getRaidPathRisks(database, "user-1", "char-1", [0, 1]);
  assert.deepEqual(risks, { raidId: null, segmentRisks: [] });

  assert.equal(capturedActiveRaidOptions.length, 2);
  for (const activeRaidOption of capturedActiveRaidOptions) {
    assert.equal(typeof activeRaidOption, "object");
    const columns = (activeRaidOption as { columns?: Record<string, boolean> })
      .columns;
    assert.ok(columns);
    assert.equal(columns.pendingRetreat, undefined);
    assert.equal(columns.encounterTravel, undefined);
    assert.equal(columns.ghostRoster, true);
    assert.equal(columns.id, true);
    assert.equal(columns.status, true);
    assert.equal(columns.version, true);
    assert.equal(columns.entryNodeId, true);
    assert.equal(columns.time, true);
  }
});

test("getRaidNavigationResult는 activeRaid와 폴백 조회 모두에서 ghostRoster·encounterTravel을 제외한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const activeRaid = createBaseRaid();
  const capturedCharacterActiveRaid: unknown[] = [];
  const capturedFallbackColumns: unknown[] = [];

  Reflect.set(
    database.query.characters,
    "findFirst",
    async (options: { with?: { activeRaid?: unknown } }) => {
      capturedCharacterActiveRaid.push(options?.with?.activeRaid);
      return createBaseCharacter(activeRaid);
    },
  );
  Reflect.set(
    database.query.raidSessions,
    "findFirst",
    async (options: { columns?: Record<string, boolean> }) => {
      capturedFallbackColumns.push(options?.columns);
      return {
        id: "22222222-2222-4222-8222-222222222222",
        characterId: "char-1",
        status: "EXTRACTED" as const,
        version: 4,
        pendingRetreat: null,
      };
    },
  );
  Reflect.set(database.query.raidCommands, "findFirst", async () => undefined);

  await getRaidNavigationResult(database, "user-1", "char-1", {
    raidId: activeRaid.id,
    expectedVersion: activeRaid.version,
    requestId: "33333333-3333-4333-8333-333333333333",
  });

  await assert.rejects(() =>
    getRaidNavigationResult(database, "user-1", "char-1", {
      raidId: "22222222-2222-4222-8222-222222222222",
      expectedVersion: activeRaid.version,
      requestId: "44444444-4444-4444-8444-444444444444",
    }),
  );

  assert.equal(capturedCharacterActiveRaid.length, 2);
  assert.equal(capturedFallbackColumns.length, 1);

  for (const activeRaidOption of capturedCharacterActiveRaid) {
    const columns = (activeRaidOption as { columns?: Record<string, boolean> })
      .columns;
    assert.ok(columns);
    assert.equal(columns.ghostRoster, undefined);
    assert.equal(columns.encounterTravel, undefined);
    assert.equal(columns.id, true);
    assert.equal(columns.characterId, true);
    assert.equal(columns.status, true);
    assert.equal(columns.version, true);
    assert.equal(columns.pendingRetreat, true);
  }

  const fallbackCols = capturedFallbackColumns[0] as Record<string, boolean>;
  assert.ok(fallbackCols);
  assert.equal(fallbackCols.ghostRoster, undefined);
  assert.equal(fallbackCols.encounterTravel, undefined);
  assert.equal(fallbackCols.id, true);
  assert.equal(fallbackCols.characterId, true);
  assert.equal(fallbackCols.status, true);
  assert.equal(fallbackCols.version, true);
  assert.equal(fallbackCols.pendingRetreat, true);
});

test("getPendingRaidBattle은 ghostRoster·encounterTravel 없이 pendingRetreat만 조회하며 미정산/경량 정산/구형 정산 상태를 구분한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const unsettled = createUnsettledRetreat();
  const slimResolved: ResolvedPendingRetreat = {
    id: unsettled.id,
    resolution: {
      decision: "RETREAT",
      raid: {
        id: "11111111-1111-4111-8111-111111111111",
        status: "ACTIVE",
        version: 4,
        currentNodeId: 0,
        currentBuildingId: null,
        time: 25,
      },
      hp: 45,
      stamina: 100,
    },
  };
  const legacyResolved = {
    ...unsettled,
    resolution: slimResolved.resolution,
  };

  let currentPending: unknown = unsettled;
  const capturedActiveRaidOptions: unknown[] = [];

  Reflect.set(
    database.query.characters,
    "findFirst",
    async (options: { with?: { activeRaid?: unknown } }) => {
      capturedActiveRaidOptions.push(options?.with?.activeRaid);
      return createBaseCharacter(
        createBaseRaid({ pendingRetreat: currentPending }),
      );
    },
  );

  const openResult = await getPendingRaidBattle(database, "user-1", "char-1");
  assert.deepEqual(openResult.battleLog, unsettled.openingLog);

  currentPending = slimResolved;
  const slimResult = await getPendingRaidBattle(database, "user-1", "char-1");
  assert.equal(slimResult.battleLog, null);

  currentPending = legacyResolved;
  const legacyResult = await getPendingRaidBattle(database, "user-1", "char-1");
  assert.equal(legacyResult.battleLog, null);

  assert.equal(capturedActiveRaidOptions.length, 3);
  for (const activeRaidOption of capturedActiveRaidOptions) {
    const columns = (activeRaidOption as { columns?: Record<string, boolean> })
      .columns;
    assert.ok(columns);
    assert.deepEqual(columns, { pendingRetreat: true });
    assert.equal("ghostRoster" in columns, false);
    assert.equal("encounterTravel" in columns, false);
  }
});

test("decideRaidBattle 정산 후 pendingRetreat는 id·resolution만 남기고 멱등 재시도·이동 결과 확인·대기 전투 조회가 유지된다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const unsettled = createUnsettledRetreat({ ready: false });
  const activeRaid = createBaseRaid({
    pendingRetreat: unsettled,
  });
  let persistedPending: unknown = unsettled;
  let persistedVersion = activeRaid.version;

  const mockTx = {
    execute: async () => [{ id: "char-1" }],
    query: {
      characters: {
        findFirst: async () =>
          createBaseCharacter(
            createBaseRaid({
              version: persistedVersion,
              pendingRetreat: persistedPending,
            }),
          ),
      },
      raidSessions: {
        findFirst: async () =>
          createBaseRaid({
            version: persistedVersion,
            pendingRetreat: persistedPending,
          }),
      },
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (table === raidSessions) {
            if ("pendingRetreat" in values) {
              persistedPending = values.pendingRetreat;
            }
            if (typeof values.version === "number") {
              persistedVersion = values.version;
            }
          }
        },
      }),
    }),
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  // 1) OPEN 액션에서는 미정산 pendingRetreat 전체 필드가 유지된다.
  const openDecision = await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    activeRaid.id,
    unsettled.id,
    "OPEN",
  );
  assert.ok("remainingMs" in openDecision);
  assert.ok(
    persistedPending &&
      typeof persistedPending === "object" &&
      "openingLog" in persistedPending &&
      "fullLog" in persistedPending &&
      (persistedPending as { ready?: boolean }).ready === true,
  );

  // 2) RETREAT 정산 후에는 { id, resolution }만 저장되고 대용량 필드는 제거된다.
  const settledDecision = await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    activeRaid.id,
    unsettled.id,
    "RETREAT",
  );
  assert.ok("resolution" in settledDecision && settledDecision.resolution);
  assert.equal(settledDecision.resolution.decision, "RETREAT");

  const savedPending = persistedPending as Record<string, unknown> | null;
  assert.ok(savedPending && typeof savedPending === "object");
  const savedKeys = Object.keys(savedPending);
  assert.deepEqual(savedKeys.sort(), ["id", "resolution"]);
  assert.equal(savedPending.id, unsettled.id);
  assert.deepEqual(savedPending.resolution, settledDecision.resolution);
  assert.equal("fullLog" in savedPending, false);
  assert.equal("openingLog" in savedPending, false);
  assert.equal("key" in savedPending, false);
  assert.equal("rewardIds" in savedPending, false);

  // 3) 정산 이후 멱등 재시도는 동일한 resolution을 반환한다.
  const retryDecision = await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    activeRaid.id,
    unsettled.id,
    "RETREAT",
  );
  assert.deepEqual(retryDecision, settledDecision);

  // 4) 정산 이후 getPendingRaidBattle은 battleLog: null을 반환한다.
  Reflect.set(database.query.characters, "findFirst", async () =>
    createBaseCharacter(
      createBaseRaid({
        version: persistedVersion,
        pendingRetreat: persistedPending,
      }),
    ),
  );
  const afterPending = await getPendingRaidBattle(database, "user-1", "char-1");
  assert.equal(afterPending.battleLog, null);

  // 5) 정산 이후에도 getRaidNavigationResult는 battleId === pendingRetreat.id 매칭으로 APPLIED를 반환한다.
  const navResult: RaidNavigationResult = {
    encounterTriggered: true,
    stopNodeId: 1,
    raid: {
      id: activeRaid.id,
      status: "ACTIVE",
      version: activeRaid.version,
      currentNodeId: 1,
      currentBuildingId: null,
      time: 25,
    },
    battleLog: unsettled.openingLog,
    noiseSignals: [],
    scannedBuildingIds: [],
  };
  Reflect.set(database.query.raidCommands, "findFirst", async () => ({
    response: navResult,
  }));
  const lookup = await getRaidNavigationResult(database, "user-1", "char-1", {
    raidId: activeRaid.id,
    expectedVersion: activeRaid.version - 1,
    requestId: "88888888-8888-4888-8888-888888888888",
  });
  assert.equal(lookup.status, "APPLIED");
  assert.deepEqual(lookup.result, navResult);
});

function extractSqlText(query: unknown): string {
  if (typeof query === "string") return query;
  if (!query || typeof query !== "object") return "";
  const chunks = (query as { queryChunks?: unknown[] }).queryChunks;
  if (!Array.isArray(chunks)) return "";
  return chunks
    .map((chunk) => {
      if (typeof chunk === "string") return chunk;
      if (chunk && typeof chunk === "object" && "value" in chunk) {
        const val = (chunk as { value?: unknown }).value;
        if (Array.isArray(val)) return val.join("");
        if (typeof val === "string") return val;
      }
      return extractSqlText(chunk);
    })
    .join("");
}

function isUserLockSql(sqlText: string): boolean {
  return (
    sqlText.includes('"User"') &&
    (sqlText.includes("FOR UPDATE") || sqlText.includes("FOR NO KEY UPDATE"))
  );
}

function isCharacterLockSql(sqlText: string): boolean {
  return sqlText.includes('"Character"') && sqlText.includes("FOR UPDATE");
}

test("CHARACTER_ONLY 레이드 액션(NAVIGATE·BUILDING_ACTION·LOOT_ACTION·USE_ITEM·BATTLE)과 decideRaidBattle(OPEN·RETREAT)은 User FOR UPDATE를 호출하지 않는다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const firstEdge = mapData.edges.find(
    (edge) => edge.source === 0 || edge.target === 0,
  );
  assert.ok(firstEdge);
  const nextNode = firstEdge.source === 0 ? firstEdge.target : firstEdge.source;
  const firstBuilding = mapData.buildings[0];
  assert.ok(firstBuilding);

  const executedSqls: string[] = [];
  const insertedCommandResponses: unknown[] = [];

  function installMock(
    raidOverrides: Record<string, unknown> = {},
    charOverrides: Record<string, unknown> = {},
  ) {
    executedSqls.length = 0;
    const activeRaid = createBaseRaid({
      currentNodeId: 0,
      ...raidOverrides,
    });
    const character = {
      ...createBaseCharacter(activeRaid),
      user: { id: "user-1", nickname: "테스터" },
      weapons: [],
      ...charOverrides,
    };

    const mockTx = {
      execute: async (query: unknown) => {
        executedSqls.push(extractSqlText(query));
        return [{ id: character.id }];
      },
      query: {
        characters: {
          findFirst: async () => character,
        },
        raidSessions: {
          findFirst: async () => activeRaid,
        },
        raidCommands: {
          findFirst: async () => undefined,
        },
        raidInventoryItems: {
          findFirst: async () => ({
            id: "inv-1",
            characterId: character.id,
            weaponMasterId: "medkit",
            slotIndex: 0,
            quantity: 1,
            weaponMaster: {
              id: "medkit",
              name: "구급상자",
              weight: 1,
              value: 50,
              effect: {
                consumable: {
                  category: "MEDICAL",
                  hpRestore: 25,
                  fatigueRestore: 10,
                  useMinutes: 0,
                },
              },
            },
          }),
          findMany: async () => [],
        },
        characterWeapons: {
          findMany: async () => [],
        },
        questProgresses: {
          findMany: async () => [],
        },
        ghostSnapshots: {
          findMany: async () => [],
        },
        monsterMasters: {
          findMany: async () => [
            {
              id: "monster-1",
              name: "슬라임",
              level: 1,
              maxHp: 1,
              stamina: 10,
              maxStamina: 10,
              staminaRegen: 2,
              rewardTable: [],
              weapons: [],
            },
          ],
        },
        weaponMasters: {
          findFirst: async () => undefined,
          findMany: async () => [],
        },
      },
      select: () => ({
        from: () => ({
          where: () =>
            Object.assign(Promise.resolve([]), {
              orderBy: () =>
                Object.assign(Promise.resolve([]), {
                  limit: async () => [],
                }),
              limit: async () => [],
            }),
        }),
      }),
      delete: () => ({
        where: async () => {},
      }),
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: () => {
            const updated = {
              ...activeRaid,
              ...values,
              version: activeRaid.version + 1,
            };
            return Object.assign(Promise.resolve(undefined), {
              returning: async () => (table === raidSessions ? [updated] : []),
            });
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: (row: Record<string, unknown>) => {
          if (table === raidCommands) {
            insertedCommandResponses.push(row.response);
          }
          return Object.assign(Promise.resolve(undefined), {
            onConflictDoNothing: async () => {},
          });
        },
      }),
    };

    Reflect.set(
      database.query.raidCommands,
      "findFirst",
      async () => undefined,
    );
    Reflect.set(
      database,
      "transaction",
      async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
    );
    return activeRaid;
  }

  // 1) NAVIGATE
  const navRaid = installMock({
    currentNodeId: 0,
    ghostRoster: {
      tracks: Array.from({ length: 10 }, (_, idx) => ({
        sourceRaidId: `src-${idx}`,
        characterId: `ghost-${idx}`,
        lastTime: 999_999,
        recordedThrough: new Date(0).toISOString(),
      })),
      defeatedCharacterIds: [],
      defeatedPatrolIds: Array.from({ length: 50 }, (_, idx) => `p-${idx}`),
    },
    encounterTravel: {
      visitedEdges: [],
      remainingDistance: 999_999,
      lootedBuildingIds: [],
      districtLootCounts: {},
      usedCraftBuildingIds: [],
      buildingEvents: {},
      completedEventIds: [],
      pendingLoot: [],
      searchableBuildingIds: [],
      discoveredBuildingIds: [],
      scannedNodeIds: [0],
      combatRecords: [],
      missionRecovered: false,
    },
  });
  const navResult = await navigateRaid(database, "user-1", "char-1", {
    raidId: navRaid.id,
    expectedVersion: navRaid.version,
    requestId: "10000000-0000-4000-8000-000000000001",
    path: [0, nextNode],
  });
  assert.equal(executedSqls.some(isUserLockSql), false);
  assert.equal(executedSqls.some(isCharacterLockSql), true);
  // RaidCommand 저장 시 JSON.parse(JSON.stringify(response)) 없이 response 객체를 직접 전달한다.
  assert.equal(insertedCommandResponses.at(-1), navResult);

  // 2) BUILDING_ACTION (SEARCH)
  const bldRaid = installMock({
    currentNodeId: firstBuilding.roadNodeId,
    currentBuildingId: firstBuilding.id,
    encounterTravel: {
      visitedEdges: [],
      remainingDistance: 999_999,
      lootedBuildingIds: [],
      districtLootCounts: {},
      usedCraftBuildingIds: [],
      buildingEvents: { [String(firstBuilding.id)]: null },
      completedEventIds: [],
      pendingLoot: [],
      searchableBuildingIds: [firstBuilding.id],
      discoveredBuildingIds: [firstBuilding.id],
      scannedNodeIds: [firstBuilding.roadNodeId],
      combatRecords: [],
      missionRecovered: false,
    },
  });
  await executeRaidBuildingAction(
    database,
    "user-1",
    "char-1",
    {
      raidId: bldRaid.id,
      expectedVersion: bldRaid.version,
      requestId: "10000000-0000-4000-8000-000000000002",
      action: "SEARCH",
    },
    { random: () => 0.99 },
  );
  assert.equal(executedSqls.some(isUserLockSql), false);
  assert.equal(executedSqls.some(isCharacterLockSql), true);

  // 3) LOOT_ACTION (ABANDON_ALL)
  const lootRaid = installMock();
  await executeRaidLootAction(database, "user-1", "char-1", {
    raidId: lootRaid.id,
    expectedVersion: lootRaid.version,
    requestId: "10000000-0000-4000-8000-000000000003",
    action: "ABANDON_ALL",
  });
  assert.equal(executedSqls.some(isUserLockSql), false);
  assert.equal(executedSqls.some(isCharacterLockSql), true);

  // 4) USE_ITEM
  const itemRaid = installMock();
  await useRaidConsumable(database, "user-1", "char-1", {
    raidId: itemRaid.id,
    expectedVersion: itemRaid.version,
    requestId: "10000000-0000-4000-8000-000000000004",
    slotIndex: 0,
  });
  assert.equal(executedSqls.some(isUserLockSql), false);
  assert.equal(executedSqls.some(isCharacterLockSql), true);

  // 5) BATTLE (생존 승리)
  const battleRaid = installMock();
  await fightRaidMonster(
    database,
    "user-1",
    "char-1",
    {
      raidId: battleRaid.id,
      expectedVersion: battleRaid.version,
      requestId: "10000000-0000-4000-8000-000000000005",
    },
    1,
  );
  assert.equal(executedSqls.some(isUserLockSql), false);
  assert.equal(executedSqls.some(isCharacterLockSql), true);

  // 6) decideRaidBattle("OPEN")
  const openRetreat = createUnsettledRetreat({ ready: false });
  const openRaid = installMock({ pendingRetreat: openRetreat });
  await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    openRaid.id,
    openRetreat.id,
    "OPEN",
  );
  assert.equal(executedSqls.some(isUserLockSql), false);
  assert.equal(executedSqls.some(isCharacterLockSql), true);

  // 7) decideRaidBattle("RETREAT")
  const retreatPending = createUnsettledRetreat({ ready: true });
  const retreatRaid = installMock({ pendingRetreat: retreatPending });
  await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    retreatRaid.id,
    retreatPending.id,
    "RETREAT",
  );
  assert.equal(executedSqls.some(isUserLockSql), false);
  assert.equal(executedSqls.some(isCharacterLockSql), true);

  // 8) EXTRACT는 User -> Character 순서로 잠근다.
  const extractTarget = installMock({
    currentNodeId: extractionNodeIds[0] ?? 0,
  });
  await extractRaid(database, "user-1", "char-1", {
    raidId: extractTarget.id,
    expectedVersion: extractTarget.version,
    requestId: "10000000-0000-4000-8000-000000000006",
  });
  assert.equal(executedSqls.length, 2);
  assert.equal(isUserLockSql(executedSqls[0] ?? ""), true);
  assert.equal(isCharacterLockSql(executedSqls[1] ?? ""), true);
});

test("CHARACTER_ONLY 액션에서 DEAD 종료 시 트랜잭션을 중단하고 USER_AND_CHARACTER(User -> Character)로 1회 승격 재시도한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const activeRaid = createBaseRaid({ currentNodeId: 0 });
  const weakCharacter = {
    ...createBaseCharacter(activeRaid),
    hp: 1,
    maxHp: 1,
    user: { id: "user-1", nickname: "테스터" },
    weapons: [],
  };

  const attemptLocks: string[][] = [];
  let finishMissionCalls = 0;
  let insertedCommands = 0;

  Reflect.set(database.query.raidCommands, "findFirst", async () => undefined);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      const locks: string[] = [];
      attemptLocks.push(locks);
      const mockTx = {
        execute: async (query: unknown) => {
          locks.push(extractSqlText(query));
          return [{ id: weakCharacter.id }];
        },
        query: {
          characters: {
            findFirst: async () => weakCharacter,
          },
          raidSessions: {
            findFirst: async () => activeRaid,
          },
          raidCommands: {
            findFirst: async () => undefined,
          },
          raidInventoryItems: {
            findMany: async () => [],
          },
          characterWeapons: {
            findMany: async () => [],
          },
          questProgresses: {
            findMany: async () => [],
          },
          monsterMasters: {
            findMany: async () => [
              {
                id: "boss-1",
                name: "강적",
                level: 1,
                maxHp: 999,
                stamina: 100,
                maxStamina: 100,
                staminaRegen: 20,
                rewardTable: [],
                weapons: [
                  {
                    slotIndex: 0,
                    weaponMaster: {
                      id: "boss-claw",
                      name: "발톱",
                      damage: 500,
                      staminaCost: 1,
                      cooldownTicks: 1,
                      castTicks: 0,
                      weight: 1,
                      value: 0,
                      effect: null,
                    },
                  },
                ],
              },
            ],
          },
        },
        delete: () => ({
          where: async () => {},
        }),
        update: (table: unknown) => ({
          set: (values: Record<string, unknown>) => ({
            where: () => {
              if (table === questProgresses || table === questDeliveries) {
                finishMissionCalls += 1;
              }
              const updated = {
                ...activeRaid,
                ...values,
                version: activeRaid.version + 1,
              };
              return Object.assign(Promise.resolve(undefined), {
                returning: async () =>
                  table === raidSessions ? [updated] : [],
              });
            },
          }),
        }),
        insert: (table: unknown) => ({
          values: () => {
            if (table === raidCommands) {
              insertedCommands += 1;
            }
            return Object.assign(Promise.resolve(undefined), {
              onConflictDoNothing: async () => {},
            });
          },
        }),
      };
      return cb(mockTx);
    },
  );

  const result = await fightRaidMonster(
    database,
    "user-1",
    "char-1",
    {
      raidId: activeRaid.id,
      expectedVersion: activeRaid.version,
      requestId: "20000000-0000-4000-8000-000000000001",
    },
    1,
  );

  assert.equal(result.playerDied, true);
  assert.equal(result.raid.status, "DEAD");
  // 1차 시도: CHARACTER_ONLY (User 잠금 없음) -> DEAD 감지 후 롤백
  // 2차 시도: USER_AND_CHARACTER (User -> Character 순서로 잠금)
  assert.equal(attemptLocks.length, 2);
  assert.equal(attemptLocks[0]!.some(isUserLockSql), false);
  assert.equal(attemptLocks[0]!.some(isCharacterLockSql), true);
  assert.equal(isUserLockSql(attemptLocks[1]![0] ?? ""), true);
  assert.equal(isCharacterLockSql(attemptLocks[1]![1] ?? ""), true);
  assert.ok(finishMissionCalls > 0);
  assert.equal(insertedCommands, 1);
});

test("만료된 decideRaidBattle(RETREAT)이 사망 정산으로 폴백하면 USER_AND_CHARACTER로 승격 재시도한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const expiredDeadPending = createUnsettledRetreat({
    ready: true,
    deadline: Date.now() - 1_000,
    fullLog: createMinimalBattleResult({
      playerDied: true,
      initialState: {
        players: [
          {
            id: "char-1",
            name: "테스터",
            teamId: "TeamA",
            hp: 50,
            maxHp: 100,
            stamina: 50,
            maxStamina: 100,
            weight: 0,
            maxWeight: 50,
            time: 0,
            weapons: [],
          },
        ],
      },
      finalState: {
        players: [
          {
            id: "char-1",
            name: "테스터",
            teamId: "TeamA",
            hp: 0,
            maxHp: 100,
            stamina: 0,
            maxStamina: 100,
            weight: 0,
            maxWeight: 50,
            time: 0,
            weapons: [],
          },
        ],
      },
      result: {
        winnerTeamId: "TeamB",
        reason: "VICTORY",
        durationTicks: 10,
      },
    }),
  });
  const activeRaid = createBaseRaid({ pendingRetreat: expiredDeadPending });
  const character = createBaseCharacter(activeRaid);
  const attemptLocks: string[][] = [];

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      const locks: string[] = [];
      attemptLocks.push(locks);
      const mockTx = {
        execute: async (query: unknown) => {
          locks.push(extractSqlText(query));
          return [{ id: character.id }];
        },
        query: {
          characters: { findFirst: async () => character },
          raidSessions: { findFirst: async () => activeRaid },
          raidInventoryItems: { findMany: async () => [] },
          characterWeapons: { findMany: async () => [] },
          questProgresses: { findMany: async () => [] },
        },
        delete: () => ({ where: async () => {} }),
        update: () => ({
          set: () => ({
            where: () =>
              Object.assign(Promise.resolve(undefined), {
                returning: async () => [],
              }),
          }),
        }),
      };
      return cb(mockTx);
    },
  );

  const decision = await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    activeRaid.id,
    expiredDeadPending.id,
    "RETREAT",
  );
  assert.ok("resolution" in decision && decision.resolution);
  assert.equal(decision.resolution.decision, "CONTINUE");
  assert.equal(decision.resolution.raid.status, "DEAD");
  assert.equal(attemptLocks.length, 2);
  assert.equal(attemptLocks[0]!.some(isUserLockSql), false);
  assert.equal(isUserLockSql(attemptLocks[1]![0] ?? ""), true);
  assert.equal(isCharacterLockSql(attemptLocks[1]![1] ?? ""), true);
});

test("생존 decideRaidBattle(CONTINUE·EXPIRE)은 CHARACTER_ONLY로 완료하고 임무 회수 승리·사망 시 USER_AND_CHARACTER로 승격한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const createSurvivingBattleResult = (winnerTeamId: "TeamA" | "TeamB") =>
    createMinimalBattleResult({
      playerDied: false,
      initialState: {
        players: [
          {
            id: "char-1",
            name: "테스터",
            teamId: "TeamA",
            hp: 80,
            maxHp: 100,
            stamina: 50,
            maxStamina: 100,
            weight: 0,
            maxWeight: 50,
            time: 0,
            weapons: [],
          },
        ],
      },
      finalState: {
        players: [
          {
            id: "char-1",
            name: "테스터",
            teamId: "TeamA",
            hp: 70,
            maxHp: 100,
            stamina: 50,
            maxStamina: 100,
            weight: 0,
            maxWeight: 50,
            time: 0,
            weapons: [],
          },
        ],
      },
      result: {
        winnerTeamId,
        reason: "VICTORY",
        durationTicks: 5,
      },
    });

  const runCase = async (
    pending: UnsettledPendingRetreat,
    action: "CONTINUE" | "EXPIRE",
  ) => {
    const activeRaid = createBaseRaid({ pendingRetreat: pending });
    const character = createBaseCharacter(activeRaid);
    const attemptLocks: string[][] = [];
    let questProgressUpdates = 0;

    Reflect.set(
      database,
      "transaction",
      async (cb: (tx: unknown) => Promise<unknown>) => {
        const locks: string[] = [];
        attemptLocks.push(locks);
        const mockTx = {
          execute: async (query: unknown) => {
            locks.push(extractSqlText(query));
            return [{ id: character.id }];
          },
          query: {
            characters: { findFirst: async () => character },
            raidSessions: { findFirst: async () => activeRaid },
            raidInventoryItems: { findMany: async () => [] },
            characterWeapons: { findMany: async () => [] },
            ghostSnapshots: { findMany: async () => [] },
            weaponMasters: { findFirst: async () => undefined },
            questProgresses: { findMany: async () => [] },
          },
          select: () => ({
            from: () => ({
              where: () =>
                Object.assign(Promise.resolve([]), {
                  orderBy: () => ({
                    limit: async () => [],
                  }),
                }),
            }),
          }),
          delete: () => ({ where: async () => {} }),
          update: (table: unknown) => ({
            set: () => ({
              where: () => {
                if (table === questProgresses) {
                  questProgressUpdates += 1;
                }
                return Object.assign(Promise.resolve(undefined), {
                  returning: async () => [],
                });
              },
            }),
          }),
        };
        return cb(mockTx);
      },
    );

    const decision = await decideRaidBattle(
      database,
      "user-1",
      "char-1",
      activeRaid.id,
      pending.id,
      action,
    );
    return { decision, attemptLocks, questProgressUpdates };
  };

  // 1) 생존 CONTINUE: User 락 없이 CHARACTER_ONLY 1회로 완료
  const survivingContinue = await runCase(
    createUnsettledRetreat({
      ready: true,
      deadline: Date.now() + 30_000,
      missionEncounter: false,
      fullLog: createSurvivingBattleResult("TeamA"),
    }),
    "CONTINUE",
  );
  assert.ok("resolution" in survivingContinue.decision);
  assert.equal(survivingContinue.attemptLocks.length, 1);
  assert.equal(survivingContinue.attemptLocks[0]!.some(isUserLockSql), false);
  assert.equal(
    survivingContinue.attemptLocks[0]!.some(isCharacterLockSql),
    true,
  );

  // 2) 생존 EXPIRE: User 락 없이 CHARACTER_ONLY 1회로 완료
  const survivingExpire = await runCase(
    createUnsettledRetreat({
      ready: true,
      deadline: Date.now() - 1_000,
      missionEncounter: false,
      fullLog: createSurvivingBattleResult("TeamA"),
    }),
    "EXPIRE",
  );
  assert.ok("resolution" in survivingExpire.decision);
  assert.equal(survivingExpire.attemptLocks.length, 1);
  assert.equal(survivingExpire.attemptLocks[0]!.some(isUserLockSql), false);
  assert.equal(survivingExpire.attemptLocks[0]!.some(isCharacterLockSql), true);

  // 3) 임무 조우 승리 CONTINUE: CHARACTER_ONLY -> USER_AND_CHARACTER(User -> Character) 승격 및 questProgresses 갱신
  const missionWinContinue = await runCase(
    createUnsettledRetreat({
      ready: true,
      deadline: Date.now() + 30_000,
      missionEncounter: true,
      missionQuestId: "mission-1",
      fullLog: createSurvivingBattleResult("TeamA"),
    }),
    "CONTINUE",
  );
  assert.ok("resolution" in missionWinContinue.decision);
  assert.equal(missionWinContinue.attemptLocks.length, 2);
  assert.equal(missionWinContinue.attemptLocks[0]!.some(isUserLockSql), false);
  assert.equal(
    isUserLockSql(missionWinContinue.attemptLocks[1]![0] ?? ""),
    true,
  );
  assert.equal(
    isCharacterLockSql(missionWinContinue.attemptLocks[1]![1] ?? ""),
    true,
  );
  assert.ok(missionWinContinue.questProgressUpdates > 0);

  // 4) 임무 조우 승리 EXPIRE: 동일하게 USER_AND_CHARACTER로 승격
  const missionWinExpire = await runCase(
    createUnsettledRetreat({
      ready: true,
      deadline: Date.now() - 1_000,
      missionEncounter: true,
      missionQuestId: "mission-1",
      fullLog: createSurvivingBattleResult("TeamA"),
    }),
    "EXPIRE",
  );
  assert.ok("resolution" in missionWinExpire.decision);
  assert.equal(missionWinExpire.attemptLocks.length, 2);
  assert.equal(missionWinExpire.attemptLocks[0]!.some(isUserLockSql), false);
  assert.equal(isUserLockSql(missionWinExpire.attemptLocks[1]![0] ?? ""), true);
  assert.equal(
    isCharacterLockSql(missionWinExpire.attemptLocks[1]![1] ?? ""),
    true,
  );
  assert.ok(missionWinExpire.questProgressUpdates > 0);
});

test("expireRaidBattles는 FOR UPDATE SKIP LOCKED로 선점하고 생존은 CHARACTER_ONLY, 사망·임무 회수는 USER_AND_CHARACTER로 승격 정산한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const survivingPending = createUnsettledRetreat({
    id: "battle-survive",
    ready: true,
    deadline: Date.now() - 3_000,
    missionEncounter: false,
    fullLog: createMinimalBattleResult({
      playerDied: false,
      initialState: {
        players: [
          {
            id: "char-1",
            name: "생존자",
            teamId: "TeamA",
            hp: 80,
            maxHp: 100,
            stamina: 50,
            maxStamina: 100,
            weight: 0,
            maxWeight: 50,
            time: 0,
            weapons: [],
          },
        ],
      },
      finalState: {
        players: [
          {
            id: "char-1",
            name: "생존자",
            teamId: "TeamA",
            hp: 65,
            maxHp: 100,
            stamina: 50,
            maxStamina: 100,
            weight: 0,
            maxWeight: 50,
            time: 0,
            weapons: [],
          },
        ],
      },
      result: { winnerTeamId: "TeamA", reason: "VICTORY", durationTicks: 4 },
    }),
  });
  const deadPending = createUnsettledRetreat({
    id: "battle-dead",
    ready: true,
    deadline: Date.now() - 2_000,
    missionEncounter: false,
    fullLog: createMinimalBattleResult({
      playerDied: true,
      initialState: {
        players: [
          {
            id: "char-2",
            name: "사망자",
            teamId: "TeamA",
            hp: 10,
            maxHp: 100,
            stamina: 50,
            maxStamina: 100,
            weight: 0,
            maxWeight: 50,
            time: 0,
            weapons: [],
          },
        ],
      },
      finalState: {
        players: [
          {
            id: "char-2",
            name: "사망자",
            teamId: "TeamA",
            hp: 0,
            maxHp: 100,
            stamina: 0,
            maxStamina: 100,
            weight: 0,
            maxWeight: 50,
            time: 0,
            weapons: [],
          },
        ],
      },
      result: { winnerTeamId: "TeamB", reason: "VICTORY", durationTicks: 4 },
    }),
  });

  const survivingRaid = createBaseRaid({
    id: "11111111-1111-4111-8111-111111111101",
    characterId: "char-1",
    pendingRetreat: survivingPending,
  });
  const deadRaid = createBaseRaid({
    id: "11111111-1111-4111-8111-111111111102",
    characterId: "char-2",
    pendingRetreat: deadPending,
  });

  const sessionsById = new Map([
    [
      survivingRaid.id,
      {
        raid: survivingRaid,
        character: {
          ...createBaseCharacter(survivingRaid),
          id: "char-1",
          userId: "user-1",
        },
      },
    ],
    [
      deadRaid.id,
      {
        raid: deadRaid,
        character: {
          ...createBaseCharacter(deadRaid),
          id: "char-2",
          userId: "user-2",
        },
      },
    ],
  ]);

  const claimQueue = [survivingRaid.id, deadRaid.id];
  const skipLockedCalls: Array<{ mode: string; options: unknown }> = [];
  const txLogs: Array<{ claimedId: string | null; locks: string[] }> = [];

  Reflect.set(database.query.raidSessions, "findFirst", async () => ({
    id: survivingRaid.id,
  }));

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      const locks: string[] = [];
      let currentClaimedId: string | null = null;
      let currentEntry:
        | {
            raid: typeof survivingRaid;
            character: ReturnType<typeof createBaseCharacter>;
          }
        | undefined;
      const entry = { claimedId: null as string | null, locks };
      txLogs.push(entry);

      const mockTx = {
        execute: async (query: unknown) => {
          const text = extractSqlText(query);
          locks.push(text);
          if (!currentEntry && text.includes('"Character"')) {
            // 승격 재시도 트랜잭션에서는 deadRaid 캐릭터를 반환한다.
            currentEntry = sessionsById.get(deadRaid.id);
          }
          return [{ id: currentEntry?.character.id ?? "char-1" }];
        },
        select: () => ({
          from: () => ({
            where: () => ({
              orderBy: () => ({
                limit: () => ({
                  for: async (mode: string, options?: unknown) => {
                    skipLockedCalls.push({ mode, options });
                    const nextId = claimQueue.shift() ?? null;
                    currentClaimedId = nextId;
                    entry.claimedId = nextId;
                    if (nextId) {
                      currentEntry = sessionsById.get(nextId);
                      return [{ id: nextId }];
                    }
                    return [];
                  },
                }),
              }),
            }),
          }),
        }),
        query: {
          raidSessions: {
            findFirst: async () => {
              const target =
                (currentClaimedId
                  ? sessionsById.get(currentClaimedId)
                  : currentEntry) ?? undefined;
              if (!target) return undefined;
              return {
                ...target.raid,
                character: {
                  id: target.character.id,
                  userId: target.character.userId,
                },
              };
            },
          },
          characters: {
            findFirst: async () => currentEntry?.character,
          },
          raidInventoryItems: { findMany: async () => [] },
          characterWeapons: { findMany: async () => [] },
          ghostSnapshots: { findMany: async () => [] },
          weaponMasters: { findFirst: async () => undefined },
          questProgresses: { findMany: async () => [] },
        },
        delete: () => ({ where: async () => {} }),
        update: () => ({
          set: () => ({
            where: () =>
              Object.assign(Promise.resolve(undefined), {
                returning: async () => [],
              }),
          }),
        }),
      };
      return cb(mockTx);
    },
  );

  await expireRaidBattles(database);

  assert.ok(
    skipLockedCalls.length >= 2,
    "최소 2건 선점 시 FOR UPDATE SKIP LOCKED가 호출되어야 한다",
  );
  for (const call of skipLockedCalls) {
    assert.equal(call.mode, "update");
    assert.deepEqual(call.options, { skipLocked: true });
  }

  const survivingTx = txLogs.find((t) => t.claimedId === survivingRaid.id);
  assert.ok(survivingTx);
  assert.equal(survivingTx.locks.some(isUserLockSql), false);
  assert.equal(survivingTx.locks.some(isCharacterLockSql), true);

  const deadClaimTx = txLogs.find((t) => t.claimedId === deadRaid.id);
  assert.ok(deadClaimTx);
  assert.equal(deadClaimTx.locks.some(isUserLockSql), false);

  const escalatedTx = txLogs.find(
    (t) =>
      t.claimedId === null &&
      isUserLockSql(t.locks[0] ?? "") &&
      isCharacterLockSql(t.locks[1] ?? ""),
  );
  assert.ok(
    escalatedTx,
    "사망 세션 승격 재시도는 User -> Character 순서로 잠금을 획득해야 한다",
  );
});

test("performRaidAction은 중복 requestId를 트랜잭션 없이 선조회로 반환하고 fingerprint 불일치 시 409, 소유권 불일치 시 403을 반환한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const raidId = "11111111-1111-4111-8111-111111111111";
  const requestId = "30000000-0000-4000-8000-000000000001";
  const cachedResponse = {
    status: "success" as const,
    raid: {
      id: raidId,
      status: "ACTIVE" as const,
      version: 4,
      currentNodeId: 0,
      currentBuildingId: null,
      time: 25,
    },
  };
  const matchingFingerprint = JSON.stringify({
    kind: "LOOT_ACTION",
    payload: {
      action: "ABANDON_ALL",
      lootId: null,
      backpackSlotIndex: null,
      equipmentSlotIndex: null,
      equipment: null,
      inventory: null,
    },
  });

  let transactionCalls = 0;
  Reflect.set(database, "transaction", async () => {
    transactionCalls += 1;
    throw new Error("Transaction must not be opened on pre-lookup hit");
  });
  Reflect.set(database.query.raidCommands, "findFirst", async () => ({
    raidId,
    requestId,
    kind: "LOOT_ACTION",
    fingerprint: matchingFingerprint,
    response: cachedResponse,
  }));
  Reflect.set(database.query.characters, "findFirst", async () => ({
    id: "char-1",
    userId: "user-1",
    activeRaidId: raidId,
  }));

  // 1) 동일 fingerprint 재시도: 트랜잭션과 행 잠금 없이 즉시 반환
  const replayed = await executeRaidLootAction(database, "user-1", "char-1", {
    raidId,
    expectedVersion: 3,
    requestId,
    action: "ABANDON_ALL",
  });
  assert.deepEqual(replayed, cachedResponse);
  assert.equal(transactionCalls, 0);

  // 2) 다른 payload(fingerprint 불일치): 트랜잭션 없이 409 오류
  await assert.rejects(
    () =>
      executeRaidLootAction(database, "user-1", "char-1", {
        raidId,
        expectedVersion: 3,
        requestId,
        action: "CLAIM_ALL",
      }),
    (error: unknown) =>
      error instanceof InventoryError && error.statusCode === 409,
  );
  assert.equal(transactionCalls, 0);

  // 3) 타인 계정 소유 캐릭터 접근: 403 오류
  await assert.rejects(
    () =>
      executeRaidLootAction(database, "other-user", "char-1", {
        raidId,
        expectedVersion: 3,
        requestId,
        action: "ABANDON_ALL",
      }),
    (error: unknown) =>
      error instanceof InventoryError && error.statusCode === 403,
  );
  assert.equal(transactionCalls, 0);
});

test("consumeBackpackItemsInTransaction은 스냅샷 재사용·배낭 우선·슬롯 오름차순·excludeEquippedId·O(1) 배치 쓰기를 보장한다", async () => {
  const counts = {
    backpackFindMany: 0,
    equippedFindMany: 0,
    backpackDelete: 0,
    backpackUpdate: 0,
    equippedDelete: 0,
  };
  const tx = {
    query: {
      raidInventoryItems: {
        findMany: async () => {
          counts.backpackFindMany++;
          return [];
        },
      },
      characterWeapons: {
        findMany: async () => {
          counts.equippedFindMany++;
          return [];
        },
      },
    },
    delete: (table: unknown) => ({
      where: async () => {
        if (table === raidInventoryItems) counts.backpackDelete++;
        if (table === characterWeapons) counts.equippedDelete++;
      },
    }),
    update: (table: unknown) => ({
      set: () => ({
        where: async () => {
          if (table === raidInventoryItems) counts.backpackUpdate++;
        },
      }),
    }),
  } as unknown as TransactionClient;

  // 비정렬 스냅샷(다중 배낭 슬롯 + 다중 장비 슬롯)에서 배낭 우선·슬롯 오름차순·excludeEquippedId 제외 소모
  const summary = await consumeBackpackItemsInTransaction(
    tx,
    "char-1",
    [
      { itemId: "mat-a", quantity: 5 },
      { itemId: "mat-b", quantity: 3 },
      { itemId: "mat-c", quantity: 2 },
    ],
    "eq-keep",
    {
      backpackRows: [
        { id: "bp-a2", weaponMasterId: "mat-a", slotIndex: 4, quantity: 3 },
        { id: "bp-a1", weaponMasterId: "mat-a", slotIndex: 1, quantity: 2 },
        { id: "bp-b2", weaponMasterId: "mat-b", slotIndex: 3, quantity: 5 },
        { id: "bp-b1", weaponMasterId: "mat-b", slotIndex: 0, quantity: 1 },
        { id: "bp-c1", weaponMasterId: "mat-c", slotIndex: 5, quantity: 4 },
      ],
      equippedRows: [
        { id: "eq-keep", weaponMasterId: "mat-a", slotIndex: 0 },
        { id: "eq-a2", weaponMasterId: "mat-a", slotIndex: 2 },
      ],
    },
  );

  // 사전 로드 스냅샷 전달 시 조회 0회
  assert.equal(counts.backpackFindMany, 0);
  assert.equal(counts.equippedFindMany, 0);
  // 다중 행 삭제(3건)·다중 행 갱신(2건)이 각각 단일 배치 쿼리로 실행된다
  assert.equal(counts.backpackDelete, 1);
  assert.equal(counts.backpackUpdate, 1);
  assert.equal(counts.equippedDelete, 0);
  assert.deepEqual([...summary.deletedBackpackIds].sort(), [
    "bp-a1",
    "bp-a2",
    "bp-b1",
  ]);
  assert.equal(summary.updatedBackpackQuantities.get("bp-b2"), 3);
  assert.equal(summary.updatedBackpackQuantities.get("bp-c1"), 2);

  // 배낭 부족분은 excludeEquippedId를 제외하고 슬롯 오름차순으로 장비에서 배치 삭제한다
  counts.backpackDelete = 0;
  counts.backpackUpdate = 0;
  counts.equippedDelete = 0;
  const eqSummary = await consumeBackpackItemsInTransaction(
    tx,
    "char-1",
    [{ itemId: "mat-a", quantity: 3 }],
    "eq-0",
    {
      backpackRows: [
        { id: "bp-a", weaponMasterId: "mat-a", slotIndex: 0, quantity: 1 },
      ],
      equippedRows: [
        { id: "eq-0", weaponMasterId: "mat-a", slotIndex: 0 },
        { id: "eq-2", weaponMasterId: "mat-a", slotIndex: 2 },
        { id: "eq-1", weaponMasterId: "mat-a", slotIndex: 1 },
        { id: "eq-3", weaponMasterId: "mat-a", slotIndex: 3 },
      ],
    },
  );
  assert.equal(counts.backpackDelete, 1);
  assert.equal(counts.equippedDelete, 1);
  assert.deepEqual([...eqSummary.deletedEquippedIds].sort(), ["eq-1", "eq-2"]);

  // 재료 부족 시 쓰기 없이 409 오류
  counts.backpackDelete = 0;
  counts.backpackUpdate = 0;
  counts.equippedDelete = 0;
  await assert.rejects(
    () =>
      consumeBackpackItemsInTransaction(
        tx,
        "char-1",
        [{ itemId: "mat-a", quantity: 2 }],
        "eq-0",
        {
          backpackRows: [],
          equippedRows: [{ id: "eq-0", weaponMasterId: "mat-a", slotIndex: 0 }],
        },
      ),
    (error: unknown) =>
      error instanceof InventoryError && error.statusCode === 409,
  );
  assert.equal(counts.backpackDelete, 0);
  assert.equal(counts.backpackUpdate, 0);
  assert.equal(counts.equippedDelete, 0);
});

test("consumeAnyBackpackItemsInTransaction은 가치 오름차순 소모와 O(1) 배치 삭제·갱신을 수행한다", async () => {
  const counts = { findMany: 0, del: 0, upd: 0 };
  const updatedValues: unknown[] = [];
  const tx = {
    query: {
      raidInventoryItems: {
        findMany: async () => {
          counts.findMany++;
          return [];
        },
      },
    },
    delete: (table: unknown) => ({
      where: async () => {
        if (table === raidInventoryItems) counts.del++;
      },
    }),
    update: (table: unknown) => ({
      set: (values: unknown) => ({
        where: async () => {
          if (table === raidInventoryItems) {
            counts.upd++;
            updatedValues.push(values);
          }
        },
      }),
    }),
  } as unknown as TransactionClient;

  // 가치 5(1개) + 가치 10(2개) 완전 소모(단일 DELETE) + 가치 20(4개 중 2개) 부분 소모(단일 UPDATE)
  await consumeAnyBackpackItemsInTransaction(tx, "char-1", 5, [
    { id: "bp-high", slotIndex: 0, quantity: 4, weaponMaster: { value: 20 } },
    { id: "bp-low", slotIndex: 2, quantity: 1, weaponMaster: { value: 5 } },
    { id: "bp-mid", slotIndex: 1, quantity: 2, weaponMaster: { value: 10 } },
  ]);

  assert.equal(counts.findMany, 0);
  assert.equal(counts.del, 1);
  assert.equal(counts.upd, 1);
  assert.deepEqual(updatedValues, [{ quantity: 2 }]);

  // 수량 부족 시 쓰기 0회로 409 오류
  counts.del = 0;
  counts.upd = 0;
  await assert.rejects(
    () =>
      consumeAnyBackpackItemsInTransaction(tx, "char-1", 10, [
        { id: "bp-1", slotIndex: 0, quantity: 2, weaponMaster: { value: 5 } },
      ]),
    (error: unknown) =>
      error instanceof InventoryError && error.statusCode === 409,
  );
  assert.equal(counts.del, 0);
  assert.equal(counts.upd, 0);
});

test("executeRaidLootAction의 5개 분기는 중복 인벤토리 조회 없이 정확한 weight를 계산·저장한다", async (t) => {
  const catalogLoot =
    ALL_CATALOG_ITEMS.find((item) => item.weight === 2) ??
    ALL_CATALOG_ITEMS[0]!;
  const heavyLoot =
    ALL_CATALOG_ITEMS.find((item) => item.weight >= 8) ?? ALL_CATALOG_ITEMS[0]!;

  async function runLootScenario(
    actionInput: Parameters<typeof executeRaidLootAction>[3],
    options: {
      characterWeight?: number;
      maxWeight?: number;
      equipment?: {
        id: string;
        weaponMasterId: string;
        slotIndex: number;
        weaponMaster: {
          id: string;
          name: string;
          weight: number;
          value: number;
        };
      }[];
      inventory?: {
        id: string;
        weaponMasterId: string;
        slotIndex: number;
        quantity: number;
        weaponMaster: {
          id: string;
          name: string;
          weight: number;
          value: number;
        };
      }[];
      pendingLoot?: {
        id: string;
        weaponMasterId: string;
        name: string;
        weight: number;
        value: number;
        iconKey: string;
        quantity: number;
        source: "BUILDING";
      }[];
    } = {},
  ) {
    const database = createTestDb();
    t.after(() => closeDb(database));

    const activeRaid = createBaseRaid({
      encounterTravel: {
        visitedEdges: [],
        remainingDistance: 0,
        lootedBuildingIds: [],
        districtLootCounts: {},
        usedCraftBuildingIds: [],
        buildingEvents: {},
        completedEventIds: [],
        pendingLoot: options.pendingLoot ?? [],
        searchableBuildingIds: [],
        discoveredBuildingIds: [],
        scannedNodeIds: [0],
        combatRecords: [],
        missionRecovered: false,
      },
    });
    const baseChar = {
      ...createBaseCharacter(activeRaid),
      weight: options.characterWeight ?? 10,
      maxWeight: options.maxWeight ?? 50,
    };

    const counts = {
      characterWeaponsFindMany: 0,
      raidInventoryItemsFindMany: 0,
    };
    let persistedWeight: number | undefined;
    const equipState = [...(options.equipment ?? [])];
    const invState = [...(options.inventory ?? [])];
    const lootByWeaponId = new Map(
      (options.pendingLoot ?? []).map((item) => [item.weaponMasterId, item]),
    );

    const mockTx = {
      execute: async () => [],
      query: {
        characters: {
          findFirst: async () => baseChar,
        },
        raidCommands: {
          findFirst: async () => null,
        },
        characterWeapons: {
          findMany: async () => {
            counts.characterWeaponsFindMany++;
            return [...equipState];
          },
        },
        raidInventoryItems: {
          findMany: async () => {
            counts.raidInventoryItemsFindMany++;
            return [...invState];
          },
        },
        weaponMasters: {
          findMany: async () => [],
        },
      },
      insert: (table: unknown) => ({
        values: (vals: unknown) => {
          if (table === weaponMasters) {
            return { onConflictDoNothing: async () => [] };
          }
          if (table === raidInventoryItems) {
            const rows = Array.isArray(vals) ? vals : [vals];
            for (const row of rows as {
              weaponMasterId: string;
              slotIndex: number;
              quantity: number;
            }[]) {
              const meta = lootByWeaponId.get(row.weaponMasterId);
              invState.push({
                id: `inv-inserted-${invState.length}`,
                weaponMasterId: row.weaponMasterId,
                slotIndex: row.slotIndex,
                quantity: row.quantity,
                weaponMaster: {
                  id: row.weaponMasterId,
                  name: meta?.name ?? row.weaponMasterId,
                  weight: meta?.weight ?? 0,
                  value: meta?.value ?? 0,
                },
              });
            }
          }
          return Promise.resolve([]);
        },
      }),
      update: (table: unknown) => ({
        set: (values: Record<string, unknown>) => ({
          where: () => {
            if (table === raidSessions) {
              return {
                returning: async () => [
                  { ...activeRaid, version: activeRaid.version + 1 },
                ],
              };
            }
            if (table === characters && typeof values.weight === "number") {
              persistedWeight = values.weight;
            }
            return Promise.resolve([]);
          },
        }),
      }),
      delete: () => ({
        where: async () => [],
      }),
    };

    Reflect.set(database.query.raidCommands, "findFirst", async () => null);
    Reflect.set(
      database,
      "transaction",
      async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
    );

    const result = await executeRaidLootAction(
      database,
      "user-1",
      "char-1",
      actionInput,
    );
    return { result, counts, persistedWeight };
  }

  const baseReq = {
    raidId: "11111111-1111-4111-8111-111111111111",
    expectedVersion: 3,
    requestId: "99999999-9999-4999-8999-999999999999",
  };
  const sampleEquip = [
    {
      id: "eq-0",
      weaponMasterId: "wpn-1",
      slotIndex: 0,
      weaponMaster: { id: "wpn-1", name: "권총", weight: 4, value: 50 },
    },
  ];
  const sampleInv = [
    {
      id: "inv-0",
      weaponMasterId: "bp-1",
      slotIndex: 0,
      quantity: 2,
      weaponMaster: { id: "bp-1", name: "붕대", weight: 3, value: 10 },
    },
  ];

  // 1) ABANDON_ALL: 초기 스냅샷 1회만 조회해 characterSnapshot 반환
  const abandon = await runLootScenario(
    { ...baseReq, action: "ABANDON_ALL" },
    {
      characterWeight: 10,
      equipment: sampleEquip,
      inventory: sampleInv,
      pendingLoot: [
        {
          id: "loot-1",
          weaponMasterId: catalogLoot.id,
          name: catalogLoot.name,
          weight: catalogLoot.weight,
          value: catalogLoot.value,
          iconKey: catalogLoot.iconKey,
          quantity: 1,
          source: "BUILDING",
        },
      ],
    },
  );
  assert.equal(abandon.counts.characterWeaponsFindMany, 1);
  assert.equal(abandon.counts.raidInventoryItemsFindMany, 1);
  assert.equal(abandon.result.weight, 10);
  assert.equal(abandon.result.characterSnapshot?.weight, 10);

  // 2) CLAIM_ITEM: 초기 스냅샷 1회 + 적재 후 최종 characterSnapshot 1회 (putInBackpack 재조회 없음)
  const claimOne = await runLootScenario(
    { ...baseReq, action: "CLAIM_ITEM", lootId: "loot-1" },
    {
      equipment: sampleEquip,
      inventory: sampleInv,
      pendingLoot: [
        {
          id: "loot-1",
          weaponMasterId: catalogLoot.id,
          name: catalogLoot.name,
          weight: catalogLoot.weight,
          value: catalogLoot.value,
          iconKey: catalogLoot.iconKey,
          quantity: 2,
          source: "BUILDING",
        },
      ],
    },
  );
  assert.equal(claimOne.counts.characterWeaponsFindMany, 2);
  assert.equal(claimOne.counts.raidInventoryItemsFindMany, 2);
  assert.equal(claimOne.result.weight, 10 + catalogLoot.weight * 2);
  assert.equal(claimOne.persistedWeight, 10 + catalogLoot.weight * 2);
  assert.equal(
    claimOne.result.characterSnapshot?.weight,
    10 + catalogLoot.weight * 2,
  );

  // 3) CLAIM_ALL: 초기 스냅샷 1회 + 적재 후 최종 characterSnapshot 1회 (putManyInBackpack 재조회 없음)
  const claimAll = await runLootScenario(
    { ...baseReq, action: "CLAIM_ALL" },
    {
      equipment: sampleEquip,
      inventory: sampleInv,
      maxWeight: 10 + catalogLoot.weight,
      pendingLoot: [
        {
          id: "loot-1",
          weaponMasterId: catalogLoot.id,
          name: catalogLoot.name,
          weight: catalogLoot.weight,
          value: catalogLoot.value,
          iconKey: catalogLoot.iconKey,
          quantity: 1,
          source: "BUILDING",
        },
        {
          id: "loot-2",
          weaponMasterId: heavyLoot.id,
          name: heavyLoot.name,
          weight: heavyLoot.weight,
          value: heavyLoot.value,
          iconKey: heavyLoot.iconKey,
          quantity: 1,
          source: "BUILDING",
        },
      ],
    },
  );
  assert.equal(claimAll.counts.characterWeaponsFindMany, 2);
  assert.equal(claimAll.counts.raidInventoryItemsFindMany, 2);
  assert.equal(claimAll.result.weight, 10 + catalogLoot.weight);
  assert.equal(claimAll.persistedWeight, 10 + catalogLoot.weight);
  assert.equal(
    claimAll.result.characterSnapshot?.weight,
    10 + catalogLoot.weight,
  );

  // 4) DISCARD_EQUIPMENT: 스냅샷 1회, 장비 무게 차감 및 인메모리 characterSnapshot 반환
  const discardEquip = await runLootScenario(
    { ...baseReq, action: "DISCARD_EQUIPMENT", equipmentSlotIndex: 0 },
    { equipment: sampleEquip, inventory: sampleInv },
  );
  assert.equal(discardEquip.counts.characterWeaponsFindMany, 1);
  assert.equal(discardEquip.counts.raidInventoryItemsFindMany, 1);
  assert.equal(discardEquip.result.weight, 6);
  assert.equal(discardEquip.persistedWeight, 6);
  assert.equal(discardEquip.result.characterSnapshot?.equipment.length, 0);

  // 5) DISCARD_BACKPACK: 스냅샷 1회, 배낭 1개 무게 차감 및 인메모리 characterSnapshot 반환
  const discardBp = await runLootScenario(
    { ...baseReq, action: "DISCARD_BACKPACK", backpackSlotIndex: 0 },
    { equipment: sampleEquip, inventory: sampleInv },
  );
  assert.equal(discardBp.counts.characterWeaponsFindMany, 1);
  assert.equal(discardBp.counts.raidInventoryItemsFindMany, 1);
  assert.equal(discardBp.result.weight, 7);
  assert.equal(discardBp.persistedWeight, 7);
  assert.equal(discardBp.result.characterSnapshot?.inventory[0]?.quantity, 1);

  const lootOf = (id: string, item: typeof catalogLoot, quantity = 1) => ({
    id,
    weaponMasterId: item.id,
    name: item.name,
    weight: item.weight,
    value: item.value,
    iconKey: item.iconKey,
    quantity,
    source: "BUILDING" as const,
  });
  const twoLoot = {
    equipment: sampleEquip,
    inventory: sampleInv,
    pendingLoot: [lootOf("loot-1", catalogLoot), lootOf("loot-2", heavyLoot)],
  };

  // 6) CLAIM_SELECTED: 고른 전리품만 배낭에 넣는다
  const claimSelected = await runLootScenario(
    { ...baseReq, action: "CLAIM_SELECTED", lootIds: ["loot-1"] },
    twoLoot,
  );
  assert.equal(claimSelected.result.weight, 10 + catalogLoot.weight);
  assert.deepEqual(
    claimSelected.result.claimedItems?.map((item) => item.weaponMasterId),
    [catalogLoot.id],
  );
  assert.match(claimSelected.result.message, /1개 두고 감/);

  // 고른 것 중 하나라도 무게를 넘거나 이미 없으면 전부 거절한다
  await assert.rejects(
    runLootScenario(
      { ...baseReq, action: "CLAIM_SELECTED", lootIds: ["loot-1", "loot-2"] },
      { ...twoLoot, maxWeight: 10 + catalogLoot.weight },
    ),
    /중량 한도/,
  );
  await assert.rejects(
    runLootScenario(
      { ...baseReq, action: "CLAIM_SELECTED", lootIds: ["loot-1", "gone"] },
      twoLoot,
    ),
    /찾을 수 없습니다/,
  );
  await assert.rejects(
    runLootScenario({ ...baseReq, action: "CLAIM_SELECTED" }, twoLoot),
    /ID가 필요합니다/,
  );

  // 7) DROP_ITEM: 가방 묶음은 통째로, 장비는 1개를 내려놓는다
  const dropBp = await runLootScenario(
    { ...baseReq, action: "DROP_ITEM", backpackSlotIndex: 0 },
    { equipment: sampleEquip, inventory: sampleInv },
  );
  assert.equal(dropBp.result.weight, 4);
  assert.equal(dropBp.persistedWeight, 4);
  assert.equal(dropBp.result.characterSnapshot?.inventory.length, 0);
  assert.equal(dropBp.result.characterSnapshot?.equipment.length, 1);
  const dropEq = await runLootScenario(
    { ...baseReq, action: "DROP_ITEM", equipmentSlotIndex: 0 },
    { equipment: sampleEquip, inventory: sampleInv },
  );
  assert.equal(dropEq.result.weight, 6);
  assert.equal(dropEq.result.characterSnapshot?.equipment.length, 0);
  assert.equal(dropEq.result.characterSnapshot?.inventory.length, 1);
  await assert.rejects(
    runLootScenario(
      { ...baseReq, action: "DROP_ITEM", backpackSlotIndex: 5 },
      { equipment: sampleEquip, inventory: sampleInv },
    ),
    /내려놓을 아이템이 없습니다/,
  );
  await assert.rejects(
    runLootScenario(
      {
        ...baseReq,
        action: "DROP_ITEM",
        backpackSlotIndex: 0,
        equipmentSlotIndex: 0,
      },
      { equipment: sampleEquip, inventory: sampleInv },
    ),
    /슬롯 하나가 필요합니다/,
  );
});

test("건물 CRAFT 경로는 스냅샷 재사용·재료 소모 배치 쓰기와 최신 characterSnapshot을 반환한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const recipe = CRAFTING_RECIPES[0]!;
  const resultItem = getCatalogItemById(recipe.resultEquipmentId)!;
  const baseItem = ALL_CATALOG_ITEMS.find((item) =>
    matchesRecipeBase(recipe, item),
  )!;
  const craftBuilding = mapData.buildings.find(
    (b) =>
      b.category === recipe.buildingCategory &&
      resolveBuildingMaxCraftTier({
        coordinates: b.coordinates,
        category: recipe.buildingCategory,
      }) >= recipe.tier,
  )!;

  // 레시피 재료 태그 조건을 충족하는 재료 ID 목록 선택
  const chosenMaterialIds: string[] = [];
  for (const tag of recipe.materialSlots) {
    const mat = CRAFTING_MATERIALS.find((m) =>
      (m.craftTags ?? []).includes(tag),
    )!;
    chosenMaterialIds.push(mat.id);
  }
  const chosenMaterials = chosenMaterialIds.map(
    (id) => getCatalogItemById(id)!,
  );

  const typedBuilding = craftBuilding as unknown as MapBuilding;
  const pinnedEvent = resolveBuildingIntroEvent(
    typedBuilding,
    getBuildingDistrict(typedBuilding),
    [],
    { isUnarmed: false, isSearchable: true },
  );
  const activeRaid = createBaseRaid({
    currentNodeId: craftBuilding.roadNodeId,
    currentBuildingId: craftBuilding.id,
    encounterTravel: {
      visitedEdges: [],
      remainingDistance: 0,
      lootedBuildingIds: [],
      districtLootCounts: {},
      usedCraftBuildingIds: [],
      buildingEvents: {
        [String(craftBuilding.id)]: {
          eventId: pinnedEvent.id,
          stage: "INTRO",
          text: pinnedEvent.introText,
        },
      },
      completedEventIds: [],
      pendingLoot: [],
      searchableBuildingIds: [],
      discoveredBuildingIds: [],
      scannedNodeIds: [0],
      combatRecords: [],
      missionRecovered: false,
    },
  });
  const baseChar = {
    ...createBaseCharacter(activeRaid),
    fatigue: 100,
    maxWeight: 100,
  };

  const counts = {
    characterWeaponsFindMany: 0,
    raidInventoryItemsFindMany: 0,
    backpackDelete: 0,
    backpackUpdate: 0,
    backpackInsert: 0,
  };
  let persistedWeight: number | undefined;

  // 기반 장비와 재료를 모두 배낭의 여러 슬롯에 배치해 putInBackpack 스냅샷 재사용 + 배치 소모를 함께 검증
  const keptRow = {
    id: "bp-extra",
    characterId: "char-1",
    weaponMasterId: "keep-item",
    slotIndex: 10,
    quantity: 2,
    weaponMaster: {
      id: "keep-item",
      name: "보존 물품",
      weight: 3,
      value: 10,
    },
  };
  let backpackRows: {
    id: string;
    characterId: string;
    weaponMasterId: string;
    slotIndex: number;
    quantity: number;
    weaponMaster: { id: string; name: string; weight: number; value: number };
  }[] = [
    {
      id: "bp-base",
      characterId: "char-1",
      weaponMasterId: baseItem.id,
      slotIndex: 0,
      quantity: 1,
      weaponMaster: baseItem,
    },
    ...chosenMaterials.map((mat, idx) => ({
      id: `bp-mat-${idx}`,
      characterId: "char-1",
      weaponMasterId: mat.id,
      slotIndex: idx + 1,
      quantity: 1,
      weaponMaster: mat,
    })),
    keptRow,
  ];

  const mockTx = {
    execute: async () => [],
    query: {
      characters: {
        findFirst: async () => baseChar,
      },
      raidCommands: {
        findFirst: async () => null,
      },
      characterWeapons: {
        findMany: async () => {
          counts.characterWeaponsFindMany++;
          return [];
        },
      },
      raidInventoryItems: {
        findMany: async () => {
          counts.raidInventoryItemsFindMany++;
          return [...backpackRows];
        },
      },
    },
    insert: (table: unknown) => ({
      values: (vals: unknown) => {
        if (table === weaponMasters) {
          return { onConflictDoNothing: async () => [] };
        }
        if (table === raidInventoryItems) {
          counts.backpackInsert++;
          const rows = Array.isArray(vals) ? vals : [vals];
          for (const row of rows as {
            characterId: string;
            weaponMasterId: string;
            slotIndex: number;
            quantity: number;
          }[]) {
            backpackRows.push({
              id: `bp-crafted-${backpackRows.length}`,
              characterId: row.characterId,
              weaponMasterId: row.weaponMasterId,
              slotIndex: row.slotIndex,
              quantity: row.quantity,
              weaponMaster: resultItem,
            });
          }
        }
        return Promise.resolve([]);
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          if (table === raidSessions) {
            return {
              returning: async () => [
                { ...activeRaid, version: activeRaid.version + 1 },
              ],
            };
          }
          if (table === raidInventoryItems) {
            counts.backpackUpdate++;
          }
          if (table === characters && typeof values.weight === "number") {
            persistedWeight = values.weight;
          }
          return Promise.resolve([]);
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === raidInventoryItems) {
          counts.backpackDelete++;
          backpackRows = [keptRow];
        }
      },
    }),
  };

  Reflect.set(database.query.raidCommands, "findFirst", async () => null);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  const craftResult = await executeRaidBuildingAction(
    database,
    "user-1",
    "char-1",
    {
      raidId: activeRaid.id,
      expectedVersion: activeRaid.version,
      requestId: "77777777-7777-4777-8777-777777777777",
      action: "CRAFT",
      recipeId: recipe.id,
      materialItemIds: chosenMaterialIds,
    },
  );

  assert.equal(craftResult.action, "CRAFT");
  assert.equal(craftResult.craftedItem?.weaponMasterId, resultItem.id);
  // 초기 스냅샷 1회 + 조합 후 최종 characterSnapshot 1회 (소모 헬퍼·putInBackpack 재조회 0회)
  assert.equal(counts.characterWeaponsFindMany, 2);
  assert.equal(counts.raidInventoryItemsFindMany, 2);
  // 다중 슬롯(기반 장비 + 재료들) 삭제가 단일 배치 DELETE 1회로 실행된다
  assert.equal(counts.backpackDelete, 1);
  assert.equal(counts.backpackUpdate, 0);
  assert.equal(counts.backpackInsert, 1);
  // 최종 중량 = 보존 물품(3*2=6) + 완성품 중량
  assert.equal(persistedWeight, 6 + resultItem.weight);
  assert.equal(craftResult.characterSnapshot?.weight, 6 + resultItem.weight);
});

test("useRaidConsumable은 비소모품 아이템에 대해 DB 수량 차감/삭제 전에 InventoryError를 발생시킨다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const activeRaid = createBaseRaid();
  const character = createBaseCharacter(activeRaid);

  let updateCalls = 0;
  let deleteCalls = 0;

  const mockTx = {
    execute: async () => [{ id: "char-1" }],
    query: {
      characters: {
        findFirst: async () => character,
      },
      raidCommands: {
        findFirst: async () => undefined,
      },
      raidInventoryItems: {
        findFirst: async () => ({
          id: "inv-wpn",
          characterId: "char-1",
          weaponMasterId: "wpn-1",
          slotIndex: 0,
          quantity: 1,
          weaponMaster: {
            id: "wpn-1",
            name: "철 파이프",
            weight: 2,
            value: 30,
            effect: { kind: "EQUIPMENT" },
          },
        }),
        findMany: async () => [],
      },
      characterWeapons: {
        findMany: async () => [],
      },
    },
    update: () => {
      updateCalls += 1;
      return {
        set: () => ({
          where: () =>
            Object.assign(Promise.resolve(undefined), {
              returning: async () => [],
            }),
        }),
      };
    },
    delete: () => {
      deleteCalls += 1;
      return {
        where: async () => {},
      };
    },
    insert: () => ({
      values: async () => {},
    }),
  };

  Reflect.set(database.query.raidCommands, "findFirst", async () => undefined);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  await assert.rejects(
    () =>
      useRaidConsumable(database, "user-1", "char-1", {
        raidId: activeRaid.id,
        expectedVersion: activeRaid.version,
        requestId: "88888888-8888-4888-8888-888888888881",
        slotIndex: 0,
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.message === "Item is not consumable",
  );
  assert.equal(updateCalls, 0);
  assert.equal(deleteCalls, 0);
});

test("useRaidConsumable은 useMinutes > 0 경로에서 시간 진행·FOOD 버프·characters 갱신을 함께 반영한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const activeRaid = createBaseRaid({ time: 25 });
  const character = { ...createBaseCharacter(activeRaid), weapons: [] };

  const characterUpdates: Record<string, unknown>[] = [];
  let backpackUpdateCalls = 0;
  let backpackDeleteCalls = 0;

  const mockTx = {
    execute: async () => [{ id: "char-1" }],
    query: {
      characters: {
        findFirst: async () => character,
      },
      raidCommands: {
        findFirst: async () => undefined,
      },
      raidInventoryItems: {
        findFirst: async () => ({
          id: "inv-food",
          characterId: "char-1",
          weaponMasterId: "ration-1",
          slotIndex: 0,
          quantity: 2,
          weaponMaster: {
            id: "ration-1",
            name: "전투식량",
            weight: 1,
            value: 40,
            effect: {
              consumable: {
                category: "FOOD",
                hpRestore: 20,
                fatigueRestore: 15,
                useMinutes: 10,
                buff: { maxHpBonus: 10 },
              },
            },
          },
        }),
        findMany: async () => [
          { quantity: 1, weaponMaster: { weight: 1, value: 40 } },
        ],
      },
      characterWeapons: {
        findMany: async () => [{ weaponMaster: { weight: 2, value: 100 } }],
      },
      ghostRecords: {
        findMany: async () => [],
      },
      questProgresses: {
        findMany: async () => [],
      },
    },
    select: () => ({
      from: () => ({
        where: () =>
          Object.assign(Promise.resolve([]), {
            orderBy: () =>
              Object.assign(Promise.resolve([]), {
                limit: async () => [],
              }),
            limit: async () => [],
          }),
      }),
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === raidInventoryItems) {
          backpackDeleteCalls += 1;
        }
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          if (table === raidInventoryItems) {
            backpackUpdateCalls += 1;
          }
          if (table === characters) {
            characterUpdates.push(values);
          }
          const updated = {
            ...activeRaid,
            ...values,
            version: activeRaid.version + 1,
          };
          return Object.assign(Promise.resolve(undefined), {
            returning: async () => (table === raidSessions ? [updated] : []),
          });
        },
      }),
    }),
    insert: () => ({
      values: () =>
        Object.assign(Promise.resolve(undefined), {
          onConflictDoNothing: async () => {},
        }),
    }),
  };

  Reflect.set(database.query.raidCommands, "findFirst", async () => undefined);
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  const result = await useRaidConsumable(database, "user-1", "char-1", {
    raidId: activeRaid.id,
    expectedVersion: activeRaid.version,
    requestId: "88888888-8888-4888-8888-888888888882",
    slotIndex: 0,
  });

  assert.equal(result.status, "success");
  assert.equal(result.encounterTriggered, false);
  assert.equal(result.hp, 80);
  assert.equal(result.fatigue, 65);
  assert.equal(result.weight, 3);
  assert.equal(result.time, 35);
  assert.deepEqual(result.activeFoodBuff, {
    id: "ration-1",
    name: "전투식량",
    maxHpBonus: 10,
  });
  assert.ok(Array.isArray(result.noiseSignals));
  assert.equal(backpackUpdateCalls, 1);
  assert.equal(backpackDeleteCalls, 0);
  assert.deepEqual(characterUpdates[0], {
    hp: 80,
    fatigue: 65,
    weight: 3,
    time: 35,
    activeFoodBuff: {
      id: "ration-1",
      name: "전투식량",
      maxHpBonus: 10,
    },
  });
});

test("decideRaidBattle의 RETREAT 분기는 피로도 차감·레이드 시간 증가·체크포인트 스태미나 유지·returnNodeId 복귀를 수행한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const unsettled: UnsettledPendingRetreat = {
    ...createUnsettledRetreat({ ready: true }),
    hp: 42,
    stamina: 37,
    returnNodeId: 12,
    returnBuildingId: 5,
  };
  const activeRaid = createBaseRaid({
    currentNodeId: 20,
    currentBuildingId: null,
    time: 40,
    pendingRetreat: unsettled,
  });
  const baseCharacter = {
    ...createBaseCharacter(activeRaid),
    fatigue: 30,
    stamina: 80,
    maxStamina: 100,
  };

  const characterUpdates: Record<string, unknown>[] = [];
  const raidUpdates: Record<string, unknown>[] = [];

  const mockTx = {
    execute: async () => [{ id: "char-1" }],
    query: {
      characters: {
        findFirst: async () => baseCharacter,
      },
      raidSessions: {
        findFirst: async () => activeRaid,
      },
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (table === characters) {
            characterUpdates.push(values);
          }
          if (table === raidSessions) {
            raidUpdates.push(values);
          }
        },
      }),
    }),
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  const result = await decideRaidBattle(
    database,
    "user-1",
    "char-1",
    activeRaid.id,
    unsettled.id,
    "RETREAT",
  );

  assert.ok("resolution" in result && result.resolution);
  assert.equal(result.resolution.decision, "RETREAT");
  assert.equal(result.resolution.hp, 42);
  assert.equal(result.resolution.stamina, 37);
  assert.equal(
    result.resolution.fatigue,
    30 - FATIGUE_RULES.retreatFatigueCost,
  );
  assert.equal(result.resolution.raid.currentNodeId, 12);
  assert.equal(result.resolution.raid.currentBuildingId, 5);
  assert.equal(
    result.resolution.raid.time,
    40 + gameRules.travel.retreatActionMinutes,
  );

  assert.equal(characterUpdates.length, 1);
  assert.deepEqual(characterUpdates[0], {
    hp: 42,
    stamina: 37,
    fatigue: 30 - FATIGUE_RULES.retreatFatigueCost,
    currentNodeId: 12,
  });

  assert.equal(raidUpdates.length, 1);
  assert.equal(raidUpdates[0]?.currentNodeId, 12);
  assert.equal(raidUpdates[0]?.currentBuildingId, 5);
  assert.equal(
    raidUpdates[0]?.time,
    40 + gameRules.travel.retreatActionMinutes,
  );
});

test("startRaid는 활성 레이드 복귀 시 트랜잭션·User/Character 행 락 없이 응답하고 레거시 미저장 ghostRoster를 1회 영속화한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  let transactionCalls = 0;
  let executeCalls = 0;
  const raidSessionUpdates: Array<Record<string, unknown>> = [];

  Reflect.set(database, "transaction", async () => {
    transactionCalls += 1;
    throw new Error("Active raid resume must not open a transaction");
  });
  Reflect.set(database, "execute", async () => {
    executeCalls += 1;
    throw new Error("Active raid resume must not execute row lock SQL");
  });

  // 1) 이미 ghostRoster가 저장된 활성 레이드 복귀 -> 0락, 0업데이트
  const savedActiveRaid = createBaseRaid({
    time: 0,
    currentNodeId: 0,
    entryNodeId: 0,
    ghostRoster: { tracks: [], defeatedCharacterIds: [] },
  });
  Reflect.set(database.query.characters, "findFirst", async () =>
    createBaseCharacter(savedActiveRaid),
  );
  Reflect.set(database, "select", () => ({
    from: () => ({
      where: () => ({
        orderBy: () =>
          Object.assign(Promise.resolve([]), {
            limit: async () => [],
          }),
      }),
    }),
  }));
  Reflect.set(database, "update", (table: unknown) => ({
    set: (values: Record<string, unknown>) => ({
      where: async () => {
        if (table === raidSessions) {
          raidSessionUpdates.push(values);
        }
      },
    }),
  }));

  const resumedSaved = await startRaid(database, "user-1", "char-1");
  assert.equal(resumedSaved.status, "success");
  assert.equal(resumedSaved.isRaiding, true);
  assert.equal(resumedSaved.raid.id, savedActiveRaid.id);
  assert.ok(Array.isArray(resumedSaved.noiseSignals));
  assert.equal(transactionCalls, 0);
  assert.equal(executeCalls, 0);
  assert.equal(raidSessionUpdates.length, 0);

  // 2) 레거시 미저장 세션(!ghostRoster && time === 0) 복귀 -> 0락, 조건부 1회 영속화
  const legacyActiveRaid = createBaseRaid({
    version: 0,
    time: 0,
    currentNodeId: 0,
    entryNodeId: 0,
    ghostRoster: null,
  });
  Reflect.set(database.query.characters, "findFirst", async () =>
    createBaseCharacter(legacyActiveRaid),
  );

  const resumedLegacy = await startRaid(database, "user-1", "char-1");
  assert.equal(resumedLegacy.status, "success");
  assert.equal(resumedLegacy.raid.id, legacyActiveRaid.id);
  assert.equal(transactionCalls, 0);
  assert.equal(executeCalls, 0);
  assert.equal(raidSessionUpdates.length, 1);
  assert.deepEqual(raidSessionUpdates[0]?.ghostRoster, {
    tracks: [],
    defeatedCharacterIds: [],
  });
});

test("startRaid는 락 외부에서 ghostRoster를 사전 초기화해 단일 INSERT로 저장하고 트랜잭션 내부 GhostSnapshot 조회는 0회다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  let inTransaction = false;
  let ghostSelectOutsideTx = 0;
  let ghostSelectInsideTx = 0;
  let ghostSelectAfterTx = 0;
  let txCompleted = false;
  const insertedRaidValues: Array<Record<string, unknown>> = [];
  const lockStatements: string[] = [];

  const nearbyEntry = new Set(
    nodesCloserThan(0, gameRules.ghost.minimumEntryDistance),
  );
  const farNodeId = mapData.nodes.findIndex(
    (_, index) => !nearbyEntry.has(String(index)),
  );
  assert.ok(farNodeId > 0);
  const pgDialect = new PgDialect();
  const candidateCreatedAt = new Date("2026-01-01T00:00:00.000Z");
  const candidateRaidId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const candidateCharId = "ghost-char-1";
  const candidateSteps = [
    {
      id: "snap-0",
      raidId: candidateRaidId,
      characterId: candidateCharId,
      nodeId: String(farNodeId),
      time: 0,
      createdAt: candidateCreatedAt,
    },
    {
      id: "snap-1",
      raidId: candidateRaidId,
      characterId: candidateCharId,
      nodeId: String(farNodeId),
      time: 100,
      createdAt: candidateCreatedAt,
    },
  ];

  let outsideSelectIndex = 0;
  const makeSelect = (isTx: boolean) => (fields: Record<string, unknown>) => ({
    from: (table: unknown) => ({
      where: () => ({
        orderBy: () => {
          const isGhostTable = table === ghostSnapshots;
          if (isGhostTable) {
            if (isTx || inTransaction) {
              ghostSelectInsideTx += 1;
            } else if (txCompleted) {
              ghostSelectAfterTx += 1;
            } else {
              ghostSelectOutsideTx += 1;
            }
          }
          const isLeadQuery = !("time" in fields);
          const rows = isGhostTable
            ? isLeadQuery
              ? outsideSelectIndex++ === 0
                ? [
                    {
                      id: candidateSteps[0]!.id,
                      raidId: candidateRaidId,
                      characterId: candidateCharId,
                      createdAt: candidateCreatedAt,
                    },
                  ]
                : []
              : candidateSteps
            : [];
          return Object.assign(Promise.resolve(rows), {
            limit: async () => rows,
          });
        },
      }),
    }),
  });

  const idleChar = createBaseCharacter(null);
  Reflect.set(database.query.characters, "findFirst", async () => idleChar);
  Reflect.set(database.query.characterWeapons, "findMany", async () => [
    { weaponMaster: { weight: 3, value: 350 } },
  ]);
  Reflect.set(database.query.raidInventoryItems, "findMany", async () => []);
  Reflect.set(database, "select", makeSelect(false));

  const mockTx = {
    execute: async (query: Parameters<PgDialect["sqlToQuery"]>[0]) => {
      const sqlText = pgDialect.sqlToQuery(query).sql;
      if (sqlText.includes('"User"')) lockStatements.push("User");
      if (sqlText.includes('"Character"')) lockStatements.push("Character");
      return [];
    },
    query: {
      characters: {
        findFirst: async () => ({
          ...idleChar,
          variant: null,
          weapons: [],
        }),
        findMany: async () => [],
      },
      users: {
        findFirst: async () => ({
          id: "user-1",
          selectedCharacterId: "char-1",
        }),
      },
      characterWeapons: {
        findMany: async () => [{ weaponMaster: { weight: 3, value: 350 } }],
      },
      raidInventoryItems: {
        findMany: async () => [],
      },
    },
    select: makeSelect(true),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === raidSessions) {
          insertedRaidValues.push(values);
          const created = createBaseRaid({
            id: String(values.id),
            version: 0,
            entryNodeId: Number(values.entryNodeId),
            currentNodeId: Number(values.currentNodeId),
            time: Number(values.time),
            ghostRoster: values.ghostRoster,
            encounterTravel: values.encounterTravel,
          });
          return {
            returning: async () => [created],
          };
        }
        return Object.assign(Promise.resolve(undefined), {
          onConflictDoNothing: async () => {},
        });
      },
    }),
    update: () => ({
      set: () => ({
        where: async () => {},
      }),
    }),
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      inTransaction = true;
      try {
        return await cb(mockTx);
      } finally {
        inTransaction = false;
        txCompleted = true;
      }
    },
  );

  const started = await startRaid(database, "user-1", "char-1");
  assert.equal(started.status, "success");
  assert.equal(started.raid.time, 100);
  assert.deepEqual(lockStatements, ["User", "Character"]);
  assert.equal(ghostSelectInsideTx, 0);
  assert.ok(ghostSelectOutsideTx >= 1);
  assert.equal(ghostSelectAfterTx, 0);
  assert.equal(insertedRaidValues.length, 1);
  assert.ok(insertedRaidValues[0]?.ghostRoster !== null);
  assert.ok(insertedRaidValues[0]?.ghostRoster !== undefined);

  // initialTime > 0 직후 getRaidNoiseSignals가 동일한 noiseSignals를 반환한다.
  const persistedRaid = createBaseRaid({
    id: started.raid.id,
    version: 0,
    entryNodeId: 0,
    currentNodeId: 0,
    time: 100,
    ghostRoster: insertedRaidValues[0]?.ghostRoster,
  });
  Reflect.set(database.query.characters, "findFirst", async () =>
    createBaseCharacter(persistedRaid),
  );
  Reflect.set(database, "select", () => ({
    from: () => ({
      where: () => ({
        orderBy: async () =>
          candidateSteps.map(({ id, raidId, nodeId, time }) => ({
            id,
            raidId,
            nodeId,
            time,
          })),
      }),
    }),
  }));

  const followUpNoise = await getRaidNoiseSignals(database, "user-1", "char-1");
  assert.deepEqual(followUpNoise.noiseSignals, started.noiseSignals);
});

test("startRaid 동시 경쟁에서 후속 요청은 트랜잭션 내부에서 활성 레이드만 반환해 즉시 락을 해제하고 외부에서 복귀 소음을 계산한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const idleChar = createBaseCharacter(null);
  const existingActiveRaid = createBaseRaid({
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    version: 0,
    entryNodeId: 0,
    currentNodeId: 0,
    time: 0,
    ghostRoster: { tracks: [], defeatedCharacterIds: [] },
  });

  let inTransaction = false;
  let ghostSelectInsideTx = 0;
  let txWriteCalls = 0;

  Reflect.set(database.query.characters, "findFirst", async () => idleChar);
  Reflect.set(database.query.characterWeapons, "findMany", async () => []);
  Reflect.set(database.query.raidInventoryItems, "findMany", async () => []);
  Reflect.set(database, "select", () => ({
    from: (table: unknown) => ({
      where: () => ({
        orderBy: () => {
          if (table === ghostSnapshots && inTransaction) {
            ghostSelectInsideTx += 1;
          }
          return Object.assign(Promise.resolve([]), {
            limit: async () => [],
          });
        },
      }),
    }),
  }));

  const mockTx = {
    execute: async () => [],
    query: {
      characters: {
        findFirst: async () => createBaseCharacter(existingActiveRaid),
      },
    },
    select: () => ({
      from: (table: unknown) => ({
        where: () => ({
          orderBy: () => {
            if (table === ghostSnapshots) {
              ghostSelectInsideTx += 1;
            }
            return Object.assign(Promise.resolve([]), {
              limit: async () => [],
            });
          },
        }),
      }),
    }),
    insert: () => {
      txWriteCalls += 1;
      throw new Error("Losing concurrent startRaid must not insert");
    },
    update: () => {
      txWriteCalls += 1;
      throw new Error("Losing concurrent startRaid must not update");
    },
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      inTransaction = true;
      try {
        return await cb(mockTx);
      } finally {
        inTransaction = false;
      }
    },
  );

  const result = await startRaid(database, "user-1", "char-1");
  assert.equal(result.status, "success");
  assert.equal(result.isRaiding, true);
  assert.equal(result.raid.id, existingActiveRaid.id);
  assert.equal(result.scannedBuildingIds, undefined);
  assert.equal(ghostSelectInsideTx, 0);
  assert.equal(txWriteCalls, 0);
});

test("신규 startRaid 후 getRaidNoiseSignals·path-risk M회·첫 navigateRaid에서 초기 후보 스캔은 1회만 실행되고 락 점유 시간에서 제외된다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const M = 5;
  const simulatedScanDelayMs = 120;
  const firstEdge = mapData.edges.find(
    (edge) => edge.source === 0 || edge.target === 0,
  );
  assert.ok(firstEdge);
  const nextNode = firstEdge.source === 0 ? firstEdge.target : firstEdge.source;

  let candidateLeadQueries = 0;
  let candidateLeadQueriesInsideTx = 0;
  let inStartTx = false;
  let startTxHoldMs = 0;
  const state: { persistedRaid: ReturnType<typeof createBaseRaid> | null } = {
    persistedRaid: null,
  };

  const idleChar = createBaseCharacter(null);

  const makeGhostSelect =
    (isStartTx: boolean) => (fields: Record<string, unknown>) => ({
      from: (table: unknown) => ({
        where: () => ({
          orderBy: () => {
            const isLead = table === ghostSnapshots && !("time" in fields);
            const execute = async () => {
              if (isLead) {
                candidateLeadQueries += 1;
                if (isStartTx || inStartTx) {
                  candidateLeadQueriesInsideTx += 1;
                }
                await new Promise((resolve) =>
                  setTimeout(resolve, simulatedScanDelayMs),
                );
              }
              return [];
            };
            return {
              limit: execute,
              then: (
                onFulfilled: (value: unknown[]) => unknown,
                onRejected?: (reason: unknown) => unknown,
              ) => execute().then(onFulfilled, onRejected),
            };
          },
        }),
      }),
    });

  Reflect.set(database.query.characters, "findFirst", async () =>
    state.persistedRaid ? createBaseCharacter(state.persistedRaid) : idleChar,
  );
  Reflect.set(database.query.characterWeapons, "findMany", async () => []);
  Reflect.set(database.query.raidInventoryItems, "findMany", async () => []);
  Reflect.set(database, "select", makeGhostSelect(false));

  const startMockTx = {
    execute: async () => [],
    query: {
      characters: {
        findFirst: async () => ({
          ...idleChar,
          variant: null,
          weapons: [],
        }),
        findMany: async () => [],
      },
      users: {
        findFirst: async () => ({
          id: "user-1",
          selectedCharacterId: "char-1",
        }),
      },
      characterWeapons: { findMany: async () => [] },
      raidInventoryItems: { findMany: async () => [] },
    },
    select: makeGhostSelect(true),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === raidSessions) {
          state.persistedRaid = createBaseRaid({
            id: String(values.id),
            version: 0,
            entryNodeId: 0,
            currentNodeId: 0,
            time: 0,
            ghostRoster: values.ghostRoster,
            encounterTravel: values.encounterTravel,
          });
          return {
            returning: async () => [state.persistedRaid],
          };
        }
        return Object.assign(Promise.resolve(undefined), {
          onConflictDoNothing: async () => {},
        });
      },
    }),
    update: () => ({
      set: () => ({
        where: async () => {},
      }),
    }),
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      const startTime = performance.now();
      inStartTx = true;
      try {
        return await cb(startMockTx);
      } finally {
        inStartTx = false;
        startTxHoldMs = performance.now() - startTime;
      }
    },
  );

  // 1) 신규 startRaid
  const started = await startRaid(database, "user-1", "char-1");
  assert.ok(state.persistedRaid);
  assert.deepEqual(state.persistedRaid.ghostRoster, {
    tracks: [],
    defeatedCharacterIds: [],
  });
  assert.equal(candidateLeadQueries, 1);
  assert.equal(candidateLeadQueriesInsideTx, 0);
  assert.ok(
    startTxHoldMs < simulatedScanDelayMs,
    `Expected tx hold (${startTxHoldMs.toFixed(2)}ms) < scan delay (${simulatedScanDelayMs}ms)`,
  );

  // 2) 직후 getRaidNoiseSignals -> tracker.initialize 재실행 없음 (0회)
  await getRaidNoiseSignals(database, "user-1", "char-1");
  assert.equal(candidateLeadQueries, 1);

  // 3) path-risk M회 호출 -> tracker.initialize 재실행 없음 (초기 스캔 0회 확인)
  // trackedCount를 채운 로스터로 교체해 preload 후보 재조회 없이 initialize 재호출 여부만 순수 검증한다.
  state.persistedRaid = createBaseRaid({
    ...state.persistedRaid,
    ghostRoster: {
      tracks: Array.from(
        { length: gameRules.ghost.trackedCount },
        (_, index) => ({
          sourceRaidId: `00000000-0000-4000-8000-0000000000${String(index + 1).padStart(2, "0")}`,
          characterId: `tracked-char-${index + 1}`,
          lastTime: 100_000,
          recordedThrough: new Date(0).toISOString(),
        }),
      ),
      defeatedCharacterIds: [],
    },
  });
  for (let i = 0; i < M; i++) {
    const risk = await getRaidPathRisks(database, "user-1", "char-1", [
      0,
      nextNode,
    ]);
    assert.equal(risk.raidId, started.raid.id);
  }
  assert.equal(candidateLeadQueries, 1);
});

test("고등급 로드아웃 startRaid는 210분 상한과 봉쇄 제외 초기 스캔·투입 시각 기준 고스트 초기화를 보장한다", async (t) => {
  const database = createTestDb();
  t.after(() => closeDb(database));

  const t2EntryNodeId = gameRules.entryNodeIds[0]!;
  const idleChar = createBaseCharacter(null);
  let insertedRaid: Record<string, unknown> | null = null;
  let leadQueriesOutsideTx = 0;
  let leadQueriesInsideTx = 0;
  let inTx = false;

  const makeSelect = (isTx: boolean) => (fields: Record<string, unknown>) => ({
    from: (table: unknown) => ({
      where: () => ({
        orderBy: () => {
          const isLead = table === ghostSnapshots && !("time" in fields);
          const execute = async () => {
            if (isLead) {
              if (isTx || inTx) leadQueriesInsideTx += 1;
              else leadQueriesOutsideTx += 1;
            }
            return [];
          };
          return {
            limit: execute,
            then: (
              onFulfilled: (value: unknown[]) => unknown,
              onRejected?: (reason: unknown) => unknown,
            ) => execute().then(onFulfilled, onRejected),
          };
        },
      }),
    }),
  });

  // 가치 2,930 Cr 이상의 고등급 6슬롯 로드아웃 (calculateEntryDelayMinutes -> 210분)
  const highValueWeapons = Array.from({ length: 6 }, (_, slotIndex) => ({
    id: `cw-${slotIndex}`,
    characterId: "char-1",
    weaponMasterId: `t2-weapon-${slotIndex}`,
    slotIndex,
    weaponMaster: {
      id: `t2-weapon-${slotIndex}`,
      name: `T2 Weapon ${slotIndex}`,
      weight: 1,
      value: 500,
    },
  }));

  Reflect.set(database.query.characters, "findFirst", async () => idleChar);
  Reflect.set(
    database.query.characterWeapons,
    "findMany",
    async () => highValueWeapons,
  );
  Reflect.set(database.query.raidInventoryItems, "findMany", async () => []);
  Reflect.set(database, "select", makeSelect(false));

  let persistedGhostRoster: unknown = null;
  Reflect.set(database, "update", () => ({
    set: (values: Record<string, unknown>) => ({
      where: async () => {
        if ("ghostRoster" in values) {
          persistedGhostRoster = values.ghostRoster;
        }
      },
    }),
  }));

  const mockTx = {
    execute: async () => [],
    query: {
      characters: {
        findFirst: async () => ({
          ...idleChar,
          variant: null,
          weapons: highValueWeapons,
        }),
        findMany: async () => [],
      },
      users: {
        findFirst: async () => ({
          id: "user-1",
          selectedCharacterId: "char-1",
        }),
      },
      characterWeapons: { findMany: async () => highValueWeapons },
      raidInventoryItems: { findMany: async () => [] },
    },
    select: makeSelect(true),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        if (table === raidSessions) {
          insertedRaid = values;
          persistedGhostRoster = values.ghostRoster;
          return {
            returning: async () => [
              createBaseRaid({
                id: String(values.id),
                version: 0,
                entryNodeId: Number(values.entryNodeId),
                currentNodeId: Number(values.currentNodeId),
                time: Number(values.time),
                ghostRoster: values.ghostRoster,
                encounterTravel: values.encounterTravel,
              }),
            ],
          };
        }
        return Object.assign(Promise.resolve(undefined), {
          onConflictDoNothing: async () => {},
        });
      },
    }),
    update: () => ({
      set: () => ({
        where: async () => {},
      }),
    }),
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      inTx = true;
      try {
        return await cb(mockTx);
      } finally {
        inTx = false;
      }
    },
  );

  const started = await startRaid(
    database,
    "user-1",
    "char-1",
    undefined,
    t2EntryNodeId,
  );
  assert.equal(started.raid.time, 210);
  assert.ok(insertedRaid);
  assert.ok(persistedGhostRoster !== null);
  assert.equal(leadQueriesInsideTx, 0);
  assert.ok(leadQueriesOutsideTx >= 1);

  const buildingsById = new Map(
    (mapData.buildings as unknown as MapBuilding[]).map((b) => [b.id, b]),
  );
  const encounterTravel = (
    insertedRaid as {
      encounterTravel: {
        searchableBuildingIds: number[];
        discoveredBuildingIds: number[];
      };
    }
  ).encounterTravel;

  assert.ok(encounterTravel.searchableBuildingIds.length > 0);
  assert.ok(
    (started.scannedBuildingIds?.length ?? 0) >= 2,
    "고등급 로드아웃 출격 시 초기 스캔 열린 건물이 최소 2개 이상 보장되어야 한다",
  );
  for (const id of encounterTravel.searchableBuildingIds) {
    const building = buildingsById.get(id);
    assert.ok(building);
    assert.equal(
      isBuildingLockedDown(building, 210, started.raid.id),
      false,
      `탐색 풀 건물 ${id}는 시작 시점(210분)에 봉쇄되어 있지 않아야 한다`,
    );
  }
  for (const id of started.scannedBuildingIds ?? []) {
    const building = buildingsById.get(id);
    assert.ok(building);
    assert.equal(
      isBuildingLockedDown(building, 210, started.raid.id),
      false,
      `초기 스캔 건물 ${id}는 시작 시점(210분)에 봉쇄되어 있지 않아야 한다`,
    );
  }
});
