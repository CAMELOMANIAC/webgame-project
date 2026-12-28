import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { buildApp } from "../app";
import {
  createDatabase,
  type DbOrTx,
  questDeliveries,
  type QuestProgress,
  questProgresses,
  type StashItem,
  stashItems,
  storyDisclosures,
  storyFlags,
  users,
  weaponMasters,
} from "../db";
import type { FlagValue } from "../logic/questDialogue";
import { firstMission, type MissionDefinition } from "../logic/story";
import {
  finishMissionRaid,
  loadDialogueState,
  loadDialogueTxContext,
  loadWorking,
  performDefaultChoice,
  settleQuestDeliveries,
  toQuestProgressSummary,
} from "./questDialogue";
import {
  acceptMission,
  advanceQuestDialogue,
  journalView,
  reportMission,
} from "./quests";

interface MockDbState {
  user: { id: string; credits: number; storyTier: number } | null;
  raidingChar: { id: string; activeRaidId: string } | null;
  pendingRetreat: { resolution: string | null } | null;
  questRows: Map<string, QuestProgress>;
  flags: Map<string, FlagValue>;
  stash: StashItem[];
  disclosures: {
    userId: string;
    kind: "RECORD" | "CONTACT";
    refId: string;
    sourceQuestId: string | null;
    disclosedAt: Date;
  }[];
  deliveries: {
    id: string;
    userId: string;
    questId: string;
    raidId: string;
    items: { weaponId: string; quantity: number }[];
    credits: number;
    deliveredAt: Date | null;
    createdAt: Date;
  }[];
}

interface QueryCounters {
  total: number;
  execute: number;
  charactersFindFirst: number;
  charactersFindMany: number;
  raidSessionsFindFirst: number;
  usersFindFirst: number;
  storyFlagsFindMany: number;
  questProgressesFindFirst: number;
  questProgressesFindMany: number;
  questProgressesSelect: number;
  stashItemsFindMany: number;
  storyDisclosuresFindMany: number;
  questProgressesInsert: number;
  questProgressesUpdate: number;
  storyFlagsInsert: number;
  storyDisclosuresInsert: number;
  stashItemsInsert: number;
  stashItemsUpdate: number;
  stashItemsDelete: number;
  usersUpdate: number;
  weaponMastersInsert: number;
  questDeliveriesInsert: number;
  questDeliveriesUpdate: number;
}

function emptyCounters(): QueryCounters {
  return {
    total: 0,
    execute: 0,
    charactersFindFirst: 0,
    charactersFindMany: 0,
    raidSessionsFindFirst: 0,
    usersFindFirst: 0,
    storyFlagsFindMany: 0,
    questProgressesFindFirst: 0,
    questProgressesFindMany: 0,
    questProgressesSelect: 0,
    stashItemsFindMany: 0,
    storyDisclosuresFindMany: 0,
    questProgressesInsert: 0,
    questProgressesUpdate: 0,
    storyFlagsInsert: 0,
    storyDisclosuresInsert: 0,
    stashItemsInsert: 0,
    stashItemsUpdate: 0,
    stashItemsDelete: 0,
    usersUpdate: 0,
    weaponMastersInsert: 0,
    questDeliveriesInsert: 0,
    questDeliveriesUpdate: 0,
  };
}

function makeQuestRow(
  userId: string,
  questId: string,
  overrides: Partial<QuestProgress> = {},
): QuestProgress {
  const now = new Date();
  return {
    userId,
    questId,
    definitionVersion: 1,
    status: "OFFERED",
    recoveredRaidId: null,
    acceptedAt: now,
    updatedAt: now,
    completedAt: null,
    objectiveId: null,
    dialogueNodeId: null,
    dialogueSeq: 1,
    readSeq: 0,
    transcript: [],
    choiceHistory: [],
    presentedChoices: null,
    outcome: null,
    lastRequestId: null,
    lastRequestFingerprint: null,
    ...overrides,
  };
}

function extractMatchingStrings(
  node: unknown,
  candidates: ReadonlySet<string>,
  found: Set<string> = new Set(),
): Set<string> {
  if (typeof node === "string") {
    if (candidates.has(node)) found.add(node);
    return found;
  }
  if (!node || typeof node !== "object") return found;
  if (Array.isArray(node)) {
    for (const item of node) extractMatchingStrings(item, candidates, found);
    return found;
  }
  const record = node as Record<string, unknown>;
  if ("value" in record) {
    extractMatchingStrings(record.value, candidates, found);
  }
  if ("queryChunks" in record) {
    extractMatchingStrings(record.queryChunks, candidates, found);
  }
  return found;
}

function createMockQuestEnv(
  initial?: Partial<MockDbState> & {
    onUsersFindFirst?: () => Promise<void>;
  },
) {
  const userId = initial?.user?.id ?? "u-test";
  const state: MockDbState = {
    user:
      initial && "user" in initial
        ? (initial.user ?? null)
        : { id: userId, credits: 500, storyTier: 0 },
    raidingChar: initial?.raidingChar ?? null,
    pendingRetreat: initial?.pendingRetreat ?? null,
    questRows: initial?.questRows ?? new Map(),
    flags: initial?.flags ?? new Map(),
    stash: initial?.stash ? [...initial.stash] : [],
    disclosures: initial?.disclosures ? [...initial.disclosures] : [],
    deliveries: initial?.deliveries ? [...initial.deliveries] : [],
  };

  let counters = emptyCounters();
  let inTransaction = false;
  let txTotal = 0;
  const capturedQuestColumns: unknown[] = [];
  const capturedQuestSelections: Record<string, unknown>[] = [];
  const onUsersFindFirst = initial?.onUsersFindFirst;

  const inc = (key: keyof Omit<QueryCounters, "total">) => {
    counters[key] += 1;
    counters.total += 1;
    if (inTransaction) txTotal += 1;
  };

  const tx = {
    execute: async () => {
      inc("execute");
      return state.user ? [state.user] : [];
    },
    select: (fields: Record<string, unknown>) => ({
      from: (table: unknown) => ({
        where: async () => {
          if (table === questProgresses) {
            inc("questProgressesSelect");
            capturedQuestSelections.push(fields);
            const hasTranscriptField = "transcript" in fields;
            const questIds = new Set(state.questRows.keys());
            const matchedTargets = hasTranscriptField
              ? extractMatchingStrings(fields.transcript, questIds)
              : new Set<string>();
            return [...state.questRows.values()].map((row) => {
              const summary = toQuestProgressSummary(row);
              if (!hasTranscriptField) return summary;
              return {
                ...summary,
                transcript: matchedTargets.has(row.questId)
                  ? [...row.transcript]
                  : null,
              };
            });
          }
          return [];
        },
      }),
    }),
    query: {
      characters: {
        findFirst: async () => {
          inc("charactersFindFirst");
          return state.raidingChar;
        },
        findMany: async () => {
          inc("charactersFindMany");
          return state.raidingChar ? [{ id: state.raidingChar.id }] : [];
        },
      },
      raidSessions: {
        findFirst: async () => {
          inc("raidSessionsFindFirst");
          return state.pendingRetreat
            ? { pendingRetreat: state.pendingRetreat }
            : null;
        },
      },
      users: {
        findFirst: async () => {
          inc("usersFindFirst");
          if (onUsersFindFirst) await onUsersFindFirst();
          return state.user ? { ...state.user } : undefined;
        },
      },
      storyFlags: {
        findMany: async () => {
          inc("storyFlagsFindMany");
          return [...state.flags.entries()].map(([key, value]) => ({
            userId,
            key,
            value,
            sourceQuestId: null,
            setAt: new Date(),
          }));
        },
      },
      questProgresses: {
        findFirst: async (args?: { where?: unknown }) => {
          inc("questProgressesFindFirst");
          const questIds = new Set(state.questRows.keys());
          const matched = args?.where
            ? extractMatchingStrings(args.where, questIds)
            : new Set<string>();
          if (matched.size > 0) {
            const targetId = [...matched][0]!;
            const row = state.questRows.get(targetId);
            return row
              ? { ...row, transcript: [...row.transcript] }
              : undefined;
          }
          const first = [...state.questRows.values()][0];
          return first
            ? { ...first, transcript: [...first.transcript] }
            : undefined;
        },
        findMany: async (args?: {
          columns?: Record<string, boolean>;
          where?: unknown;
        }) => {
          inc("questProgressesFindMany");
          capturedQuestColumns.push(args?.columns);
          const questIds = new Set(state.questRows.keys());
          const matched = args?.where
            ? extractMatchingStrings(args.where, questIds)
            : new Set<string>();
          const rows =
            matched.size > 0
              ? [...matched]
                  .map((id) => state.questRows.get(id))
                  .filter((row): row is QuestProgress => !!row)
              : [...state.questRows.values()];
          return rows.map((row) => ({
            ...row,
            transcript: [...row.transcript],
          }));
        },
      },
      stashItems: {
        findMany: async () => {
          inc("stashItemsFindMany");
          return state.stash.map((row) => ({ ...row }));
        },
      },
      storyDisclosures: {
        findMany: async () => {
          inc("storyDisclosuresFindMany");
          return state.disclosures.map((row) => ({ ...row }));
        },
      },
    },
    insert: (table: unknown) => ({
      values: (rawValues: unknown) => {
        const rows = Array.isArray(rawValues) ? rawValues : [rawValues];
        const applyInsert = () => {
          if (table === questProgresses) {
            inc("questProgressesInsert");
            const inserted: QuestProgress[] = [];
            for (const item of rows as Partial<QuestProgress>[]) {
              if (!item.questId || state.questRows.has(item.questId)) continue;
              const row = makeQuestRow(userId, item.questId, item);
              state.questRows.set(row.questId, row);
              inserted.push({ ...row });
            }
            return inserted;
          }
          if (table === storyFlags) {
            inc("storyFlagsInsert");
            for (const item of rows as { key: string; value: FlagValue }[]) {
              state.flags.set(item.key, item.value);
            }
            return [];
          }
          if (table === storyDisclosures) {
            inc("storyDisclosuresInsert");
            for (const item of rows as {
              kind: "RECORD" | "CONTACT";
              refId: string;
              sourceQuestId?: string;
            }[]) {
              if (
                !state.disclosures.some(
                  (d) => d.kind === item.kind && d.refId === item.refId,
                )
              ) {
                state.disclosures.push({
                  userId,
                  kind: item.kind,
                  refId: item.refId,
                  sourceQuestId: item.sourceQuestId ?? null,
                  disclosedAt: new Date(),
                });
              }
            }
            return [];
          }
          if (table === stashItems) {
            inc("stashItemsInsert");
            for (const item of rows as {
              userId: string;
              weaponMasterId: string;
              quantity: number;
            }[]) {
              state.stash.push({
                id: `stash-${state.stash.length + 1}`,
                userId: item.userId,
                weaponMasterId: item.weaponMasterId,
                quantity: item.quantity,
              });
            }
            return [];
          }
          if (table === weaponMasters) {
            inc("weaponMastersInsert");
            return [];
          }
          if (table === questDeliveries) {
            inc("questDeliveriesInsert");
            return [];
          }
          return [];
        };

        const chain = {
          onConflictDoNothing: () => ({
            returning: async () => applyInsert(),
            then: (resolve: (value: unknown) => void) => resolve(applyInsert()),
          }),
          onConflictDoUpdate: async () => applyInsert(),
          then: (resolve: (value: unknown) => void) => resolve(applyInsert()),
        };
        return chain;
      },
    }),
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: (whereClause?: unknown) => {
          const applyUpdate = () => {
            if (table === questProgresses) {
              inc("questProgressesUpdate");
              if (
                typeof values.dialogueSeq === "number" &&
                typeof values.dialogueNodeId !== "undefined"
              ) {
                const questIds = new Set(state.questRows.keys());
                const matched = whereClause
                  ? extractMatchingStrings(whereClause, questIds)
                  : new Set<string>();
                const targets =
                  matched.size > 0
                    ? [...matched]
                        .map((id) => state.questRows.get(id))
                        .filter((row): row is QuestProgress => !!row)
                    : [...state.questRows.values()];
                for (const row of targets) {
                  Object.assign(row, values);
                }
                return [];
              }
              if (values.status === "READY" || values.status === "ACTIVE") {
                const moved: QuestProgress[] = [];
                for (const row of state.questRows.values()) {
                  if (row.status === "RECOVERED") {
                    row.status = values.status;
                    if (values.recoveredRaidId === null)
                      row.recoveredRaidId = null;
                    moved.push({ ...row });
                  }
                }
                return moved;
              }
              return [];
            }
            if (table === users) {
              inc("usersUpdate");
              return state.user ? [{ id: state.user.id }] : [];
            }
            if (table === stashItems) {
              inc("stashItemsUpdate");
              return [];
            }
            if (table === questDeliveries) {
              inc("questDeliveriesUpdate");
              const unsettled = state.deliveries.filter(
                (d) => d.deliveredAt === null,
              );
              const now = new Date();
              for (const d of unsettled) d.deliveredAt = now;
              return unsettled;
            }
            return [];
          };
          return {
            returning: async () => applyUpdate(),
            then: (resolve: (value: unknown) => void) => resolve(applyUpdate()),
          };
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: async () => {
        if (table === stashItems) inc("stashItemsDelete");
      },
    }),
  };

  const database = createDatabase(
    "postgresql://test:test@127.0.0.1:1/webgame_test",
  );
  Reflect.set(
    database,
    "transaction",
    async (cb: (client: unknown) => Promise<unknown>) => {
      inTransaction = true;
      try {
        return await cb(tx);
      } finally {
        inTransaction = false;
      }
    },
  );
  Reflect.set(database, "query", tx.query);
  Reflect.set(database, "select", tx.select);
  Reflect.set(database, "insert", tx.insert);
  Reflect.set(database, "update", tx.update);
  Reflect.set(database, "delete", tx.delete);

  return {
    userId,
    state,
    database,
    tx: tx as unknown as DbOrTx,
    getCounters: () => ({ ...counters, txTotal }),
    resetCounters: () => {
      counters = emptyCounters();
      txTotal = 0;
    },
    capturedQuestColumns,
    capturedQuestSelections,
  };
}

test("POST /user/:userId/quests/:questId/dialogue/advance 단일 호출은 7회 이하의 DB 쿼리로 완료되고 409·멱등성 계약을 유지한다", async (t) => {
  const env = createMockQuestEnv();
  t.after(() => env.database.$disconnect());
  const app = buildApp({ database: env.database, logger: false });
  t.after(() => app.close());

  // 먼저 대화를 열어 초기 OFFERED 행을 만든다.
  const opened = await app.inject({
    method: "GET",
    url: `/user/${env.userId}/quests/${firstMission.id}/dialogue`,
    headers: { "x-dev-user-id": env.userId },
  });
  assert.equal(opened.statusCode, 200);
  const openedBody = opened.json();
  assert.equal(openedBody.status, "OFFERED");
  assert.equal(openedBody.pending.kind, "CHOICE");

  // 1) 질문 선택지 클릭: 단일 트랜잭션 쿼리 수가 7회 이하여야 한다(Fastify 인증 미들웨어 users.findFirst 1회 제외).
  env.resetCounters();
  const askRequestId = randomUUID();
  const askRes = await app.inject({
    method: "POST",
    url: `/user/${env.userId}/quests/${firstMission.id}/dialogue/advance`,
    headers: { "x-dev-user-id": env.userId },
    payload: {
      requestId: askRequestId,
      expectedSeq: openedBody.seq,
      choiceId: openedBody.pending.choices[0].id,
    },
  });
  assert.equal(askRes.statusCode, 200);
  const askCounts = env.getCounters();
  assert.ok(
    askCounts.txTotal <= 7,
    `Expected <= 7 tx DB queries on dialogue/advance, got ${askCounts.txTotal} (${JSON.stringify(askCounts)})`,
  );
  // 상태 테이블 중복 조회 금지 확인
  assert.equal(askCounts.storyFlagsFindMany, 1);
  assert.equal(askCounts.questProgressesSelect, 1);
  assert.equal(askCounts.questProgressesFindMany, 0);
  assert.equal(askCounts.stashItemsFindMany, 1);
  assert.equal(askCounts.questProgressesFindFirst, 0);
  assert.equal(askCounts.storyDisclosuresFindMany, 1);
  assert.equal(askCounts.questProgressesUpdate, 1);

  // 2) 수락 선택지(ACCEPT_OBJECTIVE 효과 포함) 클릭: 역시 7회 이하
  const askBody = askRes.json();
  const acceptChoice = askBody.dialogue.pending.choices.find(
    (c: { label: string }) => c.label.includes("수락"),
  );
  assert.ok(acceptChoice);
  env.resetCounters();
  const acceptRequestId = randomUUID();
  const acceptRes = await app.inject({
    method: "POST",
    url: `/user/${env.userId}/quests/${firstMission.id}/dialogue/advance`,
    headers: { "x-dev-user-id": env.userId },
    payload: {
      requestId: acceptRequestId,
      expectedSeq: askBody.dialogue.seq,
      choiceId: acceptChoice.id,
    },
  });
  assert.equal(acceptRes.statusCode, 200);
  const acceptBody = acceptRes.json();
  assert.equal(acceptBody.dialogue.status, "ACTIVE");
  assert.equal(acceptBody.journal.mission.status, "ACTIVE");
  assert.equal(
    acceptBody.journal.activeObjectives[0]?.targetNodeId,
    firstMission.targetNodeId,
  );
  const acceptCounts = env.getCounters();
  assert.ok(
    acceptCounts.txTotal <= 7,
    `Expected <= 7 tx DB queries on ACCEPT_OBJECTIVE advance, got ${acceptCounts.txTotal}`,
  );

  // 3) 동일 requestId 재시도(멱등성): 200 반환 및 persist 미실행(6회 이하)
  env.resetCounters();
  const replayRes = await app.inject({
    method: "POST",
    url: `/user/${env.userId}/quests/${firstMission.id}/dialogue/advance`,
    headers: { "x-dev-user-id": env.userId },
    payload: {
      requestId: acceptRequestId,
      expectedSeq: askBody.dialogue.seq,
      choiceId: acceptChoice.id,
    },
  });
  assert.equal(replayRes.statusCode, 200);
  assert.equal(replayRes.json().dialogue.seq, acceptBody.dialogue.seq);
  assert.ok(env.getCounters().txTotal <= 6);

  // 4) 오래된 expectedSeq(409 충돌): QUEST_DIALOGUE_CONFLICT + 최신 dialogue/journal 반환
  env.resetCounters();
  const conflictRes = await app.inject({
    method: "POST",
    url: `/user/${env.userId}/quests/${firstMission.id}/dialogue/advance`,
    headers: { "x-dev-user-id": env.userId },
    payload: {
      requestId: randomUUID(),
      expectedSeq: askBody.dialogue.seq,
      choiceId: acceptChoice.id,
    },
  });
  assert.equal(conflictRes.statusCode, 409);
  assert.equal(conflictRes.json().code, "QUEST_DIALOGUE_CONFLICT");
  assert.equal(conflictRes.json().dialogue.status, "ACTIVE");
  assert.ok(env.getCounters().txTotal <= 6);
});

test("loadDialogueState 단독 호출은 questProgresses에서 transcript·presentedChoices를 제외한 판정 컬럼만 프로젝션 조회한다", async (t) => {
  const env = createMockQuestEnv();
  t.after(() => env.database.$disconnect());

  await loadDialogueState(env.tx, env.userId, { kind: "BASE", raidId: null });
  assert.equal(env.capturedQuestColumns.length, 1);
  assert.deepEqual(env.capturedQuestColumns[0], {
    questId: true,
    status: true,
    outcome: true,
    objectiveId: true,
    choiceHistory: true,
  });
});

test("다중 CONSUME_ITEMS 효과는 아이템 수가 늘어도 O(1) 창고 쿼리로 차감하고 후속 선택지 조건과 시스템 로그 순서를 유지한다", async (t) => {
  const runConsumeScenario = async (itemCount: number) => {
    const items = Array.from({ length: itemCount }, (_, idx) => ({
      weaponId: `mat-${idx}`,
      quantity: 2,
    }));
    const stash: StashItem[] = items.map((item, idx) => ({
      id: `st-${idx}`,
      userId: "u-consume",
      weaponMasterId: item.weaponId,
      quantity: 2,
    }));
    const syntheticDef: MissionDefinition = {
      ...firstMission,
      id: "synthetic-consume-mission",
      announceEffects: true,
      dialogue: {
        entry: "step1",
        nodes: {
          step1: {
            id: "step1",
            kind: "CHOICE",
            availability: "BASE_ONLY",
            lines: [{ speaker: "issuer", text: "물자를 전달해 주십시오." }],
            choices: [
              {
                id: "handover",
                label: "전달한다",
                effects: [
                  { type: "CONSUME_ITEMS", items },
                  { type: "SPEND_CREDITS", amount: 100 },
                ],
                next: "step2",
              },
              {
                id: "later",
                label: "나중에",
                next: "done",
              },
            ],
          },
          step2: {
            id: "step2",
            kind: "CHOICE",
            availability: "BASE_ONLY",
            lines: [{ speaker: "issuer", text: "추가 전달이 가능합니까?" }],
            choices: [
              {
                id: "need-item",
                label: "다시 전달",
                condition: { type: "HAS_ITEM", itemId: "mat-0", quantity: 1 },
                conditionLabel: "물자 필요",
                next: "done",
              },
              {
                id: "need-credits",
                label: "추가 지원금",
                condition: { type: "CREDITS_GTE", amount: 100 },
                conditionLabel: "크레딧 부족",
                next: "done",
              },
              {
                id: "finish",
                label: "마친다",
                next: "done",
              },
            ],
          },
          done: {
            id: "done",
            kind: "END",
            outcome: "COMPLETE",
            lines: [{ speaker: "issuer", text: "완료되었습니다." }],
          },
        },
      },
    };

    const env = createMockQuestEnv({
      user: { id: "u-consume", credits: 120, storyTier: 0 },
      stash,
    });
    t.after(() => env.database.$disconnect());

    const txState = await loadDialogueTxContext(env.tx, env.userId);
    const w = await loadWorking(
      env.tx,
      env.userId,
      syntheticDef,
      { kind: "BASE", raidId: null },
      { create: true },
      txState,
    );
    assert.ok(w);
    env.resetCounters();

    const moved = await performDefaultChoice(
      env.tx,
      env.userId,
      w,
      { kind: "BASE", raidId: null },
      (choice) => choice.id === "handover",
      txState,
    );
    assert.equal(moved, true);

    // 메모리 스냅샷이 즉시 동기화되어 후속 선택지 조건이 DB 재조회 없이 비활성화되어야 한다.
    const nextChoices = w.row.presentedChoices?.choices ?? [];
    assert.equal(nextChoices.find((c) => c.id === "need-item")?.enabled, false);
    assert.equal(
      nextChoices.find((c) => c.id === "need-credits")?.enabled,
      false,
    );
    assert.equal(nextChoices.find((c) => c.id === "finish")?.enabled, true);
    assert.equal(txState.credits, 20);
    assert.equal(txState.stash.size, 0);

    // 시스템 메시지 순서가 입력 순서와 정확히 일치해야 한다.
    const systemTexts = w.row.transcript
      .filter((entry) => entry.speaker.kind === "SYSTEM")
      .map((entry) => entry.text);
    assert.deepEqual(systemTexts, [
      ...items.map((item) => `[전달] ${item.weaponId} ×${item.quantity}`),
      "[전달] 100 CR",
    ]);

    return env.getCounters();
  };

  const small = await runConsumeScenario(2);
  const large = await runConsumeScenario(10);
  assert.deepEqual(large, small);
  assert.equal(large.stashItemsFindMany, 1);
  assert.equal(large.stashItemsDelete, 1);
  assert.equal(large.usersUpdate, 1);
  // 상태 테이블 재조회 0회
  assert.equal(large.storyFlagsFindMany, 0);
  assert.equal(large.questProgressesFindMany, 0);
  assert.equal(large.usersFindFirst, 0);
});

test("효과 목록(SET_FLAG·UNLOCK_QUEST·DISCLOSE·크레딧·RAISE_STORY_TIER)은 유형별 일괄 쓰기 후 분기와 저널에 즉시 반영된다", async (t) => {
  const syntheticDef: MissionDefinition = {
    ...firstMission,
    id: "synthetic-batch-effects",
    grantsStoryTier: 2,
    announceEffects: true,
    dialogue: {
      entry: "start",
      nodes: {
        start: {
          id: "start",
          kind: "CHOICE",
          availability: "BASE_ONLY",
          lines: [{ speaker: "issuer", text: "선택하십시오." }],
          choices: [
            {
              id: "go",
              label: "진행",
              effects: [
                { type: "SET_FLAG", key: "route", value: "alpha" },
                { type: "SET_FLAG", key: "bonus", value: true },
                {
                  type: "UNLOCK_QUEST",
                  questId: "hanlim-tier4-official-audit",
                },
                {
                  type: "DISCLOSE",
                  recordIds: ["record-1"],
                  contactIds: ["contact-1"],
                },
                { type: "GRANT_CREDITS", amount: 50 },
              ],
              next: "branch_check",
            },
          ],
        },
        branch_check: {
          id: "branch_check",
          kind: "BRANCH",
          cases: [
            {
              when: { type: "FLAG", key: "route", equals: "alpha" },
              next: "alpha_lines",
            },
          ],
          otherwise: "fallback_end",
        },
        alpha_lines: {
          id: "alpha_lines",
          kind: "LINES",
          lines: [{ speaker: "issuer", text: "알파 분기 확인." }],
          effects: [
            { type: "SET_FLAG", key: "alpha_visited", value: true },
            { type: "DISCLOSE", recordIds: ["record-2"] },
            { type: "GRANT_CREDITS", amount: 75 },
          ],
          next: "complete_end",
        },
        complete_end: {
          id: "complete_end",
          kind: "END",
          outcome: "COMPLETE",
          lines: [{ speaker: "issuer", text: "임무 완료." }],
        },
        fallback_end: {
          id: "fallback_end",
          kind: "END",
          outcome: "DECLINED",
          lines: [{ speaker: "issuer", text: "분기 실패." }],
        },
      },
    },
  };

  const env = createMockQuestEnv({
    user: { id: "u-batch", credits: 100, storyTier: 0 },
  });
  t.after(() => env.database.$disconnect());

  const txState = await loadDialogueTxContext(env.tx, env.userId);
  const w = await loadWorking(
    env.tx,
    env.userId,
    syntheticDef,
    { kind: "BASE", raidId: null },
    { create: true },
    txState,
  );
  assert.ok(w);
  env.resetCounters();

  await performDefaultChoice(
    env.tx,
    env.userId,
    w,
    { kind: "BASE", raidId: null },
    () => true,
    txState,
  );

  // 분기가 SET_FLAG 결과를 메모리에서 즉시 읽어 alpha_lines → complete_end로 도달해야 한다.
  assert.equal(w.row.status, "COMPLETE");
  assert.equal(w.row.outcome, "COMPLETE");
  assert.equal(txState.storyTier, 2);
  assert.equal(txState.credits, 225);
  assert.equal(txState.flags.get("route"), "alpha");
  assert.equal(txState.flags.get("alpha_visited"), true);
  assert.equal(txState.flags.get("unlock:hanlim-tier4-official-audit"), true);

  const counts = env.getCounters();
  // SET_FLAG(3건) + UNLOCK_QUEST(1건) → 1회 배치 upsert
  assert.equal(counts.storyFlagsInsert, 1);
  // DISCLOSE(2건) → 1회 배치 insert
  assert.equal(counts.storyDisclosuresInsert, 1);
  // GRANT_CREDITS(2건) + END RAISE_STORY_TIER(1건) → 1회 User update
  assert.equal(counts.usersUpdate, 1);
  // 상태 테이블 재조회 0회
  assert.equal(counts.storyFlagsFindMany, 0);
  assert.equal(counts.questProgressesFindMany, 0);

  // journalView에 txState를 전달하면 storyDisclosures 1회만 조회하고 최신 storyTier와 해금 임무를 반영한다.
  env.resetCounters();
  const journal = await journalView(env.tx, env.userId, txState);
  assert.equal(journal.storyTier, 2);
  assert.ok(
    journal.missions.some((m) => m.id === "hanlim-tier4-official-audit"),
  );
  const journalCounts = env.getCounters();
  assert.equal(journalCounts.total, 1);
  assert.equal(journalCounts.storyDisclosuresFindMany, 1);
});

test("settleQuestDeliveries는 동일 임무에 여러 배달이 누적되어도 grantNow 1회·persist 1회(상수 쿼리)로 정산한다", async (t) => {
  const runSettlement = async (deliveryCount: number) => {
    const questRow = makeQuestRow("u-settle", firstMission.id, {
      status: "ACTIVE",
      dialogueSeq: 3,
      dialogueNodeId: firstMission.dialogue.entry,
    });
    const deliveries = Array.from({ length: deliveryCount }, (_, idx) => ({
      id: `del-${idx}`,
      userId: "u-settle",
      questId: firstMission.id,
      raidId: "raid-1",
      items: [{ weaponId: firstMission.supplyWeaponId, quantity: 1 }],
      credits: 25,
      deliveredAt: null,
      createdAt: new Date(),
    }));
    const env = createMockQuestEnv({
      user: { id: "u-settle", credits: 0, storyTier: 0 },
      questRows: new Map([[firstMission.id, questRow]]),
      deliveries,
    });
    t.after(() => env.database.$disconnect());

    await settleQuestDeliveries(env.tx, env.userId, "raid-1");
    const updatedRow = env.state.questRows.get(firstMission.id)!;
    assert.equal(updatedRow.dialogueSeq, 3 + deliveryCount);
    const systemEntries = updatedRow.transcript.filter(
      (e) => e.speaker.kind === "SYSTEM",
    );
    assert.equal(systemEntries.length, deliveryCount * 2);
    return env.getCounters();
  };

  const one = await runSettlement(1);
  const six = await runSettlement(6);
  assert.deepEqual(six, one);
  assert.equal(six.questDeliveriesUpdate, 1);
  assert.equal(six.weaponMastersInsert, 1);
  assert.equal(six.stashItemsFindMany, 1);
  assert.equal(six.stashItemsInsert, 1);
  assert.equal(six.usersUpdate, 1);
  assert.equal(six.questProgressesUpdate, 1);
});

test("acceptMission·reportMission·finishMissionRaid는 트랜잭션 내 상태 스냅샷을 1회만 적재해 공유한다", async (t) => {
  const env = createMockQuestEnv();
  t.after(() => env.database.$disconnect());

  // acceptMission (질문 + 수락 다단계 루프 + journalView)
  const acceptedJournal = await acceptMission(
    env.database,
    env.userId,
    firstMission.id,
  );
  assert.equal(acceptedJournal.mission.status, "ACTIVE");
  const acceptCounts = env.getCounters();
  assert.equal(acceptCounts.storyFlagsFindMany, 1);
  assert.equal(acceptCounts.questProgressesSelect, 1);
  assert.equal(acceptCounts.questProgressesFindMany, 0);
  assert.equal(acceptCounts.stashItemsFindMany, 1);
  assert.equal(acceptCounts.usersFindFirst, 1);
  assert.equal(acceptCounts.charactersFindFirst, 0);

  // 회수 후 탐사 탈출(finishMissionRaid)
  const row = env.state.questRows.get(firstMission.id)!;
  row.status = "RECOVERED";
  row.recoveredRaidId = "raid-extract";
  env.resetCounters();
  await finishMissionRaid(env.tx, env.userId, "raid-extract", "EXTRACTED");
  const finishCounts = env.getCounters();
  assert.equal(finishCounts.storyFlagsFindMany, 1);
  assert.equal(finishCounts.questProgressesSelect, 1);
  assert.equal(finishCounts.questProgressesFindMany, 0);
  assert.equal(finishCounts.stashItemsFindMany, 1);

  // reportMission (보고 완료 + 보상 지급 + journalView)
  env.resetCounters();
  const reportedJournal = await reportMission(
    env.database,
    env.userId,
    firstMission.id,
  );
  assert.equal(reportedJournal.missions[0]?.status, "COMPLETE");
  assert.equal(reportedJournal.storyTier, firstMission.grantsStoryTier);
  const reportCounts = env.getCounters();
  assert.equal(reportCounts.storyFlagsFindMany, 1);
  assert.equal(reportCounts.questProgressesSelect, 1);
  assert.equal(reportCounts.questProgressesFindMany, 0);
  assert.equal(reportCounts.usersFindFirst, 1);
  assert.equal(reportCounts.charactersFindFirst, 0);
});

test("advanceQuestDialogue는 연속 호출(질문 → 수락)에서도 매 트랜잭션마다 새 스냅샷을 사용하며 외부 캐시를 남기지 않는다", async (t) => {
  const env = createMockQuestEnv();
  t.after(() => env.database.$disconnect());

  const txState = await loadDialogueTxContext(env.tx, env.userId);
  const w = await loadWorking(
    env.tx,
    env.userId,
    firstMission,
    { kind: "BASE", raidId: null },
    { create: true },
    txState,
  );
  assert.ok(w);

  // 외부에서 DB 플래그가 바뀌었을 때 다음 advanceQuestDialogue는 새 스냅샷을 적재해야 한다.
  env.state.flags.set("external_flag", true);
  const res = await advanceQuestDialogue(
    env.database,
    env.userId,
    firstMission.id,
    {
      requestId: randomUUID(),
      expectedSeq: w.row.dialogueSeq,
      choiceId: w.row.presentedChoices!.choices[0]!.id,
    },
  );
  assert.equal(res.ok, true);
});

test("loadDialogueTxContext는 targetQuestId 미지정 시 transcript를 제외하고, 지정 시 대상 퀘스트만 fullQuestRows에 적재한다", async (t) => {
  const otherQuestId = "hanlim-tier2-ration-audit";
  const questRows = new Map<string, QuestProgress>([
    [
      firstMission.id,
      makeQuestRow("u-proj", firstMission.id, {
        status: "COMPLETE",
        dialogueSeq: 3,
        readSeq: 3,
        transcript: [
          {
            seq: 1,
            speaker: { kind: "NPC", contactId: firstMission.issuerContactId },
            text: "첫 번째 임무 기록",
            pace: "NORMAL",
            pauseBeforeMs: 0,
            context: "BASE",
          },
        ],
      }),
    ],
    [
      otherQuestId,
      makeQuestRow("u-proj", otherQuestId, {
        status: "ACTIVE",
        dialogueSeq: 2,
        readSeq: 1,
        transcript: [
          {
            seq: 2,
            speaker: { kind: "NPC", contactId: firstMission.issuerContactId },
            text: "두 번째 임무 최신 대사",
            pace: "NORMAL",
            pauseBeforeMs: 0,
            context: "BASE",
          },
        ],
      }),
    ],
  ]);

  const env = createMockQuestEnv({
    user: { id: "u-proj", credits: 100, storyTier: 1 },
    questRows,
  });
  t.after(() => env.database.$disconnect());

  // 1) targetQuestId 없음: transcript 필드 없이 요약 프로젝션만 수행
  const summaryOnly = await loadDialogueTxContext(env.tx, env.userId);
  assert.equal(env.capturedQuestSelections.length, 1);
  assert.equal("transcript" in env.capturedQuestSelections[0]!, false);
  assert.ok("unreadCount" in env.capturedQuestSelections[0]!);
  assert.ok("lastMessagePreview" in env.capturedQuestSelections[0]!);
  assert.ok("latestUnreadNpcEntry" in env.capturedQuestSelections[0]!);
  assert.equal(summaryOnly.questRows.size, 2);
  assert.equal(summaryOnly.fullQuestRows.size, 0);
  assert.equal(summaryOnly.questRows.get(firstMission.id)?.unreadCount, 0);
  assert.equal(summaryOnly.questRows.get(otherQuestId)?.unreadCount, 1);
  assert.equal(
    summaryOnly.questRows.get(otherQuestId)?.lastMessagePreview,
    "두 번째 임무 최신 대사",
  );

  // 2) targetQuestId 지정: 대상 퀘스트만 fullQuestRows에 적재
  const targeted = await loadDialogueTxContext(
    env.tx,
    env.userId,
    undefined,
    otherQuestId,
  );
  assert.equal(targeted.questRows.size, 2);
  assert.equal(targeted.fullQuestRows.size, 1);
  assert.equal(targeted.fullQuestRows.has(otherQuestId), true);
  assert.equal(targeted.fullQuestRows.has(firstMission.id), false);
  assert.equal(
    targeted.fullQuestRows.get(otherQuestId)?.transcript[0]?.text,
    "두 번째 임무 최신 대사",
  );
});

test("비-트랜잭션 journalView는 users.findFirst를 questProgresses·storyFlags·storyDisclosures와 병렬 실행하고 미존재 유저는 404를 반환한다", async (t) => {
  let releaseUser!: () => void;
  const userGate = new Promise<void>((resolve) => {
    releaseUser = resolve;
  });

  const env = createMockQuestEnv({
    user: { id: "u-parallel", credits: 0, storyTier: 0 },
    questRows: new Map([
      [
        firstMission.id,
        makeQuestRow("u-parallel", firstMission.id, {
          status: "ACTIVE",
          dialogueSeq: 2,
          readSeq: 1,
          transcript: [
            {
              seq: 2,
              speaker: { kind: "SYSTEM" },
              text: "[시스템 전용 로그]",
              pace: "INSTANT",
              pauseBeforeMs: 0,
              context: "BASE",
            },
          ],
        }),
      ],
    ]),
    onUsersFindFirst: () => userGate,
  });
  t.after(() => env.database.$disconnect());

  const pending = journalView(env.database, env.userId);
  // users.findFirst가 아직 완료되기 전에 나머지 3개 조회가 이미 병렬 시작되어야 한다.
  await Promise.resolve();
  const inFlight = env.getCounters();
  assert.equal(inFlight.usersFindFirst, 1);
  assert.equal(inFlight.questProgressesSelect, 1);
  assert.equal(inFlight.storyFlagsFindMany, 1);
  assert.equal(inFlight.storyDisclosuresFindMany, 1);

  releaseUser();
  const view = await pending;
  // SYSTEM 대사만 있으면 lastMessagePreview는 NULL이므로 offerFirstLine으로 폴백한다.
  assert.equal(view.missions[0]?.unread, 1);
  assert.equal(view.unreadMessages.length, 0);
  assert.ok(view.missions[0]!.lastMessagePreview.length > 0);
  assert.notEqual(view.missions[0]?.lastMessagePreview, "[시스템 전용 로그]");

  // 유저가 없으면 404 InventoryError
  const missingEnv = createMockQuestEnv({ user: null });
  t.after(() => missingEnv.database.$disconnect());
  await assert.rejects(
    () => journalView(missingEnv.database, "missing-user"),
    (error: unknown) =>
      error instanceof Error &&
      error.message === "User not found" &&
      (error as { statusCode?: number }).statusCode === 404,
  );
});

test("settleQuestDeliveries는 txState에 transcript가 미로드된 비-moved 퀘스트의 기존 대화 기록을 보충 조회해 유실 없이 보존한다", async (t) => {
  const existingEntry = {
    seq: 1,
    speaker: {
      kind: "NPC" as const,
      contactId: firstMission.issuerContactId,
    },
    text: "기존 대화 기록이 보존되어야 합니다.",
    pace: "NORMAL" as const,
    pauseBeforeMs: 0,
    context: "BASE" as const,
  };
  const questRow = makeQuestRow("u-lazy-settle", firstMission.id, {
    status: "ACTIVE",
    dialogueSeq: 1,
    readSeq: 1,
    dialogueNodeId: firstMission.dialogue.entry,
    transcript: [existingEntry],
  });
  const env = createMockQuestEnv({
    user: { id: "u-lazy-settle", credits: 0, storyTier: 0 },
    questRows: new Map([[firstMission.id, questRow]]),
    deliveries: [
      {
        id: "del-lazy-1",
        userId: "u-lazy-settle",
        questId: firstMission.id,
        raidId: "raid-lazy",
        items: [{ weaponId: firstMission.supplyWeaponId, quantity: 1 }],
        credits: 50,
        deliveredAt: null,
        createdAt: new Date(),
      },
    ],
  });
  t.after(() => env.database.$disconnect());

  // targetQuestId 없이 로드하여 fullQuestRows가 비어 있는 상태를 만든다.
  const txState = await loadDialogueTxContext(env.tx, env.userId);
  assert.equal(txState.fullQuestRows.size, 0);
  env.resetCounters();

  await settleQuestDeliveries(env.tx, env.userId, "raid-lazy", txState);

  const counts = env.getCounters();
  // 미로드된 대상 퀘스트만 보충 조회(1회) 후 persist
  assert.equal(counts.questProgressesFindMany, 1);
  assert.equal(counts.questProgressesUpdate, 1);
  const saved = env.state.questRows.get(firstMission.id)!;
  assert.equal(saved.transcript.length, 3);
  assert.equal(saved.transcript[0]?.text, existingEntry.text);
  assert.ok(saved.transcript[1]?.text.startsWith("[지급]"));
  assert.equal(saved.transcript[2]?.text, "[지급] 50 CR");
  // txState 요약도 최신 상태로 동기화되어야 한다.
  assert.equal(txState.questRows.get(firstMission.id)?.dialogueSeq, 2);
  assert.equal(txState.questRows.get(firstMission.id)?.unreadCount, 2);
  assert.equal(
    txState.questRows.get(firstMission.id)?.lastMessagePreview,
    existingEntry.text,
  );
});
