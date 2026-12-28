export const STAT_LABELS = {
  hp: "체력",
  stamina: "스태미나",
  fatigue: "피로도",
  weight: "적재",
  shield: "보호막",
  damage: "피해",
  cooldown: "재사용",
  cast: "시전",
  value: "가치",
  quantity: "수량",
  crit: "치명타",
} as const;

export const COMBAT_LABELS = {
  crit: "치명타",
  critAlert: "치명타!",
  buff: "강화",
  overload: "과부하",
  system: "시스템",
} as const;

export type StatLabelKey = keyof typeof STAT_LABELS;
export type CombatLabelKey = keyof typeof COMBAT_LABELS;
