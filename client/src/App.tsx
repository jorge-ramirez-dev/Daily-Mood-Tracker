import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import { MOODS, type TMoodKey } from "./constants/moods";
import type { TEntriesMap, TNormalizedEntry } from "./utils/types";
import { aggregateYearData, isEmptyEntry, normalizeEntry } from "./utils/data";
import { DailyMoodSelector } from "./components/DailyMoodSelector";
import { OverviewPanel } from "./components/OverviewPanel";
import { YearSelector } from "./components/YearSelector";
import {
  describeImportSource,
  downloadBackup,
  downloadTextFile,
  formatTodayLabel,
  getAvailableYears,
  getTodayKey,
  getTotalDaysTracked,
  mergeEntries,
  parseBackupFile,
} from "./utils/appHelpers";
import {
  clearLegacyCopies,
  compareFormatSizes,
  convertStoreToCsv,
  dismissMigration,
  isMigrationDismissed,
  loadStore,
  saveStore,
} from "./utils/entriesStore";
import { parseDateKey } from "./utils/dateHelpers";
import { buildMoodContext } from "./utils/moodContext";
import { SettingsMenu } from "./components/SettingsMenu";
import { ConfirmModal } from "./components/ConfirmModal";
import { CloudSyncSettings } from "./components/CloudSyncSettings";
import { AskAILauncher } from "./components/AskAILauncher";
import { AskAIPanel } from "./components/AskAIPanel";
import { useConfirmModal } from "./hooks/useConfirmModal";
import { useTheme } from "./hooks/useTheme";
import { conflictMessage, conflictTitle, resolveEntryConflicts } from "./utils/conflictResolution";
import { captureGoogleOAuthRedirect } from "./lib/storage/googleDrive";

const CURRENT_YEAR = new Date().getFullYear();

// Dark-launch switch: the Ask AI feature only appears when explicitly enabled,
// so PR wiring can ship to main and be flipped on later via env config.
const ASK_AI_ENABLED = import.meta.env.VITE_ENABLE_ASK_AI === "true";

// Runs once per page load, before React renders: if Google just redirected
// back with a token in the URL fragment, store it and reopen the sync panel.
const RETURNED_FROM_OAUTH = captureGoogleOAuthRedirect();

const getStorage = (): Storage | null => (typeof window === "undefined" ? null : window.localStorage);

const formatKilobytes = (bytes: number): string => `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;

const App = () => {
  // Read once: which entries this device has, and which format they are in.
  const [initialStore] = useState(() => loadStore(getStorage()));
  const [entries, setEntries] = useState<TEntriesMap>(initialStore.entries);
  // "json" only on a device that still holds data in the old JSON store and
  // has not converted yet; such a device keeps saving JSON until it does.
  const [storeFormat, setStoreFormat] = useState(initialStore.format);
  const [showOverview, setShowOverview] = useState(false);
  const { theme, toggleTheme } = useTheme();
  const todayKey = getTodayKey();
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [selectedYear, setSelectedYear] = useState(CURRENT_YEAR);

  const [showSync, setShowSync] = useState(RETURNED_FROM_OAUTH);
  const closeSync = useCallback(() => setShowSync(false), []);
  const [showAskAI, setShowAskAI] = useState(false);
  const {
    modal,
    showConfirm,
    showChoice,
    handleConfirm: handleModalConfirm,
    handleCancel: handleModalCancel,
    handleDismiss: handleModalDismiss,
  } = useConfirmModal();

  // Persist on change only. Not on mount: rewriting an untouched store would
  // normalize it for no reason (and drop anything this version cannot read).
  const savedEntriesRef = useRef(entries);
  const storageWarningShownRef = useRef(false);
  useEffect(() => {
    if (savedEntriesRef.current === entries) return;
    savedEntriesRef.current = entries;
    const saved = saveStore(getStorage(), entries, storeFormat);
    if (!saved && !storageWarningShownRef.current) {
      storageWarningShownRef.current = true;
      void showConfirm(
        "Could not save",
        "Your browser refused to store the latest change (storage may be full or blocked). Use Backup in the menu to download your data so nothing is lost.",
        "OK"
      );
    }
  }, [entries, storeFormat, showConfirm]);

  const convertToCsv = useCallback(async () => {
    const storage = getStorage();
    const converted = convertStoreToCsv(storage, entries);
    if (!converted) {
      await showConfirm(
        "Conversion failed",
        "The data could not be converted, so nothing was changed. Your data is still saved in the JSON format.",
        "OK"
      );
      return;
    }
    setStoreFormat("csv");
    await showConfirm(
      "Converted to CSV",
      `${Object.keys(entries).length} days are now saved in the CSV format. A copy of the old JSON data is kept on this device until you use Clear.`,
      "OK"
    );
  }, [entries, showConfirm]);

  const promptConvertToCsv = useCallback(async () => {
    const { jsonBytes, csvBytes, savedPercent } = compareFormatSizes(getStorage(), entries);
    const sizeLine =
      savedPercent >= 5
        ? `The same data takes ${formatKilobytes(csvBytes)} instead of ${formatKilobytes(jsonBytes)} (${savedPercent}% smaller).`
        : "It holds exactly the same data.";

    const accepted = await showConfirm(
      "Switch to the new data format?",
      `Your mood data on this device is saved in the older JSON format. The app now uses CSV: one line per day, which opens in any spreadsheet and is easier to hand to an AI assistant. ${sizeLine}\n\nNothing is deleted. A copy of your JSON data stays on this device, and old JSON backups can still be imported.`,
      "Convert to CSV",
      "Not now"
    );
    if (!accepted) {
      dismissMigration(getStorage());
      return;
    }
    await convertToCsv();
  }, [entries, showConfirm, convertToCsv]);

  // Offer the conversion once to a device that still stores JSON. Declining is
  // remembered; "Convert to CSV" stays available in the settings menu.
  const migrationPromptedRef = useRef(false);
  useEffect(() => {
    if (migrationPromptedRef.current) return;
    if (storeFormat !== "json" || isMigrationDismissed(getStorage())) return;
    migrationPromptedRef.current = true;
    void promptConvertToCsv();
  }, [storeFormat, promptConvertToCsv]);

  useEffect(() => {
    if (selectedDateKey === todayKey) return undefined;
    if (typeof window === "undefined" || typeof document === "undefined") return undefined;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        setSelectedDateKey(todayKey);
        return;
      }

      const isInsideInteractiveZone = target.closest(".year-grid") || target.closest(".selector");
      if (isInsideInteractiveZone) return;

      setSelectedDateKey(todayKey);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [selectedDateKey, todayKey]);

  const availableYears = useMemo(() => getAvailableYears(entries, CURRENT_YEAR), [entries]);

  const selectedEntry: TNormalizedEntry = normalizeEntry(entries[selectedDateKey]) ?? {
    first: null,
    second: null,
    note: null,
  };
  const primaryMood = selectedEntry?.first ?? null;
  const secondaryMood = selectedEntry?.second ?? null;
  const noteText = selectedEntry?.note ?? null;
  const isDualDay = Boolean(selectedEntry?.second);

  const yearData = useMemo(() => aggregateYearData(entries, selectedYear), [entries, selectedYear]);
  const totalDaysTracked = useMemo(() => getTotalDaysTracked(entries, selectedYear), [entries, selectedYear]);

  const updateEntryForDate = (dateKey: string, updater: (entry: NonNullable<TNormalizedEntry>) => TNormalizedEntry) => {
    setEntries((prev) => {
      const normalized: NonNullable<TNormalizedEntry> = normalizeEntry(prev[dateKey]) ?? {
        first: null,
        second: null,
        note: null,
      };
      const next = updater(normalized);
      if (!next || isEmptyEntry(next)) {
        const { [dateKey]: _omitted, ...rest } = prev;
        return rest;
      }
      return { ...prev, [dateKey]: next };
    });
  };

  const handlePrimarySelect = (moodKey: TMoodKey) => {
    updateEntryForDate(selectedDateKey, (entry) => {
      if (entry.first === moodKey) {
        return { first: null, second: null, note: entry.note };
      }
      return {
        first: moodKey,
        second: entry.second,
        note: entry.note,
      };
    });
  };

  const handleSecondarySelect = (moodKey: TMoodKey) => {
    updateEntryForDate(selectedDateKey, (entry) => {
      if (entry.second === moodKey) {
        return { first: entry.first, second: null, note: entry.note };
      }
      return {
        first: entry.first ?? moodKey,
        second: moodKey,
        note: entry.note,
      };
    });
  };

  const handleToggleDual = (checked: boolean) => {
    updateEntryForDate(selectedDateKey, (entry) => {
      if (!entry.first) return entry;
      return {
        first: entry.first,
        second: checked ? entry.second ?? entry.first : null,
        note: entry.note,
      };
    });
  };

  const handleNoteChange = (note: string) => {
    updateEntryForDate(selectedDateKey, (entry) => {
      return {
        first: entry.first,
        second: entry.second,
        note: note === "" ? null : note,
      };
    });
  };

  const selectedDate = useMemo(() => parseDateKey(selectedDateKey), [selectedDateKey]);
  const selectedDateLabel = useMemo(() => formatTodayLabel(selectedDate), [selectedDate]);

  const handleBackup = () => {
    downloadBackup(entries);
  };

  const handleRestore = () => {
    const input = document.createElement("input");
    input.type = "file";
    // CSV is the current format; JSON backups from older versions still import.
    input.accept = ".csv,.json,text/csv,application/json";
    input.style.display = "none";
    document.body.appendChild(input);

    const cleanup = () => {
      document.body.removeChild(input);
    };

    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) {
        cleanup();
        return;
      }

      try {
        const backupData = await parseBackupFile(file);
        const incomingCount = Object.keys(backupData.entries).length;
        const sourceNote = describeImportSource(backupData);

        const confirmRestore = await showConfirm(
          "Import Data",
          `This will merge ${incomingCount} entries with your current data. Identical entries are skipped; differing days are shown for you to resolve.${sourceNote ? `\n\n${sourceNote}` : ""}`,
          "Continue",
          "Cancel"
        );

        if (!confirmRestore) return;

        const { conflicts, stats, ...merge } = mergeEntries(entries, backupData.entries);
        // Each differing day needs an explicit answer. Closing the question
        // instead abandons the whole import.
        const mergedEntries = await resolveEntryConflicts(merge.mergedEntries, conflicts, async (question) => {
          const choice = await showChoice(
            conflictTitle(question),
            conflictMessage(question),
            "Use Incoming",
            "Keep Current"
          );
          return choice === "confirm" ? "incoming" : choice === "cancel" ? "current" : "abort";
        });
        if (!mergedEntries) {
          await showConfirm("Import cancelled", "Nothing was changed.", "OK");
          return;
        }

        setEntries(mergedEntries);
        setSelectedYear(CURRENT_YEAR);
        setSelectedDateKey(todayKey);
        await showConfirm(
          "Success",
          `Data merged: ${stats.added} new, ${stats.unchanged} unchanged, ${stats.conflicts} reviewed.`,
          "OK"
        );
      } catch (error) {
        await showConfirm("Error", `Failed to restore backup: ${error instanceof Error ? error.message : "Unknown error"}`, "OK");
      } finally {
        cleanup();
      }
    };

    input.oncancel = cleanup;
    input.click();
  };

  // Puts a compact, AI-readable digest of the mood history on the clipboard, to
  // paste into any assistant. Needs no API key and sends nothing anywhere.
  const handleCopyForAI = async () => {
    const noteCount = Object.values(entries).filter((entry) => entry.note).length;
    const dayCount = Object.values(entries).filter((entry) => entry.first).length;
    if (dayCount === 0) {
      await showConfirm("Nothing to copy yet", "Log a few days first.", "OK");
      return;
    }

    const proceed = await showConfirm(
      "Copy for AI",
      `Copies a summary of your ${dayCount} logged days to the clipboard: averages per month and weekday, plus a compact day-by-day grid. Paste it into any AI assistant and ask away.\n\nNothing is sent anywhere by this app.`,
      "Copy",
      "Cancel"
    );
    if (!proceed) return;

    const includeNotes =
      noteCount > 0 &&
      (await showConfirm(
        "Include your notes?",
        `You have ${noteCount} written ${noteCount === 1 ? "note" : "notes"}. They are personal; include them only if you are comfortable sharing them with the assistant you paste into.`,
        "Include notes",
        "Moods only"
      ));

    const digest = buildMoodContext(entries, { includeNotes, includeDaily: true });
    try {
      await navigator.clipboard.writeText(digest);
      await showConfirm(
        "Copied",
        `${formatKilobytes(digest.length)} copied${includeNotes ? ", notes included" : ", without notes"}.`,
        "OK"
      );
    } catch {
      // Clipboard access can be refused (permissions, an unfocused tab, some
      // mobile browsers). Hand over the same text as a file instead.
      downloadTextFile(digest, `mood-summary-for-ai-${todayKey}.txt`);
      await showConfirm(
        "Saved as a file instead",
        "Your browser blocked clipboard access, so the summary was downloaded as a text file. Attach or paste it into your assistant.",
        "OK"
      );
    }
  };

  const handleClear = () => {
    clearLegacyCopies(getStorage());
    setEntries({});
    setSelectedYear(CURRENT_YEAR);
    setSelectedDateKey(todayKey);
  };

  return (
    <div className="app">
      <ConfirmModal
        isOpen={modal.isOpen}
        title={modal.title}
        message={modal.message}
        confirmLabel={modal.confirmLabel}
        cancelLabel={modal.cancelLabel}
        onConfirm={handleModalConfirm}
        onCancel={handleModalCancel}
        requireChoice={modal.requireChoice}
        onDismiss={handleModalDismiss}
      />
      <SettingsMenu
        onBackup={handleBackup}
        onRestore={handleRestore}
        onClear={handleClear}
        onToggleSync={() => setShowSync(true)}
        onToggleAskAI={ASK_AI_ENABLED ? () => setShowAskAI((prev) => !prev) : undefined}
        onCopyForAI={() => void handleCopyForAI()}
        onConvertFormat={storeFormat === "json" ? () => void promptConvertToCsv() : undefined}
        theme={theme}
        onToggleTheme={toggleTheme}
        entryCount={Object.keys(entries).length}
      />

      <div className="app__container">
        <DailyMoodSelector
          moods={MOODS}
          primaryMood={primaryMood}
          secondaryMood={secondaryMood}
          isDual={isDualDay}
          isTodaySelection={selectedDateKey === todayKey && selectedYear === CURRENT_YEAR}
          note={noteText}
          onSelectPrimary={handlePrimarySelect}
          onSelectSecondary={handleSecondarySelect}
          onToggleDual={handleToggleDual}
          onNoteChange={handleNoteChange}
          selectedDateLabel={selectedDateLabel}
          selectedDate={selectedDate}
        />

        <YearSelector
          selectedYear={selectedYear}
          availableYears={availableYears}
          currentYear={CURRENT_YEAR}
          onYearChange={setSelectedYear}
        />

        {showSync && <CloudSyncSettings entries={entries} setEntries={setEntries} onClose={closeSync} />}

        <button type="button" className="overview-toggle" onClick={() => setShowOverview((prev) => !prev)}>
          {showOverview ? "Hide yearly overview" : "Show yearly overview"}
        </button>

        {showOverview && (
          <OverviewPanel
            data={yearData}
            totalDaysTracked={totalDaysTracked}
            entries={entries}
            year={selectedYear}
            todayKey={todayKey}
            selectedDateKey={selectedDateKey}
            onSelectDate={setSelectedDateKey}
          />
        )}
      </div>

      {ASK_AI_ENABLED && (
        <>
          <AskAILauncher onOpen={() => setShowAskAI(true)} hidden={showAskAI} />
          <AskAIPanel entries={entries} isOpen={showAskAI} onClose={() => setShowAskAI(false)} />
        </>
      )}
    </div>
  );
};

export default App;
