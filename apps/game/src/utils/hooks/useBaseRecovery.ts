import {
  BASE_RECOVERY_RULES,
  type BaseRecoveryResult,
  calculateLiveBaseRecovery,
} from "@webgame/types";
import { useEffect, useState } from "react";

import { createVisibilityAwareInterval } from "@/utils/pageVisibility";
import {
  SHARED_SECOND_CLOCK_INTERVAL_MS,
  useSharedSecondClock,
} from "@/utils/sharedClock";

export function formatRecoveryCountdown(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "--:--";
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export interface ZeroHpRecoveryInfo {
  isZeroHp: boolean;
  isRecovering: boolean;
  deployableInMs: number | null;
  fullHpInMs: number | null;
}

export function calculateZeroHpRecoveryInfo(
  character: { isRaiding: boolean; maxHp: number } | null | undefined,
  recovery: BaseRecoveryResult,
): ZeroHpRecoveryInfo {
  if (!character || character.isRaiding || recovery.hp > 0) {
    return {
      isZeroHp: false,
      isRecovering: recovery.isRecovering,
      deployableInMs: null,
      fullHpInMs: null,
    };
  }

  if (!recovery.isRecovering) {
    return {
      isZeroHp: true,
      isRecovering: false,
      deployableInMs: null,
      fullHpInMs: null,
    };
  }

  const nextTickMs = recovery.nextTickInMs ?? BASE_RECOVERY_RULES.intervalMs;
  const remainingHpToFull = Math.max(0, character.maxHp - recovery.hp);
  const ticksToFull = Math.ceil(
    remainingHpToFull / BASE_RECOVERY_RULES.hpPerInterval,
  );
  const fullHpInMs =
    ticksToFull > 0
      ? nextTickMs +
        Math.max(0, ticksToFull - 1) * BASE_RECOVERY_RULES.intervalMs
      : 0;

  return {
    isZeroHp: true,
    isRecovering: true,
    deployableInMs: nextTickMs,
    fullHpInMs,
  };
}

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
    const timer = createVisibilityAwareInterval({
      intervalMs,
      onTick: () => {
        setCustomNowMs(Date.now());
      },
    });
    return () => timer.stop();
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
