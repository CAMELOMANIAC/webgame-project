/**
 * 전역 락 순서 규약:
 * User (FOR NO KEY UPDATE) → Character (FOR UPDATE) → MarketListing (FOR UPDATE),
 * 각 테이블 내에서는 기본 키(PK) 오름차순으로 잠근다.
 */
import { and, asc, eq, isNotNull, lte, notInArray, sql } from "drizzle-orm";
import { marketListings, raidSessions, type TransactionClient } from "../db";

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function uniqueSortedIds(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort(compareIds);
}

function extractRows(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) {
    return result as Record<string, unknown>[];
  }
  const rows = (result as { rows?: unknown[] } | null | undefined)?.rows;
  return Array.isArray(rows) ? (rows as Record<string, unknown>[]) : [];
}

function sqlTextArray(values: readonly string[]) {
  return sql`ARRAY[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::text[]`;
}

export type LockedMarketListing = typeof marketListings.$inferSelect;

/**
 * 전역 락 순서(1단계): User 행을 기본 키 오름차순으로 FOR NO KEY UPDATE 잠근다.
 * User 행의 PK/유니크 키를 변경하거나 삭제하지 않으므로 FOR NO KEY UPDATE를 사용해
 * 다른 User 갱신·잠금과는 완전히 직렬화하면서도 자식 테이블(GhostSnapshot 등) INSERT의
 * 외래키 검증(FOR KEY SHARE)이 User 잠금에 블로킹되거나 데드락이 발생하지 않도록 한다.
 */
export async function lockUsers(
  tx: TransactionClient,
  userIds: readonly string[],
): Promise<void> {
  const sorted = uniqueSortedIds(userIds);
  if (sorted.length === 0) {
    return;
  }
  await tx.execute(
    sql`SELECT "id" FROM "User" WHERE "id" = ANY(${sqlTextArray(sorted)}) ORDER BY "id" COLLATE "C" ASC FOR NO KEY UPDATE`,
  );
}

export async function lockUser(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`,
  );
}

export async function lockUserWithCredits(
  tx: TransactionClient,
  userId: string,
): Promise<{ id: string; credits: number } | null> {
  const result = await tx.execute(
    sql`SELECT "id", "credits" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`,
  );
  const row = extractRows(result)[0];
  if (!row || typeof row.id !== "string") {
    return null;
  }
  const credits = Number(row.credits ?? 0);
  return {
    id: row.id,
    credits: Number.isFinite(credits) ? Math.max(0, Math.floor(credits)) : 0,
  };
}

export async function lockUserWithStoryState(
  tx: TransactionClient,
  userId: string,
): Promise<{ id: string; credits: number; storyTier: number } | null> {
  const result = await tx.execute(
    sql`SELECT "id", "credits", "storyTier" FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`,
  );
  const row = extractRows(result)[0];
  if (!row || typeof row.id !== "string") {
    return null;
  }
  const credits = Number(row.credits ?? 0);
  const storyTier = Number(row.storyTier ?? 0);
  return {
    id: row.id,
    credits: Number.isFinite(credits) ? Math.max(0, Math.floor(credits)) : 0,
    storyTier: Number.isFinite(storyTier)
      ? Math.max(0, Math.floor(storyTier))
      : 0,
  };
}

export async function lockUsersWithCredits(
  tx: TransactionClient,
  userIds: readonly string[],
): Promise<Map<string, number>> {
  const sorted = uniqueSortedIds(userIds);
  const creditsByUser = new Map<string, number>();
  if (sorted.length === 0) {
    return creditsByUser;
  }
  const result = await tx.execute(
    sql`SELECT "id", "credits" FROM "User" WHERE "id" = ANY(${sqlTextArray(sorted)}) ORDER BY "id" COLLATE "C" ASC FOR NO KEY UPDATE`,
  );
  for (const row of extractRows(result)) {
    if (typeof row.id !== "string") {
      continue;
    }
    const credits = Number(row.credits ?? 0);
    creditsByUser.set(
      row.id,
      Number.isFinite(credits) ? Math.max(0, Math.floor(credits)) : 0,
    );
  }
  return creditsByUser;
}

/**
 * 전역 락 순서(2단계): Character 행을 기본 키 오름차순으로 FOR UPDATE 잠근다.
 */
export async function lockCharacters(
  tx: TransactionClient,
  characterIds: readonly string[],
): Promise<void> {
  const sorted = uniqueSortedIds(characterIds);
  if (sorted.length === 0) {
    return;
  }
  await tx.execute(
    sql`SELECT "id" FROM "Character" WHERE "id" = ANY(${sqlTextArray(sorted)}) ORDER BY "id" COLLATE "C" ASC FOR UPDATE`,
  );
}

export async function lockCharacter(
  tx: TransactionClient,
  characterId: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT "id" FROM "Character" WHERE "id" = ${characterId} FOR UPDATE`,
  );
}

/**
 * 계정이 소유한 모든 Character 행을 기본 키 오름차순으로 FOR UPDATE 잠근다.
 * 호출 전 반드시 lockUser(tx, userId)로 User 행을 먼저 잠가야 한다.
 */
export async function lockUserCharacters(
  tx: TransactionClient,
  userId: string,
): Promise<void> {
  await tx.execute(
    sql`SELECT "id" FROM "Character" WHERE "userId" = ${userId} ORDER BY "id" COLLATE "C" ASC FOR UPDATE`,
  );
}

/**
 * 전역 락 순서(3단계): MarketListing 행을 기본 키 오름차순으로 FOR UPDATE 잠근다.
 */
export async function lockMarketListings(
  tx: TransactionClient,
  listingIds: readonly string[],
): Promise<string[]> {
  const sorted = uniqueSortedIds(listingIds);
  if (sorted.length === 0) {
    return [];
  }
  const result = await tx.execute(
    sql`SELECT "id" FROM "MarketListing" WHERE "id" = ANY(${sqlTextArray(sorted)}) ORDER BY "id" COLLATE "C" ASC FOR UPDATE`,
  );
  const lockedIds: string[] = [];
  for (const row of extractRows(result)) {
    if (typeof row.id === "string") {
      lockedIds.push(row.id);
    }
  }
  return lockedIds;
}

export async function lockMarketListing(
  tx: TransactionClient,
  listingId: string,
): Promise<LockedMarketListing | null> {
  const rows = await tx
    .select()
    .from(marketListings)
    .where(eq(marketListings.id, listingId))
    .limit(1)
    .for("update");
  return rows[0] ?? null;
}

/**
 * 만료된 활성 경매 매물 1건을 FOR UPDATE SKIP LOCKED로 선점한다.
 * 다른 워커가 이미 잠근 행은 블로킹 없이 건너뛴다.
 */
export async function claimExpiredMarketListing(
  tx: TransactionClient,
  now: Date,
): Promise<LockedMarketListing | null> {
  const rows = await tx
    .select()
    .from(marketListings)
    .where(
      and(eq(marketListings.status, "ACTIVE"), lte(marketListings.endsAt, now)),
    )
    .orderBy(asc(marketListings.endsAt), asc(marketListings.id))
    .limit(1)
    .for("update", { skipLocked: true });
  return rows[0] ?? null;
}

/**
 * 만료된 미정산 활성 레이드 세션 1건을 FOR UPDATE SKIP LOCKED로 선점한다.
 * 기존 부분 인덱스 RaidSession_active_pendingRetreat_deadline_idx 조건을 사용하며,
 * 다른 워커나 플레이어 요청이 이미 잠근 행은 블로킹 없이 건너뛴다.
 */
export async function claimExpiredRaidSession(
  tx: TransactionClient,
  nowMs: number,
  excludeIds?: readonly string[],
): Promise<string | null> {
  const conditions = [
    eq(raidSessions.status, "ACTIVE"),
    isNotNull(raidSessions.pendingRetreat),
    sql`${raidSessions.pendingRetreat}->'resolution' IS NULL`,
    sql`((${raidSessions.pendingRetreat}->>'deadline')::bigint) <= ${nowMs}`,
  ];
  if (excludeIds && excludeIds.length > 0) {
    conditions.push(notInArray(raidSessions.id, [...excludeIds]));
  }
  const rows = await tx
    .select({ id: raidSessions.id })
    .from(raidSessions)
    .where(and(...conditions))
    .orderBy(asc(sql`((${raidSessions.pendingRetreat}->>'deadline')::bigint)`))
    .limit(1)
    .for("update", { skipLocked: true });
  return rows[0]?.id ?? null;
}
