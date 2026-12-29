import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { WeaponData } from "@webgame/types";
import { createServer, type ViteDevServer } from "vite";

import type {
  CharacterResponse,
  normalizeCharacterData as NormalizeCharacterDataFn,
} from "./characterData.ts";
import type { StashItemResponse } from "./hooks/useGetStash.ts";
import type { reconcileStagingDraft as ReconcileStagingDraftFn } from "./stagingDraft.ts";
import type { resolveStagingStep as ResolveStagingStepFn } from "./stagingSession.ts";

const gameRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

function makeWeapon(id: string, weight: number): WeaponData {
  return {
    id,
    name: id,
    iconKey: "DAGGER",
    weight,
    value: 10,
    tier: 1,
    effect: { trigger: "TICK", interval: 4, damage: 5 },
  };
}

const knife = makeWeapon("knife", 2);
const rifle = makeWeapon("rifle", 5);
const ration = makeWeapon("ration", 1);

function makeRaw(patch: Partial<CharacterResponse>): CharacterResponse {
  return {
    id: "char-1",
    displayName: "강도윤",
    userId: "user-1",
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 1,
    fatigue: 100,
    maxFatigue: 100,
    weight: 0,
    maxWeight: 50,
    time: 0,
    isRaiding: false,
    currentNodeId: 0,
    activeRaidId: null,
    activeRaid: null,
    user: { nickname: "tester" },
    equipment: [],
    inventory: [],
    ...patch,
  };
}

function stashItem(
  weaponMaster: WeaponData,
  quantity: number,
): StashItemResponse {
  return {
    id: `stash-${weaponMaster.id}`,
    userId: "user-1",
    weaponMasterId: weaponMaster.id,
    quantity,
    weaponMaster,
  };
}

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, String(value)),
  };
}

describe("보관한 탐사 준비 이어서 하기", () => {
  let viteServer: ViteDevServer;
  let normalizeCharacterData: typeof NormalizeCharacterDataFn;
  let reconcileStagingDraft: typeof ReconcileStagingDraftFn;
  let resolveStagingStep: typeof ResolveStagingStepFn;

  let previousStorages: [Storage | undefined, Storage | undefined];

  before(async () => {
    previousStorages = [globalThis.localStorage, globalThis.sessionStorage];
    globalThis.localStorage = createMemoryStorage();
    globalThis.sessionStorage = createMemoryStorage();
    viteServer = await createServer({
      root: gameRoot,
      logLevel: "error",
      server: { middlewareMode: true, hmr: false },
      appType: "custom",
      optimizeDeps: { noDiscovery: true },
    });
    ({ normalizeCharacterData } = await viteServer.ssrLoadModule(
      "/src/utils/characterData.ts",
    ));
    ({ reconcileStagingDraft } = await viteServer.ssrLoadModule(
      "/src/utils/stagingDraft.ts",
    ));
    ({ resolveStagingStep } = await viteServer.ssrLoadModule(
      "/src/utils/stagingSession.ts",
    ));
  });

  after(async () => {
    await viteServer?.close();
    const [local, session] = previousStorages;
    Object.assign(globalThis, { localStorage: local, sessionStorage: session });
  });

  // 서버에서는 칼을 찼고, 보관한 편성은 칼을 창고에 두고 총과 식량 3개를 챙겼다.
  const server = () =>
    normalizeCharacterData(
      makeRaw({
        hp: 80,
        weight: 2,
        equipment: [{ id: "eq-1", slotIndex: 0, weaponMaster: knife }],
      }),
    );
  const draft = () => ({
    characterData: normalizeCharacterData(
      makeRaw({
        hp: 50,
        equipment: [{ id: "local-1", slotIndex: 0, weaponMaster: rifle }],
        inventory: [
          { id: "local-2", slotIndex: 1, weaponMaster: ration, quantity: 3 },
        ],
      }),
    ),
    stash: [stashItem(knife, 1)],
  });

  it("편성을 유지하면서 그사이 산 물품과 회복한 체력을 반영한다", () => {
    const bought = makeWeapon("bought", 1);
    const result = reconcileStagingDraft(draft(), server(), [
      stashItem(rifle, 1),
      stashItem(ration, 4),
      stashItem(bought, 2),
    ]);
    const { raw } = result.characterData;
    assert.equal(raw.equipment[0]?.weaponMaster?.id, "rifle");
    assert.equal(raw.inventory[1]?.quantity, 3);
    assert.equal(raw.weight, 8);
    assert.equal(raw.hp, 80);
    assert.deepEqual(
      result.stash.map((item) => [item.weaponMasterId, item.quantity]),
      [
        ["ration", 1],
        ["bought", 2],
        ["knife", 1],
      ],
    );
  });

  it("팔아서 없어진 물품은 편성에서 빼고 모자란 수량은 줄인다", () => {
    const result = reconcileStagingDraft(draft(), server(), [
      stashItem(ration, 2),
    ]);
    const { raw } = result.characterData;
    assert.equal(raw.equipment[0]?.weaponMaster, null);
    assert.equal(raw.inventory[1]?.quantity, 2);
    assert.equal(raw.weight, 2);
  });

  it("같은 계정의 같은 생존자일 때만 하던 단계로 이어 간다", () => {
    const session = {
      userId: "user-1",
      characterId: "char-1",
      step: 2,
      startNodeId: null,
    } as const;
    assert.equal(resolveStagingStep(session, "user-1", "char-1"), 2);
    assert.equal(resolveStagingStep(session, "user-1", "char-2"), 1);
    assert.equal(resolveStagingStep(session, "user-2", "char-1"), 1);
    assert.equal(resolveStagingStep(null, "user-1", "char-1"), 1);
  });
});
