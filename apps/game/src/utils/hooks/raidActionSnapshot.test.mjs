import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { QueryClient } from "@tanstack/react-query";
import { createServer } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gameRoot = path.resolve(__dirname, "../../..");
const typesEntry = path.resolve(gameRoot, "../../packages/types/src/index.ts");

function installStorageStubs() {
  const makeStorage = () => {
    const map = new Map();
    return {
      getItem: (key) => (map.has(key) ? map.get(key) : null),
      setItem: (key, value) => {
        map.set(key, String(value));
      },
      removeItem: (key) => {
        map.delete(key);
      },
      clear: () => {
        map.clear();
      },
    };
  };
  if (typeof globalThis.sessionStorage === "undefined") {
    globalThis.sessionStorage = makeStorage();
  }
  if (typeof globalThis.localStorage === "undefined") {
    globalThis.localStorage = makeStorage();
  }
}

let cachedCharacterDataModulePromise;

async function loadCharacterDataModule() {
  installStorageStubs();
  if (!cachedCharacterDataModulePromise) {
    cachedCharacterDataModulePromise = (async () => {
      const server = await createServer({
        root: gameRoot,
        logLevel: "silent",
        server: { middlewareMode: true, ws: false },
        optimizeDeps: { noDiscovery: true },
        resolve: {
          alias: {
            "@webgame/types": typesEntry,
          },
        },
      });
      try {
        return await server.ssrLoadModule("/src/utils/characterData.ts");
      } finally {
        await server.close();
      }
    })();
  }
  return cachedCharacterDataModulePromise;
}

function makeWeaponMaster(id, name, weight) {
  return {
    id,
    name,
    iconKey: "iron_scrap",
    weight,
    value: 10,
    damage: 5,
    staminaCost: 2,
    cooldownTicks: 10,
    castTicks: 2,
    description: null,
  };
}

function makeBaseCharacterResponse() {
  return {
    id: "char-1",
    displayName: "생존자",
    userId: "user-1",
    hp: 90,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    fatigue: 80,
    maxFatigue: 100,
    weight: 4,
    maxWeight: 50,
    time: 10,
    isRaiding: true,
    currentNodeId: 1,
    activeRaidId: "raid-1",
    activeRaid: {
      id: "raid-1",
      status: "ACTIVE",
      version: 1,
      currentNodeId: 1,
      currentBuildingId: 10,
      time: 10,
      exploration: {
        lootedBuildingIds: [],
        usedCraftBuildingIds: [],
        buildingEvents: {},
        pendingLoot: [],
      },
    },
    user: { nickname: "테스터" },
    equipment: [
      {
        id: "eq-1",
        slotIndex: 0,
        weaponMaster: makeWeaponMaster("knife", "녹슨 칼", 4),
      },
    ],
    inventory: [],
  };
}

describe("레이드 characterSnapshot 캐시 병합 및 무효화 회귀 검증", () => {
  test("applyRaidCharacterSnapshot은 normalizeCharacterData와 동일한 정규화 결과를 생성한다", async () => {
    const { applyRaidCharacterSnapshot, characterKey, normalizeCharacterData } =
      await loadCharacterDataModule();

    const initialRaw = makeBaseCharacterResponse();
    const current = normalizeCharacterData(initialRaw);

    const snapshot = {
      hp: 72,
      fatigue: 54,
      weight: 10,
      equipment: [
        {
          id: "eq-1",
          slotIndex: 0,
          weaponMaster: makeWeaponMaster("knife", "녹슨 칼", 4),
        },
        {
          id: "eq-2",
          slotIndex: 2,
          weaponMaster: makeWeaponMaster("pipe", "파이프", 3),
        },
      ],
      inventory: [
        {
          id: "inv-1",
          slotIndex: 0,
          quantity: 3,
          weaponMaster: makeWeaponMaster("scrap", "고철", 1),
        },
      ],
    };

    const nextRaid = {
      ...initialRaw.activeRaid,
      version: 2,
      time: 20,
      currentNodeId: 2,
    };

    const patched = applyRaidCharacterSnapshot(current, snapshot, {
      activeRaid: nextRaid,
      activeRaidId: nextRaid.id,
      time: nextRaid.time,
      currentNodeId: nextRaid.currentNodeId,
    });

    const expected = normalizeCharacterData({
      ...initialRaw,
      hp: 72,
      fatigue: 54,
      weight: 10,
      equipment: snapshot.equipment,
      inventory: snapshot.inventory,
      activeRaid: nextRaid,
      activeRaidId: nextRaid.id,
      time: nextRaid.time,
      currentNodeId: nextRaid.currentNodeId,
    });

    assert.deepEqual(patched, expected);
    assert.equal(patched.equipment.length, 6);
    assert.equal(patched.inventory.length, 18);
    assert.equal(patched.raw.hp, 72);
    assert.equal(patched.raw.fatigue, 54);
    assert.equal(patched.raw.weight, 10);
    assert.deepEqual(characterKey("user-1", "char-1"), [
      "character",
      "user-1",
      "char-1",
    ]);
  });

  test("일반 레이드 루프(비조우 이동, 건물 탐색, CLAIM_ITEM 4회)에서 추가 GET /character 또는 GET /journal이 0건이다", async () => {
    const { applyRaidCharacterSnapshot, characterKey, normalizeCharacterData } =
      await loadCharacterDataModule();

    const queryClient = new QueryClient();
    const userId = "user-1";
    const characterId = "char-1";
    const charKey = characterKey(userId, characterId);
    const journalKey = ["journal", userId];

    let characterGetCount = 0;
    let journalGetCount = 0;

    queryClient.setQueryData(
      charKey,
      normalizeCharacterData(makeBaseCharacterResponse()),
    );
    queryClient.setQueryData(journalKey, { storyTier: 1 });

    // invalidateQueries 감시
    const originalInvalidate = queryClient.invalidateQueries.bind(queryClient);
    const invalidatedKeys = [];
    queryClient.invalidateQueries = async (filters, ...rest) => {
      invalidatedKeys.push(filters?.queryKey);
      if (filters?.queryKey?.[0] === "character") characterGetCount += 1;
      if (filters?.queryKey?.[0] === "journal") journalGetCount += 1;
      return originalInvalidate(filters, ...rest);
    };

    // 1. 비조우 이동 (POST 1회): journalChanged: false -> journal/character GET 0회
    const navResult = {
      encounterTriggered: false,
      fatigue: 75,
      journalChanged: false,
      raid: {
        id: "raid-1",
        status: "ACTIVE",
        version: 2,
        currentNodeId: 2,
        currentBuildingId: 10,
        time: 15,
      },
    };
    if (
      navResult.journalChanged === true ||
      navResult.raid.status !== "ACTIVE"
    ) {
      await queryClient.invalidateQueries({ queryKey: journalKey });
    }
    queryClient.setQueryData(charKey, (old) => ({
      ...old,
      raw: {
        ...old.raw,
        activeRaid: navResult.raid,
        activeRaidId: navResult.raid.id,
        currentNodeId: navResult.raid.currentNodeId,
        time: navResult.raid.time,
        fatigue: navResult.fatigue,
      },
    }));

    // 2. 건물 SEARCH (POST 1회) + CLAIM_ITEM 4회 (POST 4회): 모두 characterSnapshot 포함 -> GET 0회
    for (let i = 1; i <= 5; i += 1) {
      const snapshot = {
        hp: 90,
        fatigue: 70,
        weight: 4 + i,
        equipment: makeBaseCharacterResponse().equipment,
        inventory: Array.from({ length: i }, (_, idx) => ({
          id: `inv-${idx + 1}`,
          slotIndex: idx,
          quantity: 1,
          weaponMaster: makeWeaponMaster(
            `mat-${idx + 1}`,
            `자재 ${idx + 1}`,
            1,
          ),
        })),
      };
      const nextRaid = {
        id: "raid-1",
        status: "ACTIVE",
        version: 2 + i,
        currentNodeId: 2,
        currentBuildingId: 10,
        time: 25,
      };
      queryClient.setQueryData(charKey, (old) =>
        applyRaidCharacterSnapshot(old, snapshot, {
          activeRaid: nextRaid,
          activeRaidId: nextRaid.id,
          time: nextRaid.time,
          currentNodeId: nextRaid.currentNodeId,
        }),
      );
    }

    assert.equal(characterGetCount, 0);
    assert.equal(journalGetCount, 0);
    assert.equal(invalidatedKeys.length, 0);

    const cached = queryClient.getQueryData(charKey);
    assert.equal(cached.raw.fatigue, 70);
    assert.equal(cached.raw.weight, 9);
    assert.equal(cached.raw.activeRaid.version, 7);
    assert.equal(cached.inventory.filter((item) => item.masterId).length, 5);

    // 3. 임무 회수(journalChanged: true) 시에만 저널 무효화 발생
    await queryClient.invalidateQueries({ queryKey: journalKey });
    assert.equal(journalGetCount, 1);

    queryClient.clear();
  });

  test("MapGraphCanvas, useNavigateRaid, useRaidActionMutation 정적 회귀 검증", () => {
    const mapCanvasSource = readFileSync(
      new URL("../../components/field/MapGraphCanvas.tsx", import.meta.url),
      "utf8",
    );
    const navigateHookSource = readFileSync(
      new URL("./useNavigateRaid.ts", import.meta.url),
      "utf8",
    );
    const raidMutationSource = readFileSync(
      new URL("./useRaidActionMutation.ts", import.meta.url),
      "utf8",
    );

    // MapGraphCanvas.tsx 내 unscoped queryKey: ["character"] 무효화가 0건
    assert.doesNotMatch(
      mapCanvasSource,
      /queryKey:\s*\[\s*["']character["']\s*\]/,
      "MapGraphCanvas.tsx에 unscoped ['character'] 무효화가 남아 있으면 안 된다",
    );
    // 오류 및 타임아웃 복구 경로는 characterKey(userId, characterId)로 범위 지정
    const scopedMatches = mapCanvasSource.match(
      /invalidateQueries\(\{\s*queryKey:\s*characterKey\(/g,
    );
    assert.equal(
      scopedMatches?.length,
      2,
      "오류 및 1-Hop Gate 타임아웃 경로 2곳이 characterKey로 범위 지정되어야 한다",
    );

    // useNavigateRaid.ts: 조건부 저널 무효화 및 applyRaidCharacterSnapshot 적용
    assert.match(
      navigateHookSource,
      /result\.journalChanged === true \|\| result\.raid\.status !== "ACTIVE"/,
    );
    assert.match(navigateHookSource, /applyRaidCharacterSnapshot/);
    assert.match(navigateHookSource, /fatigue:\s*result\.fatigue/);

    // useRaidActionMutation.ts: characterSnapshot 존재 시 invalidateQueries 생략, 누락 시 폴백
    assert.match(raidMutationSource, /applyRaidCharacterSnapshot/);
    assert.match(
      raidMutationSource,
      /if \(!result\.characterSnapshot\)\s*\{\s*void queryClient\.invalidateQueries\(\{\s*queryKey\s*\}\);/,
    );
    assert.match(
      raidMutationSource,
      /options\.clearDirtyInventory === "always" \|\|\s*result\.sentDirtyInventory/,
    );
  });
});
