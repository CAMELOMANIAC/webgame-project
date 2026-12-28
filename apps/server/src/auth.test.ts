import assert from "node:assert/strict";
import { test } from "node:test";
import type { FastifyRequest } from "fastify";
import { buildApp } from "./app";
import { requireActorUserId } from "./auth";
import { createDatabase } from "./db";
import { InventoryError } from "./services/inventory";

function createTestDb() {
  return createDatabase("postgresql://test:test@127.0.0.1:1/webgame_test");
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
  Reflect.set(database.query.characters, "findFirst", async () => ({
    userId: "other-user",
  }));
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
  Reflect.set(database.query.users, "findFirst", async () => ({
    id: "gene-user",
  }));
  Reflect.set(database.query.characters, "findFirst", async () => ({
    userId: "gene-user",
  }));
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
