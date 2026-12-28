import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { CENTRAL_EXTRACTION_NODE_ID } from "@webgame/types";

import { and, eq } from "drizzle-orm";

import {
  characters,
  characterWeapons,
  questDeliveries,
  questProgresses,
  raidSessions,
  stashItems,
  weaponMasters,
} from "../db";
import type { StoredDialogueEntry } from "../logic/questDialogue";
import { firstMission, MISSION_CHAIN } from "../logic/story";
import { integrationFixture } from "../testing/integrationFixture";
import { pathToNode } from "../testing/mapRoute";
import {
  acceptFirstMission,
  advanceQuestDialogue,
  getQuestDialogue,
  journalView,
  markQuestDialogueRead,
  reportFirstMission,
} from "./quests";
import {
  finishMissionRaid,
  loadQuestProgressSummaries,
  recoverMissionRecord,
} from "./questDialogue";
import { extractRaid, navigateRaid, startRaid } from "./raid";

function command(raid: { id: string; version: number }) {
  return {
    raidId: raid.id,
    expectedVersion: raid.version,
    requestId: randomUUID(),
  };
}

async function stashQuantity(
  db: Awaited<ReturnType<typeof integrationFixture>>["db"],
  userId: string,
  itemId: string,
) {
  const rows = await db.query.stashItems.findMany({
    where: and(
      eq(stashItems.userId, userId),
      eq(stashItems.weaponMasterId, itemId),
    ),
  });
  return rows.reduce((sum, row) => sum + row.quantity, 0);
}

/** 질문 선택지를 거쳐 수락 선택지까지 진행한다. */
async function acceptThroughDialogue(
  db: Awaited<ReturnType<typeof integrationFixture>>["db"],
  userId: string,
  questId: string,
) {
  let view = await getQuestDialogue(db, userId, questId);
  for (let step = 0; step < 10 && view.status === "OFFERED"; step++) {
    if (view.pending.kind !== "CHOICE") break;
    const choices = view.pending.choices.filter((choice) => choice.enabled);
    const choice =
      choices.find((item) => item.label.includes("수락")) ?? choices.at(-1)!;
    const result = await advanceQuestDialogue(db, userId, questId, {
      requestId: randomUUID(),
      expectedSeq: view.seq,
      choiceId: choice.id,
    });
    assert.ok(result.ok);
    view = result.dialogue;
  }
  return view;
}

async function strongCharacter(
  fixture: Awaited<ReturnType<typeof integrationFixture>>,
) {
  const { db, character, weapon } = fixture;
  await db
    .update(characters)
    .set({ hp: 1000, maxHp: 1000 })
    .where(eq(characters.id, character.id));
  await db
    .update(weaponMasters)
    .set({ damage: 10000 })
    .where(eq(weaponMasters.id, weapon.id));
  await db.insert(characterWeapons).values({
    characterId: character.id,
    weaponMasterId: weapon.id,
    slotIndex: 0,
  });
}

test("실제 DB: 대화 진행은 같은 요청 재시도·중복 클릭·오래된 순번에도 지급품을 한 번만 준다", async (t) => {
  const { db, user } = await integrationFixture(t);
  const opened = await getQuestDialogue(db, user.id, firstMission.id);
  assert.equal(opened.status, "OFFERED");
  assert.equal(opened.pending.kind, "CHOICE");
  assert.ok(opened.transcript.length > 0);
  assert.ok(opened.transcript.every((entry) => entry.speaker.kind === "NPC"));
  // 질문 선택지(현장 위험)를 하나 거친 뒤 수락 노드로 간다. 질문 다음 대사의 플레이어 줄이 선택지 문구를 대신한다.
  const asked = await advanceQuestDialogue(db, user.id, firstMission.id, {
    requestId: randomUUID(),
    expectedSeq: opened.seq,
    choiceId:
      opened.pending.kind === "CHOICE" ? opened.pending.choices[0]!.id : "",
  });
  assert.ok(asked.ok);
  assert.equal(asked.dialogue.status, "OFFERED");
  assert.equal(
    asked.dialogue.transcript.filter((entry) => entry.speaker.kind === "PLAYER")
      .length,
    1,
  );
  const acceptChoice =
    asked.dialogue.pending.kind === "CHOICE"
      ? asked.dialogue.pending.choices.find((choice) =>
          choice.label.includes("수락"),
        )
      : undefined;
  assert.ok(acceptChoice);

  const request = {
    requestId: randomUUID(),
    expectedSeq: asked.dialogue.seq,
    choiceId: acceptChoice.id,
  };
  const [first, again] = await Promise.all([
    advanceQuestDialogue(db, user.id, firstMission.id, request),
    advanceQuestDialogue(db, user.id, firstMission.id, request),
  ]);
  assert.ok(first.ok && again.ok);
  assert.equal(first.dialogue.status, "ACTIVE");
  assert.deepEqual(again.dialogue.seq, first.dialogue.seq);

  const doubleClick = await advanceQuestDialogue(db, user.id, firstMission.id, {
    ...request,
    requestId: randomUUID(),
  });
  assert.equal(doubleClick.ok, false);
  assert.equal(doubleClick.dialogue.pending.kind, "AWAIT_OBJECTIVE");

  await assert.rejects(
    () =>
      advanceQuestDialogue(db, user.id, firstMission.id, {
        ...request,
        choiceId: "something-else",
      }),
    /different action/,
  );
  assert.equal(
    await stashQuantity(db, user.id, firstMission.supplyWeaponId),
    0,
  );
  const view = await getQuestDialogue(db, user.id, firstMission.id);
  assert.ok(view.transcript.some((entry) => entry.speaker.kind === "PLAYER"));
  assert.equal(
    (await journalView(db, user.id)).activeObjectives[0]?.targetNodeId,
    firstMission.targetNodeId,
  );
});

test("실제 DB: 탐사 중 회수한 임무는 탈출 후 보고 시 보상이 지급되며, 실패 후 재회수 시 유실 및 간략 로그만 남긴다", async (t) => {
  const fixture = await integrationFixture(t);
  const { db, user, character } = fixture;
  await strongCharacter(fixture);
  const { raid } = await startRaid(db, user.id, character.id);

  const accepted = await acceptThroughDialogue(db, user.id, firstMission.id);
  assert.equal(accepted.status, "ACTIVE");
  assert.equal(
    await stashQuantity(db, user.id, firstMission.supplyWeaponId),
    0,
  );

  const path = pathToNode(firstMission.targetNodeId);
  const result = await navigateRaid(db, user.id, character.id, {
    ...command(raid),
    path,
  });
  assert.equal(result.stopNodeId, firstMission.targetNodeId);
  const recovered = await journalView(db, user.id);
  assert.equal(recovered.mission.status, "RECOVERED");
  assert.ok((recovered.missions[0]?.unread ?? 0) > 0);

  // 탐사 중 사망 시 유실 로그가 남고 ACTIVE로 복귀한다.
  await db.transaction((tx) => finishMissionRaid(tx, user.id, raid.id, "DEAD"));
  const afterDeath = await getQuestDialogue(db, user.id, firstMission.id);
  assert.equal(afterDeath.status, "ACTIVE");
  assert.ok(
    afterDeath.transcript.some((entry) => entry.text.startsWith("[임무 중단]")),
  );
  const recoveryLineCountBefore = afterDeath.transcript.filter((entry) =>
    entry.text.includes("신호가 잡혔습니다"),
  ).length;
  assert.equal(recoveryLineCountBefore, 1);

  // 재회수 시 동일한 NPC 대사 대신 간략 시스템 로그만 남긴다.
  await db.transaction((tx) =>
    recoverMissionRecord(tx, user.id, raid.id, firstMission.id),
  );
  const reRecovered = await getQuestDialogue(db, user.id, firstMission.id);
  assert.equal(reRecovered.status, "RECOVERED");
  assert.ok(
    reRecovered.transcript.some((entry) =>
      entry.text.startsWith("[재회수 완료]"),
    ),
  );
  assert.equal(
    reRecovered.transcript.filter((entry) =>
      entry.text.includes("신호가 잡혔습니다"),
    ).length,
    1,
  );

  await db.transaction(async (tx) => {
    await tx
      .update(raidSessions)
      .set({ status: "EXTRACTED", endedAt: new Date() })
      .where(eq(raidSessions.id, raid.id));
    await tx
      .update(characters)
      .set({ isRaiding: false, activeRaidId: null })
      .where(eq(characters.id, character.id));
    await finishMissionRaid(tx, user.id, raid.id, "EXTRACTED");
  });
  const ready = await getQuestDialogue(db, user.id, firstMission.id);
  assert.equal(ready.status, "READY");
  assert.equal(ready.pending.kind, "CHOICE");
  await markQuestDialogueRead(db, user.id, firstMission.id, ready.seq);
  assert.equal((await journalView(db, user.id)).missions[0]?.unread, 0);

  await reportFirstMission(db, user.id);
  const done = await journalView(db, user.id);
  assert.equal(done.missions[0]?.status, "COMPLETE");
  assert.equal(done.mission.id, MISSION_CHAIN[1]!.id);
  assert.equal(
    await stashQuantity(db, user.id, firstMission.supplyWeaponId),
    1,
  );
  assert.equal(
    await stashQuantity(db, user.id, firstMission.rewardWeaponId),
    1,
  );
});

test("실제 DB: 거점 전용 보고 선택지는 탐사 중에 진행되지 않는다", async (t) => {
  const fixture = await integrationFixture(t);
  const { db, user, character } = fixture;
  await strongCharacter(fixture);
  await acceptFirstMission(db, user.id);
  const { raid } = await startRaid(db, user.id, character.id);
  const path = pathToNode(firstMission.targetNodeId);
  const result = await navigateRaid(db, user.id, character.id, {
    ...command(raid),
    path,
  });
  const back = await navigateRaid(db, user.id, character.id, {
    ...command({ id: raid.id, version: result.raid.version }),
    path: [...path].reverse(),
  });
  await db
    .update(raidSessions)
    .set({ currentNodeId: CENTRAL_EXTRACTION_NODE_ID })
    .where(eq(raidSessions.id, raid.id));
  await extractRaid(
    db,
    user.id,
    character.id,
    command({ id: raid.id, version: back.raid.version }),
  );
  const second = await startRaid(db, user.id, character.id);
  assert.ok(second.raid);
  const view = await getQuestDialogue(db, user.id, firstMission.id);
  assert.equal(view.pending.kind, "BASE_ONLY");
  const attempt = await advanceQuestDialogue(db, user.id, firstMission.id, {
    requestId: randomUUID(),
    expectedSeq: view.seq,
    choiceId:
      view.pending.kind === "BASE_ONLY" ? view.pending.choices[0]!.id : "",
  });
  assert.equal(attempt.ok, false);
  assert.equal(attempt.dialogue.status, "READY");
});

test("실제 DB: 대화 위치가 없는 기존 진행 기록은 상태값 기준으로 옮기고 지급품을 다시 주지 않는다", async (t) => {
  const { db, user } = await integrationFixture(t);
  await db.insert(questProgresses).values({
    userId: user.id,
    questId: firstMission.id,
    definitionVersion: 1,
    status: "ACTIVE",
  });
  const view = await getQuestDialogue(db, user.id, firstMission.id);
  assert.equal(view.pending.kind, "AWAIT_OBJECTIVE");
  assert.equal(view.seq, view.readSeq);
  assert.ok(view.transcript.some((entry) => entry.speaker.kind === "PLAYER"));
  assert.equal(
    await stashQuantity(db, user.id, firstMission.supplyWeaponId),
    0,
  );
  assert.equal((await journalView(db, user.id)).missions[0]?.unread, 0);
});

test("실제 DB: 4차 최 사장 의뢰를 거절하면 조 과장 공식 감사가 열리고, 목표 시설을 골라 수락한다", async (t) => {
  const { db, user } = await integrationFixture(t);
  // 1~3차를 완료한 상태를 만든다.
  for (const questId of [
    "hanlim-first-recovery",
    "hanlim-tier2-ration-audit",
    "hanlim-tier3-ward-manifest",
  ])
    await db.insert(questProgresses).values({
      userId: user.id,
      questId,
      definitionVersion: 1,
      status: "COMPLETE",
      completedAt: new Date(),
    });
  let view = await getQuestDialogue(db, user.id, "hanlim-second-contraband");
  assert.equal(view.pending.kind, "CHOICE");
  const decline =
    view.pending.kind === "CHOICE"
      ? view.pending.choices.find((choice) => choice.label.includes("거절"))
      : undefined;
  assert.ok(decline);
  const declined = await advanceQuestDialogue(
    db,
    user.id,
    "hanlim-second-contraband",
    {
      requestId: randomUUID(),
      expectedSeq: view.seq,
      choiceId: decline.id,
    },
  );
  assert.ok(declined.ok);
  assert.equal(declined.dialogue.status, "LOCKED");
  assert.deepEqual(declined.dialogue.pending, {
    kind: "END",
    outcome: "DECLINED",
  });
  const journal = await journalView(db, user.id);
  assert.ok(
    journal.missions.some(
      (mission) => mission.id === "hanlim-tier4-official-audit",
    ),
  );

  view = await getQuestDialogue(db, user.id, "hanlim-tier4-official-audit");
  const depot =
    view.pending.kind === "CHOICE"
      ? view.pending.choices.find((choice) => choice.label.includes("#842"))
      : undefined;
  assert.ok(depot);
  const accepted = await advanceQuestDialogue(
    db,
    user.id,
    "hanlim-tier4-official-audit",
    {
      requestId: randomUUID(),
      expectedSeq: view.seq,
      choiceId: depot.id,
    },
  );
  assert.ok(accepted.ok);
  assert.deepEqual(accepted.dialogue.objective, {
    targetNodeId: 842,
    targetLabel: "서포 물류 중계창",
  });
  assert.equal(
    (await journalView(db, user.id)).activeObjectives[0]?.targetNodeId,
    842,
  );
});

test("실제 DB: 다수 완료 퀘스트·긴 transcript 환경에서 저널/대화/정산 응답 동등성과 DB 전송량 감소를 검증한다", async (t) => {
  const fixture = await integrationFixture(t);
  const { db, user, character } = fixture;

  const buildLongTranscript = (
    contactId: string,
    count: number,
    tailText: string,
  ): StoredDialogueEntry[] => {
    const entries: StoredDialogueEntry[] = [];
    for (let i = 1; i <= count; i += 1) {
      entries.push({
        seq: Math.ceil(i / 2),
        speaker: i % 3 === 0 ? { kind: "PLAYER" } : { kind: "NPC", contactId },
        text: `[기록 #${i}] ${"장기 누적 대화 본문 텍스트 ".repeat(12)}`,
        pace: "NORMAL",
        pauseBeforeMs: 0,
        context: "BASE",
      });
    }
    entries.push({
      seq: Math.ceil(count / 2) + 1,
      speaker: { kind: "NPC", contactId },
      text: tailText,
      pace: "NORMAL",
      pauseBeforeMs: 0,
      context: "BASE",
    });
    entries.push({
      seq: Math.ceil(count / 2) + 1,
      speaker: { kind: "SYSTEM" },
      text: "[완료] 시스템 기록",
      pace: "INSTANT",
      pauseBeforeMs: 0,
      context: "BASE",
    });
    return entries;
  };

  // 1~3차 완료 퀘스트에 긴 transcript를 채워 넣는다.
  const completedIds = [
    "hanlim-first-recovery",
    "hanlim-tier2-ration-audit",
    "hanlim-tier3-ward-manifest",
  ] as const;
  for (const questId of completedIds) {
    const def = MISSION_CHAIN.find((m) => m.id === questId)!;
    const transcript = buildLongTranscript(
      def.issuerContactId,
      120,
      `${questId} 마지막 NPC 대사`,
    );
    const maxSeq = transcript.at(-1)!.seq;
    await db.insert(questProgresses).values({
      userId: user.id,
      questId,
      definitionVersion: def.version,
      status: "COMPLETE",
      outcome: "COMPLETE",
      dialogueSeq: maxSeq,
      readSeq: maxSeq,
      transcript,
      completedAt: new Date(),
    });
  }

  // 4차 의뢰를 열어 미읽음 상태의 대화를 생성한다.
  const opened = await getQuestDialogue(
    db,
    user.id,
    "hanlim-second-contraband",
  );
  assert.equal(opened.status, "OFFERED");
  assert.ok(opened.transcript.length > 0);

  // DB 전송량 비교: 전체 transcript 조회 vs 요약 프로젝션 조회
  const fullStart = performance.now();
  const fullRows = await db.query.questProgresses.findMany({
    where: eq(questProgresses.userId, user.id),
  });
  const fullDurationMs = performance.now() - fullStart;
  const fullBytes = Buffer.byteLength(JSON.stringify(fullRows), "utf8");

  const summaryStart = performance.now();
  const { summaries } = await loadQuestProgressSummaries(db, user.id);
  const summaryDurationMs = performance.now() - summaryStart;
  const summaryBytes = Buffer.byteLength(JSON.stringify(summaries), "utf8");

  assert.ok(
    summaryBytes < fullBytes * 0.2,
    `Expected summary bytes (${summaryBytes}) < 20% of full bytes (${fullBytes}); full=${fullDurationMs.toFixed(2)}ms, summary=${summaryDurationMs.toFixed(2)}ms`,
  );

  // journalView 응답이 전체 transcript 기반 계산과 완전히 일치하는지 검증
  const journal = await journalView(db, user.id);
  for (const questId of completedIds) {
    const item = journal.missions.find((m) => m.id === questId);
    assert.ok(item);
    assert.equal(item.unread, 0);
    assert.equal(item.lastMessagePreview, `${questId} 마지막 NPC 대사`);
  }
  const fourthItem = journal.missions.find(
    (m) => m.id === "hanlim-second-contraband",
  );
  assert.ok(fourthItem);
  assert.equal(fourthItem.unread, opened.transcript.length);
  const expectedUnreadNpc = [...opened.transcript]
    .reverse()
    .find((entry) => entry.speaker.kind === "NPC");
  assert.ok(expectedUnreadNpc);
  const unreadMsg = journal.unreadMessages.find(
    (m) => m.questId === "hanlim-second-contraband",
  );
  assert.ok(unreadMsg);
  assert.equal(unreadMsg.seq, expectedUnreadNpc.seq);
  assert.equal(unreadMsg.preview, expectedUnreadNpc.text);

  // markQuestDialogueRead 이후 미읽음 카운트·미읽음 메시지가 0건으로 갱신되어야 한다.
  const afterRead = await markQuestDialogueRead(
    db,
    user.id,
    "hanlim-second-contraband",
    opened.seq,
  );
  assert.equal(
    afterRead.missions.find((m) => m.id === "hanlim-second-contraband")?.unread,
    0,
  );
  assert.equal(
    afterRead.unreadMessages.some(
      (m) => m.questId === "hanlim-second-contraband",
    ),
    false,
  );

  // advanceQuestDialogue 응답의 journal도 완료 퀘스트 요약과 변경된 대상 퀘스트를 정확히 반영한다.
  const declineChoice =
    opened.pending.kind === "CHOICE"
      ? opened.pending.choices.find((c) => c.label.includes("거절"))
      : undefined;
  assert.ok(declineChoice);
  const advanced = await advanceQuestDialogue(
    db,
    user.id,
    "hanlim-second-contraband",
    {
      requestId: randomUUID(),
      expectedSeq: opened.seq,
      choiceId: declineChoice.id,
    },
  );
  assert.ok(advanced.ok);
  assert.equal(advanced.dialogue.status, "LOCKED");
  assert.equal(
    advanced.journal.missions.find((m) => m.id === completedIds[0])
      ?.lastMessagePreview,
    `${completedIds[0]} 마지막 NPC 대사`,
  );

  // finishMissionRaid + settleQuestDeliveries가 moved에 없는 퀘스트의 긴 transcript를 유실하지 않아야 한다.
  const { raid } = await startRaid(db, user.id, character.id);
  const movedQuestId = "hanlim-tier4-official-audit";
  const movedDef = MISSION_CHAIN.find((m) => m.id === movedQuestId)!;
  await db.insert(questProgresses).values({
    userId: user.id,
    questId: movedQuestId,
    definitionVersion: movedDef.version,
    status: "RECOVERED",
    recoveredRaidId: raid.id,
    dialogueSeq: 1,
    readSeq: 1,
  });
  const deliveryTargetQuestId = completedIds[0];
  const beforeDeliveryRow = await db.query.questProgresses.findFirst({
    where: and(
      eq(questProgresses.userId, user.id),
      eq(questProgresses.questId, deliveryTargetQuestId),
    ),
  });
  assert.ok(beforeDeliveryRow);
  const beforeTranscriptLen = beforeDeliveryRow.transcript.length;

  await db.insert(questDeliveries).values({
    userId: user.id,
    questId: deliveryTargetQuestId,
    raidId: raid.id,
    items: [],
    credits: 77,
  });

  await db.transaction((tx) =>
    finishMissionRaid(tx, user.id, raid.id, "EXTRACTED"),
  );

  const afterDeliveryRow = await db.query.questProgresses.findFirst({
    where: and(
      eq(questProgresses.userId, user.id),
      eq(questProgresses.questId, deliveryTargetQuestId),
    ),
  });
  assert.ok(afterDeliveryRow);
  assert.equal(afterDeliveryRow.transcript.length, beforeTranscriptLen + 1);
  assert.equal(
    afterDeliveryRow.transcript[0]?.text,
    beforeDeliveryRow.transcript[0]?.text,
  );
  assert.equal(afterDeliveryRow.transcript.at(-1)?.text, "[지급] 77 CR");
});
