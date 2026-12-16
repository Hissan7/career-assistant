"use client";

import { CalendarPlus, CheckCircle2, Download, XCircle } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { track } from "@/components/track";
import { Alert, api, Badge, Button, Card, inputCls, useAction } from "@/components/ui";
import type { State, StepProps } from "@/components/workspace/types";
import { addDays, buildIcs, daysBetween, londonToday } from "@/lib/calendar";

const STATUSES = ["draft", "applied", "test", "interview", "offer", "rejected"];

export function StepPack({ state, setState, goTo }: StepProps) {
  const a = state.application;
  const [letter, setLetter] = useState(state.pack.coverLetter);
  const [savedLetter, setSavedLetter] = useState(state.pack.coverLetter);
  const gen = useAction();
  const saveLetter = useAction();
  const checklist = useAction();
  const status = useAction();

  if (!state.revision?.analysis) {
    return (
      <Card>
        <p className="text-slate-700">Run the CV analysis in Step 1 first to build your application pack.</p>
        <Button className="mt-3" onClick={() => goTo(1)}>
          Go to Step 1
        </Button>
      </Card>
    );
  }

  const counts = {
    accepted: state.suggestions.filter((s) => s.status === "accepted").length,
    pending: state.suggestions.filter((s) => s.status === "pending").length,
    rejected: state.suggestions.filter((s) => s.status === "rejected").length,
  };
  const exportUrl = (type: string) => `/api/applications/${a.id}/export?type=${type}`;
  const dirty = letter !== savedLetter;

  const post = async (path: string, method = "POST", body?: unknown) => {
    const res = await api<{ state: State }>(`/api/applications/${a.id}${path ? `/${path}` : ""}`, method, body);
    setState(res.state);
    return res.state;
  };

  return (
    <div className="space-y-5">
      <Card aria-labelledby="cv-dl-heading">
        <h2 id="cv-dl-heading" className="text-lg font-semibold">Your updated CV</h2>
        <p className="mt-1 text-sm text-slate-700">
          Includes {counts.accepted} approved change(s). Rejected ({counts.rejected}) and pending ({counts.pending}) suggestions are not included, and saved drafts are only used
          once approved.
        </p>
        {counts.pending > 0 && (
          <div className="mt-3">
            <Alert tone="warning" action={<Button size="sm" variant="secondary" onClick={() => goTo(2)}>Review in Step 2</Button>}>
              You still have {counts.pending} pending suggestion(s).
            </Alert>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {[
            ["cv", "Approved CV (Word .docx)"],
            ["cv-txt", "Approved CV (plain text)"],
            ["original", "Original CV text"],
          ].map(([type, label]) => (
            <a
              key={type}
              href={exportUrl(type)}
              download
              onClick={() => track("export_completed", { stage: 5, status: type.replace("-", "_") })}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-2 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
            >
              <Download className="h-4 w-4" aria-hidden /> {label}
            </a>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">
          The Word file is rebuilt from your CV text with simple headings and bullet points; it does not keep your original layout or design.
        </p>
      </Card>

      <Card aria-labelledby="letter-heading" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="letter-heading" className="text-lg font-semibold">Cover letter</h2>
          {state.pack.meta && state.pack.meta.mode !== "user" && <Badge tone="violet">Draft from {state.pack.meta.mode} provider — edit freely</Badge>}
        </div>
        <p className="text-sm text-slate-700">Built from your approved CV and the advert only. It won&apos;t include company facts that haven&apos;t been verified.</p>
        {state.pack.stale && (
          <Alert tone="warning" title="Your approved CV has changed">
            This draft was created before your latest decisions in Step 2. Regenerate it, or edit it yourself.
          </Alert>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant={letter ? "secondary" : "primary"}
            pending={gen.pending}
            onClick={() =>
              gen.run(async () => {
                if (letter && !window.confirm("Replace your current cover letter with a new draft?")) return;
                const s = await post("cover-letter");
                setLetter(s.pack.coverLetter);
                setSavedLetter(s.pack.coverLetter);
                track("cover_letter_generated", { stage: 5 });
              })
            }
          >
            {letter ? "Regenerate draft" : "Create cover letter draft"}
          </Button>
        </div>
        {gen.error && <Alert tone="error">{gen.error}</Alert>}
        {state.pack.meta && state.pack.meta.warnings.length > 0 && (
          <Alert tone="warning" title="Before you send it">
            <p className="mb-1">Checked against your approved CV, the advert and your Step 1 answers each time you save. These are warnings only: the letter is yours to send.</p>
            <ul className="list-disc pl-4">
              {state.pack.meta.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Alert>
        )}
        {(letter || state.pack.meta) && (
          <>
            <label htmlFor="letter" className="block text-sm font-medium">
              Your cover letter (editable)
            </label>
            <textarea id="letter" rows={16} className={inputCls} value={letter} onChange={(e) => setLetter(e.target.value)} maxLength={10000} />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                pending={saveLetter.pending}
                disabled={!dirty}
                onClick={() =>
                  saveLetter.run(async () => {
                    await post("pack", "PATCH", { revisionId: state.revision!.id, coverLetter: letter });
                    setSavedLetter(letter);
                  })
                }
              >
                Save letter
              </Button>
              {savedLetter.trim() && !dirty ? (
                <a
                  href={exportUrl("letter")}
                  download
                  onClick={() => track("export_completed", { stage: 5, status: "letter" })}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-2 text-sm font-medium text-slate-800 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"
                >
                  <Download className="h-4 w-4" aria-hidden /> Download letter (.txt)
                </a>
              ) : (
                <span className="text-sm text-slate-600" role="status">
                  {dirty ? "Unsaved changes" : ""}
                </span>
              )}
            </div>
            {saveLetter.error && <Alert tone="error">{saveLetter.error} Your text is still here.</Alert>}
          </>
        )}
      </Card>

      <Card aria-labelledby="checklist-heading">
        <h2 id="checklist-heading" className="text-lg font-semibold">Preparation checklist</h2>
        <p className="mb-3 text-sm text-slate-600">Built from the hiring overview (Step 3), the options you chose (Step 4) and your goals.</p>
        <ul className="space-y-1.5">
          {state.pack.checklist.map((item) => (
            <li key={item.id}>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4"
                  checked={item.done}
                  disabled={checklist.pending}
                  onChange={(e) =>
                    checklist.run(() =>
                      post("pack", "PATCH", {
                        revisionId: state.revision!.id,
                        checkedIds: state.pack.checklist.filter((i) => (i.id === item.id ? e.target.checked : i.done)).map((i) => i.id),
                      }),
                    )
                  }
                />
                <span className={item.done ? "text-slate-500 line-through" : "text-slate-800"}>{item.text}</span>
              </label>
            </li>
          ))}
        </ul>
        {checklist.error && <Alert tone="error">{checklist.error}</Alert>}
      </Card>

      <Interview state={state} post={post} />

      <Reminders state={state} goTo={goTo} />

      <Card aria-labelledby="status-heading">
        <h2 id="status-heading" className="text-lg font-semibold">Application status</h2>
        <p className="mb-2 text-sm text-slate-600">For your own tracking only. Nothing is submitted to the employer.</p>
        <label htmlFor="status" className="sr-only">
          Application status
        </label>
        <select
          id="status"
          className={`${inputCls} max-w-xs`}
          value={a.status}
          disabled={status.pending}
          onChange={(e) => status.run(() => post("", "PATCH", { status: e.target.value }))}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s[0].toUpperCase() + s.slice(1)}
            </option>
          ))}
        </select>
        {status.error && <Alert tone="error">{status.error}</Alert>}
      </Card>
    </div>
  );
}

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const noSubscribe = () => () => {};

/** Deadline countdown and a calendar file. Nothing is sent: the countdown shows here, and the file's reminders run in the user's own calendar. */
function Reminders({ state, goTo }: { state: State; goTo: StepProps["goTo"] }) {
  const a = state.application;
  // Today is read in the browser only, so the server's render never disagrees with it.
  const today = useSyncExternalStore(noSubscribe, () => londonToday(), () => null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const items = state.pack.checklist.filter((i) => i.id !== "deadline" && !i.done);
  const days = a.deadline && today ? daysBetween(today, a.deadline) : null;
  const countdown =
    days === null ? null : days > 0 ? `${days} day${days === 1 ? "" : "s"} left until your deadline` : days === 0 ? "Your deadline is today" : `Your deadline passed ${-days} day${days === -1 ? "" : "s"} ago`;
  const chosen = Object.entries(picked);

  const download = () => {
    const app = `${a.role || "Application"}${a.company ? ` at ${a.company}` : ""}`;
    const events = [
      ...(a.deadline ? [{ title: `Application deadline: ${app}`, date: a.deadline, description: "From CareerAssist AI. Check the advert for the exact closing time.", alarms: ["-P6DT15H", "-PT15H"] }] : []),
      ...chosen.map(([id, date]) => ({ title: items.find((i) => i.id === id)?.text ?? id, date, description: `Preparation for: ${app}`, alarms: ["PT9H"] })),
    ];
    const url = URL.createObjectURL(new Blob([buildIcs(events)], { type: "text/calendar;charset=utf-8" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: `reminders-${(a.company || "application").replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.ics` });
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card aria-labelledby="reminders-heading" className="space-y-3">
      <h2 id="reminders-heading" className="text-lg font-semibold">Reminders</h2>
      <p className="text-sm text-slate-600">
        The countdown shows here, and the calendar file adds reminders to your own calendar app. CareerAssist doesn&apos;t send emails or notifications.
      </p>
      <div>
        <h3 className="text-sm font-semibold">Deadline reminder</h3>
        {!a.deadline ? (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-700">
            No deadline set.
            <Button size="sm" variant="secondary" onClick={() => goTo(1)}>
              Add it in Step 1
            </Button>
          </p>
        ) : countdown && days! <= 7 ? (
          <div className="mt-1">
            <Alert tone="warning" title={countdown}>
              Deadline: {longDate(a.deadline)}.
            </Alert>
          </div>
        ) : (
          <p className="mt-1 text-sm text-slate-700">
            {countdown && <span className="font-medium">{countdown}: </span>}
            {longDate(a.deadline)}.
          </p>
        )}
      </div>
      <fieldset>
        <legend className="text-sm font-semibold">Schedule reminders</legend>
        <p className="mb-2 text-sm text-slate-600">
          Pick checklist items and a day for each. They go in the file as all-day events with a reminder at 9am
          {a.deadline ? ", together with your deadline (reminders 7 days and 1 day before)" : ""}.
        </p>
        <ul className="space-y-1.5">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex flex-1 items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4"
                  checked={item.id in picked}
                  disabled={!today}
                  onChange={(e) =>
                    setPicked((p) => {
                      const next = { ...p };
                      if (e.target.checked) next[item.id] = addDays(today!, 1);
                      else delete next[item.id];
                      return next;
                    })
                  }
                />
                <span>{item.text}</span>
              </label>
              {item.id in picked && (
                <input
                  type="date"
                  aria-label={`Reminder date for: ${item.text}`}
                  className={`${inputCls} w-auto`}
                  value={picked[item.id]}
                  min={today ?? undefined}
                  onChange={(e) => e.target.value && setPicked((p) => ({ ...p, [item.id]: e.target.value }))}
                />
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      <Button variant="secondary" disabled={!a.deadline && !chosen.length} onClick={download}>
        <CalendarPlus className="h-4 w-4" aria-hidden /> Download calendar file (.ics)
      </Button>
    </Card>
  );
}

function Interview({ state, post }: { state: State; post: (path: string, method?: string, body?: unknown) => Promise<State> }) {
  const latest = state.interviews[0];
  const [answer, setAnswer] = useState("");
  const q = useAction();
  const fb = useAction();
  const feedback = latest?.feedback;

  return (
    <Card aria-labelledby="interview-heading" className="space-y-3">
      <h2 id="interview-heading" className="text-lg font-semibold">Mock interview practice</h2>
      <p className="text-sm text-slate-600">Answer in your own words using a real example. Feedback looks at structure (STAR); there is no score.</p>
      <Button
        variant={latest ? "secondary" : "primary"}
        pending={q.pending}
        onClick={() =>
          q.run(async () => {
            await post("interview/question");
            setAnswer("");
            track("interview_question_generated", { stage: 5 });
          })
        }
      >
        {latest ? "Try another question" : "Get a practice question"}
      </Button>
      {q.error && <Alert tone="error">{q.error}</Alert>}

      {latest && (
        <div className="space-y-3">
          <div className="rounded-md bg-indigo-50 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-800">Question · {latest.competency}</p>
            <p className="mt-1 text-slate-900">{latest.question}</p>
          </div>
          {!feedback ? (
            <>
              <label htmlFor="answer" className="block text-sm font-medium">
                Your answer
              </label>
              <textarea id="answer" rows={7} className={inputCls} value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={5000} />
              <Button
                pending={fb.pending}
                disabled={!answer.trim()}
                onClick={() =>
                  fb.run(async () => {
                    await post("interview/feedback", "POST", { attemptId: latest.id, answer });
                    track("interview_feedback_shown", { stage: 5 });
                  })
                }
              >
                Get feedback
              </Button>
              {fb.error && <Alert tone="error">{fb.error} Your answer is still here.</Alert>}
            </>
          ) : (
            <div className="space-y-3" aria-live="polite">
              <div>
                <p className="text-sm font-medium">Your answer</p>
                <p className="mt-1 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm text-slate-800">{latest.answer}</p>
              </div>
              <div>
                <p className="text-sm font-semibold">STAR structure</p>
                <ul className="mt-1 space-y-1.5">
                  {feedback.star.map((s) => (
                    <li key={s.element} className="flex items-start gap-2 text-sm">
                      {s.present ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden />}
                      <span>
                        <span className="font-medium capitalize">{s.element}</span> — {s.present ? "present" : "missing"}: {s.comment}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-sm font-semibold">Ideas to improve</p>
                <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
                  {feedback.advice.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
              <p className="text-xs text-slate-500">{feedback.limitations}</p>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
