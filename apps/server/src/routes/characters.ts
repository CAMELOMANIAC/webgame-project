import { calculateBaseRecovery } from "@webgame/types";
import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { characters, characterVariants, type Database } from "../db";
import {
  characterDetails,
  ensureCharacterVariantCatalog,
  recruitDevelopmentCharacter,
  selectCharacter,
  selectedCharacterId,
} from "../services/characters";
import { InventoryError } from "../services/inventory";
import {
  extractRaidExploration,
  resolveLegacyDiscoveredBuildingIds,
} from "../services/raid";
import { sendApiError } from "./errorResponse";

function applyBaseRecoveryToCharacter<
  T extends {
    hp: number;
    maxHp: number;
    fatigue: number;
    maxFatigue: number;
    isRaiding: boolean;
    returnedAt: Date | null;
  },
>(character: T, now: Date) {
  const recovered = calculateBaseRecovery({
    hp: character.hp,
    maxHp: character.maxHp,
    fatigue: character.fatigue,
    maxFatigue: character.maxFatigue,
    isRaiding: character.isRaiding,
    returnedAt: character.returnedAt,
    now,
  });
  return {
    ...character,
    hp: recovered.hp,
    fatigue: recovered.fatigue,
    serverTime: now.toISOString(),
  };
}

function formatCharacterResponse<
  T extends {
    hp: number;
    maxHp: number;
    fatigue: number;
    maxFatigue: number;
    isRaiding: boolean;
    returnedAt: Date | null;
    weapons: unknown[];
    displayName?: string | null;
    variant?: { definition?: { name?: string | null } | null } | null;
    activeRaid?: {
      id: string;
      status: string;
      entryNodeId: number;
      currentNodeId: number;
      currentBuildingId?: number | null;
      encounterTravel?: Parameters<typeof extractRaidExploration>[0];
      [key: string]: unknown;
    } | null;
  },
>(character: T) {
  const { weapons, activeRaid, ...rest } = character;
  const recovered = applyBaseRecoveryToCharacter(rest, new Date());
  const formattedRaid = activeRaid
    ? (() => {
        const { encounterTravel, ...raidRest } = activeRaid;
        const extracted = extractRaidExploration(encounterTravel);
        let exploration = extracted;
        if (
          activeRaid.status === "ACTIVE" &&
          (encounterTravel?.discoveredBuildingIds === undefined ||
            encounterTravel?.scannedNodeIds === undefined)
        ) {
          const legacyDiscovered =
            resolveLegacyDiscoveredBuildingIds(activeRaid);
          const legacyScannedNodes = encounterTravel?.scannedNodeIds ?? [
            activeRaid.currentNodeId,
          ];
          exploration = {
            lootedBuildingIds: extracted?.lootedBuildingIds ?? [],
            usedCraftBuildingIds: extracted?.usedCraftBuildingIds ?? [],
            buildingEvents: extracted?.buildingEvents ?? {},
            ...(extracted?.completedEventIds
              ? { completedEventIds: extracted.completedEventIds }
              : {}),
            ...(extracted?.pendingLoot
              ? { pendingLoot: extracted.pendingLoot }
              : {}),
            ...(legacyDiscovered.length > 0
              ? { discoveredBuildingIds: legacyDiscovered }
              : {}),
            scannedNodeIds: legacyScannedNodes,
          };
        }
        return {
          ...raidRest,
          ...(exploration ? { exploration } : {}),
        };
      })()
    : activeRaid;
  return {
    ...recovered,
    activeRaid: formattedRaid,
    displayName:
      recovered.displayName ?? recovered.variant?.definition?.name ?? "생존자",
    equipment: weapons,
  };
}

export function registerCharacterRoutes(app: FastifyInstance, db: Database) {
  app.get<{ Params: { userId: string } }>(
    "/user/:userId/characters",
    async (request) => {
      const now = new Date();
      const rows = await db.query.characters.findMany({
        where: eq(characters.userId, request.params.userId),
        with: { variant: { with: { definition: true } } },
        orderBy: [asc(characters.createdAt), asc(characters.id)],
      });
      return {
        selectedCharacterId: await selectedCharacterId(
          db,
          request.params.userId,
        ),
        characters: rows.map((row) => applyBaseRecoveryToCharacter(row, now)),
      };
    },
  );
  app.get<{ Params: { userId: string } }>(
    "/user/:userId/character",
    async (request, reply) => {
      const id = await selectedCharacterId(db, request.params.userId);
      const character = id
        ? await db.query.characters.findFirst({
            where: and(
              eq(characters.id, id),
              eq(characters.userId, request.params.userId),
            ),
            with: characterDetails,
          })
        : null;
      if (!character)
        return sendApiError(
          reply,
          404,
          "CHARACTER_NOT_FOUND",
          "Character not found",
        );
      return formatCharacterResponse(character);
    },
  );
  app.get<{ Params: { characterId: string } }>(
    "/character/:characterId",
    async (request, reply) => {
      const character = await db.query.characters.findFirst({
        where: eq(characters.id, request.params.characterId),
        with: characterDetails,
      });
      if (!character)
        return sendApiError(
          reply,
          404,
          "CHARACTER_NOT_FOUND",
          "Character not found",
        );
      return formatCharacterResponse(character);
    },
  );
  app.get("/dev/character-variants", async () => {
    await ensureCharacterVariantCatalog(db);
    return db.query.characterVariants.findMany({
      with: { definition: true },
      orderBy: [asc(characterVariants.id)],
    });
  });
  app.post<{ Params: { userId: string; characterId: string } }>(
    "/user/:userId/characters/:characterId/select",
    async (request, reply) => {
      try {
        return await selectCharacter(
          db,
          request.params.userId,
          request.params.characterId,
        );
      } catch (error) {
        if (error instanceof InventoryError)
          return sendApiError(
            reply,
            error.statusCode,
            error.code,
            error.message,
          );
        throw error;
      }
    },
  );
  app.post<{ Params: { userId: string } }>(
    "/dev/user/:userId/characters",
    async (request, reply) => {
      try {
        const { variantId } = z
          .object({ variantId: z.string().min(1).max(100) })
          .parse(request.body);
        return await recruitDevelopmentCharacter(
          db,
          request.params.userId,
          variantId,
        );
      } catch (error) {
        if (error instanceof z.ZodError)
          return sendApiError(
            reply,
            400,
            "INVALID_REQUEST",
            "Select a valid character variant",
          );
        if (error instanceof InventoryError)
          return sendApiError(
            reply,
            error.statusCode,
            error.code,
            error.message,
          );
        throw error;
      }
    },
  );
}
