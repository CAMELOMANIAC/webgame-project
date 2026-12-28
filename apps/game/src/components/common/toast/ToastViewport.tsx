import { useAtomValue, useSetAtom } from "jotai";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { type ToastItem, toastsAtom } from "@/atoms/toastAtom";

import { formatMessageToastTitle } from "./formatMessageToastTitle";
import * as styles from "./ToastViewport.css";

const EXIT_FALLBACK_MS = 220;

export function ToastViewport() {
  const toasts = useAtomValue(toastsAtom);
  const itemRefs = useRef(new Map<string, HTMLDivElement>());
  const prevTopsRef = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const nextTops = new Map<string, number>();

    for (const toast of toasts) {
      const el = itemRefs.current.get(toast.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      nextTops.set(toast.id, rect.top);

      if (reducedMotion) continue;
      const prevTop = prevTopsRef.current.get(toast.id);
      if (prevTop === undefined) continue;
      const deltaY = prevTop - rect.top;
      if (Math.abs(deltaY) < 0.5) continue;

      el.style.transition = "none";
      el.style.transform = `translateY(${deltaY}px)`;
      el.getBoundingClientRect();
      el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "";
    }

    prevTopsRef.current = nextTops;
  }, [toasts]);

  return (
    <section className={styles.viewport} aria-label="알림">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          ref={(el) => {
            if (el) itemRefs.current.set(toast.id, el);
            else itemRefs.current.delete(toast.id);
          }}
        >
          <ToastCard toast={toast} />
        </div>
      ))}
    </section>
  );
}

function ToastCard({ toast }: { toast: ToastItem }) {
  const setToasts = useSetAtom(toastsAtom);
  const [paused, setPaused] = useState(false);

  const startExitRef = useRef(() =>
    setToasts((list) =>
      list.map((item) =>
        item.id === toast.id ? { ...item, exiting: true } : item,
      ),
    ),
  );
  const removeRef = useRef(() =>
    setToasts((list) => list.filter((item) => item.id !== toast.id)),
  );

  useEffect(() => {
    if (toast.persistent || paused || toast.exiting) return;
    const timer = window.setTimeout(
      () => startExitRef.current(),
      toast.durationMs,
    );
    return () => window.clearTimeout(timer);
  }, [paused, toast.durationMs, toast.exiting, toast.persistent]);

  useEffect(() => {
    if (!toast.exiting) return;
    const timer = window.setTimeout(
      () => removeRef.current(),
      EXIT_FALLBACK_MS,
    );
    return () => window.clearTimeout(timer);
  }, [toast.exiting]);

  const cardClass = styles.card({
    state: toast.exiting ? "exiting" : "entering",
  });

  const pauseHandlers = {
    onMouseEnter: () => setPaused(true),
    onMouseLeave: () => setPaused(false),
    onFocus: () => setPaused(true),
    onBlur: () => setPaused(false),
    onAnimationEnd: () => {
      if (toast.exiting) removeRef.current();
    },
  };

  if (toast.kind === "message") {
    return (
      <div
        className={cardClass}
        role="status"
        aria-live="polite"
        aria-atomic="true"
        {...pauseHandlers}
      >
        <button
          type="button"
          className={styles.messageButton}
          onClick={() => {
            startExitRef.current();
            toast.onOpen();
          }}
        >
          {toast.portraitSrc ? (
            <img
              src={toast.portraitSrc}
              alt=""
              className={styles.messagePortrait}
            />
          ) : (
            <div className={styles.messagePortraitFallback} aria-hidden="true">
              COM
            </div>
          )}
          <span className={styles.speaker}>
            {formatMessageToastTitle(toast.speakerName)}
          </span>
        </button>
        <CloseButton onClick={() => startExitRef.current()} />
      </div>
    );
  }

  const isAssertiveAlert =
    toast.tone === "negative" && Boolean(toast.persistent);
  const hasAction = Boolean(toast.action);

  return (
    <div
      className={cardClass}
      role={isAssertiveAlert ? "alert" : "status"}
      aria-live={isAssertiveAlert ? "assertive" : "polite"}
      aria-atomic="true"
      {...pauseHandlers}
    >
      <span className={styles.dot({ tone: toast.tone })} aria-hidden />
      <p
        className={styles.message({
          tone: toast.tone,
          singleLine: hasAction,
        })}
      >
        {toast.message}
      </p>
      {toast.action && (
        <button
          type="button"
          className={styles.actionButton}
          onClick={() => {
            if (!toast.persistent) {
              startExitRef.current();
            }
            toast.action?.onClick();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <CloseButton onClick={() => startExitRef.current()} />
    </div>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className={styles.closeButton}
      aria-label="알림 닫기"
      onClick={onClick}
    >
      ×
    </button>
  );
}
