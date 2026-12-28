import {
  ALL_CATALOG_ITEMS,
  type AdvanceQuestDialogueRequest,
  type DialogueEntry,
  type MissionStatus,
  type QuestDialoguePending,
  type QuestDialogueView,
  type QuestOutcome,
} from "@webgame/types";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import {
  characters,
  type DbOrTx,
  type QuestProgress,
  questDeliveries,
  questProgresses,
  raidSessions,
  stashItems,
  storyDisclosures,
  storyFlags,
  type TransactionClient,
  users,
  weaponMasters,
} from "../db";
import {
  defaultChoice,
  type DialogueChoice,
  type DialogueLine,
  type DialogueNode,
  type DialogueState,
  type Effect,
  type FlagValue,
  getNode,
  isMissionUnlocked,
  presentChoices,
  runToStop,
  type StoredDialogueEntry,
  type StoredSpeaker,
} from "../logic/questDialogue";
import {
  getMissionDefinitionById,
  getStoryContactById,
  getStoryRecordById,
  MISSION_CHAIN,
  type MissionDefinition,
} from "../logic/story";
import {
  InventoryError,
  mergeManyIntoStash,
  removeManyFromStash,
} from "./inventory";
import { lockUserWithStoryState } from "./locks";

type Tx = DbOrTx;
type DialogueContextKind = "BASE" | "RAID";

const CATALOG_BY_ID = new Map(ALL_CATALOG_ITEMS.map((item) => [item.id, item]));

export interface PlayContext {
  kind: DialogueContextKind;
  raidId: string | null;
}

export interface QuestTranscriptSummary {
  unreadCount: number;
  lastMessagePreview: string | null;
  latestUnreadNpcEntry: StoredDialogueEntry | null;
}

/** transcript 본문을 제외하고 저널 요약 필드만 포함한 퀘스트 진행 요약 행. */
export type QuestProgressSummary = Omit<QuestProgress, "transcript"> &
  QuestTranscriptSummary;

/** 단일 트랜잭션 내에서 공유되는 계정 대화 상태 스냅샷. 트랜잭션 외부로 캐시하지 않는다. */
export interface DialogueTxContext {
  userId: string;
  userFound: boolean;
  credits: number;
  storyTier: number;
  flags: Map<string, FlagValue>;
  /** 모든 퀘스트의 메타데이터 + 저널 요약(transcript 제외). */
  questRows: Map<string, QuestProgressSummary>;
  /** 전체 transcript가 로드된 대상 퀘스트 행. */
  fullQuestRows: Map<string, QuestProgress>;
  stash: Map<string, number>;
}

/** 작업 중인 진행 행. 변경을 모았다가 `persist`로 한 번에 저장한다. */
interface Working {
  def: MissionDefinition;
  row: QuestProgress;
  dirty: boolean;
}

export function summarizeQuestTranscript(
  row: Pick<QuestProgress, "transcript" | "dialogueSeq" | "readSeq">,
): QuestTranscriptSummary {
  const checkUnread = row.dialogueSeq > row.readSeq;
  let unreadCount = 0;
  let lastMessagePreview: string | null = null;
  let latestUnreadNpcEntry: StoredDialogueEntry | null = null;

  for (let i = row.transcript.length - 1; i >= 0; i -= 1) {
    const entry = row.transcript[i];
    if (!entry) continue;
    if (lastMessagePreview === null && entry.speaker.kind !== "SYSTEM") {
      lastMessagePreview = entry.text;
    }
    if (checkUnread && entry.seq > row.readSeq) {
      unreadCount += 1;
      if (latestUnreadNpcEntry === null && entry.speaker.kind === "NPC") {
        latestUnreadNpcEntry = entry;
      }
    }
  }

  return {
    unreadCount,
    lastMessagePreview,
    latestUnreadNpcEntry,
  };
}

export function toQuestProgressSummary(
  row: QuestProgress,
): QuestProgressSummary {
  return {
    userId: row.userId,
    questId: row.questId,
    definitionVersion: row.definitionVersion,
    status: row.status,
    recoveredRaidId: row.recoveredRaidId,
    acceptedAt: row.acceptedAt,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt,
    objectiveId: row.objectiveId,
    dialogueNodeId: row.dialogueNodeId,
    dialogueSeq: row.dialogueSeq,
    readSeq: row.readSeq,
    choiceHistory: row.choiceHistory,
    presentedChoices: row.presentedChoices,
    outcome: row.outcome,
    lastRequestId: row.lastRequestId,
    lastRequestFingerprint: row.lastRequestFingerprint,
    ...summarizeQuestTranscript(row),
  };
}

function syncTxStateQuestRow(
  txState: DialogueTxContext | undefined,
  row: QuestProgress,
) {
  if (!txState) return;
  txState.fullQuestRows.set(row.questId, row);
  txState.questRows.set(row.questId, toQuestProgressSummary(row));
}

const QUEST_SUMMARY_SELECT_BASE = {
  userId: questProgresses.userId,
  questId: questProgresses.questId,
  definitionVersion: questProgresses.definitionVersion,
  status: questProgresses.status,
  recoveredRaidId: questProgresses.recoveredRaidId,
  acceptedAt: questProgresses.acceptedAt,
  updatedAt: questProgresses.updatedAt,
  completedAt: questProgresses.completedAt,
  objectiveId: questProgresses.objectiveId,
  dialogueNodeId: questProgresses.dialogueNodeId,
  dialogueSeq: questProgresses.dialogueSeq,
  readSeq: questProgresses.readSeq,
  choiceHistory: questProgresses.choiceHistory,
  presentedChoices: questProgresses.presentedChoices,
  outcome: questProgresses.outcome,
  lastRequestId: questProgresses.lastRequestId,
  lastRequestFingerprint: questProgresses.lastRequestFingerprint,
  unreadCount: sql<number>`CASE
    WHEN ${questProgresses.dialogueSeq} <= ${questProgresses.readSeq} THEN 0
    ELSE COALESCE((
      SELECT COUNT(*)::int
      FROM jsonb_array_elements(${questProgresses.transcript}) AS elem
      WHERE (elem->>'seq')::int > ${questProgresses.readSeq}
    ), 0)
  END`,
  lastMessagePreview: sql<string | null>`(
    SELECT elem->>'text'
    FROM jsonb_array_elements(${questProgresses.transcript}) WITH ORDINALITY AS t(elem, ord)
    WHERE elem->'speaker'->>'kind' IS DISTINCT FROM 'SYSTEM'
    ORDER BY ord DESC
    LIMIT 1
  )`,
  latestUnreadNpcEntry: sql<StoredDialogueEntry | null>`CASE
    WHEN ${questProgresses.dialogueSeq} <= ${questProgresses.readSeq} THEN NULL::jsonb
    ELSE (
      SELECT elem
      FROM jsonb_array_elements(${questProgresses.transcript}) WITH ORDINALITY AS t(elem, ord)
      WHERE (elem->>'seq')::int > ${questProgresses.readSeq}
        AND elem->'speaker'->>'kind' = 'NPC'
      ORDER BY ord DESC
      LIMIT 1
    )
  END`,
};

export async function loadQuestProgressSummaries(
  tx: Tx,
  userId: string,
  targetQuestId?: string,
): Promise<{
  summaries: QuestProgressSummary[];
  fullRows: QuestProgress[];
}> {
  if (targetQuestId) {
    const rawRows = await tx
      .select({
        ...QUEST_SUMMARY_SELECT_BASE,
        transcript: sql<StoredDialogueEntry[] | null>`CASE
          WHEN ${questProgresses.questId} = ${targetQuestId} THEN ${questProgresses.transcript}
          ELSE NULL::jsonb
        END`,
      })
      .from(questProgresses)
      .where(eq(questProgresses.userId, userId));
    const summaries: QuestProgressSummary[] = [];
    const fullRows: QuestProgress[] = [];
    for (const raw of rawRows) {
      const summary: QuestProgressSummary = {
        userId: raw.userId,
        questId: raw.questId,
        definitionVersion: raw.definitionVersion,
        status: raw.status,
        recoveredRaidId: raw.recoveredRaidId,
        acceptedAt: raw.acceptedAt,
        updatedAt: raw.updatedAt,
        completedAt: raw.completedAt,
        objectiveId: raw.objectiveId,
        dialogueNodeId: raw.dialogueNodeId,
        dialogueSeq: raw.dialogueSeq,
        readSeq: raw.readSeq,
        choiceHistory: raw.choiceHistory,
        presentedChoices: raw.presentedChoices,
        outcome: raw.outcome,
        lastRequestId: raw.lastRequestId,
        lastRequestFingerprint: raw.lastRequestFingerprint,
        unreadCount: Number(raw.unreadCount),
        lastMessagePreview: raw.lastMessagePreview,
        latestUnreadNpcEntry: raw.latestUnreadNpcEntry,
      };
      summaries.push(summary);
      if (raw.questId === targetQuestId && raw.transcript !== null) {
        fullRows.push({
          userId: raw.userId,
          questId: raw.questId,
          definitionVersion: raw.definitionVersion,
          status: raw.status,
          recoveredRaidId: raw.recoveredRaidId,
          acceptedAt: raw.acceptedAt,
          updatedAt: raw.updatedAt,
          completedAt: raw.completedAt,
          objectiveId: raw.objectiveId,
          dialogueNodeId: raw.dialogueNodeId,
          dialogueSeq: raw.dialogueSeq,
          readSeq: raw.readSeq,
          transcript: raw.transcript,
          choiceHistory: raw.choiceHistory,
          presentedChoices: raw.presentedChoices,
          outcome: raw.outcome,
          lastRequestId: raw.lastRequestId,
          lastRequestFingerprint: raw.lastRequestFingerprint,
        });
      }
    }
    return { summaries, fullRows };
  }

  const rawRows = await tx
    .select(QUEST_SUMMARY_SELECT_BASE)
    .from(questProgresses)
    .where(eq(questProgresses.userId, userId));
  return {
    summaries: rawRows.map((raw) => ({
      ...raw,
      unreadCount: Number(raw.unreadCount),
    })),
    fullRows: [],
  };
}

export async function ensureMissionItems(tx: Tx, itemIds: readonly string[]) {
  const items = [...new Set(itemIds)]
    .map((id) => CATALOG_BY_ID.get(id))
    .filter((item): item is NonNullable<typeof item> => !!item);
  if (items.length === 0) return;
  await tx
    .insert(weaponMasters)
    .values(
      items.map((item) => ({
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
      })),
    )
    .onConflictDoNothing();
}

// ---------------------------------------------------------------------------
// 상태 읽기

export async function currentPlayContext(
  tx: Tx,
  userId: string,
): Promise<PlayContext> {
  const raiding = await tx.query.characters.findFirst({
    where: and(eq(characters.userId, userId), eq(characters.isRaiding, true)),
    columns: { activeRaidId: true },
  });
  return raiding?.activeRaidId
    ? { kind: "RAID", raidId: raiding.activeRaidId }
    : { kind: "BASE", raidId: null };
}

async function assertNoPendingBattle(tx: Tx, context: PlayContext) {
  if (!context.raidId) return;
  const raid = await tx.query.raidSessions.findFirst({
    where: eq(raidSessions.id, context.raidId),
    columns: { pendingRetreat: true },
  });
  if (raid?.pendingRetreat && !raid.pendingRetreat.resolution)
    throw new InventoryError("전투 결과를 먼저 확정해야 합니다.", 409);
}

export function objectiveOf(
  def: MissionDefinition,
  row: Pick<QuestProgress, "objectiveId"> | undefined,
) {
  return (
    def.objectives[row?.objectiveId ?? def.defaultObjectiveId] ??
    def.objectives[def.defaultObjectiveId]!
  );
}

export async function loadDialogueTxContext(
  tx: Tx,
  userId: string,
  prefetchedUser?: { id: string; credits: number; storyTier: number } | null,
  targetQuestId?: string,
): Promise<DialogueTxContext> {
  const [flagRows, questResult, stashRows, fetchedUser] = await Promise.all([
    tx.query.storyFlags.findMany({ where: eq(storyFlags.userId, userId) }),
    loadQuestProgressSummaries(tx, userId, targetQuestId),
    tx.query.stashItems.findMany({ where: eq(stashItems.userId, userId) }),
    prefetchedUser === undefined
      ? tx.query.users.findFirst({
          where: eq(users.id, userId),
          columns: { id: true, credits: true, storyTier: true },
        })
      : Promise.resolve(prefetchedUser),
  ]);
  const user =
    prefetchedUser === undefined ? (fetchedUser ?? null) : prefetchedUser;
  const stash = new Map<string, number>();
  for (const row of stashRows) {
    stash.set(
      row.weaponMasterId,
      (stash.get(row.weaponMasterId) ?? 0) + row.quantity,
    );
  }
  return {
    userId,
    userFound: user !== null,
    credits: user?.credits ?? 0,
    storyTier: user?.storyTier ?? 0,
    flags: new Map(flagRows.map((row) => [row.key, row.value])),
    questRows: new Map(questResult.summaries.map((row) => [row.questId, row])),
    fullQuestRows: new Map(
      questResult.fullRows.map((row) => [row.questId, row]),
    ),
    stash,
  };
}

export function toDialogueState(
  txState: DialogueTxContext,
  context: PlayContext,
  excludeQuestId?: string,
): DialogueState {
  const occupied = new Set<number>();
  const quests = new Map<
    string,
    {
      status: MissionStatus;
      outcome: QuestOutcome | null;
      choices: ReadonlySet<string>;
    }
  >();
  for (const summary of txState.questRows.values()) {
    const row = txState.fullQuestRows.get(summary.questId) ?? summary;
    if (
      row.questId !== excludeQuestId &&
      (row.status === "ACTIVE" || row.status === "RECOVERED")
    ) {
      const def = getMissionDefinitionById(row.questId);
      if (def) occupied.add(objectiveOf(def, row).targetNodeId);
    }
    quests.set(row.questId, {
      status: row.status,
      outcome: row.outcome ?? (row.status === "COMPLETE" ? "COMPLETE" : null),
      choices: new Set(row.choiceHistory.map((choice) => choice.choiceId)),
    });
  }
  return {
    inRaid: context.kind === "RAID",
    flags: txState.flags,
    quests,
    stash: txState.stash,
    credits: txState.credits,
    occupiedTargetNodeIds: occupied,
  };
}

export async function loadDialogueState(
  tx: Tx,
  userId: string,
  context: PlayContext,
  excludeQuestId?: string,
): Promise<DialogueState> {
  const [flagRows, questRows, stashRows, user] = await Promise.all([
    tx.query.storyFlags.findMany({ where: eq(storyFlags.userId, userId) }),
    tx.query.questProgresses.findMany({
      where: eq(questProgresses.userId, userId),
      columns: {
        questId: true,
        status: true,
        outcome: true,
        objectiveId: true,
        choiceHistory: true,
      },
    }),
    tx.query.stashItems.findMany({ where: eq(stashItems.userId, userId) }),
    tx.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { credits: true },
    }),
  ]);
  const stash = new Map<string, number>();
  for (const row of stashRows)
    stash.set(
      row.weaponMasterId,
      (stash.get(row.weaponMasterId) ?? 0) + row.quantity,
    );
  const occupied = new Set<number>();
  for (const row of questRows) {
    if (row.questId === excludeQuestId) continue;
    if (row.status !== "ACTIVE" && row.status !== "RECOVERED") continue;
    const def = getMissionDefinitionById(row.questId);
    if (def) occupied.add(objectiveOf(def, row).targetNodeId);
  }
  return {
    inRaid: context.kind === "RAID",
    flags: new Map(flagRows.map((row) => [row.key, row.value])),
    quests: new Map(
      questRows.map((row) => [
        row.questId,
        {
          status: row.status,
          outcome:
            row.outcome ?? (row.status === "COMPLETE" ? "COMPLETE" : null),
          choices: new Set(row.choiceHistory.map((choice) => choice.choiceId)),
        },
      ]),
    ),
    stash,
    credits: user?.credits ?? 0,
    occupiedTargetNodeIds: occupied,
  };
}

async function resolveDialogueState(
  tx: Tx,
  userId: string,
  context: PlayContext,
  txState?: DialogueTxContext,
  excludeQuestId?: string,
): Promise<DialogueState> {
  if (txState) return toDialogueState(txState, context, excludeQuestId);
  return loadDialogueState(tx, userId, context, excludeQuestId);
}

// ---------------------------------------------------------------------------
// 대사 기록

function storedSpeaker(
  def: MissionDefinition,
  line: DialogueLine,
): StoredSpeaker {
  if (line.speaker === "issuer")
    return { kind: "NPC", contactId: def.issuerContactId };
  if (line.speaker === "player") return { kind: "PLAYER" };
  if (line.speaker === "system") return { kind: "SYSTEM" };
  return { kind: "NPC", contactId: line.speaker.contactId };
}

function pushLine(
  w: Working,
  line: DialogueLine,
  context: DialogueContextKind,
) {
  w.row.transcript = [
    ...w.row.transcript,
    {
      seq: w.row.dialogueSeq,
      speaker: storedSpeaker(w.def, line),
      text: line.text,
      pace: line.pace ?? "NORMAL",
      pauseBeforeMs: line.pauseBeforeMs ?? 0,
      context,
    },
  ];
  w.dirty = true;
}

function pushSystem(w: Working, text: string, context: DialogueContextKind) {
  pushLine(w, { speaker: "system", text, pace: "INSTANT" }, context);
}

function itemLabel(itemId: string) {
  return CATALOG_BY_ID.get(itemId)?.name ?? itemId;
}

export function toDialogueEntry(entry: StoredDialogueEntry): DialogueEntry {
  const speaker =
    entry.speaker.kind === "NPC"
      ? (() => {
          const contact = getStoryContactById(entry.speaker.contactId);
          return {
            kind: "NPC" as const,
            contactId: entry.speaker.contactId,
            name: contact?.name ?? "담당자",
            role: contact?.role ?? "",
          };
        })()
      : entry.speaker;
  return {
    seq: entry.seq,
    speaker,
    text: entry.text,
    pace: entry.pace,
    pauseBeforeMs: entry.pauseBeforeMs,
    context: entry.context,
  };
}

// ---------------------------------------------------------------------------
// 효과

interface EffectCheck {
  ok: boolean;
  message?: string;
}

/** 실행 전 검사. 실패하면 아무것도 바꾸지 않고 선택지를 다시 확정한다. */
function checkEffects(
  def: MissionDefinition,
  effects: readonly Effect[],
  state: DialogueState,
): EffectCheck {
  const stash = new Map(state.stash);
  let credits = state.credits;
  for (const effect of effects) {
    if (effect.type === "ACCEPT_OBJECTIVE") {
      const objective = def.objectives[effect.objectiveId];
      if (!objective)
        return { ok: false, message: "알 수 없는 임무 목표입니다." };
      if (state.occupiedTargetNodeIds.has(objective.targetNodeId))
        return {
          ok: false,
          message: "같은 시설을 목표로 하는 임무가 이미 진행 중입니다.",
        };
    }
    if (effect.type === "CONSUME_ITEMS") {
      if (state.inRaid)
        return { ok: false, message: "탐사 중에는 물자를 전달할 수 없습니다." };
      for (const item of effect.items) {
        const left = (stash.get(item.weaponId) ?? 0) - item.quantity;
        if (left < 0)
          return { ok: false, message: "전달할 물자가 부족합니다." };
        stash.set(item.weaponId, left);
      }
    }
    if (effect.type === "SPEND_CREDITS") {
      if (state.inRaid)
        return {
          ok: false,
          message: "탐사 중에는 크레딧을 전달할 수 없습니다.",
        };
      credits -= effect.amount;
      if (credits < 0) return { ok: false, message: "크레딧이 부족합니다." };
    }
  }
  return { ok: true };
}

interface StashBatchOp {
  kind: "CONSUME" | "GRANT";
  items: { weaponId: string; quantity: number }[];
}

interface EffectBatch {
  flags: Map<string, FlagValue>;
  lockQuestIds: Set<string>;
  disclosures: Map<string, { kind: "RECORD" | "CONTACT"; refId: string }>;
  stashOps: StashBatchOp[];
  raidDeliveries: {
    raidId: string;
    items: { weaponId: string; quantity: number }[];
    credits: number;
  }[];
  creditsDelta: number;
  minCreditsRequired: number;
  maxStoryTier: number | null;
}

function createEffectBatch(): EffectBatch {
  return {
    flags: new Map(),
    lockQuestIds: new Set(),
    disclosures: new Map(),
    stashOps: [],
    raidDeliveries: [],
    creditsDelta: 0,
    minCreditsRequired: 0,
    maxStoryTier: null,
  };
}

function appendStashOp(
  batch: EffectBatch,
  kind: "CONSUME" | "GRANT",
  items: readonly { weaponId: string; quantity: number }[],
) {
  if (items.length === 0) return;
  const last = batch.stashOps.at(-1);
  if (last && last.kind === kind) {
    last.items.push(...items);
  } else {
    batch.stashOps.push({ kind, items: [...items] });
  }
}

function queueEffect(
  w: Working,
  effect: Effect,
  context: PlayContext,
  batch: EffectBatch,
  txState?: DialogueTxContext,
) {
  const { def } = w;
  switch (effect.type) {
    case "ACCEPT_OBJECTIVE": {
      const objective = def.objectives[effect.objectiveId]!;
      w.row.status = "ACTIVE";
      w.row.objectiveId = objective.id;
      w.row.acceptedAt = new Date();
      w.row.recoveredRaidId = null;
      w.dirty = true;
      if (def.announceEffects)
        pushSystem(
          w,
          `[목표] ${objective.targetLabel} [NODE #${objective.targetNodeId}]`,
          context.kind,
        );
      return;
    }
    case "GRANT_ITEMS":
    case "GRANT_CREDITS": {
      const items =
        effect.type === "GRANT_ITEMS"
          ? effect.items.filter((item) => item.quantity > 0)
          : [];
      const credits = effect.type === "GRANT_CREDITS" ? effect.amount : 0;
      if (items.length === 0 && credits <= 0) return;
      if (context.kind === "RAID" && context.raidId) {
        batch.raidDeliveries.push({
          raidId: context.raidId,
          items: [...items],
          credits,
        });
        for (const item of items)
          pushSystem(
            w,
            `[지급 예정] ${itemLabel(item.weaponId)} ×${item.quantity}`,
            context.kind,
          );
        if (credits > 0)
          pushSystem(w, `[지급 예정] ${credits} CR`, context.kind);
        return;
      }
      if (items.length > 0) {
        appendStashOp(batch, "GRANT", items);
        if (txState) {
          for (const item of items) {
            txState.stash.set(
              item.weaponId,
              (txState.stash.get(item.weaponId) ?? 0) + item.quantity,
            );
          }
        }
      }
      if (credits > 0) {
        batch.creditsDelta += credits;
        if (txState) txState.credits += credits;
      }
      if (!def.announceEffects) return;
      for (const item of items)
        pushSystem(
          w,
          `[지급] ${itemLabel(item.weaponId)} ×${item.quantity}`,
          context.kind,
        );
      if (credits > 0) pushSystem(w, `[지급] ${credits} CR`, context.kind);
      return;
    }
    case "CONSUME_ITEMS": {
      const items = effect.items.filter((item) => item.quantity > 0);
      if (items.length > 0) {
        appendStashOp(batch, "CONSUME", items);
        if (txState) {
          for (const item of items) {
            const next =
              (txState.stash.get(item.weaponId) ?? 0) - item.quantity;
            if (next <= 0) txState.stash.delete(item.weaponId);
            else txState.stash.set(item.weaponId, next);
          }
        }
      }
      for (const item of effect.items) {
        if (def.announceEffects)
          pushSystem(
            w,
            `[전달] ${itemLabel(item.weaponId)} ×${item.quantity}`,
            context.kind,
          );
      }
      return;
    }
    case "SPEND_CREDITS": {
      batch.creditsDelta -= effect.amount;
      batch.minCreditsRequired = Math.max(
        batch.minCreditsRequired,
        -batch.creditsDelta,
      );
      if (txState) txState.credits -= effect.amount;
      if (def.announceEffects)
        pushSystem(w, `[전달] ${effect.amount} CR`, context.kind);
      return;
    }
    case "SET_FLAG":
      batch.flags.set(effect.key, effect.value);
      if (txState) txState.flags.set(effect.key, effect.value);
      return;
    case "UNLOCK_QUEST": {
      const key = `unlock:${effect.questId}`;
      batch.flags.set(key, true);
      if (txState) txState.flags.set(key, true);
      return;
    }
    case "LOCK_QUEST": {
      const key = `lock:${effect.questId}`;
      batch.flags.set(key, true);
      batch.lockQuestIds.add(effect.questId);
      if (txState) {
        txState.flags.set(key, true);
        const targetRow = txState.questRows.get(effect.questId);
        if (targetRow && targetRow.status === "OFFERED") {
          targetRow.status = "LOCKED";
        }
        const fullTargetRow = txState.fullQuestRows.get(effect.questId);
        if (fullTargetRow && fullTargetRow.status === "OFFERED") {
          fullTargetRow.status = "LOCKED";
        }
      }
      return;
    }
    case "DISCLOSE": {
      for (const refId of effect.recordIds ?? []) {
        batch.disclosures.set(`RECORD:${refId}`, { kind: "RECORD", refId });
        const record = getStoryRecordById(refId);
        if (record && def.announceEffects)
          pushSystem(w, `[공개] ${record.title}`, context.kind);
      }
      for (const refId of effect.contactIds ?? []) {
        batch.disclosures.set(`CONTACT:${refId}`, { kind: "CONTACT", refId });
      }
      return;
    }
    case "RAISE_STORY_TIER":
      batch.maxStoryTier =
        batch.maxStoryTier === null
          ? effect.tier
          : Math.max(batch.maxStoryTier, effect.tier);
      if (txState) {
        txState.storyTier = Math.max(txState.storyTier, effect.tier);
      }
      return;
  }
}

async function flushEffectBatch(
  tx: Tx,
  userId: string,
  questId: string,
  batch: EffectBatch,
) {
  const now = new Date();

  for (const op of batch.stashOps) {
    if (op.kind === "CONSUME") {
      const removed = await removeManyFromStash(
        tx,
        userId,
        op.items.map((item) => ({
          weaponMasterId: item.weaponId,
          quantity: item.quantity,
        })),
      );
      if (!removed) throw new InventoryError("전달할 물자가 부족합니다.", 409);
    } else {
      await ensureMissionItems(
        tx,
        op.items.map((item) => item.weaponId),
      );
      await mergeManyIntoStash(
        tx,
        userId,
        op.items.map((item) => ({
          weaponMasterId: item.weaponId,
          quantity: item.quantity,
        })),
      );
    }
  }

  if (batch.raidDeliveries.length > 0) {
    await tx.insert(questDeliveries).values(
      batch.raidDeliveries.map((delivery) => ({
        userId,
        questId,
        raidId: delivery.raidId,
        items: delivery.items,
        credits: delivery.credits,
      })),
    );
  }

  const hasCreditChange =
    batch.creditsDelta !== 0 || batch.minCreditsRequired > 0;
  const hasTierChange = batch.maxStoryTier !== null;
  if (hasCreditChange || hasTierChange) {
    const setValues: Record<string, unknown> = { updatedAt: now };
    if (hasCreditChange && batch.creditsDelta !== 0) {
      setValues.credits =
        batch.creditsDelta > 0
          ? sql`${users.credits} + ${batch.creditsDelta}`
          : sql`${users.credits} - ${-batch.creditsDelta}`;
    }
    if (hasTierChange) {
      setValues.storyTier = sql`GREATEST(${users.storyTier}, ${batch.maxStoryTier})`;
    }
    if (batch.minCreditsRequired > 0) {
      const [updated] = await tx
        .update(users)
        .set(setValues)
        .where(
          and(
            eq(users.id, userId),
            sql`${users.credits} >= ${batch.minCreditsRequired}`,
          ),
        )
        .returning({ id: users.id });
      if (!updated) throw new InventoryError("크레딧이 부족합니다.", 409);
    } else {
      await tx.update(users).set(setValues).where(eq(users.id, userId));
    }
  }

  if (batch.flags.size > 0) {
    const flagValues = [...batch.flags.entries()].map(([key, value]) => ({
      userId,
      key,
      value,
      sourceQuestId: questId,
      setAt: now,
    }));
    await tx
      .insert(storyFlags)
      .values(flagValues)
      .onConflictDoUpdate({
        target: [storyFlags.userId, storyFlags.key],
        set: {
          value: sql`excluded.value`,
          sourceQuestId: sql`excluded."sourceQuestId"`,
          setAt: sql`excluded."setAt"`,
        },
      });
  }

  if (batch.lockQuestIds.size > 0) {
    const lockIds = [...batch.lockQuestIds];
    await tx
      .update(questProgresses)
      .set({ status: "LOCKED", updatedAt: now })
      .where(
        and(
          eq(questProgresses.userId, userId),
          lockIds.length === 1
            ? eq(questProgresses.questId, lockIds[0]!)
            : inArray(questProgresses.questId, lockIds),
          eq(questProgresses.status, "OFFERED"),
        ),
      );
  }

  if (batch.disclosures.size > 0) {
    await tx
      .insert(storyDisclosures)
      .values(
        [...batch.disclosures.values()].map((row) => ({
          ...row,
          userId,
          sourceQuestId: questId,
        })),
      )
      .onConflictDoNothing();
  }
}

async function grantNow(
  tx: Tx,
  userId: string,
  items: readonly { weaponId: string; quantity: number }[],
  credits: number,
) {
  if (items.length > 0) {
    await ensureMissionItems(
      tx,
      items.map((item) => item.weaponId),
    );
    await mergeManyIntoStash(
      tx,
      userId,
      items.map((item) => ({
        weaponMasterId: item.weaponId,
        quantity: item.quantity,
      })),
    );
  }
  if (credits > 0)
    await tx
      .update(users)
      .set({
        credits: sql`${users.credits} + ${credits}`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
}

// ---------------------------------------------------------------------------
// 진행

async function pinChoices(
  tx: Tx,
  userId: string,
  w: Working,
  context: PlayContext,
  txState?: DialogueTxContext,
) {
  const node = getNode(w.def.dialogue, w.row.dialogueNodeId!);
  if (node.kind !== "CHOICE") {
    if (w.row.presentedChoices) {
      w.row.presentedChoices = null;
      w.dirty = true;
    }
    return false;
  }
  const state = await resolveDialogueState(
    tx,
    userId,
    context,
    txState,
    w.def.id,
  );
  const choices = presentChoices(node, state, w.def.objectives);
  const before = w.row.presentedChoices;
  const changed =
    !before ||
    before.nodeId !== node.id ||
    before.context !== context.kind ||
    JSON.stringify(before.choices) !== JSON.stringify(choices);
  if (changed) {
    w.row.presentedChoices = {
      nodeId: node.id,
      context: context.kind,
      choices,
    };
    w.dirty = true;
  }
  return changed;
}

/** `startNodeId`부터 정지점까지 대사를 남기고 효과를 실행한다. */
async function enterFrom(
  tx: Tx,
  userId: string,
  w: Working,
  startNodeId: string,
  context: PlayContext,
  txState?: DialogueTxContext,
  sharedBatch?: EffectBatch,
) {
  const state = await resolveDialogueState(
    tx,
    userId,
    context,
    txState,
    w.def.id,
  );
  const run = runToStop(w.def.dialogue, startNodeId, state);
  const batch = sharedBatch ?? createEffectBatch();
  for (const step of run.steps) {
    if (step.kind === "LINE") pushLine(w, step.line, context.kind);
    else queueEffect(w, step.effect, context, batch, txState);
  }
  w.row.dialogueNodeId = run.stopNodeId;
  w.dirty = true;
  const stop = getNode(w.def.dialogue, run.stopNodeId);
  if (stop.kind === "END") {
    w.row.outcome = stop.outcome;
    w.row.status = stop.outcome === "COMPLETE" ? "COMPLETE" : "LOCKED";
    if (stop.outcome === "COMPLETE") {
      w.row.completedAt = new Date();
      // 공개 단계(기록·인물 표시)는 임무 완료로 올린다. 원고에 단계 효과를 따로 쓰지 않아도 된다.
      queueEffect(
        w,
        { type: "RAISE_STORY_TIER", tier: w.def.grantsStoryTier },
        context,
        batch,
        txState,
      );
    }
  }
  if (!sharedBatch) {
    await flushEffectBatch(tx, userId, w.def.id, batch);
  }
  await pinChoices(tx, userId, w, context, txState);
}

async function persist(
  tx: Tx,
  userId: string,
  w: Working,
  txState?: DialogueTxContext,
) {
  if (!w.dirty) return;
  const { row } = w;
  await tx
    .update(questProgresses)
    .set({
      status: row.status,
      objectiveId: row.objectiveId,
      acceptedAt: row.acceptedAt,
      recoveredRaidId: row.recoveredRaidId,
      completedAt: row.completedAt,
      dialogueNodeId: row.dialogueNodeId,
      dialogueSeq: row.dialogueSeq,
      readSeq: row.readSeq,
      transcript: row.transcript,
      choiceHistory: row.choiceHistory,
      presentedChoices: row.presentedChoices,
      outcome: row.outcome,
      lastRequestId: row.lastRequestId,
      lastRequestFingerprint: row.lastRequestFingerprint,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(questProgresses.userId, userId),
        eq(questProgresses.questId, row.questId),
      ),
    );
  w.dirty = false;
  syncTxStateQuestRow(txState, row);
}

function firstNodeOfKind(
  def: MissionDefinition,
  kind: "AWAIT_OBJECTIVE" | "END",
): {
  nodeId: string;
  entries: Omit<StoredDialogueEntry, "seq">[];
  choices: string[];
} {
  // 기본 경로(첫 조건 없는 선택지)를 따라가며 대사를 모은다. 효과는 실행하지 않는다.
  const entries: Omit<StoredDialogueEntry, "seq">[] = [];
  const choices: string[] = [];
  const speak = (line: DialogueLine) =>
    entries.push({
      speaker: storedSpeaker(def, line),
      text: line.text,
      pace: "INSTANT",
      pauseBeforeMs: 0,
      context: "BASE",
    });
  let nodeId = def.dialogue.entry;
  for (let guard = 0; guard < 200; guard++) {
    const node: DialogueNode = getNode(def.dialogue, nodeId);
    if (node.kind === "BRANCH") {
      nodeId = node.otherwise;
      continue;
    }
    for (const line of node.lines) speak(line);
    if (node.kind === kind) return { nodeId, entries, choices };
    if (node.kind === "END") return { nodeId, entries, choices };
    if (node.kind === "CHOICE") {
      const choice = defaultChoice(node);
      choices.push(choice.id);
      const next = def.dialogue.nodes[choice.next];
      if (!(next && "lines" in next && next.lines[0]?.speaker === "player"))
        speak({ speaker: "player", text: choice.label });
      nodeId = choice.next;
    } else {
      nodeId = node.next;
    }
  }
  throw new Error(`Default path loop in ${def.id}`);
}

/** 대화 위치가 없는 기존 진행 행을 상태값 기준으로 대화 위치에 옮긴다(효과 미실행). */
function normalizeLegacy(w: Working) {
  // 대화 위치가 없거나, 정의가 바뀌어 저장된 노드가 사라졌으면 상태값 기준으로 다시 옮긴다.
  if (w.row.dialogueNodeId && w.def.dialogue.nodes[w.row.dialogueNodeId])
    return;
  const target = w.row.status === "COMPLETE" ? "END" : "AWAIT_OBJECTIVE";
  const path = firstNodeOfKind(w.def, target);
  w.row.dialogueNodeId = path.nodeId;
  w.row.dialogueSeq = 1;
  w.row.readSeq = 1;
  w.row.transcript = path.entries.map((entry) => ({ ...entry, seq: 1 }));
  w.row.choiceHistory = path.choices.map((choiceId) => ({
    seq: 1,
    nodeId: "",
    choiceId,
    at: (w.row.acceptedAt ?? new Date()).toISOString(),
    raidId: null,
  }));
  w.row.objectiveId = w.row.objectiveId ?? w.def.defaultObjectiveId;
  if (w.row.status === "COMPLETE") w.row.outcome = "COMPLETE";
  w.dirty = true;
}

/** 목표 대기 노드에서 보고 가능(READY)이 되었으면 다음 대화로 넘긴다. */
async function continueIfReady(
  tx: Tx,
  userId: string,
  w: Working,
  context: PlayContext,
  txState?: DialogueTxContext,
) {
  const node = getNode(w.def.dialogue, w.row.dialogueNodeId!);
  if (node.kind !== "AWAIT_OBJECTIVE" || w.row.status !== "READY") return false;
  w.row.dialogueSeq += 1;
  await enterFrom(tx, userId, w, node.next, context, txState);
  return true;
}

/**
 * 진행 행을 읽어 작업 형태로 만든다. 해금된 임무에 행이 없으면 제안 대화를 시작한다.
 * 숨겨진(해금 안 된) 임무는 null.
 */
export async function loadWorking(
  tx: Tx,
  userId: string,
  def: MissionDefinition,
  context: PlayContext,
  options: { create: boolean; deferPersist?: boolean },
  txState?: DialogueTxContext,
): Promise<Working | null> {
  let row: QuestProgress | undefined;
  if (txState) {
    row = txState.fullQuestRows.get(def.id);
    if (!row && txState.questRows.has(def.id)) {
      row = await tx.query.questProgresses.findFirst({
        where: and(
          eq(questProgresses.userId, userId),
          eq(questProgresses.questId, def.id),
        ),
      });
      if (row) syncTxStateQuestRow(txState, row);
    }
  } else {
    row = await tx.query.questProgresses.findFirst({
      where: and(
        eq(questProgresses.userId, userId),
        eq(questProgresses.questId, def.id),
      ),
    });
  }
  if (!row) {
    if (!options.create) return null;
    const state = await resolveDialogueState(tx, userId, context, txState);
    if (!isMissionUnlocked(def, state)) return null;
    const [inserted] = await tx
      .insert(questProgresses)
      .values({
        userId,
        questId: def.id,
        definitionVersion: def.version,
        status: "OFFERED",
        dialogueNodeId: def.dialogue.entry,
        dialogueSeq: 1,
      })
      .onConflictDoNothing()
      .returning();
    row =
      inserted ??
      (await tx.query.questProgresses.findFirst({
        where: and(
          eq(questProgresses.userId, userId),
          eq(questProgresses.questId, def.id),
        ),
      }));
    if (!row) throw new InventoryError("Mission progress unavailable", 409);
    syncTxStateQuestRow(txState, row);
    if (row.transcript.length === 0 && row.dialogueSeq === 1) {
      const w: Working = { def, row, dirty: true };
      await enterFrom(tx, userId, w, def.dialogue.entry, context, txState);
      if (!options.deferPersist) await persist(tx, userId, w, txState);
      else syncTxStateQuestRow(txState, w.row);
      return w;
    }
  }
  const w: Working = { def, row, dirty: false };
  const nodeMissing =
    !!row.dialogueNodeId && !def.dialogue.nodes[row.dialogueNodeId];
  if (nodeMissing && row.status === "OFFERED") {
    // 수락 전 대화는 정의가 바뀌었으면 처음부터 다시 보여준다(효과가 없던 단계).
    w.row.transcript = [];
    w.row.choiceHistory = [];
    w.row.dialogueSeq += 1;
    w.row.readSeq = w.row.dialogueSeq - 1;
    await enterFrom(tx, userId, w, def.dialogue.entry, context, txState);
  }
  normalizeLegacy(w);
  await continueIfReady(tx, userId, w, context, txState);
  await pinChoices(tx, userId, w, context, txState);
  if (!options.deferPersist) await persist(tx, userId, w, txState);
  else if (w.dirty) syncTxStateQuestRow(txState, w.row);
  return w;
}

export function dialogueView(
  w: Working,
  context: PlayContext,
): QuestDialogueView {
  const node = getNode(w.def.dialogue, w.row.dialogueNodeId!);
  const choices = w.row.presentedChoices?.choices ?? [];
  const pending: QuestDialoguePending =
    node.kind === "CHOICE"
      ? node.availability === "BASE_ONLY" && context.kind === "RAID"
        ? { kind: "BASE_ONLY", choices }
        : { kind: "CHOICE", choices }
      : node.kind === "END"
        ? { kind: "END", outcome: w.row.outcome ?? node.outcome }
        : { kind: "AWAIT_OBJECTIVE" };
  const accepted = w.row.status !== "OFFERED" && w.row.status !== "LOCKED";
  const objective = accepted ? objectiveOf(w.def, w.row) : null;
  return {
    questId: w.def.id,
    title: w.def.title,
    status: w.row.status,
    seq: w.row.dialogueSeq,
    readSeq: w.row.readSeq,
    objective: objective
      ? {
          targetNodeId: objective.targetNodeId,
          targetLabel: objective.targetLabel,
        }
      : null,
    transcript: w.row.transcript.map(toDialogueEntry),
    pending,
  };
}

export type AdvanceResult =
  | { ok: true; dialogue: QuestDialogueView }
  | { ok: false; message: string; dialogue: QuestDialogueView };

function requireDef(questId: string) {
  const def = getMissionDefinitionById(questId);
  if (!def) throw new InventoryError("Unknown mission", 404);
  return def;
}

export async function getDialogueInTx(tx: Tx, userId: string, questId: string) {
  const def = requireDef(questId);
  const context = await currentPlayContext(tx, userId);
  const txState = await loadDialogueTxContext(tx, userId, undefined, questId);
  const w = await loadWorking(
    tx,
    userId,
    def,
    context,
    { create: true },
    txState,
  );
  if (!w) throw new InventoryError("Mission is not available yet", 409);
  return dialogueView(w, context);
}

/** 선택지 하나를 실행한다. 확정 목록·조건을 서버에서 다시 검사한다. */
async function performChoice(
  tx: Tx,
  userId: string,
  w: Working,
  choiceId: string,
  context: PlayContext,
  txState?: DialogueTxContext,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const node = getNode(w.def.dialogue, w.row.dialogueNodeId!);
  if (node.kind !== "CHOICE")
    return { ok: false, message: "지금은 선택할 수 있는 단계가 아닙니다." };
  const presented = w.row.presentedChoices?.choices.find(
    (choice) => choice.id === choiceId,
  );
  const choice = node.choices.find((item) => item.id === choiceId);
  if (!presented || !choice)
    return { ok: false, message: "유효하지 않은 임무 선택지입니다." };
  if (node.availability === "BASE_ONLY" && context.kind === "RAID")
    return { ok: false, message: "거점에서 이어서 진행할 수 있습니다." };
  if (!presented.enabled)
    return { ok: false, message: "조건을 충족하지 않은 선택지입니다." };
  const state = await resolveDialogueState(
    tx,
    userId,
    context,
    txState,
    w.def.id,
  );
  const check = checkEffects(w.def, choice.effects ?? [], state);
  if (!check.ok) {
    // 확정 후 상태가 바뀌었다. 다시 확정해 최신 선택지를 돌려준다.
    w.row.dialogueSeq += 1;
    w.dirty = true;
    await pinChoices(tx, userId, w, context, txState);
    return { ok: false, message: check.message ?? "선택지가 갱신되었습니다." };
  }
  w.row.dialogueSeq += 1;
  w.row.choiceHistory = [
    ...w.row.choiceHistory,
    {
      seq: w.row.dialogueSeq,
      nodeId: node.id,
      choiceId,
      at: new Date().toISOString(),
      raidId: context.raidId,
    },
  ];
  // 원고가 다음 노드 첫 줄에 플레이어 대사를 직접 썼으면 선택지 문구를 따로 남기지 않는다.
  const nextNode = w.def.dialogue.nodes[choice.next];
  const authoredReply =
    nextNode !== undefined &&
    "lines" in nextNode &&
    nextNode.lines[0]?.speaker === "player";
  if (!authoredReply)
    pushLine(
      w,
      { speaker: "player", text: choice.label, pace: "INSTANT" },
      context.kind,
    );
  const batch = createEffectBatch();
  for (const effect of choice.effects ?? [])
    queueEffect(w, effect, context, batch, txState);
  await enterFrom(tx, userId, w, choice.next, context, txState, batch);
  await flushEffectBatch(tx, userId, w.def.id, batch);
  return { ok: true };
}

export async function advanceDialogueWithStateInTx(
  tx: TransactionClient,
  userId: string,
  questId: string,
  input: AdvanceQuestDialogueRequest,
): Promise<AdvanceResult & { txState: DialogueTxContext }> {
  const def = requireDef(questId);
  const lockedUser = await lockUserWithStoryState(tx, userId);
  const context = await currentPlayContext(tx, userId);
  await assertNoPendingBattle(tx, context);
  const txState = await loadDialogueTxContext(tx, userId, lockedUser, questId);
  const w = await loadWorking(
    tx,
    userId,
    def,
    context,
    { create: true, deferPersist: true },
    txState,
  );
  if (!w) throw new InventoryError("Mission is not available yet", 409);
  const fingerprint = JSON.stringify([
    questId,
    input.expectedSeq,
    input.choiceId ?? null,
  ]);
  if (w.row.lastRequestId === input.requestId) {
    if (w.row.lastRequestFingerprint !== fingerprint)
      throw new InventoryError(
        "Request id was already used for a different action",
        409,
      );
    await persist(tx, userId, w, txState);
    return { ok: true, dialogue: dialogueView(w, context), txState };
  }
  if (input.expectedSeq !== w.row.dialogueSeq) {
    await persist(tx, userId, w, txState);
    return {
      ok: false,
      message: "대화가 갱신되었습니다.",
      dialogue: dialogueView(w, context),
      txState,
    };
  }
  if (!input.choiceId) {
    await persist(tx, userId, w, txState);
    return {
      ok: false,
      message: "지금은 이어서 진행할 수 없습니다.",
      dialogue: dialogueView(w, context),
      txState,
    };
  }
  const result = await performChoice(
    tx,
    userId,
    w,
    input.choiceId,
    context,
    txState,
  );
  if (result.ok) {
    w.row.lastRequestId = input.requestId;
    w.row.lastRequestFingerprint = fingerprint;
    w.row.readSeq = Math.max(w.row.readSeq, w.row.dialogueSeq);
    w.dirty = true;
  }
  await persist(tx, userId, w, txState);
  return result.ok
    ? { ok: true, dialogue: dialogueView(w, context), txState }
    : {
        ok: false,
        message:
          "message" in result ? result.message : "요청을 처리할 수 없습니다.",
        dialogue: dialogueView(w, context),
        txState,
      };
}

export async function advanceDialogueInTx(
  tx: TransactionClient,
  userId: string,
  questId: string,
  input: AdvanceQuestDialogueRequest,
): Promise<AdvanceResult> {
  const result = await advanceDialogueWithStateInTx(tx, userId, questId, input);
  return result.ok
    ? { ok: true, dialogue: result.dialogue }
    : { ok: false, message: result.message, dialogue: result.dialogue };
}

export async function markDialogueReadInTx(
  tx: Tx,
  userId: string,
  questId: string,
  seq: number,
) {
  requireDef(questId);
  await tx
    .update(questProgresses)
    .set({
      readSeq: sql`GREATEST(${questProgresses.readSeq}, LEAST(${seq}, ${questProgresses.dialogueSeq}))`,
    })
    .where(
      and(
        eq(questProgresses.userId, userId),
        eq(questProgresses.questId, questId),
      ),
    );
}

/** 호환 래퍼: 현재 노드에서 효과 조건을 만족하는 기본 선택지를 실행한다. */
export async function performDefaultChoice(
  tx: Tx,
  userId: string,
  w: Working,
  context: PlayContext,
  predicate: (choice: DialogueChoice) => boolean,
  txState?: DialogueTxContext,
) {
  const node = getNode(w.def.dialogue, w.row.dialogueNodeId!);
  if (node.kind !== "CHOICE") return false;
  const enabled = new Set(
    (w.row.presentedChoices?.choices ?? [])
      .filter((choice) => choice.enabled)
      .map((choice) => choice.id),
  );
  const choice = node.choices.find(
    (item) => enabled.has(item.id) && predicate(item),
  );
  if (!choice) return false;
  const result = await performChoice(
    tx,
    userId,
    w,
    choice.id,
    context,
    txState,
  );
  if (!result.ok) {
    throw new InventoryError(
      "message" in result ? result.message : "요청을 처리할 수 없습니다.",
      409,
    );
  }
  await persist(tx, userId, w, txState);
  return true;
}

// ---------------------------------------------------------------------------
// 탐사 연동

export interface ActiveObjective {
  questId: string;
  targetNodeId: number;
  targetLabel: string;
  enemyArchetypeId: string;
}

export async function getActiveObjectives(
  tx: Tx,
  userId: string,
): Promise<ActiveObjective[]> {
  const rows = await tx.query.questProgresses.findMany({
    where: and(
      eq(questProgresses.userId, userId),
      eq(questProgresses.status, "ACTIVE"),
    ),
  });
  const order = new Map(MISSION_CHAIN.map((def, index) => [def.id, index]));
  return rows
    .map((row) => {
      const def = getMissionDefinitionById(row.questId);
      if (!def) return null;
      const objective = objectiveOf(def, row);
      return {
        questId: def.id,
        targetNodeId: objective.targetNodeId,
        targetLabel: objective.targetLabel,
        enemyArchetypeId: objective.enemyArchetypeId,
      };
    })
    .filter((item): item is ActiveObjective => item !== null)
    .sort((a, b) => (order.get(a.questId) ?? 0) - (order.get(b.questId) ?? 0));
}

export async function recoverMissionRecord(
  tx: Tx,
  userId: string,
  raidId: string,
  questId: string,
) {
  const [updated] = await tx
    .update(questProgresses)
    .set({
      status: "RECOVERED",
      recoveredRaidId: raidId,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(questProgresses.userId, userId),
        eq(questProgresses.questId, questId),
        eq(questProgresses.status, "ACTIVE"),
      ),
    )
    .returning();
  const def = getMissionDefinitionById(questId);
  if (!updated || !def) return;
  const w: Working = { def, row: updated, dirty: false };
  normalizeLegacy(w);
  const node = getNode(def.dialogue, w.row.dialogueNodeId!);
  w.row.dialogueSeq += 1;
  const alreadyRecoveredBefore = w.row.transcript.some(
    (entry) =>
      entry.speaker.kind === "SYSTEM" &&
      (entry.text.startsWith("[회수 완료]") ||
        entry.text.startsWith("[기록 확보]") ||
        entry.text.startsWith("[임무 중단]")),
  );
  if (alreadyRecoveredBefore) {
    pushSystem(
      w,
      `[재회수 완료] ${objectiveOf(def, w.row).targetLabel} 기록을 다시 확보했습니다.`,
      "RAID",
    );
  } else {
    if (node.kind === "AWAIT_OBJECTIVE")
      for (const line of node.recoveredLines ?? []) pushLine(w, line, "RAID");
    const recoveredLines =
      node.kind === "AWAIT_OBJECTIVE" ? (node.recoveredLines ?? []) : [];
    if (recoveredLines.length === 0)
      pushSystem(
        w,
        `[기록 확보] ${objectiveOf(def, w.row).targetLabel}`,
        "RAID",
      );
  }
  await persist(tx, userId, w);
}

/** 탐사 종료 정산: 회수 상태를 탈출·사망에 맞게 옮기고, 탐사 중 쌓인 임무 지급을 처리한다. */
export async function finishMissionRaid(
  tx: Tx,
  userId: string,
  raidId: string,
  status: "EXTRACTED" | "DEAD",
) {
  const moved = await tx
    .update(questProgresses)
    .set(
      status === "EXTRACTED"
        ? { status: "READY", updatedAt: new Date() }
        : { status: "ACTIVE", recoveredRaidId: null, updatedAt: new Date() },
    )
    .where(
      and(
        eq(questProgresses.userId, userId),
        eq(questProgresses.status, "RECOVERED"),
        eq(questProgresses.recoveredRaidId, raidId),
      ),
    )
    .returning();
  const base: PlayContext = { kind: "BASE", raidId: null };
  let txState: DialogueTxContext | undefined;
  if (status === "EXTRACTED") {
    if (moved.length > 0) {
      txState = await loadDialogueTxContext(tx, userId);
      for (const row of moved) {
        syncTxStateQuestRow(txState, row);
        const def = getMissionDefinitionById(row.questId);
        if (!def) continue;
        const w: Working = { def, row, dirty: false };
        normalizeLegacy(w);
        await continueIfReady(tx, userId, w, base, txState);
        await persist(tx, userId, w, txState);
      }
    }
  } else {
    for (const row of moved) {
      const def = getMissionDefinitionById(row.questId);
      if (!def) continue;
      const w: Working = { def, row, dirty: false };
      normalizeLegacy(w);
      w.row.dialogueSeq += 1;
      pushSystem(
        w,
        `[임무 중단] 복귀에 실패하여 회수한 기록(${objectiveOf(def, w.row).targetLabel})이 유실되었습니다. 다시 확보해야 합니다.`,
        "BASE",
      );
      await persist(tx, userId, w);
    }
  }
  await settleQuestDeliveries(tx, userId, raidId, txState);
}

export async function settleQuestDeliveries(
  tx: Tx,
  userId: string,
  raidId: string,
  txState?: DialogueTxContext,
) {
  const deliveries = await tx
    .update(questDeliveries)
    .set({ deliveredAt: new Date() })
    .where(
      and(
        eq(questDeliveries.userId, userId),
        eq(questDeliveries.raidId, raidId),
        isNull(questDeliveries.deliveredAt),
      ),
    )
    .returning();
  if (deliveries.length === 0) return;
  const questIds = [...new Set(deliveries.map((delivery) => delivery.questId))];
  let rowsByQuestId: Map<string, QuestProgress>;
  if (txState) {
    const missingQuestIds = questIds.filter(
      (id) => !txState.fullQuestRows.has(id) && txState.questRows.has(id),
    );
    if (missingQuestIds.length > 0) {
      const fetched = await tx.query.questProgresses.findMany({
        where: and(
          eq(questProgresses.userId, userId),
          missingQuestIds.length === 1
            ? eq(questProgresses.questId, missingQuestIds[0]!)
            : inArray(questProgresses.questId, missingQuestIds),
        ),
      });
      for (const fetchedRow of fetched) {
        syncTxStateQuestRow(txState, fetchedRow);
      }
    }
    rowsByQuestId = txState.fullQuestRows;
  } else {
    rowsByQuestId = new Map(
      (
        await tx.query.questProgresses.findMany({
          where: and(
            eq(questProgresses.userId, userId),
            questIds.length === 1
              ? eq(questProgresses.questId, questIds[0]!)
              : inArray(questProgresses.questId, questIds),
          ),
        })
      ).map((row) => [row.questId, row]),
    );
  }

  const allItems: { weaponId: string; quantity: number }[] = [];
  let totalCredits = 0;
  for (const delivery of deliveries) {
    for (const item of delivery.items) {
      if (item.quantity > 0) allItems.push(item);
    }
    if (delivery.credits > 0) totalCredits += delivery.credits;
  }
  await grantNow(tx, userId, allItems, totalCredits);
  if (txState) {
    for (const item of allItems) {
      txState.stash.set(
        item.weaponId,
        (txState.stash.get(item.weaponId) ?? 0) + item.quantity,
      );
    }
    txState.credits += totalCredits;
  }

  const workingByQuestId = new Map<string, Working>();
  for (const delivery of deliveries) {
    const row = rowsByQuestId.get(delivery.questId);
    const def = getMissionDefinitionById(delivery.questId);
    if (!row || !def) continue;
    let w = workingByQuestId.get(delivery.questId);
    if (!w) {
      w = { def, row, dirty: false };
      workingByQuestId.set(delivery.questId, w);
    }
    w.row.dialogueSeq += 1;
    for (const item of delivery.items)
      pushSystem(
        w,
        `[지급] ${itemLabel(item.weaponId)} ×${item.quantity}`,
        "BASE",
      );
    if (delivery.credits > 0)
      pushSystem(w, `[지급] ${delivery.credits} CR`, "BASE");
  }
  for (const w of workingByQuestId.values()) {
    await persist(tx, userId, w, txState);
  }
}

export type { MissionStatus };
