import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { InventorySnapshot, WeaponData } from "@webgame/types";
import { createServer, type ViteDevServer } from "vite";

import type {
  CharacterResponse,
  normalizeCharacterData as NormalizeCharacterDataFn,
  serializeLoadoutSlots as SerializeLoadoutSlotsFn,
} from "./characterData.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "../..");

function makeWeapon(id: string): WeaponData {
  return {
    id,
    name: `Item ${id}`,
    iconKey: "DAGGER",
    weight: 1,
    value: 10,
    tier: 1,
    effect: {
      trigger: "TICK",
      interval: 4,
      damage: 5,
    },
  };
}

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? (data.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(data.keys())[index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

describe("serializeLoadoutSlots", () => {
  let viteServer: ViteDevServer;
  let serializeLoadoutSlots: typeof SerializeLoadoutSlotsFn;
  let prevLocalStorage: Storage | undefined;
  let prevSessionStorage: Storage | undefined;

  before(async () => {
    prevLocalStorage = globalThis.localStorage;
    prevSessionStorage = globalThis.sessionStorage;
    globalThis.localStorage = createMemoryStorage();
    globalThis.sessionStorage = createMemoryStorage();

    viteServer = await createServer({
      root: gameRoot,
      logLevel: "error",
      resolve: {
        alias: {
          "@webgame/types": resolve(
            gameRoot,
            "../../packages/types/src/index.ts",
          ),
        },
      },
      server: { middlewareMode: true, hmr: false },
      appType: "custom",
      optimizeDeps: { noDiscovery: true },
    });

    const mod = (await viteServer.ssrLoadModule(
      "/src/utils/characterData.ts",
    )) as {
      serializeLoadoutSlots: typeof SerializeLoadoutSlotsFn;
    };
    serializeLoadoutSlots = mod.serializeLoadoutSlots;
  });

  after(async () => {
    if (viteServer) {
      await viteServer.close();
    }
    if (prevLocalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      globalThis.localStorage = prevLocalStorage;
    }
    if (prevSessionStorage === undefined) {
      delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
    } else {
      globalThis.sessionStorage = prevSessionStorage;
    }
  });

  it("excludes empty slots with weaponMaster === null", () => {
    const input: Pick<InventorySnapshot, "equipment" | "inventory"> = {
      equipment: [
        { id: "empty-wpn-0", slotIndex: 0, weaponMaster: null },
        { id: "eq-1", slotIndex: 1, weaponMaster: makeWeapon("wpn-rifle") },
        { id: "empty-wpn-2", slotIndex: 2, weaponMaster: null },
      ],
      inventory: [
        { id: "empty-inv-0", slotIndex: 0, weaponMaster: null, quantity: 0 },
        {
          id: "inv-1",
          slotIndex: 1,
          weaponMaster: makeWeapon("item-bandage"),
          quantity: 3,
        },
        { id: "empty-inv-2", slotIndex: 2, weaponMaster: null, quantity: 5 },
      ],
    };

    const result = serializeLoadoutSlots(input);

    assert.deepEqual(result, {
      equipment: [{ weaponMasterId: "wpn-rifle", slotIndex: 1 }],
      inventory: [
        { weaponMasterId: "item-bandage", slotIndex: 1, quantity: 3 },
      ],
    });
  });

  it("excludes inventory slots with quantity <= 0 even when weaponMaster is present", () => {
    const input: Pick<InventorySnapshot, "equipment" | "inventory"> = {
      equipment: [],
      inventory: [
        {
          id: "inv-zero",
          slotIndex: 0,
          weaponMaster: makeWeapon("item-zero"),
          quantity: 0,
        },
        {
          id: "inv-neg",
          slotIndex: 1,
          weaponMaster: makeWeapon("item-neg"),
          quantity: -2,
        },
        {
          id: "inv-pos",
          slotIndex: 2,
          weaponMaster: makeWeapon("item-pos"),
          quantity: 1,
        },
      ],
    };

    const result = serializeLoadoutSlots(input);

    assert.deepEqual(result, {
      equipment: [],
      inventory: [{ weaponMasterId: "item-pos", slotIndex: 2, quantity: 1 }],
    });
  });

  it("maps valid slots to exact payload shape and preserves input ordering", () => {
    const input: Pick<InventorySnapshot, "equipment" | "inventory"> = {
      equipment: [
        { id: "eq-4", slotIndex: 4, weaponMaster: makeWeapon("wpn-sniper") },
        { id: "empty-wpn-2", slotIndex: 2, weaponMaster: null },
        { id: "eq-0", slotIndex: 0, weaponMaster: makeWeapon("wpn-dagger") },
      ],
      inventory: [
        {
          id: "inv-10",
          slotIndex: 10,
          weaponMaster: makeWeapon("item-ration"),
          quantity: 2,
        },
        {
          id: "inv-3",
          slotIndex: 3,
          weaponMaster: makeWeapon("item-empty"),
          quantity: 0,
        },
        {
          id: "inv-1",
          slotIndex: 1,
          weaponMaster: makeWeapon("item-medkit"),
          quantity: 4,
        },
        {
          id: "inv-7",
          slotIndex: 7,
          weaponMaster: makeWeapon("item-ammo"),
          quantity: 12,
        },
      ],
    };

    const result = serializeLoadoutSlots(input);

    assert.deepEqual(result, {
      equipment: [
        { weaponMasterId: "wpn-sniper", slotIndex: 4 },
        { weaponMasterId: "wpn-dagger", slotIndex: 0 },
      ],
      inventory: [
        { weaponMasterId: "item-ration", slotIndex: 10, quantity: 2 },
        { weaponMasterId: "item-medkit", slotIndex: 1, quantity: 4 },
        { weaponMasterId: "item-ammo", slotIndex: 7, quantity: 12 },
      ],
    });
  });

  it("returns empty arrays for empty equipment and inventory inputs", () => {
    const result = serializeLoadoutSlots({ equipment: [], inventory: [] });

    assert.deepEqual(result, {
      equipment: [],
      inventory: [],
    });
  });
});

function makeBaseCharacterResponse(
  overrides: Partial<CharacterResponse> = {},
): CharacterResponse {
  return {
    id: "char-1",
    displayName: "Runner",
    userId: "user-1",
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 1,
    fatigue: 0,
    maxFatigue: 100,
    weight: 42,
    maxWeight: 100,
    time: 0,
    isRaiding: false,
    currentNodeId: 0,
    activeRaidId: null,
    activeRaid: null,
    user: { nickname: "tester" },
    equipment: [],
    inventory: [],
    ...overrides,
  };
}

describe("normalizeCharacterData", () => {
  let viteServer: ViteDevServer;
  let normalizeCharacterData: typeof NormalizeCharacterDataFn;
  let prevLocalStorage: Storage | undefined;
  let prevSessionStorage: Storage | undefined;

  before(async () => {
    prevLocalStorage = globalThis.localStorage;
    prevSessionStorage = globalThis.sessionStorage;
    globalThis.localStorage = createMemoryStorage();
    globalThis.sessionStorage = createMemoryStorage();

    viteServer = await createServer({
      root: gameRoot,
      logLevel: "error",
      resolve: {
        alias: {
          "@webgame/types": resolve(
            gameRoot,
            "../../packages/types/src/index.ts",
          ),
        },
      },
      server: { middlewareMode: true, hmr: false },
      appType: "custom",
      optimizeDeps: { noDiscovery: true },
    });

    const mod = (await viteServer.ssrLoadModule(
      "/src/utils/characterData.ts",
    )) as {
      normalizeCharacterData: typeof NormalizeCharacterDataFn;
    };
    normalizeCharacterData = mod.normalizeCharacterData;
  });

  after(async () => {
    if (viteServer) {
      await viteServer.close();
    }
    if (prevLocalStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      globalThis.localStorage = prevLocalStorage;
    }
    if (prevSessionStorage === undefined) {
      delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
    } else {
      globalThis.sessionStorage = prevSessionStorage;
    }
  });

  it("places sparse slots by slotIndex, projects Item[], and preserves existing weight in default mode", () => {
    const rifle = { ...makeWeapon("wpn-rifle"), weight: 4.5, value: 120 };
    const medkit = { ...makeWeapon("item-medkit"), weight: 1.5, value: 50 };
    const input = makeBaseCharacterResponse({
      weight: 99,
      equipment: [{ id: "eq-3", slotIndex: 3, weaponMaster: rifle }],
      inventory: [
        { id: "inv-10", slotIndex: 10, weaponMaster: medkit, quantity: 3 },
      ],
    });

    const result = normalizeCharacterData(input);

    assert.equal(result.raw.weight, 99);
    assert.equal(result.equipment.length, 6);
    assert.equal(result.raw.equipment.length, 6);
    assert.equal(result.equipment[0]?.id, "empty-wpn-0");
    assert.equal(result.equipment[0]?.name, "");
    assert.deepEqual(result.equipment[3], {
      id: "eq-3",
      masterId: "wpn-rifle",
      name: "Item wpn-rifle",
      iconKey: "DAGGER",
      weight: 4.5,
      value: 120,
    });

    assert.equal(result.inventory.length, 18);
    assert.equal(result.raw.inventory.length, 18);
    assert.equal(result.inventory[0]?.id, "empty-inv-0");
    assert.deepEqual(result.inventory[10], {
      id: "inv-10",
      masterId: "item-medkit",
      name: "Item item-medkit",
      iconKey: "DAGGER",
      weight: 1.5,
      value: 50,
      quantity: 3,
    });
  });

  it("reindexes slots from array order, normalizes empty IDs, and recalculates weight in drag/draft mode", () => {
    const sword = { ...makeWeapon("wpn-sword"), weight: 3, value: 80 };
    const dagger = { ...makeWeapon("wpn-dagger"), weight: 1.5, value: 40 };
    const ammo = { ...makeWeapon("item-ammo"), weight: 0.5, value: 15 };

    const input = makeBaseCharacterResponse({
      weight: 0,
      equipment: [
        { id: "eq-moved", slotIndex: 4, weaponMaster: sword },
        { id: "empty-wpn-5", slotIndex: 5, weaponMaster: null },
        { id: "eq-second", slotIndex: 0, weaponMaster: dagger },
      ],
      inventory: [
        { id: "empty-inv-7", slotIndex: 7, weaponMaster: null, quantity: 0 },
        { id: "inv-moved", slotIndex: 12, weaponMaster: ammo, quantity: 4 },
      ],
    });

    const result = normalizeCharacterData(input, {
      reindexFromOrder: true,
      recalculateWeight: true,
    });

    assert.equal(result.raw.equipment[0]?.id, "eq-moved");
    assert.equal(result.raw.equipment[0]?.slotIndex, 0);
    assert.equal(result.raw.equipment[1]?.id, "empty-wpn-1");
    assert.equal(result.raw.equipment[1]?.slotIndex, 1);
    assert.equal(result.raw.equipment[2]?.id, "eq-second");
    assert.equal(result.raw.equipment[2]?.slotIndex, 2);
    assert.equal(result.raw.equipment[3]?.id, "empty-wpn-3");
    assert.equal(result.raw.equipment.length, 6);

    assert.equal(result.raw.inventory[0]?.id, "empty-inv-0");
    assert.equal(result.raw.inventory[0]?.slotIndex, 0);
    assert.equal(result.raw.inventory[1]?.id, "inv-moved");
    assert.equal(result.raw.inventory[1]?.slotIndex, 1);
    assert.equal(result.inventory[1]?.quantity, 4);
    assert.equal(result.raw.inventory.length, 18);

    // 3 + 1.5 + (0.5 * 4) = 6.5
    assert.equal(result.raw.weight, 6.5);
  });

  it("expands and contracts backpack rows dynamically in drag/draft mode", () => {
    const ration = { ...makeWeapon("item-ration"), weight: 2, value: 25 };

    // Item placed at array index 17 (last slot of 18) triggers expansion to 24 slots
    const expandedInput = makeBaseCharacterResponse({
      inventory: Array.from({ length: 18 }, (_, index) =>
        index === 17
          ? {
              id: "inv-last",
              slotIndex: 0,
              weaponMaster: ration,
              quantity: 1,
            }
          : {
              id: `empty-inv-${index}`,
              slotIndex: index,
              weaponMaster: null,
              quantity: 0,
            },
      ),
    });

    const expanded = normalizeCharacterData(expandedInput, {
      reindexFromOrder: true,
      recalculateWeight: true,
    });
    assert.equal(expanded.inventory.length, 24);
    assert.equal(expanded.raw.inventory.length, 24);
    assert.equal(expanded.raw.inventory[17]?.id, "inv-last");
    assert.equal(expanded.raw.inventory[17]?.slotIndex, 17);
    assert.equal(expanded.raw.inventory[23]?.id, "empty-inv-23");
    assert.equal(expanded.raw.weight, 2);

    // Moving the item back to slot 0 from a 24-slot backpack contracts it back to 18 slots
    const contractedInput = makeBaseCharacterResponse({
      inventory: Array.from({ length: 24 }, (_, index) =>
        index === 0
          ? {
              id: "inv-last",
              slotIndex: 17,
              weaponMaster: ration,
              quantity: 1,
            }
          : {
              id: `empty-inv-${index}`,
              slotIndex: index,
              weaponMaster: null,
              quantity: 0,
            },
      ),
    });

    const contracted = normalizeCharacterData(contractedInput, {
      reindexFromOrder: true,
      recalculateWeight: true,
    });
    assert.equal(contracted.inventory.length, 18);
    assert.equal(contracted.raw.inventory.length, 18);
    assert.equal(contracted.raw.inventory[0]?.id, "inv-last");
    assert.equal(contracted.raw.inventory[0]?.slotIndex, 0);
    assert.equal(contracted.raw.weight, 2);
  });

  it("does not mutate input data, arrays, or slot objects in either mode", () => {
    const axe = { ...makeWeapon("wpn-axe"), weight: 5, value: 60 };
    const bandage = { ...makeWeapon("item-bandage"), weight: 0.5, value: 10 };
    const input = makeBaseCharacterResponse({
      weight: 12,
      equipment: [
        { id: "eq-axe", slotIndex: 3, weaponMaster: axe },
        { id: "empty-wpn-4", slotIndex: 4, weaponMaster: null },
      ],
      inventory: [
        { id: "empty-inv-9", slotIndex: 9, weaponMaster: null, quantity: 0 },
        { id: "inv-band", slotIndex: 5, weaponMaster: bandage, quantity: 2 },
      ],
    });
    const snapshotBefore = structuredClone(input);

    const defaultResult = normalizeCharacterData(input);
    const reindexedResult = normalizeCharacterData(input, {
      reindexFromOrder: true,
      recalculateWeight: true,
    });

    assert.deepEqual(input, snapshotBefore);
    assert.notEqual(defaultResult.raw, input);
    assert.notEqual(defaultResult.raw.equipment, input.equipment);
    assert.notEqual(defaultResult.raw.inventory, input.inventory);
    assert.notEqual(reindexedResult.raw, input);
    assert.notEqual(reindexedResult.raw.equipment, input.equipment);
    assert.notEqual(reindexedResult.raw.inventory, input.inventory);
    assert.notEqual(reindexedResult.raw.equipment[0], input.equipment[0]);
    assert.notEqual(reindexedResult.raw.inventory[1], input.inventory[1]);
  });
});
