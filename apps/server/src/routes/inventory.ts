import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import type { Database } from "../db";
import {
  equipItem,
  EquipItemSchema,
  InventoryError,
  moveStashItem,
  MoveItemSchema,
  SlotsSchema,
  syncSlots,
  unequipAllEquipment,
  unequipOtherCharactersEquipment,
  useBaseConsumable,
  UseBaseConsumableSchema,
} from "../services/inventory";
import { sendApiError } from "./errorResponse";

export function sendInventoryError(reply: FastifyReply, error: unknown) {
  if (error instanceof z.ZodError)
    return sendApiError(
      reply,
      400,
      "INVALID_REQUEST",
      "Invalid inventory request",
      error.issues,
    );
  if (error instanceof InventoryError)
    return sendApiError(reply, error.statusCode, error.code, error.message);
  return sendApiError(
    reply,
    500,
    "INVENTORY_UPDATE_FAILED",
    "Failed to update inventory",
  );
}

export function registerInventoryRoutes(
  fastify: FastifyInstance,
  database: Database,
) {
  fastify.post("/character/:characterId/slots/sync", async (request, reply) => {
    try {
      const { characterId } = request.params as { characterId: string };
      return await syncSlots(
        database,
        characterId,
        SlotsSchema.parse(request.body),
      );
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });
  fastify.patch("/character/:characterId/equipment", async (request, reply) => {
    try {
      const { characterId } = request.params as { characterId: string };
      return await equipItem(
        database,
        characterId,
        EquipItemSchema.parse(request.body),
      );
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });
  fastify.post(
    "/character/:characterId/inventory/move",
    async (request, reply) => {
      try {
        const { characterId } = request.params as { characterId: string };
        return await moveStashItem(
          database,
          characterId,
          MoveItemSchema.parse(request.body),
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post(
    "/character/:characterId/equipment/unequip-all",
    async (request, reply) => {
      try {
        const { characterId } = request.params as { characterId: string };
        return await unequipAllEquipment(database, characterId);
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post(
    "/character/:characterId/equipment/unequip-others",
    async (request, reply) => {
      try {
        const { characterId } = request.params as { characterId: string };
        return await unequipOtherCharactersEquipment(database, characterId);
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
  fastify.post(
    "/character/:characterId/consumables/use",
    async (request, reply) => {
      try {
        if (!request.actorUserId) {
          throw new InventoryError(
            "Missing X-Dev-User-Id header",
            401,
            "AUTH_REQUIRED",
          );
        }
        const { characterId } = request.params as { characterId: string };
        return await useBaseConsumable(
          database,
          request.actorUserId,
          characterId,
          UseBaseConsumableSchema.parse(request.body),
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
}
