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
  dedupeKey?: string;
  persistent?: boolean;
  durationMs?: number;
  action?: StatusToast["action"];
  actionLabel?: string;
  onAction?: () => void;
}

interface MessageOptions {
  key: string;
  dedupeKey?: string;
  speakerName: string;
  portraitSrc?: string;
  preview?: string;
  onOpen: () => void;
  durationMs?: number;
}

let sequence = 0;
const nextId = () => `toast-${Date.now()}-${++sequence}`;

export function getToastDedupeKey(toast: Pick<ToastItem, "key" | "dedupeKey">) {
  return toast.dedupeKey ?? toast.key;
}

export function createStatusToast(
  tone: ToastTone,
  message: string,
  options?: StatusOptions,
): StatusToast {
  const dedupeKey = options?.dedupeKey ?? options?.key;
  const action =
    options?.action ??
    (options?.actionLabel && options?.onAction
      ? { label: options.actionLabel, onClick: options.onAction }
      : undefined);

  return {
    kind: "status",
    id: nextId(),
    key: dedupeKey,
    dedupeKey,
    persistent: options?.persistent ?? false,
    tone,
    message,
    action,
    durationMs: options?.durationMs ?? (tone === "negative" ? 5000 : 3500),
    createdAt: Date.now(),
  };
}

export function upsertToast(list: ToastItem[], toast: ToastItem): ToastItem[] {
  const targetKey = getToastDedupeKey(toast);
  if (targetKey) {
    const existing = list.findIndex(
      (item) => getToastDedupeKey(item) === targetKey,
    );
    if (existing >= 0) {
      const next = [...list];
      next[existing] = {
        ...toast,
        id: list[existing]!.id,
        key: targetKey,
        dedupeKey: targetKey,
        exiting: false,
      };
      return next;
    }
  }

  const next: ToastItem[] = [
    {
      ...toast,
      key: targetKey,
      dedupeKey: targetKey,
      exiting: false,
    },
    ...list,
  ];

  const activeIndices: number[] = [];
  for (let i = 0; i < next.length; i += 1) {
    if (!next[i]!.exiting) activeIndices.push(i);
  }
  if (activeIndices.length <= MAX_VISIBLE_TOASTS) {
    return next;
  }

  let excess = activeIndices.length - MAX_VISIBLE_TOASTS;
  const toEvict = new Set<number>();
  // 일반 토스트를 먼저 정리해 영구 복구 토스트가 밀려나지 않게 한다.
  for (let i = activeIndices.length - 1; i >= 0 && excess > 0; i -= 1) {
    const idx = activeIndices[i]!;
    if (!next[idx]!.persistent) {
      toEvict.add(idx);
      excess -= 1;
    }
  }
  for (let i = activeIndices.length - 1; i >= 0 && excess > 0; i -= 1) {
    const idx = activeIndices[i]!;
    if (!toEvict.has(idx)) {
      toEvict.add(idx);
      excess -= 1;
    }
  }

  return next.map((item, idx) =>
    toEvict.has(idx) ? { ...item, exiting: true } : item,
  );
}

export function dismissToastByKeyInList(
  list: ToastItem[],
  key: string,
): ToastItem[] {
  let changed = false;
  const next = list.map((item) => {
    if (getToastDedupeKey(item) === key && !item.exiting) {
      changed = true;
      return { ...item, exiting: true };
    }
    return item;
  });
  return changed ? next : list;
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

export function dismissToastByKey(key: string): void {
  getDefaultStore().set(toastsAtom, (list) =>
    dismissToastByKeyInList(list, key),
  );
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
        const dedupeKey = options.dedupeKey ?? options.key;
        const toast: MessageToast = {
          kind: "message",
          id,
          key: dedupeKey,
          dedupeKey,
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
      dismissByKey: (key: string) =>
        setToasts((list) => dismissToastByKeyInList(list, key)),
    };
  }, [setToasts]);
}
