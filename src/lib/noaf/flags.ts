/** Reference and prediction flags. A blank is never read as 0. */

export const FLAG_VALUES = ["0", "1", "hedged"] as const;
export type Flag = (typeof FLAG_VALUES)[number];

export type FourWayLabel = "present" | "historical" | "no_mention" | "uncertain";

export function parseFlag(value: string): Flag {
  const v = value.trim();
  if (v === "0" || v === "1" || v === "hedged") return v;
  throw new Error(
    `Flag ${JSON.stringify(value)} is not 0, 1, or hedged. A blank is not read as 0.`,
  );
}

/** Guideline order: hedged present, then hedged history with present 0, then present wins. */
export function deriveLabel(present: Flag, history: Flag): FourWayLabel {
  if (present === "hedged") return "uncertain";
  if (present === "0" && history === "hedged") return "uncertain";
  if (present === "1") return "present";
  if (history === "1") return "historical";
  return "no_mention";
}

/**
 * Scoring uses the two flags, not the category column.
 * If they disagree, stop. Do not rewrite either one.
 */
export function assertLabelAgrees(label: string, present: Flag, history: Flag): void {
  const derived = deriveLabel(present, history);
  if (label !== derived) {
    throw new Error(
      `Label "${label}" does not match flags present=${present}, history=${history} (derived ${derived}). Neither field was changed.`,
    );
  }
}

export function isHedgedReference(present: Flag, history: Flag): boolean {
  return present === "hedged" || history === "hedged";
}

/** New-onset = present 1 and history 0. A hedged flag is not a yes. */
export function isNewOnset(present: Flag, history: Flag): boolean {
  return present === "1" && history === "0";
}

/**
 * Second analysis: each hedged flag counts as yes.
 * A hedged history becomes known atrial fibrillation, not new-onset.
 */
export function recodeHedgedAsYes(present: Flag, history: Flag): { present: Flag; history: Flag } {
  return {
    present: present === "hedged" ? "1" : present,
    history: history === "hedged" ? "1" : history,
  };
}
