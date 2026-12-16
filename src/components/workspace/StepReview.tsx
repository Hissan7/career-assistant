"use client";

import { Check, HelpCircle, Pencil, RotateCcw, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { track } from "@/components/track";
import { Alert, api, Badge, Button, Card, inputCls, useAction } from "@/components/ui";
import { COVERAGE_LABEL, IMPORTANCE_LABEL, type State, type StepProps } from "@/components/workspace/types";
import { applyApproved } from "@/lib/documents/merge";
import { allBlocks, renderCvText } from "@/lib/documents/structure";

type Suggestion = State["suggestions"][number];

const STATUS = {
  pending: { text: "Pending your decision", tone: "slate" as const },
  accepted: { text: "Accepted", tone: "green" as const },
  rejected: { text: "Rejected — original kept", tone: "red" as const },
};

export function StepReview({ state, setState, goTo }: StepProps) {
  const [showPreview, setShowPreview] = useState(false);
  const revision = state.revision;
  const analysis = revision?.analysis;

  const preview = useMemo(() => {
    if (!revision) return "";
    try {
      return renderCvText(applyApproved(revision.sections, state.suggestions));
    } catch {
      return "The preview couldn't be built because two approved changes conflict. Reset one of them.";
    }
  }, [revision, state.suggestions]);

  if (!revision || !analysis) {
    return (
      <Card>
        <p className="text-slate-700">Confirm your CV and the job advert in Step 1 first. The review will appear here.</p>
        <Button className="mt-3" onClick={() => goTo(1)}>
          Go to Step 1
        </Button>
      </Card>
    );
  }

  const counts = {
    pending: state.suggestions.filter((s) => s.status === "pending").length,
    accepted: state.suggestions.filter((s) => s.status === "accepted").length,
    rejected: state.suggestions.filter((s) => s.status === "rejected").length,
  };
  const blocks = new Map(allBlocks(revision.sections).map((b) => [b.id, b]));
  const requirements = new Map(revision.requirements.map((r) => [r.id, r]));

  return (
    <div className="space-y-5">
      <p className="text-slate-700">
        Review each suggestion. Your original CV stays unchanged; only suggestions you accept, or edits you approve, are used in your exported CV.
      </p>
      <div className="flex flex-wrap items-center gap-2" aria-live="polite">
        <Badge>{counts.pending} pending</Badge>
        <Badge tone="green">{counts.accepted} accepted</Badge>
        <Badge tone="red">{counts.rejected} rejected</Badge>
        <span className="text-xs text-slate-500">Generated in {analysis.mode} mode</span>
      </div>
      <Alert tone="warning" title="Please check each suggestion">
        Automated checks reject suggestions that add numbers, skills, qualifications or names not found in your CV, but they cannot confirm the meaning is still accurate. You
        are the judge of what is true.
      </Alert>
      {analysis.withheld.length > 0 && (
        <Alert tone="info">
          {analysis.withheld.length} suggestion(s) were withheld because they could not be verified against your CV.
          <details className="mt-1">
            <summary className="cursor-pointer">Why they were withheld</summary>
            <ul className="mt-1 list-disc pl-5">
              {analysis.withheld.map((w, i) => (
                <li key={i}>{w.reason}</li>
              ))}
            </ul>
          </details>
        </Alert>
      )}

      <section aria-labelledby="suggestions-heading" className="space-y-3">
        <h2 id="suggestions-heading" className="text-lg font-semibold">
          Suggestions ({state.suggestions.length})
        </h2>
        {state.suggestions.length === 0 && (
          <Card>
            <p className="text-sm text-slate-700">
              No safe rewrites were found, so your CV text is unchanged. See how your CV covers the job requirements below, and Step 4 for development ideas.
            </p>
          </Card>
        )}
        {state.suggestions.map((s, i) => {
          const block = blocks.get(s.blockId);
          return <SuggestionCard key={s.id} s={s} index={i + 1} state={state} setState={setState} section={block ? sectionTitle(revision.sections, s.blockId) : ""} requirements={requirements} />;
        })}
      </section>

      <Card aria-labelledby="coverage-heading">
        <h2 id="coverage-heading" className="text-lg font-semibold">How your CV covers the advert</h2>
        <p className="mb-3 text-sm text-slate-600">
          Based on words in your CV, not your ability. If something true is missing, add it to your CV in Step 1. There is no overall score.
        </p>
        <ul className="divide-y divide-slate-100">
          {analysis.coverage.map((c) => {
            const r = requirements.get(c.requirementId);
            const label = COVERAGE_LABEL[c.status];
            return (
              <li key={c.requirementId} className="py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-slate-900">{r?.text}</span>
                  <Badge tone={r?.importance === "required" ? "indigo" : "slate"}>{IMPORTANCE_LABEL[r?.importance ?? "unknown"]}</Badge>
                  <Badge tone={label.tone}>{label.text}</Badge>
                </div>
                {c.evidence[0] && <p className="mt-1 text-slate-600">Evidence: “{c.evidence[0].quote}”</p>}
              </li>
            );
          })}
        </ul>
        {analysis.coverage.length === 0 && <p className="text-sm text-slate-600">No requirements were detected in the advert.</p>}
      </Card>

      <Card aria-labelledby="format-heading">
        <h2 id="format-heading" className="mb-2 text-lg font-semibold">UK CV formatting tips</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          {analysis.formattingAdvice.map((f) => (
            <li key={f.id}>{f.message}</li>
          ))}
        </ul>
      </Card>

      <Card aria-labelledby="preview-heading">
        <div className="flex items-center justify-between gap-3">
          <h2 id="preview-heading" className="text-lg font-semibold">Approved CV preview</h2>
          <Button variant="secondary" size="sm" onClick={() => setShowPreview((v) => !v)} aria-expanded={showPreview} aria-controls="cv-preview">
            {showPreview ? "Hide preview" : "Show preview"}
          </Button>
        </div>
        {showPreview && (
          <pre id="cv-preview" className="mt-3 max-h-[480px] overflow-auto whitespace-pre-wrap rounded-md bg-slate-50 p-4 font-mono text-[13px] text-slate-800">
            {preview}
          </pre>
        )}
        <p className="mt-2 text-xs text-slate-500">Includes only accepted suggestions and approved edits ({counts.accepted}). Download it in Step 5.</p>
      </Card>
    </div>
  );
}

function sectionTitle(sections: NonNullable<State["revision"]>["sections"], blockId: string) {
  return sections.find((s) => s.blocks.some((b) => b.id === blockId))?.title ?? "";
}

function SuggestionCard({
  s,
  index,
  state,
  setState,
  section,
  requirements,
}: {
  s: Suggestion;
  index: number;
  state: State;
  setState: StepProps["setState"];
  section: string;
  requirements: Map<string, NonNullable<State["revision"]>["requirements"][number]>;
}) {
  const [why, setWhy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(s.editedDraft ?? s.approvedText ?? s.suggestedText);
  const { pending, error, run } = useAction();
  const status = STATUS[s.status as keyof typeof STATUS] ?? STATUS.pending;
  const edited = s.status === "accepted" && s.approvedText !== s.suggestedText;
  const draftUnapproved = s.editedDraft !== null && !(s.status === "accepted" && s.approvedText === s.editedDraft);
  const shown = s.status === "accepted" ? s.approvedText! : s.suggestedText;

  const decide = (action: string, extra: Record<string, unknown> = {}) =>
    run(async () => {
      const res = await api<{ state: State }>(`/api/applications/${state.application.id}/suggestions/${s.id}`, "PATCH", {
        action,
        revisionId: state.revision!.id,
        ...extra,
      });
      // Take only this card's decision from the reply: replies to quick clicks on other cards can arrive in any order.
      setState((prev) => ({
        ...res.state,
        suggestions: res.state.suggestions.map((x) => (x.id === s.id ? x : (prev.suggestions.find((p) => p.id === x.id) ?? x))),
      }));
      // The clicked button may now be disabled, which drops keyboard focus to the top of the page; keep it on this card.
      requestAnimationFrame(() => {
        if (!document.activeElement || document.activeElement === document.body) headingRef.current?.focus();
      });
      return true;
    });

  const whyId = `why-${s.id}`;
  return (
    <Card as="article" aria-labelledby={`sugg-${s.id}`} className={s.status === "accepted" ? "border-emerald-300" : s.status === "rejected" ? "border-red-200" : ""}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 id={`sugg-${s.id}`} ref={headingRef} tabIndex={-1} className="font-semibold text-slate-900">
          Suggestion {index}
          {section && <span className="font-normal text-slate-600"> · {section}</span>}
        </h3>
        <Badge tone={status.tone}>
          {s.status === "accepted" ? <Check className="h-3 w-3" aria-hidden /> : s.status === "rejected" ? <X className="h-3 w-3" aria-hidden /> : null}
          {status.text}
          {edited && " (your edit)"}
        </Badge>
        {s.groundingStatus === "uncertain" && <Badge tone="amber">Needs your check</Badge>}
        {draftUnapproved && <Badge tone="amber">Draft saved — not approved</Badge>}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Your original</p>
          <p className="mt-1 rounded-md bg-slate-50 p-3 text-sm text-slate-800">{s.originalText}</p>
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{edited ? "Your approved edit" : "Suggested"}</p>
          <p className="mt-1 rounded-md bg-indigo-50 p-3 text-sm text-slate-900">{shown}</p>
        </div>
      </div>
      <p className="mt-3 text-sm text-slate-700">
        <span className="font-semibold">Reason: </span>
        {s.reason}
      </p>

      {editing ? (
        <div className="mt-3 space-y-2">
          <label htmlFor={`edit-${s.id}`} className="block text-sm font-medium">
            Edit the suggested text
          </label>
          <textarea id={`edit-${s.id}`} rows={3} className={inputCls} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={5000} aria-describedby={`edit-hint-${s.id}`} />
          <p id={`edit-hint-${s.id}`} className="text-xs text-slate-600">
            A saved draft is not used until you approve it. Only rephrase facts that are already in your CV; to add new facts, update your CV in Step 1.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="success"
              pending={pending}
              onClick={async () => {
                if (await decide("approveEdit", { text: draft })) {
                  track("suggestion_edit_approved", { stage: 2 });
                  setEditing(false);
                }
              }}
            >
              Approve edited text
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={async () => {
                if (await decide("saveDraft", { text: draft })) track("suggestion_edited", { stage: 2 });
              }}
            >
              Save draft (not approved)
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={pending}>
              Close editor
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={s.status === "pending" ? "success" : "secondary"}
            pending={pending}
            disabled={s.status === "accepted" && !edited}
            onClick={async () => {
              if (await decide("accept")) track("suggestion_accepted", { stage: 2 });
            }}
          >
            <Check className="h-4 w-4" aria-hidden /> {s.status === "rejected" ? "Accept instead" : "Accept"}
          </Button>
          <Button
            size="sm"
            variant={s.status === "pending" ? "danger" : "secondary"}
            disabled={pending || s.status === "rejected"}
            onClick={async () => {
              if (await decide("reject")) track("suggestion_rejected", { stage: 2 });
            }}
          >
            <X className="h-4 w-4" aria-hidden /> {s.status === "accepted" ? "Reject instead" : "Reject"}
          </Button>
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" aria-hidden /> Edit
          </Button>
          <Button
            size="sm"
            variant="secondary"
            aria-expanded={why}
            aria-controls={whyId}
            onClick={() => {
              if (!why) track("explanation_opened", { stage: 2 });
              setWhy((v) => !v);
            }}
          >
            <HelpCircle className="h-4 w-4" aria-hidden /> Why?
          </Button>
          {(s.status !== "pending" || s.editedDraft) && (
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={async () => {
                if (await decide("reset")) {
                  track("suggestion_reset", { stage: 2 });
                  setDraft(s.suggestedText);
                }
              }}
            >
              <RotateCcw className="h-4 w-4" aria-hidden /> Undo decision
            </Button>
          )}
        </div>
      )}
      {error && (
        <div className="mt-3">
          <Alert tone="error">{error}</Alert>
        </div>
      )}

      {why && (
        <div id={whyId} className="mt-3 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
          <div>
            <p className="font-semibold">Job requirement</p>
            <ul className="list-disc pl-5">
              {s.requirementIds.map((id) => {
                const r = requirements.get(id);
                return r ? (
                  <li key={id}>
                    {r.text} <span className="text-slate-600">({IMPORTANCE_LABEL[r.importance]})</span>
                  </li>
                ) : null;
              })}
            </ul>
          </div>
          <div>
            <p className="font-semibold">Evidence from your CV</p>
            {s.evidence.map((e) => (
              <blockquote key={e.blockId + e.quote} className="mt-1 border-l-4 border-indigo-300 pl-3 text-slate-800">
                “{e.quote}”
              </blockquote>
            ))}
          </div>
          <p>
            <span className="font-semibold">Automated check: </span>
            {s.groundingReason}
          </p>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-500">
        {s.mode === "live"
          ? "Written by OpenAI's model, then checked against your CV by the app's own rules. It can still be wrong: check it matches what you did."
          : "Generated by the mock provider from fixed rules."}
      </p>
    </Card>
  );
}
