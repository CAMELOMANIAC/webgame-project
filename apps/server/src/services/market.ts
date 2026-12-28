import {
  AUCTION_DURATION_MS,
  getCatalogItemById,
  getItemKind,
  type CancelMarketListingResponse,
  type CreateMarketListingInput,
  type CreateMarketListingResponse,
  type InstantSellInput,
  type InstantSellResponse,
  type MarketAuctionListing,
  type MarketAuctionsResponse,
  type MarketStashEntry,
  type MarketStashResponse,
  type MarketStateResponse,
  NPC_BASE_SUPPLY_ITEM_IDS,
  type PlaceMarketBidInput,
  type PlaceMarketBidResponse,
  resolveMinNextBid,
  resolveNpcAutoBuyMaxUnitPrice,
  resolveNpcInstantSellPrice,
  resolveNpcSupplyUnitPrice,
  resolveNpcUndercutTriggerUnitPrice,
  resolveNpcUndercutUnitPrice,
  type WeaponEffect,
} from "@webgame/types";
import { and, asc, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import {
  characters,
  type Database,
  marketListings,
  stashItems,
  type TransactionClient,
  users,
  weaponMasters,
} from "../db";
import { ensureCatalogWeaponMastersByIds } from "../db/catalogWeapons";
import {
  InventoryError,
  mergeIntoStash,
  removeFromStash,
  withInventoryTransaction,
} from "./inventory";
import {
  claimExpiredMarketListing,
  createRetryableLockConflict,
  lockMarketListing,
  lockUser,
  lockUsersWithCredits,
  lockUserWithCredits,
} from "./locks";

export const AUCTION_SETTLEMENT_BATCH_LIMIT = 50;
export const AUCTION_SETTLEMENT_CONCURRENCY = 5;

export const CreateMarketListingSchema = z.object({
  weaponMasterId: z.string().min(1),
  quantity: z.number().int().positive().max(999),
  startingBid: z.number().int().positive().max(1_000_000_000),
});

export const PlaceMarketBidSchema = z.object({
  amount: z.number().int().positive().max(1_000_000_000),
});

export const InstantSellSchema = z.object({
  weaponMasterId: z.string().min(1),
  quantity: z.number().int().positive().max(999),
});

async function lockUserCredits(
  tx: TransactionClient,
  userId: string,
): Promise<{ id: string; credits: number }> {
  const locked = await lockUserWithCredits(tx, userId);
  if (!locked) {
    throw new InventoryError("User not found", 404);
  }
  return locked;
}

async function lockUsersInOrder(
  tx: TransactionClient,
  userIds: string[],
): Promise<Map<string, number>> {
  const map = await lockUsersWithCredits(tx, userIds);
  for (const id of new Set(userIds)) {
    if (!map.has(id)) {
      throw new InventoryError("User not found", 404);
    }
  }
  return map;
}

async function assertUserNotRaiding(tx: TransactionClient, userId: string) {
  const raidingChars = await tx.query.characters.findMany({
    where: and(eq(characters.userId, userId), eq(characters.isRaiding, true)),
    columns: { id: true },
  });
  if (raidingChars.length > 0) {
    throw new InventoryError(
      "탐사 진행 중에는 거점 거래소를 이용할 수 없습니다.",
      409,
    );
  }
}

interface FallbackWeaponMaster {
  id: string;
  name: string;
  description: string | null;
  weight: number;
  value: number;
  iconKey: string;
  damage: number;
  effect: unknown;
}

interface RawListingRow {
  id: string;
  sellerUserId: string | null;
  isNpcSeller: boolean;
  weaponMasterId: string;
  quantity: number;
  startingBid: number;
  currentBid: number | null;
  highestBidderUserId: string | null;
  bidCount: number;
  status: "ACTIVE" | "SOLD" | "EXPIRED" | "CANCELLED";
  settledByNpc: boolean;
  endsAt: Date;
  createdAt: Date;
  seller?: { nickname: string } | null;
  weaponMaster?: FallbackWeaponMaster | null;
}

async function loadFallbackWeaponMasters(
  database: Database,
  weaponMasterIds: Iterable<string>,
): Promise<Map<string, FallbackWeaponMaster>> {
  const missingIds: string[] = [];
  const seen = new Set<string>();
  for (const id of weaponMasterIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    if (!getCatalogItemById(id)) {
      missingIds.push(id);
    }
  }
  if (missingIds.length === 0) {
    return new Map();
  }
  const rows = await database.query.weaponMasters.findMany({
    where: inArray(weaponMasters.id, missingIds),
    columns: {
      id: true,
      name: true,
      description: true,
      weight: true,
      value: true,
      iconKey: true,
      damage: true,
      effect: true,
    },
  });
  return new Map(rows.map((row) => [row.id, row]));
}

function toAuctionListingView(
  row: RawListingRow,
  viewerUserId: string,
  fallbackWeaponMasters?: ReadonlyMap<string, FallbackWeaponMaster>,
): MarketAuctionListing {
  const catalog = getCatalogItemById(row.weaponMasterId);
  const fallback =
    row.weaponMaster ?? fallbackWeaponMasters?.get(row.weaponMasterId);
  if (!catalog && !fallback) {
    throw new InventoryError("아이템 정보를 찾을 수 없습니다.", 404);
  }
  const effect = (fallback?.effect ?? null) as WeaponEffect | null;
  const itemKind = catalog
    ? getItemKind({ effect: catalog.effect })
    : getItemKind({ effect: effect ?? undefined });
  const value = catalog?.value ?? fallback!.value;
  const autoBuyMaxTotal = resolveNpcAutoBuyMaxUnitPrice(value) * row.quantity;

  return {
    id: row.id,
    weaponMasterId: row.weaponMasterId,
    name: catalog?.name ?? fallback!.name,
    description: catalog?.description ?? fallback?.description ?? "",
    weight: catalog?.weight ?? fallback!.weight,
    value,
    iconKey: catalog?.iconKey ?? fallback!.iconKey,
    itemKind,
    damage: catalog?.damage ?? fallback!.damage,
    tags: catalog ? [...catalog.tags] : [...(effect?.tags ?? [])],
    quantity: row.quantity,
    startingBid: row.startingBid,
    currentBid: row.currentBid,
    minNextBid: resolveMinNextBid(row.startingBid, row.currentBid),
    bidCount: row.bidCount,
    isNpcSeller: row.isNpcSeller,
    sellerLabel: row.isNpcSeller
      ? "최 사장"
      : (row.seller?.nickname ?? "익명 생존자"),
    isMine: !row.isNpcSeller && row.sellerUserId === viewerUserId,
    isHighestBidder: row.highestBidderUserId === viewerUserId,
    npcAutoBuyEligible: !row.isNpcSeller && row.startingBid <= autoBuyMaxTotal,
    status: row.status,
    settledByNpc: row.settledByNpc,
    endsAt: row.endsAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * 마감 시각이 지난 활성 경매를 일괄 정산합니다.
 * - 최고 입찰자 존재: 낙찰자 창고 지급 + 판매자(유저) 크레딧 정산
 * - 무입찰 + 유저 매물 + 시작가 <= 기준가: NPC 유동성 공급자 자동 매입
 * - 무입찰 + 고가 유저 매물: 유찰 후 판매자 창고 반환
 * - 무입찰 + NPC 매물: 만료 처리
 */
export async function settleExpiredAuctions(
  database: Database,
  now = new Date(),
): Promise<number> {
  const hasExpired = await database.query.marketListings.findFirst({
    where: and(
      eq(marketListings.status, "ACTIVE"),
      lte(marketListings.endsAt, now),
    ),
    columns: { id: true },
  });

  if (!hasExpired) return 0;

  let remainingBudget = AUCTION_SETTLEMENT_BATCH_LIMIT;
  let settledCount = 0;

  const runWorker = async (): Promise<void> => {
    while (remainingBudget > 0) {
      remainingBudget -= 1;
      let claimedListingId: string | null = null;
      try {
        const outcome = await withInventoryTransaction(database, async (tx) => {
          const claimedId = await claimExpiredMarketListing(tx, now);
          claimedListingId = claimedId;
          if (!claimedId) {
            return null;
          }

          const listing = await tx.query.marketListings.findFirst({
            where: eq(marketListings.id, claimedId),
            with: { weaponMaster: true },
          });
          if (!listing || listing.status !== "ACTIVE" || listing.endsAt > now) {
            return false;
          }

          const requiredUserIds: string[] = [];
          if (listing.highestBidderUserId) {
            requiredUserIds.push(listing.highestBidderUserId);
          }
          if (!listing.isNpcSeller && listing.sellerUserId) {
            requiredUserIds.push(listing.sellerUserId);
          }
          const lockedCredits = await lockUsersWithCredits(tx, requiredUserIds);

          const catalog = getCatalogItemById(listing.weaponMasterId);
          const itemValue = catalog?.value ?? listing.weaponMaster.value;

          if (listing.highestBidderUserId && listing.currentBid !== null) {
            await mergeIntoStash(
              tx,
              listing.highestBidderUserId,
              listing.weaponMasterId,
              listing.quantity,
            );
            if (!listing.isNpcSeller && listing.sellerUserId) {
              const sellerCredits =
                lockedCredits.get(listing.sellerUserId) ?? 0;
              await tx
                .update(users)
                .set({ credits: sellerCredits + listing.currentBid })
                .where(eq(users.id, listing.sellerUserId));
            }
            await tx
              .update(marketListings)
              .set({ status: "SOLD", settledByNpc: false })
              .where(eq(marketListings.id, listing.id));
            return true;
          }

          if (!listing.isNpcSeller && listing.sellerUserId) {
            const autoBuyThreshold =
              resolveNpcAutoBuyMaxUnitPrice(itemValue) * listing.quantity;
            if (listing.startingBid <= autoBuyThreshold) {
              const sellerCredits =
                lockedCredits.get(listing.sellerUserId) ?? 0;
              await tx
                .update(users)
                .set({ credits: sellerCredits + listing.startingBid })
                .where(eq(users.id, listing.sellerUserId));
              await tx
                .update(marketListings)
                .set({
                  status: "SOLD",
                  currentBid: listing.startingBid,
                  settledByNpc: true,
                })
                .where(eq(marketListings.id, listing.id));
            } else {
              await mergeIntoStash(
                tx,
                listing.sellerUserId,
                listing.weaponMasterId,
                listing.quantity,
              );
              await tx
                .update(marketListings)
                .set({ status: "EXPIRED", settledByNpc: false })
                .where(eq(marketListings.id, listing.id));
            }
            return true;
          }

          await tx
            .update(marketListings)
            .set({ status: "EXPIRED", settledByNpc: false })
            .where(eq(marketListings.id, listing.id));
          return true;
        });
        if (outcome === null) {
          return;
        }
        if (outcome) {
          settledCount += 1;
        }
      } catch (error) {
        console.error(
          `[settleExpiredAuctions] failed to settle listing=${claimedListingId ?? "unknown"}`,
          error,
        );
      }
    }
  };

  const results = await Promise.allSettled(
    Array.from({ length: AUCTION_SETTLEMENT_CONCURRENCY }, () => runWorker()),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("[settleExpiredAuctions] worker failed", result.reason);
    }
  }

  return settledCount;
}

export async function runMarketMaintenance(
  database: Database,
  now = new Date(),
): Promise<{ settledCount: number; replenishedCount: number }> {
  const settledCount = await settleExpiredAuctions(database, now);
  const replenishedCount = await ensureNpcBaseSupplyListings(database, now);
  return { settledCount, replenishedCount };
}

/**
 * 기초 보급품 11종이 거래소에 항상 최소 1건씩 NPC 경매 매물로 유지되도록 보충합니다.
 */
export async function ensureNpcBaseSupplyListings(
  database: Database,
  now = new Date(),
): Promise<number> {
  const baseIds = [...NPC_BASE_SUPPLY_ITEM_IDS];
  const existing = await database.query.marketListings.findMany({
    where: and(
      eq(marketListings.status, "ACTIVE"),
      eq(marketListings.isNpcSeller, true),
      gt(marketListings.endsAt, now),
      inArray(marketListings.weaponMasterId, baseIds),
    ),
    columns: { weaponMasterId: true },
  });
  const presentIds = new Set(existing.map((row) => row.weaponMasterId));
  const missingIds = baseIds.filter((id) => !presentIds.has(id));
  if (missingIds.length === 0) return 0;

  return withInventoryTransaction(database, async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('market:npc-base-supply'))`,
    );
    const recheck = await tx.query.marketListings.findMany({
      where: and(
        eq(marketListings.status, "ACTIVE"),
        eq(marketListings.isNpcSeller, true),
        gt(marketListings.endsAt, now),
        inArray(marketListings.weaponMasterId, missingIds),
      ),
      columns: { weaponMasterId: true },
    });
    const stillPresent = new Set(recheck.map((row) => row.weaponMasterId));
    const toCreate = missingIds.filter((id) => !stillPresent.has(id));
    if (toCreate.length === 0) return 0;

    await ensureCatalogWeaponMastersByIds(tx, toCreate);

    const endsAt = new Date(now.getTime() + AUCTION_DURATION_MS);
    const values = toCreate
      .map((id) => getCatalogItemById(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map((item) => ({
        sellerUserId: null,
        isNpcSeller: true,
        weaponMasterId: item.id,
        quantity: 1,
        startingBid: resolveNpcSupplyUnitPrice(item.value),
        currentBid: null,
        highestBidderUserId: null,
        bidCount: 0,
        status: "ACTIVE" as const,
        settledByNpc: false,
        endsAt,
      }));

    if (values.length > 0) {
      await tx.insert(marketListings).values(values);
    }
    return values.length;
  });
}

export async function getMarketAuctions(
  database: Database,
  userId: string,
): Promise<MarketAuctionsResponse> {
  const now = new Date();

  const [user, activeRows, mySellerRows, myBidderRows] = await Promise.all([
    database.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { id: true, credits: true },
    }),
    database.query.marketListings.findMany({
      where: and(
        eq(marketListings.status, "ACTIVE"),
        gt(marketListings.endsAt, now),
      ),
      with: {
        seller: { columns: { nickname: true } },
      },
      orderBy: [asc(marketListings.endsAt), desc(marketListings.createdAt)],
      limit: 120,
    }),
    database.query.marketListings.findMany({
      where: eq(marketListings.sellerUserId, userId),
      with: {
        seller: { columns: { nickname: true } },
      },
      orderBy: [desc(marketListings.updatedAt)],
      limit: 30,
    }),
    database.query.marketListings.findMany({
      where: eq(marketListings.highestBidderUserId, userId),
      with: {
        seller: { columns: { nickname: true } },
      },
      orderBy: [desc(marketListings.updatedAt)],
      limit: 30,
    }),
  ]);

  if (!user) {
    throw new InventoryError("User not found", 404);
  }

  const myListingMap = new Map<string, (typeof mySellerRows)[number]>();
  for (const row of mySellerRows) {
    myListingMap.set(row.id, row);
  }
  for (const row of myBidderRows) {
    if (!myListingMap.has(row.id)) {
      myListingMap.set(row.id, row);
    }
  }
  const myRows = [...myListingMap.values()]
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
    .slice(0, 30);

  const fallbackWeaponMasters = await loadFallbackWeaponMasters(database, [
    ...activeRows.map((row) => row.weaponMasterId),
    ...myRows.map((row) => row.weaponMasterId),
  ]);

  return {
    credits: user.credits,
    serverTime: now.toISOString(),
    listings: activeRows.map((row) =>
      toAuctionListingView(row, userId, fallbackWeaponMasters),
    ),
    myListings: myRows.map((row) =>
      toAuctionListingView(row, userId, fallbackWeaponMasters),
    ),
  };
}

export async function getMarketStash(
  database: Database,
  userId: string,
): Promise<MarketStashResponse> {
  const aggregatedRows = await database
    .select({
      weaponMasterId: stashItems.weaponMasterId,
      quantity: sql<number>`CAST(COALESCE(SUM(${stashItems.quantity}), 0) AS INTEGER)`,
    })
    .from(stashItems)
    .where(and(eq(stashItems.userId, userId), gt(stashItems.quantity, 0)))
    .groupBy(stashItems.weaponMasterId);

  const positiveRows = aggregatedRows
    .map((row) => ({
      weaponMasterId: row.weaponMasterId,
      quantity: Number(row.quantity),
    }))
    .filter((row) => Number.isFinite(row.quantity) && row.quantity > 0);

  const fallbackWeaponMasters = await loadFallbackWeaponMasters(
    database,
    positiveRows.map((row) => row.weaponMasterId),
  );

  const stash: MarketStashEntry[] = [];
  for (const row of positiveRows) {
    const catalog = getCatalogItemById(row.weaponMasterId);
    const fallback = fallbackWeaponMasters.get(row.weaponMasterId);
    if (!catalog && !fallback) {
      throw new InventoryError("아이템 정보를 찾을 수 없습니다.", 404);
    }
    const effect = (fallback?.effect ?? null) as WeaponEffect | null;
    const itemKind = catalog
      ? getItemKind({ effect: catalog.effect })
      : getItemKind({ effect: effect ?? undefined });
    const value = catalog?.value ?? fallback!.value;
    stash.push({
      weaponMasterId: row.weaponMasterId,
      name: catalog?.name ?? fallback!.name,
      description: catalog?.description ?? fallback?.description ?? "",
      quantity: row.quantity,
      weight: catalog?.weight ?? fallback!.weight,
      value,
      instantSellPrice: resolveNpcInstantSellPrice(value),
      npcAutoBuyUnitPrice: resolveNpcAutoBuyMaxUnitPrice(value),
      iconKey: catalog?.iconKey ?? fallback!.iconKey,
      itemKind,
      tags: catalog ? [...catalog.tags] : [...(effect?.tags ?? [])],
    });
  }

  stash.sort((a, b) => a.name.localeCompare(b.name, "ko"));

  return { stash };
}

export async function getMarketState(
  database: Database,
  userId: string,
): Promise<MarketStateResponse> {
  const [auctions, { stash }] = await Promise.all([
    getMarketAuctions(database, userId),
    getMarketStash(database, userId),
  ]);

  return {
    ...auctions,
    stash,
  };
}

export async function createMarketListing(
  database: Database,
  userId: string,
  input: CreateMarketListingInput,
): Promise<CreateMarketListingResponse> {
  const parsed = CreateMarketListingSchema.parse(input);
  const now = new Date();

  return withInventoryTransaction(database, async (tx) => {
    await lockUserCredits(tx, userId);
    await assertUserNotRaiding(tx, userId);

    const removed = await removeFromStash(
      tx,
      userId,
      parsed.weaponMasterId,
      parsed.quantity,
    );
    if (!removed) {
      throw new InventoryError("창고에 경매 등록할 수량이 부족합니다.", 400);
    }

    const endsAt = new Date(now.getTime() + AUCTION_DURATION_MS);
    const [inserted] = await tx
      .insert(marketListings)
      .values({
        sellerUserId: userId,
        isNpcSeller: false,
        weaponMasterId: parsed.weaponMasterId,
        quantity: parsed.quantity,
        startingBid: parsed.startingBid,
        currentBid: null,
        highestBidderUserId: null,
        bidCount: 0,
        status: "ACTIVE",
        settledByNpc: false,
        endsAt,
      })
      .returning();

    if (!inserted) {
      throw new InventoryError("경매 매물 등록에 실패했습니다.", 500);
    }

    // 비싼 유저 매물 감지 시 NPC 유동성 공급자가 소폭 저렴한 경쟁 매물 출품
    const catalog = getCatalogItemById(parsed.weaponMasterId);
    let itemValue = catalog?.value;
    if (itemValue === undefined) {
      const weaponMaster = await tx.query.weaponMasters.findFirst({
        where: eq(weaponMasters.id, parsed.weaponMasterId),
        columns: { value: true },
      });
      if (!weaponMaster) {
        throw new InventoryError("아이템 정보를 찾을 수 없습니다.", 404);
      }
      itemValue = weaponMaster.value;
    }
    const userUnitPrice = Math.ceil(parsed.startingBid / parsed.quantity);
    let npcUndercutSpawned = false;

    if (userUnitPrice > resolveNpcUndercutTriggerUnitPrice(itemValue)) {
      const existingNpcListing = await tx.query.marketListings.findFirst({
        where: and(
          eq(marketListings.status, "ACTIVE"),
          eq(marketListings.isNpcSeller, true),
          eq(marketListings.weaponMasterId, parsed.weaponMasterId),
          gt(marketListings.endsAt, now),
        ),
        columns: { id: true },
      });

      if (!existingNpcListing) {
        const npcPrice = resolveNpcUndercutUnitPrice(itemValue, userUnitPrice);
        await tx.insert(marketListings).values({
          sellerUserId: null,
          isNpcSeller: true,
          weaponMasterId: parsed.weaponMasterId,
          quantity: 1,
          startingBid: npcPrice,
          currentBid: null,
          highestBidderUserId: null,
          bidCount: 0,
          status: "ACTIVE",
          settledByNpc: false,
          endsAt,
        });
        npcUndercutSpawned = true;
      }
    }

    const createdRow = await tx.query.marketListings.findFirst({
      where: eq(marketListings.id, inserted.id),
      with: {
        weaponMaster: true,
        seller: { columns: { nickname: true } },
      },
    });
    if (!createdRow) {
      throw new InventoryError("등록된 경매 정보를 불러오지 못했습니다.", 500);
    }

    return {
      status: "success",
      listing: toAuctionListingView(createdRow, userId),
      npcUndercutSpawned,
    };
  });
}

export async function placeMarketBid(
  database: Database,
  userId: string,
  listingId: string,
  input: PlaceMarketBidInput,
): Promise<PlaceMarketBidResponse> {
  const parsed = PlaceMarketBidSchema.parse(input);
  const now = new Date();

  return withInventoryTransaction(database, async (tx) => {
    // 전역 락 순서(User → MarketListing)를 지키기 위해 비잠금 조회로 기존 최고 입찰자를 파악한다.
    const pre = await tx.query.marketListings.findFirst({
      where: eq(marketListings.id, listingId),
      columns: { id: true, highestBidderUserId: true },
    });
    if (!pre) {
      throw new InventoryError("경매 매물을 찾을 수 없습니다.", 404);
    }

    const usersToLock = [userId];
    if (pre.highestBidderUserId) {
      usersToLock.push(pre.highestBidderUserId);
    }
    const lockedCredits = await lockUsersInOrder(tx, usersToLock);

    if (!(await lockMarketListing(tx, listingId))) {
      throw new InventoryError("경매 매물을 찾을 수 없습니다.", 404);
    }

    const listing = await tx.query.marketListings.findFirst({
      where: eq(marketListings.id, listingId),
      with: {
        weaponMaster: true,
        seller: { columns: { nickname: true } },
      },
    });
    if (!listing) {
      throw new InventoryError("경매 매물을 찾을 수 없습니다.", 404);
    }
    if (
      listing.highestBidderUserId &&
      !lockedCredits.has(listing.highestBidderUserId)
    ) {
      throw createRetryableLockConflict(
        "Highest bidder changed before listing lock acquisition",
      );
    }
    if (listing.status !== "ACTIVE" || listing.endsAt <= now) {
      throw new InventoryError("이미 마감된 경매입니다.", 409);
    }
    if (!listing.isNpcSeller && listing.sellerUserId === userId) {
      throw new InventoryError(
        "자신이 등록한 매물에는 입찰할 수 없습니다.",
        400,
      );
    }
    if (listing.highestBidderUserId === userId) {
      throw new InventoryError("이미 현재 최고 입찰자입니다.", 409);
    }

    const minNextBid = resolveMinNextBid(
      listing.startingBid,
      listing.currentBid,
    );
    if (parsed.amount < minNextBid) {
      throw new InventoryError(
        `최소 입찰가는 ${minNextBid.toLocaleString()} CR 이상이어야 합니다.`,
        400,
      );
    }

    await assertUserNotRaiding(tx, userId);

    const bidderCredits = lockedCredits.get(userId) ?? 0;
    if (bidderCredits < parsed.amount) {
      throw new InventoryError(
        `크레딧이 부족합니다. (필요: ${parsed.amount.toLocaleString()} CR / 보유: ${bidderCredits.toLocaleString()} CR)`,
        400,
      );
    }

    const nextBidderCredits = bidderCredits - parsed.amount;
    await tx
      .update(users)
      .set({ credits: nextBidderCredits })
      .where(eq(users.id, userId));

    if (listing.highestBidderUserId && listing.currentBid !== null) {
      const prevCredits = lockedCredits.get(listing.highestBidderUserId) ?? 0;
      await tx
        .update(users)
        .set({ credits: prevCredits + listing.currentBid })
        .where(eq(users.id, listing.highestBidderUserId));
    }

    const nextBidCount = listing.bidCount + 1;
    await tx
      .update(marketListings)
      .set({
        currentBid: parsed.amount,
        highestBidderUserId: userId,
        bidCount: nextBidCount,
      })
      .where(eq(marketListings.id, listing.id));

    return {
      status: "success",
      credits: nextBidderCredits,
      listing: toAuctionListingView(
        {
          ...listing,
          currentBid: parsed.amount,
          highestBidderUserId: userId,
          bidCount: nextBidCount,
        },
        userId,
      ),
    };
  });
}

export async function cancelMarketListing(
  database: Database,
  userId: string,
  listingId: string,
): Promise<CancelMarketListingResponse> {
  const now = new Date();

  return withInventoryTransaction(database, async (tx) => {
    await lockUser(tx, userId);
    if (!(await lockMarketListing(tx, listingId))) {
      throw new InventoryError("경매 매물을 찾을 수 없습니다.", 404);
    }

    const listing = await tx.query.marketListings.findFirst({
      where: eq(marketListings.id, listingId),
    });
    if (!listing) {
      throw new InventoryError("경매 매물을 찾을 수 없습니다.", 404);
    }
    if (listing.isNpcSeller || listing.sellerUserId !== userId) {
      throw new InventoryError("본인이 등록한 경매만 취소할 수 있습니다.", 403);
    }
    if (listing.status !== "ACTIVE" || listing.endsAt <= now) {
      throw new InventoryError("이미 종료된 경매입니다.", 409);
    }
    if (listing.bidCount > 0 || listing.highestBidderUserId !== null) {
      throw new InventoryError("입찰이 진행된 경매는 취소할 수 없습니다.", 409);
    }

    await assertUserNotRaiding(tx, userId);

    await tx
      .update(marketListings)
      .set({ status: "CANCELLED" })
      .where(eq(marketListings.id, listing.id));

    await mergeIntoStash(tx, userId, listing.weaponMasterId, listing.quantity);

    return {
      status: "success",
      listingId: listing.id,
    };
  });
}

export async function instantSellMarketItem(
  database: Database,
  userId: string,
  input: InstantSellInput,
): Promise<InstantSellResponse> {
  const parsed = InstantSellSchema.parse(input);
  return withInventoryTransaction(database, async (tx) => {
    const user = await lockUserCredits(tx, userId);
    await assertUserNotRaiding(tx, userId);

    const removed = await removeFromStash(
      tx,
      userId,
      parsed.weaponMasterId,
      parsed.quantity,
    );
    if (!removed) {
      throw new InventoryError("창고에 매각할 수량이 부족합니다.", 400);
    }

    const catalogItem = getCatalogItemById(parsed.weaponMasterId);
    let value = catalogItem?.value;
    let itemName = catalogItem?.name;
    if (value === undefined || itemName === undefined) {
      const weaponMaster = await tx.query.weaponMasters.findFirst({
        where: eq(weaponMasters.id, parsed.weaponMasterId),
        columns: { value: true, name: true },
      });
      if (!weaponMaster) {
        throw new InventoryError("아이템 정보를 찾을 수 없습니다.", 404);
      }
      value ??= weaponMaster.value;
      itemName ??= weaponMaster.name;
    }
    const unitPrice = resolveNpcInstantSellPrice(value);
    const totalPrice = unitPrice * parsed.quantity;

    const nextCredits = user.credits + totalPrice;
    await tx
      .update(users)
      .set({ credits: nextCredits })
      .where(eq(users.id, userId));

    return {
      status: "success",
      credits: nextCredits,
      soldItem: {
        weaponMasterId: parsed.weaponMasterId,
        name: itemName,
        quantity: parsed.quantity,
        unitPrice,
        totalPrice,
      },
    };
  });
}
