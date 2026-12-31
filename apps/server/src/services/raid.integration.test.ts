import assert from "node:assert/strict";
import { randomUUID, webcrypto } from "node:crypto";
import { test } from "node:test";
import { eq, inArray, sql } from "drizzle-orm";
import {
  CENTRAL_EXTRACTION_NODE_ID,
  isBuildingLockedDown,
  type MapBuilding,
} from "@webgame/types";
import mapData from "../../../../packages/types/src/assets/map_graph.json";
import { buildApp } from "../app";
import {
  characters,
  characterWeapons,
  monsterMasters,
  monsterWeapons,
  raidCommands,
  raidInventoryItems,
  raidSessions,
  stashItems,
  users,
  weaponMasters,
} from "../db";
import { patrolsForRaid } from "../logic/ghostPatrols";
import type { PendingRetreat } from "../logic/retreat";
import { gameRules } from "../logic/rules";
import { integrationFixture } from "../testing/integrationFixture";
import {
  decideRaidBattle,
  executeRaidBuildingAction,
  expireRaidBattles,
  extractRaid,
  fightRaidMonster,
  getRaidNavigationResult,
  getRaidNoiseSignals,
  getRaidPathRisks,
  navigateRaid,
  startRaid,
} from "./raid";

function command(raid: { id: string; version: number }) {
  return {
    raidId: raid.id,
    expectedVersion: raid.version,
    requestId: randomUUID(),
  };
}

function createEncounterFreeGhostRoster(raidId: string, entryNodeId: number) {
  const recordedThrough = new Date(0).toISOString();
  return {
    tracks: Array.from({ length: gameRules.ghost.trackedCount }, () => ({
      sourceRaidId: randomUUID(),
      characterId: randomUUID(),
      lastTime: 1_000_000,
      recordedThrough,
    })),
    defeatedCharacterIds: [],
    defeatedPatrolIds: patrolsForRaid(raidId, entryNodeId).map(
      (patrol) => patrol.id,
    ),
  };
}

const firstEdge = mapData.edges.find(
  (edge) => edge.source === 0 || edge.target === 0,
);
if (!firstEdge) throw new Error("Test map needs an edge from node zero");
const nextNode = firstEdge.source === 0 ? firstEdge.target : firstEdge.source;

test("실제 DB: 활성 세션이 없는 탐사 상태만 거점으로 복구한다", async (t) => {
  const { db, user, character, snapshot } = await integrationFixture(t);
  const app = buildApp({ database: db, logger: false });
  t.after(() => app.close());
  const recover = () =>
    app.inject({
      method: "POST",
      url: `/character/${character.id}/raid/recover`,
      headers: { "x-dev-user-id": user.id },
    });

  await db
    .update(characters)
    .set({ isRaiding: true, currentNodeId: nextNode, time: 4, hp: 10 })
    .where(eq(characters.id, character.id));
  assert.equal((await recover()).statusCode, 204);
  const { character: recovered } = await snapshot();
  assert.equal(recovered.isRaiding, false);
  assert.equal(recovered.activeRaidId, null);
  assert.equal(recovered.currentNodeId, 0);
  assert.equal(recovered.time, 0);
  assert.equal(recovered.hp, 10);

  const { raid } = await startRaid(db, user.id, character.id);
  assert.equal((await recover()).statusCode, 204);
  assert.equal((await snapshot()).character.activeRaidId, raid.id);

  await db
    .update(characters)
    .set({ activeRaidId: null })
    .where(eq(characters.id, character.id));
  assert.equal((await recover()).statusCode, 204);
  assert.equal((await snapshot()).character.isRaiding, true);
});

test("실제 DB: 소지품 총 가치에 비례하여 탐사 시작 시간이 지연된다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const [valuableWeapon] = await db
    .insert(weaponMasters)
    .values({
      name: `Valuable-${randomUUID()}`,
      damage: 10,
      staminaCost: 5,
      cooldownTicks: 5,
      castTicks: 0,
      weight: 3,
      value: 350,
    })
    .returning();
  if (!valuableWeapon) throw new Error("Failed to insert weapon");

  await db.insert(characterWeapons).values({
    characterId: character.id,
    weaponMasterId: valuableWeapon.id,
    slotIndex: 0,
  });

  const { raid } = await startRaid(db, user.id, character.id);
  assert.equal(raid.time, 100); // 가치 350 -> 100분 지연

  const savedCharacter = await db.query.characters.findFirst({
    where: eq(characters.id, character.id),
  });
  assert.equal(savedCharacter?.time, 100);
});

test("실제 DB: 중복 배치는 같은 탐사를 반환하고 체력을 초기화하지 않는다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  await db
    .update(characters)
    .set({ hp: 37, stamina: 42 })
    .where(eq(characters.id, character.id));
  const [first, second] = await Promise.all([
    startRaid(db, user.id, character.id),
    startRaid(db, user.id, character.id),
  ]);
  assert.equal(first.raid.id, second.raid.id);
  assert.equal(
    (
      await db.query.raidSessions.findMany({
        where: eq(raidSessions.characterId, character.id),
      })
    ).length,
    1,
  );
  const saved = await db.query.characters.findFirst({
    where: eq(characters.id, character.id),
  });
  assert.equal(saved?.hp, 37);
  assert.equal(saved?.stamina, 42);
});

test("실제 DB: 같은 이동 요청은 위치·버전을 한 번만 변경한다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const { raid } = await startRaid(db, user.id, character.id);
  const input = { ...command(raid), path: [0, nextNode] };
  assert.deepEqual(
    await getRaidNavigationResult(db, user.id, character.id, input),
    { status: "NOT_PROCESSED", result: null },
  );
  const first = await navigateRaid(db, user.id, character.id, input);
  const again = await navigateRaid(db, user.id, character.id, input);
  assert.deepEqual(again, first);
  assert.deepEqual(
    await getRaidNavigationResult(db, user.id, character.id, input),
    { status: "APPLIED", result: first },
  );
  const saved = await db.query.raidSessions.findFirst({
    where: eq(raidSessions.id, raid.id),
  });
  assert.equal(saved?.version, 1);
  assert.equal(saved?.currentNodeId, nextNode);
  assert.equal(
    (
      await db.query.raidCommands.findMany({
        where: eq(raidCommands.raidId, raid.id),
      })
    ).length,
    1,
  );
  await assert.rejects(
    () =>
      navigateRaid(db, user.id, character.id, {
        ...input,
        path: [nextNode, 0],
      }),
    /different action/,
  );
  await assert.rejects(
    () =>
      navigateRaid(db, user.id, character.id, {
        ...command(raid),
        path: [nextNode, 0],
      }),
    /탐사 상태가 변경되었습니다/,
  );
  const later = await navigateRaid(db, user.id, character.id, {
    ...command(first.raid),
    path: [nextNode, 0],
  });
  assert.equal(later.raid.version, 2);
  // 이미 반영된 이동은 이후 상태가 바뀌어도 오류 없이 지나간 요청으로 알린다.
  assert.deepEqual(
    await getRaidNavigationResult(db, user.id, character.id, input),
    { status: "SUPERSEDED", result: null },
  );
  // 처리되지 않은 요청의 상태가 바뀌었다면 그대로 거부한다.
  await assert.rejects(
    () => getRaidNavigationResult(db, user.id, character.id, command(raid)),
    /탐사 상태가 변경되었습니다/,
  );
});

test("실제 DB: 다른 사용자와 다른 출발 위치를 거부한다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  await assert.rejects(() => startRaid(db, randomUUID(), character.id), /own/);
  const { raid } = await startRaid(db, user.id, character.id);
  await assert.rejects(
    () =>
      navigateRaid(db, user.id, character.id, {
        ...command(raid),
        path: [nextNode, 0],
      }),
    /start at/,
  );
  const saved = await db.query.raidSessions.findFirst({
    where: eq(raidSessions.id, raid.id),
  });
  assert.equal(saved?.version, 0);
  assert.equal(saved?.currentNodeId, 0);
});

test("실제 DB: 중복 탈출 요청은 보상을 한 번만 이관한다", async (t) => {
  const { db, user, character, weapon } = await integrationFixture(t);
  await db.insert(raidInventoryItems).values({
    characterId: character.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
    quantity: 3,
  });
  const { raid } = await startRaid(db, user.id, character.id);
  await db
    .update(raidSessions)
    .set({ currentNodeId: CENTRAL_EXTRACTION_NODE_ID })
    .where(eq(raidSessions.id, raid.id));
  const input = command(raid);
  const first = await extractRaid(db, user.id, character.id, input);
  assert.deepEqual(await extractRaid(db, user.id, character.id, input), first);
  assert.equal(
    (
      await db.query.stashItems.findFirst({
        where: eq(stashItems.userId, user.id),
      })
    )?.quantity,
    3,
  );
  assert.equal(
    (
      await db.query.raidInventoryItems.findMany({
        where: eq(raidInventoryItems.characterId, character.id),
      })
    ).length,
    0,
  );
  const saved = await db.query.characters.findFirst({
    where: eq(characters.id, character.id),
  });
  assert.equal(saved?.activeRaidId, null);
  assert.equal(saved?.isRaiding, false);
  await assert.rejects(
    () =>
      extractRaid(db, user.id, character.id, {
        ...input,
        requestId: randomUUID(),
      }),
    /not active/,
  );
});

test("실제 DB: 동일 전투 요청의 재시도는 추가 보상을 만들지 않는다", async (t) => {
  const { db, user, character, weapon, monsterIds } =
    await integrationFixture(t);
  await db
    .update(characters)
    .set({ hp: 1000, maxHp: 1000 })
    .where(eq(characters.id, character.id));
  await db
    .update(weaponMasters)
    .set({ damage: 100 })
    .where(eq(weaponMasters.id, weapon.id));
  await db.insert(characterWeapons).values({
    characterId: character.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });
  const [monster] = await db
    .insert(monsterMasters)
    .values({
      name: `RaidTest-${randomUUID()}`,
      hp: 4,
      maxHp: 4,
      stamina: 100,
      maxStamina: 100,
      staminaRegen: 0,
    })
    .returning();
  if (!monster) throw new Error("Failed to create test monster");
  monsterIds.push(monster.id);
  await db.insert(monsterWeapons).values({
    monsterId: monster.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });
  const { raid } = await startRaid(db, user.id, character.id);
  const input = command(raid);
  const first = await fightRaidMonster(db, user.id, character.id, input);
  assert.equal(first.playerDied, false);
  assert.deepEqual(
    await fightRaidMonster(db, user.id, character.id, input),
    first,
  );
  assert.equal(
    (
      await db.query.raidInventoryItems.findMany({
        where: eq(raidInventoryItems.characterId, character.id),
      })
    ).length,
    1,
  );
  assert.equal(
    (
      await db.query.raidCommands.findMany({
        where: eq(raidCommands.raidId, raid.id),
      })
    ).length,
    1,
  );
});

test("실제 DB: API 계정 선택과 소유권 검증을 적용한다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const app = buildApp({ database: db, logger: false });
  t.after(() => app.close());
  const usersResp = await app.inject({ method: "GET", url: "/dev/users" });
  assert.ok(
    usersResp.json().some((entry: { id: string }) => entry.id === user.id),
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: `/character/${character.id}/raid/start`,
      })
    ).statusCode,
    401,
  );
  const response = await app.inject({
    method: "POST",
    url: `/character/${character.id}/raid/start`,
    headers: { "x-dev-user-id": user.id },
  });
  assert.equal(response.statusCode, 200);
  const disabledStatus = await app.inject({
    method: "PATCH",
    url: `/character/${character.id}/raid/status`,
    headers: { "x-dev-user-id": user.id },
    payload: { isRaiding: false },
  });
  assert.equal(disabledStatus.statusCode, 404);
  const disabledDie = await app.inject({
    method: "POST",
    url: `/character/${character.id}/raid/die`,
    headers: { "x-dev-user-id": user.id },
  });
  assert.equal(disabledDie.statusCode, 404);
});

test("실제 DB: 선택한 진입 지점에서 배치하고 중복 배치는 원래 탐사를 반환한다", async (t) => {
  const { db, user, character, weapon, snapshot } = await integrationFixture(t);
  const app = buildApp({ database: db, logger: false });
  t.after(() => app.close());
  const rules = await app.inject({
    method: "GET",
    url: "/raid/rules",
    headers: { "x-dev-user-id": user.id },
  });
  assert.equal(rules.statusCode, 200);
  const { entryNodeIds, extractionNodeIds } = rules.json<{
    entryNodeIds: number[];
    extractionNodeIds: number[];
  }>();
  assert.deepEqual(entryNodeIds, gameRules.entryNodeIds);
  assert.deepEqual(extractionNodeIds, gameRules.extractionNodeIds);

  await db.insert(stashItems).values({
    userId: user.id,
    weaponMasterId: weapon.id,
    quantity: 1,
  });
  const deploy = (entryNodeId: number, withLoadout = false) =>
    app.inject({
      method: "POST",
      url: `/character/${character.id}/raid/start`,
      headers: { "x-dev-user-id": user.id },
      payload: {
        entryNodeId,
        ...(withLoadout
          ? {
              equipment: [{ weaponMasterId: weapon.id, slotIndex: 0 }],
              inventory: [],
            }
          : {}),
      },
    });
  assert.equal((await deploy(26, true)).statusCode, 400);
  const before = await snapshot();
  assert.equal(before.character.isRaiding, false);
  assert.equal(before.stash[0]?.quantity, 1);
  const result = await deploy(37, true);
  assert.equal(result.statusCode, 200);
  const { raid } = result.json<{
    raid: { id: string; currentNodeId: number; time: number };
  }>();
  assert.equal(raid.currentNodeId, 37);
  assert.equal(raid.time, 0);
  assert.deepEqual((await deploy(93)).json().raid, raid);
  const deployed = await snapshot();
  assert.equal(deployed.character.currentNodeId, 37);
  assert.equal(deployed.equipment[0]?.weaponMasterId, weapon.id);
  assert.equal(deployed.stash.length, 0);
  const saved = await db.query.raidSessions.findFirst({
    where: eq(raidSessions.id, raid.id),
    with: { snapshots: true },
  });
  assert.equal(saved?.entryNodeId, 37);
  assert.deepEqual(
    saved?.snapshots.map(({ nodeId, time }) => [nodeId, time]),
    [["37", 0]],
  );
});

for (const retreat of [true, false]) {
  test(`실제 DB: 퇴각 선택 ${retreat ? "수락" : "만료"} 시 결과를 한 번만 정산한다`, async (t) => {
    const { db, user, character, weapon, monsterIds, snapshot } =
      await integrationFixture(t);
    await db
      .update(characters)
      .set({ hp: 100, maxHp: 100 })
      .where(eq(characters.id, character.id));
    await db
      .update(weaponMasters)
      .set({ damage: 20 })
      .where(eq(weaponMasters.id, weapon.id));
    const [monster] = await db
      .insert(monsterMasters)
      .values({
        name: `Retreat-${randomUUID()}`,
        level: 999,
        hp: 200,
        maxHp: 200,
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 0,
      })
      .returning();
    assert.ok(monster);
    monsterIds.push(monster.id);
    await db.insert(monsterWeapons).values({
      monsterId: monster.id,
      weaponMasterId: weapon.id,
      slotIndex: 0,
    });
    const { raid } = await startRaid(db, user.id, character.id);
    const opening = await fightRaidMonster(
      db,
      user.id,
      character.id,
      command(raid),
      monster.level,
    );
    assert.ok(opening.retreat);
    const { battleId, iv, ciphertext } = opening.retreat;
    const decide = (action: "OPEN" | "RETREAT" | "CONTINUE" | "EXPIRE") =>
      decideRaidBattle(db, user.id, character.id, raid.id, battleId, action);
    assert.equal((await snapshot()).character.hp, 100);
    assert.equal(opening.result.reason, "RETREAT_PENDING");
    assert.equal((await decide("OPEN")).remainingMs, 5_000);
    assert.equal((await decide("EXPIRE")).resolution, undefined);
    const first = await decide(retreat ? "RETREAT" : "CONTINUE");
    const resolution = first.resolution;
    assert.ok(resolution);
    assert.deepEqual(await decide(retreat ? "CONTINUE" : "RETREAT"), first);
    if (retreat) {
      assert.equal(resolution.decision, "RETREAT");
      assert.equal(
        (await snapshot()).character.hp,
        opening.finalState.players[0]?.hp,
      );
      assert.equal(
        resolution.raid.time,
        opening.raid.time + gameRules.travel.retreatActionMinutes,
      );
    } else {
      assert.equal(resolution.decision, "CONTINUE");
      const key = await webcrypto.subtle.importKey(
        "raw",
        Buffer.from(resolution.key, "base64"),
        "AES-GCM",
        false,
        ["decrypt"],
      );
      const decrypted = await webcrypto.subtle.decrypt(
        { name: "AES-GCM", iv: Buffer.from(iv, "base64") },
        key,
        Buffer.from(ciphertext, "base64"),
      );
      assert.match(new TextDecoder().decode(decrypted), /BATTLE_END/);
      assert.equal(resolution.raid.status, "DEAD");
    }
  });
}

test("실제 DB: 건물 진입 시 확정된 이벤트는 건물 안에서 장비가 바뀌어도 유지된다", async (t) => {
  const { db, user, character, weapon } = await integrationFixture(t);
  await db
    .update(characters)
    .set({ hp: 1000, maxHp: 1000 })
    .where(eq(characters.id, character.id));
  const entryNodeId = 37;
  const { raid } = await startRaid(
    db,
    user.id,
    character.id,
    undefined,
    entryNodeId,
  );
  // 비무장 건물 진입 테스트 중 공유 DB 고스트나 NPC 순찰과 우연히 조우해 사망하지 않도록 격리한다.
  await db
    .update(raidSessions)
    .set({ ghostRoster: createEncounterFreeGhostRoster(raid.id, entryNodeId) })
    .where(eq(raidSessions.id, raid.id));
  const discoveredIds = new Set(raid.exploration?.discoveredBuildingIds ?? []);
  const discoveredBuilding = (
    mapData.buildings as unknown as MapBuilding[]
  ).find(
    (b) =>
      discoveredIds.has(b.id) &&
      !b.category &&
      !isBuildingLockedDown(b, raid.time, raid.id),
  );
  if (!discoveredBuilding)
    throw new Error("Test map needs a discovered normal building near node 37");
  const buildingNodeId = discoveredBuilding.roadNodeId;
  if (buildingNodeId !== entryNodeId) {
    await db
      .update(raidSessions)
      .set({ currentNodeId: buildingNodeId })
      .where(eq(raidSessions.id, raid.id));
    await db
      .update(characters)
      .set({ currentNodeId: buildingNodeId })
      .where(eq(characters.id, character.id));
  }
  const building = discoveredBuilding;

  // 비무장 상태로 진입하면 교환 이벤트가 확정된다.
  const entered = await navigateRaid(db, user.id, character.id, {
    ...command(raid),
    path: [buildingNodeId],
    destinationBuildingId: building.id,
  });
  assert.equal(
    entered.raid.exploration?.buildingEvents[String(building.id)]?.eventId,
    "story-junk-exchange",
  );
  await db.insert(raidInventoryItems).values({
    characterId: character.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
    quantity: 1,
  });

  // 건물 안에서 무기를 장착해도 확정된 이벤트의 선택지를 실행할 수 있다.
  await db.insert(characterWeapons).values({
    characterId: character.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });
  const result = await executeRaidBuildingAction(
    db,
    user.id,
    character.id,
    {
      ...command(entered.raid),
      action: "EVENT_CHOICE",
      choiceId: "exchange-one-item",
    },
    { random: () => 0.99 },
  );
  assert.equal(result.action, "EVENT_CHOICE");
  const state = result.raid.exploration?.buildingEvents[String(building.id)];
  assert.equal(state?.stage, "CLEARED");
  assert.equal(state?.eventId, "story-junk-exchange");
  assert.ok(
    result.raid.exploration?.completedEventIds?.includes("story-junk-exchange"),
  );
  // 교환에 넣은 가방 아이템은 소모된다.
  const backpack = await db.query.raidInventoryItems.findMany({
    where: eq(raidInventoryItems.characterId, character.id),
  });
  assert.equal(backpack.length, 0);
});

test("실제 DB: 탐색 불가 일반 건물도 진입 가능하며 탐색 불가 이벤트가 반환되고 탐색은 거부된다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  await db
    .update(characters)
    .set({ hp: 1000, maxHp: 1000 })
    .where(eq(characters.id, character.id));
  const entryNodeId = 37;
  const { raid, scannedBuildingIds } = await startRaid(
    db,
    user.id,
    character.id,
    undefined,
    entryNodeId,
  );
  await db
    .update(raidSessions)
    .set({ ghostRoster: createEncounterFreeGhostRoster(raid.id, entryNodeId) })
    .where(eq(raidSessions.id, raid.id));
  assert.ok((scannedBuildingIds ?? []).length >= 2);
  let latestRaid = raid;
  const discoveredIds = new Set(raid.exploration?.discoveredBuildingIds ?? []);
  const undiscovered = (mapData.buildings as unknown as MapBuilding[]).find(
    (b) =>
      b.roadNodeId === entryNodeId && !b.category && !discoveredIds.has(b.id),
  );
  if (undiscovered) {
    const enteredUndiscovered = await navigateRaid(db, user.id, character.id, {
      ...command(latestRaid),
      path: [entryNodeId],
      destinationBuildingId: undiscovered.id,
    });
    latestRaid = enteredUndiscovered.raid;
    assert.equal(latestRaid.currentBuildingId, undiscovered.id);
    assert.equal(
      latestRaid.exploration?.buildingEvents[String(undiscovered.id)]?.eventId,
      "unsearchable-building",
    );
    await assert.rejects(
      () =>
        executeRaidBuildingAction(db, user.id, character.id, {
          ...command(latestRaid),
          action: "SEARCH",
        }),
      /탐색할 수 없는 건물/,
    );
  }

  const targetBuilding = (mapData.buildings as unknown as MapBuilding[]).find(
    (b) =>
      discoveredIds.has(b.id) &&
      !b.category &&
      !isBuildingLockedDown(b, latestRaid.time, latestRaid.id),
  );
  assert.ok(targetBuilding);
  if (targetBuilding.roadNodeId !== latestRaid.currentNodeId) {
    await db
      .update(raidSessions)
      .set({ currentNodeId: targetBuilding.roadNodeId })
      .where(eq(raidSessions.id, latestRaid.id));
    await db
      .update(characters)
      .set({ currentNodeId: targetBuilding.roadNodeId })
      .where(eq(characters.id, character.id));
  }
  const entered = await navigateRaid(db, user.id, character.id, {
    ...command(latestRaid),
    path: [targetBuilding.roadNodeId],
    destinationBuildingId: targetBuilding.id,
  });
  const searched = await executeRaidBuildingAction(
    db,
    user.id,
    character.id,
    {
      ...command(entered.raid),
      action: "SEARCH",
    },
    { random: () => 0.99 },
  );
  assert.equal(searched.action, "SEARCH");
  assert.ok((searched.obtainedItems?.length ?? 0) >= 1);
});

test("실제 DB: expireRaidBattles는 만료된 활성 전투만 병렬 청크로 정산하고 실패를 격리한다", async (t) => {
  const { db, user, character, weapon, monsterIds } =
    await integrationFixture(t);
  await db
    .update(weaponMasters)
    .set({ damage: 20 })
    .where(eq(weaponMasters.id, weapon.id));
  const [monster] = await db
    .insert(monsterMasters)
    .values({
      name: `ExpireBatch-${randomUUID()}`,
      level: 999,
      hp: 200,
      maxHp: 200,
      stamina: 100,
      maxStamina: 100,
      staminaRegen: 0,
    })
    .returning();
  assert.ok(monster);
  monsterIds.push(monster.id);
  await db.insert(monsterWeapons).values({
    monsterId: monster.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });

  const extraUserIds: string[] = [];
  const createIsolatedUserCharacter = async () => {
    const [extraUser] = await db
      .insert(users)
      .values({
        email: `expire-${randomUUID()}@example.test`,
        nickname: "ExpireTest",
      })
      .returning();
    assert.ok(extraUser);
    extraUserIds.push(extraUser.id);
    const [char] = await db
      .insert(characters)
      .values({ userId: extraUser.id, hp: 100, maxHp: 100 })
      .returning();
    assert.ok(char);
    return { extraUser, char };
  };

  try {
    const createPendingCharacter = async () => {
      const { extraUser, char } = await createIsolatedUserCharacter();
      const { raid } = await startRaid(db, extraUser.id, char.id);
      const opening = await fightRaidMonster(
        db,
        extraUser.id,
        char.id,
        command(raid),
        monster.level,
      );
      assert.ok(opening.retreat);
      const saved = await db.query.raidSessions.findFirst({
        where: eq(raidSessions.id, raid.id),
      });
      assert.ok(saved?.pendingRetreat && !saved.pendingRetreat.resolution);
      return {
        extraUser,
        char,
        raidId: raid.id,
        pendingRetreat: saved.pendingRetreat,
      };
    };

    const now = Date.now();

    // 1) 만료된 활성 전투 6개 (청크 크기 5를 초과해 다중 청크 실행 검증)
    const expiredRaidIds: string[] = [];
    for (let i = 0; i < 6; i++) {
      const { raidId, pendingRetreat } = await createPendingCharacter();
      await db
        .update(raidSessions)
        .set({
          pendingRetreat: {
            ...pendingRetreat,
            ready: true,
            deadline: now - (6 - i) * 1_000,
          },
        })
        .where(eq(raidSessions.id, raidId));
      expiredRaidIds.push(raidId);
    }

    // 2) 미래 마감 시간의 활성 전투 (정산되지 않아야 함)
    const futurePending = await createPendingCharacter();
    await db
      .update(raidSessions)
      .set({
        pendingRetreat: {
          ...futurePending.pendingRetreat,
          ready: true,
          deadline: now + 60_000,
        },
      })
      .where(eq(raidSessions.id, futurePending.raidId));

    // 3) 이미 정산된 활성 전투 (재정산되지 않아야 함)
    const alreadyResolved = await createPendingCharacter();
    await decideRaidBattle(
      db,
      alreadyResolved.extraUser.id,
      alreadyResolved.char.id,
      alreadyResolved.raidId,
      alreadyResolved.pendingRetreat.id,
      "OPEN",
    );
    await decideRaidBattle(
      db,
      alreadyResolved.extraUser.id,
      alreadyResolved.char.id,
      alreadyResolved.raidId,
      alreadyResolved.pendingRetreat.id,
      "RETREAT",
    );

    // 4) pendingRetreat가 없는 활성 세션
    const { raid: idleActiveRaid } = await startRaid(db, user.id, character.id);

    // 5) 완료된 과거 세션(EXTRACTED / DEAD, 만료 시각이 지난 미정산 pendingRetreat 포함)
    const [completedExtracted, completedDead] = await db
      .insert(raidSessions)
      .values([
        {
          characterId: character.id,
          status: "EXTRACTED",
          endedAt: new Date(now - 10_000),
          pendingRetreat: {
            ...futurePending.pendingRetreat,
            id: randomUUID(),
            deadline: now - 20_000,
            resolution: undefined,
          },
        },
        {
          characterId: character.id,
          status: "DEAD",
          endedAt: new Date(now - 10_000),
        },
      ])
      .returning();
    assert.ok(completedExtracted);
    assert.ok(completedDead);

    // 6) 정산 중 예외를 유발하는 손상된 만료 활성 세션 (같은 배치의 정상 세션 처리를 막지 않아야 함)
    const { char: brokenChar } = await createIsolatedUserCharacter();
    const [brokenRaid] = await db
      .insert(raidSessions)
      .values({
        characterId: brokenChar.id,
        status: "ACTIVE",
        pendingRetreat: {
          id: randomUUID(),
          deadline: now - 30_000,
          ready: true,
        } as unknown as PendingRetreat,
      })
      .returning();
    assert.ok(brokenRaid);

    const loggedErrors: unknown[][] = [];
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      loggedErrors.push(args);
    };
    try {
      await expireRaidBattles(db);
    } finally {
      console.error = originalConsoleError;
    }

    // 실패한 손상 세션은 로그로 기록되고, 나머지 6개 정상 만료 세션은 모두 정산된다.
    assert.ok(
      loggedErrors.some((args) => String(args[0]).includes(brokenRaid.id)),
      "손상된 세션의 정산 실패가 로그로 기록되어야 한다",
    );

    const settledRows = await db.query.raidSessions.findMany({
      where: inArray(raidSessions.id, expiredRaidIds),
    });
    assert.equal(settledRows.length, expiredRaidIds.length);
    for (const row of settledRows) {
      assert.equal(row.status, "DEAD");
      assert.equal(row.pendingRetreat?.resolution?.decision, "CONTINUE");
    }

    const [futureRow, resolvedRow, idleRow, extractedRow, deadRow] =
      await Promise.all([
        db.query.raidSessions.findFirst({
          where: eq(raidSessions.id, futurePending.raidId),
        }),
        db.query.raidSessions.findFirst({
          where: eq(raidSessions.id, alreadyResolved.raidId),
        }),
        db.query.raidSessions.findFirst({
          where: eq(raidSessions.id, idleActiveRaid.id),
        }),
        db.query.raidSessions.findFirst({
          where: eq(raidSessions.id, completedExtracted.id),
        }),
        db.query.raidSessions.findFirst({
          where: eq(raidSessions.id, completedDead.id),
        }),
      ]);

    assert.equal(futureRow?.status, "ACTIVE");
    assert.equal(futureRow?.pendingRetreat?.resolution, undefined);
    assert.equal(resolvedRow?.status, "ACTIVE");
    assert.equal(resolvedRow?.pendingRetreat?.resolution?.decision, "RETREAT");
    assert.equal(idleRow?.status, "ACTIVE");
    assert.equal(idleRow?.pendingRetreat, null);
    assert.equal(extractedRow?.status, "EXTRACTED");
    assert.equal(extractedRow?.pendingRetreat?.resolution, undefined);
    assert.equal(deadRow?.status, "DEAD");
  } finally {
    if (extraUserIds.length > 0) {
      const extraChars = await db.query.characters.findMany({
        where: inArray(characters.userId, extraUserIds),
        columns: { id: true },
      });
      const extraCharIds = extraChars.map((c) => c.id);
      if (extraCharIds.length > 0) {
        await db
          .delete(raidInventoryItems)
          .where(inArray(raidInventoryItems.characterId, extraCharIds));
        await db
          .delete(characterWeapons)
          .where(inArray(characterWeapons.characterId, extraCharIds));
      }
      await db
        .delete(stashItems)
        .where(inArray(stashItems.userId, extraUserIds));
      await db
        .delete(characters)
        .where(inArray(characters.userId, extraUserIds));
      await db.delete(users).where(inArray(users.id, extraUserIds));
    }
  }
});

test("실제 DB: 만료 레이드 조회 쿼리는 RaidSession_active_pendingRetreat_deadline_idx Index Scan을 사용한다", async (t) => {
  const { db, character } = await integrationFixture(t);
  const now = Date.now();

  const historicalRows = Array.from({ length: 500 }, (_, i) => ({
    characterId: character.id,
    status: (i % 2 === 0 ? "EXTRACTED" : "DEAD") as "EXTRACTED" | "DEAD",
    endedAt: new Date(now - (i + 1) * 1_000),
  }));
  await db.insert(raidSessions).values(historicalRows);

  await db.insert(raidSessions).values([
    {
      characterId: character.id,
      status: "ACTIVE",
      pendingRetreat: {
        id: randomUUID(),
        deadline: now - 3_000,
        ready: true,
      } as unknown as PendingRetreat,
    },
    {
      characterId: character.id,
      status: "ACTIVE",
      pendingRetreat: {
        id: randomUUID(),
        deadline: now - 1_000,
        ready: true,
      } as unknown as PendingRetreat,
    },
    {
      characterId: character.id,
      status: "ACTIVE",
      pendingRetreat: {
        id: randomUUID(),
        deadline: now + 60_000,
        ready: true,
      } as unknown as PendingRetreat,
    },
  ]);

  await db.execute(sql`ANALYZE "RaidSession"`);

  const explainRows = await db.execute(sql`
    EXPLAIN ANALYZE
    SELECT "id", "pendingRetreat"
    FROM "RaidSession"
    WHERE "status" = 'ACTIVE'
      AND "pendingRetreat" IS NOT NULL
      AND "pendingRetreat"->'resolution' IS NULL
      AND (("pendingRetreat"->>'deadline')::bigint) <= ${now}
    ORDER BY (("pendingRetreat"->>'deadline')::bigint) ASC
    LIMIT 20
  `);

  const planText = explainRows
    .map((row) => String(Object.values(row)[0] ?? ""))
    .join("\n");

  assert.match(
    planText,
    /Index Scan using "RaidSession_active_pendingRetreat_deadline_idx"/,
  );
  assert.doesNotMatch(planText, /Seq Scan on "RaidSession"/);

  const skipLockedExplainRows = await db.execute(sql`
    EXPLAIN ANALYZE
    SELECT "id"
    FROM "RaidSession"
    WHERE "status" = 'ACTIVE'
      AND "pendingRetreat" IS NOT NULL
      AND "pendingRetreat"->'resolution' IS NULL
      AND (("pendingRetreat"->>'deadline')::bigint) <= ${now}
    ORDER BY (("pendingRetreat"->>'deadline')::bigint) ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  `);

  const skipLockedPlanText = skipLockedExplainRows
    .map((row) => String(Object.values(row)[0] ?? ""))
    .join("\n");

  assert.match(
    skipLockedPlanText,
    /Index Scan using "RaidSession_active_pendingRetreat_deadline_idx"/,
  );
  assert.doesNotMatch(skipLockedPlanText, /Seq Scan on "RaidSession"/);
});

test("실제 DB: 신규 startRaid는 ghostRoster를 즉시 저장하고 활성 복귀는 User/Character 배타 락에도 블로킹 없이 완료된다", async (t) => {
  const { db, user, character } = await integrationFixture(t);

  // 1) 신규 레이드 생성 직후 ghostRoster가 null이 아닌 객체로 저장된다 (후보 0건 포함).
  const started = await startRaid(db, user.id, character.id);
  const savedAfterStart = await db.query.raidSessions.findFirst({
    where: eq(raidSessions.id, started.raid.id),
  });
  assert.ok(savedAfterStart?.ghostRoster);
  assert.ok(Array.isArray(savedAfterStart.ghostRoster.tracks));
  assert.ok(Array.isArray(savedAfterStart.ghostRoster.defeatedCharacterIds));

  // 2) User/Character FOR UPDATE 락이 점유된 상태에서도 활성 레이드 복귀가 블로킹 없이 완료된다.
  let releaseLock!: () => void;
  let lockAcquired!: () => void;
  const locked = new Promise<void>((resolve) => {
    lockAcquired = resolve;
  });
  const holdGate = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });

  const lockHolder = db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`,
    );
    await tx.execute(
      sql`SELECT "id" FROM "Character" WHERE "id" = ${character.id} FOR UPDATE`,
    );
    lockAcquired();
    await holdGate;
  });

  try {
    await locked;
    const resumed = await Promise.race([
      startRaid(db, user.id, character.id),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("Active raid resume blocked on row lock")),
          2500,
        ),
      ),
    ]);
    assert.equal(resumed.raid.id, started.raid.id);
    assert.deepEqual(resumed.noiseSignals, started.noiseSignals);
  } finally {
    releaseLock();
    await lockHolder;
  }

  // 3) 레거시 미저장 세션(ghostRoster = null, time = 0)은 복귀 시 1회 영속화된다.
  await db
    .update(raidSessions)
    .set({ ghostRoster: null })
    .where(eq(raidSessions.id, started.raid.id));
  const resumedLegacy = await startRaid(db, user.id, character.id);
  assert.equal(resumedLegacy.raid.id, started.raid.id);
  const persistedLegacy = await db.query.raidSessions.findFirst({
    where: eq(raidSessions.id, started.raid.id),
  });
  assert.ok(persistedLegacy?.ghostRoster);

  // 4) 경로 위험도 다중 조회와 첫 이동이 정상 완료된다.
  for (let i = 0; i < 3; i++) {
    const risks = await getRaidPathRisks(db, user.id, character.id, [
      0,
      nextNode,
    ]);
    assert.equal(risks.raidId, started.raid.id);
  }
});

test("실제 DB: initialTime > 0 고가치 출격에서 startRaid와 직후 getRaidNoiseSignals가 일치한다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const [valuableWeapon] = await db
    .insert(weaponMasters)
    .values({
      name: `HighValue-${randomUUID()}`,
      damage: 10,
      staminaCost: 5,
      cooldownTicks: 5,
      castTicks: 0,
      weight: 3,
      value: 350,
    })
    .returning();
  assert.ok(valuableWeapon);
  await db.insert(characterWeapons).values({
    characterId: character.id,
    weaponMasterId: valuableWeapon.id,
    slotIndex: 0,
  });

  const started = await startRaid(db, user.id, character.id);
  assert.ok(started.raid.time > 0);
  const saved = await db.query.raidSessions.findFirst({
    where: eq(raidSessions.id, started.raid.id),
  });
  assert.ok(saved?.ghostRoster);

  const followUp = await getRaidNoiseSignals(db, user.id, character.id);
  assert.equal(followUp.raidId, started.raid.id);
  assert.deepEqual(followUp.noiseSignals, started.noiseSignals);
});
