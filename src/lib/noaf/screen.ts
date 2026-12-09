/**
 * Draw-time screen: an admission is in the AF-term stratum if any non-blank
 * discharge summary matches. Negation is not applied. Weights stay the weights
 * from this draw; a later tweak to the term list does not move them.
 */
export const AF_TERM =
  /afib|a-fib|atrial\s+fib\w*|atrial\s+flutter|\bAF\b|\bAFL\b/i;

export function screenNote(text: string): boolean {
  if (typeof text !== "string" || text.trim() === "") return false;
  return AF_TERM.test(text);
}

/** Positive if any non-blank summary matches. The last summary does not win. */
export function screenAdmission(notes: readonly string[]): boolean {
  let any = false;
  for (const note of notes) {
    if (typeof note === "string" && note.trim() !== "") {
      any = any || screenNote(note);
    }
  }
  return any;
}
