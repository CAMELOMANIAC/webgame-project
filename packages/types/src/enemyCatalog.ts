import type { WeaponData } from "./index";
import { getCatalogItemById } from "./itemCatalog";
import type { BuildingCategory, DistrictKind } from "./world";

export type EnemyTier = 0 | 1 | 2 | 3 | 4 | 5;

export interface EnemyArchetype {
  id: string;
  name: string;
  faction: string;
  role: string;
  reason: string;
  tier: EnemyTier;
  districtKinds: readonly DistrictKind[];
  buildingCategories?: readonly BuildingCategory[];
  isPatrolEligible?: boolean;
  hp: number;
  stamina: number;
  staminaRegen: number;
  /** 장착 슬롯(0~5) 순서대로 배치되는 카탈로그 아이템 ID 목록 */
  weaponIds: readonly string[];
  /** 처치 시 확정(우선) 드랍되는 대표 장비/아이템 ID */
  guaranteedRewardId?: string;
  /** 처치 시 드랍 후보 카탈로그 아이템 ID 목록 */
  rewardIds: readonly string[];
}

export const ENEMY_TIER_TIME_THRESHOLDS = {
  /** 0티어(약체) 종료 시각(분) */
  weakEndMinutes: 60,
  /** 1티어(초반) 시작 시각(분) */
  earlyStartMinutes: 61,
  /** 2티어(초중반, T1 1개) 시작 시각(분) */
  earlyMidStartMinutes: 121,
  /** 3티어(중반, T1 1~2개) 시작 시각(분) */
  midStartMinutes: 181,
  /** 4티어(중후반, T2 1개) 시작 시각(분) */
  midLateStartMinutes: 241,
  /** 5티어(후반, T2 2개) 시작 시각(분) */
  lateStartMinutes: 301,
  /** 고위험 구역에 적용되는 경과 시간 보정(분) */
  highRiskTimeOffsetMinutes: 30,
} as const;

/** 고위험 구역으로 지정된 개별 구역 ID 목록 (중앙 변전·통신, 동부 외곽공업, 남동 성모의료산업) */
export const HIGH_RISK_DISTRICT_IDS: readonly string[] = [
  "dist-inf-c",
  "dist-ind-ne",
  "dist-med-se",
];

export function isHighRiskDistrict(districtId: string): boolean {
  return HIGH_RISK_DISTRICT_IDS.includes(districtId);
}

interface TierStatBand {
  startMinutes: number;
  endMinutes: number;
  hpMin: number;
  hpMax: number;
  staminaMin: number;
  staminaMax: number;
  regenMin: number;
  regenMax: number;
}

const TIER_STAT_BANDS: Record<EnemyTier, TierStatBand> = {
  0: {
    startMinutes: 0,
    endMinutes: 60,
    hpMin: 15,
    hpMax: 22,
    staminaMin: 80,
    staminaMax: 80,
    regenMin: 6,
    regenMax: 6,
  },
  1: {
    startMinutes: 61,
    endMinutes: 120,
    hpMin: 25,
    hpMax: 35,
    staminaMin: 85,
    staminaMax: 85,
    regenMin: 6,
    regenMax: 6,
  },
  2: {
    startMinutes: 121,
    endMinutes: 180,
    hpMin: 48,
    hpMax: 60,
    staminaMin: 90,
    staminaMax: 90,
    regenMin: 7,
    regenMax: 7,
  },
  3: {
    startMinutes: 181,
    endMinutes: 240,
    hpMin: 62,
    hpMax: 76,
    staminaMin: 95,
    staminaMax: 95,
    regenMin: 7,
    regenMax: 8,
  },
  4: {
    startMinutes: 241,
    endMinutes: 300,
    hpMin: 102,
    hpMax: 118,
    staminaMin: 100,
    staminaMax: 100,
    regenMin: 8,
    regenMax: 8,
  },
  5: {
    startMinutes: 301,
    endMinutes: 360,
    hpMin: 130,
    hpMax: 148,
    staminaMin: 105,
    staminaMax: 105,
    regenMin: 8,
    regenMax: 9,
  },
};

/**
 * 구역 위험도에 따른 유효 경과 시간(분)을 계산합니다.
 * - 고위험 구역(HIGH_RISK_DISTRICT_IDS)은 일반 구역보다 30분 빠르게 스케일링됩니다.
 */
export function resolveEffectiveEnemyMinutes(
  timeMinutes: number,
  districtId?: string,
): number {
  const safeMinutes = Math.max(
    0,
    Number.isFinite(timeMinutes) ? timeMinutes : 0,
  );
  if (districtId && isHighRiskDistrict(districtId)) {
    return safeMinutes + ENEMY_TIER_TIME_THRESHOLDS.highRiskTimeOffsetMinutes;
  }
  return safeMinutes;
}

/**
 * 탐사 경과 시간(분)과 구역 위험도를 바탕으로 적 티어(0~5)를 결정합니다.
 * - 0~60분: 0티어 (약체, 보호막 없는 1~2슬롯)
 * - 61~120분: 1티어 (초반, 2~3슬롯)
 * - 121~180분: 2티어 (초중반, 3슬롯, T1 1개)
 * - 181~240분: 3티어 (중반, 4슬롯, T1 1~2개)
 * - 241~300분: 4티어 (중후반, 4~5슬롯, T2 1개)
 * - 301분+: 5티어 (후반, 5슬롯, T2 2개)
 * - 고위험 구역(HIGH_RISK_DISTRICT_IDS)은 경과 시간 +30분 보정을 적용합니다.
 */
export function resolveEnemyTier(
  timeMinutes: number,
  districtId?: string,
): EnemyTier {
  const effectiveMinutes = resolveEffectiveEnemyMinutes(
    timeMinutes,
    districtId,
  );
  if (effectiveMinutes <= ENEMY_TIER_TIME_THRESHOLDS.weakEndMinutes) return 0;
  if (effectiveMinutes < ENEMY_TIER_TIME_THRESHOLDS.earlyMidStartMinutes) {
    return 1;
  }
  if (effectiveMinutes < ENEMY_TIER_TIME_THRESHOLDS.midStartMinutes) return 2;
  if (effectiveMinutes < ENEMY_TIER_TIME_THRESHOLDS.midLateStartMinutes) {
    return 3;
  }
  if (effectiveMinutes < ENEMY_TIER_TIME_THRESHOLDS.lateStartMinutes) return 4;
  return 5;
}

/**
 * 선택한 아키타입의 HP·스태미나·재생을 유효 경과 시간에 맞춰 구간 내 연속 보간합니다.
 * 아키타입별 체력 개성(탱커/저격 등 기준값 대비 편차)은 ±4 범위로 보존합니다.
 */
export function scaleEnemyArchetypeForTime(
  archetype: EnemyArchetype,
  timeMinutes: number,
  districtId?: string,
): EnemyArchetype {
  const band = TIER_STAT_BANDS[archetype.tier];
  const effectiveMinutes = resolveEffectiveEnemyMinutes(
    timeMinutes,
    districtId,
  );
  const span = Math.max(1, band.endMinutes - band.startMinutes);
  const progress = Math.max(
    0,
    Math.min(1, (effectiveMinutes - band.startMinutes) / span),
  );
  const tierMidHp = (band.hpMin + band.hpMax) / 2;
  const rawOffset = archetype.hp - tierMidHp;
  const hpOffset = Math.max(-4, Math.min(4, rawOffset));

  const scaledHp = Math.max(
    band.hpMin,
    Math.round(band.hpMin + (band.hpMax - band.hpMin) * progress + hpOffset),
  );
  const scaledStamina = Math.round(
    band.staminaMin + (band.staminaMax - band.staminaMin) * progress,
  );
  const scaledRegen = Math.round(
    band.regenMin + (band.regenMax - band.regenMin) * progress,
  );

  return {
    ...archetype,
    hp: scaledHp,
    stamina: scaledStamina,
    staminaRegen: scaledRegen,
  };
}

/**
 * 회성시·한림그룹 세계관 기반 SF 적대 개체 카탈로그 (0~5티어, 1~5슬롯 점진 성장).
 * 테스트 단계에서는 플레이어 고스트의 공백을 메우는 윤활제 역할도 겸합니다.
 */
export const ENEMY_ARCHETYPES: readonly EnemyArchetype[] = [
  // =========================================================================
  // Tier 0: 약체 (0~60분, 보호막 없는 1~2슬롯). 단검 하나로 3~10틱 내 제압 가능한 상대
  // =========================================================================
  {
    id: "npc-weak-scavenger",
    name: "굶주린 넝마주이",
    faction: "무소속 생존자",
    role: "구역 파밍",
    reason: "며칠째 빈손으로 주거 구역을 뒤지던 생존자가 단검을 겨눕니다.",
    tier: 0,
    districtKinds: ["RESIDENTIAL"],
    isPatrolEligible: true,
    hp: 17,
    stamina: 80,
    staminaRegen: 6,
    weaponIds: ["wpn_dagger"],
    guaranteedRewardId: "wpn_dagger",
    rewardIds: ["wpn_dagger", "mat-tape", "food-energy-bar"],
  },
  {
    id: "npc-weak-thug",
    name: "골목 불량배",
    faction: "상업지구 폭력조직",
    role: "구역 갈취",
    reason: "조직 말단이 상가 골목에서 통행자의 짐을 노리고 있습니다.",
    tier: 0,
    districtKinds: ["COMMERCIAL"],
    isPatrolEligible: true,
    hp: 18,
    stamina: 80,
    staminaRegen: 6,
    weaponIds: ["mat-wire", "wpn_dagger"],
    guaranteedRewardId: "wpn_dagger",
    rewardIds: ["wpn_dagger", "mat-wire", "food-ion-drink"],
  },
  {
    id: "npc-weak-drifter",
    name: "낙오된 일용 인부",
    faction: "무소속 생존자",
    role: "작업장 은신",
    reason: "봉쇄 때 빠져나가지 못한 인부가 작업장에 숨어 외부인을 경계합니다.",
    tier: 0,
    districtKinds: ["INDUSTRIAL", "MEDICAL", "INFRA"],
    isPatrolEligible: true,
    hp: 19,
    stamina: 80,
    staminaRegen: 6,
    weaponIds: ["mat-lighter", "wpn_dagger"],
    guaranteedRewardId: "wpn_dagger",
    rewardIds: ["wpn_dagger", "mat-lighter", "food-energy-bar"],
  },
  {
    id: "npc-weak-patrol",
    name: "희미한 순찰 잔상",
    faction: "충돌 잔상",
    role: "도로 순찰",
    reason: "갓 진입해 무장을 갖추지 못한 생존자와 경로가 겹쳤습니다.",
    tier: 0,
    districtKinds: [
      "RESIDENTIAL",
      "COMMERCIAL",
      "INDUSTRIAL",
      "MEDICAL",
      "INFRA",
    ],
    isPatrolEligible: true,
    hp: 19,
    stamina: 80,
    staminaRegen: 6,
    weaponIds: ["mat-lighter", "wpn_dagger"],
    guaranteedRewardId: "wpn_dagger",
    rewardIds: ["wpn_dagger", "mat-lighter", "food-ion-drink"],
  },

  // =========================================================================
  // Tier 1: 초반 (61~120분, 2~3슬롯, 기초 무기 1 + 재료 1~2, 목표 TTK 5~14틱)
  // =========================================================================
  {
    id: "npc-res-scavenger",
    name: "넝마주이",
    faction: "무소속 생존자",
    role: "구역 파밍",
    reason: "주거 구역의 잔여 물자를 먼저 챙기려 날을 세우고 있습니다.",
    tier: 1,
    districtKinds: ["RESIDENTIAL"],
    isPatrolEligible: true,
    hp: 32,
    stamina: 85,
    staminaRegen: 6,
    weaponIds: ["wpn_dagger", "mat-wire", "mat-lighter"],
    guaranteedRewardId: "wpn_dagger",
    rewardIds: ["wpn_dagger", "mat-tape", "mat-wire", "food-energy-bar"],
  },
  {
    id: "npc-res-blade",
    name: "자경단원",
    faction: "주거지 자경단",
    role: "구역 자경",
    reason: "표준 도검을 들고 주거·문화 구역의 외부인을 경계하고 있습니다.",
    tier: 1,
    districtKinds: ["RESIDENTIAL"],
    buildingCategories: ["CULTURAL"],
    isPatrolEligible: true,
    hp: 34,
    stamina: 85,
    staminaRegen: 6,
    weaponIds: ["wpn_primary", "mat-wire"],
    guaranteedRewardId: "wpn_primary",
    rewardIds: ["wpn_primary", "mat-tape", "mat-ceramic", "food-energy-bar"],
  },
  {
    id: "npc-com-scout",
    name: "조직폭력배",
    faction: "상업지구 폭력조직",
    role: "구역 갈취",
    reason:
      "상업지구 상가와 골목을 점거한 채 충격봉을 휘두르며 통행자를 위협합니다.",
    tier: 1,
    districtKinds: ["COMMERCIAL"],
    buildingCategories: ["COMMERCIAL", "CULTURAL"],
    isPatrolEligible: true,
    hp: 23,
    stamina: 85,
    staminaRegen: 6,
    weaponIds: ["mat-wire", "hanlim-control-baton", "mat-lens"],
    guaranteedRewardId: "hanlim-control-baton",
    rewardIds: [
      "hanlim-control-baton",
      "mat-lens",
      "mat-battery",
      "med-bandage",
    ],
  },
  {
    id: "npc-patrol-early",
    name: "초기 순찰 잔상",
    faction: "충돌 잔상",
    role: "도로 순찰",
    reason: "동일 시간대 도로를 순찰하던 무장 인원과 경로가 겹쳤습니다.",
    tier: 1,
    districtKinds: [
      "RESIDENTIAL",
      "COMMERCIAL",
      "INDUSTRIAL",
      "MEDICAL",
      "INFRA",
    ],
    isPatrolEligible: true,
    hp: 23,
    stamina: 85,
    staminaRegen: 6,
    weaponIds: ["mat-wire", "hanlim-control-baton"],
    guaranteedRewardId: "hanlim-control-baton",
    rewardIds: [
      "hanlim-control-baton",
      "mat-wire",
      "mat-tape",
      "food-ion-drink",
    ],
  },
  {
    id: "npc-hanlim-control",
    name: "탈주한 통제요원",
    faction: "탈주 인원",
    role: "시설 무단 점거",
    reason:
      "통제망에서 이탈한 전직 통제요원이 카빈을 챙긴 채 공공·중계 시설을 무단 점거하고 있습니다.",
    tier: 1,
    districtKinds: ["RESIDENTIAL", "COMMERCIAL", "INFRA"],
    buildingCategories: ["PUBLIC", "INFRA"],
    hp: 30,
    stamina: 85,
    staminaRegen: 6,
    weaponIds: ["hanlim-relief-carbine", "mat-wire"],
    guaranteedRewardId: "hanlim-relief-carbine",
    rewardIds: [
      "hanlim-relief-carbine",
      "mat-ceramic",
      "mat-relay",
      "med-bandage",
    ],
  },

  // =========================================================================
  // Tier 2: 초중반 (121~180분, 3슬롯, T1 1개 + 기초/재료 2)
  // =========================================================================
  {
    id: "npc-patrol-t2-early",
    name: "개조 무장 잔상",
    faction: "충돌 잔상",
    role: "초중반 파밍 개체",
    reason: "첫 1차 장비 개조를 마친 타 세계선 생존자와 동선이 겹쳤습니다.",
    tier: 2,
    districtKinds: [
      "RESIDENTIAL",
      "COMMERCIAL",
      "INDUSTRIAL",
      "MEDICAL",
      "INFRA",
    ],
    isPatrolEligible: true,
    hp: 56,
    stamina: 90,
    staminaRegen: 7,
    weaponIds: ["eq-log-t1", "mat-tape", "mat-wire"],
    rewardIds: ["eq-log-t1", "mat-tape", "mat-wire", "food-energy-bar"],
  },
  {
    id: "npc-com-t2-early",
    name: "상업지구 경비 청부인",
    faction: "무소속 용병",
    role: "상가 경비",
    reason: "개조 카빈을 챙긴 청부인이 상가 골목의 통행료를 요구합니다.",
    tier: 2,
    districtKinds: ["COMMERCIAL", "RESIDENTIAL"],
    buildingCategories: ["COMMERCIAL", "CULTURAL"],
    isPatrolEligible: true,
    hp: 54,
    stamina: 90,
    staminaRegen: 7,
    weaponIds: ["mat-lens", "eq-com-t1", "mat-tape"],
    rewardIds: ["eq-com-t1", "mat-lens", "mat-battery", "med-bandage"],
  },
  {
    id: "npc-ind-t2-early",
    name: "산업지구 현장 반장",
    faction: "산업지구 과격 노조",
    role: "작업장 통제",
    reason: "고압 충격봉으로 무장한 현장 반장이 작업장 진입을 가로막습니다.",
    tier: 2,
    districtKinds: ["INDUSTRIAL"],
    buildingCategories: ["LOGISTICS", "PUBLIC"],
    isPatrolEligible: true,
    hp: 56,
    stamina: 90,
    staminaRegen: 7,
    weaponIds: ["hanlim-control-baton", "mat-lighter", "mat-wire"],
    rewardIds: ["eq-pub-t1", "mat-titanium", "mat-tape", "food-combat-ration"],
  },
  {
    id: "npc-med-medic",
    name: "폭주한 생체실험체",
    faction: "비인가 실험체",
    role: "격리 이탈",
    reason:
      "비인가 생체실험으로 변질된 피험체가 응급 생체 팩을 몸에 부착한 채 폭주하고 있습니다.",
    tier: 2,
    districtKinds: ["MEDICAL"],
    buildingCategories: ["MEDICAL"],
    isPatrolEligible: true,
    hp: 46,
    stamina: 90,
    staminaRegen: 7,
    weaponIds: ["mat-wire", "wpn_lifesaver", "wpn_dagger"],
    guaranteedRewardId: "wpn_lifesaver",
    rewardIds: [
      "wpn_lifesaver",
      "mat-biogel",
      "mat-electrolyte",
      "med-tourniquet",
    ],
  },
  {
    id: "npc-inf-t2-early",
    name: "오작동 보안 중계체",
    faction: "폭주 자율기계",
    role: "중계망 방호",
    reason:
      "오류에 빠진 중계 보안 장치가 릴레이 코일을 가동하며 접근자를 경계합니다.",
    tier: 2,
    districtKinds: ["INFRA"],
    buildingCategories: ["INFRA"],
    isPatrolEligible: true,
    hp: 55,
    stamina: 90,
    staminaRegen: 7,
    weaponIds: ["eq-inf-t1", "hanlim-control-baton", "mat-relay"],
    rewardIds: [
      "eq-inf-t1",
      "mat-relay",
      "mat-battery",
      "hanlim-control-baton",
    ],
  },

  // =========================================================================
  // Tier 3: 중반 (181~240분, 4슬롯, T1 1~2개 + 재료 2)
  // =========================================================================
  {
    id: "npc-patrol-mid",
    name: "무장 생존자 잔상",
    faction: "충돌 잔상",
    role: "중반 파밍 개체",
    reason: "1차 장비 조합을 마친 타 세계선 생존자와 동선이 충돌했습니다.",
    tier: 3,
    districtKinds: [
      "RESIDENTIAL",
      "COMMERCIAL",
      "INDUSTRIAL",
      "MEDICAL",
      "INFRA",
    ],
    isPatrolEligible: true,
    hp: 69,
    stamina: 95,
    staminaRegen: 7,
    weaponIds: ["eq-log-t1", "eq-cul-t1", "mat-stimulant", "mat-wire"],
    rewardIds: [
      "eq-log-t1",
      "eq-cul-t1",
      "mat-stimulant",
      "food-combat-ration",
    ],
  },
  {
    id: "npc-com-marksman",
    name: "상업지구 저격 청부인",
    faction: "무소속 용병",
    role: "매복 저격",
    reason: "고층 상가에서 접근하는 생존자를 노리고 있습니다.",
    tier: 3,
    districtKinds: ["COMMERCIAL", "RESIDENTIAL"],
    buildingCategories: ["COMMERCIAL", "CULTURAL"],
    isPatrolEligible: true,
    hp: 66,
    stamina: 95,
    staminaRegen: 7,
    weaponIds: ["mat-lens", "hanlim-relief-carbine", "mat-wire", "wpn_sniper"],
    rewardIds: ["eq-com-t1", "mat-lens", "mat-battery", "wpn_sniper"],
  },
  {
    id: "npc-ind-enforcer",
    name: "과격한 노조원",
    faction: "산업지구 과격 노조",
    role: "작업장 봉쇄",
    reason:
      "강제 폐쇄에 반발해 산업·물류 작업장을 점거한 채 외부인의 출입을 무력으로 막고 있습니다.",
    tier: 3,
    districtKinds: ["INDUSTRIAL"],
    buildingCategories: ["LOGISTICS", "PUBLIC"],
    isPatrolEligible: true,
    hp: 68,
    stamina: 95,
    staminaRegen: 7,
    weaponIds: [
      "hanlim-control-baton",
      "wpn_dagger",
      "mat-lighter",
      "mat-wire",
    ],
    rewardIds: ["eq-pub-t1", "mat-titanium", "mat-fuel", "wpn_giant_slayer"],
  },
  {
    id: "npc-med-quarantine",
    name: "변이 임상 피험체",
    faction: "비인가 실험체",
    role: "생체 폭주",
    reason:
      "봉쇄된 병동의 생체 배양실에서 탈출한 변이 피험체가 극도의 공격성을 보입니다.",
    tier: 3,
    districtKinds: ["MEDICAL"],
    buildingCategories: ["MEDICAL"],
    isPatrolEligible: true,
    hp: 69,
    stamina: 95,
    staminaRegen: 7,
    weaponIds: [
      "mat-anticoagulant",
      "eq-log-t1",
      "mat-electrolyte",
      "mat-lighter",
    ],
    rewardIds: ["eq-med-t1", "mat-biogel", "mat-stimulant", "med-tourniquet"],
  },
  {
    id: "npc-inf-drone-op",
    name: "오작동 드론 통제체",
    faction: "폭주 자율기계",
    role: "통신망 오작동 방호",
    reason:
      "식별 코드가 손상된 자율 보안 장치가 모든 접근자를 침입자로 오인하고 화력을 전개합니다.",
    tier: 3,
    districtKinds: ["INFRA"],
    buildingCategories: ["INFRA"],
    isPatrolEligible: true,
    hp: 68,
    stamina: 95,
    staminaRegen: 8,
    weaponIds: ["eq-inf-t1", "mat-relay", "mat-wire", "hanlim-relief-carbine"],
    rewardIds: ["eq-inf-t1", "mat-relay", "mat-solenoid", "eq-summon-drone"],
  },

  // =========================================================================
  // Tier 4: 중후반 (241~300분, 4슬롯, T2 1개 + T1/재료 3)
  // =========================================================================
  {
    id: "npc-patrol-t4",
    name: "중무장 생존자 잔상",
    faction: "충돌 잔상",
    role: "중후반 무장 개체",
    reason:
      "2차 조합 장비 한 점을 완성한 타 세계선 생존자가 중앙 진입로에서 대치합니다.",
    tier: 4,
    districtKinds: [
      "RESIDENTIAL",
      "COMMERCIAL",
      "INDUSTRIAL",
      "MEDICAL",
      "INFRA",
    ],
    isPatrolEligible: true,
    hp: 108,
    stamina: 100,
    staminaRegen: 8,
    weaponIds: ["eq-log-t2a", "eq-cul-t1", "mat-stimulant", "mat-ceramic"],
    rewardIds: [
      "eq-log-t2a",
      "eq-cul-t1",
      "mat-stimulant",
      "med-hemostatic-injector",
    ],
  },
  {
    id: "npc-ind-t4",
    name: "산업지구 중장비 경비",
    faction: "산업지구 사설 경비",
    role: "설비 중장갑 방어",
    reason:
      "과충전 순환봉과 중장갑으로 무장한 경비원이 산업단지 요충지를 지키고 있습니다.",
    tier: 4,
    districtKinds: ["INDUSTRIAL", "COMMERCIAL"],
    buildingCategories: ["LOGISTICS", "PUBLIC"],
    isPatrolEligible: true,
    hp: 112,
    stamina: 100,
    staminaRegen: 8,
    weaponIds: ["eq-cul-t1", "mat-titanium", "mat-lighter", "mat-wire"],
    rewardIds: ["eq-pub-t2a", "mat-titanium", "mat-core", "med-trauma-kit"],
  },
  {
    id: "npc-inf-t4",
    name: "과부하 변전 감시체",
    faction: "폭주 자율기계",
    role: "변전망 과부하 방위",
    reason: "전술 마킹 카빈과 중계 코일을 연동한 감시체가 침입자를 추적합니다.",
    tier: 4,
    districtKinds: ["INFRA", "COMMERCIAL"],
    buildingCategories: ["INFRA", "COMMERCIAL"],
    isPatrolEligible: true,
    hp: 108,
    stamina: 100,
    staminaRegen: 8,
    weaponIds: ["eq-com-t2a", "eq-inf-t1", "mat-relay", "mat-ceramic"],
    rewardIds: ["eq-com-t2a", "eq-inf-t1", "mat-relay", "mat-solenoid"],
  },
  {
    id: "npc-med-t4",
    name: "증식 생체실험체",
    faction: "비인가 실험체",
    role: "생체 증식 폭주",
    reason: "신경 과활성 약물로 변이가 가속된 실험체가 병동 복도를 배회합니다.",
    tier: 4,
    districtKinds: ["MEDICAL", "RESIDENTIAL"],
    buildingCategories: ["MEDICAL"],
    isPatrolEligible: true,
    hp: 110,
    stamina: 100,
    staminaRegen: 8,
    weaponIds: [
      "mat-anticoagulant",
      "eq-log-t1",
      "mat-nanosuture",
      "mat-lighter",
    ],
    rewardIds: [
      "eq-med-t2b",
      "mat-anticoagulant",
      "mat-nanosuture",
      "med-tourniquet",
    ],
  },

  // =========================================================================
  // Tier 5: 후반 (301분+, 5슬롯, T2/유니크 + T1 + 재료)
  // =========================================================================
  {
    id: "npc-patrol-late",
    name: "완전 무장 생존자 잔상",
    faction: "충돌 잔상",
    role: "후반 완전 무장 개체",
    reason: "2차 조합을 끝낸 타 세계선 생존자가 탈출로를 두고 대치합니다.",
    tier: 5,
    districtKinds: [
      "RESIDENTIAL",
      "COMMERCIAL",
      "INDUSTRIAL",
      "MEDICAL",
      "INFRA",
    ],
    isPatrolEligible: true,
    hp: 135,
    stamina: 105,
    staminaRegen: 8,
    weaponIds: [
      "eq-cul-t1",
      "eq-log-t2a",
      "wpn_dagger",
      "mat-tape",
      "mat-wire",
    ],
    rewardIds: [
      "eq-cul-t2a",
      "eq-log-t2a",
      "eq-reactive-plate",
      "med-hemostatic-injector",
    ],
  },
  {
    id: "npc-ind-juggernaut",
    name: "과격한 사설 경비요원",
    faction: "산업지구 사설 경비",
    role: "시설 강경 진압",
    reason:
      "중장갑 방호구와 방전 해머로 산업단지 무단 진입자를 가차 없이 진압하는 과격 사설 경비요원입니다.",
    tier: 5,
    districtKinds: ["INDUSTRIAL", "COMMERCIAL"],
    buildingCategories: ["LOGISTICS", "PUBLIC"],
    isPatrolEligible: true,
    hp: 143,
    stamina: 105,
    staminaRegen: 8,
    weaponIds: [
      "eq-pub-t2b",
      "mat-tape",
      "mat-electrolyte",
      "wpn_primary",
      "mat-wire",
    ],
    rewardIds: ["eq-pub-t2b", "mat-core", "eq-summon-turret", "med-trauma-kit"],
  },
  {
    id: "npc-inf-architect",
    name: "폭주 변전소 방위기계",
    faction: "폭주 자율기계",
    role: "핵심 설비 과잉 방위",
    reason:
      "중첩 간섭으로 프로토콜이 붕괴된 자율 방위 시스템이 드론과 화망으로 모든 생체 반응을 제거합니다.",
    tier: 5,
    districtKinds: ["INFRA", "COMMERCIAL"],
    buildingCategories: ["INFRA", "COMMERCIAL"],
    isPatrolEligible: true,
    hp: 141,
    stamina: 105,
    staminaRegen: 8,
    weaponIds: [
      "eq-com-t2a",
      "eq-inf-t1",
      "eq-summon-drone",
      "mat-relay",
      "mat-ceramic",
    ],
    rewardIds: ["eq-inf-t2a", "eq-com-t2a", "eq-arc-emitter", "mat-core"],
  },
  {
    id: "npc-med-swarm",
    name: "군체화 생체실험체",
    faction: "비인가 실험체",
    role: "격리 붕괴",
    reason:
      "나노 생체 군체와 융합해 연구동 전체를 통제 불능 상태로 만든 최악의 생체실험 결과물입니다.",
    tier: 5,
    districtKinds: ["MEDICAL", "RESIDENTIAL"],
    buildingCategories: ["MEDICAL"],
    isPatrolEligible: true,
    hp: 139,
    stamina: 105,
    staminaRegen: 9,
    weaponIds: [
      "mat-anticoagulant",
      "eq-log-t1",
      "eq-summon-swarm",
      "mat-nanosuture",
      "mat-wire",
    ],
    rewardIds: [
      "eq-mono-katana",
      "eq-summon-swarm",
      "eq-med-t2a",
      "mat-nanosuture",
    ],
  },
];

const ARCHETYPE_BY_ID = new Map(
  ENEMY_ARCHETYPES.map((archetype) => [archetype.id, archetype]),
);

export function getEnemyArchetypeById(id: string): EnemyArchetype | undefined {
  return ARCHETYPE_BY_ID.get(id);
}

/**
 * 아키타입의 장착 무기 목록을 6슬롯 WeaponData 배열로 변환합니다.
 */
export function resolveEnemyArchetypeWeapons(
  archetype: EnemyArchetype,
): [
  WeaponData | null,
  WeaponData | null,
  WeaponData | null,
  WeaponData | null,
  WeaponData | null,
  WeaponData | null,
] {
  const slots: [
    WeaponData | null,
    WeaponData | null,
    WeaponData | null,
    WeaponData | null,
    WeaponData | null,
    WeaponData | null,
  ] = [null, null, null, null, null, null];

  for (
    let index = 0;
    index < Math.min(6, archetype.weaponIds.length);
    index++
  ) {
    const itemId = archetype.weaponIds[index];
    if (!itemId) continue;
    const item = getCatalogItemById(itemId);
    if (!item) continue;
    slots[index] = {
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
  }

  return slots;
}

export interface SelectEnemyArchetypeOptions {
  timeMinutes: number;
  districtId?: string;
  districtKind?: DistrictKind;
  buildingCategory?: BuildingCategory;
  patrolOnly?: boolean;
  seed?: number;
}

/**
 * 경과 시간, 구역 성격, 건물 카테고리를 반영해 적합한 SF 적 아키타입을 선택하고
 * 경과 시간에 맞춰 HP·스태미나·재생을 연속 보간해 반환합니다.
 */
export function selectEnemyArchetype(
  options: SelectEnemyArchetypeOptions,
): EnemyArchetype {
  const tier = resolveEnemyTier(options.timeMinutes, options.districtId);
  const basePool = options.patrolOnly
    ? ENEMY_ARCHETYPES.filter((a) => a.isPatrolEligible)
    : ENEMY_ARCHETYPES;

  const tierPool = basePool.filter((a) => a.tier === tier);
  const candidates = tierPool.length > 0 ? tierPool : basePool;

  let filtered = candidates;
  if (options.buildingCategory) {
    const byCategory = filtered.filter((a) =>
      a.buildingCategories?.includes(options.buildingCategory!),
    );
    if (byCategory.length > 0) filtered = byCategory;
  }
  if (options.districtKind) {
    const byDistrict = filtered.filter((a) =>
      a.districtKinds.includes(options.districtKind!),
    );
    if (byDistrict.length > 0) filtered = byDistrict;
  }

  const index =
    options.seed !== undefined
      ? Math.abs(Math.floor(options.seed)) % filtered.length
      : Math.floor(Math.random() * filtered.length);

  const selected = filtered[index] ?? ENEMY_ARCHETYPES[0]!;
  return scaleEnemyArchetypeForTime(
    selected,
    options.timeMinutes,
    options.districtId,
  );
}

/**
 * 아키타입 처치 시 지급할 보상 후보 목록을 반환합니다.
 * 확정 드랍(`guaranteedRewardId`)이 지정된 구역 특색 NPC는 해당 대표 장비를 우선(확정) 드랍합니다.
 */
export function resolveEnemyRewardIds(archetype: EnemyArchetype): string[] {
  if (archetype.guaranteedRewardId) {
    return [archetype.guaranteedRewardId];
  }
  return [...archetype.rewardIds];
}

/**
 * 특정 아이템을 확정 드랍(또는 후보 드랍)하는 적 아키타입 목록을 반환합니다.
 */
export function findEnemyArchetypesByDropId(itemId: string): EnemyArchetype[] {
  const guaranteed = ENEMY_ARCHETYPES.filter(
    (archetype) => archetype.guaranteedRewardId === itemId,
  );
  if (guaranteed.length > 0) return guaranteed;
  return ENEMY_ARCHETYPES.filter((archetype) =>
    archetype.rewardIds.includes(itemId),
  );
}
