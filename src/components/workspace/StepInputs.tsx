"use client";

import { CheckCircle2, Circle, Loader2, Upload, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { track } from "@/components/track";
import { Alert, api, Button, Card, Field, inputCls, useAction } from "@/components/ui";
import { useAiConsent } from "@/components/workspace/consent";
import type { State, StepProps } from "@/components/workspace/types";

type StepState = "idle" | "active" | "done" | "error";
const PIPELINE = [
  { key: "read", label: "Reading your CV and the job advert" },
  { key: "compare", label: "Comparing your CV with the job advert and checking each suggestion against your CV" },
] as const;

const TYPES = [
  ["graduate-scheme", "Graduate scheme"],
  ["internship", "Internship"],
  ["placement", "Placement"],
  ["part-time", "Part-time"],
  ["other", "Other"],
] as const;

export function StepInputs({ state, setState, goTo, chatLive, aiLive }: StepProps) {
  const a = state.application;
  const [details, setDetails] = useState({
    company: a.company,
    role: a.role,
    applicationType: a.applicationType as (typeof TYPES)[number][0],
    goals: a.goals,
    careerGapNote: a.careerGapNote,
    hoursPerWeek: a.hoursPerWeek,
    budget: a.budget as "free" | "low" | "any",
    examConstraints: a.examConstraints,
    deadline: a.deadline,
  });
  const [cvText, setCvText] = useState(state.revision?.cvText ?? "");
  const [jobAdvert, setJobAdvert] = useState(state.revision?.jobAdvert ?? "");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [steps, setSteps] = useState<Record<string, StepState>>({ read: "idle", compare: "idle" });
  const upload = useAction();
  const submit = useAction();
  const sample = useAction();

  const loadSample = () =>
    sample.run(async () => {
      const s = await api<{ cvText: string; jobAdvert: string; details: { company: string; role: string; applicationType: (typeof TYPES)[number][0] } }>("/api/sample");
      setCvText(s.cvText);
      setJobAdvert(s.jobAdvert);
      // The advert names the sample company and role, so fill them unless the user typed their own.
      setDetails((d) => (d.company.trim() || d.role.trim() ? d : { ...d, company: s.details.company, role: s.details.role, applicationType: s.details.applicationType }));
    });

  useEffect(() => {
    if (a.isSample && !state.revision) void loadSample();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = <K extends keyof typeof details>(k: K, v: (typeof details)[K]) => setDetails((d) => ({ ...d, [k]: v }));
  const changed = Boolean(state.revision && (cvText.trim() !== state.revision.cvText || jobAdvert.trim() !== state.revision.jobAdvert));
  const busy = submit.pending;
  // With live AI, the CV goes to OpenAI on "Confirm and analyse", so the user agrees first.
  const [agreed, agree] = useAiConsent("cv");
  const willAnalyse = !(state.revision?.analysis && !changed);
  const needsConsent = aiLive && willAnalyse && !agreed;

  async function onUpload(file: File) {
    const form = new FormData();
    form.append("file", file);
    await upload.run(async () => {
      const res = await fetch("/api/cv/parse", { method: "POST", body: form }).catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      if (!res || !res.ok) {
        track("upload_failed", { stage: 1, status: (data.code ?? "network").slice(0, 40) });
        throw new Error(data.message ?? "Upload failed. You can paste your CV text instead.");
      }
      track("upload_succeeded", { stage: 1 });
      setCvText(data.text);
      setWarnings(data.warnings);
    });
  }

  async function confirmAndAnalyse() {
    const started = Date.now();
    track("analysis_started", { stage: 1 });
    setSteps({ read: "active", compare: "idle" });
    let failedAt: "read" | "compare" = "read";
    let notes: string[] = [];
    const res = await submit.run(async () => {
      const inputs = await api<{ revisionId: string; warnings: string[]; state: State }>(`/api/applications/${a.id}/inputs`, "POST", {
        cvText,
        jobAdvert,
        details: { ...details, deadline: details.deadline || null },
      });
      notes = inputs.warnings;
      setWarnings(notes);
      setState(inputs.state);
      // Unchanged inputs keep their analysis: nothing to compare again.
      if (inputs.state.revision?.analysis) {
        setSteps({ read: "done", compare: "done" });
        return true;
      }
      setSteps({ read: "done", compare: "active" });
      failedAt = "compare";
      const analysed = await api<{ state: State }>(`/api/applications/${a.id}/analyse`, "POST", { revisionId: inputs.revisionId });
      setState(analysed.state);
      setSteps({ read: "done", compare: "done" });
      return true;
    });
    if (res) {
      track("analysis_completed", { stage: 1, durationMs: Date.now() - started });
      // Stay here when there are notes about the input, so they are seen before reviewing.
      if (!notes.length) goTo(2);
    } else {
      track("analysis_failed", { stage: 1 });
      setSteps((s) => ({ ...s, [failedAt]: "error" }));
    }
  }

  return (
    <div className="space-y-5">
      <p className="text-slate-700">Add the job you&apos;re applying for and your CV. You&apos;ll check the text before anything is analysed.</p>

      <Card aria-labelledby="job-heading">
        <h2 id="job-heading" className="mb-4 text-lg font-semibold">The job</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Company" htmlFor="company">
            <input id="company" className={inputCls} value={details.company} onChange={(e) => set("company", e.target.value)} maxLength={120} required />
          </Field>
          <Field label="Role" htmlFor="role">
            <input id="role" className={inputCls} value={details.role} onChange={(e) => set("role", e.target.value)} maxLength={120} required />
          </Field>
          <Field label="Type of opportunity" htmlFor="type">
            <select id="type" className={inputCls} value={details.applicationType} onChange={(e) => set("applicationType", e.target.value as typeof details.applicationType)}>
              {TYPES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Deadline (optional)" htmlFor="deadline" hint="Leave blank if unknown.">
            <input id="deadline" type="date" className={inputCls} value={details.deadline ?? ""} onChange={(e) => set("deadline", e.target.value || null)} aria-describedby="deadline-hint" />
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Job advert" htmlFor="advert" hint="Paste the full advert. Requirements written as bullet points work best.">
            <textarea id="advert" rows={8} className={inputCls} value={jobAdvert} onChange={(e) => setJobAdvert(e.target.value)} maxLength={20000} aria-describedby="advert-hint" />
          </Field>
        </div>
      </Card>

      <Card aria-labelledby="cv-heading">
        <h2 id="cv-heading" className="mb-1 text-lg font-semibold">Your CV</h2>
        <p className="mb-4 text-sm text-slate-600">
          Upload a PDF, DOCX or TXT file (up to 5 MB), or paste the text. Scanned PDFs can&apos;t be read (no OCR) — paste the text instead.
          {a.isSample && " This sample application is prefilled with a fictional CV."}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-white px-4 py-2 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300 focus-within:ring-2 focus-within:ring-indigo-600 hover:bg-slate-50">
            <Upload className="h-4 w-4" aria-hidden />
            {upload.pending ? "Reading file…" : "Upload CV file"}
            <input
              type="file"
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onUpload(f);
                e.target.value = "";
              }}
            />
          </label>
          <Button variant="ghost" size="sm" onClick={loadSample} pending={sample.pending}>
            Use the fictional sample CV, advert, company and role
          </Button>
        </div>
        {upload.error && (
          <div className="mt-3">
            <Alert tone="error">{upload.error}</Alert>
          </div>
        )}
        {warnings.length > 0 && (
          <div className="mt-3">
            <Alert tone="warning" title="Please check">
              <ul className="list-disc pl-4">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Alert>
          </div>
        )}
        <div className="mt-4">
          <Field label="CV text — check and correct before confirming" htmlFor="cv" hint="Only include what you'd put on a CV. You don't need a photo, date of birth, nationality or other personal details.">
            <textarea id="cv" rows={14} className={`${inputCls} font-mono text-[13px]`} value={cvText} onChange={(e) => setCvText(e.target.value)} maxLength={50000} aria-describedby="cv-hint" />
          </Field>
        </div>
      </Card>

      <Card aria-labelledby="prefs-heading">
        <h2 id="prefs-heading" className="mb-1 text-lg font-semibold">About you (optional)</h2>
        <p className="mb-4 text-sm text-slate-600">Used to tailor skill suggestions in Step 4. We never ask for or use age, gender, ethnicity, nationality, disability or similar characteristics.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Your goals" htmlFor="goals">
            <textarea id="goals" rows={2} className={inputCls} value={details.goals} onChange={(e) => set("goals", e.target.value)} maxLength={1000} />
          </Field>
          <Field label="Career gap you'd like to mention (optional)" htmlFor="gap" hint="Only if you choose to. Gaps are treated neutrally and never count against you.">
            <textarea id="gap" rows={2} className={inputCls} value={details.careerGapNote} onChange={(e) => set("careerGapNote", e.target.value)} maxLength={1000} aria-describedby="gap-hint" />
          </Field>
          <Field label="Hours per week available for development" htmlFor="hours">
            <input id="hours" type="number" min={0} max={60} className={inputCls} value={details.hoursPerWeek} onChange={(e) => set("hoursPerWeek", Math.max(0, Math.min(60, Number(e.target.value) || 0)))} />
          </Field>
          <Field label="Budget for courses" htmlFor="budget">
            <select id="budget" className={inputCls} value={details.budget} onChange={(e) => set("budget", e.target.value as typeof details.budget)}>
              <option value="free">Free only</option>
              <option value="low">Low cost</option>
              <option value="any">Any budget</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-800 sm:col-span-2">
            <input type="checkbox" className="h-4 w-4" checked={details.examConstraints} onChange={(e) => set("examConstraints", e.target.checked)} />I have exams coming up (prefer self-paced options)
          </label>
        </div>
      </Card>

      <Card aria-labelledby="confirm-heading" className="space-y-4">
        <h2 id="confirm-heading" className="text-lg font-semibold">Confirm and analyse</h2>
        {aiLive ? (
          <Alert tone={agreed ? "info" : "warning"} title="Privacy and processing">
            <p>
              When you confirm, your CV text, the job advert and your details are sent to OpenAI so its model can analyse them. Later steps send the parts they need (for
              example your approved CV for the cover letter, or the company name for the web search), and each assistant message sends your CV text and these answers. Everything is also saved in this app&apos;s database. OpenAI says it
              does not train its models on API data by default. If you&apos;d rather not share your own CV, use the fictional sample above.
            </p>
            {agreed ? (
              <p className="mt-2 font-medium">You agreed to this in this browser.</p>
            ) : (
              <Button size="sm" className="mt-2" onClick={agree}>
                I agree, send my CV and advert to OpenAI
              </Button>
            )}
          </Alert>
        ) : (
          <Alert tone="info" title="Privacy and processing">
            Your CV and advert are processed by fixed rules inside this app and saved in its database; they are not sent to an external AI service.
            {chatLive &&
              " The assistant chat uses OpenAI: if you use it, each message is sent to OpenAI with your CV text (without your name and contact details), your answers on this page and a summary of this application. The chat asks for your agreement first."}
          </Alert>
        )}
        {changed && (
          <Alert tone="warning" title="You've changed your CV or advert">
            Confirming creates version {state.revision!.number + 1}. Suggestions, decisions, the skill plan and cover letter from version {state.revision!.number} won&apos;t carry over, because they were based on different text.
          </Alert>
        )}
        {steps.compare === "done" && warnings.length > 0 && <Alert tone="success">Analysis complete. Please read the notes above, then go to the CV review.</Alert>}
        {submit.error && <Alert tone="error" title="That didn't work">{submit.error} Your text has been kept — you can try again.</Alert>}
        <div className="flex flex-wrap gap-3">
          <Button onClick={confirmAndAnalyse} pending={busy} disabled={needsConsent}>
            {willAnalyse ? "Confirm and analyse" : "Save details and continue"}
          </Button>
          {state.revision?.analysis && !changed && (
            <Button variant="secondary" onClick={() => goTo(2)} disabled={busy}>
              Go to CV review
            </Button>
          )}
        </div>
        {steps.read !== "idle" && (
          <ol aria-live="polite" aria-label="Analysis progress" className="space-y-1.5 text-sm">
            {/* Unchanged inputs aren't compared again, so that line isn't shown. */}
            {PIPELINE.filter((p) => p.key === "read" || willAnalyse).map((p) => {
              const s = steps[p.key];
              return (
                <li key={p.key} className="flex items-center gap-2">
                  {s === "done" && <CheckCircle2 className="h-4 w-4 text-emerald-700" aria-hidden />}
                  {s === "active" && <Loader2 className="h-4 w-4 animate-spin text-indigo-700 motion-reduce:animate-none" aria-hidden />}
                  {s === "error" && <XCircle className="h-4 w-4 text-red-700" aria-hidden />}
                  {s === "idle" && <Circle className="h-4 w-4 text-slate-400" aria-hidden />}
                  <span>
                    {p.label} — <span className="font-medium">{{ done: "done", active: "in progress", error: "failed", idle: "waiting" }[s]}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </div>
  );
}
