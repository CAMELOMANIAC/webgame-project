import { asc, eq } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { characters, type Database, users } from "./db";
import { sendApiError } from "./routes/errorResponse";
import { InventoryError } from "./services/inventory";

const AUTH_REQUIRED_MESSAGE = "Select a development account";

declare module "fastify" {
  interface FastifyRequest {
    actorUserId: string | null;
  }
}

export function requireActorUserId(request: FastifyRequest): string {
  if (!request.actorUserId) {
    throw new InventoryError(AUTH_REQUIRED_MESSAGE, 401, "AUTH_REQUIRED");
  }
  return request.actorUserId;
}

// 개발용 계정 선택이다. 운영 환경에서는 이 헤더를 인증 수단으로 허용하지 않는다.
export function registerDevelopmentIdentity(
  fastify: FastifyInstance,
  database: Database,
  enabled: boolean,
) {
  fastify.decorateRequest("actorUserId", null);
  fastify.get("/dev/users", async (_request, reply) => {
    if (!enabled)
      return sendApiError(reply, 404, "DEV_ENDPOINT_DISABLED", "Not found");
    return database.query.users.findMany({
      columns: { id: true, nickname: true },
      orderBy: [asc(users.createdAt)],
    });
  });
  fastify.addHook("preHandler", async (request, reply) => {
    const path = request.routeOptions.url ?? "";
    if (path.startsWith("/dev/") && !enabled)
      return sendApiError(
        reply,
        404,
        "DEV_ENDPOINT_DISABLED",
        "Development endpoint is disabled",
      );
    if (
      request.method === "OPTIONS" ||
      path === "/health" ||
      path === "/dev/users" ||
      path === "/weapons" ||
      path === "/internal/market/settle"
    )
      return;
    if (
      [
        "/battle/simulate",
        "/monster/match",
        "/users",
        "/ghost/snapshot",
      ].includes(path) &&
      !enabled
    ) {
      return sendApiError(
        reply,
        404,
        "DEV_ENDPOINT_DISABLED",
        "Development endpoint is disabled",
      );
    }
    if (["/battle/simulate", "/monster/match", "/users"].includes(path)) return;
    if (!enabled)
      return sendApiError(
        reply,
        503,
        "AUTH_NOT_CONFIGURED",
        "Production authentication is not configured",
      );
    const userId = request.headers["x-dev-user-id"];
    if (typeof userId !== "string" || !userId || userId.length > 100) {
      return sendApiError(reply, 401, "AUTH_REQUIRED", AUTH_REQUIRED_MESSAGE);
    }
    const user = await database.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { id: true },
    });
    if (!user)
      return sendApiError(
        reply,
        401,
        "AUTH_ACCOUNT_NOT_FOUND",
        "Development account not found",
      );
    request.actorUserId = user.id;
    const params = request.params as { userId?: string; characterId?: string };
    if (params.userId && params.userId !== user.id)
      return sendApiError(
        reply,
        403,
        "FORBIDDEN_RESOURCE",
        "User does not own this resource",
      );
    const body = request.body as
      | { characterId?: string; userId?: string }
      | undefined;
    const characterId =
      params.characterId ??
      (path === "/battle/monster" ? body?.characterId : undefined);
    if (characterId) {
      const character = await database.query.characters.findFirst({
        where: eq(characters.id, characterId),
        columns: { userId: true },
      });
      if (!character)
        return sendApiError(
          reply,
          404,
          "CHARACTER_NOT_FOUND",
          "Character not found",
        );
      if (character.userId !== user.id)
        return sendApiError(
          reply,
          403,
          "FORBIDDEN_RESOURCE",
          "User does not own this character",
        );
    }
    if (path === "/ghost/snapshot" && body?.userId !== user.id)
      return sendApiError(
        reply,
        403,
        "FORBIDDEN_RESOURCE",
        "Snapshot owner mismatch",
      );
  });
}
