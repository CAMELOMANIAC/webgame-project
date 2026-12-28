import { useEffect, useRef } from "react";

import { useToast } from "./useToast";

/**
 * 서버 조회 실패 시 인라인 배너 대신 공용 오류 토스트 팝업을 표시합니다.
 */
export function useQueryErrorToast(
  error: unknown,
  options?: {
    key?: string;
    dedupeKey?: string;
    fallbackMessage?: string;
    onRetry?: () => void;
    actionLabel?: string;
    persistent?: boolean;
    enabled?: boolean;
  },
) {
  const toast = useToast();
  const onRetryRef = useRef(options?.onRetry);
  onRetryRef.current = options?.onRetry;

  const enabled = options?.enabled ?? true;
  const message =
    enabled && error
      ? error instanceof Error
        ? error.message
        : (options?.fallbackMessage ?? "요청을 처리하지 못했습니다.")
      : null;
  const hasRetry = Boolean(options?.onRetry);
  const effectiveKey = options?.dedupeKey ?? options?.key;
  const actionLabel = options?.actionLabel ?? "다시 시도";
  const persistent = options?.persistent ?? false;

  useEffect(() => {
    if (!message) {
      if (effectiveKey && persistent) {
        toast.dismissByKey(effectiveKey);
      }
      return;
    }
    const toastKey = effectiveKey ?? `query-error:${message}`;
    toast.negative(message, {
      dedupeKey: toastKey,
      persistent,
      actionLabel: hasRetry ? actionLabel : undefined,
      onAction: hasRetry ? () => onRetryRef.current?.() : undefined,
    });
  }, [message, effectiveKey, hasRetry, actionLabel, persistent, toast]);

  useEffect(() => {
    if (!effectiveKey || !persistent) return;
    return () => {
      toast.dismissByKey(effectiveKey);
    };
  }, [effectiveKey, persistent, toast]);
}
