import type { BattleLog, PlayerState } from "@webgame/types";

import { yawToForwardXZ } from "@/utils/map3d/cameraController";

import type { CombatAnchor3D, FormationSlot3D } from "./types";

/** 승인된 3D 전투 기본 경사 시점 (42°) */
export const COMBAT_PITCH_RAD = (42 * Math.PI) / 180;
/** 교전 시 줌 배율 (거리 위 전방 대치 구도) */
export const COMBAT_NAV_SCALE = 4.2;

const ENEMY_SINGLE_FORWARD = 50;
const ENEMY_BASE_FORWARD = 46;
const ENEMY_DEPTH_STEP = 10;
const ENEMY_LATERAL_SPREAD = 22;

const ALLY_SUMMON_FORWARD = 24;
const ALLY_SUMMON_HOVER_Y = 7;
const ALLY_SUMMON_LATERAL_BASE = 22;

const ENEMY_SUMMON_BACK_OFFSET = 7;
const ENEMY_SUMMON_LATERAL_OFFSET = 14;

/**
 * 플레이어 앵커 기준 전방 부채꼴 적 배치 + 아군/적 소환수 측면 배치를 계산한다.
 * 동일한 입력에서는 항상 결정론적 좌표를 반환해 리렌더 시 점프하지 않는다.
 */
export function computeCombatFormation(
  anchor: CombatAnchor3D,
  battleLog: BattleLog | null | undefined,
  characterId: string | undefined,
  summonedUnits: readonly PlayerState[],
  deadIds: ReadonlySet<string>,
): Map<string, FormationSlot3D> {
  const result = new Map<string, FormationSlot3D>();
  if (!battleLog) return result;

  const { fwdX, fwdZ } = yawToForwardXZ(anchor.yawRad);
  // fwd × worldUp(0,1,0) = (-fwdZ, 0, fwdX)
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const toWorld = (forward: number, lateral: number, y: number) => ({
    x: anchor.originX + fwdX * forward + rightX * lateral,
    y,
    z: anchor.originZ + fwdZ * forward + rightZ * lateral,
  });

  const selfPlayer = battleLog.initialState.players.find(
    (p) => p.id === characterId,
  );
  const selfTeamId = selfPlayer?.teamId;

  const enemies = battleLog.initialState.players.filter(
    (p) =>
      (selfTeamId ? p.teamId !== selfTeamId : p.id !== characterId) &&
      !deadIds.has(p.id),
  );

  const enemyCount = enemies.length;
  enemies.forEach((enemy, index) => {
    let forward = ENEMY_SINGLE_FORWARD;
    let lateral = 0;

    if (enemyCount === 1) {
      forward = ENEMY_SINGLE_FORWARD;
      lateral = 0;
    } else {
      const normalized = enemyCount > 1 ? index / (enemyCount - 1) - 0.5 : 0; // [-0.5, 0.5]
      const span = Math.min(2.2, 1 + (enemyCount - 2) * 0.45);
      lateral = normalized * ENEMY_LATERAL_SPREAD * 2 * span;
      // 중앙 적은 조금 더 뒤, 바깥쪽 적은 살짝 앞으로 부채꼴 형성
      const arcDepth = (1 - Math.abs(normalized) * 1.4) * ENEMY_DEPTH_STEP;
      const stagger = index % 2 === 0 ? 0 : 6;
      forward = ENEMY_BASE_FORWARD + arcDepth + stagger;
    }

    const pos = toWorld(forward, lateral, 0);
    result.set(enemy.id, {
      ...pos,
      isAlly: false,
      isSummon: false,
    });
  });

  const aliveSummons = summonedUnits.filter((s) => !deadIds.has(s.id));
  const allySummons: PlayerState[] = [];
  const enemySummonsBySummoner = new Map<string, PlayerState[]>();

  for (const summon of aliveSummons) {
    const isAlly = Boolean(
      (selfTeamId && summon.teamId === selfTeamId) ||
      summon.summonerId === characterId,
    );
    if (isAlly) {
      allySummons.push(summon);
    } else {
      const key = summon.summonerId ?? "enemy-default";
      const list = enemySummonsBySummoner.get(key) ?? [];
      list.push(summon);
      enemySummonsBySummoner.set(key, list);
    }
  }

  allySummons.forEach((summon, idx) => {
    const side = idx % 2 === 0 ? -1 : 1;
    const tier = Math.floor(idx / 2);
    const lateral = side * (ALLY_SUMMON_LATERAL_BASE + tier * 10);
    const forward = ALLY_SUMMON_FORWARD + tier * 6;
    const pos = toWorld(forward, lateral, ALLY_SUMMON_HOVER_Y);
    result.set(summon.id, {
      ...pos,
      isAlly: true,
      isSummon: true,
    });
  });

  const fallbackEnemySlot =
    enemies.length > 0 ? result.get(enemies[0]!.id) : undefined;

  for (const [summonerId, summons] of enemySummonsBySummoner.entries()) {
    const originSlot = result.get(summonerId) ??
      fallbackEnemySlot ?? {
        ...toWorld(ENEMY_SINGLE_FORWARD, 0, 0),
        isAlly: false,
        isSummon: false,
      };
    summons.forEach((summon, idx) => {
      const side = idx % 2 === 0 ? 1 : -1;
      const tier = Math.floor(idx / 2) + 1;
      result.set(summon.id, {
        x:
          originSlot.x +
          rightX * (side * ENEMY_SUMMON_LATERAL_OFFSET * tier) -
          fwdX * ENEMY_SUMMON_BACK_OFFSET,
        y: 2,
        z:
          originSlot.z +
          rightZ * (side * ENEMY_SUMMON_LATERAL_OFFSET * tier) -
          fwdZ * ENEMY_SUMMON_BACK_OFFSET,
        isAlly: false,
        isSummon: true,
      });
    });
  }

  return result;
}

/**
 * 좌하단 전경 플레이어 빌보드와 3D 탄도/궤적 방향을 일치시키기 위한
 * 월드 공간 발사·피격 기준점을 반환한다.
 */
export function computePlayerMuzzleWorldPos(anchor: CombatAnchor3D): {
  x: number;
  y: number;
  z: number;
} {
  const { fwdX, fwdZ } = yawToForwardXZ(anchor.yawRad);
  const rightX = -fwdZ;
  const rightZ = fwdX;
  return {
    x: anchor.originX + fwdX * 12 - rightX * 8,
    y: 8,
    z: anchor.originZ + fwdZ * 12 - rightZ * 8,
  };
}

/**
 * 42° 전방 대치 구도에서 상단 CombatLog와 하단 HUD 사이의 안전 영역에
 * 전방 적 부채꼴이 깔끔하게 들어오도록 카메라 타겟 XZ를 계산한다.
 */
export function computeCombatCameraTarget(
  anchor: CombatAnchor3D,
  distance: number,
  safeCenterOffsetRatioY = 0,
): { targetX: number; targetZ: number } {
  const { fwdX, fwdZ } = yawToForwardXZ(anchor.yawRad);
  // 기본 전방 이동(+28)에 안전 영역 수직 보정을 더한다.
  const lead = 28 + safeCenterOffsetRatioY * distance * 0.4;
  return {
    targetX: anchor.originX + fwdX * lead,
    targetZ: anchor.originZ + fwdZ * lead,
  };
}
