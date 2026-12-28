import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  aggregateGenePassives,
  BASE_CHARACTER_STATS,
  type BattleCombatant,
  type BattleEvent,
  computeCharacterStatsFromGenes,
  countGeneGrades,
  GENE_CATALOG,
  GENE_GRADE_CAPS,
  GENE_REROLL_CHOICE_COUNT,
  GENE_SLOT_COUNT,
  getCatalogItemById,
  getGeneById,
  rollGeneRerollCandidates,
  rollInitialCharacterGenes,
  validateGeneGradeCaps,
  type WeaponData,
} from "@webgame/types";

import {
  MAX_GENE_ACTIVE_USES_PER_TICK,
  simulateBattle,
} from "./simulateBattle";

function makeWeapon(
  overrides: Partial<WeaponData> & Pick<WeaponData, "id">,
): WeaponData {
  return {
    name: overrides.id,
    damage: 10,
    staminaCost: 0,
    cooldownTicks: 6,
    castTicks: 0,
    weight: 5,
    value: 100,
    ...overrides,
  };
}

function collectEvents(
  timeline: Array<{ timestamp: number; events: BattleEvent[] }>,
): BattleEvent[] {
  return timeline.flatMap((entry) => entry.events);
}

function makeCombatant(
  overrides: Partial<BattleCombatant> & Pick<BattleCombatant, "id" | "teamId">,
): BattleCombatant {
  return {
    displayName: overrides.id,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    weight: 0,
    maxWeight: 50,
    time: 0,
    currentWeaponIndex: 0,
    weapons: [null, null, null, null, null, null],
    ...overrides,
  };
}

describe("캐릭터 유전자 풀 조합 및 등급 제한 규칙", () => {
  it("초기 유전자 생성 시 10개 슬롯·중복 없음·고유 유전자 포함·등급 제한을 준수한다", () => {
    for (const defId of [
      "legacy-survivor",
      "survivor-haerin",
      "survivor-jiwon",
    ]) {
      for (let i = 0; i < 20; i++) {
        const profile = rollInitialCharacterGenes(defId);
        assert.equal(profile.slots.length, GENE_SLOT_COUNT);
        assert.equal(new Set(profile.slots).size, GENE_SLOT_COUNT);
        assert.equal(validateGeneGradeCaps(profile.slots), true);

        const genes = profile.slots.map((id) => getGeneById(id)!);
        assert.ok(genes.every(Boolean));
        assert.ok(
          genes.some(
            (g) => g.pool === "UNIQUE" && g.ownerDefinitionId === defId,
          ),
          `${defId}는 본인 고유 유전자를 최소 1개 포함해야 함`,
        );
        assert.ok(
          genes.every(
            (g) => g.pool === "COMMON" || g.ownerDefinitionId === defId,
          ),
          "초기 생성에서는 타 캐릭터 고유 유전자가 섞이면 안 됨",
        );

        const counts = countGeneGrades(profile.slots);
        assert.ok(counts.RARE <= GENE_GRADE_CAPS.RARE);
        assert.ok(counts.EPIC <= GENE_GRADE_CAPS.EPIC);
      }
    }
  });

  it("유전자 앰플 사용 시 타 캐릭터의 고유 유전자가 후보 3종에 포함된다", () => {
    const baseSlots = [
      "gene-c-hp",
      "gene-c-stamina",
      "gene-c-regen",
      "gene-c-fatigue",
      "gene-c-weight",
      "gene-c-melee",
      "gene-c-ranged",
      "gene-c-crit",
      "gene-c-shield",
      "gene-u-doyun-c",
    ];
    const candidates = rollGeneRerollCandidates(
      baseSlots,
      0,
      "legacy-survivor",
      "survivor-haerin",
    );
    assert.equal(candidates.length, GENE_REROLL_CHOICE_COUNT);
    assert.equal(new Set(candidates).size, GENE_REROLL_CHOICE_COUNT);
    assert.ok(
      candidates.some(
        (id) => getGeneById(id)?.ownerDefinitionId === "survivor-haerin",
      ),
      "서해린 앰플 사용 시 서해린 고유 유전자가 후보에 포함되어야 함",
    );
  });

  it("유전자 스탯 합산이 기본 능력치에 정확히 반영된다", () => {
    const stats = computeCharacterStatsFromGenes(BASE_CHARACTER_STATS, [
      "gene-c-hp",
      "gene-c-weight",
      "gene-r-vital",
      "gene-e-overclock",
    ]);
    assert.equal(stats.maxHp, BASE_CHARACTER_STATS.maxHp + 8 + 14);
    assert.equal(stats.maxWeight, BASE_CHARACTER_STATS.maxWeight + 5);
    assert.equal(stats.maxFatigue, BASE_CHARACTER_STATS.maxFatigue + 10);
    assert.equal(stats.maxStamina, BASE_CHARACTER_STATS.maxStamina + 20);
    assert.equal(stats.staminaRegen, BASE_CHARACTER_STATS.staminaRegen + 3);
  });

  it("전투 시뮬레이션에서 유전자 패시브(보호막)와 액티브(자동 발동)가 실제로 동작한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          geneIds: ["gene-c-shield", "gene-u-doyun-r"],
          weapons: [null, null, null, null, null, null],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 100,
          maxHp: 100,
          weapons: [null, null, null, null, null, null],
        }),
      ],
      { random: () => 0.99, maxTicks: 60 },
    );

    const initialP1 = result.initialState.players.find((p) => p.id === "p1");
    assert.equal(
      initialP1?.shield,
      6,
      "피하 완충 유전자로 시작 보호막 +6 부여",
    );

    const finalDummy = result.finalState.players.find((p) => p.id === "dummy");
    assert.ok(
      (finalDummy?.hp ?? 100) < 100,
      "비무장 상태에서도 액티브 유전자(반사 사격 신경)가 자동 발동해 피해를 입혀야 함",
    );
  });
});

describe("액티브 유전자 키스톤 리워크 및 조건부 패시브 규칙", () => {
  it("29종 유전자 ID가 보존되며 액티브 10종 모두 특수 메커니즘과 단축 쿨다운을 갖는다", () => {
    const expectedIds = [
      "gene-c-hp",
      "gene-c-stamina",
      "gene-c-regen",
      "gene-c-fatigue",
      "gene-c-weight",
      "gene-c-melee",
      "gene-c-ranged",
      "gene-c-crit",
      "gene-c-shield",
      "gene-c-blade",
      "gene-c-firearm",
      "gene-c-tech",
      "gene-r-vital",
      "gene-r-pack",
      "gene-r-barrier",
      "gene-r-adrenaline",
      "gene-r-static",
      "gene-r-clot",
      "gene-e-overclock",
      "gene-e-aegis",
      "gene-u-doyun-c",
      "gene-u-doyun-r",
      "gene-u-doyun-e",
      "gene-u-haerin-c",
      "gene-u-haerin-r",
      "gene-u-haerin-e",
      "gene-u-jiwon-c",
      "gene-u-jiwon-r",
      "gene-u-jiwon-e",
    ];
    assert.deepEqual(
      GENE_CATALOG.map((g) => g.id),
      expectedIds,
    );

    const actives = GENE_CATALOG.filter((g) => Boolean(g.active));
    assert.equal(actives.length, 10);
    for (const gene of actives) {
      const eff = gene.active!.effect;
      const hasSpecialMechanic = Boolean(
        eff?.applyStatus ||
        eff?.grantModifier ||
        eff?.hasteTicks ||
        eff?.perTag ||
        eff?.summon ||
        eff?.reactive,
      );
      assert.ok(
        hasSpecialMechanic,
        `${gene.id}는 상태이상·변조·가속·perTag·소환·반응 중 하나 이상을 가져야 함`,
      );
      if (!eff?.oncePerBattle) {
        assert.ok(
          gene.active!.cooldownTicks >= 10 && gene.active!.cooldownTicks <= 14,
          `${gene.id} 주기형 쿨다운은 10~14틱 범위여야 함 (현재: ${gene.active!.cooldownTicks})`,
        );
      }
    }

    for (const passiveId of [
      "gene-e-overclock",
      "gene-u-doyun-c",
      "gene-u-haerin-c",
      "gene-u-jiwon-c",
    ]) {
      const p = getGeneById(passiveId)?.passive;
      assert.ok(
        p?.reactive ||
          p?.perEquippedTag ||
          p?.weightRatioBonus ||
          p?.summonAliveMeleeBonus,
        `${passiveId}는 조건부 전투 규칙을 가져야 함`,
      );
    }
  });

  it("22~25틱 T2 전투 시뮬레이션에서 주기형 액티브 유전자가 분산 발동하며 전투당 최소 2회 발동한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 200,
          maxHp: 250,
          geneIds: ["gene-r-static", "gene-u-doyun-r", "gene-e-aegis"],
          weapons: [
            makeWeapon({
              id: "rifle",
              damage: 10,
              cooldownTicks: 8,
              tags: ["RANGED", "FIREARM"],
            }),
            makeWeapon({
              id: "tech-gun",
              damage: 8,
              cooldownTicks: 9,
              tags: ["RANGED", "TECH"],
            }),
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "enemy",
          teamId: "TeamB",
          hp: 600,
          maxHp: 600,
          weapons: [
            makeWeapon({
              id: "enemy-gun",
              damage: 6,
              cooldownTicks: 7,
              tags: ["RANGED"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: () => 0.99, maxTicks: 24 },
    );

    // capturePlayers 계약: 장착 슬롯 6개만 노출되어야 함
    const initialP1 = result.initialState.players.find((p) => p.id === "p1");
    assert.equal(initialP1?.weapons.length, 6);

    const events = collectEvents(result.timeline);
    const geneCooldownTicks = (slotIdx: number) =>
      events
        .filter(
          (e) =>
            e.type === "COOLDOWN" &&
            e.actorId === "p1" &&
            e.weaponIndex === slotIdx,
        )
        .map((e) => e.timestamp);

    const staticTicks = geneCooldownTicks(6);
    const doyunTicks = geneCooldownTicks(7);
    const aegisTicks = geneCooldownTicks(8);

    assert.ok(
      staticTicks.length >= 2,
      `gene-r-static은 24틱 내 최소 2회 발동해야 함 (실제: ${staticTicks.join(",")})`,
    );
    assert.ok(
      doyunTicks.length >= 2,
      `gene-u-doyun-r은 24틱 내 최소 2회 발동해야 함 (실제: ${doyunTicks.join(",")})`,
    );
    assert.ok(
      aegisTicks.length >= 2,
      `gene-e-aegis는 24틱 내 최소 2회 발동해야 함 (실제: ${aegisTicks.join(",")})`,
    );

    // 시작 쿨다운 분산 검증: 첫 발동 틱이 모두 동일하지 않아야 함
    const firstTicks = new Set([staticTicks[0], doyunTicks[0], aegisTicks[0]]);
    assert.ok(
      firstTicks.size >= 2,
      `초기 쿨다운 분산으로 첫 발동 틱이 분산되어야 함 (${[...firstTicks].join(",")})`,
    );
  });

  it("gene-r-static은 JAM 부여와 TECH 슬롯 가속을 수행한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          geneIds: ["gene-r-static"],
          weapons: [
            makeWeapon({
              id: "tech-wpn",
              damage: 5,
              cooldownTicks: 10,
              tags: ["TECH", "RANGED"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "enemy",
          teamId: "TeamB",
          hp: 200,
          maxHp: 200,
        }),
      ],
      { random: () => 0.99, maxTicks: 10 },
    );

    const events = collectEvents(result.timeline);
    assert.ok(
      events.some(
        (e) =>
          e.type === "STATUS_APPLY" &&
          e.targetId === "enemy" &&
          e.status === "JAM",
      ),
    );
    assert.ok(
      events.some(
        (e) =>
          e.type === "SYNERGY" &&
          e.sourceSlotIndex === 6 &&
          e.targetSlotIndices.includes(0) &&
          e.hasteTicks === 2,
      ),
    );
  });

  it("gene-r-clot과 gene-u-jiwon-r은 BIO 태그 스케일링 회복·가속·INSTANT_CAST를 수행한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 60,
          maxHp: 120,
          stamina: 50,
          maxStamina: 100,
          geneIds: ["gene-r-clot", "gene-u-jiwon-r"],
          weapons: [
            makeWeapon({
              id: "bio-caster",
              damage: 10,
              cooldownTicks: 8,
              castTicks: 3,
              tags: ["BIO", "RANGED"],
            }),
            makeWeapon({
              id: "bio-sub",
              damage: 6,
              cooldownTicks: 10,
              tags: ["BIO", "MELEE"],
            }),
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "enemy",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
          weapons: [
            makeWeapon({ id: "poke", damage: 5, cooldownTicks: 5 }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: () => 0.99, maxTicks: 22 },
    );

    const events = collectEvents(result.timeline);
    const heals = events.filter(
      (e) => e.type === "HEAL" && e.targetId === "p1",
    );
    assert.ok(heals.length >= 2, "주기형 회복 유전자들이 회복을 수행해야 함");
    assert.ok(
      events.some(
        (e) =>
          e.type === "SYNERGY" &&
          e.actorId === "p1" &&
          e.modifier?.kind === "INSTANT_CAST" &&
          e.targetSlotIndices.includes(0),
      ),
      "gene-u-jiwon-r이 BIO 장비에 INSTANT_CAST를 부여해야 함",
    );
  });

  it("gene-r-adrenaline과 gene-u-doyun-e는 HP 임계치 이하에서만 1회 발동해 ALL_OTHER 가속과 FREE_STAMINA를 부여한다", () => {
    const fullHpResult = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 100,
          maxHp: 100,
          geneIds: ["gene-r-adrenaline", "gene-u-doyun-e"],
          weapons: [
            makeWeapon({
              id: "heavy",
              damage: 10,
              staminaCost: 20,
              cooldownTicks: 8,
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({ id: "enemy", teamId: "TeamB", hp: 300, maxHp: 300 }),
      ],
      { random: () => 0.99, maxTicks: 10 },
    );
    const fullHpEvents = collectEvents(fullHpResult.timeline);
    assert.ok(
      !fullHpEvents.some(
        (e) =>
          e.type === "COOLDOWN" &&
          e.actorId === "p1" &&
          (e.weaponIndex === 6 || e.weaponIndex === 7),
      ),
      "HP가 임계치 초과이면 위기 유전자는 발동하지 않아야 함",
    );

    const lowHpResult = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 35,
          maxHp: 100,
          stamina: 50,
          maxStamina: 100,
          staminaRegen: 0,
          geneIds: ["gene-r-adrenaline", "gene-u-doyun-e"],
          weapons: [
            makeWeapon({
              id: "heavy",
              damage: 10,
              staminaCost: 50,
              cooldownTicks: 12,
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({ id: "enemy", teamId: "TeamB", hp: 300, maxHp: 300 }),
      ],
      { random: () => 0.99, maxTicks: 12 },
    );
    const lowHpEvents = collectEvents(lowHpResult.timeline);
    const crisisSynergies = lowHpEvents.filter(
      (e) =>
        e.type === "SYNERGY" &&
        e.actorId === "p1" &&
        e.modifier?.kind === "FREE_STAMINA",
    );
    assert.equal(crisisSynergies.length, 2);
    const heavyAttacks = lowHpEvents.filter(
      (e) => e.type === "ATTACK" && e.actorId === "p1" && e.weaponIndex === 0,
    );
    assert.ok(
      heavyAttacks.length >= 2,
      "ALL_OTHER 가속과 FREE_STAMINA 변조 덕분에 스태미나 부족 상태에서도 2회차 중장비 공격이 발동해야 함",
    );
  });

  it("gene-e-aegis는 보호막 파괴 시 SHIELD_BREAK 반응형 반격·보호막 재전개·JAM을 발동한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 200,
          maxHp: 200,
          geneIds: ["gene-c-shield", "gene-e-aegis"],
          weapons: [null, null, null, null, null, null],
        }),
        makeCombatant({
          id: "enemy",
          teamId: "TeamB",
          hp: 200,
          maxHp: 200,
          weapons: [
            makeWeapon({ id: "breaker", damage: 15, cooldownTicks: 5 }),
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

    const events = collectEvents(result.timeline);
    assert.ok(
      events.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "p1" &&
          e.trigger === "SHIELD_BREAK",
      ),
    );
    assert.ok(
      events.some(
        (e) =>
          e.type === "STATUS_APPLY" &&
          e.targetId === "enemy" &&
          e.status === "JAM",
      ),
    );
  });

  it("강도윤 빌드(gene-e-overclock + gene-u-doyun-c + gene-u-doyun-r)는 ALLY_CRIT 및 EQUIPPED_USE 반응과 관통/가속을 수행한다", () => {
    const passiveAgg = aggregateGenePassives(["gene-u-doyun-c"], {
      equippedWeapons: [
        makeWeapon({ id: "f1", tags: ["RANGED", "FIREARM"] }),
        makeWeapon({ id: "f2", tags: ["RANGED", "FIREARM"] }),
      ],
    });
    assert.ok(
      Math.abs(passiveAgg.critChanceBonus - 0.08) < 1e-9,
      "화기 2개 장착 시 치명타 +8%가 반영되어야 함",
    );

    const result = simulateBattle(
      [
        makeCombatant({
          id: "doyun",
          teamId: "TeamA",
          hp: 200,
          maxHp: 200,
          stamina: 60,
          maxStamina: 120,
          geneIds: ["gene-e-overclock", "gene-u-doyun-c", "gene-u-doyun-r"],
          weapons: [
            makeWeapon({
              id: "rifle",
              damage: 10,
              staminaCost: 10,
              cooldownTicks: 6,
              tags: ["RANGED", "FIREARM"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "enemy",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
          geneIds: ["gene-r-barrier"],
        }),
      ],
      { random: () => 0.0, maxTicks: 18 },
    );

    const events = collectEvents(result.timeline);
    assert.ok(
      events.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "doyun" &&
          e.trigger === "ALLY_CRIT",
      ),
      "치명타 시 ALLY_CRIT 반응이 기록되어야 함",
    );
    assert.ok(
      events.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "doyun" &&
          e.trigger === "EQUIPPED_USE",
      ),
      "화기 2회 사용 시 gene-u-doyun-c EQUIPPED_USE 반응이 기록되어야 함",
    );
    assert.ok(
      events.some(
        (e) =>
          e.type === "SYNERGY" &&
          e.actorId === "doyun" &&
          e.modifier?.kind === "SHIELD_PIERCE",
      ),
      "화기 슬롯에 SHIELD_PIERCE 변조가 부여되어야 함",
    );
  });

  it("서해린 빌드(gene-u-haerin-c + gene-u-haerin-r + gene-u-haerin-e)는 중량·소환수 보너스, ECHO/OVERHEAT 및 SUMMON_DEATH 반응을 수행한다", () => {
    const lightAgg = aggregateGenePassives(["gene-u-haerin-c"], {
      weight: 10,
      maxWeight: 50,
    });
    assert.equal(lightAgg.startingShield, 0);
    assert.equal(lightAgg.meleeDamageBonus, 0);

    const heavyAgg = aggregateGenePassives(["gene-u-haerin-c"], {
      weight: 30,
      maxWeight: 50,
    });
    assert.equal(heavyAgg.startingShield, 12);
    assert.equal(heavyAgg.meleeDamageBonus, 4);
    assert.equal(heavyAgg.summonAliveMeleeBonus, 4);

    const result = simulateBattle(
      [
        makeCombatant({
          id: "haerin",
          teamId: "TeamA",
          hp: 250,
          maxHp: 250,
          weight: 30,
          maxWeight: 50,
          stamina: 50,
          maxStamina: 100,
          geneIds: ["gene-u-haerin-c", "gene-u-haerin-r", "gene-u-haerin-e"],
          weapons: [
            makeWeapon({
              id: "hammer",
              damage: 10,
              cooldownTicks: 6,
              tags: ["MELEE", "BLUNT"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "enemy",
          teamId: "TeamB",
          hp: 400,
          maxHp: 400,
          weapons: [
            makeWeapon({
              id: "drone-killer",
              damage: 40,
              cooldownTicks: 3,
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
      { random: () => 0.99, maxTicks: 24 },
    );

    const initialHaerin = result.initialState.players.find(
      (p) => p.id === "haerin",
    );
    assert.equal(initialHaerin?.shield, 12);

    const events = collectEvents(result.timeline);
    assert.ok(
      events.some(
        (e) =>
          e.type === "STATUS_APPLY" &&
          e.targetId === "enemy" &&
          e.status === "OVERHEAT",
      ),
      "gene-u-haerin-r이 OVERHEAT을 부여해야 함",
    );
    assert.ok(
      events.some(
        (e) =>
          e.type === "ATTACK" && e.actorId === "haerin" && e.isEcho === true,
      ),
      "gene-u-haerin-r의 ECHO 변조로 근접 2연타가 발생해야 함",
    );
    assert.ok(
      events.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "haerin" &&
          e.trigger === "SUMMON_DEATH",
      ),
      "회수 드론 파괴 시 SUMMON_DEATH 반응이 기록되어야 함",
    );
  });

  it("한지원 빌드(gene-u-jiwon-c + gene-u-jiwon-e)는 CORROSION 누적, CHEM 스케일링, STATUS_APPLY 반응 회복을 수행한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "jiwon",
          teamId: "TeamA",
          hp: 100,
          maxHp: 200,
          geneIds: ["gene-u-jiwon-c", "gene-u-jiwon-e"],
          weapons: [
            makeWeapon({
              id: "chem-sprayer",
              damage: 8,
              cooldownTicks: 7,
              tags: ["RANGED", "CHEM"],
              effect: {
                tags: ["RANGED", "CHEM"],
                applyStatus: { status: "CORROSION", stacks: 1 },
              },
            }),
            makeWeapon({
              id: "chem-vial",
              damage: 6,
              cooldownTicks: 9,
              tags: ["RANGED", "CHEM"],
            }),
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "enemy",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
        }),
      ],
      { random: () => 0.99, maxTicks: 22 },
    );

    const events = collectEvents(result.timeline);
    const statusProcs = events.filter(
      (e) =>
        e.type === "REACTIVE_PROC" &&
        e.actorId === "jiwon" &&
        e.trigger === "STATUS_APPLY",
    );
    assert.ok(
      statusProcs.length >= 2,
      "BIO/CHEM 상태이상 적용 시 gene-u-jiwon-c의 STATUS_APPLY 반응이 발동해야 함",
    );
    assert.ok(
      events.some(
        (e) =>
          e.type === "STATUS_APPLY" &&
          e.targetId === "enemy" &&
          e.status === "CORROSION" &&
          e.stacks === 2,
      ),
      "gene-u-jiwon-e가 CORROSION +2를 부여해야 함",
    );
    assert.ok(
      events.some((e) => e.type === "HEAL" && e.targetId === "jiwon"),
      "한지원 유전자 조합이 회복을 수행해야 함",
    );
  });

  it("다중 반응형 유전자 스트레스 테스트에서 무한 루프 없이 전투가 정상 종료된다", () => {
    const reactiveLoadout = [
      "gene-e-overclock",
      "gene-e-aegis",
      "gene-u-doyun-c",
      "gene-u-doyun-r",
      "gene-u-haerin-e",
      "gene-u-jiwon-c",
    ];
    const result = simulateBattle(
      [
        makeCombatant({
          id: "a",
          teamId: "TeamA",
          hp: 180,
          maxHp: 180,
          geneIds: reactiveLoadout,
          weapons: [
            makeWeapon({
              id: "chem-gun-a",
              damage: 12,
              cooldownTicks: 4,
              tags: ["RANGED", "FIREARM", "CHEM"],
              effect: {
                tags: ["RANGED", "FIREARM", "CHEM"],
                applyStatus: { status: "CORROSION", stacks: 1 },
              },
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "b",
          teamId: "TeamB",
          hp: 180,
          maxHp: 180,
          geneIds: reactiveLoadout,
          weapons: [
            makeWeapon({
              id: "chem-gun-b",
              damage: 12,
              cooldownTicks: 4,
              tags: ["RANGED", "FIREARM", "CHEM"],
              effect: {
                tags: ["RANGED", "FIREARM", "CHEM"],
                applyStatus: { status: "CORROSION", stacks: 1 },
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
      { random: () => 0.0, maxTicks: 120 },
    );

    assert.notEqual(result.result.reason, "MAX_TICKS");
    const events = collectEvents(result.timeline);
    assert.ok(
      events.some((e) => e.type === "REACTIVE_PROC"),
      "다중 반응형 유전자가 실제로 REACTIVE_PROC를 기록해야 함",
    );
  });

  it("회복·보호막 유전자 조합도 30틱 감쇠와 40틱 과부하 규칙 하에서 무한 교착 없이 종료된다", () => {
    const sustainGenes = [
      "gene-r-barrier",
      "gene-r-clot",
      "gene-r-adrenaline",
      "gene-e-aegis",
      "gene-u-doyun-e",
      "gene-u-jiwon-r",
      "gene-u-jiwon-e",
    ];
    const result = simulateBattle(
      [
        makeCombatant({
          id: "tank-a",
          teamId: "TeamA",
          hp: 200,
          maxHp: 200,
          geneIds: sustainGenes,
          weapons: [
            makeWeapon({
              id: "bio-a",
              damage: 4,
              cooldownTicks: 8,
              tags: ["BIO", "ARMOR"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "tank-b",
          teamId: "TeamB",
          hp: 200,
          maxHp: 200,
          geneIds: sustainGenes,
          weapons: [
            makeWeapon({
              id: "bio-b",
              damage: 4,
              cooldownTicks: 8,
              tags: ["BIO", "ARMOR"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: () => 0.99, maxTicks: 200 },
    );

    assert.notEqual(
      result.result.reason,
      "MAX_TICKS",
      "회복·보호막 유전자 조합이 무한 교착에 빠지면 안 됨",
    );
    assert.ok(
      result.result.durationTicks < 120,
      `과부하 규칙 하에 합리적 틱 내 종료되어야 함 (실제: ${result.result.durationTicks}t)`,
    );
  });
});

describe("공통 유전자 아키타입 브릿지 리워크 및 detonate 반응 훅", () => {
  it("공통 풀 20종 중 조건부·반응형·액티브 유전자가 17종 이상이고 4개 아키타입이 모두 포함된다", () => {
    const commonPool = GENE_CATALOG.filter((g) => g.pool === "COMMON");
    assert.equal(commonPool.length, 20);

    const hasConditionalOrActive = (g: (typeof commonPool)[number]) =>
      Boolean(
        g.active ||
        g.passive?.reactive ||
        g.passive?.perEquippedTag ||
        g.passive?.weightRatioBonus ||
        g.passive?.summonAliveMeleeBonus ||
        g.passive?.summonAliveRangedBonus,
      );

    const richGenes = commonPool.filter(hasConditionalOrActive);
    const flatGenes = commonPool.filter((g) => !hasConditionalOrActive(g));

    assert.ok(
      richGenes.length >= 17,
      `공통 풀 조건부·반응형·액티브 유전자는 17종 이상이어야 함 (현재: ${richGenes.length})`,
    );
    assert.ok(
      flatGenes.length <= 3,
      `공통 풀 단순 스탯 유전자는 3종 이하여야 함 (현재: ${flatGenes.length})`,
    );
    assert.deepEqual(
      flatGenes.map((g) => g.id),
      ["gene-c-hp", "gene-c-fatigue", "gene-c-weight"],
    );

    const hasCorrosion = commonPool.some(
      (g) =>
        g.passive?.reactive?.applyStatus?.status === "CORROSION" ||
        g.passive?.reactive?.triggerStatuses?.includes("CORROSION") ||
        g.passive?.reactive?.detonate?.statuses?.includes("CORROSION"),
    );
    const hasOverheat = commonPool.some(
      (g) =>
        g.passive?.reactive?.applyStatus?.status === "OVERHEAT" ||
        g.passive?.reactive?.triggerStatuses?.includes("OVERHEAT") ||
        g.passive?.reactive?.detonate?.statuses?.includes("OVERHEAT"),
    );
    const hasDetonate = commonPool.some((g) =>
      Boolean(g.passive?.reactive?.detonate),
    );
    const hasSummon = commonPool.some(
      (g) =>
        g.passive?.reactive?.on === "SUMMON_DEATH" ||
        Boolean(g.passive?.summonAliveMeleeBonus) ||
        Boolean(g.passive?.summonAliveRangedBonus),
    );

    assert.ok(hasCorrosion, "공통 풀에 CORROSION 연계 유전자가 있어야 함");
    assert.ok(hasOverheat, "공통 풀에 OVERHEAT 연계 유전자가 있어야 함");
    assert.ok(hasDetonate, "공통 풀에 detonate 연계 유전자가 있어야 함");
    assert.ok(hasSummon, "공통 풀에 SUMMON 연계 유전자가 있어야 함");

    for (const gene of commonPool) {
      if (gene.passive?.reactive) {
        assert.ok(
          gene.summary.startsWith("[반응]"),
          `${gene.id} summary는 [반응] 접두어로 시작해야 함 (현재: ${gene.summary})`,
        );
      }
    }
  });

  it("gene-r-vital은 부식/과열 3회 부여마다 ReactiveTriggerEffect.detonate로 기폭 및 체력 회복을 수행한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 70,
          maxHp: 120,
          geneIds: ["gene-r-vital"],
          weapons: [
            makeWeapon({
              id: "heat-emitter",
              damage: 4,
              cooldownTicks: 3,
              tags: ["RANGED", "FIREARM"],
              effect: {
                tags: ["RANGED", "FIREARM"],
                applyStatus: { status: "OVERHEAT", stacks: 2 },
              },
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 400,
          maxHp: 400,
        }),
      ],
      { random: () => 0.99, maxTicks: 12 },
    );

    const events = collectEvents(result.timeline);
    const detonateEvent = events.find(
      (e) =>
        e.type === "DETONATE" && e.actorId === "p1" && e.targetId === "dummy",
    );
    assert.ok(
      detonateEvent && detonateEvent.type === "DETONATE",
      "gene-r-vital이 부식/과열 3회 부여 시 DETONATE 이벤트를 발행해야 함",
    );
    assert.equal(detonateEvent.damage, detonateEvent.consumedStacks * 3);
    assert.ok(
      events.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "p1" &&
          e.trigger === "STATUS_APPLY",
      ),
      "gene-r-vital 발동 시 STATUS_APPLY REACTIVE_PROC가 기록되어야 함",
    );
    assert.ok(
      events.some(
        (e) => e.type === "HEAL" && e.targetId === "p1" && e.amount === 6,
      ),
      "gene-r-vital 발동 시 체력 +6 회복이 적용되어야 함",
    );
  });

  it("gene-c-crit은 치명타 2회마다 대상의 부식/과열 스택을 기폭한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "crit-p1",
          teamId: "TeamA",
          geneIds: ["gene-c-crit"],
          weapons: [
            makeWeapon({
              id: "crit-gun",
              damage: 5,
              cooldownTicks: 3,
              tags: ["RANGED", "FIREARM"],
              effect: {
                tags: ["RANGED", "FIREARM"],
                applyStatus: { status: "OVERHEAT", stacks: 2 },
              },
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 400,
          maxHp: 400,
        }),
      ],
      { random: () => 0.0, maxTicks: 10 },
    );

    const events = collectEvents(result.timeline);
    const detonateEvent = events.find(
      (e) =>
        e.type === "DETONATE" &&
        e.actorId === "crit-p1" &&
        e.targetId === "dummy",
    );
    assert.ok(
      detonateEvent && detonateEvent.type === "DETONATE",
      "gene-c-crit이 2회 치명타 시 DETONATE 이벤트를 발행해야 함",
    );
    assert.equal(detonateEvent.damage, detonateEvent.consumedStacks * 2);
  });

  it("gene-c-ranged의 summonAliveRangedBonus는 소환수 생존 시 원거리 무기 피해를 증가시킨다", () => {
    const rangedWeapon = makeWeapon({
      id: "ranged-rifle",
      damage: 10,
      cooldownTicks: 4,
      tags: ["RANGED", "FIREARM"],
    });
    const agg = aggregateGenePassives(["gene-c-ranged"], {
      equippedWeapons: [rangedWeapon, null, null, null, null, null],
    });
    assert.equal(agg.rangedDamageBonus, 3);
    assert.equal(agg.summonAliveRangedBonus, 2);

    const withoutSummon = simulateBattle(
      [
        makeCombatant({
          id: "shooter",
          teamId: "TeamA",
          geneIds: ["gene-c-ranged"],
          weapons: [rangedWeapon, null, null, null, null, null],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 200,
          maxHp: 200,
        }),
      ],
      { random: () => 0.99, maxTicks: 5 },
    );

    const withSummon = simulateBattle(
      [
        makeCombatant({
          id: "shooter",
          teamId: "TeamA",
          geneIds: ["gene-c-ranged"],
          weapons: [
            makeWeapon({
              id: "drone-spawner",
              damage: 0,
              cooldownTicks: 20,
              initialCooldownTicks: 0,
              tags: ["TECH"],
              effect: {
                type: "SUMMON",
                tags: ["TECH"],
                summon: {
                  id: "helper-drone",
                  name: "보조 드론",
                  hp: 50,
                  damage: 0,
                  cooldownTicks: 99,
                  tags: ["TECH"],
                },
              },
            }),
            rangedWeapon,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 200,
          maxHp: 200,
        }),
      ],
      { random: () => 0.99, maxTicks: 5 },
    );

    const dmgWithout = collectEvents(withoutSummon.timeline).find(
      (e) => e.type === "DAMAGE" && e.targetId === "dummy",
    );
    const dmgWith = collectEvents(withSummon.timeline).find(
      (e) => e.type === "DAMAGE" && e.targetId === "dummy",
    );
    assert.ok(dmgWithout && dmgWithout.type === "DAMAGE");
    assert.ok(dmgWith && dmgWith.type === "DAMAGE");
    assert.equal(
      dmgWith.amount - dmgWithout.amount,
      2,
      "소환수 생존 시 gene-c-ranged가 원거리 무기 피해를 +2 증가시켜야 함",
    );
  });

  it("공통 아키타입 브릿지 유전자(도검·화기·방호·기계·소환·피격)가 실전투 이벤트를 정상 발행한다", () => {
    const bladeResult = simulateBattle(
      [
        makeCombatant({
          id: "blade-user",
          teamId: "TeamA",
          stamina: 50,
          maxStamina: 100,
          staminaRegen: 0,
          geneIds: ["gene-c-blade", "gene-c-regen", "gene-c-stamina"],
          weapons: [
            makeWeapon({
              id: "blade-1",
              damage: 6,
              staminaCost: 5,
              cooldownTicks: 3,
              tags: ["MELEE", "BLADE"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
        }),
      ],
      { random: () => 0.99, maxTicks: 15 },
    );
    const bladeEvents = collectEvents(bladeResult.timeline);
    assert.ok(
      bladeEvents.some(
        (e) =>
          e.type === "STATUS_APPLY" &&
          e.targetId === "dummy" &&
          e.status === "CORROSION",
      ),
      "gene-c-blade가 도검 2회 사용마다 CORROSION을 부여해야 함",
    );
    assert.ok(
      bladeEvents.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "blade-user" &&
          e.trigger === "EQUIPPED_USE",
      ),
      "gene-c-blade/gene-c-stamina가 EQUIPPED_USE 반응을 발동해야 함",
    );

    const firearmBarrierResult = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          geneIds: ["gene-c-firearm", "gene-r-barrier", "gene-c-shield"],
          weapons: [
            makeWeapon({
              id: "pistol",
              damage: 5,
              cooldownTicks: 3,
              tags: ["RANGED", "FIREARM"],
            }),
            makeWeapon({
              id: "vest",
              damage: 0,
              cooldownTicks: 12,
              tags: ["ARMOR"],
              effect: { type: "SHIELD", tags: ["ARMOR"], shieldGain: 4 },
            }),
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "attacker",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
          weapons: [
            makeWeapon({
              id: "heavy-hit",
              damage: 15,
              cooldownTicks: 3,
              tags: ["MELEE"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: () => 0.99, maxTicks: 15 },
    );
    const initialP1 = firearmBarrierResult.initialState.players.find(
      (p) => p.id === "p1",
    );
    // gene-r-barrier (14 + ARMOR 1개*6 = 20) + gene-c-shield (6) = 26
    assert.equal(initialP1?.shield, 26);

    const fbEvents = collectEvents(firearmBarrierResult.timeline);
    assert.ok(
      fbEvents.some(
        (e) =>
          e.type === "STATUS_APPLY" &&
          e.targetId === "attacker" &&
          e.status === "OVERHEAT",
      ),
      "gene-c-firearm/gene-r-barrier가 OVERHEAT를 부여해야 함",
    );
    assert.ok(
      fbEvents.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "p1" &&
          e.trigger === "SHIELD_BREAK",
      ),
      "gene-r-barrier가 SHIELD_BREAK 반응을 발동해야 함",
    );
    assert.ok(
      fbEvents.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "p1" &&
          e.trigger === "ON_HIT_TAKEN",
      ),
      "gene-c-shield가 피격 3회마다 ON_HIT_TAKEN 반응을 발동해야 함",
    );

    const summonDeathResult = simulateBattle(
      [
        makeCombatant({
          id: "tech-user",
          teamId: "TeamA",
          weight: 35,
          maxWeight: 50,
          stamina: 50,
          maxStamina: 100,
          staminaRegen: 0,
          geneIds: ["gene-r-pack", "gene-c-tech"],
          weapons: [
            makeWeapon({
              id: "fragile-drone-bay",
              damage: 0,
              cooldownTicks: 15,
              initialCooldownTicks: 0,
              tags: ["TECH"],
              effect: {
                type: "SUMMON",
                tags: ["TECH"],
                summon: {
                  id: "fragile-drone",
                  name: "경량 드론",
                  hp: 5,
                  damage: 1,
                  cooldownTicks: 20,
                  tags: ["TECH"],
                  aggroWeight: 10,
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
        makeCombatant({
          id: "hunter",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
          weapons: [
            makeWeapon({
              id: "smasher",
              damage: 20,
              cooldownTicks: 2,
              tags: ["MELEE"],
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
    const initialTech = summonDeathResult.initialState.players.find(
      (p) => p.id === "tech-user",
    );
    // weightRatio = 35/50 = 0.7 >= 0.6 -> gene-r-pack startingShield +10
    assert.equal(initialTech?.shield, 10);

    const sdEvents = collectEvents(summonDeathResult.timeline);
    assert.ok(
      sdEvents.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "tech-user" &&
          e.trigger === "SUMMON_DEATH",
      ),
      "소환수 파괴 시 gene-r-pack/gene-c-tech가 SUMMON_DEATH 반응을 발동해야 함",
    );
    assert.ok(
      sdEvents.some(
        (e) =>
          e.type === "SYNERGY" &&
          e.actorId === "tech-user" &&
          e.targetSlotIndices.includes(0),
      ),
      "소환수 파괴 시 TECH 슬롯 가속 SYNERGY가 발행되어야 함",
    );
  });

  it("gene-r-vital과 gene-c-regen 등 상태이상 반응형 공통 유전자 동시 장착 시 무한 연쇄 없이 정상 종료되고 6슬롯 계약을 유지한다", () => {
    const reactiveCommonLoadout = [
      "gene-r-vital",
      "gene-r-barrier",
      "gene-c-regen",
      "gene-c-crit",
      "gene-c-blade",
      "gene-c-firearm",
      "gene-c-shield",
      "gene-c-stamina",
    ];
    const result = simulateBattle(
      [
        makeCombatant({
          id: "a",
          teamId: "TeamA",
          hp: 200,
          maxHp: 200,
          geneIds: reactiveCommonLoadout,
          weapons: [
            makeWeapon({
              id: "blade-a",
              damage: 10,
              cooldownTicks: 4,
              tags: ["MELEE", "BLADE"],
              effect: {
                tags: ["MELEE", "BLADE"],
                applyStatus: { status: "CORROSION", stacks: 1 },
              },
            }),
            makeWeapon({
              id: "gun-a",
              damage: 10,
              cooldownTicks: 5,
              tags: ["RANGED", "FIREARM"],
            }),
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "b",
          teamId: "TeamB",
          hp: 200,
          maxHp: 200,
          geneIds: reactiveCommonLoadout,
          weapons: [
            makeWeapon({
              id: "blade-b",
              damage: 10,
              cooldownTicks: 4,
              tags: ["MELEE", "BLADE"],
              effect: {
                tags: ["MELEE", "BLADE"],
                applyStatus: { status: "CORROSION", stacks: 1 },
              },
            }),
            makeWeapon({
              id: "gun-b",
              damage: 10,
              cooldownTicks: 5,
              tags: ["RANGED", "FIREARM"],
            }),
            null,
            null,
            null,
            null,
          ],
        }),
      ],
      { random: () => 0.0, maxTicks: 120 },
    );

    assert.notEqual(result.result.reason, "MAX_TICKS");
    for (const p of result.initialState.players) {
      assert.equal(p.weapons.length, 6);
    }
    const events = collectEvents(result.timeline);
    assert.ok(events.some((e) => e.type === "STATUS_APPLY"));
    assert.ok(events.some((e) => e.type === "DETONATE"));
    assert.ok(events.some((e) => e.type === "REACTIVE_PROC"));
  });
});

describe("유전자 액티브 독립 실행 패스 및 장착 슬롯 전용 순환·JAM 격리", () => {
  it("장착 무기와 액티브 유전자가 같은 틱에 모두 준비되면 둘 다 발동하고 장착 슬롯 순환이 0으로 되돌아가지 않는다", () => {
    // gene-u-jiwon-r: initialCooldownTicks = 6 -> 틱 1~6 쿨다운 감소 후 틱 6에 준비 완료
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 150,
          maxHp: 250,
          geneIds: ["gene-u-jiwon-r"],
          weapons: [
            makeWeapon({
              id: "slot-0",
              damage: 10,
              cooldownTicks: 5,
              tags: ["MELEE"],
            }),
            makeWeapon({
              id: "slot-1",
              damage: 12,
              cooldownTicks: 4,
              tags: ["MELEE"],
            }),
            makeWeapon({
              id: "slot-2",
              damage: 14,
              cooldownTicks: 4,
              tags: ["MELEE"],
            }),
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 500,
          maxHp: 500,
        }),
      ],
      { random: () => 0.99, maxTicks: 10 },
    );

    const events = collectEvents(result.timeline);
    // 틱 1: slot-0 (cd=5), 틱 2: slot-1 (cd=4), 틱 3: slot-2 (cd=4)
    // 틱 6: slot-0 (1+5)과 slot-1 (2+4) 모두 준비, currentWeaponIndex는 3->0이므로 slot-0 발동 + gene-u-jiwon-r(slot 6) 동시 발동
    // 틱 7: currentWeaponIndex가 0으로 리셋되지 않고 1로 전진했으므로 slot-1 발동
    const tick6Cooldowns = events.filter(
      (e): e is Extract<BattleEvent, { type: "COOLDOWN" }> =>
        e.type === "COOLDOWN" && e.actorId === "p1" && e.timestamp === 6,
    );
    assert.ok(
      tick6Cooldowns.some((e) => e.weaponIndex === 0),
      "틱 6에 장착 무기(slot 0)가 밀리지 않고 정상 발동해야 함",
    );
    assert.ok(
      tick6Cooldowns.some((e) => e.weaponIndex === 6),
      "틱 6에 액티브 유전자(slot 6)도 같은 틱에 독립 발동해야 함",
    );

    const tick7Attacks = events.filter(
      (e): e is Extract<BattleEvent, { type: "ATTACK" }> =>
        e.type === "ATTACK" && e.actorId === "p1" && e.timestamp === 7,
    );
    assert.ok(
      tick7Attacks.some((e) => e.weaponIndex === 1),
      "유전자 발동 후에도 장착 슬롯 순환 인덱스가 유지되어 틱 7에 slot 1이 발동해야 함",
    );
  });

  it("장착 무기가 스태미나 부족으로 중단되어도 같은 틱의 액티브 유전자는 독립적으로 발동한다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 100,
          maxHp: 200,
          stamina: 0,
          maxStamina: 100,
          staminaRegen: 0,
          geneIds: ["gene-u-doyun-r"],
          weapons: [
            makeWeapon({
              id: "expensive-gun",
              damage: 20,
              staminaCost: 50,
              cooldownTicks: 4,
              tags: ["RANGED", "FIREARM"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
        }),
      ],
      { random: () => 0.99, maxTicks: 8 },
    );

    const events = collectEvents(result.timeline);
    const equippedAttacks = events.filter(
      (e) => e.type === "ATTACK" && e.actorId === "p1" && e.weaponIndex === 0,
    );
    const geneAttacks = events.filter(
      (e) => e.type === "ATTACK" && e.actorId === "p1" && e.weaponIndex === 6,
    );
    assert.equal(
      equippedAttacks.length,
      0,
      "스태미나 부족으로 장착 무기는 발동하지 않아야 함",
    );
    assert.ok(
      geneAttacks.length >= 1,
      "장착 무기가 스태미나 부족으로 중단되어도 액티브 유전자는 정상 발동해야 함",
    );
  });

  it("JAM은 장착 슬롯에만 동결을 적용하고 가상 유전자 슬롯의 쿨다운은 동결하지 않는다", () => {
    // p1: slot 0 무기(cd=4), slot 6 gene-u-jiwon-r(initialCooldownTicks=6, hp 150/300 <= 92%)
    // jammer: 틱 1에 JAM 2스택 부여
    // 틱 2·3: slot 0(cd=4)과 slot 6(cd=5->4->3) 모두 쿨다운 중 -> JAM이 slot 0만 동결, slot 6은 정상 감소
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 150,
          maxHp: 300,
          geneIds: ["gene-u-jiwon-r"],
          weapons: [
            makeWeapon({
              id: "main-wpn",
              damage: 10,
              cooldownTicks: 4,
              tags: ["RANGED"],
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "jammer",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
          weapons: [
            makeWeapon({
              id: "jam-gun",
              damage: 1,
              cooldownTicks: 10,
              effect: {
                applyStatus: { status: "JAM", stacks: 2 },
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
      { random: () => 0.99, maxTicks: 8 },
    );

    const events = collectEvents(result.timeline);
    const slot0AttackTicks = events
      .filter(
        (e) => e.type === "ATTACK" && e.actorId === "p1" && e.weaponIndex === 0,
      )
      .map((e) => e.timestamp);
    const geneCooldownTicks = events
      .filter(
        (e) =>
          e.type === "COOLDOWN" && e.actorId === "p1" && e.weaponIndex === 6,
      )
      .map((e) => e.timestamp);

    // 틱 1 발동(cd=4), 틱 2·3에 JAM 2스택이 slot 0을 동결 -> 틱 4(cd 4->3), 5(3->2), 6(2->1), 7(1->0 & 발동)
    assert.deepEqual(
      slot0AttackTicks,
      [1, 7],
      "JAM 2스택이 장착 슬롯(slot 0)의 재발동을 2틱 지연시켜야 함",
    );
    // gene-u-jiwon-r(initialCooldownTicks=6): 틱 1..6 매 틱 감소해 틱 6에 지연 없이 발동
    assert.equal(
      geneCooldownTicks[0],
      6,
      "가상 유전자 슬롯(slot 6)은 JAM 동결 대상에서 제외되어 틱 6에 지연 없이 발동해야 함",
    );
  });

  it("장착 슬롯 중 쿨다운 중인 무기가 없으면 가상 유전자 쿨다운만으로 JAM이 소모되지 않는다", () => {
    const result = simulateBattle(
      [
        makeCombatant({
          id: "unarmed-p1",
          teamId: "TeamA",
          hp: 300,
          maxHp: 300,
          geneIds: ["gene-u-doyun-r"],
          weapons: [null, null, null, null, null, null],
        }),
        makeCombatant({
          id: "jammer",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
          weapons: [
            makeWeapon({
              id: "jam-gun",
              damage: 1,
              cooldownTicks: 10,
              effect: {
                applyStatus: { status: "JAM", stacks: 2 },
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
      { random: () => 0.99, maxTicks: 6 },
    );

    const events = collectEvents(result.timeline);
    const jamTicks = events.filter(
      (e) =>
        e.type === "STATUS_TICK" &&
        e.targetId === "unarmed-p1" &&
        e.status === "JAM",
    );
    assert.equal(
      jamTicks.length,
      0,
      "쿨다운 중인 장착 무기가 없으면 가상 유전자 쿨다운만으로 JAM이 소모되지 않아야 함",
    );
  });

  it("다중 액티브 유전자가 같은 틱에 동시 준비되어도 틱당 상한(1회)을 준수하고 순차 분산 발동한다", () => {
    // hp 35/100으로 시작 -> 위기형 액티브 2종(gene-r-adrenaline, gene-u-doyun-e) 모두 틱 1에 동시 준비
    const result = simulateBattle(
      [
        makeCombatant({
          id: "p1",
          teamId: "TeamA",
          hp: 35,
          maxHp: 100,
          geneIds: ["gene-r-adrenaline", "gene-u-doyun-e"],
          weapons: [
            makeWeapon({
              id: "rifle",
              damage: 10,
              cooldownTicks: 8,
            }),
            null,
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 300,
          maxHp: 300,
        }),
      ],
      { random: () => 0.99, maxTicks: 5 },
    );

    const events = collectEvents(result.timeline);
    const geneCooldownEvents = events.filter(
      (e): e is Extract<BattleEvent, { type: "COOLDOWN" }> =>
        e.type === "COOLDOWN" && e.actorId === "p1" && e.weaponIndex >= 6,
    );
    const byTick = new Map<number, number[]>();
    for (const e of geneCooldownEvents) {
      const list = byTick.get(e.timestamp) ?? [];
      list.push(e.weaponIndex);
      byTick.set(e.timestamp, list);
    }

    for (const [tick, indices] of byTick) {
      assert.ok(
        indices.length <= MAX_GENE_ACTIVE_USES_PER_TICK,
        `틱 ${tick}에서 유전자 액티브는 틱당 최대 ${MAX_GENE_ACTIVE_USES_PER_TICK}회만 발동해야 함 (실제: ${indices.join(",")})`,
      );
    }
    assert.deepEqual(byTick.get(1), [6]);
    assert.deepEqual(byTick.get(2), [7]);
  });

  it("eq-pub-t2b와 gene-u-jiwon-r이 같은 틱에 겹쳐도 장착 무기 eq-pub-t2b가 정상 발동한다", () => {
    const pubT2b = getCatalogItemById("eq-pub-t2b");
    assert.ok(pubT2b, "eq-pub-t2b 카탈로그 아이템이 존재해야 함");

    const result = simulateBattle(
      [
        makeCombatant({
          id: "shield-p1",
          teamId: "TeamA",
          hp: 150,
          maxHp: 220,
          geneIds: ["gene-u-jiwon-r"],
          weapons: [
            makeWeapon({
              id: "opener",
              damage: 8,
              cooldownTicks: 8,
              tags: ["MELEE"],
            }),
            {
              ...pubT2b,
              cooldownTicks: 4,
            },
            null,
            null,
            null,
            null,
          ],
        }),
        makeCombatant({
          id: "dummy",
          teamId: "TeamB",
          hp: 500,
          maxHp: 500,
        }),
      ],
      { random: () => 0.99, maxTicks: 8 },
    );

    const events = collectEvents(result.timeline);
    // 틱 1: slot 0(cd=8), 틱 2: slot 1(eq-pub-t2b, cd=4)
    // 틱 6: slot 1(eq-pub-t2b, cd=0)과 slot 6(gene-u-jiwon-r, initialCd=6->0)이 같은 틱에 동시 발동
    const tick6Gene = events.some(
      (e) =>
        e.type === "COOLDOWN" &&
        e.actorId === "shield-p1" &&
        e.timestamp === 6 &&
        e.weaponIndex === 6,
    );
    const tick6PubT2b = events.some(
      (e) =>
        e.type === "ATTACK" &&
        e.actorId === "shield-p1" &&
        e.timestamp === 6 &&
        e.weaponIndex === 1,
    );
    assert.ok(tick6Gene, "틱 6에 gene-u-jiwon-r이 발동해야 함");
    assert.ok(
      tick6PubT2b,
      "틱 6에 gene-u-jiwon-r 발동과 무관하게 eq-pub-t2b도 같은 틱에 정상 발동해야 함",
    );
  });
});
