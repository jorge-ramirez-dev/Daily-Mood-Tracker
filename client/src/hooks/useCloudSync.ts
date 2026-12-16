import { useState, useCallback, useEffect } from "react";
import type { TStorageProvider, TCloudSyncState } from "../lib/storage/types";
import type { TEntriesMap } from "../utils/types";
import type { TDecodedEntries } from "../utils/entriesCodec";
import { createGoogleDriveProvider } from "../lib/storage/googleDrive";
import { createDropboxProvider } from "../lib/storage/dropbox";

const PROVIDER_KEY = "mood-tracker.sync.provider";

export function useCloudSync() {
  const [state, setState] = useState<TCloudSyncState>({
    provider: null,
    status: "idle",
    lastSyncTime: null,
    error: null,
  });

  useEffect(() => {
    const saved = localStorage.getItem(PROVIDER_KEY);
    if (saved === "googleDrive") {
      const provider = createGoogleDriveProvider();
      if (provider.isConnected()) setState((prev) => ({ ...prev, provider }));
    } else if (saved === "dropbox") {
      const provider = createDropboxProvider();
      if (provider.isConnected()) setState((prev) => ({ ...prev, provider }));
    }
  }, []);

  const connect = useCallback(async (providerType: "googleDrive" | "dropbox") => {
    const provider: TStorageProvider =
      providerType === "googleDrive" ? createGoogleDriveProvider() : createDropboxProvider();

    setState((prev) => ({ ...prev, status: "syncing", error: null }));
    try {
      // Persist the choice before connect(): providers authenticate via a
      // full-page redirect, so code after the await never runs. The restore
      // effect above re-adopts the provider once the redirect lands back.
      localStorage.setItem(PROVIDER_KEY, providerType);
      await provider.connect();
      setState((prev) => ({ ...prev, provider, status: "synced" }));
    } catch (error) {
      setState((prev) => ({
        ...prev,
        status: "error",
        error: error instanceof Error ? error.message : "Connection failed",
      }));
    }
  }, []);

  const disconnect = useCallback(() => {
    state.provider?.disconnect();
    localStorage.removeItem(PROVIDER_KEY);
    setState({ provider: null, status: "idle", lastSyncTime: null, error: null });
  }, [state.provider]);

  // If the provider dropped its session mid-action (expired or revoked token),
  // fall back to the disconnected state so the user is offered "Connect" again
  // rather than a connected-looking panel whose every action fails.
  const failWith = useCallback(
    (error: unknown, fallback: string) => {
      const message = error instanceof Error ? error.message : fallback;
      const sessionLost = state.provider !== null && !state.provider.isConnected();
      setState((prev) => ({
        ...prev,
        provider: sessionLost ? null : prev.provider,
        status: "error",
        error: message,
      }));
    },
    [state.provider]
  );

  // Uploads exactly the entries it is given. Callers decide what to upload
  // (see CloudSyncSettings: it checks the remote copy first so a backup never
  // silently discards days that only exist in the cloud).
  const backup = useCallback(
    async (entriesToUpload: TEntriesMap): Promise<boolean> => {
      if (!state.provider) return false;

      setState((prev) => ({ ...prev, status: "syncing", error: null }));
      try {
        await state.provider.save(entriesToUpload);
        setState((prev) => ({ ...prev, status: "synced", lastSyncTime: new Date() }));
        return true;
      } catch (error) {
        failWith(error, "Backup failed");
        return false;
      }
    },
    [state.provider, failWith]
  );

  // Reads the remote copy. Returns null on failure (the error is in state).
  const restore = useCallback(async (): Promise<TDecodedEntries | null> => {
    if (!state.provider) return null;

    setState((prev) => ({ ...prev, status: "syncing", error: null }));
    try {
      const remote = await state.provider.load();
      setState((prev) => ({ ...prev, status: "idle" }));
      return remote;
    } catch (error) {
      failWith(error, "Restore failed");
      return null;
    }
  }, [state.provider, failWith]);

  const markSynced = useCallback(() => {
    setState((prev) => ({ ...prev, status: "synced", lastSyncTime: new Date() }));
  }, []);

  return {
    ...state,
    connect,
    disconnect,
    backup,
    restore,
    markSynced,
    isConnected: state.provider !== null,
  };
}
