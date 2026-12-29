import { atom } from "jotai";

export type StagingStep = 1 | 2 | 3;

export interface StagingSession {
  userId: string;
  characterId: string;
  step: StagingStep;
  startNodeId: number | null;
}

/** 다른 화면에 다녀와도 이어서 준비할 수 있게, 진행하던 탐사 준비 단계를 보관한다. */
export const stagingSessionAtom = atom<StagingSession | null>(null);
