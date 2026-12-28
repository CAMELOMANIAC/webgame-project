import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  RaidBattleResult,
  RaidNavigationResult,
  RaidSettlementSummary,
} from "@webgame/types";
import {
  createDatabase,
  questDeliveries,
  questProgresses,
  raidCommands,
  raidSessions,
} from "../db";
import mapData from "../../../../packages/types/src/assets/map_graph.json";
import type {
  ResolvedPendingRetreat,
  UnsettledPendingRetreat,
} from "../logic/retreat";
import { InventoryError } from "./inventory";
import {
  decideRaidBattle,
  executeRaidBuildingAction,
  executeRaidLootAction,
  extractionNodeIds,
  extractRaid,
  fightRaidMonster,
  getLastRaidSummary,
  getPendingRaidBattle,
  getRaidNavigationResult,
  getRaidNoiseSignals,
  getRaidPathRisks,
  navigateRaid,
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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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
  t.after(() => database.$disconnect());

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

test("performRaidAction은 중복 requestId를 트랜잭션 없이 선조회로 반환하고 fingerprint 불일치 시 409, 소유권 불일치 시 403을 반환한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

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
