import assert from "node:assert/strict";
import { randomUUID, webcrypto } from "node:crypto";
import { test } from "node:test";
import { eq } from "drizzle-orm";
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
  weaponMasters,
} from "../db";
import { gameRules } from "../logic/rules";
import { integrationFixture } from "../testing/integrationFixture";
import {
  decideRaidBattle,
  executeRaidBuildingAction,
  extractRaid,
  fightRaidMonster,
  getRaidNavigationResult,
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
  const disabled = await app.inject({
    method: "PATCH",
    url: `/character/${character.id}/raid/status`,
    headers: { "x-dev-user-id": user.id },
    payload: { isRaiding: false },
  });
  assert.equal(disabled.statusCode, 405);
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
    await db
      .insert(monsterWeapons)
      .values({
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
      assert.equal(resolution.raid.time, opening.raid.time);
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
    (b) => discoveredIds.has(b.id) && !b.category,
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
