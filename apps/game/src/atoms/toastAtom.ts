import { atom } from "jotai";

export type ToastTone = "positive" | "negative" | "neutral";

interface ToastBase {
  id: string;
  /** 같은 key가 지정된 토스트는 새로 쌓지 않고 내용을 갱신합니다. */
  key?: string;
  durationMs: number;
  createdAt: number;
  exiting?: boolean;
}

export interface StatusToast extends ToastBase {
  kind: "status";
  tone: ToastTone;
  message: string;
  action?: { label: string; onClick: () => void };
}

export interface MessageToast extends ToastBase {
  kind: "message";
  speakerName: string;
  portraitSrc?: string;
  preview?: string;
  onOpen: () => void;
}

export type ToastItem = StatusToast | MessageToast;

export const MAX_VISIBLE_TOASTS = 5;

export const toastsAtom = atom<ToastItem[]>([]);

/** 임무 통신 화면에서 열어 둘 임무. 연락 토스트를 누르면 해당 임무로 바꾼다. */
export const selectedQuestIdAtom = atom<string | null>(null);
