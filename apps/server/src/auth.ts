import { asc, eq } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { characters, type Database, users } from "./db";
import { sendApiError } from "./routes/errorResponse";
import { InventoryError } from "./services/inventory";

const AUTH_REQUIRED_MESSAGE = "Select a development account";

export interface ActorUserContext {
  id: string;
  storyTier?: number;
  credits?: number;
  selectedCharacterId?: string | null;
}

export interface ActorCharacterContext {
  characterId: string;
  ownerUserId: string;
}

export interface ActorContext {
  user: ActorUserContext;
  character: ActorCharacterContext | null;
}

declare module "fastify" {
  interface FastifyRequest {
    actorUserId: string | null;
    actorContext: ActorContext | null;
  }
}

function buildActorUserContext(row: {
  id: string;
  storyTier?: number;
  credits?: number;
  selectedCharacterId?: string | null;
}): ActorUserContext {
  return {
    id: row.id,
    ...(typeof row.storyTier === "number" ? { storyTier: row.storyTier } : {}),
    ...(typeof row.credits === "number" ? { credits: row.credits } : {}),
    ...(row.selectedCharacterId !== undefined
      ? { selectedCharacterId: row.selectedCharacterId }
      : {}),
  };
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
  fastify.decorateRequest("actorContext", null);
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
    const params = request.params as { userId?: string; characterId?: string };
    const body = request.body as
      | { characterId?: string; userId?: string }
      | undefined;
    const characterId =
      params.characterId ??
      (path === "/battle/monster" ? body?.characterId : undefined);

    let actorUserId: string;
    if (characterId) {
      const [row] = await database
        .select({
          userId: users.id,
          storyTier: users.storyTier,
          credits: users.credits,
          selectedCharacterId: users.selectedCharacterId,
          characterId: characters.id,
          characterOwnerUserId: characters.userId,
        })
        .from(users)
        .leftJoin(characters, eq(characters.id, characterId))
        .where(eq(users.id, userId))
        .limit(1);
      if (!row)
        return sendApiError(
          reply,
          401,
          "AUTH_ACCOUNT_NOT_FOUND",
          "Development account not found",
        );
      actorUserId = row.userId;
      const actorUser = buildActorUserContext({
        id: row.userId,
        storyTier: row.storyTier,
        credits: row.credits,
        selectedCharacterId: row.selectedCharacterId,
      });
      request.actorUserId = actorUserId;
      request.actorContext = { user: actorUser, character: null };
      if (params.userId && params.userId !== actorUserId)
        return sendApiError(
          reply,
          403,
          "FORBIDDEN_RESOURCE",
          "User does not own this resource",
        );
      if (!row.characterId || !row.characterOwnerUserId)
        return sendApiError(
          reply,
          404,
          "CHARACTER_NOT_FOUND",
          "Character not found",
        );
      if (row.characterOwnerUserId !== actorUserId)
        return sendApiError(
          reply,
          403,
          "FORBIDDEN_RESOURCE",
          "User does not own this character",
        );
      request.actorContext = {
        user: actorUser,
        character: {
          characterId: row.characterId,
          ownerUserId: row.characterOwnerUserId,
        },
      };
    } else {
      const user = await database.query.users.findFirst({
        where: eq(users.id, userId),
        columns: {
          id: true,
          storyTier: true,
          credits: true,
          selectedCharacterId: true,
        },
      });
      if (!user)
        return sendApiError(
          reply,
          401,
          "AUTH_ACCOUNT_NOT_FOUND",
          "Development account not found",
        );
      actorUserId = user.id;
      request.actorUserId = actorUserId;
      request.actorContext = {
        user: buildActorUserContext(user),
        character: null,
      };
      if (params.userId && params.userId !== actorUserId)
        return sendApiError(
          reply,
          403,
          "FORBIDDEN_RESOURCE",
          "User does not own this resource",
        );
    }
    if (path === "/ghost/snapshot" && body?.userId !== actorUserId)
      return sendApiError(
        reply,
        403,
        "FORBIDDEN_RESOURCE",
        "Snapshot owner mismatch",
      );
  });
}
