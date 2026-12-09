import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import { adjustFamily, sameReplicates } from "./adjust.ts";
import { runAnalysis } from "./analyse.ts";
import { formatResults, outputArchive } from "./format-results.ts";
import { f1Point, predictionVector, referenceVectors } from "./sample.ts";
import { screenAdmission, screenNote } from "./screen.ts";
import { applyFlagCorrection, migrateUncertain, readStoredFlag } from "./labels.ts";
import { assertIllustration, generateIllustration } from "./synthetic.ts";

function assertPlain(value: unknown, path: string): void {
  if (value === null || typeof value !== "object") return;
  if (ArrayBuffer.isView(value)) throw new Error(`typed array at ${path}`);
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertPlain(item, `${path}[${i}]`));
    return;
  }
  for (const [key, item] of Object.entries(value)) assertPlain(item, `${path}.${key}`);
}

describe("screen", () => {
  it("matches any non-blank summary and does not let the last note win", () => {
    assert.equal(screenAdmission(["atrial flutter overnight", "sinus rhythm"]), true);
    assert.equal(screenAdmission(["sinus rhythm", "went into AF"]), true);
    assert.equal(screenAdmission(["", "   ", "sinus rhythm"]), false);
    assert.equal(screenAdmission(["", "patient has AF", ""]), true);
  });

  it("does not apply negation and does not match a blank or a word that merely contains the letters", () => {
    assert.equal(screenNote("no AF"), true);
    assert.equal(screenNote("No atrial fibrillation."), true);
    assert.equal(screenNote("  "), false);
    assert.equal(screenNote("safe afterload"), false);
    assert.equal(screenNote("AF"), true);
    assert.equal(screenNote("sinus"), false);
    assert.equal(screenNote("AF"), true);
  });
});

describe("labels", () => {
  it("rejects a blank and edits only the named cell", () => {
    assert.throws(() => readStoredFlag(""));
    assert.throws(() => readStoredFlag("  "));
    const historyOnly = applyFlagCorrection("", "1", { field: "history", old: "1", new: "0" });
    assert.deepEqual(historyOnly, { present: "", history: "0" });
    const namedBlank = applyFlagCorrection("", "0", { field: "present", old: "", new: "0" });
    assert.deepEqual(namedBlank, { present: "0", history: "0" });
    assert.throws(() => applyFlagCorrection("1", "", { field: "present", old: "", new: "0" }));
  });

  it("migrates an uncertain row only when the flags are already an uncertain pattern", () => {
    assert.throws(() => migrateUncertain("uncertain", "0", "0"));
    const already = migrateUncertain("uncertain", "hedged", "1");
    assert.equal(already.changed, false);
    assert.equal(already.present, "hedged");
    const moved = migrateUncertain("uncertain", "0", "hedged");
    assert.equal(moved.changed, true);
    assert.equal(moved.present, "hedged");
    assert.equal(moved.history, "hedged");
    assert.throws(() => migrateUncertain("present", "1", "0"));
  });
});

describe("estimators", () => {
  it("scores an empty call as F1 0 when a reference positive remains", () => {
    assert.equal(f1Point(0, 0, 4), 0);
    assert.equal(f1Point(0, 0, 0), null);
    assert.equal(f1Point(2, 2, 2), 0.5);
  });

  it("keeps a non-estimable test in the family at p = 1 and collapses only identical vectors", () => {
    const kept = adjustFamily([
      { id: "a", p: null, diff: new Float64Array([0.2, 0.1]), ok: new Uint8Array([1, 1]) },
      { id: "b", p: 0.4, diff: new Float64Array([0.2, 0.4]), ok: new Uint8Array([1, 1]) },
    ]);
    assert.equal(kept.length, 2);
    assert.equal(kept[0]!.pInFamily, 1);
    assert.equal(kept[0]!.tested, true);
    assert.equal(kept[1]!.duplicateOf, null);

    const diff = new Float64Array([0.1, 0.2, 0]);
    const ok = new Uint8Array([1, 1, 1]);
    const collapsed = adjustFamily([
      { id: "main.med_iv-codes", p: 0.05, diff, ok },
      { id: "main.med_linked-codes", p: 0.05, diff: new Float64Array(diff), ok: new Uint8Array(ok) },
      { id: "main.other-codes", p: 0.2, diff: new Float64Array([0.1, 0.3, 0]), ok },
    ]);
    assert.equal(collapsed[1]!.duplicateOf, "main.med_iv-codes");
    assert.equal(collapsed[1]!.tested, false);
    assert.equal(collapsed[1]!.qBh, collapsed[0]!.qBh);
    assert.equal(collapsed[2]!.duplicateOf, null);
    assert.equal(sameReplicates(diff, ok, diff, new Uint8Array([1, 1, 0])), false);
  });

  it("does not turn a missing flag into a stored no, and a hedged call is not new-onset", () => {
    const keep = new Float64Array([1]);
    const asNegative = predictionVector(["0"], ["0"], [true], "as_negative", keep);
    assert.equal(asNegative.pred[0], 0);
    assert.equal(asNegative.analysed[0], 1);
    const complete = predictionVector(["0"], ["0"], [true], "complete_case", keep);
    assert.equal(complete.analysed[0], 0);
    const hedgedCall = predictionVector(["hedged"], ["0"], [false], "as_negative", keep);
    assert.equal(hedgedCall.pred[0], 0);

    const excluded = referenceVectors(["1"], ["hedged"], "exclude_hedged");
    assert.equal(excluded.keep[0], 0);
    const asYes = referenceVectors(["1"], ["hedged"], "hedged_as_yes");
    assert.equal(asYes.gold[0], 0);
    const hedgedPresent = referenceVectors(["hedged"], ["0"], "hedged_as_yes");
    assert.equal(hedgedPresent.gold[0], 1);
  });
});

describe("illustration", () => {
  it("follows the rewritten test-set rules on the synthetic sample", () => {
    const rows = generateIllustration();
    assertIllustration(rows);
    assert.equal(rows.length, 150);
    const report = runAnalysis({ rows, nBoot: 600, seed: 42 });

    assert.equal(report.developmentAgreement, false);
    assert.equal(report.noninferiority, null);
    assert.equal(report.kind, "illustration");
    assert.ok(report.hedgedExcluded >= 2);
    assert.equal(report.design.af_term.weight, 1800 / 96);
    assert.equal(report.design.no_af_term.weight, 4400 / 54);
    const hedgedAf = rows.filter(
      (row) => row.stratum === "af_term" && (row.refPresent === "hedged" || row.refHistory === "hedged"),
    ).length;
    assert.ok(hedgedAf >= 1);
    assert.notEqual(report.design.af_term.weight, 1800 / (96 - hedgedAf));

    assert.deepEqual(
      report.families.primary.map((row) => row.id),
      ["contamination.charted", "main.retrieval-codes"],
    );
    assert.equal(report.families.supplementary.length, 45);
    assert.equal(
      report.families.supplementary.some((row) => row.id === "main.retrieval-codes"),
      false,
    );
    assert.equal(report.families.supplementary.some((row) => row.id === "estimate.retrieval-sentence"), true);
    assert.equal(report.families.supplementary.some((row) => row.id === "estimate.retrieval-rule"), true);

    const linked = report.families.supplementary.find((row) => row.id === "main.med_linked-codes");
    assert.equal(linked?.duplicateOf, "main.med_iv-codes");
    assert.equal(linked?.tested, false);
    const predominant = report.families.supplementary.find((row) => row.id === "main.med_predominant-codes");
    assert.equal(predominant?.duplicateOf, null);

    const hedged = (row: (typeof rows)[number]) => row.refPresent === "hedged" || row.refHistory === "hedged";
    const chartedDomain = rows.filter((row) => row.preds.charted.present === "1" && !hedged(row));
    const chartedK = chartedDomain.filter((row) => row.refHistory === "1").length;
    assert.deepEqual(report.contamination.charted.unweighted, { k: chartedK, n: chartedDomain.length });
    assert.ok(chartedDomain.some((row) => row.refPresent === "0" && row.refHistory === "1"));
    const confirmed = rows.filter((row) => !hedged(row) && row.preds.charted.present === "1" && row.refPresent === "1");
    assert.deepEqual(report.contamination.confirmedPresent.unweighted, {
      k: confirmed.filter((row) => row.refHistory === "1").length,
      n: confirmed.length,
    });
    assert.equal(confirmed.some((row) => row.refPresent === "0"), false);
    assert.ok(confirmed.length < chartedDomain.length);

    const weightOf = (stratum: "af_term" | "no_af_term") => (stratum === "af_term" ? 1800 / 96 : 4400 / 54);
    let num = 0;
    let den = 0;
    for (const row of chartedDomain) {
      const w = weightOf(row.stratum);
      den += w;
      if (row.refHistory === "1") num += w;
    }
    assert.ok(Math.abs((report.contamination.charted.weighted.point ?? NaN) - num / den) < 1e-9);
    assert.equal(report.contamination.charted.weighted.display.length > 0, true);

    const codes = report.methods.find((row) => row.id === "codes")!;
    const retrieval = report.methods.find((row) => row.id === "retrieval")!;
    assert.equal(codes.nAnalysed, 150 - report.hedgedExcluded);
    assert.equal(retrieval.nAnalysed, codes.nAnalysed);
    assert.ok(retrieval.byStratum.no_af_term.fn >= 1);
    assert.ok(retrieval.versusCodes);
    assert.ok(
      Math.abs((retrieval.versusCodes?.point ?? NaN) - ((retrieval.f1.point ?? NaN) - (codes.f1.point ?? NaN))) < 1e-9,
    );

    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const row of rows) {
      if (hedged(row)) continue;
      const w = weightOf(row.stratum);
      const gold = row.refPresent === "1" && row.refHistory === "0";
      const call = row.preds.codes.present === "1" && row.preds.codes.history === "0" && !row.preds.codes.missing;
      if (gold && call) tp += w;
      else if (!gold && call) fp += w;
      else if (gold && !call) fn += w;
    }
    assert.ok(Math.abs((codes.f1.point ?? NaN) - (f1Point(tp, fp, fn) ?? NaN)) < 1e-9);

    const retrievalComplete = report.completeCase.find((row) => row.id === "retrieval")!;
    assert.ok(retrievalComplete.nAnalysed < retrieval.nAnalysed);
    assert.ok(retrievalComplete.fn <= retrieval.fn);

    assert.ok(report.sepsis3Counts.used <= report.sepsis3Counts.inDomain);
    assert.ok(report.sepsis3Counts.inDomain > 0);
    assert.equal(report.sepsis3.some((row) => row.f1.display.length > 0), true);

    for (const row of [...report.families.primary, ...report.families.supplementary]) {
      assert.ok(row.pInFamily >= 0 && row.pInFamily <= 1);
      assert.ok(row.qBh >= 0 && row.qBh <= 1);
      assert.ok(row.qBy >= 0 && row.qBy <= 1);
      if (row.tested && row.rawP === null) assert.equal(row.pInFamily, 1);
    }

    const blob = JSON.stringify(report);
    assert.equal(blob.includes("NOT MET"), false);
    assert.equal(blob.includes("counts only"), false);
    assert.equal(blob.includes("MET"), false);
    assertPlain(report, "report");
    const text = formatResults(report);
    assert.match(text, /PRIMARY FAMILY/);
    assert.match(text, /contamination\.charted/);
    const zip = outputArchive(report);
    assert.equal(zip[0], 0x50);
    assert.equal(zip[1], 0x4b);
    writeFileSync("/tmp/noaf-client.zip", zip);
  });
});
