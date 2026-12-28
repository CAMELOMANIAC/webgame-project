import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  BASE_RECOVERY_RULES,
  CENTRAL_EXTRACTION_NODE_ID,
  GENE_AMPOULE_BY_DEFINITION_ID,
} from "@webgame/types";
import { and, eq } from "drizzle-orm";
import mapData from "../../../../packages/types/src/assets/map_graph.json";
import { buildApp } from "../app";
import {
  characters,
  characterWeapons,
  ghostSnapshots,
  raidGhostEncounters,
  raidInventoryItems,
  raidSessions,
  stashItems,
  weaponMasters,
} from "../db";
import { pathTravelMinutes, roadTravelMinutes } from "../logic/roadDistances";
import { patrolsForRaid } from "../logic/ghostPatrols";
import { gameRules } from "../logic/rules";
import { integrationFixture } from "../testing/integrationFixture";
import { pathToNode } from "../testing/mapRoute";
import { matchGhost, recordGhosts } from "./ghosts";
import {
  executeRaidLootAction,
  extractRaid,
  navigateRaid,
  startRaid,
} from "./raid";

test("실제 DB: 위치·시간 기록은 서버 장비를 복사하고 재시도해도 한 번만 남는다", async (t) => {
  const { db, user, character, weapon } = await integrationFixture(t);
  const other = await integrationFixture(t);
  await db.insert(characterWeapons).values({
    characterId: character.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });
  const { raid } = await startRaid(db, user.id, character.id);
  await startRaid(db, user.id, character.id);
  assert.equal(
    (
      await db.query.ghostSnapshots.findMany({
        where: eq(ghostSnapshots.raidId, raid.id),
      })
    ).length,
    1,
  );
  const edge = mapData.edges.find(
    (edge) => edge.source === 0 || edge.target === 0,
  )!;
  const node = edge.source === 0 ? edge.target : edge.source;
  const moveTime = roadTravelMinutes(0, node);
  const input = {
    raidId: raid.id,
    expectedVersion: 0,
    requestId: randomUUID(),
    path: [0, node],
  };
  await navigateRaid(db, user.id, character.id, input);
  await navigateRaid(db, user.id, character.id, input);
  assert.equal(
    (
      await db.query.ghostSnapshots.findMany({
        where: eq(ghostSnapshots.raidId, raid.id),
      })
    ).length,
    2,
  );
  await db
    .update(weaponMasters)
    .set({ damage: 9999 })
    .where(eq(weaponMasters.id, weapon.id));
  const match = await matchGhost(db, other.user.id, node, moveTime);
  assert.equal(match?.source.characterId, character.id);
  assert.equal(match?.time, moveTime);
  assert.equal(match?.combatant.weapons[0]?.damage, 1);
  assert.equal(
    (await matchGhost(db, user.id, node, moveTime))?.source.characterId,
    character.id,
  );
  assert.equal(
    await matchGhost(db, user.id, node, moveTime, new Date(), raid.id),
    null,
  );
});

test("실제 DB: 같은 도로 노드의 건물 이동은 시간 경과 뒤 같은 노드의 고스트와 조우한다", async (t) => {
  const player = await integrationFixture(t);
  const source = await integrationFixture(t);
  const destination = mapData.buildings.find(
    (building) => building.id === 3157,
  )!;
  const nodeId = destination.roadNodeId;
  const path = pathToNode(nodeId);
  const arrivalTime = pathTravelMinutes(path);
  const buildingTime = arrivalTime + gameRules.travel.buildingMoveMinutes;
  const otherBuilding = mapData.buildings.find(
    (building) => building.roadNodeId !== nodeId,
  )!;
  const { raid: sourceRaid } = await startRaid(
    source.db,
    source.user.id,
    source.character.id,
    undefined,
    gameRules.entryNodeIds[1],
  );
  await source.db.transaction((tx) =>
    recordGhosts(tx, source.character.id, sourceRaid.id, [
      { nodeId: 28, time: arrivalTime - 10 },
      { nodeId, time: buildingTime },
    ]),
  );

  const { raid } = await startRaid(
    player.db,
    player.user.id,
    player.character.id,
  );
  await player.db
    .update(raidSessions)
    .set({
      ghostRoster: {
        tracks: [],
        defeatedCharacterIds: [],
        defeatedPatrolIds: patrolsForRaid(raid.id, raid.currentNodeId).map(
          (patrol) => patrol.id,
        ),
      },
    })
    .where(eq(raidSessions.id, raid.id));
  const arrival = await navigateRaid(
    player.db,
    player.user.id,
    player.character.id,
    {
      raidId: raid.id,
      expectedVersion: raid.version,
      requestId: randomUUID(),
      path,
    },
  );
  assert.equal(arrival.encounterTriggered, false);

  const input = {
    raidId: raid.id,
    expectedVersion: arrival.raid.version,
    requestId: randomUUID(),
    path: [nodeId],
    destinationBuildingId: destination.id,
  };
  await assert.rejects(
    () =>
      navigateRaid(player.db, player.user.id, player.character.id, {
        ...input,
        destinationBuildingId: otherBuilding.id,
      }),
    /not on the current node/,
  );
  const result = await navigateRaid(
    player.db,
    player.user.id,
    player.character.id,
    input,
  );
  assert.equal(result.stopNodeId, nodeId);
  assert.equal(result.raid.time, buildingTime);
  assert.equal(result.raid.version, arrival.raid.version + 1);
  assert.equal(
    result.battleLog?.encounter?.sourceCharacterId,
    source.character.id,
  );
  assert.deepEqual(
    await navigateRaid(player.db, player.user.id, player.character.id, input),
    result,
  );
});

for (const lethal of [false, true])
  test(`실제 DB: 고스트 ${lethal ? "패배·사망" : "승리·탈출"}를 중복 없이 정산하고 원본 개체는 변경하지 않는다`, async (t) => {
    const player = await integrationFixture(t);
    const source = await integrationFixture(t);
    const path = pathToNode(28);
    const node = path.at(-1)!;
    const arrivalTime = pathTravelMinutes(path);
    const nextTime = arrivalTime + roadTravelMinutes(node, 27);
    await source.db
      .update(weaponMasters)
      .set({ damage: lethal ? 10000 : 1 })
      .where(eq(weaponMasters.id, source.weapon.id));
    await source.db.insert(characterWeapons).values({
      characterId: source.character.id,
      weaponMasterId: source.weapon.id,
      slotIndex: 0,
    });
    await source.db
      .update(characters)
      .set({ displayName: "같은 이름" })
      .where(eq(characters.id, source.character.id));
    const sourceRaid = (
      await startRaid(
        source.db,
        source.user.id,
        source.character.id,
        undefined,
        gameRules.entryNodeIds[1],
      )
    ).raid;
    await source.db.transaction((tx) =>
      recordGhosts(tx, source.character.id, sourceRaid.id, [
        { nodeId: node, time: arrivalTime },
        { nodeId: 27, time: nextTime },
      ]),
    );
    await player.db
      .update(characters)
      .set({ hp: lethal ? 1 : 1000, maxHp: 1000, displayName: "같은 이름" })
      .where(eq(characters.id, player.character.id));
    if (!lethal) {
      await player.db
        .update(weaponMasters)
        .set({ damage: 1000 })
        .where(eq(weaponMasters.id, player.weapon.id));
      await player.db.insert(characterWeapons).values({
        characterId: player.character.id,
        weaponMasterId: player.weapon.id,
        slotIndex: 0,
      });
    }
    const raid = (
      await startRaid(player.db, player.user.id, player.character.id)
    ).raid;
    const command = {
      raidId: raid.id,
      expectedVersion: 0,
      requestId: randomUUID(),
      path: [...path, 27],
    };
    const result = await navigateRaid(
      player.db,
      player.user.id,
      player.character.id,
      command,
    );
    assert.equal(result.battleLog?.encounter?.kind, "GHOST");
    assert.equal(result.stopNodeId, node);
    const unvisited = await player.db.query.ghostSnapshots.findFirst({
      where: and(
        eq(ghostSnapshots.raidId, raid.id),
        eq(ghostSnapshots.nodeId, "27"),
      ),
    });
    assert.equal(unvisited, undefined);
    assert.equal(
      result.battleLog?.encounter?.sourceCharacterId,
      source.character.id,
    );
    assert.equal(result.battleLog?.playerDied, lethal);
    assert.deepEqual(
      await navigateRaid(
        player.db,
        player.user.id,
        player.character.id,
        command,
      ),
      result,
    );
    assert.equal(
      (
        await player.db.query.raidGhostEncounters.findMany({
          where: eq(raidGhostEncounters.raidId, raid.id),
        })
      ).length,
      1,
    );
    assert.equal(
      await matchGhost(
        player.db,
        player.user.id,
        node,
        arrivalTime,
        new Date(),
        raid.id,
      ),
      null,
    );
    assert.equal(
      (
        await source.db.query.characters.findFirst({
          where: eq(characters.id, source.character.id),
        })
      )?.hp,
      100,
    );
    assert.equal(
      (
        await source.db.query.raidInventoryItems.findMany({
          where: eq(raidInventoryItems.characterId, source.character.id),
        })
      ).length,
      0,
    );
    if (lethal) {
      assert.equal(result.raid.status, "DEAD");
      assert.equal(
        (await player.snapshot()).character.hp,
        BASE_RECOVERY_RULES.deathReturnHp,
      );
    } else {
      assert.equal(result.raid.exploration?.pendingLoot?.length, 1);
      const droppedLoot = result.raid.exploration?.pendingLoot?.[0];
      assert.ok(droppedLoot);
      const allowedRewardIds = new Set<string>([
        source.weapon.id,
        ...Object.values(GENE_AMPOULE_BY_DEFINITION_ID),
      ]);
      assert.equal(allowedRewardIds.has(droppedLoot.weaponMasterId), true);
      const claimed = await executeRaidLootAction(
        player.db,
        player.user.id,
        player.character.id,
        {
          raidId: raid.id,
          expectedVersion: result.raid.version,
          requestId: randomUUID(),
          action: "CLAIM_ALL",
        },
      );
      assert.equal(
        (
          await player.db.query.raidInventoryItems.findMany({
            where: eq(raidInventoryItems.characterId, player.character.id),
          })
        ).length,
        1,
      );
      const back = await navigateRaid(
        player.db,
        player.user.id,
        player.character.id,
        {
          raidId: raid.id,
          expectedVersion: claimed.raid.version,
          requestId: randomUUID(),
          path: [...path].reverse(),
        },
      );
      await player.db
        .update(raidSessions)
        .set({ currentNodeId: CENTRAL_EXTRACTION_NODE_ID })
        .where(eq(raidSessions.id, raid.id));
      await extractRaid(player.db, player.user.id, player.character.id, {
        raidId: raid.id,
        expectedVersion: back.raid.version,
        requestId: randomUUID(),
      });
      assert.equal(
        (
          await player.db.query.stashItems.findFirst({
            where: and(
              eq(stashItems.userId, player.user.id),
              eq(stashItems.weaponMasterId, droppedLoot.weaponMasterId),
            ),
          })
        )?.quantity,
        1,
      );
    }
  });

test("실제 DB: 동일 위치·1시간 범위(±30분) 내 가장 가까운 유효 기록만 매칭한다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const other = await integrationFixture(t);
  const { raid } = await startRaid(db, user.id, character.id);
  const where = and(
    eq(ghostSnapshots.raidId, raid.id),
    eq(ghostSnapshots.nodeId, "0"),
  );
  await db.update(ghostSnapshots).set({ time: 60 }).where(where);
  assert.equal((await matchGhost(db, other.user.id, 0, 60))?.time, 60);
  assert.equal((await matchGhost(db, other.user.id, 0, 40))?.time, 60);
  assert.equal(await matchGhost(db, other.user.id, 0, 20), null);
  assert.equal(await matchGhost(db, other.user.id, 0, 100), null);
  assert.equal(await matchGhost(db, other.user.id, 999, 60), null);
  await db.transaction((tx) =>
    recordGhosts(tx, character.id, raid.id, [
      { nodeId: 26, time: 10 },
      { nodeId: 26, time: 40 },
    ]),
  );
  assert.equal((await matchGhost(db, other.user.id, 26, 35))?.time, 40);
  assert.equal((await matchGhost(db, other.user.id, 26, 15))?.time, 10);
  await db.update(ghostSnapshots).set({ rulesVersion: 0 }).where(where);
  assert.equal(await matchGhost(db, other.user.id, 0, 60), null);
  await db
    .update(ghostSnapshots)
    .set({
      rulesVersion: gameRules.ghost.rulesVersion,
      createdAt: new Date(Date.now() - 8 * 86400000),
    })
    .where(where);
  assert.equal(await matchGhost(db, other.user.id, 0, 60), null);
});

test("실제 DB: 임의 능력치 저장과 day 입력을 거부하고 개인정보 없이 기록을 반환한다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const other = await integrationFixture(t);
  await startRaid(db, user.id, character.id);
  const app = buildApp({ database: db, logger: false });
  t.after(() => app.close());
  const headers = { "x-dev-user-id": other.user.id };
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/ghost/snapshot",
        headers,
        payload: { userId: other.user.id, hp: 999999 },
      })
    ).statusCode,
    405,
  );
  assert.equal(
    (
      await app.inject({
        method: "GET",
        url: "/ghost/match?nodeId=0&day=0",
        headers,
      })
    ).statusCode,
    400,
  );
  const result = await app.inject({
    method: "GET",
    url: "/ghost/match?nodeId=0&time=0",
    headers,
  });
  assert.equal(result.statusCode, 200);
  assert.equal(result.json().user, undefined);
  assert.equal(result.json().source.characterId, character.id);
  const differentTime = await app.inject({
    method: "GET",
    url: "/ghost/match?nodeId=0&time=60",
    headers,
  });
  assert.equal(differentTime.statusCode, 404);
});

test("실제 DB: recordGhosts는 M회 연속 이동과 재시도에서 사전 SELECT 없이 최초 행을 유지하고 NULL raidId는 충돌하지 않는다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const { raid } = await startRaid(db, user.id, character.id);

  let ghostSelectCalls = 0;
  let insertCalls = 0;
  const wrapTx = (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) =>
    new Proxy(tx, {
      get(target, prop, receiver) {
        if (prop === "select") {
          ghostSelectCalls += 1;
        } else if (prop === "insert") {
          insertCalls += 1;
        }
        return Reflect.get(target, prop, receiver);
      },
    });

  const moveCount = 5;
  for (let step = 1; step <= moveCount; step += 1) {
    await db.transaction((tx) =>
      recordGhosts(wrapTx(tx), character.id, raid.id, [
        { nodeId: step, time: step * 10 },
      ]),
    );
  }

  assert.equal(ghostSelectCalls, 0);
  assert.equal(insertCalls, moveCount);

  const originalRow = await db.query.ghostSnapshots.findFirst({
    where: and(
      eq(ghostSnapshots.raidId, raid.id),
      eq(ghostSnapshots.time, 20),
      eq(ghostSnapshots.nodeId, "2"),
    ),
  });
  assert.ok(originalRow);
  assert.equal(originalRow.hp, 100);

  await db
    .update(characters)
    .set({ hp: 45 })
    .where(eq(characters.id, character.id));

  await db.transaction((tx) =>
    recordGhosts(wrapTx(tx), character.id, raid.id, [
      { nodeId: 2, time: 20 },
      { nodeId: 6, time: 60 },
      { nodeId: 6, time: 60 },
    ]),
  );

  assert.equal(ghostSelectCalls, 0);
  assert.equal(insertCalls, moveCount + 1);

  const allRaidSnapshots = await db.query.ghostSnapshots.findMany({
    where: eq(ghostSnapshots.raidId, raid.id),
  });
  // startRaid(1) + moveCount(5) + 신규 nodeId=6(1)
  assert.equal(allRaidSnapshots.length, moveCount + 2);

  const retriedRow = allRaidSnapshots.find(
    (row) => row.time === 20 && row.nodeId === "2",
  );
  assert.equal(retriedRow?.id, originalRow.id);
  assert.equal(retriedRow?.hp, 100);

  const newRow = allRaidSnapshots.find(
    (row) => row.time === 60 && row.nodeId === "6",
  );
  assert.equal(newRow?.hp, 45);

  // raidId가 NULL인 삭제된 탐사의 고스트 행은 같은 (time, nodeId)여도 충돌하지 않는다.
  const insertedNullRaidRows = await db
    .insert(ghostSnapshots)
    .values([
      {
        userId: user.id,
        characterId: character.id,
        raidId: null,
        nodeId: "0",
        time: 999,
        hp: 50,
        maxHp: 100,
        stamina: 50,
        maxStamina: 100,
        staminaRegen: 10,
        weight: 0,
        maxWeight: 50,
      },
      {
        userId: user.id,
        characterId: character.id,
        raidId: null,
        nodeId: "0",
        time: 999,
        hp: 60,
        maxHp: 100,
        stamina: 50,
        maxStamina: 100,
        staminaRegen: 10,
        weight: 0,
        maxWeight: 50,
      },
    ])
    .returning({ id: ghostSnapshots.id });
  assert.equal(insertedNullRaidRows.length, 2);
});
