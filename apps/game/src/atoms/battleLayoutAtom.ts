import { atom } from "jotai";

import {
  type BattlePlaybackSpeed,
  battlePlaybackSpeedAtom,
} from "@/atoms/globalAtom";

// 전투 캔버스 위를 덮는 HUD 요소
// - top: 해당 요소의 하단까지 가려짐 (예: 전투 로그)
// - bottom: 해당 요소의 상단부터 가려짐 (예: 하단 상태/장비 패널)
export type BattleOccluderEdge = "top" | "bottom";

export interface BattleOccluder {
  element: HTMLElement;
  edge: BattleOccluderEdge;
}

export const battleOccludersAtom = atom<BattleOccluder[]>([]);

// 전투 캔버스에서 직접 눌러 무장 시트를 연 유닛(적/소환물) ID
export const selectedCombatantIdAtom = atom<string | null>(null);

// 실제 재생 배속: 무장 시트를 보는 동안은 멈추고, 닫으면 고른 배속으로 돌아간다
export const combatPlaybackRateAtom = atom<BattlePlaybackSpeed>((get) =>
  get(selectedCombatantIdAtom) === null ? get(battlePlaybackSpeedAtom) : 0,
);

// 무장 시트가 화면을 덮는 동안 퇴각 버튼을 옮겨 그릴 자리
export const combatSheetRetreatHostAtom = atom<HTMLElement | null>(null);

// 3D 전투 컨트롤러에서 전경 플레이어 빌보드로 전달하는 액션 신호
export interface CombatForegroundSignalEvent {
  type: "LUNGE" | "HIT" | "DEATH";
  seq: number;
}

export const combatForegroundSignalAtom =
  atom<CombatForegroundSignalEvent | null>(null);

// 퇴각 선택 가능 시 전장 디밍 스포트라이트 활성 여부 (필드 라우트 리렌더 격리)
export const isRetreatSpotlightAtom = atom(false);
