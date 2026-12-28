import type { WeaponData } from "@webgame/types";

/** 카메라 줌/흔들림 등 기존 로직이 쓰는 큰 분류 */
export type AttackEffectFamily = "BURST" | "SNIPE" | "SLASH" | "BLUNT";

export type WeaponFxKind =
  // 근접 · 도검
  | "BLADE_ARC"
  | "DOUBLE_STAB"
  | "FLURRY"
  | "PIERCE_THRUST"
  | "RESONANT_SLASH"
  | "WAVE_CRESCENT"
  | "WIDE_SWEEP"
  | "IAI_CUT"
  // 근접 · 타격/방호
  | "CRATER_SMASH"
  | "BLUNT_HIT"
  | "SHOCK_BATON"
  | "SPIN_DISCHARGE"
  | "DISCHARGE_HAMMER"
  | "PLATE_SLAM"
  // 근접 · 기타
  | "NEEDLE_JAB"
  | "CHEM_SPLASH"
  | "SPARK_JAB"
  | "SWARM_BITE"
  // 원거리 · 총기
  | "CARBINE_BURST"
  | "AIMED_SHOT"
  | "MARK_SHOT"
  | "TWIN_SHOT"
  | "SNIPER_SHOT"
  | "CHILI_SPRAY"
  | "HEAVY_GUN"
  // 원거리 · 기계/화학
  | "PULSE_PACKET"
  | "RESONANCE_WAVE"
  | "BIPOLAR_ARC"
  | "ARC_ZAP"
  | "CHEM_SPIT"
  | "MISSILE";

export interface WeaponFxProfile {
  kind: WeaponFxKind;
  family: AttackEffectFamily;
  /** 근접 돌진 모션 사용 여부 */
  melee: boolean;
  /** 공격자가 플레이어일 때의 화면 흔들림 세기 */
  shake: number;
}

const PROFILE_BY_KIND: Readonly<
  Record<WeaponFxKind, Omit<WeaponFxProfile, "kind">>
> = {
  BLADE_ARC: { family: "SLASH", melee: true, shake: 5 },
  DOUBLE_STAB: { family: "SLASH", melee: true, shake: 4 },
  FLURRY: { family: "SLASH", melee: true, shake: 5 },
  PIERCE_THRUST: { family: "SLASH", melee: true, shake: 7 },
  RESONANT_SLASH: { family: "SLASH", melee: true, shake: 6 },
  WAVE_CRESCENT: { family: "SLASH", melee: true, shake: 7 },
  WIDE_SWEEP: { family: "SLASH", melee: true, shake: 7 },
  IAI_CUT: { family: "SLASH", melee: true, shake: 9 },
  CRATER_SMASH: { family: "BLUNT", melee: true, shake: 14 },
  BLUNT_HIT: { family: "BLUNT", melee: true, shake: 8 },
  SHOCK_BATON: { family: "BLUNT", melee: true, shake: 6 },
  SPIN_DISCHARGE: { family: "BLUNT", melee: true, shake: 7 },
  DISCHARGE_HAMMER: { family: "BLUNT", melee: true, shake: 11 },
  PLATE_SLAM: { family: "BLUNT", melee: true, shake: 10 },
  NEEDLE_JAB: { family: "SLASH", melee: true, shake: 3 },
  CHEM_SPLASH: { family: "SLASH", melee: true, shake: 4 },
  SPARK_JAB: { family: "SLASH", melee: true, shake: 4 },
  SWARM_BITE: { family: "SLASH", melee: true, shake: 2 },
  CARBINE_BURST: { family: "BURST", melee: false, shake: 3 },
  AIMED_SHOT: { family: "BURST", melee: false, shake: 5 },
  MARK_SHOT: { family: "BURST", melee: false, shake: 5 },
  TWIN_SHOT: { family: "BURST", melee: false, shake: 5 },
  SNIPER_SHOT: { family: "SNIPE", melee: false, shake: 9 },
  CHILI_SPRAY: { family: "BURST", melee: false, shake: 2 },
  HEAVY_GUN: { family: "BURST", melee: false, shake: 6 },
  PULSE_PACKET: { family: "BURST", melee: false, shake: 2 },
  RESONANCE_WAVE: { family: "BURST", melee: false, shake: 4 },
  BIPOLAR_ARC: { family: "BURST", melee: false, shake: 5 },
  ARC_ZAP: { family: "BURST", melee: false, shake: 5 },
  CHEM_SPIT: { family: "BURST", melee: false, shake: 2 },
  MISSILE: { family: "BURST", melee: false, shake: 6 },
};

/** 장비 ID별 고유 연출 (태그 기반 기본 연출보다 우선) */
const FX_BY_WEAPON_ID: Readonly<Record<string, WeaponFxKind>> = {
  // 기본/제식 장비
  wpn_primary: "BLADE_ARC",
  wpn_dagger: "DOUBLE_STAB",
  wpn_secondary: "DOUBLE_STAB",
  wpn_greatsword: "WIDE_SWEEP",
  wpn_sniper: "SNIPER_SHOT",
  wpn_giant_slayer: "CRATER_SMASH",
  "hanlim-relief-carbine": "CARBINE_BURST",
  "hanlim-control-baton": "SHOCK_BATON",
  // 물류
  "eq-log-t1": "DOUBLE_STAB",
  "eq-log-t2a": "FLURRY",
  "eq-log-t2b": "PIERCE_THRUST",
  // 상업
  "eq-com-t1": "AIMED_SHOT",
  "eq-com-t2a": "MARK_SHOT",
  "eq-com-t2b": "TWIN_SHOT",
  // 공공
  "eq-pub-t1": "SHOCK_BATON",
  "eq-pub-t2a": "SPIN_DISCHARGE",
  "eq-pub-t2b": "DISCHARGE_HAMMER",
  // 기반
  "eq-inf-t1": "PULSE_PACKET",
  "eq-inf-t2a": "RESONANCE_WAVE",
  "eq-inf-t2b": "BIPOLAR_ARC",
  // 의료
  "eq-med-t2b": "NEEDLE_JAB",
  // 문화
  "eq-cul-t1": "RESONANT_SLASH",
  "eq-cul-t2a": "WAVE_CRESCENT",
  "eq-cul-t2b": "WIDE_SWEEP",
  // 고유 장비
  "eq-chem-canister": "CHILI_SPRAY",
  "eq-reactive-plate": "PLATE_SLAM",
  "eq-arc-emitter": "ARC_ZAP",
  "eq-mono-katana": "IAI_CUT",
  // 소환수
  "summon-recon-drone": "MISSILE",
  "summon-nano-swarm": "SWARM_BITE",
  "summon-heavy-turret": "HEAVY_GUN",
};

type WeaponLike = Pick<WeaponData, "id" | "tags"> & { masterId?: string };

function resolveKindByTags(tags: readonly string[]): WeaponFxKind {
  const has = (tag: string) => tags.includes(tag);
  if (has("FIREARM")) return "CARBINE_BURST";
  if (has("RANGED")) return has("CHEM") ? "CHEM_SPIT" : "PULSE_PACKET";
  if (has("BLADE")) return "BLADE_ARC";
  if (has("BLUNT")) return has("TECH") ? "SHOCK_BATON" : "BLUNT_HIT";
  if (has("BIO")) return "NEEDLE_JAB";
  if (has("CHEM")) return "CHEM_SPLASH";
  if (has("TECH")) return "SPARK_JAB";
  if (has("ARMOR")) return "PLATE_SLAM";
  return "BLADE_ARC";
}

/** 연출 결정 순서: 장비 마스터 ID → 장비 ID → 태그 */
export function resolveWeaponFx(
  weapon: WeaponLike | null | undefined,
): WeaponFxProfile {
  const kind =
    (weapon?.masterId ? FX_BY_WEAPON_ID[weapon.masterId] : undefined) ??
    (weapon ? FX_BY_WEAPON_ID[weapon.id] : undefined) ??
    resolveKindByTags(weapon?.tags ?? []);
  return { kind, ...PROFILE_BY_KIND[kind] };
}
