import { useRef } from "react";

import { BottomSheetDialog } from "@/components/common/BottomSheetDialog";
import * as sheetStyles from "@/components/common/BottomSheetDialog.css";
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
  const titleRef = useRef<HTMLHeadingElement>(null);
  const isOpen = warnings !== null;

  const [firstWarning] = warnings ?? [];
  const title =
    warnings?.length === 1 && firstWarning
      ? SINGLE_WARNING_TITLES[firstWarning.code]
      : "준비가 덜 된 채로 배치할까요?";

  return (
    <BottomSheetDialog
      open={isOpen}
      renderContent={isOpen}
      onClose={onClose}
      preventClose={isPending}
      showDragHandle
      title={title}
      titleRef={titleRef}
      initialFocusRef={titleRef}
      actions={
        <>
          <button
            type="button"
            className={sheetStyles.actionButton({ tone: "primary" })}
            disabled={isPending}
            onClick={onDeploy}
          >
            그대로 배치
          </button>
          <button
            type="button"
            className={sheetStyles.actionButton({ tone: "secondary" })}
            disabled={isPending}
            onClick={onEditLoadout}
          >
            장비 고르기
          </button>
        </>
      }
    >
      {warnings && (
        <div className={sheetStyles.body}>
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
        </div>
      )}
    </BottomSheetDialog>
  );
}
