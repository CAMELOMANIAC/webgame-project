import type { EnemyNoiseSignal } from "@webgame/types";

import type { NoiseRipple3DController } from "./noiseRipple3d";

export const NOISE_PULSE_SECONDS = 1.1;
export const NOISE_ECHO_DELAY_SECONDS = 0.25;
export const NOISE_ECHO_STRENGTH = 0.55;
export const NOISE_IDLE_MIN_DELAY_MS = 250;
export const NOISE_IDLE_MAX_DELAY_MS = 1450;
export const NOISE_IDLE_JITTER_PX = 8;

const NOISE_PULSE_DURATION_MS =
  (NOISE_PULSE_SECONDS + NOISE_ECHO_DELAY_SECONDS) * 1000;

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function waveAt(elapsedSec: number, strength: number) {
  const progress = Math.min(elapsedSec / NOISE_PULSE_SECONDS, 1);
  const attack = Math.min(progress / 0.18, 1);
  const envelope = attack * (1 - progress) * 1.25;
  return {
    radiusScale: 0.2 + 0.8 * easeOutCubic(progress),
    strength: strength * envelope,
  };
}

interface NoiseWaveEntry {
  phase: "waiting" | "pulsing";
  startTimeMs: number;
  nextDueMs: number;
  retiring: boolean;
}

export interface NoiseWaveSyncOptions {
  isCombat: boolean;
  isNavigating: boolean;
  reducedMotion: boolean;
}

export interface NoiseWaveSchedulerOptions {
  ripple: NoiseRipple3DController;
  requestRender: () => void;
  isDocumentHidden?: () => boolean;
  setTimer?: (callback: () => void, delayMs: number) => number;
  clearTimer?: (handle: number) => void;
  random?: () => number;
}

export interface NoiseWaveScheduler {
  syncAreas: (
    areas: readonly EnemyNoiseSignal[],
    nowMs: number,
    options: NoiseWaveSyncOptions,
  ) => void;
  update: (nowMs: number, isNavigating: boolean) => boolean;
  pause: () => void;
  resume: (nowMs: number) => void;
  clear: () => void;
  dispose: () => void;
  hasActivePulses: () => boolean;
  hasWakeTimer: () => boolean;
  getEntryCount: () => number;
}

/**
 * 모든 활성 적 소음 구역을 단일 상태 맵에서 관리하고,
 * 펄스 진행은 메인 렌더 틱에서 처리하며 유휴 대기 구간은 단일 next-due 타이머만 예약하는 스케줄러.
 */
export function createNoiseWaveScheduler(
  options: NoiseWaveSchedulerOptions,
): NoiseWaveScheduler {
  const {
    ripple,
    requestRender,
    isDocumentHidden = () =>
      typeof document !== "undefined" && document.visibilityState === "hidden",
    setTimer = (cb, delayMs) => window.setTimeout(cb, delayMs),
    clearTimer = (id) => window.clearTimeout(id),
    random = () => Math.random(),
  } = options;

  const entries = new Map<string, NoiseWaveEntry>();
  let wakeTimerId: number | null = null;
  let reducedMotionActive = false;
  let paused = false;
  let disposed = false;

  const cancelWakeTimer = () => {
    if (wakeTimerId !== null) {
      clearTimer(wakeTimerId);
      wakeTimerId = null;
    }
  };

  const hasPulsingEntry = () => {
    for (const entry of entries.values()) {
      if (entry.phase === "pulsing") return true;
    }
    return false;
  };

  const scheduleWakeTimer = (nowMs: number) => {
    cancelWakeTimer();
    if (disposed || paused || reducedMotionActive || isDocumentHidden()) return;
    if (entries.size === 0 || hasPulsingEntry()) return;

    let earliestDueMs = Infinity;
    for (const entry of entries.values()) {
      if (entry.phase === "waiting" && entry.nextDueMs < earliestDueMs) {
        earliestDueMs = entry.nextDueMs;
      }
    }
    if (!Number.isFinite(earliestDueMs)) return;

    const delayMs = Math.max(0, earliestDueMs - nowMs);
    wakeTimerId = setTimer(() => {
      wakeTimerId = null;
      if (disposed || paused || isDocumentHidden()) return;
      requestRender();
    }, delayMs);
  };

  const clear = () => {
    cancelWakeTimer();
    entries.clear();
    reducedMotionActive = false;
    ripple.clear();
  };

  const syncAreas = (
    areas: readonly EnemyNoiseSignal[],
    nowMs: number,
    syncOptions: NoiseWaveSyncOptions,
  ) => {
    if (disposed) return;

    const { isCombat, isNavigating, reducedMotion } = syncOptions;
    if (isCombat) {
      const hadEntries = entries.size > 0 || reducedMotionActive;
      clear();
      if (hadEntries) {
        requestRender();
      }
      return;
    }

    if (reducedMotion) {
      cancelWakeTimer();
      entries.clear();
      reducedMotionActive = true;
      ripple.clear();
      for (const area of areas) {
        ripple.ensureArea(`${area.x},${area.y}`, area);
      }
      if (areas.length > 0) {
        ripple.show({ radiusScale: 1, strength: 0.45 });
      }
      requestRender();
      return;
    }

    const wasReducedMotion = reducedMotionActive;
    reducedMotionActive = false;
    if (wasReducedMotion) {
      ripple.clear();
    }

    const nextAreaByKey = new Map<string, EnemyNoiseSignal>();
    for (const area of areas) {
      nextAreaByKey.set(`${area.x},${area.y}`, area);
    }

    let needsRender = wasReducedMotion;

    for (const [key, entry] of entries.entries()) {
      if (!nextAreaByKey.has(key)) {
        entry.retiring = true;
        if (entry.phase === "waiting") {
          entries.delete(key);
          ripple.removeArea(key);
        }
      }
    }

    let newIndex = 0;
    for (const [key, area] of nextAreaByKey.entries()) {
      const existing = entries.get(key);
      if (existing) {
        existing.retiring = false;
        continue;
      }
      ripple.ensureArea(key, area);
      const initialDelayMs = isNavigating
        ? newIndex * 90
        : newIndex === 0
          ? random() * 200
          : random() * 900;
      newIndex += 1;

      if (initialDelayMs === 0) {
        if (!isNavigating) {
          ripple.randomizeOffset(key, NOISE_IDLE_JITTER_PX);
        }
        entries.set(key, {
          phase: "pulsing",
          startTimeMs: nowMs,
          nextDueMs: nowMs,
          retiring: false,
        });
        ripple.updatePair(key, waveAt(0, 1));
        needsRender = true;
      } else {
        entries.set(key, {
          phase: "waiting",
          startTimeMs: nowMs,
          nextDueMs: nowMs + initialDelayMs,
          retiring: false,
        });
      }
    }

    if (needsRender) {
      cancelWakeTimer();
      requestRender();
    } else {
      scheduleWakeTimer(nowMs);
    }
  };

  const update = (nowMs: number, isNavigating: boolean): boolean => {
    if (disposed || reducedMotionActive || entries.size === 0) {
      return false;
    }

    let anyPulsing = false;

    for (const [key, entry] of entries.entries()) {
      if (entry.phase === "waiting") {
        if (nowMs >= entry.nextDueMs) {
          if (entry.retiring) {
            entries.delete(key);
            ripple.removeArea(key);
            continue;
          }
          if (!isNavigating) {
            ripple.randomizeOffset(key, NOISE_IDLE_JITTER_PX);
          }
          entry.phase = "pulsing";
          entry.startTimeMs = nowMs;
          ripple.updatePair(key, waveAt(0, 1));
          anyPulsing = true;
        }
        continue;
      }

      const elapsedMs = nowMs - entry.startTimeMs;
      if (elapsedMs >= NOISE_PULSE_DURATION_MS) {
        ripple.updatePair(key);
        if (entry.retiring) {
          entries.delete(key);
          ripple.removeArea(key);
          continue;
        }
        const delayMs = isNavigating
          ? 180 + random() * 240
          : NOISE_IDLE_MIN_DELAY_MS +
            random() * (NOISE_IDLE_MAX_DELAY_MS - NOISE_IDLE_MIN_DELAY_MS);
        entry.phase = "waiting";
        entry.nextDueMs = nowMs + delayMs;
        continue;
      }

      const elapsedSec = Math.max(0, elapsedMs / 1000);
      const echoElapsed = elapsedSec - NOISE_ECHO_DELAY_SECONDS;
      ripple.updatePair(
        key,
        waveAt(elapsedSec, 1),
        echoElapsed >= 0 ? waveAt(echoElapsed, NOISE_ECHO_STRENGTH) : undefined,
      );
      anyPulsing = true;
    }

    if (anyPulsing) {
      cancelWakeTimer();
    } else {
      scheduleWakeTimer(nowMs);
    }

    return anyPulsing;
  };

  const pause = () => {
    if (disposed) return;
    paused = true;
    cancelWakeTimer();
  };

  const resume = (nowMs: number) => {
    if (disposed) return;
    paused = false;
    if (reducedMotionActive || entries.size === 0) return;

    for (const entry of entries.values()) {
      if (entry.phase === "pulsing" || entry.nextDueMs <= nowMs) {
        cancelWakeTimer();
        requestRender();
        return;
      }
    }

    scheduleWakeTimer(nowMs);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clear();
  };

  return {
    syncAreas,
    update,
    pause,
    resume,
    clear,
    dispose,
    hasActivePulses: hasPulsingEntry,
    hasWakeTimer: () => wakeTimerId !== null,
    getEntryCount: () => entries.size,
  };
}
