import { formatRaidTime } from "@webgame/types";
import { useEffect, useId, useRef } from "react";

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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) dialog.showModal();
    if (!isOpen && dialog.open) dialog.close();
  }, [isOpen]);

  return (
    // 배경을 눌러도 닫히지 않게 둔다. 여는 버튼을 두 번 누르면 바로 닫히기 때문이다.
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        if (isPending) event.preventDefault();
      }}
      onClose={onClose}
    >
      <div className={styles.content}>
        <h2 id={titleId} className={styles.title}>
          탐사를 끝내고 탈출할까요?
        </h2>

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

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.confirmBtn}
            disabled={isPending}
            onClick={onConfirm}
          >
            {isPending ? "탈출 처리 중…" : "탈출 확정"}
          </button>
          <button
            type="button"
            className={styles.cancelBtn}
            disabled={isPending}
            onClick={() => dialogRef.current?.close()}
          >
            더 탐사하기
          </button>
        </div>
      </div>
    </dialog>
  );
}
