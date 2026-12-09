/** Shared within-stratum replicate matrix and weighted new-onset counts. */

import { mulberry32, randInt } from "./rng.ts";
import {
  isHedgedReference,
  isNewOnset,
  recodeHedgedAsYes,
  type Flag,
} from "./flags.ts";

export const N_BOOT = 10_000;
export const BOOT_SEED = 42;

export type StratumId = "af_term" | "no_af_term";

export type Design = {
  strata: Record<StratumId, { N: number; n: number }>;
};

export function weightOf(design: Design, stratum: StratumId): number {
  const s = design.strata[stratum];
  if (s.n <= 0) throw new Error(`Stratum ${stratum} has no sampled admissions`);
  return s.N / s.n;
}

export function weightSum(design: Design): number {
  return design.strata.af_term.N + design.strata.no_af_term.N;
}

/** Draw n_h with replacement inside each stratum. One matrix for every method. */
export function replicateCounts(
  n: number,
  groups: readonly (readonly number[])[],
  nBoot: number,
  seed: number,
): Uint8Array {
  for (const g of groups) {
    if (g.length > 255) throw new Error("Stratum sample exceeds the count width");
  }
  const C = new Uint8Array(nBoot * n);
  const rand = mulberry32(seed);
  for (let b = 0; b < nBoot; b++) {
    const row = b * n;
    for (const indices of groups) {
      const m = indices.length;
      if (m === 0) continue;
      for (let k = 0; k < m; k++) {
        C[row + indices[randInt(rand, m)]!]!++;
      }
    }
  }
  return C;
}

export type ArmVectors = {
  /** 1 when the admission is inside the estimand. Hedged exclusions are 0. */
  keep: Float64Array;
  gold: Float64Array;
  pred: Float64Array;
  weight: Float64Array;
};

export function referenceVectors(
  present: readonly Flag[],
  history: readonly Flag[],
  policy: "exclude_hedged" | "hedged_as_yes",
): { gold: Float64Array; keep: Float64Array } {
  const n = present.length;
  const gold = new Float64Array(n);
  const keep = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (policy === "exclude_hedged") {
      if (isHedgedReference(present[i]!, history[i]!)) {
        keep[i] = 0;
        continue;
      }
      keep[i] = 1;
      gold[i] = isNewOnset(present[i]!, history[i]!) ? 1 : 0;
    } else {
      keep[i] = 1;
      const recoded = recodeHedgedAsYes(present[i]!, history[i]!);
      gold[i] = isNewOnset(recoded.present, recoded.history) ? 1 : 0;
    }
  }
  return { gold, keep };
}

/**
 * A hedged prediction is not new-onset.
 * Primary analysis: a missing prediction counts as not new-onset, and the admission stays.
 * Complete case: a missing prediction is outside that method's analysed set.
 */
export function predictionVector(
  present: readonly Flag[],
  history: readonly Flag[],
  missing: readonly boolean[],
  rule: "as_negative" | "complete_case",
  keep: Float64Array,
): { pred: Float64Array; analysed: Float64Array } {
  const n = present.length;
  const pred = new Float64Array(n);
  const analysed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!keep[i]) {
      analysed[i] = 0;
      continue;
    }
    if (missing[i]) {
      if (rule === "complete_case") {
        analysed[i] = 0;
        continue;
      }
      analysed[i] = 1;
      pred[i] = 0;
      continue;
    }
    analysed[i] = 1;
    pred[i] = isNewOnset(present[i]!, history[i]!) ? 1 : 0;
  }
  return { pred, analysed };
}

export type Counts = { tp: number; fp: number; fn: number; tn: number };

export function unweightedCounts(gold: Float64Array, pred: Float64Array, analysed: Float64Array): Counts {
  const c = { tp: 0, fp: 0, fn: 0, tn: 0 };
  for (let i = 0; i < gold.length; i++) {
    if (!analysed[i]) continue;
    const g = gold[i] === 1;
    const p = pred[i] === 1;
    if (g && p) c.tp++;
    else if (!g && p) c.fp++;
    else if (g && !p) c.fn++;
    else c.tn++;
  }
  return c;
}

export function contribution(weight: Float64Array, analysed: Float64Array, indicator: Float64Array): Float64Array {
  const out = new Float64Array(weight.length);
  for (let i = 0; i < weight.length; i++) {
    if (analysed[i]) out[i] = weight[i]! * indicator[i]!;
  }
  return out;
}

export function indicator(gold: Float64Array, pred: Float64Array, kind: "tp" | "fp" | "fn"): Float64Array {
  const out = new Float64Array(gold.length);
  for (let i = 0; i < gold.length; i++) {
    const g = gold[i] === 1;
    const p = pred[i] === 1;
    out[i] = kind === "tp" ? (g && p ? 1 : 0) : kind === "fp" ? (!g && p ? 1 : 0) : g && !p ? 1 : 0;
  }
  return out;
}

export function fullSum(contrib: Float64Array): number {
  let s = 0;
  for (let i = 0; i < contrib.length; i++) s += contrib[i]!;
  return s;
}

export function replicateSums(C: Uint8Array, nBoot: number, n: number, contrib: Float64Array): Float64Array {
  const idx: number[] = [];
  for (let i = 0; i < n; i++) if (contrib[i]) idx.push(i);
  const out = new Float64Array(nBoot);
  const m = idx.length;
  for (let b = 0; b < nBoot; b++) {
    let s = 0;
    const row = b * n;
    for (let k = 0; k < m; k++) {
      const i = idx[k]!;
      s += C[row + i]! * contrib[i]!;
    }
    out[b] = s;
  }
  return out;
}

export type RatioSeries = { values: Float64Array; ok: Uint8Array };

/** F1 = 2TP / (2TP+FP+FN). Undefined only when that denominator is 0. */
export function f1Series(tp: Float64Array, fp: Float64Array, fn: Float64Array): RatioSeries {
  const values = new Float64Array(tp.length);
  const ok = new Uint8Array(tp.length);
  for (let i = 0; i < tp.length; i++) {
    const den = 2 * tp[i]! + fp[i]! + fn[i]!;
    if (den > 0) {
      ok[i] = 1;
      values[i] = (2 * tp[i]!) / den;
    }
  }
  return { values, ok };
}

export function ratioSeries(num: Float64Array, den: Float64Array): RatioSeries {
  const values = new Float64Array(num.length);
  const ok = new Uint8Array(num.length);
  for (let i = 0; i < num.length; i++) {
    if (den[i]! > 0) {
      ok[i] = 1;
      values[i] = num[i]! / den[i]!;
    }
  }
  return { values, ok };
}

export function f1Point(tp: number, fp: number, fn: number): number | null {
  const den = 2 * tp + fp + fn;
  if (den <= 0) return null;
  return (2 * tp) / den;
}

export function ratioPoint(num: number, den: number): number | null {
  if (den <= 0) return null;
  return num / den;
}

/** Indices of `members` inside a population, grouped by stratum, in population order. */
export function stratumGroups(strata: readonly StratumId[], members: readonly number[]): number[][] {
  const groups: Record<StratumId, number[]> = { af_term: [], no_af_term: [] };
  members.forEach((row, i) => {
    groups[strata[row]!]!.push(i);
  });
  return [groups.af_term, groups.no_af_term];
}
