import {
  type BuildingActionInput,
  type RaidActionInput,
  type RaidLootActionInput,
  type RaidNavigationInput,
  seopoMapVersion,
} from "@webgame/types";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireActorUserId } from "../auth";
import type { Database } from "../db";
import { gameRules } from "../logic/rules";
import { InventoryError, SlotsSchema } from "../services/inventory";
import {
  BuildingActionSchema,
  decideRaidBattle,
  executeRaidBuildingAction,
  executeRaidLootAction,
  getPendingRaidBattle,
  extractionNodeIds,
  extractRaid,
  fightRaidMonster,
  getLastRaidSummary,
  getRaidNavigationResult,
  getRaidNoiseSignals,
  getRaidPathRisks,
  NavigateSchema,
  navigateRaid,
  RaidActionSchema,
  RaidLootActionSchema,
  resetRaidWithoutSession,
  startRaid,
  type UseRaidConsumableInput,
  UseRaidConsumableSchema,
  useRaidConsumable,
} from "../services/raid";
import { sendApiError } from "./errorResponse";
import { sendInventoryError } from "./inventory";

const startRaidSchema = SlotsSchema.partial()
  .extend({ entryNodeId: z.number().int().nonnegative().optional() })
  .refine(
    (data) => (data.equipment === undefined) === (data.inventory === undefined),
    {
      message: "Equipment and inventory must be sent together",
    },
  );

export function registerRaidRoutes(
  fastify: FastifyInstance,
  database: Database,
) {
  fastify.get<{ Params: { characterId: string } }>(
    "/character/:characterId/raid/last-summary",
    async (request, reply) => {
      try {
        reply.header("Cache-Control", "no-store");
        const summary = await getLastRaidSummary(
          database,
          requireActorUserId(request),
          request.params.characterId,
        );
        return { summary };
      } catch (error) {
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.get<{ Params: { characterId: string } }>(
    "/character/:characterId/raid/battle",
    async (request, reply) => {
      try {
        reply.header("Cache-Control", "no-store");
        return await getPendingRaidBattle(
          database,
          requireActorUserId(request),
          request.params.characterId,
        );
      } catch (error) {
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post<{ Params: { characterId: string } }>(
    "/character/:characterId/raid/battle/decision",
    async (request, reply) => {
      try {
        const { raidId, battleId, action } = z
          .object({
            raidId: z.string().uuid(),
            battleId: z.string().uuid(),
            action: z.enum(["OPEN", "RETREAT", "CONTINUE"]),
          })
          .parse(request.body);
        reply.header("Cache-Control", "no-store");
        return await decideRaidBattle(
          database,
          requireActorUserId(request),
          request.params.characterId,
          raidId,
          battleId,
          action,
        );
      } catch (error) {
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.get("/raid/rules", async () => ({
    extractionNodeIds,
    entryNodeIds: gameRules.entryNodeIds,
    startNodeId: gameRules.startNodeId,
    mapVersion: seopoMapVersion,
  }));
  fastify.post("/character/:characterId/raid/start", async (request, reply) => {
    try {
      const { characterId } = request.params as { characterId: string };
      const { entryNodeId, equipment, inventory } = startRaidSchema.parse(
        request.body ?? {},
      );
      const loadout =
        equipment && inventory ? { equipment, inventory } : undefined;
      return await startRaid(
        database,
        requireActorUserId(request),
        characterId,
        loadout,
        entryNodeId,
      );
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });
  fastify.get<{ Params: { characterId: string } }>(
    "/character/:characterId/raid/noise",
    async (request, reply) => {
      try {
        const { characterId } = request.params;
        return await getRaidNoiseSignals(
          database,
          requireActorUserId(request),
          characterId,
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post<{ Params: { characterId: string }; Body: { path?: number[] } }>(
    "/character/:characterId/raid/path-risk",
    async (request, reply) => {
      try {
        const { characterId } = request.params;
        const parsed = z
          .object({
            path: z.array(z.number().int().nonnegative()).max(200),
          })
          .safeParse(request.body ?? {});
        if (!parsed.success) {
          throw new InventoryError(
            "Invalid path payload",
            400,
            "RAID_INVALID_PATH",
          );
        }
        return await getRaidPathRisks(
          database,
          requireActorUserId(request),
          characterId,
          parsed.data.path,
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post<{ Params: { characterId: string } }>(
    "/character/:characterId/raid/recover",
    async (request, reply) => {
      try {
        await resetRaidWithoutSession(
          database,
          requireActorUserId(request),
          request.params.characterId,
        );
        return reply.status(204).send();
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.get<{ Params: { characterId: string } }>(
    "/character/:characterId/raid/navigate/result",
    async (request, reply) => {
      try {
        const input = RaidActionSchema.extend({
          expectedVersion: z.coerce.number().int().nonnegative(),
        }).parse(request.query) as RaidActionInput;
        reply.header("Cache-Control", "no-store");
        return reply.send(
          await getRaidNavigationResult(
            database,
            requireActorUserId(request),
            request.params.characterId,
            input,
          ),
        );
      } catch (error) {
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post(
    "/character/:characterId/raid/navigate",
    async (request, reply) => {
      try {
        const { characterId } = request.params as { characterId: string };
        return await navigateRaid(
          database,
          requireActorUserId(request),
          characterId,
          NavigateSchema.parse(request.body) as RaidNavigationInput,
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post(
    "/character/:characterId/raid/building/action",
    async (request, reply) => {
      try {
        const { characterId } = request.params as { characterId: string };
        return await executeRaidBuildingAction(
          database,
          requireActorUserId(request),
          characterId,
          BuildingActionSchema.parse(request.body) as BuildingActionInput,
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post(
    "/character/:characterId/raid/loot/action",
    async (request, reply) => {
      try {
        const { characterId } = request.params as { characterId: string };
        return await executeRaidLootAction(
          database,
          requireActorUserId(request),
          characterId,
          RaidLootActionSchema.parse(request.body) as RaidLootActionInput,
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post(
    "/character/:characterId/raid/extract",
    async (request, reply) => {
      try {
        const { characterId } = request.params as { characterId: string };
        return await extractRaid(
          database,
          requireActorUserId(request),
          characterId,
          RaidActionSchema.parse(request.body) as RaidActionInput,
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post(
    "/character/:characterId/raid/use-item",
    async (request, reply) => {
      try {
        const { characterId } = request.params as { characterId: string };
        const body = UseRaidConsumableSchema.parse(request.body);
        return await useRaidConsumable(
          database,
          requireActorUserId(request),
          characterId,
          body as UseRaidConsumableInput,
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post("/battle/monster", async (request, reply) => {
    try {
      const input = RaidActionSchema.extend({
        characterId: z.string(),
        level: z.number().int().positive().optional(),
      }).parse(request.body) as RaidActionInput & {
        characterId: string;
        level?: number;
      };
      return await fightRaidMonster(
        database,
        requireActorUserId(request),
        input.characterId,
        input,
        input.level,
      );
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });
  fastify.patch(
    "/character/:characterId/raid/status",
    async (_request, reply) => {
      return sendApiError(
        reply,
        405,
        "METHOD_NOT_ALLOWED",
        "Use raid start or extraction; direct state changes are disabled",
      );
    },
  );
  fastify.post("/character/:characterId/raid/die", async (_request, reply) => {
    return sendApiError(
      reply,
      405,
      "METHOD_NOT_ALLOWED",
      "Death is resolved by server combat results",
    );
  });
}
