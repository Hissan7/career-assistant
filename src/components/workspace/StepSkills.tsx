"use client";

import { useState } from "react";
import { track } from "@/components/track";
import { Alert, api, Badge, Button, Card, Field, inputCls, MockLabel, useAction } from "@/components/ui";
import { COVERAGE_LABEL, IMPORTANCE_LABEL, type State, type StepProps } from "@/components/workspace/types";
import { MAX_WEEKS, rateRecommendation, type Preferences, type RatedRecommendation } from "@/lib/workflows/skills-filter";

const COST = { free: "Free", low: "Low cost", paid: "Paid" } as const;

export function StepSkills({ state, setState, goTo }: StepProps) {
  const a = state.application;
  const [prefs, setPrefs] = useState<Preferences>({ budget: a.budget as Preferences["budget"], hoursPerWeek: a.hoursPerWeek, examConstraints: a.examConstraints });
  const gen = useAction();
  const save = useAction();

  if (!state.revision?.analysis) {
    return (
      <Card>
        <p className="text-slate-700">Run the CV analysis in Step 1 first; development options are based on it.</p>
        <Button className="mt-3" onClick={() => goTo(1)}>
          Go to Step 1
        </Button>
      </Card>
    );
  }

  const patch = (body: Record<string, unknown>) =>
    save.run(async () => {
      const res = await api<{ state: State }>(`/api/applications/${a.id}/skills`, "PATCH", { ...body, revisionId: state.revision!.id });
      setState(res.state);
      return true;
    });

  const updatePrefs = (next: Partial<Preferences>) => {
    setPrefs((p) => ({ ...p, ...next }));
    void patch(next);
  };

  const selected = new Set(state.skills?.selectedIds ?? []);
  const toggle = async (id: string, on: boolean) => {
    const ids = on ? [...selected, id] : [...selected].filter((x) => x !== id);
    // Optimistic update; the saved server state replaces it (or the error is shown).
    setState((s) => (s.skills ? { ...s, skills: { ...s.skills, selectedIds: ids } } : s));
    const ok = await patch({ selectedIds: ids });
    if (!ok) setState((s) => (s.skills ? { ...s, skills: { ...s.skills, selectedIds: [...selected] } } : s));
    else if (on) track("skill_selected", { stage: 4 });
  };

  const requirements = new Map(state.revision.requirements.map((r) => [r.id, r]));

  return (
    <div className="space-y-5">
      <p className="text-slate-700">
        Requirements your CV doesn&apos;t clearly show yet, with ideas to build evidence. This is about what your CV says, not your ability — if you already have a skill, add it
        to your CV in Step 1.
      </p>

      <Card aria-labelledby="constraints-heading">
        <h2 id="constraints-heading" className="mb-3 text-lg font-semibold">Your constraints</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Budget" htmlFor="sk-budget">
            <select id="sk-budget" className={inputCls} value={prefs.budget} onChange={(e) => updatePrefs({ budget: e.target.value as Preferences["budget"] })}>
              <option value="free">Free only</option>
              <option value="low">Free or low cost</option>
              <option value="any">Any budget</option>
            </select>
          </Field>
          <Field label="Hours per week" htmlFor="sk-hours">
            <input
              id="sk-hours"
              type="number"
              min={0}
              max={60}
              className={inputCls}
              value={prefs.hoursPerWeek}
              onChange={(e) => setPrefs((p) => ({ ...p, hoursPerWeek: Math.max(0, Math.min(60, Number(e.target.value) || 0)) }))}
              onBlur={() => void patch({ hoursPerWeek: prefs.hoursPerWeek })}
            />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" className="h-4 w-4" checked={prefs.examConstraints} onChange={(e) => updatePrefs({ examConstraints: e.target.checked })} />I have exams (self-paced only)
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-500">Options must fit your budget and take no more than {MAX_WEEKS} weeks at your weekly hours.</p>
        {save.error && (
          <div className="mt-3">
            <Alert tone="error">{save.error}</Alert>
          </div>
        )}
      </Card>

      {!state.skills && (
        <Card className="space-y-3">
          <Button
            onClick={() =>
              gen.run(async () => {
                const res = await api<{ state: State }>(`/api/applications/${a.id}/skills`, "POST");
                setState(res.state);
                track("skills_generated", { stage: 4 });
              })
            }
            pending={gen.pending}
          >
            Find development options
          </Button>
          {gen.error && <Alert tone="error">{gen.error}</Alert>}
        </Card>
      )}

      {state.skills && state.skills.gaps.length === 0 && (
        <Alert tone="success">Every requirement we detected has some evidence in your CV. No development options are needed for this advert.</Alert>
      )}

      {state.skills?.gaps.map((gap) => {
        const req = requirements.get(gap.requirementId);
        const rated = gap.recommendations.map((r) => rateRecommendation(r, prefs));
        const fits = rated.filter((r) => r.feasible);
        const others = rated.filter((r) => !r.feasible);
        const label = COVERAGE_LABEL[gap.status];
        return (
          <Card key={gap.requirementId} as="article" aria-labelledby={`gap-${gap.requirementId}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 id={`gap-${gap.requirementId}`} className="font-semibold">
                {req?.text}
              </h3>
              <Badge tone={req?.importance === "required" ? "indigo" : "slate"}>{IMPORTANCE_LABEL[req?.importance ?? "unknown"]}</Badge>
              <Badge tone={label.tone}>{label.text}</Badge>
            </div>
            {gap.evidence[0] && <p className="mt-1 text-sm text-slate-600">Partial evidence: “{gap.evidence[0].quote}”</p>}
            {fits.length === 0 && (
              <div className="mt-3">
                <Alert tone="warning">No option fits your current constraints. Try changing your budget or hours, or see the other options below.</Alert>
              </div>
            )}
            <ul className="mt-3 space-y-2">
              {fits.map((r) => (
                <RecItem key={r.id} r={r} selected={selected.has(r.id)} onToggle={toggle} disabled={save.pending} />
              ))}
            </ul>
            {others.length > 0 && (
              <details className="mt-3 text-sm">
                <summary className="cursor-pointer text-slate-700">Options that don&apos;t fit your constraints ({others.length})</summary>
                <ul className="mt-2 space-y-2">
                  {others.map((r) => (
                    <RecItem key={r.id} r={r} selected={selected.has(r.id)} onToggle={toggle} disabled={save.pending} />
                  ))}
                </ul>
              </details>
            )}
          </Card>
        );
      })}

      {state.skills && (
        <Alert tone="info" title="General advice">
          Your university careers service can review your CV and suggest courses or opportunities. No link is shown because none has been verified. Course ideas above are
          illustrative estimates — check real providers for cost, dates and availability.
        </Alert>
      )}
      {state.skills && (
        <p className="text-xs text-slate-500">
          Generated in {state.skills.mode} mode on {new Date(state.skills.generatedAt).toLocaleString("en-GB", { timeZone: "Europe/London" })}.
        </p>
      )}
    </div>
  );
}

function RecItem({ r, selected, onToggle, disabled }: { r: RatedRecommendation; selected: boolean; onToggle: (id: string, on: boolean) => void; disabled: boolean }) {
  return (
    <li className={`rounded-md border p-3 ${selected ? "border-emerald-400 bg-emerald-50/50" : "border-slate-200"}`}>
      <label className="flex gap-3">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={selected} disabled={disabled} onChange={(e) => onToggle(r.id, e.target.checked)} />
        <span className="min-w-0 flex-1 text-sm">
          <span className="block font-medium text-slate-900">{r.title}</span>
          <span className="mt-1 flex flex-wrap gap-1.5">
            <Badge>{r.type}</Badge>
            <Badge>~{r.estimatedHours} hours{r.weeks !== null && ` (about ${r.weeks} week${r.weeks === 1 ? "" : "s"} at your pace)`}</Badge>
            <Badge tone={r.costCategory === "free" ? "green" : "slate"}>{COST[r.costCategory]}</Badge>
            <Badge>{r.selfPaced ? "Self-paced" : "Fixed schedule"}</Badge>
            <MockLabel>Illustrative estimate</MockLabel>
          </span>
          <span className="mt-1 block text-slate-700">{r.reason}</span>
          {!r.feasible && <span className="mt-1 block text-amber-900">Doesn&apos;t fit: {r.why.join("; ")}.</span>}
          {selected && <span className="mt-1 block font-medium text-emerald-800">Added to your preparation checklist.</span>}
        </span>
      </label>
    </li>
  );
}
