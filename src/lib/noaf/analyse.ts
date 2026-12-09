/**
 * Test-set agreement for the rewritten plan.
 *
 * Weights are the draw-time stratum weights and are not rebuilt after a hedged
 * label is set aside. A missing prediction counts as not new-onset in the main
 * analysis. The development set is not scored. Comparisons with the sentence
 * model and the rule-based reader are intervals only: there is no non-inferiority
 * verdict.
 */

import { bootstrapP, displayInterval, adjustFamily, percentileCi, type FamilyOutput } from "./adjust.ts";
import type { Flag } from "./flags.ts";
import {
  BOOT_SEED,
  N_BOOT,
  contribution,
  f1Point,
  f1Series,
  fullSum,
  indicator,
  predictionVector,
  ratioPoint,
  ratioSeries,
  referenceVectors,
  replicateCounts,
  replicateSums,
  stratumGroups,
  unweightedCounts,
  weightOf,
  type Design,
  type RatioSeries,
  type StratumId,
} from "./sample.ts";
import {
  ILLUSTRATION_DESIGN,
  METHOD_IDS,
  METHOD_LABEL,
  assertIllustration,
  generateIllustration,
  type Admission,
  type MethodId,
} from "./synthetic.ts";

export const UNDEFINED_LIMIT = 1000;
export const PRIMARY_READER: MethodId = "retrieval";
export const COMPARATOR: MethodId = "codes";

export type Interval = {
  point: number | null;
  lo: number | null;
  hi: number | null;
  undefinedReplicates: number;
  display: string;
};

export type CountPair = { k: number; n: number };

export type ProportionResult = {
  label: string;
  unweighted: CountPair;
  weighted: Interval;
};

export type Contrast = {
  id: string;
  label: string;
  role: "primary" | "estimation" | "supplementary";
  point: number | null;
  lo: number | null;
  hi: number | null;
  undefinedReplicates: number;
  display: string;
  /** Null when the contrast is not a reported test. The family still holds it at p = 1. */
  p: number | null;
};

export type MethodRow = {
  id: MethodId;
  label: string;
  nAnalysed: number;
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  byStratum: Record<StratumId, { tp: number; fp: number; fn: number; tn: number }>;
  precision: Interval;
  recall: Interval;
  f1: Interval;
  versusCodes: Contrast | null;
};

export type FamilyRow = {
  id: string;
  label: string;
  pInFamily: number;
  qBh: number;
  qBy: number;
  duplicateOf: string | null;
  tested: boolean;
  rawP: number | null;
};

export type Report = {
  kind: "illustration";
  disclaimer: string;
  nAdmissions: number;
  nBoot: number;
  seed: number;
  design: {
    af_term: { N: number; n: number; weight: number };
    no_af_term: { N: number; n: number; weight: number };
    weightSum: number;
  };
  hedgedExcluded: number;
  developmentAgreement: false;
  noninferiority: null;
  contamination: {
    charted: ProportionResult;
    confirmedPresent: ProportionResult;
    hedgedAsYes: ProportionResult;
    /** Secondary. Reported, and not a member of either multiplicity family. */
    codes: ProportionResult;
  };
  primaryContrast: Contrast;
  methods: MethodRow[];
  hedgedAsYes: MethodRow[];
  completeCase: MethodRow[];
  sepsis3: MethodRow[];
  estimation: Contrast[];
  families: { primary: FamilyRow[]; supplementary: FamilyRow[] };
  sepsis3Counts: { inDomain: number; used: number };
  safeguards: string[];
};

type Policy = "exclude_hedged" | "hedged_as_yes";
type MissingRule = "as_negative" | "complete_case";

type ArmScore = {
  analysed: Float64Array;
  nAnalysed: number;
  counts: { tp: number; fp: number; fn: number; tn: number };
  byStratum: MethodRow["byStratum"];
  precision: Interval;
  recall: Interval;
  f1: Interval;
  f1Series: RatioSeries;
};

type BuiltContrast = Contrast & { diff: Float64Array; ok: Uint8Array };

function countOk(ok: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < ok.length; i++) if (ok[i]) n++;
  return n;
}

function masksEqual(a: Float64Array, b: Float64Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function maskAnd(a: Float64Array, b: Float64Array): Float64Array {
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] && b[i] ? 1 : 0;
  return out;
}

function summarize(
  kind: "proportion" | "f1" | "difference",
  point: number | null,
  series: RatioSeries,
  nBoot: number,
  k?: number,
  n?: number,
): Interval {
  const undefinedReplicates = nBoot - countOk(series.ok);
  let lo: number | null = null;
  let hi: number | null = null;
  if (point !== null && undefinedReplicates < UNDEFINED_LIMIT && undefinedReplicates < nBoot) {
    const vals: number[] = [];
    for (let i = 0; i < nBoot; i++) if (series.ok[i]) vals.push(series.values[i]!);
    const ci = percentileCi(vals);
    if (ci) {
      lo = ci.lo;
      hi = ci.hi;
    }
  }
  let display: string;
  if (point === null || Number.isNaN(point)) display = "not estimable";
  else if (lo === null || hi === null) display = `${point.toFixed(3)}, interval not reported`;
  else display = displayInterval(kind, point, lo, hi, k, n).text;
  return { point, lo, hi, undefinedReplicates, display };
}

function testP(series: RatioSeries, nBoot: number): number | null {
  if (nBoot - countOk(series.ok) >= UNDEFINED_LIMIT) return null;
  return bootstrapP(series.values, series.ok);
}

function stratumCounts(
  strata: readonly StratumId[],
  gold: Float64Array,
  pred: Float64Array,
  analysed: Float64Array,
): MethodRow["byStratum"] {
  const empty = () => ({ tp: 0, fp: 0, fn: 0, tn: 0 });
  const out: MethodRow["byStratum"] = { af_term: empty(), no_af_term: empty() };
  for (let i = 0; i < gold.length; i++) {
    if (!analysed[i]) continue;
    const bin = out[strata[i]!]!;
    const g = gold[i] === 1;
    const p = pred[i] === 1;
    if (g && p) bin.tp++;
    else if (!g && p) bin.fp++;
    else if (g && !p) bin.fn++;
    else bin.tn++;
  }
  return out;
}

function scoreArm(
  strata: readonly StratumId[],
  gold: Float64Array,
  pred: Float64Array,
  analysed: Float64Array,
  weight: Float64Array,
  C: Uint8Array,
  nBoot: number,
): ArmScore {
  const counts = unweightedCounts(gold, pred, analysed);
  const tpC = contribution(weight, analysed, indicator(gold, pred, "tp"));
  const fpC = contribution(weight, analysed, indicator(gold, pred, "fp"));
  const fnC = contribution(weight, analysed, indicator(gold, pred, "fn"));
  const tp = replicateSums(C, nBoot, gold.length, tpC);
  const fp = replicateSums(C, nBoot, gold.length, fpC);
  const fn = replicateSums(C, nBoot, gold.length, fnC);
  const tp0 = fullSum(tpC);
  const fp0 = fullSum(fpC);
  const fn0 = fullSum(fnC);
  const precisionSeries = ratioSeries(tp, tp.map((v, i) => v + fp[i]!));
  const recallSeries = ratioSeries(tp, tp.map((v, i) => v + fn[i]!));
  const f1 = f1Series(tp, fp, fn);
  return {
    analysed,
    nAnalysed: counts.tp + counts.fp + counts.fn + counts.tn,
    counts,
    byStratum: stratumCounts(strata, gold, pred, analysed),
    precision: summarize("proportion", ratioPoint(tp0, tp0 + fp0), precisionSeries, nBoot, counts.tp, counts.tp + counts.fp),
    recall: summarize("proportion", ratioPoint(tp0, tp0 + fn0), recallSeries, nBoot, counts.tp, counts.tp + counts.fn),
    f1: summarize("f1", f1Point(tp0, fp0, fn0), f1, nBoot),
    f1Series: f1,
  };
}

function contrastOf(
  id: string,
  label: string,
  role: Contrast["role"],
  left: ArmScore,
  right: ArmScore,
  nBoot: number,
  rescore: () => { left: ArmScore; right: ArmScore },
): BuiltContrast {
  let a = left;
  let b = right;
  if (!masksEqual(left.analysed, right.analysed)) {
    const again = rescore();
    a = again.left;
    b = again.right;
  }
  const diff = new Float64Array(nBoot);
  const ok = new Uint8Array(nBoot);
  for (let i = 0; i < nBoot; i++) {
    if (a.f1Series.ok[i] && b.f1Series.ok[i]) {
      ok[i] = 1;
      diff[i] = a.f1Series.values[i]! - b.f1Series.values[i]!;
    }
  }
  const series = { values: diff, ok };
  const point = a.f1.point !== null && b.f1.point !== null ? a.f1.point - b.f1.point : null;
  const interval = summarize("difference", point, series, nBoot);
  return {
    id,
    label,
    role,
    point: interval.point,
    lo: interval.lo,
    hi: interval.hi,
    undefinedReplicates: interval.undefinedReplicates,
    display: interval.display,
    p: point === null ? null : testP(series, nBoot),
    diff,
    ok,
  };
}

function proportion(
  label: string,
  domain: Float64Array,
  event: Float64Array,
  weight: Float64Array,
  C: Uint8Array,
  nBoot: number,
): ProportionResult & { series: RatioSeries } {
  let k = 0;
  let n = 0;
  const numC = new Float64Array(domain.length);
  const denC = new Float64Array(domain.length);
  for (let i = 0; i < domain.length; i++) {
    if (!domain[i]) continue;
    n++;
    denC[i] = weight[i]!;
    if (event[i]) {
      k++;
      numC[i] = weight[i]!;
    }
  }
  const num = replicateSums(C, nBoot, domain.length, numC);
  const den = replicateSums(C, nBoot, domain.length, denC);
  const series = ratioSeries(num, den);
  const point = ratioPoint(fullSum(numC), fullSum(denC));
  return {
    label,
    unweighted: { k, n },
    weighted: summarize("proportion", point, series, nBoot, k, n),
    series,
  };
}

function published(result: ProportionResult & { series: RatioSeries }): ProportionResult {
  return { label: result.label, unweighted: result.unweighted, weighted: result.weighted };
}

function rowsFrom(
  items: BuiltContrast[],
  adjusted: FamilyOutput[],
): FamilyRow[] {
  const byId = new Map(adjusted.map((row) => [row.id, row]));
  return items.map((item) => {
    const got = byId.get(item.id)!;
    return {
      id: item.id,
      label: item.label,
      pInFamily: got.pInFamily,
      qBh: got.qBh,
      qBy: got.qBy,
      duplicateOf: got.duplicateOf,
      tested: got.tested,
      rawP: item.p,
    };
  });
}

function designView(design: Design) {
  const af = design.strata.af_term;
  const no = design.strata.no_af_term;
  return {
    af_term: { N: af.N, n: af.n, weight: weightOf(design, "af_term") },
    no_af_term: { N: no.N, n: no.n, weight: weightOf(design, "no_af_term") },
    weightSum: af.N + no.N,
  };
}

export function runAnalysis(options: {
  rows: Admission[];
  design?: Design;
  nBoot?: number;
  seed?: number;
}): Report {
  const design = options.design ?? ILLUSTRATION_DESIGN;
  const nBoot = options.nBoot ?? N_BOOT;
  const seed = options.seed ?? BOOT_SEED;
  const rows = options.rows;
  const n = rows.length;
  if (design.strata.af_term.n + design.strata.no_af_term.n !== n) {
    throw new Error("Sampled stratum sizes do not add up to the admission list");
  }
  const strata = rows.map((r) => r.stratum);
  const counted = { af_term: 0, no_af_term: 0 };
  for (const s of strata) counted[s]++;
  if (counted.af_term !== design.strata.af_term.n || counted.no_af_term !== design.strata.no_af_term.n) {
    throw new Error("The admission list does not match the draw-time stratum sizes");
  }

  const weight = new Float64Array(n);
  for (let i = 0; i < n; i++) weight[i] = weightOf(design, strata[i]!);
  const C = replicateCounts(n, stratumGroups(strata, rows.map((_, i) => i)), nBoot, seed);

  const present = rows.map((r) => r.refPresent);
  const history = rows.map((r) => r.refHistory);
  const primaryRef = referenceVectors(present, history, "exclude_hedged");
  const sensitivityRef = referenceVectors(present, history, "hedged_as_yes");
  const inSepsis3 = new Float64Array(n);
  let sepsisDomain = 0;
  let hedgedExcluded = 0;
  for (let i = 0; i < n; i++) {
    if (rows[i]!.inSepsis3) {
      inSepsis3[i] = 1;
      sepsisDomain++;
    }
    if (!primaryRef.keep[i]) hedgedExcluded++;
  }

  const predOf = (id: MethodId, policy: Policy, rule: MissingRule) => {
    const keep = policy === "exclude_hedged" ? primaryRef.keep : sensitivityRef.keep;
    const flagsP: Flag[] = [];
    const flagsH: Flag[] = [];
    const missing: boolean[] = [];
    for (const row of rows) {
      const pred = row.preds[id];
      flagsP.push(pred.present);
      flagsH.push(pred.history);
      missing.push(pred.missing);
    }
    return predictionVector(flagsP, flagsH, missing, rule, keep);
  };

  const scoreAll = (policy: Policy, rule: MissingRule, domain: "test" | "sepsis3") => {
    const gold = policy === "exclude_hedged" ? primaryRef.gold : sensitivityRef.gold;
    const out = {} as Record<MethodId, ArmScore>;
    for (const id of METHOD_IDS) {
      const pred = predOf(id, policy, rule);
      let analysed = pred.analysed;
      if (domain === "sepsis3") analysed = maskAnd(analysed, inSepsis3);
      out[id] = scoreArm(strata, gold, pred.pred, analysed, weight, C, nBoot);
    }
    const anchor = out[COMPARATOR]!.analysed;
    if (rule === "as_negative") {
      for (const id of METHOD_IDS) {
        if (!masksEqual(out[id]!.analysed, anchor)) {
          throw new Error(`${id} is not scored on the same admissions as diagnosis codes`);
        }
      }
    }
    return out;
  };

  const main = scoreAll("exclude_hedged", "as_negative", "test");
  const hedged = scoreAll("hedged_as_yes", "as_negative", "test");
  const complete = scoreAll("exclude_hedged", "complete_case", "test");
  const sepsis = scoreAll("exclude_hedged", "as_negative", "sepsis3");

  const versus = (
    table: Record<MethodId, ArmScore>,
    id: MethodId,
    other: MethodId,
    contrastId: string,
    label: string,
    role: Contrast["role"],
    policy: Policy,
    rule: MissingRule,
    domain: "test" | "sepsis3",
  ): BuiltContrast =>
    contrastOf(contrastId, label, role, table[id]!, table[other]!, nBoot, () => {
      const gold = policy === "exclude_hedged" ? primaryRef.gold : sensitivityRef.gold;
      const leftPred = predOf(id, policy, rule);
      const rightPred = predOf(other, policy, rule);
      let analysed = maskAnd(leftPred.analysed, rightPred.analysed);
      if (domain === "sepsis3") analysed = maskAnd(analysed, inSepsis3);
      return {
        left: scoreArm(strata, gold, leftPred.pred, analysed, weight, C, nBoot),
        right: scoreArm(strata, gold, rightPred.pred, analysed, weight, C, nBoot),
      };
    });

  const methodRows = (
    table: Record<MethodId, ArmScore>,
    policy: Policy,
    rule: MissingRule,
    domain: "test" | "sepsis3",
    prefix: string,
  ): { rows: MethodRow[]; contrasts: BuiltContrast[] } => {
    const contrasts: BuiltContrast[] = [];
    const built: MethodRow[] = METHOD_IDS.map((id) => {
      const arm = table[id]!;
      let versusCodes: Contrast | null = null;
      if (id !== COMPARATOR) {
        const role: Contrast["role"] =
          prefix === "main" && id === PRIMARY_READER ? "primary" : "supplementary";
        const made = versus(
          table,
          id,
          COMPARATOR,
          `${prefix}.${id}-codes`,
          `${METHOD_LABEL[id]} minus ${METHOD_LABEL[COMPARATOR]}`,
          role,
          policy,
          rule,
          domain,
        );
        contrasts.push(made);
        versusCodes = made;
      }
      return {
        id,
        label: METHOD_LABEL[id],
        nAnalysed: arm.nAnalysed,
        tp: arm.counts.tp,
        fp: arm.counts.fp,
        fn: arm.counts.fn,
        tn: arm.counts.tn,
        byStratum: arm.byStratum,
        precision: arm.precision,
        recall: arm.recall,
        f1: arm.f1,
        versusCodes,
      };
    });
    return { rows: built, contrasts };
  };

  const mainTable = methodRows(main, "exclude_hedged", "as_negative", "test", "main");
  const hedgedTable = methodRows(hedged, "hedged_as_yes", "as_negative", "test", "hedged");
  const completeTable = methodRows(complete, "exclude_hedged", "complete_case", "test", "complete");
  const sepsisTable = methodRows(sepsis, "exclude_hedged", "as_negative", "sepsis3", "sepsis3");

  const estimation = (["sentence", "rule"] as const).map((id) =>
    versus(
      main,
      PRIMARY_READER,
      id,
      `estimate.retrieval-${id}`,
      `${METHOD_LABEL.retrieval} minus ${METHOD_LABEL[id]}`,
      "estimation",
      "exclude_hedged",
      "as_negative",
      "test",
    ),
  );

  const chartedPositive = new Float64Array(n);
  const codesPositive = new Float64Array(n);
  const historyYes = new Float64Array(n);
  const historyYesOrHedged = new Float64Array(n);
  const confirmed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const row = rows[i]!;
    if (row.preds.charted.present === "1" && !row.preds.charted.missing) chartedPositive[i] = 1;
    if (row.preds.codes.present === "1" && !row.preds.codes.missing) codesPositive[i] = 1;
    if (row.refHistory === "1") historyYes[i] = 1;
    if (row.refHistory === "1" || row.refHistory === "hedged") historyYesOrHedged[i] = 1;
    if (primaryRef.keep[i] && chartedPositive[i] && row.refPresent === "1") confirmed[i] = 1;
  }
  const primaryDomain = maskAnd(chartedPositive, primaryRef.keep);
  const chartedProp = proportion(
    "Charted rhythm, hedged reference labels excluded",
    primaryDomain,
    historyYes,
    weight,
    C,
    nBoot,
  );
  const confirmedProp = proportion(
    "Charted rhythm and reference AF present, hedged labels excluded",
    confirmed,
    historyYes,
    weight,
    C,
    nBoot,
  );
  const hedgedProp = proportion(
    "Charted rhythm, hedged history counted as prior AF",
    chartedPositive,
    historyYesOrHedged,
    weight,
    C,
    nBoot,
  );

  const codesProp = proportion(
    "Diagnosis codes, hedged reference labels excluded",
    maskAnd(codesPositive, primaryRef.keep),
    historyYes,
    weight,
    C,
    nBoot,
  );

  const contaminationContrast: BuiltContrast = {
    id: "contamination.charted",
    label: "Contamination among charted rhythm",
    role: "primary",
    point: chartedProp.weighted.point,
    lo: chartedProp.weighted.lo,
    hi: chartedProp.weighted.hi,
    undefinedReplicates: chartedProp.weighted.undefinedReplicates,
    display: chartedProp.weighted.display,
    p: chartedProp.weighted.point === null ? null : testP(chartedProp.series, nBoot),
    diff: chartedProp.series.values,
    ok: chartedProp.series.ok,
  };

  const primaryContrast = mainTable.contrasts.find((c) => c.id === "main.retrieval-codes");
  if (!primaryContrast) throw new Error("The primary retrieval-versus-codes contrast was not built");
  const primaryFamily = adjustFamily([
    { id: contaminationContrast.id, p: contaminationContrast.p, diff: contaminationContrast.diff, ok: contaminationContrast.ok },
    { id: primaryContrast.id, p: primaryContrast.p, diff: primaryContrast.diff, ok: primaryContrast.ok },
  ]);

  const supplementaryItems = [
    ...mainTable.contrasts.filter((c) => c.id !== primaryContrast.id),
    ...estimation,
    ...hedgedTable.contrasts,
    ...completeTable.contrasts,
    ...sepsisTable.contrasts,
  ];
  const supplementaryFamily = adjustFamily(
    supplementaryItems.map((c) => ({ id: c.id, p: c.p, diff: c.diff, ok: c.ok })),
  );

  const dropVectors = (c: BuiltContrast): Contrast => {
    const { diff: _d, ok: _o, ...rest } = c;
    return rest;
  };

  let sepsisUsed = 0;
  for (let i = 0; i < n; i++) if (sepsis[COMPARATOR]!.analysed[i]) sepsisUsed++;

  return {
    kind: "illustration",
    disclaimer:
      "Synthetic 150-admission illustration of the estimators. These are not MIMIC-IV counts and not study results.",
    nAdmissions: n,
    nBoot,
    seed,
    design: designView(design),
    hedgedExcluded,
    developmentAgreement: false,
    noninferiority: null,
    contamination: {
      charted: published(chartedProp),
      confirmedPresent: published(confirmedProp),
      hedgedAsYes: published(hedgedProp),
      codes: published(codesProp),
    },
    primaryContrast: dropVectors(primaryContrast),
    methods: mainTable.rows.map((row) => ({ ...row, versusCodes: row.versusCodes ? dropVectors(row.versusCodes as BuiltContrast) : null })),
    hedgedAsYes: hedgedTable.rows.map((row) => ({
      ...row,
      versusCodes: row.versusCodes ? dropVectors(row.versusCodes as BuiltContrast) : null,
    })),
    completeCase: completeTable.rows.map((row) => ({
      ...row,
      versusCodes: row.versusCodes ? dropVectors(row.versusCodes as BuiltContrast) : null,
    })),
    sepsis3: sepsisTable.rows.map((row) => ({
      ...row,
      versusCodes: row.versusCodes ? dropVectors(row.versusCodes as BuiltContrast) : null,
    })),
    estimation: estimation.map(dropVectors),
    families: {
      primary: rowsFrom([contaminationContrast, primaryContrast], primaryFamily),
      supplementary: rowsFrom(supplementaryItems, supplementaryFamily),
    },
    sepsis3Counts: { inDomain: sepsisDomain, used: sepsisUsed },
    safeguards: [
      "Draw-time weights stay in place when a hedged reference label is set aside.",
      "A missing prediction counts as not new-onset in the main analysis, so every method uses the same admissions. The complete-case analysis drops those admissions.",
      "A hedged prediction is not new-onset.",
      "F1 is 2TP / (2TP + FP + FN). It is 0 when the method flags nobody and a reference positive remains. It is not estimable when TP, FP, and FN are all 0.",
      "One shared bootstrap draws inside the two draw-time strata. The same draws are used for every method.",
      "A contrast that is not estimable, or whose interval is not reported, stays in its family with p = 1.",
      "Two contrasts are one test only when every replicate difference and every undefined replicate match. Identity uses those vectors, not a rounded interval.",
      "The primary family is the charted-rhythm contamination proportion and the retrieval-minus-codes F1 difference. Every other contrast is supplementary.",
      "Retrieval versus the sentence model, and versus the rule-based reader, is an interval only. There is no non-inferiority pass or fail.",
      "Agreement is not estimated on the development set.",
      "The overlap with a clinical sepsis definition repeats the test-set estimates. It does not hide a small count, and a missing flag is not filled in as no.",
      "A blank reference flag is rejected. A correction changes only the cell it names. An uncertain category is migrated only when the flags are already an uncertain pattern.",
    ],
  };
}

export function runIllustration(): Report {
  const rows = generateIllustration();
  assertIllustration(rows);
  return runAnalysis({ rows, design: ILLUSTRATION_DESIGN, nBoot: N_BOOT, seed: BOOT_SEED });
}
