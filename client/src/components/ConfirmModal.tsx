import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";

type TConfirmModalProps = {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  // When set, the modal asks for an explicit choice: Escape and clicks on the
  // backdrop do nothing, and an X button closes it without choosing.
  requireChoice?: boolean;
  onDismiss?: () => void;
};

export const ConfirmModal = ({
  isOpen,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onCancel,
  requireChoice = false,
  onDismiss,
}: TConfirmModalProps) => {
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    if (requireChoice) {
      // No default answer: focus the dialog, not a button, so a stray Enter
      // or Space cannot pick an option.
      dialogRef.current?.focus();
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCancel();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    confirmButtonRef.current?.focus();

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onCancel, requireChoice]);

  if (!isOpen) return null;

  return createPortal(
    <div className="confirm-modal-backdrop" onClick={requireChoice ? undefined : onCancel}>
      <div
        ref={dialogRef}
        className="confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="confirm-modal__header">
          <h2 id="confirm-modal-title" className="confirm-modal__title">
            {title}
          </h2>
          {requireChoice && onDismiss && (
            <button type="button" className="confirm-modal__close" onClick={onDismiss}>
              <X weight="bold" aria-hidden="true" />
              <span className="sr-only">Close without choosing</span>
            </button>
          )}
        </div>
        <p className="confirm-modal__message">{message}</p>
        <div className="confirm-modal__actions">
          <button type="button" className="confirm-modal__button confirm-modal__button--cancel" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            ref={confirmButtonRef}
            type="button"
            className="confirm-modal__button confirm-modal__button--confirm"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
