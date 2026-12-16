import { useCallback, useRef, useState } from "react";

export type TConfirmModalState = {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  // True for a question with no safe default: only the two buttons answer it,
  // and the X closes it without answering.
  requireChoice?: boolean;
};

export type TModalChoice = "confirm" | "cancel" | "dismiss";

const INITIAL_STATE: TConfirmModalState = { isOpen: false, title: "", message: "" };

export const useConfirmModal = () => {
  const [modal, setModal] = useState<TConfirmModalState>(INITIAL_STATE);
  const resolverRef = useRef<((value: TModalChoice) => void) | null>(null);

  const open = useCallback(
    (state: Omit<TConfirmModalState, "isOpen">): Promise<TModalChoice> =>
      new Promise((resolve) => {
        resolverRef.current = resolve;
        setModal({ ...state, isOpen: true });
      }),
    []
  );

  const settle = useCallback((choice: TModalChoice) => {
    resolverRef.current?.(choice);
    resolverRef.current = null;
    setModal((prev) => ({ ...prev, isOpen: false }));
  }, []);

  /** Yes/no question. Escape or a click outside counts as the cancel answer. */
  const showConfirm = useCallback(
    async (title: string, message: string, confirmLabel?: string, cancelLabel?: string): Promise<boolean> =>
      (await open({ title, message, confirmLabel, cancelLabel })) === "confirm",
    [open]
  );

  /**
   * A choice between two real options, neither of which is a safe default.
   * Escape and clicks outside do nothing; "dismiss" means the X was used and
   * no option was picked.
   */
  const showChoice = useCallback(
    (title: string, message: string, confirmLabel: string, cancelLabel: string): Promise<TModalChoice> =>
      open({ title, message, confirmLabel, cancelLabel, requireChoice: true }),
    [open]
  );

  const handleConfirm = useCallback(() => settle("confirm"), [settle]);
  const handleCancel = useCallback(() => settle("cancel"), [settle]);
  const handleDismiss = useCallback(() => settle("dismiss"), [settle]);

  return { modal, showConfirm, showChoice, handleConfirm, handleCancel, handleDismiss };
};
