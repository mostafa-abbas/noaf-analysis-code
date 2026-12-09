/** Percentile intervals, bootstrap p-values, BH, BY, and identical-result grouping. */

import { clopperPearson } from "./binomial.ts";

const TIE = 1e-12;

export function percentile(sortedAsc: readonly number[], p: number): number {
  if (sortedAsc.length === 0) return Number.NaN;
  if (sortedAsc.length === 1) return sortedAsc[0]!;
  const idx = (p / 100) * (sortedAsc.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo]!;
  const w = idx - lo;
  return sortedAsc[lo]! * (1 - w) + sortedAsc[hi]! * w;
}

export function percentileCi(values: readonly number[]): { lo: number; hi: number } | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { lo: percentile(sorted, 2.5), hi: percentile(sorted, 97.5) };
}

/**
 * p = min(1, 2 (k+1) / (B+1)).
 * k is the smaller tail. A difference of 0 is counted in both tails.
 * Returns null when no replicate is defined.
 */
export function bootstrapP(diff: ArrayLike<number>, ok: ArrayLike<number>): number | null {
  let lower = 0;
  let upper = 0;
  let b = 0;
  for (let i = 0; i < ok.length; i++) {
    if (!ok[i]) continue;
    b++;
    const d = Math.abs(diff[i]!) <= TIE ? 0 : diff[i]!;
    if (d <= 0) lower++;
    if (d >= 0) upper++;
  }
  if (b === 0) return null;
  const k = Math.min(lower, upper);
  return Math.min(1, (2 * (k + 1)) / (b + 1));
}

export function harmonic(m: number): number {
  let s = 0;
  for (let i = 1; i <= m; i++) s += 1 / i;
  return s;
}

/** Benjamini–Hochberg step-up. Ties keep input order. */
export function bhAdjust(pvals: readonly number[]): number[] {
  return stepUp(pvals, (p, rank, m) => (m * p) / rank);
}

/** Benjamini–Yekutieli, c(m) = sum 1/i. Same step-up, same families. */
export function byAdjust(pvals: readonly number[]): number[] {
  const m = pvals.length;
  const c = harmonic(m);
  return stepUp(pvals, (p, rank) => (m * c * p) / rank);
}

function stepUp(pvals: readonly number[], raw: (p: number, rank: number, m: number) => number): number[] {
  const m = pvals.length;
  const order = pvals.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p || a.i - b.i);
  const q = new Array<number>(m).fill(1);
  let running = 1;
  for (let rank = m; rank >= 1; rank--) {
    const i = order[rank - 1]!.i;
    running = Math.min(running, raw(order[rank - 1]!.p, rank, m));
    q[i] = Math.min(1, running);
  }
  return q;
}

export function sameReplicates(
  a: ArrayLike<number>,
  aOk: ArrayLike<number>,
  b: ArrayLike<number>,
  bOk: ArrayLike<number>,
): boolean {
  if (aOk.length !== bOk.length || a.length !== b.length) return false;
  for (let i = 0; i < aOk.length; i++) {
    if (Boolean(aOk[i]) !== Boolean(bOk[i])) return false;
    if (!aOk[i]) continue;
    const da = Math.abs(a[i]!) <= TIE ? 0 : a[i]!;
    const db = Math.abs(b[i]!) <= TIE ? 0 : b[i]!;
    if (Math.abs(da - db) > TIE) return false;
  }
  return true;
}

export type FamilyInput = {
  id: string;
  /** Null when the contrast itself is not estimable. */
  p: number | null;
  diff: ArrayLike<number>;
  ok: ArrayLike<number>;
};

export type FamilyOutput = {
  id: string;
  /** Value used inside BH/BY. Not estimable → 1, so the family size stays put. */
  pInFamily: number;
  qBh: number;
  qBy: number;
  duplicateOf: string | null;
  tested: boolean;
};

/**
 * Identical replicate differences (and the same undefined replicates) are one test.
 * Identity is the vectors themselves, not a rounded interval.
 * A contrast that is not estimable stays in the family with p = 1.
 */
export function adjustFamily(items: readonly FamilyInput[]): FamilyOutput[] {
  const duplicateOf = new Array<string | null>(items.length).fill(null);
  const repIndex: number[] = [];
  for (let i = 0; i < items.length; i++) {
    let rep = -1;
    for (const j of repIndex) {
      const a = items[i]!;
      const b = items[j]!;
      if (sameReplicates(a.diff, a.ok, b.diff, b.ok)) {
        rep = j;
        break;
      }
    }
    if (rep === -1) repIndex.push(i);
    else duplicateOf[i] = items[rep]!.id;
  }
  const pUsed = repIndex.map((i) => (items[i]!.p === null ? 1 : items[i]!.p!));
  const qBh = bhAdjust(pUsed);
  const qBy = byAdjust(pUsed);
  const byRep = new Map<number, { qBh: number; qBy: number; pInFamily: number }>();
  repIndex.forEach((idx, k) => {
    byRep.set(idx, { qBh: qBh[k]!, qBy: qBy[k]!, pInFamily: pUsed[k]! });
  });
  const repById = new Map<string, number>();
  for (const i of repIndex) repById.set(items[i]!.id, i);

  return items.map((item, i) => {
    const source = duplicateOf[i] === null ? i : repById.get(duplicateOf[i]!)!;
    const got = byRep.get(source)!;
    return {
      id: item.id,
      pInFamily: got.pInFamily,
      qBh: got.qBh,
      qBy: got.qBy,
      duplicateOf: duplicateOf[i]!,
      tested: duplicateOf[i] === null,
    };
  });
}

export function zeroWidth(lo: number | null, hi: number | null, decimals = 3): boolean {
  if (lo === null || hi === null || Number.isNaN(lo) || Number.isNaN(hi)) return false;
  return lo.toFixed(decimals) === hi.toFixed(decimals);
}

export function displayInterval(
  kind: "proportion" | "f1" | "difference",
  point: number | null,
  lo: number | null,
  hi: number | null,
  k?: number,
  n?: number,
): { text: string; rule: string | null } {
  const f = (x: number) => x.toFixed(3);
  if (point === null || Number.isNaN(point)) return { text: "not estimable", rule: null };
  if (lo === null || hi === null || Number.isNaN(lo) || Number.isNaN(hi)) {
    return { text: `${f(point)}, not estimable`, rule: null };
  }
  if (!zeroWidth(lo, hi, 3)) {
    return { text: `${f(point)} [${f(lo)}, ${f(hi)}]`, rule: null };
  }
  if (kind === "proportion") {
    if (!n) return { text: `${f(point)} (not estimable)`, rule: "zero-width proportion" };
    const [clo, chi] = clopperPearson(k ?? 0, n);
    return {
      text: `${f(point)} [${f(clo)}, ${f(chi)}] (exact, unweighted)`,
      rule: "zero-width proportion",
    };
  }
  return { text: `${f(point)}, not estimable`, rule: "zero-width" };
}
