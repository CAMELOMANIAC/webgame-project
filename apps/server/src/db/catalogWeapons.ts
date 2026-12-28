import { type CatalogWeaponMaster, getCatalogItemById } from "@webgame/types";
import { sql } from "drizzle-orm";
import type { DbOrTx } from "../db";
import { weaponMasters } from "./schema";

export function toWeaponMasterInsertRow(
  item: CatalogWeaponMaster,
): typeof weaponMasters.$inferInsert {
  return {
    id: item.id,
    name: item.name,
    damage: item.damage,
    staminaCost: item.staminaCost,
    cooldownTicks: item.cooldownTicks,
    castTicks: item.castTicks,
    weight: item.weight,
    value: item.value,
    description: item.description,
    iconKey: item.iconKey,
    effect: item.effect,
  };
}

export async function upsertCatalogWeaponMasters(
  dbOrTx: DbOrTx,
  items: readonly CatalogWeaponMaster[],
): Promise<number> {
  if (items.length === 0) {
    return 0;
  }

  const rows = items.map(toWeaponMasterInsertRow);
  await dbOrTx
    .insert(weaponMasters)
    .values(rows)
    .onConflictDoUpdate({
      target: weaponMasters.id,
      set: {
        name: sql`excluded."name"`,
        damage: sql`excluded."damage"`,
        staminaCost: sql`excluded."staminaCost"`,
        cooldownTicks: sql`excluded."cooldownTicks"`,
        castTicks: sql`excluded."castTicks"`,
        weight: sql`excluded."weight"`,
        value: sql`excluded."value"`,
        description: sql`excluded."description"`,
        iconKey: sql`excluded."iconKey"`,
        effect: sql`excluded."effect"`,
      },
    });

  return rows.length;
}

export async function ensureCatalogWeaponMastersByIds(
  dbOrTx: DbOrTx,
  itemIds: readonly string[],
): Promise<number> {
  const itemsById = new Map<string, CatalogWeaponMaster>();
  for (const id of itemIds) {
    const item = getCatalogItemById(id);
    if (item && !itemsById.has(item.id)) {
      itemsById.set(item.id, item);
    }
  }

  if (itemsById.size === 0) {
    return 0;
  }

  const rows = [...itemsById.values()]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(toWeaponMasterInsertRow);

  await dbOrTx
    .insert(weaponMasters)
    .values(rows)
    .onConflictDoNothing({ target: weaponMasters.id });

  return rows.length;
}
