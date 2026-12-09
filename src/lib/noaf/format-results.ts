/** Plain-text dump of every estimate. Same figures as the page. */

import type { Contrast, MethodRow, ProportionResult, Report } from "./analyse.ts";
import { zipStore } from "./zip-store.ts";

function fmtP(p: number | null): string {
  if (p === null || Number.isNaN(p)) return "—";
  if (p < 0.001) return "<0.001";
  return p.toFixed(3);
}

function num(value: number | null): string {
  if (value === null || Number.isNaN(value)) return "—";
  return String(value);
}

function proportion(lines: string[], title: string, result: ProportionResult) {
  lines.push(
    title,
    `  ${result.label}`,
    `  Unweighted: ${result.unweighted.k} / ${result.unweighted.n}`,
    `  Weighted: ${result.weighted.display}`,
    `  Point: ${num(result.weighted.point)}`,
    `  Interval: ${num(result.weighted.lo)} to ${num(result.weighted.hi)}`,
    `  Undefined replicates: ${result.weighted.undefinedReplicates}`,
    "",
  );
}

function methodTable(lines: string[], title: string, rows: MethodRow[], note?: string) {
  lines.push(title);
  if (note) lines.push(note);
  lines.push(
    ["method", "n", "TP", "FP", "FN", "TN", "AF-term TP/FP/FN/TN", "no-AF-term TP/FP/FN/TN", "precision", "recall", "F1", "versus codes", "p"].join("\t"),
  );
  for (const row of rows) {
    const af = row.byStratum.af_term;
    const no = row.byStratum.no_af_term;
    const versus = row.versusCodes;
    lines.push(
      [
        row.label,
        row.nAnalysed,
        row.tp,
        row.fp,
        row.fn,
        row.tn,
        `${af.tp}/${af.fp}/${af.fn}/${af.tn}`,
        `${no.tp}/${no.fp}/${no.fn}/${no.tn}`,
        row.precision.display,
        row.recall.display,
        row.f1.display,
        versus ? versus.display : "",
        versus ? fmtP(versus.p) : "",
      ].join("\t"),
    );
  }
  lines.push("");
}

function contrast(lines: string[], item: Contrast) {
  lines.push(`  ${item.label} (${item.id})`);
  lines.push(`  Role: ${item.role}`);
  lines.push(`  ${item.display}`);
  lines.push(
    `  Point: ${num(item.point)}  Interval: ${num(item.lo)} to ${num(item.hi)}  Undefined replicates: ${item.undefinedReplicates}  p: ${fmtP(item.p)}`,
  );
}

/** Every count, interval, and multiplicity row, tab-separated where it is a table. */
export function formatResults(report: Report): string {
  const lines: string[] = [
    "NEW-ONSET ATRIAL FIBRILLATION IN SEPSIS",
    "Synthetic illustration of the rewritten analysis plan",
    "",
    report.disclaimer,
    "",
    `Admissions: ${report.nAdmissions}`,
    `Bootstrap replicates: ${report.nBoot}`,
    `Bootstrap seed: ${report.seed}`,
    `Development-set agreement estimated: ${report.developmentAgreement}`,
    `Non-inferiority verdict: ${report.noninferiority === null ? "none" : String(report.noninferiority)}`,
    `Hedged reference labels excluded from the primary analysis: ${report.hedgedExcluded}`,
    "",
    "DRAW-TIME WEIGHTS",
    `AF-term stratum: N=${report.design.af_term.N}  n=${report.design.af_term.n}  weight=${report.design.af_term.weight}`,
    `No-AF-term stratum: N=${report.design.no_af_term.N}  n=${report.design.no_af_term.n}  weight=${report.design.no_af_term.weight}`,
    `Weight sum (sampling frame): ${report.design.weightSum}`,
    "",
    "These weights are the illustration frame, not the study cohort.",
    "",
    "CONTAMINATION",
  ];
  proportion(lines, "Primary — charted rhythm", report.contamination.charted);
  proportion(lines, "Secondary — charted and reference-present", report.contamination.confirmedPresent);
  proportion(lines, "Sensitivity — hedged history counted as prior AF", report.contamination.hedgedAsYes);
  proportion(lines, "Secondary — diagnosis codes", report.contamination.codes);
  lines.push("PRIMARY CONTRAST");
  contrast(lines, report.primaryContrast);
  lines.push("");
  methodTable(lines, "MAIN AGREEMENT (missing prediction counts as not new-onset; hedged reference labels excluded)", report.methods);
  methodTable(
    lines,
    "HEDGED-AS-YES SENSITIVITY",
    report.hedgedAsYes,
    "A hedged flag counts as yes. A hedged history is known AF, not new-onset. Weights are not rebuilt.",
  );
  methodTable(
    lines,
    "COMPLETE-CASE SENSITIVITY",
    report.completeCase,
    "Each method's own F1 uses only admissions that method scored. A paired difference uses the intersection.",
  );
  methodTable(
    lines,
    "SEPSIS-3 OVERLAP",
    report.sepsis3,
    `In the overlap: ${report.sepsis3Counts.inDomain}. Used after hedged exclusion: ${report.sepsis3Counts.used}. Original weights. Estimates are shown.`,
  );
  lines.push("ESTIMATION CONTRASTS (not a non-inferiority test)");
  for (const item of report.estimation) contrast(lines, item);
  lines.push("");
  for (const [title, rows] of [
    ["PRIMARY FAMILY", report.families.primary],
    ["SUPPLEMENTARY FAMILY", report.families.supplementary],
  ] as const) {
    lines.push(title);
    lines.push(["id", "label", "tested", "duplicate of", "raw p", "p in family", "BH q", "BY q"].join("\t"));
    for (const row of rows) {
      lines.push(
        [row.id, row.label, row.tested ? "yes" : "no", row.duplicateOf ?? "", fmtP(row.rawP), fmtP(row.pInFamily), fmtP(row.qBh), fmtP(row.qBy)].join("\t"),
      );
    }
    lines.push("");
  }
  lines.push("SAFEGUARDS");
  report.safeguards.forEach((item, index) => lines.push(`${index + 1}. ${item}`));
  lines.push("");
  return lines.join("\n");
}

const README = `New-onset atrial fibrillation in sepsis
Synthetic illustration of the rewritten analysis plan

results.txt  — every estimate, count, interval, and multiplicity row
report.json  — the same figures as structured data

These figures are not MIMIC-IV counts and not study results.
The sampling frame is the illustration frame (1,800 / 96 and 4,400 / 54), not the study cohort.
`;

/** Zip of the plain-text tables and the JSON report. Built in the browser. */
export function outputArchive(report: Report): Uint8Array {
  const encode = new TextEncoder();
  return zipStore([
    { name: "README.txt", bytes: encode.encode(README) },
    { name: "results.txt", bytes: encode.encode(formatResults(report)) },
    { name: "report.json", bytes: encode.encode(JSON.stringify(report, null, 2)) },
  ]);
}
