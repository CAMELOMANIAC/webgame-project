import { useEffect, useId, useRef } from "react";
import { RiCloseLine } from "react-icons/ri";

import * as sheetStyles from "@/components/common/QueryRecoverySheet.css";
import * as styles from "@/routes/base/staging.css";
import type {
  StagingReadinessWarning,
  StagingReadinessWarningCode,
} from "@/utils/stagingReadiness";

const SINGLE_WARNING_TITLES: Record<StagingReadinessWarningCode, string> = {
  UNARMED: "장비 없이 배치할까요?",
  INJURED: "다친 채로 배치할까요?",
  LOW_FATIGUE: "피로도가 낮은 채로 배치할까요?",
  NO_CONSUMABLES: "소모품 없이 배치할까요?",
};

interface StagingReadinessSheetProps {
  warnings: StagingReadinessWarning[] | null;
  isPending: boolean;
  onDeploy: () => void;
  onEditLoadout: () => void;
  onClose: () => void;
}

/** 배치하기 전에 준비가 부족한 점을 알리는 바텀시트. */
export function StagingReadinessSheet({
  warnings,
  isPending,
  onDeploy,
  onEditLoadout,
  onClose,
}: StagingReadinessSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const isOpen = warnings !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
      titleRef.current?.focus();
    }
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  const [firstWarning] = warnings ?? [];
  const title =
    warnings?.length === 1 && firstWarning
      ? SINGLE_WARNING_TITLES[firstWarning.code]
      : "준비가 덜 된 채로 배치할까요?";

  return (
    <dialog
      ref={dialogRef}
      className={sheetStyles.dialog}
      aria-labelledby={titleId}
      onClose={onClose}
    >
      {warnings && (
        <div className={sheetStyles.content}>
          <div className={sheetStyles.dragHandle} aria-hidden="true" />
          <div className={sheetStyles.header}>
            <h2
              ref={titleRef}
              id={titleId}
              className={sheetStyles.title}
              tabIndex={-1}
            >
              {title}
            </h2>
            <button
              type="button"
              className={sheetStyles.closeButton}
              aria-label="닫기"
              onClick={onClose}
            >
              <RiCloseLine aria-hidden="true" />
            </button>
          </div>
          <ul className={styles.readinessList}>
            {warnings.map((warning) => (
              <li key={warning.code} className={styles.readinessItem}>
                <span>{warning.detail}</span>
                <span className={styles.readinessTelemetry}>
                  {warning.telemetry}
                </span>
              </li>
            ))}
          </ul>
          <div className={sheetStyles.actions}>
            <button
              type="button"
              className={sheetStyles.retryButton}
              disabled={isPending}
              onClick={onDeploy}
            >
              그대로 배치
            </button>
            <button
              type="button"
              className={sheetStyles.secondaryButton}
              onClick={onEditLoadout}
            >
              장비 고르기
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
