import { timingSafeEqual } from "node:crypto";
import type { InternalMarketSettleResponse } from "@webgame/types";
import type { FastifyInstance } from "fastify";
import { requireActorUserId } from "../auth";
import type { Database } from "../db";
import {
  BulkInstantSellSchema,
  buyoutMarketListing,
  cancelMarketListing,
  createMarketListing,
  CreateMarketListingSchema,
  getMarketAuctions,
  getMarketStash,
  getMarketState,
  instantSellMarketItem,
  instantSellMarketItemsBulk,
  InstantSellSchema,
  placeMarketBid,
  PlaceMarketBidSchema,
  runMarketMaintenance,
} from "../services/market";
import { sendApiError } from "./errorResponse";
import { sendInventoryError } from "./inventory";

export interface MarketRouteOptions {
  internalCronSecret?: string;
}

function resolveInternalCronSecret(override?: string): string | null {
  const candidate =
    override ?? process.env.INTERNAL_CRON_SECRET ?? process.env.CRON_SECRET;
  const trimmed = candidate?.trim();
  return trimmed ? trimmed : null;
}

function isAuthorizedBearerToken(
  authorizationHeader: string | string[] | undefined,
  expectedSecret: string,
): boolean {
  if (typeof authorizationHeader !== "string") return false;
  const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
  if (!match?.[1]) return false;
  const provided = Buffer.from(match[1], "utf8");
  const expected = Buffer.from(expectedSecret, "utf8");
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

export function registerMarketRoutes(
  fastify: FastifyInstance,
  database: Database,
  options?: MarketRouteOptions,
) {
  fastify.get("/market", async (request, reply) => {
    try {
      return await getMarketState(database, requireActorUserId(request));
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.get("/market/auctions", async (request, reply) => {
    try {
      return await getMarketAuctions(database, requireActorUserId(request));
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.get("/market/stash", async (request, reply) => {
    try {
      return await getMarketStash(database, requireActorUserId(request));
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.post("/market/listings", async (request, reply) => {
    try {
      const actorUserId = requireActorUserId(request);
      const body = CreateMarketListingSchema.parse(request.body);
      return await createMarketListing(database, actorUserId, {
        weaponMasterId: body.weaponMasterId,
        quantity: body.quantity,
        startingBid: body.startingBid,
        buyoutPrice: body.buyoutPrice,
      });
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.post("/market/listings/:listingId/bid", async (request, reply) => {
    try {
      const actorUserId = requireActorUserId(request);
      const { listingId } = request.params as { listingId: string };
      const body = PlaceMarketBidSchema.parse(request.body);
      return await placeMarketBid(database, actorUserId, listingId, {
        amount: body.amount,
      });
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.post("/market/listings/:listingId/buyout", async (request, reply) => {
    try {
      const actorUserId = requireActorUserId(request);
      const { listingId } = request.params as { listingId: string };
      return await buyoutMarketListing(database, actorUserId, listingId);
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.post("/market/listings/:listingId/cancel", async (request, reply) => {
    try {
      const actorUserId = requireActorUserId(request);
      const { listingId } = request.params as { listingId: string };
      return await cancelMarketListing(database, actorUserId, listingId);
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.post("/market/instant-sell", async (request, reply) => {
    try {
      const actorUserId = requireActorUserId(request);
      const body = InstantSellSchema.parse(request.body);
      return await instantSellMarketItem(database, actorUserId, {
        weaponMasterId: body.weaponMasterId,
        quantity: body.quantity,
      });
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.post("/market/instant-sell-bulk", async (request, reply) => {
    try {
      const actorUserId = requireActorUserId(request);
      const body = BulkInstantSellSchema.parse(request.body);
      return await instantSellMarketItemsBulk(database, actorUserId, {
        items: body.items,
      });
    } catch (error) {
      fastify.log.error(error);
      return sendInventoryError(reply, error);
    }
  });

  fastify.post("/internal/market/settle", async (request, reply) => {
    const expectedSecret = resolveInternalCronSecret(
      options?.internalCronSecret,
    );
    if (!expectedSecret) {
      return sendApiError(
        reply,
        503,
        "AUTH_NOT_CONFIGURED",
        "Internal settlement secret is not configured",
      );
    }
    if (
      !isAuthorizedBearerToken(request.headers.authorization, expectedSecret)
    ) {
      return sendApiError(
        reply,
        401,
        "AUTH_REQUIRED",
        "Invalid or missing internal settlement credentials",
      );
    }
    try {
      const { settledCount, replenishedCount } =
        await runMarketMaintenance(database);
      return {
        status: "ok",
        settledCount,
        replenishedCount,
      } satisfies InternalMarketSettleResponse;
    } catch (error) {
      fastify.log.error(error);
      return sendApiError(
        reply,
        500,
        "INTERNAL_ERROR",
        "Failed to settle expired auctions",
      );
    }
  });
}
