import { useQuery } from "@tanstack/react-query";
import type { Monster } from "@webgame/types";

import { API_BASE_URL, apiFetch } from "../api";
import { readApiResponse } from "../request";

export interface MonsterWeaponResponse {
  id: string;
  slotIndex: number;
  weaponMaster: {
    id: string;
    name: string;
    weight: number;
    value: number;
    damage: number;
    staminaCost: number;
    cooldownTicks: number;
    castTicks: number;
    description: string;
  };
}

export interface MonsterMasterResponse {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  staminaRegen: number;
  level: number;
  weapons: MonsterWeaponResponse[];
}

/**
 * 특정 레벨에 맞는 몬스터 데이터를 서버에서 가져오는 커스텀 훅
 */
export const useGetMonster = (level: number) => {
  return useQuery<Monster>({
    queryKey: ["monster", level],
    queryFn: async (): Promise<Monster> => {
      const response = await apiFetch(
        `${API_BASE_URL}/monster/match?level=${level}`,
      );

      const data = await readApiResponse<MonsterMasterResponse>(
        response,
        response.status === 404
          ? "해당 레벨의 적 정보를 찾을 수 없습니다."
          : "적 정보를 불러오지 못했습니다.",
      );

      // 서버의 WeaponMaster 데이터를 게임 엔진에서 사용하는 Weapon 규격으로 변환
      const weapons: Monster["weapons"] = [null, null, null, null, null, null];

      data.weapons.forEach((w) => {
        if (w.slotIndex >= 0 && w.slotIndex < 6) {
          weapons[w.slotIndex] = {
            id: w.weaponMaster.id,
            name: w.weaponMaster.name,
            weight: w.weaponMaster.weight,
            value: w.weaponMaster.value,
            damage: w.weaponMaster.damage,
            staminaCost: w.weaponMaster.staminaCost,
            cooldownTicks: w.weaponMaster.cooldownTicks,
            castTicks: w.weaponMaster.castTicks,
            currentCooldown: 0,
            use: () => [], // 클라이언트 사이드에서는 빈 함수 처리
          };
        }
      });

      return {
        id: data.id,
        name: data.name,
        hp: data.hp,
        maxHp: data.maxHp,
        stamina: data.stamina,
        maxStamina: data.maxStamina,
        staminaRegen: data.staminaRegen,
        weapons: weapons,
      };
    },
    enabled: level > 0,
  });
};
