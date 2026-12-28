import type { UserCreditsResponse } from "@webgame/types";
import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Database, stashItems, users } from "../db";
import { sendApiError } from "./errorResponse";

export function registerGameRoutes(
  fastify: FastifyInstance,
  database: Database,
) {
  // 마스터 데이터 조회 API
  fastify.get("/weapons", async () => {
    return await database.query.weaponMasters.findMany();
  });

  // DB 연결 테스트용 유저 목록 API
  fastify.get("/users", async (_request, reply) => {
    try {
      const users = await database.query.users.findMany({
        columns: { id: true, nickname: true },
      });
      return users;
    } catch (error) {
      fastify.log.error(error);
      return sendApiError(
        reply,
        500,
        "DB_CONNECTION_FAILED",
        "DB Connection Failed",
      );
    }
  });

  // 몬스터 매칭 API (특정 레벨 범위 혹은 랜덤하게 몬스터 반환)
  fastify.get("/monster/match", async (request, reply) => {
    try {
      const querySchema = z.object({
        level: z.union([z.string(), z.number()]).transform(Number).optional(),
      });

      const query = querySchema.parse(request.query);
      const level = query.level || 1;

      // 레벨이 가장 가까운 몬스터들 조회
      const monsters = await database.query.monsterMasters.findMany({
        with: {
          weapons: {
            with: {
              weaponMaster: true,
            },
          },
        },
      });

      if (monsters.length === 0) {
        return sendApiError(
          reply,
          404,
          "MONSTER_NOT_FOUND",
          "No monsters found in database",
        );
      }

      // 간단한 로직: 레벨 차이가 가장 적은 몬스터들 중 하나 랜덤 선택
      const sorted = monsters.sort(
        (a, b) => Math.abs(a.level - level) - Math.abs(b.level - level),
      );
      const firstMonster = sorted[0];

      if (!firstMonster) {
        return sendApiError(
          reply,
          404,
          "MONSTER_NOT_FOUND",
          "No monsters found after sorting",
        );
      }

      const minDiff = Math.abs(firstMonster.level - level);
      const closestMonsters = sorted.filter(
        (m) => Math.abs(m.level - level) === minDiff,
      );
      const match =
        closestMonsters[Math.floor(Math.random() * closestMonsters.length)];

      if (!match) {
        return sendApiError(
          reply,
          404,
          "MONSTER_NOT_FOUND",
          "Failed to pick a monster",
        );
      }

      return match;
    } catch (error) {
      fastify.log.error(error);
      return sendApiError(
        reply,
        500,
        "INTERNAL_ERROR",
        "Internal Server Error",
      );
    }
  });

  // 유저 창고 조회 API
  fastify.get("/user/:userId/stash", async (request, reply) => {
    try {
      const { userId } = request.params as { userId: string };
      const stash = await database.query.stashItems.findMany({
        where: eq(stashItems.userId, userId),
        with: { weaponMaster: true },
      });
      return stash;
    } catch (error) {
      fastify.log.error(error);
      return sendApiError(
        reply,
        500,
        "STASH_FETCH_FAILED",
        "Failed to fetch stash data",
      );
    }
  });

  // 유저 크레딧 경량 조회 API
  fastify.get("/user/:userId/credits", async (request, reply) => {
    try {
      const { userId } = request.params as { userId: string };
      const actorUser = request.actorContext?.user;
      if (actorUser?.id === userId && typeof actorUser.credits === "number") {
        return { credits: actorUser.credits } satisfies UserCreditsResponse;
      }
      const user = await database.query.users.findFirst({
        where: eq(users.id, userId),
        columns: { credits: true },
      });
      if (!user) {
        return sendApiError(reply, 404, "NOT_FOUND", "User not found");
      }
      return { credits: user.credits } satisfies UserCreditsResponse;
    } catch (error) {
      fastify.log.error(error);
      return sendApiError(
        reply,
        500,
        "INTERNAL_ERROR",
        "Failed to fetch user credits",
      );
    }
  });
}
