/**
 * Synthetic test set used only to exercise the estimators.
 * Not a MIMIC-IV extract and not a study result.
 *
 * Medication "charted AF plus an agent" is an exact copy of the intravenous
 * definition so the multiplicity step has a real duplicate to collapse.
 * The other medication definitions differ on at least one admission.
 */

import type { Flag } from "./flags.ts";
import { mulberry32 } from "./rng.ts";
import type { Design, StratumId } from "./sample.ts";

export const METHOD_IDS = [
  "codes",
  "charted",
  "ecg",
  "procedure",
  "med_iv",
  "med_predominant",
  "med_tachycardia",
  "med_linked",
  "union",
  "rule",
  "sentence",
  "retrieval",
] as const;

export type MethodId = (typeof METHOD_IDS)[number];

export type Prediction = { present: Flag; history: Flag; missing: boolean };

export type Admission = {
  id: number;
  stratum: StratumId;
  inSepsis3: boolean;
  refPresent: Flag;
  refHistory: Flag;
  preds: Record<MethodId, Prediction>;
};

export const ILLUSTRATION_DESIGN: Design = {
  strata: {
    af_term: { N: 1800, n: 96 },
    no_af_term: { N: 4400, n: 54 },
  },
};

export const METHOD_LABEL: Record<MethodId, string> = {
  codes: "Diagnosis codes",
  charted: "Charted rhythm",
  ecg: "Machine ECG",
  procedure: "Procedures",
  med_iv: "New intravenous agent",
  med_predominant: "Agent used mainly for AF",
  med_tachycardia: "Tachycardia-linked agent",
  med_linked: "Charted AF plus an agent",
  union: "Any structured method",
  rule: "Rule-based reader",
  sentence: "Sentence-level model",
  retrieval: "Retrieval model",
};

const NOTE_METHODS: readonly MethodId[] = ["rule", "sentence", "retrieval"];
const STRUCTURED: readonly MethodId[] = [
  "codes",
  "charted",
  "ecg",
  "procedure",
  "med_iv",
  "med_predominant",
  "med_tachycardia",
  "med_linked",
  "union",
];

function neg(): Prediction {
  return { present: "0", history: "0", missing: false };
}

function pos(): Prediction {
  return { present: "1", history: "0", missing: false };
}

function blankPreds(): Record<MethodId, Prediction> {
  return {
    codes: neg(),
    charted: neg(),
    ecg: neg(),
    procedure: neg(),
    med_iv: neg(),
    med_predominant: neg(),
    med_tachycardia: neg(),
    med_linked: neg(),
    union: neg(),
    rule: neg(),
    sentence: neg(),
    retrieval: neg(),
  };
}

function setStructured(preds: Record<MethodId, Prediction>, id: MethodId, present: boolean) {
  preds[id] = present ? pos() : neg();
}

function recomputeUnion(preds: Record<MethodId, Prediction>) {
  const on = (["codes", "charted", "ecg", "procedure"] as const).some((id) => preds[id].present === "1");
  preds.union = on ? pos() : neg();
}

function copyLinked(preds: Record<MethodId, Prediction>) {
  preds.med_linked = { ...preds.med_iv };
}

export function generateIllustration(seed = 7): Admission[] {
  const rand = mulberry32(seed);
  const rows: Admission[] = [];
  let id = 1;

  const add = (stratum: StratumId, count: number) => {
    for (let i = 0; i < count; i++) {
      const afTerm = stratum === "af_term";
      const draw = rand();
      let refPresent: Flag = "0";
      let refHistory: Flag = "0";
      if (afTerm) {
        if (draw < 0.42) refPresent = "1";
        else if (draw < 0.62) {
          refPresent = "1";
          refHistory = "1";
        } else if (draw < 0.72) refHistory = "1";
      } else if (draw < 0.07) {
        refPresent = "1";
      } else if (draw < 0.1) {
        refHistory = "1";
      }

      const preds = blankPreds();
      const documentedPresent = refPresent === "1";
      const newOnset = refPresent === "1" && refHistory === "0";

      setStructured(preds, "codes", (newOnset && rand() < 0.55) || (refHistory === "1" && rand() < 0.35) || rand() < 0.04);
      setStructured(
        preds,
        "charted",
        (documentedPresent && rand() < 0.8) || (refHistory === "1" && refPresent === "0" && rand() < 0.55) || rand() < 0.03,
      );
      setStructured(preds, "ecg", documentedPresent && rand() < 0.35);
      setStructured(preds, "procedure", newOnset && rand() < 0.08);
      setStructured(preds, "med_iv", newOnset && afTerm && rand() < 0.3);
      setStructured(preds, "med_predominant", newOnset && afTerm && rand() < 0.22);
      setStructured(preds, "med_tachycardia", newOnset && afTerm && rand() < 0.18);
      copyLinked(preds);

      if (afTerm) {
        const hit = newOnset && rand() < (id % 5 === 0 ? 0.9 : 0.72);
        const fp = !newOnset && refPresent === "1" && rand() < 0.12;
        preds.rule = hit || fp ? pos() : neg();
        preds.sentence = (newOnset && rand() < 0.6) || (!newOnset && rand() < 0.08) ? pos() : neg();
        preds.retrieval = (newOnset && rand() < 0.78) || (!newOnset && documentedPresent && rand() < 0.1) ? pos() : neg();
        if (newOnset && rand() < 0.06) preds.retrieval = { present: "0", history: "0", missing: true };
      }

      recomputeUnion(preds);
      rows.push({
        id: id++,
        stratum,
        inSepsis3: rand() < 0.55,
        refPresent,
        refHistory,
        preds,
      });
    }
  };

  add("af_term", ILLUSTRATION_DESIGN.strata.af_term.n);
  add("no_af_term", ILLUSTRATION_DESIGN.strata.no_af_term.n);
  enforceDemonstration(rows);
  return rows;
}

function first(rows: Admission[], pred: (a: Admission) => boolean): Admission | undefined {
  return rows.find(pred);
}

function enforceDemonstration(rows: Admission[]) {
  const af = rows.filter((r) => r.stratum === "af_term");
  const none = rows.filter((r) => r.stratum === "no_af_term");

  const historyOnly = first(af, (a) => a.refPresent === "0" && a.refHistory === "1") ?? af[0]!;
  historyOnly.refPresent = "0";
  historyOnly.refHistory = "1";
  historyOnly.preds.charted = pos();
  historyOnly.inSepsis3 = true;

  const hedgedPresent = first(af, (a) => a !== historyOnly && a.refPresent === "0") ?? af[1]!;
  hedgedPresent.refPresent = "hedged";
  hedgedPresent.refHistory = "0";
  hedgedPresent.preds.charted = pos();

  const hedgedHistory = first(af, (a) => a !== historyOnly && a !== hedgedPresent) ?? af[2]!;
  hedgedHistory.refPresent = "1";
  hedgedHistory.refHistory = "hedged";
  hedgedHistory.preds.charted = pos();
  hedgedHistory.inSepsis3 = false;

  const missed = none[0]!;
  missed.refPresent = "1";
  missed.refHistory = "0";
  missed.inSepsis3 = true;
  missed.preds.codes = pos();
  missed.preds.charted = pos();

  const missedCall = first(af, (a) => a.refPresent === "1" && a.refHistory === "0") ?? af[3]!;
  missedCall.preds.retrieval = { present: "0", history: "0", missing: true };

  for (const row of rows) {
    if (row.stratum === "no_af_term") {
      for (const id of NOTE_METHODS) row.preds[id] = neg();
    }
    for (const id of STRUCTURED) {
      if (row.preds[id].missing) row.preds[id] = neg();
      if (row.preds[id].present === "hedged") row.preds[id] = neg();
      row.preds[id].history = "0";
    }
    copyLinked(row.preds);
    recomputeUnion(row.preds);
  }

  const host =
    rows.find((r) => r.stratum === "af_term" && r.refPresent === "1" && r.refHistory === "0") ?? rows[0]!;
  host.preds.med_predominant = host.preds.med_iv.present === "1" ? neg() : pos();
  host.preds.med_tachycardia = host.preds.med_iv.present === "1" ? neg() : pos();

  if (!rows.some((r) => r.inSepsis3) || !rows.some((r) => !r.inSepsis3)) {
    rows[0]!.inSepsis3 = true;
    rows[1]!.inSepsis3 = false;
  }
}

export function assertIllustration(rows: Admission[]) {
  if (rows.length !== 150) throw new Error("Illustration is not 150 admissions");
  const seen = new Set<number>();
  let linkedAgrees = true;
  let predominantDiffers = false;
  let tachycardiaDiffers = false;
  for (const row of rows) {
    if (seen.has(row.id)) throw new Error("Duplicate admission id");
    seen.add(row.id);
    for (const id of STRUCTURED) {
      if (row.preds[id].history !== "0" || row.preds[id].missing) {
        throw new Error("A structured method must code history as no and must not be missing");
      }
    }
    if (row.preds.med_iv.present !== row.preds.med_linked.present) linkedAgrees = false;
    if (row.preds.med_iv.present !== row.preds.med_predominant.present) predominantDiffers = true;
    if (row.preds.med_iv.present !== row.preds.med_tachycardia.present) tachycardiaDiffers = true;
    if (row.stratum === "no_af_term") {
      for (const id of NOTE_METHODS) {
        if (row.preds[id].present === "1" || row.preds[id].missing) {
          throw new Error("A note reader flagged an admission with no AF term");
        }
      }
    }
  }
  if (!linkedAgrees) throw new Error("The identical medication definitions diverged");
  if (!predominantDiffers) throw new Error("The distinct medication definitions never disagree");
  if (!tachycardiaDiffers) throw new Error("The tachycardia-linked agent never disagrees with the intravenous agent");
}
