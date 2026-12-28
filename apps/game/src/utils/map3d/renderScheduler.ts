export interface OnDemandRenderSchedulerOptions {
  /**
   * 프레임 1회를 렌더링하고, 연속 애니메이션이 남아 있으면 true를 반환한다.
   */
  onRender: (nowMs: number) => boolean;
  /**
   * 현재 문서가 숨겨진 상태(`document.visibilityState === "hidden"`)인지 반환한다.
   */
  isDocumentHidden?: () => boolean;
  requestFrame?: (callback: FrameRequestCallback) => number;
  cancelFrame?: (handle: number) => void;
}

export interface OnDemandRenderScheduler {
  requestRender: () => void;
  handleVisibilityChange: (hidden?: boolean) => void;
  isScheduled: () => boolean;
  isDirty: () => boolean;
  dispose: () => void;
}

/**
 * 씬이 dirty로 표시되거나 활성 애니메이션이 유지되는 동안에만
 * 단일 requestAnimationFrame 프레임을 예약하는 온디맨드 렌더 스케줄러.
 */
export function createOnDemandRenderScheduler(
  options: OnDemandRenderSchedulerOptions,
): OnDemandRenderScheduler {
  const {
    onRender,
    isDocumentHidden = () =>
      typeof document !== "undefined" && document.visibilityState === "hidden",
    requestFrame = (cb) => requestAnimationFrame(cb),
    cancelFrame = (id) => cancelAnimationFrame(id),
  } = options;

  let rafId: number | null = null;
  let dirty = false;
  let disposed = false;

  const scheduleNext = () => {
    if (disposed || rafId !== null || isDocumentHidden()) return;
    rafId = requestFrame(tick);
  };

  const tick: FrameRequestCallback = (nowMs) => {
    rafId = null;
    if (disposed || isDocumentHidden()) return;

    dirty = false;
    const keepRunning = onRender(nowMs);

    if (!disposed && !isDocumentHidden() && (keepRunning || dirty)) {
      scheduleNext();
    }
  };

  const requestRender = () => {
    if (disposed) return;
    dirty = true;
    scheduleNext();
  };

  const handleVisibilityChange = (hiddenOverride?: boolean) => {
    if (disposed) return;
    const hidden = hiddenOverride ?? isDocumentHidden();
    if (hidden) {
      if (rafId !== null) {
        cancelFrame(rafId);
        rafId = null;
      }
      return;
    }
    // 탭 복귀 시 유휴/활성 여부와 무관하게 씬을 깔끔하게 1회 갱신하고 활성 애니메이션을 재개한다.
    dirty = true;
    scheduleNext();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    dirty = false;
    if (rafId !== null) {
      cancelFrame(rafId);
      rafId = null;
    }
  };

  return {
    requestRender,
    handleVisibilityChange,
    isScheduled: () => rafId !== null,
    isDirty: () => dirty,
    dispose,
  };
}
