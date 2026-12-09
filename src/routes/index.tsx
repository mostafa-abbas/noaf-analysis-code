import { createFileRoute } from "@tanstack/react-router";
import { ReportView } from "@/components/report-view";
import { runIllustration, type Report } from "@/lib/noaf/analyse";

let cached: Report | undefined;

export const Route = createFileRoute("/")({
  loader: () => {
    cached ??= runIllustration();
    return cached;
  },
  pendingComponent: Pending,
  component: Home,
});

function Pending() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <p className="text-xs font-semibold uppercase tracking-widest text-accent">Illustration</p>
      <h1 className="mt-2 font-display text-3xl text-ink">Running the shared bootstrap</h1>
      <p className="mt-3 text-muted">
        Ten thousand replicates, one draw for every method. The synthetic estimates fill this page when the run finishes. They are not study results.
      </p>
    </main>
  );
}

function Home() {
  const report = Route.useLoaderData();
  return <ReportView report={report} />;
}
