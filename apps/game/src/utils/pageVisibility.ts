export type PageVisibilityListener = (hidden: boolean) => void;

export interface PageVisibilitySource {
  isHidden: () => boolean;
  subscribe: (listener: PageVisibilityListener) => () => void;
}

export interface VisibilityAwareTimerHandle {
  stop: () => void;
  isRunning: () => boolean;
}

type IntervalTimerId = ReturnType<typeof globalThis.setInterval>;
type TimeoutTimerId = ReturnType<typeof globalThis.setTimeout>;

export interface VisibilityAwareIntervalOptions {
  intervalMs: number;
  onTick: () => void;
  visibility?: PageVisibilitySource;
  setIntervalFn?: (callback: () => void, ms: number) => IntervalTimerId;
  clearIntervalFn?: (id: IntervalTimerId) => void;
}

export interface VisibilityAwareDeadlineContext {
  resumedFromHidden: boolean;
}

export interface VisibilityAwareDeadlineTimerOptions {
  getDelayMs: (context: VisibilityAwareDeadlineContext) => number | null;
  onExpire: () => void;
  visibility?: PageVisibilitySource;
  setTimeoutFn?: (callback: () => void, ms: number) => TimeoutTimerId;
  clearTimeoutFn?: (id: TimeoutTimerId) => void;
}

const defaultSetInterval = (
  callback: () => void,
  ms: number,
): IntervalTimerId => globalThis.setInterval(callback, ms);

const defaultClearInterval = (id: IntervalTimerId): void => {
  globalThis.clearInterval(id);
};

const defaultSetTimeout = (callback: () => void, ms: number): TimeoutTimerId =>
  globalThis.setTimeout(callback, ms);

const defaultClearTimeout = (id: TimeoutTimerId): void => {
  globalThis.clearTimeout(id);
};

const noopUnsubscribe = () => {};

function readBrowserPageHidden(): boolean {
  if (typeof document === "undefined") {
    return false;
  }
  if (typeof document.visibilityState === "string") {
    return document.visibilityState === "hidden";
  }
  return Boolean(document.hidden);
}

function subscribeBrowserPageVisibility(
  listener: PageVisibilityListener,
): () => void {
  if (typeof document === "undefined") {
    return noopUnsubscribe;
  }
  const handleVisibilityChange = () => {
    listener(readBrowserPageHidden());
  };
  document.addEventListener("visibilitychange", handleVisibilityChange);
  return () => {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };
}

export const browserPageVisibilitySource: PageVisibilitySource = {
  isHidden: readBrowserPageHidden,
  subscribe: subscribeBrowserPageVisibility,
};

export function isPageHidden(source?: PageVisibilitySource): boolean {
  return source ? source.isHidden() : readBrowserPageHidden();
}

export function subscribePageVisibility(
  listener: PageVisibilityListener,
  source?: PageVisibilitySource,
): () => void {
  return source
    ? source.subscribe(listener)
    : subscribeBrowserPageVisibility(listener);
}

export function createVisibilityAwareInterval({
  intervalMs,
  onTick,
  visibility = browserPageVisibilitySource,
  setIntervalFn = defaultSetInterval,
  clearIntervalFn = defaultClearInterval,
}: VisibilityAwareIntervalOptions): VisibilityAwareTimerHandle {
  let stopped = false;
  let intervalId: IntervalTimerId | null = null;
  let unsubscribeVisibility: (() => void) | null = null;

  const clearActiveInterval = () => {
    if (intervalId !== null) {
      clearIntervalFn(intervalId);
      intervalId = null;
    }
  };

  const handleIntervalTick = () => {
    if (stopped) {
      clearActiveInterval();
      return;
    }
    if (visibility.isHidden()) {
      clearActiveInterval();
      return;
    }
    onTick();
  };

  const startActiveInterval = () => {
    if (stopped || intervalId !== null || visibility.isHidden()) {
      return;
    }
    intervalId = setIntervalFn(handleIntervalTick, intervalMs);
  };

  unsubscribeVisibility = visibility.subscribe((hidden) => {
    if (stopped) {
      return;
    }
    if (hidden) {
      clearActiveInterval();
      return;
    }
    if (intervalId === null) {
      onTick();
      startActiveInterval();
    }
  });

  if (!visibility.isHidden()) {
    startActiveInterval();
  }

  return {
    stop: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      clearActiveInterval();
      unsubscribeVisibility?.();
      unsubscribeVisibility = null;
    },
    isRunning: () => intervalId !== null,
  };
}

export function createVisibilityAwareDeadlineTimer({
  getDelayMs,
  onExpire,
  visibility = browserPageVisibilitySource,
  setTimeoutFn = defaultSetTimeout,
  clearTimeoutFn = defaultClearTimeout,
}: VisibilityAwareDeadlineTimerOptions): VisibilityAwareTimerHandle {
  let stopped = false;
  let timeoutId: TimeoutTimerId | null = null;
  let unsubscribeVisibility: (() => void) | null = null;
  let wasHidden = visibility.isHidden();

  const clearPendingTimeout = () => {
    if (timeoutId !== null) {
      clearTimeoutFn(timeoutId);
      timeoutId = null;
    }
  };

  const stop = () => {
    if (stopped) {
      return;
    }
    stopped = true;
    clearPendingTimeout();
    unsubscribeVisibility?.();
    unsubscribeVisibility = null;
  };

  const fire = () => {
    if (stopped) {
      return;
    }
    timeoutId = null;
    if (visibility.isHidden()) {
      wasHidden = true;
      return;
    }
    stop();
    onExpire();
  };

  const schedule = (resumedFromHidden: boolean) => {
    if (stopped || visibility.isHidden()) {
      return;
    }
    clearPendingTimeout();
    const delayMs = getDelayMs({ resumedFromHidden });
    if (delayMs === null) {
      stop();
      return;
    }
    if (delayMs <= 0) {
      stop();
      onExpire();
      return;
    }
    timeoutId = setTimeoutFn(fire, delayMs);
  };

  unsubscribeVisibility = visibility.subscribe((hidden) => {
    if (stopped) {
      return;
    }
    if (hidden) {
      wasHidden = true;
      clearPendingTimeout();
      return;
    }
    if (!wasHidden && timeoutId !== null) {
      return;
    }
    const resumed = wasHidden;
    wasHidden = false;
    schedule(resumed);
  });

  if (!wasHidden) {
    schedule(false);
  }

  return {
    stop,
    isRunning: () => timeoutId !== null,
  };
}
