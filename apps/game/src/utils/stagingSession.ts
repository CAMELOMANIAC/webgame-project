import type { StagingSession, StagingStep } from "@/atoms/stagingAtom";

export const STAGING_TOTAL_STEPS = 3;

export const STAGING_STEP_LABELS: Record<StagingStep, string> = {
  1: "생존자 선택",
  2: "장비 선택",
  3: "진입 지점 선택",
};

/** 보관한 단계는 같은 계정의 같은 생존자를 준비할 때만 이어 간다. */
export function resolveStagingStep(
  session: StagingSession | null,
  userId: string | null | undefined,
  characterId: string | null | undefined,
): StagingStep {
  return session &&
    session.userId === userId &&
    session.characterId === characterId
    ? session.step
    : 1;
}
