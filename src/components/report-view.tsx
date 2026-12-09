import { useState, type ReactNode } from "react";
import type { FamilyRow, MethodRow, ProportionResult, Report } from "@/lib/noaf/analyse";
import {
  deriveLabel,
  isHedgedReference,
  isNewOnset,
  recodeHedgedAsYes,
  type Flag,
} from "@/lib/noaf/flags";
import { formatResults, outputArchive } from "@/lib/noaf/format-results";
import { screenNote } from "@/lib/noaf/screen";

const FLAGS: Flag[] = ["0", "1", "hedged"];

function fmtP(p: number | null): string {
  if (p === null || Number.isNaN(p)) return "—";
  if (p < 0.001) return "<0.001";
  return p.toFixed(3);
}

function copyText(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "0";
  area.style.left = "0";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.focus();
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

function saveZip(report: Report) {
  const bytes = outputArchive(report);
  const blob = new Blob([Uint8Array.from(bytes)], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "noaf-analysis-output.zip";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function OutputActions({ report }: { report: Report }) {
  const text = formatResults(report);
  const [status, setStatus] = useState("");
  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            saveZip(report);
            setStatus("The zip should download as noaf-analysis-output.zip. It holds results.txt and report.json.");
          }}
          className="inline-flex min-h-11 items-center border border-ink bg-ink px-4 text-sm font-semibold text-paper"
        >
          Download zip
        </button>
        <button
          type="button"
          onClick={() => {
            if (copyText(text)) setStatus("Copied every table. Paste into a document or spreadsheet.");
            else setStatus("Copy was blocked. Select the tables at the bottom of the page.");
          }}
          className="inline-flex min-h-11 items-center border border-line bg-sheet px-4 text-sm font-semibold text-ink"
        >
          Copy all tables
        </button>
      </div>
      {status ? <p className="mt-2 max-w-3xl text-sm text-ink">{status}</p> : null}
    </div>
  );
}

function familyById(report: Report, id: string): FamilyRow | undefined {
  return [...report.families.primary, ...report.families.supplementary].find((row) => row.id === id);
}

function Section({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="mt-14">
      <p className="text-xs font-semibold uppercase tracking-widest text-accent">{kicker}</p>
      <h2 className="mt-1 font-display text-3xl text-ink">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Meter({ value }: { value: number | null }) {
  if (value === null || Number.isNaN(value)) return null;
  const width = `${Math.max(0, Math.min(1, value)) * 100}%`;
  return (
    <span className="mt-1 block h-1 bg-line" aria-hidden="true">
      <span className="block h-1 bg-pine" style={{ width }} />
    </span>
  );
}

function ProportionCard({
  result,
  kicker,
  detail,
}: {
  result: ProportionResult;
  kicker: string;
  detail: string;
}) {
  return (
    <article className="border border-line bg-sheet p-4">
      <p className="text-xs font-semibold uppercase tracking-widest text-muted">{kicker}</p>
      <h3 className="mt-2 font-display text-xl text-ink">{result.label}</h3>
      <p className="mt-3 font-display text-2xl leading-tight text-ink">{result.weighted.display}</p>
      <p className="mt-2 text-sm text-muted">
        Unweighted {result.unweighted.k} / {result.unweighted.n}
      </p>
      <p className="mt-2 text-sm text-ink">{detail}</p>
    </article>
  );
}

function MethodTable({ rows, report, prefix }: { rows: MethodRow[]; report: Report; prefix: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-max min-w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-line text-muted">
            <th className="py-2 pr-4 font-semibold">Method</th>
            <th className="px-3 py-2 text-right font-semibold">Analysed</th>
            <th className="px-3 py-2 text-right font-semibold">TP</th>
            <th className="px-3 py-2 text-right font-semibold">FP</th>
            <th className="px-3 py-2 text-right font-semibold">FN</th>
            <th className="px-3 py-2 text-right font-semibold">Precision</th>
            <th className="px-3 py-2 text-right font-semibold">Recall</th>
            <th className="px-3 py-2 font-semibold">Weighted F1</th>
            <th className="py-2 pl-3 font-semibold">Minus codes</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const family = row.id === "codes" ? undefined : familyById(report, `${prefix}.${row.id}-codes`);
            const primary = row.id === "retrieval" && prefix === "main";
            return (
              <tr key={row.id} className={primary ? "border-b border-line bg-accent-soft" : "border-b border-line"}>
                <th className="whitespace-nowrap py-3 pr-4 font-semibold text-ink">{row.label}</th>
                <td className="px-3 py-3 text-right tabular-nums">{row.nAnalysed}</td>
                <td className="px-3 py-3 text-right tabular-nums">{row.tp}</td>
                <td className="px-3 py-3 text-right tabular-nums">{row.fp}</td>
                <td className="px-3 py-3 text-right tabular-nums">{row.fn}</td>
                <td className="px-3 py-3 text-right tabular-nums">{row.precision.display}</td>
                <td className="px-3 py-3 text-right tabular-nums">{row.recall.display}</td>
                <td className="min-w-40 px-3 py-3 tabular-nums">
                  {row.f1.display}
                  <Meter value={row.f1.point} />
                  <span className="mt-1 block text-xs text-muted">
                    AF-term {row.byStratum.af_term.tp}/{row.byStratum.af_term.fn} TP/FN
                    {" · "}
                    no term {row.byStratum.no_af_term.tp}/{row.byStratum.no_af_term.fn}
                  </span>
                </td>
                <td className="py-3 pl-3 tabular-nums">
                  {row.versusCodes ? (
                    <>
                      <span>{row.versusCodes.display}</span>
                      <span className="mt-1 block text-xs text-muted">
                        {row.versusCodes.p === null
                          ? "Not estimable, so the family uses p = 1"
                          : `p ${fmtP(row.versusCodes.p)}`}
                        {family?.duplicateOf ? ` · same replicates as ${family.duplicateOf}` : ""}
                        {family ? ` · BH ${fmtP(family.qBh)}` : ""}
                      </span>
                    </>
                  ) : (
                    <span className="text-muted">Comparator</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FamilyTable({ rows }: { rows: FamilyRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-max min-w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-line text-muted">
            <th className="py-2 pr-4 font-semibold">Contrast</th>
            <th className="px-3 py-2 text-right font-semibold">Raw p</th>
            <th className="px-3 py-2 text-right font-semibold">In family</th>
            <th className="px-3 py-2 text-right font-semibold">BH q</th>
            <th className="px-3 py-2 text-right font-semibold">BY q</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-line">
              <th className="py-3 pr-4 font-medium text-ink">
                {row.label}
                <span className="mt-1 block break-all text-xs font-normal text-muted">{row.id}</span>
                {row.duplicateOf ? (
                  <span className="mt-1 block text-xs font-normal text-pine">
                    Same replicates as {row.duplicateOf}. Not an extra test.
                  </span>
                ) : null}
              </th>
              <td className="px-3 py-3 text-right tabular-nums">
                {row.rawP === null ? "— (p = 1 in the family)" : fmtP(row.rawP)}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">{fmtP(row.pInFamily)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{fmtP(row.qBh)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{fmtP(row.qBy)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FlagPick({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Flag;
  onChange: (flag: Flag) => void;
}) {
  return (
    <div>
      <p className="text-sm font-semibold text-ink">{label}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {FLAGS.map((flag) => {
          const on = value === flag;
          return (
            <button
              key={flag}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(flag)}
              className={
                on
                  ? "min-h-11 px-4 bg-ink text-paper"
                  : "min-h-11 border border-line bg-sheet px-4 text-ink"
              }
            >
              {flag}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function LabelBench() {
  const [present, setPresent] = useState<Flag>("1");
  const [history, setHistory] = useState<Flag>("0");
  const [note, setNote] = useState("No atrial fibrillation.");
  const derived = deriveLabel(present, history);
  const excluded = isHedgedReference(present, history);
  const onset = isNewOnset(present, history);
  const sensitivity = recodeHedgedAsYes(present, history);
  const sensitivityOnset = isNewOnset(sensitivity.present, sensitivity.history);
  const screened = note.trim() === "" ? null : screenNote(note);

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="border border-line bg-sheet p-4">
        <h3 className="font-display text-xl text-ink">Two answers, then a label</h3>
        <p className="mt-2 text-sm text-muted">
          Scoring uses the flags, not a stored category. A hedged prediction is never new-onset. Try a hedged history.
        </p>
        <div className="mt-4 flex flex-col gap-4">
          <FlagPick label="AF present" value={present} onChange={setPresent} />
          <FlagPick label="Prior history" value={history} onChange={setHistory} />
        </div>
        <dl className="mt-4 text-sm">
          <div className="flex justify-between gap-4 border-t border-line py-2">
            <dt className="text-muted">Implied category</dt>
            <dd className="font-semibold">{derived}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-line py-2">
            <dt className="text-muted">Primary analysis</dt>
            <dd className="text-right font-semibold">
              {excluded ? "Excluded" : onset ? "New-onset" : "Not new-onset"}
            </dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-line py-2">
            <dt className="text-muted">Hedged counted as yes</dt>
            <dd className="text-right font-semibold">{sensitivityOnset ? "New-onset" : "Not new-onset"}</dd>
          </div>
        </dl>
        {history === "hedged" ? (
          <p className="mt-2 text-sm text-accent">A hedged history is known AF, not new-onset.</p>
        ) : null}
      </div>
      <div className="border border-line bg-sheet p-4">
        <h3 className="font-display text-xl text-ink">AF-term screen</h3>
        <p className="mt-2 text-sm text-muted">
          Any non-blank discharge summary can put the admission in the AF-term stratum. Negation is not applied. The last note does not cancel an earlier match. Weights stay the weights from the draw.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {["No atrial fibrillation.", "Sinus rhythm throughout.", "Developed AF on hospital day 2."].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setNote(sample)}
              className="min-h-11 border border-line bg-paper px-3 text-left text-sm text-ink"
            >
              {sample}
            </button>
          ))}
        </div>
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={3}
          aria-label="Discharge summary text"
          className="mt-3 w-full border border-line bg-paper p-3 text-ink"
        />
        <p className="mt-3 text-sm font-semibold text-ink">
          {screened === null
            ? "Blank text is ignored."
            : screened
              ? "Screened in. The word is enough; “no AF” still matches."
              : "No AF term in this note."}
        </p>
      </div>
    </div>
  );
}

export function ReportView({ report }: { report: Report }) {
  const contamination = familyById(report, "contamination.charted");
  const retrieval = familyById(report, "main.retrieval-codes");
  const af = report.design.af_term;
  const no = report.design.no_af_term;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 md:px-8 md:py-12">
      <header className="border-b border-line pb-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-accent">Analysis plan, illustrated</p>
        <h1 className="mt-3 max-w-3xl font-display text-4xl leading-tight text-ink md:text-5xl">
          New-onset atrial fibrillation in sepsis
        </h1>
        <p className="mt-4 max-w-3xl text-lg text-ink">
          Charted rhythm and diagnosis codes record that AF occurred. They do not record when it began. The discharge summary does. This page runs the test-set estimators on a made-up sample so those rules can be inspected.
        </p>
      </header>

      <div className="mt-6 border-l-4 border-accent bg-accent-soft px-4 py-3 text-sm text-ink">
        {report.disclaimer} Seed {report.seed}, {report.nBoot.toLocaleString("en-US")} shared replicates. Not a pass/fail non-inferiority test, and not a development-set accuracy table.
      </div>

      <OutputActions report={report} />

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <article className="border border-line border-t-4 border-t-accent bg-sheet p-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-accent">Primary · contamination</p>
          <h2 className="mt-2 font-display text-2xl">Charted rhythm, already known</h2>
          <p className="mt-4 font-display text-3xl leading-tight">{report.contamination.charted.weighted.display}</p>
          <p className="mt-2 text-sm text-muted">
            Unweighted {report.contamination.charted.unweighted.k} / {report.contamination.charted.unweighted.n}. Prior history yes, after hedged labels are excluded. AF present need not be yes.
          </p>
          <p className="mt-3 text-sm">
            Bootstrap p {fmtP(contamination?.rawP ?? null)}
            {contamination?.rawP === null ? " (the family uses p = 1)" : ""}
            {" · "}BH {fmtP(contamination?.qBh ?? null)}
            {" · "}BY {fmtP(contamination?.qBy ?? null)}
          </p>
        </article>
        <article className="border border-line border-t-4 border-t-pine bg-sheet p-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-pine">Primary · F1 difference</p>
          <h2 className="mt-2 font-display text-2xl">Retrieval minus codes</h2>
          <p className="mt-4 font-display text-3xl leading-tight">{report.primaryContrast.display}</p>
          <p className="mt-2 text-sm text-muted">
            Missing retrieval output counts as not new-onset, so both arms use the same admissions. A positive difference favours the retrieval reader.
          </p>
          <p className="mt-3 text-sm">
            Bootstrap p {fmtP(retrieval?.rawP ?? null)}
            {retrieval?.rawP === null ? " (the family uses p = 1)" : ""}
            {" · "}BH {fmtP(retrieval?.qBh ?? null)}
            {" · "}BY {fmtP(retrieval?.qBy ?? null)}
          </p>
        </article>
      </div>

      <Section kicker="01" title="What is being estimated">
        <div className="grid gap-4 md:grid-cols-2">
          <article className="border border-line bg-sheet p-4">
            <h3 className="font-display text-xl">Contamination</h3>
            <p className="mt-2 text-sm">
              Among admissions the chart calls AF, what share do the notes document as having begun before this admission? AF present does not have to be yes. Hedged reference labels are left out. The weight is the original stratum weight.
            </p>
          </article>
          <article className="border border-line bg-sheet p-4">
            <h3 className="font-display text-xl">Agreement</h3>
            <p className="mt-2 text-sm">
              New-onset means present and no prior history. The primary contrast is the paired difference in weighted F1 between the retrieval reader and diagnosis codes, on the same admissions and the same replicates.
            </p>
          </article>
        </div>
        <p className="mt-4 text-sm text-muted">
          The reference reads the discharge summary and the radiology reports. Note readers see the discharge summary only, so AF that appears only in a radiology report is a reference positive and a note-reader false negative. Agreement is with what those notes document, not with every true episode of AF.
        </p>
      </Section>

      <Section kicker="02" title="Draw-time weights">
        <p className="max-w-3xl text-sm">
          The study samples inside two strata: an AF term in a discharge summary, or none. Each admission keeps the inverse-probability weight from that draw. Setting a hedged label aside does not rebuild the weight. A later tweak to the term list would not rebuild it either. The study cohort is 7,274 admissions. The frame below is only this illustration.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-2 pr-4 font-semibold">Stratum</th>
                <th className="px-3 py-2 text-right font-semibold">Frame N</th>
                <th className="px-3 py-2 text-right font-semibold">Sample n</th>
                <th className="py-2 pl-3 text-right font-semibold">Weight N/n</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line">
                <th className="py-3 pr-4 font-semibold">AF term</th>
                <td className="px-3 py-3 text-right tabular-nums">{af.N.toLocaleString("en-US")}</td>
                <td className="px-3 py-3 text-right tabular-nums">{af.n}</td>
                <td className="py-3 pl-3 text-right tabular-nums">{af.weight.toFixed(3)}</td>
              </tr>
              <tr className="border-b border-line">
                <th className="py-3 pr-4 font-semibold">No AF term</th>
                <td className="px-3 py-3 text-right tabular-nums">{no.N.toLocaleString("en-US")}</td>
                <td className="px-3 py-3 text-right tabular-nums">{no.n}</td>
                <td className="py-3 pl-3 text-right tabular-nums">{no.weight.toFixed(3)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-muted">
          {report.nAdmissions} admissions. Hedged reference labels excluded from the primary analysis: {report.hedgedExcluded}. Those rows stay in the resample and contribute nothing. Note readers are silent when there is no AF term, so a reference positive there is a guaranteed false negative and it carries the large weight.
        </p>
      </Section>

      <Section kicker="03" title="Around the primary family">
        <p className="max-w-3xl text-sm">
          The family itself is the two estimates above. Benjamini–Hochberg is the adjustment that is reported. Benjamini–Yekutieli, using the harmonic sum, is the sensitivity adjustment. The three proportions below are reported and are not in that family.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <ProportionCard
            result={report.contamination.confirmedPresent}
            kicker="Secondary denominator"
            detail="Charted AF and the reference says AF was present. Still after hedged labels are excluded. Not in the primary family."
          />
          <ProportionCard
            result={report.contamination.hedgedAsYes}
            kicker="Sensitivity"
            detail="Every charted-AF admission stays in. A hedged history counts as prior AF. Not in the primary family."
          />
          <ProportionCard
            result={report.contamination.codes}
            kicker="Secondary, codes"
            detail="The same prior-history question among code-defined AF. Reported beside the charted estimate. Not in either multiplicity family."
          />
        </div>
      </Section>

      <Section kicker="04" title="Agreement with documented new-onset">
        <p className="max-w-3xl text-sm">
          F1 is 2TP / (2TP + FP + FN) on weighted counts. A method that flags nobody has F1 0 when a reference positive remains. F1 is not estimable when TP, FP, and FN are all zero. Missing output counts as not new-onset here, so every method has the same denominator. The retrieval row is the pre-specified reader.
        </p>
        <MethodTable rows={report.methods} report={report} prefix="main" />
        <p className="mt-3 text-sm text-muted">
          Stratum counts under each F1 are unweighted TP/FN. “Charted AF plus an agent” is an exact copy of the intravenous definition, so those two contrasts are one test.
        </p>
      </Section>

      <Section kicker="05" title="Retrieval against the other readers">
        <p className="max-w-3xl text-sm">
          These intervals compare the retrieval reader with the sentence model and with the rule-based reader. They are not a non-inferiority test. There is no margin, and no met or not-met label. With this sample the interval is expected to be wide. Both contrasts stay in the supplementary family so that family does not change size.
        </p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {report.estimation.map((contrast) => {
            const family = familyById(report, contrast.id);
            return (
              <article key={contrast.id} className="border border-line bg-pine-soft p-4">
                <h3 className="font-display text-xl">{contrast.label}</h3>
                <p className="mt-3 font-display text-2xl leading-tight">{contrast.display}</p>
                <p className="mt-2 text-sm">
                  {contrast.p === null ? "Interval not a test; the family uses p = 1." : `Bootstrap p ${fmtP(contrast.p)}`}
                  {family ? ` · supplementary BH ${fmtP(family.qBh)}` : ""}
                </p>
                <p className="mt-2 text-sm font-semibold">Not a non-inferiority result.</p>
              </article>
            );
          })}
        </div>
      </Section>

      <Section kicker="06" title="Hedged labels counted as yes">
        <p className="max-w-3xl text-sm">
          Both hedged answers become yes. A hedged history is then known AF, so the admission is not new-onset. Weights are still the original weights. {report.hedgedExcluded} admissions that the primary analysis dropped are back in.
        </p>
        <MethodTable rows={report.hedgedAsYes} report={report} prefix="hedged" />
      </Section>

      <Section kicker="07" title="Complete case">
        <p className="max-w-3xl text-sm">
          A missing prediction is dropped instead of counted as not new-onset. Each method’s own F1 uses the admissions that method scored. The difference in the last column uses only admissions both methods scored. Those two sets are not the same when the missingness differs.
        </p>
        <MethodTable rows={report.completeCase} report={report} prefix="complete" />
      </Section>

      <Section kicker="08" title="Sepsis-3 overlap">
        <p className="max-w-3xl text-sm">
          The same estimates, inside the overlap with a clinical sepsis definition. Original weights. Hedged labels excluded. An admission outside the overlap adds nothing to TP, FP, or FN. {report.sepsis3Counts.inDomain} admissions fall in the overlap and {report.sepsis3Counts.used} remain after hedged labels are excluded. Small counts are shown because this sample is synthetic. In the study report, counts of 1–9 that describe patients are suppressed.
        </p>
        <MethodTable rows={report.sepsis3} report={report} prefix="sepsis3" />
      </Section>

      <Section kicker="09" title="Multiplicity">
        <h3 className="font-display text-xl">Primary, {report.families.primary.length} tests</h3>
        <FamilyTable rows={report.families.primary} />
        <h3 className="mt-8 font-display text-xl">
          Supplementary, {report.families.supplementary.length} rows
        </h3>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          A contrast that is not estimable stays in the list with p = 1. Two rows are one test only when every replicate difference, and every undefined replicate, match. The check uses those vectors, not a rounded interval. Duplicates copy the q-values and do not increase the family size.
        </p>
        <FamilyTable rows={report.families.supplementary} />
      </Section>

      <Section kicker="10" title="Read a flag, screen a note">
        <LabelBench />
      </Section>

      <Section kicker="11" title="Rules this page will not break">
        <ol className="list-decimal space-y-2 pl-5 text-sm">
          {report.safeguards.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
        <p className="mt-4 max-w-3xl text-sm text-muted">
          Agreement is never estimated on the development set of 300. Full-cohort agreement, note-based counts, and the association with in-hospital death are exploratory in the study and are not computed here. A second clinician’s labels are reserved for a later version. No number on this page is a MIMIC-IV result.
        </p>
      </Section>
      <Section kicker="12" title="Full tables">
        <p className="max-w-3xl text-sm">
          The same numbers as the zip. Select them here if the download does not start. Tab-separated rows paste into a spreadsheet.
        </p>
        <pre className="mt-4 max-h-96 overflow-auto border border-line bg-sheet p-4 text-xs leading-relaxed text-ink">
          {formatResults(report)}
        </pre>
      </Section>
    </main>
  );
}
