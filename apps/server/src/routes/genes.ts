import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireActorUserId } from "../auth";
import type { Database } from "../db";
import {
  commitCharacterGeneReroll,
  ensureCharacterGeneProfile,
  rerollCharacterGeneSlot,
} from "../services/genes";
import { withInventoryTransaction } from "../services/inventory";
import { sendInventoryError } from "./inventory";

export function registerGeneRoutes(app: FastifyInstance, db: Database) {
  app.post<{ Params: { characterId: string } }>(
    "/character/:characterId/genes/init",
    async (request, reply) => {
      try {
        const geneProfile = await withInventoryTransaction(db, (tx) =>
          ensureCharacterGeneProfile(tx, request.params.characterId),
        );
        return { geneProfile };
      } catch (error) {
        return sendInventoryError(reply, error, { rethrowUnknown: true });
      }
    },
  );

  app.post<{ Params: { characterId: string } }>(
    "/character/:characterId/genes/reroll",
    async (request, reply) => {
      try {
        const userId = requireActorUserId(request);
        const body = z
          .object({
            slotIndex: z.number().int().min(0).max(9),
            ampouleItemId: z.string().min(1).max(100).nullable().optional(),
          })
          .parse(request.body);
        return await rerollCharacterGeneSlot(
          db,
          userId,
          request.params.characterId,
          body.slotIndex,
          body.ampouleItemId ?? null,
        );
      } catch (error) {
        return sendInventoryError(reply, error, {
          validationMessage: "Invalid gene reroll input",
          rethrowUnknown: true,
        });
      }
    },
  );

  app.post<{ Params: { characterId: string } }>(
    "/character/:characterId/genes/commit",
    async (request, reply) => {
      try {
        const userId = requireActorUserId(request);
        const body = z
          .object({
            chosenGeneId: z.string().min(1).max(100).nullable(),
          })
          .parse(request.body);
        return await commitCharacterGeneReroll(
          db,
          userId,
          request.params.characterId,
          body.chosenGeneId,
        );
      } catch (error) {
        return sendInventoryError(reply, error, {
          validationMessage: "Invalid gene commit input",
          rethrowUnknown: true,
        });
      }
    },
  );
}
