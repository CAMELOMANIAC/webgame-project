import { getDefaultStore, useSetAtom } from "jotai";
import { useMemo } from "react";

import {
  MAX_VISIBLE_TOASTS,
  type MessageToast,
  type StatusToast,
  type ToastItem,
  toastsAtom,
  type ToastTone,
} from "@/atoms/toastAtom";

export interface StatusOptions {
  key?: string;
  durationMs?: number;
  action?: StatusToast["action"];
}

interface MessageOptions {
  key: string;
  speakerName: string;
  portraitSrc?: string;
  preview?: string;
  onOpen: () => void;
  durationMs?: number;
}

let sequence = 0;
const nextId = () => `toast-${Date.now()}-${++sequence}`;

export function createStatusToast(
  tone: ToastTone,
  message: string,
  options?: StatusOptions,
): StatusToast {
  return {
    kind: "status",
    id: nextId(),
    key: options?.key,
    tone,
    message,
    action: options?.action,
    durationMs: options?.durationMs ?? (tone === "negative" ? 5000 : 3500),
    createdAt: Date.now(),
  };
}

export function upsertToast(list: ToastItem[], toast: ToastItem): ToastItem[] {
  if (toast.key) {
    const existing = list.findIndex((item) => item.key === toast.key);
    if (existing >= 0) {
      const next = [...list];
      next[existing] = { ...toast, exiting: false };
      return next;
    }
  }
  const next: ToastItem[] = [{ ...toast, exiting: false }, ...list];
  let activeCount = 0;
  return next.map((item) => {
    if (item.exiting) return item;
    activeCount += 1;
    return activeCount > MAX_VISIBLE_TOASTS ? { ...item, exiting: true } : item;
  });
}

export function pushStatusToast(
  tone: ToastTone,
  message: string,
  options?: StatusOptions,
): string {
  const toast = createStatusToast(tone, message, options);
  getDefaultStore().set(toastsAtom, (list) => upsertToast(list, toast));
  return toast.id;
}

export function useToast() {
  const setToasts = useSetAtom(toastsAtom);
  return useMemo(() => {
    const status = (
      tone: ToastTone,
      message: string,
      options?: StatusOptions,
    ) => {
      const toast = createStatusToast(tone, message, options);
      setToasts((list) => upsertToast(list, toast));
      return toast.id;
    };
    return {
      positive: (message: string, options?: StatusOptions) =>
        status("positive", message, options),
      negative: (message: string, options?: StatusOptions) =>
        status("negative", message, options),
      neutral: (message: string, options?: StatusOptions) =>
        status("neutral", message, options),
      message: (options: MessageOptions) => {
        const id = nextId();
        const toast: MessageToast = {
          kind: "message",
          id,
          key: options.key,
          speakerName: options.speakerName,
          portraitSrc: options.portraitSrc,
          preview: options.preview,
          onOpen: options.onOpen,
          durationMs: options.durationMs ?? 6000,
          createdAt: Date.now(),
        };
        setToasts((list) => upsertToast(list, toast));
        return id;
      },
      dismiss: (id: string) =>
        setToasts((list) =>
          list.map((item) =>
            item.id === id ? { ...item, exiting: true } : item,
          ),
        ),
    };
  }, [setToasts]);
}
