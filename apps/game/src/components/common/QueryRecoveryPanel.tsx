import * as styles from "./QueryRecoveryPanel.css";

export interface QueryRecoveryPanelProps {
  title: string;
  description?: string;
  onRetry: () => void;
  isRetrying?: boolean;
  retryLabel?: string;
  retryingLabel?: string;
  className?: string;
}

export function QueryRecoveryPanel({
  title,
  description,
  onRetry,
  isRetrying = false,
  retryLabel = "다시 불러오기",
  retryingLabel = "불러오는 중...",
  className,
}: QueryRecoveryPanelProps) {
  return (
    <div
      role="alert"
      className={className ? `${styles.panel} ${className}` : styles.panel}
    >
      <div className={styles.content}>
        <p className={styles.title}>{title}</p>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      <button
        type="button"
        className={styles.retryButton}
        disabled={isRetrying}
        onClick={onRetry}
      >
        {isRetrying ? retryingLabel : retryLabel}
      </button>
    </div>
  );
}
