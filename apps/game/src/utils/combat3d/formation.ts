import type { BattleLog, PlayerState } from "@webgame/types";

import { yawToForwardXZ } from "@/utils/map3d/cameraController";

import type { CombatAnchor3D, FormationSlot3D } from "./types";

// 전투 좌표 단위. 씬에 그릴 때 COMBAT_WORLD_SCALE로 줄어든다.
/** 이름 카드 폭보다 넓어 옆 적의 카드와 겹치지 않는 간격 */
const ENEMY_COLUMN_GAP = 21;
const ENEMY_FRONT_FORWARD = 50;
/** 뒷줄은 앞줄 사이로 카드가 올라와 보일 만큼 멀리 선다. */
const ENEMY_ROW_DEPTH = 60;
const ENEMY_MAX_COLUMNS = 3;

const ENEMY_SUMMON_Y = 2;

// 왼쪽 아래의 생존자와 가운데 적을 피해 오른쪽·왼쪽에 위아래로 나눠 띄운다.
const ALLY_SUMMON_SLOTS = [
  { forward: -30, lateral: 8.9, y: 2.9 },
  { forward: 28, lateral: -18, y: 7 },
  { forward: 14, lateral: 16.5, y: 11.3 },
  { forward: 60, lateral: -27.5, y: 22.5 },
] as const;
const ALLY_SUMMON_TIER_DEPTH = 24;

/** 앞줄을 먼저 채우고 남는 자리와 뒷줄을 차례로 돌려주는 적 배치 자리 */
function computeEnemySlots(
  enemyCount: number,
  totalCount: number,
): Array<{ forward: number; lateral: number }> {
  const frontCount = Math.min(enemyCount, ENEMY_MAX_COLUMNS);
  const slots = Array.from({ length: frontCount }, (_, index) => ({
    forward: ENEMY_FRONT_FORWARD,
    lateral: (index - (frontCount - 1) / 2) * ENEMY_COLUMN_GAP,
  }));
  if (frontCount === 1) {
    slots.push(
      { forward: ENEMY_FRONT_FORWARD, lateral: ENEMY_COLUMN_GAP },
      { forward: ENEMY_FRONT_FORWARD, lateral: -ENEMY_COLUMN_GAP },
    );
  }

  // 앞줄과 반 칸씩 어긋나게 세운다.
  for (let row = 1; slots.length < totalCount; row++) {
    const isOffsetRow = (frontCount % 2 === 1) === (row % 2 === 1);
    const columns = isOffsetRow ? [-0.5, 0.5, -1.5, 1.5] : [0, -1, 1];
    for (const column of columns) {
      slots.push({
        forward: ENEMY_FRONT_FORWARD + ENEMY_ROW_DEPTH * row,
        lateral: column * ENEMY_COLUMN_GAP,
      });
    }
  }
  return slots;
}

/**
 * 플레이어 앵커 기준 전방에 적과 적 소환수를 줄지어 세우고 아군 소환수를 곁에 둔다.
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

  const aliveSummons = summonedUnits.filter((s) => !deadIds.has(s.id));
  const allySummons: PlayerState[] = [];
  const enemySummons: PlayerState[] = [];

  for (const summon of aliveSummons) {
    const isAlly = Boolean(
      (selfTeamId && summon.teamId === selfTeamId) ||
      summon.summonerId === characterId,
    );
    if (isAlly) {
      allySummons.push(summon);
    } else {
      enemySummons.push(summon);
    }
  }

  const enemyUnits = [
    ...enemies.map((unit) => ({ unit, isSummon: false })),
    ...enemySummons.map((unit) => ({ unit, isSummon: true })),
  ];
  const enemySlots = computeEnemySlots(enemies.length, enemyUnits.length);
  enemyUnits.forEach(({ unit, isSummon }, index) => {
    const slot = enemySlots[index]!;
    result.set(unit.id, {
      ...toWorld(slot.forward, slot.lateral, isSummon ? ENEMY_SUMMON_Y : 0),
      isAlly: false,
      isSummon,
    });
  });

  allySummons.forEach((summon, index) => {
    const slot = ALLY_SUMMON_SLOTS[index % ALLY_SUMMON_SLOTS.length]!;
    const tier = Math.floor(index / ALLY_SUMMON_SLOTS.length);
    result.set(summon.id, {
      ...toWorld(
        slot.forward + tier * ALLY_SUMMON_TIER_DEPTH,
        slot.lateral,
        slot.y,
      ),
      isAlly: true,
      isSummon: true,
    });
  });

  return result;
}

/**
 * 좌하단 전경 플레이어 빌보드와 3D 탄도/궤적 방향을 일치시키기 위한
 * 발사·피격 기준점을 반환한다.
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
    x: anchor.originX - fwdX * 12 - rightX * 11,
    y: 1.4,
    z: anchor.originZ - fwdZ * 12 - rightZ * 11,
  };
}
