import assert from "node:assert/strict";
import { dirname, resolve } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import type { JournalActiveObjective, WeaponData } from "@webgame/types";
import { createServer, type ViteDevServer } from "vite";

import type {
  CharacterResponse,
  normalizeCharacterData as NormalizeCharacterDataFn,
} from "./characterData.ts";
import type {
  calculateZeroHpRecoveryInfo as CalculateZeroHpRecoveryInfoFn,
  formatRecoveryCountdown as FormatRecoveryCountdownFn,
} from "./hooks/useBaseRecovery.ts";
import type { StashItemResponse } from "./hooks/useGetStash.ts";
import type {
  applyConsumableUseToDraft as ApplyConsumableUseToDraftFn,
  moveStashToBackpackDraft as MoveStashToBackpackDraftFn,
  resolveServerConsumableRequest as ResolveServerConsumableRequestFn,
} from "./loadoutDraft.ts";
import type { resolveStagingQuestAnnotations as ResolveStagingQuestAnnotationsFn } from "./stagingQuestAnnotations.ts";
import type { evaluateStagingReadiness as EvaluateStagingReadinessFn } from "./stagingReadiness.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gameRoot = resolve(__dirname, "../..");

function makeWeapon(
  id: string,
  overrides: Partial<WeaponData> = {},
): WeaponData {
  return {
    id,
    name: `Item ${id}`,
    iconKey: "DAGGER",
    weight: 2,
    value: 50,
    tier: 1,
    effect: {
      trigger: "TICK",
      interval: 4,
      damage: 8,
    },
    ...overrides,
  };
}

function makeConsumable(
  id: string,
  category: "MEDICAL" | "FOOD" = "MEDICAL",
): WeaponData {
  return {
    id,
    name: category === "MEDICAL" ? "응급 구급상자" : "전투 식량",
    iconKey: id,
    weight: 1,
    value: 40,
    tier: 1,
    effect: {
      itemKind: "CONSUMABLE",
      consumable: {
        category,
        hpRestore: category === "MEDICAL" ? 40 : 0,
        fatigueRestore: category === "FOOD" ? 35 : 0,
      },
    },
  };
}

function makeRawCharacter(
  overrides: Partial<CharacterResponse> = {},
): CharacterResponse {
  return {
    id: "char-1",
    displayName: "강도윤",
    userId: "user-1",
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    fatigue: 100,
    maxFatigue: 100,
    weight: 0,
    maxWeight: 50,
    time: 0,
    isRaiding: false,
    currentNodeId: 0,
    activeRaidId: null,
    activeRaid: null,
    user: { nickname: "테스터" },
    equipment: [],
    inventory: [],
    ...overrides,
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

describe("stagingReadiness & deferred consumable sync", () => {
  let viteServer: ViteDevServer;
  let prevLocalStorage: Storage | undefined;
  let prevSessionStorage: Storage | undefined;
  let evaluateStagingReadiness: typeof EvaluateStagingReadinessFn;
  let formatRecoveryCountdown: typeof FormatRecoveryCountdownFn;
  let calculateZeroHpRecoveryInfo: typeof CalculateZeroHpRecoveryInfoFn;
  let resolveStagingQuestAnnotations: typeof ResolveStagingQuestAnnotationsFn;
  let normalizeCharacterData: typeof NormalizeCharacterDataFn;
  let moveStashToBackpackDraft: typeof MoveStashToBackpackDraftFn;
  let resolveServerConsumableRequest: typeof ResolveServerConsumableRequestFn;
  let applyConsumableUseToDraft: typeof ApplyConsumableUseToDraftFn;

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

    const readinessMod = (await viteServer.ssrLoadModule(
      "/src/utils/stagingReadiness.ts",
    )) as {
      evaluateStagingReadiness: typeof EvaluateStagingReadinessFn;
    };
    const questAnnotationsMod = (await viteServer.ssrLoadModule(
      "/src/utils/stagingQuestAnnotations.ts",
    )) as {
      resolveStagingQuestAnnotations: typeof ResolveStagingQuestAnnotationsFn;
    };
    const recoveryMod = (await viteServer.ssrLoadModule(
      "/src/utils/hooks/useBaseRecovery.ts",
    )) as {
      formatRecoveryCountdown: typeof FormatRecoveryCountdownFn;
      calculateZeroHpRecoveryInfo: typeof CalculateZeroHpRecoveryInfoFn;
    };
    const charMod = (await viteServer.ssrLoadModule(
      "/src/utils/characterData.ts",
    )) as {
      normalizeCharacterData: typeof NormalizeCharacterDataFn;
    };
    const draftMod = (await viteServer.ssrLoadModule(
      "/src/utils/loadoutDraft.ts",
    )) as {
      moveStashToBackpackDraft: typeof MoveStashToBackpackDraftFn;
      resolveServerConsumableRequest: typeof ResolveServerConsumableRequestFn;
      applyConsumableUseToDraft: typeof ApplyConsumableUseToDraftFn;
    };

    evaluateStagingReadiness = readinessMod.evaluateStagingReadiness;
    formatRecoveryCountdown = recoveryMod.formatRecoveryCountdown;
    calculateZeroHpRecoveryInfo = recoveryMod.calculateZeroHpRecoveryInfo;
    resolveStagingQuestAnnotations =
      questAnnotationsMod.resolveStagingQuestAnnotations;
    normalizeCharacterData = charMod.normalizeCharacterData;
    moveStashToBackpackDraft = draftMod.moveStashToBackpackDraft;
    resolveServerConsumableRequest = draftMod.resolveServerConsumableRequest;
    applyConsumableUseToDraft = draftMod.applyConsumableUseToDraft;
  });

  after(async () => {
    if (viteServer) {
      await viteServer.close();
    }
    if (prevLocalStorage === undefined) {
      Reflect.deleteProperty(globalThis, "localStorage");
    } else {
      globalThis.localStorage = prevLocalStorage;
    }
    if (prevSessionStorage === undefined) {
      Reflect.deleteProperty(globalThis, "sessionStorage");
    } else {
      globalThis.sessionStorage = prevSessionStorage;
    }
  });

  it("detects unarmed, injured, low ENG, and missing consumable warnings", () => {
    const raw = makeRawCharacter({
      hp: 65,
      maxHp: 100,
      fatigue: 15,
      maxFatigue: 100,
      equipment: [],
      inventory: [],
    });

    const result = evaluateStagingReadiness({ character: raw });
    assert.equal(result.isReady, false);
    assert.deepEqual(
      result.warnings.map((w) => w.code),
      ["UNARMED", "INJURED", "LOW_FATIGUE", "NO_CONSUMABLES"],
    );
  });

  it("passes readiness when equipped, full HP, healthy ENG, and carrying a consumable", () => {
    const raw = makeRawCharacter({
      hp: 100,
      maxHp: 100,
      fatigue: 80,
      maxFatigue: 100,
      equipment: [
        {
          id: "eq-0",
          slotIndex: 0,
          weaponMaster: makeWeapon("wpn-carbine"),
        },
      ],
      inventory: [
        {
          id: "inv-0",
          slotIndex: 0,
          weaponMaster: makeConsumable("med-kit", "MEDICAL"),
          quantity: 1,
        },
      ],
    });

    const result = evaluateStagingReadiness({ character: raw });
    assert.equal(result.isReady, true);
    assert.equal(result.warnings.length, 0);
    assert.equal(result.equippedCount, 1);
    assert.equal(result.consumableCount, 1);
  });

  it("resolves server consumable request when item was moved from stash to backpack in deferred draft", () => {
    const medkit = makeConsumable("med-kit", "MEDICAL");
    const serverChar = normalizeCharacterData(
      makeRawCharacter({ hp: 50, maxHp: 100, fatigue: 80, maxFatigue: 100 }),
    );
    const serverStash: StashItemResponse[] = [
      {
        id: "stash-1",
        userId: "user-1",
        weaponMasterId: medkit.id,
        quantity: 2,
        weaponMaster: medkit,
      },
    ];

    const moved = moveStashToBackpackDraft(serverChar, serverStash, medkit.id);
    assert.equal(moved.ok, true);
    if (!moved.ok) return;

    const req = resolveServerConsumableRequest({
      characterId: "char-1",
      uiSource: "backpack",
      weaponMasterId: medkit.id,
      uiSlotIndex: 0,
      serverCharacter: serverChar,
      serverStash,
    });
    assert.deepEqual(req, {
      characterId: "char-1",
      source: "stash",
      weaponMasterId: medkit.id,
    });

    const synced = applyConsumableUseToDraft(moved.characterData, moved.stash, {
      source: "backpack",
      weaponMasterId: medkit.id,
      slotIndex: 0,
      result: { hp: 90, fatigue: 80, activeFoodBuff: null },
    });

    assert.equal(synced.characterData.raw.hp, 90);
    assert.equal(synced.characterData.raw.inventory[0]?.weaponMaster, null);
    assert.equal(synced.characterData.raw.weight, 0);
    assert.equal(synced.stash[0]?.quantity, 1);
  });

  it("maps active quest objectives onto minimap markers and nearest entry card", () => {
    const objectives: JournalActiveObjective[] = [
      {
        questId: "q-1",
        title: "의료 물자 수거",
        targetNodeId: 10,
        targetLabel: "구시가지 진료소",
        status: "ACTIVE",
      },
    ];

    const annotations = resolveStagingQuestAnnotations({
      entryDetails: [
        {
          nodeId: 0,
          node: { x: 0, y: 0 },
          path: [0],
          districtName: "서부 구역",
          travelMinutes: 30,
          fatigueCost: 4,
          materialNames: [],
        },
        {
          nodeId: 10,
          node: { x: 100, y: 100 },
          path: [10],
          districtName: "동부 구역",
          travelMinutes: 40,
          fatigueCost: 6,
          materialNames: [],
        },
      ],
      activeObjectives: objectives,
      fatigue: 100,
    });

    assert.equal(annotations.questNodes.length, 1);
    assert.equal(annotations.questNodes[0]?.targetNodeId, 10);
    const matched = annotations.matchedByEntryNodeId.get(10);
    assert.ok(matched && matched.length === 1);
    assert.equal(matched[0]?.questId, "q-1");
  });

  it("formats 0-HP recovery countdown accurately", () => {
    assert.equal(formatRecoveryCountdown(1500), "00:02");
    assert.equal(formatRecoveryCountdown(125_000), "02:05");
    assert.equal(formatRecoveryCountdown(null), "--:--");

    const info = calculateZeroHpRecoveryInfo(
      { isRaiding: false, maxHp: 100 },
      { hp: 0, fatigue: 40, isRecovering: true, nextTickInMs: 1800 },
    );
    assert.equal(info.isZeroHp, true);
    assert.equal(info.isRecovering, true);
    assert.equal(info.deployableInMs, 1800);
    assert.equal(info.fullHpInMs, 1800 + 99 * 2000);
  });
});
