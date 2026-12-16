import {
  CLOUD_CSV_FILE_NAME,
  CLOUD_LEGACY_JSON_FILE_NAME,
  SyncSessionExpiredError,
  type TStorageProvider,
} from "./types";
import type { TEntriesMap } from "../../utils/types";
import { decodeEntries, entriesToCsv } from "../../utils/entriesCodec";

// Trimmed: a stray space in the env var URL-encodes into the auth request and
// makes Google reject the client_id with invalid_client.
const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string)?.trim();
const SCOPES = "https://www.googleapis.com/auth/drive.appdata";
const DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files";
const DRIVE_UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
const AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const REVOKE_ENDPOINT = "https://oauth2.googleapis.com/revoke";

const TOKEN_KEY = "mood-tracker.google.token";
const TOKEN_EXPIRY_KEY = "mood-tracker.google.expiry";
const OAUTH_STATE_KEY = "mood-tracker.google.oauth-state";

const loadGapiScript = (): Promise<void> =>
  new Promise((resolve, reject) => {
    if (typeof gapi !== "undefined" && gapi.client) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://apis.google.com/js/api.js";
    script.onload = () => {
      gapi.load("client", async () => {
        await gapi.client.init({});
        await gapi.client.load("drive", "v3");
        resolve();
      });
    };
    script.onerror = reject;
    document.head.appendChild(script);
  });

let scriptsLoaded = false;

export const preloadGoogleScripts = async (): Promise<void> => {
  if (scriptsLoaded) return;
  await loadGapiScript();
  scriptsLoaded = true;
};

/**
 * Detects a return from Google's OAuth redirect, validates the state nonce,
 * and persists the access token from the URL fragment. Cleans the fragment
 * from the address bar either way. Returns true when this page load is an
 * OAuth redirect (successful or not) so the caller can reopen the sync UI.
 */
export const captureGoogleOAuthRedirect = (): boolean => {
  if (typeof window === "undefined") return false;
  const hash = window.location.hash.slice(1);
  if (!hash.includes("access_token=") && !hash.includes("error=")) return false;

  const params = new URLSearchParams(hash);
  const expectedState = sessionStorage.getItem(OAUTH_STATE_KEY);
  sessionStorage.removeItem(OAUTH_STATE_KEY);
  window.history.replaceState(null, "", window.location.pathname + window.location.search);

  const accessToken = params.get("access_token");
  const returnedState = params.get("state");
  if (!accessToken || !expectedState || returnedState !== expectedState) return true;

  const expiresIn = parseInt(params.get("expires_in") ?? "3600", 10);
  localStorage.setItem(TOKEN_KEY, accessToken);
  localStorage.setItem(TOKEN_EXPIRY_KEY, (Date.now() + expiresIn * 1000).toString());
  return true;
};

const DISPLAY_NAME = "Google Drive";

// gapi rejects with a plain response object ({ status, result: { error } }),
// not an Error, so callers would otherwise only ever see a generic message.
const describeGapiError = (error: unknown, fallback: string): Error => {
  if (error instanceof Error) return error;
  const message = (error as { result?: { error?: { message?: string } } })?.result?.error?.message;
  return new Error(message ? `${fallback}: ${message}` : fallback);
};

const isUnauthorized = (error: unknown): boolean => (error as { status?: number })?.status === 401;

export function createGoogleDriveProvider(): TStorageProvider {
  let accessToken: string | null = null;
  let expiresAt = 0;
  let lastSyncTime: Date | null = null;

  const storedToken = localStorage.getItem(TOKEN_KEY);
  const expiry = parseInt(localStorage.getItem(TOKEN_EXPIRY_KEY) ?? "", 10);
  if (storedToken && Number.isFinite(expiry) && Date.now() < expiry) {
    accessToken = storedToken;
    expiresAt = expiry;
  }

  const clearToken = () => {
    accessToken = null;
    expiresAt = 0;
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_EXPIRY_KEY);
  };

  // Google's browser flow issues a ~1 hour token with no refresh token, so a
  // tab left open outlives it. Check on every call, not just at creation.
  const requireToken = (): string => {
    if (accessToken && Date.now() < expiresAt) return accessToken;
    const hadToken = accessToken !== null;
    clearToken();
    if (hadToken) throw new SyncSessionExpiredError(DISPLAY_NAME);
    throw new Error("Not connected to Google Drive");
  };

  // Runs a Drive call, turning a rejected token into a clean "session expired".
  const withAuth = async <T>(fallbackMessage: string, run: (token: string) => Promise<T>): Promise<T> => {
    const token = requireToken();
    await preloadGoogleScripts();
    gapi.client.setToken({ access_token: token });
    try {
      return await run(token);
    } catch (error) {
      if (isUnauthorized(error)) {
        clearToken();
        throw new SyncSessionExpiredError(DISPLAY_NAME);
      }
      throw describeGapiError(error, fallbackMessage);
    }
  };

  const findFile = async (name: string): Promise<string | null> => {
    const response = await gapi.client.drive.files.list({
      spaces: "appDataFolder",
      q: `name = '${name}'`,
      fields: "files(id)",
    });
    const files = response.result.files;
    return files && files.length > 0 ? (files[0].id ?? null) : null;
  };

  // File content goes through fetch rather than gapi so the body is sent and
  // decoded as UTF-8 text with an explicit content type. fetch only rejects on
  // network failure, so a refused request is turned into the same
  // { status, result } rejection gapi produces and handled by withAuth.
  const driveFetch = async (token: string, url: string, init: RequestInit = {}): Promise<Response> => {
    const response = await fetch(url, {
      ...init,
      headers: { ...init.headers, Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw { status: response.status, result: await response.json().catch(() => null) };
    }
    return response;
  };

  const downloadFile = async (token: string, fileId: string): Promise<string> =>
    (await driveFetch(token, `${DRIVE_FILES_URL}/${fileId}?alt=media`)).text();

  return {
    name: "googleDrive" as const,
    displayName: DISPLAY_NAME,

    isConnected: () => accessToken !== null && Date.now() < expiresAt,

    connect: () => {
      const stateNonce = crypto.randomUUID();
      sessionStorage.setItem(OAUTH_STATE_KEY, stateNonce);

      const params = new URLSearchParams({
        client_id: CLIENT_ID,
        redirect_uri: window.location.origin,
        response_type: "token",
        scope: SCOPES,
        state: stateNonce,
        prompt: "select_account",
      });
      window.location.assign(`${AUTH_ENDPOINT}?${params.toString()}`);

      // The page navigates away; this promise intentionally never settles.
      return new Promise(() => {});
    },

    disconnect: () => {
      if (accessToken) {
        fetch(`${REVOKE_ENDPOINT}?token=${encodeURIComponent(accessToken)}`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        }).catch(() => {
          // Best effort: clearing local state below is what disconnects the app.
        });
      }
      clearToken();
    },

    load: () =>
      withAuth("Could not read from Google Drive", async (token) => {
        const fileId = (await findFile(CLOUD_CSV_FILE_NAME)) ?? (await findFile(CLOUD_LEGACY_JSON_FILE_NAME));
        if (!fileId) return { entries: {}, format: "csv" as const, skipped: 0 };
        const decoded = decodeEntries(await downloadFile(token, fileId));
        lastSyncTime = new Date();
        return decoded;
      }),

    save: (entries: TEntriesMap) =>
      withAuth("Could not save to Google Drive", async (token) => {
        const content = entriesToCsv(entries);
        const fileId = await findFile(CLOUD_CSV_FILE_NAME);

        if (fileId) {
          await driveFetch(token, `${DRIVE_UPLOAD_URL}/${fileId}?uploadType=media`, {
            method: "PATCH",
            headers: { "Content-Type": "text/csv; charset=utf-8" },
            body: content,
          });
        } else {
          const metadata = { name: CLOUD_CSV_FILE_NAME, parents: ["appDataFolder"], mimeType: "text/csv" };
          const form = new FormData();
          form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" }));
          form.append("file", new Blob([content], { type: "text/csv" }));
          await driveFetch(token, `${DRIVE_UPLOAD_URL}?uploadType=multipart`, { method: "POST", body: form });
        }

        lastSyncTime = new Date();
      }),

    getLastSyncTime: () => lastSyncTime,
  };
}
