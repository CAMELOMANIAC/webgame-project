import { ALL_CATALOG_ITEMS, CHARACTER_VARIANT_CATALOG } from "@webgame/types";
import { syncCharacterVariantCatalog } from "../services/characters";
import { upsertCatalogWeaponMasters } from "./catalogWeapons";
import { closeDb, createDatabase } from "./index";

const db = createDatabase();

/**
 * ALL_CATALOG_ITEMS와 CHARACTER_VARIANT_CATALOG를 비파괴적으로(upsert) 동기화합니다.
 * 기존 유저/캐릭터/인벤토리 데이터는 유지됩니다.
 */
async function main() {
  const syncedCount = await upsertCatalogWeaponMasters(db, ALL_CATALOG_ITEMS);

  await syncCharacterVariantCatalog(db);

  console.log(
    `Synced ${syncedCount} catalog items and ${CHARACTER_VARIANT_CATALOG.length} character variants.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await closeDb(db);
  });
