import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BASE_CHARACTER_STATS,
  type CharacterGeneProfile,
  computeCharacterStatsFromGenes,
  GENE_REROLL_CREDIT_COST,
  GENE_REROLL_MATERIAL_ID,
  GENE_SLOT_COUNT,
} from "@webgame/types";
import {
  characters,
  createDatabase,
  stashItems,
  type TransactionClient,
  users,
} from "../db";
import {
  commitCharacterGeneReroll,
  ensureCharacterGeneProfile,
  rerollCharacterGeneSlot,
} from "./genes";
import { InventoryError } from "./inventory";

interface MockStashRow {
  id: string;
  userId: string;
  weaponMasterId: string;
  quantity: number;
}

interface MockCharacterRow {
  id: string;
  userId: string;
  hp: number;
  stamina: number;
  fatigue: number;
  geneProfile: CharacterGeneProfile | null;
  variant?: { definitionId: string } | null;
}

function createTestDb() {
  return createDatabase("postgresql://test:test@127.0.0.1:1/webgame_test");
}

function buildFilledGeneSlots(
  overrides: Record<number, string> = {},
): string[] {
  const slots = Array.from({ length: GENE_SLOT_COUNT }, () => "gene-c-melee");
  for (const [index, geneId] of Object.entries(overrides)) {
    slots[Number(index)] = geneId;
  }
  return slots;
}

function extractSqlString(query: unknown): string {
  const chunks = (query as { queryChunks?: unknown[] } | null | undefined)
    ?.queryChunks;
  if (!Array.isArray(chunks)) return "";
  return chunks
    .map((chunk) => {
      const value = (chunk as { value?: unknown } | null | undefined)?.value;
      if (Array.isArray(value)) return value.join("");
      return typeof value === "string" ? value : "";
    })
    .join("");
}

function createMockGeneTx(options: {
  credits: number;
  character: MockCharacterRow;
  stashRows?: MockStashRow[];
}) {
  const operations: string[] = [];
  const stashUpdates: Array<{ quantity: number }> = [];
  const stashDeletes: number[] = [];
  const userCreditUpdates: Array<{ credits: number }> = [];
  const characterUpdates: Array<Record<string, unknown>> = [];
  const currentStashRows = (options.stashRows ?? []).map((row) => ({ ...row }));
  const currentCharacter: MockCharacterRow = {
    ...options.character,
    geneProfile: options.character.geneProfile
      ? {
          slots: [...options.character.geneProfile.slots],
          pendingReroll: options.character.geneProfile.pendingReroll
            ? {
                ...options.character.geneProfile.pendingReroll,
                candidateGeneIds: [
                  ...options.character.geneProfile.pendingReroll
                    .candidateGeneIds,
                ],
              }
            : null,
        }
      : null,
  };

  const tx = {
    execute: async (query: unknown) => {
      const sqlText = extractSqlString(query);
      if (sqlText.includes('"User"')) {
        operations.push("lockUser");
      } else if (sqlText.includes('"Character"')) {
        operations.push("lockCharacter");
      } else {
        operations.push("execute");
      }
      return [{ id: options.character.userId }];
    },
    query: {
      characters: {
        findMany: async () => {
          operations.push("assertUserNotRaiding");
          return [];
        },
        findFirst: async () => {
          operations.push("characters.findFirst");
          return currentCharacter;
        },
      },
      users: {
        findFirst: async () => {
          operations.push("users.findFirst");
          return {
            id: options.character.userId,
            credits: options.credits,
          };
        },
      },
      stashItems: {
        findMany: async () => {
          operations.push("stashItems.findMany");
          return currentStashRows.map((row) => ({ ...row }));
        },
      },
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (table === stashItems) {
            operations.push("stashItems.update");
            stashUpdates.push({ quantity: Number(values.quantity) });
          } else if (table === users) {
            operations.push("users.update");
            userCreditUpdates.push({ credits: Number(values.credits) });
          } else if (table === characters) {
            operations.push("characters.update");
            characterUpdates.push({ ...values });
            if ("geneProfile" in values) {
              currentCharacter.geneProfile =
                values.geneProfile as CharacterGeneProfile | null;
            }
          }
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === stashItems) {
          operations.push("stashItems.delete");
          stashDeletes.push(stashDeletes.length + 1);
        }
      },
    }),
  };

  return {
    tx: tx as unknown as TransactionClient,
    operations,
    stashUpdates,
    stashDeletes,
    userCreditUpdates,
    characterUpdates,
  };
}

test("rerollCharacterGeneSlot은 removeFromStash로 다중 행 창고 재료를 합산 차감하고 중복 행을 정리한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const ampouleItemId = "gene-ampoule-haerin";
  const mockState = createMockGeneTx({
    credits: GENE_REROLL_CREDIT_COST + 500,
    character: {
      id: "char-1",
      userId: "user-1",
      hp: 100,
      stamina: 100,
      fatigue: 100,
      geneProfile: {
        slots: buildFilledGeneSlots(),
        pendingReroll: null,
      },
      variant: { definitionId: "legacy-survivor" },
    },
    stashRows: [
      {
        id: "gel-row-1",
        userId: "user-1",
        weaponMasterId: GENE_REROLL_MATERIAL_ID,
        quantity: 1,
      },
      {
        id: "gel-row-2",
        userId: "user-1",
        weaponMasterId: GENE_REROLL_MATERIAL_ID,
        quantity: 2,
      },
      {
        id: "amp-row-1",
        userId: "user-1",
        weaponMasterId: ampouleItemId,
        quantity: 1,
      },
      {
        id: "amp-row-2",
        userId: "user-1",
        weaponMasterId: ampouleItemId,
        quantity: 1,
      },
    ],
  });

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockState.tx),
  );

  const result = await rerollCharacterGeneSlot(
    database,
    "user-1",
    "char-1",
    0,
    ampouleItemId,
  );

  assert.equal(result.credits, 500);
  assert.equal(result.geneProfile.pendingReroll?.slotIndex, 0);
  assert.equal(result.geneProfile.pendingReroll?.ampouleItemId, ampouleItemId);
  assert.ok(
    (result.geneProfile.pendingReroll?.candidateGeneIds.length ?? 0) > 0,
  );
  // 멸균 생체 젤 (1 + 2 - 1 = 2, 중복 행 1개 삭제) + 유전자 앰플 (1 + 1 - 1 = 1, 중복 행 1개 삭제)
  assert.deepEqual(mockState.stashUpdates, [{ quantity: 2 }, { quantity: 1 }]);
  assert.equal(mockState.stashDeletes.length, 2);
  assert.deepEqual(mockState.userCreditUpdates, [{ credits: 500 }]);
  assert.deepEqual(mockState.operations.slice(0, 3), [
    "lockUser",
    "assertUserNotRaiding",
    "lockCharacter",
  ]);
});

test("rerollCharacterGeneSlot은 멸균 생체 젤이 부족하면 400 InventoryError를 던지고 상태를 변경하지 않는다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const mockState = createMockGeneTx({
    credits: GENE_REROLL_CREDIT_COST + 500,
    character: {
      id: "char-1",
      userId: "user-1",
      hp: 100,
      stamina: 100,
      fatigue: 100,
      geneProfile: {
        slots: buildFilledGeneSlots(),
        pendingReroll: null,
      },
      variant: { definitionId: "legacy-survivor" },
    },
    stashRows: [],
  });

  let rolledBack = false;
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      try {
        return await cb(mockState.tx);
      } catch (error) {
        rolledBack = true;
        throw error;
      }
    },
  );

  await assert.rejects(
    () => rerollCharacterGeneSlot(database, "user-1", "char-1", 0),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 400 &&
      error.message === "창고에 멸균 생체 젤이(가) 부족합니다.",
  );

  assert.equal(rolledBack, true);
  assert.equal(mockState.stashUpdates.length, 0);
  assert.equal(mockState.stashDeletes.length, 0);
  assert.equal(mockState.userCreditUpdates.length, 0);
  assert.equal(mockState.characterUpdates.length, 0);
});

test("rerollCharacterGeneSlot은 유전자 앰플이 부족하면 400 InventoryError를 던지고 트랜잭션을 롤백한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const mockState = createMockGeneTx({
    credits: GENE_REROLL_CREDIT_COST + 500,
    character: {
      id: "char-1",
      userId: "user-1",
      hp: 100,
      stamina: 100,
      fatigue: 100,
      geneProfile: {
        slots: buildFilledGeneSlots(),
        pendingReroll: null,
      },
      variant: { definitionId: "legacy-survivor" },
    },
    stashRows: [
      {
        id: "gel-row-1",
        userId: "user-1",
        weaponMasterId: GENE_REROLL_MATERIAL_ID,
        quantity: 2,
      },
    ],
  });

  let rolledBack = false;
  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => {
      try {
        return await cb(mockState.tx);
      } catch (error) {
        rolledBack = true;
        throw error;
      }
    },
  );

  await assert.rejects(
    () =>
      rerollCharacterGeneSlot(
        database,
        "user-1",
        "char-1",
        0,
        "gene-ampoule-haerin",
      ),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 400 &&
      error.message === "창고에 유전자 앰플이(가) 부족합니다.",
  );

  assert.equal(rolledBack, true);
  assert.equal(mockState.userCreditUpdates.length, 0);
  assert.equal(mockState.characterUpdates.length, 0);
});

test("ensureCharacterGeneProfile은 초기 유전자 프로필 생성 시 현재 스탯을 새 최대치 이하로 클램핑한다", async () => {
  const mockState = createMockGeneTx({
    credits: 0,
    character: {
      id: "char-1",
      userId: "user-1",
      hp: 9999,
      stamina: 9999,
      fatigue: 9999,
      geneProfile: null,
      variant: { definitionId: "legacy-survivor" },
    },
  });

  const profile = await ensureCharacterGeneProfile(mockState.tx, "char-1");
  const expectedStats = computeCharacterStatsFromGenes(
    BASE_CHARACTER_STATS,
    profile.slots,
  );

  assert.equal(profile.slots.length, GENE_SLOT_COUNT);
  assert.equal(mockState.characterUpdates.length, 1);
  assert.deepEqual(mockState.characterUpdates[0], {
    geneProfile: profile,
    maxHp: expectedStats.maxHp,
    hp: expectedStats.maxHp,
    maxStamina: expectedStats.maxStamina,
    stamina: expectedStats.maxStamina,
    staminaRegen: expectedStats.staminaRegen,
    maxFatigue: expectedStats.maxFatigue,
    fatigue: expectedStats.maxFatigue,
    maxWeight: expectedStats.maxWeight,
  });
});

test("commitCharacterGeneReroll은 최대치 하락 시 hp, stamina, fatigue를 새 최대치로 클램핑한다", async (t) => {
  const database = createTestDb();
  t.after(() => database.$disconnect());

  const initialSlots = buildFilledGeneSlots({
    0: "gene-c-hp",
    1: "gene-c-stamina",
    2: "gene-c-fatigue",
  });
  const initialStats = computeCharacterStatsFromGenes(
    BASE_CHARACTER_STATS,
    initialSlots,
  );
  const expectedSlots = [...initialSlots];
  expectedSlots[0] = "gene-c-melee";
  const expectedStats = computeCharacterStatsFromGenes(
    BASE_CHARACTER_STATS,
    expectedSlots,
  );

  assert.ok(expectedStats.maxHp < initialStats.maxHp);

  const mockState = createMockGeneTx({
    credits: 0,
    character: {
      id: "char-1",
      userId: "user-1",
      hp: initialStats.maxHp,
      stamina: initialStats.maxStamina + 25,
      fatigue: initialStats.maxFatigue + 15,
      geneProfile: {
        slots: initialSlots,
        pendingReroll: {
          slotIndex: 0,
          candidateGeneIds: ["gene-c-melee", "gene-c-regen"],
          ampouleItemId: null,
        },
      },
    },
  });

  Reflect.set(
    database,
    "transaction",
    async (cb: (tx: unknown) => Promise<unknown>) => cb(mockState.tx),
  );

  const result = await commitCharacterGeneReroll(
    database,
    "user-1",
    "char-1",
    "gene-c-melee",
  );

  assert.deepEqual(result.geneProfile, {
    slots: expectedSlots,
    pendingReroll: null,
  });
  assert.deepEqual(result.stats, expectedStats);
  assert.equal(mockState.characterUpdates.length, 1);
  assert.deepEqual(mockState.characterUpdates[0], {
    geneProfile: {
      slots: expectedSlots,
      pendingReroll: null,
    },
    maxHp: expectedStats.maxHp,
    hp: expectedStats.maxHp,
    maxStamina: expectedStats.maxStamina,
    stamina: expectedStats.maxStamina,
    staminaRegen: expectedStats.staminaRegen,
    maxFatigue: expectedStats.maxFatigue,
    fatigue: expectedStats.maxFatigue,
    maxWeight: expectedStats.maxWeight,
  });
  assert.deepEqual(mockState.operations.slice(0, 3), [
    "lockUser",
    "assertUserNotRaiding",
    "lockCharacter",
  ]);
});
