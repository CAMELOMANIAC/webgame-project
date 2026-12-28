import { randomUUID } from "node:crypto";
import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import type {
  BuildingEventState,
  CharacterGeneProfile,
  FoodBuffEffect,
  PendingLootItem,
  WeaponEffect,
} from "@webgame/types";
import type {
  FlagValue,
  ItemGrant,
  StoredChoiceRecord,
  StoredDialogueEntry,
  StoredPresentedChoices,
} from "../logic/questDialogue";
import type { PendingRetreat } from "../logic/retreat";

export const raidStatusEnum = pgEnum("RaidStatus", [
  "ACTIVE",
  "EXTRACTED",
  "DEAD",
]);
export const questStatusEnum = pgEnum("QuestStatus", [
  "ACTIVE",
  "RECOVERED",
  "READY",
  "COMPLETE",
  "OFFERED",
  "LOCKED",
]);
export const questOutcomeEnum = pgEnum("QuestOutcome", [
  "COMPLETE",
  "DECLINED",
  "FAILED",
]);
export const marketListingStatusEnum = pgEnum("MarketListingStatus", [
  "ACTIVE",
  "SOLD",
  "EXPIRED",
  "CANCELLED",
]);

export type RaidStatus = (typeof raidStatusEnum.enumValues)[number];
export type QuestStatus = (typeof questStatusEnum.enumValues)[number];
export type MarketListingStatusDb =
  (typeof marketListingStatusEnum.enumValues)[number];

export const users = pgTable(
  "User",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    email: text("email").notNull(),
    nickname: text("nickname").notNull(),
    createdAt: timestamp("createdAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    selectedCharacterId: text("selectedCharacterId").references(
      (): AnyPgColumn => characters.id,
      { onDelete: "set null", onUpdate: "cascade" },
    ),
    storyTier: integer("storyTier").notNull().default(0),
    credits: integer("credits").notNull().default(0),
  },
  (table) => [uniqueIndex("User_email_key").on(table.email)],
);

export const characterDefinitions = pgTable("CharacterDefinition", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
});

export const characterVariants = pgTable("CharacterVariant", {
  id: text("id").primaryKey(),
  definitionId: text("definitionId")
    .notNull()
    .references(() => characterDefinitions.id, {
      onDelete: "restrict",
      onUpdate: "cascade",
    }),
  maxHp: integer("maxHp").notNull().default(100),
  maxStamina: integer("maxStamina").notNull().default(100),
  staminaRegen: integer("staminaRegen").notNull().default(10),
  maxFatigue: integer("maxFatigue").notNull().default(100),
  maxWeight: integer("maxWeight").notNull().default(50),
});

export const characters = pgTable(
  "Character",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    variantId: text("variantId")
      .notNull()
      .default("legacy-origin")
      .references(() => characterVariants.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    displayName: text("displayName"),
    createdAt: timestamp("createdAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
    hp: integer("hp").notNull().default(100),
    maxHp: integer("maxHp").notNull().default(100),
    stamina: integer("stamina").notNull().default(100),
    maxStamina: integer("maxStamina").notNull().default(100),
    staminaRegen: integer("staminaRegen").notNull().default(10),
    fatigue: integer("fatigue").notNull().default(100),
    maxFatigue: integer("maxFatigue").notNull().default(100),
    weight: integer("weight").notNull().default(0),
    maxWeight: integer("maxWeight").notNull().default(50),
    time: integer("time").notNull().default(0),
    isRaiding: boolean("isRaiding").notNull().default(false),
    currentNodeId: integer("currentNodeId").notNull().default(0),
    returnedAt: timestamp("returnedAt", { precision: 3, mode: "date" }),
    activeFoodBuff: jsonb("activeFoodBuff").$type<FoodBuffEffect | null>(),
    geneProfile: jsonb("geneProfile").$type<CharacterGeneProfile | null>(),
    activeRaidId: text("activeRaidId").references(
      (): AnyPgColumn => raidSessions.id,
      { onDelete: "set null", onUpdate: "cascade" },
    ),
  },
  (table) => [
    uniqueIndex("Character_activeRaidId_key").on(table.activeRaidId),
    index("Character_userId_createdAt_idx").on(table.userId, table.createdAt),
  ],
);

export const weaponMasters = pgTable("WeaponMaster", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => randomUUID()),
  name: text("name").notNull(),
  damage: integer("damage").notNull(),
  staminaCost: integer("staminaCost").notNull(),
  cooldownTicks: integer("cooldownTicks").notNull(),
  castTicks: integer("castTicks").notNull(),
  weight: integer("weight").notNull(),
  value: integer("value").notNull(),
  description: text("description"),
  iconKey: text("iconKey").notNull().default("WEAPON"),
  effect: jsonb("effect").$type<WeaponEffect | null>(),
});

export const characterWeapons = pgTable(
  "CharacterWeapon",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    characterId: text("characterId")
      .notNull()
      .references(() => characters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    weaponMasterId: text("weaponMasterId")
      .notNull()
      .references(() => weaponMasters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    slotIndex: integer("slotIndex").notNull(),
  },
  (table) => [
    uniqueIndex("CharacterWeapon_characterId_slotIndex_key").on(
      table.characterId,
      table.slotIndex,
    ),
  ],
);

export const raidInventoryItems = pgTable(
  "RaidInventoryItem",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    characterId: text("characterId")
      .notNull()
      .references(() => characters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    weaponMasterId: text("weaponMasterId")
      .notNull()
      .references(() => weaponMasters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    quantity: integer("quantity").notNull().default(1),
    slotIndex: integer("slotIndex").notNull(),
  },
  (table) => [
    uniqueIndex("RaidInventoryItem_characterId_slotIndex_key").on(
      table.characterId,
      table.slotIndex,
    ),
  ],
);

export const monsterMasters = pgTable("MonsterMaster", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => randomUUID()),
  name: text("name").notNull(),
  hp: integer("hp").notNull(),
  maxHp: integer("maxHp").notNull(),
  stamina: integer("stamina").notNull(),
  maxStamina: integer("maxStamina").notNull(),
  staminaRegen: integer("staminaRegen").notNull(),
  level: integer("level").notNull().default(1),
});

export const monsterWeapons = pgTable(
  "MonsterWeapon",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    monsterId: text("monsterId")
      .notNull()
      .references(() => monsterMasters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    weaponMasterId: text("weaponMasterId")
      .notNull()
      .references(() => weaponMasters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    slotIndex: integer("slotIndex").notNull(),
  },
  (table) => [index("MonsterWeapon_monsterId_idx").on(table.monsterId)],
);

export const stashItems = pgTable(
  "StashItem",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    weaponMasterId: text("weaponMasterId")
      .notNull()
      .references(() => weaponMasters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    quantity: integer("quantity").notNull().default(1),
  },
  (table) => [
    index("StashItem_userId_weaponMasterId_idx").on(
      table.userId,
      table.weaponMasterId,
    ),
  ],
);

export const raidSessions = pgTable(
  "RaidSession",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    characterId: text("characterId")
      .notNull()
      .references(() => characters.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    status: raidStatusEnum("status").notNull().default("ACTIVE"),
    version: integer("version").notNull().default(0),
    entryNodeId: integer("entryNodeId").notNull().default(0),
    currentNodeId: integer("currentNodeId").notNull().default(0),
    time: integer("time").notNull().default(0),
    currentBuildingId: integer("currentBuildingId"),
    pendingRetreat: jsonb("pendingRetreat").$type<PendingRetreat>(),
    // 이전 거리 기반 판정으로 저장된 탐사 데이터를 보존한다.
    encounterTravel: jsonb("encounterTravel").$type<{
      visitedEdges: string[];
      remainingDistance: number;
      lootedBuildingIds?: number[];
      districtLootCounts?: Record<string, number>;
      usedCraftBuildingIds?: number[];
      buildingEvents?: Record<string, BuildingEventState>;
      completedEventIds?: string[];
      pendingLoot?: PendingLootItem[];
      searchableBuildingIds?: number[];
      discoveredBuildingIds?: number[];
      scannedNodeIds?: number[];
      combatRecords?: import("@webgame/types").RaidCombatRecord[];
      missionRecovered?: boolean;
      settlementSummary?: import("@webgame/types").RaidSettlementSummary;
    }>(),
    ghostRoster: jsonb("ghostRoster").$type<{
      tracks: {
        sourceRaidId: string;
        characterId: string;
        lastTime: number;
        recordedThrough: string;
      }[];
      defeatedCharacterIds: string[];
      defeatedPatrolIds?: string[];
    }>(),
    startedAt: timestamp("startedAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
    mapVersion: text("mapVersion").notNull().default("seopo-prototype-1"),
    endedAt: timestamp("endedAt", { precision: 3, mode: "date" }),
  },
  (table) => [
    index("RaidSession_characterId_startedAt_idx").on(
      table.characterId,
      table.startedAt,
    ),
    index("RaidSession_ended_characterId_endedAt_startedAt_idx")
      .on(table.characterId, table.endedAt, table.startedAt)
      .where(sql`${table.status} IN ('EXTRACTED', 'DEAD')`),
    index("RaidSession_active_pendingRetreat_deadline_idx")
      .on(sql`((${table.pendingRetreat}->>'deadline')::bigint)`)
      .where(
        sql`${table.status} = 'ACTIVE' AND ${table.pendingRetreat} IS NOT NULL AND ${table.pendingRetreat}->'resolution' IS NULL`,
      ),
  ],
);

export const raidCommands = pgTable(
  "RaidCommand",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    raidId: text("raidId")
      .notNull()
      .references(() => raidSessions.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    requestId: text("requestId").notNull(),
    kind: text("kind").notNull(),
    fingerprint: text("fingerprint").notNull(),
    response: jsonb("response").notNull(),
    createdAt: timestamp("createdAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("RaidCommand_raidId_requestId_key").on(
      table.raidId,
      table.requestId,
    ),
  ],
);

export const ghostSnapshots = pgTable(
  "GhostSnapshot",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    nodeId: text("nodeId").notNull(),
    time: integer("time").notNull().default(0),
    hp: integer("hp").notNull(),
    maxHp: integer("maxHp").notNull(),
    stamina: integer("stamina").notNull(),
    maxStamina: integer("maxStamina").notNull(),
    staminaRegen: integer("staminaRegen").notNull(),
    weight: integer("weight").notNull(),
    maxWeight: integer("maxWeight").notNull(),
    createdAt: timestamp("createdAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
    raidId: text("raidId").references(() => raidSessions.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    characterId: text("characterId").references(() => characters.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    rulesVersion: integer("rulesVersion").notNull().default(0),
    mapVersion: text("mapVersion").notNull().default("seopo-prototype-1"),
    combatant: jsonb("combatant"),
    variantId: text("variantId"),
  },
  (table) => [
    uniqueIndex("GhostSnapshot_raidId_time_nodeId_key").on(
      table.raidId,
      table.time,
      table.nodeId,
    ),
    index("GhostSnapshot_nodeId_rulesVersion_time_createdAt_idx").on(
      table.nodeId,
      table.rulesVersion,
      table.time,
      table.createdAt,
    ),
    index("GhostSnapshot_time_rulesVersion_mapVersion_createdAt_idx").on(
      table.time,
      table.rulesVersion,
      table.mapVersion,
      table.createdAt,
    ),
    index("GhostSnapshot_rulesVersion_mapVersion_createdAt_time_idx").on(
      table.rulesVersion,
      table.mapVersion,
      table.createdAt,
      table.time,
    ),
  ],
);

export const ghostWeapons = pgTable(
  "GhostWeapon",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    snapshotId: text("snapshotId")
      .notNull()
      .references(() => ghostSnapshots.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    weaponMasterId: text("weaponMasterId")
      .notNull()
      .references(() => weaponMasters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    slotIndex: integer("slotIndex").notNull(),
  },
  (table) => [index("GhostWeapon_snapshotId_idx").on(table.snapshotId)],
);

export const raidGhostEncounters = pgTable(
  "RaidGhostEncounter",
  {
    raidId: text("raidId")
      .notNull()
      .references(() => raidSessions.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    snapshotId: text("snapshotId")
      .notNull()
      .references(() => ghostSnapshots.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    createdAt: timestamp("createdAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "RaidGhostEncounter_pkey",
      columns: [table.raidId, table.snapshotId],
    }),
  ],
);

export const questProgresses = pgTable(
  "QuestProgress",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    questId: text("questId").notNull(),
    definitionVersion: integer("definitionVersion").notNull().default(1),
    status: questStatusEnum("status").notNull().default("ACTIVE"),
    recoveredRaidId: text("recoveredRaidId").references(() => raidSessions.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    acceptedAt: timestamp("acceptedAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    completedAt: timestamp("completedAt", { precision: 3, mode: "date" }),
    objectiveId: text("objectiveId"),
    dialogueNodeId: text("dialogueNodeId"),
    dialogueSeq: integer("dialogueSeq").notNull().default(0),
    readSeq: integer("readSeq").notNull().default(0),
    transcript: jsonb("transcript")
      .$type<StoredDialogueEntry[]>()
      .notNull()
      .default([]),
    choiceHistory: jsonb("choiceHistory")
      .$type<StoredChoiceRecord[]>()
      .notNull()
      .default([]),
    presentedChoices: jsonb("presentedChoices").$type<StoredPresentedChoices>(),
    outcome: questOutcomeEnum("outcome"),
    lastRequestId: text("lastRequestId"),
    lastRequestFingerprint: text("lastRequestFingerprint"),
  },
  (table) => [
    primaryKey({
      name: "QuestProgress_pkey",
      columns: [table.userId, table.questId],
    }),
  ],
);

export const storyFlags = pgTable(
  "StoryFlag",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade", onUpdate: "cascade" }),
    key: text("key").notNull(),
    value: jsonb("value").$type<FlagValue>().notNull(),
    sourceQuestId: text("sourceQuestId"),
    setAt: timestamp("setAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ name: "StoryFlag_pkey", columns: [table.userId, table.key] }),
  ],
);

export const storyDisclosures = pgTable(
  "StoryDisclosure",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade", onUpdate: "cascade" }),
    kind: text("kind").$type<"RECORD" | "CONTACT">().notNull(),
    refId: text("refId").notNull(),
    sourceQuestId: text("sourceQuestId"),
    disclosedAt: timestamp("disclosedAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({
      name: "StoryDisclosure_pkey",
      columns: [table.userId, table.kind, table.refId],
    }),
  ],
);

/** 탐사 중에 생긴 임무 지급. 탐사가 끝날 때 창고·잔액으로 한 번만 지급한다. */
export const questDeliveries = pgTable(
  "QuestDelivery",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade", onUpdate: "cascade" }),
    questId: text("questId").notNull(),
    raidId: text("raidId").notNull(),
    items: jsonb("items").$type<ItemGrant[]>().notNull().default([]),
    credits: integer("credits").notNull().default(0),
    createdAt: timestamp("createdAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
    deliveredAt: timestamp("deliveredAt", { precision: 3, mode: "date" }),
  },
  (table) => [index("QuestDelivery_raidId_idx").on(table.raidId)],
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  stash: many(stashItems),
  snapshots: many(ghostSnapshots),
  characters: many(characters, { relationName: "OwnedCharacters" }),
  selectedCharacter: one(characters, {
    fields: [users.selectedCharacterId],
    references: [characters.id],
    relationName: "SelectedCharacter",
  }),
  quests: many(questProgresses),
}));

export const characterDefinitionsRelations = relations(
  characterDefinitions,
  ({ many }) => ({
    variants: many(characterVariants),
  }),
);

export const characterVariantsRelations = relations(
  characterVariants,
  ({ one, many }) => ({
    definition: one(characterDefinitions, {
      fields: [characterVariants.definitionId],
      references: [characterDefinitions.id],
    }),
    characters: many(characters),
  }),
);

export const charactersRelations = relations(characters, ({ one, many }) => ({
  user: one(users, {
    fields: [characters.userId],
    references: [users.id],
    relationName: "OwnedCharacters",
  }),
  selectedBy: many(users, { relationName: "SelectedCharacter" }),
  variant: one(characterVariants, {
    fields: [characters.variantId],
    references: [characterVariants.id],
  }),
  activeRaid: one(raidSessions, {
    fields: [characters.activeRaidId],
    references: [raidSessions.id],
    relationName: "ActiveRaid",
  }),
  raids: many(raidSessions, { relationName: "CharacterRaids" }),
  weapons: many(characterWeapons),
  inventory: many(raidInventoryItems),
  snapshots: many(ghostSnapshots),
}));

export const weaponMastersRelations = relations(weaponMasters, ({ many }) => ({
  stashItems: many(stashItems),
  ghostWeapons: many(ghostWeapons),
  charWeapons: many(characterWeapons),
  raidInventory: many(raidInventoryItems),
  monsterWeapons: many(monsterWeapons),
}));

export const characterWeaponsRelations = relations(
  characterWeapons,
  ({ one }) => ({
    character: one(characters, {
      fields: [characterWeapons.characterId],
      references: [characters.id],
    }),
    weaponMaster: one(weaponMasters, {
      fields: [characterWeapons.weaponMasterId],
      references: [weaponMasters.id],
    }),
  }),
);

export const raidInventoryItemsRelations = relations(
  raidInventoryItems,
  ({ one }) => ({
    character: one(characters, {
      fields: [raidInventoryItems.characterId],
      references: [characters.id],
    }),
    weaponMaster: one(weaponMasters, {
      fields: [raidInventoryItems.weaponMasterId],
      references: [weaponMasters.id],
    }),
  }),
);

export const monsterMastersRelations = relations(
  monsterMasters,
  ({ many }) => ({
    weapons: many(monsterWeapons),
  }),
);

export const monsterWeaponsRelations = relations(monsterWeapons, ({ one }) => ({
  monster: one(monsterMasters, {
    fields: [monsterWeapons.monsterId],
    references: [monsterMasters.id],
  }),
  weaponMaster: one(weaponMasters, {
    fields: [monsterWeapons.weaponMasterId],
    references: [weaponMasters.id],
  }),
}));

export const stashItemsRelations = relations(stashItems, ({ one }) => ({
  user: one(users, {
    fields: [stashItems.userId],
    references: [users.id],
  }),
  weaponMaster: one(weaponMasters, {
    fields: [stashItems.weaponMasterId],
    references: [weaponMasters.id],
  }),
}));

export const raidSessionsRelations = relations(
  raidSessions,
  ({ one, many }) => ({
    character: one(characters, {
      fields: [raidSessions.characterId],
      references: [characters.id],
      relationName: "CharacterRaids",
    }),
    activeCharacter: one(characters, {
      fields: [raidSessions.id],
      references: [characters.activeRaidId],
      relationName: "ActiveRaid",
    }),
    commands: many(raidCommands),
    snapshots: many(ghostSnapshots),
    ghostEncounters: many(raidGhostEncounters),
    recoveredQuests: many(questProgresses),
  }),
);

export const raidCommandsRelations = relations(raidCommands, ({ one }) => ({
  raid: one(raidSessions, {
    fields: [raidCommands.raidId],
    references: [raidSessions.id],
  }),
}));

export const ghostSnapshotsRelations = relations(
  ghostSnapshots,
  ({ one, many }) => ({
    user: one(users, {
      fields: [ghostSnapshots.userId],
      references: [users.id],
    }),
    raid: one(raidSessions, {
      fields: [ghostSnapshots.raidId],
      references: [raidSessions.id],
    }),
    character: one(characters, {
      fields: [ghostSnapshots.characterId],
      references: [characters.id],
    }),
    weapons: many(ghostWeapons),
    encounters: many(raidGhostEncounters),
  }),
);

export const ghostWeaponsRelations = relations(ghostWeapons, ({ one }) => ({
  snapshot: one(ghostSnapshots, {
    fields: [ghostWeapons.snapshotId],
    references: [ghostSnapshots.id],
  }),
  weaponMaster: one(weaponMasters, {
    fields: [ghostWeapons.weaponMasterId],
    references: [weaponMasters.id],
  }),
}));

export const raidGhostEncountersRelations = relations(
  raidGhostEncounters,
  ({ one }) => ({
    raid: one(raidSessions, {
      fields: [raidGhostEncounters.raidId],
      references: [raidSessions.id],
    }),
    snapshot: one(ghostSnapshots, {
      fields: [raidGhostEncounters.snapshotId],
      references: [ghostSnapshots.id],
    }),
  }),
);

export const questProgressesRelations = relations(
  questProgresses,
  ({ one }) => ({
    user: one(users, {
      fields: [questProgresses.userId],
      references: [users.id],
    }),
    recoveredRaid: one(raidSessions, {
      fields: [questProgresses.recoveredRaidId],
      references: [raidSessions.id],
    }),
  }),
);

export const marketListings = pgTable(
  "MarketListing",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    sellerUserId: text("sellerUserId").references(() => users.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    isNpcSeller: boolean("isNpcSeller").notNull().default(false),
    weaponMasterId: text("weaponMasterId")
      .notNull()
      .references(() => weaponMasters.id, {
        onDelete: "restrict",
        onUpdate: "cascade",
      }),
    quantity: integer("quantity").notNull().default(1),
    startingBid: integer("startingBid").notNull(),
    buyoutPrice: integer("buyoutPrice"),
    currentBid: integer("currentBid"),
    highestBidderUserId: text("highestBidderUserId").references(
      () => users.id,
      {
        onDelete: "set null",
        onUpdate: "cascade",
      },
    ),
    bidCount: integer("bidCount").notNull().default(0),
    status: marketListingStatusEnum("status").notNull().default("ACTIVE"),
    settledByNpc: boolean("settledByNpc").notNull().default(false),
    endsAt: timestamp("endsAt", { precision: 3, mode: "date" }).notNull(),
    createdAt: timestamp("createdAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updatedAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("MarketListing_status_endsAt_idx").on(table.status, table.endsAt),
    index("MarketListing_weaponMasterId_status_idx").on(
      table.weaponMasterId,
      table.status,
    ),
    index("MarketListing_sellerUserId_status_idx").on(
      table.sellerUserId,
      table.status,
    ),
    index("MarketListing_highestBidderUserId_status_idx").on(
      table.highestBidderUserId,
      table.status,
    ),
    index("MarketListing_sellerUserId_updatedAt_idx").on(
      table.sellerUserId,
      table.updatedAt,
    ),
    index("MarketListing_highestBidderUserId_updatedAt_idx").on(
      table.highestBidderUserId,
      table.updatedAt,
    ),
  ],
);

export const marketListingsRelations = relations(
  marketListings,
  ({ one, many }) => ({
    seller: one(users, {
      fields: [marketListings.sellerUserId],
      references: [users.id],
      relationName: "marketListingSeller",
    }),
    highestBidder: one(users, {
      fields: [marketListings.highestBidderUserId],
      references: [users.id],
      relationName: "marketListingBidder",
    }),
    weaponMaster: one(weaponMasters, {
      fields: [marketListings.weaponMasterId],
      references: [weaponMasters.id],
    }),
    bids: many(marketBids),
  }),
);

export const marketBids = pgTable(
  "MarketBid",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => randomUUID()),
    listingId: text("listingId")
      .notNull()
      .references(() => marketListings.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    bidderUserId: text("bidderUserId")
      .notNull()
      .references(() => users.id, {
        onDelete: "cascade",
        onUpdate: "cascade",
      }),
    amount: integer("amount").notNull(),
    createdAt: timestamp("createdAt", { precision: 3, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("MarketBid_bidderUserId_createdAt_idx").on(
      table.bidderUserId,
      table.createdAt,
    ),
    index("MarketBid_listingId_createdAt_idx").on(
      table.listingId,
      table.createdAt,
    ),
  ],
);

export const marketBidsRelations = relations(marketBids, ({ one }) => ({
  listing: one(marketListings, {
    fields: [marketBids.listingId],
    references: [marketListings.id],
  }),
  bidder: one(users, {
    fields: [marketBids.bidderUserId],
    references: [users.id],
  }),
}));

// Row Types
export type User = typeof users.$inferSelect;
export type CharacterDefinition = typeof characterDefinitions.$inferSelect;
export type CharacterVariant = typeof characterVariants.$inferSelect;
export type Character = typeof characters.$inferSelect;
export type CharacterWeapon = typeof characterWeapons.$inferSelect;
export type RaidInventoryItem = typeof raidInventoryItems.$inferSelect;
export type WeaponMaster = typeof weaponMasters.$inferSelect;
export type MonsterMaster = typeof monsterMasters.$inferSelect;
export type MonsterWeapon = typeof monsterWeapons.$inferSelect;
export type StashItem = typeof stashItems.$inferSelect;
export type GhostSnapshot = typeof ghostSnapshots.$inferSelect;
export type GhostWeapon = typeof ghostWeapons.$inferSelect;
export type RaidSession = typeof raidSessions.$inferSelect;
export type RaidCommand = typeof raidCommands.$inferSelect;
export type RaidGhostEncounter = typeof raidGhostEncounters.$inferSelect;
export type QuestProgress = typeof questProgresses.$inferSelect;
export type StoryFlag = typeof storyFlags.$inferSelect;
export type StoryDisclosure = typeof storyDisclosures.$inferSelect;
export type QuestDelivery = typeof questDeliveries.$inferSelect;
export type QuestOutcomeDb = (typeof questOutcomeEnum.enumValues)[number];
export type MarketListing = typeof marketListings.$inferSelect;
export type MarketBid = typeof marketBids.$inferSelect;
