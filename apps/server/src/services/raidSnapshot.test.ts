import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_BUILDING_EVENTS, type PendingLootItem } from "@webgame/types";
import {
  characters,
  characterWeapons,
  createDatabase,
  raidInventoryItems,
  raidSessions,
} from "../db";
import {
  executeRaidBuildingAction,
  executeRaidLootAction,
  navigateRaid,
} from "./raid";

function createTestDb() {
  return createDatabase("postgresql://test:test@127.0.0.1:1/webgame_test");
}

function createWeaponMaster(id: string, name: string, weight: number) {
  return {
    id,
    name,
    iconKey: "iron_scrap",
    weight,
    value: 10,
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 0,
    castTicks: 0,
    description: null,
    effect: null,
  };
}

interface MockState {
  character: {
    id: string;
    userId: string;
    hp: number;
    maxHp: number;
    stamina: number;
    maxStamina: number;
    staminaRegen: number;
    fatigue: number;
    maxFatigue: number;
    weight: number;
    maxWeight: number;
    isRaiding: boolean;
    activeRaidId: string | null;
    currentNodeId: number;
    time: number;
  };
  raid: {
    id: string;
    characterId: string;
    status: "ACTIVE" | "EXTRACTED" | "DEAD";
    version: number;
    entryNodeId: number;
    currentNodeId: number;
    currentBuildingId: number | null;
    time: number;
    pendingRetreat: null;
    encounterTravel: {
      visitedEdges: string[];
      remainingDistance: number;
      lootedBuildingIds: number[];
      districtLootCounts: Record<string, number>;
      usedCraftBuildingIds: number[];
      buildingEvents: Record<
        string,
        { stage: string; text: string; eventId?: string }
      >;
      completedEventIds: string[];
      pendingLoot: PendingLootItem[];
      searchableBuildingIds: number[];
      discoveredBuildingIds: number[];
      scannedNodeIds: number[];
      combatRecords: unknown[];
      missionRecovered: boolean;
    };
    ghostRoster: {
      tracks: unknown[];
      defeatedCharacterIds: string[];
      defeatedPatrolIds: string[];
    };
    startedAt: Date;
    mapVersion: string;
    endedAt: Date | null;
  };
  equipment: {
    id: string;
    characterId: string;
    weaponMasterId: string;
    slotIndex: number;
    weaponMaster: ReturnType<typeof createWeaponMaster>;
  }[];
  inventory: {
    id: string;
    characterId: string;
    weaponMasterId: string;
    slotIndex: number;
    quantity: number;
    weaponMaster: ReturnType<typeof createWeaponMaster>;
  }[];
}

function createMockDb(state: MockState) {
  const database = createTestDb();
  const counts = {
    characterWeaponsFindMany: 0,
    raidInventoryItemsFindMany: 0,
  };

  const emptySelectChain = (): unknown => {
    const chain: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => resolve([]),
    };
    for (const method of [
      "from",
      "innerJoin",
      "leftJoin",
      "where",
      "orderBy",
      "limit",
      "offset",
    ]) {
      chain[method] = () => chain;
    }
    return chain;
  };

  const mockTx = {
    execute: async () => [{ id: state.character.id }],
    select: () => emptySelectChain(),
    query: {
      characters: {
        findFirst: async () => ({
          ...state.character,
          activeRaid: state.raid,
          weapons: state.equipment,
          user: { nickname: "테스터" },
          variant: null,
        }),
      },
      raidSessions: {
        findFirst: async () => state.raid,
      },
      raidCommands: {
        findFirst: async () => null,
      },
      characterWeapons: {
        findMany: async () => {
          counts.characterWeaponsFindMany += 1;
          return [...state.equipment].sort((a, b) => a.slotIndex - b.slotIndex);
        },
      },
      raidInventoryItems: {
        findMany: async () => {
          counts.raidInventoryItemsFindMany += 1;
          return [...state.inventory].sort((a, b) => a.slotIndex - b.slotIndex);
        },
      },
      weaponMasters: {
        findMany: async () => [],
      },
      userQuests: {
        findMany: async () => [],
      },
      questProgresses: {
        findMany: async () => [],
      },
      raidGhosts: {
        findMany: async () => [],
      },
    },
    insert: (table: unknown) => ({
      values: (vals: unknown) => {
        const list = Array.isArray(vals) ? vals : [vals];
        if (table === raidInventoryItems) {
          for (const item of list as {
            characterId: string;
            weaponMasterId: string;
            slotIndex: number;
            quantity: number;
          }[]) {
            state.inventory.push({
              id: `inv-${state.inventory.length + 1}`,
              characterId: item.characterId,
              weaponMasterId: item.weaponMasterId,
              slotIndex: item.slotIndex,
              quantity: item.quantity,
              weaponMaster: createWeaponMaster(
                item.weaponMasterId,
                item.weaponMasterId,
                2,
              ),
            });
          }
        }
        return {
          onConflictDoNothing: async () => [],
          then: (resolve: (v: unknown) => void) => resolve([]),
        };
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: () => {
          if (table === characters) {
            if (typeof values.weight === "number")
              state.character.weight = values.weight;
            if (typeof values.fatigue === "number")
              state.character.fatigue = values.fatigue;
            if (typeof values.hp === "number") state.character.hp = values.hp;
            if (typeof values.currentNodeId === "number")
              state.character.currentNodeId = values.currentNodeId;
            if (typeof values.time === "number")
              state.character.time = values.time;
          }
          if (table === raidSessions) {
            state.raid = {
              ...state.raid,
              version: state.raid.version + 1,
              ...(typeof values.currentNodeId === "number"
                ? { currentNodeId: values.currentNodeId }
                : {}),
              ...(values.currentBuildingId !== undefined
                ? {
                    currentBuildingId: values.currentBuildingId as
                      | number
                      | null,
                  }
                : {}),
              ...(typeof values.time === "number" ? { time: values.time } : {}),
              ...(values.encounterTravel !== undefined
                ? {
                    encounterTravel:
                      values.encounterTravel as MockState["raid"]["encounterTravel"],
                  }
                : {}),
            };
          }
          return {
            returning: async () => [state.raid],
            then: (resolve: (v: unknown) => void) => resolve([]),
          };
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === characterWeapons) {
          state.equipment = [];
        } else if (table === raidInventoryItems) {
          state.inventory = [];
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

  return { database, counts };
}

function createInitialState(
  overrides: Partial<MockState["raid"]> = {},
): MockState {
  const raidId = "11111111-1111-4111-8111-111111111111";
  return {
    character: {
      id: "char-1",
      userId: "user-1",
      hp: 85,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      staminaRegen: 10,
      fatigue: 60,
      maxFatigue: 100,
      weight: 4,
      maxWeight: 50,
      isRaiding: true,
      activeRaidId: raidId,
      currentNodeId: 0,
      time: 10,
    },
    raid: {
      id: raidId,
      characterId: "char-1",
      status: "ACTIVE",
      version: 1,
      entryNodeId: 0,
      currentNodeId: 0,
      currentBuildingId: null,
      time: 10,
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
        searchableBuildingIds: [0],
        discoveredBuildingIds: [0],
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
    },
    equipment: [
      {
        id: "eq-1",
        characterId: "char-1",
        weaponMasterId: "rusty_knife",
        slotIndex: 0,
        weaponMaster: createWeaponMaster("rusty_knife", "녹슨 칼", 4),
      },
    ],
    inventory: [],
  };
}

test("navigateRaid 비조우 이동은 fatigue와 journalChanged: false를 반환하고 인벤토리 재조회 없이 완료한다", async (t) => {
  const state = createInitialState();
  const { database, counts } = createMockDb(state);
  t.after(() => database.$disconnect());

  const result = await navigateRaid(database, "user-1", "char-1", {
    raidId: state.raid.id,
    expectedVersion: 1,
    requestId: "22222222-2222-4222-8222-222222222221",
    path: [0, 1],
  });

  assert.equal(result.encounterTriggered, false);
  assert.equal(result.journalChanged, false);
  assert.equal(typeof result.fatigue, "number");
  assert.equal(result.fatigue, state.character.fatigue);
  assert.equal(counts.characterWeaponsFindMany, 0);
  assert.equal(counts.raidInventoryItemsFindMany, 0);
});

test("executeRaidLootAction CLAIM_ITEM과 ABANDON_ALL은 최신 characterSnapshot을 반환하고 중복 readInventorySnapshot 호출이 없다", async (t) => {
  const pendingItem: PendingLootItem = {
    id: "loot-1",
    weaponMasterId: "scrap_metal",
    name: "고철",
    quantity: 1,
    weight: 2,
    value: 10,
    iconKey: "iron_scrap",
    source: "SEARCH",
  };
  const state = createInitialState();
  state.raid.encounterTravel.pendingLoot = [pendingItem];
  const { database, counts } = createMockDb(state);
  t.after(() => database.$disconnect());

  const claimResult = await executeRaidLootAction(
    database,
    "user-1",
    "char-1",
    {
      raidId: state.raid.id,
      expectedVersion: 1,
      requestId: "22222222-2222-4222-8222-222222222222",
      action: "CLAIM_ITEM",
      lootId: "loot-1",
    },
  );

  assert.ok(claimResult.characterSnapshot);
  assert.equal(claimResult.characterSnapshot.hp, 85);
  assert.equal(claimResult.characterSnapshot.fatigue, 60);
  assert.equal(claimResult.characterSnapshot.weight, 6);
  assert.equal(claimResult.characterSnapshot.equipment.length, 1);
  assert.equal(claimResult.characterSnapshot.inventory.length, 1);
  assert.equal(
    claimResult.characterSnapshot.inventory[0]?.weaponMaster?.id,
    "scrap_metal",
  );
  // 초기 1회 + putInBackpack 후 최종 스냅샷 1회 (추가 중복 readInventorySnapshot 없음)
  assert.equal(counts.characterWeaponsFindMany, 2);

  const abandonResult = await executeRaidLootAction(
    database,
    "user-1",
    "char-1",
    {
      raidId: state.raid.id,
      expectedVersion: 2,
      requestId: "22222222-2222-4222-8222-222222222223",
      action: "ABANDON_ALL",
    },
  );

  assert.ok(abandonResult.characterSnapshot);
  assert.equal(abandonResult.characterSnapshot.weight, 6);
  // ABANDON_ALL은 초기 스냅샷 1회만 재사용
  assert.equal(counts.characterWeaponsFindMany, 3);
});

test("executeRaidBuildingAction SEARCH 비조우 분기는 변경된 fatigue와 최신 characterSnapshot을 반환한다", async (t) => {
  const state = createInitialState({
    currentNodeId: 633,
    currentBuildingId: 0,
  });
  state.character.currentNodeId = 633;
  state.raid.encounterTravel.buildingEvents["0"] = {
    eventId: ALL_BUILDING_EVENTS[0]!.id,
    stage: "READY",
    text: "내부는 조용합니다.",
  };
  const { database, counts } = createMockDb(state);
  t.after(() => database.$disconnect());

  const searchResult = await executeRaidBuildingAction(
    database,
    "user-1",
    "char-1",
    {
      raidId: state.raid.id,
      expectedVersion: 1,
      requestId: "22222222-2222-4222-8222-222222222224",
      action: "SEARCH",
    },
    { random: () => 0.9 },
  );

  assert.equal(searchResult.encounterTriggered, false);
  assert.ok(searchResult.characterSnapshot);
  assert.equal(searchResult.characterSnapshot.hp, 85);
  assert.equal(searchResult.characterSnapshot.fatigue, state.character.fatigue);
  assert.equal(searchResult.characterSnapshot.weight, 4);
  assert.equal(searchResult.characterSnapshot.equipment.length, 1);
  // SEARCH 비조우 분기는 readInventorySnapshot 1회만 호출
  assert.equal(counts.characterWeaponsFindMany, 1);
  assert.equal(counts.raidInventoryItemsFindMany, 1);
});
