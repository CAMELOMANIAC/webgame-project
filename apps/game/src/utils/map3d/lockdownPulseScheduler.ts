export const LOCKDOWN_PULSE_PERIOD_SEC = 2.2;
export const LOCKDOWN_PULSE_INTERVAL_MS = 600;
export const LOCKDOWN_PULSE_MIN_ALPHA = 0.15;
export const LOCKDOWN_PULSE_ALPHA_RANGE = 0.63;
export const LOCKDOWN_STATIC_ALPHA = 0.48;

export interface LockdownWarningPulseSyncOptions {
  active: boolean;
  isCombat: boolean;
  reducedMotion: boolean;
  nowMs: number;
}

export interface LockdownWarningPulseSchedulerOptions {
  requestRender: () => void;
  intervalMs?: number;
  isDocumentHidden?: () => boolean;
  setTimer?: (callback: () => void, delayMs: number) => number;
  clearTimer?: (handle: number) => void;
}

export interface LockdownWarningPulseScheduler {
  sync: (options: LockdownWarningPulseSyncOptions) => void;
  computeAlpha: (nowMs: number) => number;
  pause: () => void;
  resume: () => void;
  isActive: () => boolean;
  hasTimer: () => boolean;
  dispose: () => void;
}

/**
 * 봉쇄 임박 경고 펄스를 60fps 연속 rAF 루프 대신 저빈도 타이머(기본 600ms, <= 2Hz)와
 * prefers-reduced-motion 정적 강조 알파로 제어하는 스케줄러.
 */
export function createLockdownWarningPulseScheduler(
  options: LockdownWarningPulseSchedulerOptions,
): LockdownWarningPulseScheduler {
  const {
    requestRender,
    intervalMs = LOCKDOWN_PULSE_INTERVAL_MS,
    isDocumentHidden = () =>
      typeof document !== "undefined" && document.visibilityState === "hidden",
    setTimer = (cb, delayMs) => window.setTimeout(cb, delayMs),
    clearTimer = (id) => window.clearTimeout(id),
  } = options;

  let active = false;
  let isCombat = false;
  let reducedMotion = false;
  let startMs = 0;
  let paused = false;
  let disposed = false;
  let timerId: number | null = null;

  const cancelTimer = () => {
    if (timerId !== null) {
      clearTimer(timerId);
      timerId = null;
    }
  };

  const canSchedule = () =>
    !disposed &&
    !paused &&
    active &&
    !isCombat &&
    !reducedMotion &&
    !isDocumentHidden();

  const scheduleNext = () => {
    cancelTimer();
    if (!canSchedule()) return;
    timerId = setTimer(() => {
      timerId = null;
      if (!canSchedule()) return;
      requestRender();
      scheduleNext();
    }, intervalMs);
  };

  const sync = (next: LockdownWarningPulseSyncOptions) => {
    if (disposed) return;
    const wasActive = active && !isCombat;
    active = next.active;
    isCombat = next.isCombat;
    reducedMotion = next.reducedMotion;
    if (active && !isCombat && !wasActive) {
      startMs = next.nowMs;
    }
    if (canSchedule()) {
      if (timerId === null) {
        scheduleNext();
      }
    } else {
      cancelTimer();
    }
  };

  const computeAlpha = (nowMs: number): number => {
    if (!active || isCombat) return 0;
    if (reducedMotion) return LOCKDOWN_STATIC_ALPHA;
    const elapsedSec = Math.max(0, (nowMs - startMs) / 1000);
    const pulse =
      0.5 *
      (1 - Math.cos((elapsedSec * Math.PI * 2) / LOCKDOWN_PULSE_PERIOD_SEC));
    return LOCKDOWN_PULSE_MIN_ALPHA + LOCKDOWN_PULSE_ALPHA_RANGE * pulse;
  };

  const pause = () => {
    if (disposed) return;
    paused = true;
    cancelTimer();
  };

  const resume = () => {
    if (disposed) return;
    paused = false;
    if (canSchedule()) {
      scheduleNext();
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    active = false;
    cancelTimer();
  };

  return {
    sync,
    computeAlpha,
    pause,
    resume,
    isActive: () => active && !isCombat,
    hasTimer: () => timerId !== null,
    dispose,
  };
}
