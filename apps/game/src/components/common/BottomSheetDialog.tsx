import { type MouseEvent, type ReactNode, type RefObject, useId } from "react";
import { RiCloseLine } from "react-icons/ri";

import { useNativeDialogSheet } from "@/utils/hooks/useNativeDialogSheet";

import * as styles from "./BottomSheetDialog.css";

export interface BottomSheetDialogProps {
  open: boolean;
  onClose: () => void;
  /** 닫힌 상태에서 내부 마크업을 비워야 하는 시트에서 false를 넘긴다. */
  renderContent?: boolean;
  title?: ReactNode;
  titleRef?: RefObject<HTMLHeadingElement | null>;
  titleAddon?: ReactNode;
  headerMeta?: ReactNode;
  headerActions?: ReactNode;
  headerDivider?: boolean;
  showDragHandle?: boolean;
  showCloseButton?: boolean;
  closeLabel?: string;
  autoFocusClose?: boolean;
  topSlot?: ReactNode;
  actions?: ReactNode;
  actionsDirection?: "row" | "column";
  closeOnBackdrop?: boolean;
  preventClose?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
  maxHeight?: "full" | "tall" | "large" | "medium";
  backdrop?: "default" | "subtle";
  surface?: "panel" | "transparent";
  disableSelection?: boolean;
  children?: ReactNode;
}

export function BottomSheetDialog({
  open,
  onClose,
  renderContent = true,
  title,
  titleRef,
  titleAddon,
  headerMeta,
  headerActions,
  headerDivider = false,
  showDragHandle = false,
  showCloseButton = true,
  closeLabel = "닫기",
  autoFocusClose = false,
  topSlot,
  actions,
  actionsDirection = "row",
  closeOnBackdrop = true,
  preventClose = false,
  initialFocusRef,
  maxHeight = "full",
  backdrop = "default",
  surface = "panel",
  disableSelection = false,
  children,
}: BottomSheetDialogProps) {
  const titleId = useId();
  const { dialogRef, dialogProps, requestClose } = useNativeDialogSheet({
    open,
    onClose,
    closeOnBackdrop,
    preventClose,
    initialFocusRef,
  });

  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (surface !== "transparent" || !closeOnBackdrop || preventClose) {
      return;
    }
    // 투명 시트 상단 영역 주변의 빈 곳은 시트 바깥으로 본다.
    if (
      event.target instanceof Element &&
      !event.target.closest("button, [data-sheet-panel]")
    ) {
      requestClose();
    }
  };

  const hasHeader =
    title !== undefined ||
    titleAddon !== undefined ||
    headerMeta !== undefined ||
    headerActions !== undefined ||
    showCloseButton;

  const sheetBody = (
    <>
      {showDragHandle && (
        <div className={styles.dragHandleWrap} aria-hidden="true">
          <div className={styles.dragHandle} />
        </div>
      )}

      {hasHeader && (
        <header
          className={styles.header({
            hasDragHandle: showDragHandle,
            hasMeta: Boolean(headerMeta),
            divider: headerDivider,
          })}
        >
          <div className={styles.titleMeta}>
            <div className={styles.titleRow}>
              {title !== undefined && (
                <h2
                  ref={titleRef}
                  id={titleId}
                  className={styles.title}
                  tabIndex={titleRef ? -1 : undefined}
                >
                  {title}
                </h2>
              )}
              {titleAddon}
            </div>
            {headerMeta}
          </div>

          {(headerActions || showCloseButton) && (
            <div className={styles.headerActions}>
              {headerActions}
              {showCloseButton && (
                <button
                  type="button"
                  className={styles.closeButton}
                  aria-label={closeLabel}
                  autoFocus={autoFocusClose}
                  disabled={preventClose}
                  onClick={requestClose}
                >
                  <RiCloseLine aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </header>
      )}

      {children}

      {actions && (
        <div className={styles.actions({ direction: actionsDirection })}>
          {actions}
        </div>
      )}
    </>
  );

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={title !== undefined ? titleId : undefined}
      className={styles.dialog({
        maxHeight,
        backdrop,
        surface,
        disableSelection,
      })}
      onClick={surface === "transparent" ? handleDialogClick : undefined}
      {...dialogProps}
    >
      {renderContent &&
        (surface === "transparent" ? (
          <>
            {topSlot}
            <div className={styles.panel} data-sheet-panel="">
              {sheetBody}
            </div>
          </>
        ) : (
          sheetBody
        ))}
    </dialog>
  );
}
