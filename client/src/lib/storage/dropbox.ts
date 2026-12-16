import { Dropbox, DropboxAuth } from "dropbox";
import { CLOUD_CSV_FILE_NAME, CLOUD_LEGACY_JSON_FILE_NAME, type TStorageProvider } from "./types";
import type { TEntriesMap } from "../../utils/types";
import { decodeEntries, entriesToCsv } from "../../utils/entriesCodec";

const CLIENT_ID = (import.meta.env.VITE_DROPBOX_CLIENT_ID as string)?.trim();
const CSV_FILE_PATH = `/${CLOUD_CSV_FILE_NAME}`;
const LEGACY_JSON_FILE_PATH = `/${CLOUD_LEGACY_JSON_FILE_NAME}`;

const TOKEN_KEY = "mood-tracker.dropbox.token";
const CODE_VERIFIER_KEY = "mood-tracker.dropbox.verifier";

// Returns the file's text, or null when the file does not exist.
const downloadText = async (dbx: Dropbox, path: string): Promise<string | null> => {
  try {
    const response = await dbx.filesDownload({ path });
    return await (response.result as unknown as { fileBlob: Blob }).fileBlob.text();
  } catch (error: unknown) {
    const err = error as { error?: { error?: { ".tag"?: string; path?: { ".tag"?: string } } } };
    if (err?.error?.error?.[".tag"] === "path" && err?.error?.error?.path?.[".tag"] === "not_found") {
      return null;
    }
    throw error;
  }
};

export function createDropboxProvider(): TStorageProvider {
  const dbxAuth = new DropboxAuth({ clientId: CLIENT_ID });
  let dbx: Dropbox | null = null;
  let lastSyncTime: Date | null = null;

  const storedToken = localStorage.getItem(TOKEN_KEY);
  if (storedToken) {
    dbxAuth.setAccessToken(storedToken);
    dbx = new Dropbox({ auth: dbxAuth });
  }

  return {
    name: "dropbox" as const,
    displayName: "Dropbox",

    isConnected: () => dbx !== null,

    connect: async () => {
      const redirectUri = `${window.location.origin}/auth/dropbox/callback`;
      const authUrl = await dbxAuth.getAuthenticationUrl(
        redirectUri,
        undefined,
        "code",
        "offline",
        undefined,
        undefined,
        true // usePKCE
      );
      const codeVerifier = dbxAuth.getCodeVerifier();
      sessionStorage.setItem(CODE_VERIFIER_KEY, codeVerifier);
      window.location.href = authUrl.toString();
    },

    disconnect: () => {
      dbxAuth.setAccessToken("");
      dbx = null;
      localStorage.removeItem(TOKEN_KEY);
    },

    load: async () => {
      if (!dbx) throw new Error("Not connected to Dropbox");
      // CSV first; fall back to the JSON file older versions wrote.
      const text = (await downloadText(dbx, CSV_FILE_PATH)) ?? (await downloadText(dbx, LEGACY_JSON_FILE_PATH));
      if (text === null) return { entries: {}, format: "csv" as const, skipped: 0 };
      lastSyncTime = new Date();
      return decodeEntries(text);
    },

    save: async (entries: TEntriesMap) => {
      if (!dbx) throw new Error("Not connected to Dropbox");
      await dbx.filesUpload({
        path: CSV_FILE_PATH,
        contents: entriesToCsv(entries),
        mode: { ".tag": "overwrite" },
      });
      lastSyncTime = new Date();
    },

    getLastSyncTime: () => lastSyncTime,
  };
}
