import { useEffect, useRef } from "react";

import { useToast } from "./useToast";

/**
 * 서버 조회 실패 시 인라인 배너 대신 공용 오류 토스트 팝업을 표시합니다.
 */
export function useQueryErrorToast(
  error: unknown,
  options?: {
    key?: string;
    fallbackMessage?: string;
    onRetry?: () => void;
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
  const key = options?.key;

  useEffect(() => {
    if (!message) return;
    toast.negative(message, {
      key: key ?? `query-error:${message}`,
      action: hasRetry
        ? {
            label: "다시 불러오기",
            onClick: () => onRetryRef.current?.(),
          }
        : undefined,
    });
  }, [message, key, hasRetry, toast]);
}
