import { formatRaidTime } from "@webgame/types";

import { BottomSheetDialog } from "@/components/common/BottomSheetDialog";
import * as sheetStyles from "@/components/common/BottomSheetDialog.css";
import { formatExtractionLootLossWarning } from "@/utils/fieldConfirmations";
import { formatWeight } from "@/utils/pendingLoot";
import { STAT_LABELS } from "@/utils/uiCopy";

import * as styles from "./ExtractionConfirmSheet.css";

interface ExtractionConfirmSheetProps {
  isOpen: boolean;
  isPending: boolean;
  elapsedTime: number;
  weight: number;
  maxWeight: number;
  pendingLootCount: number;
  onConfirm: () => void;
  onClose: () => void;
}

export default function ExtractionConfirmSheet({
  isOpen,
  isPending,
  elapsedTime,
  weight,
  maxWeight,
  pendingLootCount,
  onConfirm,
  onClose,
}: ExtractionConfirmSheetProps) {
  return (
    // 배경을 눌러도 닫히지 않게 둔다. 여는 버튼을 두 번 누르면 바로 닫히기 때문이다.
    <BottomSheetDialog
      open={isOpen}
      onClose={onClose}
      closeOnBackdrop={false}
      preventClose={isPending}
      disableSelection
      showCloseButton={false}
      maxHeight="full"
      title="탐사를 끝내고 탈출할까요?"
      actionsDirection="column"
      actions={
        <>
          <button
            type="button"
            className={sheetStyles.actionButton({ tone: "primary" })}
            disabled={isPending}
            onClick={onConfirm}
          >
            {isPending ? "탈출 처리 중…" : "탈출 확정"}
          </button>
          <button
            type="button"
            className={sheetStyles.actionButton({ tone: "secondary" })}
            disabled={isPending}
            onClick={onClose}
          >
            더 탐사하기
          </button>
        </>
      }
    >
      <div className={styles.content}>
        <dl className={styles.summary}>
          <div className={styles.summaryCell}>
            <dt className={styles.summaryLabel}>경과 시간</dt>
            <dd className={styles.summaryValue}>
              {formatRaidTime(elapsedTime)}
            </dd>
          </div>
          <div className={styles.summaryCell}>
            <dt className={styles.summaryLabel}>{STAT_LABELS.weight}</dt>
            <dd className={styles.summaryValue}>
              {formatWeight(weight)} / {formatWeight(maxWeight)} kg
            </dd>
          </div>
        </dl>

        <p className={styles.description}>
          가방 물품을 창고로 옮기고 탐사를 끝냅니다.
        </p>
        {pendingLootCount > 0 && (
          <p role="alert" className={styles.warning}>
            {formatExtractionLootLossWarning(pendingLootCount)}
          </p>
        )}
      </div>
    </BottomSheetDialog>
  );
}
