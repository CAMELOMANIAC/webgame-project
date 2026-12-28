import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { InventorySnapshot, WeaponData } from "@webgame/types";
import { createServer, type ViteDevServer } from "vite";

import type { serializeLoadoutSlots as SerializeLoadoutSlotsFn } from "./characterData.ts";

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
