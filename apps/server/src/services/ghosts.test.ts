import assert from "node:assert/strict";
import { test } from "node:test";
import { type BattleCombatant, seopoMapVersion } from "@webgame/types";
import {
  ghostSnapshots,
  type TransactionClient,
  type WeaponMaster,
} from "../db";
import { gameRules } from "../logic/rules";
import { recordGhosts } from "./ghosts";

type GhostSnapshotInsert = typeof ghostSnapshots.$inferInsert;

interface MockCharacter {
  id: string;
  userId: string;
  displayName: string | null;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  staminaRegen: number;
  weight: number;
  maxWeight: number;
  variantId: string | null;
  geneProfile: { slots: string[] } | null;
  variant: { definition: { name: string } | null } | null;
  weapons: Array<{ slotIndex: number; weaponMaster: WeaponMaster }>;
}

interface InsertCallRecord {
  table: unknown;
  values: GhostSnapshotInsert[];
  conflictTarget: unknown;
}

function makeWeaponMaster(overrides: Partial<WeaponMaster> = {}): WeaponMaster {
  return {
    id: "weapon-1",
    name: "파이프",
    damage: 12,
    staminaCost: 4,
    cooldownTicks: 3,
    castTicks: 1,
    weight: 3,
    value: 20,
    description: null,
    iconKey: "pipe",
    effect: null,
    ...overrides,
  };
}

function makeCharacter(overrides: Partial<MockCharacter> = {}): MockCharacter {
  return {
    id: "char-1",
    userId: "user-1",
    displayName: "테스트 생존자",
    hp: 100,
    maxHp: 100,
    stamina: 80,
    maxStamina: 100,
    staminaRegen: 10,
    weight: 12,
    maxWeight: 50,
    variantId: "legacy-origin",
    geneProfile: { slots: ["gene-a"] },
    variant: { definition: { name: "원형 생존자" } },
    weapons: [{ slotIndex: 0, weaponMaster: makeWeaponMaster() }],
    ...overrides,
  };
}

function createRecordGhostsMockTx(character: MockCharacter | null) {
  let selectCalls = 0;
  const insertCalls: InsertCallRecord[] = [];
  const storedSnapshots = new Map<string, GhostSnapshotInsert>();

  const tx = {
    query: {
      characters: {
        findFirst: async () => character ?? undefined,
      },
    },
    select: () => {
      selectCalls += 1;
      throw new Error(
        "recordGhosts는 ghostSnapshots를 사전 SELECT하지 않아야 한다",
      );
    },
    insert: (table: unknown) => ({
      values: (rows: GhostSnapshotInsert | GhostSnapshotInsert[]) => {
        const list = Array.isArray(rows) ? rows : [rows];
        return {
          onConflictDoNothing: async (config?: { target?: unknown }) => {
            insertCalls.push({
              table,
              values: list,
              conflictTarget: config?.target,
            });
            for (const row of list) {
              const key = `${row.raidId ?? "null"}:${row.time}:${row.nodeId}`;
              if (!storedSnapshots.has(key)) {
                storedSnapshots.set(key, row);
              }
            }
          },
        };
      },
    }),
  };

  return {
    tx: tx as unknown as TransactionClient,
    getSelectCalls: () => selectCalls,
    insertCalls,
    storedSnapshots,
  };
}

test("recordGhosts는 캐릭터가 없으면 예외를 던지고, hp <= 0이거나 visits가 비어 있으면 조기 반환한다", async () => {
  const missing = createRecordGhostsMockTx(null);
  await assert.rejects(
    () =>
      recordGhosts(missing.tx, "char-missing", "raid-1", [
        { nodeId: 0, time: 0 },
      ]),
    /Character not found/,
  );
  assert.equal(missing.getSelectCalls(), 0);
  assert.equal(missing.insertCalls.length, 0);

  const dead = createRecordGhostsMockTx(makeCharacter({ hp: 0 }));
  await recordGhosts(dead.tx, "char-1", "raid-1", [{ nodeId: 0, time: 0 }]);
  assert.equal(dead.getSelectCalls(), 0);
  assert.equal(dead.insertCalls.length, 0);

  const empty = createRecordGhostsMockTx(makeCharacter({ hp: 100 }));
  await recordGhosts(empty.tx, "char-1", "raid-1", []);
  assert.equal(empty.getSelectCalls(), 0);
  assert.equal(empty.insertCalls.length, 0);
});

test("recordGhosts는 사전 SELECT와 중복 JSON 직렬화 없이 입력 중복만 제거해 onConflictDoNothing으로 삽입한다", async () => {
  const character = makeCharacter();
  const mock = createRecordGhostsMockTx(character);

  let stringifyCalls = 0;
  let parseCalls = 0;
  const originalStringify = JSON.stringify;
  const originalParse = JSON.parse;
  JSON.stringify = ((...args: Parameters<typeof JSON.stringify>) => {
    stringifyCalls += 1;
    return originalStringify(...args);
  }) as typeof JSON.stringify;
  JSON.parse = ((...args: Parameters<typeof JSON.parse>) => {
    parseCalls += 1;
    return originalParse(...args);
  }) as typeof JSON.parse;

  try {
    await recordGhosts(mock.tx, character.id, "raid-1", [
      { nodeId: 10, time: 5 },
      { nodeId: 10, time: 5 },
      { nodeId: 11, time: 12 },
    ]);
  } finally {
    JSON.stringify = originalStringify;
    JSON.parse = originalParse;
  }

  assert.equal(mock.getSelectCalls(), 0);
  assert.equal(stringifyCalls, 0);
  assert.equal(parseCalls, 0);
  assert.equal(mock.insertCalls.length, 1);

  const call = mock.insertCalls[0]!;
  assert.equal(call.table, ghostSnapshots);
  assert.deepEqual(call.conflictTarget, [
    ghostSnapshots.raidId,
    ghostSnapshots.time,
    ghostSnapshots.nodeId,
  ]);
  assert.equal(call.values.length, 2);

  const [first, second] = call.values;
  assert.equal(first?.raidId, "raid-1");
  assert.equal(first?.nodeId, "10");
  assert.equal(first?.time, 5);
  assert.equal(first?.rulesVersion, gameRules.ghost.rulesVersion);
  assert.equal(first?.mapVersion, seopoMapVersion);
  const firstCombatant = first?.combatant as BattleCombatant;
  assert.equal(firstCombatant.time, 5);
  assert.equal(firstCombatant.displayName, "테스트 생존자");
  assert.equal(firstCombatant.weapons[0]?.damage, 12);
  assert.deepEqual(firstCombatant.geneIds, ["gene-a"]);

  assert.equal(second?.nodeId, "11");
  assert.equal(second?.time, 12);
  const secondCombatant = second?.combatant as BattleCombatant;
  assert.equal(secondCombatant.time, 12);
});

test("recordGhosts는 M회 연속 이동과 동일 (raidId, time, nodeId) 재시도에서 읽기 쿼리 0회를 유지하고 최초 행을 보존한다", async () => {
  const character = makeCharacter({ hp: 100 });
  const mock = createRecordGhostsMockTx(character);
  const moveCount = 10;

  for (let step = 1; step <= moveCount; step += 1) {
    character.hp = 100 - step;
    await recordGhosts(mock.tx, character.id, "raid-1", [
      { nodeId: step, time: step * 5 },
    ]);
  }

  // 기존 (raidId, time, nodeId)와 겹치는 재시도 + 신규 방문을 함께 전달한다.
  character.hp = 1;
  await recordGhosts(mock.tx, character.id, "raid-1", [
    { nodeId: 3, time: 15 },
    { nodeId: 11, time: 55 },
  ]);

  assert.equal(
    mock.getSelectCalls(),
    0,
    "M회 연속 이동 및 재시도 동안 ghostSnapshots 사전 SELECT는 0회여야 한다",
  );
  assert.equal(mock.insertCalls.length, moveCount + 1);
  assert.equal(mock.storedSnapshots.size, moveCount + 1);
  assert.equal(mock.storedSnapshots.get("raid-1:15:3")?.hp, 97);
  assert.equal(mock.storedSnapshots.get("raid-1:55:11")?.hp, 1);
});
