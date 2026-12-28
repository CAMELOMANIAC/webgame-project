export interface HoverPoint {
  clientX: number;
  clientY: number;
}

export interface HoverRaycastSchedulerOptions {
  /**
   * 프레임당 최대 1회, 가장 최근 포인터 좌표로 호버 레이캐스팅을 수행한다.
   */
  onEvaluate: (clientX: number, clientY: number) => void;
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (handle: number) => void;
}

export interface HoverRaycastScheduler {
  schedule: (clientX: number, clientY: number) => void;
  cancel: () => void;
  isScheduled: () => boolean;
  getPendingPoint: () => HoverPoint | null;
  dispose: () => void;
}

/**
 * 고주사율 pointermove 이벤트를 requestAnimationFrame 단위로 병합해
 * 프레임당 최대 1회, 최신 포인터 좌표로만 호버 판정을 실행하는 스케줄러.
 */
export function createHoverRaycastScheduler(
  options: HoverRaycastSchedulerOptions,
): HoverRaycastScheduler {
  const {
    onEvaluate,
    requestFrame = (cb) => requestAnimationFrame(cb),
    cancelFrame = (id) => cancelAnimationFrame(id),
  } = options;

  let rafId: number | null = null;
  let pendingPoint: HoverPoint | null = null;
  let disposed = false;

  const flush: FrameRequestCallback = () => {
    rafId = null;
    if (disposed || !pendingPoint) return;

    const { clientX, clientY } = pendingPoint;
    pendingPoint = null;
    onEvaluate(clientX, clientY);
  };

  const schedule = (clientX: number, clientY: number) => {
    if (disposed) return;
    pendingPoint = { clientX, clientY };
    if (rafId === null) {
      rafId = requestFrame(flush);
    }
  };

  const cancel = () => {
    pendingPoint = null;
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancel();
  };

  return {
    schedule,
    cancel,
    isScheduled: () => rafId !== null,
    getPendingPoint: () => (pendingPoint ? { ...pendingPoint } : null),
    dispose,
  };
}
