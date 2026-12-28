import assert from "node:assert/strict";
import { test } from "node:test";
import type { RaidSettlementSummary } from "@webgame/types";
import { createDatabase, raidSessions } from "../db";
import {
  decideRaidBattle,
  extractionNodeIds,
  extractRaid,
  getLastRaidSummary,
  getRaidNavigationResult,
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
  // lockUser 1회 + ownedCharacter FOR UPDATE 1회 = 총 2회 (중복 ownedCharacter 없음)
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
  // lockUser 1회 + ownedCharacter FOR UPDATE 1회 = 총 2회 (중복 ownedCharacter 없음)
  assert.equal(executeCalls, 2);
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
