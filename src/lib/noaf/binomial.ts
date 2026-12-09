/**
 * Two-sided Clopper–Pearson 95% interval.
 * The binomial tail is summed in log space. A float `comb(n, k)` is not used.
 */

function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return Number.NEGATIVE_INFINITY;
  const kk = Math.min(k, n - k);
  let s = 0;
  for (let i = 1; i <= kk; i++) s += Math.log(n - kk + i) - Math.log(i);
  return s;
}

function logSumExp(logs: number[]): number {
  let m = Number.NEGATIVE_INFINITY;
  for (const v of logs) if (v > m) m = v;
  if (m === Number.NEGATIVE_INFINITY) return Number.NEGATIVE_INFINITY;
  let s = 0;
  for (const v of logs) s += Math.exp(v - m);
  return m + Math.log(s);
}

function binomPmfLogs(n: number, p: number): number[] {
  const logs = new Array<number>(n + 1);
  if (p <= 0) {
    logs[0] = 0;
    for (let i = 1; i <= n; i++) logs[i] = Number.NEGATIVE_INFINITY;
    return logs;
  }
  if (p >= 1) {
    for (let i = 0; i < n; i++) logs[i] = Number.NEGATIVE_INFINITY;
    logs[n] = 0;
    return logs;
  }
  const lp = Math.log(p);
  const lq = Math.log(1 - p);
  for (let i = 0; i <= n; i++) logs[i] = logChoose(n, i) + i * lp + (n - i) * lq;
  return logs;
}

/** P(X >= k). */
export function binomialSf(k: number, n: number, p: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  const logs = binomPmfLogs(n, p);
  const upper = logSumExp(logs.slice(k));
  const all = logSumExp(logs);
  return Math.exp(upper - all);
}

/** P(X <= k). */
export function binomialCdf(k: number, n: number, p: number): number {
  if (k < 0) return 0;
  if (k >= n) return 1;
  const logs = binomPmfLogs(n, p);
  const lower = logSumExp(logs.slice(0, k + 1));
  const all = logSumExp(logs);
  return Math.exp(lower - all);
}

export function clopperPearson(k: number, n: number, alpha = 0.05): [number, number] {
  if (!Number.isInteger(k) || !Number.isInteger(n) || k < 0 || n < 0 || k > n) {
    throw new Error(`clopperPearson expected 0 <= k <= n integers, got k=${k}, n=${n}`);
  }
  if (n === 0) return [Number.NaN, Number.NaN];
  const half = alpha / 2;
  const lower = k === 0 ? 0 : bisect((p) => binomialSf(k, n, p) < half);
  const upper = k === n ? 1 : bisect((p) => binomialCdf(k, n, p) > half);
  return [lower, upper];
}

function bisect(raiseLower: (p: number) => boolean): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (raiseLower(mid)) lo = mid;
    else hi = mid;
    if (hi - lo < 1e-14) break;
  }
  return (lo + hi) / 2;
}
