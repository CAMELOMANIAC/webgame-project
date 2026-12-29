import { useEffect, useId, useRef } from "react";
import { RiCloseLine } from "react-icons/ri";

import * as styles from "./QueryRecoverySheet.css";

export interface QueryRecoverySheetProps {
  title: string;
  description?: string;
  onRetry: () => void;
  isRetrying?: boolean;
  retryLabel?: string;
  retryingLabel?: string;
  /** 시트 밖에 남는 버튼을 그 화면의 진행 버튼처럼 보여줄 때 쓴다. */
  trigger?: { label: string; className: string };
  /** 불러오지 않고도 계속할 수 있을 때 보여주는 두 번째 버튼. */
  secondaryAction?: { label: string; onClick: () => void };
}

/**
 * 화면에 꼭 필요한 조회가 실패했을 때 바텀시트로 알린다.
 * 시트를 닫아도 다시 불러올 수 있게, 놓인 자리에 버튼을 남긴다.
 */
export function QueryRecoverySheet({
  title,
  description,
  onRetry,
  isRetrying = false,
  retryLabel = "다시 불러오기",
  retryingLabel = "불러오는 중...",
  trigger,
  secondaryAction,
}: QueryRecoverySheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // 처음 실패했을 때와 직접 누른 재시도가 실패했을 때만 연다.
  // 자동 재조회가 실패할 때마다 닫은 시트가 다시 뜨지 않게 한다.
  const shouldOpenRef = useRef(true);
  const titleId = useId();

  useEffect(() => {
    if (isRetrying || !shouldOpenRef.current) return;
    shouldOpenRef.current = false;
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // 닫기 버튼에 초점 테두리가 생기지 않게 제목부터 읽게 한다.
    titleRef.current?.focus();
  }, [isRetrying]);

  const handleRetry = () => {
    shouldOpenRef.current = true;
    onRetry();
  };
  const buttonLabel = isRetrying ? retryingLabel : retryLabel;

  return (
    <>
      <button
        type="button"
        className={trigger?.className ?? styles.inlineRetryButton}
        disabled={isRetrying}
        onClick={handleRetry}
      >
        {isRetrying ? retryingLabel : (trigger?.label ?? retryLabel)}
      </button>
      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby={titleId}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className={styles.content}>
          <div className={styles.dragHandle} aria-hidden="true" />
          <div className={styles.header}>
            <h2
              ref={titleRef}
              id={titleId}
              className={styles.title}
              tabIndex={-1}
            >
              {title}
            </h2>
            <button
              type="button"
              className={styles.closeButton}
              aria-label="닫기"
              onClick={() => dialogRef.current?.close()}
            >
              <RiCloseLine aria-hidden="true" />
            </button>
          </div>
          {description && <p className={styles.description}>{description}</p>}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.retryButton}
              disabled={isRetrying}
              onClick={handleRetry}
            >
              {buttonLabel}
            </button>
            {secondaryAction && (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => {
                  dialogRef.current?.close();
                  secondaryAction.onClick();
                }}
              >
                {secondaryAction.label}
              </button>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
