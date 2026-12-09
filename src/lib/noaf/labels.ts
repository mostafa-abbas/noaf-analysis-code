/** Label edits that cannot rewrite a flag that was not named. */

import { deriveLabel, parseFlag, type Flag } from "./flags.ts";

export type FlagField = "present" | "history";

export type FlagCorrection = {
  field: FlagField;
  /** Empty string means the cell was blank. A blank is never assumed. */
  old: Flag | "";
  new: Flag;
};

function current(present: Flag | "", history: Flag | "", field: FlagField): Flag | "" {
  return field === "present" ? present : history;
}

/**
 * Applies one named correction.
 * A blank becomes 0 only when this correction says so.
 * The other flag is left as it was. Duplicate rows are the caller's problem:
 * this function edits the one record it was given.
 */
export function applyFlagCorrection(
  present: Flag | "",
  history: Flag | "",
  correction: FlagCorrection,
): { present: Flag | ""; history: Flag | "" } {
  const observed = current(present, history, correction.field);
  if (observed !== correction.old) {
    throw new Error(
      `Correction for ${correction.field} expected ${JSON.stringify(correction.old)} and found ${JSON.stringify(observed)}. Nothing was written.`,
    );
  }
  if (correction.new !== "0" && correction.new !== "1" && correction.new !== "hedged") {
    throw new Error("A correction cannot write a value outside 0, 1, or hedged.");
  }
  if (correction.field === "present") return { present: correction.new, history };
  return { present, history: correction.new };
}

/**
 * One-time move of an uncertain row onto a hedged present flag.
 * Refuses when the category and the flags disagree, including present 0 and history 0.
 * A row that is already uncertain because present is 0 and history is hedged is the
 * only case that changes: present becomes hedged, history stays hedged.
 */
export function migrateUncertain(
  label: string,
  present: Flag,
  history: Flag,
): { present: Flag; history: Flag; changed: boolean } {
  if (label !== "uncertain") {
    throw new Error("Migration only applies when the category is already uncertain.");
  }
  if (deriveLabel(present, history) !== "uncertain") {
    throw new Error(
      `Flags present=${present}, history=${history} are not an uncertain pattern. Refusing to set present to hedged.`,
    );
  }
  if (present === "hedged") return { present, history, changed: false };
  return { present: "hedged", history, changed: true };
}

/** Reads a stored flag. A blank throws; it is not turned into 0. */
export function readStoredFlag(value: string): Flag {
  return parseFlag(value);
}
