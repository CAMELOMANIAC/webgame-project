import {
  type BaseRecoveryResult,
  calculateLiveBaseRecovery,
} from "@webgame/types";
import { useEffect, useState } from "react";

import {
  SHARED_SECOND_CLOCK_INTERVAL_MS,
  useSharedSecondClock,
} from "@/utils/sharedClock";

export interface RecoverableCharacter {
  hp: number;
  maxHp: number;
  fatigue: number;
  maxFatigue: number;
  isRaiding: boolean;
  returnedAt?: string | null;
  serverTime?: string;
}

const EMPTY_RECOVERY: BaseRecoveryResult = {
  hp: 0,
  fatigue: 0,
  isRecovering: false,
  nextTickInMs: null,
};

export function useRecoveryClock(enabled: boolean, intervalMs = 1000): number {
  const useSharedClock = intervalMs === SHARED_SECOND_CLOCK_INTERVAL_MS;
  const sharedNowMs = useSharedSecondClock(enabled && useSharedClock);
  const [customNowMs, setCustomNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled || useSharedClock) return;
    setCustomNowMs(Date.now());
    const id = window.setInterval(() => {
      setCustomNowMs(Date.now());
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [enabled, intervalMs, useSharedClock]);

  return useSharedClock ? sharedNowMs : customNowMs;
}

export function useBaseRecovery(
  character: RecoverableCharacter | null | undefined,
): BaseRecoveryResult {
  const [responseAtMs, setResponseAtMs] = useState(() => Date.now());

  useEffect(() => {
    setResponseAtMs(Date.now());
  }, [
    character?.hp,
    character?.fatigue,
    character?.isRaiding,
    character?.returnedAt,
    character?.serverTime,
  ]);

  const initial = character
    ? calculateLiveBaseRecovery({
        hp: character.hp,
        maxHp: character.maxHp,
        fatigue: character.fatigue,
        maxFatigue: character.maxFatigue,
        isRaiding: character.isRaiding,
        returnedAt: character.returnedAt,
        serverTime: character.serverTime,
        elapsedSinceResponseMs: 0,
      })
    : EMPTY_RECOVERY;

  const nowMs = useRecoveryClock(initial.isRecovering, 1000);

  if (!character) return EMPTY_RECOVERY;
  if (!initial.isRecovering) return initial;

  return calculateLiveBaseRecovery({
    hp: character.hp,
    maxHp: character.maxHp,
    fatigue: character.fatigue,
    maxFatigue: character.maxFatigue,
    isRaiding: character.isRaiding,
    returnedAt: character.returnedAt,
    serverTime: character.serverTime,
    elapsedSinceResponseMs: Math.max(0, nowMs - responseAtMs),
  });
}
