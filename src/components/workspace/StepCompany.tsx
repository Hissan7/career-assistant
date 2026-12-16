"use client";

import { AlertTriangle, ExternalLink } from "lucide-react";
import { track } from "@/components/track";
import { Alert, api, Badge, Button, Card, MockLabel, useAction } from "@/components/ui";
import type { State, StepProps } from "@/components/workspace/types";
import { safeHttpUrl } from "@/lib/security/url";

type Research = NonNullable<State["research"]>;
type Source = Research["sources"][number];

const SOURCE_TYPE: Record<string, { text: string; tone: "indigo" | "amber" | "slate" }> = {
  official: { text: "Official", tone: "indigo" },
  anecdotal: { text: "Anecdotal", tone: "amber" },
  unknown: { text: "Unknown source", tone: "slate" },
};

const ukDate = (iso: string, day = true) =>
  new Date(iso.length === 7 ? `${iso}-01` : iso).toLocaleDateString("en-GB", { ...(day ? { day: "numeric" } : {}), month: "short", year: "numeric", timeZone: "UTC" });

/** "Published Mar 2025" (or "Updated …") from the page's own metadata, and "Checked 16 Dec 2026" for when the app looked it up. */
function sourceDates(s: Source): { published: string | null; checked: string | null } {
  const m = s.publishedAt?.match(/^(updated )?(\d{4}-\d{2})/);
  return {
    published: s.publishedAt ? (m ? `${m[1] ? "Updated" : "Published"} ${ukDate(m[2], false)}` : `Published ${s.publishedAt}`) : null,
    checked: s.accessedAt ? `Checked ${ukDate(s.accessedAt)}` : null,
  };
}

function SourceLabel({ source }: { source: Source }) {
  const t = SOURCE_TYPE[source.type];
  const { published, checked } = sourceDates(source);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge tone={t.tone}>{t.text}</Badge>
      <Badge>{[published, checked].filter(Boolean).join(" · ") || "Date unknown"}</Badge>
      {source.mock && <MockLabel />}
    </span>
  );
}

export function StepCompany({ state, setState, aiLive }: StepProps) {
  const { pending, error, run } = useAction();
  const r = state.research;
  const a = state.application;

  const generate = () =>
    run(async () => {
      const res = await api<{ state: State }>(`/api/applications/${a.id}/company`, "POST");
      setState(res.state);
      track("research_generated", { stage: 3 });
    });

  if (!a.company || !a.role) {
    return (
      <Card>
        <p className="text-slate-700">Enter the company and role in Step 1 to see a hiring overview.</p>
      </Card>
    );
  }

  const sources = new Map((r?.sources ?? []).map((s) => [s.id, s]));
  const claims = new Map((r?.claims ?? []).map((c) => [c.id, c]));

  return (
    <div className="space-y-5">
      <p className="text-slate-700">
        The hiring stages for {a.role} at {a.company}. Every factual claim shows where it came from. General preparation tips are shown separately and are not claims about
        the company.
      </p>
      {aiLive ? (
        <Alert tone="info" title="Live web search">
          OpenAI searches the web for {a.company}&apos;s hiring process and summarises what it finds. Only the company name, role and application type are sent, never your
          CV. Every claim links to a page the search found: Official means the company&apos;s own site, Anecdotal means candidate reports (such as Reddit or Glassdoor), and
          Unknown source means anything else. Dates are only shown if they are written on the cited page. Pages can be out of date, so check the advert before relying on dates.
        </Alert>
      ) : (
        <Alert tone="info" title="No web search">
          This prototype does not search the web. The fictional Example Robotics Ltd has illustrative example data; any other company gets a generic process, with its actual
          stages marked as unknown.
        </Alert>
      )}

      {!r || r.stale ? (
        <Card className="space-y-3">
          {r?.stale && <Alert tone="warning">The company or role changed since this overview was made. Regenerate it.</Alert>}
          <Button onClick={generate} pending={pending}>
            {r ? "Regenerate hiring overview" : "Show hiring process"}
          </Button>
          {pending && (
            <p role="status" className="text-sm text-slate-600">
              {aiLive ? "Searching the web and summarising what it finds (about 15 seconds)…" : "Preparing the illustrative overview (no web search is running)…"}
            </p>
          )}
        </Card>
      ) : null}
      {error && <Alert tone="error" title="Couldn't load the overview" action={<Button size="sm" variant="secondary" onClick={generate}>Try again</Button>}>{error}</Alert>}

      {r && (
        <>
          <Alert tone="warning" title={r.isGeneric ? "Actual process unknown" : r.mode === "live" ? "Check before relying on this" : "Illustrative data"}>
            {r.uncertainty}
          </Alert>
          <p className="text-sm text-slate-700">
            <span className="font-semibold">Application deadline: </span>
            {a.deadline
              ? `${new Date(a.deadline).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} (from your details in Step 1)`
              : r.deadline
                ? `${/^\d{4}-\d{2}-\d{2}$/.test(r.deadline) ? new Date(r.deadline).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : r.deadline} (written on a source page below; check the advert)`
                : "Deadline unknown — check the advert"}
          </p>

          <section aria-labelledby="timeline-heading">
            <h2 id="timeline-heading" className="mb-3 text-lg font-semibold">
              Hiring timeline {r.isGeneric && <span className="text-sm font-normal text-slate-600">(generic example, not specific to {a.company})</span>}
            </h2>
            <ol className="space-y-3">
              {r.stages.map((stage) => {
                const stageClaims = r.claims.filter((c) => c.stageId === stage.id);
                return (
                  <li key={stage.id}>
                    <Card as="div" className="border-l-4 border-l-indigo-600">
                      <h3 className="font-semibold">
                        <span className="text-indigo-700">Stage {stage.order}:</span> {stage.name}
                      </h3>
                      <p className="text-sm text-slate-700">{stage.description}</p>
                      {stageClaims.length > 0 && (
                        <div className="mt-3">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">What sources say</p>
                          <ul className="mt-1 space-y-2">
                            {stageClaims.map((c) => (
                              <li key={c.id} className="rounded-md bg-slate-50 p-2.5 text-sm">
                                <p>{c.text}</p>
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                  {c.sourceIds.map((id) => sources.get(id)).map((s) => s && (
                                    <span key={s.id} className="inline-flex flex-wrap items-center gap-1">
                                      Source: {s.title} <SourceLabel source={s} />
                                    </span>
                                  ))}
                                </div>
                                {c.conflictsWith.length > 0 && (
                                  <p className="mt-1.5 flex items-start gap-1 text-xs text-amber-900">
                                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                                    Conflicts with: {c.conflictsWith.map((id) => `“${claims.get(id)?.text.replace(/\.$/, "")}”`).join(", ")}. Treat both with caution.
                                  </p>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {stage.tips.length > 0 && (
                        <div className="mt-3">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">General preparation advice (not a claim about this company)</p>
                          <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                            {stage.tips.map((t) => (
                              <li key={t}>{t}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ol>
          </section>

          <section aria-labelledby="sources-heading">
            <h2 id="sources-heading" className="mb-3 text-lg font-semibold">Sources{r.sources.length > 0 && ` (${r.sources.length})`}</h2>
            {r.sources.length === 0 && (
              <p className="text-sm text-slate-600">
                {r.mode === "live" ? "No sources found for this company" : "No sources: this prototype doesn't search the web"}, so no company-specific claims are shown.
              </p>
            )}
            <ul className="space-y-2">
              {r.sources.map((s) => {
                const url = safeHttpUrl(s.url);
                return (
                  <li key={s.id}>
                    <details
                      className="rounded-md border border-slate-200 bg-white p-3 text-sm"
                      onToggle={(e) => {
                        if ((e.target as HTMLDetailsElement).open) track("source_opened", { stage: 3 });
                      }}
                    >
                      <summary className="cursor-pointer">
                        <span className="font-medium">{s.title}</span> <SourceLabel source={s} />
                      </summary>
                      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-slate-700">
                        <dt className="font-medium">Link</dt>
                        <dd>
                          {url ? (
                            <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-700 underline">
                              {url} <ExternalLink className="h-3 w-3" aria-hidden />
                            </a>
                          ) : (
                            "No link — illustrative example, not a real page"
                          )}
                        </dd>
                        <dt className="font-medium">Page date</dt>
                        <dd>{sourceDates(s).published ?? "Not stated on the page"}</dd>
                        <dt className="font-medium">Checked</dt>
                        <dd>{s.accessedAt ? ukDate(s.accessedAt) : "Not retrieved"}</dd>
                        <dt className="font-medium">Summary</dt>
                        <dd>{s.excerpt}</dd>
                      </dl>
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>
          <p className="text-xs text-slate-500">Generated in {r.mode} mode on {new Date(r.generatedAt).toLocaleString("en-GB", { timeZone: "Europe/London" })}.</p>
        </>
      )}
    </div>
  );
}
