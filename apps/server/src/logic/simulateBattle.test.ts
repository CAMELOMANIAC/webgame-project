import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  ALL_CATALOG_ITEMS,
  type BattleCombatant,
  type BattleEvent,
  CONSUMABLES,
  ENEMY_ARCHETYPES,
  formatSynergySummary,
  GENE_CATALOG,
  getCatalogItemById,
  getWeaponTags,
  resolveCatalogWeaponData,
  type WeaponData,
} from "@webgame/types";
import {
  MAX_ACTIVE_SUMMONS_PER_SUMMONER,
  MAX_HASTE_OVERFLOW_CRIT_BONUS,
  MAX_HASTE_OVERFLOW_DAMAGE_BONUS,
  MAX_TOTAL_COMBATANTS,
  MAX_TOTAL_SUMMONS_PER_BATTLE,
  simulateBattle,
} from "./simulateBattle";

function weapon(overrides: Partial<WeaponData> = {}): WeaponData {
  return {
    id: "test-weapon",
    name: "테스트 무기",
    damage: 100,
    staminaCost: 10,
    cooldownTicks: 2,
    castTicks: 0,
    weight: 1,
    value: 1,
    ...overrides,
  };
}

function player(
  id: string,
  teamId: string,
  overrides: Partial<BattleCombatant> = {},
): BattleCombatant {
  return {
    id,
    teamId,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 0,
    weight: 0,
    maxWeight: 60,
    time: 0,
    currentWeaponIndex: 0,
    weapons: [null, null, null, null, null, null],
    ...overrides,
  };
}

const options = { random: () => 0.5, maxTicks: 20 };

test("시전 무기의 공격 기록은 실제 슬롯 번호를 사용한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [null, weapon({ castTicks: 1 }), null, null, null, null],
      }),
      player("e", "B"),
    ],
    options,
  );
  const events = log.timeline.flatMap((entry) => entry.events);
  const start = events.find((event) => event.type === "CAST_START");
  const attack = events.find((event) => event.type === "ATTACK");
  assert.equal(start?.type === "CAST_START" && start.weaponIndex, 1);
  assert.equal(attack?.type === "ATTACK" && attack.weaponIndex, 1);
  assert.equal(log.result.winnerTeamId, "A");
});

test("즉시 공격도 실제 슬롯과 쿨다운을 기록한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", { weapons: [null, null, null, null, weapon(), null] }),
      player("e", "B"),
    ],
    options,
  );
  const events = log.timeline.flatMap((entry) => entry.events);
  assert.ok(
    events.some((event) => event.type === "ATTACK" && event.weaponIndex === 4),
  );
  assert.ok(
    events.some(
      (event) => event.type === "COOLDOWN" && event.weaponIndex === 4,
    ),
  );
  assert.equal(log.finalState.players[0]?.stamina, 90);
});

test("회복은 실제 회복량을 기록하고 전투당 한 번만 발동한다", () => {
  const healing = weapon({
    damage: 0,
    staminaCost: 20,
    effect: { type: "HEAL", amount: 80, hpThreshold: 0.5, oncePerBattle: true },
  });
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 30,
        weapons: [healing, null, null, null, null, null],
      }),
      player("e", "B"),
    ],
    options,
  );
  const heals = log.timeline
    .flatMap((entry) => entry.events)
    .filter((event) => event.type === "HEAL");
  assert.equal(heals.length, 1);
  assert.equal(heals[0]?.amount, 70);
  assert.equal(log.finalState.players[0]?.hp, 100);
  assert.equal(log.finalState.players[0]?.stamina, 80);
});

test("회복 조건을 만족하지 않으면 자원을 쓰지 않고 다음 무기를 사용한다", () => {
  const healing = weapon({
    damage: 0,
    effect: { type: "HEAL", amount: 50, hpThreshold: 0.5, oncePerBattle: true },
  });
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [healing, weapon(), null, null, null, null],
      }),
      player("e", "B"),
    ],
    options,
  );
  assert.equal(log.finalState.players[0]?.stamina, 90);
  assert.ok(
    !log.timeline
      .flatMap((entry) => entry.events)
      .some((event) => event.type === "HEAL"),
  );
});

test("생존 팀이 하나면 승리와 종료 이벤트를 한 번만 기록한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", { weapons: [weapon(), null, null, null, null, null] }),
      player("e", "B"),
    ],
    options,
  );
  const ends = log.timeline
    .flatMap((entry) => entry.events)
    .filter((event) => event.type === "BATTLE_END");
  assert.equal(ends.length, 1);
  assert.equal(ends[0]?.winnerTeamId, "A");
  assert.equal(log.result.reason, "VICTORY");
  assert.equal(log.finalState.players[1]?.hp, 0);
});

test("플레이어 패배도 최종 체력과 승리 팀으로 판정한다", () => {
  const log = simulateBattle(
    [
      player("p", "A"),
      player("e", "B", { weapons: [weapon(), null, null, null, null, null] }),
    ],
    options,
  );
  assert.equal(log.result.winnerTeamId, "B");
  assert.equal(log.finalState.players[0]?.hp, 0);
});

test("공격 불가능한 전투는 정확히 최대 틱에서 종료한다", () => {
  const log = simulateBattle([player("p", "A"), player("e", "B")], options);
  assert.deepEqual(log.result, {
    winnerTeamId: null,
    reason: "MAX_TICKS",
    durationTicks: 20,
  });
  assert.equal(log.timeline.at(-1)?.timestamp, 20);
});

test("참가자 없는 전투는 무승부로 즉시 종료한다", () => {
  const log = simulateBattle([], options);
  assert.deepEqual(log.result, {
    winnerTeamId: null,
    reason: "DRAW",
    durationTicks: 0,
  });
  assert.equal(log.timeline[0]?.events[0]?.type, "BATTLE_END");
});

test("사망한 대상의 시전은 즉시 취소한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [weapon({ castTicks: 10 }), null, null, null, null, null],
      }),
      player("e", "B", { weapons: [weapon(), null, null, null, null, null] }),
    ],
    options,
  );
  const events = log.timeline.flatMap((entry) => entry.events);
  assert.ok(
    events.some(
      (event) => event.type === "CAST_CANCEL" && event.actorId === "p",
    ),
  );
  assert.ok(
    !events.some(
      (event) => event.type === "CAST_COMPLETE" && event.actorId === "p",
    ),
  );
});

test("전투는 입력을 변경하지 않고 주입한 난수로 재현된다", () => {
  const players = [
    player("p", "A", { weapons: [weapon(), null, null, null, null, null] }),
    player("e", "B"),
  ];
  const before = structuredClone(players);
  const first = simulateBattle(players, options);
  assert.deepEqual(players, before);
  assert.deepEqual(simulateBattle(players, options), first);
  const ids = first.timeline.flatMap((entry) =>
    entry.events.map((event) => event.id),
  );
  assert.equal(new Set(ids).size, ids.length);
});

test("중복 참가자 ID와 잘못된 최대 틱을 거부한다", () => {
  assert.throws(
    () => simulateBattle([player("p", "A"), player("p", "B")]),
    /Duplicate/,
  );
  assert.throws(() => simulateBattle([], { maxTicks: -1 }), /Invalid/);
});

test("퇴각 게이지는 실제 피해로 차며 생존한 첫 충족 시점만 보관한다", () => {
  for (const multiplier of [1, 2]) {
    const checkpoints: number[] = [];
    const log = simulateBattle(
      [
        player("p", "A"),
        player("e", "B", {
          weapons: [
            weapon({ damage: 20, cooldownTicks: 1 }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      {
        ...options,
        retreat: {
          playerId: "p",
          multiplier,
          onReady: (_eventId, state) => checkpoints.push(state[0]!.hp),
        },
      },
    );
    assert.deepEqual(checkpoints, [100 - 40 / multiplier]);
    assert.equal(log.finalState.players[0]?.hp, 0);
  }
  const lethal = simulateBattle(
    [
      player("p", "A", { hp: 10 }),
      player("e", "B", {
        weapons: [weapon({ damage: 100 }), null, null, null, null, null],
      }),
    ],
    {
      ...options,
      retreat: {
        playerId: "p",
        multiplier: 2,
        onReady: () => assert.fail("A dead player cannot retreat"),
      },
    },
  );
  assert.equal(lethal.finalState.players[0]?.hp, 0);
});

test("슬롯 시너지는 NEXT/EDGES/ALL_MELEE 가속·강화·스태미나 회복과 N회 주기 발동을 적용한다", () => {
  const hasteLog = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "synergy-next",
            damage: 5,
            cooldownTicks: 3,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              hasteTicks: 2,
              damageBonus: 7,
              staminaRestore: 4,
            },
          }),
          weapon({
            id: "target-next",
            damage: 10,
            cooldownTicks: 5,
          }),
          null,
          null,
          null,
          weapon({
            id: "edge-weapon",
            damage: 8,
            cooldownTicks: 4,
            tags: ["MELEE"],
            effect: {
              type: "SYNERGY",
              target: "EDGES",
              damageBonus: 4,
              triggerEveryNHits: 2,
            },
          }),
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 15 },
  );

  const synergyEvents = hasteLog.timeline
    .flatMap((entry) => entry.events)
    .filter((event) => event.type === "SYNERGY");
  assert.ok(synergyEvents.length >= 1);
  const firstSynergy = synergyEvents[0]!;
  assert.equal(firstSynergy.sourceSlotIndex, 0);
  assert.deepEqual(firstSynergy.targetSlotIndices, [1]);
  assert.equal(firstSynergy.staminaRestore, 4);

  const damageEvents = hasteLog.timeline
    .flatMap((entry) => entry.events)
    .filter((event) => event.type === "DAMAGE");
  // 슬롯 1 기본 공격력 10 + damageBonus 7 = 17
  assert.ok(damageEvents.some((event) => event.amount === 17));

  const meleeLog = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "melee-1",
            damage: 6,
            tags: ["MELEE"],
            cooldownTicks: 1,
          }),
          weapon({
            id: "buffer",
            damage: 0,
            tags: ["RANGED"],
            cooldownTicks: 1,
            effect: {
              type: "SYNERGY",
              target: "ALL_MELEE",
              damageBonus: 5,
              triggerEveryNHits: 2,
            },
          }),
          weapon({
            id: "ranged-2",
            damage: 6,
            tags: ["RANGED"],
            cooldownTicks: 1,
          }),
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 10 },
  );

  const meleeSynergies = meleeLog.timeline
    .flatMap((entry) => entry.events)
    .filter(
      (
        event,
      ): event is Extract<
        import("@webgame/types").BattleEvent,
        { type: "SYNERGY" }
      > => event.type === "SYNERGY" && event.sourceSlotIndex === 1,
    );
  // 2회 발동마다 1번만 발동 (10틱 내 buffer가 2번 이상 발동해야 함)
  assert.equal(meleeSynergies.length, 1);
  assert.deepEqual(meleeSynergies[0]?.targetSlotIndices, [0]);
});

test("장착한 MATERIAL 아이템도 전투 중 소모되지 않고 쿨다운마다 발동한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "mat-tape",
            damage: 0,
            staminaCost: 2,
            cooldownTicks: 3,
            tags: ["ARMOR"],
            effect: {
              type: "SHIELD",
              itemKind: "MATERIAL",
              tags: ["ARMOR"],
              shieldGain: 8,
            },
          }),
          weapon({
            id: "mat-lighter",
            damage: 5,
            staminaCost: 2,
            cooldownTicks: 3,
            tags: ["CHEM"],
            effect: {
              type: "SYNERGY",
              itemKind: "MATERIAL",
              tags: ["CHEM"],
              target: "NEXT",
              damageBonus: 3,
            },
          }),
          weapon({
            id: "wpn_primary",
            damage: 10,
            staminaCost: 5,
            cooldownTicks: 3,
            tags: ["BLADE"],
          }),
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 10 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const shieldEvents = events.filter((event) => event.type === "SHIELD");
  const damageEvents = events.filter((event) => event.type === "DAMAGE");
  assert.ok(shieldEvents.length >= 2);
  assert.ok(shieldEvents.some((event) => event.amount === 8));
  assert.ok(damageEvents.some((event) => event.amount === 5));
  assert.ok(damageEvents.some((event) => event.amount === 13));
  assert.equal(log.finalState.players[0]?.shield, shieldEvents.length * 8);
});

test("보호막은 HP보다 먼저 피해를 흡수하고 흡수된 피해도 가중치로 후퇴 게이지에 반영된다", () => {
  let retreatTriggered = false;
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "mat-shield",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            tags: ["ARMOR"],
            effect: { type: "SHIELD", tags: ["ARMOR"], shieldGain: 20 },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        weapons: [
          weapon({ damage: 50, staminaCost: 0, cooldownTicks: 10 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    {
      random: () => 0.9,
      maxTicks: 3,
      retreat: {
        playerId: "p",
        multiplier: 1,
        onReady: () => {
          retreatTriggered = true;
        },
      },
    },
  );

  const damageToPlayer = log.timeline
    .flatMap((entry) => entry.events)
    .find(
      (
        event,
      ): event is Extract<
        import("@webgame/types").BattleEvent,
        { type: "DAMAGE" }
      > => event.type === "DAMAGE" && event.targetId === "p",
    );
  assert.ok(damageToPlayer);
  assert.equal(damageToPlayer.amount, 50);
  assert.equal(damageToPlayer.absorbedShield, 20);
  assert.equal(damageToPlayer.remainingShield, 0);
  assert.equal(damageToPlayer.remainingHp, 70);
  assert.equal(damageToPlayer.retreatGauge, 100);
  assert.equal(retreatTriggered, true);
});

test("TAG 시너지는 같은 태그의 모든 슬롯을 강화하고 perTag는 장착 태그 수만큼 증폭한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "eq-log-t2b",
            damage: 15,
            staminaCost: 2,
            cooldownTicks: 1,
            tags: ["BLADE"],
            effect: {
              type: "SYNERGY",
              tags: ["BLADE"],
              target: "TAG",
              targetTag: "BLADE",
              damageBonus: 6,
              perTag: { tag: "BLADE", damageBonus: 2 },
            },
          }),
          weapon({
            id: "mat-nanosuture",
            damage: 4,
            staminaCost: 2,
            cooldownTicks: 1,
            tags: ["BIO", "ARMOR", "BLADE"],
            effect: {
              type: "HEAL",
              itemKind: "MATERIAL",
              tags: ["BIO", "ARMOR", "BLADE"],
              amount: 6,
              hpThreshold: 0.95,
              oncePerBattle: false,
            },
          }),
          weapon({
            id: "wpn_sniper",
            damage: 10,
            staminaCost: 2,
            cooldownTicks: 1,
            tags: ["FIREARM"],
            effect: { tags: ["FIREARM"] },
          }),
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 4 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const tagSynergy = events.find(
    (
      event,
    ): event is Extract<
      import("@webgame/types").BattleEvent,
      { type: "SYNERGY" }
    > => event.type === "SYNERGY" && event.sourceSlotIndex === 0,
  );
  assert.ok(tagSynergy);
  assert.deepEqual(tagSynergy.targetSlotIndices, [1]);

  const damages = events
    .filter((event) => event.type === "DAMAGE")
    .map((event) => event.amount);
  // 슬롯 0: 기본 15 + perTag(BLADE 2개 * 2) = 19, 슬롯 1: 기본 4 + 6 = 10
  assert.equal(damages[0], 19);
  assert.equal(damages[1], 10);
});

test("피로도가 0인 전투원은 무기 사용 후 쿨다운이 2틱 증가한다", () => {
  const exhausted = simulateBattle(
    [
      player("p", "A", {
        fatigue: 0,
        maxFatigue: 100,
        weapons: [
          weapon({ damage: 5, staminaCost: 0, cooldownTicks: 2 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 2 },
  );
  const cooldownEvent = exhausted.timeline
    .flatMap((entry) => entry.events)
    .find(
      (
        event,
      ): event is Extract<
        import("@webgame/types").BattleEvent,
        { type: "COOLDOWN" }
      > => event.type === "COOLDOWN" && event.actorId === "p",
    );
  assert.ok(cooldownEvent);
  assert.equal(cooldownEvent.duration, 4);
});

test("음식 버프는 피로도가 0보다 클 때만 최대 체력·피해·쿨다운·치명타 보너스를 적용한다", () => {
  const buff = {
    id: "food-test",
    name: "테스트 식량",
    maxHpBonus: 10,
    meleeDamageBonus: 2,
    rangedCooldownReductionTicks: 1,
    critChanceBonus: 0.2,
    tagDamageBonus: { tag: "BLADE" as const, amount: 3 },
  };
  const buffed = simulateBattle(
    [
      player("p", "A", {
        hp: 100,
        maxHp: 100,
        fatigue: 30,
        activeFoodBuff: buff,
        weapons: [
          weapon({
            damage: 10,
            tags: ["MELEE", "BLADE"],
            staminaCost: 0,
            cooldownTicks: 2,
          }),
          weapon({
            id: "r",
            damage: 5,
            tags: ["RANGED"],
            staminaCost: 0,
            cooldownTicks: 3,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.25, maxTicks: 1 },
  );
  assert.equal(buffed.initialState.players[0]?.maxHp, 110);
  assert.equal(buffed.initialState.players[0]?.hp, 110);
  assert.equal(buffed.initialState.players[0]?.weapons[0]?.damage, 15);
  assert.equal(buffed.initialState.players[0]?.weapons[1]?.cooldownTicks, 2);
  const firstDamage = buffed.timeline[0]?.events.find(
    (
      event,
    ): event is Extract<
      import("@webgame/types").BattleEvent,
      { type: "DAMAGE" }
    > => event.type === "DAMAGE" && event.targetId === "e",
  );
  assert.ok(firstDamage);
  assert.equal(firstDamage.isCritical, true);
  assert.equal(firstDamage.amount, 22);

  const exhausted = simulateBattle(
    [
      player("p", "A", {
        hp: 100,
        maxHp: 100,
        fatigue: 0,
        activeFoodBuff: buff,
        weapons: [
          weapon({
            damage: 10,
            tags: ["MELEE", "BLADE"],
            staminaCost: 0,
            cooldownTicks: 2,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.25, maxTicks: 1 },
  );
  assert.equal(exhausted.initialState.players[0]?.maxHp, 100);
  assert.equal(exhausted.initialState.players[0]?.weapons[0]?.damage, 10);
});

test("소환 무기는 독립 아군 유닛을 소환하고 maxActive 상한 내에서 재소환하며 공격한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            id: "eq-summon-drone",
            damage: 0,
            staminaCost: 5,
            cooldownTicks: 2,
            effect: {
              type: "SUMMON",
              summon: {
                id: "summon-recon-drone",
                name: "전술 정찰 드론",
                hp: 18,
                damage: 5,
                cooldownTicks: 2,
                tags: ["RANGED"],
                count: 1,
                maxActive: 2,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({ damage: 1, staminaCost: 0, cooldownTicks: 5 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 10 },
  );

  const allEvents = log.timeline.flatMap((entry) => entry.events);
  const summonEvents = allEvents.filter((e) => e.type === "SUMMON");
  assert.equal(summonEvents.length, 2);

  const summonAttacks = allEvents.filter(
    (e) => e.type === "ATTACK" && e.actorId.startsWith("p:summon:"),
  );
  assert.ok(summonAttacks.length > 0);
});

test("다중 소환 아이템은 한 번에 여러 기를 소환하고 소환자 사망 시 동반 소멸한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 15,
        maxHp: 15,
        weapons: [
          weapon({
            id: "eq-summon-swarm",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 5,
            effect: {
              type: "SUMMON",
              oncePerBattle: true,
              summon: {
                id: "summon-nano-swarm",
                name: "나노 생체 군체",
                hp: 30,
                damage: 2,
                cooldownTicks: 3,
                tags: ["MELEE"],
                count: 3,
                maxActive: 3,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            damage: 20,
            staminaCost: 0,
            cooldownTicks: 1,
            strategy: "WEAKEST",
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 5 },
  );

  const allEvents = log.timeline.flatMap((entry) => entry.events);
  const summonEvents = allEvents.filter((e) => e.type === "SUMMON");
  assert.equal(summonEvents.length, 3);

  const deathIds = new Set(
    allEvents.filter((e) => e.type === "DEATH").map((e) => e.playerId),
  );
  assert.equal(deathIds.has("p"), true);
  for (const se of summonEvents) {
    if (se.type === "SUMMON") {
      assert.equal(deathIds.has(se.combatant.id), true);
    }
  }
  assert.equal(log.result.winnerTeamId, "B");
});

test("정예 소환수 재사용 시 살아있으면 체력·보호막을 보충하고 군체는 전멸 후 재소환한다", () => {
  const turretLog = simulateBattle(
    [
      player("p", "A", {
        hp: 150,
        maxHp: 200,
        weapons: [
          weapon({
            id: "eq-summon-turret",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 3,
            effect: {
              type: "SUMMON",
              summon: {
                id: "summon-heavy-turret",
                name: "중장갑 경비 포탑",
                hp: 50,
                damage: 5,
                cooldownTicks: 5,
                tags: ["RANGED"],
                count: 1,
                maxActive: 1,
                shieldOnSummon: 10,
                healOnReactivate: 20,
                aggroWeight: 1.35,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            damage: 25,
            staminaCost: 0,
            cooldownTicks: 2,
            strategy: "STRONGEST",
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 10 },
  );

  const turretEvents = turretLog.timeline.flatMap((entry) => entry.events);
  const turretSummons = turretEvents.filter((e) => e.type === "SUMMON");
  assert.equal(turretSummons.length, 1);
  const turretId =
    turretSummons[0]?.type === "SUMMON" ? turretSummons[0].combatant.id : "";
  const turretHeals = turretEvents.filter(
    (e) => e.type === "HEAL" && e.targetId === turretId,
  );
  const turretShields = turretEvents.filter(
    (e) => e.type === "SHIELD" && e.targetId === turretId,
  );
  assert.ok(turretHeals.length > 0);
  assert.ok(turretShields.length > 0);

  const swarmLog = simulateBattle(
    [
      player("p", "A", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            id: "eq-summon-swarm",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 2,
            effect: {
              type: "SUMMON",
              summon: {
                id: "summon-nano-swarm",
                name: "나노 생체 군체",
                hp: 10,
                damage: 2,
                cooldownTicks: 5,
                tags: ["MELEE"],
                count: 2,
                maxActive: 2,
                respawnOnlyWhenEmpty: true,
                aggroWeight: 2,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            damage: 15,
            staminaCost: 0,
            cooldownTicks: 1,
            strategy: "WEAKEST",
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 8 },
  );

  const swarmEvents = swarmLog.timeline.flatMap((entry) => entry.events);
  const swarmSummons = swarmEvents.filter((e) => e.type === "SUMMON");
  assert.ok(swarmSummons.length >= 4);
});

test("장기전 교착 상태는 30틱 이후 유지력 감쇠와 40틱 이후 과부하 피해로 종료된다", () => {
  const log = simulateBattle(
    [
      player("a", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 3,
            effect: { type: "SHIELD", shieldGain: 20 },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("b", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 3,
            effect: { type: "SHIELD", shieldGain: 20 },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 200 },
  );

  assert.notEqual(log.result.reason, "MAX_TICKS");
  assert.ok(log.result.durationTicks >= 40 && log.result.durationTicks <= 55);
  const overloadEvents = log.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "DAMAGE" && e.isOverload);
  assert.ok(overloadEvents.length > 0);
});

test("무기 시전 중에도 다른 슬롯의 아이템을 정상적으로 사용할 수 있다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 10,
        weapons: [
          weapon({
            id: "slow-cast",
            damage: 40,
            castTicks: 3,
            staminaCost: 10,
            cooldownTicks: 5,
          }),
          weapon({
            id: "fast-blade",
            damage: 10,
            castTicks: 0,
            staminaCost: 5,
            cooldownTicks: 1,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 5 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const castStart = events.find(
    (e) => e.type === "CAST_START" && e.weaponIndex === 0,
  );
  const castComplete = events.find(
    (e) => e.type === "CAST_COMPLETE" && e.weaponIndex === 0,
  );
  assert.ok(castStart);
  assert.ok(castComplete);

  const fastAttacksDuringCast = events.filter(
    (e) =>
      e.type === "ATTACK" &&
      e.weaponIndex === 1 &&
      e.timestamp > castStart.timestamp &&
      e.timestamp < castComplete.timestamp,
  );
  assert.ok(fastAttacksDuringCast.length >= 1);
});

test("방어막 관통(shieldPierce) 무기는 보호막을 우회해 체력에 직접 피해를 입힌다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            damage: 20,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: { shieldPierce: 1, critChanceBonus: 0.9 },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: { type: "SHIELD", shieldGain: 50 },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 1 },
  );

  const dmg = log.timeline
    .flatMap((entry) => entry.events)
    .find((e) => e.type === "DAMAGE" && e.targetId === "e");
  assert.ok(dmg && dmg.type === "DAMAGE");
  assert.equal(dmg.isCritical, true);
  assert.equal(dmg.absorbedShield ?? 0, 0);
  assert.equal(dmg.remainingHp, 70);
});

test("SlotModifier ECHO는 대상 슬롯의 다음 공격에 추가 타격(isEcho)을 발생시킨다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "granter",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              grantModifier: { kind: "ECHO", powerRatio: 0.6 },
            },
          }),
          weapon({
            id: "striker",
            damage: 20,
            staminaCost: 0,
            cooldownTicks: 10,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.5, maxTicks: 2 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const synergy = events.find((e) => e.type === "SYNERGY");
  assert.ok(synergy && synergy.type === "SYNERGY");
  assert.deepEqual(synergy.modifier, { kind: "ECHO", powerRatio: 0.6 });

  const slot1Attacks = events.filter(
    (e) => e.type === "ATTACK" && e.weaponIndex === 1,
  );
  assert.equal(slot1Attacks.length, 2);
  assert.equal(
    slot1Attacks[0]?.type === "ATTACK" && slot1Attacks[0].isEcho,
    undefined,
  );
  assert.equal(
    slot1Attacks[1]?.type === "ATTACK" && slot1Attacks[1].isEcho,
    true,
  );
  // 5 (slot0) + 20 (slot1) + 12 (echo 60%) = 37
  assert.equal(log.finalState.players[1]?.hp, 163);
});

test("SlotModifier INSTANT_CAST는 다음 슬롯의 캐스팅 선딜을 건너뛰고 즉시 발동시킨다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              grantModifier: { kind: "INSTANT_CAST" },
            },
          }),
          weapon({
            damage: 30,
            staminaCost: 0,
            cooldownTicks: 10,
            castTicks: 4,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 100, maxHp: 100 }),
    ],
    { random: () => 0.5, maxTicks: 2 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const castStarts = events.filter((e) => e.type === "CAST_START");
  const slot1Attack = events.find(
    (e) => e.type === "ATTACK" && e.weaponIndex === 1,
  );
  assert.equal(castStarts.length, 0);
  assert.ok(slot1Attack);
  assert.equal(slot1Attack.timestamp, 2);
  assert.equal(log.finalState.players[1]?.hp, 70);
});

test("SlotModifier FREE_STAMINA는 대상 슬롯의 다음 발동 스태미나 소모를 면제한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        stamina: 5,
        maxStamina: 100,
        staminaRegen: 0,
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 5,
            cooldownTicks: 10,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              grantModifier: { kind: "FREE_STAMINA" },
            },
          }),
          weapon({
            damage: 25,
            staminaCost: 40,
            cooldownTicks: 10,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 100, maxHp: 100 }),
    ],
    { random: () => 0.5, maxTicks: 2 },
  );

  assert.equal(log.finalState.players[0]?.stamina, 0);
  assert.equal(log.finalState.players[1]?.hp, 75);
});

test("SlotModifier SHIELD_PIERCE는 대상 슬롯의 다음 공격에 방어막 관통을 부여한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              grantModifier: { kind: "SHIELD_PIERCE", ratio: 0.5 },
            },
          }),
          weapon({
            damage: 20,
            staminaCost: 0,
            cooldownTicks: 10,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: { type: "SHIELD", shieldGain: 30 },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 2 },
  );

  const dmg = log.timeline
    .flatMap((entry) => entry.events)
    .find((e) => e.type === "DAMAGE" && e.targetId === "e");
  assert.ok(dmg && dmg.type === "DAMAGE");
  assert.equal(dmg.absorbedShield, 10);
  assert.equal(dmg.remainingHp, 90);
});

test("SlotModifier INTERRUPT는 캐스팅 중인 적의 시전을 취소하고 추가 피해를 입힌다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              grantModifier: { kind: "INTERRUPT", bonusDamage: 8 },
            },
          }),
          weapon({
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 10,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            damage: 50,
            staminaCost: 0,
            cooldownTicks: 10,
            castTicks: 3,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 2 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const cancel = events.find(
    (e) => e.type === "CAST_CANCEL" && e.actorId === "e",
  );
  assert.ok(cancel && cancel.type === "CAST_CANCEL");
  assert.equal(cancel.reason, "INTERRUPT");
  // 10 + 8 (interrupt bonus) = 18
  assert.equal(log.finalState.players[1]?.hp, 82);
});

test("상태이상 CORROSION은 피격 시 스택당 +2 추가 피해를 주고 1 감쇠한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: { applyStatus: { status: "CORROSION", stacks: 3 } },
          }),
          weapon({
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 10,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 100, maxHp: 100 }),
    ],
    { random: () => 0.5, maxTicks: 2 },
  );

  // T1: 10dmg + CORROSION(3) / T2: 10 + 3*2 = 16dmg (CORROSION -> 2)
  assert.equal(log.finalState.players[1]?.hp, 74);
});

test("상태이상 OVERHEAT는 2틱마다 스택당 2 피해를 주고 1 감쇠한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: { applyStatus: { status: "OVERHEAT", stacks: 3 } },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 100, maxHp: 100 }),
    ],
    { random: () => 0.5, maxTicks: 4 },
  );

  // T1: 5dmg + OVERHEAT(3) / T2: 6 burn (2) / T4: 4 burn (1) -> total 15
  assert.equal(log.finalState.players[1]?.hp, 85);
});

test("상태이상 JAM은 대상의 무기 쿨다운 감소를 지연시킨다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: { applyStatus: { status: "JAM", stacks: 2 } },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({ damage: 5, staminaCost: 0, cooldownTicks: 2 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 4 },
  );

  // e attacks at T1 (cooldown=2). T1 p applies JAM 2.
  // T2: JAM 2->1 (cd stays 2), T3: JAM 1->0 (cd stays 2), T4: cd 2->1 (no 2nd attack yet)
  const enemyAttacks = log.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "ATTACK" && e.actorId === "e");
  assert.equal(enemyAttacks.length, 1);
});

test("DETONATE는 대상의 부식·과열 스택을 모두 소모해 폭발 피해를 입힌다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: { applyStatus: { status: "CORROSION", stacks: 3 } },
          }),
          weapon({
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              detonate: {
                statuses: ["CORROSION", "OVERHEAT"],
                damagePerStack: 5,
              },
            },
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 100, maxHp: 100 }),
    ],
    { random: () => 0.5, maxTicks: 2 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const detonate = events.find((e) => e.type === "DETONATE");
  assert.ok(detonate && detonate.type === "DETONATE");
  // T1: 5dmg + CORROSION(3)
  // T2: hit 10 + 3*2 = 16 (CORROSION 3->2), then detonate remaining 2 * 5 = 10
  assert.equal(detonate.consumedStacks, 2);
  assert.equal(detonate.damage, 10);
  assert.equal(log.finalState.players[1]?.hp, 69);
});

test("반응형 트리거 ADJACENT_USE는 인접 슬롯이 N회 발동할 때마다 자동 반응한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({ damage: 5, staminaCost: 0, cooldownTicks: 10 }),
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: {
              reactive: {
                on: "ADJACENT_USE",
                every: 2,
                damage: 15,
              },
            },
          }),
          weapon({ damage: 5, staminaCost: 0, cooldownTicks: 10 }),
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 100, maxHp: 100 }),
    ],
    { random: () => 0.5, maxTicks: 2 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const proc = events.find(
    (e) => e.type === "REACTIVE_PROC" && e.trigger === "ADJACENT_USE",
  );
  assert.ok(proc);
  // T1 slot0 (5) -> counter 1, T2 slot2 (5) -> counter 2 -> proc 15dmg => total 25
  assert.equal(log.finalState.players[1]?.hp, 75);
});

test("반응형 트리거 SHIELD_BREAK는 보호막 파괴 시 반격 피해와 기력을 부여한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 100,
        maxHp: 100,
        stamina: 50,
        maxStamina: 100,
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SHIELD",
              shieldGain: 10,
              reactive: {
                on: "SHIELD_BREAK",
                damage: 14,
                staminaRestore: 12,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({ damage: 15, staminaCost: 0, cooldownTicks: 10 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 1 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const proc = events.find(
    (e) => e.type === "REACTIVE_PROC" && e.trigger === "SHIELD_BREAK",
  );
  assert.ok(proc);
  assert.equal(log.finalState.players[0]?.stamina, 62);
  assert.equal(log.finalState.players[1]?.hp, 86);
});

test("반응형 트리거 SUMMON_DEATH는 소환수 파괴 시 소환 슬롯 쿨다운을 줄이고 기력을 회복한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 100,
        maxHp: 100,
        stamina: 50,
        maxStamina: 100,
        weapons: [
          weapon({
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SUMMON",
              reactive: {
                on: "SUMMON_DEATH",
                selfHasteTicks: 2,
                staminaRestore: 8,
              },
              summon: {
                id: "fragile-bug",
                name: "나노 개미",
                hp: 5,
                damage: 1,
                cooldownTicks: 5,
                count: 1,
                maxActive: 1,
                aggroWeight: 2,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 1,
            strategy: "WEAKEST",
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 3 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const proc = events.find(
    (e) => e.type === "REACTIVE_PROC" && e.trigger === "SUMMON_DEATH",
  );
  assert.ok(proc);
  assert.equal(log.finalState.players[0]?.stamina, 58);
});

test("simulateBattle 직접 호출 시 maxActive 생략과 과도한 count·0쿨다운에도 소환자당 활성 상한을 강제한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            id: "abused-summon",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 0,
            castTicks: 0,
            effect: {
              type: "SUMMON",
              summon: {
                id: "abused-unit",
                name: "폭주 드론",
                hp: 50,
                damage: 0,
                cooldownTicks: 5,
                count: 2000,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.5, maxTicks: 10 },
  );

  const summonEvents = log.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "SUMMON");
  assert.equal(summonEvents.length, MAX_ACTIVE_SUMMONS_PER_SUMMONER);
  assert.equal(
    log.finalState.players.length,
    2 + MAX_ACTIVE_SUMMONS_PER_SUMMONER,
  );
});

test("다수의 전투원이 여러 소환 무기를 장착해도 전역 소환수 및 전체 전투원 상한을 넘지 않는다", () => {
  const makeSummonSlot = (slotIdx: number) =>
    weapon({
      id: `summon-slot-${slotIdx}`,
      damage: 0,
      staminaCost: 0,
      cooldownTicks: 1,
      castTicks: 0,
      effect: {
        type: "SUMMON",
        summon: {
          id: `unit-slot-${slotIdx}`,
          name: `유닛 ${slotIdx}`,
          hp: 50,
          damage: 0,
          cooldownTicks: 5,
          count: 10,
          maxActive: 10,
        },
      },
    });

  const combatants: BattleCombatant[] = Array.from({ length: 16 }, (_, idx) =>
    player(`p-${idx}`, idx < 8 ? "A" : "B", {
      hp: 200,
      maxHp: 200,
      weapons: [
        makeSummonSlot(0),
        makeSummonSlot(1),
        makeSummonSlot(2),
        makeSummonSlot(3),
        makeSummonSlot(4),
        makeSummonSlot(5),
      ],
    }),
  );

  const log = simulateBattle(combatants, { random: () => 0.5, maxTicks: 10 });
  const summonEvents = log.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "SUMMON");

  assert.ok(summonEvents.length <= MAX_TOTAL_SUMMONS_PER_BATTLE);
  assert.equal(log.finalState.players.length, MAX_TOTAL_COMBATANTS);
  assert.equal(summonEvents.length, MAX_TOTAL_COMBATANTS - combatants.length);
});

test("액티브 유전자 장착 시 EDGES/NEXT/PREV/ADJACENT 시너지는 장비 슬롯 0~5에만 적용되고 유전자 스킬은 정상 발동한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 300,
        maxHp: 300,
        stamina: 200,
        maxStamina: 200,
        geneIds: ["gene-r-static", "gene-e-aegis"],
        weapons: [
          weapon({
            id: "slot-0-prev",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: { type: "SYNERGY", target: "PREV", damageBonus: 3 },
          }),
          weapon({
            id: "slot-1-edges",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: { type: "SYNERGY", target: "EDGES", damageBonus: 4 },
          }),
          weapon({
            id: "slot-2-adj",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: { type: "SYNERGY", target: "ADJACENT", damageBonus: 2 },
          }),
          weapon({
            id: "slot-3-plain",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
          }),
          weapon({
            id: "slot-4-adj",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: { type: "SYNERGY", target: "ADJACENT", damageBonus: 2 },
          }),
          weapon({
            id: "slot-5-next",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: { type: "SYNERGY", target: "NEXT", damageBonus: 6 },
          }),
        ],
      }),
      player("e", "B", { hp: 500, maxHp: 500 }),
    ],
    { random: () => 0.9, maxTicks: 10 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const synergiesBySlot = new Map<number, number[]>();
  for (const event of events) {
    if (event.type === "SYNERGY" && event.actorId === "p") {
      synergiesBySlot.set(event.sourceSlotIndex, event.targetSlotIndices);
    }
  }

  assert.deepEqual(synergiesBySlot.get(0), [5]);
  assert.deepEqual(synergiesBySlot.get(1), [0, 5]);
  assert.deepEqual(synergiesBySlot.get(2), [1, 3]);
  assert.deepEqual(synergiesBySlot.get(4), [3, 5]);
  assert.deepEqual(synergiesBySlot.get(5), [0]);

  // 액티브 유전자 2종(인덱스 6, 7)은 정상적으로 자동 발동한다
  const attacks = events.filter(
    (
      e,
    ): e is Extract<import("@webgame/types").BattleEvent, { type: "ATTACK" }> =>
      e.type === "ATTACK" && e.actorId === "p",
  );
  assert.ok(attacks.some((e) => e.weaponIndex === 6));
  assert.ok(attacks.some((e) => e.weaponIndex === 7));
  assert.equal(log.initialState.players[0]?.weapons.length, 6);
  assert.equal(log.finalState.players[0]?.weapons.length, 6);
});

test("액티브 유전자 장착 시 ALL_MELEE/ALL_RANGED/ALL_OTHER/TAG 시너지와 perTag 집계에서 유전자 슬롯을 제외한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 300,
        maxHp: 300,
        stamina: 200,
        maxStamina: 200,
        // gene-r-static: ["RANGED", "TECH"], gene-u-haerin-r: ["MELEE", "BLUNT", "TECH"]
        geneIds: ["gene-r-static", "gene-u-haerin-r"],
        weapons: [
          weapon({
            id: "slot-0-all-melee",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            tags: ["RANGED"],
            effect: {
              type: "SYNERGY",
              tags: ["RANGED"],
              target: "ALL_MELEE",
              damageBonus: 4,
            },
          }),
          weapon({
            id: "slot-1-all-ranged",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            tags: ["MELEE"],
            effect: {
              type: "SYNERGY",
              tags: ["MELEE"],
              target: "ALL_RANGED",
              damageBonus: 4,
            },
          }),
          weapon({
            id: "slot-2-all-other",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            tags: ["TECH"],
            effect: {
              type: "SYNERGY",
              tags: ["TECH"],
              target: "ALL_OTHER",
              hasteTicks: 1,
            },
          }),
          weapon({
            id: "slot-3-tag-pertag",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 20,
            tags: ["TECH"],
            effect: {
              type: "SYNERGY",
              tags: ["TECH"],
              target: "TAG",
              targetTag: "TECH",
              damageBonus: 3,
              perTag: { tag: "TECH", damageBonus: 10 },
            },
          }),
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 500, maxHp: 500 }),
    ],
    { random: () => 0.9, maxTicks: 8 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const synergiesBySlot = new Map<number, number[]>();
  for (const event of events) {
    if (event.type === "SYNERGY" && event.actorId === "p") {
      synergiesBySlot.set(event.sourceSlotIndex, event.targetSlotIndices);
    }
  }

  assert.deepEqual(synergiesBySlot.get(0), [1]);
  assert.deepEqual(synergiesBySlot.get(1), [0]);
  assert.deepEqual(synergiesBySlot.get(2), [0, 1, 3]);
  assert.deepEqual(synergiesBySlot.get(3), [2]);

  // 슬롯 3 공격 피해: 기본 5 + perTag(장비 TECH 2개 * 10 = 20) = 25 (유전자 TECH 2개 미포함)
  const slot3AttackIdx = events.findIndex(
    (e) => e.type === "ATTACK" && e.actorId === "p" && e.weaponIndex === 3,
  );
  assert.ok(slot3AttackIdx >= 0);
  const slot3Damage = events[slot3AttackIdx + 1];
  assert.ok(slot3Damage && slot3Damage.type === "DAMAGE");
  assert.equal(slot3Damage.amount, 25);

  // 액티브 유전자 2종(인덱스 6, 7)은 정상적으로 자동 발동한다
  const attacks = events.filter(
    (
      e,
    ): e is Extract<import("@webgame/types").BattleEvent, { type: "ATTACK" }> =>
      e.type === "ATTACK" && e.actorId === "p",
  );
  assert.ok(attacks.some((e) => e.weaponIndex === 6));
  assert.ok(attacks.some((e) => e.weaponIndex === 7));
});

test("액티브 유전자 발동은 ADJACENT_USE를 트리거하지 않으며 리액티브 가속도 장비 슬롯만 대상으로 삼는다", () => {
  // 유전자(인덱스 6)만 발동할 때 슬롯 0·5의 ADJACENT_USE가 반응하지 않아야 한다
  const geneOnlyLog = simulateBattle(
    [
      player("p", "A", {
        hp: 200,
        maxHp: 200,
        geneIds: ["gene-r-static"],
        weapons: [
          weapon({
            id: "slot-0-reactive",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: {
              reactive: { on: "ADJACENT_USE", every: 1, damage: 15 },
            },
          }),
          null,
          null,
          null,
          null,
          weapon({
            id: "slot-5-reactive",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: {
              reactive: { on: "ADJACENT_USE", every: 1, damage: 15 },
            },
          }),
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 5 },
  );

  const geneOnlyEvents = geneOnlyLog.timeline.flatMap((entry) => entry.events);
  assert.ok(
    geneOnlyEvents.some(
      (e) => e.type === "ATTACK" && e.actorId === "p" && e.weaponIndex === 6,
    ),
  );
  assert.ok(
    !geneOnlyEvents.some(
      (e) => e.type === "REACTIVE_PROC" && e.trigger === "ADJACENT_USE",
    ),
  );

  // 슬롯 0 발동 시 인접한 슬롯 5의 ADJACENT_USE는 정상 반응하고 hasteTarget(EDGES)은 [0]만 가속한다
  const equipTriggerLog = simulateBattle(
    [
      player("p", "A", {
        hp: 200,
        maxHp: 200,
        geneIds: ["gene-r-static"],
        weapons: [
          weapon({
            id: "slot-0-attacker",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 10,
          }),
          null,
          null,
          null,
          null,
          weapon({
            id: "slot-5-reactive",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: {
              reactive: {
                on: "ADJACENT_USE",
                every: 1,
                hasteTarget: "EDGES",
                hasteTicks: 2,
              },
            },
          }),
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 3 },
  );

  const equipEvents = equipTriggerLog.timeline.flatMap((entry) => entry.events);
  const reactiveSynergy = equipEvents.find(
    (
      e,
    ): e is Extract<
      import("@webgame/types").BattleEvent,
      { type: "SYNERGY" }
    > => e.type === "SYNERGY" && e.sourceSlotIndex === 5,
  );
  assert.ok(reactiveSynergy);
  assert.deepEqual(reactiveSynergy.targetSlotIndices, [0]);
});

test("장비 슬롯이 모두 비어 있고 액티브 유전자만 존재해도 안전하게 시뮬레이션된다", () => {
  const emptyCases: BattleCombatant["weapons"][] = [
    [null, null, null, null, null, null],
    [] as unknown as BattleCombatant["weapons"],
  ];
  for (const emptyWeapons of emptyCases) {
    const log = simulateBattle(
      [
        player("p", "A", {
          hp: 200,
          maxHp: 200,
          geneIds: ["gene-r-static"],
          weapons: emptyWeapons,
        }),
        player("e", "B", { hp: 200, maxHp: 200 }),
      ],
      { random: () => 0.9, maxTicks: 3 },
    );

    const events = log.timeline.flatMap((entry) => entry.events);
    assert.ok(
      events.some(
        (e) =>
          e.type === "ATTACK" &&
          e.actorId === "p" &&
          e.weaponIndex === emptyWeapons.length,
      ),
    );
    assert.equal(
      log.initialState.players[0]?.weapons.length,
      emptyWeapons.length,
    );
  }
});

test("풀 HP 상태의 저체력 소환수(개미떼·드론)는 본체보다 높은 기본 타깃 점수를 받지 않는다", () => {
  const swarmItem = getCatalogItemById("eq-summon-swarm");
  const droneItem = getCatalogItemById("eq-summon-drone");
  assert.ok(swarmItem && droneItem);

  const log = simulateBattle(
    [
      player("summoner", "A", {
        hp: 100,
        maxHp: 100,
        stamina: 100,
        maxStamina: 100,
        weapons: [
          { ...swarmItem, cooldownTicks: 20, staminaCost: 0 },
          { ...droneItem, cooldownTicks: 20, staminaCost: 0 },
          null,
          null,
          null,
          null,
        ],
      }),
      player("attacker", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            damage: 15,
            staminaCost: 0,
            cooldownTicks: 2,
            castTicks: 1,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 4 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const summonEvents = events.filter((e) => e.type === "SUMMON");
  assert.equal(summonEvents.length, 4);

  const attackerDamages = events.filter(
    (e): e is Extract<BattleEvent, { type: "DAMAGE" }> =>
      e.type === "DAMAGE" &&
      (e.targetId === "summoner" || e.targetId.startsWith("summoner:summon:")),
  );
  assert.ok(attackerDamages.length >= 1);
  // 동일 난수(0.5) 기준 풀 HP 군체(HP 12) 및 드론(HP 18) 대신 본체(HP 100)를 우선 타깃한다
  assert.equal(attackerDamages[0]?.targetId, "summoner");
});

test("저체력 마무리 보너스는 절대값 20 미만이 아니라 최대 HP 25% 이하 비율 기준으로 발동한다", () => {
  const log = simulateBattle(
    [
      player("attacker", "A", {
        weapons: [
          weapon({
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 10,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      // 절대 HP는 15(< 20)이지만 최대 HP 대비 100%이므로 마무리 보너스 대상이 아님
      player("small-full", "B", { hp: 15, maxHp: 15 }),
      // 절대 HP는 25(>= 20)이지만 최대 HP 100 대비 25% 이하이므로 마무리 보너스(+50) 대상
      player("large-low", "B", { hp: 25, maxHp: 100 }),
    ],
    { random: () => 0.5, maxTicks: 1 },
  );

  const firstDamage = log.timeline
    .flatMap((entry) => entry.events)
    .find((e) => e.type === "DAMAGE");
  assert.ok(firstDamage);
  assert.equal(firstDamage.targetId, "large-low");
});

test("방어 포탑(eq-summon-turret)은 일반 소환수 및 풀 HP 본체보다 높은 어그로 우선순위를 유지한다", () => {
  const turretItem = getCatalogItemById("eq-summon-turret");
  const swarmItem = getCatalogItemById("eq-summon-swarm");
  assert.ok(turretItem && swarmItem);

  const log = simulateBattle(
    [
      player("defender", "A", {
        hp: 100,
        maxHp: 100,
        stamina: 100,
        maxStamina: 100,
        weapons: [
          { ...turretItem, castTicks: 0, cooldownTicks: 20, staminaCost: 0 },
          { ...swarmItem, castTicks: 0, cooldownTicks: 20, staminaCost: 0 },
          null,
          null,
          null,
          null,
        ],
      }),
      player("attacker", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            damage: 20,
            staminaCost: 0,
            cooldownTicks: 2,
            castTicks: 1,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.5, maxTicks: 3 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const turretSummon = events.find(
    (e) =>
      e.type === "SUMMON" && e.combatant.id.includes("summon-heavy-turret"),
  );
  assert.ok(turretSummon && turretSummon.type === "SUMMON");

  const firstAttackerHit = events.find(
    (e): e is Extract<BattleEvent, { type: "DAMAGE" }> =>
      e.type === "DAMAGE" &&
      (e.targetId === "defender" || e.targetId.startsWith("defender:summon:")),
  );
  assert.ok(firstAttackerHit);
  assert.equal(firstAttackerHit.targetId, turretSummon.combatant.id);
});

test("RANDOM 타깃 전략은 어그로 가중치에 비례해 대상을 선택한다", () => {
  const turretItem = getCatalogItemById("eq-summon-turret");
  const droneItem = getCatalogItemById("eq-summon-drone");
  assert.ok(turretItem && droneItem);

  let state = 42;
  const rng = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };

  let turretHits = 0;
  let droneHits = 0;
  for (let i = 0; i < 60; i++) {
    const log = simulateBattle(
      [
        player("defender", "A", {
          hp: 500,
          maxHp: 500,
          stamina: 100,
          maxStamina: 100,
          weapons: [
            { ...turretItem, castTicks: 0, cooldownTicks: 50, staminaCost: 0 },
            { ...droneItem, castTicks: 0, cooldownTicks: 50, staminaCost: 0 },
            null,
            null,
            null,
            null,
          ],
        }),
        player("attacker", "B", {
          hp: 500,
          maxHp: 500,
          weapons: [
            weapon({
              damage: 1,
              staminaCost: 0,
              cooldownTicks: 1,
              castTicks: 1,
              strategy: "RANDOM",
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: rng, maxTicks: 10 },
    );

    for (const entry of log.timeline) {
      for (const ev of entry.events) {
        if (ev.type === "DAMAGE") {
          if (ev.targetId.includes("summon-heavy-turret")) turretHits++;
          if (ev.targetId.includes("summon-recon-drone")) droneHits++;
        }
      }
    }
  }

  assert.ok(
    turretHits > droneHits,
    `Expected turret hits (${turretHits}) > drone hits (${droneHits}) under RANDOM strategy`,
  );
});

test("maxHp가 0 이하인 비정상 전투원 입력에서도 0 나눗셈 없이 안전하게 타깃팅한다", () => {
  const log = simulateBattle(
    [
      player("attacker", "A", {
        weapons: [
          weapon({ damage: 10, staminaCost: 0, cooldownTicks: 2 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("corrupt", "B", { hp: 10, maxHp: 0 }),
    ],
    { random: () => 0.5, maxTicks: 5 },
  );

  assert.equal(log.result.winnerTeamId, "A");
  assert.equal(log.finalState.players[1]?.hp, 0);
});

test("폭딜 빌드(eq-com-t2a) 대 소환수 빌드(개미떼+드론) 30회 시뮬레이션에서 소환수 피격 편향과 오버킬 낭비가 크게 감소한다", () => {
  const loadWeapons = (ids: string[]) => {
    const slots: BattleCombatant["weapons"] = [
      null,
      null,
      null,
      null,
      null,
      null,
    ];
    ids.forEach((id, idx) => {
      const item = getCatalogItemById(id);
      assert.ok(item, `Missing catalog item ${id}`);
      slots[idx] = { ...item };
    });
    return slots;
  };

  let totalHits = 0;
  let summonHits = 0;
  let totalOverkill = 0;
  const runs = 30;

  for (let i = 0; i < runs; i++) {
    let seed = (5000 + i) >>> 0;
    const rng = () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const log = simulateBattle(
      [
        player("com", "A", {
          hp: 100,
          maxHp: 100,
          staminaRegen: 10,
          weapons: loadWeapons([
            "eq-com-t2a",
            "eq-com-t1",
            "mat-lens",
            "mat-battery",
            "mat-ceramic",
          ]),
        }),
        player("sum", "B", {
          hp: 100,
          maxHp: 100,
          staminaRegen: 10,
          weapons: loadWeapons([
            "eq-summon-swarm",
            "eq-summon-drone",
            "mat-nanosuture",
            "mat-wire",
            "mat-tape",
          ]),
        }),
      ],
      { random: rng },
    );

    const hpByUnit = new Map<string, { hp: number; shield: number }>();
    for (const p of log.initialState.players) {
      hpByUnit.set(p.id, { hp: p.hp, shield: p.shield ?? 0 });
    }
    for (const entry of log.timeline) {
      for (const ev of entry.events) {
        if (ev.type === "SUMMON") {
          hpByUnit.set(ev.combatant.id, {
            hp: ev.combatant.hp,
            shield: ev.combatant.shield ?? 0,
          });
        } else if (ev.type === "HEAL") {
          const u = hpByUnit.get(ev.targetId);
          if (u) u.hp = ev.remainingHp;
        } else if (ev.type === "SHIELD") {
          const u = hpByUnit.get(ev.targetId);
          if (u) u.shield = ev.currentShield;
        } else if (ev.type === "DAMAGE") {
          const u = hpByUnit.get(ev.targetId);
          if (ev.targetId === "sum" || ev.targetId.startsWith("sum:summon:")) {
            totalHits++;
            if (ev.targetId.includes(":summon:")) summonHits++;
            if (u) {
              const effBefore = u.hp + u.shield;
              if (ev.amount > effBefore) {
                totalOverkill += ev.amount - effBefore;
              }
            }
          }
          if (u) {
            u.hp = ev.remainingHp;
            u.shield = ev.remainingShield ?? 0;
          }
        }
      }
    }
  }

  const summonHitRatio = summonHits / totalHits;
  const avgOverkillPerBattle = totalOverkill / runs;
  assert.ok(totalHits > 0);
  assert.ok(
    summonHitRatio < 0.4,
    `Expected summonHitRatio < 0.40 (was 0.871), got ${summonHitRatio.toFixed(3)}`,
  );
  assert.ok(
    avgOverkillPerBattle < 100,
    `Expected avgOverkillPerBattle < 100 (was 132.7), got ${avgOverkillPerBattle.toFixed(1)}`,
  );
});

test("같은 틱에 양측 HP가 동시에 0이 되면 양쪽 DAMAGE·DEATH를 모두 기록하고 DRAW를 반환한다", () => {
  const lethalWeapon = weapon({
    damage: 100,
    staminaCost: 0,
    cooldownTicks: 2,
  });
  const log = simulateBattle(
    [
      player("p1", "A", {
        weapons: [lethalWeapon, null, null, null, null, null],
      }),
      player("p2", "B", {
        weapons: [lethalWeapon, null, null, null, null, null],
      }),
    ],
    { random: () => 0.99, maxTicks: 10 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const damageTargets = new Set(
    events.filter((e) => e.type === "DAMAGE").map((e) => e.targetId),
  );
  const deathIds = new Set(
    events.filter((e) => e.type === "DEATH").map((e) => e.playerId),
  );

  assert.equal(damageTargets.has("p1"), true);
  assert.equal(damageTargets.has("p2"), true);
  assert.equal(deathIds.has("p1"), true);
  assert.equal(deathIds.has("p2"), true);
  assert.deepEqual(log.result, {
    winnerTeamId: null,
    reason: "DRAW",
    durationTicks: 1,
  });
  assert.equal(log.finalState.players[0]?.hp, 0);
  assert.equal(log.finalState.players[1]?.hp, 0);
});

test("같은 틱 2단계에서 부여된 JAM은 당해 틱 1단계에 소급되지 않고 다음 틱부터 쿨다운 감소를 막는다", () => {
  const jamWeapon = weapon({
    damage: 10,
    staminaCost: 0,
    cooldownTicks: 2,
    effect: { applyStatus: { status: "JAM", stacks: 1 } },
  });
  const log = simulateBattle(
    [
      player("p1", "A", { weapons: [jamWeapon, null, null, null, null, null] }),
      player("p2", "B", { weapons: [jamWeapon, null, null, null, null, null] }),
    ],
    { random: () => 0.99, maxTicks: 4 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const p1Attacks = events
    .filter((e) => e.type === "ATTACK" && e.actorId === "p1")
    .map((e) => e.timestamp);
  const p2Attacks = events
    .filter((e) => e.type === "ATTACK" && e.actorId === "p2")
    .map((e) => e.timestamp);
  const jamTicks = events.filter(
    (e): e is Extract<BattleEvent, { type: "STATUS_TICK" }> =>
      e.type === "STATUS_TICK" && e.status === "JAM",
  );

  // T1 동시 공격+JAM 부여 -> T2 양쪽 JAM 소모(쿨다운 유지) -> T3 cd 2->1 -> T4 cd 1->0 & 동시 공격
  assert.deepEqual(p1Attacks, [1, 4]);
  assert.deepEqual(p2Attacks, [1, 4]);
  assert.deepEqual(
    jamTicks.map((e) => ({ targetId: e.targetId, timestamp: e.timestamp })),
    [
      { targetId: "p1", timestamp: 2 },
      { targetId: "p2", timestamp: 2 },
    ],
  );
});

test("같은 틱 도중 생존 상태로 퇴각 게이지가 100%에 도달하면 후속 타격으로 사망해도 생존 시점 체크포인트로 retreat.onReady를 호출한다", () => {
  let checkpointHp: number | null = null;
  const log = simulateBattle(
    [
      player("p", "A", { hp: 100, maxHp: 100 }),
      player("e1", "B", {
        weapons: [
          weapon({ damage: 50, staminaCost: 0, cooldownTicks: 5 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e2", "B", {
        weapons: [
          weapon({ damage: 60, staminaCost: 0, cooldownTicks: 5 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    {
      random: () => 0.99,
      maxTicks: 5,
      retreat: {
        playerId: "p",
        multiplier: 1,
        onReady: (_eventId, state) => {
          checkpointHp = state.find((u) => u.id === "p")?.hp ?? null;
        },
      },
    },
  );

  assert.equal(log.finalState.players[0]?.hp, 0);
  assert.equal(checkpointHp, 50);
});

test("동일 스펙 미러전 5개 로드아웃(T0~T5)은 결정론적 전투에서 DRAW로 종료하고 100전 승률 격차가 5%p 이내다", () => {
  const createSeededRng = (seed: number) => {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const buildLoadoutPlayer = (
    id: string,
    teamId: string,
    weaponIds: readonly string[],
  ): BattleCombatant => {
    const resolveSlot = (index: number): WeaponData | null => {
      const weaponId = weaponIds[index];
      if (!weaponId) return null;
      const item = getCatalogItemById(weaponId);
      assert.ok(item, `Missing catalog item ${weaponId}`);
      return resolveCatalogWeaponData(item);
    };
    const weapons: BattleCombatant["weapons"] = [
      resolveSlot(0),
      resolveSlot(1),
      resolveSlot(2),
      resolveSlot(3),
      resolveSlot(4),
      resolveSlot(5),
    ];
    return player(id, teamId, {
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      staminaRegen: 8,
      weapons,
    });
  };

  const mirrorLoadouts: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["T0_Dagger", ["wpn_dagger"]],
    ["T1_SwordDagger", ["wpn_primary", "wpn_dagger"]],
    ["T2_Carbine", ["hanlim-relief-carbine"]],
    ["T4_ComT2A", ["eq-com-t2a", "eq-com-t1", "mat-lens", "mat-battery"]],
    ["T5_PubT2A", ["eq-pub-t2a", "eq-pub-t1", "mat-titanium", "mat-core"]],
  ];

  const matchCount = 1000;
  for (const [name, weaponIds] of mirrorLoadouts) {
    const deterministic = simulateBattle(
      [
        buildLoadoutPlayer("p1", "A", weaponIds),
        buildLoadoutPlayer("p2", "B", weaponIds),
      ],
      { random: () => 0.99 },
    );
    assert.equal(
      deterministic.result.reason,
      "DRAW",
      `${name} deterministic mirror should end in DRAW`,
    );
    assert.equal(deterministic.result.winnerTeamId, null);

    const rng = createSeededRng(20260501);
    let p1Wins = 0;
    let p2Wins = 0;
    for (let i = 0; i < matchCount; i++) {
      const log = simulateBattle(
        [
          buildLoadoutPlayer("p1", "A", weaponIds),
          buildLoadoutPlayer("p2", "B", weaponIds),
        ],
        { random: rng },
      );
      if (log.result.winnerTeamId === "A") p1Wins++;
      else if (log.result.winnerTeamId === "B") p2Wins++;
    }
    const diffPct = (Math.abs(p1Wins - p2Wins) / matchCount) * 100;
    assert.ok(
      diffPct <= 5,
      `${name} mirror win-rate gap ${diffPct.toFixed(1)}%p exceeded 5%p (P1=${p1Wins}, P2=${p2Wins})`,
    );
  }
});

test("기본·제식 장비 4종과 방호 재료 3종의 formatSynergySummary가 새 전투 메커니즘을 표시한다", () => {
  const expected: ReadonlyArray<readonly [string, string]> = [
    ["wpn_primary", "보호막 +2 · NEXT +3 피해 · 3HIT"],
    ["wpn_dagger", "NEXT -1t · 3HIT"],
    ["hanlim-relief-carbine", "NEXT +15% 치명타 · 2HIT"],
    ["hanlim-control-baton", "보호막 +4 · 보호막파괴→자신 -1t/+6 스태미나"],
    ["mat-tape", "보호막 +6 · NEXT +3 보호막"],
    ["mat-ceramic", "보호막 +9 · [ARMOR]×(+2 보호막)"],
    ["mat-titanium", "보호막 +8 · 보호막파괴→+5 스태미나"],
  ];

  for (const [itemId, summary] of expected) {
    const item = getCatalogItemById(itemId);
    assert.ok(item, `Missing catalog item ${itemId}`);
    assert.equal(formatSynergySummary(item.effect), summary);
  }
});

test("기본·제식 장비 4종(wpn_primary, wpn_dagger, hanlim-relief-carbine, hanlim-control-baton)의 경량 전투 메커니즘이 정상 발동한다", () => {
  const resolveItem = (id: string): WeaponData => {
    const item = getCatalogItemById(id);
    assert.ok(item, `Missing catalog item ${id}`);
    return resolveCatalogWeaponData(item);
  };

  // 1) wpn_primary: 3타마다 보호막(+2)과 다음 슬롯 피해 +3 부여
  {
    const primary = resolveItem("wpn_primary");
    const log = simulateBattle(
      [
        player("p", "A", {
          stamina: 200,
          maxStamina: 200,
          weapons: [
            { ...primary, cooldownTicks: 1, staminaCost: 0 },
            weapon({ damage: 10, cooldownTicks: 20, staminaCost: 0 }),
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", { hp: 200, maxHp: 200 }),
      ],
      { random: () => 0.99, maxTicks: 6 },
    );

    const events = log.timeline.flatMap((entry) => entry.events);
    const shields = events.filter(
      (e): e is Extract<BattleEvent, { type: "SHIELD" }> =>
        e.type === "SHIELD" && e.targetId === "p" && e.weaponIndex === 0,
    );
    const synergies = events.filter(
      (e): e is Extract<BattleEvent, { type: "SYNERGY" }> =>
        e.type === "SYNERGY" && e.actorId === "p" && e.sourceSlotIndex === 0,
    );
    assert.equal(shields.length, 1);
    assert.equal(shields[0]?.amount, 2);
    assert.equal(synergies.length, 1);
    assert.equal(synergies[0]?.damageBonus, 3);
    assert.deepEqual(synergies[0]?.targetSlotIndices, [1]);
  }

  // 2) wpn_dagger: 3타마다 다음 슬롯을 1틱 가속
  {
    const dagger = resolveItem("wpn_dagger");
    const log = simulateBattle(
      [
        player("p", "A", {
          stamina: 200,
          maxStamina: 200,
          weapons: [
            { ...dagger, cooldownTicks: 1, staminaCost: 0 },
            weapon({ damage: 10, cooldownTicks: 10, staminaCost: 0 }),
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", { hp: 200, maxHp: 200 }),
      ],
      { random: () => 0.99, maxTicks: 5 },
    );

    const events = log.timeline.flatMap((entry) => entry.events);
    const synergies = events.filter(
      (e): e is Extract<BattleEvent, { type: "SYNERGY" }> =>
        e.type === "SYNERGY" && e.actorId === "p" && e.sourceSlotIndex === 0,
    );
    assert.equal(synergies.length, 1);
    assert.equal(synergies[0]?.hasteTicks, 1);
    assert.deepEqual(synergies[0]?.targetSlotIndices, [1]);
  }

  // 3) hanlim-relief-carbine: 2타마다 다음 슬롯 치명타 확률 +15% 부여
  {
    const carbine = resolveItem("hanlim-relief-carbine");
    const log = simulateBattle(
      [
        player("p", "A", {
          stamina: 200,
          maxStamina: 200,
          weapons: [
            { ...carbine, cooldownTicks: 1, staminaCost: 0 },
            weapon({ damage: 10, cooldownTicks: 3, staminaCost: 0 }),
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", { hp: 200, maxHp: 200 }),
      ],
      { random: () => 0.2, maxTicks: 5 },
    );

    const events = log.timeline.flatMap((entry) => entry.events);
    const synergies = events.filter(
      (e): e is Extract<BattleEvent, { type: "SYNERGY" }> =>
        e.type === "SYNERGY" && e.actorId === "p" && e.sourceSlotIndex === 0,
    );
    assert.equal(synergies.length, 1);
    assert.equal(synergies[0]?.critChanceBonus, 0.15);
    assert.deepEqual(synergies[0]?.targetSlotIndices, [1]);

    // 기본 치명타 확률(10%)에서는 random=0.2가 비치명타지만 +15% 보너스 후(25%) 치명타 발동
    const critDamages = events.filter(
      (e) => e.type === "DAMAGE" && e.targetId === "e" && e.isCritical,
    );
    assert.equal(critDamages.length, 1);
  }

  // 4) hanlim-control-baton: 보호막 파괴 시 기력 +6 회복 및 자신 쿨다운 1틱 단축
  {
    const baton = resolveItem("hanlim-control-baton");
    const log = simulateBattle(
      [
        player("p", "A", {
          hp: 100,
          maxHp: 100,
          stamina: 50,
          maxStamina: 100,
          staminaRegen: 0,
          weapons: [
            { ...baton, cooldownTicks: 4, staminaCost: 10 },
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", {
          hp: 100,
          maxHp: 100,
          weapons: [
            weapon({ damage: 10, cooldownTicks: 20, staminaCost: 0 }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: () => 0.99, maxTicks: 4 },
    );

    const events = log.timeline.flatMap((entry) => entry.events);
    const proc = events.find(
      (e) =>
        e.type === "REACTIVE_PROC" &&
        e.actorId === "p" &&
        e.trigger === "SHIELD_BREAK",
    );
    assert.ok(proc);
    // T1: baton 사용 (stamina 50->40, cd=4, shield=4), enemy 10dmg -> shield break -> stamina +6 (46), cd 4->3
    // T2: cd 3->2, T3: cd 2->1, T4: cd 1->0 -> 두 번째 발동 (stamina 46->36)
    const batonAttacks = events.filter(
      (e) => e.type === "ATTACK" && e.actorId === "p" && e.weaponIndex === 0,
    );
    assert.equal(batonAttacks.length, 2);
    assert.equal(log.finalState.players[0]?.stamina, 36);
  }
});

test("방호 재료 3종(mat-tape, mat-ceramic, mat-titanium)의 슬롯 연쇄·태그 스케일링·보호막 파괴 반격이 정상 발동한다", () => {
  const resolveItem = (id: string): WeaponData => {
    const item = getCatalogItemById(id);
    assert.ok(item, `Missing catalog item ${id}`);
    return resolveCatalogWeaponData(item);
  };

  // 1) mat-tape: 보호막 +6 및 다음 슬롯 발동 시 추가 보호막 +3 부여
  {
    const tape = resolveItem("mat-tape");
    const log = simulateBattle(
      [
        player("p", "A", {
          stamina: 100,
          maxStamina: 100,
          weapons: [
            { ...tape, staminaCost: 0, cooldownTicks: 20 },
            weapon({ damage: 5, staminaCost: 0, cooldownTicks: 20 }),
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", { hp: 100, maxHp: 100 }),
      ],
      { random: () => 0.99, maxTicks: 2 },
    );

    const events = log.timeline.flatMap((entry) => entry.events);
    const shields = events.filter(
      (e): e is Extract<BattleEvent, { type: "SHIELD" }> =>
        e.type === "SHIELD" && e.targetId === "p",
    );
    assert.equal(shields.length, 2);
    assert.equal(shields[0]?.amount, 6);
    assert.equal(shields[1]?.amount, 3);
    assert.equal(shields[1]?.weaponIndex, 1);
  }

  // 2) mat-ceramic: [ARMOR] 태그 수에 비례해 보호막 증가 (1개=11, 2개=13)
  {
    const ceramic = resolveItem("mat-ceramic");
    const tape = resolveItem("mat-tape");

    const singleLog = simulateBattle(
      [
        player("p", "A", {
          stamina: 100,
          maxStamina: 100,
          weapons: [
            { ...ceramic, staminaCost: 0, cooldownTicks: 20 },
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", { hp: 100, maxHp: 100 }),
      ],
      { random: () => 0.99, maxTicks: 1 },
    );

    const doubleLog = simulateBattle(
      [
        player("p", "A", {
          stamina: 100,
          maxStamina: 100,
          weapons: [
            { ...ceramic, staminaCost: 0, cooldownTicks: 20 },
            { ...tape, staminaCost: 0, cooldownTicks: 20 },
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", { hp: 100, maxHp: 100 }),
      ],
      { random: () => 0.99, maxTicks: 1 },
    );

    const singleShield = singleLog.timeline
      .flatMap((entry) => entry.events)
      .find(
        (e): e is Extract<BattleEvent, { type: "SHIELD" }> =>
          e.type === "SHIELD" && e.targetId === "p",
      );
    const doubleShield = doubleLog.timeline
      .flatMap((entry) => entry.events)
      .find(
        (e): e is Extract<BattleEvent, { type: "SHIELD" }> =>
          e.type === "SHIELD" && e.targetId === "p",
      );
    assert.equal(singleShield?.amount, 11);
    assert.equal(doubleShield?.amount, 13);
  }

  // 3) mat-titanium: 보호막 +8 전개 후 파괴 시 기력 +5 회복
  {
    const titanium = resolveItem("mat-titanium");
    const log = simulateBattle(
      [
        player("p", "A", {
          hp: 100,
          maxHp: 100,
          stamina: 50,
          maxStamina: 100,
          staminaRegen: 0,
          weapons: [
            { ...titanium, staminaCost: 0, cooldownTicks: 20 },
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", {
          hp: 100,
          maxHp: 100,
          weapons: [
            weapon({ damage: 12, staminaCost: 0, cooldownTicks: 20 }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: () => 0.99, maxTicks: 1 },
    );

    const events = log.timeline.flatMap((entry) => entry.events);
    const proc = events.find(
      (e) =>
        e.type === "REACTIVE_PROC" &&
        e.actorId === "p" &&
        e.trigger === "SHIELD_BREAK",
    );
    assert.ok(proc);
    assert.equal(log.finalState.players[0]?.stamina, 55);
  }
});

test("gene-u-doyun-e 보호막은 HP 55% 초과에서는 대기하고 55% 이하 진입 시 정확히 1회 발동한다", () => {
  const log = simulateBattle(
    [
      player("doyun", "A", {
        hp: 118,
        maxHp: 118,
        geneIds: ["gene-u-doyun-e"],
        weapons: [null, null, null, null, null, null],
      }),
      player("enemy", "B", {
        hp: 300,
        maxHp: 300,
        weapons: [
          weapon({
            id: "steady-hit",
            damage: 20,
            staminaCost: 0,
            cooldownTicks: 2,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 15 },
  );

  // maxHp = 118, hpThreshold = 0.55 => 임계치 64.9
  // T1: -20 (98), T3: -20 (78), T5: -20 (58 <= 64.9), T6: 돌파선 각인 1회 발동 (+24 보호막)
  const shieldEntries = log.timeline.flatMap((entry) =>
    entry.events
      .filter((e) => e.type === "SHIELD" && e.targetId === "doyun")
      .map((e) => ({ timestamp: entry.timestamp, event: e })),
  );
  assert.equal(shieldEntries.length, 1);
  assert.equal(shieldEntries[0]?.timestamp, 6);
  assert.equal(
    shieldEntries[0]?.event.type === "SHIELD" && shieldEntries[0].event.amount,
    24,
  );

  // HP가 임계치 초과로 유지되는 전투에서는 발동하지 않는다
  const fullHpLog = simulateBattle(
    [
      player("doyun", "A", {
        hp: 118,
        maxHp: 118,
        geneIds: ["gene-u-doyun-e"],
      }),
      player("enemy", "B", {
        hp: 300,
        maxHp: 300,
        weapons: [
          weapon({ damage: 10, staminaCost: 0, cooldownTicks: 5 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 10 },
  );
  const fullHpShields = fullHpLog.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "SHIELD" && e.targetId === "doyun");
  assert.equal(fullHpShields.length, 0);
});

test("triggerEveryNHits와 nthHitBonus는 1~2타 기본 피해, 3·6타 강화 피해와 상태이상 및 기폭을 적용한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "three-hit-blade",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 1,
            effect: {
              triggerEveryNHits: 3,
              nthHitBonus: {
                damageMultiplier: 1.5,
                bonusDamage: 5,
                applyStatus: { status: "OVERHEAT", stacks: 2 },
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 300, maxHp: 300 }),
    ],
    { random: () => 0.9, maxTicks: 6 },
  );

  // 공격 DAMAGE만 추출 (OVERHEAT 틱 피해는 STATUS_TICK 직전에 발생하므로 ATTACK 직후 DAMAGE와 매칭)
  const attackDamages: number[] = [];
  const statusTicks: number[] = [];
  for (const entry of log.timeline) {
    for (let i = 0; i < entry.events.length; i++) {
      const ev = entry.events[i]!;
      if (ev.type === "ATTACK" && ev.actorId === "p") {
        const next = entry.events[i + 1];
        if (next?.type === "DAMAGE") {
          attackDamages.push(next.amount);
        }
      }
      if (ev.type === "STATUS_APPLY" && ev.status === "OVERHEAT") {
        statusTicks.push(entry.timestamp);
      }
    }
  }

  // 1,2,4,5타 = 10 / 3,6타 = round(10 * 1.5) + 5 = 20
  assert.deepEqual(attackDamages, [10, 10, 20, 10, 10, 20]);
  assert.deepEqual(statusTicks, [3, 6]);

  // 3타 조건부 기폭(detonate) 검증
  const detonateLog = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "detonate-3hit",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 1,
            effect: {
              applyStatus: { status: "CORROSION", stacks: 1 },
              triggerEveryNHits: 3,
              nthHitBonus: {
                detonate: { statuses: ["CORROSION"], damagePerStack: 6 },
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.9, maxTicks: 3 },
  );
  const detonates = detonateLog.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "DETONATE");
  assert.equal(detonates.length, 1);
  assert.equal(detonates[0]?.timestamp, 3);
});

test("ON_SELF_CRIT은 자신의 치명타 적중 시 해당 슬롯의 남은 쿨다운만 즉시 단축한다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        weapons: [
          weapon({
            id: "navori-blade",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 6,
            effect: {
              critChanceBonus: 1,
              reactive: {
                on: "ON_SELF_CRIT",
                selfHasteTicks: 3,
              },
            },
          }),
          weapon({
            id: "other-crit-weapon",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: {
              reactive: {
                on: "ON_SELF_CRIT",
                selfHasteTicks: 5,
              },
            },
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.0, maxTicks: 5 },
  );

  // T1: slot0 공격 치명타 -> 쿨다운 6에서 ON_SELF_CRIT(-3)으로 3이 됨
  // T2: slot1 공격 치명타 -> slot1 ON_SELF_CRIT 발동
  // T2(3->2), T3(2->1), T4(1->0) -> T4에 slot0 재발동
  const slot0Attacks = log.timeline
    .flatMap((entry) => entry.events)
    .filter(
      (e) => e.type === "ATTACK" && e.actorId === "p" && e.weaponIndex === 0,
    )
    .map((e) => e.timestamp);
  assert.deepEqual(slot0Attacks, [1, 4]);

  const selfCritProcsOnTick1 =
    log.timeline
      .find((entry) => entry.timestamp === 1)
      ?.events.filter(
        (e): e is Extract<BattleEvent, { type: "REACTIVE_PROC" }> =>
          e.type === "REACTIVE_PROC" && e.trigger === "ON_SELF_CRIT",
      ) ?? [];
  assert.equal(selfCritProcsOnTick1.length, 1);
  assert.equal(selfCritProcsOnTick1[0]?.weaponIndex, 0);
});

test("ON_HIT_TAKEN은 피격 시 반격 피해와 보호막을 적용하고 상호 반격 시 MAX_REACTIVE_DEPTH 내에서 종료된다", () => {
  const singleCounterLog = simulateBattle(
    [
      player("attacker", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({ damage: 15, staminaCost: 0, cooldownTicks: 10 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("tank", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            id: "thorn-vest",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              reactive: {
                on: "ON_HIT_TAKEN",
                damage: 8,
                shieldGain: 4,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 1 },
  );

  const counterProcs = singleCounterLog.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "REACTIVE_PROC" && e.trigger === "ON_HIT_TAKEN");
  assert.equal(counterProcs.length, 1);
  assert.equal(singleCounterLog.finalState.players[0]?.hp, 92);
  assert.equal(singleCounterLog.finalState.players[1]?.shield, 4);

  // 상호 반격 시 무한 루프 없이 MAX_REACTIVE_DEPTH(3) 내에서 안전하게 종료
  const mutualCounterLog = simulateBattle(
    [
      player("a", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            id: "thorns-a",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              reactive: {
                on: "ON_HIT_TAKEN",
                damage: 5,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("b", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            id: "thorns-b",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              reactive: {
                on: "ON_HIT_TAKEN",
                damage: 5,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 1 },
  );

  const mutualProcs = mutualCounterLog.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "REACTIVE_PROC" && e.trigger === "ON_HIT_TAKEN");
  assert.equal(mutualProcs.length, 3);
  // A -> B(10) -> B반격 A(5) -> A반격 B(5) -> B반격 A(5) -> depth=3 차단
  assert.equal(mutualCounterLog.finalState.players[0]?.hp, 90);
  assert.equal(mutualCounterLog.finalState.players[1]?.hp, 85);
});

test("executeScaling은 대상 잃은 체력 비율에 따라 추가 피해를 합산하고 임계치와 상한을 준수한다", () => {
  const runAgainstHp = (
    targetHp: number,
    hpThreshold?: number,
  ): number | undefined => {
    const log = simulateBattle(
      [
        player("p", "A", {
          weapons: [
            weapon({
              id: "collector",
              damage: 20,
              staminaCost: 0,
              cooldownTicks: 10,
              effect: {
                executeScaling: {
                  missingHpDamageMultiplier: 1.0,
                  maxBonusDamage: 15,
                  ...(hpThreshold !== undefined ? { hpThreshold } : {}),
                },
              },
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", { hp: targetHp, maxHp: 100 }),
      ],
      { random: () => 0.9, maxTicks: 1 },
    );
    const dmg = log.timeline
      .flatMap((entry) => entry.events)
      .find((e) => e.type === "DAMAGE");
    return dmg?.type === "DAMAGE" ? dmg.amount : undefined;
  };

  assert.equal(runAgainstHp(100), 20); // 잃은 체력 0% -> +0
  assert.equal(runAgainstHp(50), 30); // 잃은 체력 50% -> +10
  assert.equal(runAgainstHp(10), 35); // 잃은 체력 90% -> raw +18, 상한 +15
  assert.equal(runAgainstHp(60, 0.5), 20); // 임계치(50%) 초과 -> +0
  assert.equal(runAgainstHp(50, 0.5), 30); // 임계치(50%) 이하 -> +10
});

test("shieldDamageRatio는 시전자의 현재 보호막에 비례한 추가 피해를 계산하고 상한을 준수한다", () => {
  const runWithShieldGain = (shieldGain: number): number | undefined => {
    const log = simulateBattle(
      [
        player("p", "A", {
          weapons: [
            weapon({
              id: "shield-bash",
              damage: 10,
              staminaCost: 0,
              cooldownTicks: 10,
              effect: {
                shieldGain,
                shieldDamageRatio: 0.5,
                shieldDamageMaxBonus: 15,
              },
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        player("e", "B", { hp: 200, maxHp: 200 }),
      ],
      { random: () => 0.9, maxTicks: 1 },
    );
    const dmg = log.timeline
      .flatMap((entry) => entry.events)
      .find((e) => e.type === "DAMAGE");
    return dmg?.type === "DAMAGE" ? dmg.amount : undefined;
  };

  assert.equal(runWithShieldGain(0), 10);
  assert.equal(runWithShieldGain(20), 20); // 10 + floor(20 * 0.5)
  assert.equal(runWithShieldGain(50), 25); // 10 + min(25, 15)
});

test("rampPerTrigger는 발동마다 피해·보호막을 누적 성장시키고 maxStacks·maxBonus 상한과 결정론을 유지한다", () => {
  const players = [
    player("p", "A", {
      weapons: [
        weapon({
          id: "ramping-core",
          damage: 10,
          staminaCost: 0,
          cooldownTicks: 1,
          effect: {
            shieldGain: 5,
            rampPerTrigger: {
              damageBonus: 4,
              shieldGain: 3,
              maxStacks: 2,
              maxBonus: 6,
            },
          },
        }),
        null,
        null,
        null,
        null,
        null,
      ],
    }),
    player("e", "B", { hp: 200, maxHp: 200 }),
  ];

  const log1 = simulateBattle(players, { random: () => 0.9, maxTicks: 4 });
  const log2 = simulateBattle(players, { random: () => 0.9, maxTicks: 4 });
  assert.deepEqual(log1, log2);

  const damages = log1.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "DAMAGE")
    .map((e) => e.amount);
  const shields = log1.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "SHIELD")
    .map((e) => e.amount);

  // 1타: 10 / +5 -> stack 1 (+4 / +3)
  // 2타: 14 / +8 -> stack 2 (min(8,6)=+6 / min(6,6)=+6)
  // 3타: 16 / +11 -> 상한 유지
  // 4타: 16 / +11 -> 상한 유지
  assert.deepEqual(damages, [10, 14, 16, 16]);
  assert.deepEqual(shields, [5, 8, 11, 11]);
});

test("eq-com-t2b는 ALL_RANGED 시너지와 ALLY_CRIT 반응 가속을 모든 원거리 슬롯에만 적용한다", () => {
  const comT2b = getCatalogItemById("eq-com-t2b")!;
  const log = simulateBattle(
    [
      player("p", "A", {
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 20,
        weapons: [
          comT2b,
          weapon({
            id: "ranged-ally-1",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 6,
            tags: ["RANGED", "FIREARM"],
          }),
          weapon({
            id: "melee-ally",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 6,
            tags: ["MELEE", "BLADE"],
          }),
          weapon({
            id: "ranged-ally-2",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 6,
            tags: ["RANGED", "TECH"],
          }),
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 300, maxHp: 300 }),
    ],
    // random()=0 ensures critical hits trigger ALLY_CRIT reactive haste
    { random: () => 0, maxTicks: 2 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const directSynergy = events.find(
    (e) =>
      e.type === "SYNERGY" &&
      e.sourceSlotIndex === 0 &&
      e.damageBonus === 4 &&
      e.hasteTicks === 2,
  );
  assert.ok(directSynergy && directSynergy.type === "SYNERGY");
  assert.deepEqual(directSynergy.targetSlotIndices, [1, 3]);

  const reactiveProc = events.find(
    (e) => e.type === "REACTIVE_PROC" && e.trigger === "ALLY_CRIT",
  );
  assert.ok(reactiveProc);
  const reactiveSynergy = events.find(
    (e) =>
      e.type === "SYNERGY" &&
      e.sourceSlotIndex === 0 &&
      e.hasteTicks === 1 &&
      e.damageBonus === undefined,
  );
  assert.ok(reactiveSynergy && reactiveSynergy.type === "SYNERGY");
  assert.deepEqual(reactiveSynergy.targetSlotIndices, [1, 3]);
});

test("eq-cul-t2b는 2타 주기로 모든 근접 슬롯(ALL_MELEE)에 피해·가속·보호막 보너스를 부여한다", () => {
  const culT2b = getCatalogItemById("eq-cul-t2b")!;
  const log = simulateBattle(
    [
      player("p", "A", {
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 20,
        weapons: [
          culT2b,
          weapon({
            id: "melee-ally-1",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 8,
            tags: ["MELEE", "BLUNT"],
          }),
          weapon({
            id: "ranged-ally",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 8,
            tags: ["RANGED", "FIREARM"],
          }),
          weapon({
            id: "melee-ally-2",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 8,
            tags: ["MELEE", "BLADE"],
          }),
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 300, maxHp: 300 }),
    ],
    { random: () => 0.9, maxTicks: 7 },
  );

  // T1: 1st hit -> no SYNERGY from slot 0
  const tick1Synergies = (log.timeline[0]?.events ?? []).filter(
    (e) => e.type === "SYNERGY" && e.sourceSlotIndex === 0,
  );
  assert.equal(tick1Synergies.length, 0);

  // T6: 2nd hit -> SYNERGY targets all melee slots [1, 3] and excludes ranged slot [2]
  const allSynergies = log.timeline
    .flatMap((entry) => entry.events)
    .filter(
      (e): e is Extract<BattleEvent, { type: "SYNERGY" }> =>
        e.type === "SYNERGY" && e.sourceSlotIndex === 0,
    );
  assert.equal(allSynergies.length, 1);
  assert.deepEqual(allSynergies[0]?.targetSlotIndices, [1, 3]);
  assert.equal(allSynergies[0]?.damageBonus, 9);
  assert.equal(allSynergies[0]?.hasteTicks, 2);
  assert.equal(allSynergies[0]?.shieldBonus, 6);
});

test("eq-cul-t2a는 2타 주기로 상태이상 기폭(DETONATE)과 인접 슬롯 강화를 발동한다", () => {
  const culT2a = getCatalogItemById("eq-cul-t2a")!;
  const log = simulateBattle(
    [
      player("p", "A", {
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 20,
        weapons: [
          weapon({
            id: "status-applier",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 10,
            tags: ["MELEE", "CHEM"],
            effect: { applyStatus: { status: "OVERHEAT", stacks: 5 } },
          }),
          culT2a,
          weapon({
            id: "right-ally",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 10,
            tags: ["MELEE"],
          }),
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 300, maxHp: 300 }),
    ],
    { random: () => 0.9, maxTicks: 8 },
  );

  // 1st hit of eq-cul-t2a (T2) must NOT detonate or emit SYNERGY
  const earlyDetonates = log.timeline
    .flatMap((entry) => entry.events)
    .filter((e) => e.type === "DETONATE" && e.timestamp <= 3);
  assert.equal(earlyDetonates.length, 0);

  // 2nd hit of eq-cul-t2a (T7) detonates remaining OVERHEAT stacks and buffs adjacent [0, 2]
  const events = log.timeline.flatMap((entry) => entry.events);
  const detonate = events.find((e) => e.type === "DETONATE");
  assert.ok(detonate && detonate.type === "DETONATE");
  assert.ok(detonate.consumedStacks > 0);
  assert.equal(detonate.damage, detonate.consumedStacks * 6);

  const synergy = events.find(
    (e) => e.type === "SYNERGY" && e.sourceSlotIndex === 1,
  );
  assert.ok(synergy && synergy.type === "SYNERGY");
  assert.deepEqual(synergy.targetSlotIndices, [0, 2]);
});

test("eq-pub-t2a와 eq-pub-t2b는 JAM을 계승하고 각각 시전 방해(INTERRUPT)와 보호막 파괴 반격(SHIELD_BREAK)을 발동한다", () => {
  const pubT2a = getCatalogItemById("eq-pub-t2a")!;
  const pubT2aLog = simulateBattle(
    [
      player("p", "A", {
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 20,
        weapons: [
          pubT2a,
          weapon({
            id: "adj-ally",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 6,
            tags: ["MELEE"],
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            id: "slow-caster",
            damage: 30,
            staminaCost: 0,
            cooldownTicks: 6,
            castTicks: 3,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 3 },
  );
  const pubT2aEvents = pubT2aLog.timeline.flatMap((e) => e.events);
  assert.ok(
    pubT2aEvents.some((e) => e.type === "STATUS_APPLY" && e.status === "JAM"),
  );
  assert.ok(
    pubT2aEvents.some(
      (e) => e.type === "SYNERGY" && e.modifier?.kind === "INTERRUPT",
    ),
  );
  assert.ok(
    pubT2aEvents.some(
      (e) => e.type === "CAST_CANCEL" && e.reason === "INTERRUPT",
    ),
  );

  const pubT2b = getCatalogItemById("eq-pub-t2b")!;
  const pubT2bLog = simulateBattle(
    [
      player("p", "A", {
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 20,
        weapons: [pubT2b, null, null, null, null, null],
      }),
      player("e", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            id: "shield-breaker",
            damage: 20,
            staminaCost: 0,
            cooldownTicks: 6,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 2 },
  );
  const pubT2bEvents = pubT2bLog.timeline.flatMap((e) => e.events);
  assert.ok(
    pubT2bEvents.some((e) => e.type === "STATUS_APPLY" && e.status === "JAM"),
  );
  assert.ok(
    pubT2bEvents.some(
      (e) => e.type === "REACTIVE_PROC" && e.trigger === "SHIELD_BREAK",
    ),
  );
});

test("eq-med-t2a는 보호막 파괴 시 SHIELD_BREAK 반응 자가 가속·보호막 복구와 [BIO] 회복 스케일링을 발동한다", () => {
  const medT2a = getCatalogItemById("eq-med-t2a")!;
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 60,
        maxHp: 100,
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 20,
        weapons: [
          medT2a,
          weapon({
            id: "bio-ally",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 10,
            tags: ["MELEE", "BIO"],
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            id: "shield-breaker",
            damage: 12,
            staminaCost: 0,
            cooldownTicks: 10,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 2 },
  );

  const events = log.timeline.flatMap((e) => e.events);
  // 2 BIO weapons (medT2a + bio-ally) => 30 + 2*4 = 38 heal
  const healEvent = events.find((e) => e.type === "HEAL");
  assert.ok(healEvent && healEvent.type === "HEAL");
  assert.equal(healEvent.amount, 38);

  // Enemy 12 dmg breaks 8 shield -> triggers SHIELD_BREAK reactive (+3 shield & selfHasteTicks 1)
  const reactiveProc = events.find(
    (e) => e.type === "REACTIVE_PROC" && e.trigger === "SHIELD_BREAK",
  );
  assert.ok(reactiveProc);
  const shieldEvents = events.filter(
    (e) => e.type === "SHIELD" && e.targetId === "p",
  );
  assert.ok(shieldEvents.some((e) => e.type === "SHIELD" && e.amount === 3));

  // ALL_OTHER 시너지로 다른 슬롯에 피해(+4)·치명타(+10%)·가속(1틱)을 부여한다
  const synergyEvent = events.find(
    (e) => e.type === "SYNERGY" && e.actorId === "p" && e.sourceSlotIndex === 0,
  );
  assert.ok(synergyEvent && synergyEvent.type === "SYNERGY");
  assert.deepEqual(synergyEvent.targetSlotIndices, [1]);
  assert.equal(synergyEvent.hasteTicks, 1);
  assert.equal(synergyEvent.damageBonus, 4);
  assert.equal(synergyEvent.critChanceBonus, 0.1);
});

test("과부하 피해는 40틱부터 5틱마다 각 유닛의 maxHp 비례(12%/24%/36%/48%)로 차감된다", () => {
  const zeroDmgShield = weapon({
    id: "zero-shield",
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 3,
    effect: { type: "SHIELD", shieldGain: 10 },
  });
  const log = simulateBattle(
    [
      player("p-high", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [zeroDmgShield, null, null, null, null, null],
      }),
      player("p-low", "B", {
        hp: 43,
        maxHp: 43,
        weapons: [zeroDmgShield, null, null, null, null, null],
      }),
    ],
    { random: () => 0.5, maxTicks: 100 },
  );

  const overloadByTarget = (targetId: string) =>
    log.timeline
      .flatMap((entry) => entry.events)
      .filter(
        (e): e is Extract<BattleEvent, { type: "DAMAGE" }> =>
          e.type === "DAMAGE" &&
          Boolean(e.isOverload) &&
          e.targetId === targetId,
      )
      .map((e) => ({ tick: e.timestamp, amount: e.amount }));

  // maxHp 100 => 40t: 12, 45t: 24, 50t: 36, 55t: 48
  assert.deepEqual(overloadByTarget("p-high"), [
    { tick: 40, amount: 12 },
    { tick: 45, amount: 24 },
    { tick: 50, amount: 36 },
    { tick: 55, amount: 48 },
  ]);
  // maxHp 43 => 40t: ceil(5.16)=6, 45t: ceil(10.32)=11, 50t: ceil(15.48)=16, 55t: ceil(20.64)=21
  assert.deepEqual(overloadByTarget("p-low"), [
    { tick: 40, amount: 6 },
    { tick: 45, amount: 11 },
    { tick: 50, amount: 16 },
    { tick: 55, amount: 21 },
  ]);
  assert.equal(log.result.durationTicks, 55);
  assert.equal(log.result.reason, "DRAW");
  assert.equal(log.result.winnerTeamId, null);
});

test("sustainMultiplier는 30틱부터 틱당 0.10씩 감쇠해 40틱에 0.00이 되어 무기와 반응형 회복·보호막이 모두 차단된다", () => {
  const healShieldWeapon = weapon({
    id: "late-sustain",
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 1,
    effect: {
      type: "HEAL",
      amount: 20,
      shieldGain: 20,
      reactive: {
        on: "ON_HIT_TAKEN",
        healAmount: 10,
        shieldGain: 10,
      },
    },
  });
  const poker = weapon({
    id: "light-poke",
    damage: 1,
    staminaCost: 0,
    cooldownTicks: 1,
  });
  const log = simulateBattle(
    [
      player("sustain", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [healShieldWeapon, null, null, null, null, null],
      }),
      player("poker", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [poker, null, null, null, null, null],
      }),
    ],
    { random: () => 0.99, maxTicks: 60 },
  );

  const events = log.timeline.flatMap((entry) => entry.events);
  const sustainEventsAtOrAfter40 = events.filter(
    (e) =>
      e.timestamp >= 40 &&
      (e.type === "HEAL" || e.type === "SHIELD") &&
      e.targetId === "sustain",
  );
  assert.equal(sustainEventsAtOrAfter40.length, 0);

  // 35틱에서는 sustainMultiplier = 0.50이므로 기본 보호막 20 -> 10이 적용된다
  const shieldAt35 = events.find(
    (e) =>
      e.timestamp === 35 &&
      e.type === "SHIELD" &&
      e.targetId === "sustain" &&
      e.amount === 10,
  );
  assert.ok(shieldAt35);
});

test("과부하 동시 사망 시 누적 비과부하 피해량이 높은 팀이 VICTORY를 얻고, 동일 피해량이나 일반 틱 동시 사망은 DRAW를 유지한다", () => {
  const shieldOnly = weapon({
    id: "big-shield",
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 1,
    effect: { type: "SHIELD", shieldGain: 30 },
  });
  const lightTap = weapon({
    id: "light-tap",
    damage: 5,
    staminaCost: 0,
    cooldownTicks: 5,
  });

  // Case 1: A가 보호막에 막히더라도 비과부하 직접 피해를 누적한 뒤 55틱 과부하 동시 사망 -> A VICTORY
  const asymmetricOverload = simulateBattle(
    [
      player("pA", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [shieldOnly, lightTap, null, null, null, null],
      }),
      player("pB", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [shieldOnly, null, null, null, null, null],
      }),
    ],
    { random: () => 0.99, maxTicks: 100 },
  );
  assert.equal(asymmetricOverload.result.durationTicks, 55);
  assert.equal(asymmetricOverload.result.reason, "VICTORY");
  assert.equal(asymmetricOverload.result.winnerTeamId, "A");

  // Case 2: 양측 비과부하 피해량이 동일한 미러 과부하 동시 사망 -> DRAW
  const mirrorOverload = simulateBattle(
    [
      player("mA", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [shieldOnly, lightTap, null, null, null, null],
      }),
      player("mB", "B", {
        hp: 100,
        maxHp: 100,
        weapons: [shieldOnly, lightTap, null, null, null, null],
      }),
    ],
    { random: () => 0.99, maxTicks: 100 },
  );
  assert.equal(mirrorOverload.result.durationTicks, 55);
  assert.equal(mirrorOverload.result.reason, "DRAW");
  assert.equal(mirrorOverload.result.winnerTeamId, null);

  // Case 3: 비과부하 일반 틱에서 누적 피해량이 다르더라도 동시 사망하면 기존대로 DRAW
  const normalTickMutualKill = simulateBattle(
    [
      player("nA", "A", {
        hp: 50,
        maxHp: 100,
        weapons: [
          weapon({ id: "heavy", damage: 80, staminaCost: 0, cooldownTicks: 5 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("nB", "B", {
        hp: 50,
        maxHp: 100,
        weapons: [
          weapon({
            id: "medium",
            damage: 50,
            staminaCost: 0,
            cooldownTicks: 5,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.99, maxTicks: 10 },
  );
  assert.equal(normalTickMutualKill.result.durationTicks, 1);
  assert.equal(normalTickMutualKill.result.reason, "DRAW");
  assert.equal(normalTickMutualKill.result.winnerTeamId, null);
});

test("무기 피해 0인 eq-med-t2a 단독 및 Med-Turtle 조합은 PvE T2~T4 결정론적 전투에서 과부하 지연 승리가 0건이다", () => {
  const resolveSlots = (ids: readonly string[]): BattleCombatant["weapons"] => {
    const slots: BattleCombatant["weapons"] = [
      null,
      null,
      null,
      null,
      null,
      null,
    ];
    ids.forEach((id, idx) => {
      const item = getCatalogItemById(id);
      assert.ok(item, `Missing catalog item ${id}`);
      slots[idx] = resolveCatalogWeaponData(item);
    });
    return slots;
  };

  const stallLoadouts: ReadonlyArray<readonly [string, readonly string[]]> = [
    ["eq-med-t2a-solo", ["eq-med-t2a"]],
    ["Med-Turtle", ["eq-med-t2a", "eq-med-t1", "mat-ceramic", "mat-biogel"]],
  ];
  const t2ToT4Enemies = ENEMY_ARCHETYPES.filter(
    (enemy) => enemy.tier >= 2 && enemy.tier <= 4,
  );
  assert.ok(t2ToT4Enemies.length > 0);

  for (const [label, loadoutIds] of stallLoadouts) {
    let stallWins = 0;
    for (const enemy of t2ToT4Enemies) {
      const log = simulateBattle(
        [
          player("p", "A", {
            hp: 100,
            maxHp: 100,
            stamina: 100,
            maxStamina: 100,
            staminaRegen: 8,
            weapons: resolveSlots(loadoutIds),
          }),
          player(enemy.id, "B", {
            hp: enemy.hp,
            maxHp: enemy.hp,
            stamina: enemy.stamina,
            maxStamina: enemy.stamina,
            staminaRegen: enemy.staminaRegen,
            weapons: resolveSlots(enemy.weaponIds),
          }),
        ],
        { random: () => 0.5 },
      );
      if (log.result.winnerTeamId === "A") {
        stallWins += 1;
      }
    }
    assert.equal(
      stallWins,
      0,
      `${label} should have 0 PvE T2~T4 stall wins, got ${stallWins}`,
    );
  }
});

test("eq-med-t2a 포함 4슬롯 회복 하이브리드 빌드는 PvP 풀리그에서 0% 승률 고착을 벗어나고 과부하 무승부율이 5% 이하를 유지한다", () => {
  const resolveSlots = (ids: readonly string[]): BattleCombatant["weapons"] => {
    const slots: BattleCombatant["weapons"] = [
      null,
      null,
      null,
      null,
      null,
      null,
    ];
    ids.forEach((id, idx) => {
      const item = getCatalogItemById(id);
      assert.ok(item, `Missing catalog item ${id}`);
      slots[idx] = resolveCatalogWeaponData(item);
    });
    return slots;
  };
  const createSeededRng = (seed: number) => {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const hybridLoadout = [
    "eq-med-t2a",
    "eq-med-t2b",
    "wpn_lifesaver",
    "mat-biogel",
  ];
  const opponents: ReadonlyArray<readonly string[]> = [
    ["eq-med-t2a", "eq-mono-katana", "eq-med-t1", "mat-biogel"],
    ["eq-med-t2a", "eq-med-t1", "eq-reactive-plate", "mat-titanium"],
    ["eq-med-t2b", "eq-med-t1", "mat-anticoagulant", "mat-nanosuture"],
    ["eq-com-t2a", "eq-com-t1", "mat-lens", "mat-battery"],
    ["eq-com-t2b", "hanlim-relief-carbine", "mat-lens", "mat-relay"],
    ["eq-cul-t2a", "eq-cul-t1", "mat-lighter", "mat-electrolyte"],
    ["eq-cul-t2b", "wpn_primary", "wpn_dagger", "mat-tape"],
    ["eq-pub-t2a", "eq-pub-t1", "mat-titanium", "mat-core"],
    ["eq-pub-t2b", "eq-reactive-plate", "mat-titanium", "mat-ceramic"],
    ["eq-log-t2a", "eq-log-t1", "mat-relay", "mat-battery"],
    ["eq-summon-swarm", "eq-summon-drone", "eq-med-t2a", "mat-battery"],
    ["eq-summon-turret", "eq-pub-t1", "mat-core", "mat-titanium"],
    ["wpn_giant_slayer", "wpn_sniper", "mat-lens", "mat-relay"],
  ];

  let wins = 0;
  let overloadDraws = 0;
  const total = opponents.length * 4;

  opponents.forEach((oppIds, oppIdx) => {
    for (let seed = 1; seed <= 4; seed++) {
      const log = simulateBattle(
        [
          player("hybrid", "A", {
            hp: 100,
            maxHp: 100,
            stamina: 100,
            maxStamina: 100,
            staminaRegen: 8,
            weapons: resolveSlots(hybridLoadout),
          }),
          player("opp", "B", {
            hp: 100,
            maxHp: 100,
            stamina: 100,
            maxStamina: 100,
            staminaRegen: 8,
            weapons: resolveSlots(oppIds),
          }),
        ],
        { random: createSeededRng((oppIdx + 1) * 100 + seed) },
      );
      if (log.result.winnerTeamId === "A") wins += 1;
      if (log.result.reason === "DRAW" && log.result.durationTicks >= 40) {
        overloadDraws += 1;
      }
    }
  });

  assert.ok(
    wins > 0,
    `Expected eq-med-t2a hybrid wins > 0, got ${wins}/${total}`,
  );
  assert.ok(
    overloadDraws / total <= 0.05,
    `Expected overload draw rate <= 5%, got ${overloadDraws}/${total}`,
  );
});

test("PR #50 6종 프리미티브가 ALL_CATALOG_ITEMS 또는 GENE_CATALOG에 각 1건 이상 배치되고 CONSUMABLES 중 3종 이상이 아키타입 버프를 제공한다", () => {
  const allEffects = [
    ...ALL_CATALOG_ITEMS.map((item) => item.effect),
    ...GENE_CATALOG.flatMap((gene) => [
      ...(gene.active?.effect ? [gene.active.effect] : []),
      ...(gene.passive?.reactive ? [{ reactive: gene.passive.reactive }] : []),
    ]),
  ];

  assert.ok(
    allEffects.some((e) => Boolean(e.nthHitBonus)),
    "nthHitBonus가 카탈로그에 최소 1건 이상 배치되어야 합니다.",
  );
  assert.ok(
    allEffects.some((e) => Boolean(e.executeScaling)),
    "executeScaling이 카탈로그에 최소 1건 이상 배치되어야 합니다.",
  );
  assert.ok(
    allEffects.some((e) => Boolean(e.shieldDamageRatio)),
    "shieldDamageRatio가 카탈로그에 최소 1건 이상 배치되어야 합니다.",
  );
  assert.ok(
    allEffects.some((e) => Boolean(e.rampPerTrigger)),
    "rampPerTrigger가 카탈로그에 최소 1건 이상 배치되어야 합니다.",
  );
  assert.ok(
    allEffects.some((e) => e.reactive?.on === "ON_SELF_CRIT"),
    "ON_SELF_CRIT이 카탈로그에 최소 1건 이상 배치되어야 합니다.",
  );
  assert.ok(
    allEffects.some((e) => e.reactive?.on === "ON_HIT_TAKEN"),
    "ON_HIT_TAKEN이 카탈로그에 최소 1건 이상 배치되어야 합니다.",
  );

  const archetypeConsumables = CONSUMABLES.filter((item) => {
    const buff = item.effect.consumable?.buff;
    return Boolean(
      buff?.startingShieldBonus ||
      buff?.summonDamageBonus ||
      buff?.statusBonusStacks,
    );
  });
  assert.ok(
    archetypeConsumables.length >= 3,
    `아키타입 연계 CONSUMABLES는 3종 이상이어야 합니다 (현재: ${archetypeConsumables.length})`,
  );
});

test("formatSynergySummary가 PR #50 6종 프리미티브와 신규 FoodBuffEffect 필드를 모두 한국어 요약으로 출력한다", () => {
  const culT2aSummary = formatSynergySummary(
    getCatalogItemById("eq-cul-t2a")!.effect,
  );
  assert.ok(culT2aSummary?.includes("2HIT→×1.25 피해"));

  const culT2bSummary = formatSynergySummary(
    getCatalogItemById("eq-cul-t2b")!.effect,
  );
  assert.ok(culT2bSummary?.includes("2HIT→+6 피해"));

  const logT2bSummary = formatSynergySummary(
    getCatalogItemById("eq-log-t2b")!.effect,
  );
  assert.ok(logT2bSummary?.includes("처형 체력≤60% 잃은체력 40%(최대 +14)"));

  const pubT2bSummary = formatSynergySummary(
    getCatalogItemById("eq-pub-t2b")!.effect,
  );
  assert.ok(pubT2bSummary?.includes("보호막 비례 25% 피해(최대 +10)"));

  const infT2aSummary = formatSynergySummary(
    getCatalogItemById("eq-inf-t2a")!.effect,
  );
  assert.ok(infT2aSummary?.includes("누적 +2 피해(최대 5회, 상한 +10)"));

  const comT2aSummary = formatSynergySummary(
    getCatalogItemById("eq-com-t2a")!.effect,
  );
  assert.ok(comT2aSummary?.includes("자신치명타→자신 -1t/+4 스태미나"));

  const plateSummary = formatSynergySummary(
    getCatalogItemById("eq-reactive-plate")!.effect,
  );
  assert.ok(plateSummary?.includes("피격시 2회→10 피해/+8 스태미나"));
  assert.ok(plateSummary?.includes("보호막 비례 45% 피해(최대 +20)"));

  const rationSummary = formatSynergySummary(
    getCatalogItemById("food-combat-ration")!.effect,
  );
  assert.ok(rationSummary?.includes("시작 보호막 +10"));

  const summonFoodSummary = formatSynergySummary(
    getCatalogItemById("food-summon-ration")!.effect,
  );
  assert.ok(summonFoodSummary?.includes("소환 피해 +2"));

  const statusFoodSummary = formatSynergySummary(
    getCatalogItemById("food-catalyst-tonic")!.effect,
  );
  assert.ok(statusFoodSummary?.includes("상태이상 +1스택"));
});

test("아키타입 연계 FoodBuffEffect(시작 보호막·소환수 피해·상태이상 스택)가 전투 시뮬레이션에 적용되고 구버전 activeFoodBuff와 호환된다", () => {
  // 1) startingShieldBonus + summonDamageBonus + statusBonusStacks (fatigue > 0)
  const buffed = simulateBattle(
    [
      player("p", "A", {
        hp: 100,
        maxHp: 100,
        fatigue: 30,
        activeFoodBuff: {
          id: "food-archetype-test",
          name: "아키타입 테스트 식량",
          startingShieldBonus: 12,
          summonDamageBonus: 3,
          statusBonusStacks: 1,
        },
        weapons: [
          weapon({
            id: "summoner-wpn",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SUMMON",
              applyStatus: { status: "CORROSION", stacks: 2 },
              summon: {
                id: "summon-test-drone",
                name: "테스트 드론",
                hp: 20,
                damage: 4,
                cooldownTicks: 1,
                count: 1,
                maxActive: 1,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.99, maxTicks: 3 },
  );

  assert.equal(buffed.initialState.players[0]?.shield, 12);
  const buffedEvents = buffed.timeline.flatMap((entry) => entry.events);
  const statusApply = buffedEvents.find(
    (e): e is Extract<BattleEvent, { type: "STATUS_APPLY" }> =>
      e.type === "STATUS_APPLY" && e.status === "CORROSION",
  );
  assert.ok(statusApply);
  assert.equal(statusApply.stacks, 3); // base 2 + food statusBonusStacks 1

  const summonEvent = buffedEvents.find(
    (e): e is Extract<BattleEvent, { type: "SUMMON" }> => e.type === "SUMMON",
  );
  assert.ok(summonEvent);
  assert.equal(summonEvent.combatant.weapons[0]?.damage, 7); // base 4 + food summonDamageBonus 3

  // 2) fatigue === 0 일 때는 신규 아키타입 음식 버프가 적용되지 않는다
  const exhausted = simulateBattle(
    [
      player("p", "A", {
        hp: 100,
        maxHp: 100,
        fatigue: 0,
        activeFoodBuff: {
          id: "food-archetype-test",
          name: "아키타입 테스트 식량",
          startingShieldBonus: 12,
          summonDamageBonus: 3,
          statusBonusStacks: 1,
        },
        weapons: [
          weapon({
            id: "summoner-wpn",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SUMMON",
              applyStatus: { status: "CORROSION", stacks: 2 },
              summon: {
                id: "summon-test-drone",
                name: "테스트 드론",
                hp: 20,
                damage: 4,
                cooldownTicks: 1,
                count: 1,
                maxActive: 1,
              },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 200, maxHp: 200 }),
    ],
    { random: () => 0.99, maxTicks: 2 },
  );
  assert.equal(exhausted.initialState.players[0]?.shield, 0);
  const exhaustedEvents = exhausted.timeline.flatMap((entry) => entry.events);
  const exhaustedStatus = exhaustedEvents.find(
    (e): e is Extract<BattleEvent, { type: "STATUS_APPLY" }> =>
      e.type === "STATUS_APPLY" && e.status === "CORROSION",
  );
  assert.equal(exhaustedStatus?.stacks, 2);
  const exhaustedSummon = exhaustedEvents.find(
    (e): e is Extract<BattleEvent, { type: "SUMMON" }> => e.type === "SUMMON",
  );
  assert.equal(exhaustedSummon?.combatant.weapons[0]?.damage, 4);

  // 3) 기존 activeFoodBuff 레코드(신규 필드 없음)도 오류 없이 처리된다
  const legacy = simulateBattle(
    [
      player("p", "A", {
        hp: 100,
        maxHp: 100,
        fatigue: 20,
        activeFoodBuff: {
          id: "food-legacy",
          name: "구버전 전투식량",
          maxHpBonus: 10,
        },
        weapons: [
          weapon({ damage: 10, staminaCost: 0, cooldownTicks: 2 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e", "B", { hp: 100, maxHp: 100 }),
    ],
    { random: () => 0.99, maxTicks: 2 },
  );
  assert.equal(legacy.initialState.players[0]?.maxHp, 110);
  assert.equal(legacy.initialState.players[0]?.shield, 0);
});

test("capturePlayers()가 물리 6슬롯과 유전자 가상 슬롯(virtualWeapons)을 분리 직렬화하고 30틱 유전자 이벤트의 이름을 모두 해석한다", () => {
  const resolveItem = (id: string): WeaponData => {
    const item = getCatalogItemById(id);
    assert.ok(item, `Missing catalog item ${id}`);
    return resolveCatalogWeaponData(item);
  };

  const log = simulateBattle(
    [
      player("gene-tester", "A", {
        hp: 400,
        maxHp: 400,
        stamina: 200,
        maxStamina: 200,
        staminaRegen: 20,
        geneIds: [
          "gene-u-doyun-c",
          "gene-u-doyun-r",
          "gene-e-overclock",
          "gene-e-aegis",
        ],
        weapons: [
          resolveItem("hanlim-relief-carbine"),
          resolveItem("wpn_primary"),
          resolveItem("wpn_dagger"),
          resolveItem("mat-ceramic"),
          resolveItem("wpn_sniper"),
          resolveItem("mat-titanium"),
        ],
      }),
      player("dummy", "B", {
        hp: 800,
        maxHp: 800,
        stamina: 200,
        maxStamina: 200,
        staminaRegen: 20,
        weapons: [
          weapon({
            id: "dummy-hit",
            damage: 14,
            staminaCost: 0,
            cooldownTicks: 3,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.1, maxTicks: 30 },
  );

  const captured = log.initialState.players.find((p) => p.id === "gene-tester");
  assert.ok(captured, "Expected captured player state");
  assert.equal(
    captured.weapons.length,
    6,
    "Physical weapons length must remain 6",
  );
  assert.ok(
    captured.virtualWeapons && captured.virtualWeapons.length > 0,
    "Expected virtualWeapons metadata for equipped genes",
  );
  for (const vw of captured.virtualWeapons) {
    assert.ok(
      vw.slotIndex >= 6,
      `virtual slotIndex ${vw.slotIndex} should be >= 6`,
    );
    assert.ok(vw.name.length > 0, "virtual weapon must have a non-empty name");
    assert.ok(
      vw.source === "GENE_ACTIVE" || vw.source === "GENE_REACTIVE",
      `unexpected source ${vw.source}`,
    );
  }

  const virtualBySlot = new Map(
    captured.virtualWeapons.map((vw) => [vw.slotIndex, vw]),
  );

  const allEvents = log.timeline.flatMap((entry) => entry.events);
  let virtualEventCount = 0;

  for (const event of allEvents) {
    let slotIndex: number | undefined;
    let isGeneTesterEvent = false;
    if (event.type === "SYNERGY" && event.actorId === "gene-tester") {
      slotIndex = event.sourceSlotIndex;
      isGeneTesterEvent = true;
    } else if (
      (event.type === "ATTACK" ||
        event.type === "CAST_CANCEL" ||
        event.type === "DETONATE" ||
        event.type === "REACTIVE_PROC" ||
        event.type === "COOLDOWN") &&
      event.actorId === "gene-tester"
    ) {
      slotIndex = event.weaponIndex;
      isGeneTesterEvent = true;
    } else if (event.type === "SHIELD" && event.targetId === "gene-tester") {
      slotIndex = event.weaponIndex;
      isGeneTesterEvent = true;
    }

    if (isGeneTesterEvent && slotIndex !== undefined && slotIndex >= 6) {
      virtualEventCount++;
      const resolved = virtualBySlot.get(slotIndex);
      assert.ok(
        resolved && resolved.name.length > 0,
        `Event ${event.type} at virtual slot ${slotIndex} failed to resolve gene name`,
      );
    }
  }

  assert.ok(
    virtualEventCount > 0,
    "Expected at least one virtual gene event in 30-tick probe",
  );
});

test("formatSynergySummary()가 shieldPierce, 자가 critChanceBonus, nthHitBonus, executeScaling, shieldDamageRatio, rampPerTrigger 6종을 모두 표시한다", () => {
  const sniper = getCatalogItemById("wpn_sniper");
  assert.ok(sniper);
  assert.equal(formatSynergySummary(sniper.effect), "관통 50% · 치명타 +20%");

  const giantSlayer = getCatalogItemById("wpn_giant_slayer");
  assert.ok(giantSlayer);
  assert.equal(
    formatSynergySummary(giantSlayer.effect),
    "관통 50% · 치명타 +20%",
  );

  assert.equal(
    formatSynergySummary({
      triggerEveryNHits: 3,
      nthHitBonus: {
        damageMultiplier: 1.5,
        bonusDamage: 8,
        applyStatus: { status: "CORROSION", stacks: 2 },
        detonate: { damagePerStack: 4 },
      },
    }),
    "3HIT→×1.5 피해/+8 피해/부식 +2/기폭 ×4",
  );

  assert.equal(
    formatSynergySummary({
      executeScaling: {
        missingHpDamageMultiplier: 0.4,
        hpThreshold: 0.5,
        maxBonusDamage: 30,
      },
    }),
    "처형 체력≤50% 잃은체력 40%(최대 +30)",
  );

  assert.equal(
    formatSynergySummary({
      shieldDamageRatio: 0.75,
      shieldDamageMaxBonus: 25,
    }),
    "보호막 비례 75% 피해(최대 +25)",
  );

  assert.equal(
    formatSynergySummary({
      rampPerTrigger: {
        damageBonus: 3,
        shieldGain: 2,
        maxStacks: 5,
        maxBonus: 15,
      },
    }),
    "누적 +3 피해/+2 보호막(최대 5회, 상한 +15)",
  );
});

test("본체 체력이 소폭 감소해도 소환수가 어그로 점수 균형에 따라 피해를 흡수한다", () => {
  const dronePort = getCatalogItemById("eq-inf-t2b")!;
  let summonAbsorbed = 0;

  for (let seed = 1; seed <= 10; seed++) {
    let s = seed * 9973;
    const rng = () => {
      s = (Math.imul(1664525, s) + 1013904223) >>> 0;
      return s / 0x100000000;
    };
    const log = simulateBattle(
      [
        player("summoner", "A", {
          hp: 135,
          maxHp: 150,
          stamina: 100,
          maxStamina: 100,
          staminaRegen: 15,
          weapons: [dronePort, null, null, null, null, null],
        }),
        player("attacker", "B", {
          hp: 200,
          maxHp: 200,
          weapons: [
            weapon({
              id: "rifle",
              damage: 12,
              staminaCost: 0,
              cooldownTicks: 2,
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: rng, maxTicks: 12 },
    );

    for (const entry of log.timeline) {
      for (const ev of entry.events) {
        if (
          ev.type === "DAMAGE" &&
          ev.targetId.startsWith("summoner:summon:")
        ) {
          summonAbsorbed += ev.amount;
        }
      }
    }
  }

  assert.ok(
    summonAbsorbed > 0,
    `Expected summons to absorb damage even when summoner is slightly damaged, got ${summonAbsorbed}`,
  );
});

test("시전 방해(INTERRUPT) 시 선지불 스태미나의 50%를 환급하고 연속 방해 면역 윈도우를 부여한다", () => {
  const sniper = getCatalogItemById("wpn_sniper")!;
  const log = simulateBattle(
    [
      player("sniper", "A", {
        hp: 200,
        maxHp: 200,
        stamina: 50,
        maxStamina: 100,
        staminaRegen: 0,
        weapons: [sniper, null, null, null, null, null],
      }),
      player("disruptor", "B", {
        hp: 300,
        maxHp: 300,
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 20,
        weapons: [
          weapon({
            id: "interrupter-1",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 1,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              grantModifier: { kind: "INTERRUPT", bonusDamage: 5 },
            },
          }),
          weapon({
            id: "interrupter-2",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 1,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              grantModifier: { kind: "INTERRUPT", bonusDamage: 5 },
            },
          }),
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 8 },
  );

  const events = log.timeline.flatMap((e) => e.events);
  const interrupts = events.filter((e) => e.type === "CAST_CANCEL");
  assert.equal(
    interrupts.length,
    1,
    "Consecutive interrupt immunity should block immediate back-to-back interrupts",
  );

  // Sniper starts with 50 stamina, pays sniper.staminaCost (22) on CAST_START -> 28,
  // gets 50% refund (+11) on CAST_CANCEL -> 39, then pays 22 again on re-cast -> 17
  // and completes the shot inside the immunity window!
  const sniperHits = events.filter(
    (e) => e.type === "DAMAGE" && e.targetId === "disruptor",
  );
  assert.ok(
    sniperHits.length >= 1,
    "Sniper should complete a cast after stamina refund and immunity window",
  );
});

test("JAM은 다중 쿨다운 슬롯 전체를 동결하지 않고 최대 1개 슬롯만 동결한다", () => {
  const log = simulateBattle(
    [
      player("jammer", "A", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            id: "jam-baton",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 10,
            effect: {
              type: "SYNERGY",
              target: "NEXT",
              applyStatus: { status: "JAM", stacks: 1 },
            },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("victim", "B", {
        hp: 200,
        maxHp: 200,
        weapons: [
          weapon({
            id: "w1",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 2,
          }),
          weapon({
            id: "w2",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 2,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.9, maxTicks: 4 },
  );

  // Tick 1: victim fires w1 (slot 0, cd=2), jammer applies JAM(1).
  // Tick 2: victim fires w2 (slot 1, cd=2); JAM consumes 1 stack freezing slot 1 while slot 0 decrements 2->1.
  // Tick 3: slot 0 decrements 1->0 and fires again!
  const w1Attacks = log.timeline
    .flatMap((entry) => entry.events)
    .filter(
      (ev) =>
        ev.type === "ATTACK" && ev.actorId === "victim" && ev.weaponIndex === 0,
    );

  assert.ok(
    w1Attacks.length >= 2,
    `Expected non-frozen slot w1 to fire at least twice within 4 ticks, got ${w1Attacks.length}`,
  );
});

test("이미 발동한 무기에 쿨다운 0을 초과하는 가속(hasteTicks)이 적용되면 잉여 가속이 피해·치명타 보너스로 전환된다", () => {
  const log = simulateBattle(
    [
      player("p", "A", {
        hp: 200,
        maxHp: 200,
        stamina: 100,
        maxStamina: 100,
        staminaRegen: 20,
        weapons: [
          weapon({
            id: "fast-gun",
            damage: 10,
            staminaCost: 0,
            cooldownTicks: 1,
            tags: ["RANGED", "FIREARM"],
          }),
          weapon({
            id: "haste-buffer",
            damage: 5,
            staminaCost: 0,
            cooldownTicks: 5,
            tags: ["RANGED", "FIREARM"],
            effect: {
              type: "SYNERGY",
              target: "ALL_RANGED",
              hasteTicks: 2,
            },
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("dummy", "B", {
        hp: 200,
        maxHp: 200,
      }),
    ],
    { random: () => 0.9, maxTicks: 3 },
  );

  // Tick 1: fast-gun fires (dmg=10, activationCount=1, cd=1).
  // Tick 2: fast-gun cd decrements 1->0; haste-buffer fires with hasteTicks=2 -> 2 overflow ticks -> +4 pendingDamageBonus.
  // Tick 3: fast-gun fires again with base 10 + 4 overflow bonus = 14 damage!
  const fastGunDamages = log.timeline
    .flatMap((entry) => entry.events)
    .filter(
      (ev) =>
        ev.type === "DAMAGE" && ev.targetId === "dummy" && ev.amount !== 5,
    )
    .map((ev) => (ev.type === "DAMAGE" ? ev.amount : 0));

  assert.deepEqual(fastGunDamages, [10, 14]);
});

test("여러 틱에 걸쳐 가속 초과가 누적되어도 무기당 피해(+6)와 치명타(+0.24) 보너스 총합 상한을 넘지 않고 발동 후 0으로 초기화된다", () => {
  const runScenario = (randomValue: number, maxTicks: number) =>
    simulateBattle(
      [
        player("p", "A", {
          hp: 200,
          maxHp: 200,
          stamina: 100,
          maxStamina: 100,
          staminaRegen: 20,
          weapons: [
            weapon({
              id: "main-gun",
              damage: 10,
              staminaCost: 0,
              cooldownTicks: 1,
              tags: ["RANGED", "FIREARM"],
            }),
            weapon({
              id: "haste-buffer-1",
              damage: 0,
              staminaCost: 0,
              cooldownTicks: 10,
              tags: ["RANGED", "FIREARM"],
              effect: {
                type: "SYNERGY",
                target: "ALL_RANGED",
                hasteTicks: 2,
              },
            }),
            weapon({
              id: "haste-buffer-2",
              damage: 0,
              staminaCost: 0,
              cooldownTicks: 10,
              tags: ["RANGED", "FIREARM"],
              effect: {
                type: "SYNERGY",
                target: "ALL_RANGED",
                hasteTicks: 2,
              },
            }),
            weapon({
              id: "haste-buffer-3",
              damage: 0,
              staminaCost: 0,
              cooldownTicks: 10,
              tags: ["RANGED", "FIREARM"],
              effect: {
                type: "SYNERGY",
                target: "ALL_RANGED",
                hasteTicks: 2,
              },
            }),
            null,
            null,
          ],
        }),
        player("dummy", "B", {
          hp: 500,
          maxHp: 500,
        }),
      ],
      { random: () => randomValue, maxTicks },
    );

  const extractDamageEvents = (log: ReturnType<typeof simulateBattle>) =>
    log.timeline
      .flatMap((entry) => entry.events)
      .filter(
        (ev): ev is Extract<BattleEvent, { type: "DAMAGE" }> =>
          ev.type === "DAMAGE" && ev.targetId === "dummy",
      );

  // Tick 1: main-gun fires (10). Ticks 2-4: 3 buffers apply 2 overflow ticks each (total 6 overflow ticks),
  // capped at +MAX_HASTE_OVERFLOW_DAMAGE_BONUS (+6) and +MAX_HASTE_OVERFLOW_CRIT_BONUS (+0.24).
  // Tick 5: main-gun fires with 10 + 6 = 16 damage and resets haste bonuses to 0.
  // Tick 6: main-gun fires again with base 10 damage (no leftover haste bonus).
  const nonCritHits = extractDamageEvents(runScenario(0.9, 6));
  assert.deepEqual(
    nonCritHits.map((ev) => ev.amount),
    [10, 10 + MAX_HASTE_OVERFLOW_DAMAGE_BONUS, 10],
  );

  // Base crit 0.1 + capped haste overflow crit 0.24 = 0.34.
  // Roll 0.33 crits only on the boosted 2nd hit, not on the 1st or post-reset 3rd hit.
  const justBelowCapCritHits = extractDamageEvents(runScenario(0.33, 6));
  assert.deepEqual(
    justBelowCapCritHits.map((ev) => Boolean(ev.isCritical)),
    [false, true, false],
  );

  // Roll 0.35 must NOT crit because cumulative haste overflow crit is capped at 0.24 (total 0.34).
  const justAboveCapCritHits = extractDamageEvents(runScenario(0.35, 5));
  assert.deepEqual(
    justAboveCapCritHits.map((ev) => Boolean(ev.isCritical)),
    [false, false],
  );
  assert.equal(MAX_HASTE_OVERFLOW_CRIT_BONUS, 0.24);
});

test("가속 초과 상한이 적용되어도 일반 SYNERGY 피해·치명타 보너스는 잘리지 않고 독립적으로 합산된다", () => {
  const runScenario = (randomValue: number) =>
    simulateBattle(
      [
        player("p", "A", {
          hp: 200,
          maxHp: 200,
          stamina: 100,
          maxStamina: 100,
          staminaRegen: 20,
          weapons: [
            weapon({
              id: "main-gun",
              damage: 10,
              staminaCost: 0,
              cooldownTicks: 1,
              tags: ["RANGED", "FIREARM"],
            }),
            weapon({
              id: "haste-buffer-1",
              damage: 0,
              staminaCost: 0,
              cooldownTicks: 10,
              tags: ["RANGED", "FIREARM"],
              effect: {
                type: "SYNERGY",
                target: "ALL_RANGED",
                hasteTicks: 2,
              },
            }),
            weapon({
              id: "haste-buffer-2",
              damage: 0,
              staminaCost: 0,
              cooldownTicks: 10,
              tags: ["RANGED", "FIREARM"],
              effect: {
                type: "SYNERGY",
                target: "ALL_RANGED",
                hasteTicks: 2,
              },
            }),
            weapon({
              id: "synergy-buffer",
              damage: 0,
              staminaCost: 0,
              cooldownTicks: 10,
              tags: ["RANGED", "FIREARM"],
              effect: {
                type: "SYNERGY",
                target: "ALL_RANGED",
                hasteTicks: 2,
                damageBonus: 5,
                critChanceBonus: 0.2,
              },
            }),
            null,
            null,
          ],
        }),
        player("dummy", "B", {
          hp: 500,
          maxHp: 500,
        }),
      ],
      { random: () => randomValue, maxTicks: 5 },
    );

  const extractDamageEvents = (log: ReturnType<typeof simulateBattle>) =>
    log.timeline
      .flatMap((entry) => entry.events)
      .filter(
        (ev): ev is Extract<BattleEvent, { type: "DAMAGE" }> =>
          ev.type === "DAMAGE" && ev.targetId === "dummy",
      );

  // Tick 5: base 10 + capped haste overflow 6 + SYNERGY damageBonus 5 = 21.
  const nonCritHits = extractDamageEvents(runScenario(0.9));
  assert.deepEqual(
    nonCritHits.map((ev) => ev.amount),
    [10, 10 + MAX_HASTE_OVERFLOW_DAMAGE_BONUS + 5],
  );

  // Total critChance = base 0.1 + capped haste overflow 0.24 + SYNERGY critChanceBonus 0.2 = 0.54.
  const belowCombinedCrit = extractDamageEvents(runScenario(0.53));
  assert.deepEqual(
    belowCombinedCrit.map((ev) => Boolean(ev.isCritical)),
    [false, true],
  );

  const aboveCombinedCrit = extractDamageEvents(runScenario(0.55));
  assert.deepEqual(
    aboveCombinedCrit.map((ev) => Boolean(ev.isCritical)),
    [false, false],
  );
});

test("대규모 소환수·반응형·상태이상 고정 시드 전투가 최적화 기준선 BattleLog 스냅샷과 완전히 일치한다", () => {
  const mulberry32 = (seed: number) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  const makeSummonReactor = (
    id: string,
    teamId: string,
    strategy: WeaponData["strategy"],
  ): BattleCombatant => ({
    id,
    teamId,
    hp: 650,
    maxHp: 650,
    stamina: 120,
    maxStamina: 120,
    staminaRegen: 18,
    weight: 10,
    maxWeight: 60,
    time: 0,
    currentWeaponIndex: 0,
    weapons: [
      {
        id: `${id}-summoner-a`,
        name: "드론 포드",
        damage: 0,
        staminaCost: 8,
        cooldownTicks: 2,
        castTicks: 0,
        weight: 2,
        value: 10,
        tags: ["TECH", "RANGED"],
        effect: {
          type: "SUMMON",
          summon: {
            id: `${id}-drone-a`,
            name: "공격 드론",
            hp: 90,
            damage: 6,
            cooldownTicks: 1,
            count: 2,
            maxActive: 6,
            strategy,
            tags: ["RANGED", "TECH"],
            shieldOnSummon: 12,
            healOnReactivate: 15,
            aggroWeight: 0.9,
          },
        },
      },
      {
        id: `${id}-summoner-b`,
        name: "바이오 둥지",
        damage: 0,
        staminaCost: 8,
        cooldownTicks: 3,
        castTicks: 0,
        weight: 2,
        value: 10,
        tags: ["BIO", "MELEE"],
        effect: {
          type: "SUMMON",
          summon: {
            id: `${id}-bio-b`,
            name: "생체 유충",
            hp: 80,
            damage: 5,
            cooldownTicks: 1,
            count: 2,
            maxActive: 4,
            strategy: "RANDOM",
            tags: ["MELEE", "BIO"],
            shieldOnSummon: 8,
            healOnReactivate: 10,
            aggroWeight: 1.1,
          },
        },
      },
      {
        id: `${id}-status-rifle`,
        name: "부식 소총",
        damage: 8,
        staminaCost: 6,
        cooldownTicks: 1,
        castTicks: 0,
        weight: 2,
        value: 10,
        strategy,
        tags: ["RANGED", "CHEM", "TECH"],
        effect: {
          applyStatus: { status: "CORROSION", stacks: 2 },
          perTag: { tag: "TECH", damageBonus: 1, shieldGain: 2 },
          critChanceBonus: 0.35,
        },
      },
      {
        id: `${id}-overheat-blade`,
        name: "과열 단검",
        damage: 7,
        staminaCost: 5,
        cooldownTicks: 1,
        castTicks: 0,
        weight: 2,
        value: 10,
        strategy: "WEAKEST",
        tags: ["MELEE", "BLADE", "CHEM"],
        effect: {
          applyStatus: { status: "OVERHEAT", stacks: 2 },
          perTag: { tag: "CHEM", damageBonus: 1, healAmount: 2 },
          critChanceBonus: 0.3,
        },
      },
      {
        id: `${id}-reactive-status`,
        name: "반응형 증폭기",
        damage: 0,
        staminaCost: 0,
        cooldownTicks: 99,
        castTicks: 0,
        weight: 1,
        value: 10,
        strategy: "STRONGEST",
        tags: ["TECH", "CHEM"],
        effect: {
          reactive: {
            on: "STATUS_APPLY",
            triggerTags: ["CHEM", "TECH"],
            damage: 3,
            shieldGain: 4,
            applyStatus: { status: "CORROSION", stacks: 1 },
          },
        },
      },
      {
        id: `${id}-reactive-use`,
        name: "연쇄 트리거",
        damage: 0,
        staminaCost: 0,
        cooldownTicks: 99,
        castTicks: 0,
        weight: 1,
        value: 10,
        strategy: "RANDOM",
        tags: ["TECH", "ARMOR"],
        effect: {
          reactive: {
            on: "EQUIPPED_USE",
            triggerTag: "TECH",
            damage: 2,
            hasteTarget: "ADJACENT",
            hasteTicks: 1,
            shieldGain: 3,
          },
        },
      },
    ],
  });

  const strategies: Array<WeaponData["strategy"]> = [
    undefined,
    "WEAKEST",
    "STRONGEST",
    "RANDOM",
  ];
  const roster: BattleCombatant[] = [];
  for (let i = 0; i < 4; i++) {
    roster.push(makeSummonReactor(`teamA-${i}`, "A", strategies[i]));
    roster.push(
      makeSummonReactor(
        `teamB-${i}`,
        "B",
        strategies[(i + 1) % strategies.length],
      ),
    );
  }

  const rosterBefore = JSON.stringify(roster);
  const log = simulateBattle(roster, {
    random: mulberry32(1337),
    maxTicks: 5000,
  });

  assert.equal(JSON.stringify(roster), rosterBefore);
  assert.equal(log.finalState.players.length, MAX_TOTAL_COMBATANTS);
  assert.equal(log.result.durationTicks, 50);
  assert.equal(log.result.winnerTeamId, "B");
  assert.equal(log.result.reason, "VICTORY");

  const sha256 = createHash("sha256").update(JSON.stringify(log)).digest("hex");
  assert.equal(
    sha256,
    "9d080798f7657f9a2be2cf1decbc9de9cc2f12f492026f186bf0a37fe312c382",
  );
});

test("DAMAGE·HEAL 이벤트에 actorId와 weaponIndex를 기록하고 DEATH에 무기·상태이상·과부하 치명타 원인을 포함한다", () => {
  // 1. 무기 피해, 회복, 무기 처치 DEATH 원인
  const weaponKillLog = simulateBattle(
    [
      player("p1", "A", {
        hp: 60,
        maxHp: 100,
        weapons: [
          weapon({
            id: "med-patch",
            name: "응급 패치",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 3,
            effect: { type: "HEAL", amount: 15 },
          }),
          weapon({
            id: "finish-blade",
            name: "전술 단검",
            damage: 80,
            staminaCost: 0,
            cooldownTicks: 3,
          }),
          null,
          null,
          null,
          null,
        ],
      }),
      player("e1", "B", { hp: 50, maxHp: 50 }),
    ],
    { random: () => 0.99, maxTicks: 10 },
  );

  const weaponEvents = weaponKillLog.timeline.flatMap((entry) => entry.events);
  const healEvent = weaponEvents.find((e) => e.type === "HEAL");
  assert.ok(healEvent && healEvent.type === "HEAL");
  assert.equal(healEvent.actorId, "p1");
  assert.equal(healEvent.weaponIndex, 0);

  const damageEvent = weaponEvents.find((e) => e.type === "DAMAGE");
  assert.ok(damageEvent && damageEvent.type === "DAMAGE");
  assert.equal(damageEvent.actorId, "p1");
  assert.equal(damageEvent.weaponIndex, 1);

  const weaponDeath = weaponEvents.find((e) => e.type === "DEATH");
  assert.ok(weaponDeath && weaponDeath.type === "DEATH");
  assert.equal(weaponDeath.playerId, "e1");
  assert.deepEqual(weaponDeath.cause, {
    kind: "WEAPON",
    actorId: "p1",
    weaponIndex: 1,
    amount: 80,
  });

  // 2. OVERHEAT 상태이상 처치 DEATH 원인
  const burnKillLog = simulateBattle(
    [
      player("p1", "A", {
        weapons: [
          weapon({
            id: "burn-emitter",
            name: "열선 방사기",
            damage: 1,
            staminaCost: 0,
            cooldownTicks: 20,
            effect: { applyStatus: { status: "OVERHEAT", stacks: 5 } },
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e1", "B", { hp: 10, maxHp: 50 }),
    ],
    { random: () => 0.99, maxTicks: 10 },
  );

  const burnDeath = burnKillLog.timeline
    .flatMap((entry) => entry.events)
    .find((e) => e.type === "DEATH");
  assert.ok(burnDeath && burnDeath.type === "DEATH");
  assert.equal(burnDeath.playerId, "e1");
  assert.deepEqual(burnDeath.cause, {
    kind: "STATUS",
    actorId: "p1",
    weaponIndex: 0,
    status: "OVERHEAT",
    amount: 10,
  });

  // 3. 과부하 처치 DEATH 원인
  const overloadKillLog = simulateBattle(
    [
      player("p1", "A", {
        hp: 100,
        maxHp: 100,
        weapons: [
          weapon({
            id: "shield-only",
            name: "방벽",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 50,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("e1", "B", {
        hp: 10,
        maxHp: 100,
        weapons: [
          weapon({
            id: "enemy-shield-only",
            name: "적 방벽",
            damage: 0,
            staminaCost: 0,
            cooldownTicks: 50,
          }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    { random: () => 0.99, maxTicks: 50 },
  );

  const overloadDeath = overloadKillLog.timeline
    .flatMap((entry) => entry.events)
    .find((e) => e.type === "DEATH" && e.playerId === "e1");
  assert.ok(overloadDeath && overloadDeath.type === "DEATH");
  assert.deepEqual(overloadDeath.cause, {
    kind: "OVERLOAD",
    amount: 12,
  });
});

test("getWeaponTags는 새 배열 복사 없이 기존 읽기 전용 태그 참조를 반환하고 findTarget 동점 시 선행 적을 유지한다", () => {
  const sampleItem = ALL_CATALOG_ITEMS.find((item) => item.tags.length > 0);
  assert.ok(sampleItem);
  assert.equal(getWeaponTags(sampleItem), sampleItem.tags);
  assert.equal(getWeaponTags(null), getWeaponTags(undefined));

  const log = simulateBattle(
    [
      player("attacker", "A", {
        weapons: [
          weapon({ damage: 10, staminaCost: 0, cooldownTicks: 5 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
      player("enemy-first", "B", { hp: 100, maxHp: 100 }),
      player("enemy-second", "B", { hp: 100, maxHp: 100 }),
    ],
    { random: () => 0.5, maxTicks: 1 },
  );

  const firstAttack = log.timeline
    .flatMap((entry) => entry.events)
    .find((ev) => ev.type === "ATTACK");
  assert.equal(firstAttack?.type, "ATTACK");
  if (firstAttack?.type === "ATTACK") {
    assert.equal(firstAttack.targetId, "enemy-first");
  }
});

test("COM·CUL·INF 2차 분기는 다중 슬롯 교대 시드 H2H에서 일방 독점 없이 전용 시너지 조합에서 각 하위 분기가 경쟁력을 확보한다", () => {
  const createSeededRng = (seed: number): (() => number) => {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
  };

  const buildBranchCombatant = (
    id: string,
    teamId: string,
    weaponIds: readonly string[],
  ): BattleCombatant => {
    const weapons: BattleCombatant["weapons"] = [
      null,
      null,
      null,
      null,
      null,
      null,
    ];
    weaponIds.forEach((weaponId, index) => {
      const item = getCatalogItemById(weaponId);
      assert.ok(item, `Unknown catalog item: ${weaponId}`);
      weapons[index] = {
        ...item,
        tags: [...item.tags],
        effect: { ...item.effect },
      };
    });

    return player(id, teamId, {
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      staminaRegen: 10,
      weapons,
    });
  };

  const runAlternatingH2H = (
    aIds: readonly string[],
    bIds: readonly string[],
    runs = 20,
  ) => {
    let aWins = 0;
    let bWins = 0;
    for (let i = 0; i < runs; i++) {
      const swap = i % 2 === 1;
      const combatantA = buildBranchCombatant("branchA", "A", aIds);
      const combatantB = buildBranchCombatant("branchB", "B", bIds);
      const log = simulateBattle(
        swap ? [combatantB, combatantA] : [combatantA, combatantB],
        { random: createSeededRng(202610 + i) },
      );
      if (log.result.winnerTeamId === "A") aWins++;
      else if (log.result.winnerTeamId === "B") bWins++;
    }
    return { aWinRate: aWins / runs, bWinRate: bWins / runs };
  };

  // 1. COMMERCIAL: eq-com-t2a (FIREARM 특화) vs eq-com-t2b (혼합 원거리 치명타)
  const com3Slot = runAlternatingH2H(
    ["eq-com-t2a", "wpn_primary", "mat-tape"],
    ["eq-com-t2b", "wpn_primary", "mat-tape"],
  );
  const com4Melee = runAlternatingH2H(
    ["eq-com-t2a", "eq-cul-t1", "wpn_primary", "wpn_dagger"],
    ["eq-com-t2b", "eq-cul-t1", "wpn_primary", "wpn_dagger"],
  );
  const com4Ranged = runAlternatingH2H(
    ["eq-com-t2a", "eq-com-t1", "hanlim-relief-carbine", "mat-lens"],
    ["eq-com-t2b", "eq-com-t1", "hanlim-relief-carbine", "mat-lens"],
  );
  const comPureFirearm = runAlternatingH2H(
    ["eq-com-t2a", "eq-com-t1", "hanlim-relief-carbine", "wpn_sniper"],
    ["eq-com-t2b", "eq-com-t1", "hanlim-relief-carbine", "wpn_sniper"],
  );
  const comMixedRanged = runAlternatingH2H(
    ["eq-com-t2a", "eq-inf-t1", "eq-arc-emitter", "mat-lens"],
    ["eq-com-t2b", "eq-inf-t1", "eq-arc-emitter", "mat-lens"],
  );
  const comAll = [
    com3Slot,
    com4Melee,
    com4Ranged,
    comPureFirearm,
    comMixedRanged,
  ];
  assert.ok(
    !comAll.every((r) => r.aWinRate >= 0.7),
    "eq-com-t2a가 모든 다중 슬롯 맥락을 70% 이상으로 독점해서는 안 됩니다.",
  );
  assert.ok(
    !comAll.every((r) => r.bWinRate >= 0.7),
    "eq-com-t2b가 모든 다중 슬롯 맥락을 70% 이상으로 독점해서는 안 됩니다.",
  );
  assert.ok(
    comPureFirearm.aWinRate >= 0.5 &&
      comPureFirearm.aWinRate >= comPureFirearm.bWinRate,
    `순수 FIREARM 조합에서 eq-com-t2a가 우세해야 합니다 (t2a=${(comPureFirearm.aWinRate * 100).toFixed(1)}%, t2b=${(comPureFirearm.bWinRate * 100).toFixed(1)}%)`,
  );
  assert.ok(
    comMixedRanged.bWinRate >= 0.5 &&
      comMixedRanged.bWinRate >= comMixedRanged.aWinRate,
    `혼합 원거리 치명타 조합에서 eq-com-t2b가 우세해야 합니다 (t2a=${(comMixedRanged.aWinRate * 100).toFixed(1)}%, t2b=${(comMixedRanged.bWinRate * 100).toFixed(1)}%)`,
  );

  // 2. CULTURAL: eq-cul-t2a (인접 상태이상 기폭) vs eq-cul-t2b (ALL_MELEE 근접 조합)
  const cul3Slot = runAlternatingH2H(
    ["eq-cul-t2a", "wpn_primary", "mat-tape"],
    ["eq-cul-t2b", "wpn_primary", "mat-tape"],
  );
  const cul4Melee = runAlternatingH2H(
    ["eq-cul-t2a", "eq-cul-t1", "wpn_primary", "wpn_dagger"],
    ["eq-cul-t2b", "eq-cul-t1", "wpn_primary", "wpn_dagger"],
  );
  const cul4Ranged = runAlternatingH2H(
    ["eq-cul-t2a", "eq-com-t1", "hanlim-relief-carbine", "mat-lens"],
    ["eq-cul-t2b", "eq-com-t1", "hanlim-relief-carbine", "mat-lens"],
  );
  const culDedicatedMelee = runAlternatingH2H(
    ["eq-cul-t2a", "eq-log-t1", "eq-pub-t1", "wpn_dagger"],
    ["eq-cul-t2b", "eq-log-t1", "eq-pub-t1", "wpn_dagger"],
  );
  const culAdjDetonate = runAlternatingH2H(
    ["eq-pub-t1", "eq-cul-t2a", "eq-chem-canister", "mat-lighter"],
    ["eq-pub-t1", "eq-cul-t2b", "eq-chem-canister", "mat-lighter"],
  );
  const culAll = [
    cul3Slot,
    cul4Melee,
    cul4Ranged,
    culDedicatedMelee,
    culAdjDetonate,
  ];
  assert.ok(
    !culAll.every((r) => r.aWinRate >= 0.7),
    "eq-cul-t2a가 모든 다중 슬롯 맥락을 70% 이상으로 독점해서는 안 됩니다.",
  );
  assert.ok(
    !culAll.every((r) => r.bWinRate >= 0.7),
    "eq-cul-t2b가 모든 다중 슬롯 맥락을 70% 이상으로 독점해서는 안 됩니다.",
  );
  assert.ok(
    cul4Melee.bWinRate >= 0.5 && cul4Melee.bWinRate >= cul4Melee.aWinRate,
    `4근접 ALL_MELEE 조합에서 eq-cul-t2b가 우세해야 합니다 (t2a=${(cul4Melee.aWinRate * 100).toFixed(1)}%, t2b=${(cul4Melee.bWinRate * 100).toFixed(1)}%)`,
  );
  assert.ok(
    culDedicatedMelee.bWinRate >= 0.5 &&
      culDedicatedMelee.bWinRate >= culDedicatedMelee.aWinRate,
    `전용 4근접 조합에서 eq-cul-t2b가 우세해야 합니다 (t2a=${(culDedicatedMelee.aWinRate * 100).toFixed(1)}%, t2b=${(culDedicatedMelee.bWinRate * 100).toFixed(1)}%)`,
  );
  assert.ok(
    culAdjDetonate.aWinRate >= 0.5 &&
      culAdjDetonate.aWinRate >= culAdjDetonate.bWinRate,
    `인접 상태이상 기폭 조합에서 eq-cul-t2a가 우세해야 합니다 (t2a=${(culAdjDetonate.aWinRate * 100).toFixed(1)}%, t2b=${(culAdjDetonate.bWinRate * 100).toFixed(1)}%)`,
  );

  // 3. INFRA: eq-inf-t2a (인접 발동 연쇄) vs eq-inf-t2b (드론 소환 중심)
  const inf3Slot = runAlternatingH2H(
    ["wpn_primary", "eq-inf-t2a", "mat-tape"],
    ["wpn_primary", "eq-inf-t2b", "mat-tape"],
  );
  const inf4Melee = runAlternatingH2H(
    ["eq-cul-t1", "eq-inf-t2a", "wpn_primary", "wpn_dagger"],
    ["eq-cul-t1", "eq-inf-t2b", "wpn_primary", "wpn_dagger"],
  );
  const inf4Ranged = runAlternatingH2H(
    ["eq-com-t1", "eq-inf-t2a", "hanlim-relief-carbine", "mat-lens"],
    ["eq-com-t1", "eq-inf-t2b", "hanlim-relief-carbine", "mat-lens"],
  );
  const infSummonFocused = runAlternatingH2H(
    ["eq-summon-turret", "eq-inf-t2a", "eq-summon-drone", "mat-battery"],
    ["eq-summon-turret", "eq-inf-t2b", "eq-summon-drone", "mat-battery"],
  );
  const infAdjChain = runAlternatingH2H(
    ["wpn_dagger", "eq-inf-t2a", "eq-log-t1", "mat-relay"],
    ["wpn_dagger", "eq-inf-t2b", "eq-log-t1", "mat-relay"],
  );
  const infAll = [
    inf3Slot,
    inf4Melee,
    inf4Ranged,
    infSummonFocused,
    infAdjChain,
  ];
  assert.ok(
    !infAll.every((r) => r.aWinRate >= 0.7),
    "eq-inf-t2a가 모든 다중 슬롯 맥락을 70% 이상으로 독점해서는 안 됩니다.",
  );
  assert.ok(
    !infAll.every((r) => r.bWinRate >= 0.7),
    "eq-inf-t2b가 모든 다중 슬롯 맥락을 70% 이상으로 독점해서는 안 됩니다.",
  );
  assert.ok(
    infSummonFocused.bWinRate >= 0.5 &&
      infSummonFocused.bWinRate >= infSummonFocused.aWinRate,
    `드론 소환 중심 조합에서 eq-inf-t2b가 우세해야 합니다 (t2a=${(infSummonFocused.aWinRate * 100).toFixed(1)}%, t2b=${(infSummonFocused.bWinRate * 100).toFixed(1)}%)`,
  );
  assert.ok(
    infAdjChain.aWinRate >= infAdjChain.bWinRate,
    `인접 발동 연쇄 조합에서 eq-inf-t2a가 대등 이상이어야 합니다 (t2a=${(infAdjChain.aWinRate * 100).toFixed(1)}%, t2b=${(infAdjChain.bWinRate * 100).toFixed(1)}%)`,
  );
});

test("부상 상태(시작 HP 30, 35, 40)로 교전하면 사망 전 retreat.onReady 체크포인트가 발동한다", () => {
  for (const startingHp of [30, 35, 40]) {
    let checkpointHp: number | null = null;
    const log = simulateBattle(
      [
        player("p", "A", { hp: startingHp, maxHp: 100 }),
        player("e", "B", {
          weapons: [
            weapon({ damage: 12, staminaCost: 0, cooldownTicks: 2 }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      {
        random: () => 0.99,
        maxTicks: 20,
        retreat: {
          playerId: "p",
          multiplier: 1,
          onReady: (_eventId, state) => {
            checkpointHp = state.find((u) => u.id === "p")?.hp ?? null;
          },
        },
      },
    );

    assert.equal(log.finalState.players[0]?.hp, 0);
    assert.ok(
      checkpointHp !== null && checkpointHp > 0,
      `시작 HP ${startingHp}에서 사망 전 생존 체크포인트가 발동해야 합니다 (checkpointHp=${checkpointHp})`,
    );
  }
});

test("단일 치명타로 즉시 HP가 0이 되면 retreat.onReady를 호출하지 않는다", () => {
  let called = false;
  const log = simulateBattle(
    [
      player("p", "A", { hp: 30, maxHp: 100 }),
      player("e", "B", {
        weapons: [
          weapon({ damage: 40, staminaCost: 0, cooldownTicks: 5 }),
          null,
          null,
          null,
          null,
          null,
        ],
      }),
    ],
    {
      random: () => 0.99,
      maxTicks: 5,
      retreat: {
        playerId: "p",
        multiplier: 1,
        onReady: () => {
          called = true;
        },
      },
    },
  );

  assert.equal(log.finalState.players[0]?.hp, 0);
  assert.equal(called, false);
});
