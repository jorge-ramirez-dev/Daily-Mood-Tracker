import { applyEntryConflictResolution, formatEntryForConflict, type TEntryConflict } from "./appHelpers";
import type { TEntriesMap } from "./types";

export type TConflictAnswer = "incoming" | "current" | "abort";

export type TConflictQuestion = {
  conflict: TEntryConflict;
  // 1-based position of this conflict, and how many there are in total.
  position: number;
  total: number;
};

/**
 * Walks the user through every conflicting day. `merged` already holds the
 * current version of each conflicting day; answering "incoming" swaps that day.
 *
 * Returns the resolved entries, or null if the user backed out part-way. In
 * that case nothing must be applied: a half-answered merge is not a decision.
 */
export const resolveEntryConflicts = async (
  merged: TEntriesMap,
  conflicts: TEntryConflict[],
  ask: (question: TConflictQuestion) => Promise<TConflictAnswer>
): Promise<TEntriesMap | null> => {
  let resolved = merged;
  for (const [index, conflict] of conflicts.entries()) {
    const answer = await ask({ conflict, position: index + 1, total: conflicts.length });
    if (answer === "abort") return null;
    if (answer === "incoming") {
      resolved = applyEntryConflictResolution(resolved, conflict.dateKey, conflict.incoming);
    }
  }
  return resolved;
};

export const conflictTitle = ({ position, total }: TConflictQuestion): string =>
  total > 1 ? `Entry Conflict (${position} of ${total})` : "Entry Conflict";

export const conflictMessage = ({ conflict }: TConflictQuestion): string =>
  `Conflict on ${conflict.dateKey}:\n\nCurrent:\n${formatEntryForConflict(conflict.current)}\n\nIncoming:\n${formatEntryForConflict(conflict.incoming)}\n\nClosing this window stops the merge and changes nothing.`;
