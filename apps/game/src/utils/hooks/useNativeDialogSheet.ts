import {
  type DialogHTMLAttributes,
  type ReactEventHandler,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
} from "react";

export type DialogClosedBy = "any" | "closerequest" | "none";

export interface UseNativeDialogSheetOptions {
  open: boolean;
  onClose: () => void;
  closeOnBackdrop?: boolean;
  preventClose?: boolean;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

export interface NativeDialogLike {
  open: boolean;
  returnValue: string;
  showModal: () => void;
  close: () => void;
  getBoundingClientRect: () => Pick<
    DOMRect,
    "left" | "right" | "top" | "bottom"
  >;
  addEventListener: (
    type: "pointerdown" | "pointerup",
    listener: (event: PointerEvent) => void,
  ) => void;
  removeEventListener: (
    type: "pointerdown" | "pointerup",
    listener: (event: PointerEvent) => void,
  ) => void;
}

export function resolveDialogClosedBy(options: {
  closeOnBackdrop: boolean;
  preventClose: boolean;
}): DialogClosedBy {
  if (options.preventClose) return "none";
  return options.closeOnBackdrop ? "any" : "closerequest";
}

export function isPointerOutsideRect(
  point: Pick<PointerEvent, "clientX" | "clientY">,
  rect: Pick<DOMRect, "left" | "right" | "top" | "bottom">,
): boolean {
  return (
    point.clientX < rect.left ||
    point.clientX > rect.right ||
    point.clientY < rect.top ||
    point.clientY > rect.bottom
  );
}

export function syncDialogOpenState(
  dialog: Pick<NativeDialogLike, "open" | "showModal" | "close"> | null,
  open: boolean,
  initialFocusEl?: { focus: () => void } | null,
): void {
  if (!dialog) return;
  if (open) {
    if (!dialog.open) {
      dialog.showModal();
      initialFocusEl?.focus();
    }
    return;
  }
  if (dialog.open) {
    dialog.close();
  }
}

export function attachBackdropPointerFallback(
  dialog: Pick<
    NativeDialogLike,
    | "close"
    | "getBoundingClientRect"
    | "addEventListener"
    | "removeEventListener"
  >,
  options: {
    getCloseOnBackdrop: () => boolean;
    getPreventClose: () => boolean;
    supportsClosedBy?: boolean;
  },
): () => void {
  const supportsClosedBy =
    options.supportsClosedBy ??
    (typeof HTMLDialogElement !== "undefined" &&
      "closedBy" in HTMLDialogElement.prototype);
  if (supportsClosedBy) {
    return () => {};
  }

  let pressedOutside = false;

  const handlePointerDown = (event: PointerEvent) => {
    if (!options.getCloseOnBackdrop() || options.getPreventClose()) {
      pressedOutside = false;
      return;
    }
    pressedOutside = isPointerOutsideRect(
      event,
      dialog.getBoundingClientRect(),
    );
  };

  const handlePointerUp = (event: PointerEvent) => {
    if (
      options.getCloseOnBackdrop() &&
      !options.getPreventClose() &&
      pressedOutside &&
      isPointerOutsideRect(event, dialog.getBoundingClientRect())
    ) {
      dialog.close();
    }
    pressedOutside = false;
  };

  dialog.addEventListener("pointerdown", handlePointerDown);
  dialog.addEventListener("pointerup", handlePointerUp);
  return () => {
    dialog.removeEventListener("pointerdown", handlePointerDown);
    dialog.removeEventListener("pointerup", handlePointerUp);
  };
}

export function createDialogCloseHandlers(options: {
  getDialog: () => Pick<
    NativeDialogLike,
    "open" | "returnValue" | "showModal"
  > | null;
  getOpen: () => boolean;
  getPreventClose: () => boolean;
  onClose: () => void;
}) {
  const handleCancel = (event: { preventDefault: () => void }) => {
    if (options.getPreventClose()) {
      event.preventDefault();
    }
  };

  const handleClose = () => {
    const dialog = options.getDialog();
    if (dialog) {
      dialog.returnValue = "";
    }
    if (options.getPreventClose()) {
      if (options.getOpen() && dialog && !dialog.open) {
        dialog.showModal();
      }
      return;
    }
    options.onClose();
  };

  return { handleCancel, handleClose };
}

export function useNativeDialogSheet({
  open,
  onClose,
  closeOnBackdrop = true,
  preventClose = false,
  initialFocusRef,
}: UseNativeDialogSheetOptions) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const closeOnBackdropRef = useRef(closeOnBackdrop);
  closeOnBackdropRef.current = closeOnBackdrop;
  const preventCloseRef = useRef(preventClose);
  preventCloseRef.current = preventClose;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const initialFocusRefRef = useRef(initialFocusRef);
  initialFocusRefRef.current = initialFocusRef;

  useEffect(() => {
    syncDialogOpenState(
      dialogRef.current,
      open,
      initialFocusRefRef.current?.current,
    );
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    return attachBackdropPointerFallback(dialog, {
      getCloseOnBackdrop: () => closeOnBackdropRef.current,
      getPreventClose: () => preventCloseRef.current,
    });
  }, []);

  const requestClose = useCallback(() => {
    if (preventCloseRef.current) return;
    dialogRef.current?.close();
  }, []);

  const { handleCancel, handleClose } = createDialogCloseHandlers({
    getDialog: () => dialogRef.current,
    getOpen: () => openRef.current,
    getPreventClose: () => preventCloseRef.current,
    onClose: () => onCloseRef.current(),
  });

  const closedByAttrs = {
    closedby: resolveDialogClosedBy({ closeOnBackdrop, preventClose }),
  } as DialogHTMLAttributes<HTMLDialogElement>;

  const dialogProps: DialogHTMLAttributes<HTMLDialogElement> = {
    onCancel: handleCancel as ReactEventHandler<HTMLDialogElement>,
    onClose: handleClose as ReactEventHandler<HTMLDialogElement>,
    ...closedByAttrs,
  };

  return {
    dialogRef,
    dialogProps,
    requestClose,
  };
}
