import assert from "node:assert/strict";
import { test } from "node:test";
import type { FastifyRequest } from "fastify";
import { buildApp } from "./app";
import { type ActorContext, requireActorUserId } from "./auth";
import { createDatabase } from "./db";
import { selectedCharacterId } from "./services/characters";
import { InventoryError } from "./services/inventory";
import { journalView } from "./services/quests";

function createTestDb() {
  return createDatabase("postgresql://test:test@127.0.0.1:1/webgame_test");
}

function mockAuthJoinSelect(
  database: ReturnType<typeof createTestDb>,
  handler: () => Promise<
    Array<{
      userId: string;
      storyTier?: number;
      credits?: number;
      selectedCharacterId?: string | null;
      characterId: string | null;
      characterOwnerUserId: string | null;
    }>
  >,
) {
  Reflect.set(database, "select", () => ({
    from: () => ({
      leftJoin: () => ({
        where: () => ({
          limit: handler,
        }),
      }),
    }),
  }));
}

test("계정을 선택하지 않으면 개인 데이터에 접근하지 못한다", async (t) => {
  const app = buildApp({ database: createTestDb(), logger: false });
  t.after(() => app.close());
  const response = await app.inject({
    method: "GET",
    url: "/user/user/character",
  });
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().code, "AUTH_REQUIRED");
  assert.equal(typeof response.json().error, "string");
});

test("선택한 계정이 다른 사용자의 캐릭터·창고에 접근하지 못한다", async (t) => {
  const database = createTestDb();
  Reflect.set(database.query.users, "findFirst", async () => ({
    id: "selected-user",
  }));
  mockAuthJoinSelect(database, async () => [
    {
      userId: "selected-user",
      storyTier: 0,
      credits: 0,
      selectedCharacterId: null,
      characterId: "other",
      characterOwnerUserId: "other-user",
    },
  ]);
  const app = buildApp({ database, logger: false });
  t.after(() => app.close());
  const headers = { "x-dev-user-id": "selected-user" };
  assert.equal(
    (
      await app.inject({
        method: "GET",
        url: "/user/other-user/stash",
        headers,
      })
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/character/other/raid/start",
        headers,
      })
    ).statusCode,
    403,
  );
});

test("개발용 계정 선택이 비활성화되면 헤더로 우회하지 못한다", async (t) => {
  const app = buildApp({
    database: createTestDb(),
    logger: false,
    developmentAuth: false,
  });
  t.after(() => app.close());
  assert.equal(
    (await app.inject({ method: "GET", url: "/dev/users" })).statusCode,
    404,
  );
  assert.equal(
    (await app.inject({ method: "GET", url: "/dev/character-variants" }))
      .statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/dev/user/u/characters",
        headers: { "x-dev-user-id": "u" },
        payload: { variantId: "legacy-origin" },
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/battle/simulate",
        payload: { players: [] },
      })
    ).statusCode,
    404,
  );
  assert.equal(
    (
      await app.inject({
        method: "GET",
        url: "/user/u/character",
        headers: { "x-dev-user-id": "u" },
      })
    ).statusCode,
    503,
  );
});

test("requireActorUserId는 인증 주체를 반환하고 누락 시 401 AUTH_REQUIRED를 던진다", () => {
  const authedRequest = { actorUserId: "user-1" } as FastifyRequest;
  assert.equal(requireActorUserId(authedRequest), "user-1");

  const unauthedRequest = { actorUserId: null } as FastifyRequest;
  assert.throws(
    () => requireActorUserId(unauthedRequest),
    (error: unknown) =>
      error instanceof InventoryError &&
      error.statusCode === 401 &&
      error.code === "AUTH_REQUIRED" &&
      error.message === "Select a development account",
  );
});

test("유전자 라우트는 공용 인증 및 입력 검증 에러 계약을 유지한다", async (t) => {
  const database = createTestDb();
  mockAuthJoinSelect(database, async () => [
    {
      userId: "gene-user",
      storyTier: 0,
      credits: 0,
      selectedCharacterId: "char-1",
      characterId: "char-1",
      characterOwnerUserId: "gene-user",
    },
  ]);
  const app = buildApp({ database, logger: false });
  t.after(() => app.close());

  const unauthedReroll = await app.inject({
    method: "POST",
    url: "/character/char-1/genes/reroll",
    payload: { slotIndex: 0 },
  });
  assert.equal(unauthedReroll.statusCode, 401);
  assert.deepEqual(unauthedReroll.json(), {
    code: "AUTH_REQUIRED",
    error: "Select a development account",
  });

  const headers = { "x-dev-user-id": "gene-user" };
  const invalidReroll = await app.inject({
    method: "POST",
    url: "/character/char-1/genes/reroll",
    headers,
    payload: { slotIndex: 99 },
  });
  assert.equal(invalidReroll.statusCode, 400);
  assert.equal(invalidReroll.json().code, "INVALID_REQUEST");
  assert.equal(invalidReroll.json().error, "Invalid gene reroll input");

  const invalidCommit = await app.inject({
    method: "POST",
    url: "/character/char-1/genes/commit",
    headers,
    payload: { chosenGeneId: "" },
  });
  assert.equal(invalidCommit.statusCode, 400);
  assert.equal(invalidCommit.json().code, "INVALID_REQUEST");
  assert.equal(invalidCommit.json().error, "Invalid gene commit input");
});

test("characterId가 포함된 요청에서 preHandler는 단일 조인 쿼리 1회만 실행하고 401/403/404와 actorContext를 정확히 처리한다", async (t) => {
  const database = createTestDb();
  let selectCalls = 0;
  let userFindFirstCalls = 0;
  let characterFindFirstCalls = 0;

  let joinRows: Array<{
    userId: string;
    storyTier: number;
    credits: number;
    selectedCharacterId: string | null;
    characterId: string | null;
    characterOwnerUserId: string | null;
  }> = [];

  mockAuthJoinSelect(database, async () => {
    selectCalls += 1;
    return joinRows;
  });
  Reflect.set(database.query.users, "findFirst", async () => {
    userFindFirstCalls += 1;
    throw new Error("users.findFirst must not be called for characterId route");
  });
  Reflect.set(database.query.characters, "findFirst", async () => {
    characterFindFirstCalls += 1;
    throw new Error(
      "characters.findFirst must not be called by preHandler for characterId route",
    );
  });

  const app = buildApp({ database, logger: false });
  let capturedContext: ActorContext | null = null;
  let capturedActorUserId: string | null = null;
  app.get("/character/:characterId/_auth-probe", async (request) => {
    capturedActorUserId = request.actorUserId;
    capturedContext = request.actorContext;
    return { ok: true };
  });
  t.after(() => app.close());

  const headers = { "x-dev-user-id": "user-1" };

  // 1) 유저 미존재 -> 401 AUTH_ACCOUNT_NOT_FOUND
  joinRows = [];
  const missingUser = await app.inject({
    method: "GET",
    url: "/character/char-1/_auth-probe",
    headers,
  });
  assert.equal(missingUser.statusCode, 401);
  assert.equal(missingUser.json().code, "AUTH_ACCOUNT_NOT_FOUND");
  assert.equal(selectCalls, 1);

  // 2) 캐릭터 미존재 -> 404 CHARACTER_NOT_FOUND
  joinRows = [
    {
      userId: "user-1",
      storyTier: 2,
      credits: 750,
      selectedCharacterId: "char-0",
      characterId: null,
      characterOwnerUserId: null,
    },
  ];
  const missingCharacter = await app.inject({
    method: "GET",
    url: "/character/missing/_auth-probe",
    headers,
  });
  assert.equal(missingCharacter.statusCode, 404);
  assert.equal(missingCharacter.json().code, "CHARACTER_NOT_FOUND");
  assert.equal(selectCalls, 2);

  // 3) 타인 캐릭터 -> 403 FORBIDDEN_RESOURCE
  joinRows = [
    {
      userId: "user-1",
      storyTier: 2,
      credits: 750,
      selectedCharacterId: "char-0",
      characterId: "char-2",
      characterOwnerUserId: "user-2",
    },
  ];
  const foreignCharacter = await app.inject({
    method: "GET",
    url: "/character/char-2/_auth-probe",
    headers,
  });
  assert.equal(foreignCharacter.statusCode, 403);
  assert.equal(foreignCharacter.json().code, "FORBIDDEN_RESOURCE");
  assert.equal(selectCalls, 3);

  // 4) userId 파라미터 불일치는 캐릭터 미존재보다 먼저 403 FORBIDDEN_RESOURCE 반환
  joinRows = [
    {
      userId: "user-1",
      storyTier: 2,
      credits: 750,
      selectedCharacterId: null,
      characterId: null,
      characterOwnerUserId: null,
    },
  ];
  const foreignUserParam = await app.inject({
    method: "POST",
    url: "/user/user-2/characters/missing/select",
    headers,
  });
  assert.equal(foreignUserParam.statusCode, 403);
  assert.equal(foreignUserParam.json().code, "FORBIDDEN_RESOURCE");
  assert.equal(selectCalls, 4);

  // 5) 정상 소유 캐릭터 -> 200 및 request.actorContext 전달
  joinRows = [
    {
      userId: "user-1",
      storyTier: 2,
      credits: 750,
      selectedCharacterId: "char-1",
      characterId: "char-1",
      characterOwnerUserId: "user-1",
    },
  ];
  const ok = await app.inject({
    method: "GET",
    url: "/character/char-1/_auth-probe",
    headers,
  });
  assert.equal(ok.statusCode, 200);
  assert.equal(selectCalls, 5);
  assert.equal(capturedActorUserId, "user-1");
  assert.deepEqual(capturedContext, {
    user: {
      id: "user-1",
      storyTier: 2,
      credits: 750,
      selectedCharacterId: "char-1",
    },
    character: {
      characterId: "char-1",
      ownerUserId: "user-1",
    },
  });

  // 6) POST /battle/monster body.characterId 경로도 단일 조인 쿼리 1회만 사용
  joinRows = [
    {
      userId: "user-1",
      storyTier: 2,
      credits: 750,
      selectedCharacterId: "char-1",
      characterId: "char-other",
      characterOwnerUserId: "user-2",
    },
  ];
  const monsterBattleForbidden = await app.inject({
    method: "POST",
    url: "/battle/monster",
    headers,
    payload: { characterId: "char-other", monsterId: "m1" },
  });
  assert.equal(monsterBattleForbidden.statusCode, 403);
  assert.equal(selectCalls, 6);
  assert.equal(userFindFirstCalls, 0);
  assert.equal(characterFindFirstCalls, 0);
});

test("GET /user/:userId/credits·journal·character는 actorContext를 재사용해 중복 users 조회를 제거하고 직접 호출은 DB 폴백을 유지한다", async (t) => {
  const database = createTestDb();
  let userFindFirstCalls = 0;
  let characterFindFirstCalls = 0;

  let mockedUser: {
    id: string;
    storyTier: number;
    credits: number;
    selectedCharacterId: string | null;
  } = {
    id: "user-1",
    storyTier: 2,
    credits: 1234,
    selectedCharacterId: "char-1",
  };

  Reflect.set(database.query.users, "findFirst", async () => {
    userFindFirstCalls += 1;
    return mockedUser;
  });
  Reflect.set(database, "select", () => ({
    from: () => ({
      where: async () => [],
    }),
  }));
  Reflect.set(database.query.storyFlags, "findMany", async () => []);
  Reflect.set(database.query.storyDisclosures, "findMany", async () => []);
  Reflect.set(database.query.characters, "findFirst", async () => {
    characterFindFirstCalls += 1;
    return {
      id: "char-1",
      userId: "user-1",
      hp: 100,
      maxHp: 100,
      fatigue: 100,
      maxFatigue: 100,
      isRaiding: false,
      returnedAt: null,
      displayName: "생존자",
      weapons: [],
      inventory: [],
      activeRaid: null,
      variant: { definition: { name: "생존자" } },
      user: { nickname: "테스터" },
    };
  });

  const app = buildApp({ database, logger: false });
  t.after(() => app.close());
  const headers = { "x-dev-user-id": "user-1" };

  // 1) GET /user/:userId/credits -> preHandler 1회만 users 조회
  userFindFirstCalls = 0;
  const creditsRes = await app.inject({
    method: "GET",
    url: "/user/user-1/credits",
    headers,
  });
  assert.equal(creditsRes.statusCode, 200);
  assert.deepEqual(creditsRes.json(), { credits: 1234 });
  assert.equal(userFindFirstCalls, 1);

  // 2) GET /user/:userId/journal -> preHandler 1회만 users 조회
  userFindFirstCalls = 0;
  const journalRes = await app.inject({
    method: "GET",
    url: "/user/user-1/journal",
    headers,
  });
  assert.equal(journalRes.statusCode, 200);
  assert.equal(journalRes.json().storyTier, 2);
  assert.equal(userFindFirstCalls, 1);

  // 3) GET /user/:userId/character (selectedCharacterId 존재) -> users 1회, characters 1회
  userFindFirstCalls = 0;
  characterFindFirstCalls = 0;
  const characterRes = await app.inject({
    method: "GET",
    url: "/user/user-1/character",
    headers,
  });
  assert.equal(characterRes.statusCode, 200);
  assert.equal(characterRes.json().id, "char-1");
  assert.equal(userFindFirstCalls, 1);
  assert.equal(characterFindFirstCalls, 1);

  // 4) GET /user/:userId/character (selectedCharacterId가 null) -> users 1회만 조회, characters는 폴백 + 상세 2회
  mockedUser = {
    id: "user-1",
    storyTier: 2,
    credits: 1234,
    selectedCharacterId: null,
  };
  userFindFirstCalls = 0;
  characterFindFirstCalls = 0;
  const fallbackCharRes = await app.inject({
    method: "GET",
    url: "/user/user-1/character",
    headers,
  });
  assert.equal(fallbackCharRes.statusCode, 200);
  assert.equal(fallbackCharRes.json().id, "char-1");
  assert.equal(userFindFirstCalls, 1);
  assert.equal(characterFindFirstCalls, 2);

  // 5) 컨텍스트 없는 직접 서비스 호출은 기존 DB 조회로 폴백
  mockedUser = {
    id: "user-1",
    storyTier: 3,
    credits: 500,
    selectedCharacterId: "char-direct",
  };
  userFindFirstCalls = 0;
  const directJournal = await journalView(database, "user-1");
  assert.equal(directJournal.storyTier, 3);
  assert.equal(userFindFirstCalls, 1);

  userFindFirstCalls = 0;
  const directSelected = await selectedCharacterId(database, "user-1");
  assert.equal(directSelected, "char-direct");
  assert.equal(userFindFirstCalls, 1);
});
