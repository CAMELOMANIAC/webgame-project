import assert from "node:assert/strict";
import { mock, test } from "node:test";
import {
  STORY_BUILDING_EVENTS,
  calculateBaseRecovery,
  calculateLiveBaseRecovery,
  getCatalogItemById,
  hasBuildingChoiceCondition,
  resolveBuildingIntroEvent,
} from "@webgame/types";
import { buildApp } from "./app";
import { createDatabase } from "./db";
import { findEnemyNoiseSignals } from "./logic/ghostNoise";
import {
  pathFatigueCost,
  pathTravelMinutes,
  pathTravelVisits,
  roadFatigueCost,
  roadTravelMinutes,
} from "./logic/roadDistances";
import {
  extractRaidExploration,
  resolveLegacyDiscoveredBuildingIds,
  resolveRaidExplorationView,
} from "./services/raid";
import { scheduleNpcBaseSupplyReplenish } from "./services/market";

// 실제 접속은 하지 않는다. DB 의존 API는 주입한 클라이언트의 메서드로 대체한다.
function createTestDb() {
  return createDatabase("postgresql://test:test@127.0.0.1:1/webgame_test");
}

test("앱 생성과 상태 조회는 포트를 열거나 DB에 접속하지 않는다", async (t) => {
  const app = buildApp({ database: createTestDb(), logger: false });
  t.after(() => app.close());
  assert.equal(app.server.listening, false);
  const response = await app.inject({ method: "GET", url: "/health" });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: "ok" });
  assert.equal(app.server.listening, false);
});

test("DB 의존 API는 주입한 데이터베이스를 사용한다", async (t) => {
  const database = createTestDb();
  const findUsers = mock.fn(async () => [
    { id: "test-user", nickname: "테스트 생존자" },
  ]);
  const originalFindMany = database.query.users.findMany;
  Reflect.set(database.query.users, "findMany", findUsers);
  const app = buildApp({ database, logger: false });
  t.after(async () => {
    await app.close();
    Reflect.set(database.query.users, "findMany", originalFindMany);
  });
  const response = await app.inject({ method: "GET", url: "/users" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json()[0].id, "test-user");
  assert.equal(findUsers.mock.callCount(), 1);
});

test("전투 API는 잘못된 입력을 거부한다", async (t) => {
  const app = buildApp({ database: createTestDb(), logger: false });
  t.after(() => app.close());
  const response = await app.inject({
    method: "POST",
    url: "/battle/simulate",
    payload: {},
  });
  assert.equal(response.statusCode, 400);
});

test("전투 API는 DB 없이 시뮬레이션 로그를 반환한다", async (t) => {
  const app = buildApp({ database: createTestDb(), logger: false });
  t.after(() => app.close());
  const response = await app.inject({
    method: "POST",
    url: "/battle/simulate",
    payload: { players: [] },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().initialState.players, []);
  assert.deepEqual(response.json().result, {
    winnerTeamId: null,
    reason: "DRAW",
    durationTicks: 0,
  });
  assert.equal(response.json().timeline[0].events[0].type, "BATTLE_END");
});

test("도로 이동 시간은 실제 간선 길이에 비례해 10분~30분 단위로 누적된다", () => {
  assert.equal(roadTravelMinutes(0, 1), 10);
  assert.equal(roadTravelMinutes(1, 26), 20);
  assert.equal(roadTravelMinutes(26, 28), 10);
  assert.equal(roadTravelMinutes(28, 28), 10);
  assert.deepEqual(pathTravelVisits([0, 1, 26, 28], 0), [
    { nodeId: 1, time: 10 },
    { nodeId: 26, time: 30 },
    { nodeId: 28, time: 40 },
  ]);
  assert.equal(pathTravelMinutes([0, 1, 26, 28]), 40);

  // 피로도 소모량 및 고갈(0) 시 이동 시간 1.5배(10분 단위 올림) 증가
  assert.equal(roadFatigueCost(0, 1), 1);
  assert.equal(roadFatigueCost(1, 26), 2);
  assert.equal(roadFatigueCost(28, 28), 2);
  assert.equal(pathFatigueCost([0, 1, 26, 28]), 4);

  assert.equal(roadTravelMinutes(0, 1, 0), 20);
  assert.equal(roadTravelMinutes(1, 26, 0), 30);
  assert.equal(roadTravelMinutes(26, 28, 0), 20);
  assert.equal(roadTravelMinutes(28, 28, 0), 20);
  assert.equal(pathTravelMinutes([0, 1, 26, 28], 0), 70);
});

test("적 소음은 감지 범위 안의 서로 다른 구역을 모두 반환한다", () => {
  const near = { x: 216, y: 408, radius: 34 };
  const far = { x: 264, y: 408, radius: 34 };
  assert.deepEqual(findEnemyNoiseSignals(1, ["26"]), [near]);
  assert.deepEqual(findEnemyNoiseSignals(1, ["26", "28", "1130", "7", "8"]), [
    near,
    far,
  ]);
  assert.deepEqual(findEnemyNoiseSignals(1, ["1130"]), []);
});

test("건물 이벤트 API는 잘못된 액션을 거부하고 exploration 추출은 비어 있으면 undefined를 반환한다", async (t) => {
  assert.equal(extractRaidExploration(null), undefined);
  assert.equal(
    extractRaidExploration({ visitedEdges: ["0-1"], remainingDistance: 0 }),
    undefined,
  );
  assert.deepEqual(
    extractRaidExploration({
      visitedEdges: [],
      remainingDistance: 0,
      lootedBuildingIds: [42],
      districtLootCounts: { "west-res-1": 1 },
    }),
    {
      lootedBuildingIds: [42],
      usedCraftBuildingIds: [],
      buildingEvents: {},
    },
  );

  const database = createTestDb();
  Reflect.set(database, "select", () => ({
    from: () => ({
      leftJoin: () => ({
        where: () => ({
          limit: async () => [
            {
              userId: "test-user",
              storyTier: 0,
              credits: 0,
              selectedCharacterId: "char-1",
              characterId: "char-1",
              characterOwnerUserId: "test-user",
            },
          ],
        }),
      }),
    }),
  }));
  const app = buildApp({ database, logger: false });
  t.after(() => app.close());

  const invalid = await app.inject({
    method: "POST",
    url: "/character/char-1/raid/building/action",
    headers: { "x-dev-user-id": "test-user" },
    payload: {
      raidId: "00000000-0000-0000-0000-000000000001",
      expectedVersion: 0,
      requestId: "00000000-0000-0000-0000-000000000002",
      action: "INVALID",
    },
  });
  assert.equal(invalid.statusCode, 400);

  const invalidLoot = await app.inject({
    method: "POST",
    url: "/character/char-1/raid/loot/action",
    headers: { "x-dev-user-id": "test-user" },
    payload: {
      raidId: "00000000-0000-0000-0000-000000000001",
      expectedVersion: 0,
      requestId: "00000000-0000-0000-0000-000000000003",
      action: "INVALID",
    },
  });
  assert.equal(invalidLoot.statusCode, 400);
});

test("extractRaidExploration은 pendingLoot 유무에 따라 조건부로 전리품 목록을 포함한다", () => {
  assert.equal(
    extractRaidExploration({
      visitedEdges: [],
      remainingDistance: 0,
      pendingLoot: [],
    }),
    undefined,
  );
  const sampleLoot = [
    {
      id: "loot-1",
      weaponMasterId: "mat-scrap",
      name: "고철 파편",
      quantity: 1,
      weight: 1,
      value: 20,
      iconKey: "AXE",
      source: "SEARCH" as const,
    },
  ];
  assert.deepEqual(
    extractRaidExploration({
      visitedEdges: [],
      remainingDistance: 0,
      pendingLoot: sampleLoot,
    }),
    {
      lootedBuildingIds: [],
      usedCraftBuildingIds: [],
      buildingEvents: {},
      pendingLoot: sampleLoot,
    },
  );
});

test("extractRaidExploration은 discoveredBuildingIds만 노출하고 searchableBuildingIds는 숨긴다", () => {
  const result = extractRaidExploration({
    visitedEdges: [],
    remainingDistance: 0,
    searchableBuildingIds: [10, 20, 30],
    discoveredBuildingIds: [10],
    scannedNodeIds: [0, 1],
  });
  assert.deepEqual(result, {
    lootedBuildingIds: [],
    usedCraftBuildingIds: [],
    buildingEvents: {},
    discoveredBuildingIds: [10],
    scannedNodeIds: [0, 1],
  });
  assert.equal("searchableBuildingIds" in (result ?? {}), false);

  assert.equal(
    extractRaidExploration({
      visitedEdges: [],
      remainingDistance: 0,
      searchableBuildingIds: [10, 20, 30],
    }),
    undefined,
  );
});

test("resolveRaidExplorationView는 레거시 활성 레이드 탐사 필드를 정규화하고 기존 필드를 보존한다", () => {
  const sampleLoot = [
    {
      id: "loot-legacy-1",
      weaponMasterId: "mat-scrap",
      name: "고철 파편",
      quantity: 2,
      weight: 1,
      value: 20,
      iconKey: "AXE",
      source: "SEARCH" as const,
    },
  ];
  const baseRaid = {
    id: "raid-legacy-1",
    status: "ACTIVE",
    entryNodeId: 0,
    currentNodeId: 1,
    currentBuildingId: null,
  };
  const expectedDiscovered = resolveLegacyDiscoveredBuildingIds({
    ...baseRaid,
    encounterTravel: null,
  });

  // encounterTravel이 null 또는 undefined인 레거시 활성 레이드
  for (const encounterTravel of [null, undefined] as const) {
    const result = resolveRaidExplorationView({
      ...baseRaid,
      encounterTravel,
    });
    assert.deepEqual(result, {
      lootedBuildingIds: [],
      usedCraftBuildingIds: [],
      buildingEvents: {},
      ...(expectedDiscovered.length > 0
        ? { discoveredBuildingIds: expectedDiscovered }
        : {}),
      scannedNodeIds: [1],
    });
  }

  const sampleBuildingEvents = {
    "42": { stage: "CLEARED" as const, text: "탐색 완료", eventId: "evt-1" },
  };
  // completedEventIds, pendingLoot 등 기존 필드 보존 + 레거시 폴백 적용
  const preserved = resolveRaidExplorationView({
    ...baseRaid,
    encounterTravel: {
      visitedEdges: ["0-1"],
      remainingDistance: 0,
      lootedBuildingIds: [42],
      usedCraftBuildingIds: [7],
      buildingEvents: sampleBuildingEvents,
      completedEventIds: ["story-evacuation-echo"],
      pendingLoot: sampleLoot,
    },
  });
  assert.deepEqual(preserved, {
    lootedBuildingIds: [42],
    usedCraftBuildingIds: [7],
    buildingEvents: sampleBuildingEvents,
    completedEventIds: ["story-evacuation-echo"],
    pendingLoot: sampleLoot,
    ...(expectedDiscovered.length > 0
      ? { discoveredBuildingIds: expectedDiscovered }
      : {}),
    scannedNodeIds: [1],
  });

  // discoveredBuildingIds가 빈 배열 []이고 scannedNodeIds만 undefined인 경우
  const emptyDiscovered = resolveRaidExplorationView({
    ...baseRaid,
    encounterTravel: {
      visitedEdges: [],
      remainingDistance: 0,
      discoveredBuildingIds: [],
    },
  });
  assert.deepEqual(emptyDiscovered, {
    lootedBuildingIds: [],
    usedCraftBuildingIds: [],
    buildingEvents: {},
    scannedNodeIds: [1],
  });
  assert.equal("discoveredBuildingIds" in (emptyDiscovered ?? {}), false);

  // discoveredBuildingIds가 undefined이고 scannedNodeIds가 빈 배열 []인 경우
  const emptyScanned = resolveRaidExplorationView({
    ...baseRaid,
    encounterTravel: {
      visitedEdges: [],
      remainingDistance: 0,
      scannedNodeIds: [],
    },
  });
  assert.deepEqual(emptyScanned, {
    lootedBuildingIds: [],
    usedCraftBuildingIds: [],
    buildingEvents: {},
    ...(expectedDiscovered.length > 0
      ? { discoveredBuildingIds: expectedDiscovered }
      : {}),
    scannedNodeIds: [],
  });

  // 이미 두 필드가 모두 채워진 정상 활성 레이드
  const completeActive = resolveRaidExplorationView({
    ...baseRaid,
    encounterTravel: {
      visitedEdges: [],
      remainingDistance: 0,
      discoveredBuildingIds: [10],
      scannedNodeIds: [0, 1],
    },
  });
  assert.deepEqual(completeActive, {
    lootedBuildingIds: [],
    usedCraftBuildingIds: [],
    buildingEvents: {},
    discoveredBuildingIds: [10],
    scannedNodeIds: [0, 1],
  });

  // 비활성 레이드(status !== "ACTIVE")에서는 레거시 폴백 미적용
  assert.equal(
    resolveRaidExplorationView({
      ...baseRaid,
      status: "EXTRACTED",
      encounterTravel: null,
    }),
    undefined,
  );
  assert.deepEqual(
    resolveRaidExplorationView({
      ...baseRaid,
      status: "DIED",
      encounterTravel: {
        visitedEdges: [],
        remainingDistance: 0,
        lootedBuildingIds: [42],
      },
    }),
    {
      lootedBuildingIds: [42],
      usedCraftBuildingIds: [],
      buildingEvents: {},
    },
  );
});

test("건물 이벤트 선택지 조건 판정과 레이드당 1회 제한이 정확히 동작한다", () => {
  const storyEvent = STORY_BUILDING_EVENTS.find(
    (e) => e.id === "story-evacuation-echo",
  );
  assert.ok(storyEvent);
  const medicalChoice = storyEvent.choices?.find(
    (c) => c.id === "medical-port",
  );
  assert.ok(medicalChoice);

  assert.equal(hasBuildingChoiceCondition(medicalChoice, ["mat-tape"]), false);
  assert.equal(
    hasBuildingChoiceCondition(medicalChoice, ["mat-electrolyte"]),
    true,
  );

  const villa = { id: 999, height: 28 };
  const district = { kind: "RESIDENTIAL" as const };
  const firstVillaEvent = resolveBuildingIntroEvent(villa, district, []);
  assert.equal(firstVillaEvent.imageKey, "villa");
  assert.notEqual(firstVillaEvent.id, "district-residential-villa");
  assert.equal(
    resolveBuildingIntroEvent(villa, district, [
      "story-evacuation-echo",
      "story-res-villa-receipt",
    ]).id,
    "district-residential-villa",
  );

  const broadcast = STORY_BUILDING_EVENTS.find(
    (e) => e.id === "story-anomalous-broadcast",
  );
  const shuntChoice = broadcast?.choices?.find((c) => c.id === "shunt-relay");
  assert.ok(shuntChoice);
  assert.equal(hasBuildingChoiceCondition(shuntChoice, ["mat-tape"]), false);
  assert.equal(hasBuildingChoiceCondition(shuntChoice, ["mat-battery"]), true);
  assert.equal(hasBuildingChoiceCondition(shuntChoice, ["mat-relay"]), true);
});

test("거점 복귀 시각 기반 자연 회복이 2초당 HP +1, 피로도 +1로 정확히 계산된다", () => {
  const returnedAt = new Date("2026-11-17T00:00:00.000Z");

  // 7초 경과 -> 3틱(6초) 완료, 다음 틱(8초)까지 1초 남음
  const after7s = calculateBaseRecovery({
    hp: 10,
    maxHp: 100,
    fatigue: 20,
    maxFatigue: 100,
    isRaiding: false,
    returnedAt,
    now: new Date("2026-11-17T00:00:07.000Z"),
  });
  assert.deepEqual(after7s, {
    hp: 13,
    fatigue: 23,
    isRecovering: true,
    nextTickInMs: 1000,
  });

  // 클라이언트 라이브 계산: 서버 응답(7초 시점 hp=13, fatigue=23) 후 1초 경과 -> 1틱 추가 (hp=14, fatigue=24)
  const liveAfter1s = calculateLiveBaseRecovery({
    hp: after7s.hp,
    maxHp: 100,
    fatigue: after7s.fatigue,
    maxFatigue: 100,
    isRaiding: false,
    returnedAt,
    serverTime: "2026-11-17T00:00:07.000Z",
    elapsedSinceResponseMs: 1000,
  });
  assert.deepEqual(liveAfter1s, {
    hp: 14,
    fatigue: 24,
    isRecovering: true,
    nextTickInMs: 2_000,
  });

  // 최대치 도달 시 상한 고정 및 회복 종료
  const maxed = calculateBaseRecovery({
    hp: 95,
    maxHp: 100,
    fatigue: 98,
    maxFatigue: 100,
    isRaiding: false,
    returnedAt,
    now: new Date("2026-11-17T00:05:00.000Z"),
  });
  assert.deepEqual(maxed, {
    hp: 100,
    fatigue: 100,
    isRecovering: false,
    nextTickInMs: null,
  });

  // 탐사 중에는 회복하지 않는다
  const whileRaiding = calculateBaseRecovery({
    hp: 10,
    maxHp: 100,
    fatigue: 20,
    maxFatigue: 100,
    isRaiding: true,
    returnedAt,
    now: new Date("2026-11-17T00:05:00.000Z"),
  });
  assert.deepEqual(whileRaiding, {
    hp: 10,
    fatigue: 20,
    isRecovering: false,
    nextTickInMs: null,
  });
});

test("임무 대화 진행 API는 잘못된 입력과 다른 계정의 요청을 거부한다", async (t) => {
  const database = createTestDb();
  const originalFindFirst = database.query.users.findFirst;
  Reflect.set(
    database.query.users,
    "findFirst",
    mock.fn(async () => ({ id: "dialogue-user" })),
  );
  const app = buildApp({ database, logger: false });
  t.after(async () => {
    await app.close();
    Reflect.set(database.query.users, "findFirst", originalFindFirst);
  });
  const headers = { "x-dev-user-id": "dialogue-user" };
  const invalid = await app.inject({
    method: "POST",
    url: "/user/dialogue-user/quests/hanlim-first-recovery/dialogue/advance",
    headers,
    payload: { requestId: "not-a-uuid", expectedSeq: -1 },
  });
  assert.equal(invalid.statusCode, 400);
  const invalidRead = await app.inject({
    method: "POST",
    url: "/user/dialogue-user/quests/hanlim-first-recovery/dialogue/read",
    headers,
    payload: { seq: "1" },
  });
  assert.equal(invalidRead.statusCode, 400);
  const foreign = await app.inject({
    method: "GET",
    url: "/user/other-user/quests/hanlim-first-recovery/dialogue",
    headers,
  });
  assert.equal(foreign.statusCode, 403);
});

test("전투 시뮬레이션 API는 상한을 초과하거나 무제한 소환을 유발하는 요청을 HTTP 400으로 거부한다", async (t) => {
  const app = buildApp({ database: createTestDb(), logger: false });
  t.after(() => app.close());

  const makePayload = (
    weaponOverrides: Record<string, unknown>,
    summonOverrides: Record<string, unknown> = {},
  ) => ({
    players: [
      {
        id: "p1",
        teamId: "A",
        hp: 100,
        maxHp: 100,
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 10,
        weight: 0,
        maxWeight: 60,
        time: 0,
        currentWeaponIndex: 0,
        weapons: [
          {
            id: "custom-summon",
            name: "테스트 소환기",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 3,
            castTicks: 0,
            weight: 1,
            value: 1,
            effect: {
              type: "SUMMON",
              summon: {
                id: "summon-unit",
                name: "소환 유닛",
                hp: 10,
                damage: 1,
                cooldownTicks: 3,
                count: 1,
                maxActive: 2,
                ...summonOverrides,
              },
            },
            ...weaponOverrides,
          },
          null,
          null,
          null,
          null,
          null,
        ],
      },
      {
        id: "e1",
        teamId: "B",
        hp: 100,
        maxHp: 100,
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 10,
        weight: 0,
        maxWeight: 60,
        time: 0,
        currentWeaponIndex: 0,
        weapons: [null, null, null, null, null, null],
      },
    ],
  });

  // summon.count 상한 초과 (2000)
  const hugeCount = await app.inject({
    method: "POST",
    url: "/battle/simulate",
    payload: makePayload({}, { count: 2000 }),
  });
  assert.equal(hugeCount.statusCode, 400);

  // summon.maxActive 상한 초과 (11)
  const hugeMaxActive = await app.inject({
    method: "POST",
    url: "/battle/simulate",
    payload: makePayload({}, { maxActive: 11 }),
  });
  assert.equal(hugeMaxActive.statusCode, 400);

  // SUMMON 무기 cooldownTicks: 0 거부
  const zeroCooldown = await app.inject({
    method: "POST",
    url: "/battle/simulate",
    payload: makePayload({ cooldownTicks: 0 }),
  });
  assert.equal(zeroCooldown.statusCode, 400);

  // SUMMON 무기 maxActive 생략 거부
  const missingMaxActivePayload = makePayload({});
  const summonObj = (
    missingMaxActivePayload.players[0]!.weapons[0] as {
      effect: { summon: { maxActive?: number } };
    }
  ).effect.summon;
  delete summonObj.maxActive;
  const missingMaxActive = await app.inject({
    method: "POST",
    url: "/battle/simulate",
    payload: missingMaxActivePayload,
  });
  assert.equal(missingMaxActive.statusCode, 400);
});

test("전투 시뮬레이션 API는 정상 카탈로그 소환 무기를 정상 시뮬레이션한다", async (t) => {
  const app = buildApp({ database: createTestDb(), logger: false });
  t.after(() => app.close());

  for (const catalogId of [
    "eq-summon-drone",
    "eq-summon-swarm",
    "eq-summon-turret",
  ]) {
    const item = getCatalogItemById(catalogId);
    assert.ok(item, `카탈로그 아이템 누락: ${catalogId}`);
    const response = await app.inject({
      method: "POST",
      url: "/battle/simulate",
      payload: {
        players: [
          {
            id: "p1",
            teamId: "A",
            hp: 200,
            maxHp: 200,
            stamina: 100,
            maxStamina: 100,
            staminaRegen: 20,
            weight: 0,
            maxWeight: 60,
            time: 0,
            currentWeaponIndex: 0,
            weapons: [
              {
                id: item.id,
                name: item.name,
                damage: item.damage,
                staminaCost: item.staminaCost,
                cooldownTicks: item.cooldownTicks,
                castTicks: item.castTicks,
                weight: item.weight,
                value: item.value,
                tags: [...item.tags],
                effect: item.effect,
              },
              null,
              null,
              null,
              null,
              null,
            ],
          },
          {
            id: "e1",
            teamId: "B",
            hp: 100,
            maxHp: 100,
            stamina: 100,
            maxStamina: 100,
            staminaRegen: 0,
            weight: 0,
            maxWeight: 60,
            time: 0,
            currentWeaponIndex: 0,
            weapons: [null, null, null, null, null, null],
          },
        ],
      },
    });
    assert.equal(response.statusCode, 200, `${catalogId} 응답 실패`);
    const body = response.json() as {
      timeline: Array<{ events: Array<{ type: string }> }>;
    };
    const summonEvents = body.timeline
      .flatMap((entry) => entry.events)
      .filter((event) => event.type === "SUMMON");
    assert.ok(summonEvents.length >= 1, `${catalogId} 소환 이벤트 누락`);
  }
});

test("CORS는 허용 목록에 없는 출처에 Access-Control-Allow-Origin을 반환하지 않는다", async (t) => {
  const originalCorsOrigins = process.env.CORS_ALLOWED_ORIGINS;
  const originalCorsOriginPatterns = process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
  const originalNodeEnv = process.env.NODE_ENV;
  delete process.env.CORS_ALLOWED_ORIGINS;
  delete process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
  process.env.NODE_ENV = "test";
  t.after(() => {
    if (originalCorsOrigins === undefined) {
      delete process.env.CORS_ALLOWED_ORIGINS;
    } else {
      process.env.CORS_ALLOWED_ORIGINS = originalCorsOrigins;
    }
    if (originalCorsOriginPatterns === undefined) {
      delete process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
    } else {
      process.env.CORS_ALLOWED_ORIGIN_PATTERNS = originalCorsOriginPatterns;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  const app = buildApp({ database: createTestDb(), logger: false });
  t.after(() => app.close());

  const untrustedOrigins = [
    "https://untrusted.example",
    "http://localhost:5173.evil.example",
    "http://localhost:51730",
    "null",
  ];

  for (const origin of untrustedOrigins) {
    const preflight = await app.inject({
      method: "OPTIONS",
      url: "/users",
      headers: {
        origin,
        "access-control-request-method": "POST",
        "access-control-request-headers": "X-Dev-User-Id, Authorization",
      },
    });
    assert.equal(
      preflight.headers["access-control-allow-origin"],
      undefined,
      `프리플라이트가 신뢰할 수 없는 출처(${origin})를 허용함`,
    );

    const health = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin },
    });
    assert.equal(health.statusCode, 200);
    assert.equal(
      health.headers["access-control-allow-origin"],
      undefined,
      `단순 요청이 신뢰할 수 없는 출처(${origin})를 허용함`,
    );
  }

  // 비프로덕션 기본 허용 출처(로컬 Vite)는 정상 허용된다.
  for (const allowedOrigin of [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ]) {
    const preflight = await app.inject({
      method: "OPTIONS",
      url: "/users",
      headers: {
        origin: allowedOrigin,
        "access-control-request-method": "POST",
        "access-control-request-headers": "X-Dev-User-Id, Authorization",
      },
    });
    assert.equal(preflight.statusCode, 204);
    assert.equal(
      preflight.headers["access-control-allow-origin"],
      allowedOrigin,
    );
    assert.equal(
      preflight.headers["access-control-allow-credentials"],
      undefined,
    );
    assert.equal(
      preflight.headers["access-control-allow-headers"],
      "Content-Type, Authorization, X-Dev-User-Id",
    );

    const health = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: allowedOrigin },
    });
    assert.equal(health.statusCode, 200);
    assert.equal(health.headers["access-control-allow-origin"], allowedOrigin);
  }
});

test("CORS는 CORS_ALLOWED_ORIGINS·corsOrigins·NODE_ENV 및 developmentAuth 설정을 반영한다", async (t) => {
  const originalCorsOrigins = process.env.CORS_ALLOWED_ORIGINS;
  const originalCorsOriginPatterns = process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
  const originalNodeEnv = process.env.NODE_ENV;
  delete process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
  t.after(() => {
    if (originalCorsOrigins === undefined) {
      delete process.env.CORS_ALLOWED_ORIGINS;
    } else {
      process.env.CORS_ALLOWED_ORIGINS = originalCorsOrigins;
    }
    if (originalCorsOriginPatterns === undefined) {
      delete process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
    } else {
      process.env.CORS_ALLOWED_ORIGIN_PATTERNS = originalCorsOriginPatterns;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  // 1) CORS_ALLOWED_ORIGINS 환경 변수 파싱 및 와일드카드(*) 무시 검증
  process.env.CORS_ALLOWED_ORIGINS =
    " https://game.example.com/ , *, https://staging.example.com:8443 ";
  process.env.NODE_ENV = "production";
  const envApp = buildApp({
    database: createTestDb(),
    logger: false,
    developmentAuth: false,
  });
  t.after(() => envApp.close());

  const allowedPreflight = await envApp.inject({
    method: "OPTIONS",
    url: "/users",
    headers: {
      origin: "https://game.example.com",
      "access-control-request-method": "POST",
      "access-control-request-headers": "Authorization",
    },
  });
  assert.equal(allowedPreflight.statusCode, 204);
  assert.equal(
    allowedPreflight.headers["access-control-allow-origin"],
    "https://game.example.com",
  );
  // developmentAuth가 비활성화되면 X-Dev-User-Id 헤더를 노출하지 않는다.
  assert.equal(
    allowedPreflight.headers["access-control-allow-headers"],
    "Content-Type, Authorization",
  );

  const stagingHealth = await envApp.inject({
    method: "GET",
    url: "/health",
    headers: { origin: "https://staging.example.com:8443" },
  });
  assert.equal(stagingHealth.statusCode, 200);
  assert.equal(
    stagingHealth.headers["access-control-allow-origin"],
    "https://staging.example.com:8443",
  );

  const untrustedHealth = await envApp.inject({
    method: "GET",
    url: "/health",
    headers: { origin: "https://untrusted.example" },
  });
  assert.equal(untrustedHealth.statusCode, 200);
  assert.equal(
    untrustedHealth.headers["access-control-allow-origin"],
    undefined,
  );

  // Origin 헤더가 없는 비브라우저 요청은 정상 처리된다.
  const noOriginHealth = await envApp.inject({
    method: "GET",
    url: "/health",
  });
  assert.equal(noOriginHealth.statusCode, 200);
  assert.equal(
    noOriginHealth.headers["access-control-allow-origin"],
    undefined,
  );

  // 2) 프로덕션에서 CORS_ALLOWED_ORIGINS 미설정 시 빈 허용 목록이 기본값이다.
  delete process.env.CORS_ALLOWED_ORIGINS;
  process.env.NODE_ENV = "production";
  const prodDefaultApp = buildApp({
    database: createTestDb(),
    logger: false,
    developmentAuth: false,
  });
  t.after(() => prodDefaultApp.close());

  const localInProd = await prodDefaultApp.inject({
    method: "GET",
    url: "/health",
    headers: { origin: "http://localhost:5173" },
  });
  assert.equal(localInProd.statusCode, 200);
  assert.equal(localInProd.headers["access-control-allow-origin"], undefined);

  // 3) AppOptions.corsOrigins 파라미터는 환경 변수보다 우선한다.
  process.env.CORS_ALLOWED_ORIGINS = "https://env-only.example";
  const optionApp = buildApp({
    database: createTestDb(),
    logger: false,
    corsOrigins: ["https://option-only.example"],
  });
  t.after(() => optionApp.close());

  const optionAllowed = await optionApp.inject({
    method: "GET",
    url: "/health",
    headers: { origin: "https://option-only.example" },
  });
  assert.equal(
    optionAllowed.headers["access-control-allow-origin"],
    "https://option-only.example",
  );

  const envRejected = await optionApp.inject({
    method: "GET",
    url: "/health",
    headers: { origin: "https://env-only.example" },
  });
  assert.equal(envRejected.headers["access-control-allow-origin"], undefined);
});

test("GET /user/:userId/stash는 경매 정산 없이 보관함 읽기 쿼리 1건만 실행한다", async (t) => {
  const database = createTestDb();
  let marketListingCalls = 0;
  let transactionCalls = 0;
  let stashFindCalls = 0;

  Reflect.set(database.query.users, "findFirst", async () => ({
    id: "stash-user",
  }));
  Reflect.set(database.query.marketListings, "findFirst", async () => {
    marketListingCalls += 1;
    return { id: "expired-1" };
  });
  Reflect.set(database.query.marketListings, "findMany", async () => {
    marketListingCalls += 1;
    return Array.from({ length: 50 }, (_, idx) => ({ id: `expired-${idx}` }));
  });
  Reflect.set(database, "transaction", async () => {
    transactionCalls += 1;
    throw new Error("stash endpoint must not run settlement transactions");
  });
  Reflect.set(database.query.stashItems, "findMany", async () => {
    stashFindCalls += 1;
    return [];
  });

  const app = buildApp({ database, logger: false });
  t.after(() => app.close());

  const response = await app.inject({
    method: "GET",
    url: "/user/stash-user/stash",
    headers: { "x-dev-user-id": "stash-user" },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), []);
  assert.equal(stashFindCalls, 1);
  assert.equal(marketListingCalls, 0);
  assert.equal(transactionCalls, 0);
});

test("GET /user/:userId/credits는 본인 크레딧만 경량 조회하고 타 계정 접근을 403으로 거부한다", async (t) => {
  const database = createTestDb();
  let userLookupCalls = 0;
  let marketCalls = 0;

  Reflect.set(database.query.users, "findFirst", async () => {
    userLookupCalls += 1;
    return { id: "credit-user", credits: 4500 };
  });
  Reflect.set(database.query.marketListings, "findMany", async () => {
    marketCalls += 1;
    return [];
  });

  const app = buildApp({ database, logger: false });
  t.after(() => app.close());

  const ok = await app.inject({
    method: "GET",
    url: "/user/credit-user/credits",
    headers: { "x-dev-user-id": "credit-user" },
  });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.json(), { credits: 4500 });
  assert.equal(marketCalls, 0);
  // auth preHandler 1회(credits route는 actorContext 재사용)
  assert.equal(userLookupCalls, 1);

  const forbidden = await app.inject({
    method: "GET",
    url: "/user/other-user/credits",
    headers: { "x-dev-user-id": "credit-user" },
  });
  assert.equal(forbidden.statusCode, 403);
});

test("POST /internal/market/settle은 Bearer 비밀키를 검증하며 운영 인증 모드에서도 스케줄 트리거를 허용한다", async (t) => {
  const originalInternalSecret = process.env.INTERNAL_CRON_SECRET;
  const originalCronSecret = process.env.CRON_SECRET;
  delete process.env.INTERNAL_CRON_SECRET;
  delete process.env.CRON_SECRET;
  t.after(() => {
    if (originalInternalSecret === undefined) {
      delete process.env.INTERNAL_CRON_SECRET;
    } else {
      process.env.INTERNAL_CRON_SECRET = originalInternalSecret;
    }
    if (originalCronSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalCronSecret;
    }
  });

  // 비밀키 미설정 시 503
  const unconfiguredApp = buildApp({
    database: createTestDb(),
    logger: false,
    developmentAuth: false,
  });
  t.after(() => unconfiguredApp.close());

  const unconfigured = await unconfiguredApp.inject({
    method: "POST",
    url: "/internal/market/settle",
  });
  assert.equal(unconfigured.statusCode, 503);
  assert.equal(unconfigured.json().code, "AUTH_NOT_CONFIGURED");

  // 비밀키 설정 시 Bearer 검증 및 정상 실행 (developmentAuth: false)
  const database = createTestDb();
  Reflect.set(
    database.query.marketListings,
    "findFirst",
    async () => undefined,
  );
  Reflect.set(database.query.marketListings, "findMany", async () => [
    { weaponMasterId: "wpn_dagger" },
    { weaponMasterId: "hanlim-control-baton" },
    { weaponMasterId: "hanlim-relief-carbine" },
    { weaponMasterId: "med-bandage" },
    { weaponMasterId: "med-tourniquet" },
    { weaponMasterId: "food-energy-bar" },
    { weaponMasterId: "food-ion-drink" },
    { weaponMasterId: "mat-tape" },
    { weaponMasterId: "mat-wire" },
    { weaponMasterId: "mat-lighter" },
    { weaponMasterId: "mat-electrolyte" },
  ]);

  const configuredApp = buildApp({
    database,
    logger: false,
    developmentAuth: false,
    internalCronSecret: "test-cron-secret",
  });
  t.after(() => configuredApp.close());

  const missingAuth = await configuredApp.inject({
    method: "POST",
    url: "/internal/market/settle",
  });
  assert.equal(missingAuth.statusCode, 401);
  assert.equal(missingAuth.json().code, "AUTH_REQUIRED");

  const wrongAuth = await configuredApp.inject({
    method: "POST",
    url: "/internal/market/settle",
    headers: { authorization: "Bearer wrong-secret" },
  });
  assert.equal(wrongAuth.statusCode, 401);

  const authorized = await configuredApp.inject({
    method: "POST",
    url: "/internal/market/settle",
    headers: { authorization: "Bearer test-cron-secret" },
  });
  assert.equal(authorized.statusCode, 200);
  assert.deepEqual(authorized.json(), {
    status: "ok",
    settledCount: 0,
    replenishedCount: 0,
  });
});

test("GET /market/auctions와 GET /market/stash는 경매 폴링과 창고 조회를 분리해 응답한다", async (t) => {
  const database = createTestDb();
  let stashSelectCalls = 0;
  let weaponMasterJoinCalls = 0;

  Reflect.set(database.query.users, "findFirst", async () => ({
    id: "user-1",
    credits: 4200,
  }));
  Reflect.set(
    database.query.marketListings,
    "findMany",
    async (args?: { with?: Record<string, unknown> }) => {
      if (args?.with && "weaponMaster" in args.with) {
        weaponMasterJoinCalls += 1;
      }
      return [];
    },
  );
  Reflect.set(database.query.marketBids, "findMany", async () => []);
  Reflect.set(database, "select", () => ({
    from: () => ({
      where: () => ({
        groupBy: async () => {
          stashSelectCalls += 1;
          return [{ weaponMasterId: "wpn_dagger", quantity: 3 }];
        },
      }),
    }),
  }));

  const app = buildApp({
    database,
    logger: false,
    developmentAuth: true,
  });
  t.after(() => app.close());

  const auctionsRes = await app.inject({
    method: "GET",
    url: "/market/auctions",
    headers: { "x-dev-user-id": "user-1" },
  });
  assert.equal(auctionsRes.statusCode, 200);
  const auctionsBody = auctionsRes.json();
  assert.equal(auctionsBody.credits, 4200);
  assert.deepEqual(auctionsBody.listings, []);
  assert.deepEqual(auctionsBody.myListings, []);
  assert.equal("stash" in auctionsBody, false);
  assert.equal(stashSelectCalls, 0);
  assert.equal(weaponMasterJoinCalls, 0);

  const stashRes = await app.inject({
    method: "GET",
    url: "/market/stash",
    headers: { "x-dev-user-id": "user-1" },
  });
  assert.equal(stashRes.statusCode, 200);
  const stashBody = stashRes.json();
  assert.equal(stashSelectCalls, 1);
  assert.equal(stashBody.stash.length, 1);
  assert.equal(stashBody.stash[0].weaponMasterId, "wpn_dagger");
  assert.equal(stashBody.stash[0].quantity, 3);
});

test("CORS는 프로젝트 범위로 제한된 CORS_ALLOWED_ORIGIN_PATTERNS를 검증한다", async (t) => {
  const originalCorsOrigins = process.env.CORS_ALLOWED_ORIGINS;
  const originalCorsOriginPatterns = process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
  const originalNodeEnv = process.env.NODE_ENV;
  t.after(() => {
    if (originalCorsOrigins === undefined) {
      delete process.env.CORS_ALLOWED_ORIGINS;
    } else {
      process.env.CORS_ALLOWED_ORIGINS = originalCorsOrigins;
    }
    if (originalCorsOriginPatterns === undefined) {
      delete process.env.CORS_ALLOWED_ORIGIN_PATTERNS;
    } else {
      process.env.CORS_ALLOWED_ORIGIN_PATTERNS = originalCorsOriginPatterns;
    }
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  delete process.env.CORS_ALLOWED_ORIGINS;
  process.env.CORS_ALLOWED_ORIGIN_PATTERNS =
    "https://webgame-project-game-*-camelomaniac.vercel.app, *, https://*.vercel.app, http://webgame-project-game-*.vercel.app, https://webgame-project-*.app, https://a*b*c.vercel.app";
  process.env.NODE_ENV = "production";

  const envApp = buildApp({
    database: createTestDb(),
    logger: false,
    developmentAuth: false,
  });
  t.after(() => envApp.close());

  const allowedOrigins = [
    "https://webgame-project-game-abc123-camelomaniac.vercel.app",
    "https://webgame-project-game-git-feat-combat-3d-camelomaniac.vercel.app",
  ];
  for (const origin of allowedOrigins) {
    const preflight = await envApp.inject({
      method: "OPTIONS",
      url: "/health",
      headers: {
        origin,
        "access-control-request-method": "GET",
      },
    });
    assert.equal(preflight.statusCode, 204);
    assert.equal(preflight.headers["access-control-allow-origin"], origin);

    const health = await envApp.inject({
      method: "GET",
      url: "/health",
      headers: { origin },
    });
    assert.equal(health.statusCode, 200);
    assert.equal(health.headers["access-control-allow-origin"], origin);
  }

  const blockedOrigins = [
    "https://webgame-project-game-abc123-other.vercel.app",
    "https://webgame-project-game-a.b-camelomaniac.vercel.app",
    "http://webgame-project-game-abc123-camelomaniac.vercel.app",
    "https://webgame-project-game-abc123-camelomaniac.vercel.app:8443",
    "https://evil.vercel.app",
  ];
  for (const origin of blockedOrigins) {
    const health = await envApp.inject({
      method: "GET",
      url: "/health",
      headers: { origin },
    });
    assert.equal(health.statusCode, 200);
    assert.equal(
      health.headers["access-control-allow-origin"],
      undefined,
      `차단되어야 할 origin이 허용됨: ${origin}`,
    );
  }

  // AppOptions.corsOriginPatterns가 환경변수보다 우선한다.
  const optionPatternApp = buildApp({
    database: createTestDb(),
    logger: false,
    corsOriginPatterns: ["https://option-preview-*-camelomaniac.vercel.app"],
  });
  t.after(() => optionPatternApp.close());

  const optionAllowed = await optionPatternApp.inject({
    method: "GET",
    url: "/health",
    headers: {
      origin: "https://option-preview-xyz-camelomaniac.vercel.app",
    },
  });
  assert.equal(
    optionAllowed.headers["access-control-allow-origin"],
    "https://option-preview-xyz-camelomaniac.vercel.app",
  );

  const optionRejectedEnv = await optionPatternApp.inject({
    method: "GET",
    url: "/health",
    headers: {
      origin: "https://webgame-project-game-abc123-camelomaniac.vercel.app",
    },
  });
  assert.equal(
    optionRejectedEnv.headers["access-control-allow-origin"],
    undefined,
  );

  // AppOptions.corsOrigins만 단독 전달하면 환경변수 패턴이 적용되지 않는다.
  const explicitOriginsOnlyApp = buildApp({
    database: createTestDb(),
    logger: false,
    corsOrigins: ["https://exact-only.example"],
  });
  t.after(() => explicitOriginsOnlyApp.close());

  const leakedPatternRejected = await explicitOriginsOnlyApp.inject({
    method: "GET",
    url: "/health",
    headers: {
      origin: "https://webgame-project-game-abc123-camelomaniac.vercel.app",
    },
  });
  assert.equal(
    leakedPatternRejected.headers["access-control-allow-origin"],
    undefined,
  );
});

test("백그라운드 스케줄러는 runMarketMaintenance 지연 중에도 expireRaidBattles를 독립 주기로 계속 실행하고 onClose에서 두 작업을 모두 대기한다", async () => {
  const database = createTestDb();
  let closeCalledAt: number | null = null;
  let closeEndOptions: { timeout?: number } | undefined;
  let marketFinishedAt: number | null = null;
  let raidFinishedAt: number | null = null;
  const originalEnd = database.$client.end.bind(database.$client);
  Reflect.set(
    database.$client,
    "end",
    async (options?: { timeout?: number }) => {
      closeCalledAt = Date.now();
      closeEndOptions = options;
      await originalEnd(options);
    },
  );

  let raidCalls = 0;
  let raidInFlight = 0;
  let maxRaidInFlight = 0;
  let marketCalls = 0;
  let marketInFlight = 0;
  let maxMarketInFlight = 0;

  let releaseMarket!: () => void;
  let marketStarted!: () => void;
  const marketStartedPromise = new Promise<void>((resolve) => {
    marketStarted = resolve;
  });
  const marketHold = new Promise<void>((resolve) => {
    releaseMarket = resolve;
  });

  let releaseFinalRaid: (() => void) | undefined;
  let holdNextRaid = false;
  let finalRaidStarted!: () => void;
  const finalRaidStartedPromise = new Promise<void>((resolve) => {
    finalRaidStarted = resolve;
  });

  const app = buildApp({
    database,
    logger: false,
    raidExpiryIntervalMs: 25,
    marketMaintenanceIntervalMs: 40,
    expireRaidBattlesFn: async () => {
      raidCalls += 1;
      raidInFlight += 1;
      maxRaidInFlight = Math.max(maxRaidInFlight, raidInFlight);
      try {
        if (holdNextRaid) {
          holdNextRaid = false;
          finalRaidStarted();
          await new Promise<void>((resolve) => {
            releaseFinalRaid = resolve;
          });
        }
      } finally {
        raidInFlight -= 1;
        raidFinishedAt = Date.now();
      }
    },
    runMarketMaintenanceFn: async () => {
      marketCalls += 1;
      marketInFlight += 1;
      maxMarketInFlight = Math.max(maxMarketInFlight, marketInFlight);
      try {
        if (marketCalls === 1) {
          marketStarted();
          await marketHold;
        }
        return { settledCount: 0, replenishedCount: 0 };
      } finally {
        marketInFlight -= 1;
        marketFinishedAt = Date.now();
      }
    },
  });

  await app.listen({ port: 0, host: "127.0.0.1" });

  // 1) runMarketMaintenance가 시작되어 블로킹 상태에 진입한다.
  await marketStartedPromise;
  const raidCallsWhenMarketStarted = raidCalls;

  // 2) runMarketMaintenance가 계속 지연되는 동안에도 expireRaidBattles는 여러 번 실행되어야 한다.
  await new Promise((resolve) => setTimeout(resolve, 140));
  const raidCallsDuringMarketDelay = raidCalls - raidCallsWhenMarketStarted;
  assert.ok(
    raidCallsDuringMarketDelay >= 3,
    `Expected expireRaidBattles to keep firing during market delay, got ${raidCallsDuringMarketDelay} calls`,
  );
  // runMarketMaintenance는 자체 가드로 중첩 실행되지 않아야 한다.
  assert.equal(marketCalls, 1);
  assert.equal(maxMarketInFlight, 1);
  assert.equal(maxRaidInFlight, 1);

  // 3) 두 작업이 모두 진행 중인 상태에서 app.close()를 호출하면 두 작업 완료 후 closeDb가 실행된다.
  holdNextRaid = true;
  await finalRaidStartedPromise;

  const closePromise = app.close();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(
    closeCalledAt,
    null,
    "진행 중인 백그라운드 작업이 끝나기 전에 closeDb가 호출되면 안 된다",
  );

  releaseFinalRaid?.();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(
    closeCalledAt,
    null,
    "marketMaintenanceCheck가 끝나기 전에 closeDb가 호출되면 안 된다",
  );

  releaseMarket();
  await closePromise;

  assert.notEqual(closeCalledAt, null);
  assert.deepEqual(closeEndOptions, { timeout: 5 });
  assert.notEqual(marketFinishedAt, null);
  assert.notEqual(raidFinishedAt, null);
  assert.ok(
    closeCalledAt! >= marketFinishedAt! && closeCalledAt! >= raidFinishedAt!,
    "onClose는 raidExpiryCheck와 marketMaintenanceCheck 완료 후 closeDb(database)를 호출해야 한다",
  );
});

test("onClose는 예약된 비동기 NPC 보충 타이머를 취소하고 진행 중인 보충 작업 완료 후 closeDb를 호출한다", async () => {
  // 1) 디바운스 대기 중인 타이머는 onClose 시 실행되지 않고 정리된다.
  const dbWithPendingTimer = createTestDb();
  let pendingTimerFired = false;
  Reflect.set(dbWithPendingTimer.query.marketListings, "findMany", async () => {
    pendingTimerFired = true;
    return [];
  });
  const appPending = buildApp({ database: dbWithPendingTimer, logger: false });
  scheduleNpcBaseSupplyReplenish(dbWithPendingTimer, 50);
  await appPending.close();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(
    pendingTimerFired,
    false,
    "onClose 이후 예약된 디바운스 타이머가 실행되면 안 된다",
  );

  // 2) 이미 실행 중인 비동기 보충 작업이 완료된 뒤에 closeDb가 호출된다.
  const dbWithInFlight = createTestDb();
  let closeCalledAt: number | null = null;
  let replenishFinishedAt: number | null = null;
  const originalEnd = dbWithInFlight.$client.end.bind(dbWithInFlight.$client);
  Reflect.set(
    dbWithInFlight.$client,
    "end",
    async (options?: { timeout?: number }) => {
      closeCalledAt = Date.now();
      await originalEnd(options);
    },
  );

  let releaseReplenish!: () => void;
  let replenishStarted!: () => void;
  const replenishStartedPromise = new Promise<void>((resolve) => {
    replenishStarted = resolve;
  });
  const replenishHold = new Promise<void>((resolve) => {
    releaseReplenish = resolve;
  });

  Reflect.set(dbWithInFlight.query.marketListings, "findMany", async () => {
    replenishStarted();
    await replenishHold;
    replenishFinishedAt = Date.now();
    return [];
  });
  Reflect.set(dbWithInFlight, "transaction", async () => 0);

  const appInFlight = buildApp({ database: dbWithInFlight, logger: false });
  scheduleNpcBaseSupplyReplenish(dbWithInFlight, 5);
  const keepAlive = setTimeout(() => {}, 5_000);
  try {
    await replenishStartedPromise;
  } finally {
    clearTimeout(keepAlive);
  }

  const closePromise = appInFlight.close();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(
    closeCalledAt,
    null,
    "진행 중인 비동기 NPC 보충 작업이 끝나기 전에 closeDb가 호출되면 안 된다",
  );

  releaseReplenish();
  await closePromise;

  assert.notEqual(closeCalledAt, null);
  assert.notEqual(replenishFinishedAt, null);
  assert.ok(
    closeCalledAt! >= replenishFinishedAt!,
    "onClose는 비동기 NPC 보충 작업 완료 후 closeDb를 호출해야 한다",
  );
});
