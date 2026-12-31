import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { CRAFTING_MATERIALS, swapEquipmentBackpack } from "@webgame/types";
import { buildApp } from "../app";
import {
  characters,
  characterWeapons,
  createDatabase,
  type DbOrTx,
  raidInventoryItems,
  type StashItem,
  stashItems,
} from "../db";
import {
  calculateInventoryWeight,
  computeInventoryWeight,
  computeRetryBackoffMs,
  countItems,
  equipItem,
  EquipItemSchema,
  InventoryError,
  mergeManyIntoStash,
  MoveItemSchema,
  putInBackpack,
  putManyInBackpack,
  reconcileLoadoutWithStash,
  removeManyFromStash,
  SlotsSchema,
  syncLoadoutWithStash,
  type Tx,
  unequipOtherCharactersEquipment,
  useBaseConsumable,
  withInventoryTransaction,
  writeStashQuantities,
} from "./inventory";

function createTestDb() {
  return createDatabase("postgresql://test:test@127.0.0.1:1/webgame_test");
}

function createSerializationError(code = "40001") {
  return Object.assign(new Error("serialization failure"), { code });
}

test("아이템 수량은 장착 개수와 가방 묶음 수량을 합산한다", () => {
  const counts = countItems(
    [{ weaponMasterId: "a" }],
    [
      { weaponMasterId: "a", quantity: 3 },
      { weaponMasterId: "b", quantity: 2 },
    ],
  );
  assert.equal(counts.get("a"), 4);
  assert.equal(counts.get("b"), 2);
  assert.throws(
    () => countItems([], [{ weaponMasterId: "a", quantity: -1 }]),
    InventoryError,
  );
});

test("슬롯 범위·정수·중복과 잘못된 수량을 거부한다", () => {
  const entry = { weaponMasterId: "a", slotIndex: 0, quantity: 1 };
  for (const slotIndex of [-1, 0.5]) {
    assert.equal(
      SlotsSchema.safeParse({
        equipment: [],
        inventory: [{ ...entry, slotIndex }],
      }).success,
      false,
    );
  }
  assert.equal(
    SlotsSchema.safeParse({
      equipment: [],
      inventory: [{ ...entry, slotIndex: 32 }],
    }).success,
    true,
  );
  for (const quantity of [0, -1, 0.5]) {
    assert.equal(
      SlotsSchema.safeParse({
        equipment: [],
        inventory: [{ ...entry, quantity }],
      }).success,
      false,
    );
  }
  assert.equal(
    SlotsSchema.safeParse({ equipment: [], inventory: [entry, entry] }).success,
    false,
  );
  assert.equal(
    EquipItemSchema.safeParse({ weaponMasterId: "a", slotIndex: 6 }).success,
    false,
  );
  assert.equal(
    MoveItemSchema.safeParse({
      direction: "to_stash",
      weaponMasterId: "a",
      slotIndex: 1.5,
    }).success,
    false,
  );
});

test("직렬화 충돌만 재시도하며 트랜잭션 격리 수준을 지정한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());
  const conflict = createSerializationError("40001");
  let attempts = 0;
  const delays: number[] = [];
  const transaction = mock.fn(async (_action: unknown, options: unknown) => {
    attempts++;
    assert.deepEqual(options, { isolationLevel: "read committed" });
    if (attempts < 3) throw conflict;
    return "ok";
  });
  Reflect.set(database, "transaction", transaction);
  assert.equal(
    await withInventoryTransaction(database, async () => "unused", {
      sleep: async (ms) => {
        delays.push(ms);
      },
      random: () => 0.5,
    }),
    "ok",
  );
  assert.equal(transaction.mock.callCount(), 3);
  assert.equal(delays.length, 2);
  assert.ok(delays[0]! > 0 && delays[1]! >= delays[0]!);
});

test("데드락(40P01) 재시도는 상한이 있는 지터 지수 백오프를 적용한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());
  const delays: number[] = [];
  let attempts = 0;
  Reflect.set(database, "transaction", async () => {
    attempts++;
    if (attempts < 5) {
      throw createSerializationError("40P01");
    }
    return "recovered";
  });

  const result = await withInventoryTransaction(
    database,
    async () => "unused",
    {
      baseDelayMs: 20,
      maxDelayMs: 60,
      random: () => 1,
      sleep: async (ms) => {
        delays.push(ms);
      },
    },
  );
  assert.equal(result, "recovered");
  assert.deepEqual(delays, [20, 40, 60, 60]);

  const minJitter = computeRetryBackoffMs(0, 20, 60, () => 0);
  const maxJitter = computeRetryBackoffMs(0, 20, 60, () => 1);
  assert.equal(minJitter, 10);
  assert.equal(maxJitter, 20);
});

test("일반 오류는 재시도하지 않으며 반복 충돌은 409 오류로 종료한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());
  const ordinary = mock.fn(async () => {
    throw new Error("ordinary");
  });
  Reflect.set(database, "transaction", ordinary);
  await assert.rejects(
    () => withInventoryTransaction(database, async () => undefined),
    /ordinary/,
  );
  assert.equal(ordinary.mock.callCount(), 1);
  const conflict = mock.fn(async () => {
    throw createSerializationError("40001");
  });
  Reflect.set(database, "transaction", conflict);
  await assert.rejects(
    () =>
      withInventoryTransaction(database, async () => undefined, {
        sleep: async () => undefined,
      }),
    (error: unknown) =>
      error instanceof InventoryError && error.statusCode === 409,
  );
  assert.equal(conflict.mock.callCount(), 5);
});

test("행 잠금의 PostgreSQL 직렬화 오류도 재시도한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());
  let count = 0;
  Reflect.set(database, "transaction", async () => {
    if (++count === 1)
      throw Object.assign(new Error("wrapped"), {
        cause: createSerializationError("40P01"),
      });
    return "ok";
  });
  assert.equal(
    await withInventoryTransaction(database, async () => undefined, {
      sleep: async () => undefined,
    }),
    "ok",
  );
  assert.equal(count, 2);
});

test("잘못된 아이템 요청은 DB 접근 전에 API에서 거부한다", async (t) => {
  const database = createTestDb();
  const app = buildApp({ database, logger: false });
  t.after(() => app.close());
  const transaction = mock.fn(async () => {
    throw new Error("DB must not be accessed");
  });
  Reflect.set(database, "transaction", transaction);
  Reflect.set(database, "select", () => ({
    from: () => ({
      leftJoin: () => ({
        where: () => ({
          limit: async () => [
            {
              userId: "test-user",
              storyTier: 0,
              credits: 0,
              selectedCharacterId: "c",
              characterId: "c",
              characterOwnerUserId: "test-user",
            },
          ],
        }),
      }),
    }),
  }));
  const requests = [
    {
      method: "POST" as const,
      url: "/character/c/slots/sync",
      payload: {
        equipment: [],
        inventory: [{ weaponMasterId: "a", slotIndex: 0, quantity: -1 }],
      },
    },
    {
      method: "POST" as const,
      url: "/character/c/loadout/sync",
      payload: {
        equipment: [
          { weaponMasterId: "a", slotIndex: 0 },
          { weaponMasterId: "b", slotIndex: 0 },
        ],
        inventory: [],
      },
    },
    {
      method: "PATCH" as const,
      url: "/character/c/equipment",
      payload: { weaponMasterId: "a", slotIndex: 99 },
    },
    {
      method: "POST" as const,
      url: "/character/c/inventory/move",
      payload: { weaponMasterId: "a", direction: "to_stash", slotIndex: -1 },
    },
    {
      method: "POST" as const,
      url: "/character/c/raid/start",
      payload: {
        equipment: [{ weaponMasterId: "a", slotIndex: 9 }],
        inventory: [],
      },
    },
  ];
  for (const request of requests)
    assert.equal(
      (
        await app.inject({
          ...request,
          headers: { "x-dev-user-id": "test-user" },
        })
      ).statusCode,
      400,
    );
  assert.equal(transaction.mock.callCount(), 0);
});

test("배치 정산은 캐릭터와 창고의 총 수량을 보존하고 초과 요청을 거부한다", () => {
  const pool = new Map([
    ["rifle", 2],
    ["medkit", 3],
  ]);
  const stashCounts = new Map([
    ["rifle", 1],
    ["medkit", 2],
  ]);
  const requested = new Map([
    ["rifle", 2],
    ["medkit", 1],
  ]);
  const nextStash = reconcileLoadoutWithStash(pool, stashCounts, requested);
  assert.equal(nextStash.get("rifle"), 0);
  assert.equal(nextStash.has("medkit"), false);

  const storedToStash = reconcileLoadoutWithStash(
    pool,
    stashCounts,
    new Map([["rifle", 1]]),
  );
  assert.equal(storedToStash.has("rifle"), false);
  assert.equal(storedToStash.get("medkit"), 3);

  assert.throws(
    () => reconcileLoadoutWithStash(pool, stashCounts, new Map([["rifle", 3]])),
    InventoryError,
  );
});

test("일괄 장비 해제 API는 소유권을 검증하고 탐사 중 409 오류를 반환한다", async (t) => {
  const database = createTestDb();
  const app = buildApp({ database, logger: false });
  t.after(() => app.close());

  let ownerUserId = "other-user";
  Reflect.set(database, "select", () => ({
    from: () => ({
      leftJoin: () => ({
        where: () => ({
          limit: async () => [
            {
              userId: "test-user",
              storyTier: 0,
              credits: 0,
              selectedCharacterId: "c",
              characterId: "c",
              characterOwnerUserId: ownerUserId,
            },
          ],
        }),
      }),
    }),
  }));

  for (const url of [
    "/character/c/equipment/unequip-all",
    "/character/c/equipment/unequip-others",
  ]) {
    const forbidden = await app.inject({
      method: "POST",
      url,
      headers: { "x-dev-user-id": "test-user" },
    });
    assert.equal(forbidden.statusCode, 403);
  }

  ownerUserId = "test-user";
  Reflect.set(database, "transaction", async () => {
    throw new InventoryError("Stash is unavailable during a raid", 409);
  });

  for (const url of [
    "/character/c/equipment/unequip-all",
    "/character/c/equipment/unequip-others",
  ]) {
    const conflict = await app.inject({
      method: "POST",
      url,
      headers: { "x-dev-user-id": "test-user" },
    });
    assert.equal(conflict.statusCode, 409);
  }
});

test("MATERIAL 아이템도 장착 슬롯 스왑과 서버 장착 API에서 정상 장착된다", async (t) => {
  const mat = CRAFTING_MATERIALS[0]!;
  const equipmentSlots: {
    id: string;
    slotIndex: number;
    weaponMaster: typeof mat | null;
  }[] = [{ id: "empty-wpn-0", slotIndex: 0, weaponMaster: null }];
  const backpackSlots: {
    id: string;
    slotIndex: number;
    quantity: number;
    weaponMaster: typeof mat | null;
  }[] = [{ id: "inv-mat-1", slotIndex: 0, quantity: 1, weaponMaster: mat }];
  const swapResult = swapEquipmentBackpack(equipmentSlots, backpackSlots, 0, 0);
  assert.equal(swapResult, true);
  assert.equal(equipmentSlots[0]?.weaponMaster?.id, mat.id);
  assert.equal(backpackSlots[0]?.weaponMaster, null);

  const database = createTestDb();
  t.after(() => database.$disconnect());
  let equipped = false;
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => [],
        query: {
          characters: {
            findFirst: async () => ({
              id: "c1",
              maxWeight: 50,
              activeRaid: null,
            }),
          },
          characterWeapons: {
            findFirst: async () => undefined,
            findMany: async () =>
              equipped
                ? [
                    {
                      id: "cw-1",
                      slotIndex: 0,
                      weaponMasterId: mat.id,
                      weaponMaster: mat,
                    },
                  ]
                : [],
          },
          raidInventoryItems: {
            findFirst: async () => ({
              id: "inv-mat-1",
              slotIndex: 0,
              quantity: 1,
              weaponMasterId: mat.id,
            }),
            findMany: async () => [],
          },
        },
        delete: () => ({
          where: async () => undefined,
        }),
        insert: () => ({
          values: async () => {
            equipped = true;
            return undefined;
          },
        }),
        update: () => ({
          set: () => ({
            where: async () => undefined,
          }),
        }),
      }),
  );

  const result = await equipItem(database, "c1", {
    slotIndex: 0,
    weaponMasterId: mat.id,
  });
  assert.deepEqual(result, { status: "success", weight: mat.weight });
});

interface MockQueryCounts {
  stashFindMany: number;
  stashInsert: number;
  stashUpdate: number;
  stashDelete: number;
  backpackFindMany: number;
  backpackInsert: number;
  backpackUpdate: number;
  characterUpdate: number;
}

function createStashMockTx(initialRows: StashItem[]) {
  const counts: MockQueryCounts = {
    stashFindMany: 0,
    stashInsert: 0,
    stashUpdate: 0,
    stashDelete: 0,
    backpackFindMany: 0,
    backpackInsert: 0,
    backpackUpdate: 0,
    characterUpdate: 0,
  };
  const insertedBatches: unknown[][] = [];
  const updatedTables: unknown[] = [];
  const deletedTables: unknown[] = [];

  const tx = {
    query: {
      stashItems: {
        findMany: async () => {
          counts.stashFindMany++;
          return [...initialRows].sort((a, b) =>
            a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
          );
        },
      },
    },
    insert: (table: unknown) => ({
      values: async (rows: unknown) => {
        if (table === stashItems) {
          counts.stashInsert++;
          insertedBatches.push(Array.isArray(rows) ? rows : [rows]);
        }
      },
    }),
    update: (table: unknown) => ({
      set: (values: unknown) => ({
        where: async (whereClause: unknown) => {
          if (table === stashItems) {
            counts.stashUpdate++;
            updatedTables.push({ values, whereClause });
          }
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async (whereClause: unknown) => {
        if (table === stashItems) {
          counts.stashDelete++;
          deletedTables.push({ whereClause });
        }
      },
    }),
  };

  return {
    tx: tx as unknown as DbOrTx,
    counts,
    insertedBatches,
    updatedTables,
    deletedTables,
  };
}

test("writeStashQuantities와 mergeManyIntoStash는 빈 입력에서 쿼리를 실행하지 않고 중복 행 병합·검증·O(1) 쿼리를 보장한다", async () => {
  // 빈 입력은 쿼리 0회
  const emptyMock = createStashMockTx([]);
  await writeStashQuantities(emptyMock.tx, "u1", new Map());
  await mergeManyIntoStash(emptyMock.tx, "u1", []);
  assert.equal(emptyMock.counts.stashFindMany, 0);
  assert.equal(emptyMock.counts.stashInsert, 0);
  assert.equal(emptyMock.counts.stashUpdate, 0);
  assert.equal(emptyMock.counts.stashDelete, 0);

  // 레거시 중복 행(b > a) 병합 + 배치 내 중복 weaponMasterId 합산 + 신규 삽입
  const dupMock = createStashMockTx([
    { id: "row-b", userId: "u1", weaponMasterId: "wpn-1", quantity: 3 },
    { id: "row-a", userId: "u1", weaponMasterId: "wpn-1", quantity: 2 },
    { id: "row-c", userId: "u1", weaponMasterId: "wpn-2", quantity: 4 },
  ]);
  await mergeManyIntoStash(dupMock.tx, "u1", [
    { weaponMasterId: "wpn-1", quantity: 1 },
    { weaponMasterId: "wpn-1", quantity: 4 },
    { weaponMasterId: "wpn-2", quantity: 2 },
    { weaponMasterId: "wpn-3", quantity: 5 },
  ]);
  assert.equal(dupMock.counts.stashFindMany, 1);
  assert.equal(dupMock.counts.stashUpdate, 1);
  assert.equal(dupMock.counts.stashInsert, 1);
  assert.equal(dupMock.counts.stashDelete, 1);
  assert.deepEqual(dupMock.insertedBatches, [
    [{ userId: "u1", weaponMasterId: "wpn-3", quantity: 5 }],
  ]);

  // writeStashQuantities에서 quantity=0은 기존 행 삭제, 기존 행 갱신, 신규 행 삽입을 각각 1회 배치로 처리
  const zeroMock = createStashMockTx([
    { id: "row-a", userId: "u1", weaponMasterId: "wpn-zero", quantity: 2 },
    { id: "row-b", userId: "u1", weaponMasterId: "wpn-zero", quantity: 3 },
    { id: "row-c", userId: "u1", weaponMasterId: "wpn-keep", quantity: 1 },
  ]);
  await writeStashQuantities(
    zeroMock.tx,
    "u1",
    new Map([
      ["wpn-zero", 0],
      ["wpn-keep", 7],
      ["wpn-new", 4],
    ]),
  );
  assert.equal(zeroMock.counts.stashFindMany, 1);
  assert.equal(zeroMock.counts.stashUpdate, 1);
  assert.equal(zeroMock.counts.stashInsert, 1);
  assert.equal(zeroMock.counts.stashDelete, 1);
  assert.deepEqual(zeroMock.insertedBatches, [
    [{ userId: "u1", weaponMasterId: "wpn-new", quantity: 4 }],
  ]);

  // 0 이하 수량 및 2147483647 오버플로는 쓰기 전 InventoryError
  const invalidMock = createStashMockTx([
    {
      id: "row-1",
      userId: "u1",
      weaponMasterId: "wpn-1",
      quantity: 2147483647,
    },
  ]);
  await assert.rejects(
    () =>
      mergeManyIntoStash(invalidMock.tx, "u1", [
        { weaponMasterId: "wpn-2", quantity: 0 },
      ]),
    InventoryError,
  );
  await assert.rejects(
    () =>
      mergeManyIntoStash(invalidMock.tx, "u1", [
        { weaponMasterId: "wpn-2", quantity: -3 },
      ]),
    InventoryError,
  );
  await assert.rejects(
    () =>
      mergeManyIntoStash(invalidMock.tx, "u1", [
        { weaponMasterId: "wpn-1", quantity: 1 },
      ]),
    InventoryError,
  );
  assert.equal(invalidMock.counts.stashInsert, 0);
  assert.equal(invalidMock.counts.stashUpdate, 0);
  assert.equal(invalidMock.counts.stashDelete, 0);

  // 아이템 수가 2개 → 20개로 늘어도 쿼리 수는 O(1) 상수 유지
  const measureMergeQueries = async (count: number) => {
    const existing: StashItem[] = Array.from({ length: count }, (_, idx) => ({
      id: `row-${idx}`,
      userId: "u1",
      weaponMasterId: `existing-${idx}`,
      quantity: 1,
    }));
    const m = createStashMockTx(existing);
    const entries = [
      ...Array.from({ length: count }, (_, idx) => ({
        weaponMasterId: `existing-${idx}`,
        quantity: 2,
      })),
      ...Array.from({ length: count }, (_, idx) => ({
        weaponMasterId: `new-${idx}`,
        quantity: 3,
      })),
    ];
    await mergeManyIntoStash(m.tx, "u1", entries);
    return m.counts;
  };
  const smallCounts = await measureMergeQueries(2);
  const largeCounts = await measureMergeQueries(20);
  assert.deepEqual(largeCounts, smallCounts);
  assert.equal(largeCounts.stashFindMany, 1);
  assert.equal(largeCounts.stashUpdate, 1);
  assert.equal(largeCounts.stashInsert, 1);
});

test("removeManyFromStash는 빈 입력·다중 차감·중복 행 정리·부족 시 무변경·O(1) 쿼리를 보장한다", async () => {
  // 빈 입력은 쿼리 0회로 true 반환
  const emptyMock = createStashMockTx([]);
  assert.equal(await removeManyFromStash(emptyMock.tx, "u1", []), true);
  assert.equal(emptyMock.counts.stashFindMany, 0);
  assert.equal(emptyMock.counts.stashUpdate, 0);
  assert.equal(emptyMock.counts.stashDelete, 0);

  // 다중 아이템 차감 + 중복 행 정리 + 0 수량 삭제
  const dedupMock = createStashMockTx([
    { id: "row-b", userId: "u1", weaponMasterId: "wpn-1", quantity: 3 },
    { id: "row-a", userId: "u1", weaponMasterId: "wpn-1", quantity: 2 },
    { id: "row-c", userId: "u1", weaponMasterId: "wpn-2", quantity: 4 },
  ]);
  const ok = await removeManyFromStash(dedupMock.tx, "u1", [
    { weaponMasterId: "wpn-1", quantity: 1 },
    { weaponMasterId: "wpn-1", quantity: 2 },
    { weaponMasterId: "wpn-2", quantity: 4 },
  ]);
  assert.equal(ok, true);
  assert.equal(dedupMock.counts.stashFindMany, 1);
  assert.equal(dedupMock.counts.stashUpdate, 1);
  assert.equal(dedupMock.counts.stashDelete, 1);
  assert.equal(dedupMock.counts.stashInsert, 0);

  // 하나라도 수량 부족(중복 항목 합산 포함)이면 false 반환 및 쓰기 0회
  const shortMock = createStashMockTx([
    { id: "row-1", userId: "u1", weaponMasterId: "wpn-1", quantity: 3 },
    { id: "row-2", userId: "u1", weaponMasterId: "wpn-2", quantity: 5 },
  ]);
  assert.equal(
    await removeManyFromStash(shortMock.tx, "u1", [
      { weaponMasterId: "wpn-2", quantity: 2 },
      { weaponMasterId: "wpn-1", quantity: 2 },
      { weaponMasterId: "wpn-1", quantity: 2 },
    ]),
    false,
  );
  assert.equal(shortMock.counts.stashFindMany, 1);
  assert.equal(shortMock.counts.stashUpdate, 0);
  assert.equal(shortMock.counts.stashDelete, 0);
  assert.equal(shortMock.counts.stashInsert, 0);

  // 잘못된 수량 검증
  await assert.rejects(
    () =>
      removeManyFromStash(shortMock.tx, "u1", [
        { weaponMasterId: "wpn-1", quantity: 0 },
      ]),
    InventoryError,
  );
  await assert.rejects(
    () =>
      removeManyFromStash(shortMock.tx, "u1", [
        { weaponMasterId: "wpn-1", quantity: -1 },
      ]),
    InventoryError,
  );

  // 아이템 수가 2개 → 20개로 늘어도 쿼리 수는 O(1) 상수 유지
  const measureRemoveQueries = async (count: number) => {
    const existing: StashItem[] = [
      ...Array.from({ length: count }, (_, idx) => ({
        id: `keep-${idx}`,
        userId: "u1",
        weaponMasterId: `keep-${idx}`,
        quantity: 5,
      })),
      ...Array.from({ length: count }, (_, idx) => ({
        id: `zero-${idx}`,
        userId: "u1",
        weaponMasterId: `zero-${idx}`,
        quantity: 2,
      })),
    ];
    const m = createStashMockTx(existing);
    const entries = [
      ...Array.from({ length: count }, (_, idx) => ({
        weaponMasterId: `keep-${idx}`,
        quantity: 2,
      })),
      ...Array.from({ length: count }, (_, idx) => ({
        weaponMasterId: `zero-${idx}`,
        quantity: 2,
      })),
    ];
    assert.equal(await removeManyFromStash(m.tx, "u1", entries), true);
    return m.counts;
  };
  const smallRemove = await measureRemoveQueries(2);
  const largeRemove = await measureRemoveQueries(20);
  assert.deepEqual(largeRemove, smallRemove);
  assert.equal(largeRemove.stashFindMany, 1);
  assert.equal(largeRemove.stashUpdate, 1);
  assert.equal(largeRemove.stashDelete, 1);
});

test("putManyInBackpack은 입력 순서대로 슬롯을 할당하고 검증·O(1) 배치 쿼리를 유지한다", async () => {
  const createBackpackMock = (
    existing: {
      id: string;
      characterId: string;
      weaponMasterId: string;
      slotIndex: number;
      quantity: number;
    }[],
  ) => {
    const counts = { findMany: 0, update: 0, insert: 0 };
    const insertedRows: {
      characterId: string;
      weaponMasterId: string;
      slotIndex: number;
      quantity: number;
    }[] = [];
    const tx = {
      query: {
        raidInventoryItems: {
          findMany: async () => {
            counts.findMany++;
            return [...existing].sort((a, b) => a.slotIndex - b.slotIndex);
          },
        },
      },
      update: (table: unknown) => ({
        set: () => ({
          where: async () => {
            if (table === raidInventoryItems) counts.update++;
          },
        }),
      }),
      insert: (table: unknown) => ({
        values: async (rows: unknown) => {
          if (table === raidInventoryItems) {
            counts.insert++;
            const list = Array.isArray(rows) ? rows : [rows];
            for (const row of list) {
              insertedRows.push(
                row as {
                  characterId: string;
                  weaponMasterId: string;
                  slotIndex: number;
                  quantity: number;
                },
              );
            }
          }
        },
      }),
    };
    return { tx: tx as unknown as Tx, counts, insertedRows };
  };

  // 빈 입력은 쿼리 0회
  const emptyMock = createBackpackMock([]);
  await putManyInBackpack(emptyMock.tx, "c1", []);
  assert.equal(emptyMock.counts.findMany, 0);
  assert.equal(emptyMock.counts.update, 0);
  assert.equal(emptyMock.counts.insert, 0);

  // 기존 슬롯 [0, 2] 점유 상태에서 기존 스택 갱신 + 신규 스택 빈 슬롯(1, 3) 순서 할당
  const slotMock = createBackpackMock([
    {
      id: "inv-0",
      characterId: "c1",
      weaponMasterId: "existing-a",
      slotIndex: 0,
      quantity: 2,
    },
    {
      id: "inv-2",
      characterId: "c1",
      weaponMasterId: "existing-b",
      slotIndex: 2,
      quantity: 1,
    },
  ]);
  await putManyInBackpack(slotMock.tx, "c1", [
    { weaponMasterId: "new-first", quantity: 2 },
    { weaponMasterId: "existing-a", quantity: 3 },
    { weaponMasterId: "new-first", quantity: 1 },
    { weaponMasterId: "new-second", quantity: 4 },
    { weaponMasterId: "existing-b", quantity: 2 },
  ]);
  assert.equal(slotMock.counts.findMany, 1);
  assert.equal(slotMock.counts.update, 1);
  assert.equal(slotMock.counts.insert, 1);
  assert.deepEqual(slotMock.insertedRows, [
    {
      characterId: "c1",
      weaponMasterId: "new-first",
      slotIndex: 1,
      quantity: 3,
    },
    {
      characterId: "c1",
      weaponMasterId: "new-second",
      slotIndex: 3,
      quantity: 4,
    },
  ]);

  // 0 이하·오버플로는 쓰기 전에 InventoryError
  const overflowMock = createBackpackMock([
    {
      id: "inv-0",
      characterId: "c1",
      weaponMasterId: "existing-a",
      slotIndex: 0,
      quantity: 2147483647,
    },
  ]);
  await assert.rejects(
    () =>
      putManyInBackpack(overflowMock.tx, "c1", [
        { weaponMasterId: "new-item", quantity: 0 },
      ]),
    InventoryError,
  );
  await assert.rejects(
    () =>
      putManyInBackpack(overflowMock.tx, "c1", [
        { weaponMasterId: "existing-a", quantity: 1 },
      ]),
    InventoryError,
  );
  assert.equal(overflowMock.counts.update, 0);
  assert.equal(overflowMock.counts.insert, 0);

  // 아이템 수가 2개 → 20개로 늘어도 O(1) 상수 쿼리 유지
  const measureBackpack = async (count: number) => {
    const existing = Array.from({ length: count }, (_, idx) => ({
      id: `inv-${idx}`,
      characterId: "c1",
      weaponMasterId: `exist-${idx}`,
      slotIndex: idx * 2,
      quantity: 1,
    }));
    const m = createBackpackMock(existing);
    const entries = [
      ...Array.from({ length: count }, (_, idx) => ({
        weaponMasterId: `exist-${idx}`,
        quantity: 2,
      })),
      ...Array.from({ length: count }, (_, idx) => ({
        weaponMasterId: `fresh-${idx}`,
        quantity: 1,
      })),
    ];
    await putManyInBackpack(m.tx, "c1", entries);
    return m.counts;
  };
  assert.deepEqual(await measureBackpack(20), await measureBackpack(2));
});

test("readInventorySnapshot은 characterWeapons와 raidInventoryItems 조회를 병렬 실행한다", async () => {
  let weaponsStarted = false;
  let backpackStarted = false;
  let resolveWeapons!: (rows: unknown[]) => void;
  let resolveBackpack!: (rows: unknown[]) => void;

  const tx = {
    query: {
      characterWeapons: {
        findMany: () => {
          weaponsStarted = true;
          return new Promise<unknown[]>((resolve) => {
            resolveWeapons = resolve;
          });
        },
      },
      raidInventoryItems: {
        findMany: () => {
          backpackStarted = true;
          return new Promise<unknown[]>((resolve) => {
            resolveBackpack = resolve;
          });
        },
      },
    },
  };

  const pending = calculateInventoryWeight(tx as unknown as Tx, "c1");
  // 두 쿼리가 첫 번째 쿼리의 완료를 기다리지 않고 동시에 시작되어야 한다
  assert.equal(weaponsStarted, true);
  assert.equal(backpackStarted, true);

  resolveWeapons([{ weaponMaster: { weight: 5, value: 10 } }]);
  resolveBackpack([{ quantity: 3, weaponMaster: { weight: 2, value: 4 } }]);
  assert.equal(await pending, 11);
});

test("unequipOtherCharactersEquipment는 캐릭터·아이템 수가 늘어도 O(1) 쿼리로 창고 병합과 무게를 정확히 계산한다", async (t) => {
  const runScenario = async (charCount: number, weaponsPerChar: number) => {
    const database = createTestDb();
    t.after(() => database.$disconnect());

    const queryCounts = {
      stashFindMany: 0,
      stashInsert: 0,
      stashUpdate: 0,
      backpackFindMany: 0,
      characterUpdate: 0,
    };

    const otherChars = Array.from({ length: charCount }, (_, idx) => ({
      id: `char-${String(idx + 1).padStart(2, "0")}`,
    }));
    const otherEquipped = otherChars.flatMap((c, cIdx) =>
      Array.from({ length: weaponsPerChar }, (_, wIdx) => {
        const wmId = `wpn-${String((cIdx + wIdx) % (weaponsPerChar * 2)).padStart(2, "0")}`;
        return {
          id: `cw-${c.id}-${wIdx}`,
          characterId: c.id,
          weaponMasterId: wmId,
          slotIndex: wIdx,
          weaponMaster: {
            id: wmId,
            name: wmId,
            weight: 3,
            value: 10,
          },
        };
      }),
    );
    // 짝수 인덱스 캐릭터만 배낭 아이템 보유, 홀수 인덱스는 빈 배낭(무게 0)
    const backpackRows = otherChars
      .filter((_, idx) => idx % 2 === 0)
      .map((c, idx) => ({
        id: `inv-${c.id}`,
        characterId: c.id,
        weaponMasterId: "bag-item",
        slotIndex: 0,
        quantity: idx + 1,
        weaponMaster: { id: "bag-item", weight: 4, value: 5 },
      }));

    Reflect.set(
      database,
      "transaction",
      async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          execute: async () => [],
          query: {
            characters: {
              findFirst: async () => ({
                id: "keep-char",
                userId: "u1",
                isRaiding: false,
                activeRaid: null,
              }),
              findMany: async (args: { columns?: { id?: boolean } }) => {
                // assertNoActiveRaid vs otherChars 구분: isRaiding 조회 시 빈 배열 반환
                if (
                  args.columns?.id &&
                  queryCounts.stashFindMany === 0 &&
                  !calledActiveRaid
                ) {
                  calledActiveRaid = true;
                  return [];
                }
                return otherChars;
              },
            },
            characterWeapons: {
              findMany: async () => otherEquipped,
            },
            raidInventoryItems: {
              findMany: async () => {
                queryCounts.backpackFindMany++;
                return backpackRows;
              },
            },
            stashItems: {
              findMany: async () => {
                queryCounts.stashFindMany++;
                return [];
              },
            },
          },
          delete: () => ({
            where: async () => undefined,
          }),
          insert: (table: unknown) => ({
            values: async () => {
              if (table === stashItems) queryCounts.stashInsert++;
            },
          }),
          update: (table: unknown) => ({
            set: () => ({
              where: async () => {
                if (table === stashItems) queryCounts.stashUpdate++;
                if (table === characters) queryCounts.characterUpdate++;
              },
            }),
          }),
        }),
    );

    let calledActiveRaid = false;
    const response = await unequipOtherCharactersEquipment(
      database,
      "keep-char",
    );
    return { response, queryCounts };
  };

  const small = await runScenario(2, 1);
  const large = await runScenario(10, 4);

  // 무게 동등성 검증: 짝수 인덱스 캐릭터는 (idx/2 + 1) * 4, 홀수 인덱스는 0
  assert.deepEqual(small.response.unequippedCharacters, [
    { characterId: "char-01", weight: 4 },
    { characterId: "char-02", weight: 0 },
  ]);
  assert.equal(large.response.unequippedCharacters.length, 10);
  assert.deepEqual(large.response.unequippedCharacters.slice(0, 4), [
    { characterId: "char-01", weight: 4 },
    { characterId: "char-02", weight: 0 },
    { characterId: "char-03", weight: 8 },
    { characterId: "char-04", weight: 0 },
  ]);

  // O(1) 상수 쿼리 수 검증 (캐릭터 2→10, 아이템 2→40 증가에도 동일)
  assert.deepEqual(large.queryCounts, small.queryCounts);
  assert.equal(large.queryCounts.backpackFindMany, 1);
  assert.equal(large.queryCounts.characterUpdate, 1);
  assert.equal(large.queryCounts.stashInsert, 1);
  // stashFindMany: mergeManyIntoStash(1) + 최종 readUserStash(1) = 2
  assert.equal(large.queryCounts.stashFindMany, 2);
});

test("syncLoadoutWithStash는 lockUser->lockCharacter 순서로 단일 트랜잭션 교체 장착·보관을 수행한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const sword = {
    id: "wpn-sword",
    name: "단검",
    iconKey: "sword",
    weight: 3,
    value: 100,
    damage: 10,
    staminaCost: 2,
    cooldownTicks: 3,
    castTicks: 1,
    description: null,
    effect: null,
  };
  const rifle = {
    id: "wpn-rifle",
    name: "소총",
    iconKey: "rifle",
    weight: 5,
    value: 200,
    damage: 18,
    staminaCost: 3,
    cooldownTicks: 4,
    castTicks: 1,
    description: null,
    effect: null,
  };
  const masters = new Map([
    [sword.id, sword],
    [rifle.id, rifle],
  ]);

  let currentEquipment = [
    { id: "cw-1", characterId: "c1", weaponMasterId: sword.id, slotIndex: 0 },
  ];
  let currentInventory: {
    id: string;
    characterId: string;
    weaponMasterId: string;
    slotIndex: number;
    quantity: number;
  }[] = [];
  let currentStash: StashItem[] = [
    { id: "st-rifle", userId: "u1", weaponMasterId: rifle.id, quantity: 1 },
  ];
  const lockCalls: string[] = [];
  let updatedWeight = 3;

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async (query: { queryChunks?: unknown[] }) => {
          const text = JSON.stringify(query);
          if (text.includes('FROM \\"User\\"')) lockCalls.push("lockUser");
          else if (text.includes('FROM \\"Character\\"'))
            lockCalls.push("lockCharacter");
          return [];
        },
        query: {
          characters: {
            findFirst: async () => ({
              id: "c1",
              userId: "u1",
              maxWeight: 10,
              weight: updatedWeight,
              isRaiding: false,
              activeRaid: null,
            }),
            findMany: async () => [],
          },
          stashItems: {
            findMany: async () =>
              currentStash.map((row) => ({
                ...row,
                weaponMaster: masters.get(row.weaponMasterId)!,
              })),
          },
          characterWeapons: {
            findMany: async () =>
              currentEquipment.map((row) => ({
                ...row,
                weaponMaster: masters.get(row.weaponMasterId)!,
              })),
          },
          raidInventoryItems: {
            findMany: async () =>
              currentInventory.map((row) => ({
                ...row,
                weaponMaster: masters.get(row.weaponMasterId)!,
              })),
          },
          weaponMasters: {
            findMany: async () => [...masters.values()],
          },
        },
        delete: (table: unknown) => ({
          where: async () => {
            if (table === characterWeapons) currentEquipment = [];
            else if (table === raidInventoryItems) currentInventory = [];
            else if (table === stashItems) {
              currentStash = currentStash.filter(
                (row) => row.id !== "st-rifle",
              );
            }
          },
        }),
        insert: (table: unknown) => ({
          values: async (rows: unknown) => {
            const list = Array.isArray(rows) ? rows : [rows];
            if (table === characterWeapons) {
              currentEquipment = list.map((row, idx) => ({
                id: `cw-new-${idx}`,
                ...(row as {
                  characterId: string;
                  weaponMasterId: string;
                  slotIndex: number;
                }),
              }));
            } else if (table === raidInventoryItems) {
              currentInventory = list.map((row, idx) => ({
                id: `inv-new-${idx}`,
                ...(row as {
                  characterId: string;
                  weaponMasterId: string;
                  slotIndex: number;
                  quantity: number;
                }),
              }));
            } else if (table === stashItems) {
              for (const row of list) {
                const entry = row as {
                  userId: string;
                  weaponMasterId: string;
                  quantity: number;
                };
                currentStash.push({
                  id: `st-${entry.weaponMasterId}`,
                  ...entry,
                });
              }
            }
          },
        }),
        update: (table: unknown) => ({
          set: (values: { weight?: number }) => ({
            where: async () => {
              if (table === characters && values.weight !== undefined) {
                updatedWeight = values.weight;
              }
            },
          }),
        }),
      }),
  );

  const response = await syncLoadoutWithStash(database, "u1", "c1", {
    equipment: [{ weaponMasterId: rifle.id, slotIndex: 0 }],
    inventory: [],
  });

  assert.deepEqual(lockCalls, ["lockUser", "lockCharacter"]);
  assert.equal(response.status, "success");
  assert.equal(response.weight, 5);
  assert.equal(response.equipment.length, 1);
  assert.equal(response.equipment[0]?.weaponMaster?.id, rifle.id);
  assert.equal(response.stash.length, 1);
  assert.equal(response.stash[0]?.weaponMasterId, sword.id);
  assert.equal(response.stash[0]?.quantity, 1);
});

test("syncLoadoutWithStash는 탐사 중(409), 타 유저 소유(403), 수량 초과(400), 중량 초과(400), 소모품 장착(400)을 거부하고 DB를 변경하지 않는다", async (t) => {
  const sword = {
    id: "wpn-sword",
    name: "단검",
    iconKey: "sword",
    weight: 4,
    value: 100,
    damage: 10,
    staminaCost: 2,
    cooldownTicks: 3,
    castTicks: 1,
    description: null,
    effect: null,
  };
  const heavyArmor = {
    id: "wpn-heavy",
    name: "중갑",
    iconKey: "heavy",
    weight: 12,
    value: 200,
    damage: 1,
    staminaCost: 1,
    cooldownTicks: 1,
    castTicks: 1,
    description: null,
    effect: null,
  };
  const bandage = {
    id: "cons-bandage",
    name: "붕대",
    iconKey: "bandage",
    weight: 1,
    value: 30,
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 0,
    castTicks: 0,
    description: null,
    effect: { itemKind: "CONSUMABLE", consumable: { hpRestore: 20 } },
  };
  const masters = [sword, heavyArmor, bandage];

  async function expectRejectedWithoutMutation(options: {
    userId: string;
    characterOwnerId?: string;
    isRaiding?: boolean;
    otherRaiding?: boolean;
    maxWeight?: number;
    input: {
      equipment: { weaponMasterId: string; slotIndex: number }[];
      inventory: {
        weaponMasterId: string;
        slotIndex: number;
        quantity: number;
      }[];
    };
    expectedStatus: number;
  }) {
    const database = createTestDb();
    t.after(() => database.$disconnect());
    let writes = 0;

    Reflect.set(
      database,
      "transaction",
      async (cb: (tx: unknown) => Promise<unknown>) =>
        cb({
          execute: async () => [],
          query: {
            characters: {
              findFirst: async () => ({
                id: "c1",
                userId: options.characterOwnerId ?? "u1",
                maxWeight: options.maxWeight ?? 10,
                weight: 4,
                isRaiding: options.isRaiding ?? false,
                activeRaid: null,
              }),
              findMany: async () =>
                options.otherRaiding ? [{ id: "c2" }] : [],
            },
            stashItems: {
              findMany: async () => [
                {
                  id: "st-heavy",
                  userId: "u1",
                  weaponMasterId: heavyArmor.id,
                  quantity: 1,
                },
                {
                  id: "st-bandage",
                  userId: "u1",
                  weaponMasterId: bandage.id,
                  quantity: 2,
                },
              ],
            },
            characterWeapons: {
              findMany: async () => [
                {
                  id: "cw-1",
                  characterId: "c1",
                  weaponMasterId: sword.id,
                  slotIndex: 0,
                },
              ],
            },
            raidInventoryItems: {
              findMany: async () => [],
            },
            weaponMasters: {
              findMany: async () => masters,
            },
          },
          delete: () => ({
            where: async () => {
              writes++;
            },
          }),
          insert: () => ({
            values: async () => {
              writes++;
            },
          }),
          update: () => ({
            set: () => ({
              where: async () => {
                writes++;
              },
            }),
          }),
        }),
    );

    await assert.rejects(
      () => syncLoadoutWithStash(database, options.userId, "c1", options.input),
      (error: unknown) =>
        error instanceof InventoryError &&
        error.statusCode === options.expectedStatus,
    );
    assert.equal(writes, 0);
  }

  // 1. 탐사 중 캐릭터 (409)
  await expectRejectedWithoutMutation({
    userId: "u1",
    isRaiding: true,
    input: { equipment: [], inventory: [] },
    expectedStatus: 409,
  });

  // 1b. 같은 계정의 다른 캐릭터가 탐사 중 (409)
  await expectRejectedWithoutMutation({
    userId: "u1",
    otherRaiding: true,
    input: { equipment: [], inventory: [] },
    expectedStatus: 409,
  });

  // 2. 타 유저 소유 캐릭터 (403)
  await expectRejectedWithoutMutation({
    userId: "other-user",
    characterOwnerId: "u1",
    input: { equipment: [], inventory: [] },
    expectedStatus: 403,
  });

  // 3. 수량 초과 (400)
  await expectRejectedWithoutMutation({
    userId: "u1",
    input: {
      equipment: [
        { weaponMasterId: sword.id, slotIndex: 0 },
        { weaponMasterId: sword.id, slotIndex: 1 },
      ],
      inventory: [],
    },
    expectedStatus: 400,
  });

  // 4. 중량 초과 (400)
  await expectRejectedWithoutMutation({
    userId: "u1",
    maxWeight: 10,
    input: {
      equipment: [{ weaponMasterId: heavyArmor.id, slotIndex: 0 }],
      inventory: [],
    },
    expectedStatus: 400,
  });

  // 5. 소모품 장착 시도 (400)
  await expectRejectedWithoutMutation({
    userId: "u1",
    input: {
      equipment: [{ weaponMasterId: bandage.id, slotIndex: 0 }],
      inventory: [],
    },
    expectedStatus: 400,
  });
});

test("POST /character/:characterId/loadout/sync 라우트는 소유권(403)과 탐사 중(409) 오류를 매핑한다", async (t) => {
  const database = createTestDb();
  const app = buildApp({ database, logger: false });
  t.after(() => app.close());

  let ownerUserId = "other-user";
  Reflect.set(database, "select", () => ({
    from: () => ({
      leftJoin: () => ({
        where: () => ({
          limit: async () => [
            {
              userId: "test-user",
              storyTier: 0,
              credits: 0,
              selectedCharacterId: "c",
              characterId: "c",
              characterOwnerUserId: ownerUserId,
            },
          ],
        }),
      }),
    }),
  }));

  const forbidden = await app.inject({
    method: "POST",
    url: "/character/c/loadout/sync",
    headers: { "x-dev-user-id": "test-user" },
    payload: { equipment: [], inventory: [] },
  });
  assert.equal(forbidden.statusCode, 403);

  ownerUserId = "test-user";
  Reflect.set(database, "transaction", async () => {
    throw new InventoryError("Stash is unavailable during a raid", 409);
  });

  const conflict = await app.inject({
    method: "POST",
    url: "/character/c/loadout/sync",
    headers: { "x-dev-user-id": "test-user" },
    payload: { equipment: [], inventory: [] },
  });
  assert.equal(conflict.statusCode, 409);
});

test("computeInventoryWeight는 DB 조회 없이 장비와 배낭 스냅샷 중량을 정확히 합산한다", () => {
  assert.equal(computeInventoryWeight([], []), 0);
  assert.equal(
    computeInventoryWeight(
      [{ weaponMaster: { weight: 4 } }, { weaponMaster: { weight: 3 } }],
      [
        { quantity: 2, weaponMaster: { weight: 5 } },
        { quantity: 3, weaponMaster: { weight: 1 } },
      ],
    ),
    20,
  );
});

test("putManyInBackpack과 putInBackpack은 사전 로드 배낭 스냅샷 전달 시 raidInventoryItems 재조회를 생략한다", async () => {
  let findManyCalls = 0;
  let updateCalls = 0;
  let insertCalls = 0;
  const insertedRows: {
    characterId: string;
    weaponMasterId: string;
    slotIndex: number;
    quantity: number;
  }[] = [];

  const tx = {
    query: {
      raidInventoryItems: {
        findMany: async () => {
          findManyCalls++;
          throw new Error(
            "existingItems 전달 시 findMany를 호출하면 안 됩니다",
          );
        },
      },
    },
    update: (table: unknown) => ({
      set: () => ({
        where: async () => {
          if (table === raidInventoryItems) updateCalls++;
        },
      }),
    }),
    insert: (table: unknown) => ({
      values: async (rows: unknown) => {
        if (table === raidInventoryItems) {
          insertCalls++;
          const list = Array.isArray(rows) ? rows : [rows];
          for (const row of list) {
            insertedRows.push(
              row as {
                characterId: string;
                weaponMasterId: string;
                slotIndex: number;
                quantity: number;
              },
            );
          }
        }
      },
    }),
  } as unknown as Tx;

  // 비정렬 스냅샷을 넘겨도 slotIndex 오름차순 기준으로 스택 갱신 및 빈 슬롯(1) 할당을 수행한다
  const preloaded = [
    { id: "inv-2", weaponMasterId: "existing-a", slotIndex: 2, quantity: 3 },
    { id: "inv-0", weaponMasterId: "existing-a", slotIndex: 0, quantity: 1 },
  ];
  await putManyInBackpack(
    tx,
    "c1",
    [
      { weaponMasterId: "existing-a", quantity: 2 },
      { weaponMasterId: "fresh-item", quantity: 4 },
    ],
    preloaded,
  );
  assert.equal(findManyCalls, 0);
  assert.equal(updateCalls, 1);
  assert.equal(insertCalls, 1);
  assert.deepEqual(insertedRows, [
    {
      characterId: "c1",
      weaponMasterId: "fresh-item",
      slotIndex: 1,
      quantity: 4,
    },
  ]);

  // 빈 배낭 스냅샷([])으로 putInBackpack 호출 시에도 findMany 0회
  await putInBackpack(tx, "c1", "solo-item", 2, []);
  assert.equal(findManyCalls, 0);
  assert.equal(insertCalls, 2);
  assert.deepEqual(insertedRows[1], {
    characterId: "c1",
    weaponMasterId: "solo-item",
    slotIndex: 0,
    quantity: 2,
  });
});

test("moveStashItem·unequipAllEquipment·unequipOtherCharactersEquipment는 라우트에서 전달된 actorUserId로 resolveCharacterOwnerId 사전 조회를 생략한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  Reflect.set(database, "select", () => ({
    from: () => ({
      leftJoin: () => ({
        where: () => ({
          limit: async () => [
            {
              userId: "u1",
              storyTier: 0,
              credits: 0,
              selectedCharacterId: "c1",
              characterId: "c1",
              characterOwnerUserId: "u1",
            },
          ],
        }),
      }),
    }),
  }));

  let events: string[] = [];
  let characterFindFirstCalls = 0;
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        execute: async () => {
          events.push("lock");
          return [];
        },
        query: {
          characters: {
            findFirst: async () => {
              characterFindFirstCalls += 1;
              events.push("characters.findFirst");
              return {
                id: "c1",
                userId: "u1",
                isRaiding: false,
                activeRaid: null,
              };
            },
            findMany: async () => [],
          },
          characterWeapons: {
            findMany: async () => [],
          },
          raidInventoryItems: {
            findFirst: async () => null,
            findMany: async () => [],
          },
          stashItems: {
            findMany: async () => [
              {
                id: "s1",
                userId: "u1",
                weaponMasterId: "wpn-1",
                quantity: 1,
                weaponMaster: { id: "wpn-1", weight: 1, value: 1 },
              },
            ],
          },
        },
        insert: () => ({
          values: async () => undefined,
        }),
        delete: () => ({
          where: async () => undefined,
        }),
        update: () => ({
          set: () => ({
            where: async () => undefined,
          }),
        }),
      }),
  );

  const app = buildApp({ database, logger: false });
  t.after(() => app.close());
  const headers = { "x-dev-user-id": "u1" };

  // 1) POST /character/:characterId/inventory/move
  events = [];
  characterFindFirstCalls = 0;
  const moveRes = await app.inject({
    method: "POST",
    url: "/character/c1/inventory/move",
    headers,
    payload: {
      direction: "to_backpack",
      weaponMasterId: "wpn-1",
      slotIndex: 0,
    },
  });
  assert.equal(moveRes.statusCode, 200);
  assert.equal(characterFindFirstCalls, 1);
  assert.deepEqual(events, ["lock", "lock", "characters.findFirst"]);

  // 2) POST /character/:characterId/equipment/unequip-all
  events = [];
  characterFindFirstCalls = 0;
  const unequipAllRes = await app.inject({
    method: "POST",
    url: "/character/c1/equipment/unequip-all",
    headers,
  });
  assert.equal(unequipAllRes.statusCode, 200);
  assert.equal(characterFindFirstCalls, 1);
  assert.deepEqual(events, ["lock", "lock", "characters.findFirst"]);

  // 3) POST /character/:characterId/equipment/unequip-others
  events = [];
  characterFindFirstCalls = 0;
  const unequipOthersRes = await app.inject({
    method: "POST",
    url: "/character/c1/equipment/unequip-others",
    headers,
  });
  assert.equal(unequipOthersRes.statusCode, 200);
  assert.equal(characterFindFirstCalls, 1);
  assert.deepEqual(events, ["lock", "lock", "characters.findFirst"]);

  // 4) actorUserId 없이 직접 호출하면 resolveCharacterOwnerId 폴백이 유지된다
  events = [];
  characterFindFirstCalls = 0;
  await unequipOtherCharactersEquipment(database, "c1");
  assert.equal(characterFindFirstCalls, 2);
  assert.deepEqual(events, [
    "characters.findFirst",
    "lock",
    "lock",
    "characters.findFirst",
  ]);
});

test("useBaseConsumable은 비소모품 아이템에 대해 DB 수량 차감/삭제 전에 InventoryError를 발생시킨다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const baseCharacter = {
    id: "char-1",
    userId: "user-1",
    hp: 60,
    maxHp: 100,
    fatigue: 40,
    maxFatigue: 100,
    weight: 10,
    isRaiding: false,
    activeFoodBuff: null,
    activeRaid: null,
  };

  let updateCalls = 0;
  let deleteCalls = 0;

  const mockTx = {
    execute: async () => [],
    query: {
      characters: {
        findFirst: async () => baseCharacter,
      },
      raidInventoryItems: {
        findFirst: async () => ({
          id: "inv-1",
          characterId: "char-1",
          weaponMasterId: "wpn-1",
          slotIndex: 0,
          quantity: 2,
          weaponMaster: {
            id: "wpn-1",
            name: "철 파이프",
            effect: { kind: "EQUIPMENT" },
          },
        }),
        findMany: async () => [],
      },
      stashItems: {
        findFirst: async () => ({
          id: "stash-1",
          userId: "user-1",
          weaponMasterId: "mat-1",
          quantity: 1,
          weaponMaster: {
            id: "mat-1",
            name: "고철",
            effect: null,
          },
        }),
      },
      characterWeapons: {
        findMany: async () => [],
      },
    },
    update: () => {
      updateCalls += 1;
      return {
        set: () => ({
          where: async () => {},
        }),
      };
    },
    delete: () => {
      deleteCalls += 1;
      return {
        where: async () => {},
      };
    },
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  await assert.rejects(
    () =>
      useBaseConsumable(database, "user-1", "char-1", {
        source: "backpack",
        slotIndex: 0,
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.message === "Item is not consumable",
  );
  assert.equal(updateCalls, 0);
  assert.equal(deleteCalls, 0);

  await assert.rejects(
    () =>
      useBaseConsumable(database, "user-1", "char-1", {
        source: "stash",
        weaponMasterId: "mat-1",
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.message === "Item is not consumable",
  );
  assert.equal(updateCalls, 0);
  assert.equal(deleteCalls, 0);
});

test("useBaseConsumable은 backpack/stash 경로에서 수량 차감·회복 상한·FOOD 버프·무게 재계산과 누락 오류를 유지한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const existingBuff = {
    id: "food-prev",
    name: "이전 음식",
    maxHpBonus: 5,
  };

  let characterState = {
    id: "char-1",
    userId: "user-1",
    hp: 90,
    maxHp: 100,
    fatigue: 85,
    maxFatigue: 100,
    weight: 12,
    isRaiding: false,
    activeFoodBuff: existingBuff,
    activeRaid: null,
  };

  let backpackRow: {
    id: string;
    characterId: string;
    weaponMasterId: string;
    slotIndex: number;
    quantity: number;
    weaponMaster: { id: string; name: string; effect: unknown };
  } | null = {
    id: "inv-food",
    characterId: "char-1",
    weaponMasterId: "ration-1",
    slotIndex: 0,
    quantity: 2,
    weaponMaster: {
      id: "ration-1",
      name: "전투식량",
      effect: {
        consumable: {
          category: "FOOD",
          hpRestore: 30,
          fatigueRestore: 25,
          useMinutes: 5,
          buff: { maxHpBonus: 15 },
        },
      },
    },
  };

  let stashRow: {
    id: string;
    userId: string;
    weaponMasterId: string;
    quantity: number;
    weaponMaster: { id: string; name: string; effect: unknown };
  } | null = {
    id: "stash-med",
    userId: "user-1",
    weaponMasterId: "medkit",
    quantity: 1,
    weaponMaster: {
      id: "medkit",
      name: "구급상자",
      effect: {
        consumable: {
          category: "MEDICAL",
          hpRestore: 25,
          fatigueRestore: 10,
          useMinutes: 0,
        },
      },
    },
  };

  const updatedTables: unknown[] = [];
  const deletedTables: unknown[] = [];
  const characterUpdates: Record<string, unknown>[] = [];
  let weightQueryCount = 0;

  const mockTx = {
    execute: async () => [],
    query: {
      characters: {
        findFirst: async () => characterState,
      },
      raidInventoryItems: {
        findFirst: async () => backpackRow,
        findMany: async () => {
          weightQueryCount += 1;
          return [{ quantity: 1, weaponMaster: { weight: 4, value: 10 } }];
        },
      },
      stashItems: {
        findFirst: async () => stashRow,
      },
      characterWeapons: {
        findMany: async () => [{ weaponMaster: { weight: 3, value: 20 } }],
      },
    },
    update: (table: unknown) => {
      updatedTables.push(table);
      return {
        set: (values: Record<string, unknown>) => ({
          where: async () => {
            if (table === characters) {
              characterUpdates.push(values);
            }
          },
        }),
      };
    },
    delete: (table: unknown) => {
      deletedTables.push(table);
      return {
        where: async () => {},
      };
    },
  };

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockTx),
  );

  // 1) backpack FOOD (quantity > 1 -> UPDATE, 무게 재계산, FOOD 버프 갱신)
  const backpackResult = await useBaseConsumable(database, "user-1", "char-1", {
    source: "backpack",
    slotIndex: 0,
  });
  assert.deepEqual(backpackResult, {
    status: "success",
    hp: 100,
    fatigue: 100,
    weight: 7,
    activeFoodBuff: {
      id: "ration-1",
      name: "전투식량",
      maxHpBonus: 15,
    },
  });
  assert.deepEqual(updatedTables, [raidInventoryItems, characters]);
  assert.deepEqual(deletedTables, []);
  assert.equal(weightQueryCount, 1);

  // 2) stash MEDICAL (quantity === 1 -> DELETE, 무게 유지, 기존 FOOD 버프 유지)
  updatedTables.length = 0;
  deletedTables.length = 0;
  characterUpdates.length = 0;
  characterState = {
    ...characterState,
    hp: 50,
    fatigue: 60,
    weight: 12,
    activeFoodBuff: existingBuff,
  };
  const stashResult = await useBaseConsumable(database, "user-1", "char-1", {
    source: "stash",
    weaponMasterId: "medkit",
  });
  assert.deepEqual(stashResult, {
    status: "success",
    hp: 75,
    fatigue: 70,
    weight: 12,
    activeFoodBuff: existingBuff,
  });
  assert.deepEqual(updatedTables, [characters]);
  assert.deepEqual(deletedTables, [stashItems]);
  assert.equal(weightQueryCount, 1);
  assert.equal("activeFoodBuff" in characterUpdates[0]!, false);

  // 3) 누락 항목 에러 메시지 유지
  backpackRow = null;
  await assert.rejects(
    () =>
      useBaseConsumable(database, "user-1", "char-1", {
        source: "backpack",
        slotIndex: 0,
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.message === "Item not found in backpack",
  );

  stashRow = null;
  await assert.rejects(
    () =>
      useBaseConsumable(database, "user-1", "char-1", {
        source: "stash",
        weaponMasterId: "medkit",
      }),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.message === "Item not found in stash",
  );
});
