import type { FastifyInstance } from "fastify";
import { z } from "zod";
import mapData from "../../../../packages/types/src/assets/map_graph.json";
import type { Database } from "../db";
import { matchGhost } from "../services/ghosts";
import { sendApiError } from "./errorResponse";

export function registerGhostRoutes(app: FastifyInstance, db: Database) {
  app.post("/ghost/snapshot", async (_request, reply) =>
    sendApiError(
      reply,
      405,
      "METHOD_NOT_ALLOWED",
      "Snapshots are recorded by the server during raids",
    ),
  );
  app.get("/ghost/match", async (request, reply) => {
    const query = z
      .object({
        nodeId: z.coerce
          .number()
          .int()
          .min(0)
          .max(mapData.nodes.length - 1),
        time: z.coerce.number().int().nonnegative(),
      })
      .safeParse(request.query);
    if (!query.success)
      return sendApiError(
        reply,
        400,
        "INVALID_REQUEST",
        "Provide a valid nodeId and time",
      );
    const match = await matchGhost(
      db,
      request.actorUserId!,
      query.data.nodeId,
      query.data.time,
    );
    if (!match)
      return sendApiError(
        reply,
        404,
        "GHOST_NOT_FOUND",
        "No compatible ghost record",
      );
    return match;
  });
}
