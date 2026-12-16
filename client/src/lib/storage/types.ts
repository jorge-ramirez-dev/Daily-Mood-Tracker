import type { TEntriesMap } from "../../utils/types";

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
  load(): Promise<TEntriesMap>;
  save(entries: TEntriesMap): Promise<void>;
  getLastSyncTime(): Date | null;
};

export type TCloudSyncState = {
  provider: TStorageProvider | null;
  status: TSyncStatus;
  lastSyncTime: Date | null;
  error: string | null;
};
