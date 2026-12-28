import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  BASE_EQUIPMENTS,
  CORPORATE_EQUIPMENTS,
  CRAFTED_EQUIPMENTS,
  CRAFTING_MATERIALS,
  CRAFTING_RECIPES,
  ENEMY_ARCHETYPES,
  MAP_DISTRICTS,
  STANDALONE_EQUIPMENTS,
  canFillCraftSlot,
  findCraftTagDistricts,
  formatSynergySummary,
  getCatalogItemById,
  getRecipeById,
  isRareCraftTag,
  isValidCraftMaterialSelection,
  pickDefaultCraftMaterials,
  resolveEnemyArchetypeWeapons,
  resolveItemVisualTier,
  type BattleCombatant,
  type CatalogWeaponMaster,
  type CraftingRecipe,
} from "@webgame/types";
import { simulateBattle } from "./simulateBattle";

function stockOf(...ids: string[]) {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts.entries()].map(([id, quantity]) => ({
    id,
    quantity,
    value: getCatalogItemById(id)?.value ?? 0,
  }));
}

describe("태그 기반 조합 규칙", () => {
  it("모든 재료는 조합 태그를 1~2개 가지며 희귀 태그는 최대 1개다", () => {
    for (const material of CRAFTING_MATERIALS) {
      const tags = material.craftTags ?? [];
      assert.ok(tags.length >= 1 && tags.length <= 2, material.id);
      assert.ok(tags.filter(isRareCraftTag).length <= 1, material.id);
    }
  });

  it("T1은 일반 태그 2칸, T2는 희귀 태그 1칸과 일반 태그 1칸을 요구한다", () => {
    for (const recipe of CRAFTING_RECIPES) {
      const rareCount = recipe.materialSlots.filter(isRareCraftTag).length;
      assert.equal(rareCount, recipe.tier === 1 ? 0 : 1, recipe.id);
    }
  });

  it("모든 슬롯 태그는 수색으로 얻을 수 있는 재료가 존재한다", () => {
    const pooled = new Set(MAP_DISTRICTS.flatMap((d) => d.materialIds));
    for (const recipe of CRAFTING_RECIPES) {
      for (const tag of recipe.materialSlots) {
        assert.ok(findCraftTagDistricts(tag).length > 0, `${recipe.id}:${tag}`);
      }
    }
    for (const id of pooled) {
      assert.ok(getCatalogItemById(id), `수색 풀에 정의되지 않은 재료: ${id}`);
    }
  });

  it("희귀 재료는 일반 태그 슬롯도 채울 수 있다", () => {
    assert.ok(canFillCraftSlot({ id: "mat-titanium" }, "GUARD"));
    assert.ok(canFillCraftSlot({ id: "mat-titanium" }, "HIGH_STRENGTH"));
    assert.ok(!canFillCraftSlot({ id: "mat-ceramic" }, "HIGH_STRENGTH"));
    assert.ok(!canFillCraftSlot({ id: "wpn_dagger" }, "BIND"));
  });

  it("선택한 재료가 슬롯 순서대로 태그를 충족하는지 검사한다", () => {
    const recipe = getRecipeById("rcp-log-2a")!;
    assert.ok(
      isValidCraftMaterialSelection(recipe, ["mat-titanium", "mat-wire"]),
    );
    assert.ok(
      !isValidCraftMaterialSelection(recipe, ["mat-wire", "mat-titanium"]),
    );
    assert.ok(!isValidCraftMaterialSelection(recipe, ["mat-titanium"]));
  });

  it("기본 선택은 가치 합이 가장 낮은 조합을 고른다", () => {
    const recipe = getRecipeById("rcp-inf-1")!; // 전도 + 방호
    const picked = pickDefaultCraftMaterials(
      recipe,
      stockOf("mat-battery", "mat-wire", "mat-ceramic", "mat-core"),
    );
    assert.deepEqual(picked, ["mat-wire", "mat-ceramic"]);
  });

  it("생체 태그는 의료 구역 재료에만 있어 의료 T1은 의료 구역 수색이 필요하다", () => {
    const bioDistricts = findCraftTagDistricts("BIO");
    assert.ok(bioDistricts.length > 0);
    assert.ok(bioDistricts.every((district) => district.kind === "MEDICAL"));
    assert.deepEqual(getRecipeById("rcp-med-1")!.materialSlots, [
      "BIO",
      "CONDUCT",
    ]);
  });

  it("같은 재료로 두 칸을 채우려면 2개가 필요하다", () => {
    const recipe = {
      ...getRecipeById("rcp-med-1")!,
      materialSlots: ["BIO", "BIO"] as const,
    };
    assert.equal(
      pickDefaultCraftMaterials(recipe, stockOf("mat-biogel")),
      null,
    );
    assert.deepEqual(
      pickDefaultCraftMaterials(recipe, stockOf("mat-biogel", "mat-biogel")),
      ["mat-biogel", "mat-biogel"],
    );
  });

  it("탐욕 선택으로는 실패하는 배치도 찾아낸다", () => {
    // 렌즈 없이 릴레이(전도·광학)와 티타늄만 있어도 두 칸을 채워야 한다.
    const recipe = getRecipeById("rcp-com-2b")!; // 고강도 + 광학
    assert.deepEqual(
      pickDefaultCraftMaterials(recipe, stockOf("mat-relay", "mat-titanium")),
      ["mat-titanium", "mat-relay"],
    );
  });
});

function createDeterministicRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

type ItemResolver = (id: string) => CatalogWeaponMaster | undefined;

function buildCombatant(
  id: string,
  teamId: string,
  weaponIds: readonly string[],
  resolveItem: ItemResolver = getCatalogItemById,
): BattleCombatant {
  const weapons: BattleCombatant["weapons"] = [
    null,
    null,
    null,
    null,
    null,
    null,
  ];
  weaponIds.forEach((weaponId, index) => {
    const item = resolveItem(weaponId);
    assert.ok(item, `Unknown catalog item: ${weaponId}`);
    weapons[index] = {
      id: item.id,
      name: item.name,
      damage: item.damage,
      staminaCost: item.staminaCost,
      cooldownTicks: item.cooldownTicks,
      castTicks: item.castTicks,
      weight: item.weight,
      value: item.value,
      iconKey: item.iconKey,
      strategy: item.strategy,
      tags: [...item.tags],
      effect: { ...item.effect },
    };
  });

  return {
    id,
    displayName: id,
    teamId,
    hp: 100,
    maxHp: 100,
    stamina: 100,
    maxStamina: 100,
    staminaRegen: 10,
    weight: 10,
    maxWeight: 50,
    time: 0,
    currentWeaponIndex: 0,
    weapons,
  };
}

const TIER2_ENEMIES = ENEMY_ARCHETYPES.filter((enemy) => enemy.tier === 2);

interface SoloBenchmarkResult {
  winRate: number;
  avgTicks: number;
}

function evaluateLoadoutVsTier2(
  weaponIds: readonly string[],
  runsPerEnemy = 20,
  resolveItem: ItemResolver = getCatalogItemById,
): SoloBenchmarkResult {
  let wins = 0;
  let totalTicks = 0;
  let totalBattles = 0;

  for (const enemy of TIER2_ENEMIES) {
    const enemyTemplate: BattleCombatant = {
      id: `npc:${enemy.id}`,
      displayName: enemy.name,
      teamId: "Enemy",
      hp: enemy.hp,
      maxHp: enemy.hp,
      stamina: enemy.stamina,
      maxStamina: enemy.stamina,
      staminaRegen: enemy.staminaRegen,
      weight: 10,
      maxWeight: 50,
      time: 0,
      currentWeaponIndex: 0,
      weapons: resolveEnemyArchetypeWeapons(enemy),
    };

    for (let run = 0; run < runsPerEnemy; run++) {
      const log = simulateBattle(
        [
          buildCombatant("player", "Player", weaponIds, resolveItem),
          enemyTemplate,
        ],
        { random: createDeterministicRng(1000 + run) },
      );
      if (log.result.winnerTeamId === "Player") wins++;
      totalTicks += log.result.durationTicks;
      totalBattles++;
    }
  }

  return {
    winRate: wins / totalBattles,
    avgTicks: totalTicks / totalBattles,
  };
}

function evaluateSoloVsTier2(
  weaponId: string,
  runsPerEnemy = 20,
  resolveItem: ItemResolver = getCatalogItemById,
): SoloBenchmarkResult {
  return evaluateLoadoutVsTier2([weaponId], runsPerEnemy, resolveItem);
}

function findSoloInversions(
  recipes: readonly CraftingRecipe[],
  resolveItem: ItemResolver = getCatalogItemById,
  runsPerEnemy = 20,
): string[] {
  const cache = new Map<string, SoloBenchmarkResult>();
  const getSolo = (weaponId: string) => {
    const cached = cache.get(weaponId);
    if (cached) return cached;
    const measured = evaluateSoloVsTier2(weaponId, runsPerEnemy, resolveItem);
    cache.set(weaponId, measured);
    return measured;
  };

  const inversions: string[] = [];
  for (const recipe of recipes) {
    const base = getSolo(recipe.baseEquipmentId);
    const result = getSolo(recipe.resultEquipmentId);
    const isWinRateDrop = result.winRate < base.winRate;
    const isTtkRegression =
      Math.abs(result.winRate - base.winRate) <= 0.02 &&
      result.winRate > 0 &&
      result.avgTicks > base.avgTicks;

    if (isWinRateDrop || isTtkRegression) {
      inversions.push(
        `${recipe.id} (${recipe.baseEquipmentId} -> ${recipe.resultEquipmentId}): ` +
          `WR ${(base.winRate * 100).toFixed(1)}% -> ${(result.winRate * 100).toFixed(1)}%, ` +
          `TTK ${base.avgTicks.toFixed(2)}t -> ${result.avgTicks.toFixed(2)}t`,
      );
    }
  }

  return inversions;
}

function find3SlotPveWinRateInversions(
  recipes: readonly CraftingRecipe[],
  buildSlots: (itemId: string) => readonly string[],
  resolveItem: ItemResolver = getCatalogItemById,
  runsPerEnemy = 20,
): string[] {
  const cache = new Map<string, SoloBenchmarkResult>();
  const getLoadout = (weaponId: string) => {
    const cached = cache.get(weaponId);
    if (cached) return cached;
    const measured = evaluateLoadoutVsTier2(
      buildSlots(weaponId),
      runsPerEnemy,
      resolveItem,
    );
    cache.set(weaponId, measured);
    return measured;
  };

  const inversions: string[] = [];
  for (const recipe of recipes) {
    const base = getLoadout(recipe.baseEquipmentId);
    const result = getLoadout(recipe.resultEquipmentId);
    if (result.winRate < base.winRate) {
      inversions.push(
        `${recipe.id} (${recipe.baseEquipmentId} -> ${recipe.resultEquipmentId}): ` +
          `WR ${(base.winRate * 100).toFixed(1)}% -> ${(result.winRate * 100).toFixed(1)}%, ` +
          `TTK ${base.avgTicks.toFixed(2)}t -> ${result.avgTicks.toFixed(2)}t`,
      );
    }
  }

  return inversions;
}

function evaluateSymmetric3SlotMatchup(
  baseId: string,
  resultId: string,
  buildSlots: (itemId: string) => readonly string[],
  alternatingPairs = 20,
  resolveItem: ItemResolver = getCatalogItemById,
): { resultWinRate: number; baseWinRate: number; drawRate: number } {
  let resultWins = 0;
  let baseWins = 0;
  let draws = 0;

  for (let pair = 0; pair < alternatingPairs; pair++) {
    const resultFirst = simulateBattle(
      [
        buildCombatant("result", "Result", buildSlots(resultId), resolveItem),
        buildCombatant("base", "Base", buildSlots(baseId), resolveItem),
      ],
      { random: createDeterministicRng(2000 + pair) },
    );
    if (resultFirst.result.winnerTeamId === "Result") resultWins++;
    else if (resultFirst.result.winnerTeamId === "Base") baseWins++;
    else draws++;

    const baseFirst = simulateBattle(
      [
        buildCombatant("base", "Base", buildSlots(baseId), resolveItem),
        buildCombatant("result", "Result", buildSlots(resultId), resolveItem),
      ],
      { random: createDeterministicRng(3000 + pair) },
    );
    if (baseFirst.result.winnerTeamId === "Result") resultWins++;
    else if (baseFirst.result.winnerTeamId === "Base") baseWins++;
    else draws++;
  }

  const totalMatches = alternatingPairs * 2;
  return {
    resultWinRate: resultWins / totalMatches,
    baseWinRate: baseWins / totalMatches,
    drawRate: draws / totalMatches,
  };
}

describe("조합 업그레이드 단조성 회귀 검증", () => {
  it("단품 T2 적 5종 기준 18개 전체 레시피에서 조합 효율 역전이 0건이다", () => {
    assert.equal(TIER2_ENEMIES.length, 5);
    const inversions = findSoloInversions(
      CRAFTING_RECIPES,
      getCatalogItemById,
      20,
    );
    assert.deepEqual(
      inversions,
      [],
      `단품 T2 적 5종 기준 조합 효율 역전 감지:\n${inversions.join("\n")}`,
    );
  });

  it("3슬롯 실전 대칭 1:1(선후공 교대 N=40)에서 18개 전체 레시피 결과물 승률이 50% 이상이다", () => {
    const genericLayouts: ReadonlyArray<{
      label: string;
      buildSlots: (itemId: string) => readonly string[];
    }> = [
      {
        label: "슬롯1(중앙)",
        buildSlots: (id) => ["wpn_primary", id, "mat-tape"],
      },
      {
        label: "슬롯0(선두)",
        buildSlots: (id) => [id, "wpn_primary", "mat-tape"],
      },
      {
        label: "슬롯0(초반재료)",
        buildSlots: (id) => [id, "mat-tape", "mat-wire"],
      },
    ];

    const failures: string[] = [];
    for (const layout of genericLayouts) {
      for (const recipe of CRAFTING_RECIPES) {
        const stats = evaluateSymmetric3SlotMatchup(
          recipe.baseEquipmentId,
          recipe.resultEquipmentId,
          layout.buildSlots,
          20,
        );
        const effectiveScore = stats.resultWinRate + stats.drawRate * 0.5;
        if (effectiveScore < 0.5 || stats.resultWinRate < stats.baseWinRate) {
          failures.push(
            `[${layout.label}] ${recipe.id} (${recipe.baseEquipmentId} -> ${recipe.resultEquipmentId}): ` +
              `score ${(effectiveScore * 100).toFixed(1)}% < 50.0% ` +
              `(result ${(stats.resultWinRate * 100).toFixed(1)}%, base ${(stats.baseWinRate * 100).toFixed(1)}%, draw ${(stats.drawRate * 100).toFixed(1)}%)`,
          );
        }
      }
    }

    const bluntStats = evaluateSymmetric3SlotMatchup(
      "eq-pub-t1",
      "eq-pub-t2b",
      (id) => ["hanlim-control-baton", id, "wpn_giant_slayer"],
      20,
    );
    const bluntScore = bluntStats.resultWinRate + bluntStats.drawRate * 0.5;
    if (bluntScore < 0.5 || bluntStats.resultWinRate < bluntStats.baseWinRate) {
      failures.push(
        `[BLUNT 전용] rcp-pub-2b (eq-pub-t1 -> eq-pub-t2b): ` +
          `score ${(bluntScore * 100).toFixed(1)}% < 50.0%`,
      );
    }

    assert.deepEqual(
      failures,
      [],
      `3슬롯 대칭 1:1 업그레이드 승률 하한(50%) 미달:\n${failures.join("\n")}`,
    );
  });

  it("3슬롯 초반 재료 배치([X, mat-tape, mat-wire]) T2 적 5종 기준 18개 전체 레시피에서 승률 역전이 0건이다", () => {
    assert.equal(TIER2_ENEMIES.length, 5);
    const inversions = find3SlotPveWinRateInversions(
      CRAFTING_RECIPES,
      (id) => [id, "mat-tape", "mat-wire"],
      getCatalogItemById,
      20,
    );
    assert.deepEqual(
      inversions,
      [],
      `3슬롯 초반 재료 배치 T2 적 5종 기준 승률 역전 감지:\n${inversions.join("\n")}`,
    );
  });

  it("보정된 장비의 기본 화력은 기존 상위 장비(eq-com-t2a) 상한을 초과하지 않는다", () => {
    const comT2a = getCatalogItemById("eq-com-t2a")!;
    const comT2aDps = comT2a.damage / comT2a.cooldownTicks;

    for (const id of [
      "eq-log-t1",
      "eq-pub-t1",
      "eq-pub-t2b",
      "eq-inf-t1",
      "eq-inf-t2b",
    ]) {
      const item = getCatalogItemById(id)!;
      const dps =
        item.damage / Math.max(1, item.cooldownTicks + item.castTicks);
      assert.ok(
        dps <= comT2aDps,
        `${id} DPS(${dps.toFixed(2)})가 eq-com-t2a 상한(${comT2aDps.toFixed(2)})을 초과했습니다.`,
      );
    }
  });

  it("인위적인 역전 수치가 주입되면 회귀 검증이 즉시 역전 레시피를 감지한다", () => {
    const invertedResolver: ItemResolver = (id) => {
      const item = getCatalogItemById(id);
      if (!item || id !== "eq-log-t1") return item;
      return {
        ...item,
        damage: 6,
        staminaCost: 16,
        cooldownTicks: 6,
      };
    };

    const rcpLog1 = getRecipeById("rcp-log-1")!;
    const soloInversions = findSoloInversions([rcpLog1], invertedResolver, 20);
    assert.equal(soloInversions.length, 1);
    assert.ok(soloInversions[0]?.includes("rcp-log-1"));

    const pve3SlotInversions = find3SlotPveWinRateInversions(
      [rcpLog1],
      (id) => [id, "mat-tape", "mat-wire"],
      invertedResolver,
      20,
    );
    assert.equal(pve3SlotInversions.length, 1);
    assert.ok(pve3SlotInversions[0]?.includes("rcp-log-1"));

    const pvpStats = evaluateSymmetric3SlotMatchup(
      rcpLog1.baseEquipmentId,
      rcpLog1.resultEquipmentId,
      (id) => [id, "wpn_primary", "mat-tape"],
      20,
      invertedResolver,
    );
    assert.ok(
      pvpStats.resultWinRate < 0.5,
      `인위적 역전 주입 시 승률이 50% 미만이어야 합니다 (실측: ${(pvpStats.resultWinRate * 100).toFixed(1)}%)`,
    );
  });

  it("2티어 제작 장비 12종은 ECHO·TAG(BLADE) 중복이 없고 T1 기믹 계보와 ALL_MELEE·ALL_RANGED·고유 피니셔를 충족한다", () => {
    const t2Items = CRAFTED_EQUIPMENTS.filter((item) =>
      /-t2[ab]$/.test(item.id),
    );
    assert.equal(t2Items.length, 12);

    const echoIds = t2Items
      .filter((item) => item.effect?.grantModifier?.kind === "ECHO")
      .map((item) => item.id);
    assert.deepEqual(echoIds, ["eq-log-t2a"]);

    const bladeTagIds = t2Items
      .filter(
        (item) =>
          item.effect?.target === "TAG" && item.effect?.targetTag === "BLADE",
      )
      .map((item) => item.id);
    assert.deepEqual(bladeTagIds, ["eq-log-t2b"]);

    const pubT2a = getCatalogItemById("eq-pub-t2a");
    const pubT2b = getCatalogItemById("eq-pub-t2b");
    assert.equal(pubT2a?.effect?.applyStatus?.status, "JAM");
    assert.equal(pubT2b?.effect?.applyStatus?.status, "JAM");

    const culT2a = getCatalogItemById("eq-cul-t2a");
    const culT2b = getCatalogItemById("eq-cul-t2b");
    assert.equal(culT2a?.effect?.triggerEveryNHits, 2);
    assert.equal(culT2b?.effect?.triggerEveryNHits, 2);

    const comT2b = getCatalogItemById("eq-com-t2b");
    assert.equal(comT2b?.effect?.target, "ALL_RANGED");
    assert.equal(comT2b?.effect?.reactive?.hasteTarget, "ALL_RANGED");
    assert.equal(culT2b?.effect?.target, "ALL_MELEE");

    const medT2a = getCatalogItemById("eq-med-t2a");
    const hasFinisher = (effect: CatalogWeaponMaster["effect"] | undefined) =>
      Boolean(
        effect?.reactive ||
        effect?.grantModifier ||
        effect?.detonate ||
        effect?.applyStatus,
      );
    assert.ok(hasFinisher(medT2a?.effect));
    assert.ok(hasFinisher(pubT2b?.effect));
  });
});

describe("제작 트리 아키타입 커버리지 및 메커니즘 발동 검증", () => {
  it("핵심 장비 26종이 6대 메커니즘 축을 2종 이상씩 100%(6/6) 커버하고 제작 장비 19종에 소환 2종 이상이 포함된다", () => {
    const coreEquipments = [
      ...BASE_EQUIPMENTS,
      ...CORPORATE_EQUIPMENTS,
      ...CRAFTED_EQUIPMENTS,
    ];
    assert.equal(coreEquipments.length, 26);
    assert.equal(CRAFTED_EQUIPMENTS.length, 19);
    assert.equal(CRAFTING_RECIPES.length, 19);

    const axisCounts = {
      positionSynergy: coreEquipments.filter((item) =>
        Boolean(item.effect.target),
      ).length,
      reactiveTrigger: coreEquipments.filter((item) =>
        Boolean(item.effect.reactive),
      ).length,
      tagScaling: coreEquipments.filter((item) => Boolean(item.effect.perTag))
        .length,
      slotModifier: coreEquipments.filter((item) =>
        Boolean(item.effect.grantModifier),
      ).length,
      statusDetonate: coreEquipments.filter((item) =>
        Boolean(item.effect.detonate),
      ).length,
      summon: coreEquipments.filter((item) => item.effect.type === "SUMMON")
        .length,
    };
    const coveredAxes = Object.values(axisCounts).filter((c) => c >= 2).length;
    assert.equal(
      coveredAxes,
      6,
      `핵심 장비 6대 메커니즘 축이 모두 2종 이상이어야 합니다: ${JSON.stringify(axisCounts)}`,
    );

    const craftedSummonCount = CRAFTED_EQUIPMENTS.filter(
      (item) => item.effect.type === "SUMMON",
    ).length;
    assert.ok(
      craftedSummonCount >= 2,
      `CRAFTED_EQUIPMENTS에 SUMMON 장비가 2종 이상 필요합니다 (현재: ${craftedSummonCount})`,
    );

    assert.ok(
      CRAFTED_EQUIPMENTS.some(
        (item) => item.effect.applyStatus?.status === "CORROSION",
      ),
      "CRAFTED_EQUIPMENTS에 CORROSION 부여 장비가 필요합니다.",
    );
    assert.ok(
      CRAFTED_EQUIPMENTS.some((item) => Boolean(item.effect.detonate)),
      "CRAFTED_EQUIPMENTS에 detonate 장비가 필요합니다.",
    );
    assert.ok(
      CRAFTED_EQUIPMENTS.some(
        (item) => item.effect.reactive?.on === "SHIELD_BREAK",
      ),
      "CRAFTED_EQUIPMENTS에 SHIELD_BREAK 반격 장비가 필요합니다.",
    );
    assert.ok(
      CRAFTED_EQUIPMENTS.some(
        (item) => item.effect.grantModifier?.kind === "INTERRUPT",
      ),
      "CRAFTED_EQUIPMENTS에 INTERRUPT 부여 장비가 필요합니다.",
    );
  });

  it("재설계된 제작 장비 5종은 동급 유니크 장비보다 보수적인 수치를 유지하며 T2 등급 및 요약 문자열을 제공한다", () => {
    const redesignedChecks: ReadonlyArray<readonly [string, string]> = [
      ["eq-log-t2b", "부식"],
      ["eq-cul-t2b", "기폭"],
      ["eq-inf-t2b", "소환"],
      ["eq-med-t2c", "소환"],
      ["eq-pub-t2b", "보호막파괴"],
      ["eq-pub-t2a", "시전방해"],
    ];

    for (const [id, expectedToken] of redesignedChecks) {
      const item = getCatalogItemById(id);
      assert.ok(item, `Missing item ${id}`);
      assert.equal(resolveItemVisualTier(item), "T2", `${id} visual tier`);
      assert.ok(item.description.length > 0, `${id} description`);
      const summary = formatSynergySummary(item.effect);
      assert.ok(summary, `${id} formatSynergySummary returned null`);
      assert.ok(
        summary.includes(expectedToken),
        `${id} summary "${summary}" should include "${expectedToken}"`,
      );
    }

    const standaloneById = new Map(
      STANDALONE_EQUIPMENTS.map((item) => [item.id, item]),
    );
    const culT2b = getCatalogItemById("eq-cul-t2b")!;
    const monoKatana = standaloneById.get("eq-mono-katana")!;
    assert.ok(
      culT2b.effect.detonate!.damagePerStack <=
        monoKatana.effect.detonate!.damagePerStack,
    );

    const infT2b = getCatalogItemById("eq-inf-t2b")!;
    const summonDrone = standaloneById.get("eq-summon-drone")!;
    const summonTurret = standaloneById.get("eq-summon-turret")!;
    assert.ok(infT2b.effect.summon!.hp <= summonDrone.effect.summon!.hp);
    assert.ok(
      infT2b.effect.summon!.damage <= summonDrone.effect.summon!.damage,
    );
    assert.ok(infT2b.effect.summon!.hp <= summonTurret.effect.summon!.hp);
    assert.ok(
      infT2b.effect.summon!.damage <= summonTurret.effect.summon!.damage,
    );

    const pubT2b = getCatalogItemById("eq-pub-t2b")!;
    const reactivePlate = standaloneById.get("eq-reactive-plate")!;
    assert.ok(
      pubT2b.effect.reactive!.damage! <= reactivePlate.effect.reactive!.damage!,
    );
    assert.ok(
      pubT2b.effect.reactive!.staminaRestore! <=
        reactivePlate.effect.reactive!.staminaRestore!,
    );
  });

  it("재설계된 제작 장비 조합으로 상태이상 기폭·소환·보호막 파괴 반격·시전 방해가 전투에서 정상 발동한다", () => {
    // 1. 상태이상 누적(eq-log-t2b CORROSION, eq-med-t2b OVERHEAT) -> 기폭(eq-cul-t2b)
    const detonateLog = simulateBattle(
      [
        buildCombatant("player", "Player", [
          "eq-log-t2b",
          "eq-med-t2b",
          "eq-cul-t2b",
        ]),
        {
          ...buildCombatant("dummy", "Enemy", ["wpn_dagger"]),
          hp: 300,
          maxHp: 300,
        },
      ],
      { random: () => 0.9, maxTicks: 20 },
    );
    const detonateEvents = detonateLog.timeline.flatMap((t) => t.events);
    assert.ok(
      detonateEvents.some(
        (e) => e.type === "STATUS_APPLY" && e.status === "CORROSION",
      ),
      "eq-log-t2b가 CORROSION을 부여해야 합니다.",
    );
    assert.ok(
      detonateEvents.some(
        (e) => e.type === "DETONATE" && e.actorId === "player" && e.damage > 0,
      ),
      "eq-cul-t2b가 누적된 상태이상을 기폭해야 합니다.",
    );

    // 2. 경량 전술 드론 소환(eq-inf-t2b) 및 배양 생체 군체 소환(eq-med-t2c)
    const summonLog = simulateBattle(
      [
        buildCombatant("player", "Player", [
          "eq-inf-t2b",
          "eq-med-t2c",
          "wpn_primary",
        ]),
        {
          ...buildCombatant("dummy", "Enemy", ["wpn_dagger"]),
          hp: 250,
          maxHp: 250,
        },
      ],
      { random: () => 0.9, maxTicks: 20 },
    );
    const summonEvents = summonLog.timeline.flatMap((t) => t.events);
    assert.ok(
      summonEvents.some(
        (e) =>
          e.type === "SUMMON" &&
          e.summonerId === "player" &&
          e.combatant.name === "경량 전술 드론",
      ),
      "eq-inf-t2b가 드론을 소환해야 합니다.",
    );
    assert.ok(
      summonEvents.some(
        (e) =>
          e.type === "SUMMON" &&
          e.summonerId === "player" &&
          e.combatant.name === "배양 생체 군체",
      ),
      "eq-med-t2c가 배양 생체 군체를 소환해야 합니다.",
    );
    assert.ok(
      summonEvents.some(
        (e) => e.type === "ATTACK" && e.actorId.startsWith("player:summon:"),
      ),
      "소환된 유닛이 공격 이벤트를 발생시켜야 합니다.",
    );

    // 3. 보호막 파괴 반격(eq-pub-t2b)
    const shieldBreakLog = simulateBattle(
      [
        {
          ...buildCombatant("player", "Player", ["eq-pub-t2b"]),
          hp: 250,
          maxHp: 250,
        },
        {
          ...buildCombatant("bruiser", "Enemy", [
            "wpn_primary",
            "wpn_primary",
            "eq-cul-t2a",
          ]),
          hp: 250,
          maxHp: 250,
        },
      ],
      { random: () => 0.9, maxTicks: 30 },
    );
    const shieldBreakEvents = shieldBreakLog.timeline.flatMap((t) => t.events);
    assert.ok(
      shieldBreakEvents.some(
        (e) =>
          e.type === "REACTIVE_PROC" &&
          e.actorId === "player" &&
          e.trigger === "SHIELD_BREAK",
      ),
      "eq-pub-t2b가 보호막 파괴 반격 이벤트를 발동해야 합니다.",
    );

    // 4. 시전 방해(eq-pub-t2a)
    const interruptLog = simulateBattle(
      [
        {
          ...buildCombatant("player", "Player", ["eq-pub-t2a", "wpn_dagger"]),
          hp: 250,
          maxHp: 250,
        },
        {
          ...buildCombatant("caster", "Enemy", [
            "wpn_giant_slayer",
            "wpn_sniper",
          ]),
          hp: 250,
          maxHp: 250,
        },
      ],
      { random: () => 0.9, maxTicks: 30 },
    );
    const interruptEvents = interruptLog.timeline.flatMap((t) => t.events);
    assert.ok(
      interruptEvents.some(
        (e) =>
          e.type === "CAST_CANCEL" &&
          e.actorId === "caster" &&
          e.reason === "INTERRUPT",
      ),
      "eq-pub-t2a가 부여한 시전 방해로 적 시전을 끊어야 합니다.",
    );
  });
});
