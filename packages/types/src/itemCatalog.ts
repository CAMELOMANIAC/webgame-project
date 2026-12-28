import type {
  ConsumableEffect,
  ItemKind,
  ReactiveTriggerEvent,
  SlotModifier,
  StatusId,
  SynergyTargetRule,
  TargetingStrategy,
  WeaponData,
  WeaponEffect,
  WeaponTag,
} from "./index";
import type { CraftTag } from "./craftTags";
import { STAT_LABELS } from "./statLabels";

export const WEAPON_TAG_LABELS: Record<WeaponTag, string> = {
  MELEE: "근접",
  RANGED: "원거리",
  BLADE: "도검",
  FIREARM: "총기",
  BLUNT: "타격",
  TECH: "기계",
  BIO: "생체",
  CHEM: "화학",
  ARMOR: "방호",
};

export interface CatalogWeaponMaster {
  id: string;
  name: string;
  aliases?: string[];
  damage: number;
  staminaCost: number;
  cooldownTicks: number;
  castTicks: number;
  weight: number;
  value: number;
  description: string;
  iconKey: string;
  strategy?: TargetingStrategy;
  tags: WeaponTag[];
  /** 조합 슬롯 판정용 재료 태그 (재료 전용) */
  craftTags?: readonly CraftTag[];
  effect: WeaponEffect;
}

function makeEquipment(
  input: Omit<CatalogWeaponMaster, "effect"> & {
    effect?: Omit<WeaponEffect, "itemKind" | "tags">;
  },
): CatalogWeaponMaster {
  return {
    ...input,
    effect: {
      ...(input.effect ?? {}),
      tags: [...input.tags],
      itemKind: "EQUIPMENT",
    },
  };
}

function makeMaterial(
  input: Omit<CatalogWeaponMaster, "effect" | "iconKey" | "castTicks"> & {
    iconKey?: string;
    castTicks?: number;
    effect: Omit<WeaponEffect, "itemKind" | "tags">;
  },
): CatalogWeaponMaster {
  const tags: WeaponTag[] =
    input.damage > 0 &&
    !input.tags.includes("MELEE") &&
    !input.tags.includes("RANGED")
      ? ["MELEE", ...input.tags]
      : [...input.tags];
  return {
    ...input,
    tags,
    castTicks: input.castTicks ?? 0,
    iconKey: input.iconKey ?? "MATERIAL",
    effect: {
      ...input.effect,
      tags: [...tags],
      itemKind: "MATERIAL",
    },
  };
}

function makeConsumable(input: {
  id: string;
  name: string;
  weight: number;
  value: number;
  description: string;
  iconKey?: string;
  tags?: WeaponTag[];
  consumable: ConsumableEffect;
}): CatalogWeaponMaster {
  const tags = input.tags ?? [];
  return {
    id: input.id,
    name: input.name,
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 1,
    castTicks: 0,
    weight: input.weight,
    value: input.value,
    description: input.description,
    iconKey:
      input.iconKey ??
      (input.consumable.category === "FOOD" ? "FOOD" : "MEDICAL"),
    tags,
    effect: {
      type: "CONSUMABLE",
      itemKind: "CONSUMABLE",
      tags: [...tags],
      consumable: input.consumable,
    },
  };
}

/** 기본 장비 5종 */
export const BASE_EQUIPMENTS: readonly CatalogWeaponMaster[] = [
  makeEquipment({
    id: "wpn_primary",
    name: "표준 도검",
    aliases: ["Primary Sword", "primary"],
    damage: 12,
    staminaCost: 16,
    cooldownTicks: 5,
    castTicks: 0,
    weight: 5,
    value: 100,
    description:
      "균형 잡힌 표준 도검. 3회 타격마다 보호막(+2)을 얻고 다음 슬롯의 피해를 +3 강화합니다.",
    iconKey: "SWORD",
    tags: ["MELEE", "BLADE"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      damageBonus: 3,
      shieldGain: 2,
      triggerEveryNHits: 3,
    },
  }),
  makeEquipment({
    id: "wpn_dagger",
    name: "전술 단검",
    aliases: ["Secondary Dagger", "Dagger", "secondary"],
    damage: 8,
    staminaCost: 10,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 3,
    value: 50,
    description:
      "가볍고 빠르게 휘두를 수 있는 보조 단검. 3회 타격마다 다음 슬롯을 1틱 가속합니다.",
    iconKey: "DAGGER",
    tags: ["MELEE", "BLADE"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      hasteTicks: 1,
      triggerEveryNHits: 3,
    },
  }),
  makeEquipment({
    id: "wpn_lifesaver",
    name: "응급 생체 팩",
    aliases: ["Life-saver"],
    damage: 0,
    staminaCost: 28,
    cooldownTicks: 0,
    castTicks: 0,
    weight: 2,
    value: 110,
    description: "체력이 절반 이하로 떨어지면 응급 회복을 발동합니다.",
    iconKey: "HEAL",
    tags: ["MELEE", "BIO"],
    effect: {
      type: "HEAL",
      amount: 50,
      hpThreshold: 0.5,
      oncePerBattle: true,
    },
  }),
  makeEquipment({
    id: "wpn_sniper",
    name: "편도 티켓 발권기",
    aliases: ["정밀 저격 소총", "Sniper Rifle"],
    damage: 26,
    staminaCost: 22,
    cooldownTicks: 6,
    castTicks: 2,
    weight: 15,
    value: 180,
    description:
      "긴 조준을 거쳐 원거리에서 체력이 낮은 적에게 방어막을 50% 관통하는 일격(치명타 +20%)을 가합니다.",
    iconKey: "RIFLE",
    strategy: "WEAKEST",
    tags: ["RANGED", "FIREARM"],
    effect: {
      shieldPierce: 0.5,
      critChanceBonus: 0.2,
    },
  }),
  makeEquipment({
    id: "wpn_giant_slayer",
    name: "뚝배기 분쇄기",
    aliases: ["중량 파쇄 해머", "Giant Slayer"],
    damage: 24,
    staminaCost: 26,
    cooldownTicks: 6,
    castTicks: 2,
    weight: 10,
    value: 150,
    description:
      "체력이 높은 대상을 우선 노려 방어막을 50% 관통하며 치명타(+20%)로 내려찍는 육중한 파쇄 해머입니다.",
    iconKey: "AXE",
    strategy: "STRONGEST",
    tags: ["MELEE", "BLUNT"],
    effect: {
      shieldPierce: 0.5,
      critChanceBonus: 0.2,
    },
  }),
];

/** 한림그룹 제식 장비 2종 */
export const CORPORATE_EQUIPMENTS: readonly CatalogWeaponMaster[] = [
  makeEquipment({
    id: "hanlim-relief-carbine",
    name: "기업 구호용 카빈",
    damage: 14,
    staminaCost: 16,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 3,
    value: 95,
    description:
      "기업 구호 부서에서 지급하는 경량 카빈. 2회 타격마다 다음 슬롯의 치명타 확률을 +15% 높입니다.",
    iconKey: "RIFLE",
    tags: ["RANGED", "FIREARM"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      critChanceBonus: 0.15,
      triggerEveryNHits: 2,
    },
  }),
  makeEquipment({
    id: "hanlim-control-baton",
    name: "기업 제식 충격봉",
    aliases: ["제식 충격봉"],
    damage: 6,
    staminaCost: 12,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 2,
    value: 75,
    description:
      "타격과 동시에 소량의 보호막을 전개하는 기업 제식 충격봉. 보호막이 파괴되면 스태미나 +6을 회복하고 자신의 쿨다운을 1틱 단축합니다.",
    iconKey: "STAFF",
    tags: ["MELEE", "BLUNT", "TECH"],
    effect: {
      type: "SHIELD",
      shieldGain: 4,
      reactive: {
        on: "SHIELD_BREAK",
        staminaRestore: 6,
        selfHasteTicks: 1,
      },
    },
  }),
];

/** 16종 조합 재료 단일 원본 (모든 재료는 장착 가능하며 비소모형 전투 효과를 가짐) */
export const CRAFTING_MATERIALS: readonly CatalogWeaponMaster[] = [
  // 생활·주거 (4종)
  makeMaterial({
    id: "mat-tape",
    name: "고강도 테이프",
    damage: 0,
    staminaCost: 10,
    cooldownTicks: 8,
    weight: 1,
    value: 15,
    description:
      "장비 결속용 산업 테이프. 보호막(+6)을 얻고 결속된 다음 슬롯 발동 시 추가 보호막(+3)을 부여합니다.",
    tags: ["ARMOR"],
    craftTags: ["BIND"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      shieldGain: 6,
      shieldBonus: 3,
    },
  }),
  makeMaterial({
    id: "mat-wire",
    name: "구리 배선",
    damage: 2,
    staminaCost: 7,
    cooldownTicks: 7,
    weight: 1,
    value: 18,
    description:
      "전도율이 높은 피복 배선. 전기 충격과 함께 다음 슬롯을 가속합니다.",
    tags: ["TECH"],
    craftTags: ["CONDUCT"],
    effect: { type: "SYNERGY", target: "NEXT", hasteTicks: 1 },
  }),
  makeMaterial({
    id: "mat-lighter",
    name: "휴대용 라이터",
    damage: 5,
    staminaCost: 10,
    cooldownTicks: 8,
    weight: 1,
    value: 16,
    description:
      "점화 및 열원 공급 장치. 적에게 과열(+2)을 부여하고 다음 슬롯 피해를 강화합니다.",
    tags: ["CHEM"],
    craftTags: ["IGNITE"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      damageBonus: 3,
      applyStatus: { status: "OVERHEAT", stacks: 2 },
    },
  }),
  makeMaterial({
    id: "mat-electrolyte",
    name: "전해질 팩",
    damage: 0,
    staminaCost: 7,
    cooldownTicks: 8,
    weight: 1,
    value: 20,
    description:
      "생체 안정 및 냉각용 전해질. 체력과 스태미나를 소량 회복합니다.",
    iconKey: "HEAL",
    tags: ["BIO"],
    craftTags: ["CONDUCT"],
    effect: {
      type: "HEAL",
      amount: 6,
      hpThreshold: 0.95,
      oncePerBattle: false,
      staminaRestore: 6,
    },
  }),
  // 상업·전자 (4종)
  makeMaterial({
    id: "mat-lens",
    name: "광학 렌즈",
    damage: 0,
    staminaCost: 10,
    cooldownTicks: 7,
    weight: 1,
    value: 32,
    description:
      "정밀 조준용 다중 코팅 렌즈. 다음 슬롯의 치명타 확률을 높입니다.",
    iconKey: "TARGET",
    tags: ["RANGED", "TECH", "FIREARM"],
    craftTags: ["OPTIC"],
    effect: { type: "SYNERGY", target: "NEXT", critChanceBonus: 0.15 },
  }),
  makeMaterial({
    id: "mat-relay",
    name: "고속 릴레이 칩",
    damage: 0,
    staminaCost: 10,
    cooldownTicks: 7,
    weight: 1,
    value: 38,
    description: "신호 지연 단축용 고속 스위치. 양옆 슬롯의 쿨다운을 줄입니다.",
    tags: ["RANGED", "TECH"],
    craftTags: ["CONDUCT", "OPTIC"],
    effect: { type: "SYNERGY", target: "ADJACENT", hasteTicks: 1 },
  }),
  makeMaterial({
    id: "mat-battery",
    name: "리튬 배터리",
    damage: 3,
    staminaCost: 0,
    cooldownTicks: 7,
    weight: 2,
    value: 35,
    description:
      "고밀도 휴대 전력 셀. 소모 없이 방전 타격과 함께 스태미나를 공급합니다.",
    tags: ["TECH"],
    craftTags: ["CONDUCT"],
    effect: { type: "SYNERGY", staminaRestore: 10 },
  }),
  makeMaterial({
    id: "mat-ceramic",
    name: "방열 세라믹 판",
    damage: 0,
    staminaCost: 13,
    cooldownTicks: 9,
    weight: 2,
    value: 34,
    description:
      "과열 억제용 세라믹 방열판. 보호막(+9)을 얻고 장착한 [ARMOR] 태그 장비 수마다 보호막을 +2 추가합니다.",
    tags: ["ARMOR", "TECH"],
    craftTags: ["GUARD"],
    effect: {
      type: "SHIELD",
      shieldGain: 9,
      perTag: { tag: "ARMOR", shieldGain: 2 },
    },
  }),
  // 의료·생체 (4종)
  makeMaterial({
    id: "mat-biogel",
    name: "멸균 생체 젤",
    damage: 0,
    staminaCost: 16,
    cooldownTicks: 9,
    weight: 1,
    value: 42,
    description:
      "응급 조직 재생을 돕는 생체 젤. 체력이 감소했을 때 꾸준히 회복합니다.",
    iconKey: "HEAL",
    tags: ["BIO"],
    craftTags: ["BIO"],
    effect: {
      type: "HEAL",
      amount: 14,
      hpThreshold: 0.9,
      oncePerBattle: false,
    },
  }),
  makeMaterial({
    id: "mat-stimulant",
    name: "신경 자극제",
    damage: 0,
    staminaCost: 13,
    cooldownTicks: 7,
    weight: 1,
    value: 55,
    description:
      "반사 속도를 끌어올리는 약물. 스태미나를 보충하고 다음 슬롯을 가속·강화합니다.",
    iconKey: "HEAL",
    tags: ["BIO", "CHEM"],
    craftTags: ["PHARMA", "BIO"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      hasteTicks: 1,
      damageBonus: 4,
      staminaRestore: 8,
    },
  }),
  makeMaterial({
    id: "mat-anticoagulant",
    name: "항응고 용액",
    damage: 8,
    staminaCost: 13,
    cooldownTicks: 8,
    weight: 1,
    value: 48,
    description:
      "화학적 부식을 유지하는 특수 용액. 투척 피해 후 모든 [BLADE] 장비를 강화합니다.",
    tags: ["RANGED", "CHEM", "BIO"],
    craftTags: ["PHARMA", "BIO"],
    effect: {
      type: "SYNERGY",
      target: "TAG",
      targetTag: "BLADE",
      damageBonus: 4,
    },
  }),
  makeMaterial({
    id: "mat-nanosuture",
    name: "나노 봉합사",
    damage: 4,
    staminaCost: 13,
    cooldownTicks: 8,
    weight: 1,
    value: 60,
    description:
      "미세 봉합 및 내구 보강 섬유. 절단 피해와 함께 체력 회복과 보호막을 부여합니다.",
    tags: ["BIO", "ARMOR", "BLADE"],
    craftTags: ["HIGH_STRENGTH", "BIND"],
    effect: {
      type: "HEAL",
      amount: 6,
      hpThreshold: 0.95,
      oncePerBattle: false,
      shieldGain: 6,
    },
  }),
  // 산업·기반 외곽 (4종)
  makeMaterial({
    id: "mat-titanium",
    name: "경량 티타늄 프레임",
    damage: 7,
    staminaCost: 13,
    cooldownTicks: 8,
    weight: 2,
    value: 70,
    description:
      "초경량 고강도 합금 골격. 타격과 보호막(+8) 전개를 동시에 수행하며, 보호막이 파괴되면 스태미나 +5를 회복합니다.",
    tags: ["BLUNT", "ARMOR"],
    craftTags: ["HIGH_STRENGTH", "GUARD"],
    effect: {
      type: "SHIELD",
      shieldGain: 8,
      reactive: { on: "SHIELD_BREAK", staminaRestore: 5 },
    },
  }),
  makeMaterial({
    id: "mat-solenoid",
    name: "고압 솔레노이드",
    damage: 8,
    staminaCost: 16,
    cooldownTicks: 7,
    weight: 2,
    value: 85,
    description:
      "자기 가속 코일 부품. 강한 충격과 함께 다음 슬롯의 위력을 높입니다.",
    tags: ["TECH", "BLUNT"],
    craftTags: ["HIGH_OUTPUT", "CONDUCT"],
    effect: { type: "SYNERGY", target: "NEXT", damageBonus: 6 },
  }),
  makeMaterial({
    id: "mat-fuel",
    name: "특수 산업용 연료",
    damage: 10,
    staminaCost: 16,
    cooldownTicks: 8,
    weight: 2,
    value: 80,
    description:
      "고출력 순환용 정제 연료. 투척 화염 피해와 함께 모든 [TECH] 슬롯을 강화합니다.",
    tags: ["RANGED", "CHEM"],
    craftTags: ["HIGH_OUTPUT", "IGNITE"],
    effect: {
      type: "SYNERGY",
      target: "TAG",
      targetTag: "TECH",
      damageBonus: 5,
    },
  }),
  makeMaterial({
    id: "mat-core",
    name: "차폐 동력 코어",
    damage: 5,
    staminaCost: 16,
    cooldownTicks: 8,
    weight: 3,
    value: 120,
    description:
      "다중우주 잔류 에너지 차폐 코어. 보호막 전개와 양옆 슬롯 가속을 동시에 수행합니다.",
    tags: ["TECH", "ARMOR"],
    craftTags: ["HIGH_OUTPUT", "GUARD"],
    effect: {
      type: "SYNERGY",
      target: "ADJACENT",
      hasteTicks: 1,
      shieldGain: 12,
    },
  }),
];

/** 6개 카테고리별 1차(1종) -> 2차(2갈래) 조합 장비 18종 */
export const CRAFTED_EQUIPMENTS: readonly CatalogWeaponMaster[] = [
  // 1. LOGISTICS (물류)
  makeEquipment({
    id: "eq-log-t1",
    name: "개조 전술 단검",
    damage: 9,
    staminaCost: 10,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 2,
    value: 190,
    description: "빠르게 베며 다음 슬롯의 쿨다운을 단축시키는 경량 단검.",
    iconKey: "DAGGER",
    tags: ["MELEE", "BLADE"],
    effect: { type: "SYNERGY", target: "NEXT", hasteTicks: 1 },
  }),
  makeEquipment({
    id: "eq-log-t2a",
    name: "초경량 연쇄 단검",
    damage: 15,
    staminaCost: 10,
    cooldownTicks: 5,
    castTicks: 0,
    weight: 1,
    value: 420,
    description:
      "빠른 연타마다 보호막(+4)을 얻고 다음 슬롯을 가속·강화하며 다음 공격에 75% 위력의 추가 타격(이중 발동)을 부여합니다.",
    iconKey: "DAGGER",
    tags: ["MELEE", "BLADE", "TECH"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      hasteTicks: 2,
      damageBonus: 2,
      shieldGain: 4,
      grantModifier: { kind: "ECHO", powerRatio: 0.75 },
    },
  }),
  makeEquipment({
    id: "eq-log-t2b",
    name: "강습 타격 단검",
    damage: 16,
    staminaCost: 13,
    cooldownTicks: 5,
    castTicks: 0,
    weight: 2,
    value: 440,
    description:
      "보호막(+3)을 얻고 적에게 부식(+2)을 부여하며 체력 60% 이하 적에게 잃은 체력 비례 처형 피해(최대 +14)를 가하고, 모든 [BLADE] 슬롯을 강화하며 장착된 [BLADE] 수만큼 위력이 증가합니다.",
    iconKey: "DAGGER",
    tags: ["MELEE", "BLADE", "CHEM"],
    effect: {
      type: "SYNERGY",
      target: "TAG",
      targetTag: "BLADE",
      damageBonus: 3,
      shieldGain: 3,
      applyStatus: { status: "CORROSION", stacks: 2 },
      executeScaling: {
        missingHpDamageMultiplier: 0.4,
        hpThreshold: 0.6,
        maxBonusDamage: 14,
      },
      perTag: { tag: "BLADE", damageBonus: 2 },
    },
  }),

  // 2. COMMERCIAL (상업)
  makeEquipment({
    id: "eq-com-t1",
    name: "광학 조준 카빈",
    damage: 14,
    staminaCost: 11,
    cooldownTicks: 3,
    castTicks: 0,
    weight: 3,
    value: 210,
    description: "빠른 원거리 연사와 함께 다음 슬롯의 치명타 확률을 높입니다.",
    iconKey: "RIFLE",
    tags: ["RANGED", "FIREARM", "TECH"],
    effect: { type: "SYNERGY", target: "NEXT", critChanceBonus: 0.25 },
  }),
  makeEquipment({
    id: "eq-com-t2a",
    name: "전술 마킹 카빈",
    damage: 15,
    staminaCost: 16,
    cooldownTicks: 3,
    castTicks: 0,
    weight: 3,
    value: 490,
    description:
      "장착된 [FIREARM] 수만큼 위력이 크게 증가하며, 모든 [FIREARM] 장비에 피해·치명타와 다음 공격 방어막 75% 관통을 부여합니다. 자신 치명타 적중 시 재사용 -1틱과 스태미나(+4)를 얻습니다.",
    iconKey: "RIFLE",
    tags: ["RANGED", "FIREARM", "TECH"],
    effect: {
      type: "SYNERGY",
      target: "TAG",
      targetTag: "FIREARM",
      damageBonus: 8,
      critChanceBonus: 0.25,
      grantModifier: { kind: "SHIELD_PIERCE", ratio: 0.75 },
      reactive: {
        on: "ON_SELF_CRIT",
        every: 1,
        selfHasteTicks: 1,
        staminaRestore: 4,
      },
      perTag: { tag: "FIREARM", damageBonus: 3 },
    },
  }),
  makeEquipment({
    id: "eq-com-t2b",
    name: "양단 조준경 카빈",
    damage: 18,
    staminaCost: 16,
    cooldownTicks: 3,
    castTicks: 0,
    weight: 3,
    value: 470,
    description:
      "보호막(+3)을 얻고 발동마다 위력이 누적(+1, 최대 4중첩)되며 모든 원거리 슬롯(ALL_RANGED)을 가속·강화하고 치명타 확률을 높입니다. 아군 치명타 적중 시 모든 원거리 슬롯을 1틱 추가 가속합니다.",
    iconKey: "RIFLE",
    tags: ["RANGED", "FIREARM"],
    effect: {
      type: "SYNERGY",
      target: "ALL_RANGED",
      hasteTicks: 2,
      damageBonus: 4,
      critChanceBonus: 0.25,
      shieldGain: 3,
      rampPerTrigger: {
        damageBonus: 1,
        maxStacks: 4,
        maxBonus: 4,
      },
      reactive: {
        on: "ALLY_CRIT",
        hasteTarget: "ALL_RANGED",
        hasteTicks: 1,
      },
    },
  }),

  // 3. PUBLIC (공공)
  makeEquipment({
    id: "eq-pub-t1",
    name: "고압 충격봉",
    damage: 10,
    staminaCost: 12,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 2,
    value: 180,
    description:
      "적에게 재밍(+1)을 걸어 쿨다운을 지연시키고 보호막·스태미나를 확보하며 이전 슬롯을 가속합니다.",
    iconKey: "STAFF",
    tags: ["MELEE", "BLUNT", "TECH"],
    effect: {
      type: "SYNERGY",
      target: "PREV",
      hasteTicks: 1,
      staminaRestore: 5,
      shieldGain: 5,
      applyStatus: { status: "JAM", stacks: 1 },
    },
  }),
  makeEquipment({
    id: "eq-pub-t2a",
    name: "과충전 순환봉",
    damage: 13,
    staminaCost: 15,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 2,
    value: 430,
    description:
      "적에게 재밍(+1)을 걸어 쿨다운을 지연시키고 보호막 전개·스태미나 회수와 함께 양옆 슬롯을 1틱 가속하며 다음 공격에 시전 방해(+6 피해)를 부여합니다.",
    iconKey: "STAFF",
    tags: ["MELEE", "BLUNT", "TECH", "CHEM"],
    effect: {
      type: "SYNERGY",
      target: "ADJACENT",
      hasteTicks: 1,
      staminaRestore: 9,
      shieldGain: 7,
      grantModifier: { kind: "INTERRUPT", bonusDamage: 6 },
      applyStatus: { status: "JAM", stacks: 1 },
    },
  }),
  makeEquipment({
    id: "eq-pub-t2b",
    name: "진압용 방전 해머",
    damage: 13,
    staminaCost: 16,
    cooldownTicks: 5,
    castTicks: 0,
    weight: 4,
    value: 460,
    description:
      "현재 보호막의 25%(최대 +10)만큼 추가 피해를 입히고 적에게 재밍(+1)을 걸며 보호막([ARMOR]당 추가)과 스태미나를 확보하고 모든 [BLUNT] 무기의 치명타를 높입니다. 내 보호막이 파괴되면 반격 피해(4)와 스태미나(+4)을 얻습니다.",
    iconKey: "AXE",
    tags: ["MELEE", "BLUNT", "ARMOR"],
    effect: {
      type: "SYNERGY",
      target: "TAG",
      targetTag: "BLUNT",
      critChanceBonus: 0.2,
      staminaRestore: 7,
      shieldGain: 6,
      shieldDamageRatio: 0.25,
      shieldDamageMaxBonus: 10,
      applyStatus: { status: "JAM", stacks: 1 },
      reactive: {
        on: "SHIELD_BREAK",
        damage: 4,
        staminaRestore: 4,
      },
      perTag: { tag: "ARMOR", shieldGain: 1 },
    },
  }),

  // 4. INFRA (기반)
  makeEquipment({
    id: "eq-inf-t1",
    name: "가속 릴레이 코일",
    damage: 11,
    staminaCost: 11,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 2,
    value: 200,
    description: "전격 피해와 함께 양옆 슬롯의 재사용 대기를 줄이는 보조 코일.",
    iconKey: "STAFF",
    tags: ["RANGED", "TECH"],
    effect: { type: "SYNERGY", target: "ADJACENT", hasteTicks: 2 },
  }),
  makeEquipment({
    id: "eq-inf-t2a",
    name: "초전도 공명 코어",
    damage: 9,
    staminaCost: 14,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 2,
    value: 550,
    description:
      "발동마다 위력이 누적(+2, 최대 5중첩)되며 인접 양옆 장비를 가속·증폭합니다. 인접 슬롯이 3회 발동할 때마다 자동 공명 방전(피해 6 + 인접 가속 1t)을 일으킵니다.",
    iconKey: "STAFF",
    tags: ["RANGED", "TECH", "ARMOR"],
    effect: {
      type: "SYNERGY",
      target: "ADJACENT",
      hasteTicks: 1,
      damageBonus: 4,
      shieldBonus: 3,
      rampPerTrigger: {
        damageBonus: 2,
        maxStacks: 5,
        maxBonus: 10,
      },
      reactive: {
        on: "ADJACENT_USE",
        every: 3,
        damage: 6,
        hasteTarget: "ADJACENT",
        hasteTicks: 1,
      },
    },
  }),
  makeEquipment({
    id: "eq-inf-t2b",
    name: "양극 과부하 증폭기",
    damage: 10,
    staminaCost: 14,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 3,
    value: 560,
    description:
      "경량 전술 드론을 소환(최대 2기, 소환 시 본체 보호막 +6)해 원거리 화력을 지원하고 양옆 슬롯을 2틱 가속합니다.",
    iconKey: "STAFF",
    tags: ["RANGED", "TECH"],
    effect: {
      type: "SUMMON",
      target: "ADJACENT",
      hasteTicks: 2,
      summon: {
        id: "summon-tactical-drone",
        name: "경량 전술 드론",
        hp: 18,
        damage: 5,
        cooldownTicks: 3,
        tags: ["RANGED", "TECH"],
        count: 1,
        maxActive: 2,
        shieldOnSummon: 6,
        aggroWeight: 0.8,
      },
    },
  }),

  // 5. MEDICAL (의료)
  makeEquipment({
    id: "eq-med-t1",
    name: "생체 자극 주입기",
    damage: 0,
    staminaCost: 22,
    cooldownTicks: 6,
    castTicks: 0,
    weight: 2,
    value: 240,
    description:
      "체력이 80% 이하일 때 체력과 스태미나를 함께 회복하고 다른 장착 슬롯을 가속·강화하는 지속형 주입기.",
    iconKey: "HEAL",
    tags: ["MELEE", "BIO"],
    effect: {
      type: "HEAL",
      amount: 32,
      hpThreshold: 0.8,
      oncePerBattle: false,
      staminaRestore: 12,
      target: "ALL_OTHER",
      hasteTicks: 1,
      damageBonus: 3,
    },
  }),
  makeEquipment({
    id: "eq-med-t2a",
    name: "아드레날린 주입기",
    damage: 0,
    staminaCost: 19,
    cooldownTicks: 6,
    castTicks: 0,
    weight: 2,
    value: 520,
    description:
      "체력이 85% 이하일 때 회복(30+[BIO]당 4)·보호막(+8)·스태미나(+10)를 보충하고 다른 모든 장착 슬롯을 1틱 가속·피해(+4)·치명타(+10%) 강화하며, 보호막이 파괴되면 긴급 자가 가속(1틱)과 보호막(+3)을 복구합니다.",
    iconKey: "HEAL",
    tags: ["MELEE", "BIO", "ARMOR"],
    effect: {
      type: "HEAL",
      amount: 30,
      hpThreshold: 0.85,
      oncePerBattle: false,
      staminaRestore: 10,
      shieldGain: 8,
      target: "ALL_OTHER",
      hasteTicks: 1,
      damageBonus: 4,
      critChanceBonus: 0.1,
      reactive: {
        on: "SHIELD_BREAK",
        selfHasteTicks: 1,
        shieldGain: 3,
      },
      perTag: {
        tag: "BIO",
        healAmount: 4,
      },
    },
  }),
  makeEquipment({
    id: "eq-med-t2b",
    name: "신경 과활성 주사기",
    damage: 13,
    staminaCost: 16,
    cooldownTicks: 4,
    castTicks: 0,
    weight: 2,
    value: 510,
    description:
      "자가 회복과 적 과열(+2) 부여 후 다음 슬롯을 강하게 가속·강화합니다.",
    iconKey: "HEAL",
    tags: ["MELEE", "BIO", "CHEM"],
    effect: {
      type: "HEAL",
      amount: 15,
      hpThreshold: 0.9,
      oncePerBattle: false,
      target: "NEXT",
      damageBonus: 8,
      hasteTicks: 2,
      applyStatus: { status: "OVERHEAT", stacks: 2 },
    },
  }),
  makeEquipment({
    id: "eq-med-t2c",
    name: "생체 군체 배양기",
    damage: 8,
    staminaCost: 16,
    cooldownTicks: 5,
    castTicks: 0,
    weight: 3,
    value: 530,
    description:
      "배양 생체 군체(체력 18·피해 5·2틱)를 소환(최대 2기)하고 적에게 부식(+2)을 부여하며 [BIO] 태그당 체력(+15) 회복·보호막(+8)·스태미나(+10) 확보와 함께 다른 모든 슬롯을 1틱 가속·피해(+3) 강화합니다.",
    iconKey: "HEAL",
    tags: ["MELEE", "BIO", "CHEM"],
    effect: {
      type: "SUMMON",
      target: "ALL_OTHER",
      hasteTicks: 1,
      damageBonus: 3,
      shieldGain: 8,
      staminaRestore: 10,
      applyStatus: { status: "CORROSION", stacks: 2 },
      perTag: {
        tag: "BIO",
        healAmount: 15,
      },
      summon: {
        id: "summon-bio-hive",
        name: "배양 생체 군체",
        hp: 18,
        damage: 5,
        cooldownTicks: 2,
        tags: ["MELEE", "BIO"],
        count: 1,
        maxActive: 2,
        aggroWeight: 0.7,
      },
    },
  }),

  // 6. CULTURAL (문화)
  makeEquipment({
    id: "eq-cul-t1",
    name: "공명 블레이드",
    damage: 15,
    staminaCost: 18,
    cooldownTicks: 6,
    castTicks: 0,
    weight: 4,
    value: 225,
    description:
      "2회 타격마다 추가 피해(+2)와 보호막을 얻고 다음 슬롯을 강화합니다.",
    iconKey: "SWORD",
    tags: ["MELEE", "BLADE", "ARMOR"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      damageBonus: 8,
      shieldGain: 8,
      triggerEveryNHits: 2,
      nthHitBonus: { bonusDamage: 2 },
    },
  }),
  makeEquipment({
    id: "eq-cul-t2a",
    name: "파동 공명검",
    damage: 16,
    staminaCost: 17,
    cooldownTicks: 5,
    castTicks: 0,
    weight: 4,
    value: 540,
    description:
      "2회 타격마다 1.25배 위력으로 공격하며 적의 상태이상(부식·과열·재밍)을 기폭(스택당 6 피해)하고, 보호막(+10)을 얻으며 양옆 슬롯을 가속·강화하고 보호막 보너스를 부여합니다.",
    iconKey: "SWORD",
    tags: ["MELEE", "BLADE", "TECH"],
    effect: {
      type: "SYNERGY",
      target: "ADJACENT",
      damageBonus: 10,
      hasteTicks: 2,
      shieldBonus: 3,
      shieldGain: 10,
      triggerEveryNHits: 2,
      nthHitBonus: { damageMultiplier: 1.25 },
      detonate: {
        statuses: ["CORROSION", "OVERHEAT", "JAM"],
        damagePerStack: 6,
      },
    },
  }),
  makeEquipment({
    id: "eq-cul-t2b",
    name: "전술 지휘군도",
    damage: 15,
    staminaCost: 17,
    cooldownTicks: 5,
    castTicks: 0,
    weight: 4,
    value: 500,
    description:
      "2회 타격마다 추가 피해(+6)와 함께 적의 부식·과열 스택을 기폭(스택당 4 피해)하고, 보호막(+7)을 얻으며 모든 근접 슬롯(ALL_MELEE)을 가속·강화하고 보호막 보너스를 부여합니다.",
    iconKey: "SWORD",
    tags: ["MELEE", "BLADE", "CHEM"],
    effect: {
      type: "SYNERGY",
      target: "ALL_MELEE",
      damageBonus: 9,
      hasteTicks: 2,
      shieldBonus: 6,
      shieldGain: 7,
      triggerEveryNHits: 2,
      nthHitBonus: { bonusDamage: 6 },
      detonate: {
        statuses: ["CORROSION", "OVERHEAT"],
        damagePerStack: 4,
      },
    },
  }),
];

/** 소모품: 음식·음료(5종) + 치료 도구(4종) */
export const CONSUMABLES: readonly CatalogWeaponMaster[] = [
  makeConsumable({
    id: "food-ion-drink",
    name: "전해질 이온 음료",
    weight: 1,
    value: 25,
    description:
      "피로도를 25 회복하고 피로도가 남아 있는 동안 원거리 무기 쿨다운을 1틱 줄입니다.",
    consumable: {
      category: "FOOD",
      useMinutes: 0,
      fatigueRestore: 25,
      buff: { rangedCooldownReductionTicks: 1 },
    },
  }),
  makeConsumable({
    id: "food-energy-bar",
    name: "고열량 에너지 바",
    weight: 1,
    value: 30,
    description:
      "피로도를 35 회복하고 피로도가 남아 있는 동안 근접 무기 공격력을 2 높입니다.",
    consumable: {
      category: "FOOD",
      useMinutes: 0,
      fatigueRestore: 35,
      buff: { meleeDamageBonus: 2 },
    },
  }),
  makeConsumable({
    id: "food-combat-ration",
    name: "따뜻한 전투식량",
    weight: 2,
    value: 45,
    description:
      "피로도를 50 회복하고 피로도가 남아 있는 동안 최대 체력을 10, 전투 시작 보호막을 10 높입니다.",
    consumable: {
      category: "FOOD",
      useMinutes: 0,
      fatigueRestore: 50,
      buff: { maxHpBonus: 10, startingShieldBonus: 10 },
    },
  }),
  makeConsumable({
    id: "food-espresso-shot",
    name: "고카페인 에스프레소 샷",
    weight: 1,
    value: 30,
    description:
      "피로도를 20 회복하고 피로도가 남아 있는 동안 치명타 확률을 10% 높입니다.",
    consumable: {
      category: "FOOD",
      useMinutes: 0,
      fatigueRestore: 20,
      buff: { critChanceBonus: 0.1 },
    },
  }),
  makeConsumable({
    id: "food-blade-gel",
    name: "근신경 강화 영양 젤",
    weight: 1,
    value: 35,
    description:
      "피로도를 30 회복하고 피로도가 남아 있는 동안 도검 태그 무기 공격력을 3 높입니다.",
    tags: ["BLADE"],
    consumable: {
      category: "FOOD",
      useMinutes: 0,
      fatigueRestore: 30,
      buff: { tagDamageBonus: { tag: "BLADE", amount: 3 } },
    },
  }),
  makeConsumable({
    id: "food-summon-ration",
    name: "드론 제어 전해질 팩",
    weight: 1,
    value: 40,
    description:
      "피로도를 30 회복하고 피로도가 남아 있는 동안 소환수의 공격력을 2 높입니다.",
    tags: ["TECH"],
    consumable: {
      category: "FOOD",
      useMinutes: 0,
      fatigueRestore: 30,
      buff: { summonDamageBonus: 2 },
    },
  }),
  makeConsumable({
    id: "food-catalyst-tonic",
    name: "촉매 반응 강장제",
    weight: 1,
    value: 40,
    description:
      "피로도를 25 회복하고 피로도가 남아 있는 동안 상태이상 부여 스택을 +1 증가시킵니다.",
    tags: ["CHEM"],
    consumable: {
      category: "FOOD",
      useMinutes: 0,
      fatigueRestore: 25,
      buff: { statusBonusStacks: 1 },
    },
  }),
  makeConsumable({
    id: "med-bandage",
    name: "압박 붕대",
    weight: 1,
    value: 25,
    description:
      "10분을 소모해 체력을 25 회복합니다. 탐사 중 사용 시 조우 판정이 발생합니다.",
    consumable: {
      category: "MEDICAL",
      useMinutes: 10,
      hpRestore: 25,
    },
  }),
  makeConsumable({
    id: "med-tourniquet",
    name: "전술 지혈대",
    weight: 1,
    value: 45,
    description:
      "10분을 소모해 체력을 45 회복합니다. 탐사 중 사용 시 조우 판정이 발생합니다.",
    consumable: {
      category: "MEDICAL",
      useMinutes: 10,
      hpRestore: 45,
    },
  }),
  makeConsumable({
    id: "med-trauma-kit",
    name: "외상 응급 처치 키트",
    weight: 2,
    value: 75,
    description:
      "10분을 소모해 체력을 70 회복합니다. 탐사 중 사용 시 조우 판정이 발생합니다.",
    consumable: {
      category: "MEDICAL",
      useMinutes: 10,
      hpRestore: 70,
    },
  }),
  makeConsumable({
    id: "med-hemostatic-injector",
    name: "고급 지혈 주사기",
    weight: 1,
    value: 95,
    description: "시간 소모 없이 즉시 체력을 40 회복합니다.",
    consumable: {
      category: "MEDICAL",
      useMinutes: 0,
      hpRestore: 40,
    },
  }),
];

/** 특별 이벤트 보상용 유니크 장비 8종 (조합 불가, 고유 효과 및 태그 시너지) */
export const STANDALONE_EQUIPMENTS: readonly CatalogWeaponMaster[] = [
  makeEquipment({
    id: "eq-chem-canister",
    name: "매운맛 스프레이",
    aliases: ["부식성 연무 탄창"],
    damage: 8,
    staminaCost: 20,
    cooldownTicks: 6,
    castTicks: 0,
    weight: 3,
    value: 360,
    description:
      "부식성 연무를 뿜어 적에게 부식(+3)을 쌓고 다음 슬롯을 가속·강화합니다. 화학 장비 수만큼 자신의 피해도 증가합니다.",
    iconKey: "RIFLE",
    tags: ["RANGED", "CHEM", "FIREARM"],
    effect: {
      type: "SYNERGY",
      target: "NEXT",
      damageBonus: 5,
      critChanceBonus: 0.12,
      hasteTicks: 1,
      applyStatus: { status: "CORROSION", stacks: 3 },
      perTag: {
        tag: "CHEM",
        damageBonus: 2,
      },
    },
  }),
  makeEquipment({
    id: "eq-reactive-plate",
    name: "떼어온 방화문짝",
    aliases: ["반응 장갑판"],
    damage: 4,
    staminaCost: 17,
    cooldownTicks: 7,
    castTicks: 0,
    weight: 6,
    value: 400,
    description:
      "현재 보호막의 45%(최대 +20)만큼 추가 피해를 입히고 보호막(+12, 방호당 +4)을 전개하며 양끝 슬롯에 보호막 보너스를 줍니다. 피격 2회마다 반격 피해(10)와 스태미나(+8)을 얻습니다.",
    iconKey: "AXE",
    tags: ["MELEE", "ARMOR", "TECH"],
    effect: {
      type: "SYNERGY",
      target: "EDGES",
      shieldGain: 12,
      shieldBonus: 6,
      shieldDamageRatio: 0.45,
      shieldDamageMaxBonus: 20,
      reactive: {
        on: "ON_HIT_TAKEN",
        every: 2,
        damage: 10,
        staminaRestore: 8,
      },
      perTag: {
        tag: "ARMOR",
        shieldGain: 4,
      },
    },
  }),
  makeEquipment({
    id: "eq-arc-emitter",
    name: "고압 전기파리채",
    aliases: ["소형 아크 방전기"],
    damage: 12,
    staminaCost: 14,
    cooldownTicks: 5,
    castTicks: 0,
    weight: 2,
    value: 350,
    description:
      "가장 체력이 높은 적을 지져 재밍(+1)을 걸고 양옆 슬롯을 가속·강화하며 시전 방해(+8 피해)를 부여하고, 기계 장비 수에 비례해 스태미나를 회복합니다.",
    iconKey: "STAFF",
    strategy: "STRONGEST",
    tags: ["RANGED", "TECH", "CHEM"],
    effect: {
      type: "SYNERGY",
      target: "ADJACENT",
      hasteTicks: 1,
      critChanceBonus: 0.1,
      staminaRestore: 5,
      grantModifier: { kind: "INTERRUPT", bonusDamage: 8 },
      applyStatus: { status: "JAM", stacks: 1 },
      perTag: {
        tag: "TECH",
        staminaRestore: 2,
      },
    },
  }),
  makeEquipment({
    id: "eq-trauma-autoinjector",
    name: "일단 안 죽는 주사기",
    aliases: ["전장 자동 지혈기"],
    damage: 0,
    staminaCost: 18,
    cooldownTicks: 6,
    castTicks: 0,
    weight: 2,
    value: 370,
    description:
      "체력이 85% 이하일 때 체력(+26, 생체당 +4)·보호막(+12)·스태미나(+14)를 채우고 양옆 슬롯을 2틱 가속·피해(+4)·보호막(+8) 강화합니다. 2회 피격될 때마다 보호막(+6)·자가 가속(1틱)과 다른 모든 슬롯 1틱 가속을 발동합니다.",
    iconKey: "HEAL",
    tags: ["MELEE", "BIO", "ARMOR"],
    effect: {
      type: "HEAL",
      amount: 26,
      hpThreshold: 0.85,
      oncePerBattle: false,
      shieldGain: 12,
      staminaRestore: 14,
      target: "ADJACENT",
      hasteTicks: 2,
      damageBonus: 4,
      shieldBonus: 8,
      reactive: {
        on: "ON_HIT_TAKEN",
        every: 2,
        shieldGain: 6,
        selfHasteTicks: 1,
        hasteTarget: "ALL_OTHER",
        hasteTicks: 1,
      },
      perTag: {
        tag: "BIO",
        healAmount: 4,
      },
    },
  }),
  makeEquipment({
    id: "eq-mono-katana",
    name: "고기 자르개",
    aliases: ["고주파 단분자도"],
    damage: 18,
    staminaCost: 26,
    cooldownTicks: 5,
    castTicks: 1,
    weight: 4,
    value: 480,
    description:
      "체력 65% 이하 적에게 잃은 체력 비례 처형 피해(최대 +20)를 가하고 적의 부식·과열 스택을 모두 기폭(스택당 5 피해)하며, 모든 화학 장비의 피해(+6)와 치명타(+15%)를 끌어올립니다.",
    iconKey: "SWORD",
    strategy: "WEAKEST",
    tags: ["MELEE", "BLADE", "CHEM"],
    effect: {
      type: "SYNERGY",
      target: "TAG",
      targetTag: "CHEM",
      damageBonus: 6,
      critChanceBonus: 0.15,
      executeScaling: {
        missingHpDamageMultiplier: 0.5,
        hpThreshold: 0.65,
        maxBonusDamage: 20,
      },
      detonate: {
        statuses: ["CORROSION", "OVERHEAT"],
        damagePerStack: 5,
      },
      perTag: {
        tag: "BLADE",
        damageBonus: 2,
      },
    },
  }),
  makeEquipment({
    id: "eq-summon-drone",
    name: "로케트 배송 기사",
    aliases: ["전술 정찰 드론 포트"],
    damage: 5,
    staminaCost: 16,
    cooldownTicks: 6,
    castTicks: 0,
    weight: 3,
    value: 450,
    description:
      "본체 타격과 함께 기계 장비 수에 비례해 피해(+1)·스태미나(+2)를 보강하고, 쿨다운마다 고화력 원거리 로케트 배송 드론(최대 3기)을 배치합니다.",
    iconKey: "STAFF",
    tags: ["MELEE", "TECH"],
    effect: {
      type: "SUMMON",
      perTag: {
        tag: "TECH",
        damageBonus: 1,
        staminaRestore: 2,
      },
      summon: {
        id: "summon-recon-drone",
        name: "로케트 배송 드론",
        hp: 19,
        damage: 7,
        cooldownTicks: 3,
        tags: ["RANGED", "TECH"],
        count: 1,
        maxActive: 3,
        aggroWeight: 0.8,
      },
    },
  }),
  makeEquipment({
    id: "eq-summon-swarm",
    name: "개미떼 통조림",
    aliases: ["나노 생체 군체 캡슐"],
    damage: 0,
    staminaCost: 30,
    cooldownTicks: 11,
    castTicks: 0,
    weight: 2,
    value: 500,
    description:
      "배고픈 나노 개미떼 3기를 한꺼번에 풀어놓습니다. 소환수가 파괴될 때마다 쿨다운을 2틱 줄이고 스태미나(+8)을 회복합니다.",
    iconKey: "DAGGER",
    tags: ["MELEE", "BIO", "CHEM"],
    effect: {
      type: "SUMMON",
      reactive: {
        on: "SUMMON_DEATH",
        selfHasteTicks: 2,
        staminaRestore: 8,
      },
      summon: {
        id: "summon-nano-swarm",
        name: "배고픈 나노 개미떼",
        hp: 12,
        damage: 4,
        cooldownTicks: 2,
        tags: ["MELEE", "BIO", "CHEM"],
        count: 3,
        maxActive: 3,
        respawnOnlyWhenEmpty: true,
        aggroWeight: 0.7,
      },
    },
  }),
  makeEquipment({
    id: "eq-summon-turret",
    name: "B.F.E",
    aliases: ["중장갑 방어 포탑 코어", "자동 문지기 깡통"],
    damage: 0,
    staminaCost: 22,
    cooldownTicks: 8,
    castTicks: 0,
    weight: 6,
    value: 540,
    description:
      "중장갑 포탑 '역대 최고의 친구'를 전개해 아군을 방호하며 강력한 원거리 화력을 지원합니다. 포탑이 살아있을 때 재사용하면 체력을 20 회복하고 보호막(+12)을 보충합니다.",
    iconKey: "AXE",
    tags: ["MELEE", "TECH", "ARMOR"],
    effect: {
      type: "SUMMON",
      summon: {
        id: "summon-heavy-turret",
        name: "역대 최고의 친구",
        hp: 44,
        damage: 12,
        cooldownTicks: 3,
        tags: ["RANGED", "TECH", "ARMOR"],
        count: 1,
        maxActive: 1,
        shieldOnSummon: 12,
        healOnReactivate: 20,
        strategy: "STRONGEST",
        aggroWeight: 1.35,
      },
    },
  }),
];

export const GENE_AMPOULES: readonly CatalogWeaponMaster[] = [
  makeMaterial({
    id: "gene-ampoule-doyun",
    name: "강도윤 유전자 앰플",
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 0,
    weight: 1,
    value: 260,
    description:
      "고스트 잔상에서 추출한 강도윤 계통 유전자 샘플. 거점 연구실에서 다른 생존자에게 이식할 수 있습니다.",
    iconKey: "HEAL",
    tags: ["BIO"],
    effect: { type: "MATERIAL" },
  }),
  makeMaterial({
    id: "gene-ampoule-haerin",
    name: "서해린 유전자 앰플",
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 0,
    weight: 1,
    value: 260,
    description:
      "고스트 잔상에서 추출한 서해린 계통 유전자 샘플. 거점 연구실에서 다른 생존자에게 이식할 수 있습니다.",
    iconKey: "HEAL",
    tags: ["BIO"],
    effect: { type: "MATERIAL" },
  }),
  makeMaterial({
    id: "gene-ampoule-jiwon",
    name: "한지원 유전자 앰플",
    damage: 0,
    staminaCost: 0,
    cooldownTicks: 0,
    weight: 1,
    value: 260,
    description:
      "고스트 잔상에서 추출한 한지원 계통 유전자 샘플. 거점 연구실에서 다른 생존자에게 이식할 수 있습니다.",
    iconKey: "HEAL",
    tags: ["BIO"],
    effect: { type: "MATERIAL" },
  }),
];

export const ALL_CATALOG_ITEMS: readonly CatalogWeaponMaster[] = [
  ...BASE_EQUIPMENTS,
  ...CORPORATE_EQUIPMENTS,
  ...CRAFTING_MATERIALS,
  ...GENE_AMPOULES,
  ...CRAFTED_EQUIPMENTS,
  ...STANDALONE_EQUIPMENTS,
  ...CONSUMABLES,
];

const CATALOG_BY_ID = new Map(ALL_CATALOG_ITEMS.map((item) => [item.id, item]));
const CATALOG_BY_NAME = new Map<string, CatalogWeaponMaster>();
for (const item of ALL_CATALOG_ITEMS) {
  CATALOG_BY_NAME.set(item.name, item);
  for (const alias of item.aliases ?? []) {
    if (!CATALOG_BY_NAME.has(alias)) {
      CATALOG_BY_NAME.set(alias, item);
    }
  }
}

export function getCatalogItemById(
  id: string,
): CatalogWeaponMaster | undefined {
  return CATALOG_BY_ID.get(id);
}

export function getCatalogItemByName(
  name: string,
): CatalogWeaponMaster | undefined {
  return CATALOG_BY_NAME.get(name);
}

const EMPTY_WEAPON_TAGS: readonly WeaponTag[] = Object.freeze([]);

export function getWeaponTags(
  item:
    | {
        id?: string;
        name?: string;
        tags?: readonly WeaponTag[];
        effect?: WeaponEffect | null;
      }
    | null
    | undefined,
): readonly WeaponTag[] {
  if (!item) return EMPTY_WEAPON_TAGS;
  if (item.tags && item.tags.length > 0) return item.tags;
  if (item.effect?.tags && item.effect.tags.length > 0) {
    return item.effect.tags;
  }
  const byId = item.id ? CATALOG_BY_ID.get(item.id) : undefined;
  if (byId) return byId.tags;
  const byName = item.name ? CATALOG_BY_NAME.get(item.name) : undefined;
  return byName ? byName.tags : EMPTY_WEAPON_TAGS;
}

export function getItemKind(
  item: { id?: string; name?: string; effect?: unknown } | null | undefined,
): ItemKind {
  if (!item) return "EQUIPMENT";
  if (item.effect && typeof item.effect === "object") {
    const record = item.effect as { itemKind?: unknown; type?: unknown };
    if (record.itemKind === "MATERIAL" || record.type === "MATERIAL") {
      return "MATERIAL";
    }
  }
  const catalog =
    (item.id ? CATALOG_BY_ID.get(item.id) : undefined) ??
    (item.name ? CATALOG_BY_NAME.get(item.name) : undefined);
  if (catalog?.effect.itemKind === "MATERIAL") {
    return "MATERIAL";
  }
  return "EQUIPMENT";
}

export type ItemVisualTier = "MATERIAL" | "CONSUMABLE" | "T1" | "T2" | "UNIQUE";

const UNIQUE_ITEM_IDS = new Set(STANDALONE_EQUIPMENTS.map((item) => item.id));
const CONSUMABLE_ITEM_IDS = new Set(CONSUMABLES.map((item) => item.id));

/**
 * 슬롯 배경 패턴 구분용 아이템 등급/분류를 판별합니다.
 * - MATERIAL: 조합 재료·유전자 앰플 (패턴 없음)
 * - CONSUMABLE: 음식·치료 소모품 (도트 패턴)
 * - T2: 2티어 조합 장비 (대각선 2중 그물 패턴)
 * - UNIQUE: 유니크 장비 8종 (사각형 그물 패턴)
 * - T1: 기본·제식·1티어 조합 장비 (단일 대각선 패턴)
 */
export function resolveItemVisualTier(
  item: { id?: string; name?: string } | null | undefined,
): ItemVisualTier {
  if (!item) return "T1";
  const catalog =
    (item.id ? CATALOG_BY_ID.get(item.id) : undefined) ??
    (item.name ? CATALOG_BY_NAME.get(item.name) : undefined);
  const id = catalog?.id ?? item.id ?? "";

  if (getItemKind(catalog ?? item) === "MATERIAL") {
    return "MATERIAL";
  }
  if (
    CONSUMABLE_ITEM_IDS.has(id) ||
    catalog?.effect.itemKind === "CONSUMABLE"
  ) {
    return "CONSUMABLE";
  }
  if (UNIQUE_ITEM_IDS.has(id)) {
    return "UNIQUE";
  }
  if (/^eq-[a-z]+-t2[a-z]?$/.test(id)) {
    return "T2";
  }
  return "T1";
}

/** DB에 저장된 구버전 아이템에 카탈로그의 최신 태그·스탯·효과를 보완한다. */
export function resolveCatalogWeaponData<T extends WeaponData>(weapon: T): T {
  const catalog =
    getCatalogItemById(weapon.id) ?? getCatalogItemByName(weapon.name);
  if (!catalog) {
    const tags = weapon.tags ?? weapon.effect?.tags;
    return tags ? { ...weapon, tags: [...tags] } : weapon;
  }

  const isLegacyZeroMaterial =
    getItemKind(weapon) === "MATERIAL" &&
    weapon.damage === 0 &&
    weapon.cooldownTicks === 0 &&
    weapon.staminaCost === 0 &&
    !weapon.effect?.shieldGain &&
    !weapon.effect?.amount &&
    !weapon.effect?.target &&
    !weapon.effect?.staminaRestore &&
    !weapon.effect?.perTag;

  const baseTags = weapon.tags ?? weapon.effect?.tags;
  const catalogRangeTags = catalog.tags.filter(
    (t) => t === "MELEE" || t === "RANGED",
  );
  const resolvedTags = baseTags
    ? Array.from(
        new Set(
          baseTags.some((t) => t === "MELEE" || t === "RANGED")
            ? baseTags
            : [...catalogRangeTags, ...baseTags],
        ),
      )
    : [...catalog.tags];

  const mergedEffect: WeaponEffect = isLegacyZeroMaterial
    ? { ...catalog.effect, tags: [...catalog.tags] }
    : {
        ...catalog.effect,
        ...(weapon.effect ?? {}),
        ...(catalog.effect?.summon && weapon.effect?.summon
          ? { summon: { ...catalog.effect.summon, ...weapon.effect.summon } }
          : {}),
        tags: resolvedTags,
      };

  return {
    ...weapon,
    ...(isLegacyZeroMaterial
      ? {
          damage: catalog.damage,
          staminaCost: catalog.staminaCost,
          cooldownTicks: catalog.cooldownTicks,
          castTicks: catalog.castTicks,
        }
      : {}),
    strategy: weapon.strategy ?? catalog.strategy,
    tags: resolvedTags,
    effect: mergedEffect,
  };
}

const TARGET_LABELS: Record<SynergyTargetRule, string> = {
  NEXT: "NEXT",
  PREV: "PREV",
  ADJACENT: "ADJ",
  EDGES: "EDGE",
  ALL_MELEE: WEAPON_TAG_LABELS.MELEE,
  ALL_RANGED: WEAPON_TAG_LABELS.RANGED,
  ALL_OTHER: "ALL",
  TAG: "TAG",
};

export const STATUS_LABELS: Record<StatusId, string> = {
  CORROSION: "부식",
  OVERHEAT: "과열",
  JAM: "재밍",
};

export const REACTIVE_TRIGGER_LABELS: Record<ReactiveTriggerEvent, string> = {
  ADJACENT_USE: "인접발동",
  EQUIPPED_USE: "장비발동",
  ALLY_CRIT: "치명타시",
  ON_SELF_CRIT: "자신치명타",
  SHIELD_BREAK: "보호막파괴",
  ON_HIT_TAKEN: "피격시",
  SUMMON_DEATH: "소환수파괴",
  STATUS_APPLY: "상태이상시",
};

export function formatSlotModifierLabel(modifier: SlotModifier): string {
  switch (modifier.kind) {
    case "ECHO": {
      const pct = Math.round((modifier.powerRatio ?? 0.6) * 100);
      return `2연타(${pct}%)`;
    }
    case "INSTANT_CAST":
      return "즉시시전";
    case "FREE_STAMINA":
      return "무소모";
    case "SHIELD_PIERCE":
      return `관통 ${Math.round(modifier.ratio * 100)}%`;
    case "INTERRUPT":
      return modifier.bonusDamage
        ? `시전방해(+${modifier.bonusDamage})`
        : "시전방해";
  }
}

export function formatSynergySummary(
  effect: WeaponEffect | WeaponData["effect"] | null | undefined,
): string | null {
  if (!effect) return null;
  const parts: string[] = [];
  if (effect.consumable) {
    const c = effect.consumable;
    if (c.hpRestore) parts.push(`${STAT_LABELS.hp} +${c.hpRestore}`);
    if (c.fatigueRestore)
      parts.push(`${STAT_LABELS.fatigue} +${c.fatigueRestore}`);
    if (c.buff?.maxHpBonus)
      parts.push(`최대 ${STAT_LABELS.hp} +${c.buff.maxHpBonus}`);
    if (c.buff?.meleeDamageBonus) {
      parts.push(
        `${WEAPON_TAG_LABELS.MELEE} ${STAT_LABELS.damage} +${c.buff.meleeDamageBonus}`,
      );
    }
    if (c.buff?.rangedCooldownReductionTicks) {
      parts.push(
        `${WEAPON_TAG_LABELS.RANGED} -${c.buff.rangedCooldownReductionTicks}t`,
      );
    }
    if (c.buff?.critChanceBonus) {
      parts.push(
        `${STAT_LABELS.crit} +${Math.round(c.buff.critChanceBonus * 100)}%`,
      );
    }
    if (c.buff?.tagDamageBonus) {
      const tagLabel =
        WEAPON_TAG_LABELS[c.buff.tagDamageBonus.tag] ??
        c.buff.tagDamageBonus.tag;
      parts.push(
        `[${tagLabel}] ${STAT_LABELS.damage} +${c.buff.tagDamageBonus.amount}`,
      );
    }
    if (c.buff?.startingShieldBonus) {
      parts.push(`시작 ${STAT_LABELS.shield} +${c.buff.startingShieldBonus}`);
    }
    if (c.buff?.summonDamageBonus) {
      parts.push(`소환 ${STAT_LABELS.damage} +${c.buff.summonDamageBonus}`);
    }
    if (c.buff?.statusBonusStacks) {
      parts.push(`상태이상 +${c.buff.statusBonusStacks}스택`);
    }
    if (c.useMinutes > 0) parts.push(`${c.useMinutes}m`);
    return parts.length > 0 ? parts.join(" · ") : null;
  }
  if (effect.shieldGain)
    parts.push(`${STAT_LABELS.shield} +${effect.shieldGain}`);
  if (effect.shieldPierce && effect.shieldPierce > 0) {
    parts.push(`관통 ${Math.round(effect.shieldPierce * 100)}%`);
  }
  if (effect.target) {
    const label =
      effect.target === "TAG" && effect.targetTag
        ? `[${effect.targetTag}]`
        : TARGET_LABELS[effect.target];
    if (effect.hasteTicks) parts.push(`${label} -${effect.hasteTicks}t`);
    if (effect.damageBonus) {
      parts.push(`${label} +${effect.damageBonus} ${STAT_LABELS.damage}`);
    }
    if (effect.critChanceBonus) {
      parts.push(
        `${label} +${Math.round(effect.critChanceBonus * 100)}% ${STAT_LABELS.crit}`,
      );
    }
    if (effect.shieldBonus) {
      parts.push(`${label} +${effect.shieldBonus} ${STAT_LABELS.shield}`);
    }
    if (effect.grantModifier) {
      parts.push(`${label} ${formatSlotModifierLabel(effect.grantModifier)}`);
    }
  } else if (effect.critChanceBonus) {
    parts.push(
      `${STAT_LABELS.crit} +${Math.round(effect.critChanceBonus * 100)}%`,
    );
  }
  if (effect.staminaRestore) {
    parts.push(`${STAT_LABELS.stamina} +${effect.staminaRestore}`);
  }
  if (effect.type === "HEAL" && effect.amount) {
    parts.push(`${STAT_LABELS.hp} +${effect.amount}`);
  }
  if (effect.type === "SUMMON" && effect.summon) {
    const s = effect.summon;
    const countPart = (s.count ?? 1) > 1 ? `×${s.count}` : "";
    const maxPart =
      s.maxActive && s.maxActive > (s.count ?? 1)
        ? `(최대 ${s.maxActive})`
        : "";
    parts.push(
      `소환 ${s.name}${countPart}${maxPart} ${STAT_LABELS.hp}${s.hp}/${STAT_LABELS.damage}${s.damage}`,
    );
  }
  if (effect.applyStatus) {
    parts.push(
      `${STATUS_LABELS[effect.applyStatus.status]} +${effect.applyStatus.stacks}`,
    );
  }
  if (effect.detonate) {
    parts.push(`기폭 ×${effect.detonate.damagePerStack}`);
  }
  if (effect.executeScaling) {
    const e = effect.executeScaling;
    const pct = Math.round(e.missingHpDamageMultiplier * 100);
    const thresholdPart =
      e.hpThreshold !== undefined
        ? `${STAT_LABELS.hp}≤${Math.round(e.hpThreshold * 100)}% `
        : "";
    const maxPart = e.maxBonusDamage ? `(최대 +${e.maxBonusDamage})` : "";
    parts.push(`처형 ${thresholdPart}잃은${STAT_LABELS.hp} ${pct}%${maxPart}`);
  }
  if (effect.shieldDamageRatio && effect.shieldDamageRatio > 0) {
    const pct = Math.round(effect.shieldDamageRatio * 100);
    const maxPart = effect.shieldDamageMaxBonus
      ? `(최대 +${effect.shieldDamageMaxBonus})`
      : "";
    parts.push(
      `${STAT_LABELS.shield} 비례 ${pct}% ${STAT_LABELS.damage}${maxPart}`,
    );
  }
  if (effect.rampPerTrigger) {
    const r = effect.rampPerTrigger;
    const rParts: string[] = [];
    if (r.damageBonus) rParts.push(`+${r.damageBonus} ${STAT_LABELS.damage}`);
    if (r.shieldGain) rParts.push(`+${r.shieldGain} ${STAT_LABELS.shield}`);
    if (rParts.length > 0) {
      const capParts: string[] = [];
      if (r.maxStacks) capParts.push(`최대 ${r.maxStacks}회`);
      if (r.maxBonus) capParts.push(`상한 +${r.maxBonus}`);
      const capStr = capParts.length > 0 ? `(${capParts.join(", ")})` : "";
      parts.push(`누적 ${rParts.join("/")}${capStr}`);
    }
  }
  if (effect.reactive) {
    const r = effect.reactive;
    const triggerLabel =
      r.every && r.every > 1
        ? `${REACTIVE_TRIGGER_LABELS[r.on]} ${r.every}회`
        : REACTIVE_TRIGGER_LABELS[r.on];
    const rParts: string[] = [];
    if (r.damage) rParts.push(`${r.damage} ${STAT_LABELS.damage}`);
    if (r.hasteTicks) rParts.push(`-${r.hasteTicks}t`);
    if (r.selfHasteTicks) rParts.push(`자신 -${r.selfHasteTicks}t`);
    if (r.staminaRestore) {
      rParts.push(`+${r.staminaRestore} ${STAT_LABELS.stamina}`);
    }
    if (r.shieldGain) rParts.push(`+${r.shieldGain} ${STAT_LABELS.shield}`);
    if (r.healAmount) rParts.push(`+${r.healAmount} ${STAT_LABELS.hp}`);
    if (r.applyStatus) {
      rParts.push(
        `${STATUS_LABELS[r.applyStatus.status]} +${r.applyStatus.stacks}`,
      );
    }
    if (r.grantModifier) {
      rParts.push(formatSlotModifierLabel(r.grantModifier));
    }
    parts.push(
      rParts.length > 0 ? `${triggerLabel}→${rParts.join("/")}` : triggerLabel,
    );
  }
  if (effect.perTag) {
    const perTagParts: string[] = [];
    if (effect.perTag.damageBonus) {
      perTagParts.push(`+${effect.perTag.damageBonus} ${STAT_LABELS.damage}`);
    }
    if (effect.perTag.shieldGain) {
      perTagParts.push(`+${effect.perTag.shieldGain} ${STAT_LABELS.shield}`);
    }
    if (effect.perTag.healAmount) {
      perTagParts.push(`+${effect.perTag.healAmount} ${STAT_LABELS.hp}`);
    }
    if (effect.perTag.staminaRestore) {
      perTagParts.push(
        `+${effect.perTag.staminaRestore} ${STAT_LABELS.stamina}`,
      );
    }
    if (perTagParts.length > 0) {
      parts.push(`[${effect.perTag.tag}]×(${perTagParts.join("/")})`);
    }
  }
  if (effect.nthHitBonus) {
    const b = effect.nthHitBonus;
    const nthParts: string[] = [];
    if (b.damageMultiplier && b.damageMultiplier > 1) {
      nthParts.push(
        `×${Number(b.damageMultiplier.toFixed(2))} ${STAT_LABELS.damage}`,
      );
    }
    if (b.bonusDamage) {
      nthParts.push(`+${b.bonusDamage} ${STAT_LABELS.damage}`);
    }
    if (b.applyStatus) {
      nthParts.push(
        `${STATUS_LABELS[b.applyStatus.status]} +${b.applyStatus.stacks}`,
      );
    }
    if (b.detonate) {
      nthParts.push(`기폭 ×${b.detonate.damagePerStack}`);
    }
    const hitPrefix =
      effect.triggerEveryNHits && effect.triggerEveryNHits > 1
        ? `${effect.triggerEveryNHits}HIT`
        : "매타";
    if (nthParts.length > 0) {
      parts.push(`${hitPrefix}→${nthParts.join("/")}`);
    } else if (effect.triggerEveryNHits && effect.triggerEveryNHits > 1) {
      parts.push(`${effect.triggerEveryNHits}HIT`);
    }
  } else if (effect.triggerEveryNHits && effect.triggerEveryNHits > 1) {
    parts.push(`${effect.triggerEveryNHits}HIT`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}
