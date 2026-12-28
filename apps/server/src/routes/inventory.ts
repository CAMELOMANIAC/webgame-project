import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { requireActorUserId } from "../auth";
import type { Database } from "../db";
import {
  equipItem,
  EquipItemSchema,
  InventoryError,
  moveStashItem,
  MoveItemSchema,
  SlotsSchema,
  syncLoadoutWithStash,
  syncSlots,
  unequipAllEquipment,
  unequipOtherCharactersEquipment,
  useBaseConsumable,
  UseBaseConsumableSchema,
} from "../services/inventory";
import { sendApiError } from "./errorResponse";

export interface SendInventoryErrorOptions {
  validationMessage?: string;
  rethrowUnknown?: boolean;
}

export function sendInventoryError(
  reply: FastifyReply,
  error: unknown,
  options?: SendInventoryErrorOptions,
) {
  if (error instanceof z.ZodError)
    return sendApiError(
      reply,
      400,
      "INVALID_REQUEST",
      options?.validationMessage ?? "Invalid inventory request",
      error.issues,
    );
  if (error instanceof InventoryError)
    return sendApiError(reply, error.statusCode, error.code, error.message);
  if (options?.rethrowUnknown) throw error;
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
  fastify.post(
    "/character/:characterId/loadout/sync",
    async (request, reply) => {
      try {
        const actorUserId = requireActorUserId(request);
        const { characterId } = request.params as { characterId: string };
        return await syncLoadoutWithStash(
          database,
          actorUserId,
          characterId,
          SlotsSchema.parse(request.body),
        );
      } catch (error) {
        fastify.log.error(error);
        return sendInventoryError(reply, error);
      }
    },
  );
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
        const actorUserId = requireActorUserId(request);
        const { characterId } = request.params as { characterId: string };
        return await moveStashItem(
          database,
          characterId,
          MoveItemSchema.parse(request.body),
          actorUserId,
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
        const actorUserId = requireActorUserId(request);
        const { characterId } = request.params as { characterId: string };
        return await unequipAllEquipment(database, characterId, actorUserId);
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
        const actorUserId = requireActorUserId(request);
        const { characterId } = request.params as { characterId: string };
        return await unequipOtherCharactersEquipment(
          database,
          characterId,
          actorUserId,
        );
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
        const actorUserId = requireActorUserId(request);
        const { characterId } = request.params as { characterId: string };
        return await useBaseConsumable(
          database,
          actorUserId,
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
