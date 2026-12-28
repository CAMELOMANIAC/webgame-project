import { atom } from "jotai";

// 전투 캔버스 위를 덮는 HUD 요소
// - top: 해당 요소의 하단까지 가려짐 (예: 전투 로그)
// - bottom: 해당 요소의 상단부터 가려짐 (예: 하단 상태/장비 패널)
export type BattleOccluderEdge = "top" | "bottom";

export interface BattleOccluder {
  element: HTMLElement;
  edge: BattleOccluderEdge;
}

export const battleOccludersAtom = atom<BattleOccluder[]>([]);

// 전투 캔버스에서 직접 클릭해 고정 선택한 유닛(적/소환물) ID (null이면 현재 턴 행동 유닛 자동 포커스)
export const selectedCombatantIdAtom = atom<string | null>(null);

// 3D 전투 컨트롤러에서 전경 플레이어 빌보드로 전달하는 액션 신호
export interface CombatForegroundSignalEvent {
  type: "LUNGE" | "HIT" | "DEATH";
  seq: number;
}

export const combatForegroundSignalAtom =
  atom<CombatForegroundSignalEvent | null>(null);

// 퇴각 선택 가능 시 전장 디밍 스포트라이트 활성 여부 (필드 라우트 리렌더 격리)
export const isRetreatSpotlightAtom = atom(false);
