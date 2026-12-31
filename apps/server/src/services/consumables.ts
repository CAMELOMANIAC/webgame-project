import type {
  ConsumableEffect,
  FoodBuffEffect,
  WeaponEffect,
} from "@webgame/types";
import { and, eq, sql } from "drizzle-orm";
import {
  type Character,
  characters,
  raidInventoryItems,
  stashItems,
  type TransactionClient,
} from "../db";

export type ConsumableSource =
  | { source: "backpack"; slotIndex: number }
  | { source: "stash"; weaponMasterId: string };

export type ConsumableCharacterState = Pick<
  Character,
  "id" | "hp" | "maxHp" | "fatigue" | "maxFatigue" | "weight" | "activeFoodBuff"
>;

export interface ExecuteConsumableOptions {
  userId: string;
  character: ConsumableCharacterState;
  source: ConsumableSource;
  calculateWeight: (
    tx: TransactionClient,
    characterId: string,
  ) => Promise<number>;
  createError: (message: string) => Error;
  extraCharacterUpdate?: (
    consumable: ConsumableEffect,
  ) => Partial<typeof characters.$inferInsert>;
}

export interface ExecuteConsumableResult {
  consumable: ConsumableEffect;
  hp: number;
  fatigue: number;
  weight: number;
  activeFoodBuff: FoodBuffEffect | null;
}

export async function executeConsumableInTransaction(
  tx: TransactionClient,
  options: ExecuteConsumableOptions,
): Promise<ExecuteConsumableResult> {
  const {
    userId,
    character,
    source,
    calculateWeight,
    createError,
    extraCharacterUpdate,
  } = options;

  let itemId: string;
  let quantity: number;
  let master: { id: string; name: string; effect: unknown };

  if (source.source === "backpack") {
    const row = await tx.query.raidInventoryItems.findFirst({
      where: and(
        eq(raidInventoryItems.characterId, character.id),
        eq(raidInventoryItems.slotIndex, source.slotIndex),
      ),
      with: { weaponMaster: true },
    });
    if (!row) {
      throw createError("Item not found in backpack");
    }
    itemId = row.id;
    quantity = row.quantity;
    master = row.weaponMaster;
  } else {
    const row = await tx.query.stashItems.findFirst({
      where: and(
        eq(stashItems.userId, userId),
        eq(stashItems.weaponMasterId, source.weaponMasterId),
      ),
      with: { weaponMaster: true },
    });
    if (!row) {
      throw createError("Item not found in stash");
    }
    itemId = row.id;
    quantity = row.quantity;
    master = row.weaponMaster;
  }

  const effect = master.effect as WeaponEffect | null;
  const consumable = effect?.consumable;
  if (!consumable) {
    throw createError("Item is not consumable");
  }

  if (source.source === "backpack") {
    if (quantity > 1) {
      await tx
        .update(raidInventoryItems)
        .set({ quantity: sql`${raidInventoryItems.quantity} - 1` })
        .where(eq(raidInventoryItems.id, itemId));
    } else {
      await tx
        .delete(raidInventoryItems)
        .where(eq(raidInventoryItems.id, itemId));
    }
  } else if (quantity > 1) {
    await tx
      .update(stashItems)
      .set({ quantity: sql`${stashItems.quantity} - 1` })
      .where(eq(stashItems.id, itemId));
  } else {
    await tx.delete(stashItems).where(eq(stashItems.id, itemId));
  }

  const nextHp = Math.min(
    character.maxHp,
    character.hp + (consumable.hpRestore ?? 0),
  );
  const nextFatigue = Math.min(
    character.maxFatigue,
    character.fatigue + (consumable.fatigueRestore ?? 0),
  );
  const nextBuff: FoodBuffEffect | undefined =
    consumable.category === "FOOD" && consumable.buff
      ? { id: master.id, name: master.name, ...consumable.buff }
      : undefined;
  const nextWeight =
    source.source === "backpack"
      ? await calculateWeight(tx, character.id)
      : character.weight;
  const extraFields = extraCharacterUpdate?.(consumable);

  await tx
    .update(characters)
    .set({
      hp: nextHp,
      fatigue: nextFatigue,
      weight: nextWeight,
      ...extraFields,
      ...(nextBuff !== undefined ? { activeFoodBuff: nextBuff } : {}),
    })
    .where(eq(characters.id, character.id));

  return {
    consumable,
    hp: nextHp,
    fatigue: nextFatigue,
    weight: nextWeight,
    activeFoodBuff:
      nextBuff !== undefined ? nextBuff : (character.activeFoodBuff ?? null),
  };
}
