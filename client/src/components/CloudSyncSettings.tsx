import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";
import { useCloudSync } from "../hooks/useCloudSync";
import { useConfirmModal } from "../hooks/useConfirmModal";
import { ConfirmModal } from "./ConfirmModal";
import type { TEntriesMap } from "../utils/types";
import { conflictMessage, conflictTitle, resolveEntryConflicts } from "../utils/conflictResolution";
import type { TSyncStatus } from "../lib/storage/types";
import { preloadGoogleScripts } from "../lib/storage/googleDrive";
import {
  describeRemoteDifferences,
  describeSkippedRows,
  mergeEntries,
  type TEntryConflict,
} from "../utils/appHelpers";

type TProps = {
  entries: TEntriesMap;
  setEntries: (entries: TEntriesMap) => void;
  onClose: () => void;
};

export function CloudSyncSettings({ entries, setEntries, onClose }: TProps) {
  const { provider, status, lastSyncTime, error, connect, disconnect, backup, restore, markSynced, isConnected } =
    useCloudSync();
  const { modal, showConfirm, showChoice, handleConfirm, handleCancel, handleDismiss } = useConfirmModal();

  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    preloadGoogleScripts();
  }, []);

  // Modal behaviour: focus moves in and returns to where it was, and the page
  // behind does not scroll.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  // Escape closes this dialog, unless a confirmation is open on top of it:
  // then Escape belongs to that one.
  const isConfirmOpen = modal.isOpen;
  useEffect(() => {
    if (isConfirmOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isConfirmOpen, onClose]);

  // Asks about each day that differs between the two sides. Every day needs
  // an explicit answer; closing the question returns null and the caller must
  // then change nothing.
  const resolveConflicts = (merged: TEntriesMap, conflicts: TEntryConflict[]): Promise<TEntriesMap | null> =>
    resolveEntryConflicts(merged, conflicts, async (question) => {
      const choice = await showChoice(conflictTitle(question), conflictMessage(question), "Use Incoming", "Keep Current");
      return choice === "confirm" ? "incoming" : choice === "cancel" ? "current" : "abort";
    });

  const handleRestore = async () => {
    const remote = await restore();
    if (!remote) return;
    const remoteEntries = remote.entries;

    const confirmRestore = await showConfirm(
      "Restore from Drive",
      `Merge ${Object.keys(remoteEntries).length} entries from Google Drive with your current data? Identical entries are left untouched.`,
      "Continue",
      "Cancel"
    );
    if (!confirmRestore) return;

    const { mergedEntries, conflicts, stats } = mergeEntries(entries, remoteEntries);
    const resolved = await resolveConflicts(mergedEntries, conflicts);
    if (!resolved) {
      await showConfirm("Restore cancelled", "Nothing was changed on this device.", "OK");
      return;
    }
    setEntries(resolved);
    markSynced();
    await showConfirm(
      "Restore Complete",
      [
        `${stats.added} new, ${stats.unchanged} unchanged, ${stats.conflicts} reviewed.`,
        remote.format === "json"
          ? "This came from the older JSON file in Drive. Your next backup writes the new CSV file; the JSON file is left untouched."
          : "",
        describeSkippedRows(remote.skipped),
      ]
        .filter(Boolean)
        .join("\n\n"),
      "OK"
    );
  };

  // A backup replaces the whole remote file. Uploading blindly would delete
  // every day that only exists in Drive (e.g. logged on another device), so
  // read the remote copy first and make the user choose when the two differ.
  const handleBackup = async () => {
    const remote = await restore();
    if (!remote) return; // Could not read Drive: do not overwrite what we could not inspect.
    const remoteEntries = remote.entries;

    const { mergedEntries, conflicts, stats } = mergeEntries(entries, remoteEntries);
    if (stats.added === 0 && conflicts.length === 0) {
      await backup(entries);
      return;
    }

    const diff = describeRemoteDifferences(stats.added, conflicts.length);

    const shouldMerge = await showConfirm(
      "Drive has other changes",
      `Google Drive has ${diff.found}. Merge them into this device before backing up?`,
      "Merge & back up",
      "Don't merge"
    );

    if (shouldMerge) {
      const resolved = await resolveConflicts(mergedEntries, conflicts);
      if (!resolved) {
        await showConfirm("Backup cancelled", "Nothing was changed on this device or in Google Drive.", "OK");
        return;
      }
      setEntries(resolved);
      await backup(resolved);
      return;
    }

    const shouldOverwrite = await showConfirm(
      "Overwrite Drive?",
      `This replaces the copy in Google Drive with this device's data. ${diff.lost}`,
      "Overwrite Drive",
      "Cancel"
    );
    if (shouldOverwrite) await backup(entries);
  };

  return createPortal(
    <div className="cloud-sync-backdrop" onClick={onClose}>
      <div
        className="cloud-sync"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cloud-sync-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="cloud-sync__header">
          <h2 id="cloud-sync-title" className="cloud-sync__title">
            Cloud Sync
          </h2>
          <button ref={closeButtonRef} type="button" className="cloud-sync__close" onClick={onClose}>
            <X weight="bold" aria-hidden="true" />
            <span className="sr-only">Close cloud sync</span>
          </button>
        </div>

        {!isConnected ? (
          <div className="cloud-sync__connect">
            <p className="cloud-sync__description">
              Sync your mood data across devices using your own cloud storage. Your data never
              touches our servers.
            </p>
            <div className="cloud-sync__providers">
              <button
                type="button"
                className="cloud-sync__provider-btn"
                onClick={() => connect("googleDrive")}
              >
                <GoogleDriveIcon />
                Connect Google Drive
              </button>
              {/* TODO: re-enable once Dropbox OAuth callback is implemented
              <button
                type="button"
                className="cloud-sync__provider-btn"
                onClick={() => connect("dropbox")}
              >
                <DropboxIcon />
                Connect Dropbox
              </button>
              */}
            </div>
            {error && <p className="cloud-sync__error">{error}</p>}
          </div>
        ) : (
          <div className="cloud-sync__connected">
            <div className="cloud-sync__status-row">
              <span className="cloud-sync__provider-name">{provider?.displayName}</span>
              <StatusBadge status={status} />
            </div>

            {lastSyncTime && (
              <p className="cloud-sync__last-sync">
                Last synced: {lastSyncTime.toLocaleString()}
              </p>
            )}

            {error && <p className="cloud-sync__error">{error}</p>}

            <div className="cloud-sync__actions">
              <button
                type="button"
                className="cloud-sync__backup-btn"
                onClick={handleBackup}
                disabled={status === "syncing"}
              >
                {status === "syncing" ? "Backing up…" : "Backup to Drive"}
              </button>
              <button
                type="button"
                className="cloud-sync__restore-btn"
                onClick={handleRestore}
                disabled={status === "syncing"}
              >
                {status === "syncing" ? "Restoring…" : "Restore from Drive"}
              </button>
            </div>
            <button type="button" className="cloud-sync__disconnect-btn" onClick={disconnect}>
              Disconnect
            </button>
          </div>
        )}

        <ConfirmModal
          isOpen={modal.isOpen}
          title={modal.title}
          message={modal.message}
          confirmLabel={modal.confirmLabel}
          cancelLabel={modal.cancelLabel}
          onConfirm={handleConfirm}
          onCancel={handleCancel}
          requireChoice={modal.requireChoice}
          onDismiss={handleDismiss}
        />
      </div>
    </div>,
    document.body
  );
}

function StatusBadge({ status }: { status: TSyncStatus }) {
  const labels: Record<TSyncStatus, string> = {
    idle: "Idle",
    syncing: "Syncing…",
    synced: "Synced",
    error: "Error",
  };
  return <span className={`cloud-sync__badge cloud-sync__badge--${status}`}>{labels[status]}</span>;
}

function GoogleDriveIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 87.3 78" aria-hidden="true">
      <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0a15.92 15.92 0 001.95 7.85z" fill="#0066da"/>
      <path d="M43.65 25L29.9 1.2a15.8 15.8 0 00-3.3 3.3L1.95 48.55A15.92 15.92 0 000 56.4h27.5z" fill="#00ac47"/>
      <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25A15.92 15.92 0 0087.3 50H59.8l5.85 11.25z" fill="#ea4335"/>
      <path d="M43.65 25L57.4 1.2C56.05.43 54.5 0 52.9 0H34.4c-1.6 0-3.15.43-4.5 1.2z" fill="#00832d"/>
      <path d="M59.8 50H87.3a15.92 15.92 0 00-1.95-7.85l-3.85-6.65L67.75 12.2a16.27 16.27 0 00-3.3-3.3L50.7 32.15z" fill="#2684fc"/>
      <path d="M27.45 50l-13.75 23.8c1.35.77 2.9 1.2 4.5 1.2h51c1.6 0 3.15-.43 4.5-1.2L59.8 50z" fill="#ffba00"/>
    </svg>
  );
}

function DropboxIcon() {
  return (
    <svg width="18" height="16" viewBox="0 0 43 40" aria-hidden="true">
      <path d="M12.5 0L0 8l12.5 8L25 8zm18 0L18 8l12.5 8L43 8zM0 24l12.5 8L25 24l-12.5-8zm43 0L30.5 16 18 24l12.5 8zM12.5 34L25 26l12.5 8L25 42z" fill="#0061FF"/>
    </svg>
  );
}
