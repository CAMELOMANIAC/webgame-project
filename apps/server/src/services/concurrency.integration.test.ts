import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  ALL_CATALOG_ITEMS,
  CHARACTER_VARIANT_CATALOG,
  resolveNpcAutoBuyMaxUnitPrice,
} from "@webgame/types";
import { eq, inArray, sql } from "drizzle-orm";
import {
  characters,
  characterVariants,
  characterWeapons,
  marketBids,
  marketListings,
  monsterMasters,
  monsterWeapons,
  questProgresses,
  raidCommands,
  raidInventoryItems,
  raidSessions,
  stashItems,
  users,
  weaponMasters,
} from "../db";
import {
  ensureCatalogWeaponMastersByIds,
  upsertCatalogWeaponMasters,
} from "../db/catalogWeapons";
import { patrolsForRaid } from "../logic/ghostPatrols";
import { gameRules } from "../logic/rules";
import { firstMission } from "../logic/story";
import { integrationFixture } from "../testing/integrationFixture";
import { pathToNode } from "../testing/mapRoute";
import {
  ensureCharacterVariantCatalog,
  syncCharacterVariantCatalog,
} from "./characters";
import {
  equipItem,
  InventoryError,
  moveStashItem,
  syncSlots,
} from "./inventory";
import { claimExpiredRaidSession, lockUsersWithCredits } from "./locks";
import {
  buyoutMarketListing,
  createMarketListing,
  ensureNpcBaseSupplyListings,
  flushNpcBaseSupplyReplenish,
  getMarketState,
  instantSellMarketItemsBulk,
  placeMarketBid,
  settleExpiredAuctions,
} from "./market";
import {
  advanceQuestDialogue,
  getQuestDialogue,
  markQuestDialogueRead,
} from "./quests";
import {
  decideRaidBattle,
  expireRaidBattles,
  fightRaidMonster,
  getPendingRaidBattle,
  getRaidNavigationResult,
  getRaidNoiseSignals,
  getRaidPathRisks,
  navigateRaid,
  startRaid,
} from "./raid";

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise.finally(() => {
      if (timer) clearTimeout(timer);
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(`${label} timed out after ${ms}ms (blocked on lock)`),
          ),
        ms,
      );
    }),
  ]);
}

test("실제 DB: 읽기 전용 레이드·퀘스트 엔드포인트는 User/Character FOR UPDATE 락이 잡혀 있어도 블로킹 없이 완료된다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const { raid } = await startRaid(db, user.id, character.id);
  // 퀘스트 대화 행을 초기 생성해 정상 읽기 상태로 만든다.
  await getQuestDialogue(db, user.id, firstMission.id);

  const route = pathToNode(firstMission.targetNodeId);
  const shortPath = route.slice(0, Math.min(4, route.length));

  let releaseLock!: () => void;
  let lockAcquired!: () => void;
  const locked = new Promise<void>((resolve) => {
    lockAcquired = resolve;
  });
  const holdGate = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });

  // 별도 트랜잭션이 User와 Character 행에 배타적 FOR UPDATE 락을 점유한 상태를 유지한다.
  const lockHolder = db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`,
    );
    await tx.execute(
      sql`SELECT "id" FROM "Character" WHERE "id" = ${character.id} FOR UPDATE`,
    );
    lockAcquired();
    await holdGate;
  });

  try {
    await locked;

    // 락이 유지되는 동안 5개 읽기 전용 엔드포인트가 모두 블로킹 없이 완료되어야 한다.
    const [noise, risks, navLookup, pendingBattle, dialogue] =
      await withTimeout(
        Promise.all([
          getRaidNoiseSignals(db, user.id, character.id),
          getRaidPathRisks(db, user.id, character.id, shortPath),
          getRaidNavigationResult(db, user.id, character.id, {
            raidId: raid.id,
            expectedVersion: raid.version,
            requestId: randomUUID(),
          }),
          getPendingRaidBattle(db, user.id, character.id),
          getQuestDialogue(db, user.id, firstMission.id),
        ]),
        2500,
        "Lock-free read-only endpoints",
      );

    assert.equal(noise.raidId, raid.id);
    assert.equal(risks.raidId, raid.id);
    assert.equal(navLookup.status, "NOT_PROCESSED");
    assert.equal(pendingBattle.battleLog, null);
    assert.equal(dialogue.questId, firstMission.id);
  } finally {
    releaseLock();
    await lockHolder;
  }
});

test("실제 DB: 동일 캐릭터의 동시 인벤토리 이동·장착·동기화 요청에서도 총 아이템 수량이 정확히 보존된다", async (t) => {
  const { db, user, character, weapon, snapshot } = await integrationFixture(
    t,
    100,
  );
  const initialStash = 5;
  const initialBackpack = 2;
  const expectedTotal = initialStash + initialBackpack;

  await db.insert(stashItems).values({
    userId: user.id,
    weaponMasterId: weapon.id,
    quantity: initialStash,
  });
  await db.insert(raidInventoryItems).values([
    {
      characterId: character.id,
      weaponMasterId: weapon.id,
      slotIndex: 0,
      quantity: 1,
    },
    {
      characterId: character.id,
      weaponMasterId: weapon.id,
      slotIndex: 1,
      quantity: 1,
    },
  ]);

  const ops = [
    moveStashItem(db, character.id, {
      direction: "to_backpack",
      weaponMasterId: weapon.id,
      slotIndex: 2,
    }),
    moveStashItem(db, character.id, {
      direction: "to_backpack",
      weaponMasterId: weapon.id,
      slotIndex: 3,
    }),
    moveStashItem(db, character.id, {
      direction: "to_stash",
      weaponMasterId: weapon.id,
      slotIndex: 0,
    }),
    moveStashItem(db, character.id, {
      direction: "to_stash",
      weaponMasterId: weapon.id,
      slotIndex: 0,
    }),
    equipItem(db, character.id, {
      slotIndex: 0,
      weaponMasterId: weapon.id,
    }),
    syncSlots(db, character.id, {
      equipment: [{ weaponMasterId: weapon.id, slotIndex: 0 }],
      inventory: [{ weaponMasterId: weapon.id, slotIndex: 1, quantity: 1 }],
    }),
  ];

  const settled = await Promise.allSettled(ops);
  assert.ok(settled.some((r) => r.status === "fulfilled"));

  const finalState = await snapshot();
  const stashQty = finalState.stash
    .filter((item) => item.weaponMasterId === weapon.id)
    .reduce((sum, item) => sum + item.quantity, 0);
  const backpackQty = finalState.inventory
    .filter((item) => item.weaponMasterId === weapon.id)
    .reduce((sum, item) => sum + item.quantity, 0);
  const equippedQty = finalState.equipment.filter(
    (item) => item.weaponMasterId === weapon.id,
  ).length;

  assert.equal(stashQty + backpackQty + equippedQty, expectedTotal);
});

test("실제 DB: 서로 다른 사용자의 동시 레이드·거래소·인벤토리·퀘스트 요청이 409 직렬화 오류 없이 커밋된다", async (t) => {
  const f1 = await integrationFixture(t, 100);
  const f2 = await integrationFixture(t, 100);
  const f3 = await integrationFixture(t, 100);
  const f4 = await integrationFixture(t, 100);

  const { db } = f1;
  await db
    .update(users)
    .set({ credits: 50_000 })
    .where(inArray(users.id, [f1.user.id, f2.user.id, f3.user.id, f4.user.id]));
  await db.insert(stashItems).values([
    { userId: f2.user.id, weaponMasterId: f2.weapon.id, quantity: 5 },
    { userId: f3.user.id, weaponMasterId: f3.weapon.id, quantity: 5 },
  ]);

  const { raid } = await startRaid(db, f1.user.id, f1.character.id);
  const listing = await createMarketListing(db, f2.user.id, {
    weaponMasterId: f2.weapon.id,
    quantity: 1,
    startingBid: 100,
  });

  try {
    const openedDialogue = await getQuestDialogue(
      db,
      f4.user.id,
      firstMission.id,
    );
    const firstChoiceId =
      openedDialogue.pending.kind === "CHOICE"
        ? openedDialogue.pending.choices[0]!.id
        : undefined;

    const route = pathToNode(firstMission.targetNodeId);
    const twoHop = route.slice(0, Math.min(2, route.length));

    const results = await Promise.allSettled([
      // User 1: 레이드 읽기 + 이동
      getRaidNoiseSignals(db, f1.user.id, f1.character.id),
      getRaidPathRisks(db, f1.user.id, f1.character.id, route.slice(0, 4)),
      getPendingRaidBattle(db, f1.user.id, f1.character.id),
      navigateRaid(db, f1.user.id, f1.character.id, {
        raidId: raid.id,
        expectedVersion: raid.version,
        requestId: randomUUID(),
        path: twoHop,
      }),
      // User 3: 독립 유저 입찰 및 창고 이동
      placeMarketBid(db, f3.user.id, listing.listing.id, { amount: 200 }),
      moveStashItem(db, f3.character.id, {
        direction: "to_backpack",
        weaponMasterId: f3.weapon.id,
        slotIndex: 0,
      }),
      // User 4: 퀘스트 대화 진행 및 읽음 처리
      advanceQuestDialogue(db, f4.user.id, firstMission.id, {
        requestId: randomUUID(),
        expectedSeq: openedDialogue.seq,
        choiceId: firstChoiceId,
      }),
      markQuestDialogueRead(
        db,
        f4.user.id,
        firstMission.id,
        openedDialogue.seq,
      ),
    ]);

    for (const res of results) {
      if (res.status === "rejected") {
        assert.fail(
          `Cross-user operation should not fail with 409/error: ${String(res.reason)}`,
        );
      }
    }
  } finally {
    await db
      .delete(marketListings)
      .where(eq(marketListings.weaponMasterId, f2.weapon.id));
  }
});

test("실제 DB: 동일 경매 매물에 대한 다중 입찰과 마감 정산이 데드락 없이 크레딧·아이템 보존 불변식을 지킨다", async (t) => {
  const seller = await integrationFixture(t, 100);
  const bidderA = await integrationFixture(t, 100);
  const bidderB = await integrationFixture(t, 100);
  const { db } = seller;

  const initialCreditsPerUser = 10_000;
  const totalInitialCredits = initialCreditsPerUser * 3;
  await db
    .update(users)
    .set({ credits: initialCreditsPerUser })
    .where(
      inArray(users.id, [seller.user.id, bidderA.user.id, bidderB.user.id]),
    );
  await db.insert(stashItems).values({
    userId: seller.user.id,
    weaponMasterId: seller.weapon.id,
    quantity: 1,
  });

  const created = await createMarketListing(db, seller.user.id, {
    weaponMasterId: seller.weapon.id,
    quantity: 1,
    startingBid: 100,
  });
  const listingId = created.listing.id;

  try {
    // Bidder A와 Bidder B가 동시에 여러 금액으로 경합 입찰한다.
    const bidResults = await Promise.allSettled([
      placeMarketBid(db, bidderA.user.id, listingId, { amount: 200 }),
      placeMarketBid(db, bidderB.user.id, listingId, { amount: 300 }),
      placeMarketBid(db, bidderA.user.id, listingId, { amount: 500 }),
      placeMarketBid(db, bidderB.user.id, listingId, { amount: 700 }),
    ]);

    // 최소 1건 이상 성공해야 하며, 실패 건은 모두 정상적인 도메인 오류(InventoryError)여야 한다.
    assert.ok(bidResults.some((r) => r.status === "fulfilled"));
    for (const r of bidResults) {
      if (r.status === "rejected") {
        assert.ok(
          r.reason instanceof InventoryError,
          `Unexpected non-domain error: ${String(r.reason)}`,
        );
      }
    }

    // 입찰 중 에스크로(currentBid) 포함 크레딧 총합 불변식 확인
    const listingAfterBids = await db.query.marketListings.findFirst({
      where: eq(marketListings.id, listingId),
    });
    assert.ok(listingAfterBids && listingAfterBids.currentBid !== null);
    const usersAfterBids = await db.query.users.findMany({
      where: inArray(users.id, [
        seller.user.id,
        bidderA.user.id,
        bidderB.user.id,
      ]),
      columns: { id: true, credits: true },
    });
    const sumCreditsBeforeSettle =
      usersAfterBids.reduce((sum, u) => sum + u.credits, 0) +
      listingAfterBids.currentBid;
    assert.equal(sumCreditsBeforeSettle, totalInitialCredits);

    // 경매 마감 시각을 과거로 설정하고 동시 정산을 2회 호출해도 1회만 정산되고 총 크레딧과 아이템(1개)이 보존된다.
    await db
      .update(marketListings)
      .set({ endsAt: new Date(Date.now() - 1000) })
      .where(eq(marketListings.id, listingId));

    const [s1, s2] = await Promise.all([
      settleExpiredAuctions(db, new Date()),
      settleExpiredAuctions(db, new Date()),
    ]);
    assert.equal(s1 + s2, 1);

    const usersAfterSettle = await db.query.users.findMany({
      where: inArray(users.id, [
        seller.user.id,
        bidderA.user.id,
        bidderB.user.id,
      ]),
      columns: { id: true, credits: true },
    });
    assert.equal(
      usersAfterSettle.reduce((sum, u) => sum + u.credits, 0),
      totalInitialCredits,
    );

    const winnerStash = await db.query.stashItems.findMany({
      where: eq(stashItems.weaponMasterId, seller.weapon.id),
    });
    assert.equal(
      winnerStash.reduce((sum, row) => sum + row.quantity, 0),
      1,
    );
  } finally {
    await db
      .delete(marketListings)
      .where(eq(marketListings.weaponMasterId, seller.weapon.id));
    await db
      .delete(stashItems)
      .where(eq(stashItems.weaponMasterId, seller.weapon.id));
    await db
      .delete(characterWeapons)
      .where(eq(characterWeapons.weaponMasterId, seller.weapon.id));
  }
});

test("실제 DB: 만료 경매 50건이 있어도 getMarketState는 정산 쓰기 없이 만료 행을 제외하고 동시 워커가 SKIP LOCKED로 전량 정산한다", async (t) => {
  const fixture = await integrationFixture(t, 100);
  const { db } = fixture;
  const past = new Date(Date.now() - 60_000);
  const expiredCount = 50;

  const inserted = await db
    .insert(marketListings)
    .values(
      Array.from({ length: expiredCount }, () => ({
        sellerUserId: null,
        isNpcSeller: true,
        weaponMasterId: fixture.weapon.id,
        quantity: 1,
        startingBid: 100,
        currentBid: null,
        highestBidderUserId: null,
        bidCount: 0,
        status: "ACTIVE" as const,
        settledByNpc: false,
        endsAt: past,
      })),
    )
    .returning({ id: marketListings.id });
  const insertedIds = new Set(inserted.map((row) => row.id));

  try {
    const state = await getMarketState(db, fixture.user.id);
    // 만료된 50건은 활성 매물 목록에서 제외되어야 하며, 동기 정산되지 않고 ACTIVE 상태로 남아야 한다.
    assert.equal(
      state.listings.some((listing) => insertedIds.has(listing.id)),
      false,
    );

    const stillActive = await db.query.marketListings.findMany({
      where: eq(marketListings.weaponMasterId, fixture.weapon.id),
      columns: { id: true, status: true },
    });
    assert.equal(
      stillActive.filter((row) => row.status === "ACTIVE").length,
      expiredCount,
    );

    // 동시 워커 2개가 SKIP LOCKED로 블로킹 없이 50건을 중복 없이 정산한다.
    const [s1, s2] = await Promise.all([
      settleExpiredAuctions(db, new Date()),
      settleExpiredAuctions(db, new Date()),
    ]);
    assert.equal(s1 + s2, expiredCount);

    const afterSettle = await db.query.marketListings.findMany({
      where: eq(marketListings.weaponMasterId, fixture.weapon.id),
      columns: { id: true, status: true },
    });
    assert.equal(
      afterSettle.filter((row) => row.status === "EXPIRED").length,
      expiredCount,
    );
  } finally {
    await db
      .delete(marketListings)
      .where(eq(marketListings.weaponMasterId, fixture.weapon.id));
  }
});

test("실제 DB: 병렬 settleExpiredAuctions가 동일 판매자·입찰자가 겹치는 다수 경매의 크레딧과 창고 수량을 중복 없이 정확히 합산한다", async (t) => {
  const sellerA = await integrationFixture(t, 100);
  const sellerB = await integrationFixture(t, 100);
  const bidderA = await integrationFixture(t, 100);
  const bidderB = await integrationFixture(t, 100);
  const { db } = sellerA;

  const initialCredits = 1_000;
  await db
    .update(users)
    .set({ credits: initialCredits })
    .where(
      inArray(users.id, [
        sellerA.user.id,
        sellerB.user.id,
        bidderA.user.id,
        bidderB.user.id,
      ]),
    );

  const past = new Date(Date.now() - 60_000);
  const autoBuyPrice = resolveNpcAutoBuyMaxUnitPrice(sellerA.weapon.value);
  const highReturnPrice = autoBuyPrice * 3 + 100;
  // 1) sellerA -> bidderA 낙찰 6건 (각 150크레딧, 수량 2)
  // 2) sellerA -> bidderB 낙찰 6건 (각 200크레딧, 수량 1)
  // 3) sellerB -> bidderA 낙찰 6건 (각 250크레딧, 수량 1)
  // 4) sellerA 무입찰 저가(autoBuyPrice) NPC 자동 매입 4건
  // 5) sellerB 무입찰 고가(highReturnPrice) 유찰 반환 4건 (각 수량 3)
  // 6) NPC 매물 만료 4건
  // 총 30건
  const listingsToInsert = [
    ...Array.from({ length: 6 }, () => ({
      sellerUserId: sellerA.user.id,
      isNpcSeller: false,
      weaponMasterId: sellerA.weapon.id,
      quantity: 2,
      startingBid: 100,
      currentBid: 150,
      highestBidderUserId: bidderA.user.id,
      bidCount: 1,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
    })),
    ...Array.from({ length: 6 }, () => ({
      sellerUserId: sellerA.user.id,
      isNpcSeller: false,
      weaponMasterId: sellerA.weapon.id,
      quantity: 1,
      startingBid: 100,
      currentBid: 200,
      highestBidderUserId: bidderB.user.id,
      bidCount: 1,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
    })),
    ...Array.from({ length: 6 }, () => ({
      sellerUserId: sellerB.user.id,
      isNpcSeller: false,
      weaponMasterId: sellerA.weapon.id,
      quantity: 1,
      startingBid: 100,
      currentBid: 250,
      highestBidderUserId: bidderA.user.id,
      bidCount: 1,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
    })),
    ...Array.from({ length: 4 }, () => ({
      sellerUserId: sellerA.user.id,
      isNpcSeller: false,
      weaponMasterId: sellerA.weapon.id,
      quantity: 1,
      startingBid: autoBuyPrice,
      currentBid: null,
      highestBidderUserId: null,
      bidCount: 0,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
    })),
    ...Array.from({ length: 4 }, () => ({
      sellerUserId: sellerB.user.id,
      isNpcSeller: false,
      weaponMasterId: sellerA.weapon.id,
      quantity: 3,
      startingBid: highReturnPrice,
      currentBid: null,
      highestBidderUserId: null,
      bidCount: 0,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
    })),
    ...Array.from({ length: 4 }, () => ({
      sellerUserId: null,
      isNpcSeller: true,
      weaponMasterId: sellerA.weapon.id,
      quantity: 1,
      startingBid: 100,
      currentBid: null,
      highestBidderUserId: null,
      bidCount: 0,
      status: "ACTIVE" as const,
      settledByNpc: false,
      endsAt: past,
    })),
  ];

  await db.insert(marketListings).values(listingsToInsert);

  try {
    const settled = await settleExpiredAuctions(db, new Date());
    assert.equal(settled, 30);

    // 재호출 시 중복 정산이 발생하지 않아야 한다.
    const secondPass = await settleExpiredAuctions(db, new Date());
    assert.equal(secondPass, 0);

    const userRows = await db.query.users.findMany({
      where: inArray(users.id, [
        sellerA.user.id,
        sellerB.user.id,
        bidderA.user.id,
        bidderB.user.id,
      ]),
      columns: { id: true, credits: true },
    });
    const creditsById = new Map(userRows.map((u) => [u.id, u.credits]));
    // sellerA: initialCredits + 6*150 + 6*200 + 4*autoBuyPrice
    assert.equal(
      creditsById.get(sellerA.user.id),
      initialCredits + 900 + 1200 + 4 * autoBuyPrice,
    );
    // sellerB: 1000 + 6*250 = 2500
    assert.equal(creditsById.get(sellerB.user.id), initialCredits + 1500);
    assert.equal(creditsById.get(bidderA.user.id), initialCredits);
    assert.equal(creditsById.get(bidderB.user.id), initialCredits);

    const stashRows = await db.query.stashItems.findMany({
      where: eq(stashItems.weaponMasterId, sellerA.weapon.id),
    });
    const qtyByUser = new Map<string, number>();
    for (const row of stashRows) {
      qtyByUser.set(
        row.userId,
        (qtyByUser.get(row.userId) ?? 0) + row.quantity,
      );
    }
    // bidderA: 6*2 + 6*1 = 18
    assert.equal(qtyByUser.get(bidderA.user.id), 18);
    // bidderB: 6*1 = 6
    assert.equal(qtyByUser.get(bidderB.user.id), 6);
    // sellerB 유찰 반환: 4*3 = 12
    assert.equal(qtyByUser.get(sellerB.user.id), 12);
    // sellerA: 0
    assert.equal(qtyByUser.get(sellerA.user.id) ?? 0, 0);
  } finally {
    await db
      .delete(marketListings)
      .where(eq(marketListings.weaponMasterId, sellerA.weapon.id));
    await db
      .delete(stashItems)
      .where(eq(stashItems.weaponMasterId, sellerA.weapon.id));
  }
});

test("실제 DB: ensureCatalogWeaponMastersByIds와 ensureCharacterVariantCatalog는 기존 행에 FOR UPDATE 락이 걸려 있어도 블로킹 없이 완료된다", async (t) => {
  const { db } = await integrationFixture(t);
  const sampleItem = ALL_CATALOG_ITEMS[0];
  const sampleVariant = CHARACTER_VARIANT_CATALOG[0];
  assert.ok(sampleItem);
  assert.ok(sampleVariant);

  // 기존 카탈로그 행을 먼저 보장해 런타임 정상 상태를 만든다.
  await ensureCatalogWeaponMastersByIds(db, [sampleItem.id]);
  await ensureCharacterVariantCatalog(db);

  let releaseLock!: () => void;
  let lockAcquired!: () => void;
  const locked = new Promise<void>((resolve) => {
    lockAcquired = resolve;
  });
  const holdGate = new Promise<void>((resolve) => {
    releaseLock = resolve;
  });

  const lockHolder = db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT "id" FROM "WeaponMaster" WHERE "id" = ${sampleItem.id} FOR UPDATE`,
    );
    await tx.execute(
      sql`SELECT "id" FROM "CharacterVariant" WHERE "id" = ${sampleVariant.id} FOR UPDATE`,
    );
    lockAcquired();
    await holdGate;
  });

  try {
    await locked;

    // onConflictDoNothing이면 기존 행에 배타적 락을 요청하지 않아 즉시 완료된다.
    const [weaponCount] = await withTimeout(
      Promise.all([
        ensureCatalogWeaponMastersByIds(db, [sampleItem.id]),
        ensureCharacterVariantCatalog(db),
      ]),
      2500,
      "Non-blocking runtime catalog ensures",
    );
    assert.equal(weaponCount, 1);
  } finally {
    releaseLock();
    await lockHolder;
  }
});

test("실제 DB: 런타임 카탈로그 보장은 기존 행을 덮어쓰지 않고 동기화 함수만 변경 컬럼을 갱신한다", async (t) => {
  const { db } = await integrationFixture(t);
  const sampleItem = ALL_CATALOG_ITEMS[0];
  const sampleVariant = CHARACTER_VARIANT_CATALOG[0];
  assert.ok(sampleItem);
  assert.ok(sampleVariant);

  await ensureCatalogWeaponMastersByIds(db, [sampleItem.id]);
  await ensureCharacterVariantCatalog(db);

  try {
    await db
      .update(weaponMasters)
      .set({ damage: sampleItem.damage + 77 })
      .where(eq(weaponMasters.id, sampleItem.id));
    await db
      .update(characterVariants)
      .set({ maxHp: sampleVariant.stats.maxHp + 55 })
      .where(eq(characterVariants.id, sampleVariant.id));

    // 런타임 보장 함수는 기존 행의 값을 덮어쓰지 않아야 한다.
    await ensureCatalogWeaponMastersByIds(db, [sampleItem.id]);
    await ensureCharacterVariantCatalog(db);

    const weaponAfterEnsure = await db.query.weaponMasters.findFirst({
      where: eq(weaponMasters.id, sampleItem.id),
    });
    const variantAfterEnsure = await db.query.characterVariants.findFirst({
      where: eq(characterVariants.id, sampleVariant.id),
    });
    assert.equal(weaponAfterEnsure?.damage, sampleItem.damage + 77);
    assert.equal(variantAfterEnsure?.maxHp, sampleVariant.stats.maxHp + 55);

    // 배포 동기화 함수는 카탈로그 최신 수치로 덮어써야 한다.
    await upsertCatalogWeaponMasters(db, [sampleItem]);
    await syncCharacterVariantCatalog(db);

    const weaponAfterSync = await db.query.weaponMasters.findFirst({
      where: eq(weaponMasters.id, sampleItem.id),
    });
    const variantAfterSync = await db.query.characterVariants.findFirst({
      where: eq(characterVariants.id, sampleVariant.id),
    });
    assert.equal(weaponAfterSync?.damage, sampleItem.damage);
    assert.equal(variantAfterSync?.maxHp, sampleVariant.stats.maxHp);
  } finally {
    await upsertCatalogWeaponMasters(db, [sampleItem]);
    await syncCharacterVariantCatalog(db);
  }
});

test("실제 DB: navigateRaid는 동일 계정의 lockUsersWithCredits(User FOR NO KEY UPDATE)와 블로킹 없이 병렬 완료되며 중복 requestId는 행 잠금 없이 재응답한다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const { raid } = await startRaid(db, user.id, character.id);

  // 이동 중 전투 사망으로 인한 잠금 승격 변수를 배제해 순수 NAVIGATE 경로를 검증한다.
  await db
    .update(raidSessions)
    .set({
      ghostRoster: {
        tracks: Array.from({ length: gameRules.ghost.trackedCount }, () => ({
          sourceRaidId: randomUUID(),
          characterId: randomUUID(),
          lastTime: 1_000_000,
          recordedThrough: new Date(0).toISOString(),
        })),
        defeatedCharacterIds: [],
        defeatedPatrolIds: patrolsForRaid(raid.id, raid.currentNodeId).map(
          (patrol) => patrol.id,
        ),
      },
    })
    .where(eq(raidSessions.id, raid.id));

  const route = pathToNode(firstMission.targetNodeId);
  assert.ok(route.length >= 2);
  const oneHopPath = route.slice(0, 2);
  const requestId = randomUUID();

  let releaseUserLock!: () => void;
  let userLockAcquired!: () => void;
  const userLocked = new Promise<void>((resolve) => {
    userLockAcquired = resolve;
  });
  const holdUserLock = new Promise<void>((resolve) => {
    releaseUserLock = resolve;
  });

  // 경매장 정산 경로와 동일한 lockUsersWithCredits로 User 행 FOR NO KEY UPDATE 락을 점유한다.
  const userLockHolder = db.transaction(async (tx) => {
    await lockUsersWithCredits(tx, [user.id]);
    userLockAcquired();
    await holdUserLock;
  });

  let navResult!: Awaited<ReturnType<typeof navigateRaid>>;
  try {
    await userLocked;

    // NAVIGATE는 CHARACTER_ONLY 잠금만 사용하므로 User 락 점유 중에도 블로킹 없이 완료되어야 한다.
    navResult = await withTimeout(
      navigateRaid(db, user.id, character.id, {
        raidId: raid.id,
        expectedVersion: raid.version,
        requestId,
        path: oneHopPath,
      }),
      2500,
      "navigateRaid while User FOR NO KEY UPDATE is held",
    );
    assert.equal(navResult.raid.status, "ACTIVE");
    assert.equal(navResult.raid.version, raid.version + 1);
  } finally {
    releaseUserLock();
    await userLockHolder;
  }

  // 이제 User와 Character 행 모두 FOR UPDATE 락이 걸린 상태에서 중복 requestId 재시도를 검증한다.
  let releaseBothLocks!: () => void;
  let bothLocksAcquired!: () => void;
  const bothLocked = new Promise<void>((resolve) => {
    bothLocksAcquired = resolve;
  });
  const holdBothLocks = new Promise<void>((resolve) => {
    releaseBothLocks = resolve;
  });

  const bothLockHolder = db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`,
    );
    await tx.execute(
      sql`SELECT "id" FROM "Character" WHERE "id" = ${character.id} FOR UPDATE`,
    );
    bothLocksAcquired();
    await holdBothLocks;
  });

  try {
    await bothLocked;

    const replayed = await withTimeout(
      navigateRaid(db, user.id, character.id, {
        raidId: raid.id,
        expectedVersion: raid.version,
        requestId,
        path: oneHopPath,
      }),
      2500,
      "duplicate requestId pre-lookup while User+Character locks are held",
    );
    assert.deepEqual(replayed, navResult);

    // 다른 payload(fingerprint 불일치)는 잠금 대기 없이 즉시 409 오류를 반환한다.
    await assert.rejects(
      () =>
        withTimeout(
          navigateRaid(db, user.id, character.id, {
            raidId: raid.id,
            expectedVersion: raid.version,
            requestId,
            path: [oneHopPath[1]!, oneHopPath[0]!],
          }),
          2500,
          "mismatched fingerprint pre-lookup",
        ),
      (error: unknown) =>
        error instanceof InventoryError && error.statusCode === 409,
    );
  } finally {
    releaseBothLocks();
    await bothLockHolder;
  }
});

test("실제 DB: CHARACTER_ONLY 액션에서 DEAD 종료 시 USER_AND_CHARACTER로 승격 재시도해 데드락 없이 정산과 RaidCommand 저장을 완료한다", async (t) => {
  const { db, user, character } = await integrationFixture(t);
  const { raid } = await startRaid(db, user.id, character.id);

  // 1회 전투에서 확실히 사망하도록 캐릭터 HP를 낮추고 초강력 전용 레벨 몬스터를 등록한다.
  const lethalLevel = 99;
  const [lethalWeapon] = await db
    .insert(weaponMasters)
    .values({
      name: `LethalClaw-${randomUUID()}`,
      damage: 5000,
      staminaCost: 1,
      cooldownTicks: 1,
      castTicks: 0,
      weight: 1,
      value: 0,
    })
    .returning();
  assert.ok(lethalWeapon);

  const [lethalMonster] = await db
    .insert(monsterMasters)
    .values({
      name: `LethalBoss-${randomUUID()}`,
      level: lethalLevel,
      hp: 9999,
      maxHp: 9999,
      stamina: 100,
      maxStamina: 100,
      staminaRegen: 20,
    })
    .returning();
  assert.ok(lethalMonster);

  await db.insert(monsterWeapons).values({
    monsterId: lethalMonster.id,
    weaponMasterId: lethalWeapon.id,
    slotIndex: 0,
  });

  await db
    .update(characters)
    .set({ hp: 1 })
    .where(eq(characters.id, character.id));

  const requestId = randomUUID();
  try {
    const battleResult = await fightRaidMonster(
      db,
      user.id,
      character.id,
      {
        raidId: raid.id,
        expectedVersion: raid.version,
        requestId,
      },
      lethalLevel,
    );
    assert.equal(battleResult.playerDied, true);
    assert.equal(battleResult.raid.status, "DEAD");

    const savedCommand = await db.query.raidCommands.findFirst({
      where: eq(raidCommands.requestId, requestId),
    });
    assert.ok(savedCommand);
    assert.equal(savedCommand.raidId, raid.id);
    assert.equal(savedCommand.kind, "BATTLE");
    assert.deepEqual(savedCommand.response, battleResult);
  } finally {
    await db
      .delete(monsterWeapons)
      .where(eq(monsterWeapons.monsterId, lethalMonster.id));
    await db
      .delete(monsterMasters)
      .where(eq(monsterMasters.id, lethalMonster.id));
    await db.delete(weaponMasters).where(eq(weaponMasters.id, lethalWeapon.id));
  }
});

test("실제 DB: 동일 매물에 대한 동시 상회 입찰(>=즉구가)과 즉시 구매 요청은 정확히 1건만 성공하고 나머지는 409를 반환한다", async (t) => {
  const seller = await integrationFixture(t, 100);
  const bidderA = await integrationFixture(t, 100);
  const buyerB = await integrationFixture(t, 100);
  const { db } = seller;

  const initialCreditsPerUser = 10_000;
  const totalInitialCredits = initialCreditsPerUser * 3;
  await db
    .update(users)
    .set({ credits: initialCreditsPerUser })
    .where(
      inArray(users.id, [seller.user.id, bidderA.user.id, buyerB.user.id]),
    );
  await db.insert(stashItems).values({
    userId: seller.user.id,
    weaponMasterId: seller.weapon.id,
    quantity: 2,
  });

  const created = await createMarketListing(db, seller.user.id, {
    weaponMasterId: seller.weapon.id,
    quantity: 2,
    startingBid: 200,
    buyoutPrice: 800,
  });
  const listingId = created.listing.id;

  try {
    // 선행 입찰(300)으로 bidderA를 최고 입찰자로 둔 상태에서 동시 경합을 발생시킨다.
    await placeMarketBid(db, bidderA.user.id, listingId, { amount: 300 });

    const [bidOutcome, buyoutOutcome] = await Promise.allSettled([
      placeMarketBid(db, bidderA.user.id, listingId, { amount: 800 }),
      buyoutMarketListing(db, buyerB.user.id, listingId),
    ]);

    const fulfilledCount = [bidOutcome, buyoutOutcome].filter(
      (r) => r.status === "fulfilled",
    ).length;
    const rejected = [bidOutcome, buyoutOutcome].filter(
      (r): r is PromiseRejectedResult => r.status === "rejected",
    );
    assert.equal(fulfilledCount, 1);
    assert.equal(rejected.length, 1);
    assert.ok(rejected[0]!.reason instanceof InventoryError);
    assert.equal(rejected[0]!.reason.statusCode, 409);

    const listingAfter = await db.query.marketListings.findFirst({
      where: eq(marketListings.id, listingId),
    });
    assert.ok(listingAfter);

    const usersAfter = await db.query.users.findMany({
      where: inArray(users.id, [
        seller.user.id,
        bidderA.user.id,
        buyerB.user.id,
      ]),
      columns: { id: true, credits: true },
    });
    const sumUserCredits = usersAfter.reduce((sum, u) => sum + u.credits, 0);

    if (buyoutOutcome.status === "fulfilled") {
      assert.equal(listingAfter.status, "SOLD");
      assert.equal(sumUserCredits, totalInitialCredits);
      const buyerStash = await db.query.stashItems.findMany({
        where: eq(stashItems.weaponMasterId, seller.weapon.id),
      });
      assert.equal(
        buyerStash.reduce((sum, row) => sum + row.quantity, 0),
        2,
      );
      assert.equal(buyerStash[0]?.userId, buyerB.user.id);
    } else {
      assert.equal(listingAfter.status, "ACTIVE");
      assert.equal(listingAfter.currentBid, 800);
      assert.equal(sumUserCredits + 800, totalInitialCredits);
    }
  } finally {
    await db
      .delete(marketListings)
      .where(eq(marketListings.weaponMasterId, seller.weapon.id));
    await db
      .delete(stashItems)
      .where(eq(stashItems.weaponMasterId, seller.weapon.id));
  }
});

test("실제 DB: 상회 입찰 시 MarketBid 이력이 유지되어 이전 입찰자의 myListings에 wasOutbid=true로 노출된다", async (t) => {
  const seller = await integrationFixture(t, 100);
  const bidderA = await integrationFixture(t, 100);
  const bidderB = await integrationFixture(t, 100);
  const { db } = seller;

  await db
    .update(users)
    .set({ credits: 10_000 })
    .where(
      inArray(users.id, [seller.user.id, bidderA.user.id, bidderB.user.id]),
    );
  await db.insert(stashItems).values({
    userId: seller.user.id,
    weaponMasterId: seller.weapon.id,
    quantity: 1,
  });

  const created = await createMarketListing(db, seller.user.id, {
    weaponMasterId: seller.weapon.id,
    quantity: 1,
    startingBid: 100,
    buyoutPrice: 600,
  });
  const listingId = created.listing.id;

  try {
    await placeMarketBid(db, bidderA.user.id, listingId, { amount: 200 });
    await placeMarketBid(db, bidderB.user.id, listingId, { amount: 350 });

    const bidHistory = await db.query.marketBids.findMany({
      where: eq(marketBids.listingId, listingId),
    });
    assert.equal(bidHistory.length, 2);

    const bidderARow = await db.query.users.findFirst({
      where: eq(users.id, bidderA.user.id),
      columns: { credits: true },
    });
    assert.equal(bidderARow?.credits, 10_000);

    const stateA = await getMarketState(db, bidderA.user.id);
    const listingForA = stateA.myListings.find((l) => l.id === listingId);
    assert.ok(listingForA);
    assert.equal(listingForA.wasOutbid, true);
    assert.equal(listingForA.isHighestBidder, false);

    const stateB = await getMarketState(db, bidderB.user.id);
    const listingForB = stateB.myListings.find((l) => l.id === listingId);
    assert.ok(listingForB);
    assert.equal(listingForB.wasOutbid, false);
    assert.equal(listingForB.isHighestBidder, true);
  } finally {
    await db
      .delete(marketListings)
      .where(eq(marketListings.weaponMasterId, seller.weapon.id));
    await db
      .delete(stashItems)
      .where(eq(stashItems.weaponMasterId, seller.weapon.id));
  }
});

test("실제 DB: NPC 기본 공급 매물 즉시 구매 시 즉시 창고 지급 후 동일 품목이 자동 보충된다", async (t) => {
  const buyer = await integrationFixture(t, 100);
  const { db } = buyer;

  await db
    .update(users)
    .set({ credits: 50_000 })
    .where(eq(users.id, buyer.user.id));

  await ensureNpcBaseSupplyListings(db);
  const stateBefore = await getMarketState(db, buyer.user.id);
  const npcListing = stateBefore.listings.find(
    (l) => l.isNpcSeller && l.buyoutPrice !== null,
  );
  assert.ok(npcListing && npcListing.buyoutPrice !== null);

  const result = await buyoutMarketListing(db, buyer.user.id, npcListing.id);
  assert.equal(result.listing.status, "SOLD");
  assert.equal(result.credits, 50_000 - npcListing.buyoutPrice);

  const boughtRow = await db.query.marketListings.findFirst({
    where: eq(marketListings.id, npcListing.id),
  });
  assert.equal(boughtRow?.status, "SOLD");

  const buyerStash = await db.query.stashItems.findMany({
    where: eq(stashItems.userId, buyer.user.id),
  });
  const deliveredQty = buyerStash
    .filter((row) => row.weaponMasterId === npcListing.weaponMasterId)
    .reduce((sum, row) => sum + row.quantity, 0);
  assert.ok(deliveredQty >= npcListing.quantity);

  await flushNpcBaseSupplyReplenish(db);

  const replenished = await db.query.marketListings.findMany({
    where: eq(marketListings.weaponMasterId, npcListing.weaponMasterId),
  });
  const hasActiveNpcReplacement = replenished.some(
    (row) =>
      row.id !== npcListing.id &&
      row.isNpcSeller &&
      row.status === "ACTIVE" &&
      row.buyoutPrice !== null,
  );
  assert.equal(hasActiveNpcReplacement, true);
});

test("실제 DB: 다수의 동시 NPC 보급 매물 즉시구매는 전역 Advisory Lock을 대기하지 않고 완료되며 병합된 비동기 보충이 누락 품목을 복구한다", async (t) => {
  const buyerA = await integrationFixture(t, 100);
  const buyerB = await integrationFixture(t, 100);
  const buyerC = await integrationFixture(t, 100);
  const { db } = buyerA;

  await db
    .update(users)
    .set({ credits: 50_000 })
    .where(inArray(users.id, [buyerA.user.id, buyerB.user.id, buyerC.user.id]));

  await ensureNpcBaseSupplyListings(db);
  const stateBefore = await getMarketState(db, buyerA.user.id);
  const npcListings = stateBefore.listings
    .filter((l) => l.isNpcSeller && l.buyoutPrice !== null)
    .slice(0, 3);
  assert.equal(npcListings.length, 3);

  // 별도 트랜잭션이 전역 NPC 보충 Advisory Lock을 점유한 상태에서도 즉시구매는 블로킹 없이 완료되어야 한다.
  let releaseAdvisoryLock!: () => void;
  let advisoryLockAcquired!: () => void;
  const advisoryLockAcquiredPromise = new Promise<void>((resolve) => {
    advisoryLockAcquired = resolve;
  });
  const advisoryLockHold = new Promise<void>((resolve) => {
    releaseAdvisoryLock = resolve;
  });

  const lockHolder = db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext('market:npc-base-supply'))`,
    );
    advisoryLockAcquired();
    await advisoryLockHold;
  });

  await advisoryLockAcquiredPromise;

  const buyers = [buyerA.user.id, buyerB.user.id, buyerC.user.id];
  try {
    const results = await Promise.all(
      npcListings.map((listing, index) =>
        buyoutMarketListing(db, buyers[index]!, listing.id),
      ),
    );
    for (const res of results) {
      assert.equal(res.status, "success");
      assert.equal(res.listing.status, "SOLD");
    }
  } finally {
    releaseAdvisoryLock();
    await lockHolder;
  }

  await flushNpcBaseSupplyReplenish(db);

  for (const bought of npcListings) {
    const rows = await db.query.marketListings.findMany({
      where: eq(marketListings.weaponMasterId, bought.weaponMasterId),
    });
    const hasReplacement = rows.some(
      (row) =>
        row.id !== bought.id &&
        row.isNpcSeller &&
        row.status === "ACTIVE" &&
        row.buyoutPrice !== null,
    );
    assert.equal(
      hasReplacement,
      true,
      `품목(${bought.weaponMasterId})의 비동기 NPC 보충 매물이 생성되어야 한다`,
    );
  }
});

test("실제 DB: 일괄 즉시 판매는 수량 부족 품목이 섞여 있으면 전체 롤백하고 정상 요청은 원자적으로 정산한다", async (t) => {
  const f1 = await integrationFixture(t, 100);
  const f2 = await integrationFixture(t, 100);
  const { db } = f1;

  await db
    .update(users)
    .set({ credits: 1_000 })
    .where(eq(users.id, f1.user.id));
  await db.insert(stashItems).values([
    { userId: f1.user.id, weaponMasterId: f1.weapon.id, quantity: 3 },
    { userId: f1.user.id, weaponMasterId: f2.weapon.id, quantity: 2 },
  ]);

  // 1) 두 번째 품목 수량 부족 -> 전체 롤백 검증
  await assert.rejects(
    () =>
      instantSellMarketItemsBulk(db, f1.user.id, {
        items: [
          { weaponMasterId: f1.weapon.id, quantity: 2 },
          { weaponMasterId: f2.weapon.id, quantity: 5 },
        ],
      }),
    (error: unknown) =>
      error instanceof InventoryError && error.statusCode === 400,
  );

  const userAfterRollback = await db.query.users.findFirst({
    where: eq(users.id, f1.user.id),
    columns: { credits: true },
  });
  assert.equal(userAfterRollback?.credits, 1_000);

  const stashAfterRollback = await db.query.stashItems.findMany({
    where: eq(stashItems.userId, f1.user.id),
  });
  const qtyA = stashAfterRollback
    .filter((row) => row.weaponMasterId === f1.weapon.id)
    .reduce((sum, row) => sum + row.quantity, 0);
  const qtyB = stashAfterRollback
    .filter((row) => row.weaponMasterId === f2.weapon.id)
    .reduce((sum, row) => sum + row.quantity, 0);
  assert.equal(qtyA, 3);
  assert.equal(qtyB, 2);

  // 2) 중복 ID 포함 정상 일괄 판매 -> 원자적 차감 및 크레딧 지급 검증
  const result = await instantSellMarketItemsBulk(db, f1.user.id, {
    items: [
      { weaponMasterId: f1.weapon.id, quantity: 1 },
      { weaponMasterId: f1.weapon.id, quantity: 1 },
      { weaponMasterId: f2.weapon.id, quantity: 2 },
    ],
  });
  assert.equal(result.soldItems.length, 2);
  assert.equal(result.credits, 1_000 + result.totalPrice);
  assert.ok(result.totalPrice > 0);

  const stashAfterSuccess = await db.query.stashItems.findMany({
    where: eq(stashItems.userId, f1.user.id),
  });
  const remainingA = stashAfterSuccess
    .filter((row) => row.weaponMasterId === f1.weapon.id)
    .reduce((sum, row) => sum + row.quantity, 0);
  const remainingB = stashAfterSuccess
    .filter((row) => row.weaponMasterId === f2.weapon.id)
    .reduce((sum, row) => sum + row.quantity, 0);
  assert.equal(remainingA, 1);
  assert.equal(remainingB, 0);
});

test("실제 DB: 동시 expireRaidBattles 워커는 FOR UPDATE SKIP LOCKED로 잠긴 세션을 건너뛰고 중복 없이 만료 전투를 분담 정산한다", async (t) => {
  const { db, weapon, monsterIds } = await integrationFixture(t);
  await db
    .update(weaponMasters)
    .set({ damage: 5 })
    .where(eq(weaponMasters.id, weapon.id));

  const [weakMonster] = await db
    .insert(monsterMasters)
    .values({
      name: `SkipLockedMob-${randomUUID()}`,
      level: 997,
      hp: 40,
      maxHp: 40,
      stamina: 100,
      maxStamina: 100,
      staminaRegen: 0,
    })
    .returning();
  assert.ok(weakMonster);
  monsterIds.push(weakMonster.id);
  await db.insert(monsterWeapons).values({
    monsterId: weakMonster.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });

  const extraUserIds: string[] = [];
  const createPendingSession = async () => {
    const [extraUser] = await db
      .insert(users)
      .values({
        email: `skip-locked-${randomUUID()}@example.test`,
        nickname: "SkipLocked",
      })
      .returning();
    assert.ok(extraUser);
    extraUserIds.push(extraUser.id);
    const [char] = await db
      .insert(characters)
      .values({ userId: extraUser.id, hp: 100, maxHp: 100 })
      .returning();
    assert.ok(char);
    const { raid } = await startRaid(db, extraUser.id, char.id);
    const opening = await fightRaidMonster(
      db,
      extraUser.id,
      char.id,
      {
        raidId: raid.id,
        expectedVersion: raid.version,
        requestId: randomUUID(),
      },
      weakMonster.level,
    );
    assert.ok(opening.retreat);
    const saved = await db.query.raidSessions.findFirst({
      where: eq(raidSessions.id, raid.id),
    });
    assert.ok(saved?.pendingRetreat && !saved.pendingRetreat.resolution);
    return {
      extraUser,
      char,
      raidId: raid.id,
      versionBefore: saved.version,
      pendingRetreat: saved.pendingRetreat,
    };
  };

  try {
    // 모든 대기 전투를 미래 마감 상태로 먼저 생성한 뒤, 한꺼번에 만료 처리한다.
    const sessions = [];
    for (let i = 0; i < 8; i++) {
      sessions.push(await createPendingSession());
    }

    const now = Date.now();
    await Promise.all(
      sessions.map((session, i) =>
        db
          .update(raidSessions)
          .set({
            pendingRetreat: {
              ...session.pendingRetreat,
              ready: true,
              deadline: now - (10 - i) * 1_000,
            },
          })
          .where(eq(raidSessions.id, session.raidId)),
      ),
    );

    // 가장 이른 마감 세션 1건을 별도 트랜잭션이 FOR UPDATE로 점유해 SKIP LOCKED 비블로킹 건너뛰기를 검증한다.
    const lockedSession = sessions[0]!;
    const unlockedSessions = sessions.slice(1);

    let releaseRowLock!: () => void;
    let rowLockAcquired!: () => void;
    const rowLocked = new Promise<void>((resolve) => {
      rowLockAcquired = resolve;
    });
    const holdRowLock = new Promise<void>((resolve) => {
      releaseRowLock = resolve;
    });

    const lockHolder = db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT "id" FROM "RaidSession" WHERE "id" = ${lockedSession.raidId} FOR UPDATE`,
      );
      rowLockAcquired();
      await holdRowLock;
    });

    try {
      await rowLocked;

      // 두 개의 동시 expireRaidBattles 호출이 잠긴 1건에서 대기하지 않고 나머지 7건을 중복 없이 분담 정산한다.
      await withTimeout(
        Promise.all([expireRaidBattles(db), expireRaidBattles(db)]),
        5_000,
        "Concurrent expireRaidBattles with SKIP LOCKED",
      );

      const lockedRow = await db.query.raidSessions.findFirst({
        where: eq(raidSessions.id, lockedSession.raidId),
      });
      assert.equal(lockedRow?.pendingRetreat?.resolution, undefined);

      const unlockedRows = await db.query.raidSessions.findMany({
        where: inArray(
          raidSessions.id,
          unlockedSessions.map((s) => s.raidId),
        ),
      });
      assert.equal(unlockedRows.length, unlockedSessions.length);
      for (const s of unlockedSessions) {
        const row = unlockedRows.find((r) => r.id === s.raidId);
        assert.ok(row);
        assert.equal(row.pendingRetreat?.resolution?.decision, "CONTINUE");
        assert.equal(
          row.version,
          s.versionBefore + 1,
          "각 만료 세션은 정확히 1회만 버전이 증가해 중복 정산되지 않아야 한다",
        );
      }
    } finally {
      releaseRowLock();
      await lockHolder;
    }

    // 락 해제 후 claimExpiredRaidSession으로 직접 선점 및 expireRaidBattles 정산이 완료된다.
    const claimedAfterRelease = await db.transaction((tx) =>
      claimExpiredRaidSession(tx, Date.now()),
    );
    assert.ok(claimedAfterRelease);
    await expireRaidBattles(db);
    const finalLockedRow = await db.query.raidSessions.findFirst({
      where: eq(raidSessions.id, lockedSession.raidId),
    });
    assert.equal(
      finalLockedRow?.pendingRetreat?.resolution?.decision,
      "CONTINUE",
    );
    assert.equal(finalLockedRow?.version, lockedSession.versionBefore + 1);
  } finally {
    if (extraUserIds.length > 0) {
      const extraChars = await db.query.characters.findMany({
        where: inArray(characters.userId, extraUserIds),
        columns: { id: true },
      });
      const extraCharIds = extraChars.map((c) => c.id);
      if (extraCharIds.length > 0) {
        await db
          .delete(raidInventoryItems)
          .where(inArray(raidInventoryItems.characterId, extraCharIds));
        await db
          .delete(characterWeapons)
          .where(inArray(characterWeapons.characterId, extraCharIds));
      }
      await db
        .delete(stashItems)
        .where(inArray(stashItems.userId, extraUserIds));
      await db
        .delete(characters)
        .where(inArray(characters.userId, extraUserIds));
      await db.delete(users).where(inArray(users.id, extraUserIds));
    }
  }
});

test("실제 DB: 생존 decideRaidBattle(CONTINUE)과 expireRaidBattles는 동일 계정의 User FOR NO KEY UPDATE 락과 블로킹 없이 병행 완료된다", async (t) => {
  const { db, user, character, weapon } = await integrationFixture(t);
  // 플레이어 무기(10~15 dmg) vs 몬스터(HP 50, 스태미나 60, 무기 20~30 dmg / 소모 30, 재생 0):
  // 1~2틱에 몬스터가 정확히 2회 공격해 40~60 피해로 퇴각 게이지 100%를 항상 달성하고,
  // 몬스터는 스태미나 고갈 후 플레이어에게 항상 처치되어 생존 승리가 결정론적으로 보장된다.
  await db
    .update(weaponMasters)
    .set({ damage: 10, staminaCost: 1, cooldownTicks: 1, castTicks: 0 })
    .where(eq(weaponMasters.id, weapon.id));
  await db.insert(characterWeapons).values({
    characterId: character.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });

  const [monsterWeapon] = await db
    .insert(weaponMasters)
    .values({
      name: `SurviveMobClaw-${randomUUID()}`,
      damage: 20,
      staminaCost: 30,
      cooldownTicks: 1,
      castTicks: 0,
      weight: 1,
      value: 0,
    })
    .returning();
  assert.ok(monsterWeapon);

  const [weakMonster] = await db
    .insert(monsterMasters)
    .values({
      name: `SurviveMob-${randomUUID()}`,
      level: 996,
      hp: 50,
      maxHp: 50,
      stamina: 60,
      maxStamina: 60,
      staminaRegen: 0,
    })
    .returning();
  assert.ok(weakMonster);
  await db.insert(monsterWeapons).values({
    monsterId: weakMonster.id,
    weaponMasterId: monsterWeapon.id,
    slotIndex: 0,
  });

  try {
    const { raid } = await startRaid(db, user.id, character.id);

    // 1) 생존 CONTINUE가 User FOR NO KEY UPDATE 락 점유 중에도 블로킹 없이 완료되는지 검증
    const openingContinue = await fightRaidMonster(
      db,
      user.id,
      character.id,
      {
        raidId: raid.id,
        expectedVersion: raid.version,
        requestId: randomUUID(),
      },
      weakMonster.level,
    );
    assert.ok(openingContinue.retreat);
    await decideRaidBattle(
      db,
      user.id,
      character.id,
      raid.id,
      openingContinue.retreat.battleId,
      "OPEN",
    );

    let releaseUserLock1!: () => void;
    let userLockAcquired1!: () => void;
    const userLocked1 = new Promise<void>((resolve) => {
      userLockAcquired1 = resolve;
    });
    const holdUserLock1 = new Promise<void>((resolve) => {
      releaseUserLock1 = resolve;
    });

    const userLockHolder1 = db.transaction(async (tx) => {
      await lockUsersWithCredits(tx, [user.id]);
      userLockAcquired1();
      await holdUserLock1;
    });

    let continueRaidVersion = raid.version;
    try {
      await userLocked1;

      const continueRes = await withTimeout(
        decideRaidBattle(
          db,
          user.id,
          character.id,
          raid.id,
          openingContinue.retreat.battleId,
          "CONTINUE",
        ),
        2_500,
        "Surviving CONTINUE while User FOR NO KEY UPDATE is held",
      );
      assert.ok("resolution" in continueRes && continueRes.resolution);
      assert.equal(continueRes.resolution.decision, "CONTINUE");
      assert.equal(continueRes.resolution.raid.status, "ACTIVE");
      continueRaidVersion = continueRes.resolution.raid.version;
    } finally {
      releaseUserLock1();
      await userLockHolder1;
    }

    // 두 번째 전투도 최대 체력에서 시작해 생존·퇴각 게이지 100% 조건을 결정론적으로 유지한다.
    await db
      .update(characters)
      .set({ hp: 100 })
      .where(eq(characters.id, character.id));

    // 2) 생존 EXPIRE(expireRaidBattles)도 User FOR NO KEY UPDATE 락 점유 중 블로킹 없이 완료되는지 검증
    const openingExpire = await fightRaidMonster(
      db,
      user.id,
      character.id,
      {
        raidId: raid.id,
        expectedVersion: continueRaidVersion,
        requestId: randomUUID(),
      },
      weakMonster.level,
    );
    assert.ok(openingExpire.retreat);
    const savedExpire = await db.query.raidSessions.findFirst({
      where: eq(raidSessions.id, raid.id),
    });
    assert.ok(
      savedExpire?.pendingRetreat && !savedExpire.pendingRetreat.resolution,
    );
    assert.equal(savedExpire.pendingRetreat.fullLog.playerDied, false);
    await db
      .update(raidSessions)
      .set({
        pendingRetreat: {
          ...savedExpire.pendingRetreat,
          ready: true,
          deadline: Date.now() - 5_000,
        },
      })
      .where(eq(raidSessions.id, raid.id));

    let releaseUserLock2!: () => void;
    let userLockAcquired2!: () => void;
    const userLocked2 = new Promise<void>((resolve) => {
      userLockAcquired2 = resolve;
    });
    const holdUserLock2 = new Promise<void>((resolve) => {
      releaseUserLock2 = resolve;
    });

    const userLockHolder2 = db.transaction(async (tx) => {
      await lockUsersWithCredits(tx, [user.id]);
      userLockAcquired2();
      await holdUserLock2;
    });

    try {
      await userLocked2;

      await withTimeout(
        expireRaidBattles(db),
        2_500,
        "Surviving expireRaidBattles while User FOR NO KEY UPDATE is held",
      );

      const settledExpireRow = await db.query.raidSessions.findFirst({
        where: eq(raidSessions.id, raid.id),
      });
      assert.equal(settledExpireRow?.status, "ACTIVE");
      assert.equal(
        settledExpireRow?.pendingRetreat?.resolution?.decision,
        "CONTINUE",
      );
    } finally {
      releaseUserLock2();
      await userLockHolder2;
    }
  } finally {
    await db
      .delete(monsterWeapons)
      .where(eq(monsterWeapons.monsterId, weakMonster.id));
    await db
      .delete(monsterMasters)
      .where(eq(monsterMasters.id, weakMonster.id));
    await db
      .delete(weaponMasters)
      .where(eq(weaponMasters.id, monsterWeapon.id));
  }
});

test("실제 DB: expireRaidBattles는 임무 회수 승리 세션에서 USER_AND_CHARACTER로 승격해 questProgresses를 RECOVERED로 갱신한다", async (t) => {
  const { db, user, character, weapon } = await integrationFixture(t);
  // 플레이어 무기(10~15 dmg) vs 몬스터(HP 50, 스태미나 60, 무기 20~30 dmg / 소모 30, 재생 0):
  // 치명타 여부와 무관하게 2틱 내 퇴각 게이지 100% 도달 후 플레이어가 항상 생존 승리한다.
  await db
    .update(weaponMasters)
    .set({ damage: 10, staminaCost: 1, cooldownTicks: 1, castTicks: 0 })
    .where(eq(weaponMasters.id, weapon.id));
  await db.insert(characterWeapons).values({
    characterId: character.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });

  // 첫 번째 임무를 ACTIVE 상태로 초기화한다.
  await getQuestDialogue(db, user.id, firstMission.id);
  await db
    .update(questProgresses)
    .set({ status: "ACTIVE" })
    .where(eq(questProgresses.userId, user.id));

  const [missionMobWeapon] = await db
    .insert(weaponMasters)
    .values({
      name: `MissionMobClaw-${randomUUID()}`,
      damage: 20,
      staminaCost: 30,
      cooldownTicks: 1,
      castTicks: 0,
      weight: 1,
      value: 0,
    })
    .returning();
  assert.ok(missionMobWeapon);

  const [missionMob] = await db
    .insert(monsterMasters)
    .values({
      name: `MissionMob-${randomUUID()}`,
      level: 995,
      hp: 50,
      maxHp: 50,
      stamina: 60,
      maxStamina: 60,
      staminaRegen: 0,
    })
    .returning();
  assert.ok(missionMob);
  await db.insert(monsterWeapons).values({
    monsterId: missionMob.id,
    weaponMasterId: missionMobWeapon.id,
    slotIndex: 0,
  });

  try {
    const { raid } = await startRaid(db, user.id, character.id);
    const opening = await fightRaidMonster(
      db,
      user.id,
      character.id,
      {
        raidId: raid.id,
        expectedVersion: raid.version,
        requestId: randomUUID(),
      },
      missionMob.level,
    );
    assert.ok(opening.retreat);
    const saved = await db.query.raidSessions.findFirst({
      where: eq(raidSessions.id, raid.id),
    });
    assert.ok(saved?.pendingRetreat && !saved.pendingRetreat.resolution);
    assert.equal(saved.pendingRetreat.fullLog.result.winnerTeamId, "TeamA");

    await db
      .update(raidSessions)
      .set({
        pendingRetreat: {
          ...saved.pendingRetreat,
          ready: true,
          missionEncounter: true,
          missionQuestId: firstMission.id,
          deadline: Date.now() - 5_000,
        },
      })
      .where(eq(raidSessions.id, raid.id));

    await expireRaidBattles(db);

    const settledRaid = await db.query.raidSessions.findFirst({
      where: eq(raidSessions.id, raid.id),
    });
    assert.equal(settledRaid?.status, "ACTIVE");
    assert.equal(settledRaid?.pendingRetreat?.resolution?.decision, "CONTINUE");
    assert.equal(settledRaid?.encounterTravel?.missionRecovered, true);

    const questRow = await db.query.questProgresses.findFirst({
      where: eq(questProgresses.userId, user.id),
    });
    assert.equal(questRow?.status, "RECOVERED");
    assert.equal(questRow?.recoveredRaidId, raid.id);
  } finally {
    await db
      .delete(monsterWeapons)
      .where(eq(monsterWeapons.monsterId, missionMob.id));
    await db.delete(monsterMasters).where(eq(monsterMasters.id, missionMob.id));
    await db
      .delete(weaponMasters)
      .where(eq(weaponMasters.id, missionMobWeapon.id));
  }
});
