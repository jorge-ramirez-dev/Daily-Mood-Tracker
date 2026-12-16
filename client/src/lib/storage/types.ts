import type { TEntriesMap } from "../../utils/types";
import type { TDecodedEntries } from "../../utils/entriesCodec";

// Cloud file names. New backups are written as CSV. The JSON file written by
// older versions is still read when no CSV file exists yet, and is never
// modified or deleted.
export const CLOUD_CSV_FILE_NAME = "mood-tracker-data.csv";
export const CLOUD_LEGACY_JSON_FILE_NAME = "mood-tracker-data.json";

// Thrown when the provider's access token has expired or been rejected, so the
// UI can drop back to the "Connect" state instead of failing every action.
export class SyncSessionExpiredError extends Error {
  constructor(providerName: string) {
    super(`Your ${providerName} session expired. Connect again to keep syncing.`);
    this.name = "SyncSessionExpiredError";
  }
}

export type TSyncStatus = "idle" | "syncing" | "synced" | "error";

export type TStorageProvider = {
  readonly name: "localStorage" | "googleDrive" | "dropbox";
  readonly displayName: string;

  isConnected(): boolean;
  connect(): Promise<void>;
  disconnect(): void;
  // Reads the CSV file, or the legacy JSON file when there is no CSV yet.
  // `format` says which one was found. No file at all = empty CSV result.
  load(): Promise<TDecodedEntries>;
  // Always writes the CSV file.
  save(entries: TEntriesMap): Promise<void>;
  getLastSyncTime(): Date | null;
};

export type TCloudSyncState = {
  provider: TStorageProvider | null;
  status: TSyncStatus;
  lastSyncTime: Date | null;
  error: string | null;
};
